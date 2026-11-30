-- ============================================================================
-- test_growth_92_invite_channels.sql — growth_tracking.sql parts 1-3
-- ============================================================================
-- * referrals.channel: only the allowed channels are ever stored; anything
--   else becomes NULL through the functions, and a direct write is refused
--   by the CHECK.
-- * accept_invite(username, channel) records the channel. The old
--   accept_invite(username) still works and is not ambiguous (the two-part
--   version has no default), both by position and by name.
-- * claim_signup_invite(): applies the invite saved in the caller's OWN
--   sign-up details, with accept_invite's rules, at most once (unfollowing
--   later sticks); garbage in the sign-up details is ignored; accounts over
--   30 days get "expired"; an invite already recorded wins.
-- * Grants: anon can call none of it; the internal helpers are not callable
--   from the app.
-- * Re-running growth_tracking.sql (and social_growth.sql before it) with
--   data in place keeps the channels and both accept_invite versions.
-- ============================================================================

SELECT tests.create_user('inviter@chan.test') AS inviter \gset
SELECT tests.create_user('other@chan.test')   AS other   \gset
SELECT tests.create_user('newbie@chan.test')  AS newbie  \gset
SELECT tests.create_user('plain@chan.test')   AS plain   \gset
SELECT tests.create_user('junk@chan.test')    AS junk    \gset
SELECT tests.create_user('named@chan.test')   AS named   \gset


-- ----------------------------------------------------------------------------
-- 1. The two versions of accept_invite, and no ambiguity
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc WHERE proname = 'accept_invite' AND pronamespace = 'public'::regnamespace),
  2::bigint, 'accept_invite(text) and accept_invite(text, text)');
SELECT tests.assert_eq(
  (SELECT max(pronargdefaults) FROM pg_proc WHERE proname = 'accept_invite' AND pronamespace = 'public'::regnamespace),
  0::smallint, 'neither version has a default (a default would make the one-part call ambiguous)');

-- The one-part call, by position: still works, no channel
SELECT tests.login_as(:'plain');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter') ->> 'status', 'followed', 'accept_invite(username) still works');
RESET ROLE;
SELECT tests.assert_null((SELECT channel FROM public.referrals WHERE invitee_id = :'plain'), 'no channel from the old call');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'plain' AND following_id = :'inviter'),
  1::bigint, 'and the follow is made');

-- By name, the way PostgREST calls it ({"p_inviter_username": ...})
SELECT tests.login_as(:'named');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite(p_inviter_username => 'inviter') ->> 'status', 'followed',
  'the one-part call by name is not ambiguous');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. The channel is stored, and only an allowed one
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.accept_invite(p_inviter_username => 'Inviter', p_channel => 'recap') AS result \gset
RESET ROLE;
SELECT tests.assert_eq(:'result'::jsonb ->> 'status', 'followed', 'recorded with a channel');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'newbie'), 'recap', 'channel recap stored');
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE user_id = :'inviter' AND actor_id = :'newbie' AND type = 'invite_joined'),
  'newbie joined Dogleg from your invite. Follow them back?', 'the same notification as before');

-- A later invite never rewrites the first one's channel
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('other', 'card') ->> 'status', 'already_recorded', 'already recorded');
RESET ROLE;
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'newbie'), 'recap', 'still recap');
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'newbie'), :'inviter'::uuid, 'still the first inviter');

-- Garbage channels are dropped, never stored and never an error
DO $garbage$
DECLARE
  v_channel text;
  v_user uuid;
  i int := 0;
BEGIN
  FOREACH v_channel IN ARRAY ARRAY['<script>', 'recap?x=1', 'nope', repeat('a', 5000), '', ' ', 'rec ap'] LOOP
    i := i + 1;
    v_user := tests.create_user('garbage' || i || '@chan.test');
    PERFORM tests.login_as(v_user);
    -- (as the definer would see it; the role switch is done by the script
    -- for the other checks, here the function's own rules are what matter)
    IF public.accept_invite('inviter', v_channel) ->> 'status' <> 'followed' THEN
      RAISE EXCEPTION 'ASSERTION FAILED: a garbage channel stopped the invite (%)', left(v_channel, 20);
    END IF;
    IF (SELECT channel FROM public.referrals WHERE invitee_id = v_user) IS NOT NULL THEN
      RAISE EXCEPTION 'ASSERTION FAILED: garbage channel % was stored', left(v_channel, 20);
    END IF;
  END LOOP;
  PERFORM tests.logout();
END $garbage$;

-- NULL channel, and letter case / spaces are tidied
SELECT tests.create_user('upper@chan.test') AS upper \gset
SELECT tests.login_as(:'upper');
SET ROLE authenticated;
SELECT public.accept_invite('inviter', ' PostRound ');
RESET ROLE;
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'upper'), 'postround', 'case and spaces tidied');

SELECT tests.create_user('nullch@chan.test') AS nullch \gset
SELECT tests.login_as(:'nullch');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter', NULL) ->> 'status', 'followed', 'a NULL channel is fine');
RESET ROLE;

-- Every allowed channel is accepted
DO $allowed$
DECLARE
  v_channel text;
  v_user uuid;
BEGIN
  FOREACH v_channel IN ARRAY ARRAY['welcome', 'profile', 'search', 'feed', 'card', 'recap',
                                   'partner', 'share', 'postround', 'crew', 'newsletter'] LOOP
    v_user := tests.create_user('ok_' || v_channel || '@chan.test');
    PERFORM tests.login_as(v_user);
    PERFORM public.accept_invite('inviter', v_channel);
    IF (SELECT channel FROM public.referrals WHERE invitee_id = v_user) IS DISTINCT FROM v_channel THEN
      RAISE EXCEPTION 'ASSERTION FAILED: channel % was not stored', v_channel;
    END IF;
  END LOOP;
  PERFORM tests.logout();
END $allowed$;

-- The CHECK stops a bad channel even from the database owner
SELECT tests.create_user('direct@chan.test') AS direct_user \gset
SELECT tests.expect_error(format($q$INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (%L, %L, 'bogus')$q$,
  :'direct_user', :'inviter'), '23514');

-- The same rules as before for the two-part version
SELECT tests.login_as(:'inviter');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter', 'feed') ->> 'status', 'self', 'not yourself');
SELECT tests.assert_eq(public.accept_invite('nobody_here', 'feed') ->> 'status', 'not_found', 'unknown username');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 3. Who may call what
-- ----------------------------------------------------------------------------
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error($q$SELECT public.accept_invite('inviter', 'recap')$q$, '42501');
SELECT tests.expect_error($q$SELECT public.accept_invite('inviter')$q$, '42501');
SELECT tests.expect_error($q$SELECT public.claim_signup_invite()$q$, '42501');
RESET ROLE;

SELECT tests.assert_true(has_function_privilege('authenticated', 'public.accept_invite(text, text)', 'EXECUTE'), 'signed-in golfers: accept_invite(username, channel)');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.accept_invite(text)', 'EXECUTE'), 'signed-in golfers: accept_invite(username)');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.claim_signup_invite()', 'EXECUTE'), 'signed-in golfers: claim_signup_invite');
SELECT tests.assert_false(has_function_privilege('anon', 'public.accept_invite(text, text)', 'EXECUTE'), 'not anon');
SELECT tests.assert_false(has_function_privilege('anon', 'public.claim_signup_invite()', 'EXECUTE'), 'not anon');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_accept_invite(text, text)', 'EXECUTE'), 'the rules helper is internal');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_invite_channel(text)', 'EXECUTE'), 'the channel helper is internal');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_meta_username(jsonb)', 'EXECUTE'), 'the username helper is internal');

-- A signed-in golfer still can't write referrals (or their channel) directly
SELECT tests.login_as(:'direct_user');
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.referrals',
  jsonb_build_object('invitee_id', %L, 'inviter_id', %L, 'channel', 'recap'))$q$, :'direct_user', :'inviter'), '42501');
-- (no one can change a stored channel)
SELECT tests.expect_error(format($q$UPDATE public.referrals SET channel = 'crew' WHERE invitee_id = %L$q$, :'newbie'), '42501');
RESET ROLE;
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'newbie'), 'recap', 'still recap');


-- ----------------------------------------------------------------------------
-- 4. claim_signup_invite: the invite saved in the sign-up details
-- ----------------------------------------------------------------------------
SELECT tests.create_user('emailer@chan.test') AS emailer \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data
  || '{"invited_by": "Inviter", "invite_channel": "card"}'::jsonb WHERE id = :'emailer';

SELECT tests.login_as(:'emailer');
SET ROLE authenticated;
SELECT public.claim_signup_invite() AS claimed \gset
RESET ROLE;
SELECT tests.assert_eq(:'claimed'::jsonb ->> 'status', 'followed', 'the saved invite is applied');
SELECT tests.assert_eq(:'claimed'::jsonb -> 'inviter' ->> 'username', 'inviter', 'matched case-insensitively');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'emailer'), 'card', 'with its channel');
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'emailer'), :'inviter'::uuid, 'for the right inviter');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'emailer' AND following_id = :'inviter'),
  1::bigint, 'the new golfer follows the inviter');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'inviter' AND following_id = :'emailer'),
  0::bigint, 'the inviter is not made to follow back');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'inviter' AND actor_id = :'emailer' AND type = 'invite_joined'),
  1::bigint, 'one "joined from your invite" notification');

-- Only once: a second claim does nothing, and unfollowing sticks
DELETE FROM public.follows WHERE follower_id = :'emailer' AND following_id = :'inviter';
SELECT tests.login_as(:'emailer');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'already_recorded', 'a second claim is a no-op');
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'already_recorded', '...every time');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'emailer' AND following_id = :'inviter'),
  0::bigint, 'an unfollow after the claim sticks');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'inviter' AND actor_id = :'emailer' AND type = 'invite_joined'),
  1::bigint, 'still one notification');

-- Only for the caller: someone else's claim reads their own sign-up details
SELECT tests.create_user('bystander@chan.test') AS bystander \gset
SELECT tests.login_as(:'bystander');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'none', 'no invite in my own sign-up details');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'bystander'), 0::bigint, 'nobody followed');
SELECT tests.assert_eq((SELECT count(*) FROM public.referrals WHERE invitee_id = :'bystander'), 0::bigint, 'nothing recorded');

-- An invite already recorded by accept_invite (the browser had it) wins:
-- a different name in the sign-up details is not followed
SELECT tests.create_user('both@chan.test') AS both_ways \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"invited_by": "other"}'::jsonb WHERE id = :'both_ways';
SELECT tests.login_as(:'both_ways');
SET ROLE authenticated;
SELECT public.accept_invite('inviter', 'share');
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'already_recorded', 'the browser''s invite was recorded first');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'both_ways' AND following_id = :'other'),
  0::bigint, 'the sign-up details inviter is not followed');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'both_ways'), 'share', 'the first channel stays');

-- Garbage in the sign-up details is ignored
DO $junk$
DECLARE
  v_meta jsonb;
  v_user uuid;
  i int := 0;
BEGIN
  FOREACH v_meta IN ARRAY ARRAY[
    '{"invited_by": "<script>"}', '{"invited_by": "ab"}', '{"invited_by": "inviter\n"}',
    '{"invited_by": "in viter"}', '{"invited_by": 42}', '{"invited_by": ["inviter"]}',
    '{"invited_by": {"username": "inviter"}}', '{"invited_by": null}', '{"invited_by": true}',
    '{"invite_channel": "recap"}', '{}', 'null', '"inviter"', '["inviter"]'
  ]::jsonb[] LOOP
    i := i + 1;
    v_user := tests.create_user('junkmeta' || i || '@chan.test');
    UPDATE auth.users SET raw_user_meta_data = v_meta WHERE id = v_user;
    PERFORM tests.login_as(v_user);
    IF public.claim_signup_invite() ->> 'status' <> 'none' THEN
      RAISE EXCEPTION 'ASSERTION FAILED: sign-up details % were used', v_meta;
    END IF;
    IF EXISTS (SELECT 1 FROM public.follows WHERE follower_id = v_user)
       OR EXISTS (SELECT 1 FROM public.referrals WHERE invitee_id = v_user) THEN
      RAISE EXCEPTION 'ASSERTION FAILED: sign-up details % changed something', v_meta;
    END IF;
  END LOOP;
  -- No sign-up details at all
  v_user := tests.create_user('nometa@chan.test');
  UPDATE auth.users SET raw_user_meta_data = NULL WHERE id = v_user;
  PERFORM tests.login_as(v_user);
  IF public.claim_signup_invite() ->> 'status' <> 'none' THEN
    RAISE EXCEPTION 'ASSERTION FAILED: empty sign-up details were used';
  END IF;
  PERFORM tests.logout();
END $junk$;

-- A garbage channel next to a real username: the invite works, no channel
SELECT tests.create_user('badchan@chan.test') AS badchan \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data
  || '{"invited_by": "inviter", "invite_channel": "<b>recap</b>"}'::jsonb WHERE id = :'badchan';
SELECT tests.login_as(:'badchan');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'followed', 'a real username with a bad channel still works');
RESET ROLE;
SELECT tests.assert_null((SELECT channel FROM public.referrals WHERE invitee_id = :'badchan'), 'the bad channel is not stored');

-- accept_invite's rules: yourself, unknown, banned
SELECT tests.create_user('selfie@chan.test') AS selfie \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"invited_by": "selfie"}'::jsonb WHERE id = :'selfie';
SELECT tests.create_user('ghosted@chan.test') AS ghosted \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"invited_by": "nobody_here"}'::jsonb WHERE id = :'ghosted';
SELECT tests.create_user('banned@chan.test') AS banned \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"invited_by": "inviter"}'::jsonb WHERE id = :'banned';
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';
SELECT tests.login_as(:'selfie');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'self', 'not yourself');
SELECT tests.login_as(:'ghosted');
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'not_found', 'unknown inviter');
SELECT tests.login_as(:'banned');
SELECT tests.expect_error($q$SELECT public.claim_signup_invite()$q$, '42501');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id IN (:'selfie', :'ghosted', :'banned')),
  0::bigint, 'none of them followed anyone');

-- Over 30 days old: expired, nothing done (the invite is stale)
SELECT tests.create_user('oldtimer@chan.test') AS oldtimer \gset
UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"invited_by": "inviter", "invite_channel": "recap"}'::jsonb,
                      created_at = now() - interval '31 days' WHERE id = :'oldtimer';
SELECT tests.login_as(:'oldtimer');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_invite() ->> 'status', 'expired', 'an old account''s saved invite has expired');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'oldtimer'), 0::bigint, 'no follow');
SELECT tests.assert_eq((SELECT count(*) FROM public.referrals WHERE invitee_id = :'oldtimer'), 0::bigint, 'no referral');

-- Signed out: refused
SELECT tests.logout();
SELECT tests.expect_error($q$SELECT public.claim_signup_invite()$q$, '42501');


-- ----------------------------------------------------------------------------
-- 5. Re-running with data in place
-- ----------------------------------------------------------------------------
RESET ROLE;
\ir ../social_growth.sql
\ir ../growth_tracking.sql
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'newbie'), 'recap', 'channels survive a re-run');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'emailer'), 'card', 'claimed channels too');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc WHERE proname = 'accept_invite' AND pronamespace = 'public'::regnamespace),
  2::bigint, 'still exactly two versions');

SELECT tests.create_user('rerun1@chan.test') AS rerun1 \gset
SELECT tests.create_user('rerun2@chan.test') AS rerun2 \gset
SELECT tests.login_as(:'rerun1');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('inviter') ->> 'status', 'followed', 'one-part version after re-runs');
SELECT tests.login_as(:'rerun2');
SELECT tests.assert_eq(public.accept_invite('inviter', 'feed') ->> 'status', 'followed', 'two-part version after re-runs');
RESET ROLE;
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'rerun2'), 'feed', 'channel stored after re-runs');
SELECT tests.assert_false(has_function_privilege('anon', 'public.accept_invite(text, text)', 'EXECUTE'), 'still not anon after re-runs');
SELECT tests.assert_false(has_function_privilege('anon', 'public.accept_invite(text)', 'EXECUTE'), 'still not anon after re-runs');
SELECT tests.logout();
