-- ============================================================================
-- test_growth_82_year_wrap_perf.sql — get_year_wrap stays fast for a golfer
-- with hundreds of rounds (database/year_wrap.sql)
-- ============================================================================
-- One golfer with 400 rounds in the recap year (two a day on 200 days, all
-- rated; 200 hole by hole with pars and a tee with hole lengths, 200
-- totals) at 20 courses, plus 20 rated rounds the year before (so every
-- day of the year has a handicap index). The call must take under 1.5 s
-- (best of 3); measured on the harness in December 2026: 0.2-0.35 s for
-- the first call, less after (about a third of it is get_year_recap).
-- The lists stay capped: 150 rounds (the newest, oldest first), 60
-- handicap points (always the first and the last day, and each month's
-- last rated day, also for a golfer with rated days in all 12 months), and
-- the payload stays small.
-- Run with VERBOSE=1 to see the timings.
-- ============================================================================

SELECT extract(year FROM current_date)::int AS cy \gset
SELECT :cy - 1 AS ry, :cy - 2 AS py \gset

SELECT tests.create_user('perf@wrapperf.test') AS perf \gset
SELECT tests.create_course('wp-' || i) FROM generate_series(1, 20) AS i;
UPDATE public.tees
SET hole_lengths = ARRAY[412,388,176,540,401,377,165,529,415,402,391,188,551,377,420,171,566,433]
WHERE tee_id LIKE 'wp-%-white';
UPDATE public.clubs SET latitude = 33.0 + (substr(club_id, 9)::int) / 10.0, longitude = -112.0
WHERE club_id LIKE 'club-wp-%';

SET session_replication_role = replica;

-- The year before: 20 rated rounds
INSERT INTO public.rounds (user_id, short_code, played_at, course_id, total_score, holes_played,
                           differential, created_at)
SELECT :'perf', 'PP' || i, make_date(:py, 3, 1) + i * 7, 'wp-1', 90, 18, 18.0 + (i % 5),
       make_date(:py, 3, 1) + i * 7 + time '18:00'
FROM generate_series(1, 20) AS i;

-- The recap year: 400 rounds, two a day on 200 days (1 January to 19 July)
INSERT INTO public.rounds (user_id, short_code, played_at, course_id, course_name, club_name, tee_id,
                           total_score, holes_played, differential, dogleg_score, strokes_vs_usual,
                           achievements, scores_by_hole, course_pars, created_at)
SELECT :'perf', 'PF' || i, make_date(:ry, 1, 1) + i / 2,
       'wp-' || (1 + i % 20), 'Test Course wp-' || (1 + i % 20), 'Test Club wp-' || (1 + i % 20),
       CASE WHEN i % 2 = 0 THEN 'wp-' || (1 + i % 20) || '-white' END,
       CASE WHEN i % 2 = 0 THEN 85 ELSE 88 + i % 7 END, 18, 12.0 + (i % 9), 6.0 + (i % 3), 0.5,
       pr.achievements, pr.scores_by_hole, pr.course_pars,
       make_date(:ry, 1, 1) + i / 2 + time '18:00' + make_interval(mins => i % 2)
FROM generate_series(0, 399) AS i
CROSS JOIN LATERAL jsonb_populate_record(NULL::public.rounds, jsonb_build_object(
  'achievements', CASE WHEN i % 50 = 0 THEN '[{"type": "course_pr", "label": "⛳ Course PR"}]'::jsonb ELSE '[]'::jsonb END,
  -- par 72 card, 85: a birdie, a double and bogeys
  'scores_by_hole', CASE WHEN i % 2 = 0 THEN '[3,5,4,6,5,5,4,6,5, 5,5,4,6,5,5,4,6,4]'::jsonb END,
  'course_pars', '[4,4,3,5,4,4,3,5,4, 4,4,3,5,4,4,3,5,4]'::jsonb)) AS pr;

RESET session_replication_role;

SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE user_id = :'perf' AND played_at >= make_date(:ry, 1, 1)),
                       400, '(setup) 400 rounds in the recap year');

CREATE TEMP TABLE timings (run int, ms numeric);

-- One call as the browser makes it, timed (the notice names the golfer's
-- real number of rounds in the year: 400, or 183 for the all-year golfer)
CREATE FUNCTION pg_temp.timed_wrap(p_run int, p_user uuid, p_year int) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  t0 timestamptz;
  ms numeric;
  v jsonb;
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.rounds
  WHERE user_id = p_user AND played_at >= make_date(p_year, 1, 1) AND played_at < make_date(p_year + 1, 1, 1);
  PERFORM tests.login_as(p_user);
  SET LOCAL ROLE authenticated;
  t0 := clock_timestamp();
  v := public.get_year_wrap(p_year, 'America/Phoenix');
  ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
  RESET ROLE;
  PERFORM tests.logout();
  INSERT INTO timings VALUES (p_run, ms);
  RAISE NOTICE 'get_year_wrap, % rounds: run % took % ms', n, p_run, ms;
  RETURN v;
END;
$$;

SELECT pg_temp.timed_wrap(1, :'perf', :ry) AS w \gset
SELECT pg_temp.timed_wrap(2, :'perf', :ry) IS NOT NULL;
SELECT pg_temp.timed_wrap(3, :'perf', :ry) IS NOT NULL;

SELECT tests.assert_true((SELECT min(ms) FROM timings) < 1500,
  'get_year_wrap with 400 rounds takes under 1.5 s (best of 3): ' || (SELECT min(ms) FROM timings) || ' ms');

-- The handicap series out of 200 rated days (1 January to 19 July): 49
-- evenly spread, the first and the last included, and each month's last
-- rated day (final pass round 3: the shared film draws one point per month,
-- the index after its last rated day); never more than 60
SELECT tests.assert_true(jsonb_array_length(:'w'::jsonb -> 'wrap' -> 'handicap_series') BETWEEN 49 AND 60,
  'at most 60 handicap points: ' || jsonb_array_length(:'w'::jsonb -> 'wrap' -> 'handicap_series'));
-- (exactly: the 49 spread days, rated day 1 + round(j * 199 / 48), and the
-- months' last days that aren't among them)
SELECT tests.assert_eq(jsonb_array_length(:'w'::jsonb -> 'wrap' -> 'handicap_series')::bigint,
  (SELECT count(*) FROM generate_series(0, 199) AS k
   WHERE k IN (SELECT round(j * 199 / 48::numeric) FROM generate_series(0, 48) AS j)
      OR make_date(:ry, 1, 1) + k IN (SELECT max(make_date(:ry, 1, 1) + i) FROM generate_series(0, 199) AS i
                                       GROUP BY extract(month FROM make_date(:ry, 1, 1) + i))),
  '...exactly the spread days and the months'' last days');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' -> 'handicap_series' -> 0 ->> 'on')::date, make_date(:ry, 1, 1),
  '...the first rated day');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' -> 'handicap_series' -> -1 ->> 'on')::date, make_date(:ry, 1, 1) + 199,
  '...and the last');
SELECT tests.assert_eq(
  (SELECT array_agg(m.last_day ORDER BY m.last_day)
   FROM (SELECT max(d) AS last_day FROM generate_series(make_date(:ry, 1, 1), make_date(:ry, 1, 1) + 199, interval '1 day') AS d
         GROUP BY extract(month FROM d)) m
   WHERE m.last_day::date NOT IN (SELECT (e ->> 'on')::date FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'handicap_series') AS e)),
  NULL::timestamp[], '...and every month''s last rated day');
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'handicap_series') WITH ORDINALITY AS x(e, o)
   WHERE o > 1 AND (e ->> 'on')::date <= ((:'w'::jsonb -> 'wrap' -> 'handicap_series' -> (o::int - 2)) ->> 'on')::date),
  0, '...in date order, no day twice');
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'handicap_series') AS e
   WHERE (e ->> 'index')::numeric IS DISTINCT FROM
         public.dogleg_index_as_of(:'perf', ((e ->> 'on')::date + 1)::timestamptz, '-infinity'::timestamptz,
                                   '00000000-0000-0000-0000-000000000000')),
  0, '...each the stats engine''s index after that day');

-- A whole year of rated days (every other day, all 12 months, 183 days):
-- still at most 60 points, with each month's last rated day
SELECT tests.create_user('allyear@wrapperf.test') AS allyear \gset
SET session_replication_role = replica;
INSERT INTO public.rounds (user_id, short_code, played_at, course_id, total_score, holes_played, differential, created_at)
SELECT :'allyear', 'PY' || i, make_date(:ry, 1, 1) + i * 2, 'wp-' || (1 + i % 20), 88, 18, 14.0 + (i % 7),
       make_date(:ry, 1, 1) + i * 2 + time '18:00'
FROM generate_series(0, 182) AS i;
RESET session_replication_role;
SELECT pg_temp.timed_wrap(4, :'allyear', :ry) AS yw \gset
SELECT tests.assert_true(jsonb_array_length(:'yw'::jsonb -> 'wrap' -> 'handicap_series') BETWEEN 49 AND 60,
  'a whole year: at most 60 handicap points: ' || jsonb_array_length(:'yw'::jsonb -> 'wrap' -> 'handicap_series'));
SELECT tests.assert_eq(jsonb_array_length(:'yw'::jsonb -> 'wrap' -> 'handicap_series')::bigint,
  (SELECT count(*) FROM generate_series(0, 182) AS k
   WHERE (k IN (SELECT round(j * 182 / 48::numeric) FROM generate_series(0, 48) AS j)
          OR make_date(:ry, 1, 1) + k * 2 IN (SELECT max(make_date(:ry, 1, 1) + i * 2) FROM generate_series(0, 182) AS i
                                               GROUP BY extract(month FROM make_date(:ry, 1, 1) + i * 2)))
     -- (no index before the third rated round)
     AND k >= 2),
  '...exactly the spread days and the months'' last days that have an index');
SELECT tests.assert_eq(
  (SELECT array_agg(DISTINCT extract(month FROM (e ->> 'on')::date)::int)
   FROM jsonb_array_elements(:'yw'::jsonb -> 'wrap' -> 'handicap_series') AS e),
  (SELECT array_agg(m) FROM generate_series(1, 12) AS m), '...every month in it');
SELECT tests.assert_eq(
  (SELECT count(*) FROM (SELECT max(make_date(:ry, 1, 1) + i * 2) AS last_day FROM generate_series(0, 182) AS i
                         GROUP BY extract(month FROM make_date(:ry, 1, 1) + i * 2)) m
   WHERE m.last_day NOT IN (SELECT (e ->> 'on')::date FROM jsonb_array_elements(:'yw'::jsonb -> 'wrap' -> 'handicap_series') AS e)),
  0::bigint, '...with each month''s last rated day');
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(:'yw'::jsonb -> 'wrap' -> 'handicap_series') AS e
   WHERE (e ->> 'index')::numeric IS DISTINCT FROM
         public.dogleg_index_as_of(:'allyear', ((e ->> 'on')::date + 1)::timestamptz, '-infinity'::timestamptz,
                                   '00000000-0000-0000-0000-000000000000')),
  0::bigint, '...each the stats engine''s index after that day');

-- The rounds: the newest 150, oldest first
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' ->> 'rounds_total')::int, 400, 'rounds_total 400');
SELECT tests.assert_true((:'w'::jsonb -> 'wrap' ->> 'truncated')::boolean, 'truncated');
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'code' ORDER BY o) FROM jsonb_array_elements(:'w'::jsonb -> 'wrap' -> 'rounds') WITH ORDINALITY AS x(e, o)),
  (SELECT array_agg('PF' || i ORDER BY i) FROM generate_series(250, 399) AS i),
  'the newest 150 rounds, oldest first');
SELECT tests.assert_eq(jsonb_array_length(:'w'::jsonb -> 'wrap' -> 'courses'), 20, 'twenty courses');
SELECT tests.assert_eq(jsonb_array_length(:'w'::jsonb -> 'wrap' -> 'clubs'), 20, 'twenty clubs');
SELECT tests.assert_eq((:'w'::jsonb -> 'wrap' -> 'clubs' -> 0 ->> 'rounds')::int, 20, '...20 rounds at each');
SELECT tests.assert_true(length(:'w'::jsonb::text) < 150000,
  'the whole answer stays small: ' || length(:'w'::jsonb::text) || ' characters');
