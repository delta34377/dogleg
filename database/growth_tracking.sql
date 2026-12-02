-- ============================================================================
-- Dogleg — Growth tracking (2026-11): know where every golfer came from
-- ============================================================================
-- WHAT THIS ADDS
--   1. INVITE CHANNELS: every invite link now says where in the app it was
--      shared from (/join/<username>?ch=recap ...). public.referrals gets a
--      "channel" column (empty for invites accepted before this file, and
--      for links without a channel). Only these values are ever stored:
--        welcome, profile, search, feed, card, recap, partner, share,
--        postround, crew, newsletter
--      Anything else is dropped (stored as empty), never an error.
--      referrals.channel can also be "claim" (December 2026): a golfer who
--      joined by claiming their name on a friend's round. Only
--      claim_links.sql writes it, when the claim happens. A link can never
--      set it, so "claim" always means a real claim (the claims scoreboard
--      counts on that).
--      accept_invite(username, channel) is the new two-part version the app
--      calls. The old accept_invite(username) keeps working exactly as
--      before (same rules, no channel), so an older copy of the app in
--      someone's browser is fine.
--   2. INVITES THAT SURVIVE EMAIL CONFIRMATION: a golfer who signs up with
--      email may confirm it in another browser (the Gmail app, say) that
--      never saw the invite link. The sign-up form now saves the inviter in
--      the account's sign-up details, and claim_signup_invite() applies it
--      with exactly the same rules as accept_invite. It does something at
--      most once per golfer (once their invite is recorded, it never
--      follows anyone again), only for accounts under 30 days old, and it
--      ignores anything in the sign-up details that isn't a real username.
--   3. HOW EACH GOLFER FOUND DOGLEG: public.signup_attribution, one row per
--      golfer, written once by record_signup_attribution(record) after they
--      sign up: the campaign tags on the link they first opened (utm_...),
--      whether it was a Google ad click (yes/no only, never the ad's id),
--      the website that sent them (its name only, e.g. www.reddit.com), the
--      page they landed on (no query string), and the friend tags (who
--      invited them, from which part of the app, whose shared round they
--      opened). For visitors in the EEA, the UK and Switzerland, and anyone
--      who turned analytics off on the Privacy page, the app sends only the
--      friend tags, and this file enforces that (eu_limited rows can't hold
--      anything else). Only accounts created in the last 14 days are
--      recorded. Golfers who signed up before this file simply have no row.
--      Nobody can read this table from the app (admins read it in the SQL
--      editor).
--
-- HOW TO RUN (details, checks and rollback: database/README.md)
--   Run it AFTER social_growth.sql. Supabase dashboard -> SQL Editor -> New
--   query -> paste this ENTIRE file -> Run. One transaction: if anything
--   fails, NOTHING changes. Safe to re-run. It ends with a small report.
--   If you ever re-run social_growth.sql, run this file again after it.
--   You do NOT need to re-run security_hardening.sql afterwards: this file
--   adds no columns to profiles/rounds/comments and locks its own internal
--   functions.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_tracking_report;
CREATE TEMP TABLE dogleg_tracking_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place
DO $prereq$
BEGIN
  IF to_regprocedure('public.dogleg_is_banned(uuid)') IS NULL
     OR to_regprocedure('public.dogleg_notify(uuid, text, uuid, text, uuid, uuid)') IS NULL
     OR to_regprocedure('public.accept_invite(text)') IS NULL
     OR to_regclass('public.referrals') IS NULL THEN
    RAISE EXCEPTION 'growth_tracking.sql: nothing was changed. Run social_growth.sql first (it needs security_hardening.sql before it), then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 1 — The allowed channels, and referrals.channel
-- ============================================================================

-- The channel if it is one of the allowed ones (any letter case, spaces
-- around it ignored), else NULL. The same list is in
-- frontend/src/utils/invite.js (INVITE_CHANNELS) and in the two CHECKs
-- below: change all of them together. (The referrals CHECK also allows
-- "claim", which is left out here on purpose: only claim_links.sql stores
-- it, when a golfer claims their name, so no link can.)
CREATE OR REPLACE FUNCTION public.dogleg_invite_channel(p_channel text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN lower(btrim(p_channel)) IN ('welcome', 'profile', 'search', 'feed', 'card', 'recap',
                                     'partner', 'share', 'postround', 'crew', 'newsletter')
      THEN lower(btrim(p_channel))
  END
$$;

-- Where in the app the invite link was shared from. One statement, so the
-- table is locked once; referrals is small, but if it is busy for 3 seconds
-- the whole file stops, changing nothing, and asks to be run again.
DO $channel$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
  v_had boolean := EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
                           WHERE attrelid = 'public.referrals'::regclass
                             AND attname = 'channel' AND NOT attisdropped);
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  BEGIN
    ALTER TABLE public.referrals
      ADD COLUMN IF NOT EXISTS channel text,
      DROP CONSTRAINT IF EXISTS referrals_channel_check,
      ADD CONSTRAINT referrals_channel_check CHECK (
        channel IS NULL OR channel IN ('welcome', 'profile', 'search', 'feed', 'card', 'recap',
                                       'partner', 'share', 'postround', 'crew', 'newsletter',
                                       'claim'));
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'growth_tracking.sql: nothing was changed. The invites table (referrals) was busy; run this file again in a minute.';
  END;
  PERFORM set_config('lock_timeout', v_old_timeout, true);

  INSERT INTO dogleg_tracking_report (item, result)
  VALUES ('invite channels', CASE WHEN v_had THEN 'ok (referrals.channel already there)' ELSE 'added referrals.channel' END);
END $channel$;


-- ============================================================================
-- PART 2 — accept_invite, now with a channel
-- ============================================================================

-- The rules of an invite, in one place. accept_invite (both versions) and
-- claim_signup_invite all call this, so they can never drift apart. These
-- are social_growth.sql's rules, unchanged, plus the channel:
--   * the new golfer follows the inviter (what the invite link promised);
--   * the referral is recorded once per account, only for accounts under
--     30 days old, with the channel (if it is an allowed one);
--   * the inviter gets one "x joined Dogleg from your invite. Follow them
--     back?" notification. The inviter is NOT made to follow anyone: an
--     invite link is just a username, so anyone can name any golfer.
-- Returns { status, inviter: {id, username} }:
--   followed          the referral was recorded now
--   already_recorded  this account's referral was recorded earlier
--   too_old           an older account opened someone's link: they just follow
--   not_found | self  nothing done
-- Internal: the app can't call it (it runs as the database owner only when
-- one of the functions above calls it).
CREATE OR REPLACE FUNCTION public.dogleg_accept_invite(p_inviter_username text, p_channel text)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  me_profile public.profiles;
  inviter public.profiles;
  joined_at timestamptz;
  inserted int := 0;
  status text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO me_profile FROM public.profiles WHERE id = uid;
  IF NOT FOUND OR btrim(coalesce(me_profile.username, '')) = '' THEN
    RAISE EXCEPTION 'Pick a username first' USING ERRCODE = '22023';
  END IF;
  IF public.dogleg_is_banned(uid) THEN
    RAISE EXCEPTION 'This account cannot follow anyone' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO inviter
  FROM public.profiles
  WHERE lower(username) = lower(btrim(coalesce(p_inviter_username, '')))
  ORDER BY (username = btrim(p_inviter_username)) DESC
  LIMIT 1;

  IF NOT FOUND OR coalesce(inviter.is_banned, false) THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF inviter.id = uid THEN
    RETURN jsonb_build_object('status', 'self');
  END IF;

  SELECT coalesce(u.created_at, me_profile.created_at) INTO joined_at
  FROM auth.users u WHERE u.id = uid;
  joined_at := coalesce(joined_at, me_profile.created_at, now());

  -- The new golfer follows the inviter (what the invite link promised)
  INSERT INTO public.follows (follower_id, following_id)
  SELECT uid, inviter.id
  WHERE NOT EXISTS (SELECT 1 FROM public.follows WHERE follower_id = uid AND following_id = inviter.id);

  IF joined_at < now() - interval '30 days' THEN
    status := 'too_old';
  ELSE
    INSERT INTO public.referrals (invitee_id, inviter_id, channel)
    VALUES (uid, inviter.id, public.dogleg_invite_channel(p_channel))
    ON CONFLICT (invitee_id) DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;

    IF inserted = 0 THEN
      status := 'already_recorded';
    ELSE
      status := 'followed';
      -- One notification for the inviter, not "joined" plus "started
      -- following you". Tapping it opens the new golfer's profile, where
      -- the inviter can follow back if they want to.
      DELETE FROM public.notifications
      WHERE user_id = inviter.id AND actor_id = uid AND type = 'follow'
        AND created_at > now() - interval '5 minutes';
      PERFORM public.dogleg_notify(inviter.id, 'invite_joined', uid,
        me_profile.username || ' joined Dogleg from your invite'
        || CASE WHEN EXISTS (SELECT 1 FROM public.follows
                             WHERE follower_id = inviter.id AND following_id = uid)
                THEN '' ELSE '. Follow them back?' END);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'status', status,
    'inviter', jsonb_build_object('id', inviter.id, 'username', inviter.username));
END;
$$;

-- What the app calls: the invite link this browser opened, and where it was
-- shared from. Two parts with NO default on the second, on purpose: a
-- default would make accept_invite('mark') match both versions, and Postgres
-- would refuse it as ambiguous.
CREATE OR REPLACE FUNCTION public.accept_invite(p_inviter_username text, p_channel text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.dogleg_accept_invite(p_inviter_username, p_channel);
END;
$$;

-- The original one-part version, for older copies of the app: the same
-- rules, no channel. (social_growth.sql made it. Re-running that file puts
-- its own copy back, which follows the same rules; run this file again
-- after it so there is one copy of the rules.)
CREATE OR REPLACE FUNCTION public.accept_invite(p_inviter_username text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.dogleg_accept_invite(p_inviter_username, NULL);
END;
$$;

INSERT INTO dogleg_tracking_report (item, result)
VALUES ('accept_invite', 'on: accept_invite(username, channel); accept_invite(username) still works');


-- ============================================================================
-- PART 3 — The invite saved in the sign-up details
-- ============================================================================

-- The inviter's username from sign-up details, or NULL. Sign-up details
-- (auth.users raw_user_meta_data) can be edited by the golfer themselves, so
-- they are treated as untrusted: only a string shaped like a real username
-- (3-20 letters, numbers, underscores) counts.
CREATE OR REPLACE FUNCTION public.dogleg_meta_username(p_value jsonb)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT p_value #>> '{}'
  WHERE jsonb_typeof(p_value) = 'string'
    AND (p_value #>> '{}') ~ '^[A-Za-z0-9_]{3,20}$'
$$;

-- For a signed-in golfer whose browser has no invite saved (they confirmed
-- their email somewhere else): applies the invite saved in THEIR OWN sign-up
-- details ({"invited_by": "mark", "invite_channel": "recap"}), with the same
-- rules as accept_invite. It acts at most once: as soon as this account has
-- a recorded invite (from here or from accept_invite), it only answers
-- already_recorded and follows no one, so unfollowing the inviter later
-- sticks. Accounts older than 30 days get expired (the same 30 days the app
-- keeps an invite in the browser).
-- Returns { status } plus accept_invite's inviter when it ran:
--   none              no usable invite in the sign-up details
--   expired           the account is older than 30 days
--   already_recorded  this account's invite was recorded before
--   followed | not_found | self   as accept_invite
CREATE OR REPLACE FUNCTION public.claim_signup_invite()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  meta jsonb;
  joined_at timestamptz;
  v_inviter text;
  v_channel text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  SELECT u.raw_user_meta_data, u.created_at INTO meta, joined_at
  FROM auth.users u WHERE u.id = uid;
  IF jsonb_typeof(meta) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;

  v_inviter := public.dogleg_meta_username(meta -> 'invited_by');
  IF v_inviter IS NULL THEN
    RETURN jsonb_build_object('status', 'none');
  END IF;
  v_channel := CASE WHEN jsonb_typeof(meta -> 'invite_channel') = 'string'
                    THEN public.dogleg_invite_channel(meta ->> 'invite_channel') END;

  joined_at := coalesce(joined_at, (SELECT created_at FROM public.profiles WHERE id = uid), now());
  IF joined_at < now() - interval '30 days' THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  -- Two tabs claiming at the same moment: the second waits, then sees the
  -- first one's referral
  PERFORM pg_advisory_xact_lock(hashtextextended('dogleg_claim_signup_invite:' || uid::text, 0));
  IF EXISTS (SELECT 1 FROM public.referrals WHERE invitee_id = uid) THEN
    RETURN jsonb_build_object('status', 'already_recorded');
  END IF;

  RETURN public.dogleg_accept_invite(v_inviter, v_channel);
END;
$$;

INSERT INTO dogleg_tracking_report (item, result)
VALUES ('signup invite', 'on: claim_signup_invite()');


-- ============================================================================
-- PART 4 — How each golfer found Dogleg
-- ============================================================================

-- One row per golfer, written once, by record_signup_attribution below.
--   source          worked out here from the rest (never taken from the app):
--                   round (opened a shared round), invite (a friend's invite
--                   link), ad (a Google ad click), campaign (a link with
--                   utm_ tags), website (another site linked to us), direct
--                   (none of these), unknown (eu_limited and no friend tags)
--   utm_*           the link's campaign tags, at most 100 characters each
--   ad_click        a Google ad click id was on the link (yes/no only; the
--                   id itself is never sent or stored)
--   referrer_host   the website that linked to us, its name only
--   landing_path    the first page opened, without the part after "?"
--   inviter         the friend's username: from an invite link, or the
--                   golfer who shared the round they opened (?via=)
--   channel         where in the app that link was shared from
--   via_round_code  the shared round's short code
--   eu_limited      only the friend tags were kept: an EEA, UK or Swiss
--                   visitor, or analytics turned off on the Privacy page
CREATE TABLE IF NOT EXISTS public.signup_attribution (
  user_id        uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  source         text NOT NULL,
  utm_source     text,
  utm_medium     text,
  utm_campaign   text,
  utm_term       text,
  utm_content    text,
  ad_click       boolean,
  referrer_host  text,
  landing_path   text,
  inviter        text,
  channel        text,
  via_round_code text,
  eu_limited     boolean NOT NULL DEFAULT false,
  recorded_at    timestamptz NOT NULL DEFAULT now()
);

-- The rules, kept up to date on every run (the table is new and small)
ALTER TABLE public.signup_attribution
  DROP CONSTRAINT IF EXISTS signup_attribution_source_check,
  ADD CONSTRAINT signup_attribution_source_check CHECK (
    source IN ('round', 'invite', 'ad', 'campaign', 'website', 'direct', 'unknown')),
  DROP CONSTRAINT IF EXISTS signup_attribution_channel_check,
  ADD CONSTRAINT signup_attribution_channel_check CHECK (
    channel IS NULL OR channel IN ('welcome', 'profile', 'search', 'feed', 'card', 'recap',
                                   'partner', 'share', 'postround', 'crew', 'newsletter')),
  DROP CONSTRAINT IF EXISTS signup_attribution_lengths_check,
  ADD CONSTRAINT signup_attribution_lengths_check CHECK (
    coalesce(length(utm_source), 0) <= 100 AND coalesce(length(utm_medium), 0) <= 100
    AND coalesce(length(utm_campaign), 0) <= 100 AND coalesce(length(utm_term), 0) <= 100
    AND coalesce(length(utm_content), 0) <= 100
    AND coalesce(length(referrer_host), 0) <= 253 AND coalesce(length(landing_path), 0) <= 200
    AND (inviter IS NULL OR inviter ~ '^[A-Za-z0-9_]{3,20}$')
    AND (via_round_code IS NULL OR via_round_code ~ '^[A-Za-z0-9-]{1,64}$')),
  DROP CONSTRAINT IF EXISTS signup_attribution_limited_check,
  ADD CONSTRAINT signup_attribution_limited_check CHECK (
    NOT eu_limited OR (utm_source IS NULL AND utm_medium IS NULL AND utm_campaign IS NULL
                       AND utm_term IS NULL AND utm_content IS NULL AND ad_click IS NULL
                       AND referrer_host IS NULL AND landing_path IS NULL));

CREATE INDEX IF NOT EXISTS signup_attribution_recorded_idx ON public.signup_attribution (recorded_at DESC);

-- Private: RLS on and no policies, no grants. The app writes it only through
-- record_signup_attribution; admins read it in the SQL editor.
ALTER TABLE public.signup_attribution ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_attribution FROM PUBLIC, anon, authenticated;

-- A text value from the record: only a JSON string counts; control
-- characters are removed, spaces trimmed, and it is cut to p_max characters.
-- NULL when nothing is left.
CREATE OR REPLACE FUNCTION public.dogleg_attr_text(p_value jsonb, p_max integer)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT nullif(btrim(left(btrim(regexp_replace(p_value #>> '{}', '[[:cntrl:]]', '', 'g')), p_max)), '')
  WHERE jsonb_typeof(p_value) = 'string'
$$;

-- Saves how the signed-in golfer found Dogleg, once. p_record is what the
-- app saved on their first visit (frontend/src/utils/firstVisit.js):
--   { utm_source, utm_medium, utm_campaign, utm_term, utm_content,
--     ad_click, referrer_host, landing_path, inviter, channel,
--     via_round_code, eu_limited }
-- Every value is checked here, whatever the app sent: wrong types, unknown
-- channels, values that aren't a username, round code, website name or
-- path are dropped; long text is cut. With eu_limited, only inviter,
-- channel and via_round_code are kept.
-- Returns { status } (+ source when recorded):
--   recorded | already_recorded | too_old (account over 14 days old) |
--   invalid (not a JSON object, or far too big) | waiting (no profile yet)
CREATE OR REPLACE FUNCTION public.record_signup_attribution(p_record jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  joined_at timestamptz;
  v_limited boolean;
  v_utm_source text;
  v_utm_medium text;
  v_utm_campaign text;
  v_utm_term text;
  v_utm_content text;
  v_ad_click boolean;
  v_referrer text;
  v_landing text;
  v_inviter text;
  v_channel text;
  v_round text;
  v_source text;
  inserted int := 0;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid) THEN
    RETURN jsonb_build_object('status', 'waiting');
  END IF;

  SELECT u.created_at INTO joined_at FROM auth.users u WHERE u.id = uid;
  joined_at := coalesce(joined_at, (SELECT created_at FROM public.profiles WHERE id = uid), now());
  -- An older account would write stale data (it signed up before the app
  -- saved anything)
  IF joined_at < now() - interval '14 days' THEN
    RETURN jsonb_build_object('status', 'too_old');
  END IF;

  IF jsonb_typeof(p_record) IS DISTINCT FROM 'object' OR octet_length(p_record::text) > 8192 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  IF EXISTS (SELECT 1 FROM public.signup_attribution WHERE user_id = uid) THEN
    RETURN jsonb_build_object('status', 'already_recorded');
  END IF;

  v_limited := coalesce(jsonb_typeof(p_record -> 'eu_limited') = 'boolean' AND (p_record ->> 'eu_limited')::boolean, false);

  -- The friend tags (kept for everyone: they credit the friend)
  v_inviter := public.dogleg_meta_username(p_record -> 'inviter');
  v_channel := CASE WHEN jsonb_typeof(p_record -> 'channel') = 'string'
                    THEN public.dogleg_invite_channel(p_record ->> 'channel') END;
  v_round := public.dogleg_attr_text(p_record -> 'via_round_code', 64);
  IF v_round IS NOT NULL AND v_round !~ '^[A-Za-z0-9-]{1,64}$' THEN
    v_round := NULL;
  END IF;

  -- Everything else, only when not limited
  IF NOT v_limited THEN
    v_utm_source := public.dogleg_attr_text(p_record -> 'utm_source', 100);
    v_utm_medium := public.dogleg_attr_text(p_record -> 'utm_medium', 100);
    v_utm_campaign := public.dogleg_attr_text(p_record -> 'utm_campaign', 100);
    v_utm_term := public.dogleg_attr_text(p_record -> 'utm_term', 100);
    v_utm_content := public.dogleg_attr_text(p_record -> 'utm_content', 100);
    v_ad_click := coalesce(jsonb_typeof(p_record -> 'ad_click') = 'boolean' AND (p_record ->> 'ad_click')::boolean, false);

    -- A website's name only (letters, digits, dots, hyphens), never ours
    v_referrer := lower(public.dogleg_attr_text(p_record -> 'referrer_host', 253));
    IF v_referrer IS NOT NULL AND (v_referrer !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'
                                   OR v_referrer IN ('dogleg.io', 'www.dogleg.io')) THEN
      v_referrer := NULL;
    END IF;

    -- A path on this site: starts with "/", no "?" or "#" part, no spaces
    v_landing := public.dogleg_attr_text(p_record -> 'landing_path', 200);
    IF v_landing IS NOT NULL AND v_landing !~ '^/[A-Za-z0-9/_.~%@:+-]*$' THEN
      v_landing := NULL;
    END IF;
  END IF;

  v_source := CASE
    WHEN v_round IS NOT NULL THEN 'round'
    WHEN v_inviter IS NOT NULL THEN 'invite'
    WHEN v_limited THEN 'unknown'
    WHEN v_ad_click THEN 'ad'
    WHEN coalesce(v_utm_source, v_utm_medium, v_utm_campaign, v_utm_term, v_utm_content) IS NOT NULL THEN 'campaign'
    WHEN v_referrer IS NOT NULL THEN 'website'
    ELSE 'direct'
  END;

  INSERT INTO public.signup_attribution (
    user_id, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
    ad_click, referrer_host, landing_path, inviter, channel, via_round_code, eu_limited)
  VALUES (
    uid, v_source, v_utm_source, v_utm_medium, v_utm_campaign, v_utm_term, v_utm_content,
    CASE WHEN v_limited THEN NULL ELSE coalesce(v_ad_click, false) END,
    v_referrer, v_landing, v_inviter, v_channel, v_round, v_limited)
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;

  IF inserted = 0 THEN
    RETURN jsonb_build_object('status', 'already_recorded');
  END IF;
  RETURN jsonb_build_object('status', 'recorded', 'source', v_source);
END;
$$;

INSERT INTO dogleg_tracking_report (item, result)
SELECT 'signup attribution', 'on: record_signup_attribution(record); ' || count(*) || ' golfer(s) recorded so far'
FROM public.signup_attribution;


-- ============================================================================
-- PART 5 — Who may call what
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.dogleg_invite_channel(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_accept_invite(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_meta_username(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_attr_text(jsonb, integer) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.accept_invite(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_invite(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_signup_invite() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_signup_attribution(jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invite(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_invite() TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_signup_attribution(jsonb) TO authenticated;

INSERT INTO dogleg_tracking_report (item, result) VALUES ('done', 'growth_tracking.sql applied');

COMMIT;

SELECT item, result FROM dogleg_tracking_report ORDER BY n;
