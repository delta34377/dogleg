-- ============================================================================
-- test_growth_30_referrals.sql — invite tracking (social_growth.sql part 3)
-- ============================================================================
-- * accept_invite: the new golfer follows the inviter, the referral is
--   recorded once, and the inviter gets ONE "joined from your invite. Follow
--   them back?" notification (not also "started following you"). The
--   inviter is never made to follow anyone: an invite link is just a
--   username, so any new account could name any golfer (section 2c).
-- * Only accounts under 30 days old are recorded as referrals (an old
--   account opening a link just follows). Not yourself, not banned, not an
--   unknown username; a banned new account can't use it.
-- * referrals can't be written directly; get_referral_stats shows a count
--   to anyone and the names only to the inviter.
-- ============================================================================

SELECT tests.create_user('inviter@ref.test') AS inviter \gset
SELECT tests.create_user('newbie@ref.test')  AS newbie  \gset
SELECT tests.create_user('second@ref.test')  AS second  \gset
SELECT tests.create_user('oldie@ref.test')   AS oldie   \gset
SELECT tests.create_user('stranger@ref.test') AS stranger \gset
UPDATE auth.users SET created_at = now() - interval '90 days' WHERE id = :'oldie';


-- ----------------------------------------------------------------------------
-- 1. Nobody writes referrals directly
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.referrals',
  jsonb_build_object('invitee_id', %L, 'inviter_id', %L))$q$, :'stranger', :'inviter'), '42501', '%permission denied%');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. A new golfer accepts the invite
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.accept_invite('Inviter') AS result \gset
RESET ROLE;

SELECT tests.assert_eq(:'result'::jsonb ->> 'status', 'followed', 'recorded');
SELECT tests.assert_eq(:'result'::jsonb -> 'inviter' ->> 'username', 'inviter', 'matched case-insensitively');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'newbie' AND following_id = :'inviter'),
  1::bigint, 'the new golfer follows the inviter');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'inviter' AND following_id = :'newbie'),
  0::bigint, 'the inviter is not made to follow them back (that is their own choice)');
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'newbie'), :'inviter'::uuid,
  'the referral is recorded');
SELECT tests.assert_eq(
  (SELECT array_agg(type ORDER BY type) FROM public.notifications WHERE user_id = :'inviter' AND actor_id = :'newbie'),
  ARRAY['invite_joined'], 'the inviter gets one "joined from your invite" notification');
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE user_id = :'inviter' AND type = 'invite_joined'),
  'newbie joined Dogleg from your invite. Follow them back?', 'with a readable message that offers the follow-back');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'newbie' AND actor_id = :'inviter'),
  0::bigint, 'the new golfer gets no "started following you" (nobody followed them)');

-- Again (another device, a retry): nothing new
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter') ->> 'status', 'already_recorded', 'a second call is a no-op');
-- and a different inviter can't take over the referral
SELECT tests.assert_eq(public.accept_invite('stranger') ->> 'status', 'already_recorded', 'first inviter keeps it');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'inviter' AND type = 'invite_joined'),
  1::bigint, 'still one notification');
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'newbie'), :'inviter'::uuid,
  'still the first inviter');


-- ----------------------------------------------------------------------------
-- 2b. The welcome screen offers the inviter's golf circle first
--     (get_starter_follows: golfers the inviter follows who follow them back)
-- ----------------------------------------------------------------------------
SELECT tests.create_user('buddy@ref.test')   AS buddy   \gset
SELECT tests.create_user('oneway@ref.test')  AS oneway  \gset
INSERT INTO public.follows (follower_id, following_id) VALUES
  (:'inviter', :'buddy'), (:'buddy', :'inviter'),   -- mutual: the circle
  (:'oneway', :'inviter');                          -- follows the inviter, not followed back
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.get_starter_follows() AS offer \gset
RESET ROLE;
SELECT tests.assert_eq(:'offer'::jsonb -> 0 ->> 'username', 'buddy', 'the inviter''s friend comes first');
SELECT tests.assert_eq(:'offer'::jsonb -> 0 ->> 'reason', 'Friends with @inviter', 'named after the inviter');
SELECT tests.assert_eq(:'offer'::jsonb -> 0 ->> 'reason_type', 'circle', 'reason_type circle');
SELECT tests.assert_false(:'offer'::jsonb @> '[{"username": "oneway"}]'::jsonb,
  'someone the inviter doesn''t follow back is not in the circle');
SELECT tests.assert_false(:'offer'::jsonb @> '[{"username": "inviter"}]'::jsonb,
  'the inviter is already followed, so not offered');
UPDATE public.profiles SET is_banned = true WHERE id = :'buddy';
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_false(public.get_starter_follows() @> '[{"username": "buddy"}]'::jsonb, 'banned friends are not offered');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'buddy';


-- ----------------------------------------------------------------------------
-- 2c. Naming a golfer who never sent you anything gets you nothing from them
--     (an invite link is just /join/<username>, so this is what a throwaway
--     account would do to make a well-known golfer follow it)
-- ----------------------------------------------------------------------------
SELECT tests.create_user('spammer@ref.test')  AS spammer  \gset
SELECT tests.create_user('famous@ref.test')   AS famous   \gset
SELECT tests.create_user('realnew@ref.test')  AS realnew  \gset
SELECT tests.login_as(:'spammer');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('famous') ->> 'status', 'followed', 'the spammer can still follow famous');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'famous' AND following_id = :'spammer'),
  0::bigint, 'famous is not made to follow the spammer');
-- A real friend of famous joins from famous's link: the spammer is not
-- offered as "Friends with @famous"
SELECT tests.login_as(:'realnew');
SET ROLE authenticated;
SELECT public.accept_invite('famous');
SELECT tests.assert_false(public.get_starter_follows() @> '[{"username": "spammer"}]'::jsonb,
  'the spammer is not in famous''s circle on the next golfer''s welcome screen');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 3. The cases that record nothing
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'oldie');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter') ->> 'status', 'too_old', 'an old account is not a referral');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'oldie' AND following_id = :'inviter'),
  1::bigint, '...but still follows the inviter');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'inviter' AND following_id = :'oldie'),
  0::bigint, '...and is not followed back');
SELECT tests.assert_eq((SELECT count(*) FROM public.referrals WHERE invitee_id = :'oldie'), 0::bigint, 'no referral');

SELECT tests.login_as(:'inviter');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter') ->> 'status', 'self', 'not yourself');
SELECT tests.assert_eq(public.accept_invite('nobody_here') ->> 'status', 'not_found', 'unknown username');
SELECT tests.assert_eq(public.accept_invite(NULL) ->> 'status', 'not_found', 'no username');
RESET ROLE;

UPDATE public.profiles SET is_banned = true WHERE id = :'stranger';
SELECT tests.login_as(:'second');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('stranger') ->> 'status', 'not_found', 'a banned inviter is not found');
SELECT tests.login_as(:'stranger');
SELECT tests.expect_error($q$SELECT public.accept_invite('inviter')$q$, '42501');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'stranger';

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error($q$SELECT public.accept_invite('inviter')$q$, '42501');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 4. The count
-- ----------------------------------------------------------------------------
-- The inviter already follows this one: no "Follow them back?"
INSERT INTO public.follows (follower_id, following_id) VALUES (:'inviter', :'second');
SELECT tests.login_as(:'second');
SET ROLE authenticated;
SELECT public.accept_invite('inviter');
SELECT tests.assert_eq(public.get_referral_stats(:'inviter') , '{"count": 2}'::jsonb,
  'anyone sees the count, not the names');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE user_id = :'inviter' AND actor_id = :'second' AND type = 'invite_joined'),
  'second joined Dogleg from your invite', 'already followed: no "Follow them back?"');

SELECT tests.login_as(:'inviter');
SET ROLE authenticated;
SELECT public.get_referral_stats() AS mine \gset
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.referrals'), 2::bigint, 'the inviter can read their referrals');
RESET ROLE;
SELECT tests.assert_eq((:'mine'::jsonb ->> 'count')::int, 2, 'two golfers brought in');
SELECT tests.assert_eq(:'mine'::jsonb -> 'recent' -> 0 ->> 'username', 'second', 'newest first, by name');

SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.referrals'), 0::bigint, 'others can''t read them');
RESET ROLE;
SELECT tests.logout();
