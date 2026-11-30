-- ============================================================================
-- test_card_90_perf.sql — the Weekly Card stays fast on a busy database
-- ============================================================================
-- 300 golfers (30 of them new this month), 3,000 rounds, 10,000 comments,
-- 9,000 follows, partner links and invites, spread over the last 8 weeks.
-- Plus 300 golfers who joined in the last 4 weeks and typed in their
-- history to get a handicap index (20 rounds each): the Welcome hint must
-- not slow down as new golfers post.
-- Limits (docs/weekly_card.md):
--   * a golfer's first get_weekly_card, with 5 finished weeks to settle:
--     under 400 ms; the next one under 100 ms, also with winter rules'
--     30-day look-back;
--   * get_card_flair for a Feed page of 100 authors, 10 of whom need last
--     week settled: under 500 ms; the next call under 60 ms.
-- Each timed call is one statement run as the signed-in golfer, like a
-- browser request. Run with VERBOSE=1 to see the timings.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Seed (triggers off: the test sets every date and computed value)
-- ----------------------------------------------------------------------------
SELECT count(tests.create_user('g' || i || '@perf.test')) FROM generate_series(1, 300) i;
CREATE TEMP TABLE g AS
SELECT i, tests.user_id('g' || i || '@perf.test') AS id,
       -- g271-g300 joined in the last 20 days; everyone else 120 days ago
       CASE WHEN i > 270 THEN (i - 270) * 16 ELSE 120 * 24 END AS age_hours
FROM generate_series(1, 300) i;
UPDATE auth.users u SET created_at = now() - g.age_hours * interval '1 hour' FROM g WHERE u.id = g.id;
UPDATE public.profiles p SET created_at = now() - g.age_hours * interval '1 hour' FROM g WHERE p.id = g.id;

SET session_replication_role = replica;

-- 30 follows each
INSERT INTO public.follows (follower_id, following_id)
SELECT a.id, b.id
FROM g a
CROSS JOIN generate_series(1, 30) k
JOIN g b ON b.i = ((a.i + k * 7) % 300) + 1
WHERE b.id <> a.id
ON CONFLICT DO NOTHING;

-- 10 rounds each, posted over the last 8 weeks (new golfers: since they
-- joined), each played the day it was posted; some photos, a few private
CREATE TEMP TABLE r AS
SELECT row_number() OVER (ORDER BY g.i, k) AS n, g.i AS gi, g.id AS user_id, gen_random_uuid() AS id,
       now() - ((((g.i * 13 + k * 101) % least(g.age_hours, 56 * 24)) + 1) * interval '1 hour') AS created_at,
       k
FROM g CROSS JOIN generate_series(1, 10) k;
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, is_private, photo_url, created_at, short_code)
SELECT id, user_id, 'Course', 'Club', (created_at AT TIME ZONE 'UTC')::date, 80 + (n % 20)::int, 18, 12.5,
       n % 15 = 0, CASE WHEN n % 4 = 0 THEN 'https://x.test/' || n || '.jpg' END, created_at,
       'P' || lpad(n::text, 5, '0')
FROM r;

-- 10,000 comments: on rounds from up to 2.5 days after they were posted;
-- a fifth are "gg", a fifth @mention the round's golfer
INSERT INTO public.comments (user_id, round_id, content, created_at)
SELECT c.id, r.id,
       CASE s.x % 5 WHEN 0 THEN 'gg' WHEN 1 THEN '@g' || r.gi || ' great round' ELSE 'Nice round mate' END,
       least(now() - interval '1 minute', r.created_at + ((s.x % 60) + 1) * interval '1 hour')
FROM generate_series(1, 10000) s(x)
JOIN r ON r.n = (s.x * 7919) % 3000 + 1
JOIN g c ON c.i = (s.x * 37) % 300 + 1;

-- 600 partner links: each golfer's first two rounds with the next golfer's
INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id)
SELECT a.id, a.user_id, b.user_id, b.id
FROM r a JOIN r b ON b.gi = a.gi % 300 + 1 AND b.k = a.k
WHERE a.k <= 2 AND a.user_id <> b.user_id;

-- the 30 new golfers were invited by g1-g30
INSERT INTO public.referrals (invitee_id, inviter_id, created_at)
SELECT n.id, i.id, now() - n.age_hours * interval '1 hour' + interval '10 minutes'
FROM g n JOIN g i ON i.i = n.i - 270
WHERE n.i > 270;

RESET session_replication_role;
ANALYZE;

SELECT tests.assert_eq((SELECT count(*) FROM public.rounds), 3000, '(setup) 3,000 rounds');
SELECT tests.assert_eq((SELECT count(*) FROM public.comments), 10000, '(setup) 10,000 comments');

-- 300 more golfers who joined 1 to 28 days ago and typed in their history
-- since: 20 rounds each, nobody commenting yet. Only each one's first 3
-- rounds can be a Welcome hint, so the hint must not do work for the other
-- 17 (a sign-up push is exactly when this would slow every golfer's strip).
SELECT count(tests.create_user('h' || i || '@perf.test')) FROM generate_series(1, 300) i;
CREATE TEMP TABLE h AS
SELECT i, tests.user_id('h' || i || '@perf.test') AS id, (i % 28 + 1) * 24 AS age_hours
FROM generate_series(1, 300) i;
UPDATE auth.users u SET created_at = now() - h.age_hours * interval '1 hour' FROM h WHERE u.id = h.id;
UPDATE public.profiles p SET created_at = now() - h.age_hours * interval '1 hour' FROM h WHERE p.id = h.id;
SET session_replication_role = replica;
INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at, short_code)
SELECT h.id, 'Course', 'Club', (t.at AT TIME ZONE 'UTC')::date, 90, 18, 18.5, t.at,
       'H' || lpad((h.i * 100 + k)::text, 6, '0')
FROM h
CROSS JOIN generate_series(1, 20) k
CROSS JOIN LATERAL (SELECT now() - h.age_hours * interval '1 hour' * (21 - k) / 21 AS at) t;
RESET session_replication_role;
ANALYZE;
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds r JOIN h ON h.id = r.user_id), 6000,
  '(setup) 6,000 rounds by golfers who joined this month');

-- Five finished weeks to settle on a golfer's first read. Counted in the
-- golfers' own zone (Chicago): between midnight on Monday in New York and
-- in Chicago the two are a week apart, and counting in New York made this
-- test settle 4 weeks during that hour.
UPDATE public.app_settings
SET value = jsonb_set(value, '{backfill_from}',
                      to_jsonb((date_trunc('week', now() AT TIME ZONE 'America/Chicago')::date - 35)::text))
WHERE key = 'weekly_card';

-- 90 of the next Feed page's 100 authors already have last week stored
SELECT count(public.dogleg_card_settle(g.id, now(), true)) FROM g WHERE g.i BETWEEN 2 AND 91;


-- ----------------------------------------------------------------------------
-- Timings
-- ----------------------------------------------------------------------------
CREATE TEMP TABLE timings (what text, ms numeric);

CREATE FUNCTION pg_temp.timed(p_label text, p_user uuid, p_sql text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  t0 timestamptz;
  ms numeric;
  result jsonb;
BEGIN
  PERFORM tests.login_as(p_user);
  SET LOCAL ROLE authenticated;
  t0 := clock_timestamp();
  EXECUTE p_sql INTO result;
  ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
  RESET ROLE;
  PERFORM tests.logout();
  INSERT INTO timings VALUES (p_label, ms);
  RAISE NOTICE '% took % ms', p_label, ms;
  RETURN result;
END;
$$;

SELECT id AS g1 FROM g WHERE i = 1 \gset
SELECT array_agg(id ORDER BY i)::text AS page FROM g WHERE i BETWEEN 2 AND 101 \gset

SELECT pg_temp.timed('first get_weekly_card (5 weeks to settle)', :'g1',
                     'SELECT public.get_weekly_card(''America/Chicago'')') AS card \gset
SELECT pg_temp.timed('second get_weekly_card', :'g1', 'SELECT public.get_weekly_card(''America/Chicago'')');
SELECT pg_temp.timed('first get_card_flair (100 authors, 10 to settle)', :'g1',
                     format('SELECT public.get_card_flair(%L::uuid[])', :'page'));
SELECT pg_temp.timed('second get_card_flair', :'g1', format('SELECT public.get_card_flair(%L::uuid[])', :'page'));
SELECT pg_temp.timed('own get_card_book', :'g1', 'SELECT public.get_card_book()');

-- Winter rules' 30-day look-back whatever today's date: the same rules
-- with Welcome's and Gallery's look-back set to 30 days
DO $winter$
BEGIN
  EXECUTE format($f$CREATE OR REPLACE FUNCTION public.dogleg_card_rules() RETURNS jsonb
                    LANGUAGE sql IMMUTABLE SET search_path = public AS %L$f$,
                 format('SELECT %L::jsonb',
                        public.dogleg_card_rules() || '{"welcome_days": 30, "gallery_days": 30}'::jsonb));
END $winter$;
-- An old card of g1's (10 weeks back) welcomed the two new golfers the
-- hint would otherwise show first: each new golfer counts once, ever, so
-- the hint must skip them
CREATE TEMP TABLE top_new AS
SELECT DISTINCT ON (r.user_id) r.user_id, r.created_at, r.id
FROM public.rounds r
WHERE r.created_at > now() - interval '30 days' AND r.created_at <= now()
  AND r.user_id <> :'g1'
  AND public.dogleg_card_new_golfer_round(r)
  AND NOT EXISTS (SELECT 1 FROM public.comments o WHERE o.round_id = r.id AND o.user_id <> r.user_id)
ORDER BY r.user_id, r.created_at DESC, r.id;
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed,
                                 tier, welcomes, welcome_ids)
SELECT :'g1', date_trunc('week', now() AT TIME ZONE 'America/Chicago')::date - 70, 'America/Chicago', 2026, 1,
       false, '[]', 1, 0, false, NULL, 2,
       ARRAY(SELECT t.user_id FROM top_new t ORDER BY t.created_at DESC, t.id LIMIT 2);
SELECT array_agg(p.username ORDER BY p.username)::text AS skipped_names
FROM public.weekly_cards c
CROSS JOIN unnest(c.welcome_ids) w(id)
JOIN public.profiles p ON p.id = w.id
WHERE c.user_id = :'g1' AND c.welcomes = 2 AND c.holes = '[]' \gset
SELECT pg_temp.timed('get_weekly_card, 30-day look-back', :'g1',
                     'SELECT public.get_weekly_card(''America/Chicago'')') AS wcard \gset

-- The work really happened
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_cards
                        WHERE user_id = :'g1'
                          AND week_start > date_trunc('week', now() AT TIME ZONE 'America/Chicago')::date - 70), 5,
  'the first read settled 5 weeks');
SELECT tests.assert_eq(:'card'::jsonb ->> 'enabled', 'true', '...and returned the card');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.weekly_cards c JOIN g ON g.id = c.user_id WHERE g.i BETWEEN 92 AND 101), 10,
  'the first ring call settled the 10 authors without last week');

SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'first get_weekly_card%') < 400,
  'first get_weekly_card with 5 weeks to settle: under 400 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what = 'second get_weekly_card') < 100,
  'the next get_weekly_card: under 100 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what = 'get_weekly_card, 30-day look-back') < 100,
  '...also with the 30-day look-back of winter rules');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'first get_card_flair%') < 500,
  'get_card_flair for 100 authors with 10 to settle: under 500 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what = 'second get_card_flair') < 60,
  'the next get_card_flair: under 60 ms');

-- The fast Welcome hint picks exactly the rounds the per-round new-golfer
-- check (dogleg_card_new_golfer_round) would, by the hole's own rules: one
-- round per new golfer (the quietest, then the newest), fewest commenters
-- first, never g1's own, one g1 has commented on, or a new golfer who
-- can't count for g1 any more (welcomed this week or on a stored card, or
-- given a scoring comment before this week)
SELECT tests.assert_eq(jsonb_array_length(:'wcard'::jsonb -> 'hints' -> 'new_golfer_rounds'), 3,
  '(the hint has 3 rounds to check)');
SELECT tests.assert_eq(cardinality(:'skipped_names'::text[]), 2, '(two new golfers to skip)');
SELECT tests.assert_false(EXISTS (SELECT 1 FROM jsonb_array_elements(:'wcard'::jsonb -> 'hints' -> 'new_golfer_rounds') h
                                  WHERE h ->> 'username' = ANY (:'skipped_names'::text[])),
  'never a new golfer an earlier card of mine welcomed');
SELECT tests.assert_eq(
  (SELECT count(DISTINCT h ->> 'user_id') FROM jsonb_array_elements(:'wcard'::jsonb -> 'hints' -> 'new_golfer_rounds') h),
  3::bigint, 'three different new golfers');
SELECT date_trunc('week', now() AT TIME ZONE 'America/Chicago')::date::timestamp AT TIME ZONE 'America/Chicago'
  AS week_from \gset
SELECT tests.assert_eq(
  (SELECT jsonb_agg(x.h ->> 'round_id' ORDER BY x.o)
   FROM jsonb_array_elements(:'wcard'::jsonb -> 'hints' -> 'new_golfer_rounds') WITH ORDINALITY x(h, o)),
  (SELECT jsonb_agg(z.id ORDER BY z.commenters, z.created_at DESC, z.id)
   FROM (SELECT w.*
         FROM (SELECT DISTINCT ON (y.user_id) y.*
               FROM (SELECT r.id, r.user_id, r.created_at,
                            (SELECT count(DISTINCT o.user_id) FROM public.comments o
                             WHERE o.round_id = r.id AND o.user_id <> r.user_id
                               AND NOT coalesce(o.is_deleted, false))::int AS commenters
                     FROM public.rounds r
                     WHERE r.created_at > now() - interval '30 days' AND r.created_at <= now()
                       AND r.user_id <> :'g1'
                       AND public.dogleg_card_new_golfer_round(r)
                       AND NOT EXISTS (SELECT 1 FROM public.comments mc WHERE mc.round_id = r.id AND mc.user_id = :'g1')
                       AND NOT EXISTS (SELECT 1 FROM public.rounds er JOIN public.comments e ON e.round_id = er.id
                                       WHERE er.user_id = r.user_id AND e.user_id = :'g1'
                                         AND e.created_at < :'week_from'::timestamptz
                                         AND NOT coalesce(e.is_deleted, false)
                                         AND public.dogleg_card_letters(e.content) >= 6)
                       AND NOT EXISTS (SELECT 1 FROM public.weekly_cards wc
                                       WHERE wc.user_id = :'g1' AND r.user_id = ANY (wc.welcome_ids))
                       AND NOT (r.user_id::text IN (
                             SELECT jsonb_array_elements_text(public.dogleg_card_compute(:'g1',
                                      date_trunc('week', now() AT TIME ZONE 'America/Chicago')::date,
                                      'America/Chicago') -> 'holes' -> 3 -> 'ids')))) y
               WHERE y.commenters < 3
               ORDER BY y.user_id, y.commenters, y.created_at DESC, y.id) w
         ORDER BY w.commenters, w.created_at DESC, w.id
         LIMIT 3) z),
  'the Welcome hint matches the per-round new-golfer check');
