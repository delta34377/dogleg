-- ============================================================================
-- Dogleg — Social growth (2026-11): newsletter opt-in, onboarding starter
-- follows, invite tracking
-- ============================================================================
-- WHAT THIS ADDS
--   1. NEWSLETTER OPT-IN that you can actually use later.
--      * public.email_preferences: one private row per user (only they can
--        read it) with their choice, when they opted in and where (sign-up,
--        onboarding, profile settings). Replaces profiles.wants_newsletter,
--        which every signed-in user could read.
--      * Every "yes" already given (the old sign-up box, kept in
--        profiles.wants_newsletter and in the sign-up details) is copied in,
--        and profiles.wants_newsletter is then emptied. A trigger keeps
--        catching it, so the live app keeps working until the new one ships.
--      * set_newsletter_opt_in(on/off, source): the app's only way to change
--        it. claim_signup_newsletter(): picks up the sign-up box after the
--        first sign-in.
--      * get_newsletter_subscribers_admin(): the list to import into an email
--        tool (admins only), used by the admin "Newsletter" page.
--        get_newsletter_optouts_admin(): who to unsubscribe in that tool
--        before each send (importing a new list never removes anyone).
--   2. STARTER FOLLOWS for brand-new accounts: get_starter_follows(lat, lng)
--      ranks golfers worth following (your picks, golfers who play near the
--      new user, popular and active golfers) for the welcome screen.
--      set_featured_golfers_admin(usernames) / get_onboarding_settings_admin()
--      let you pick the "Dogleg picks" (stored in app_settings 'onboarding').
--   3. INVITE TRACKING: public.referrals records who brought whom.
--      accept_invite(username) is called by a new account that opened a
--      friend's invite link: the new golfer follows the inviter, and the
--      inviter gets an "x joined Dogleg from your invite. Follow them back?"
--      notification (following back is the inviter's own choice).
--      get_referral_stats(user) gives the count ("brought 3 golfers").
--   4. ROUND NOTIFICATIONS: when a golfer posts a round, their followers hear
--      about a big moment ("mark broke 90 for the first time ...", a personal
--      best, a first round), and otherwise their mutual follows get "mark
--      posted a round: 84 at ...". Never for private or hidden rounds, banned
--      golfers, or rounds played more than 7 days ago; at most one every 12
--      hours per golfer per friend. A new golfer's first round that wasn't
--      typed in after the fact gets the first-round welcome, even when they
--      entered older rounds first (December 2026; the one "entered after
--      the fact" rule, dogleg_round_backdated, is shared with
--      weekly_card.sql).
--   5. @MENTIONS AND REPLIES in comments: "@mark" in a comment tells mark,
--      and earlier commenters on the round hear that someone else commented.
--      These notifications disappear again if the round or comment is later
--      hidden or made private, or the golfer is banned.
--   6. "PLAYED WITH": tag the people you played with on a round (Dogleg
--      golfers you follow or who follow you, or just a friend's name). A
--      tagged golfer hears "mark played with you at ... Log your score from
--      the round →", and when they do, the two rounds are linked ("Played
--      with sam (88)"). Table public.round_partners; set_round_partners,
--      link_partner_round, get_round_partners, get_recent_partners.
--      (December 2026) Those messages go out only for a round played in
--      the last 7 days and posted within 7 days of playing it; older or
--      typed-in-later rounds are still tagged and linked, quietly. When
--      "logged their score" goes out, the "x posted a round" note about the
--      same round is taken back, so it is one message, not two. A friend's
--      name taken off a round from its claim link (claim_links.sql) can't
--      be typed on that round again (public.round_name_removals). A friend
--      who claimed their name stays on the round when an app that loaded
--      the list before the claim saves it with the typed name. A friend who
--      claimed a name and was then taken off the round by its golfer can't
--      claim a name on that round again (public.round_claim_blocks); one
--      who took themselves off it leaves their name off it too. Either way
--      the follow the claim made for the round's golfer is taken back,
--      unless the friend is still on another of his rounds or he followed
--      them again himself (dogleg_undo_claim_follow).
--   7. THE DOGLEG CUP: get_weekly_cup(time zone), this week's board of you
--      and the golfers you follow, by best Dogleg Score, plus last week's
--      winner.
--   8. "YOUR 2026 ON DOGLEG": get_year_recap(year), the signed-in golfer's
--      year in review (rounds, best round, handicap then and now, birdies,
--      biggest fan, playing partner, badges) for the story at /recap.
--
-- HOW TO RUN (details, checks and rollback: database/README.md)
--   Run it AFTER security_hardening.sql. Supabase dashboard -> SQL Editor ->
--   New query -> paste this ENTIRE file -> Run. One transaction: if anything
--   fails, NOTHING changes. Safe to re-run. It ends with a small report.
--   You do NOT need to re-run security_hardening.sql afterwards: this file
--   adds no columns to profiles/rounds/comments and locks its own functions.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_growth_report;
CREATE TEMP TABLE dogleg_growth_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place
DO $prereq$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.dogleg_is_banned(uuid)') IS NULL THEN
    RAISE EXCEPTION 'social_growth.sql: nothing was changed. Run database/admin_stats_engine.sql and database/security_hardening.sql first, then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 0 — Notification types
--   The new notification kinds below are written only by this file's
--   SECURITY DEFINER functions. If production's notifications table has a
--   CHECK constraint on "type" that only allows the old three, it is
--   replaced with one that also allows the new kinds. Every new notification
--   is also written inside its own error guard, so a notification problem
--   can never block the follow, invite or round it is about.
-- ============================================================================

DO $types$
DECLARE
  c record;
  dropped text[] := ARRAY[]::text[];
  known_types text := $t$('reaction', 'comment', 'follow', 'invite_joined', 'welcome',
    'friend_round', 'milestone', 'mention', 'reply', 'partner_tag', 'leaderboard',
    'invite_first_round')$t$;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.notifications'::regclass
      AND con.contype = 'c'
      AND con.conname <> 'dogleg_notifications_type_check'
      AND pg_get_constraintdef(con.oid) ~* '\mtype\M'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', c.conname);
    dropped := dropped || c.conname::text;
  END LOOP;

  IF cardinality(dropped) > 0 THEN
    ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS dogleg_notifications_type_check;
    -- NOT VALID: rows that already exist are not re-checked
    EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT dogleg_notifications_type_check CHECK (type IN '
            || known_types || ') NOT VALID';
    INSERT INTO dogleg_growth_report (item, result)
    VALUES ('notification types', 'widened the old check (' || array_to_string(dropped, ', ') || ') to allow the new kinds');
  ELSIF EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.notifications'::regclass
                  AND conname = 'dogleg_notifications_type_check') THEN
    -- A re-run: keep ours, with the current list
    ALTER TABLE public.notifications DROP CONSTRAINT dogleg_notifications_type_check;
    EXECUTE 'ALTER TABLE public.notifications ADD CONSTRAINT dogleg_notifications_type_check CHECK (type IN '
            || known_types || ') NOT VALID';
    INSERT INTO dogleg_growth_report (item, result) VALUES ('notification types', 'ok (list refreshed)');
  ELSE
    INSERT INTO dogleg_growth_report (item, result) VALUES ('notification types', 'ok (no restriction on type)');
  END IF;
END $types$;

-- One place that writes a notification for this file's features. Never
-- raises: a failed notification is logged as a warning and skipped.
-- Returns true only when a notification was really written. (Since
-- claim_links.sql, a golfer can switch a kind of notification off in
-- Profile; the notifications table then quietly skips it, and this says
-- false.)
CREATE OR REPLACE FUNCTION public.dogleg_notify(
  p_user_id uuid, p_type text, p_actor_id uuid, p_message text,
  p_round_id uuid DEFAULT NULL, p_comment_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_user_id = p_actor_id THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications (user_id, type, actor_id, round_id, comment_id, message)
  VALUES (p_user_id, p_type, p_actor_id, p_round_id, p_comment_id, p_message);
  RETURN FOUND;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'dogleg_notify: % notification for % skipped: %', p_type, p_user_id, SQLERRM;
  RETURN false;
END;
$$;


-- Text to uuid, or NULL when it isn't one (never raises)
CREATE OR REPLACE FUNCTION public.dogleg_uuid_or_null(p text)
RETURNS uuid
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              THEN p::uuid END
$$;


-- ============================================================================
-- PART 1 — Newsletter opt-in
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.email_preferences (
  -- auth.users, not profiles: the profiles trigger below writes this row
  -- BEFORE the profile row itself exists
  user_id                 uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  newsletter              boolean NOT NULL DEFAULT false,
  newsletter_source       text,         -- signup | onboarding | settings | backfill
  newsletter_opted_in_at  timestamptz,  -- the latest "yes" (proof of consent)
  newsletter_opted_out_at timestamptz,  -- the latest "no"
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.email_preferences ENABLE ROW LEVEL SECURITY;
-- Read your own row; nobody writes it directly (only the functions below)
REVOKE ALL ON public.email_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.email_preferences TO authenticated;
DROP POLICY IF EXISTS email_preferences_select_own ON public.email_preferences;
CREATE POLICY email_preferences_select_own ON public.email_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- "Did this person tick the box at sign-up?" (the sign-up form stores it in
-- the account's details as wants_newsletter: true)
CREATE OR REPLACE FUNCTION public.dogleg_signup_wanted_newsletter(p_meta jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT lower(coalesce(p_meta ->> 'wants_newsletter', '')) IN ('true', 't', '1', 'yes')
$$;

-- Turn the newsletter on or off for the signed-in user
CREATE OR REPLACE FUNCTION public.set_newsletter_opt_in(p_opt_in boolean, p_source text DEFAULT 'settings')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  src text := CASE WHEN p_source IN ('signup', 'onboarding', 'settings') THEN p_source ELSE 'settings' END;
  saved public.email_preferences;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to change your email preferences' USING ERRCODE = '42501';
  END IF;
  IF p_opt_in IS NULL THEN
    RAISE EXCEPTION 'Choose on or off' USING ERRCODE = '22004';
  END IF;

  INSERT INTO public.email_preferences AS e
    (user_id, newsletter, newsletter_source, newsletter_opted_in_at, newsletter_opted_out_at)
  VALUES (uid, p_opt_in, src,
          CASE WHEN p_opt_in THEN now() END,
          CASE WHEN NOT p_opt_in THEN now() END)
  ON CONFLICT (user_id) DO UPDATE SET
    newsletter = EXCLUDED.newsletter,
    newsletter_source = CASE WHEN EXCLUDED.newsletter AND NOT e.newsletter
                             THEN EXCLUDED.newsletter_source ELSE e.newsletter_source END,
    newsletter_opted_in_at = CASE WHEN EXCLUDED.newsletter AND NOT e.newsletter
                                  THEN now() ELSE e.newsletter_opted_in_at END,
    newsletter_opted_out_at = CASE WHEN NOT EXCLUDED.newsletter AND e.newsletter
                                   THEN now() ELSE e.newsletter_opted_out_at END,
    updated_at = now()
  RETURNING * INTO saved;

  RETURN jsonb_build_object('newsletter', saved.newsletter, 'opted_in_at', saved.newsletter_opted_in_at);
END;
$$;

-- After the first sign-in: if the sign-up box was ticked and no choice has
-- been saved yet, save it. Any choice made since (even "off") wins.
CREATE OR REPLACE FUNCTION public.claim_signup_newsletter()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  wanted boolean := false;
  current_choice boolean;
  signed_up_at timestamptz;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  SELECT newsletter INTO current_choice FROM public.email_preferences WHERE user_id = uid;
  IF FOUND THEN
    RETURN jsonb_build_object('newsletter', current_choice, 'decided', true, 'claimed', false);
  END IF;

  SELECT public.dogleg_signup_wanted_newsletter(u.raw_user_meta_data), u.created_at
    INTO wanted, signed_up_at
  FROM auth.users u WHERE u.id = uid;

  IF NOT coalesce(wanted, false) THEN
    RETURN jsonb_build_object('newsletter', false, 'decided', false, 'claimed', false);
  END IF;

  INSERT INTO public.email_preferences (user_id, newsletter, newsletter_source, newsletter_opted_in_at)
  VALUES (uid, true, 'signup', coalesce(signed_up_at, now()))
  ON CONFLICT (user_id) DO NOTHING;

  RETURN jsonb_build_object('newsletter', true, 'decided', true, 'claimed', true);
END;
$$;

-- The old sign-up flow (and anything else) still writes
-- profiles.wants_newsletter = true. Move that "yes" into email_preferences
-- and keep the readable profiles copy empty. An earlier saved choice wins.
CREATE OR REPLACE FUNCTION public.dogleg_capture_profile_newsletter()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.wants_newsletter IS TRUE THEN
    BEGIN
      INSERT INTO public.email_preferences (user_id, newsletter, newsletter_source, newsletter_opted_in_at)
      SELECT NEW.id, true, 'signup', now()
      WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = NEW.id)
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'newsletter choice for % not copied: %', NEW.id, SQLERRM;
    END;
    NEW.wants_newsletter := false;
  END IF;
  RETURN NEW;
END;
$$;

DO $trg$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute
             WHERE attrelid = 'public.profiles'::regclass
               AND attname = 'wants_newsletter' AND attnum > 0 AND NOT attisdropped) THEN
    DROP TRIGGER IF EXISTS trg_dogleg_capture_profile_newsletter ON public.profiles;
    CREATE TRIGGER trg_dogleg_capture_profile_newsletter
      BEFORE INSERT OR UPDATE OF wants_newsletter ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.dogleg_capture_profile_newsletter();
  END IF;
END $trg$;

-- Copy every "yes" already given, then empty the readable copy. Every run.
DO $backfill$
DECLARE
  has_col boolean := EXISTS (SELECT 1 FROM pg_attribute
                             WHERE attrelid = 'public.profiles'::regclass
                               AND attname = 'wants_newsletter' AND attnum > 0 AND NOT attisdropped);
  copied int := 0;
  cleared int := 0;
BEGIN
  IF has_col THEN
    EXECUTE $q$
      INSERT INTO public.email_preferences (user_id, newsletter, newsletter_source, newsletter_opted_in_at)
      SELECT u.id, true, 'signup', coalesce(u.created_at, now())
      FROM auth.users u
      LEFT JOIN public.profiles p ON p.id = u.id
      WHERE p.wants_newsletter IS TRUE
         OR public.dogleg_signup_wanted_newsletter(u.raw_user_meta_data)
      ON CONFLICT (user_id) DO NOTHING$q$;
    GET DIAGNOSTICS copied = ROW_COUNT;
    EXECUTE 'UPDATE public.profiles SET wants_newsletter = false WHERE wants_newsletter IS TRUE';
    GET DIAGNOSTICS cleared = ROW_COUNT;
  ELSE
    INSERT INTO public.email_preferences (user_id, newsletter, newsletter_source, newsletter_opted_in_at)
    SELECT u.id, true, 'signup', coalesce(u.created_at, now())
    FROM auth.users u
    WHERE public.dogleg_signup_wanted_newsletter(u.raw_user_meta_data)
    ON CONFLICT (user_id) DO NOTHING;
    GET DIAGNOSTICS copied = ROW_COUNT;
  END IF;

  INSERT INTO dogleg_growth_report (item, result)
  VALUES ('newsletter sign-ups copied in', copied || ' new this run; '
          || (SELECT count(*) FROM public.email_preferences WHERE newsletter) || ' subscribed in total'),
         ('newsletter choice removed from public profiles', cleared || ' cleared');
END $backfill$;

-- The subscriber list, for importing into an email tool. Admins only.
-- email_confirmed: false for an email sign-up that never clicked the
-- confirmation link (leave those out of a send).
CREATE OR REPLACE FUNCTION public.get_newsletter_subscribers_admin()
RETURNS TABLE (
  email text, username text, full_name text,
  subscribed_at timestamptz, source text, email_confirmed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  RETURN QUERY
  SELECT u.email::text, p.username, p.full_name,
         e.newsletter_opted_in_at, e.newsletter_source,
         -- (read through to_jsonb: the column exists in Supabase, not in every copy)
         coalesce((to_jsonb(u) ->> 'email_confirmed_at') IS NOT NULL
                  OR (to_jsonb(u) ->> 'confirmed_at') IS NOT NULL, false)
  FROM public.email_preferences e
  JOIN auth.users u ON u.id = e.user_id
  LEFT JOIN public.profiles p ON p.id = e.user_id
  WHERE e.newsletter
    AND u.email IS NOT NULL AND u.email <> ''
    AND NOT coalesce(p.is_banned, false)
  ORDER BY e.newsletter_opted_in_at NULLS LAST, u.email;
END;
$$;

-- Who must come OFF the email tool's list. Importing a fresh subscriber
-- list into an email tool (Buttondown, Beehiiv, Mailchimp...) only adds and
-- updates people: someone missing from the new file stays subscribed there.
-- So before each send, unsubscribe these emails in the tool:
--   reason 'opted_out': switched the newsletter off in the app (opted_out_at
--                       is when; p_since keeps only those since a date)
--   reason 'banned':    still said yes, but banned, so left out of
--                       get_newsletter_subscribers_admin (always listed)
-- Admins only.
CREATE OR REPLACE FUNCTION public.get_newsletter_optouts_admin(p_since timestamptz DEFAULT NULL)
RETURNS TABLE (email text, username text, opted_out_at timestamptz, reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  RETURN QUERY
  SELECT u.email::text, p.username, e.newsletter_opted_out_at,
         CASE WHEN e.newsletter THEN 'banned' ELSE 'opted_out' END
  FROM public.email_preferences e
  JOIN auth.users u ON u.id = e.user_id
  LEFT JOIN public.profiles p ON p.id = e.user_id
  WHERE u.email IS NOT NULL AND u.email <> ''
    AND ((NOT e.newsletter AND e.newsletter_opted_out_at IS NOT NULL
          AND (p_since IS NULL OR e.newsletter_opted_out_at >= p_since))
         OR (e.newsletter AND coalesce(p.is_banned, false)))
  ORDER BY e.newsletter_opted_out_at DESC NULLS LAST, u.email;
END;
$$;


-- ============================================================================
-- PART 2 — Starter follows (the welcome screen) and the "Dogleg picks"
-- ============================================================================

-- Who brought whom to Dogleg (written by accept_invite in PART 3; read here
-- to put a new golfer's inviter's circle first)
CREATE TABLE IF NOT EXISTS public.referrals (
  invitee_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  inviter_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referrals_not_self CHECK (invitee_id <> inviter_id)
);
CREATE INDEX IF NOT EXISTS referrals_inviter_idx ON public.referrals (inviter_id, created_at DESC);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.referrals TO authenticated;
DROP POLICY IF EXISTS referrals_select_own ON public.referrals;
CREATE POLICY referrals_select_own ON public.referrals
  FOR SELECT TO authenticated USING (inviter_id = auth.uid() OR invitee_id = auth.uid());

-- Golfers worth following for the signed-in user, best first, as a jsonb
-- array of { id, username, full_name, avatar_url, reason, reason_type,
-- rounds_30d, followers, miles, last_round: {...} }.
--   reason_type: circle (a golfer someone you follow plays with: they follow
--   each other; your inviter's circle comes first of all) | featured (your
--   picks) | near (posted at a course within 30 miles of p_lat/p_lng) |
--   popular | active
-- Never the user, people they already follow, banned users or accounts
-- without a username. Runs with the caller's rights, so the usual privacy
-- rules apply too (other people's private rounds are never read).
CREATE OR REPLACE FUNCTION public.get_starter_follows(
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
WITH me AS (
  SELECT coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) AS id
),
params AS (
  SELECT greatest(1, least(coalesce(p_limit, 20), 50)) AS n,
         CASE WHEN p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180 THEN p_lat END AS lat,
         CASE WHEN p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180 THEN p_lng END AS lng
),
featured AS (
  SELECT x.id, min(x.ord) AS ord
  FROM (
    -- (inline, not dogleg_uuid_or_null: this function runs as the caller,
    -- who may not call dogleg_* helpers)
    SELECT CASE WHEN f.fid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN f.fid::uuid END AS id, f.ord
    FROM public.app_settings s
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(s.value -> 'featuredUserIds') = 'array'
           THEN s.value -> 'featuredUserIds' ELSE '[]'::jsonb END) WITH ORDINALITY AS f(fid, ord)
    WHERE s.key = 'onboarding') x
  WHERE x.id IS NOT NULL
  GROUP BY x.id
),
visible AS (
  SELECT r.id, r.user_id, r.course_id, r.course_name, r.club_name, r.total_score,
         r.holes_played, r.dogleg_score, r.photo_url, r.played_at, r.created_at
  FROM public.rounds r
  WHERE r.user_id <> (SELECT id FROM me)
    AND NOT coalesce(r.is_deleted, false)
    AND NOT coalesce(r.is_private, false)
    AND r.created_at > now() - interval '365 days'
),
recent AS (
  SELECT * FROM visible WHERE created_at > now() - interval '90 days'
),
nearby_clubs AS (
  SELECT cl.club_id,
         3958.8 * 2 * asin(least(1, sqrt(
           power(sin(radians(cl.latitude::float8 - pa.lat) / 2), 2)
           + cos(radians(pa.lat)) * cos(radians(cl.latitude::float8))
           * power(sin(radians(cl.longitude::float8 - pa.lng) / 2), 2)))) AS miles
  FROM public.clubs cl, params pa
  WHERE pa.lat IS NOT NULL
    AND cl.latitude IS NOT NULL AND cl.longitude IS NOT NULL
    AND abs(cl.latitude::float8 - pa.lat) <= 0.5
    AND abs(cl.longitude::float8 - pa.lng) <= 30.0 / (69.17 * greatest(cos(radians(pa.lat)), 0.2))
),
near AS (
  SELECT v.user_id,
         min(nc.miles) AS miles,
         (array_agg(coalesce(nullif(btrim(v.club_name), ''), nullif(btrim(v.course_name), ''))
                    ORDER BY nc.miles, v.created_at DESC))[1] AS place
  FROM visible v
  JOIN public.courses co ON co.course_id = v.course_id
  JOIN nearby_clubs nc ON nc.club_id = co.club_id
  WHERE nc.miles <= 30
  GROUP BY v.user_id
),
activity AS (
  SELECT user_id,
         count(*) FILTER (WHERE created_at > now() - interval '30 days') AS rounds_30d,
         count(*) AS rounds_90d,
         count(*) FILTER (WHERE coalesce(photo_url, '') <> '') AS photo_rounds,
         max(created_at) AS last_posted_at
  FROM recent
  GROUP BY user_id
),
-- The circle of the people you follow: golfers who follow one of them AND
-- are followed back by them. A new golfer usually follows just their
-- inviter, so this is the inviter's own golf group.
my_follows AS (
  SELECT fo.following_id AS id
  FROM public.follows fo
  JOIN public.profiles pf ON pf.id = fo.following_id AND NOT coalesce(pf.is_banned, false)
  WHERE fo.follower_id = (SELECT id FROM me)
  LIMIT 200
),
my_inviter AS (
  SELECT inviter_id AS id FROM public.referrals WHERE invitee_id = (SELECT id FROM me)
),
circle AS (
  SELECT out_f.following_id AS user_id,
         count(DISTINCT mf.id) AS links,
         bool_or(mf.id IN (SELECT id FROM my_inviter)) AS via_inviter,
         (array_agg(pv.username ORDER BY (mf.id IN (SELECT id FROM my_inviter)) DESC, pv.username))[1] AS via
  FROM my_follows mf
  JOIN public.follows out_f ON out_f.follower_id = mf.id
  JOIN public.follows back_f ON back_f.follower_id = out_f.following_id AND back_f.following_id = mf.id
  JOIN public.profiles pv ON pv.id = mf.id
  WHERE out_f.following_id <> (SELECT id FROM me)
  GROUP BY out_f.following_id
),
buzz AS (
  SELECT rc.user_id, count(*) AS interactions
  FROM recent rc
  JOIN (SELECT round_id, user_id FROM public.reactions
        UNION ALL
        SELECT round_id, user_id FROM public.comments WHERE NOT coalesce(is_deleted, false)) x
    ON x.round_id = rc.id AND x.user_id <> rc.user_id
  GROUP BY rc.user_id
),
cand AS (
  SELECT p.id, p.username, p.full_name, p.avatar_url,
         f.ord AS featured_ord,
         n.miles, n.place,
         coalesce(a.rounds_30d, 0) AS rounds_30d,
         coalesce(a.rounds_90d, 0) AS rounds_90d,
         coalesce(a.photo_rounds, 0) AS photo_rounds,
         a.last_posted_at,
         coalesce(b.interactions, 0) AS interactions,
         coalesce(ci.links, 0) AS circle_links,
         coalesce(ci.via_inviter, false) AS via_inviter,
         ci.via AS circle_via
  FROM public.profiles p
  LEFT JOIN featured f ON f.id = p.id
  LEFT JOIN circle ci ON ci.user_id = p.id
  LEFT JOIN near n ON n.user_id = p.id
  LEFT JOIN activity a ON a.user_id = p.id
  LEFT JOIN buzz b ON b.user_id = p.id
  WHERE p.id <> (SELECT id FROM me)
    AND NOT EXISTS (SELECT 1 FROM public.follows fo
                    WHERE fo.follower_id = (SELECT id FROM me) AND fo.following_id = p.id)
    AND p.username IS NOT NULL AND btrim(p.username) <> ''
    AND NOT coalesce(p.is_banned, false)
    AND (f.id IS NOT NULL OR n.user_id IS NOT NULL OR a.user_id IS NOT NULL OR ci.user_id IS NOT NULL)
),
scored AS (
  SELECT c.*,
         (SELECT count(*) FROM public.follows fo WHERE fo.following_id = c.id) AS followers,
         CASE WHEN c.via_inviter THEN 1500 ELSE 0 END
         + CASE WHEN c.circle_links > 0 THEN 400 + 40 * least(c.circle_links - 1, 5) ELSE 0 END
         + CASE WHEN c.featured_ord IS NOT NULL THEN 1000 - least(c.featured_ord, 100) ELSE 0 END
         + CASE WHEN c.miles IS NOT NULL THEN 300 + greatest(0, 30 - c.miles) * 2 ELSE 0 END
         + least(c.interactions, 50) * 3
         + least(c.rounds_30d, 10) * 8
         + least(c.photo_rounds, 10) * 4
         + CASE WHEN c.last_posted_at > now() - interval '7 days' THEN 20 ELSE 0 END AS score
  FROM cand c
),
ranked AS (
  SELECT s.*,
         CASE
           WHEN s.via_inviter THEN 'circle'
           WHEN s.miles IS NOT NULL THEN 'near'
           WHEN s.circle_links > 0 THEN 'circle'
           WHEN s.featured_ord IS NOT NULL THEN 'featured'
           WHEN s.interactions >= 5 THEN 'popular'
           ELSE 'active'
         END AS reason_type
  FROM scored s
  ORDER BY s.score DESC, s.last_posted_at DESC NULLS LAST, s.id
  LIMIT (SELECT n FROM params)
)
SELECT coalesce(jsonb_agg(
  jsonb_build_object(
    'id', r.id,
    'username', r.username,
    'full_name', r.full_name,
    'avatar_url', r.avatar_url,
    'reason_type', r.reason_type,
    'reason', CASE r.reason_type
                WHEN 'circle' THEN coalesce('Friends with @' || r.circle_via, 'Friends with people you follow')
                WHEN 'near' THEN coalesce('Plays near you · ' || r.place, 'Plays near you')
                WHEN 'featured' THEN 'Dogleg pick'
                WHEN 'popular' THEN 'Popular on Dogleg'
                ELSE CASE WHEN r.rounds_30d >= 2 THEN 'Posts often' ELSE 'Active on Dogleg' END
              END,
    'rounds_30d', r.rounds_30d,
    'followers', r.followers,
    'miles', CASE WHEN r.miles IS NOT NULL THEN round(r.miles::numeric, 1) END,
    'last_round', (
      SELECT jsonb_build_object(
               'id', v.id, 'course_name', v.course_name, 'club_name', v.club_name,
               'total_score', v.total_score, 'holes_played', v.holes_played,
               'dogleg_score', v.dogleg_score, 'played_at', v.played_at,
               'photo_url', nullif(v.photo_url, ''))
      FROM visible v
      WHERE v.user_id = r.id
      ORDER BY v.created_at DESC
      LIMIT 1)
  )
  ORDER BY r.score DESC, r.last_posted_at DESC NULLS LAST, r.id), '[]'::jsonb)
FROM ranked r;
$$;

-- The current "Dogleg picks", for the admin page
CREATE OR REPLACE FUNCTION public.get_onboarding_settings_admin()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids jsonb;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  SELECT CASE WHEN jsonb_typeof(value -> 'featuredUserIds') = 'array'
              THEN value -> 'featuredUserIds' ELSE '[]'::jsonb END
    INTO ids
  FROM public.app_settings WHERE key = 'onboarding';

  RETURN jsonb_build_object('featured', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username,
                                        'full_name', p.full_name, 'avatar_url', p.avatar_url,
                                        'is_banned', coalesce(p.is_banned, false))
                     ORDER BY f.ord)
    FROM jsonb_array_elements_text(coalesce(ids, '[]'::jsonb)) WITH ORDINALITY AS f(fid, ord)
    JOIN public.profiles p ON p.id = public.dogleg_uuid_or_null(f.fid)), '[]'::jsonb));
END;
$$;

-- Replace the "Dogleg picks" with these usernames (in this order; at most
-- 20). Unknown usernames are reported back and skipped.
CREATE OR REPLACE FUNCTION public.set_featured_golfers_admin(p_usernames text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids jsonb;
  missing text[];
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin access required';
  END IF;

  WITH wanted AS (
    SELECT lower(btrim(regexp_replace(u, '^@', ''))) AS uname, min(ord) AS ord
    FROM unnest(coalesce(p_usernames, ARRAY[]::text[])) WITH ORDINALITY AS t(u, ord)
    WHERE btrim(coalesce(u, '')) <> ''
    GROUP BY 1
  ),
  matched AS (
    SELECT w.uname, w.ord, p.id
    FROM wanted w
    LEFT JOIN LATERAL (
      SELECT id FROM public.profiles
      WHERE lower(username) = w.uname
      ORDER BY (username = w.uname) DESC
      LIMIT 1) p ON true
  )
  SELECT coalesce((SELECT jsonb_agg(to_jsonb(id::text) ORDER BY ord)
                   FROM (SELECT DISTINCT ON (id) id, ord FROM matched WHERE id IS NOT NULL
                         ORDER BY id, ord) d), '[]'::jsonb),
         coalesce((SELECT array_agg(uname ORDER BY ord) FROM matched WHERE id IS NULL), ARRAY[]::text[])
    INTO ids, missing;

  IF jsonb_array_length(ids) > 20 THEN
    RAISE EXCEPTION 'At most 20 Dogleg picks' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.app_settings AS s (key, value)
  VALUES ('onboarding', jsonb_build_object('featuredUserIds', ids))
  ON CONFLICT (key) DO UPDATE
    SET value = coalesce(s.value, '{}'::jsonb) || jsonb_build_object('featuredUserIds', ids);

  RETURN public.get_onboarding_settings_admin() || jsonb_build_object('not_found', to_jsonb(missing));
END;
$$;


-- ============================================================================
-- PART 3 — Invite tracking
-- ============================================================================

-- (public.referrals itself is created at the start of PART 2, which reads it)

-- A new account that opened @p_inviter_username's invite link. The new
-- golfer follows the inviter; the referral is recorded (once per account,
-- and only for accounts under 30 days old, the same 30 days the app
-- remembers an invite) and the inviter is told, with a "Follow them back?"
-- when they don't follow the new golfer yet.
-- The inviter is NOT made to follow anyone. An invite link is just
-- /join/<username>, so anyone can open one for any golfer (or call this
-- with any username): following back must be the inviter's own tap, or
-- throwaway accounts could make any golfer follow them and then reach them
-- with every round they post.
-- Returns { status, inviter: {id, username} }:
--   followed          the referral was recorded now
--   already_recorded  this account's referral was recorded earlier
--   too_old           an older account opened someone's link: they just follow
--   not_found | self  nothing done
CREATE OR REPLACE FUNCTION public.accept_invite(p_inviter_username text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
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
    INSERT INTO public.referrals (invitee_id, inviter_id)
    VALUES (uid, inviter.id)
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

-- How many golfers someone has brought to Dogleg. For your own account it
-- also lists the most recent ones (other people only see the count).
CREATE OR REPLACE FUNCTION public.get_referral_stats(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target uuid := coalesce(p_user_id, auth.uid());
  total int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF target IS NULL THEN
    RETURN jsonb_build_object('count', 0);
  END IF;

  SELECT count(*) INTO total
  FROM public.referrals r
  JOIN public.profiles p ON p.id = r.invitee_id
  WHERE r.inviter_id = target AND NOT coalesce(p.is_banned, false);

  IF target <> auth.uid() THEN
    RETURN jsonb_build_object('count', total);
  END IF;

  RETURN jsonb_build_object('count', total, 'recent', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'username', x.username,
                                        'avatar_url', x.avatar_url, 'joined_at', x.created_at)
                     ORDER BY x.created_at DESC)
    FROM (SELECT p.id, p.username, p.avatar_url, r.created_at
          FROM public.referrals r
          JOIN public.profiles p ON p.id = r.invitee_id
          WHERE r.inviter_id = target AND NOT coalesce(p.is_banned, false)
          ORDER BY r.created_at DESC
          LIMIT 10) x), '[]'::jsonb));
END;
$$;


-- ============================================================================
-- PART 4 — Tell friends when a round is posted
--   A trigger runs after every new round:
--   * A big moment goes to ALL the golfer's followers, one notification
--     each, naming the best one ('milestone'):
--       "mark broke 90 for the first time at Torrey Pines. Send congrats 🎉"
--       "mark shot a personal best: 84 at Torrey Pines"
--       "mark posted their first round on Dogleg. Give them a welcome 👋"
--     (also: best round vs par, most birdies, course PR, round #10/25/50...)
--   * Any other round goes to MUTUAL follows only, the golfer's actual
--     friends ('friend_round'): "mark posted a round: 84 at Torrey Pines"
--     ("posted 9 holes: 42 at ..." for a nine).
--   Nothing at all for a private or hidden round, a banned golfer, a golfer
--   without a username, or a round played more than 7 days ago (someone
--   typing in last month's rounds must not flood their friends). A friend
--   hears from the same golfer at most once every 12 hours, and one round
--   reaches at most 500 people. A problem here never stops the round posting.
--   The first round a new golfer (first 30 days) posts that wasn't typed
--   in after the fact is their "first round" for their followers: rounds
--   entered from weeks ago never reached anyone, so a golfer who first adds
--   their recent rounds still gets the "posted their first round" welcome
--   when they post one they just played.
-- ============================================================================

-- ENTERED AFTER THE FACT ("backdated"): a round played more than 7 days
-- before it was posted. The one place this rule lives: the notifications
-- below and the Weekly Card's new-golfer rules (weekly_card.sql) both use
-- it. p_played_on is the round's played_at::date; p_posted_at is when it
-- was posted (its created_at, or now() while it is being posted), counted
-- as a UTC date like the rest of the server. NULL when either is unknown.
CREATE OR REPLACE FUNCTION public.dogleg_round_backdated(p_played_on date, p_posted_at timestamptz)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT p_played_on < (p_posted_at AT TIME ZONE 'UTC')::date - 7
$$;

-- A golfer's notifications, newest first. The notification tray reads them
-- this way, and the "already told them recently?" checks below do too.
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications (user_id, created_at DESC);

-- Where a round was played, short enough for a notification: the club name
-- ("Torrey Pines Golf Course"), else the course name. ALL-CAPS names are
-- tidied the same way the app's getDisplayName does ("TORREY PINES GC" ->
-- "Torrey Pines Gc"). NULL when the round has no usable name.
CREATE OR REPLACE FUNCTION public.dogleg_round_place(p_club text, p_course text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  WITH picked AS (
    SELECT regexp_replace(coalesce(
             nullif(btrim(p_club), ''),
             CASE WHEN btrim(coalesce(p_course, '')) NOT IN ('', 'Unknown Course', 'Course Name N/A')
                  THEN btrim(p_course) END), '\s+', ' ', 'g') AS nm
  ),
  cased AS (
    SELECT CASE
             WHEN nm = upper(nm) AND length(nm) > 2 THEN (
               SELECT string_agg(CASE WHEN w.i > 1 AND w.word IN ('of', 'at', 'the') THEN w.word
                                      ELSE upper(left(w.word, 1)) || substr(w.word, 2) END,
                                 ' ' ORDER BY w.i)
               FROM regexp_split_to_table(lower(nm), ' ') WITH ORDINALITY AS w(word, i))
             ELSE nm
           END AS nm
    FROM picked
  )
  SELECT CASE WHEN length(nm) > 60 THEN rtrim(left(nm, 59)) || '…' ELSE nm END
  FROM cased
$$;

CREATE OR REPLACE FUNCTION public.dogleg_round_social()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- The achievement keys stats_layer.sql stamps on a round
  -- (dogleg_achievements), best first: a follower hears about one of them
  notable constant text[] := ARRAY['broke_70', 'broke_80', 'broke_90', 'broke_100',
                                   'personal_best', 'first_round', 'best_vs_par',
                                   'most_birdies', 'course_pr', 'rounds_milestone'];
  rnd public.rounds;
  author public.profiles;
  v_badge text;       -- the best notable achievement's type, if any
  v_label text;       -- ...and its label ("🔥 Most birdies in a round (5)")
  v_kind text := 'milestone';
  v_msg text;
  v_at text;          -- ' at Torrey Pines', or ''
  v_score text;       -- '84', or '42 (9 holes)'
  v_nine boolean;
  v_n int;
BEGIN
  BEGIN
    -- Read the round back rather than trusting NEW: trg_dogleg_round_after_change
    -- runs first (triggers run in name order) and re-scores a backdated
    -- round's badges
    SELECT * INTO rnd FROM public.rounds WHERE id = NEW.id;
    IF NOT FOUND
       OR coalesce(rnd.is_private, false)
       OR coalesce(rnd.is_deleted, false)
       OR rnd.played_at IS NULL
       OR coalesce(public.dogleg_round_backdated(rnd.played_at::date, now()), false) THEN
      RETURN NULL;
    END IF;

    SELECT * INTO author FROM public.profiles WHERE id = rnd.user_id;
    IF NOT FOUND OR coalesce(author.is_banned, false) OR btrim(coalesce(author.username, '')) = '' THEN
      RETURN NULL;
    END IF;

    -- A new golfer's first round that wasn't typed in after the fact: their
    -- followers have never seen a round from them, so it is their first
    -- round as far as anyone can tell, even if they entered older rounds
    -- first (those carry the stats engine's "first round" badge by date,
    -- but reached nobody). It gets the first-round welcome. Only in the
    -- golfer's first 30 days (the Weekly Card's new-golfer window,
    -- new_golfer_days): someone who has always logged their rounds late has
    -- been in their friends' feeds for months, and "posted their first
    -- round on Dogleg" would be false. Their round goes on to the usual
    -- badge rule below.
    IF rnd.created_at <= (SELECT u.created_at FROM auth.users u WHERE u.id = rnd.user_id) + interval '30 days'
       AND NOT EXISTS (SELECT 1 FROM public.rounds o
                       WHERE o.user_id = rnd.user_id
                         AND o.id <> rnd.id
                         AND NOT coalesce(o.is_deleted, false)
                         AND NOT coalesce(public.dogleg_round_backdated(o.played_at::date, o.created_at), false)) THEN
      v_badge := 'first_round';

    -- Badges only count when this is the golfer's newest round. A round
    -- typed in from three days ago can be a "personal best" or even a
    -- "first round" by date while followers have already seen better since,
    -- so it goes out as an ordinary round instead.
    ELSIF NOT EXISTS (SELECT 1 FROM public.rounds o
                   WHERE o.user_id = rnd.user_id
                     AND o.id <> rnd.id
                     AND NOT coalesce(o.is_deleted, false)
                     AND (o.played_at, o.created_at, o.id) > (rnd.played_at, rnd.created_at, rnd.id)) THEN
      -- (to_jsonb: the column is json in some databases)
      SELECT a.value ->> 'type', a.value ->> 'label' INTO v_badge, v_label
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(to_jsonb(rnd.achievements)) = 'array'
                                     THEN to_jsonb(rnd.achievements) ELSE '[]'::jsonb END) AS a
      WHERE (a.value ->> 'type') = ANY (notable)
      ORDER BY array_position(notable, a.value ->> 'type')
      LIMIT 1;
    END IF;

    v_at := coalesce(' at ' || public.dogleg_round_place(rnd.club_name, rnd.course_name), '');
    v_nine := coalesce(coalesce(rnd.holes_played, rnd.holes_declared) = 9, false);
    v_score := rnd.total_score::text || CASE WHEN v_nine THEN ' (9 holes)' ELSE '' END;

    v_msg := CASE
      WHEN left(v_badge, 6) = 'broke_' THEN
        author.username || ' broke ' || substr(v_badge, 7) || ' for the first time' || v_at
        || '. Send congrats 🎉'
      WHEN v_badge = 'personal_best' THEN
        author.username || ' shot a personal best: ' || v_score || v_at
      WHEN v_badge = 'first_round' THEN
        author.username || ' posted their first round on Dogleg. Give them a welcome 👋'
      WHEN v_badge = 'best_vs_par' THEN
        author.username || ' had their best round vs par: ' || v_score || v_at
      WHEN v_badge = 'most_birdies' THEN
        author.username || ' made a career-high '
        || coalesce(substring(v_label FROM '\((\d+)\)') || ' birdies', 'number of birdies') || v_at
      WHEN v_badge = 'course_pr' THEN
        author.username || ' set a new course PR' || v_at || ': ' || v_score
      WHEN v_badge = 'rounds_milestone' THEN
        author.username || ' posted round #' || coalesce(substring(v_label FROM '#(\d+)'), '?')
        || ' on Dogleg' || coalesce(': ' || v_score || v_at, v_at)
    END;

    IF v_msg IS NULL THEN
      v_kind := 'friend_round';
      v_msg := author.username || CASE WHEN v_nine THEN ' posted 9 holes' ELSE ' posted a round' END
               || coalesce(': ' || rnd.total_score::text, '') || v_at;
    END IF;

    -- One insert for everyone (rather than one at a time): a popular golfer
    -- can have hundreds of followers. Mutual follows go first if the 500 cap
    -- is reached, as they are the golfer's real friends.
    WITH fans AS (
      SELECT DISTINCT f.follower_id AS id
      FROM public.follows f
      JOIN public.profiles p ON p.id = f.follower_id
      WHERE f.following_id = rnd.user_id
        AND f.follower_id <> rnd.user_id
        AND NOT coalesce(p.is_banned, false)
    ),
    candidates AS (
      SELECT fa.id,
             EXISTS (SELECT 1 FROM public.follows b
                     WHERE b.follower_id = rnd.user_id AND b.following_id = fa.id) AS mutual
      FROM fans fa
    )
    INSERT INTO public.notifications (user_id, type, actor_id, round_id, message)
    SELECT c.id, v_kind, rnd.user_id, rnd.id, v_msg
    FROM candidates c
    WHERE (v_kind = 'milestone' OR c.mutual)
      AND NOT EXISTS (SELECT 1 FROM public.notifications n
                      WHERE n.user_id = c.id
                        AND n.actor_id = rnd.user_id
                        AND n.type IN ('milestone', 'friend_round')
                        AND n.created_at > now() - interval '12 hours')
    ORDER BY c.mutual DESC, c.id
    LIMIT 500;
  EXCEPTION WHEN OTHERS THEN
    -- Notifications must never block posting a round
    RAISE WARNING 'dogleg_round_social: notifications for round % skipped: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_dogleg_round_social ON public.rounds;
CREATE TRIGGER trg_dogleg_round_social
  AFTER INSERT ON public.rounds
  FOR EACH ROW EXECUTE FUNCTION public.dogleg_round_social();

INSERT INTO dogleg_growth_report (item, result)
VALUES ('round notifications', 'on: big moments to followers, other rounds to mutual follows');


-- ============================================================================
-- PART 5 — @mentions and replies in comments
--   A trigger runs after every new comment (the round's owner already gets
--   "x commented on your round" from the existing trigger):
--   * 'mention': "@mia" in a comment tells mia:
--       "carl mentioned you: “great putt @mia”" (the first 80 characters)
--     An @ only counts at the start or after a space or punctuation, so an
--     email address like me@gmail.com never mentions @gmail. At most 5
--     people per comment; never the commenter, the round's owner or a banned
--     golfer. Anyone can be named, so it is rate-limited: one mention from
--     the same golfer every 6 hours, and at most 20 a day from one golfer.
--   * 'reply': people who commented on the round in the last 14 days hear
--     "carl also commented on olly's round" ("olly replied on their round"
--     when it's the owner). Not the commenter, the owner, anyone mentioned
--     in this comment (they got the mention) or banned golfers; at most one
--     every 6 hours per person per round, and at most 20 people.
--   Nothing on private or hidden rounds, rounds by banned golfers, hidden
--   comments, or from banned commenters. A problem here never stops the
--   comment posting.
-- ============================================================================

-- "How many mentions has this golfer sent today?" (the daily limit below)
-- reads only this golfer's own mentions
CREATE INDEX IF NOT EXISTS notifications_mention_actor_idx
  ON public.notifications (actor_id, created_at DESC) WHERE type = 'mention';

CREATE OR REPLACE FUNCTION public.dogleg_comment_social()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_owner_name text;
  v_commenter text;
  v_text text;
  v_snippet text;
  v_mentioned uuid[] := ARRAY[]::uuid[];
  v_sent_today int := 0;   -- mention notifications this commenter sent in the last 24 hours
  v_reply_msg text;
  v_to uuid;
BEGIN
  BEGIN
    IF coalesce(NEW.is_deleted, false) THEN
      RETURN NULL;
    END IF;

    -- Only public, visible rounds by golfers who aren't banned
    SELECT rd.user_id, po.username INTO v_owner, v_owner_name
    FROM public.rounds rd
    JOIN public.profiles po ON po.id = rd.user_id
    WHERE rd.id = NEW.round_id
      AND NOT coalesce(rd.is_private, false)
      AND NOT coalesce(rd.is_deleted, false)
      AND NOT coalesce(po.is_banned, false);
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;

    SELECT username INTO v_commenter
    FROM public.profiles
    WHERE id = NEW.user_id AND NOT coalesce(is_banned, false);
    IF btrim(coalesce(v_commenter, '')) = '' THEN
      RETURN NULL;
    END IF;

    -- One line of text (line breaks and runs of spaces become one space)
    v_text := btrim(regexp_replace(left(coalesce(NEW.content, ''), 2000), '\s+', ' ', 'g'));

    -- @mentions. The same rule as the app's commentStarters.js: "@" plus 3-20
    -- letters, digits or underscores, at the start or after a character that
    -- can't be in a username, and not running on into more of them (so a
    -- 25-letter "@name" isn't cut down to its first 20). Usernames match
    -- whatever the case; an exact-case match wins if two differ only in case.
    IF strpos(v_text, '@') > 0 THEN
      BEGIN
        SELECT coalesce(array_agg(pick.id ORDER BY pick.first_at), ARRAY[]::uuid[]) INTO v_mentioned
        FROM (
          SELECT hit.id, hit.first_at
          FROM (
            SELECT DISTINCT ON (t.tok) p.id, p.is_banned, t.first_at
            FROM (
              SELECT lower(x.m[2]) AS tok,
                     min(x.ord) AS first_at,
                     (array_agg(x.m[2] ORDER BY x.ord))[1] AS typed
              FROM regexp_matches(v_text, '(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])', 'g')
                   WITH ORDINALITY AS x(m, ord)
              GROUP BY 1
            ) t
            JOIN public.profiles p ON lower(p.username) = t.tok
            ORDER BY t.tok, (p.username = t.typed) DESC, p.id
          ) hit
          WHERE hit.id <> NEW.user_id
            AND hit.id <> v_owner
            AND NOT coalesce(hit.is_banned, false)
          ORDER BY hit.first_at
          LIMIT 5
        ) pick;

        -- Usernames are public and anyone can comment on their own round, so
        -- without limits a mention could put a stranger's text in anyone's
        -- tray as often as they liked. So: one mention from the same golfer
        -- every 6 hours (the first one already brings you to the
        -- conversation), and at most 20 a day from one golfer. Someone
        -- left out by these limits is still left out of 'reply' below too
        -- (v_mentioned keeps everyone named), so they never get a second
        -- notification about it.
        SELECT count(*) INTO v_sent_today
        FROM public.notifications n
        WHERE n.actor_id = NEW.user_id
          AND n.type = 'mention'
          AND n.created_at > now() - interval '24 hours';

        v_snippet := CASE WHEN length(v_text) > 80 THEN rtrim(left(v_text, 80)) || '…' ELSE v_text END;
        FOREACH v_to IN ARRAY v_mentioned LOOP
          EXIT WHEN v_sent_today >= 20;
          CONTINUE WHEN EXISTS (SELECT 1 FROM public.notifications n
                                WHERE n.user_id = v_to
                                  AND n.actor_id = NEW.user_id
                                  AND n.type = 'mention'
                                  AND n.created_at > now() - interval '6 hours');
          IF public.dogleg_notify(v_to, 'mention', NEW.user_id,
               v_commenter || ' mentioned you: “' || v_snippet || '”', NEW.round_id, NEW.id) THEN
            v_sent_today := v_sent_today + 1;
          END IF;
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'dogleg_comment_social: mentions for comment % skipped: %', NEW.id, SQLERRM;
        v_mentioned := ARRAY[]::uuid[];
      END;
    END IF;

    -- Earlier commenters: keep the conversation going
    BEGIN
      v_reply_msg := v_commenter || CASE
        WHEN NEW.user_id = v_owner THEN ' replied on their round'
        WHEN btrim(coalesce(v_owner_name, '')) <> '' THEN ' also commented on ' || v_owner_name || '''s round'
        ELSE ' also commented on a round you commented on'
      END;

      FOR v_to IN
        SELECT c.user_id
        FROM public.comments c
        JOIN public.profiles p ON p.id = c.user_id
        WHERE c.round_id = NEW.round_id
          AND c.id <> NEW.id
          AND NOT coalesce(c.is_deleted, false)
          AND c.created_at > now() - interval '14 days'
          AND c.user_id <> NEW.user_id
          AND c.user_id <> v_owner
          AND NOT (c.user_id = ANY (v_mentioned))
          AND NOT coalesce(p.is_banned, false)
          AND NOT EXISTS (SELECT 1 FROM public.notifications n
                          WHERE n.user_id = c.user_id
                            AND n.round_id = NEW.round_id
                            AND n.type = 'reply'
                            AND n.created_at > now() - interval '6 hours')
        GROUP BY c.user_id
        ORDER BY max(c.created_at) DESC, c.user_id
        LIMIT 20
      LOOP
        PERFORM public.dogleg_notify(v_to, 'reply', NEW.user_id, v_reply_msg, NEW.round_id, NEW.id);
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'dogleg_comment_social: replies for comment % skipped: %', NEW.id, SQLERRM;
    END;
  EXCEPTION WHEN OTHERS THEN
    -- Notifications must never block posting a comment
    RAISE WARNING 'dogleg_comment_social: notifications for comment % skipped: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_dogleg_comment_social ON public.comments;
CREATE TRIGGER trg_dogleg_comment_social
  AFTER INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.dogleg_comment_social();

-- These four kinds are about someone else's round, so they disappear for
-- their reader as soon as what they point at stops being visible: the round
-- is hidden or made private, its golfer or the sender is banned, or the
-- comment is hidden. (The text, "mark posted a round: 84 at ...", would
-- otherwise keep showing it.) A RESTRICTIVE policy can only hide rows, and
-- the older kinds (reaction, comment, follow, ...) are not affected. Undo a
-- hide and they come back.
DROP POLICY IF EXISTS dogleg_social_notifications_visible ON public.notifications;
CREATE POLICY dogleg_social_notifications_visible ON public.notifications
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (
    coalesce(type, '') NOT IN ('friend_round', 'milestone', 'mention', 'reply')
    OR (
      NOT public.dogleg_is_banned(actor_id)
      AND (round_id IS NULL OR EXISTS (
            SELECT 1 FROM public.rounds r
            WHERE r.id = notifications.round_id
              AND NOT coalesce(r.is_deleted, false)
              AND NOT coalesce(r.is_private, false)
              AND NOT public.dogleg_is_banned(r.user_id)))
      AND (comment_id IS NULL OR EXISTS (
            SELECT 1 FROM public.comments c
            WHERE c.id = notifications.comment_id
              AND NOT coalesce(c.is_deleted, false)))
    ));

INSERT INTO dogleg_growth_report (item, result)
VALUES ('comment notifications', 'on: @mentions and replies (hidden again if the round or comment is hidden)');


-- ============================================================================
-- PART 6 — "Played with": tag your playing partners on a round
--   public.round_partners has one row per partner on a round. A partner is
--   either a Dogleg golfer (partner_id) or just the name of a friend who
--   isn't on Dogleg yet (partner_name, 1-40 characters). Once a tagged golfer
--   logs their own score from the same game, partner_round_id points at
--   their round, so a round card can show "Played with sam (88)".
--   * set_round_partners(round, golfer ids, names): the app's only way to
--     change the list (it replaces it). Only on your own round; at most 7
--     partners; no Dogleg golfers on a private round. A golfer can only be
--     newly tagged if THEY follow you, or have tagged you on one of their
--     own rounds: following someone is one tap and needs nobody's say-so,
--     so the go-ahead has to come from the person being tagged. Newly
--     tagged golfers hear "mark played with you at Torrey Pines. Log your
--     score from the round →" (at most 3 of those a day from the same
--     golfer). Only for a round played in the last 7 days that was posted
--     within 7 days of playing it (December 2026): tagging friends on a
--     round from weeks ago still tags them, but nobody is told. A friend's
--     name that was taken off the round from its claim link ("Remove my
--     name", claim_links.sql) is quietly left off: never put back, and
--     never an error. A friend who claimed their name from a claim link
--     is a golfer on the round; a list that still sends their typed name
--     (an app that loaded it before the claim) keeps them on. The app says
--     which golfers the golfer took off in this edit (p_dropped), so
--     taking a claimed friend off and typing that name again does take
--     them off. A golfer who claimed a name and is taken off the round
--     this way can't claim a name on that round again (round_claim_blocks).
--   * remove_me_from_round(round): a tagged golfer takes themselves off
--     someone else's round (their "played with you" notification goes too),
--     and that round's golfer can't put them back on it. If they had
--     claimed a typed name, that name stays off the round too.
--   * link_partner_round(their round, my round): a tagged golfer has logged
--     their own round of that game. The two rounds point at each other, the
--     golfer who tagged them is tagged back, and hears once: "sam logged
--     their score from your round: 88". When two golfers simply tag each
--     other on rounds played the same day, set_round_partners links them in
--     the same way (and sends that message instead of "log your score").
--     The same 7-day rule: a round logged more than 7 days after playing it
--     (or played more than 7 days ago) links, but tells nobody. When the
--     message does go out, the "x posted a round" (or big-moment)
--     notification about that same round is taken back from that golfer,
--     so they hear about it once.
--   * get_round_partners(round ids): the partners of up to 100 rounds, for
--     the round cards. get_recent_partners(): who you played with lately,
--     for the "Played with" picker.
--   The rows are readable only where the round itself is, so nothing about a
--   private or hidden round, or a banned golfer, ever shows; nobody writes
--   them directly. Taking someone off the list (or them taking themselves
--   off) also takes back their "played with you" notification.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.round_partners (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id         uuid NOT NULL REFERENCES public.rounds (id) ON DELETE CASCADE,
  tagger_id        uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,  -- the round's golfer
  partner_id       uuid REFERENCES public.profiles (id) ON DELETE CASCADE,           -- a Dogleg golfer, or
  partner_name     text,                                                             -- a friend's name
  partner_round_id uuid REFERENCES public.rounds (id) ON DELETE SET NULL,            -- their round of this game
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT round_partners_golfer_or_name CHECK ((partner_id IS NULL) <> (partner_name IS NULL)),
  CONSTRAINT round_partners_name_length CHECK (
    partner_name IS NULL OR (partner_name = btrim(partner_name) AND char_length(partner_name) BETWEEN 1 AND 40)),
  CONSTRAINT round_partners_not_self CHECK (partner_id <> tagger_id)
);
-- Each golfer, and each name (whatever the case), once per round
CREATE UNIQUE INDEX IF NOT EXISTS round_partners_golfer_once
  ON public.round_partners (round_id, partner_id) WHERE partner_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS round_partners_name_once
  ON public.round_partners (round_id, lower(partner_name)) WHERE partner_name IS NOT NULL;
CREATE INDEX IF NOT EXISTS round_partners_round_idx ON public.round_partners (round_id);
CREATE INDEX IF NOT EXISTS round_partners_partner_idx
  ON public.round_partners (partner_id, created_at DESC) WHERE partner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS round_partners_tagger_idx ON public.round_partners (tagger_id, created_at DESC);
-- (so deleting a round doesn't have to read the whole table to unlink it)
CREATE INDEX IF NOT EXISTS round_partners_partner_round_idx
  ON public.round_partners (partner_round_id) WHERE partner_round_id IS NOT NULL;

ALTER TABLE public.round_partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.round_partners FROM PUBLIC, anon, authenticated;
-- Named columns, not the whole table: a column added later (weekly_card.sql
-- adds linked_at, when two partners' rounds were linked) stays out of the
-- app's reach unless it is listed here. The REVOKE above also clears these,
-- so a re-run never grants more.
GRANT SELECT (id, round_id, tagger_id, partner_id, partner_name, partner_round_id, created_at)
  ON public.round_partners TO authenticated;
-- Readable exactly where the round is: the EXISTS reads public.rounds as the
-- signed-in user, so the rounds privacy policy (other people's private
-- rounds, banned golfers' rounds) applies. Hidden rounds and banned partners
-- are left out too.
DROP POLICY IF EXISTS round_partners_select_visible ON public.round_partners;
CREATE POLICY round_partners_select_visible ON public.round_partners
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.rounds r
            WHERE r.id = round_partners.round_id
              AND NOT coalesce(r.is_deleted, false))
    AND (partner_id IS NULL OR NOT public.dogleg_is_banned(partner_id)));

-- Golfers who took themselves off a round (remove_me_from_round), so that
-- round's golfer can't simply tag them on it again. Nobody reads or writes
-- it directly; only the functions below use it.
CREATE TABLE IF NOT EXISTS public.round_partner_removals (
  round_id   uuid NOT NULL REFERENCES public.rounds (id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, partner_id)
);
ALTER TABLE public.round_partner_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.round_partner_removals FROM PUBLIC, anon, authenticated;

-- Friends' names taken off a round from its claim link ("Remove my name",
-- claim_links.sql), in small letters, so the round's golfer can't simply
-- type that name on it again (set_round_partners leaves it off). Only the
-- name is kept, never anything else about the person. It lives here, not in
-- claim_links.sql, because set_round_partners reads it. Nobody reads or
-- writes it directly; only the functions use it.
CREATE TABLE IF NOT EXISTS public.round_name_removals (
  round_id   uuid NOT NULL REFERENCES public.rounds (id) ON DELETE CASCADE,
  name_lower text NOT NULL CHECK (name_lower = lower(name_lower) AND char_length(name_lower) BETWEEN 1 AND 40),
  removed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, name_lower)
);
ALTER TABLE public.round_name_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.round_name_removals FROM PUBLIC, anon, authenticated;

-- Golfers who claimed a friend's name from a claim link and then came off
-- the round: the round's golfer took them off ("that wasn't Jake"), or
-- they took themselves off. They can't claim a name on that round again
-- (claim_links.sql reads this), so the round's golfer isn't made to follow
-- them again, and the rows count toward their 5 claims a day (created_at).
-- The round's golfer can still tag them himself. Only ids, never anything
-- else. It lives here, not in claim_links.sql, because set_round_partners
-- and remove_me_from_round write it. Nobody reads or writes it directly;
-- only the functions use it.
CREATE TABLE IF NOT EXISTS public.round_claim_blocks (
  round_id   uuid NOT NULL REFERENCES public.rounds (id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, partner_id)
);
ALTER TABLE public.round_claim_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.round_claim_blocks FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS round_claim_blocks_partner_idx
  ON public.round_claim_blocks (partner_id, created_at DESC);

-- A claim taken back (claim_links.sql): the claimer came off one of the
-- poster's rounds (the poster took them off, or they took themselves off),
-- and that claim is what made the poster follow them. If the claimer is
-- still on another of the poster's rounds, the follow stays (and a claim
-- still standing takes over the note, so the follow goes when the last
-- claim does). Otherwise the follow goes, unless the poster followed them
-- again himself after the claim. Internal: set_round_partners and
-- remove_me_from_round call it. (The claim columns are read through
-- to_jsonb and written with EXECUTE: they only exist once claim_links.sql
-- has run, and before that nothing calls this.)
CREATE OR REPLACE FUNCTION public.dogleg_undo_claim_follow(p_poster uuid, p_claimer uuid, p_claimed_at timestamptz)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_other uuid;
  v_other_claimed boolean;
BEGIN
  IF p_poster IS NULL OR p_claimer IS NULL THEN
    RETURN;
  END IF;
  SELECT o.id, (to_jsonb(o) ->> 'claimed_at') IS NOT NULL
    INTO v_other, v_other_claimed
  FROM public.round_partners o
  JOIN public.rounds r ON r.id = o.round_id
  WHERE r.user_id = p_poster AND o.partner_id = p_claimer
  ORDER BY ((to_jsonb(o) ->> 'claimed_at') IS NOT NULL) DESC, o.created_at, o.id
  LIMIT 1;
  IF FOUND THEN
    IF v_other_claimed THEN
      EXECUTE 'UPDATE public.round_partners SET claim_followed_back = true WHERE id = $1' USING v_other;
    END IF;
    RETURN;
  END IF;
  DELETE FROM public.follows f
  WHERE f.follower_id = p_poster
    AND f.following_id = p_claimer
    AND (p_claimed_at IS NULL
         OR (to_jsonb(f) ->> 'created_at') IS NULL
         OR (to_jsonb(f) ->> 'created_at')::timestamptz <= p_claimed_at);
END;
$$;

-- A 'partner_tag' notification points at a round ("mark played with you at
-- ...", "sam logged their score from your round: 88"). Like the four kinds
-- in part 5, it disappears for its reader while that round is hidden or
-- private, or its golfer or the sender is banned, and comes back after.
DROP POLICY IF EXISTS dogleg_partner_notifications_visible ON public.notifications;
CREATE POLICY dogleg_partner_notifications_visible ON public.notifications
  AS RESTRICTIVE FOR SELECT TO anon, authenticated
  USING (
    coalesce(type, '') <> 'partner_tag'
    OR (
      NOT public.dogleg_is_banned(actor_id)
      AND (round_id IS NULL OR EXISTS (
            SELECT 1 FROM public.rounds r
            WHERE r.id = notifications.round_id
              AND NOT coalesce(r.is_deleted, false)
              AND NOT coalesce(r.is_private, false)
              AND NOT public.dogleg_is_banned(r.user_id)))
    ));

-- The partners of up to 100 rounds (the first 100 ids given), for the round
-- cards: { "<round_id>": [ { partner_id, username, full_name, avatar_url,
-- partner_name, partner_round_id, partner_score }, ... ], ... }.
--   * Only rounds the caller may see are in it (a round with no partners
--     gives []). Dogleg golfers come first, then names, in the order added.
--   * partner_score is the total of the partner's own round of that game,
--     and partner_round_id its id, when the caller may see that round
--     (otherwise both are null). Banned partners are left out.
-- Runs with the caller's rights, and also checks privacy itself, because
-- set_round_partners and link_partner_round call it as the owner.
CREATE OR REPLACE FUNCTION public.get_round_partners(p_round_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
WITH me AS (
  SELECT auth.uid() AS id
),
wanted AS (
  SELECT w.id
  FROM (SELECT DISTINCT ON (t.id) t.id, t.ord
        FROM unnest(coalesce(p_round_ids, ARRAY[]::uuid[])) WITH ORDINALITY AS t(id, ord)
        WHERE t.id IS NOT NULL
        ORDER BY t.id, t.ord) w
  ORDER BY w.ord
  LIMIT 100
),
visible AS (
  SELECT r.id
  FROM wanted w
  JOIN public.rounds r ON r.id = w.id
  JOIN public.profiles o ON o.id = r.user_id
  WHERE NOT coalesce(r.is_deleted, false)
    AND (r.user_id = (SELECT id FROM me)
         OR (NOT coalesce(r.is_private, false) AND NOT coalesce(o.is_banned, false)))
),
tagged AS (
  SELECT rp.round_id, rp.partner_id, rp.partner_name, rp.created_at, rp.id,
         p.username, p.full_name, p.avatar_url,
         pr.id AS their_round_id, pr.total_score AS their_score
  FROM visible v
  JOIN public.round_partners rp ON rp.round_id = v.id
  LEFT JOIN public.profiles p ON p.id = rp.partner_id
  LEFT JOIN LATERAL (
    SELECT r2.id, r2.total_score
    FROM public.rounds r2
    JOIN public.profiles o2 ON o2.id = r2.user_id
    WHERE r2.id = rp.partner_round_id
      AND NOT coalesce(r2.is_deleted, false)
      AND (r2.user_id = (SELECT id FROM me)
           OR (NOT coalesce(r2.is_private, false) AND NOT coalesce(o2.is_banned, false)))
  ) pr ON true
  WHERE rp.partner_id IS NULL
     OR (p.id IS NOT NULL AND NOT coalesce(p.is_banned, false))
)
SELECT coalesce(jsonb_object_agg(v.id::text, coalesce((
  SELECT jsonb_agg(jsonb_build_object(
           'partner_id', t.partner_id,
           'username', t.username,
           'full_name', t.full_name,
           'avatar_url', t.avatar_url,
           'partner_name', t.partner_name,
           'partner_round_id', t.their_round_id,
           'partner_score', t.their_score)
         ORDER BY (t.partner_id IS NULL), t.created_at, lower(coalesce(t.username, t.partner_name)), t.id)
  FROM tagged t
  WHERE t.round_id = v.id), '[]'::jsonb)), '{}'::jsonb)
FROM visible v;
$$;

-- Replace the playing partners on one of your rounds: p_partner_ids are
-- Dogleg golfers, p_names friends who aren't on Dogleg. Whoever stays on the
-- list keeps their row (and its link to their own round); whoever is new is
-- added and told. Returns get_round_partners for this round.
-- Errors (the message is written to show to the golfer):
--   42501  not signed in, not your round (or hidden), or a banned account
--   22023  no username yet, more than 7 partners, a name over 40
--          characters, a golfer who can't be tagged (banned, unknown, no
--          username), a golfer who doesn't follow you (and hasn't tagged
--          you), or Dogleg golfers on a private round
-- A golfer who took themselves off this round (remove_me_from_round), and a
-- friend's name taken off it from its claim link (round_name_removals), are
-- quietly left off it: never put back, and never an error, so an app
-- showing an older list can still save the rest. A friend who claimed
-- their name from a claim link stays on when an older list still sends
-- that name (the name isn't added again).
-- p_dropped (optional): the golfers the app showed on the list and the
-- golfer took off in this edit. They are never kept for the reason above,
-- so "take @eve off and type Jake again" takes eve off and adds the name
-- Jake. A golfer who claimed a name and is taken off (either way) can't
-- claim a name on this round again (round_claim_blocks).
-- Newly tagged golfers are told only when the round was played in the last
-- 7 days and posted within 7 days of playing it; otherwise they are tagged
-- (and linked) without a notification.
-- (December 2026: p_dropped is new. The older three-part version is dropped
-- first, so the app's call can only mean this one.)
DROP FUNCTION IF EXISTS public.set_round_partners(uuid, uuid[], text[]);
CREATE OR REPLACE FUNCTION public.set_round_partners(
  p_round_id uuid, p_partner_ids uuid[] DEFAULT NULL, p_names text[] DEFAULT NULL,
  p_dropped uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  me public.profiles;
  rnd public.rounds;
  pal public.profiles;
  v_ids uuid[];          -- the golfers asked for (each once, never yourself)
  v_names text[];        -- the names asked for (tidied, each once)
  v_long text;           -- a name that is too long, if any
  v_new uuid[];          -- golfers who weren't on the round before
  v_pid uuid;
  v_place text;
  v_score text;
  v_their_row uuid;
  v_their_round uuid;
  v_notify boolean;      -- tell newly tagged golfers? (the 7-day rule)
  v_kept uuid[];         -- golfers who claimed a name the list still sends
  v_undo jsonb;          -- claimers taken off whose claim made you follow them
  v_item jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO me FROM public.profiles WHERE id = uid;
  IF NOT FOUND OR btrim(coalesce(me.username, '')) = '' THEN
    RAISE EXCEPTION 'Pick a username first' USING ERRCODE = '22023';
  END IF;
  IF coalesce(me.is_banned, false) THEN
    RAISE EXCEPTION 'This account can''t tag playing partners' USING ERRCODE = '42501';
  END IF;

  -- Golfers who claimed a name on your round: one claim at a time per
  -- golfer (claim_links.sql takes the same lock first), so taking one off
  -- here can't race their claim on another of your rounds. (Only on your
  -- own round; in a fixed order, so two saves can't wait on each other.)
  FOR v_pid IN
    SELECT DISTINCT rp.partner_id
    FROM public.round_partners rp
    JOIN public.rounds r ON r.id = rp.round_id AND r.user_id = uid
    WHERE rp.round_id = p_round_id
      AND rp.partner_id IS NOT NULL
      AND (to_jsonb(rp) ->> 'claimed_at') IS NOT NULL
    ORDER BY 1
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('dogleg_claim:' || v_pid::text, 0));
  END LOOP;

  -- FOR UPDATE: two saves of the same round's list (a double tap) take turns
  SELECT * INTO rnd FROM public.rounds WHERE id = p_round_id FOR UPDATE;
  IF NOT FOUND OR rnd.user_id IS DISTINCT FROM uid OR coalesce(rnd.is_deleted, false) THEN
    RAISE EXCEPTION 'You can only tag playing partners on your own rounds' USING ERRCODE = '42501';
  END IF;

  -- The 7-day rule: tell newly tagged golfers only about a round posted
  -- within 7 days of playing it AND played in the last 7 days. Tagging
  -- someone on last month's round (or on a round typed in weeks later)
  -- still tags them; it just doesn't ping them.
  v_notify := rnd.played_at IS NOT NULL
    AND NOT coalesce(public.dogleg_round_backdated(rnd.played_at::date, coalesce(rnd.created_at, now())), true)
    AND NOT coalesce(public.dogleg_round_backdated(rnd.played_at::date, now()), true);

  SELECT coalesce(array_agg(DISTINCT t.x), ARRAY[]::uuid[]) INTO v_ids
  FROM unnest(coalesce(p_partner_ids, ARRAY[]::uuid[])) AS t(x)
  WHERE t.x IS NOT NULL AND t.x <> uid
    -- (they took themselves off this round: it stays that way)
    AND NOT EXISTS (SELECT 1 FROM public.round_partner_removals x
                    WHERE x.round_id = p_round_id AND x.partner_id = t.x);

  -- Names on one line, trimmed, blanks dropped, the first spelling of each
  -- kept. A name taken off this round from its claim link ("Remove my
  -- name") stays off, whatever the letter case.
  WITH cleaned AS (
    SELECT btrim(regexp_replace(t.n, '[[:space:][:cntrl:]]+', ' ', 'g')) AS nm, t.ord
    FROM unnest(coalesce(p_names, ARRAY[]::text[])) WITH ORDINALITY AS t(n, ord)
    WHERE t.n IS NOT NULL
  )
  SELECT (SELECT c.nm FROM cleaned c WHERE char_length(c.nm) > 40 ORDER BY c.ord LIMIT 1),
         coalesce((SELECT array_agg(d.nm ORDER BY d.ord)
                   FROM (SELECT DISTINCT ON (lower(c.nm)) c.nm, c.ord
                         FROM cleaned c
                         WHERE c.nm <> ''
                           AND NOT EXISTS (SELECT 1 FROM public.round_name_removals x
                                           WHERE x.round_id = p_round_id AND x.name_lower = lower(c.nm))
                         ORDER BY lower(c.nm), c.ord) d), ARRAY[]::text[])
    INTO v_long, v_names;

  IF v_long IS NOT NULL THEN
    RAISE EXCEPTION 'Names can be up to 40 characters (%…)', left(v_long, 40) USING ERRCODE = '22023';
  END IF;

  -- A friend who claimed their name from a claim link (claim_links.sql) is
  -- a golfer on this round now. An app that loaded the list before the
  -- claim still sends the typed name ("Jake"), not the golfer: that golfer
  -- stays on the round and "Jake" isn't added again. Leaving the name (and
  -- the golfer) off the list still takes them off. Not when the list
  -- already has that golfer (then "Jake" is a second friend called Jake),
  -- nor when the app says the golfer took them off in this edit
  -- (p_dropped: "that wasn't Jake", then Jake typed again). The claim
  -- columns are read through to_jsonb: they only exist once
  -- claim_links.sql has run (before that, nothing is claimed and this
  -- finds nobody).
  SELECT coalesce(array_agg(rp.partner_id), ARRAY[]::uuid[]) INTO v_kept
  FROM public.round_partners rp
  WHERE rp.round_id = p_round_id
    AND rp.partner_id IS NOT NULL
    AND NOT (rp.partner_id = ANY (v_ids))
    AND NOT (rp.partner_id = ANY (coalesce(p_dropped, ARRAY[]::uuid[])))
    AND to_jsonb(rp) ->> 'claimed_at' IS NOT NULL
    AND lower(to_jsonb(rp) ->> 'claimed_name') = ANY (SELECT lower(n) FROM unnest(v_names) AS n);
  IF cardinality(v_kept) > 0 THEN
    SELECT coalesce(array_agg(t.n ORDER BY t.ord), ARRAY[]::text[]) INTO v_names
    FROM unnest(v_names) WITH ORDINALITY AS t(n, ord)
    WHERE NOT EXISTS (SELECT 1 FROM public.round_partners rp
                      WHERE rp.round_id = p_round_id
                        AND rp.partner_id = ANY (v_kept)
                        AND lower(to_jsonb(rp) ->> 'claimed_name') = lower(t.n));
  END IF;

  IF cardinality(v_ids) + cardinality(v_names)
     + (SELECT count(*) FROM unnest(v_kept) AS k(x) WHERE NOT (k.x = ANY (v_ids))) > 7 THEN
    RAISE EXCEPTION 'You can tag up to 7 playing partners on a round' USING ERRCODE = '22023';
  END IF;
  IF coalesce(rnd.is_private, false) AND cardinality(v_ids) > 0 THEN
    RAISE EXCEPTION 'This round is private, so you can''t tag Dogleg golfers on it. Add them by name instead.'
      USING ERRCODE = '22023';
  END IF;

  -- Only the newly added golfers are checked: someone already on the round
  -- stays even if one of you has unfollowed since
  SELECT coalesce(array_agg(t.x ORDER BY t.x), ARRAY[]::uuid[]) INTO v_new
  FROM unnest(v_ids) AS t(x)
  WHERE NOT EXISTS (SELECT 1 FROM public.round_partners rp
                    WHERE rp.round_id = p_round_id AND rp.partner_id = t.x);

  FOREACH v_pid IN ARRAY v_new LOOP
    SELECT * INTO pal FROM public.profiles WHERE id = v_pid;
    IF NOT FOUND OR coalesce(pal.is_banned, false) OR btrim(coalesce(pal.username, '')) = '' THEN
      RAISE EXCEPTION 'One of these golfers can''t be tagged' USING ERRCODE = '22023';
    END IF;
    -- The anti-spam rule: the golfer being tagged must have said they know
    -- you. YOU following THEM doesn't count: anyone can follow anyone with
    -- one tap, so that would let a stranger tag (and notify) any golfer.
    IF NOT EXISTS (SELECT 1 FROM public.follows f
                   WHERE f.follower_id = v_pid AND f.following_id = uid)
       AND NOT EXISTS (SELECT 1 FROM public.round_partners rp
                       WHERE rp.tagger_id = v_pid AND rp.partner_id = uid) THEN
      RAISE EXCEPTION '% doesn''t follow you yet, so you can''t tag them. Add them by name instead.', pal.username
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Partners taken off the list, and their "played with you" notification.
  -- A golfer who had claimed a name from a claim link can't claim one on
  -- this round again (otherwise the same link would put them straight
  -- back, and make the round's golfer follow them again), and if the claim
  -- made you follow them, you don't any more.
  WITH gone AS (
    DELETE FROM public.round_partners rp
    WHERE rp.round_id = p_round_id
      AND CASE WHEN rp.partner_id IS NOT NULL THEN NOT (rp.partner_id = ANY (v_ids || v_kept))
               ELSE NOT (lower(rp.partner_name) = ANY (SELECT lower(n) FROM unnest(v_names) AS n)) END
    RETURNING rp.partner_id,
              (to_jsonb(rp) ->> 'claimed_at') IS NOT NULL AS was_claimed,
              (to_jsonb(rp) ->> 'claimed_at')::timestamptz AS claimed_at,
              coalesce((to_jsonb(rp) ->> 'claim_followed_back')::boolean, false) AS followed_back
  ), blocked AS (
    INSERT INTO public.round_claim_blocks (round_id, partner_id)
    SELECT p_round_id, g.partner_id FROM gone g
    WHERE g.partner_id IS NOT NULL AND g.was_claimed
    ON CONFLICT (round_id, partner_id) DO NOTHING
  ), notes AS (
    DELETE FROM public.notifications n
    USING gone g
    WHERE g.partner_id IS NOT NULL
      AND n.user_id = g.partner_id
      AND n.actor_id = uid
      AND n.type = 'partner_tag'
      AND n.round_id = p_round_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.partner_id, 'at', g.claimed_at)), '[]'::jsonb)
    INTO v_undo
  FROM gone g
  WHERE g.partner_id IS NOT NULL AND g.was_claimed AND g.followed_back;

  -- ...and the follow those claims made for you (dogleg_undo_claim_follow)
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_undo) LOOP
    PERFORM public.dogleg_undo_claim_follow(uid, (v_item ->> 'id')::uuid, (v_item ->> 'at')::timestamptz);
  END LOOP;

  -- Names that stay take the latest spelling ("bob" -> "Bob"); new ones are added
  UPDATE public.round_partners rp
  SET partner_name = n.nm
  FROM unnest(v_names) AS n(nm)
  WHERE rp.round_id = p_round_id
    AND rp.partner_name IS NOT NULL
    AND lower(rp.partner_name) = lower(n.nm)
    AND rp.partner_name <> n.nm;

  INSERT INTO public.round_partners (round_id, tagger_id, partner_name)
  SELECT p_round_id, uid, n.nm
  FROM unnest(v_names) WITH ORDINALITY AS n(nm, ord)
  WHERE NOT EXISTS (SELECT 1 FROM public.round_partners rp
                    WHERE rp.round_id = p_round_id AND lower(rp.partner_name) = lower(n.nm))
  ORDER BY n.ord;

  v_place := public.dogleg_round_place(rnd.club_name, rnd.course_name);
  v_score := rnd.total_score::text
             || CASE WHEN coalesce(rnd.holes_played, rnd.holes_declared) = 9 THEN ' (9 holes)' ELSE '' END;

  FOREACH v_pid IN ARRAY v_new LOOP
    -- Did they already post this game (played the same day) and tag you?
    -- Then the two rounds are linked straight away.
    SELECT rp.id, rp.round_id INTO v_their_row, v_their_round
    FROM public.round_partners rp
    JOIN public.rounds pr ON pr.id = rp.round_id
    WHERE rp.tagger_id = v_pid
      AND rp.partner_id = uid
      AND rp.partner_round_id IS NULL
      AND pr.user_id = v_pid
      AND NOT coalesce(pr.is_deleted, false)
      AND NOT coalesce(pr.is_private, false)
      AND pr.played_at::date = rnd.played_at::date
    ORDER BY pr.created_at DESC, pr.id
    LIMIT 1;

    INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id)
    VALUES (p_round_id, uid, v_pid, v_their_round);

    IF v_their_round IS NOT NULL THEN
      UPDATE public.round_partners SET partner_round_id = p_round_id WHERE id = v_their_row;
      IF v_notify
         AND NOT EXISTS (SELECT 1 FROM public.notifications n
                         WHERE n.user_id = v_pid AND n.actor_id = uid
                           AND n.type = 'partner_tag' AND n.round_id = p_round_id) THEN
        IF public.dogleg_notify(v_pid, 'partner_tag', uid,
             me.username || ' logged their score from your round' || coalesce(': ' || v_score, ''), p_round_id) THEN
          -- They hear about this round once: the "x posted a round" (or
          -- big-moment) note about it goes
          DELETE FROM public.notifications
          WHERE user_id = v_pid AND actor_id = uid
            AND type IN ('friend_round', 'milestone') AND round_id = p_round_id;
        END IF;
      END IF;
    ELSIF v_notify
          AND NOT EXISTS (SELECT 1 FROM public.notifications n
                          WHERE n.user_id = v_pid AND n.actor_id = uid
                            AND n.type = 'partner_tag' AND n.round_id = p_round_id)
          -- Someone who keeps posting rounds can't keep pinging the same golfer
          AND (SELECT count(*) FROM public.notifications n
               WHERE n.user_id = v_pid AND n.actor_id = uid
                 AND n.type = 'partner_tag' AND n.created_at > now() - interval '1 day') < 3 THEN
      PERFORM public.dogleg_notify(v_pid, 'partner_tag', uid,
        me.username || ' played with you' || coalesce(' at ' || v_place, '')
        || '. Log your score from the round →', p_round_id);
    END IF;
  END LOOP;

  RETURN public.get_round_partners(ARRAY[p_round_id]);
END;
$$;

-- A tagged golfer logged their own score from that game (p_my_round_id is
-- their new round): link the two rounds, tag the golfer who tagged them on
-- their round too (unless it already has 7 partners, or that golfer took
-- themselves off it with remove_me_from_round), and tell that golfer,
-- the first time only, and only when your round was played in the last 7
-- days and posted within 7 days of playing it. When that message goes out,
-- your "x posted a round" (or big-moment) notification about the same
-- round is taken back from them, so they hear about it once (a golfer who
-- switched off "Playing partners" keeps it).
-- Returns { status: linked | already_linked | relinked, tagged_back:
-- true/false, partners: get_round_partners for both rounds }.
-- Errors: 42501 not signed in, banned, not your round, or you weren't
-- tagged on that round; 22023 your round is private (or no username);
-- P0002 the round you were tagged on is no longer available.
CREATE OR REPLACE FUNCTION public.link_partner_round(p_tagged_round_id uuid, p_my_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  me public.profiles;
  mine public.rounds;
  theirs public.rounds;
  tag public.round_partners;
  v_prev uuid;
  v_back boolean := false;
  v_score text;
  v_notify boolean;   -- tell them? (the 7-day rule, as in set_round_partners)
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO me FROM public.profiles WHERE id = uid;
  IF NOT FOUND OR btrim(coalesce(me.username, '')) = '' THEN
    RAISE EXCEPTION 'Pick a username first' USING ERRCODE = '22023';
  END IF;
  IF coalesce(me.is_banned, false) THEN
    RAISE EXCEPTION 'This account can''t tag playing partners' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO mine FROM public.rounds WHERE id = p_my_round_id FOR UPDATE;
  IF NOT FOUND OR mine.user_id IS DISTINCT FROM uid OR coalesce(mine.is_deleted, false) THEN
    RAISE EXCEPTION 'You can only link your own round' USING ERRCODE = '42501';
  END IF;
  IF coalesce(mine.is_private, false) THEN
    RAISE EXCEPTION 'This round is private, so it can''t be linked to your playing partners'' rounds'
      USING ERRCODE = '22023';
  END IF;

  -- Being tagged is the permission. (Checked before anything is said about
  -- the round itself, so nobody else learns whether it exists.)
  SELECT * INTO tag FROM public.round_partners
  WHERE round_id = p_tagged_round_id AND partner_id = uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You weren''t tagged on that round' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO theirs FROM public.rounds WHERE id = p_tagged_round_id;
  IF NOT FOUND OR coalesce(theirs.is_deleted, false) OR coalesce(theirs.is_private, false)
     OR public.dogleg_is_banned(theirs.user_id) THEN
    RAISE EXCEPTION 'That round isn''t available any more' USING ERRCODE = 'P0002';
  END IF;

  v_prev := tag.partner_round_id;
  UPDATE public.round_partners SET partner_round_id = p_my_round_id WHERE id = tag.id;

  -- Linked to a different round before: that one no longer claims this game
  IF v_prev IS NOT NULL AND v_prev <> p_my_round_id THEN
    UPDATE public.round_partners SET partner_round_id = NULL
    WHERE round_id = v_prev AND partner_id = theirs.user_id AND partner_round_id = p_tagged_round_id;
  END IF;

  -- Tag them back on your round, pointing at theirs
  UPDATE public.round_partners SET partner_round_id = p_tagged_round_id
  WHERE round_id = p_my_round_id AND partner_id = theirs.user_id;
  IF FOUND THEN
    v_back := true;
  ELSIF (SELECT count(*) FROM public.round_partners WHERE round_id = p_my_round_id) < 7
        -- (not if they took themselves off your round before)
        AND NOT EXISTS (SELECT 1 FROM public.round_partner_removals x
                        WHERE x.round_id = p_my_round_id AND x.partner_id = theirs.user_id) THEN
    INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id)
    VALUES (p_my_round_id, uid, theirs.user_id, p_tagged_round_id);
    v_back := true;
  END IF;

  -- Only about a round played in the last 7 days and posted within 7 days
  -- of playing it (linking still happens either way)
  v_notify := mine.played_at IS NOT NULL
    AND NOT coalesce(public.dogleg_round_backdated(mine.played_at::date, coalesce(mine.created_at, now())), true)
    AND NOT coalesce(public.dogleg_round_backdated(mine.played_at::date, now()), true);

  IF v_prev IS NULL AND v_notify AND NOT EXISTS (
       SELECT 1 FROM public.notifications n
       WHERE n.user_id = theirs.user_id AND n.actor_id = uid
         AND n.type = 'partner_tag' AND n.round_id = p_my_round_id) THEN
    v_score := mine.total_score::text
               || CASE WHEN coalesce(mine.holes_played, mine.holes_declared) = 9 THEN ' (9 holes)' ELSE '' END;
    IF public.dogleg_notify(theirs.user_id, 'partner_tag', uid,
         me.username || ' logged their score from your round' || coalesce(': ' || v_score, ''), p_my_round_id) THEN
      -- One notification about this round, not two: the "x posted a round"
      -- (or big-moment) note it already sent them goes. Only after the
      -- message really went out, so a golfer who switched off "Playing
      -- partners" still hears about the round.
      DELETE FROM public.notifications
      WHERE user_id = theirs.user_id AND actor_id = uid
        AND type IN ('friend_round', 'milestone') AND round_id = p_my_round_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'status', CASE WHEN v_prev IS NULL THEN 'linked'
                   WHEN v_prev = p_my_round_id THEN 'already_linked'
                   ELSE 'relinked' END,
    'tagged_back', v_back,
    'partners', public.get_round_partners(ARRAY[p_my_round_id, p_tagged_round_id]));
END;
$$;

-- Take yourself off someone else's round: you were tagged as a playing
-- partner and don't want to be (you weren't there, or don't know them).
-- Removes your tag, unlinks your own round of that game from it, takes back
-- your "played with you" notification, and makes sure the round's golfer
-- can't tag you on it again (set_round_partners leaves you off). If you had
-- claimed a friend's typed name on it from a claim link, that name stays
-- off the round too, like "Remove my name", the claim still counts toward
-- your 5 a day (round_claim_blocks), and if the claim made the round's
-- golfer follow you, he doesn't any more. Your own rounds aren't changed
-- otherwise (you can edit those yourself).
-- Returns { status: removed | not_tagged }. Errors: 42501 not signed in.
-- Works whatever the round's state (private, hidden, a banned golfer's), and
-- for banned accounts too: it only ever removes the caller.
CREATE OR REPLACE FUNCTION public.remove_me_from_round(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  removed int := 0;
  v_claimed_name text;
  v_claimed_at timestamptz;
  v_followed_back boolean;
  v_poster uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  -- One claim at a time per golfer (claim_links.sql takes the same lock):
  -- taking yourself off can't race a claim of yours on another round
  PERFORM pg_advisory_xact_lock(hashtextextended('dogleg_claim:' || uid::text, 0));

  -- (the claim columns are read through to_jsonb: they only exist once
  -- claim_links.sql has run)
  WITH gone AS (
    DELETE FROM public.round_partners rp
    WHERE rp.round_id = p_round_id AND rp.partner_id = uid
    RETURNING nullif(btrim(to_jsonb(rp) ->> 'claimed_name'), '') AS claimed_name,
              (to_jsonb(rp) ->> 'claimed_at')::timestamptz AS claimed_at,
              coalesce((to_jsonb(rp) ->> 'claim_followed_back')::boolean, false) AS followed_back
  )
  SELECT count(*), max(g.claimed_name), max(g.claimed_at), bool_or(g.followed_back)
    INTO removed, v_claimed_name, v_claimed_at, v_followed_back
  FROM gone g;
  IF removed = 0 THEN
    RETURN jsonb_build_object('status', 'not_tagged');
  END IF;

  -- A claim taken back: it still counts toward the 5 claims a day, and the
  -- follow back the claim made for the round's golfer goes, unless you are
  -- still on another of their rounds (dogleg_undo_claim_follow)
  IF v_claimed_at IS NOT NULL THEN
    INSERT INTO public.round_claim_blocks (round_id, partner_id)
    VALUES (p_round_id, uid)
    ON CONFLICT (round_id, partner_id) DO NOTHING;
    IF coalesce(v_followed_back, false) THEN
      SELECT r.user_id INTO v_poster FROM public.rounds r WHERE r.id = p_round_id;
      PERFORM public.dogleg_undo_claim_follow(v_poster, uid, v_claimed_at);
    END IF;
  END IF;

  -- Never put back on this round
  INSERT INTO public.round_partner_removals (round_id, partner_id)
  VALUES (p_round_id, uid)
  ON CONFLICT (round_id, partner_id) DO NOTHING;

  -- A typed name they had claimed ("Jake") stays off the round too, as if
  -- they had tapped "Remove my name": an older list, or the name typed
  -- again, doesn't put it back with a new claim link
  IF v_claimed_name IS NOT NULL AND char_length(v_claimed_name) <= 40 THEN
    INSERT INTO public.round_name_removals (round_id, name_lower)
    VALUES (p_round_id, lower(v_claimed_name))
    ON CONFLICT (round_id, name_lower) DO NOTHING;
  END IF;

  -- Your round no longer claims to be the same game as theirs
  UPDATE public.round_partners
  SET partner_round_id = NULL
  WHERE tagger_id = uid AND partner_round_id = p_round_id;

  -- ...and the "played with you" notification about it goes
  DELETE FROM public.notifications
  WHERE user_id = uid AND type = 'partner_tag' AND round_id = p_round_id;

  RETURN jsonb_build_object('status', 'removed');
END;
$$;

-- The golfers you played with most recently (you tagged them, or they tagged
-- you), newest game first, for the "Played with" picker:
-- [ { id, username, full_name, avatar_url } ]. Never banned golfers or
-- accounts without a username. Runs with the caller's rights, so a round
-- you can't see never counts.
CREATE OR REPLACE FUNCTION public.get_recent_partners(p_limit integer DEFAULT 8)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
WITH me AS (
  SELECT auth.uid() AS id
),
games AS (
  SELECT rp.partner_id AS other, r.played_at::date AS played_on, rp.created_at
  FROM public.round_partners rp
  JOIN public.rounds r ON r.id = rp.round_id
  WHERE rp.tagger_id = (SELECT id FROM me)
    AND rp.partner_id IS NOT NULL
    AND NOT coalesce(r.is_deleted, false)
  UNION ALL
  SELECT rp.tagger_id, r.played_at::date, rp.created_at
  FROM public.round_partners rp
  JOIN public.rounds r ON r.id = rp.round_id
  WHERE rp.partner_id = (SELECT id FROM me)
    AND NOT coalesce(r.is_deleted, false)
    AND NOT coalesce(r.is_private, false)
),
latest AS (
  SELECT g.other, max(g.played_on) AS played_on, max(g.created_at) AS tagged_at
  FROM games g
  GROUP BY g.other
),
picked AS (
  SELECT p.id, p.username, p.full_name, p.avatar_url, l.played_on, l.tagged_at
  FROM latest l
  JOIN public.profiles p ON p.id = l.other
  WHERE p.id <> (SELECT id FROM me)
    AND NOT coalesce(p.is_banned, false)
    AND btrim(coalesce(p.username, '')) <> ''
  ORDER BY l.played_on DESC NULLS LAST, l.tagged_at DESC, p.id
  LIMIT greatest(1, least(coalesce(p_limit, 8), 20))
)
SELECT coalesce(jsonb_agg(
  jsonb_build_object('id', k.id, 'username', k.username, 'full_name', k.full_name, 'avatar_url', k.avatar_url)
  ORDER BY k.played_on DESC NULLS LAST, k.tagged_at DESC, k.id), '[]'::jsonb)
FROM picked k;
$$;

INSERT INTO dogleg_growth_report (item, result)
VALUES ('playing partners', (SELECT count(*) FROM public.round_partners) || ' tagged so far');


-- ============================================================================
-- PART 7 — The Dogleg Cup: this week's board among you and who you follow
--   get_weekly_cup(time zone) ranks you and everyone you follow by your best
--   Dogleg Score this week (Monday to Sunday in that time zone; New York if
--   it isn't a real zone name), using the date each round was played. Ties:
--   more strokes better than usual, then whoever posted first. Only public
--   rounds count, your own private ones included (everyone on the board can
--   see it), and never hidden rounds or banned golfers. Returns
--   { week_start, week_end, ends_at (next Monday 00:00 there), tz,
--     leaders: top 10 (plus you at the end if you are further down),
--     me: your row or null, field_size: how many golfers you follow (who you
--     compete with), players: how many are on the board this week,
--     last_week: last week's winner or null,
--     my_unscored: how many of your public rounds this week have no Dogleg
--     Score yet (a golfer's first rated round only sets their baseline), so
--     the card can say why you aren't on the board instead of "post a round" }
--   Each row: { rank, user_id, username, full_name, avatar_url, best_score,
--   rounds (this week), round_id, short_code, course_name, club_name,
--   total_score, holes_played, is_me } (the best round's details).
--   Runs with the caller's rights: it only reads rounds the caller can see
--   anyway, and filters privacy itself as well.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_weekly_cup(p_tz text DEFAULT 'America/New_York')
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_tz text := 'America/New_York';
  v_start date;
  v_end date;
  v_ends_at timestamptz;
  result jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  -- Only a real zone name is used (not "EST" or "UTC+3", which Postgres reads
  -- in surprising ways). Looking the name up takes a few milliseconds, so
  -- New York, the default, skips it.
  IF p_tz IS NOT NULL AND p_tz <> v_tz AND length(p_tz) <= 64
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_tz) THEN
    v_tz := p_tz;
  END IF;

  v_start := date_trunc('week', now() AT TIME ZONE v_tz)::date;   -- this Monday there
  v_end := v_start + 6;                                           -- Sunday
  v_ends_at := (v_start + 7)::timestamp AT TIME ZONE v_tz;        -- next Monday 00:00 there

  WITH field AS (
    -- you, and everyone you follow
    SELECT p.id, p.username, p.full_name, p.avatar_url
    FROM public.profiles p
    WHERE (p.id = uid
           OR p.id IN (SELECT f.following_id FROM public.follows f WHERE f.follower_id = uid))
      AND NOT coalesce(p.is_banned, false)
  ),
  played AS (
    -- this week's and last week's rounds (by the date played, as entered)
    SELECT r.id, r.user_id, r.short_code, r.course_name, r.club_name, r.total_score, r.holes_played,
           r.dogleg_score, r.strokes_vs_usual, r.created_at,
           CASE WHEN r.played_at::date >= v_start THEN 'this' ELSE 'last' END AS wk
    FROM public.rounds r
    JOIN field f ON f.id = r.user_id
    WHERE r.played_at >= v_start - 8          -- (lets Postgres use the played_at index)
      AND r.played_at::date BETWEEN v_start - 7 AND v_end
      AND r.dogleg_score IS NOT NULL
      AND NOT coalesce(r.is_deleted, false)
      AND NOT coalesce(r.is_private, false)
  ),
  best AS (
    -- each golfer's best round of the week, and how many they played
    SELECT DISTINCT ON (pl.wk, pl.user_id)
           pl.*, count(*) OVER (PARTITION BY pl.wk, pl.user_id) AS n_rounds
    FROM played pl
    -- (strokes_vs_usual is "usual minus this round": bigger = better, so DESC)
    ORDER BY pl.wk, pl.user_id, pl.dogleg_score DESC, pl.strokes_vs_usual DESC NULLS LAST, pl.created_at, pl.id
  ),
  ranked AS (
    SELECT b.*,
           row_number() OVER (PARTITION BY b.wk
                              ORDER BY b.dogleg_score DESC, b.strokes_vs_usual DESC NULLS LAST,
                                       b.created_at, b.id) AS rnk
    FROM best b
  ),
  board AS (
    SELECT rk.wk, rk.rnk, (rk.user_id = uid) AS is_me,
           jsonb_build_object(
             'rank', rk.rnk,
             'user_id', rk.user_id,
             'username', f.username,
             'full_name', f.full_name,
             'avatar_url', f.avatar_url,
             'best_score', rk.dogleg_score,
             'rounds', rk.n_rounds,
             'round_id', rk.id,
             'short_code', rk.short_code,
             'course_name', rk.course_name,
             'club_name', rk.club_name,
             'total_score', rk.total_score,
             'holes_played', rk.holes_played,
             'is_me', rk.user_id = uid) AS j
    FROM ranked rk
    JOIN field f ON f.id = rk.user_id
  )
  SELECT jsonb_build_object(
           'week_start', v_start,
           'week_end', v_end,
           'ends_at', v_ends_at,
           'tz', v_tz,
           'leaders', coalesce((SELECT jsonb_agg(b.j ORDER BY b.rnk) FROM board b
                                WHERE b.wk = 'this' AND (b.rnk <= 10 OR b.is_me)), '[]'::jsonb),
           'me', (SELECT b.j FROM board b WHERE b.wk = 'this' AND b.is_me),
           'field_size', (SELECT count(*) FROM field WHERE id <> uid),
           'players', (SELECT count(*) FROM board b WHERE b.wk = 'this'),
           'last_week', (SELECT b.j FROM board b WHERE b.wk = 'last' AND b.rnk = 1),
           'my_unscored', (SELECT count(*) FROM public.rounds r
                           WHERE r.user_id = uid
                             AND r.played_at >= v_start - 1   -- (lets Postgres use the played_at index)
                             AND r.played_at::date BETWEEN v_start AND v_end
                             AND r.dogleg_score IS NULL
                             AND NOT coalesce(r.is_deleted, false)
                             AND NOT coalesce(r.is_private, false)))
    INTO result;

  RETURN result;
END;
$$;

INSERT INTO dogleg_growth_report (item, result)
VALUES ('Dogleg Cup', 'on: weekly board of you and who you follow');


-- ============================================================================
-- PART 8 — "Your 2026 on Dogleg": the year in review
--   get_year_recap(year) sums up the signed-in golfer's own year for the
--   tap-through story at /recap and its share image. The year defaults to
--   this year, or to last year during January (while people are still
--   sharing it). It reads only the caller's own account: their rounds
--   played that year, minus any a moderator hid. Their own private rounds
--   count too: the story is shown to them alone, and they decide what to
--   share. Returns
--     { year, through (the last day covered), complete (the year is over),
--       rounds, rounds_18, rounds_9, holes, strokes, courses,
--       avg_score_18, avg_dogleg_score,
--       most_played_course: { course_id, course_name, club_name, rounds,
--         best_score, private_only (every round there was private) } | null,
--       best_round: the lowest full 18-hole score (ties: the latest)
--         { id, short_code, total_score, par, vs_par, played_at, course_id,
--           course_name, club_name, dogleg_score, is_private } | null,
--       best_dogleg_round: the best Dogleg Score (ties: more strokes better
--         than usual, then the latest) { id, short_code, dogleg_score,
--         strokes_vs_usual, total_score, holes_played, played_at, course_id,
--         course_name, club_name, is_private } | null,
--       handicap: { start (index on 1 January), end (at the end of the
--         year; today's for this year), change } (null before an index),
--       birdies, eagles (or better), aces, pars, holes_with_scores,
--         most_birdies_in_a_round (hole-by-hole rounds only),
--       achievements: [ { type, label, count, round_id, played_at } ] (the
--         biggest first; label and round from the latest one),
--       achievements_count,
--       reactions_received, comments_received, fans (how many golfers),
--       biggest_fan: { id, username, full_name, avatar_url, reactions,
--         comments } | null (whoever reacted most),
--       top_partner: { id, username, full_name, avatar_url, name, rounds }
--         | null (a Dogleg golfer, or a friend's name you tagged),
--       reactions_given, comments_given (on other golfers' rounds of that
--         year), golfers_invited (joined from your invite that year),
--       rounds_by_month: [12 numbers], busiest_month (1-12) | null,
--       longest_streak_weeks (weeks in a row with a round),
--       first_round_on, last_round_on }
--   Other golfers only appear where it is safe: never banned accounts,
--   hidden comments, or anything from someone else's private or hidden
--   round. SECURITY DEFINER because the handicap comes from the stats
--   engine's own helper (dogleg_index_as_of), which the app may not call;
--   it takes no user id, so it can only ever read the caller's own year.
--   Errors: 42501 not signed in; 22023 a year before 2000 or after this one.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_year_recap(p_year integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- The order the story lists badges in (the keys stats_layer.sql stamps)
  badge_order constant text[] := ARRAY['broke_70', 'broke_80', 'broke_90', 'broke_100',
                                       'personal_best', 'course_pr', 'most_birdies',
                                       'best_vs_par', 'rounds_milestone', 'first_round'];
  zero_id constant uuid := '00000000-0000-0000-0000-000000000000';
  uid uuid := auth.uid();
  v_today date := current_date;
  v_this_year int := extract(year FROM current_date)::int;
  v_year int;
  v_from date;
  v_to date;
  v_start numeric;
  v_end numeric;
  result jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to see your year on Dogleg' USING ERRCODE = '42501';
  END IF;

  -- January still belongs to last year's story
  v_year := coalesce(p_year, CASE WHEN extract(month FROM v_today) = 1
                                  THEN v_this_year - 1 ELSE v_this_year END);
  IF v_year < 2000 OR v_year > v_this_year THEN
    RAISE EXCEPTION 'Pick a year from 2000 to %', v_this_year USING ERRCODE = '22023';
  END IF;
  v_from := make_date(v_year, 1, 1);
  v_to := make_date(v_year + 1, 1, 1);

  -- The handicap index on 1 January and at the end of the year (today's,
  -- for this year), by the stats engine's own rule: from the rounds played
  -- before that day. ('-infinity' puts the cut before every round played
  -- on the day itself.)
  v_start := public.dogleg_index_as_of(uid, v_from::timestamptz, '-infinity'::timestamptz, zero_id);
  v_end := public.dogleg_index_as_of(uid, v_to::timestamptz, '-infinity'::timestamptz, zero_id);

  WITH mine AS (
    -- the golfer's own rounds of the year (to_jsonb: these columns are
    -- int[], text[], json or jsonb depending on the database)
    SELECT r.id, r.short_code, r.course_id::text AS course_id, r.course_name, r.club_name,
           r.played_at::date AS played_on, r.created_at, r.total_score, r.par,
           coalesce(r.holes_played, r.holes_declared)::int AS holes,
           r.dogleg_score, r.strokes_vs_usual,
           coalesce(r.is_private, false) AS is_private,
           public.dogleg_counts_for_records(r.holes_played, r.differential, r.total_score) AS counts,
           public.dogleg_nums(to_jsonb(r.scores_by_hole)) AS scores_arr,
           public.dogleg_nums(to_jsonb(r.course_pars)) AS pars_arr,
           CASE WHEN jsonb_typeof(to_jsonb(r.achievements)) = 'array'
                THEN to_jsonb(r.achievements) ELSE '[]'::jsonb END AS badges,
           -- Custom courses share a made-up id ('-1'), so they go by name
           CASE WHEN nullif(btrim(r.course_id::text), '') IS NULL OR btrim(r.course_id::text) = '-1'
                THEN 'name:' || lower(coalesce(btrim(r.club_name), '') || '|' || coalesce(btrim(r.course_name), ''))
                ELSE r.course_id::text END AS course_key
    FROM public.rounds r
    WHERE r.user_id = uid
      AND NOT coalesce(r.is_deleted, false)
      AND r.played_at >= v_from
      AND r.played_at < v_to
  ),
  hole_rows AS (
    -- one row per scored hole of the hole-by-hole rounds (the Stats tab's rule)
    SELECT m.id, m.scores_arr[i] AS score, m.pars_arr[i] AS hole_par
    FROM mine m
    CROSS JOIN generate_series(1, 18) AS i
    WHERE array_length(m.scores_arr, 1) = 18 AND array_length(m.pars_arr, 1) = 18
      AND m.scores_arr[i] IS NOT NULL AND m.pars_arr[i] IS NOT NULL
  ),
  hole_totals AS (
    SELECT count(*) FILTER (WHERE h.score = h.hole_par - 1) AS birdies,
           count(*) FILTER (WHERE h.score <= h.hole_par - 2) AS eagles,
           count(*) FILTER (WHERE h.score = 1) AS aces,
           count(*) FILTER (WHERE h.score = h.hole_par) AS pars,
           count(*) AS holes_with_scores
    FROM hole_rows h
  ),
  birdie_rounds AS (
    -- birdies or better in each round (as the "most birdies" badge counts them)
    SELECT h.id, count(*) FILTER (WHERE h.score <= h.hole_par - 1) AS n
    FROM hole_rows h
    GROUP BY h.id
  ),
  course_rows AS (
    SELECT m.course_key,
           (array_agg(m.course_id ORDER BY m.played_on DESC, m.created_at DESC))[1] AS course_id,
           (array_agg(m.course_name ORDER BY m.played_on DESC, m.created_at DESC))[1] AS course_name,
           (array_agg(m.club_name ORDER BY m.played_on DESC, m.created_at DESC))[1] AS club_name,
           count(*) AS rounds,
           min(m.total_score) FILTER (WHERE m.counts) AS best_score,
           bool_and(m.is_private) AS private_only,
           max(m.played_on) AS last_on
    FROM mine m
    GROUP BY m.course_key
  ),
  fan_reactions AS (
    SELECT x.user_id, count(*) AS n
    FROM public.reactions x
    JOIN mine m ON m.id = x.round_id
    WHERE x.user_id <> uid
    GROUP BY x.user_id
  ),
  fan_comments AS (
    SELECT c.user_id, count(*) AS n
    FROM public.comments c
    JOIN mine m ON m.id = c.round_id
    WHERE c.user_id <> uid
      AND NOT coalesce(c.is_deleted, false)
    GROUP BY c.user_id
  ),
  fans AS (
    -- everyone who reacted to or commented on those rounds, minus banned accounts
    SELECT p.id, p.username, p.full_name, p.avatar_url,
           coalesce(fr.n, 0) AS reactions, coalesce(fc.n, 0) AS comments
    FROM (SELECT user_id FROM fan_reactions UNION SELECT user_id FROM fan_comments) u
    JOIN public.profiles p ON p.id = u.user_id
    LEFT JOIN fan_reactions fr ON fr.user_id = u.user_id
    LEFT JOIN fan_comments fc ON fc.user_id = u.user_id
    WHERE NOT coalesce(p.is_banned, false)
  ),
  partner_games AS (
    -- who you tagged on your rounds of the year (golfers and friends' names)...
    SELECT CASE WHEN rp.partner_id IS NOT NULL THEN 'golfer:' || rp.partner_id::text
                ELSE 'name:' || lower(rp.partner_name) END AS k,
           rp.partner_id, rp.partner_name, m.played_on, rp.created_at
    FROM public.round_partners rp
    JOIN mine m ON m.id = rp.round_id
    UNION ALL
    -- ...and golfers who tagged you on their own rounds of the year, only
    -- where you could see that round (not private, not hidden)
    SELECT 'golfer:' || r.user_id::text, r.user_id, NULL::text, r.played_at::date, rp.created_at
    FROM public.round_partners rp
    JOIN public.rounds r ON r.id = rp.round_id
    WHERE rp.partner_id = uid
      AND r.user_id <> uid
      AND NOT coalesce(r.is_deleted, false)
      AND NOT coalesce(r.is_private, false)
      AND r.played_at >= v_from
      AND r.played_at < v_to
  ),
  partners AS (
    -- one game per partner per day (both of you tagging it is still one game)
    SELECT g.k,
           (array_agg(g.partner_id) FILTER (WHERE g.partner_id IS NOT NULL))[1] AS partner_id,
           (array_agg(g.partner_name ORDER BY g.created_at DESC)
              FILTER (WHERE g.partner_name IS NOT NULL))[1] AS partner_name,
           count(DISTINCT g.played_on) AS rounds,
           max(g.played_on) AS last_on
    FROM partner_games g
    GROUP BY g.k
  ),
  top_partner AS (
    SELECT pa.partner_id, pa.partner_name, pa.rounds, p.username, p.full_name, p.avatar_url
    FROM partners pa
    LEFT JOIN public.profiles p ON p.id = pa.partner_id
    WHERE pa.partner_id IS NULL
       OR (p.id IS NOT NULL AND NOT coalesce(p.is_banned, false) AND btrim(coalesce(p.username, '')) <> '')
    -- ties: a Dogleg golfer before a name, then whoever you played with last
    ORDER BY pa.rounds DESC, (pa.partner_id IS NULL), pa.last_on DESC, pa.k
    LIMIT 1
  ),
  badge_rows AS (
    SELECT b.value ->> 'type' AS type, b.value ->> 'label' AS label,
           m.id AS round_id, m.played_on, m.created_at
    FROM mine m
    CROSS JOIN LATERAL jsonb_array_elements(m.badges) AS b(value)
    WHERE jsonb_typeof(b.value) = 'object'
      AND coalesce(b.value ->> 'type', '') <> ''
  ),
  badge_groups AS (
    SELECT bd.type, count(*) AS n,
           (array_agg(bd.label ORDER BY bd.played_on DESC, bd.created_at DESC))[1] AS label,
           (array_agg(bd.round_id ORDER BY bd.played_on DESC, bd.created_at DESC))[1] AS round_id,
           max(bd.played_on) AS played_on
    FROM badge_rows bd
    GROUP BY bd.type
  ),
  months AS (
    SELECT g.mon, count(m.id) AS n
    FROM generate_series(1, 12) AS g(mon)
    LEFT JOIN mine m ON extract(month FROM m.played_on)::int = g.mon
    GROUP BY g.mon
  ),
  weeks AS (
    SELECT DISTINCT date_trunc('week', m.played_on::timestamp)::date AS wk
    FROM mine m
  ),
  streaks AS (
    -- weeks in a row share a group: the week minus 7 days per week counted
    SELECT w.wk - (7 * row_number() OVER (ORDER BY w.wk))::int AS grp
    FROM weeks w
  )
  SELECT jsonb_build_object(
    'year', v_year,
    'through', least(v_to - 1, v_today),
    'complete', v_today >= v_to,
    'rounds', (SELECT count(*) FROM mine),
    'rounds_18', (SELECT count(*) FROM mine WHERE holes = 18),
    'rounds_9', (SELECT count(*) FROM mine WHERE holes = 9),
    'holes', (SELECT coalesce(sum(holes), 0) FROM mine),
    'strokes', (SELECT coalesce(sum(total_score), 0) FROM mine),
    'courses', (SELECT count(*) FROM course_rows),
    'avg_score_18', (SELECT round(avg(total_score), 1) FROM mine WHERE counts),
    'avg_dogleg_score', (SELECT round(avg(dogleg_score), 1) FROM mine),
    'most_played_course', (
      SELECT jsonb_build_object(
               'course_id', CASE WHEN c.course_key LIKE 'name:%' THEN NULL ELSE c.course_id END,
               'course_name', c.course_name,
               'club_name', c.club_name,
               'rounds', c.rounds,
               'best_score', c.best_score,
               'private_only', c.private_only)
      FROM course_rows c
      ORDER BY c.rounds DESC, c.last_on DESC, c.course_key
      LIMIT 1),
    'best_round', (
      SELECT jsonb_build_object(
               'id', m.id, 'short_code', m.short_code,
               'total_score', m.total_score, 'par', m.par, 'vs_par', m.total_score - m.par,
               'played_at', m.played_on,
               'course_id', m.course_id, 'course_name', m.course_name, 'club_name', m.club_name,
               'dogleg_score', m.dogleg_score, 'is_private', m.is_private)
      FROM mine m
      WHERE m.counts
      ORDER BY m.total_score, m.played_on DESC, m.created_at DESC, m.id
      LIMIT 1),
    'best_dogleg_round', (
      SELECT jsonb_build_object(
               'id', m.id, 'short_code', m.short_code,
               'dogleg_score', m.dogleg_score, 'strokes_vs_usual', m.strokes_vs_usual,
               'total_score', m.total_score, 'holes_played', m.holes,
               'played_at', m.played_on,
               'course_id', m.course_id, 'course_name', m.course_name, 'club_name', m.club_name,
               'is_private', m.is_private)
      FROM mine m
      WHERE m.dogleg_score IS NOT NULL
      -- (strokes_vs_usual: bigger = further better than usual, so DESC)
      ORDER BY m.dogleg_score DESC, m.strokes_vs_usual DESC NULLS LAST, m.played_on DESC,
               m.created_at DESC, m.id
      LIMIT 1),
    'handicap', jsonb_build_object('start', v_start, 'end', v_end, 'change', round(v_end - v_start, 1)),
    'birdies', (SELECT birdies FROM hole_totals),
    'eagles', (SELECT eagles FROM hole_totals),
    'aces', (SELECT aces FROM hole_totals),
    'pars', (SELECT pars FROM hole_totals),
    'holes_with_scores', (SELECT holes_with_scores FROM hole_totals),
    'most_birdies_in_a_round', (SELECT max(n) FROM birdie_rounds),
    'achievements', coalesce((
      SELECT jsonb_agg(jsonb_build_object('type', bg.type, 'label', bg.label, 'count', bg.n,
                                          'round_id', bg.round_id, 'played_at', bg.played_on)
                       ORDER BY coalesce(array_position(badge_order, bg.type), 999), bg.n DESC, bg.type)
      FROM badge_groups bg), '[]'::jsonb),
    'achievements_count', (SELECT count(*) FROM badge_rows),
    'reactions_received', (SELECT coalesce(sum(f.reactions), 0) FROM fans f),
    'comments_received', (SELECT coalesce(sum(f.comments), 0) FROM fans f),
    'fans', (SELECT count(*) FROM fans),
    'biggest_fan', (
      SELECT jsonb_build_object('id', f.id, 'username', f.username, 'full_name', f.full_name,
                                'avatar_url', f.avatar_url, 'reactions', f.reactions,
                                'comments', f.comments)
      FROM fans f
      WHERE btrim(coalesce(f.username, '')) <> ''
      ORDER BY f.reactions DESC, f.comments DESC, lower(f.username), f.id
      LIMIT 1),
    'top_partner', (
      SELECT jsonb_build_object('id', t.partner_id, 'username', t.username, 'full_name', t.full_name,
                                'avatar_url', t.avatar_url, 'name', t.partner_name, 'rounds', t.rounds)
      FROM top_partner t),
    -- (only rounds you can still see: not private, not hidden, golfer not banned)
    'reactions_given', (
      SELECT count(*)
      FROM public.reactions x
      JOIN public.rounds r ON r.id = x.round_id
      JOIN public.profiles o ON o.id = r.user_id
      WHERE x.user_id = uid
        AND r.user_id <> uid
        AND NOT coalesce(r.is_deleted, false)
        AND NOT coalesce(r.is_private, false)
        AND NOT coalesce(o.is_banned, false)
        AND r.played_at >= v_from
        AND r.played_at < v_to),
    'comments_given', (
      SELECT count(*)
      FROM public.comments c
      JOIN public.rounds r ON r.id = c.round_id
      JOIN public.profiles o ON o.id = r.user_id
      WHERE c.user_id = uid
        AND NOT coalesce(c.is_deleted, false)
        AND r.user_id <> uid
        AND NOT coalesce(r.is_deleted, false)
        AND NOT coalesce(r.is_private, false)
        AND NOT coalesce(o.is_banned, false)
        AND r.played_at >= v_from
        AND r.played_at < v_to),
    'golfers_invited', (
      SELECT count(*)
      FROM public.referrals rf
      JOIN public.profiles p ON p.id = rf.invitee_id
      WHERE rf.inviter_id = uid
        AND NOT coalesce(p.is_banned, false)
        AND rf.created_at >= v_from
        AND rf.created_at < v_to),
    'rounds_by_month', (SELECT jsonb_agg(mo.n ORDER BY mo.mon) FROM months mo),
    'busiest_month', (SELECT mo.mon FROM months mo WHERE mo.n > 0 ORDER BY mo.n DESC, mo.mon LIMIT 1),
    'longest_streak_weeks', coalesce((SELECT max(s.cnt) FROM (SELECT count(*) AS cnt FROM streaks GROUP BY grp) s), 0),
    'first_round_on', (SELECT min(played_on) FROM mine),
    'last_round_on', (SELECT max(played_on) FROM mine)
  )
  INTO result;

  RETURN result;
END;
$$;

INSERT INTO dogleg_growth_report (item, result)
VALUES ('year in review', 'on: get_year_recap(year) for the /recap story');


-- ============================================================================
-- PART 9 — Who may call what
--   The app may call the public functions; the dogleg_* helpers are
--   internal (triggers and the functions above use them).
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.dogleg_notify(uuid, text, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_capture_profile_newsletter() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_signup_wanted_newsletter(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_uuid_or_null(text) FROM PUBLIC, anon, authenticated;
-- PART 4 and 5: trigger functions and their helper (the triggers still run)
REVOKE EXECUTE ON FUNCTION public.dogleg_round_place(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_round_backdated(date, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_undo_claim_follow(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_round_social() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_comment_social() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.set_newsletter_opt_in(boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_signup_newsletter() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_starter_follows(double precision, double precision, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_invite(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_referral_stats(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_newsletter_subscribers_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_newsletter_optouts_admin(timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_onboarding_settings_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_featured_golfers_admin(text[]) FROM PUBLIC, anon;
-- PART 6 and 7: signed-in golfers only
REVOKE EXECUTE ON FUNCTION public.set_round_partners(uuid, uuid[], text[], uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.link_partner_round(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.remove_me_from_round(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_round_partners(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_recent_partners(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_weekly_cup(text) FROM PUBLIC, anon;
-- PART 8: your own year in review, signed-in golfers only
REVOKE EXECUTE ON FUNCTION public.get_year_recap(integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_newsletter_opt_in(boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_newsletter() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_starter_follows(double precision, double precision, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_referral_stats(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_round_partners(uuid, uuid[], text[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_partner_round(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_me_from_round(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_round_partners(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_recent_partners(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_weekly_cup(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_year_recap(integer) TO authenticated;
-- (admin functions check is_admin() themselves)
GRANT EXECUTE ON FUNCTION public.get_newsletter_subscribers_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_newsletter_optouts_admin(timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_onboarding_settings_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_featured_golfers_admin(text[]) TO authenticated;

INSERT INTO dogleg_growth_report (item, result) VALUES ('done', 'social_growth.sql applied');

COMMIT;

SELECT item, result FROM dogleg_growth_report ORDER BY n;
