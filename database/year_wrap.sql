-- ============================================================================
-- Dogleg — Year wrap v2 (2026-12): the data for "Your 2026 film" at /recap
-- ============================================================================
-- WHAT THIS ADDS
--   * get_year_wrap(year, time zone): everything get_year_recap(year)
--     returns, byte for byte (the same keys and values, so the lite film
--     and the old story keep working), plus ONE new key, "wrap", holding
--     what the film draws:
--       version (2), today (the golfer's date in their time zone), tz,
--       settings { video },
--       tenure { joined_on, rounds_before_year },
--       rounds (the newest 150 of the year, oldest first): date, course,
--         club, holes, score, front/back nine, the REAL par (never the
--         app's default 72), 18 hole scores, 18 pars, 18 hole lengths in
--         yards, nine-hole-course flag, private, counts for records, rated,
--         Dogleg Score, strokes better than usual, badge types, rounds
--         played that same day, the round's photo (rounds.photo_url, its
--         one photo, when it has one: the film's "My year in photos"),
--       rounds_total, truncated,
--       courses (up to 40, most played first): pars, stroke index, tee
--         yards, best score, rounds and public rounds, private_only,
--       courses_total,
--       clubs (up to 40, most played first): name, map coordinates, state,
--         country, rounds and public rounds, first and last date played,
--         private_only,
--       clubs_total,
--       handicap_series (up to 60 points, one per date with a rated round:
--         the handicap index after that day's rounds; with more than 60
--         such dates, each month's last and 49 evenly spread ones).
--     The `wrap` part reads only the signed-in golfer's own rounds of that
--     year, and for rounds_before_year and the handicap index their earlier
--     ones too (never a round a moderator hid; their own private rounds are
--     in it, flagged, because only they see the film in the app and the app
--     leaves private rounds' names, dates and cards out of anything shared),
--     the public course list (clubs, courses, tees), their own profile
--     (sign-up date, admin flag) and the app_settings row below. Never:
--     playing partners or claim links, reactions, comments, follows,
--     invites, captions, tee times or any time of day, another golfer's
--     photo, or anything about another golfer. (A round's own photo is in
--     it, private rounds' too: the app shows a private round's photo only in
--     the golfer's own film, never in anything shared.) The v1 keys are get_year_recap's, unchanged:
--     they still carry the biggest fan and top playing partner (names and
--     avatars) and the reactions, comments, fans and invite counts. The film
--     never reads them; only the in-app fallback story shows them.
--     SECURITY DEFINER because the handicap comes from the stats engine's
--     own helper (dogleg_index_as_of), which the app may not call; it takes
--     no user id, so it can only ever read the caller's own year.
--     Errors: 42501 not signed in; 22023 a year before 2000 or after this
--     one (get_year_recap's own checks).
--   * app_settings 'year_wrap' = {"video": true}: the film's video export
--     is on for everyone. Written once, by the first paste; re-pasting this
--     file never changes it, so a switched-off video stays off. Admins
--     always get the video, whatever the switch says.
--   * dogleg_year_wrap_selftest(): runs get_year_wrap once as every golfer
--     who has a round in this year's story (and, in January, last year's),
--     on the real rows, before anything is committed. Nobody but the
--     database owner may call it.
--
-- HOW TO RUN (details, checks and rollback: database/README.md, "Year wrap v2")
--   Paste it LAST, after claim_links.sql and first_round_notes.sql (it
--   doesn't depend on first_round_notes.sql). It needs social_growth.sql
--   (get_year_recap) and stats_layer.sql, and stops, changing nothing, if
--   either is missing. Supabase dashboard -> SQL Editor -> New query ->
--   paste this ENTIRE file -> Run. One transaction: if anything fails,
--   NOTHING changes (the app keeps playing the lite film from
--   get_year_recap). Safe to re-run. It ends with a small report whose last
--   line is "get_year_wrap | ok", with "self-test | ok (N golfer-years)"
--   above it. If it stops with "year_wrap.sql: nothing was changed. The
--   self-test failed ...", copy the whole message to the developer.
--   You do NOT need to re-run security_hardening.sql afterwards: this file
--   adds no tables or columns and locks its own helper.
--
-- KILL SWITCH (the video; the film and the poster stay; admins keep it)
--   update public.app_settings set value = jsonb_set(value, '{video}', 'false') where key = 'year_wrap';
--   ('true' turns it back on.)
--
-- ROLLBACK (the app falls back to the lite film)
--   drop function if exists public.get_year_wrap(integer, text);
--   drop function if exists public.dogleg_year_wrap_selftest();
--   delete from public.app_settings where key = 'year_wrap';
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_wrap_report;
CREATE TEMP TABLE dogleg_wrap_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place
DO $prereq$
BEGIN
  IF to_regprocedure('public.get_year_recap(integer)') IS NULL THEN
    RAISE EXCEPTION 'year_wrap.sql: nothing was changed. Paste the latest database/social_growth.sql first, then this file again.';
  END IF;
  IF to_regprocedure('public.dogleg_nums(jsonb)') IS NULL
     OR to_regprocedure('public.dogleg_to_num(text)') IS NULL
     OR to_regprocedure('public.dogleg_counts_for_records(integer, numeric, numeric)') IS NULL
     OR to_regprocedure('public.dogleg_index_as_of(uuid, timestamptz, timestamptz, uuid)') IS NULL THEN
    RAISE EXCEPTION 'year_wrap.sql: nothing was changed. Paste database/stats_layer.sql first, then this file again.';
  END IF;
  IF to_regclass('public.app_settings') IS NULL THEN
    RAISE EXCEPTION 'year_wrap.sql: nothing was changed. The app_settings table is missing.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 1 — The video switch (app_settings 'year_wrap')
--   Written once, by the first run. Re-runs never touch it, so a
--   switched-off video stays off.
-- ============================================================================

INSERT INTO public.app_settings (key, value)
VALUES ('year_wrap', '{"video": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;


-- ============================================================================
-- PART 2 — get_year_wrap(year, time zone)
--   Reading rules (production's column types are not all known, and a
--   function body is only checked when it runs):
--   * played_at is used only as played_at::date or in a range
--     (played_at >= 1 January AND played_at < next 1 January), never
--     AT TIME ZONE. p_tz only decides "today" and the January default.
--   * Every array (scores_by_hole, course_pars, courses.handicaps,
--     tees.hole_lengths, tee_data's hole_lengths) is read only through
--     dogleg_nums(to_jsonb(...)): int[], text[], json and jsonb all work,
--     and anything that isn't an array is null.
--   * courses, clubs and tees are read from the whole row as JSON
--     (to_jsonb(row) ->> 'column'), except the join keys, so a column
--     production doesn't have gives null instead of an error, and a bad
--     value gives null instead of a cast error. Numbers are range-checked
--     before any cast. The same for the profile's created_at and is_admin.
--   * No =, DISTINCT, GROUP BY or UNION on an array or json value.
--   * Each round finds at most one course, club and tee (LIMIT 1).
--   * The lists are capped: 150 rounds, 40 courses, 40 clubs, 60 handicap
--     points (at most 60 dogleg_index_as_of calls).
--   Hole slots: 18 per round. On a nine-hole course played twice, holes
--   10-18 take holes 1-9's par and length (no hole of a nine-hole course
--   has a stroke index). A
--   legacy 9-slot score array fills holes 1-9. Scores outside 1-20, pars
--   outside 3-6 and lengths outside 50-800 yards are null. A card whose pars
--   are all 4 is the app's old placeholder, not a real card: no pars.
--   The real par: the par of the holes scored (only when every scored hole
--   has a par and the hole scores add up to the total), else a total's
--   card (18 pars for an 18; the right nine's 9 pars for a nine), else the
--   course's total par (54-80) for an 18 typed as a total, else null.
--   A course's pars and tee yards come from a round whose card was read as
--   a full card when there is one (a front nine read as a nine-hole course
--   repeats its nine in slots 10-18), then the most pars, newest first.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_year_wrap(p_year integer DEFAULT NULL, p_tz text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  zero_id constant uuid := '00000000-0000-0000-0000-000000000000';
  max_rounds constant int := 150;
  max_courses constant int := 40;
  max_clubs constant int := 40;
  max_points constant int := 60;
  uid uuid := auth.uid();
  v_tz text := 'America/New_York';
  v_today date;
  v_year int;
  v1 jsonb;
  v_from date;
  v_to date;
  v_profile jsonb;
  v_admin boolean;
  v_video boolean;
  v_joined text;
  v_before bigint;
  w jsonb;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to see your year on Dogleg' USING ERRCODE = '42501';
  END IF;

  -- The golfer's time zone, only if it is a real one (as get_weekly_cup)
  IF p_tz IS NOT NULL AND length(p_tz) <= 64
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_tz) THEN
    v_tz := p_tz;
  END IF;
  -- Assigned only after the time-zone check
  v_today := (now() AT TIME ZONE v_tz)::date;
  -- January still belongs to last year's film
  v_year := coalesce(p_year, CASE WHEN extract(month FROM v_today) = 1
                                  THEN extract(year FROM v_today)::int - 1
                                  ELSE extract(year FROM v_today)::int END);
  -- Every v1 key, and v1's own checks (42501, 22023 for a bad year)
  v1 := public.get_year_recap(v_year);
  v_from := make_date(v_year, 1, 1);
  v_to := make_date(v_year + 1, 1, 1);

  -- The caller's own profile, read as JSON (a missing column is null)
  SELECT to_jsonb(p) INTO v_profile FROM public.profiles p WHERE p.id = uid LIMIT 1;
  v_admin := coalesce(v_profile ->> 'is_admin', '') = 'true';
  -- The video: on for admins always; for everyone else only when the
  -- switch clearly says yes (a missing row or a typo is off)
  v_video := v_admin OR coalesce((SELECT lower(btrim(s.value ->> 'video')) IN ('true', 't', '1', 'yes', 'on')
                                  FROM public.app_settings s WHERE s.key = 'year_wrap' LIMIT 1), false);
  -- The sign-up date only (never a time of day)
  v_joined := v_profile ->> 'created_at';
  -- Rounds before this year (not hidden ones)
  SELECT count(*) INTO v_before
  FROM public.rounds r
  WHERE r.user_id = uid AND NOT coalesce(r.is_deleted, false) AND r.played_at < v_from;

  WITH mine AS MATERIALIZED (
    -- the caller's rounds of the year; hidden never; private included (own view)
    SELECT r.id, r.short_code, r.created_at, r.played_at::date AS played_on,
           r.course_id::text AS course_id,
           nullif(btrim(r.course_name), '') AS course_t,
           nullif(btrim(r.club_name), '') AS club_t,
           upper(nullif(btrim(r.state), '')) AS r_state,
           r.tee_id::text AS tee_id,
           r.total_score, r.front9, r.back9,
           -- the round's one photo (its public storage address), or null
           nullif(btrim(r.photo_url::text), '') AS photo_url,
           coalesce(r.holes_played, r.holes_declared)::int AS holes_raw,
           r.differential IS NOT NULL AS rated, r.dogleg_score, r.strokes_vs_usual,
           coalesce(r.is_private, false) AS is_private,
           public.dogleg_counts_for_records(r.holes_played, r.differential, r.total_score) AS counts,
           public.dogleg_nums(to_jsonb(r.scores_by_hole)) AS s,
           public.dogleg_nums(to_jsonb(r.course_pars)) AS p,
           to_jsonb(r.tee_data) AS td,
           CASE WHEN jsonb_typeof(to_jsonb(r.achievements)) = 'array'
                THEN to_jsonb(r.achievements) ELSE '[]'::jsonb END AS badges_raw,
           -- custom courses share a made-up id ('-1'), so they go by name (as v1)
           CASE WHEN nullif(btrim(r.course_id::text), '') IS NULL OR btrim(r.course_id::text) = '-1'
                THEN 'name:' || lower(coalesce(btrim(r.club_name), '') || '|' || coalesce(btrim(r.course_name), ''))
                ELSE r.course_id::text END AS course_key
    FROM public.rounds r
    WHERE r.user_id = uid
      AND NOT coalesce(r.is_deleted, false)
      AND r.played_at >= v_from
      AND r.played_at < v_to
  ),
  course_ref AS MATERIALIZED (
    -- each course played (once, however many rounds): its course row and
    -- club row, at most one each, read as JSON. rounds.club_id is empty in
    -- production: the club comes through the course. Custom courses (no
    -- id, or the made-up '-1') have no course row, whatever the table holds.
    SELECT d.course_id,
           co.num_holes, co.total_par, co.si_raw, co.metres AS co_metres,
           cl.club_id, cl.cl_name, cl.lat, cl.lng, cl.cl_state, cl.country
    FROM (SELECT DISTINCT m.course_id FROM mine m
          WHERE nullif(btrim(m.course_id), '') IS NOT NULL AND btrim(m.course_id) <> '-1') d
    LEFT JOIN LATERAL (
      SELECT CASE WHEN c0.n_holes BETWEEN 1 AND 99 THEN c0.n_holes::int END AS num_holes,
             CASE WHEN c0.n_par BETWEEN 1 AND 999 THEN c0.n_par::int END AS total_par,
             public.dogleg_nums(c0.j -> 'handicaps') AS si_raw,
             lower(coalesce(c0.j ->> 'measure_meters', '')) IN ('true', 't') AS metres,
             c0.j_club_id
      FROM (SELECT x.j, x.j_club_id,
                   public.dogleg_to_num(x.j ->> 'num_holes') AS n_holes,
                   public.dogleg_to_num(x.j ->> 'total_par') AS n_par
            FROM (SELECT to_jsonb(c) AS j, c.club_id::text AS j_club_id
                  FROM public.courses c
                  WHERE c.course_id::text = d.course_id
                  LIMIT 1) x) c0
    ) co ON true
    LEFT JOIN LATERAL (
      SELECT k0.club_id,
             nullif(btrim(k0.kj ->> 'club_name'), '') AS cl_name,
             upper(nullif(btrim(k0.kj ->> 'state'), '')) AS cl_state,
             nullif(btrim(k0.kj ->> 'country'), '') AS country,
             CASE WHEN ll.la BETWEEN -90 AND 90 AND ll.lo BETWEEN -180 AND 180 AND NOT (ll.la = 0 AND ll.lo = 0)
                  THEN round(ll.la, 4) END AS lat,
             CASE WHEN ll.la BETWEEN -90 AND 90 AND ll.lo BETWEEN -180 AND 180 AND NOT (ll.la = 0 AND ll.lo = 0)
                  THEN round(ll.lo, 4) END AS lng
      FROM (SELECT k.club_id::text AS club_id, to_jsonb(k) AS kj
            FROM public.clubs k
            WHERE co.j_club_id IS NOT NULL AND k.club_id::text = co.j_club_id
            LIMIT 1) k0
      CROSS JOIN LATERAL (SELECT public.dogleg_to_num(k0.kj ->> 'latitude') AS la,
                                 public.dogleg_to_num(k0.kj ->> 'longitude') AS lo) ll
    ) cl ON true
  ),
  tee_ref AS MATERIALIZED (
    -- each tee played (once): its hole lengths and unit
    SELECT d.tee_id, t.t_len, t.metres AS t_metres
    FROM (SELECT DISTINCT m.tee_id FROM mine m WHERE m.tee_id IS NOT NULL) d
    LEFT JOIN LATERAL (
      SELECT public.dogleg_nums(t0.tj -> 'hole_lengths') AS t_len,
             -- null (not false) when the row says no unit
             CASE WHEN nullif(btrim(t0.tj ->> 'measure_unit'), '') IS NOT NULL
                  THEN lower(t0.tj ->> 'measure_unit') LIKE 'm%' END AS metres
      FROM (SELECT to_jsonb(t) AS tj
            FROM public.tees t
            WHERE t.tee_id::text = d.tee_id
            LIMIT 1) t0
    ) t ON true
  ),
  geo AS MATERIALIZED (
    SELECT m.id,
           cr.num_holes, cr.total_par, cr.si_raw, cr.co_metres,
           cr.club_id, cr.cl_name, cr.lat, cr.lng, cr.cl_state, cr.country,
           tr.t_len, tr.t_metres
    FROM mine m
    LEFT JOIN course_ref cr ON cr.course_id = m.course_id
    LEFT JOIN tee_ref tr ON tr.tee_id = m.tee_id
  ),
  card AS MATERIALIZED (
    SELECT m.id,
           -- holes 10-18 replay holes 1-9 (an 18-hole course with only 9 pars is NOT a nine)
           (coalesce(g.num_holes, 0) = 9
            OR (coalesce(g.num_holes, 0) <> 18
                AND (SELECT count(x) FROM unnest(m.p) x) = 9 AND m.p[1] IS NOT NULL AND m.p[9] IS NOT NULL))
             AS nine_course,
           -- the app's old all-4s placeholder card is no card
           coalesce((SELECT bool_and(x = 4) FROM unnest(m.p) x WHERE x IS NOT NULL), true) AS no_card,
           -- hole lengths: the tees row first, the round's own tee_data second
           CASE WHEN (SELECT count(x) FROM unnest(g.t_len) x) > 0 THEN g.t_len
                ELSE public.dogleg_nums(m.td -> 'hole_lengths') END AS len,
           -- metres: the unit of wherever the lengths came from first (the
           -- tees row's, or the round's own tee_data's), then the other's,
           -- then the course's flag
           CASE WHEN (SELECT count(x) FROM unnest(g.t_len) x) > 0
                  THEN coalesce(g.t_metres,
                                CASE WHEN nullif(btrim(m.td ->> 'measure_unit'), '') IS NOT NULL
                                     THEN lower(m.td ->> 'measure_unit') LIKE 'm%' END,
                                g.co_metres, false)
                ELSE coalesce(CASE WHEN nullif(btrim(m.td ->> 'measure_unit'), '') IS NOT NULL
                                   THEN lower(m.td ->> 'measure_unit') LIKE 'm%' END,
                              g.t_metres, g.co_metres, false) END AS metres
    FROM mine m
    JOIN geo g ON g.id = m.id
  ),
  per_round AS (
    SELECT m.*,
           g.num_holes, g.total_par, g.club_id, g.cl_name, g.lat, g.lng, g.cl_state, g.country,
           coalesce(g.club_id, 'course:' || m.course_key) AS club_key,
           coalesce(m.club_t, g.cl_name) AS club_out,
           c.nine_course, a.*,
           count(*) OVER (PARTITION BY m.played_on) AS same_day
    FROM mine m
    JOIN geo g ON g.id = m.id
    JOIN card c ON c.id = m.id
    -- 18 aligned hole slots per round
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(sl.score ORDER BY sl.i) AS scores18,
             jsonb_agg(sl.par   ORDER BY sl.i) AS pars18,
             jsonb_agg(sl.yd    ORDER BY sl.i) AS yards18,
             jsonb_agg(sl.si    ORDER BY sl.i) AS si18,
             count(sl.score) AS n_scored, count(sl.par) AS n_pars,
             count(sl.yd) AS n_yards, count(sl.si) AS n_si,
             sum(sl.score) AS sum_scored,
             bool_and(sl.par IS NOT NULL) FILTER (WHERE sl.score IS NOT NULL) AS scored_have_par,
             sum(sl.par) FILTER (WHERE sl.score IS NOT NULL) AS par_scored,
             sum(sl.par) AS par_all,
             count(sl.par) FILTER (WHERE sl.i <= 9) AS n_par_front,
             sum(sl.par) FILTER (WHERE sl.i <= 9) AS par_front,
             count(sl.par) FILTER (WHERE sl.i > 9) AS n_par_back,
             sum(sl.par) FILTER (WHERE sl.i > 9) AS par_back
      FROM (
        SELECT v.i,
               CASE WHEN v.sc BETWEEN 1 AND 20 AND v.sc = trunc(v.sc) THEN v.sc::int END AS score,
               CASE WHEN NOT c.no_card AND v.pa BETWEEN 3 AND 6 AND v.pa = trunc(v.pa) THEN v.pa::int END AS par,
               CASE WHEN v.yd_raw BETWEEN 50 AND 800 THEN v.yd_raw::int END AS yd,
               CASE WHEN NOT c.nine_course AND v.sx BETWEEN 1 AND 18 AND v.sx = trunc(v.sx) THEN v.sx::int END AS si
        FROM (SELECT i, m.s[i] AS sc, m.p[kk.k] AS pa, g.si_raw[kk.k] AS sx,
                     round(c.len[kk.k] * CASE WHEN c.metres THEN 1.09361 ELSE 1 END) AS yd_raw
              FROM generate_series(1, 18) AS i
              CROSS JOIN LATERAL (SELECT CASE WHEN c.nine_course THEN ((i - 1) % 9) + 1 ELSE i END AS k) kk) v
      ) sl
    ) a
  ),
  rounds_out AS (
    SELECT pr.*,
           CASE WHEN pr.n_scored > 0 THEN pr.n_scored ELSE pr.holes_raw END AS holes,
           CASE WHEN pr.n_scored > 0 AND pr.scored_have_par AND pr.sum_scored = pr.total_score
                  THEN pr.par_scored                                   -- hole by hole: par of the holes played
                WHEN pr.n_scored = 0 AND pr.holes_raw = 18 AND pr.n_pars = 18
                  THEN pr.par_all
                WHEN pr.n_scored = 0 AND pr.holes_raw = 9 AND pr.back9 IS NOT NULL AND pr.front9 IS NULL
                     AND pr.n_par_back = 9
                  THEN pr.par_back
                WHEN pr.n_scored = 0 AND pr.holes_raw = 9 AND pr.n_par_front = 9
                     AND NOT (pr.back9 IS NOT NULL AND pr.front9 IS NULL)
                  THEN pr.par_front
                WHEN pr.n_scored = 0 AND pr.holes_raw = 18 AND pr.total_par BETWEEN 54 AND 80
                  THEN pr.total_par
           END AS real_par,
           row_number() OVER (ORDER BY pr.played_on DESC, pr.created_at DESC NULLS LAST, pr.id DESC) AS rn_new
    FROM per_round pr
  ),
  course_rows AS (
    SELECT ro.course_key,
           (array_agg(ro.club_key ORDER BY ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC))[1] AS club_key,
           -- the names typed on its newest public round when it has one (as
           -- club_rows; final pass round 3)
           (array_agg(ro.course_t ORDER BY ro.is_private, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC))[1] AS course,
           (array_agg(ro.club_out ORDER BY ro.is_private, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC))[1] AS club,
           count(*) AS rounds,
           count(*) FILTER (WHERE NOT ro.is_private) AS public_rounds,
           min(ro.total_score) FILTER (WHERE ro.counts) AS best,
           max(ro.num_holes) AS num_holes,
           -- the course's card: a round read as a full card first (a front nine
           -- read as a nine-hole course repeats its nine in slots 10-18), then
           -- the most pars, newest first; the same for the hole lengths
           (array_agg(ro.pars18 ORDER BY ro.nine_course, ro.n_pars DESC, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC)
              FILTER (WHERE ro.n_pars > 0))[1] AS pars,
           (array_agg(ro.si18 ORDER BY ro.n_si DESC, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC)
              FILTER (WHERE ro.n_si > 0))[1] AS si,
           (array_agg(ro.yards18 ORDER BY ro.nine_course, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC)
              FILTER (WHERE ro.n_yards > 0))[1] AS tee_yards,
           bool_and(ro.is_private) AS private_only,
           max(ro.played_on) AS last_on,
           row_number() OVER (ORDER BY count(*) DESC, max(ro.played_on) DESC, ro.course_key) AS rn
    FROM rounds_out ro
    GROUP BY ro.course_key
  ),
  club_rows AS (
    SELECT ro.club_key,
           -- without a clubs row (a custom course): the name and state the
           -- golfer typed, from public rounds when the club has any, so a
           -- private round can't change what the shared film shows of a
           -- public club (final pass round 2)
           coalesce(max(ro.cl_name),
                    (array_agg(coalesce(ro.club_t, ro.course_t)
                               ORDER BY ro.is_private, ro.played_on DESC, ro.created_at DESC NULLS LAST, ro.id DESC))[1]) AS name,
           -- one club row per club: its coordinates are the same on every round
           max(ro.lat) AS lat, max(ro.lng) AS lng,
           coalesce(max(ro.cl_state),
                    CASE WHEN bool_and(ro.is_private) THEN max(ro.r_state)
                         ELSE max(ro.r_state) FILTER (WHERE NOT ro.is_private) END) AS state,
           max(ro.country) AS country,
           count(*) AS rounds,
           count(*) FILTER (WHERE NOT ro.is_private) AS public_rounds,
           min(ro.played_on) AS first_on,
           max(ro.played_on) AS last_on,
           bool_and(ro.is_private) AS private_only,
           row_number() OVER (ORDER BY count(*) DESC, max(ro.played_on) DESC, ro.club_key) AS rn
    FROM rounds_out ro
    GROUP BY ro.club_key
  ),
  -- The handicap index after each day with a rated round (backfilled
  -- same-day rounds collapse into one point). With more than 60 such days:
  -- each month's last one (the shared film draws one point per month, the
  -- index after its last rated day, which never depends on the order of
  -- the month's rounds; final pass round 3) and 49 evenly spread ones,
  -- always the first and the last. The last is also its month's last, so
  -- never more than 60.
  rated_days AS (
    SELECT d.played_on, row_number() OVER (ORDER BY d.played_on) AS rn, count(*) OVER () AS n,
           d.played_on = max(d.played_on) OVER (PARTITION BY extract(month FROM d.played_on)) AS month_last
    FROM (SELECT DISTINCT ro.played_on FROM rounds_out ro WHERE ro.rated) d
  ),
  points AS MATERIALIZED (
    SELECT rd.played_on,
           public.dogleg_index_as_of(uid, (rd.played_on + 1)::timestamptz, '-infinity'::timestamptz, zero_id) AS idx
    FROM rated_days rd
    WHERE rd.n <= max_points
       OR rd.month_last
       OR (rd.rn - 1) IN (SELECT round(j * (rd.n - 1) / (max_points - 12)::numeric)
                          FROM generate_series(0, max_points - 12) AS j)
  )
  SELECT jsonb_build_object(
    'version', 2,
    'today', v_today,
    'tz', v_tz,
    'settings', jsonb_build_object('video', v_video),
    'tenure', jsonb_build_object(
      'joined_on', CASE WHEN v_joined ~ '^\d{4}-\d{2}-\d{2}' THEN left(v_joined, 10)::date END,
      'rounds_before_year', v_before),
    'rounds', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', ro.id,
               'code', ro.short_code,
               'on', ro.played_on,
               'course_key', ro.course_key,
               'club_key', ro.club_key,
               'course', ro.course_t,
               'club', ro.club_out,
               'holes', ro.holes,
               'score', ro.total_score,
               'f9', ro.front9,
               'b9', ro.back9,
               'par', ro.real_par,
               'scores', CASE WHEN ro.n_scored > 0 THEN ro.scores18 END,
               'pars', CASE WHEN ro.n_pars > 0 THEN ro.pars18 END,
               'yards', CASE WHEN ro.n_yards > 0 THEN ro.yards18 END,
               'nine_course', ro.nine_course,
               'private', ro.is_private,
               'counts', ro.counts,
               'rated', ro.rated,
               'dog', ro.dogleg_score,
               'better', ro.strokes_vs_usual,
               -- badge types only (labels carry emoji and are never returned)
               'badges', coalesce((
                  SELECT jsonb_agg(b.t ORDER BY b.o)
                  FROM (SELECT e.value ->> 'type' AS t, min(e.o) AS o
                        FROM jsonb_array_elements(ro.badges_raw) WITH ORDINALITY AS e(value, o)
                        WHERE jsonb_typeof(e.value) = 'object'
                          AND (e.value ->> 'type') ~ '^[a-z0-9_]{1,40}$'
                        GROUP BY e.value ->> 'type') b), '[]'::jsonb),
               'same_day', ro.same_day,
               'photo', ro.photo_url)
             ORDER BY ro.played_on, ro.created_at NULLS FIRST, ro.id)
      FROM rounds_out ro
      WHERE ro.rn_new <= max_rounds), '[]'::jsonb),
    'rounds_total', (SELECT count(*) FROM rounds_out),
    'truncated', (SELECT count(*) FROM rounds_out) > max_rounds,
    'courses', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'course_key', c.course_key,
               'club_key', c.club_key,
               'course', c.course,
               'club', c.club,
               'rounds', c.rounds,
               'public_rounds', c.public_rounds,
               'best', c.best,
               'num_holes', c.num_holes,
               'pars', c.pars,
               'si', c.si,
               'tee_yards', c.tee_yards,
               'private_only', c.private_only,
               'last_on', c.last_on)
             ORDER BY c.rn)
      FROM course_rows c
      WHERE c.rn <= max_courses), '[]'::jsonb),
    'courses_total', (SELECT count(*) FROM course_rows),
    'clubs', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'club_key', k.club_key,
               'name', k.name,
               'lat', k.lat,
               'lng', k.lng,
               'state', k.state,
               'country', k.country,
               'rounds', k.rounds,
               'public_rounds', k.public_rounds,
               'first_on', k.first_on,
               'last_on', k.last_on,
               'private_only', k.private_only)
             ORDER BY k.rn)
      FROM club_rows k
      WHERE k.rn <= max_clubs), '[]'::jsonb),
    'clubs_total', (SELECT count(*) FROM club_rows),
    'handicap_series', coalesce((
      SELECT jsonb_agg(jsonb_build_object('on', pt.played_on, 'index', pt.idx) ORDER BY pt.played_on)
      FROM points pt
      WHERE pt.idx IS NOT NULL), '[]'::jsonb))
  INTO w;

  RETURN v1 || jsonb_build_object('wrap', w);
END;
$$;

-- Signed-in golfers only (it checks who is asking)
REVOKE ALL ON FUNCTION public.get_year_wrap(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_year_wrap(integer, text) TO authenticated;


-- ============================================================================
-- PART 3 — The self-test
--   plpgsql only checks column names and casts when a body runs, so before
--   committing, this runs get_year_wrap once as every golfer who has a
--   round in this year's story (the default year: last year in January)
--   or in the current year, on production's own rows. Any error stops the
--   paste and rolls ALL of it back (nothing is installed; the app keeps
--   playing the lite film). The message carries only the error's code and
--   text, never a golfer's id. A helper so the tests can call it too.
--   It restores the session's sign-in settings afterwards.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_year_wrap_selftest()
RETURNS integer
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $selftest$
DECLARE
  g record;
  n int := 0;
  v jsonb;
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_default int := CASE WHEN extract(month FROM current_date) = 1
                        THEN extract(year FROM current_date)::int - 1
                        ELSE extract(year FROM current_date)::int END;
BEGIN
  FOR g IN SELECT DISTINCT r.user_id, y.yr
           FROM public.rounds r
           CROSS JOIN (VALUES (v_default), (extract(year FROM current_date)::int)) AS y(yr)
           WHERE r.user_id IS NOT NULL AND NOT coalesce(r.is_deleted, false)
             AND r.played_at >= make_date(y.yr, 1, 1) AND r.played_at < make_date(y.yr + 1, 1, 1)
  LOOP
    PERFORM set_config('request.jwt.claims',
                       json_build_object('sub', g.user_id, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', g.user_id::text, true);
    BEGIN
      v := public.get_year_wrap(g.yr, 'America/Phoenix');
      IF (v -> 'wrap' ->> 'version') IS DISTINCT FROM '2'
         OR jsonb_typeof(v -> 'wrap' -> 'rounds') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'no wrap object';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('request.jwt.claims', v_claims, true);
      PERFORM set_config('request.jwt.claim.sub', v_sub, true);
      RAISE EXCEPTION 'year_wrap.sql: nothing was changed. The self-test failed (% %). Send this message to the developer.',
                      SQLSTATE, SQLERRM;
    END;
    n := n + 1;
  END LOOP;
  PERFORM set_config('request.jwt.claims', v_claims, true);
  PERFORM set_config('request.jwt.claim.sub', v_sub, true);
  RETURN n;
END
$selftest$;

-- Nobody but the database owner
REVOKE ALL ON FUNCTION public.dogleg_year_wrap_selftest() FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO dogleg_wrap_report (item, result)
SELECT 'self-test', 'ok (' || public.dogleg_year_wrap_selftest() || ' golfer-years)';


-- ============================================================================
-- Report
-- ============================================================================

INSERT INTO dogleg_wrap_report (item, result)
SELECT 'video switch',
       coalesce((SELECT value ->> 'video' FROM public.app_settings WHERE key = 'year_wrap'), 'missing');
INSERT INTO dogleg_wrap_report (item, result) VALUES ('get_year_wrap', 'ok');

COMMIT;

SELECT item, result FROM dogleg_wrap_report ORDER BY n;
