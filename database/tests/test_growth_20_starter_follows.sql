-- ============================================================================
-- test_growth_20_starter_follows.sql — the welcome screen's "people to
-- follow" and the admin's "Dogleg picks" (social_growth.sql part 2)
-- ============================================================================
-- * get_starter_follows: never the user, people they follow, banned users,
--   accounts without a username, or golfers whose only rounds are private.
-- * Admin picks come first ("Dogleg pick"), then golfers who play within 30
--   miles of the given location ("Plays near you · <club>"), then popular
--   and active golfers. Each has their latest public round.
-- * set_featured_golfers_admin / get_onboarding_settings_admin: admins only;
--   unknown usernames are reported, not stored.
-- ============================================================================

SELECT tests.create_user('newbie@start.test')  AS newbie  \gset
SELECT tests.create_user('pick@start.test')    AS pick    \gset
SELECT tests.create_user('local@start.test')   AS local   \gset
SELECT tests.create_user('popular@start.test') AS popular \gset
SELECT tests.create_user('quiet@start.test')   AS quiet   \gset
SELECT tests.create_user('secret@start.test')  AS secret  \gset
SELECT tests.create_user('banned@start.test')  AS banned  \gset
SELECT tests.create_user('friend@start.test')  AS friend  \gset
SELECT tests.create_user('fan1@start.test')    AS fan1    \gset
SELECT tests.create_user('fan2@start.test')    AS fan2    \gset
SELECT tests.create_user('admin@start.test')   AS admin   \gset
SELECT tests.make_admin(:'admin');
INSERT INTO auth.users (email) VALUES ('nameless@start.test') RETURNING id AS nameless \gset
INSERT INTO public.profiles (id, username) VALUES (:'nameless', NULL);

-- Two courses: one near Austin, TX, one in Maine
SELECT tests.create_course('near-course') AS near_course \gset
SELECT tests.create_course('far-course')  AS far_course  \gset
UPDATE public.clubs SET latitude = 30.30, longitude = -97.75, club_name = 'Lions Municipal'
WHERE club_id = 'club-near-course';
UPDATE public.clubs SET latitude = 44.0, longitude = -70.0 WHERE club_id = 'club-far-course';

-- Rounds (as each golfer, the normal way)
DO $$
DECLARE
  g record;
BEGIN
  FOR g IN SELECT * FROM (VALUES
    ('pick@start.test',    'far-course',  false),
    ('local@start.test',   'near-course', false),
    ('popular@start.test', 'far-course',  false),
    ('quiet@start.test',   'far-course',  false),
    ('secret@start.test',  'near-course', true),
    ('banned@start.test',  'near-course', false),
    ('friend@start.test',  'near-course', false),
    ('nameless@start.test','near-course', false)
  ) AS v(email, course, private) LOOP
    PERFORM tests.login_as(tests.user_id(g.email));
    SET LOCAL ROLE authenticated;
    PERFORM tests.api_insert('public.rounds', jsonb_build_object(
      'user_id', tests.user_id(g.email), 'course_id', g.course, 'club_name', 'Club of ' || g.course,
      'played_at', (now() - interval '2 days')::date::text || 'T00:00:00',
      'total_score', 88, 'is_private', g.private));
    RESET ROLE;
  END LOOP;
END $$;
SELECT tests.logout();

-- Popular gets six reactions/comments from other people
DO $$
DECLARE
  rid uuid := (SELECT id FROM public.rounds WHERE user_id = tests.user_id('popular@start.test') LIMIT 1);
  fan text;
BEGIN
  FOREACH fan IN ARRAY ARRAY['fan1@start.test', 'fan2@start.test', 'local@start.test'] LOOP
    INSERT INTO public.reactions (round_id, user_id, reaction_type) VALUES (rid, tests.user_id(fan), 'fire');
    INSERT INTO public.comments (round_id, user_id, content) VALUES (rid, tests.user_id(fan), 'nice');
  END LOOP;
END $$;

UPDATE public.profiles SET is_banned = true WHERE id = :'banned';
INSERT INTO public.follows (follower_id, following_id) VALUES (:'newbie', :'friend');


-- ----------------------------------------------------------------------------
-- 1. The admin picks golfers (and nobody else can)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.expect_error($q$SELECT public.set_featured_golfers_admin(ARRAY['pick'])$q$, 'P0001', '%Admin access required%');
SELECT tests.expect_error('SELECT public.get_onboarding_settings_admin()', 'P0001', '%Admin access required%');
-- the setting itself is admin-only too
SELECT tests.expect_error($q$SELECT tests.api_insert('public.app_settings',
  '{"key": "onboarding2", "value": {}}')$q$, '42501');
RESET ROLE;

SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT public.set_featured_golfers_admin(ARRAY['@Pick', 'no_such_golfer', 'pick', '']) AS picks \gset
RESET ROLE;
SELECT tests.assert_eq(:'picks'::jsonb -> 'featured' -> 0 ->> 'username', 'pick', 'pick is a Dogleg pick');
SELECT tests.assert_eq(jsonb_array_length(:'picks'::jsonb -> 'featured'), 1, 'once, however often it was typed');
SELECT tests.assert_eq(:'picks'::jsonb -> 'not_found', '["no_such_golfer"]'::jsonb, 'unknown names come back');
SELECT tests.assert_eq((SELECT value -> 'featuredUserIds' FROM public.app_settings WHERE key = 'onboarding'),
  jsonb_build_array(:'pick'::text), 'stored by id');
-- the feed setting is untouched
SELECT tests.assert_not_null((SELECT value ->> 'mode' FROM public.app_settings WHERE key = 'feed'),
  'the feed settings are untouched');


-- ----------------------------------------------------------------------------
-- 2. What a brand-new golfer in Austin is offered
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.get_starter_follows(30.27, -97.74, 20) AS offer \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'username' ORDER BY ord) FROM jsonb_array_elements(:'offer'::jsonb) WITH ORDINALITY AS t(e, ord)),
  ARRAY['pick', 'local', 'popular', 'quiet'],
  'pick, then the local golfer, then the popular one, then the active one');
SELECT tests.assert_eq(:'offer'::jsonb -> 0 ->> 'reason', 'Dogleg pick', 'the pick says so');
SELECT tests.assert_eq(:'offer'::jsonb -> 1 ->> 'reason', 'Plays near you · Club of near-course', 'local, with the club');
SELECT tests.assert_eq(:'offer'::jsonb -> 1 ->> 'reason_type', 'near', 'reason_type near');
SELECT tests.assert_eq(:'offer'::jsonb -> 2 ->> 'reason', 'Popular on Dogleg', 'popular');
SELECT tests.assert_eq((:'offer'::jsonb -> 2 -> 'last_round' ->> 'total_score')::int, 88, 'with their latest round');
SELECT tests.assert_false(:'offer'::jsonb @> jsonb_build_array(jsonb_build_object('username', 'secret')),
  'a golfer with only private rounds is not offered');
SELECT tests.assert_false(:'offer'::jsonb @> jsonb_build_array(jsonb_build_object('username', 'banned')),
  'banned golfers are not offered');
SELECT tests.assert_false(:'offer'::jsonb @> jsonb_build_array(jsonb_build_object('username', 'friend')),
  'someone already followed is not offered');
SELECT tests.assert_false(:'offer'::jsonb @> jsonb_build_array(jsonb_build_object('username', 'newbie')),
  'never yourself');
SELECT tests.assert_false(:'offer'::jsonb @> jsonb_build_array(jsonb_build_object('id', :'nameless'::text)),
  'never an account without a username');

-- Without a location: no "near" reasons
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.get_starter_follows() AS anywhere \gset
SELECT public.get_starter_follows(999, 999, 2) AS bad_place \gset
RESET ROLE;
SELECT tests.assert_false(:'anywhere'::jsonb @> '[{"reason_type": "near"}]'::jsonb, 'no location, no "near"');
SELECT tests.assert_eq(jsonb_array_length(:'bad_place'::jsonb), 2, 'an impossible location is ignored; the limit is kept');

-- A banned pick is not offered, even as a pick
UPDATE public.profiles SET is_banned = true WHERE id = :'pick';
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_false(public.get_starter_follows() @> '[{"username": "pick"}]'::jsonb, 'banned picks are skipped');
RESET ROLE;

-- Junk in the setting doesn't break it
UPDATE public.app_settings SET value = '{"featuredUserIds": ["not-a-uuid", 42, null]}' WHERE key = 'onboarding';
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_true(jsonb_array_length(public.get_starter_follows()) > 0, 'junk ids are ignored');
RESET ROLE;
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_onboarding_settings_admin() -> 'featured', '[]'::jsonb, 'the admin view skips junk too');
RESET ROLE;

-- Signed out: not callable
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.get_starter_follows()', '42501');
RESET ROLE;
SELECT tests.logout();
