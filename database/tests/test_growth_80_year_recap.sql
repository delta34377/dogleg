-- ============================================================================
-- test_growth_80_year_recap.sql — "Your 2026 on Dogleg", the year in review
-- (social_growth.sql part 8, get_year_recap)
-- ============================================================================
-- * Only the caller's own rounds played that year count, hidden ones never
--   (their own private ones do: the story is theirs). Rounds on 31 December
--   of the year before and 1 January of the year after don't.
-- * Totals: rounds, 18s and 9s, holes, strokes, courses (custom courses by
--   name), averages, the most played course, the best 18-hole round, the
--   best Dogleg Score round, birdies/eagles/aces/pars from hole-by-hole
--   rounds, badges grouped and biggest first, rounds by month, the busiest
--   month, the longest run of weeks in a row.
-- * The handicap index on 1 January and at the end of the year, by the
--   stats engine's own rule (null before there was one).
-- * Other golfers: reactions and comments received (never from banned
--   accounts, never hidden comments, never on hidden rounds), the biggest
--   fan (needs a username), the playing partner seen most (golfers and
--   friends' names; never banned golfers, never someone else's private or
--   hidden round), what you gave others (never on private rounds or banned
--   golfers), golfers who joined from your invite that year.
-- * Defaults to this year (last year in January); 22023 for a year outside
--   2000..this year; 42501 signed out; anon can't call it; SECURITY DEFINER
--   with a pinned search_path; still works after security_hardening.sql is
--   re-run (which locks every dogleg_* helper it uses).
-- strokes_vs_usual is the stats engine's "usual minus this round" (bigger =
-- better; Dogleg Score ~ 6 + 0.4 x it, capped at 10.0), and the seeds use
-- that sign. A Dogleg Score tie goes to more strokes better than usual.
-- The recap year is LAST year, so every date is in the past whenever this
-- runs. Rows are written with triggers off (session_replication_role =
-- replica) so the test controls every computed value.
-- ============================================================================

SELECT extract(year FROM current_date)::int AS cy \gset
SELECT :cy - 1 AS ry, :cy - 2 AS py \gset

SELECT tests.create_user('me@recap.test')        AS me        \gset
SELECT tests.create_user('fan1@recap.test')      AS fan1      \gset
SELECT tests.create_user('fan2@recap.test')      AS fan2      \gset
SELECT tests.create_user('banfan@recap.test')    AS banfan    \gset
SELECT tests.create_user('nouser@recap.test')    AS nouser    \gset
SELECT tests.create_user('partner@recap.test')   AS partner   \gset
SELECT tests.create_user('banpal@recap.test')    AS banpal    \gset
SELECT tests.create_user('other@recap.test')     AS other     \gset
SELECT tests.create_user('invitee1@recap.test')  AS invitee1  \gset
SELECT tests.create_user('inviteold@recap.test') AS inviteold \gset
SELECT tests.create_user('inviteban@recap.test') AS inviteban \gset
SELECT tests.create_user('custom@recap.test')    AS custom    \gset
SELECT tests.create_user('stranger@recap.test')  AS stranger  \gset
SELECT tests.create_course('rc-a') AS course_a \gset
SELECT tests.create_course('rc-b') AS course_b \gset
SELECT tests.create_course('rc-c') AS course_c \gset

UPDATE public.profiles SET is_banned = true WHERE id IN (:'banfan', :'banpal', :'inviteban');
UPDATE public.profiles SET username = NULL WHERE id = :'nouser';

SET session_replication_role = replica;

-- Hole by hole on a par-72 card (4 4 3 5 4 4 3 5 4 | 4 4 3 5 4 4 3 5 4):
--   RC2 85: birdies on 1 and 7, an eagle on 4
--   RC4 85: a birdie on 3, pars on 1, 2 and 18
--   RC3 44 (front nine only): a birdie on 1
--   RC7 95: a hole in one on 3 (an eagle and an ace)
--   RC6 is hidden by a moderator: eighteen birdies that must not count
-- day: the date played; age: minutes since it was posted
INSERT INTO public.rounds (user_id, short_code, course_id, course_name, club_name, played_at,
                           total_score, par, holes_played, differential, dogleg_score, strokes_vs_usual,
                           is_private, is_deleted, achievements, scores_by_hole, course_pars, created_at)
SELECT tests.user_id(v.who || '@recap.test'), v.code, v.course, 'Test Course ' || v.course, 'Test Club ' || v.course,
       v.day, v.total, v.par, v.holes, v.diff, v.dog, v.svu, v.priv, v.del,
       pr.achievements, pr.scores_by_hole, pr.course_pars, now() - make_interval(mins => v.age)
FROM (VALUES
  -- the year before: the handicap index on 1 January comes from these
  ('me', 'PY1', 'rc-a', make_date(:py, 3, 1),   95, 72, 18, 20.0, 6.0, 0.0, false, false, '[]'::jsonb, NULL::jsonb, 500),
  ('me', 'PY2', 'rc-a', make_date(:py, 6, 1),   96, 72, 18, 22.0, 6.0, 0.0, false, false, '[]', NULL, 490),
  ('me', 'PY3', 'rc-b', make_date(:py, 9, 1),   97, 72, 18, 24.0, 6.0, 0.0, false, false, '[]', NULL, 480),
  ('me', 'PY4', 'rc-b', make_date(:py, 12, 31), 98, 72, 18, 26.0, 6.0, 0.0, false, false, '[]', NULL, 470),
  -- the recap year
  ('me', 'RC1', 'rc-a', make_date(:ry, 3, 10),  90, 72, 18, 18.0, 6.4,  1.0, false, false,
   '[{"type": "rounds_milestone", "label": "📅 Round #10"}]', NULL, 400),
  ('me', 'RC2', 'rc-a', make_date(:ry, 5, 1),   85, 72, 18, 13.0, 8.1,  5.2, false, false,
   '[{"type": "personal_best", "label": "🏆 New personal best"}, {"type": "broke_90", "label": "💯 First time breaking 90"}]',
   '[3,5,4,3,5,5,2,6,6,5,5,4,6,5,5,5,6,5]', 390),
  ('me', 'RC8', 'rc-c', make_date(:ry, 5, 8),   88, 72, 18, 16.0, 7.0,  2.5, false, false, '[]', NULL, 385),
  ('me', 'RC3', 'rc-b', make_date(:ry, 5, 15),  44, 36,  9, 19.0, 5.0, -2.5, false, false, '[]',
   '[3,5,4,6,5,5,4,6,6,null,null,null,null,null,null,null,null,null]', 380),
  ('me', 'RC4', 'rc-a', make_date(:ry, 7, 4),   85, 72, 18, 14.0, 9.0,  7.5, false, false,
   '[{"type": "course_pr", "label": "⛳ Course PR"}]',
   '[4,4,2,6,5,5,4,6,5,5,5,4,6,5,5,4,6,4]', 370),
  ('me', 'RC5', 'rc-c', make_date(:ry, 8, 1),   80, 72, 18, 10.0, 8.5,  6.2, true,  false,
   '[{"type": "personal_best", "label": "🏆 New personal best"}]', NULL, 360),
  ('me', 'RC6', 'rc-a', make_date(:ry, 9, 1),   54, 72, 18,  5.0, 10.0, 12.0, false, true,
   '[{"type": "broke_70", "label": "💯 First time breaking 70"}]',
   '[3,3,2,4,3,3,2,4,3,3,3,2,4,3,3,2,4,3]', 350),
  ('me', 'RC7', 'rc-b', make_date(:ry, 12, 31), 95, 72, 18, 22.0, 3.0, -7.5, false, false, '[]',
   '[6,6,1,7,6,6,4,7,6,6,5,4,6,5,5,4,6,5]', 340),
  -- this year: never in last year's story
  ('me', 'CY1', 'rc-a', make_date(:cy, 1, 1),  100, 72, 18, 30.0, 2.0, -10.0, false, false, '[]', NULL, 300),
  -- other golfers' rounds
  ('fan1',    'F1R',  'rc-a', make_date(:ry, 6, 1),  88, 72, 18, 15.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('fan1',    'F1P',  'rc-a', make_date(:py, 6, 1),  88, 72, 18, 15.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('other',   'OPR',  'rc-a', make_date(:ry, 6, 2),  88, 72, 18, 15.0, 6.0, 0.0, true,  false, '[]', NULL, 200),
  ('banfan',  'BFR',  'rc-a', make_date(:ry, 6, 3),  88, 72, 18, 15.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('partner', 'P1',   'rc-a', make_date(:ry, 3, 10), 92, 72, 18, 19.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('partner', 'P2',   'rc-a', make_date(:ry, 10, 1), 92, 72, 18, 19.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('partner', 'P3',   'rc-a', make_date(:ry, 11, 15), 92, 72, 18, 19.0, 6.0, 0.0, false, false, '[]', NULL, 200),
  ('partner', 'P4',   'rc-a', make_date(:ry, 11, 20), 92, 72, 18, 19.0, 6.0, 0.0, true,  false, '[]', NULL, 200),
  ('partner', 'P5',   'rc-a', make_date(:ry, 11, 25), 92, 72, 18, 19.0, 6.0, 0.0, false, true,  '[]', NULL, 200),
  ('partner', 'P6',   'rc-a', make_date(:py, 6, 1),  92, 72, 18, 19.0, 6.0, 0.0, false, false, '[]', NULL, 200)
) AS v(who, code, course, day, total, par, holes, diff, dog, svu, priv, del, ach, scores, age)
CROSS JOIN LATERAL jsonb_populate_record(NULL::public.rounds, jsonb_build_object(
  'achievements', v.ach,
  'scores_by_hole', v.scores,
  'course_pars', CASE WHEN v.scores IS NOT NULL THEN '[4,4,3,5,4,4,3,5,4,4,4,3,5,4,4,3,5,4]'::jsonb END)) AS pr;

-- Custom courses (the app saves them with course_id '-1' or none): by name
INSERT INTO public.rounds (user_id, short_code, course_id, course_name, club_name, played_at, total_score, holes_played)
VALUES (:'custom', 'CU1', '-1', 'Joe''s Farm', NULL, make_date(:ry, 4, 1), 90, 18),
       (:'custom', 'CU2', '-1', 'Pitch Place', 'Pitch Place', make_date(:ry, 4, 2), 90, 18),
       (:'custom', 'CU3', NULL, 'Backyard', NULL, make_date(:ry, 4, 3), 90, 18),
       (:'custom', 'CU4', '-1', 'JOE''S FARM', NULL, make_date(:ry, 4, 4), 90, 18);

CREATE TEMP TABLE code_ids AS SELECT short_code AS code, id FROM public.rounds;

-- Reactions and comments on my rounds:
--   fan1: 3 reactions and a comment (the biggest fan)
--   fan2: 2 reactions, 3 comments (+ a hidden one), 3 on the hidden round,
--         1 on last year's round
--   banfan (banned): 5 reactions; nouser (no username): 4 reactions
--   me on my own round: never counted
INSERT INTO public.reactions (round_id, user_id, reaction_type)
SELECT c.id, tests.user_id(v.who || '@recap.test'), v.kind
FROM (VALUES
  ('RC1', 'fan1', 'fire'), ('RC2', 'fan1', 'clap'), ('RC4', 'fan1', 'fire'),
  ('RC1', 'fan2', 'clap'), ('RC8', 'fan2', 'fire'),
  ('RC6', 'fan2', 'fire'), ('RC6', 'fan2', 'clap'), ('RC6', 'fan2', 'goat'),
  ('PY1', 'fan2', 'fire'),
  ('RC1', 'banfan', 'fire'), ('RC2', 'banfan', 'fire'), ('RC4', 'banfan', 'fire'),
  ('RC7', 'banfan', 'fire'), ('RC8', 'banfan', 'fire'),
  ('RC1', 'nouser', 'fire'), ('RC2', 'nouser', 'fire'), ('RC3', 'nouser', 'fire'), ('RC4', 'nouser', 'fire'),
  ('RC1', 'me', 'goat'),
  -- what I gave: two on fan1's round count; last year's round, a private
  -- round and a banned golfer's round don't
  ('F1R', 'me', 'fire'), ('F1R', 'me', 'clap'), ('F1P', 'me', 'fire'),
  ('OPR', 'me', 'fire'), ('BFR', 'me', 'fire')
) AS v(code, who, kind)
JOIN code_ids c ON c.code = v.code;

INSERT INTO public.comments (round_id, user_id, content, is_deleted)
SELECT c.id, tests.user_id(v.who || '@recap.test'), v.body, v.hidden
FROM (VALUES
  ('RC2', 'fan1', 'Nice one', false),
  ('RC1', 'fan2', 'Good round', false), ('RC4', 'fan2', 'Lovely', false), ('RC7', 'fan2', 'Ace!', false),
  ('RC2', 'fan2', 'hidden by a moderator', true),
  ('RC1', 'me', 'thanks all', false),
  ('F1R', 'me', 'Great card', false), ('F1R', 'me', 'hidden', true), ('OPR', 'me', 'private one', false)
) AS v(code, who, body, hidden)
JOIN code_ids c ON c.code = v.code;

-- Playing partners. On my rounds: partner on RC1 and RC2; "Dad" on RC1,
-- RC4 and RC7 (typed "dad" once); banpal (banned since) on five; on the
-- hidden RC6, partner and Dad (not counted). partner tagged me on P1 (the
-- same game as RC1), P2, P3, the private P4, the hidden P5 and P6 (the
-- year before).
INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_name, created_at)
SELECT c.id, tests.user_id(v.tagger || '@recap.test'),
       CASE WHEN v.pal IS NOT NULL THEN tests.user_id(v.pal || '@recap.test') END, v.name,
       now() - make_interval(mins => v.age)
FROM (VALUES
  ('RC1', 'me', 'partner', NULL, 100), ('RC1', 'me', NULL, 'Dad', 100), ('RC1', 'me', 'banpal', NULL, 100),
  ('RC2', 'me', 'partner', NULL, 90),  ('RC2', 'me', 'banpal', NULL, 90),
  ('RC4', 'me', NULL, 'dad', 80),      ('RC4', 'me', 'banpal', NULL, 80),
  ('RC7', 'me', NULL, 'Dad', 70),      ('RC7', 'me', 'banpal', NULL, 70),
  ('RC5', 'me', 'banpal', NULL, 60),
  ('RC6', 'me', 'partner', NULL, 50),  ('RC6', 'me', NULL, 'Dad', 50),
  ('P1', 'partner', 'me', NULL, 40), ('P2', 'partner', 'me', NULL, 40), ('P3', 'partner', 'me', NULL, 40),
  ('P4', 'partner', 'me', NULL, 40), ('P5', 'partner', 'me', NULL, 40), ('P6', 'partner', 'me', NULL, 40)
) AS v(code, tagger, pal, name, age)
JOIN code_ids c ON c.code = v.code;

-- Golfers who joined from my invite: one this year counts; one the year
-- before and one banned since don't
INSERT INTO public.referrals (invitee_id, inviter_id, created_at)
VALUES (:'invitee1', :'me', make_date(:ry, 6, 1)),
       (:'inviteold', :'me', make_date(:py, 6, 1)),
       (:'inviteban', :'me', make_date(:ry, 7, 1));

RESET session_replication_role;


-- ----------------------------------------------------------------------------
-- 1. My year
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_year_recap(:ry) AS r \gset
RESET ROLE;

SELECT tests.assert_eq((:'r'::jsonb ->> 'year')::int, :ry, 'the year asked for');
SELECT tests.assert_eq((:'r'::jsonb ->> 'through')::date, make_date(:ry, 12, 31), 'covers the whole year');
SELECT tests.assert_true((:'r'::jsonb ->> 'complete')::boolean, 'last year is over');

SELECT tests.assert_eq((:'r'::jsonb ->> 'rounds')::int, 7,
  'seven rounds: not the hidden one, not the 31 December before or 1 January after; my private one counts');
SELECT tests.assert_eq((:'r'::jsonb ->> 'rounds_18')::int, 6, 'six 18s');
SELECT tests.assert_eq((:'r'::jsonb ->> 'rounds_9')::int, 1, 'one nine');
SELECT tests.assert_eq((:'r'::jsonb ->> 'holes')::int, 117, 'holes played: 6 x 18 + 9');
SELECT tests.assert_eq((:'r'::jsonb ->> 'strokes')::int, 567, 'every stroke');
SELECT tests.assert_eq((:'r'::jsonb ->> 'courses')::int, 3, 'three courses');
SELECT tests.assert_eq((:'r'::jsonb ->> 'avg_score_18')::numeric, 87.2, 'average of the full 18s');
SELECT tests.assert_eq((:'r'::jsonb ->> 'avg_dogleg_score')::numeric, 6.7, 'average Dogleg Score');

SELECT tests.assert_eq(:'r'::jsonb -> 'most_played_course',
  jsonb_build_object('course_id', 'rc-a', 'course_name', 'Test Course rc-a', 'club_name', 'Test Club rc-a',
                     'rounds', 3, 'best_score', 85, 'private_only', false),
  'the most played course, with my best 18 there');

SELECT tests.assert_eq(:'r'::jsonb -> 'best_round',
  jsonb_build_object('id', (SELECT id FROM code_ids WHERE code = 'RC5'), 'short_code', 'RC5',
                     'total_score', 80, 'par', 72, 'vs_par', 8, 'played_at', make_date(:ry, 8, 1),
                     'course_id', 'rc-c', 'course_name', 'Test Course rc-c', 'club_name', 'Test Club rc-c',
                     'dogleg_score', 8.5, 'is_private', true),
  'the best 18: my private 80 (flagged), not the hidden 54');
SELECT tests.assert_eq(:'r'::jsonb -> 'best_dogleg_round' ->> 'short_code', 'RC4', 'the best Dogleg Score round');
SELECT tests.assert_eq((:'r'::jsonb -> 'best_dogleg_round' ->> 'dogleg_score')::numeric, 9.0, '...its score');
SELECT tests.assert_eq((:'r'::jsonb -> 'best_dogleg_round' ->> 'strokes_vs_usual')::numeric, 7.5, '...and strokes vs usual');

-- 1 January: 20, 22, 24, 26 -> 20 - 1.0. End of the year: those plus the
-- seven (not the hidden 5.0, not this year's 30.0) -> best 3 of 11
-- (10, 13, 14) / 3
SELECT tests.assert_eq((:'r'::jsonb -> 'handicap' ->> 'start')::numeric, 19.0, 'index on 1 January');
SELECT tests.assert_eq((:'r'::jsonb -> 'handicap' ->> 'end')::numeric, 12.3, 'index at the end of the year');
SELECT tests.assert_eq((:'r'::jsonb -> 'handicap' ->> 'change')::numeric, -6.7, 'down 6.7');

SELECT tests.assert_eq((:'r'::jsonb ->> 'birdies')::int, 4, 'birdies (not the hidden round''s)');
SELECT tests.assert_eq((:'r'::jsonb ->> 'eagles')::int, 2, 'eagles or better, the ace included');
SELECT tests.assert_eq((:'r'::jsonb ->> 'aces')::int, 1, 'a hole in one');
SELECT tests.assert_eq((:'r'::jsonb ->> 'pars')::int, 3, 'pars');
SELECT tests.assert_eq((:'r'::jsonb ->> 'holes_with_scores')::int, 63, 'holes with a score: 18 + 18 + 9 + 18');
SELECT tests.assert_eq((:'r'::jsonb ->> 'most_birdies_in_a_round')::int, 3, 'most birdies or better in one round');

SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'type' ORDER BY o) FROM jsonb_array_elements(:'r'::jsonb -> 'achievements') WITH ORDINALITY AS x(e, o)),
  ARRAY['broke_90', 'personal_best', 'course_pr', 'rounds_milestone'],
  'badges, biggest first, never the hidden round''s');
SELECT tests.assert_eq(
  (SELECT e FROM jsonb_array_elements(:'r'::jsonb -> 'achievements') e WHERE e ->> 'type' = 'personal_best'),
  jsonb_build_object('type', 'personal_best', 'label', '🏆 New personal best', 'count', 2,
                     'round_id', (SELECT id FROM code_ids WHERE code = 'RC5'), 'played_at', make_date(:ry, 8, 1)),
  'a badge earned twice: counted, with the latest round');
SELECT tests.assert_eq((:'r'::jsonb ->> 'achievements_count')::int, 5, 'five badges in all');

SELECT tests.assert_eq((:'r'::jsonb ->> 'reactions_received')::int, 9,
  'reactions: fan1 3 + fan2 2 + nouser 4 (not banned, not mine, not on the hidden round)');
SELECT tests.assert_eq((:'r'::jsonb ->> 'comments_received')::int, 4, 'comments: not hidden, not mine');
SELECT tests.assert_eq((:'r'::jsonb ->> 'fans')::int, 3, 'three golfers cheered');
SELECT tests.assert_eq(:'r'::jsonb -> 'biggest_fan',
  jsonb_build_object('id', :'fan1', 'username', 'fan1', 'full_name', 'Fan1', 'avatar_url', NULL,
                     'reactions', 3, 'comments', 1),
  'the biggest fan reacted most (the banned fan and the account without a username can''t be it)');

SELECT tests.assert_eq(:'r'::jsonb -> 'top_partner',
  jsonb_build_object('id', :'partner', 'username', 'partner', 'full_name', 'Partner', 'avatar_url', NULL,
                     'name', NULL, 'rounds', 4),
  'top partner: 4 games (RC1 = P1 once, RC2, P2, P3; not the private, hidden or last year''s; banpal is banned)');

SELECT tests.assert_eq((:'r'::jsonb ->> 'reactions_given')::int, 2, 'reactions given on visible rounds of the year');
SELECT tests.assert_eq((:'r'::jsonb ->> 'comments_given')::int, 1, 'comments given');
SELECT tests.assert_eq((:'r'::jsonb ->> 'golfers_invited')::int, 1, 'golfers who joined from my invite that year');

SELECT tests.assert_eq(:'r'::jsonb -> 'rounds_by_month', '[0,0,1,0,3,0,1,1,0,0,0,1]'::jsonb, 'rounds by month');
SELECT tests.assert_eq((:'r'::jsonb ->> 'busiest_month')::int, 5, 'May was the busiest');
SELECT tests.assert_eq((:'r'::jsonb ->> 'longest_streak_weeks')::int, 3, 'three weeks in a row in May');
SELECT tests.assert_eq((:'r'::jsonb ->> 'first_round_on')::date, make_date(:ry, 3, 10), 'first round');
SELECT tests.assert_eq((:'r'::jsonb ->> 'last_round_on')::date, make_date(:ry, 12, 31), 'last round');

SELECT tests.assert_eq(position('banfan' IN :'r'), 0, 'the banned fan appears nowhere');
SELECT tests.assert_eq(position('banpal' IN :'r'), 0, 'nor the banned partner');
SELECT tests.assert_eq(position((SELECT id::text FROM code_ids WHERE code = 'RC6') IN :'r'), 0, 'nor the hidden round');


-- ----------------------------------------------------------------------------
-- 2. When others change: a banned partner or fan drops out; a friend's name
--    can be the top partner
-- ----------------------------------------------------------------------------
UPDATE public.profiles SET is_banned = true WHERE id IN (:'partner', :'fan1');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_year_recap(:ry) AS r2 \gset
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id IN (:'partner', :'fan1');

SELECT tests.assert_eq(:'r2'::jsonb -> 'top_partner',
  jsonb_build_object('id', NULL, 'username', NULL, 'full_name', NULL, 'avatar_url', NULL, 'name', 'Dad', 'rounds', 3),
  'a friend''s name: three games, the latest spelling');
SELECT tests.assert_eq(:'r2'::jsonb -> 'biggest_fan' ->> 'username', 'fan2', 'the next fan');
SELECT tests.assert_eq((:'r2'::jsonb ->> 'reactions_received')::int, 6, 'the banned fan''s reactions are gone');
SELECT tests.assert_eq((:'r2'::jsonb ->> 'comments_received')::int, 3, '...and comments');


-- ----------------------------------------------------------------------------
-- 3. Other years and other golfers
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_year_recap(:py) AS before \gset
SELECT public.get_year_recap() AS now_recap \gset
RESET ROLE;

SELECT tests.assert_eq((:'before'::jsonb ->> 'rounds')::int, 4, 'the year before: four rounds');
SELECT tests.assert_null(:'before'::jsonb -> 'handicap' ->> 'start', 'no index on its 1 January yet');
SELECT tests.assert_eq((:'before'::jsonb -> 'handicap' ->> 'end')::numeric, 19.0, '19.0 at its end');
SELECT tests.assert_null(:'before'::jsonb -> 'handicap' ->> 'change', 'so no change to show');
SELECT tests.assert_eq((:'before'::jsonb ->> 'reactions_received')::int, 1, 'that year''s reaction');
SELECT tests.assert_eq(:'before'::jsonb -> 'top_partner' ->> 'username', 'partner', 'partner tagged me then too');
SELECT tests.assert_eq((:'before'::jsonb -> 'top_partner' ->> 'rounds')::int, 1, '...once');

-- Without a year: this year, except in January (still last year's story)
SELECT tests.assert_eq((:'now_recap'::jsonb ->> 'year')::int,
  CASE WHEN extract(month FROM current_date) = 1 THEN :ry ELSE :cy END, 'defaults to the story''s year');
SELECT tests.assert_eq((:'now_recap'::jsonb ->> 'rounds')::int,
  CASE WHEN extract(month FROM current_date) = 1 THEN 7 ELSE 1 END, '...with that year''s rounds');
SELECT tests.assert_eq((:'now_recap'::jsonb ->> 'complete')::boolean,
  extract(month FROM current_date) = 1, 'this year is not over yet');

-- Custom courses go by name (whatever the case), and get no course link
SELECT tests.login_as(:'custom');
SET ROLE authenticated;
SELECT public.get_year_recap(:ry) AS cu \gset
RESET ROLE;
SELECT tests.assert_eq((:'cu'::jsonb ->> 'courses')::int, 3, 'three custom courses, not one "-1"');
SELECT tests.assert_eq(:'cu'::jsonb -> 'most_played_course',
  jsonb_build_object('course_id', NULL, 'course_name', 'JOE''S FARM', 'club_name', NULL, 'rounds', 2, 'best_score', NULL,
                     'private_only', false),
  'the most played custom course, named as last entered');

-- Every round there private: flagged, so the share image leaves its name off
SET session_replication_role = replica;
UPDATE public.rounds SET is_private = true WHERE short_code IN ('CU1', 'CU4');
RESET session_replication_role;
SELECT tests.login_as(:'custom');
SET ROLE authenticated;
SELECT tests.assert_true((public.get_year_recap(:ry) -> 'most_played_course' ->> 'private_only')::boolean,
  'a course played only in private rounds says so');
RESET ROLE;

-- Two 10.0 rounds (the cap): the best is the one further better than usual,
-- even though the other was played later
SELECT tests.create_user('capped@recap.test') AS capped \gset
SET session_replication_role = replica;
INSERT INTO public.rounds (user_id, short_code, course_name, played_at, total_score, holes_played,
                           dogleg_score, strokes_vs_usual)
VALUES (:'capped', 'CAP12', 'Cap Course', make_date(:ry, 5, 1), 70, 18, 10.0, 12.0),
       (:'capped', 'CAP10', 'Cap Course', make_date(:ry, 6, 1), 74, 18, 10.0, 10.1);
RESET session_replication_role;
SELECT tests.login_as(:'capped');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_year_recap(:ry) -> 'best_dogleg_round' ->> 'short_code', 'CAP12',
  'a 10.0 tie: the round 12.0 strokes better than usual beats the later 10.1');
RESET ROLE;

-- Someone with nothing that year gets an empty story, never anyone else's
SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT public.get_year_recap(:ry) AS empty \gset
RESET ROLE;
SELECT tests.assert_eq(
  :'empty'::jsonb - 'through',
  jsonb_build_object(
    'year', :ry, 'complete', true, 'rounds', 0, 'rounds_18', 0, 'rounds_9', 0, 'holes', 0, 'strokes', 0,
    'courses', 0, 'avg_score_18', NULL, 'avg_dogleg_score', NULL, 'most_played_course', NULL,
    'best_round', NULL, 'best_dogleg_round', NULL,
    'handicap', jsonb_build_object('start', NULL, 'end', NULL, 'change', NULL),
    'birdies', 0, 'eagles', 0, 'aces', 0, 'pars', 0, 'holes_with_scores', 0, 'most_birdies_in_a_round', NULL,
    'achievements', '[]'::jsonb, 'achievements_count', 0,
    'reactions_received', 0, 'comments_received', 0, 'fans', 0, 'biggest_fan', NULL, 'top_partner', NULL,
    'reactions_given', 0, 'comments_given', 0, 'golfers_invited', 0,
    'rounds_by_month', '[0,0,0,0,0,0,0,0,0,0,0,0]'::jsonb, 'busiest_month', NULL, 'longest_streak_weeks', 0,
    'first_round_on', NULL, 'last_round_on', NULL),
  'an empty year, with every key present');


-- ----------------------------------------------------------------------------
-- 4. Who may call it
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_year_recap(1999)', '22023');
SELECT tests.expect_error(format('SELECT public.get_year_recap(%s)', :cy + 1), '22023');
RESET ROLE;

SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_year_recap()', '42501', '%Sign in%');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.get_year_recap()', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.logout();

SELECT tests.assert_false(has_function_privilege('anon', 'public.get_year_recap(integer)', 'EXECUTE'),
  'signed-out visitors can''t call it');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.get_year_recap(integer)', 'EXECUTE'),
  'signed-in golfers can');
SELECT tests.assert_true((SELECT prosecdef FROM pg_proc WHERE oid = 'public.get_year_recap(integer)'::regprocedure),
  'runs as the owner (it needs the stats engine''s helpers)');
SELECT tests.assert_true(
  (SELECT 'search_path=public' = ANY (proconfig) FROM pg_proc WHERE oid = 'public.get_year_recap(integer)'::regprocedure),
  'with a pinned search_path');

-- security_hardening.sql locks every dogleg_* helper again when it is
-- re-run; the recap must keep working
\ir ../security_hardening.sql
SELECT tests.assert_false(has_function_privilege('authenticated',
  'public.dogleg_index_as_of(uuid, timestamp with time zone, timestamp with time zone, uuid)', 'EXECUTE'),
  'the helpers are locked');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.assert_eq((public.get_year_recap(:ry) ->> 'rounds')::int, 7, 'and the recap still works');
RESET ROLE;
SELECT tests.logout();
