-- ============================================================================
-- test_growth_70_weekly_cup.sql — the Dogleg Cup, this week's board among
-- you and the golfers you follow (social_growth.sql part 7)
-- ============================================================================
-- * The week is Monday to Sunday in the given time zone (New York when the
--   zone is missing or not a real zone name), by the date each round was
--   played: Monday and Sunday count, the Sunday before and the Monday after
--   don't. ends_at is next Monday 00:00 in that zone.
-- * Each golfer's best Dogleg Score of the week; ties go to more strokes
--   better than usual, then to whoever posted first (also for picking a
--   golfer's best round). "rounds" counts the week's rounds that count.
--   strokes_vs_usual is the stats engine's "usual minus this round", so a
--   BIGGER number is a better round (Dogleg Score ~ 6 + 0.4 x it, capped at
--   10.0): the seeds below use that sign. my_unscored: your public rounds
--   this week without a Dogleg Score (a first round only sets the baseline).
-- * Only you and who you follow; never private rounds (your own included),
--   hidden rounds, rounds without a Dogleg Score, or banned golfers.
-- * Top 10, plus you at the end if you're further down; "me", field_size,
--   players; last week's winner.
-- * Signed-in golfers only; runs with the caller's rights.
-- Rounds are written straight into the table with triggers off
-- (session_replication_role = replica), so the test controls every Dogleg
-- Score and date, including dates later this week.
-- ============================================================================

SELECT tests.create_user('me@cup.test')     AS me     \gset
SELECT tests.create_user('f1@cup.test')     AS f1     \gset
SELECT tests.create_user('f2@cup.test')     AS f2     \gset
SELECT tests.create_user('f3@cup.test')     AS f3     \gset
SELECT tests.create_user('f4@cup.test')     AS f4     \gset
SELECT tests.create_user('f5@cup.test')     AS f5     \gset
SELECT tests.create_user('f6@cup.test')     AS f6     \gset
SELECT tests.create_user('f7@cup.test')     AS f7     \gset
SELECT tests.create_user('f8@cup.test')     AS f8     \gset
SELECT tests.create_user('f9@cup.test')     AS f9     \gset
SELECT tests.create_user('f10@cup.test')    AS f10    \gset
SELECT tests.create_user('f11@cup.test')    AS f11    \gset
SELECT tests.create_user('f12@cup.test')    AS f12    \gset
SELECT tests.create_user('nf@cup.test')     AS nf     \gset
SELECT tests.create_user('lonely@cup.test') AS lonely \gset
SELECT tests.create_user('empty@cup.test')  AS empty  \gset
SELECT tests.create_user('cap1@cup.test')   AS cap1   \gset
SELECT tests.create_user('cap2@cup.test')   AS cap2   \gset
SELECT tests.create_user('capfan@cup.test') AS capfan \gset

-- me follows f1..f12 (and, by accident, themselves); lonely follows f1
INSERT INTO public.follows (follower_id, following_id)
SELECT :'me', tests.user_id('f' || g || '@cup.test') FROM generate_series(1, 12) g;
INSERT INTO public.follows (follower_id, following_id) VALUES (:'me', :'me'), (:'lonely', :'f1'),
  (:'capfan', :'cap1'), (:'capfan', :'cap2');
UPDATE public.profiles SET is_banned = true WHERE id = :'f8';

-- This Monday in New York
SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date AS ws \gset

-- day: days after this Monday (-1 = last Sunday, 6 = this Sunday, 7 = next
-- Monday); age: minutes since it was posted (bigger = earlier)
SET session_replication_role = replica;
INSERT INTO public.rounds (user_id, short_code, course_name, club_name, played_at, total_score, holes_played,
                           dogleg_score, strokes_vs_usual, is_private, is_deleted, created_at)
SELECT tests.user_id(v.who || '@cup.test'), v.tag, 'Course ' || v.tag, 'Club ' || v.tag,
       :'ws'::date + v.day, v.total, 18, v.score, v.svu, v.priv, v.del, now() - make_interval(mins => v.age)
FROM (VALUES
  ('me',  'ME1',  3, 95, 4.0, -5.0, false, false, 10),
  ('me',  'MEP',  1, 80, 9.8,  9.5, true,  false, 10),   -- private: not even on my own board
  ('me',  'MEL', -3, 80, 9.8,  9.5, true,  false, 10),
  ('f1',  'F1A',  0, 84, 6.0,  0.0, false, false, 10),
  ('f1',  'F1B',  2, 80, 8.5,  6.2, false, false, 10),   -- f1's best
  ('f1',  'F1C',  4, 83, 7.0,  2.5, false, false, 10),
  ('f1',  'F1L', -1, 78, 9.7,  9.2, false, false, 10),   -- last Sunday: last week's winner
  ('f2',  'F2A',  1, 82, 7.5,  3.7, false, false, 10),
  ('f2',  'F2L', -7, 79, 9.6,  9.0, false, false, 10),   -- last Monday
  ('f3',  'F3A',  1, 81, 7.5,  3.8, false, false, 5),    -- same score as f2, more strokes better than usual
                                                         -- (posted later, so only that puts f3 first)
  ('f4',  'F4A',  2, 85, 7.0,  2.5, false, false, 300),  -- same as f5, posted earlier
  ('f5',  'F5A',  2, 85, 7.0,  2.5, false, false, 200),
  ('f5',  'F5X', -8, 70, 9.9,  9.8, false, false, 10),   -- two weeks ago: neither board
  ('f6',  'F6A',  3, 88, 6.5,  1.2, false, false, 20),
  ('f6',  'F6B',  3, 87, 6.5,  1.3, false, false, 10),   -- f6's best (same score, more strokes better than
                                                         -- usual; posted after F6A)
  ('f7',  'F7P',  1, 70, 9.9,  9.8, true,  false, 10),   -- private
  ('f7',  'F7A',  1, 99, 5.0, -2.5, false, false, 10),
  ('f8',  'F8A',  1, 70, 9.9,  9.8, false, false, 10),   -- f8 is banned
  ('f8',  'F8L', -2, 70, 9.9,  9.8, false, false, 10),
  ('f9',  'F9A',  1, 79, 9.0,  7.5, false, false, 10),
  ('f9',  'F9H',  1, 70, 9.9,  9.8, false, true,  10),   -- hidden by a moderator
  ('f10', 'F10A', 2, 79, 8.9,  7.2, false, false, 10),
  ('f10', 'F10N', 7, 70, 9.9,  9.8, false, false, 10),   -- next Monday
  ('f11', 'F11A', 6, 79, 8.8,  7.0, false, false, 10),   -- this Sunday
  ('f12', 'F12A', 0, 79, 8.7,  6.7, false, false, 10),   -- this Monday
  ('f12', 'F12U', 1, 70, NULL, NULL, false, false, 10),  -- no Dogleg Score
  ('nf',  'NFA',  1, 70, 9.9,  9.8, false, false, 10),   -- not followed
  ('nf',  'NFL', -1, 70, 9.9,  9.8, false, false, 10),
  -- lonely's first rated round: no Dogleg Score yet (it sets the baseline);
  -- a private one and last week's don't count as "this week, not scored"
  ('lonely', 'LNU',  1, 90, NULL, NULL, false, false, 10),
  ('lonely', 'LNP',  1, 91, NULL, NULL, true,  false, 10),
  ('lonely', 'LNL', -2, 92, NULL, NULL, false, false, 10),
  -- A tie at the 10.0 cap (every round 10+ strokes better than usual scores
  -- 10.0): cap1 was 12.0 better, cap2 10.1 and 11.0 better. cap2 posted
  -- first, so only strokes_vs_usual can put cap1 ahead.
  ('cap1', 'C1A', 1, 70, 10.0, 12.0, false, false, 10),
  ('cap2', 'C2A', 1, 74, 10.0, 10.1, false, false, 300),
  ('cap2', 'C2B', 2, 72, 10.0, 11.0, false, false, 200)   -- cap2's best
) AS v(who, tag, day, total, score, svu, priv, del, age);
RESET session_replication_role;

SELECT id AS f1b FROM public.rounds WHERE short_code = 'F1B' \gset
SELECT id AS f6b FROM public.rounds WHERE short_code = 'F6B' \gset
SELECT id AS me1 FROM public.rounds WHERE short_code = 'ME1' \gset
SELECT id AS f1l FROM public.rounds WHERE short_code = 'F1L' \gset


-- ----------------------------------------------------------------------------
-- 1. The board
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_cup() AS cup \gset
RESET ROLE;

SELECT tests.assert_eq(:'cup'::jsonb ->> 'tz', 'America/New_York', 'New York by default');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'week_start')::date, :'ws'::date, 'the week starts this Monday');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'week_end')::date, :'ws'::date + 6, '...and ends on Sunday');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'ends_at')::timestamptz,
  ((:'ws'::date + 7)::timestamp AT TIME ZONE 'America/New_York'), 'ends_at: next Monday 00:00 in New York');

SELECT tests.assert_eq(
  (SELECT array_agg((e ->> 'rank') || ' ' || (e ->> 'username') ORDER BY o)
   FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') WITH ORDINALITY AS x(e, o)),
  ARRAY['1 f9', '2 f10', '3 f11', '4 f12', '5 f1', '6 f3', '7 f2', '8 f4', '9 f5', '10 f6', '12 me'],
  'top 10 by best Dogleg Score, ties broken, and me at the end');
SELECT tests.assert_eq(
  (SELECT e FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') e WHERE e ->> 'username' = 'f1'),
  jsonb_build_object('rank', 5, 'user_id', :'f1', 'username', 'f1', 'full_name', 'F1', 'avatar_url', NULL,
                     'best_score', 8.5, 'rounds', 3, 'round_id', :'f1b', 'short_code', 'F1B',
                     'course_name', 'Course F1B', 'club_name', 'Club F1B', 'total_score', 80,
                     'holes_played', 18, 'is_me', false),
  'a row: the golfer, their best round of the week and how many they played');
SELECT tests.assert_eq(
  (SELECT (e ->> 'round_id') || ' ' || (e ->> 'rounds') FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') e
   WHERE e ->> 'username' = 'f6'),
  :'f6b' || ' 2', 'a golfer''s tie: the round more strokes better than their usual is the best');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'my_unscored')::int, 0, 'my rounds this week all have a Dogleg Score');
SELECT tests.assert_eq(
  (SELECT array_agg((e ->> 'username') || ' ' || (e ->> 'rounds') ORDER BY e ->> 'username')
   FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') e WHERE e ->> 'username' IN ('f9', 'f10', 'f12')),
  ARRAY['f10 1', 'f12 1', 'f9 1'],
  'hidden rounds, next week''s rounds and rounds without a score don''t count');
SELECT tests.assert_eq(
  :'cup'::jsonb -> 'me',
  jsonb_build_object('rank', 12, 'user_id', :'me', 'username', 'me', 'full_name', 'Me', 'avatar_url', NULL,
                     'best_score', 4.0, 'rounds', 1, 'round_id', :'me1', 'short_code', 'ME1',
                     'course_name', 'Course ME1', 'club_name', 'Club ME1', 'total_score', 95,
                     'holes_played', 18, 'is_me', true),
  'me: my public round, not my private 9.8');
SELECT tests.assert_eq(:'cup'::jsonb -> 'leaders' -> -1, :'cup'::jsonb -> 'me', 'the last leader row is me');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'players')::int, 12, '12 golfers on the board (f7 at 11)');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'field_size')::int, 11,
  'competing with 11: the 12 I follow minus the banned one (not myself)');
SELECT tests.assert_false(:'cup'::jsonb::text LIKE '%' || :'f8' || '%', 'the banned golfer is nowhere');
SELECT tests.assert_false(:'cup'::jsonb::text LIKE '%' || :'nf' || '%', 'a golfer I don''t follow is nowhere');
SELECT tests.assert_eq(
  (SELECT (e ->> 'best_score')::numeric FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') e
   WHERE e ->> 'username' = 'f7'), NULL::numeric, '(f7 is 11th, so not listed)');

-- last week: f1's 9.7 on Sunday. Not: f5's 9.9 two weeks ago, banned f8's,
-- nf's (not followed) or my private 9.8
SELECT tests.assert_eq(
  :'cup'::jsonb -> 'last_week',
  jsonb_build_object('rank', 1, 'user_id', :'f1', 'username', 'f1', 'full_name', 'F1', 'avatar_url', NULL,
                     'best_score', 9.7, 'rounds', 1, 'round_id', :'f1l', 'short_code', 'F1L',
                     'course_name', 'Course F1L', 'club_name', 'Club F1L', 'total_score', 78,
                     'holes_played', 18, 'is_me', false),
  'last week''s winner');


-- ----------------------------------------------------------------------------
-- 2. Time zones
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_weekly_cup('Mars/Olympus') ->> 'tz', 'America/New_York', 'an unknown zone: New York');
SELECT tests.assert_eq(public.get_weekly_cup(NULL) ->> 'tz', 'America/New_York', 'no zone: New York');
SELECT tests.assert_eq(public.get_weekly_cup('UTC+3') ->> 'tz', 'America/New_York', 'not a zone name: New York');
SELECT tests.assert_eq(public.get_weekly_cup('America/New_York''; select 1; --') ->> 'tz', 'America/New_York',
  'junk: New York');
SELECT tests.assert_eq(public.get_weekly_cup('Asia/Kolkata') ->> 'tz', 'Asia/Kolkata', 'a real zone is used');

-- For zones around the world, the board is exactly the rounds played that
-- zone's Monday to Sunday. (When the test runs late on a Sunday in New York
-- it is already next week in Kiritimati, so the boards differ.)
DO $$
DECLARE
  z text;
  cup jsonb;
  v_start date;
  expected int;
  me uuid := tests.user_id('me@cup.test');
BEGIN
  FOREACH z IN ARRAY ARRAY['America/New_York', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kolkata',
                           'Europe/London', 'America/Los_Angeles'] LOOP
    cup := public.get_weekly_cup(z);
    v_start := date_trunc('week', now() AT TIME ZONE z)::date;
    PERFORM tests.assert_eq(cup ->> 'tz', z, z || ': used');
    PERFORM tests.assert_eq((cup ->> 'week_start')::date, v_start, z || ': week_start is that zone''s Monday');
    PERFORM tests.assert_eq(extract(isodow FROM v_start)::int, 1, z || ': (a Monday)');
    PERFORM tests.assert_eq((cup ->> 'ends_at')::timestamptz, (v_start + 7)::timestamp AT TIME ZONE z,
      z || ': ends next Monday 00:00 there');

    SELECT count(DISTINCT r.user_id) INTO expected
    FROM public.rounds r
    JOIN public.profiles p ON p.id = r.user_id
    WHERE (r.user_id = me OR r.user_id IN (SELECT following_id FROM public.follows WHERE follower_id = me))
      AND NOT p.is_banned AND NOT r.is_private AND NOT r.is_deleted AND r.dogleg_score IS NOT NULL
      AND r.played_at::date BETWEEN v_start AND v_start + 6;
    PERFORM tests.assert_eq((cup ->> 'players')::int, expected, z || ': everyone who played that week');
    PERFORM tests.assert_true(NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(cup -> 'leaders') e
      JOIN public.rounds r ON r.id = (e ->> 'round_id')::uuid
      WHERE r.played_at::date NOT BETWEEN v_start AND v_start + 6), z || ': only that week''s rounds');

    IF v_start = date_trunc('week', now() AT TIME ZONE 'America/New_York')::date + 7 THEN
      -- Already next week there: only f10's Monday round, and this week's winner is "last week"
      PERFORM tests.assert_eq(cup -> 'leaders' -> 0 ->> 'short_code', 'F10N', z || ': next week''s board');
      PERFORM tests.assert_eq(cup -> 'last_week' ->> 'username', 'f9', z || ': New York''s week is its last week');
    END IF;
  END LOOP;
END $$;
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 3. Other callers
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'lonely');
SET ROLE authenticated;
SELECT public.get_weekly_cup() AS cup \gset
SELECT tests.assert_eq(
  (SELECT array_agg((e ->> 'rank') || ' ' || (e ->> 'username') || ' ' || (e ->> 'is_me'))
   FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') e),
  ARRAY['1 f1 false'], 'lonely only sees f1 (lonely has no scored round yet)');
SELECT tests.assert_eq(:'cup'::jsonb -> 'me', 'null'::jsonb, 'me is null without a scored round this week');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'my_unscored')::int, 1,
  '...but my_unscored says lonely did post one (not the private one or last week''s)');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'field_size')::int, 1, 'field of one');
SELECT tests.assert_eq(:'cup'::jsonb -> 'last_week' ->> 'username', 'f1', 'f1 also won lonely''s last week');

-- A tie at the 10.0 cap goes to more strokes better than usual
SELECT tests.login_as(:'capfan');
SELECT public.get_weekly_cup() AS cup \gset
SELECT tests.assert_eq(
  (SELECT array_agg((e ->> 'rank') || ' ' || (e ->> 'username') || ' ' || (e ->> 'short_code') ORDER BY o)
   FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') WITH ORDINALITY AS x(e, o)),
  ARRAY['1 cap1 C1A', '2 cap2 C2B'],
  'both 10.0: cap1 (12.0 better than usual) wins; cap2''s best is the 11.0-better round, not the 10.1');

SELECT tests.login_as(:'empty');
SELECT public.get_weekly_cup() AS cup \gset
SELECT tests.assert_eq(
  :'cup'::jsonb - 'week_start' - 'week_end' - 'ends_at' - 'tz',
  '{"leaders": [], "me": null, "field_size": 0, "players": 0, "last_week": null, "my_unscored": 0}'::jsonb,
  'following nobody and no rounds: an empty board');
RESET ROLE;

-- A banned golfer drops off their own board
UPDATE public.profiles SET is_banned = true WHERE id = :'me';
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_cup() AS cup \gset
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'me';
SELECT tests.assert_eq(:'cup'::jsonb -> 'me', 'null'::jsonb, 'banned: no row for me');
SELECT tests.assert_eq(jsonb_array_length(:'cup'::jsonb -> 'leaders'), 10, '...just the top 10');
SELECT tests.assert_eq((:'cup'::jsonb ->> 'players')::int, 11, '...of 11');

-- In the top 10: not listed twice
UPDATE public.rounds SET dogleg_score = 9.5, strokes_vs_usual = 8.8 WHERE id = :'me1';
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_cup() AS cup \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'username' ORDER BY o)
   FROM jsonb_array_elements(:'cup'::jsonb -> 'leaders') WITH ORDINALITY AS x(e, o)),
  ARRAY['me', 'f9', 'f10', 'f11', 'f12', 'f1', 'f3', 'f2', 'f4', 'f5'], 'leading: top 10 with me once');
SELECT tests.assert_eq((:'cup'::jsonb -> 'me' ->> 'rank')::int, 1, 'me is first');


-- ----------------------------------------------------------------------------
-- 4. Who may call it
-- ----------------------------------------------------------------------------
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.get_weekly_cup()', '42501');
RESET ROLE;
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_weekly_cup()', '42501', 'Sign in first');
RESET ROLE;
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.get_weekly_cup(text)', 'EXECUTE'),
  'signed-in golfers can call it');
SELECT tests.assert_false((SELECT prosecdef FROM pg_proc WHERE oid = 'public.get_weekly_cup(text)'::regprocedure),
  'it runs with the caller''s rights');
