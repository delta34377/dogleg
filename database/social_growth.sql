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
--   2. STARTER FOLLOWS for brand-new accounts: get_starter_follows(lat, lng)
--      ranks golfers worth following (your picks, golfers who play near the
--      new user, popular and active golfers) for the welcome screen.
--      set_featured_golfers_admin(usernames) / get_onboarding_settings_admin()
--      let you pick the "Dogleg picks" (stored in app_settings 'onboarding').
--   3. INVITE TRACKING: public.referrals records who brought whom.
--      accept_invite(username) is called by a new account that opened a
--      friend's invite link: the two now follow each other, and the inviter
--      gets an "@x joined Dogleg from your invite" notification.
--      get_referral_stats(user) gives the count ("brought 3 golfers").
--   4. ROUND NOTIFICATIONS: when a golfer posts a round, their followers hear
--      about a big moment ("mark broke 90 for the first time ...", a personal
--      best, a first round), and otherwise their mutual follows get "mark
--      posted a round: 84 at ...". Never for private or hidden rounds, banned
--      golfers, or rounds played more than 7 days ago; at most one every 12
--      hours per golfer per friend.
--   5. @MENTIONS AND REPLIES in comments: "@mark" in a comment tells mark,
--      and earlier commenters on the round hear that someone else commented.
--      These notifications disappear again if the round or comment is later
--      hidden or made private, or the golfer is banned.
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
    'friend_round', 'milestone', 'mention', 'reply', 'partner_tag', 'leaderboard')$t$;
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
  RETURN true;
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


-- ============================================================================
-- PART 2 — Starter follows (the welcome screen) and the "Dogleg picks"
-- ============================================================================

-- Golfers worth following for the signed-in user, best first, as a jsonb
-- array of { id, username, full_name, avatar_url, reason, reason_type,
-- rounds_30d, followers, miles, last_round: {...} }.
--   reason_type: featured (your picks) | near (posted at a course within 30
--   miles of p_lat/p_lng) | popular | active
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
         coalesce(b.interactions, 0) AS interactions
  FROM public.profiles p
  LEFT JOIN featured f ON f.id = p.id
  LEFT JOIN near n ON n.user_id = p.id
  LEFT JOIN activity a ON a.user_id = p.id
  LEFT JOIN buzz b ON b.user_id = p.id
  WHERE p.id <> (SELECT id FROM me)
    AND NOT EXISTS (SELECT 1 FROM public.follows fo
                    WHERE fo.follower_id = (SELECT id FROM me) AND fo.following_id = p.id)
    AND p.username IS NOT NULL AND btrim(p.username) <> ''
    AND NOT coalesce(p.is_banned, false)
    AND (f.id IS NOT NULL OR n.user_id IS NOT NULL OR a.user_id IS NOT NULL)
),
scored AS (
  SELECT c.*,
         (SELECT count(*) FROM public.follows fo WHERE fo.following_id = c.id) AS followers,
         CASE WHEN c.featured_ord IS NOT NULL THEN 1000 - least(c.featured_ord, 100) ELSE 0 END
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
           WHEN s.miles IS NOT NULL THEN 'near'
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

-- A new account that opened @p_inviter_username's invite link. Records the
-- referral (once per account, and only for accounts under 30 days old, the
-- same 30 days the app remembers an invite), makes the two follow each other
-- and tells the inviter. Returns { status, inviter: {id, username} }:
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
      -- ...and the inviter follows them back
      INSERT INTO public.follows (follower_id, following_id)
      SELECT inviter.id, uid
      WHERE NOT EXISTS (SELECT 1 FROM public.follows WHERE follower_id = inviter.id AND following_id = uid);

      -- One notification for the inviter, not "joined" plus "started following you"
      DELETE FROM public.notifications
      WHERE user_id = inviter.id AND actor_id = uid AND type = 'follow'
        AND created_at > now() - interval '5 minutes';
      PERFORM public.dogleg_notify(inviter.id, 'invite_joined', uid,
        me_profile.username || ' joined Dogleg from your invite');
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
-- ============================================================================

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
       OR rnd.played_at::date < current_date - 7 THEN
      RETURN NULL;
    END IF;

    SELECT * INTO author FROM public.profiles WHERE id = rnd.user_id;
    IF NOT FOUND OR coalesce(author.is_banned, false) OR btrim(coalesce(author.username, '')) = '' THEN
      RETURN NULL;
    END IF;

    -- Badges only count when this is the golfer's newest round. A round
    -- typed in from three days ago can be a "personal best" or even a
    -- "first round" by date while followers have already seen better since,
    -- so it goes out as an ordinary round instead.
    IF NOT EXISTS (SELECT 1 FROM public.rounds o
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
--     golfer.
--   * 'reply': people who commented on the round in the last 14 days hear
--     "carl also commented on olly's round" ("olly replied on their round"
--     when it's the owner). Not the commenter, the owner, anyone mentioned
--     in this comment (they got the mention) or banned golfers; at most one
--     every 6 hours per person per round, and at most 20 people.
--   Nothing on private or hidden rounds, rounds by banned golfers, hidden
--   comments, or from banned commenters. A problem here never stops the
--   comment posting.
-- ============================================================================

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

        v_snippet := CASE WHEN length(v_text) > 80 THEN rtrim(left(v_text, 80)) || '…' ELSE v_text END;
        FOREACH v_to IN ARRAY v_mentioned LOOP
          PERFORM public.dogleg_notify(v_to, 'mention', NEW.user_id,
            v_commenter || ' mentioned you: “' || v_snippet || '”', NEW.round_id, NEW.id);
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
REVOKE EXECUTE ON FUNCTION public.dogleg_round_social() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_comment_social() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.set_newsletter_opt_in(boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_signup_newsletter() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_starter_follows(double precision, double precision, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_invite(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_referral_stats(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_newsletter_subscribers_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_onboarding_settings_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_featured_golfers_admin(text[]) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_newsletter_opt_in(boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signup_newsletter() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_starter_follows(double precision, double precision, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_referral_stats(uuid) TO authenticated;
-- (admin functions check is_admin() themselves)
GRANT EXECUTE ON FUNCTION public.get_newsletter_subscribers_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_onboarding_settings_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_featured_golfers_admin(text[]) TO authenticated;

INSERT INTO dogleg_growth_report (item, result) VALUES ('done', 'social_growth.sql applied');

COMMIT;

SELECT item, result FROM dogleg_growth_report ORDER BY n;
