-- ============================================================================
-- Dogleg — "Claim your round" (2026-12): claim links for playing partners
-- ============================================================================
-- WHAT THIS ADDS (the plan is docs/growth_plan.md section 6)
--   1. CLAIM LINKS. When a golfer (Mike) types friends' names in "Who'd you
--      play with?" (Jake, Dave), he can send one link to his group chat, or
--      each friend their own link: www.dogleg.io/c/<12 letters>. Jake opens
--      it, picks his name, types his score and signs up (or signs in). His
--      name on Mike's round becomes his Dogleg account, Jake and Mike
--      follow each other, and Jake's round opens filled in. Nothing posts
--      until Jake taps Save Round; then Mike hears once, through the
--      existing "jake logged their score from your round: 91".
--      * round_partners gets five columns the app can never read:
--        claim_token (each name's own link), first_opened_at (when someone
--        first opened it), claimed_at (when it was claimed),
--        claimed_name (the name the friend claimed, so a partner list
--        saved by an app that hadn't seen the claim yet keeps them) and
--        claim_followed_back (the claim made the round's golfer follow
--        the friend, so that follow goes again if the friend comes off).
--      * public.round_claim_links: the one group link per round.
--      * get_my_claim_links(round): the round's golfer gets the links, and
--        each name's state (not opened, opened, claimed, removed). The
--        first call makes the links.
--      * get_public_claim(link): what the claim page shows. Anyone may call
--        it, signed in or not. It shows the course, the date, the tees, the
--        names still waiting, the usernames who already claimed, and the
--        golfer's own score. Never anyone else's score, email or account id.
--        Every problem (an old, private, hidden, deleted or unknown link, a
--        banned golfer, claims switched off) gives the same "unavailable".
--      * claim_partner_spot(link, name): a signed-in golfer claims a name.
--        At most 5 claims a day per golfer (a claim taken off again still
--        counts). It writes no notification. If the round's golfer takes
--        them off the round afterwards ("that wasn't Jake"), they can't
--        claim a name on that round again, and the follow back the claim
--        made for the round's golfer is taken back (also when they take
--        themselves off).
--        A new account (30 days or newer) is recorded as brought by the
--        round's golfer (referrals, channel "claim"), with no "joined from
--        your invite" note.
--      * claim_signup_claim(): the same, from the sign-up details, for a
--        golfer who confirmed their email in another browser.
--      * remove_partner_name(link, name): "Remove my name", no account
--        needed. The name can't be typed on that round again.
--      Links work for a round posted within 7 days of playing it, and stop
--      30 days after the round. Never for private or hidden rounds.
--   2. NOTIFICATION SWITCHES. public.notification_prefs: each golfer can
--      switch off any kind of notification, or all of them (Profile,
--      Notifications), through set_notification_pref(kind, on/off). The
--      database enforces it for every notification there is (reactions,
--      comments, follows, rounds, mentions, partners...): a notification
--      of a switched-off kind is simply never written.
--
-- HOW TO RUN (details, checks and rollback: database/README.md)
--   Paste these four files, in this order, each one whole: social_growth.sql,
--   weekly_card.sql, growth_tracking.sql (all three changed in December
--   2026), then this file. This file checks the other three first and stops,
--   changing nothing, if one is missing. Supabase dashboard -> SQL Editor ->
--   New query -> paste this ENTIRE file -> Run. One transaction: if anything
--   fails, NOTHING changes. Safe to re-run. It ends with a small report
--   whose last line is "claims | ok".
--   You do NOT need to re-run security_hardening.sql or handicap_page.sql
--   afterwards: this file adds no columns to profiles/rounds/comments and
--   locks its own internal functions.
--
-- KILL SWITCH (every link shows "unavailable", the app hides its claim
-- buttons; nothing is deleted)
--   update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'claims';
--   ('true' turns it back on.)
--
-- FOUNDER CHOICES (each is one line; the defaults are in brackets)
--   Mutual follow when a friend claims [yes]. To make the friend follow you
--   only, without you following them back:
--     update public.app_settings set value = jsonb_set(value, '{mutual_follow}', 'false') where key = 'claims';
--   Claims count on Weekly Card hole 6, Bring a Friend [no]. To count them:
--     update public.app_settings set value = jsonb_set(value, '{count_on_weekly_card}', 'true') where key = 'claims';
--   Link previews and the claim page show the golfer's username [username].
--   To show first names instead:
--     update public.app_settings set value = jsonb_set(value, '{poster_name}', '"first_name"') where key = 'claims';
--   Re-running this file never changes these switches.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_claim_report;
CREATE TEMP TABLE dogleg_claim_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place, in their December 2026 versions
DO $prereq$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.dogleg_is_banned(uuid)') IS NULL THEN
    RAISE EXCEPTION 'claim_links.sql: nothing was changed. Run database/security_hardening.sql first, then this file again.';
  END IF;
  IF to_regclass('public.round_partners') IS NULL
     OR to_regclass('public.round_name_removals') IS NULL
     OR to_regclass('public.round_claim_blocks') IS NULL
     OR to_regprocedure('public.set_round_partners(uuid, uuid[], text[], uuid[])') IS NULL
     OR to_regprocedure('public.dogleg_undo_claim_follow(uuid, uuid, timestamptz)') IS NULL
     OR to_regprocedure('public.dogleg_round_backdated(date, timestamptz)') IS NULL
     OR to_regprocedure('public.dogleg_round_place(text, text)') IS NULL
     OR to_regprocedure('public.dogleg_uuid_or_null(text)') IS NULL THEN
    RAISE EXCEPTION 'claim_links.sql: nothing was changed. Paste the latest social_growth.sql first, then this file again.';
  END IF;
  IF to_regprocedure('public.dogleg_card_counts_referral(text)') IS NULL THEN
    RAISE EXCEPTION 'claim_links.sql: nothing was changed. Paste the latest weekly_card.sql first, then this file again.';
  END IF;
  -- growth_tracking.sql's December 2026 version lets referrals store the
  -- "claim" channel (only this file writes it; links can't)
  IF to_regprocedure('public.dogleg_invite_channel(text)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
                    WHERE c.conrelid = to_regclass('public.referrals')
                      AND c.conname = 'referrals_channel_check'
                      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%''claim''%') THEN
    RAISE EXCEPTION 'claim_links.sql: nothing was changed. Paste the latest growth_tracking.sql first, then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 1 — The switches (app_settings 'claims')
--   Written once, by the first run. Re-runs never touch it, so a switched-off
--   claim stays off and the founder's choices stay as set.
-- ============================================================================

INSERT INTO public.app_settings (key, value)
VALUES ('claims', '{"enabled": true, "mutual_follow": true, "count_on_weekly_card": false, "poster_name": "username"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- The kill switch. On unless app_settings says enabled is false (a missing
-- row, or a value that isn't a clear "false", leaves it on: a typo must
-- never break every claim link with an error). Same rule as the Weekly
-- Card's switch.
CREATE OR REPLACE FUNCTION public.dogleg_claims_on()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT NOT coalesce((SELECT lower(btrim(s.value ->> 'enabled')) IN ('false', 'f', '0', 'no', 'off')
                       FROM public.app_settings s WHERE s.key = 'claims'), false)
$$;

-- One yes/no switch from the 'claims' row: true for a clear yes, false for
-- a clear no, p_default for anything else (missing, a typo). Never raises.
CREATE OR REPLACE FUNCTION public.dogleg_claims_flag(p_key text, p_default boolean)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE
             WHEN lower(btrim(s.value ->> p_key)) IN ('true', 't', '1', 'yes', 'on') THEN true
             WHEN lower(btrim(s.value ->> p_key)) IN ('false', 'f', '0', 'no', 'off') THEN false
           END
    FROM public.app_settings s WHERE s.key = 'claims'), p_default)
$$;

-- The name the claim page and link previews show for the round's golfer:
-- their username, or (founder's switch poster_name = "first_name") the
-- first word of their full name, at most 20 characters, falling back to the
-- username. (The full name is already public on the round page.)
CREATE OR REPLACE FUNCTION public.dogleg_claim_poster_name(p_profile public.profiles)
RETURNS text
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE
           WHEN (SELECT lower(btrim(s.value ->> 'poster_name')) FROM public.app_settings s WHERE s.key = 'claims') = 'first_name'
             THEN coalesce(nullif(left(split_part(btrim(regexp_replace(coalesce(p_profile.full_name, ''), '\s+', ' ', 'g')), ' ', 1), 20), ''),
                           p_profile.username)
           ELSE p_profile.username
         END
$$;


-- ============================================================================
-- PART 2 — Tables
--   * round_partners: five new columns. The app can't read them: its read
--     right on round_partners is a fixed list of the older columns
--     (social_growth.sql and weekly_card.sql), and this file grants nothing.
--       claim_token      a name's own link (12 letters and digits, no
--                        look-alikes). Kept after the name is claimed, so
--                        the link then says "already claimed".
--       first_opened_at  when someone first opened that name's link (not
--                        the round's golfer, and never a link preview)
--       claimed_at       when the name was claimed
--       claimed_name     the typed name that was claimed ("Jake"). The
--                        row itself is now the golfer, so this is how
--                        set_round_partners (social_growth.sql) knows that
--                        an app still sending "Jake" (it loaded the list
--                        before the claim) means this golfer: they stay on
--                        the round and "Jake" isn't added again.
--       claim_followed_back  true when the claim made the round's golfer
--                        follow the claimer (he didn't already). If the
--                        claimer comes off the round again (the golfer
--                        takes them off, or they take themselves off),
--                        that follow is taken back with them.
--   * round_claim_links: one group link per round (for the group chat).
--   * notification_prefs: the kinds of notification each golfer switched
--     off. A row means "off"; switching a kind back on deletes its row.
--     Golfers can read their own rows; nobody writes them directly (only
--     set_notification_pref).
--   Adding the columns briefly holds up partner tagging, only on the first
--   run (a re-run finds them and skips it). If a table is busy for more
--   than 3 seconds, the whole file stops, changing nothing, and asks to be
--   run again.
-- ============================================================================

DO $columns$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
  v_have int;
BEGIN
  SELECT count(*) INTO v_have
  FROM pg_catalog.pg_attribute
  WHERE attrelid = 'public.round_partners'::regclass
    AND attname IN ('claim_token', 'first_opened_at', 'claimed_at', 'claimed_name', 'claim_followed_back')
    AND NOT attisdropped;

  IF v_have = 5
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                 WHERE conrelid = 'public.round_partners'::regclass
                   AND conname = 'round_partners_claim_token_shape')
     AND to_regclass('public.round_partners_claim_token_once') IS NOT NULL
     AND to_regclass('public.round_partners_claimed_idx') IS NOT NULL THEN
    INSERT INTO dogleg_claim_report (item, result) VALUES ('claim columns', 'ok (already there)');
  ELSE
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      -- (no defaults, so adding them doesn't rewrite the table)
      ALTER TABLE public.round_partners
        ADD COLUMN IF NOT EXISTS claim_token text,
        ADD COLUMN IF NOT EXISTS first_opened_at timestamptz,
        ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
        ADD COLUMN IF NOT EXISTS claimed_name text,
        ADD COLUMN IF NOT EXISTS claim_followed_back boolean,
        DROP CONSTRAINT IF EXISTS round_partners_claim_token_shape,
        ADD CONSTRAINT round_partners_claim_token_shape CHECK (
          claim_token IS NULL OR claim_token ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$');
      -- Each link once
      CREATE UNIQUE INDEX IF NOT EXISTS round_partners_claim_token_once
        ON public.round_partners (claim_token) WHERE claim_token IS NOT NULL;
      -- For the 5-claims-a-day limit
      CREATE INDEX IF NOT EXISTS round_partners_claimed_idx
        ON public.round_partners (partner_id, claimed_at DESC) WHERE claimed_at IS NOT NULL;
    EXCEPTION WHEN lock_not_available THEN
      RAISE EXCEPTION 'claim_links.sql: nothing was changed. The playing partners table (round_partners) was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
    INSERT INTO dogleg_claim_report (item, result)
    VALUES ('claim columns', 'added round_partners.claim_token, first_opened_at, claimed_at, claimed_name, claim_followed_back');
  END IF;
END $columns$;

-- The new tables point at rounds and profiles, which briefly holds up new
-- rounds (and profile edits) while they are created, on the first run only.
DO $tables$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  BEGIN
    CREATE TABLE IF NOT EXISTS public.round_claim_links (
      round_id        uuid PRIMARY KEY REFERENCES public.rounds (id) ON DELETE CASCADE,
      token           text NOT NULL UNIQUE
                      CONSTRAINT round_claim_links_token_shape CHECK (token ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$'),
      created_at      timestamptz NOT NULL DEFAULT now(),
      first_opened_at timestamptz
    );

    CREATE TABLE IF NOT EXISTS public.notification_prefs (
      user_id    uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
      type       text NOT NULL,
      off        boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, type)
    );
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'claim_links.sql: nothing was changed. The rounds or profiles table was busy; run this file again in a minute.';
  END;
  PERFORM set_config('lock_timeout', v_old_timeout, true);
END $tables$;

-- Nobody reads or writes the group links directly; only the functions below
ALTER TABLE public.round_claim_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.round_claim_links FROM PUBLIC, anon, authenticated;

-- The kinds that can be switched off: every kind of notification
-- (social_growth.sql PART 0's list) plus 'all'. Kept up to date on every
-- run. The same list is in set_notification_pref below.
ALTER TABLE public.notification_prefs
  DROP CONSTRAINT IF EXISTS notification_prefs_type_check,
  ADD CONSTRAINT notification_prefs_type_check CHECK (
    type IN ('reaction', 'comment', 'follow', 'invite_joined', 'welcome', 'friend_round', 'milestone',
             'mention', 'reply', 'partner_tag', 'leaderboard', 'invite_first_round', 'all'));

ALTER TABLE public.notification_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_prefs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notification_prefs TO authenticated;
DROP POLICY IF EXISTS notification_prefs_select_own ON public.notification_prefs;
CREATE POLICY notification_prefs_select_own ON public.notification_prefs
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));


-- ============================================================================
-- PART 3 — Notification switches, enforced by the database
--   A check that runs before ANY notification is written (reactions,
--   comments and follows from notifications_hardening.sql, the round,
--   mention, reply, invite and partner notifications from social_growth.sql
--   and growth_tracking.sql, and anything added later): if the golfer it is
--   for switched that kind off, or switched everything off ("Mute all"), it
--   is quietly not written. It never raises, so it can never stop the
--   reaction, comment, follow or round the notification is about.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_notification_allowed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    IF NEW.user_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.notification_prefs np
         WHERE np.user_id = NEW.user_id
           AND np.off
           AND np.type IN (NEW.type, 'all')) THEN
      RETURN NULL;   -- switched off: skip this notification
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN NEW;      -- a problem here must never block anything
  END;
  RETURN NEW;
END;
$$;

-- Added only if missing: adding it briefly holds up new notifications, so
-- a re-run doesn't touch the table at all
DO $prefs_trigger$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
             WHERE tgrelid = 'public.notifications'::regclass
               AND tgname = 'trg_dogleg_notification_prefs'
               AND NOT tgisinternal) THEN
    INSERT INTO dogleg_claim_report (item, result) VALUES ('notification switches', 'ok (already on)');
  ELSE
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      CREATE TRIGGER trg_dogleg_notification_prefs
        BEFORE INSERT ON public.notifications
        FOR EACH ROW EXECUTE FUNCTION public.dogleg_notification_allowed();
    EXCEPTION WHEN lock_not_available THEN
      RAISE EXCEPTION 'claim_links.sql: nothing was changed. The notifications table was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
    INSERT INTO dogleg_claim_report (item, result) VALUES ('notification switches', 'on (added the check on notifications)');
  END IF;
END $prefs_trigger$;

-- Switch one kind of notification off (p_on = false) or back on (true) for
-- the signed-in golfer. Kinds: reaction, comment, follow, invite_joined,
-- welcome, friend_round, milestone, mention, reply, partner_tag,
-- leaderboard, invite_first_round (first_round_notes.sql, December 2026),
-- or all ("Mute all"). Returns { off: [kinds now switched
-- off, sorted] }. Notifications already in the bell stay there.
-- Errors: 42501 not signed in; 22023 an unknown kind or no on/off given.
CREATE OR REPLACE FUNCTION public.set_notification_pref(p_type text, p_on boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_type text := lower(btrim(coalesce(p_type, '')));
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid) THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF v_type NOT IN ('reaction', 'comment', 'follow', 'invite_joined', 'welcome', 'friend_round', 'milestone',
                    'mention', 'reply', 'partner_tag', 'leaderboard', 'invite_first_round', 'all') THEN
    RAISE EXCEPTION 'Unknown notification type' USING ERRCODE = '22023';
  END IF;
  IF p_on IS NULL THEN
    RAISE EXCEPTION 'Say whether to switch it on or off' USING ERRCODE = '22023';
  END IF;

  IF p_on THEN
    DELETE FROM public.notification_prefs WHERE user_id = uid AND type = v_type;
  ELSE
    INSERT INTO public.notification_prefs (user_id, type, off, updated_at)
    VALUES (uid, v_type, true, now())
    ON CONFLICT (user_id, type) DO UPDATE SET off = true, updated_at = now();
  END IF;

  RETURN jsonb_build_object('off', coalesce((
    SELECT jsonb_agg(np.type ORDER BY np.type)
    FROM public.notification_prefs np
    WHERE np.user_id = uid AND np.off), '[]'::jsonb));
END;
$$;


-- ============================================================================
-- PART 4 — Which rounds can be claimed, and the links themselves
-- ============================================================================

-- Why a round's links don't work, or NULL when they do. The first that
-- applies:
--   off          claims are switched off (the kill switch)
--   unavailable  the round is hidden or has no date, or its golfer is
--                banned or has no username
--   private      the round is private
--   old          the round was posted more than 7 days after it was played
--                (typed in after the fact), or was played 30 or more days ago
CREATE OR REPLACE FUNCTION public.dogleg_claim_reason(p_round public.rounds)
RETURNS text
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT public.dogleg_claims_on() THEN 'off'
    WHEN p_round.id IS NULL
         OR p_round.played_at IS NULL
         OR coalesce(p_round.is_deleted, false)
         OR public.dogleg_is_banned(p_round.user_id)
         OR NOT EXISTS (SELECT 1 FROM public.profiles p
                        WHERE p.id = p_round.user_id AND btrim(coalesce(p.username, '')) <> '') THEN 'unavailable'
    WHEN coalesce(p_round.is_private, false) THEN 'private'
    WHEN coalesce(public.dogleg_round_backdated(p_round.played_at::date, coalesce(p_round.created_at, now())), true)
         OR (now() AT TIME ZONE 'UTC')::date >= p_round.played_at::date + 30 THEN 'old'
  END
$$;

-- Can this round's links be used right now?
CREATE OR REPLACE FUNCTION public.dogleg_claim_eligible(p_round public.rounds)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT public.dogleg_claim_reason(p_round) IS NULL
$$;

-- A new link: 12 characters from 31 letters and digits without look-alikes
-- (no i, l, o, 0, 1), about 59 bits, from the database's strong random
-- source (gen_random_uuid). Bytes 6 and 8 of a UUID are skipped: they hold
-- its fixed version and variant bits. Checked against every link there is.
CREATE OR REPLACE FUNCTION public.dogleg_claim_token()
RETURNS text
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $$
DECLARE
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  b bytea;
  t text;
  i int;
BEGIN
  FOR attempt IN 1..10 LOOP
    b := uuid_send(gen_random_uuid());
    t := '';
    FOREACH i IN ARRAY ARRAY[0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13] LOOP
      t := t || substr(alphabet, 1 + get_byte(b, i) % 31, 1);
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM public.round_partners WHERE claim_token = t)
       AND NOT EXISTS (SELECT 1 FROM public.round_claim_links WHERE token = t) THEN
      RETURN t;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'dogleg_claim_token: could not make a new link, try again';
END;
$$;

-- What a link points at: ('group', round, NULL) for a round's group link,
-- ('name', round, that name's row) for a name's own link, or no row at all
-- (not the right shape, or no such link). Any letter case, spaces around it
-- ignored.
CREATE OR REPLACE FUNCTION public.dogleg_claim_lookup(p_token text)
RETURNS TABLE (kind text, round_id uuid, row_id uuid)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH tok AS (
    SELECT x.t
    FROM (SELECT lower(btrim(p_token)) AS t) x
    WHERE x.t ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$'
  )
  SELECT g.kind, g.round_id, g.row_id
  FROM (
    SELECT 1 AS pick, 'group'::text AS kind, l.round_id, NULL::uuid AS row_id
    FROM tok JOIN public.round_claim_links l ON l.token = tok.t
    UNION ALL
    SELECT 2, 'name'::text, rp.round_id, rp.id
    FROM tok JOIN public.round_partners rp ON rp.claim_token = tok.t
  ) g
  ORDER BY g.pick
  LIMIT 1
$$;


-- ============================================================================
-- PART 5 — get_my_claim_links: the round's golfer gets the links
-- ============================================================================

-- For the "Who'd you play with?" picker on your own round. The first call
-- for a round makes its group link and a link for each name (this is also
-- how rounds tagged before this file get links); later calls return the
-- same links, plus a link for any name added since. Nothing is made for a
-- round that can't be claimed.
-- Returns { eligible, reason (null, or off | unavailable | private | old),
--   group_token, group_opened, rows: [ { row_id, name, token, opened,
--   claimed_username, removed } ] }:
--   * a name not claimed yet: its name and link; opened = someone opened
--     that name's OWN link (group_opened says whether the group link was
--     opened: the group link holds every name, so it can't say which
--     friend opened it);
--   * a claimed name: name null, claimed_username (the golfer's username);
--   * a name taken off with "Remove my name": row_id and token null, the
--     name in small letters, removed true.
--   Names in the order they were added (names saved together: A to Z,
--   like the round card), then the removed ones.
--   When the round can't be claimed: no links, rows [].
-- Errors: 42501 not signed in, or not your own (visible) round.
CREATE OR REPLACE FUNCTION public.get_my_claim_links(p_round_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  rnd public.rounds;
  v_reason text;
  v_group text;
  v_group_opened boolean := false;
  r record;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO rnd FROM public.rounds WHERE id = p_round_id;
  IF NOT FOUND OR rnd.user_id IS DISTINCT FROM uid OR coalesce(rnd.is_deleted, false) THEN
    RAISE EXCEPTION 'You can only share claim links for your own rounds' USING ERRCODE = '42501';
  END IF;

  v_reason := public.dogleg_claim_reason(rnd);
  IF v_reason IS NOT NULL THEN
    RETURN jsonb_build_object('eligible', false, 'reason', v_reason,
                              'group_token', NULL, 'group_opened', false, 'rows', '[]'::jsonb);
  END IF;

  -- Make the links the first time (a name added since gets its own)
  IF EXISTS (SELECT 1 FROM public.round_partners
             WHERE round_id = p_round_id AND partner_name IS NOT NULL) THEN
    INSERT INTO public.round_claim_links (round_id, token)
    VALUES (p_round_id, public.dogleg_claim_token())
    ON CONFLICT (round_id) DO NOTHING;

    FOR r IN
      SELECT rp.id FROM public.round_partners rp
      WHERE rp.round_id = p_round_id AND rp.partner_name IS NOT NULL AND rp.claim_token IS NULL
      ORDER BY rp.created_at, rp.id
    LOOP
      UPDATE public.round_partners SET claim_token = public.dogleg_claim_token()
      WHERE id = r.id AND claim_token IS NULL;
    END LOOP;
  END IF;

  SELECT l.token, l.first_opened_at IS NOT NULL INTO v_group, v_group_opened
  FROM public.round_claim_links l WHERE l.round_id = p_round_id;
  v_group_opened := coalesce(v_group_opened, false);

  RETURN jsonb_build_object(
    'eligible', true,
    'reason', NULL,
    'group_token', v_group,
    'group_opened', v_group_opened,
    'rows', coalesce((
      SELECT jsonb_agg(x.e ORDER BY x.part, x.at, x.tie)
      FROM (
        SELECT 1 AS part, rp.created_at AS at,
               lower(coalesce(rp.partner_name, p.username, '')) || ' ' || rp.id::text AS tie,
               jsonb_build_object(
                 'row_id', rp.id,
                 'name', rp.partner_name,
                 'token', rp.claim_token,
                 'opened', rp.first_opened_at IS NOT NULL,
                 'claimed_username', CASE WHEN rp.partner_name IS NULL THEN p.username END,
                 'removed', false) AS e
        FROM public.round_partners rp
        LEFT JOIN public.profiles p ON p.id = rp.partner_id
        WHERE rp.round_id = p_round_id
          AND (rp.partner_name IS NOT NULL
               OR (rp.claimed_at IS NOT NULL
                   AND rp.partner_id IS NOT NULL
                   AND p.id IS NOT NULL
                   AND NOT coalesce(p.is_banned, false)
                   AND btrim(coalesce(p.username, '')) <> ''))
        UNION ALL
        SELECT 2, rm.removed_at, rm.name_lower,
               jsonb_build_object(
                 'row_id', NULL,
                 'name', rm.name_lower,
                 'token', NULL,
                 'opened', true,
                 'claimed_username', NULL,
                 'removed', true)
        FROM public.round_name_removals rm
        WHERE rm.round_id = p_round_id
      ) x), '[]'::jsonb));
END;
$$;


-- ============================================================================
-- PART 6 — get_public_claim: what a claim link shows (anyone may call it)
-- ============================================================================

-- For the claim page (/c/<link>) and its link preview. Any problem at all
-- (a link of the wrong shape, an unknown or removed one, a round that is
-- private, hidden, too old or whose golfer is banned, claims switched off,
-- a link with nothing left on it: every name taken off and none claimed)
-- gives exactly { "status": "unavailable" }, so a link never tells anyone
-- why. Otherwise:
--   { status: "ok", kind: "group" | "name", mutual_follow,
--     round: { code, place, played_on (YYYY-MM-DD), tee_name, holes,
--              score_min, score_max },
--     poster: { username, name, avatar_url, score (their own) },
--     slots: [ { row_id, name } ]  names not claimed yet, in the order
--                                  added (A to Z when saved together; a
--                                  name's own link: just that one, or none
--                                  once claimed),
--     claimed: [ usernames ]       who claimed theirs through a link,
--     viewer: null when signed out, else { is_poster, on_round } }
-- Never anyone else's score, an account id, an email or another link.
-- p_count_open = true (the claim page, not the preview) notes the first
-- time someone other than the round's golfer opened this link.
CREATE OR REPLACE FUNCTION public.get_public_claim(p_token text, p_count_open boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_unavailable constant jsonb := '{"status": "unavailable"}'::jsonb;
  v_kind text;
  v_round uuid;
  v_row uuid;
  rnd public.rounds;
  poster public.profiles;
  v_holes int;
  v_tee text;
  v_slots jsonb;
  v_claimed jsonb;
BEGIN
  SELECT l.kind, l.round_id, l.row_id INTO v_kind, v_round, v_row
  FROM public.dogleg_claim_lookup(p_token) l;
  IF NOT FOUND THEN
    RETURN v_unavailable;
  END IF;

  SELECT * INTO rnd FROM public.rounds WHERE id = v_round;
  IF NOT FOUND OR NOT public.dogleg_claim_eligible(rnd) THEN
    RETURN v_unavailable;
  END IF;
  SELECT * INTO poster FROM public.profiles WHERE id = rnd.user_id;
  IF NOT FOUND THEN
    RETURN v_unavailable;
  END IF;

  -- The names still waiting, and who claimed theirs through a link
  v_slots := coalesce((
    SELECT jsonb_agg(jsonb_build_object('row_id', rp.id, 'name', rp.partner_name)
                     ORDER BY rp.created_at, lower(rp.partner_name), rp.id)
    FROM public.round_partners rp
    WHERE rp.round_id = v_round
      AND rp.partner_name IS NOT NULL
      AND (v_kind = 'group' OR rp.id = v_row)), '[]'::jsonb);
  v_claimed := coalesce((
    SELECT jsonb_agg(p.username ORDER BY rp.claimed_at, rp.id)
    FROM public.round_partners rp
    JOIN public.profiles p ON p.id = rp.partner_id
    WHERE rp.round_id = v_round
      AND rp.claimed_at IS NOT NULL
      AND (v_kind = 'group' OR rp.id = v_row)
      AND NOT coalesce(p.is_banned, false)
      AND btrim(coalesce(p.username, '')) <> ''), '[]'::jsonb);
  -- Nothing left on this link (every name was taken off, none claimed):
  -- the same answer as any other dead link
  IF v_slots = '[]'::jsonb AND v_claimed = '[]'::jsonb THEN
    RETURN v_unavailable;
  END IF;

  -- Note the first open (the app's page only; never the round's golfer)
  IF coalesce(p_count_open, false) AND uid IS DISTINCT FROM rnd.user_id THEN
    IF v_kind = 'group' THEN
      UPDATE public.round_claim_links SET first_opened_at = now()
      WHERE round_id = v_round AND first_opened_at IS NULL;
    ELSE
      UPDATE public.round_partners SET first_opened_at = now()
      WHERE id = v_row AND first_opened_at IS NULL;
    END IF;
  END IF;

  v_holes := CASE WHEN coalesce(rnd.holes_declared, rnd.holes_played) = 9 THEN 9 ELSE 18 END;
  -- The tee's name from the course data (looked up by course and tee, like
  -- the stats engine), else from the round's own copy of its tee
  -- (tee_data, read through to_jsonb: the column is json in some databases)
  v_tee := coalesce(
    (SELECT left(nullif(btrim(t.tee_name::text), ''), 40)
     FROM public.tees t
     WHERE t.course_id = rnd.course_id::text AND t.tee_id::text = rnd.tee_id::text
     LIMIT 1),
    left(nullif(btrim(to_jsonb(rnd) -> 'tee_data' ->> 'tee_name'), ''), 40));

  RETURN jsonb_build_object(
    'status', 'ok',
    'kind', v_kind,
    'mutual_follow', public.dogleg_claims_flag('mutual_follow', true),
    'round', jsonb_build_object(
      'code', coalesce(rnd.short_code, rnd.id::text),
      'place', public.dogleg_round_place(rnd.club_name, rnd.course_name),
      'played_on', to_char(rnd.played_at::date, 'YYYY-MM-DD'),
      'tee_name', v_tee,
      'holes', v_holes,
      'score_min', CASE WHEN v_holes = 9 THEN 9 ELSE 18 END,
      'score_max', CASE WHEN v_holes = 9 THEN 120 ELSE 200 END),
    'poster', jsonb_build_object(
      'username', poster.username,
      'name', public.dogleg_claim_poster_name(poster),
      'avatar_url', poster.avatar_url,
      'score', rnd.total_score),
    'slots', v_slots,
    'claimed', v_claimed,
    'viewer', CASE WHEN uid IS NULL THEN NULL ELSE jsonb_build_object(
      'is_poster', uid = rnd.user_id,
      'on_round', EXISTS (SELECT 1 FROM public.round_partners rp
                          WHERE rp.round_id = v_round AND rp.partner_id = uid)) END);
END;
$$;


-- ============================================================================
-- PART 7 — Claiming a name
-- ============================================================================

-- The claim itself, shared by claim_partner_spot and claim_signup_claim.
-- In this order:
--   42501 not signed in / banned; 22023 no username yet
--   (one claim at a time per golfer, so the checks below can't race)
--   P0002 the link isn't usable (unknown, round can't be claimed, the name
--         isn't on that round or isn't the link's own name)
--   the caller already claimed this name: the same answer again, with
--         already = true (a retry after a lost connection is safe)
--   42501 it's the caller's own round
--   { status: already_claimed, claimed_username }  someone else has it
--         (their username only if they claimed it through a link)
--   { status: on_round }  the caller is already on this round
--   P0002 the caller took themselves off this round before, or claimed a
--         name on it and the round's golfer took them off
--   { status: daily_cap } 5 claims in the last 24 hours already
-- Then: the name becomes the caller (its link is kept), the caller follows
-- the round's golfer (and is followed back unless the founder switched
-- mutual follow off), the "started following you" notes this causes are
-- taken back, and a new account (30 days or newer) is recorded as brought
-- by the round's golfer (referrals, channel "claim"). No notification of
-- any kind: the golfer hears once, when the friend posts their round.
-- Returns { status: claimed, already, round_id, code, poster: { username,
-- name }, new_account, referral }.
-- Internal: the app can't call it.
CREATE OR REPLACE FUNCTION public.dogleg_claim_spot(p_token text, p_row_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_unavailable constant text := 'This link has expired or the round isn''t available any more.';
  me public.profiles;
  poster public.profiles;
  rnd public.rounds;
  spot public.round_partners;
  v_kind text;
  v_round uuid;
  v_row uuid;
  v_taker text;
  joined_at timestamptz;
  v_new boolean;
  v_referral boolean := false;
  v_followed boolean := false;
  v_followed_back boolean := false;
  n int;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO me FROM public.profiles WHERE id = uid;
  IF NOT FOUND OR btrim(coalesce(me.username, '')) = '' THEN
    RAISE EXCEPTION 'Pick a username first' USING ERRCODE = '22023';
  END IF;
  IF coalesce(me.is_banned, false) THEN
    RAISE EXCEPTION 'This account can''t claim rounds' USING ERRCODE = '42501';
  END IF;

  -- One claim at a time per golfer (two taps, two tabs): the daily limit
  -- and the "already on this round" check can't be raced
  PERFORM pg_advisory_xact_lock(hashtextextended('dogleg_claim:' || uid::text, 0));

  SELECT l.kind, l.round_id, l.row_id INTO v_kind, v_round, v_row
  FROM public.dogleg_claim_lookup(p_token) l;
  IF NOT FOUND OR p_row_id IS NULL OR (v_kind = 'name' AND p_row_id IS DISTINCT FROM v_row) THEN
    RAISE EXCEPTION '%', v_unavailable USING ERRCODE = 'P0002';
  END IF;

  -- FOR SHARE: the round's golfer can't save a new partner list (or a
  -- second claim can't remove the name) halfway through this claim
  SELECT * INTO rnd FROM public.rounds WHERE id = v_round FOR SHARE;
  IF NOT FOUND OR NOT public.dogleg_claim_eligible(rnd) THEN
    RAISE EXCEPTION '%', v_unavailable USING ERRCODE = 'P0002';
  END IF;

  -- FOR UPDATE: two golfers claiming the same name take turns; the second
  -- sees the first one's claim
  SELECT * INTO spot FROM public.round_partners WHERE id = p_row_id FOR UPDATE;
  IF NOT FOUND OR spot.round_id IS DISTINCT FROM v_round THEN
    RAISE EXCEPTION '%', v_unavailable USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO poster FROM public.profiles WHERE id = rnd.user_id;
  SELECT u.created_at INTO joined_at FROM auth.users u WHERE u.id = uid;
  joined_at := coalesce(joined_at, me.created_at, now());
  v_new := joined_at >= now() - interval '30 days';

  -- Already theirs: answer the same again (nothing else happens)
  IF spot.partner_id = uid AND spot.claimed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'status', 'claimed', 'already', true,
      'round_id', rnd.id, 'code', coalesce(rnd.short_code, rnd.id::text),
      'poster', jsonb_build_object('username', poster.username, 'name', public.dogleg_claim_poster_name(poster)),
      'new_account', v_new, 'referral', false);
  END IF;

  IF rnd.user_id = uid THEN
    RAISE EXCEPTION 'This is your own round' USING ERRCODE = '42501';
  END IF;

  IF spot.partner_id IS NOT NULL OR spot.claimed_at IS NOT NULL THEN
    -- A golfer tagged directly is never named here
    IF spot.claimed_at IS NOT NULL THEN
      SELECT p.username INTO v_taker
      FROM public.profiles p
      WHERE p.id = spot.partner_id
        AND NOT coalesce(p.is_banned, false)
        AND btrim(coalesce(p.username, '')) <> '';
    END IF;
    RETURN jsonb_build_object('status', 'already_claimed', 'claimed_username', v_taker);
  END IF;

  IF EXISTS (SELECT 1 FROM public.round_partners rp
             WHERE rp.round_id = v_round AND rp.partner_id = uid) THEN
    RETURN jsonb_build_object('status', 'on_round');
  END IF;

  -- They took themselves off this round before (remove_me_from_round), or
  -- claimed a name on it and the round's golfer took them off ("that
  -- wasn't Jake"; set_round_partners noted it in round_claim_blocks). The
  -- same link can't put them back, or make the golfer follow them again.
  IF EXISTS (SELECT 1 FROM public.round_partner_removals x
             WHERE x.round_id = v_round AND x.partner_id = uid)
     OR EXISTS (SELECT 1 FROM public.round_claim_blocks b
                WHERE b.round_id = v_round AND b.partner_id = uid) THEN
    RAISE EXCEPTION '%', v_unavailable USING ERRCODE = 'P0002';
  END IF;

  -- 5 a day: names claimed in the last 24 hours, plus claims taken off
  -- again in that time (round_claim_blocks has one row per claim taken off,
  -- whoever took it off), so taking yourself off doesn't free up a claim
  IF (SELECT count(*) FROM public.round_partners rp
      WHERE rp.partner_id = uid AND rp.claimed_at > now() - interval '24 hours')
     + (SELECT count(*) FROM public.round_claim_blocks b
        WHERE b.partner_id = uid AND b.created_at > now() - interval '24 hours') >= 5 THEN
    RETURN jsonb_build_object('status', 'daily_cap');
  END IF;

  -- The claim: the name becomes this golfer (the link stays, and now says
  -- "already claimed"; a row is a golfer OR a name, so the typed name moves
  -- to claimed_name, where set_round_partners finds it)
  UPDATE public.round_partners
  SET partner_id = uid,
      partner_name = NULL,
      claimed_name = spot.partner_name,
      claimed_at = now(),
      first_opened_at = coalesce(first_opened_at, now())
  WHERE id = p_row_id;

  -- Follows: the friend follows the round's golfer, and (founder's switch,
  -- on by default) is followed back, as the claim page says
  INSERT INTO public.follows (follower_id, following_id)
  SELECT uid, rnd.user_id
  WHERE NOT EXISTS (SELECT 1 FROM public.follows WHERE follower_id = uid AND following_id = rnd.user_id);
  GET DIAGNOSTICS n = ROW_COUNT;
  v_followed := n > 0;

  IF public.dogleg_claims_flag('mutual_follow', true) THEN
    INSERT INTO public.follows (follower_id, following_id)
    SELECT rnd.user_id, uid
    WHERE NOT EXISTS (SELECT 1 FROM public.follows WHERE follower_id = rnd.user_id AND following_id = uid);
    GET DIAGNOSTICS n = ROW_COUNT;
    v_followed_back := n > 0;
  END IF;
  -- Noted on the claim, so the follow back goes again if the claimer comes
  -- off the round (social_growth.sql: set_round_partners, remove_me_from_round)
  IF v_followed_back THEN
    UPDATE public.round_partners SET claim_followed_back = true WHERE id = p_row_id;
  END IF;

  -- A claim adds no notification: the "started following you" notes these
  -- follows just caused go, and so does a "joined from your invite" note
  -- from this golfer (the round's "See the round" link is an invite link
  -- too, and may have been accepted a moment before the claim)
  IF v_followed THEN
    DELETE FROM public.notifications
    WHERE type = 'follow' AND user_id = rnd.user_id AND actor_id = uid
      AND created_at > now() - interval '5 minutes';
  END IF;
  IF v_followed_back THEN
    DELETE FROM public.notifications
    WHERE type = 'follow' AND user_id = uid AND actor_id = rnd.user_id
      AND created_at > now() - interval '5 minutes';
  END IF;
  DELETE FROM public.notifications
  WHERE type = 'invite_joined' AND user_id = rnd.user_id AND actor_id = uid
    AND created_at > now() - interval '1 day';

  -- Brought to Dogleg by the round's golfer: new accounts only (the same
  -- 30 days as an invite), once per account, never "joined" notes
  IF v_new THEN
    INSERT INTO public.referrals (invitee_id, inviter_id, channel)
    VALUES (uid, rnd.user_id, 'claim')
    ON CONFLICT (invitee_id) DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    v_referral := n > 0;
  END IF;

  RETURN jsonb_build_object(
    'status', 'claimed', 'already', false,
    'round_id', rnd.id, 'code', coalesce(rnd.short_code, rnd.id::text),
    'poster', jsonb_build_object('username', poster.username, 'name', public.dogleg_claim_poster_name(poster)),
    'new_account', v_new, 'referral', v_referral);
END;
$$;

-- What the app calls when a signed-in golfer taps "Claim my round" (or
-- signs in with a claim saved in this browser). See dogleg_claim_spot for
-- what it does and the answers.
CREATE OR REPLACE FUNCTION public.claim_partner_spot(p_token text, p_row_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.dogleg_claim_spot(p_token, p_row_id);
END;
$$;

-- For a golfer who signed up with email from a claim link and confirmed it
-- in another browser (the Gmail app, say), which never saw the link: the
-- sign-up form saved the claim in the account's sign-up details
-- ({"pending_claim": {"token", "row_id", "score"}}). This applies it once,
-- then removes it from the sign-up details. The sign-up details can be
-- edited by the golfer, so they are treated as untrusted: only a link of
-- the right shape and a real id count; the score is kept only if it is a
-- whole number 1-200 (the app fills it in; it is never stored here).
-- Returns, always with "score" (the saved score or null):
--   { status: none }         nothing usable saved
--   { status: expired }      the account is older than 30 days
--   { status: unavailable }  the link or name can't be claimed any more
--   otherwise claim_partner_spot's answer (claimed, already_claimed,
--   on_round, daily_cap)
-- Errors: 42501 not signed in; 22023 no username yet (the saved claim is
-- kept for later).
CREATE OR REPLACE FUNCTION public.claim_signup_claim()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  me public.profiles;
  meta jsonb;
  pc jsonb;
  joined_at timestamptz;
  v_token text;
  v_row uuid;
  v_score int;
  v_num numeric;
  v_res jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO me FROM public.profiles WHERE id = uid;
  IF NOT FOUND OR btrim(coalesce(me.username, '')) = '' THEN
    RAISE EXCEPTION 'Pick a username first' USING ERRCODE = '22023';
  END IF;

  SELECT u.raw_user_meta_data, u.created_at INTO meta, joined_at
  FROM auth.users u WHERE u.id = uid;
  IF jsonb_typeof(meta) IS DISTINCT FROM 'object' OR NOT (meta ? 'pending_claim') THEN
    RETURN jsonb_build_object('status', 'none', 'score', NULL);
  END IF;

  pc := meta -> 'pending_claim';
  IF jsonb_typeof(pc) = 'object' THEN
    IF jsonb_typeof(pc -> 'token') = 'string'
       AND lower(btrim(pc ->> 'token')) ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$' THEN
      v_token := lower(btrim(pc ->> 'token'));
    END IF;
    IF jsonb_typeof(pc -> 'row_id') = 'string' THEN
      v_row := public.dogleg_uuid_or_null(btrim(pc ->> 'row_id'));
    END IF;
    IF jsonb_typeof(pc -> 'score') = 'number' THEN
      v_num := (pc ->> 'score')::numeric;
      IF v_num = trunc(v_num) AND v_num BETWEEN 1 AND 200 THEN
        v_score := v_num::int;
      END IF;
    END IF;
  END IF;

  joined_at := coalesce(joined_at, me.created_at, now());
  IF v_token IS NULL OR v_row IS NULL THEN
    v_res := jsonb_build_object('status', 'none');
  ELSIF joined_at < now() - interval '30 days' THEN
    v_res := jsonb_build_object('status', 'expired');
  ELSE
    BEGIN
      v_res := public.dogleg_claim_spot(v_token, v_row);
    EXCEPTION WHEN SQLSTATE 'P0002' OR SQLSTATE '42501' THEN
      v_res := jsonb_build_object('status', 'unavailable');
    END;
  END IF;

  -- Done with it: remove it from the sign-up details. A problem here (for
  -- example the database not allowing it) never blocks the claim; the app
  -- removes it too.
  BEGIN
    UPDATE auth.users
    SET raw_user_meta_data = raw_user_meta_data - 'pending_claim'
    WHERE id = uid;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'claim_signup_claim: could not clear the saved claim for %: %', uid, SQLERRM;
  END;

  RETURN v_res || jsonb_build_object('score', v_score);
END;
$$;


-- ============================================================================
-- PART 8 — "Remove my name" (no account needed)
-- ============================================================================

-- Takes a friend's typed name off the round, from that round's group link
-- or the name's own link. Only a name not claimed yet. The name can't be
-- typed on that round again (set_round_partners leaves it off). Nothing is
-- sent to anyone. Returns { status: removed }, or { status: unavailable }
-- for anything else (no reasons given).
CREATE OR REPLACE FUNCTION public.remove_partner_name(p_token text, p_row_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unavailable constant jsonb := '{"status": "unavailable"}'::jsonb;
  v_kind text;
  v_round uuid;
  v_row uuid;
  rnd public.rounds;
  spot public.round_partners;
BEGIN
  SELECT l.kind, l.round_id, l.row_id INTO v_kind, v_round, v_row
  FROM public.dogleg_claim_lookup(p_token) l;
  IF NOT FOUND OR p_row_id IS NULL OR (v_kind = 'name' AND p_row_id IS DISTINCT FROM v_row) THEN
    RETURN v_unavailable;
  END IF;

  -- FOR SHARE: a partner list saved at the same moment waits for this
  SELECT * INTO rnd FROM public.rounds WHERE id = v_round FOR SHARE;
  IF NOT FOUND OR NOT public.dogleg_claim_eligible(rnd) THEN
    RETURN v_unavailable;
  END IF;

  SELECT * INTO spot FROM public.round_partners WHERE id = p_row_id FOR UPDATE;
  IF NOT FOUND OR spot.round_id IS DISTINCT FROM v_round OR spot.partner_name IS NULL THEN
    RETURN v_unavailable;
  END IF;

  DELETE FROM public.round_partners WHERE id = p_row_id;
  INSERT INTO public.round_name_removals (round_id, name_lower)
  VALUES (v_round, lower(spot.partner_name))
  ON CONFLICT (round_id, name_lower) DO NOTHING;

  RETURN jsonb_build_object('status', 'removed');
END;
$$;


-- ============================================================================
-- PART 9 — Who may call what
--   Anyone (signed in or not): get_public_claim, remove_partner_name.
--   Signed-in golfers: get_my_claim_links, claim_partner_spot,
--   claim_signup_claim, set_notification_pref (each checks who is asking).
--   The dogleg_* helpers: nobody but the database owner (the functions
--   above call them as the owner). Supabase lets everyone run a new
--   function unless told otherwise, so each is set here.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.dogleg_claims_on() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claims_flag(text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_poster_name(public.profiles) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_reason(public.rounds) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_eligible(public.rounds) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_token() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_lookup(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_claim_spot(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_notification_allowed() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.get_public_claim(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_claim(text, boolean) TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.remove_partner_name(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_partner_name(text, uuid) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.get_my_claim_links(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_claim_links(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_partner_spot(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_partner_spot(text, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_signup_claim() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_signup_claim() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.set_notification_pref(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_notification_pref(text, boolean) TO authenticated;


-- ============================================================================
-- Report
-- ============================================================================

INSERT INTO dogleg_claim_report (item, result)
SELECT 'claim links',
       (SELECT count(*) FROM public.round_partners WHERE claim_token IS NOT NULL) || ' name links, '
       || (SELECT count(*) FROM public.round_claim_links) || ' group links, '
       || (SELECT count(*) FROM public.round_partners WHERE claimed_at IS NOT NULL) || ' claimed so far';
INSERT INTO dogleg_claim_report (item, result)
SELECT 'switched-off notifications',
       (SELECT count(DISTINCT user_id) FROM public.notification_prefs WHERE off) || ' golfers have a kind switched off';
INSERT INTO dogleg_claim_report (item, result)
SELECT 'claims switch', CASE WHEN public.dogleg_claims_on() THEN 'on' ELSE 'off (the kill switch is set)' END;
INSERT INTO dogleg_claim_report (item, result)
SELECT 'founder choices',
       'mutual follow: ' || CASE WHEN public.dogleg_claims_flag('mutual_follow', true) THEN 'yes' ELSE 'no' END
       || '; claims on Weekly Card hole 6: '
       || CASE WHEN public.dogleg_card_counts_referral('claim') THEN 'yes' ELSE 'no' END
       || '; previews show: '
       || CASE WHEN (SELECT lower(btrim(value ->> 'poster_name')) FROM public.app_settings WHERE key = 'claims') = 'first_name'
               THEN 'first names' ELSE 'usernames' END;
INSERT INTO dogleg_claim_report (item, result) VALUES ('claims', 'ok');

COMMIT;

SELECT item, result FROM dogleg_claim_report ORDER BY n;
