-- ============================================================================
-- test_growth_40_round_notifications.sql — friends hear about new rounds
-- (social_growth.sql part 4)
-- ============================================================================
-- * A big moment (first round, breaking 90, a personal best, most birdies, a
--   course PR, round #10) goes to ALL followers as one 'milestone' naming
--   the best one; any other round goes to MUTUAL follows as 'friend_round'
--   ("posted 9 holes" for a nine).
-- * Never: private or hidden rounds, banned golfers or golfers without a
--   username, rounds played more than 7 days ago, banned followers, people
--   who don't follow the golfer, or the golfer themselves (a self-follow).
-- * A typed-in older round never claims a badge (it goes out as an ordinary
--   round). One notification per friend per golfer per 12 hours; at most 500
--   per round, mutual follows first.
-- * Rounds entered after the fact (played more than 7 days before they
--   were posted, as rounds typed on "Add your recent rounds" are) tell
--   nobody, and the golfer's first round that wasn't is still their first
--   round for their followers (part 16). The rule is dogleg_round_backdated,
--   shared with weekly_card.sql.
-- * A failing notification never blocks the round, the helpers are not
--   callable from the app, and the notifications disappear for their reader
--   while the round is private or hidden or the golfer is banned.
-- Notifications are aged with UPDATE ... created_at - 13 hours between posts
-- to stand in for "half a day later".
-- ============================================================================

SELECT tests.create_user('mark@round.test')     AS mark     \gset
SELECT tests.create_user('mutual@round.test')   AS mutual   \gset
SELECT tests.create_user('fan@round.test')      AS fan      \gset
SELECT tests.create_user('banfan@round.test')   AS banfan   \gset
SELECT tests.create_user('crush@round.test')    AS crush    \gset
SELECT tests.create_user('stranger@round.test') AS stranger \gset
SELECT tests.create_course('torrey') AS course \gset
SELECT tests.create_course('balboa') AS course2 \gset

-- mark <-> mutual, fan -> mark, banfan <-> mark (banned), mark -> crush,
-- and a stray self-follow (follows has no rule against it)
INSERT INTO public.follows (follower_id, following_id) VALUES
  (:'mark', :'mutual'), (:'mutual', :'mark'),
  (:'fan', :'mark'),
  (:'banfan', :'mark'), (:'mark', :'banfan'),
  (:'mark', :'crush'),
  (:'mark', :'mark');
UPDATE public.profiles SET is_banned = true WHERE id = :'banfan';

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00'     AS today \gset
SELECT to_char(current_date - 7, 'YYYY-MM-DD') || 'T00:00:00' AS days7 \gset
SELECT to_char(current_date - 8, 'YYYY-MM-DD') || 'T00:00:00' AS days8 \gset

-- What the app sends for one of mark's rounds (plus total_score)
SELECT jsonb_build_object('user_id', :'mark', 'course_id', :'course', 'tee_id', :'course' || '-white',
                          'club_name', 'TORREY PINES GOLF COURSE', 'course_name', 'South',
                          'holes_declared', 18, 'played_at', :'today') AS mark_row \gset


-- ----------------------------------------------------------------------------
-- 1. First round: every follower hears, banned ones and non-followers don't
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 92}') ->> 'id' AS r1 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(user_id ORDER BY user_id) FROM public.notifications WHERE round_id = :'r1' AND type = 'milestone'),
  (SELECT array_agg(u ORDER BY u) FROM unnest(ARRAY[:'mutual', :'fan']::uuid[]) u),
  'first round: every follower who isn''t banned gets one milestone');
SELECT tests.assert_eq(
  (SELECT DISTINCT message FROM public.notifications WHERE round_id = :'r1' AND type = 'milestone'),
  'mark posted their first round on Dogleg. Give them a welcome 👋', 'first-round message');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE round_id = :'r1' AND actor_id <> :'mark'), 0,
  'sent as mark');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE round_id = :'r1' AND type = 'friend_round'), 0,
  'a milestone replaces the ordinary round notification');

-- The follower reads it through the app
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE type = 'milestone' AND round_id = %L$q$, :'r1')), 1,
  'the fan can read their milestone notification');
RESET ROLE;

UPDATE public.notifications SET created_at = created_at - interval '13 hours';


-- ----------------------------------------------------------------------------
-- 2. An ordinary round: mutual follows only
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 96}') ->> 'id' AS r2 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(user_id) FROM public.notifications WHERE round_id = :'r2'),
  ARRAY[:'mutual'::uuid], 'an ordinary round goes to the mutual follow only');
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'r2'),
  'friend_round: mark posted a round: 96 at Torrey Pines Golf Course',
  'friend_round message, with the ALL-CAPS club name tidied');


-- ----------------------------------------------------------------------------
-- 3. Straight after: broke 90 + personal best + course PR. The best one is
--    named; mutual heard from mark under 12 hours ago, so only fan hears.
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 89}') ->> 'id' AS r3 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(a ->> 'type' ORDER BY a ->> 'type')
   FROM public.rounds, jsonb_array_elements(to_jsonb(achievements)) a WHERE id = :'r3'),
  ARRAY['broke_90', 'course_pr', 'personal_best'], '(the stats engine stamped three badges)');
SELECT tests.assert_eq(
  (SELECT array_agg(user_id) FROM public.notifications WHERE round_id = :'r3'),
  ARRAY[:'fan'::uuid], 'rate limit: mutual already heard from mark in the last 12 hours');
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'r3'),
  'milestone: mark broke 90 for the first time at Torrey Pines Golf Course. Send congrats 🎉',
  'breaking 90 beats a personal best');

UPDATE public.notifications SET created_at = created_at - interval '13 hours';


-- ----------------------------------------------------------------------------
-- 4. A nine
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 44, "holes_declared": 9}') ->> 'id' AS r4 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(type || ' to ' || user_id::text || ': ' || message) FROM public.notifications WHERE round_id = :'r4'),
  ARRAY['friend_round to ' || :'mutual' || ': mark posted 9 holes: 44 at Torrey Pines Golf Course'],
  'a nine says "9 holes"');

UPDATE public.notifications SET created_at = created_at - interval '13 hours';


-- ----------------------------------------------------------------------------
-- 5. A personal best (and course PR): the personal best is named
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 87}') ->> 'id' AS r5 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE round_id = :'r5' AND type = 'milestone'
     AND message = 'mark shot a personal best: 87 at Torrey Pines Golf Course'), 2,
  'personal best goes to mutual and fan');

UPDATE public.notifications SET created_at = created_at - interval '13 hours';


-- ----------------------------------------------------------------------------
-- 6. Private and hidden rounds, and rounds played over a week ago: nothing
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 80, "is_private": true}') ->> 'id' AS r_private \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_private'), 0,
  'a private round (even a personal best) tells nobody');

-- (a hidden round can only be inserted by the owner/SQL editor; the app can't set is_deleted)
INSERT INTO public.rounds (user_id, course_id, tee_id, club_name, total_score, holes_declared, played_at, is_deleted)
VALUES (:'mark', :'course', :'course' || '-white', 'Torrey Pines', 81, 18, current_date, true)
RETURNING id AS r_hidden \gset
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_hidden'), 0,
  'a hidden round tells nobody');

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', (:'mark_row'::jsonb - 'played_at')
  || jsonb_build_object('total_score', 99, 'played_at', :'days8')) ->> 'id' AS r_old \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_old'), 0,
  'a round played 8 days ago tells nobody (no flood when typing in old rounds)');

-- Played exactly 7 days ago still counts. By date it is a personal best
-- (beats the 99 from 8 days ago), but mark has posted newer rounds since,
-- so it goes out as an ordinary round: no badge, mutual follows only.
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', (:'mark_row'::jsonb - 'played_at')
  || jsonb_build_object('total_score', 98, 'played_at', :'days7')) ->> 'id' AS r_week \gset
RESET ROLE;
SELECT tests.assert_true(
  (SELECT to_jsonb(achievements) @> '[{"type": "personal_best"}]' FROM public.rounds WHERE id = :'r_week'),
  '(by date, the 7-day-old round is a personal best)');
SELECT tests.assert_eq(
  (SELECT array_agg(type || ' to ' || user_id::text || ': ' || message) FROM public.notifications WHERE round_id = :'r_week'),
  ARRAY['friend_round to ' || :'mutual' || ': mark posted a round: 98 at Torrey Pines Golf Course'],
  'a typed-in older round claims no badge and goes to mutual follows only');

UPDATE public.notifications SET created_at = created_at - interval '13 hours';


-- ----------------------------------------------------------------------------
-- 7. A banned golfer, and a golfer without a username: nothing
-- ----------------------------------------------------------------------------
UPDATE public.profiles SET is_banned = true WHERE id = :'mark';
-- (a banned golfer can't post through the app; the SQL editor still could)
INSERT INTO public.rounds (user_id, course_id, tee_id, club_name, total_score, holes_declared, played_at)
VALUES (:'mark', :'course', :'course' || '-white', 'Torrey Pines', 95, 18, current_date)
RETURNING id AS r_banned \gset
UPDATE public.profiles SET is_banned = false WHERE id = :'mark';
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_banned'), 0,
  'a banned golfer''s round tells nobody');

SELECT tests.create_user('nameless@round.test') AS nameless \gset
UPDATE public.profiles SET username = NULL WHERE id = :'nameless';
INSERT INTO public.follows (follower_id, following_id) VALUES (:'nameless', :'mutual'), (:'mutual', :'nameless');
SELECT tests.login_as(:'nameless');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', (:'mark_row'::jsonb - 'user_id')
  || jsonb_build_object('user_id', :'nameless', 'total_score', 90)) ->> 'id' AS r_nameless \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_nameless'), 0,
  'a golfer without a username tells nobody (the message would start with nothing)');


-- ----------------------------------------------------------------------------
-- 8. Who never heard anything
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE type IN ('milestone', 'friend_round')
     AND user_id IN (:'banfan', :'crush', :'stranger', :'mark')), 0,
  'never: a banned follower, someone mark follows who doesn''t follow back, a stranger, mark himself');


-- ----------------------------------------------------------------------------
-- 9. The other badges, each named in its own words
-- ----------------------------------------------------------------------------
SELECT tests.create_user('birdie@round.test') AS birdie \gset
SELECT tests.create_user('watcher@round.test') AS watcher \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'watcher', :'birdie');

-- Pars are 4,4,3,5,4,4,3,5,4 twice. First: one birdie, bogeys elsewhere (88)
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course', 'tee_id', :'course' || '-white',
  'club_name', 'Torrey Pines', 'holes_declared', 18, 'played_at', :'today', 'total_score', 88,
  'scores_by_hole', '[3,5,4,6,5,5,4,6,5,5,5,4,6,5,5,4,6,5]'::jsonb)) ->> 'id' AS b1 \gset
RESET ROLE;
UPDATE public.notifications SET created_at = created_at - interval '13 hours';

-- Then three birdies and double bogeys (99): worse, but the most birdies yet
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course', 'tee_id', :'course' || '-white',
  'club_name', 'Torrey Pines', 'holes_declared', 18, 'played_at', :'today', 'total_score', 99,
  'scores_by_hole', '[3,3,2,7,6,6,5,7,6,6,6,5,7,6,6,5,7,6]'::jsonb)) ->> 'id' AS b2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'b2'),
  'milestone: birdie made a career-high 3 birdies at Torrey Pines', 'most birdies');
UPDATE public.notifications SET created_at = created_at - interval '13 hours';

-- A course PR elsewhere: 95 at Balboa, then 92 there (not a personal best)
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course2', 'tee_id', :'course2' || '-white',
  'club_name', 'Balboa Park Golf Course', 'holes_declared', 18, 'played_at', :'today',
  'total_score', 95)) ->> 'id' AS b3 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'b3'), 0,
  'an ordinary round: watcher follows birdie but not the other way round, so nothing');
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course2', 'tee_id', :'course2' || '-white',
  'club_name', 'Balboa Park Golf Course', 'holes_declared', 18, 'played_at', :'today',
  'total_score', 92)) ->> 'id' AS b4 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'b4'),
  'milestone: birdie set a new course PR at Balboa Park Golf Course: 92', 'course PR');
UPDATE public.notifications SET created_at = created_at - interval '13 hours';

-- Round #10 (rounds 5-9 are worse and tell the non-mutual watcher nothing)
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course2', 'tee_id', :'course2' || '-white',
  'club_name', 'Balboa Park Golf Course', 'holes_declared', 18, 'played_at', :'today',
  'total_score', 100 + g))
FROM generate_series(1, 5) g;
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE user_id = :'birdie'), 9, '(nine rounds so far)');
UPDATE public.notifications SET created_at = created_at - interval '13 hours';
SELECT tests.login_as(:'birdie');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'birdie', 'course_id', :'course2', 'tee_id', :'course2' || '-white',
  'club_name', 'Balboa Park Golf Course', 'holes_declared', 18, 'played_at', :'today',
  'total_score', 97)) ->> 'id' AS b10 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'b10'),
  'milestone: birdie posted round #10 on Dogleg: 97 at Balboa Park Golf Course', 'round #10');


-- ----------------------------------------------------------------------------
-- 10. The place name
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.dogleg_round_place('THE CLUB AT THE HILLS', 'North'), 'The Club at the Hills',
  'ALL CAPS tidied, small words kept small');
SELECT tests.assert_eq(public.dogleg_round_place('  ', 'Pebble Beach'), 'Pebble Beach', 'course name when no club');
SELECT tests.assert_null(public.dogleg_round_place(NULL, 'Unknown Course'), 'no usable name');
SELECT tests.assert_eq(length(public.dogleg_round_place(repeat('Long Name ', 20), NULL)), 60, 'long names are cut');

SELECT tests.create_user('noname@round.test') AS noname_course \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'noname_course', :'mutual'), (:'mutual', :'noname_course');
SELECT tests.login_as(:'noname_course');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'noname_course', 'played_at', :'today', 'total_score', 101, 'holes_declared', 18)) ->> 'id' AS r_nocourse \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE round_id = :'r_nocourse'),
  'noname posted their first round on Dogleg. Give them a welcome 👋', 'first round with no course');
UPDATE public.notifications SET created_at = created_at - interval '13 hours';
SELECT tests.login_as(:'noname_course');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'noname_course', 'played_at', :'today', 'total_score', 105, 'holes_declared', 18)) ->> 'id' AS r_nocourse2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE round_id = :'r_nocourse2'),
  'noname posted a round: 105', 'no " at ..." without a course');


-- ----------------------------------------------------------------------------
-- 11. At most 500 people per round, mutual follows first
-- ----------------------------------------------------------------------------
SELECT tests.create_user('popular@cap.test') AS popular \gset
SELECT tests.create_user('bestie@cap.test')  AS bestie  \gset
INSERT INTO public.follows (follower_id, following_id)
SELECT tests.create_user('capfan' || g || '@cap.test'), :'popular' FROM generate_series(1, 501) g;
INSERT INTO public.follows (follower_id, following_id) VALUES (:'bestie', :'popular'), (:'popular', :'bestie');

SELECT tests.login_as(:'popular');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'popular', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'played_at', :'today', 'total_score', 90, 'holes_declared', 18)) ->> 'id' AS r_pop \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_pop'), 500,
  '502 followers, 500 notifications');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_pop' AND user_id = :'bestie'), 1,
  'the mutual follow is among them');


-- ----------------------------------------------------------------------------
-- 12. A failing notification never blocks the round
-- ----------------------------------------------------------------------------
CREATE FUNCTION public.test_break_round_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.type IN ('milestone', 'friend_round') THEN
    RAISE EXCEPTION 'notifications are broken today';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER test_break_round_notifications BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.test_break_round_notifications();

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
-- (78: the private 80 from section 6 is mark's best so far, so this is a personal best)
SELECT tests.api_insert('public.rounds', :'mark_row'::jsonb || '{"total_score": 78}') ->> 'id' AS r_broken \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT total_score FROM public.rounds WHERE id = :'r_broken'), 78, 'the round is posted');
SELECT tests.assert_true(
  (SELECT to_jsonb(achievements) @> '[{"type": "personal_best"}]' FROM public.rounds WHERE id = :'r_broken'),
  'with its stats');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r_broken'), 0,
  'and no notifications');
DROP TRIGGER test_break_round_notifications ON public.notifications;
DROP FUNCTION public.test_break_round_notifications();


-- ----------------------------------------------------------------------------
-- 13. The helpers are internal
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.expect_error($q$SELECT public.dogleg_round_place('a', 'b')$q$, '42501');
RESET ROLE;
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_round_social()', 'EXECUTE'),
  'the trigger function is not callable by the app');
SELECT tests.assert_false(has_function_privilege('anon', 'public.dogleg_round_place(text, text)', 'EXECUTE'),
  'nor by signed-out visitors');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_round_backdated(date, timestamptz)', 'EXECUTE')
                          OR has_function_privilege('anon', 'public.dogleg_round_backdated(date, timestamptz)', 'EXECUTE'),
  'the shared "entered after the fact" rule is internal too');


-- ----------------------------------------------------------------------------
-- 14. They disappear while the round is private or hidden, or the golfer is
--     banned (the text names the score and course)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.api_update('public.rounds', '{"is_private": true}', format('id = %L', :'r2')), 1,
  '(mark makes round 2 private)');
SELECT tests.login_as(:'mutual');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE round_id = %L', :'r2')), 0,
  'a round made private: its notification is gone for mutual');
SELECT tests.login_as(:'mark');
SELECT tests.api_update('public.rounds', '{"is_private": false}', format('id = %L', :'r2'));
SELECT tests.login_as(:'mutual');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE round_id = %L', :'r2')), 1,
  'public again: back');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r2'), 1, '(never deleted)');

UPDATE public.rounds SET is_deleted = true WHERE id = :'r5';   -- a moderator hides it
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE round_id = %L', :'r5')), 0,
  'a hidden round: its notification is gone');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.notifications WHERE round_id = %L', :'r3')), 1,
  'the others stay');
RESET ROLE;
UPDATE public.rounds SET is_deleted = false WHERE id = :'r5';

UPDATE public.profiles SET is_banned = true WHERE id = :'mark';
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE actor_id = %L AND type IN ('milestone', 'friend_round')$q$, :'mark')), 0,
  'mark banned: all his round notifications are gone');
SELECT tests.login_as(:'mutual');
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE actor_id = %L AND type = 'follow'$q$, :'mark')), 1,
  'the older kinds are untouched ("mark started following you")');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'mark';
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  $q$SELECT 1 FROM public.notifications WHERE actor_id = %L AND type IN ('milestone', 'friend_round')$q$, :'mark')), 3,
  'unbanned: back (first round, broke 90, personal best)');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 15. rounds.achievements may be json in production (database/README.md
--     step 0): the badges are still read, and the file still re-runs
-- ----------------------------------------------------------------------------
ALTER TABLE public.rounds ALTER COLUMN achievements TYPE json USING to_json(achievements);
\ir ../stats_layer.sql
\ir ../social_growth.sql
SELECT tests.assert_eq(format_type((SELECT atttypid FROM pg_attribute
  WHERE attrelid = 'public.rounds'::regclass AND attname = 'achievements'), NULL), 'json', '(achievements is json now)');

SELECT tests.create_user('jason@round.test') AS jason \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'stranger', :'jason');
SELECT tests.login_as(:'jason');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'jason', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'played_at', :'today', 'total_score', 88, 'holes_declared', 18)) ->> 'id' AS r_json \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ' to ' || user_id::text || ': ' || message FROM public.notifications WHERE round_id = :'r_json'),
  'milestone to ' || :'stranger' || ': jason posted their first round on Dogleg. Give them a welcome 👋',
  'a json achievements column still gives the milestone');
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 16. Rounds entered after the fact first, then a round just played: the
--     first real round still gets the first-round welcome (the stats
--     engine's "first round" badge went to the oldest typed-in round, which
--     reached nobody)
-- ----------------------------------------------------------------------------
SELECT to_char(current_date - 30, 'YYYY-MM-DD') || 'T00:00:00' AS days30 \gset
SELECT to_char(current_date - 20, 'YYYY-MM-DD') || 'T00:00:00' AS days20 \gset
SELECT to_char(current_date - 1, 'YYYY-MM-DD') || 'T00:00:00'  AS days1 \gset
SELECT tests.create_user('rory@round.test') AS rory \gset
SELECT tests.create_user('roryfan@round.test') AS roryfan \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'roryfan', :'rory'), (:'rory', :'roryfan');
SELECT tests.login_as(:'rory');
SET ROLE authenticated;
-- three recent rounds typed in, total only, the way the app saves them
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'rory', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', d, 'total_score', s))
FROM (VALUES (:'days30', 95), (:'days20', 91), (:'days8', 93)) v(d, s);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE actor_id = :'rory' AND round_id IS NOT NULL), 0,
  'rounds entered after the fact tell nobody');
SELECT tests.assert_eq(
  (SELECT r.achievements -> 0 ->> 'type' FROM public.rounds r WHERE r.user_id = :'rory' ORDER BY r.played_at LIMIT 1),
  'first_round', '(the oldest typed-in round has the stats engine''s first-round badge)');
SELECT tests.assert_eq(
  (SELECT handicap_index FROM public.profiles WHERE id = :'rory') IS NOT NULL, true,
  '(three typed-in rounds give a handicap)');

-- the first round just played: the welcome goes to every follower
SELECT tests.login_as(:'rory');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'rory', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', :'days1', 'total_score', 92)) ->> 'id' AS rory_real \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ' to ' || user_id::text || ': ' || message FROM public.notifications WHERE round_id = :'rory_real'),
  'milestone to ' || :'roryfan' || ': rory posted their first round on Dogleg. Give them a welcome 👋',
  'the first round that wasn''t entered after the fact gets the first-round welcome');

-- the next one is an ordinary round again (half a day later)
UPDATE public.notifications SET created_at = created_at - interval '13 hours' WHERE actor_id = :'rory';
SELECT tests.login_as(:'rory');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'rory', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', :'today', 'total_score', 99)) ->> 'id' AS rory_next \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT type || ': ' || message FROM public.notifications WHERE round_id = :'rory_next'),
  'friend_round: rory posted a round: 99 at Torrey Pines',
  '...and only that one: the next round is an ordinary round');

-- played exactly 7 days before it was posted is not "after the fact": a
-- golfer whose only earlier round is that one gets no second welcome
SELECT tests.create_user('sky@round.test') AS sky \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'roryfan', :'sky');
SELECT tests.login_as(:'sky');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'sky', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', :'days7', 'total_score', 97)) ->> 'id' AS sky1 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT message FROM public.notifications WHERE round_id = :'sky1'),
  'sky posted their first round on Dogleg. Give them a welcome 👋', 'played exactly 7 days ago: a real first round');
UPDATE public.notifications SET created_at = created_at - interval '13 hours' WHERE actor_id = :'sky';
SELECT tests.login_as(:'sky');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'sky', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', :'today', 'total_score', 99)) ->> 'id' AS sky2 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'sky2' AND type = 'milestone'), 0,
  '...so the next round is not a second "first round"');

-- ...but only for a new golfer (first 30 days). A golfer who joined long
-- ago and has always logged their rounds late has been in their friends'
-- feeds for months: their first round posted within a week is an ordinary
-- round (or a real badge), not "posted their first round on Dogleg"
SELECT tests.create_user('vet@round.test') AS vet \gset
UPDATE auth.users SET created_at = now() - interval '400 days' WHERE id = :'vet';
UPDATE public.profiles SET created_at = now() - interval '400 days' WHERE id = :'vet';
INSERT INTO public.follows (follower_id, following_id) VALUES (:'roryfan', :'vet'), (:'vet', :'roryfan');
SELECT to_char(current_date - 100, 'YYYY-MM-DD') || 'T00:00:00' AS days100 \gset
SELECT to_char(current_date - 80, 'YYYY-MM-DD') || 'T00:00:00'  AS days80 \gset
SELECT to_char(current_date - 60, 'YYYY-MM-DD') || 'T00:00:00'  AS days60 \gset
SELECT tests.login_as(:'vet');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'vet', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', d, 'total_score', s))
FROM (VALUES (:'days100', 85), (:'days80', 88), (:'days60', 90)) v(d, s);
RESET ROLE;
-- each was posted 10 days after it was played, months ago
UPDATE public.rounds SET created_at = played_at::date + interval '10 days' WHERE user_id = :'vet';
SELECT tests.assert_eq(
  (SELECT bool_and(public.dogleg_round_backdated(played_at::date, created_at)) FROM public.rounds WHERE user_id = :'vet'),
  true, '(vet''s rounds were all entered after the fact)');
SELECT tests.login_as(:'vet');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'vet', 'course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Torrey Pines',
  'holes_declared', 18, 'played_at', :'days1', 'total_score', 95)) ->> 'id' AS vet_real \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT string_agg(type || ': ' || message, ' | ') FROM public.notifications WHERE round_id = :'vet_real'),
  'friend_round: vet posted a round: 95 at Torrey Pines',
  'a golfer who joined 400 days ago gets no "first round" welcome, just the usual note');

-- the rule itself: more than 7 days between playing and posting
SELECT tests.assert_eq(
  ARRAY[public.dogleg_round_backdated('2026-11-22', '2026-11-30 12:00+00'),
        public.dogleg_round_backdated('2026-11-23', '2026-11-30 12:00+00'),
        public.dogleg_round_backdated('2026-11-30', '2026-11-30 12:00+00'),
        public.dogleg_round_backdated('2026-11-23', '2026-11-30 23:30-05')],
  ARRAY[true, false, false, true], 'dogleg_round_backdated: 8 days yes, 7 days no, same day no, by the UTC posting date');
SELECT tests.assert_null(public.dogleg_round_backdated(NULL, now()), 'no date played: unknown');
SELECT tests.logout();
