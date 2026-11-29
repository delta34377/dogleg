-- ============================================================================
-- test_feed_10_new_golfer_backfill.sql — get_feed_chronological_mixed gives
-- a golfer who follows fewer than 5 people the community's recent rounds
-- (feed_algorithm.sql, 2026-11-29)
-- ============================================================================
-- * Following < 5: recent (30 days) public rounds by others appear, with
--   reason 'Recent on Dogleg', in every admin mode (even 'following').
-- * Never: private rounds, hidden rounds, banned authors, or rounds older
--   than 30 days that are neither popular nor near your courses.
-- * Following >= 5: back to the normal rules (no backfill).
-- ============================================================================

SELECT tests.create_user('newbie@feed.test') AS newbie \gset
SELECT tests.create_user('poster@feed.test') AS poster \gset
SELECT tests.create_user('secret@feed.test') AS secret \gset
SELECT tests.create_user('banned@feed.test') AS banned \gset
SELECT tests.create_course('feed-course') AS course \gset

DO $$
DECLARE
  g record;
BEGIN
  FOR g IN SELECT * FROM (VALUES
    ('poster@feed.test', 'fresh',  false, interval '1 day'),
    ('poster@feed.test', 'stale',  false, interval '60 days'),
    ('secret@feed.test', 'hidden-private', true, interval '1 day'),
    ('banned@feed.test', 'by-banned', false, interval '1 day')
  ) AS v(email, caption, private, age) LOOP
    PERFORM tests.login_as(tests.user_id(g.email));
    SET LOCAL ROLE authenticated;
    PERFORM tests.api_insert('public.rounds', jsonb_build_object(
      'user_id', tests.user_id(g.email), 'course_id', 'feed-course',
      'played_at', (now() - g.age)::date::text || 'T00:00:00',
      'total_score', 90, 'caption', g.caption, 'is_private', g.private));
    RESET ROLE;
  END LOOP;
END $$;
SELECT tests.logout();
-- (created_at is "now" for every row; age the stale one properly)
UPDATE public.rounds SET created_at = now() - interval '60 days' WHERE caption = 'stale';
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';

CREATE FUNCTION pg_temp.feed_captions(p_mode text)
RETURNS text[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(e ->> 'caption' ORDER BY e ->> 'caption'), ARRAY[]::text[])
  FROM jsonb_array_elements(public.get_feed_chronological_mixed(50, 0, p_mode) -> 'rounds') e
$$;
GRANT EXECUTE ON FUNCTION pg_temp.feed_captions(text) TO authenticated;

SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.feed_captions('following'), ARRAY['fresh'],
  'following mode: a new golfer still gets the fresh public round');
SELECT tests.assert_eq(pg_temp.feed_captions('mixed'), ARRAY['fresh'], 'mixed mode too');
SELECT tests.assert_eq(pg_temp.feed_captions('discover'), ARRAY['fresh'], 'discover mode too');
SELECT tests.assert_eq(
  (SELECT e ->> 'reason' FROM jsonb_array_elements(public.get_feed_chronological_mixed(50, 0, 'following') -> 'rounds') e),
  'Recent on Dogleg', 'with the reason chip');
RESET ROLE;

-- Following 5 golfers: no more backfill (poster's round now shows as a follow)
DO $$
DECLARE
  i int;
  uid uuid;
BEGIN
  INSERT INTO public.follows (follower_id, following_id)
  VALUES (tests.user_id('newbie@feed.test'), tests.user_id('poster@feed.test'));
  FOR i IN 1..4 LOOP
    uid := tests.create_user(format('friend%s@feed.test', i));
    INSERT INTO public.follows (follower_id, following_id) VALUES (tests.user_id('newbie@feed.test'), uid);
  END LOOP;
END $$;

-- someone not followed posts a fresh round
SELECT tests.create_user('other@feed.test') AS other \gset
SELECT tests.login_as(:'other');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'other', 'course_id', :'course',
  'played_at', now()::date::text || 'T00:00:00', 'total_score', 95, 'caption', 'not-followed'));
RESET ROLE;

SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.feed_captions('following'), ARRAY['fresh', 'stale'],
  'following 5: only followed golfers in following mode');
SELECT tests.assert_false('not-followed' = ANY (pg_temp.feed_captions('mixed')),
  'following 5: no backfill in mixed mode either');
RESET ROLE;
SELECT tests.logout();
