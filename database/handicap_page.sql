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
--   * search_courses_public(text, limit): course search. Every word typed
--     must be found in the course's club name, course name, city or state
--     ("torrey pines south", "bethpage black", "papago phoenix", "papago
--     az"), in any order; little words such as "golf course" never rule a
--     course out ("papago golf course" finds Papago Golf Club). At most 25
--     results, the best matches first. How a word is found and the order
--     are written above dogleg_hcp_course_search in PART 3.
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
--   12 months, search text 2-60 characters of which at most 8 words have
--   to be found, at most 25 results and 30 tees; of a longer search text
--   only the first 8,000 characters are even read). Supabase's own API
--   limits apply on top. The cost of a call:
--     - an estimate or a tee list reads only the courses and tees it
--       names, through indexes (PART 1 adds the one on tees.course_id that
--       nothing had: without it, a tee without ratings made every estimate
--       read the whole tees table, up to 40 times for 20 rounds);
--     - a course search reads the whole course list once (about 22,500
--       courses), because "%word%" can't use an index: about 65
--       milliseconds on production (the search before it took about 105).
--       It takes 150 to 200 when nearly every course has the words typed
--       ("golf c"; about 110 before), because every course found is put in
--       order before the best 25 are kept. The answer is capped at 25; the
--       reading and the ordering aren't.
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
--   max_chars    the whole request, as text (an estimate: more is refused;
--                a course search: more is not read)
--   days_back    oldest date played accepted (12 months, plus a few days so
--                a golfer in another time zone is never refused at the edge)
--   query_min / query_max   search text, in characters
--   search_words how many typed words a course search has to find, at
--                most (little words such as "golf" or "the" don't count)
--   search_max   course search results, at most
--   tees_max     tees listed for one course, at most
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_hcp_limits()
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT '{"max_rounds":20,"max_chars":8000,"days_back":370,"query_min":2,"query_max":60,
           "search_words":8,"search_max":25,"tees_max":30}'::jsonb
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

-- What a visitor typed, cleaned up for the search: the words in lower case
-- with one space between them. NULL when that is too short or too long
-- (2 to 60 characters).
--   * Apostrophes are dropped, straight or curly: "palmer's" becomes
--     "palmers".
--   * "&" becomes the word "and": "golf & country" and "golf and country"
--     are the same search. It counts as the one character it is.
--   * Everything else that is not a letter or a digit counts as a space:
--     "papago, phoenix", "st. andrews", "pinehurst #2", "we-ko-pa".
--   * % _ \ are kept and taken literally: they are never wildcards.
--   * Only the first 8,000 characters are read (max_chars in the limits;
--     a real search has 60 at most), so a huge text costs no more than a
--     short one. OFFSET 0 changes nothing in the answer: it makes Postgres
--     do the cleaning once, not once for each time q is used.
CREATE OR REPLACE FUNCTION public.dogleg_hcp_pattern(p_query text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN length(q) BETWEEN (public.dogleg_hcp_limits() ->> 'query_min')::int
                                 AND (public.dogleg_hcp_limits() ->> 'query_max')::int
              THEN replace(replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_'), '&', 'and') END
  FROM (SELECT btrim(regexp_replace(
                 replace(translate(lower(left(coalesce(p_query, ''), (public.dogleg_hcp_limits() ->> 'max_chars')::int)),
                                   '''’‘`', ''), '&', ' & '),
                 '[^[:alnum:]%_\\&]+', ' ', 'g')) AS q
        OFFSET 0) x
$$;

-- The course search: every word typed must be found somewhere in the
-- course's club name, course name, city or state, in any order.
--   "torrey pines south"  finds Torrey Pines Golf Course, South
--   "bethpage black"      finds Bethpage NY State Park, Black
--   "papago phoenix", "papago az", "papago arizona"  find Papago Golf Club
--
-- How a word is found
--   * A word of three letters or more: anywhere in the text, so "torr"
--     already finds Torrey Pines while the golfer is typing and "saw
--     grass" finds TPC Sawgrass.
--   * A word of one or two letters ("la", "2", "az"): only at the start
--     of a word. "la" finds La Jolla and Louisiana but not Atlanta, "or"
--     finds Oregon but not Portland in Maine, "2" finds #2 but not #12.
--   * The state: its two-letter code or its full name, whichever of the
--     two the club's row holds ("az" and "arizona" find the same clubs).
--     A short word also finds a state whose name has a word that starts
--     with it ("mi": Michigan, and Minnesota, Mississippi and Missouri
--     too), so the list doesn't go empty while "papago ar" is on its way
--     to "papago arizona".
--   * Capitals, apostrophes (straight or curly) and the signs # - . / ( )
--     , don't matter: "palmers" finds Arnold Palmer's, "we ko pa" finds
--     We-Ko-Pa. "&" and the word "and" are the same: "golf and country
--     club" finds a Golf & Country Club.
--   * Little words never rule a course out: golf, course, club, country,
--     links, resort, gc, cc, the, at, of, and, no. "papago golf course"
--     finds Papago Golf Club though "course" is nowhere in its name, and
--     "pinehurst no. 2" finds #2. They only count for the order (rule 6).
--     When nothing else is typed ("golf club") they are searched like any
--     other word.
--   * The last word typed, while it is the start of a little word ("c",
--     "co", "cou" on the way to "course"), never empties the list. With
--     three letters or more it is taken for a little word. With one or
--     two it is looked for like any other word ("denver co": Colorado),
--     and only left out when no course has it ("bethpage black co" still
--     shows Bethpage Black).
--   * "Unknown Course", the name the course list gives to the only course
--     of about 4,000 clubs, is not searched: such a course goes by its
--     club's name.
--   * At most 8 words have to be found (search_words in the limits; little
--     words that may be missing don't count). Any after that are ignored.
--
-- The order (the page shows only the first 8). Each rule only sorts what
-- the rules before it left level:
--   1. The typed text in one piece. When more than one word was typed:
--      first the courses that have those words next to each other, as
--      typed, in their club name, their course name or their city
--      ("little club": The Little Club before Little Apple Golf Club;
--      "kansas city": the clubs named Kansas City and the clubs in
--      Kansas City before a club in Dodge City, Kansas). These are the
--      courses the search found before it took several words, so none of
--      them falls behind a new match.
--   2. Where the words are. First the courses with every word in their
--      own name (club name + course name). Then those that have them all
--      once their state's two-letter code counts as part of the name
--      ("scottsdale az" still puts TPC Scottsdale before the other clubs
--      in Scottsdale). Then those that needed their city. Last those
--      that needed their state's full name ("nevada": the clubs in the
--      towns called Nevada before every club in the state of Nevada).
--   3. A state typed as its code: that state's clubs first ("columbus
--      in": the clubs in Columbus, Indiana before an Indian Springs in
--      Columbus, Ohio). Not among the courses that have every word in
--      their own name: there the two letters are a word of the name
--      ("club de golf" is not Delaware).
--   4. Whole words: courses that have every typed word of three letters
--      or more as a word of its own, before courses that have one only
--      inside a longer word ("bay hill": Bay Hill before Bay Hills and
--      Bayberry Hills).
--   5. The start of the club's name: clubs whose name starts with
--      everything typed ("ocean course": the club called Ocean Course),
--      then clubs whose name starts with the first word typed ("naples
--      fl": Naples Beach before Country Club of Naples).
--   6. Courses that also have every little word that was typed, before
--      those that miss one.
--   7. A to Z by club name. Clubs with the same name: one in a city or
--      state that was typed first ("pinehurst": the Pinehurst Country
--      Club in Pinehurst before the one in Denver), then A to Z by city.
--   8. Inside a club: a course whose own name has one of the typed words
--      first ("rancho park": Rancho Park before Par 3), then A to Z with
--      numbers in number order (#2 before #10).
--   ("Word" in rules 2, 3, 4, 7 and 8 is a word that has to be found, so
--   not a little word that may be missing. Two courses still level after
--   rule 8 go by their id, so the order never changes from one search to
--   the next.)
--
-- What it does not do: correct spelling ("tory pines") or know another
-- way of writing a word ("saint" for "St.", "montreal" for "Montréal",
-- "bayhill" for "Bay Hill").
CREATE OR REPLACE FUNCTION public.dogleg_hcp_course_search(p_query text, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH words AS (
    -- One row per typed word, in the order typed (no rows when the text
    -- is too short or too long; a word typed twice counts once), with
    -- everything that was typed beside it (all_typed) and what kind of
    -- word it is:
    --   little  one of the little words below, or the last word typed
    --           while it is the start of one, three letters or more
    --           ('% cou%' reads "a space, cou, then anything")
    --   start   the last word typed, one or two letters that start a
    --           little word ("c", "co")
    --   real    any other word
    -- (OFFSET 0 changes nothing in the answer: it makes Postgres clean
    -- the typed text up once, not once per word.)
    SELECT u.word, u.n, array_to_string(q.list, ' ') AS all_typed,
           CASE WHEN little.words LIKE '% ' || u.word || ' %' THEN 'little'
                WHEN u.n < cardinality(q.list) OR little.words NOT LIKE '% ' || u.word || '%' THEN 'real'
                WHEN length(u.word) > 2 THEN 'little'
                ELSE 'start' END AS kind
    FROM (SELECT string_to_array(public.dogleg_hcp_pattern(p_query), ' ') AS list OFFSET 0) q
    CROSS JOIN unnest(q.list) WITH ORDINALITY AS u(word, n)
    CROSS JOIN (SELECT ' golf course club country links resort gc cc the at of and no ' AS words) little
    WHERE u.n = array_position(q.list, u.word)
  ),
  typed AS (
    -- The words as patterns for LIKE, where % stands for "anything":
    --   must    the words that have to be found, the first 8 of them:
    --           '%torrey%' (anywhere), '% az%' (one or two letters: after
    --           a space, so at the start of a word)
    --   maybe   the one word of "must" that is left out when no course
    --           has it, '% co%' (nothing when there is no such word)
    --   sure    "must" without that word: what every course listed has
    --   loose   the words of "sure", all as '%az%': for a first, quick
    --           pass over the whole course list (step 2)
    --   whole   the words of "must" as words of their own: '% torrey %'
    --           (for a word of one or two letters just '%', which
    --           everything matches: rule 4 doesn't look at those)
    --   little  the little words that may be missing
    --   first   ' torrey%': a name that starts with the first word typed
    --   phrase  ' torrey pines south%': a name that starts with everything
    --           typed
    --   piece   '% torrey pines south%': everything typed, in one piece
    --           (nothing when only one word was typed)
    --   lim     how many results: 20 unless asked, 1 to 25
    SELECT (array_agg(w.found ORDER BY w.n) FILTER (WHERE w.needed))
             [1:(public.dogleg_hcp_limits() ->> 'search_words')::int] AS must,
           min(w.found) FILTER (WHERE w.maybe) AS maybe,
           (array_agg(w.found ORDER BY w.n) FILTER (WHERE w.needed AND NOT w.maybe))
             [1:(public.dogleg_hcp_limits() ->> 'search_words')::int] AS sure,
           (array_agg('%' || w.word || '%' ORDER BY w.n) FILTER (WHERE w.needed AND NOT w.maybe))
             [1:(public.dogleg_hcp_limits() ->> 'search_words')::int] AS loose,
           coalesce((array_agg(w.whole ORDER BY w.n) FILTER (WHERE w.needed))
                      [1:(public.dogleg_hcp_limits() ->> 'search_words')::int], '{}') AS whole,
           coalesce(array_agg(w.found) FILTER (WHERE NOT w.needed), '{}') AS little,
           ' ' || min(w.word) FILTER (WHERE w.n = 1) || '%' AS first,
           ' ' || min(w.all_typed) || '%' AS phrase,
           CASE WHEN min(w.all_typed) LIKE '% %' THEN '% ' || min(w.all_typed) || '%' END AS piece,
           least(greatest(coalesce(p_limit, 20), 1), (public.dogleg_hcp_limits() ->> 'search_max')::int) AS lim
    FROM (
      -- needed: a little word is only needed when nothing else was typed.
      -- maybe: a "start" word typed after other words that have to be
      -- found (2 to 8 such words in all, so it is one of the 8 of "must")
      SELECT word, n, all_typed,
             kind <> 'little' OR NOT bool_or(kind <> 'little') OVER () AS needed,
             kind = 'start' AND count(*) FILTER (WHERE kind <> 'little') OVER ()
                                BETWEEN 2 AND (public.dogleg_hcp_limits() ->> 'search_words')::int AS maybe,
             CASE WHEN length(word) > 2 THEN '%' ELSE '% ' END || word || '%' AS found,
             CASE WHEN length(word) > 2 THEN '% ' || word || ' %' ELSE '%' END AS whole
      FROM words
    ) w
  ),
  states (code, name) AS (
    VALUES ('AL', 'Alabama'), ('AK', 'Alaska'), ('AZ', 'Arizona'), ('AR', 'Arkansas'), ('CA', 'California'),
           ('CO', 'Colorado'), ('CT', 'Connecticut'), ('DE', 'Delaware'), ('DC', 'District of Columbia'),
           ('FL', 'Florida'), ('GA', 'Georgia'), ('HI', 'Hawaii'), ('ID', 'Idaho'), ('IL', 'Illinois'),
           ('IN', 'Indiana'), ('IA', 'Iowa'), ('KS', 'Kansas'), ('KY', 'Kentucky'), ('LA', 'Louisiana'),
           ('ME', 'Maine'), ('MD', 'Maryland'), ('MA', 'Massachusetts'), ('MI', 'Michigan'), ('MN', 'Minnesota'),
           ('MS', 'Mississippi'), ('MO', 'Missouri'), ('MT', 'Montana'), ('NE', 'Nebraska'), ('NV', 'Nevada'),
           ('NH', 'New Hampshire'), ('NJ', 'New Jersey'), ('NM', 'New Mexico'), ('NY', 'New York'),
           ('NC', 'North Carolina'), ('ND', 'North Dakota'), ('OH', 'Ohio'), ('OK', 'Oklahoma'), ('OR', 'Oregon'),
           ('PA', 'Pennsylvania'), ('PR', 'Puerto Rico'), ('RI', 'Rhode Island'), ('SC', 'South Carolina'),
           ('SD', 'South Dakota'), ('TN', 'Tennessee'), ('TX', 'Texas'), ('UT', 'Utah'), ('VT', 'Vermont'),
           ('VA', 'Virginia'), ('WA', 'Washington'), ('WV', 'West Virginia'), ('WI', 'Wisconsin'), ('WY', 'Wyoming'),
           ('AB', 'Alberta'), ('BC', 'British Columbia'), ('MB', 'Manitoba'), ('NB', 'New Brunswick'),
           ('NL', 'Newfoundland and Labrador'), ('NS', 'Nova Scotia'), ('NT', 'Northwest Territories'),
           ('NU', 'Nunavut'), ('ON', 'Ontario'), ('PE', 'Prince Edward Island'), ('QC', 'Quebec'),
           ('SK', 'Saskatchewan'), ('YT', 'Yukon')
  ),
  -- a club's row holds 'AZ' or, now and then, 'Arizona' (in any capitals):
  -- either one leads to the code 'az' and to 'AZ Arizona', so both ways of
  -- typing the state are found
  state_names AS (
    SELECT code AS stored_as, lower(code) AS code, code || ' ' || name AS code_and_name FROM states
    UNION ALL
    SELECT upper(name), lower(code), code || ' ' || name FROM states
  ),
  texts AS (
    -- 1. Every course, with its names in one text:
    --      ' torrey pines golf course | south | san diego | ca ca california '
    --    club name | course name | city | state as stored, its code and
    --    name. In lower case, without the apostrophes ' ’ ‘ `, with &
    --    written out as "and", and a space at each end.
    --    (Lower case: a name in plain letters, as nearly all are, takes
    --    the quick way, COLLATE "C", which knows A to Z only. A name with
    --    an accent or a curly apostrophe, "Île de Montréal" or "Dye’s
    --    Valley", is lower-cased the way the typed text is, capital Î
    --    included, and loses its ’ and ‘ there. Such a name is told
    --    apart by its size: those letters take more room than plain
    --    ones, so octet_length, the room, is more than length, the
    --    number of letters.
    --    OFFSET 0 changes nothing in the answer: it makes Postgres work
    --    a text out once per course, not once for every time it is used.)
    SELECT n.course_id, n.course_name, n.club_name, n.city, n.state, n.num_holes, n.total_par, n.code,
           replace(replace(replace(
             ' ' || CASE WHEN octet_length(n.names) = length(n.names) THEN lower(n.names COLLATE "C")
                         ELSE translate(lower(n.names), '’‘', '') END || ' ',
             '''', ''), '`', ''), '&', ' and ') AS low
    FROM (
      SELECT c.course_id, c.course_name, cl.club_name, cl.city, cl.state, c.num_holes, c.total_par, s.code,
             concat_ws(' ', cl.club_name, '|', nullif(c.course_name::text, 'Unknown Course'), '|',
                       cl.city, '|', cl.state, s.code_and_name) AS names
      FROM public.courses c
      JOIN public.clubs cl ON cl.club_id = c.club_id
      LEFT JOIN state_names s ON s.stored_as = upper(cl.state::text COLLATE "C")
      WHERE (SELECT must FROM typed) IS NOT NULL       -- nothing to look for: the course list is not read
      OFFSET 0
    ) n
    OFFSET 0
  ),
  hits AS (
    -- 2. The courses that have every word of "sure". First a quick pass
    --    over all of them: the words anywhere in the text ("loose"). Only
    --    the courses that pass get the text that is searched for good,
    --    txt: the signs # - . / ( ) , turned into spaces, so that every
    --    word has a space in front of it. That text is then cut into its
    --    four parts: club, course, town (the city) and region (the
    --    state). The club's name gets single spaces only, so "St. Andrews"
    --    reads ' st andrews '. OFFSET 0: as in step 1.
    SELECT x.*,
           replace(replace(split_part(x.txt, '|', 1), '  ', ' '), '  ', ' ') AS club,
           split_part(x.txt, '|', 2) AS course,
           split_part(x.txt, '|', 3) AS town,
           split_part(x.txt, '|', 4) AS region
    FROM (
      SELECT r.*,
             replace(replace(replace(replace(replace(replace(replace(r.low,
               '#', ' '), '-', ' '), '.', ' '), '/', ' '), '(', ' '), ')', ' '), ',', ' ') AS txt
      FROM texts r
      WHERE r.low LIKE ALL ((SELECT loose FROM typed)::text[])
      OFFSET 0
    ) x
    WHERE x.txt LIKE ALL ((SELECT sure FROM typed)::text[])
    OFFSET 0
  ),
  found AS (
    -- 3. Their place in the list: one value per rule of "The order" above,
    --    the smaller value first (false comes before true, hence the NOTs).
    --    A to Z is by the cleaned-up text, letter by letter (COLLATE "C"),
    --    so capitals and signs never change the order.
    SELECT h.*,
           coalesce(h.txt LIKE t.maybe, true) AS has_maybe,
           ROW(
             -- before the rules: a course without the "maybe" word goes
             -- last (and is left out below when another course has it)
             NOT coalesce(h.txt LIKE t.maybe, true),
             -- rule 1: the typed text in one piece, in the club's name,
             -- the course's or the city's (those two get their single
             -- spaces here)
             CASE WHEN t.piece IS NULL THEN false
                  ELSE NOT (h.club LIKE t.piece
                            OR replace(replace(h.course, '  ', ' '), '  ', ' ') LIKE t.piece
                            OR replace(replace(h.town, '  ', ' '), '  ', ' ') LIKE t.piece) END,
             -- rule 2: where the words are
             CASE WHEN h.club || h.course LIKE ALL (t.must) THEN 0
                  WHEN h.club || h.course || h.code LIKE ALL (t.must) THEN 1
                  WHEN h.club || h.course || h.town || coalesce(h.code, '') LIKE ALL (t.must) THEN 2
                  ELSE 3 END,
             -- rule 3: 'az' was typed and the club is in Arizona (the
             -- same value for all courses with every word in their name)
             NOT coalesce('% ' || h.code || '%' = ANY (t.must), false) OR h.club || h.course LIKE ALL (t.must),
             -- rule 4: whole words
             NOT h.txt LIKE ALL (t.whole),
             -- rule 5: the start of the club's name
             CASE WHEN h.club LIKE t.phrase THEN 0 WHEN h.club LIKE t.first THEN 1 ELSE 2 END,
             -- rule 6: the little words
             NOT h.txt LIKE ALL (t.little),
             -- rule 7: A to Z by club; same name: a typed city or state
             -- first, then A to Z by city
             h.club COLLATE "C", NOT h.town || h.region LIKE ANY (t.must), (h.town || h.region) COLLATE "C",
             -- rule 8: inside a club, a course that has a typed word first.
             -- Number order: by the name without its digits ('[0-9]' with
             -- 'g' reads "every digit"), then the shorter name first
             -- (' 2 ' before ' 10 '), then the name
             NOT h.course LIKE ANY (t.must),
             regexp_replace(h.course, '[0-9]', '', 'g') COLLATE "C", length(h.course), h.course COLLATE "C",
             -- still level: by id
             h.course_id::text COLLATE "C"
           ) AS place
    FROM hits h
    CROSS JOIN typed t
    ORDER BY place
    LIMIT (SELECT lim FROM typed)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'course_id', f.course_id::text, 'course_name', f.course_name::text, 'club_name', f.club_name::text,
           'city', f.city::text, 'state', f.state::text,
           'num_holes', public.dogleg_to_num(f.num_holes::text)::int,
           'total_par', public.dogleg_to_num(f.total_par::text)::int)
         ORDER BY f.place), '[]'::jsonb)
  FROM found f
  -- the "maybe" word: when one course listed has it, only those that do
  WHERE f.has_maybe OR NOT (SELECT bool_or(g.has_maybe) FROM found g)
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
