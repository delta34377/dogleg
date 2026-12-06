-- ============================================================================
-- test_handicap_20_bounds.sql — the /handicap page's functions are safe to
-- open to everyone (handicap_page.sql)
-- ============================================================================
-- * Bounded input: at most 20 rounds and 8,000 characters, real tee ids,
--   whole-number scores 9-200, real dates from the last 12 months (a day
--   ahead allowed), 9 or 18 holes; garbage of any shape gets a plain
--   { ok: false } answer, never an error.
-- * Signed-out visitors (anon) and golfers may call only the three public
--   functions; the dogleg_hcp_* helpers are internal. The public ones pin
--   their search_path and are STABLE (Postgres refuses any write in them).
-- * Nothing is written: no table changes in a transaction that calls them.
-- * Course search: by club, course, city or state (what the words find and
--   in which order is in test_handicap_30_search.sql), 2-60 characters, %
--   and _ taken literally, at most 25 results, public course fields only.
--   Tees: one course's tees with the ratings the handicap uses, at most 30.
-- * Cheap at production size: tees are indexed by course (handicap_page.sql
--   adds tees_course_id_idx once, never a second copy), so an estimate on
--   tees without ratings and a tee list read only their own course's tees,
--   even with 100,000 tees in the table.
-- ============================================================================

SELECT tests.create_course('hb-a') AS course_a \gset
SELECT tests.create_course('hb-n', 9) AS course_n \gset
UPDATE public.clubs SET club_name = 'Torrey Pines Golf Course', city = 'La Jolla', state = 'CA'
WHERE club_id = 'club-hb-a';
UPDATE public.courses SET course_name = 'South' WHERE course_id = 'hb-a';
INSERT INTO public.tees (tee_id, course_id, tee_name, tee_color, slope, course_rating)
VALUES ('hb-a-black', 'hb-a', 'Black', 'Black', 144, 78.1),
       ('hb-a-junk', 'hb-a', 'Junk', 'Red', NULL, NULL);
-- a golfer with a round, to show none of it ever comes back
SELECT tests.create_user('secret@hb.test') AS secret \gset
SELECT tests.login_as(:'secret');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'secret', 'course_id', 'hb-a', 'tee_id', 'hb-a-white', 'course_name', 'South',
  'club_name', 'Torrey Pines Golf Course', 'played_at', to_char(current_date, 'YYYY-MM-DD'),
  'total_score', 77, 'holes_declared', 18)) IS NOT NULL;
RESET ROLE;
SELECT tests.logout();

CREATE FUNCTION pg_temp.rnd(p_tee text, p_days_ago int, p_score int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('tee_id', p_tee, 'date', to_char(current_date - p_days_ago, 'YYYY-MM-DD'),
                            'score', p_score)
$$;
-- "ok" or "error/reason/round"
CREATE FUNCTION pg_temp.verdict(p jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT CASE WHEN (e ->> 'ok')::boolean THEN 'ok'
              ELSE concat_ws('/', e ->> 'error', e ->> 'reason', e ->> 'round') END
  FROM (SELECT public.get_handicap_estimate(p) AS e) x
$$;


-- ----------------------------------------------------------------------------
-- 1. Bounded, checked input
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(pg_temp.verdict(NULL), 'bad_input', 'nothing sent');
SELECT tests.assert_eq(pg_temp.verdict('{"tee_id": "hb-a-white"}'), 'bad_input', 'not a list');
SELECT tests.assert_eq(pg_temp.verdict('"hello"'), 'bad_input', 'a string');
SELECT tests.assert_eq(pg_temp.verdict('[]'), 'no_rounds', 'an empty list');
SELECT tests.assert_eq(pg_temp.verdict((SELECT jsonb_agg(pg_temp.rnd('hb-a-white', 10 + i, 85)) FROM generate_series(1, 20) i)),
  'ok', '20 rounds: fine');
SELECT tests.assert_eq(pg_temp.verdict((SELECT jsonb_agg(pg_temp.rnd('hb-a-white', 10 + i, 85)) FROM generate_series(1, 21) i)),
  'too_many_rounds', '21 rounds: too many');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || jsonb_build_object('note', repeat('x', 8000)))),
  'too_big', 'more than 8,000 characters: refused before anything is read');
SELECT tests.assert_eq(pg_temp.verdict('[1]'), 'bad_round/shape/0', 'a number instead of a round');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85), '[]'::jsonb)),
  'bad_round/shape/1', '...says which round (from 0)');

-- tees
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) - 'tee_id')), 'bad_round/tee/0', 'no tee');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('no-such-tee', 10, 85))), 'bad_round/tee/0', 'a tee that doesn''t exist');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd(repeat('a', 65), 10, 85))), 'bad_round/tee/0', 'a 65-character tee id');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"tee_id": {"a": 1}}')),
  'bad_round/tee/0', 'a tee id that isn''t text');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white'' OR 1=1 --', 10, 85))),
  'bad_round/tee/0', 'SQL in a tee id is just a wrong tee id');

-- dates
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"date": "2026-02-30"}')),
  'bad_round/date/0', 'February 30th');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"date": "yesterday"}')),
  'bad_round/date/0', 'words');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"date": 20261101}')),
  'bad_round/date/0', 'a number');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', -2, 85))), 'bad_round/date/0', 'two days ahead');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', -1, 85))), 'ok', 'one day ahead (time zones)');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 371, 85))), 'bad_round/date/0', 'over 12 months ago');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 365, 85))), 'ok', 'a year ago');

-- scores
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 8))), 'bad_round/score/0', 'score 8');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 201))), 'bad_round/score/0', 'score 201');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"score": 85.5}')),
  'bad_round/score/0', 'a fraction');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"score": -85}')),
  'bad_round/score/0', 'negative');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"score": true}')),
  'bad_round/score/0', 'true');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"score": "1e2"}')),
  'bad_round/score/0', '"1e2"');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"score": "85"}')),
  'ok', '"85" as text is fine');

-- holes
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85) || '{"holes": 10}')),
  'bad_round/holes/0', '10 holes');
SELECT tests.assert_eq(pg_temp.verdict(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 42) || '{"holes": 9}')),
  'ok', '9 holes on an 18-hole course');
SELECT tests.assert_eq(
  (public.get_handicap_estimate(jsonb_build_array(pg_temp.rnd('hb-n-white', 10, 42))) -> 'rounds' -> 0 ->> 'holes')::int,
  9, 'a nine-hole course is 9 holes unless told otherwise');

-- the first problem stops it: no estimate from half a list
SELECT tests.assert_eq(
  public.get_handicap_estimate(jsonb_build_array(pg_temp.rnd('hb-a-white', 10, 85), pg_temp.rnd('hb-a-white', 12, 88),
                                                 pg_temp.rnd('hb-a-white', 14, 900))),
  '{"ok": false, "error": "bad_round", "round": 2, "reason": "score"}'::jsonb, 'one bad round: no estimate');


-- ----------------------------------------------------------------------------
-- 2. Who may call what
-- ----------------------------------------------------------------------------
SELECT tests.assert_true(
  has_function_privilege('anon', 'public.get_handicap_estimate(jsonb)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.search_courses_public(text, integer)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.get_course_tees_public(text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_handicap_estimate(jsonb)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.search_courses_public(text, integer)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_course_tees_public(text)', 'EXECUTE'),
  'signed-out visitors and golfers may call the three public functions');
SELECT tests.assert_eq(
  (SELECT array_agg(p.oid::regprocedure::text ORDER BY 1) FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'dogleg\_hcp\_%'
     AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  NULL::text[], 'none of the dogleg_hcp_* helpers is callable from the app');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'dogleg\_hcp\_%'),
  7::bigint, '(seven helpers)');
SELECT tests.assert_eq(
  (SELECT array_agg(p.proname || ' ' || p.prosecdef || ' ' || p.provolatile::text || ' ' || array_to_string(p.proconfig, ',') ORDER BY p.proname)
   FROM pg_proc p WHERE p.oid IN ('public.get_handicap_estimate(jsonb)'::regprocedure,
                                  'public.search_courses_public(text, integer)'::regprocedure,
                                  'public.get_course_tees_public(text)'::regprocedure)),
  ARRAY['get_course_tees_public true s search_path=public', 'get_handicap_estimate true s search_path=public',
        'search_courses_public true s search_path=public'],
  'the public ones: SECURITY DEFINER, STABLE (no writes possible), search_path pinned');

-- as a signed-out visitor, through the API
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(
  (public.get_handicap_estimate(jsonb_build_array(pg_temp.rnd('hb-a-white', 30, 88), pg_temp.rnd('hb-a-white', 20, 92),
                                                  pg_temp.rnd('hb-a-white', 10, 95))) ->> 'index')::numeric,
  12.3, 'a signed-out visitor gets an estimate');
SELECT tests.expect_error($q$SELECT public.dogleg_hcp_estimate('[]'::jsonb)$q$, '42501');
SELECT tests.expect_error($q$SELECT public.dogleg_hcp_course_search('torrey', 5)$q$, '42501');
SELECT tests.expect_error($q$SELECT public.dogleg_hcp_index(ARRAY[1.0], ARRAY[NULL::numeric], 1)$q$, '42501');
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('torrey')), 1, 'a visitor can search courses');
SELECT tests.assert_not_null(public.get_course_tees_public('hb-a'), '...and list a course''s tees');
RESET ROLE;
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 3. Nothing is written
-- ----------------------------------------------------------------------------
-- (the counters can still hold this session's earlier, unreported work,
-- so the test compares them before and after)
BEGIN;
SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) AS changes_before FROM pg_stat_xact_user_tables \gset
SELECT public.get_handicap_estimate((SELECT jsonb_agg(pg_temp.rnd(t, 10 + i, 80 + i))
                                     FROM generate_series(1, 20) i,
                                          LATERAL (SELECT (ARRAY['hb-a-white', 'hb-a-black', 'hb-n-white'])[1 + i % 3] AS t) x)) IS NOT NULL;
SELECT jsonb_array_length(public.search_courses_public('test club', 25)) >= 0;
SELECT public.get_course_tees_public('hb-a') IS NOT NULL;
SELECT tests.assert_eq(
  (SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) FROM pg_stat_xact_user_tables), :'changes_before'::numeric,
  'no row anywhere was inserted, changed or deleted');
COMMIT;


-- ----------------------------------------------------------------------------
-- 4. Course search
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.search_courses_public('TORREY'),
  '[{"city": "La Jolla", "state": "CA", "club_name": "Torrey Pines Golf Course", "course_id": "hb-a",
     "num_holes": 18, "total_par": 72, "course_name": "South"}]'::jsonb,
  'by club name, any case: public course fields only');
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('la jolla')), 1, 'by city');
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('south')), 1, 'by course name');
SELECT tests.assert_eq(public.search_courses_public('  torrey   pines  ') -> 0 ->> 'course_id', 'hb-a', 'spaces squeezed');
SELECT tests.assert_eq(public.search_courses_public('t'), '[]'::jsonb, 'one letter: nothing');
SELECT tests.assert_eq(public.search_courses_public(repeat('a', 61)), '[]'::jsonb, '61 letters: nothing');
SELECT tests.assert_eq(public.search_courses_public(NULL), '[]'::jsonb, 'nothing typed');
SELECT tests.assert_eq(public.search_courses_public('%%'), '[]'::jsonb, '% is taken literally (not "everything")');
SELECT tests.assert_eq(public.search_courses_public('__'), '[]'::jsonb, '_ too');
SELECT tests.create_course('hb-many-' || i) FROM generate_series(1, 30) i;
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('testville')), 20, '20 results by default');
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('testville', 500)), 25, 'never more than 25');
SELECT tests.assert_eq(jsonb_array_length(public.search_courses_public('testville', 0)), 1, 'at least 1');
SELECT tests.assert_false(public.search_courses_public('torrey')::text ~ ('secret|77|' || :'secret'),
  'no golfer, round or score is ever in a search result');


-- ----------------------------------------------------------------------------
-- 5. One course's tees
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.get_course_tees_public('hb-a'),
  '{"course": {"city": "La Jolla", "state": "CA", "club_name": "Torrey Pines Golf Course", "course_id": "hb-a",
               "num_holes": 18, "total_par": 72, "course_name": "South"},
    "tees": [{"par": 72, "holes": 18, "slope": 144, "rating": 78.1, "tee_id": "hb-a-black", "tee_name": "Black", "tee_color": "Black"},
             {"par": 72, "holes": 18, "slope": 130, "rating": 71.5, "tee_id": "hb-a-white", "tee_name": "White", "tee_color": "White"},
             {"par": 72, "holes": 18, "slope": null, "rating": null, "tee_id": "hb-a-junk", "tee_name": "Junk", "tee_color": "Red"}]}'::jsonb,
  'the course and its tees, hardest first, unrated last');
SELECT tests.assert_eq((public.get_course_tees_public('hb-n') -> 'tees' -> 0) - 'tee_color' - 'tee_name',
  '{"par": 36, "holes": 9, "slope": 128, "rating": 35.8, "tee_id": "hb-n-white"}'::jsonb,
  'a nine-hole course: the nine''s rating, 9 holes');
SELECT tests.assert_null(public.get_course_tees_public('no-such-course'), 'an unknown course: null');
SELECT tests.assert_null(public.get_course_tees_public(NULL), 'nothing sent: null');
SELECT tests.assert_null(public.get_course_tees_public(repeat('x', 65)), 'a 65-character id: null');
INSERT INTO public.tees (tee_id, course_id, tee_name, slope, course_rating)
SELECT 'hb-a-extra-' || i, 'hb-a', 'Extra ' || i, 120, 70 FROM generate_series(1, 40) i;
SELECT tests.assert_eq(jsonb_array_length(public.get_course_tees_public('hb-a') -> 'tees'), 30, 'at most 30 tees');


-- ----------------------------------------------------------------------------
-- 6. Cheap: twenty 20-round estimates well under a few seconds
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t0 timestamptz := clock_timestamp();
  i int;
BEGIN
  FOR i IN 1 .. 20 LOOP
    PERFORM public.get_handicap_estimate((SELECT jsonb_agg(jsonb_build_object(
              'tee_id', 'hb-a-white', 'date', to_char(current_date - (10 + g), 'YYYY-MM-DD'), 'score', 80 + g % 15))
              FROM generate_series(1, 20) g));
  END LOOP;
  PERFORM tests.assert_true(clock_timestamp() - t0 < interval '5 seconds',
    format('20 estimates of 20 rounds took %s', clock_timestamp() - t0));
END $$;


-- ----------------------------------------------------------------------------
-- 7. Tees are indexed by course: one index (the file ran twice), and with a
--    production-sized tees table an estimate on tees without ratings (the
--    engine falls back to the course's middle tee, by course) stays cheap
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_index i
   JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
   WHERE i.indrelid = 'public.tees'::regclass AND a.attname = 'course_id'),
  1::bigint, 'one index on tees by course (the file ran twice, it made one)');
INSERT INTO public.courses (course_id, course_name, num_holes, total_par)
SELECT 'bulk-' || i, 'Bulk ' || i, 18, 72 FROM generate_series(1, 2000) i;
INSERT INTO public.tees (tee_id, course_id, tee_name, slope, course_rating)
SELECT 'bulk-' || i || '-' || j, 'bulk-' || i, 'Tee ' || j, 110 + j, 68 + j % 6
FROM generate_series(1, 2000) i, generate_series(1, 50) j;
INSERT INTO public.tees (tee_id, course_id, tee_name) VALUES ('hb-a-unrated', 'hb-a', 'Unrated');
ANALYZE public.tees;
CREATE FUNCTION pg_temp.plan_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE plan json;
BEGIN
  EXECUTE 'EXPLAIN (FORMAT JSON) ' || p_sql INTO plan;
  RETURN plan::text;
END $$;
SELECT tests.assert_true(
  pg_temp.plan_of($q$SELECT * FROM public.tees t WHERE t.course_id = 'bulk-77'$q$) NOT LIKE '%"Seq Scan"%',
  'a course''s tees are found through the index, not by reading all 100,000');
DO $$
DECLARE
  t0 timestamptz := clock_timestamp();
  i int;
BEGIN
  FOR i IN 1 .. 5 LOOP
    PERFORM public.get_handicap_estimate((SELECT jsonb_agg(jsonb_build_object(
              'tee_id', 'hb-a-unrated', 'date', to_char(current_date - (10 + g), 'YYYY-MM-DD'), 'score', 80 + g % 15))
              FROM generate_series(1, 20) g));
    PERFORM public.get_course_tees_public('bulk-' || (100 * i));
  END LOOP;
  PERFORM tests.assert_true(clock_timestamp() - t0 < interval '3 seconds',
    format('5 estimates of 20 rounds on tees without ratings and 5 tee lists, with 100,000 tees, took %s',
           clock_timestamp() - t0));
END $$;
