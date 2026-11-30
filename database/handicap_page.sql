-- ============================================================================
-- Dogleg — The handicap calculator page (2026-12): www.dogleg.io/handicap
-- ============================================================================
-- WHAT THIS ADDS (three functions signed-out visitors may call; nothing is
-- ever saved by any of them)
--   * get_handicap_estimate(rounds): "Your handicap estimate: 14.2" for 1 to
--     20 rounds a visitor typed in (tee, date, gross score). It works the
--     estimate out with the stats engine's OWN functions from stats_layer.sql
--     (dogleg_round_differential, dogleg_nine_differential, dogleg_nine_to_18
--     and dogleg_index_from_diffs, the World Handicap System table), in the
--     same order the app saves "Add your recent rounds", so the number equals
--     the handicap index the app shows once a new golfer saves the same
--     rounds. It writes nothing: the function is STABLE, which Postgres
--     enforces (an INSERT or UPDATE inside it is an error).
--   * search_courses_public(text, limit): course search by club, course or
--     city name, at most 25 results.
--   * get_course_tees_public(course id): one course and its tees (name,
--     rating, slope, par, holes), at most 30 tees.
--   Only public course data (clubs, courses, tees) is read. No golfer's
--   rounds, profile or anything else is ever read or returned.
--
--   Why these are needed: the signed-out page can't rely on reading the
--   course tables directly (whether visitors may read them in production is
--   not known), so these functions read them as the database owner and
--   return only the public course fields. Like get_public_round, they are
--   SECURITY DEFINER on purpose and need no sign-in.
--
--   Limits instead of rate limiting: Postgres has no way to rate-limit a
--   caller, so every input is small and bounded (at most 20 rounds and 8,000
--   characters, real tee ids only, scores 9-200, dates within the last
--   12 months, search words 2-60 characters, at most 25 results and 30
--   tees). Supabase's own API limits apply on top. The cost of a call:
--     - an estimate or a tee list reads only the courses and tees it
--       names, through indexes (PART 1 adds the one on tees.course_id that
--       nothing had: without it, a tee without ratings made every estimate
--       read the whole tees table, up to 40 times for 20 rounds);
--     - a course search reads the whole course list once (about 22,500
--       courses, a few tens of milliseconds), because "%words%" can't use
--       an index. The answer is capped at 25; the reading isn't.
--
-- HOW TO RUN (details, checks and rollback: database/README.md)
--   Run it LAST, after the December 2026 versions of social_growth.sql and
--   weekly_card.sql (and after stats_layer.sql and security_hardening.sql,
--   which are already in). It checks for them and stops, changing nothing,
--   if one is missing: the app shows "Add your recent rounds" only once this
--   file is in, and those rounds rely on the other two files' "entered after
--   the fact" rule (they notify nobody and never take a new golfer's Welcome
--   Committee place on the Weekly Card).
--   Supabase dashboard -> SQL Editor -> New query -> paste this ENTIRE file
--   -> Run. One transaction: if anything fails, NOTHING changes. Safe to
--   re-run. It ends with a small report.
--   You do NOT need to re-run security_hardening.sql afterwards: this file
--   adds no tables or columns (only an index on tees, PART 1) and locks its
--   own internal functions.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_hcp_report;
CREATE TEMP TABLE dogleg_hcp_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place
DO $prereq$
BEGIN
  IF to_regprocedure('public.dogleg_round_differential(public.rounds)') IS NULL
     OR to_regprocedure('public.dogleg_nine_differential(public.rounds)') IS NULL
     OR to_regprocedure('public.dogleg_index_from_diffs(numeric[])') IS NULL
     OR to_regprocedure('public.dogleg_round_holes(public.rounds)') IS NULL
     OR to_regprocedure('public.dogleg_round_rating(text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'handicap_page.sql: nothing was changed. Run database/stats_layer.sql first, then this file again.';
  END IF;
  IF to_regprocedure('public.get_public_round(text)') IS NULL THEN
    RAISE EXCEPTION 'handicap_page.sql: nothing was changed. Run database/security_hardening.sql first, then this file again.';
  END IF;
  IF to_regprocedure('public.dogleg_round_backdated(date, timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'handicap_page.sql: nothing was changed. Paste the latest database/social_growth.sql first (its December 2026 version), then this file again.';
  END IF;
  IF to_regclass('public.weekly_cards') IS NOT NULL
     AND to_regprocedure('public.dogleg_card_backdated(public.rounds)') IS NULL THEN
    RAISE EXCEPTION 'handicap_page.sql: nothing was changed. Paste the latest database/weekly_card.sql first (its December 2026 version), then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 1 — An index, and the limits in one place
-- ============================================================================

-- Tees by course. The stats engine looks a course's tees up by course
-- (a tee without ratings is scored with the course's middle tee), and so
-- do the tee list and the estimate below; no earlier file indexed it, and a
-- foreign key doesn't add one. Created only when the tees table has no
-- index starting with course_id yet (production may have one by another
-- name). Takes a few seconds on about 100,000 tees; it only holds up
-- course imports while it builds.
DO $tees_index$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    WHERE i.indrelid = 'public.tees'::regclass
      AND a.attname = 'course_id'
      AND i.indpred IS NULL
      AND i.indisvalid
  ) THEN
    CREATE INDEX tees_course_id_idx ON public.tees (course_id);
  END IF;
END $tees_index$;


-- ============================================================================
-- The limits
--   max_rounds   rounds in one estimate (the page starts with 3 rows)
--   max_chars    the whole request, as text
--   days_back    oldest date played accepted (12 months, plus a few days so
--                a golfer in another time zone is never refused at the edge)
--   query_min / query_max   search words
--   search_max   course search results, at most
--   tees_max     tees listed for one course, at most
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_hcp_limits()
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT '{"max_rounds":20,"max_chars":8000,"days_back":370,"query_min":2,"query_max":60,
           "search_max":25,"tees_max":30}'::jsonb
$$;


-- ============================================================================
-- PART 2 — The estimate
-- ============================================================================

-- The handicap index "as of" the first p_upto rounds of an estimate, the
-- same way stats_layer.sql's dogleg_index_as_of reads a golfer's saved
-- rounds: the newest 20 differentials, lowest first, through the WHS table
-- (dogleg_index_from_diffs); with fewer than 3, nines still waiting for a
-- handicap are paired up, oldest first, into 18-hole differentials.
-- p_diff and p_d9 are in the order the rounds would be saved (oldest
-- first): each round's differential (NULL: none yet) and, for a nine, its
-- 9-hole differential.
CREATE OR REPLACE FUNCTION public.dogleg_hcp_index(p_diff numeric[], p_d9 numeric[], p_upto integer)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE
SET search_path = public
AS $$
DECLARE
  diffs numeric[];
  nines numeric[];
  i int;
BEGIN
  SELECT array_agg(x.d ORDER BY x.d) INTO diffs
  FROM (SELECT p_diff[g.m] AS d
        FROM generate_series(1, coalesce(p_upto, 0)) AS g(m)
        WHERE p_diff[g.m] IS NOT NULL
        ORDER BY g.m DESC
        LIMIT 20) x;

  IF coalesce(array_length(diffs, 1), 0) < 3 THEN
    SELECT array_agg(p_d9[g.m] ORDER BY g.m) INTO nines
    FROM generate_series(1, coalesce(p_upto, 0)) AS g(m)
    WHERE p_diff[g.m] IS NULL AND p_d9[g.m] IS NOT NULL;

    IF coalesce(array_length(nines, 1), 0) >= 2 THEN
      diffs := coalesce(diffs, ARRAY[]::numeric[]);
      FOR i IN 1 .. array_length(nines, 1) / 2 LOOP
        diffs := diffs || round((nines[2*i - 1] + nines[2*i])::numeric, 1);
      END LOOP;
      SELECT array_agg(v ORDER BY v) INTO diffs FROM unnest(diffs) AS v;
    END IF;
  END IF;

  RETURN public.dogleg_index_from_diffs(diffs);
END;
$$;

-- How many of the lowest differentials the WHS table averages, and the
-- adjustment it adds, for n differentials (for the page's "best 2 of 6"
-- explanation; the index itself always comes from dogleg_index_from_diffs,
-- and the tests check the two agree for every n).
CREATE OR REPLACE FUNCTION public.dogleg_hcp_table(n integer)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN n IS NULL OR n < 3 THEN NULL
    WHEN n = 3  THEN '{"used":1,"adjustment":-2.0}'
    WHEN n = 4  THEN '{"used":1,"adjustment":-1.0}'
    WHEN n = 5  THEN '{"used":1,"adjustment":0}'
    WHEN n = 6  THEN '{"used":2,"adjustment":-1.0}'
    WHEN n <= 8 THEN '{"used":2,"adjustment":0}'
    WHEN n <= 11 THEN '{"used":3,"adjustment":0}'
    WHEN n <= 14 THEN '{"used":4,"adjustment":0}'
    WHEN n <= 16 THEN '{"used":5,"adjustment":0}'
    WHEN n <= 18 THEN '{"used":6,"adjustment":0}'
    WHEN n = 19 THEN '{"used":7,"adjustment":0}'
    ELSE '{"used":8,"adjustment":0}'
  END::jsonb
$$;

-- The work behind get_handicap_estimate (PART 4). p_rounds: a list of
-- { "tee_id": "...", "date": "YYYY-MM-DD", "score": 88, "holes": 18 }
-- ("holes" is optional: 9 on a nine-hole course, else 18). Every value is
-- checked; anything wrong answers { "ok": false, "error": ..., "round": i,
-- "reason": ... } instead of an estimate. Otherwise:
--   { "ok": true, "index": 14.2 or null, "counting": rounds with a
--     differential, "needed": 3, "used": lowest differentials averaged,
--     "adjustment": the table's adjustment, "nine_pairs": true when the
--     index came from pairing nines, "rounds": [ { "i": position in the
--     list (from 0), "date", "score", "holes", "differential" (18-hole
--     equivalent, or null), "in_index", "rating", "slope" (what the round
--     was rated with; null = no rated tee, par at slope 113), "course_id",
--     "tee_id" } ] in the order given }
-- The rounds are scored exactly as the app would save them for a golfer
-- with no other rounds and no handicap of their own: oldest first (same
-- day: in list order), each one as it is posted (dogleg_round_differential;
-- a nine uses the index as of the rounds before it), then the handicap is
-- recomputed and nines waiting for one are converted, as
-- dogleg_recompute_handicap does after every post.
CREATE OR REPLACE FUNCTION public.dogleg_hcp_estimate(p_rounds jsonb)
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
DECLARE
  lim constant jsonb := public.dogleg_hcp_limits();
  n int;
  elem jsonb;
  pos int;
  v_tee text;
  v_date_text text;
  v_date date;
  v_score_j jsonb;
  v_score int;
  v_holes int;
  v_course text;
  v_course_holes int;
  v_par numeric;
  -- one entry per round, in saving order (see above)
  ord_pos int[] := ARRAY[]::int[];
  ord_date date[] := ARRAY[]::date[];
  ord_score int[] := ARRAY[]::int[];
  ord_holes int[] := ARRAY[]::int[];
  ord_tee text[] := ARRAY[]::text[];
  ord_course text[] := ARRAY[]::text[];
  ord_par numeric[] := ARRAY[]::numeric[];
  diff numeric[] := ARRAY[]::numeric[];
  d9 numeric[] := ARRAY[]::numeric[];
  rating_j jsonb[] := ARRAY[]::jsonb[];
  r public.rounds;
  k int;
  j int;
  idx numeric;
  nd numeric;
  converted int;
  counting int;
  tbl jsonb;
  in_index boolean[];
  out_rounds jsonb := '[]'::jsonb;
  real_n int;
BEGIN
  -- ---- the request as a whole ----
  IF p_rounds IS NULL OR jsonb_typeof(p_rounds) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'bad_input');
  END IF;
  IF octet_length(p_rounds::text) > (lim ->> 'max_chars')::int THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_big');
  END IF;
  n := jsonb_array_length(p_rounds);
  IF n = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_rounds');
  END IF;
  IF n > (lim ->> 'max_rounds')::int THEN
    RETURN jsonb_build_object('ok', false, 'error', 'too_many_rounds', 'max', (lim ->> 'max_rounds')::int);
  END IF;

  -- ---- each round, checked; then put in saving order ----
  FOR elem, pos IN SELECT e, o::int - 1 FROM jsonb_array_elements(p_rounds) WITH ORDINALITY AS t(e, o) LOOP
    IF jsonb_typeof(elem) <> 'object' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'shape');
    END IF;

    -- the tee: a real one (its course comes from it, never from the caller)
    v_tee := CASE WHEN jsonb_typeof(elem -> 'tee_id') IN ('string', 'number') THEN elem ->> 'tee_id' END;
    IF v_tee IS NULL OR length(v_tee) NOT BETWEEN 1 AND 64 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'tee');
    END IF;
    SELECT t.course_id::text INTO v_course FROM public.tees t WHERE t.tee_id::text = v_tee LIMIT 1;
    IF v_course IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'tee');
    END IF;
    SELECT public.dogleg_to_num(c.num_holes::text)::int, public.dogleg_to_num(c.total_par::text)
    INTO v_course_holes, v_par
    FROM public.courses c WHERE c.course_id::text = v_course;

    -- the date: a real YYYY-MM-DD, not in the future (a day of slack for
    -- time zones ahead of the server), not more than 12 months back
    v_date_text := CASE WHEN jsonb_typeof(elem -> 'date') = 'string' THEN elem ->> 'date' END;
    v_date := NULL;
    IF v_date_text ~ '^\d{4}-\d{2}-\d{2}$' THEN
      BEGIN
        v_date := v_date_text::date;
      EXCEPTION WHEN OTHERS THEN
        v_date := NULL;   -- e.g. 2026-02-30
      END;
    END IF;
    IF v_date IS NULL OR v_date > current_date + 1
       OR v_date < current_date - (lim ->> 'days_back')::int THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'date');
    END IF;

    -- the gross score: a whole number within the app's limits (9-200)
    v_score_j := elem -> 'score';
    v_score := NULL;
    IF jsonb_typeof(v_score_j) = 'number' AND (v_score_j #>> '{}') ~ '^\d{1,3}$' THEN
      v_score := (v_score_j #>> '{}')::int;
    ELSIF jsonb_typeof(v_score_j) = 'string' AND (v_score_j #>> '{}') ~ '^\d{1,3}$' THEN
      v_score := (v_score_j #>> '{}')::int;
    END IF;
    IF v_score IS NULL OR v_score NOT BETWEEN 9 AND 200 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'score');
    END IF;

    -- holes: 9 or 18 if given, else the course's own (a nine-hole course: 9)
    IF elem ? 'holes' AND jsonb_typeof(elem -> 'holes') <> 'null' THEN
      v_holes := CASE WHEN (elem ->> 'holes') IN ('9', '18') THEN (elem ->> 'holes')::int END;
      IF v_holes IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_round', 'round', pos, 'reason', 'holes');
      END IF;
    ELSE
      v_holes := CASE WHEN v_course_holes = 9 THEN 9 ELSE 18 END;
    END IF;

    -- insert into saving order: after every round dated on or before it
    k := 1;
    WHILE k <= coalesce(array_length(ord_date, 1), 0) AND ord_date[k] <= v_date LOOP
      k := k + 1;
    END LOOP;
    ord_pos    := ord_pos[1:k-1]    || pos       || ord_pos[k:];
    ord_date   := ord_date[1:k-1]   || v_date    || ord_date[k:];
    ord_score  := ord_score[1:k-1]  || v_score   || ord_score[k:];
    ord_holes  := ord_holes[1:k-1]  || v_holes   || ord_holes[k:];
    ord_tee    := ord_tee[1:k-1]    || v_tee     || ord_tee[k:];
    ord_course := ord_course[1:k-1] || v_course  || ord_course[k:];
    -- the par the app sends with a round (the course's, else 72); the
    -- engine swaps in the course's own par data where it has it
    ord_par    := ord_par[1:k-1]    || coalesce(v_par, 72) || ord_par[k:];
  END LOOP;

  -- ---- score them as the app saves them, oldest first ----
  FOR k IN 1 .. n LOOP
    -- The row the app would save ("Add your recent rounds": a total only;
    -- a nine is saved as the front nine, as Add Round's 9-hole box does)
    r := NULL;
    r.course_id := ord_course[k];
    r.tee_id := ord_tee[k];
    r.played_at := ord_date[k];
    r.total_score := ord_score[k];
    r.holes_declared := ord_holes[k];
    r.front9 := CASE WHEN ord_holes[k] = 9 THEN ord_score[k] END;
    r.par := ord_par[k];

    diff[k] := NULL;
    d9[k] := NULL;
    -- what the round is rated with, to show (a nine is the front nine)
    rating_j[k] := public.dogleg_round_rating(ord_course[k], ord_tee[k],
                     CASE WHEN ord_holes[k] = 9 THEN 'front' ELSE '18' END);

    IF public.dogleg_round_holes(r) = 18 THEN
      -- a total on its own needs no index: the engine's own function
      diff[k] := public.dogleg_round_differential(r);
    ELSIF public.dogleg_round_holes(r) = 9 THEN
      -- dogleg_round_differential's nine branch, with the index "as of"
      -- the rounds before this one in the estimate (it would read them
      -- from the golfer's saved rounds)
      d9[k] := public.dogleg_nine_differential(r);
      IF d9[k] IS NOT NULL THEN
        idx := public.dogleg_hcp_index(diff, d9, k - 1);
        IF idx IS NOT NULL THEN
          diff[k] := public.dogleg_nine_to_18(d9[k], idx);
        END IF;
      END IF;
    END IF;

    -- after the post: dogleg_recompute_handicap (the index, then nines
    -- waiting for one converted with it, then the index once more)
    idx := public.dogleg_hcp_index(diff, d9, k);
    IF idx IS NOT NULL THEN
      converted := 0;
      FOR j IN 1 .. k LOOP
        IF diff[j] IS NULL AND d9[j] IS NOT NULL THEN
          nd := public.dogleg_nine_to_18(d9[j], idx);
          IF nd IS NOT NULL THEN
            diff[j] := nd;
            converted := converted + 1;
          END IF;
        END IF;
      END LOOP;
      IF converted > 0 THEN
        idx := public.dogleg_hcp_index(diff, d9, k);
      END IF;
    END IF;
  END LOOP;

  -- ---- which differentials the index is made of (for the explanation) ----
  SELECT count(*) INTO counting FROM generate_series(1, n) AS g(m) WHERE diff[g.m] IS NOT NULL;
  real_n := least(counting, 20);
  tbl := public.dogleg_hcp_table(real_n);
  in_index := array_fill(false, ARRAY[n]);
  IF idx IS NOT NULL AND tbl IS NOT NULL THEN
    FOR k IN
      SELECT x.m FROM (
        SELECT g.m FROM generate_series(1, n) AS g(m) WHERE diff[g.m] IS NOT NULL ORDER BY g.m DESC LIMIT 20
      ) x
      ORDER BY diff[x.m], x.m
      LIMIT (tbl ->> 'used')::int
    LOOP
      in_index[k] := true;
    END LOOP;
  END IF;

  -- ---- the answer, rounds in the order they were given ----
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'i', ord_pos[g.m], 'date', ord_date[g.m], 'score', ord_score[g.m], 'holes', ord_holes[g.m],
           'differential', diff[g.m], 'in_index', in_index[g.m],
           'rating', (rating_j[g.m] ->> 'rating')::numeric, 'slope', (rating_j[g.m] ->> 'slope')::numeric,
           'course_id', ord_course[g.m], 'tee_id', ord_tee[g.m])
         ORDER BY ord_pos[g.m]), '[]'::jsonb)
  INTO out_rounds
  FROM generate_series(1, n) AS g(m);

  RETURN jsonb_build_object(
    'ok', true,
    'index', idx,
    'counting', counting,
    'needed', 3,
    'used', CASE WHEN idx IS NOT NULL AND tbl IS NOT NULL THEN (tbl ->> 'used')::int END,
    'adjustment', CASE WHEN idx IS NOT NULL AND tbl IS NOT NULL THEN (tbl ->> 'adjustment')::numeric END,
    'nine_pairs', idx IS NOT NULL AND tbl IS NULL,
    'rounds', out_rounds);
END;
$$;


-- ============================================================================
-- PART 3 — Course and tee lookup (public course data only)
-- ============================================================================

-- Search words for ILIKE: trimmed, spaces squeezed, and % _ \ taken
-- literally. NULL when too short or too long.
CREATE OR REPLACE FUNCTION public.dogleg_hcp_pattern(p_query text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN length(q) BETWEEN (public.dogleg_hcp_limits() ->> 'query_min')::int
                                 AND (public.dogleg_hcp_limits() ->> 'query_max')::int
              THEN '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' END
  FROM (SELECT regexp_replace(btrim(coalesce(p_query, '')), '\s+', ' ', 'g') AS q) x
$$;

CREATE OR REPLACE FUNCTION public.dogleg_hcp_course_search(p_query text, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH q AS (
    SELECT public.dogleg_hcp_pattern(p_query) AS pat,
           least(greatest(coalesce(p_limit, 20), 1), (public.dogleg_hcp_limits() ->> 'search_max')::int) AS lim
  ),
  found AS (
    SELECT c.course_id::text AS course_id, c.course_name::text AS course_name,
           cl.club_name::text AS club_name, cl.city::text AS city, cl.state::text AS state,
           public.dogleg_to_num(c.num_holes::text)::int AS num_holes,
           public.dogleg_to_num(c.total_par::text)::int AS total_par,
           -- names that start with the words first
           (cl.club_name ILIKE substr(q.pat, 2) OR c.course_name ILIKE substr(q.pat, 2)) AS starts
    FROM q
    JOIN public.courses c ON true
    JOIN public.clubs cl ON cl.club_id = c.club_id
    WHERE q.pat IS NOT NULL
      AND (cl.club_name ILIKE q.pat OR c.course_name ILIKE q.pat OR cl.city ILIKE q.pat)
    ORDER BY starts DESC, cl.club_name, c.course_name, c.course_id
    LIMIT (SELECT lim FROM q)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'course_id', f.course_id, 'course_name', f.course_name, 'club_name', f.club_name,
           'city', f.city, 'state', f.state, 'num_holes', f.num_holes, 'total_par', f.total_par)
         ORDER BY f.starts DESC, f.club_name, f.course_name, f.course_id), '[]'::jsonb)
  FROM found f
$$;

-- One course and its tees: { "course": {...}, "tees": [ { "tee_id",
-- "tee_name", "tee_color", "rating", "slope" (the numbers the handicap uses
-- for this course: the 18-hole rating, or the nine's on a nine-hole course;
-- null when the tee has none), "par", "holes" } ] }, or null for an
-- unknown course.
CREATE OR REPLACE FUNCTION public.dogleg_hcp_course_tees(p_course_id text)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH course AS (
    SELECT c.course_id::text AS course_id, c.course_name::text AS course_name,
           cl.club_name::text AS club_name, cl.city::text AS city, cl.state::text AS state,
           public.dogleg_to_num(c.num_holes::text)::int AS num_holes,
           public.dogleg_to_num(c.total_par::text)::int AS total_par
    FROM public.courses c
    LEFT JOIN public.clubs cl ON cl.club_id = c.club_id
    WHERE p_course_id IS NOT NULL AND length(p_course_id) <= 64
      AND c.course_id::text = p_course_id
    LIMIT 1
  ),
  tee_list AS (
    SELECT t.tee_id::text AS tee_id, t.tee_name::text AS tee_name, t.tee_color::text AS tee_color,
           public.dogleg_tee_rating(to_jsonb(t), CASE WHEN co.num_holes = 9 THEN 'front' ELSE '18' END,
                                    coalesce(co.num_holes = 9, false)) AS rating
    FROM course co
    JOIN public.tees t ON t.course_id::text = co.course_id
    ORDER BY t.tee_id
    LIMIT (public.dogleg_hcp_limits() ->> 'tees_max')::int
  )
  SELECT jsonb_build_object(
    'course', jsonb_build_object('course_id', co.course_id, 'course_name', co.course_name,
                                 'club_name', co.club_name, 'city', co.city, 'state', co.state,
                                 'num_holes', co.num_holes, 'total_par', co.total_par),
    'tees', coalesce((SELECT jsonb_agg(jsonb_build_object(
                         'tee_id', tl.tee_id, 'tee_name', tl.tee_name, 'tee_color', tl.tee_color,
                         'rating', (tl.rating ->> 'rating')::numeric, 'slope', (tl.rating ->> 'slope')::numeric,
                         'par', co.total_par, 'holes', CASE WHEN co.num_holes = 9 THEN 9 ELSE 18 END)
                       ORDER BY (tl.rating ->> 'rating')::numeric DESC NULLS LAST, tl.tee_name, tl.tee_id)
                      FROM tee_list tl), '[]'::jsonb))
  FROM course co
$$;


-- ============================================================================
-- PART 4 — What the app calls (anyone, signed in or not)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_handicap_estimate(p_rounds jsonb)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.dogleg_hcp_estimate(p_rounds)
$$;

CREATE OR REPLACE FUNCTION public.search_courses_public(p_query text, p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.dogleg_hcp_course_search(p_query, p_limit)
$$;

CREATE OR REPLACE FUNCTION public.get_course_tees_public(p_course_id text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.dogleg_hcp_course_tees(p_course_id)
$$;


-- ============================================================================
-- PART 5 — Who may call what: only the three functions above
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_limits() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_index(numeric[], numeric[], integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_table(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_estimate(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_pattern(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_course_search(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dogleg_hcp_course_tees(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_handicap_estimate(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_courses_public(text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_course_tees_public(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_handicap_estimate(jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_courses_public(text, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_tees_public(text) TO anon, authenticated;

INSERT INTO dogleg_hcp_report (item, result)
SELECT 'handicap estimate', 'on: get_handicap_estimate(rounds), up to '
       || (public.dogleg_hcp_limits() ->> 'max_rounds') || ' rounds, saves nothing';
INSERT INTO dogleg_hcp_report (item, result)
SELECT 'course lookup', 'on: search_courses_public, get_course_tees_public (' || count(*) || ' courses)'
FROM public.courses;
INSERT INTO dogleg_hcp_report (item, result) VALUES ('done', 'handicap_page.sql applied');

COMMIT;

SELECT item, result FROM dogleg_hcp_report ORDER BY n;
