-- ============================================================================
-- test_claim_50_notification_switches.sql — switching notifications off
-- (claim_links.sql part 3: notification_prefs, set_notification_pref and
-- the check before every notification)
-- ============================================================================
-- * set_notification_pref: signed-in golfers only; known kinds only (any
--   letter case), on or off required; returns the kinds now off, sorted.
--   Golfers read only their own switches and can't write them directly.
-- * Each kind switched off is never written, whichever path writes it:
--   reaction, comment and follow (notifications_hardening.sql triggers),
--   friend_round and milestone (the round trigger), mention and reply (the
--   comment trigger), partner_tag (set_round_partners), invite_joined
--   (accept_invite), and anything else written straight into the table
--   (welcome, leaderboard). "all" switches every kind off. Switching a kind
--   back on lets it through again (the dedup rules see nothing to skip).
--   One golfer's switches never affect anyone else.
-- * dogleg_notify says whether it really wrote the notification; with
--   "Playing partners" off, link_partner_round keeps the "posted a round"
--   note (it is only taken back when "logged their score" really went out).
-- * The check never raises: even with its table gone, notifications (and
--   the comment they are about) still go through.
-- ============================================================================

SELECT tests.create_user('olly@prefs.test') AS olly \gset
SELECT tests.create_user('carl@prefs.test') AS carl \gset
SELECT tests.create_user('mia@prefs.test')  AS mia  \gset
SELECT tests.create_user('rita@prefs.test') AS rita \gset
SELECT tests.create_user('fan@prefs.test')  AS fan  \gset
SELECT tests.create_course('rancho') AS course \gset
-- olly <-> fan (friends), rita -> olly
INSERT INTO public.follows (follower_id, following_id) VALUES (:'olly', :'fan'), (:'fan', :'olly'), (:'rita', :'olly');
DELETE FROM public.notifications;

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00' AS today \gset
SELECT jsonb_build_object('course_id', :'course', 'club_name', 'Rancho Park', 'holes_declared', 18,
                          'played_at', :'today') AS base \gset

SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'olly', 'total_score', 84)) ->> 'id' AS r \gset
RESET ROLE;
-- rita commented on olly's round before
SELECT tests.login_as(:'rita');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'rita', 'round_id', :'r', 'content', 'Nice one'));
RESET ROLE;
DELETE FROM public.notifications;

CREATE FUNCTION pg_temp.notes(p_user uuid, p_type text) RETURNS bigint
LANGUAGE sql AS $$ SELECT count(*) FROM public.notifications WHERE user_id = p_user AND type = p_type $$;


-- ----------------------------------------------------------------------------
-- 1. set_notification_pref
-- ----------------------------------------------------------------------------
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error($q$SELECT public.set_notification_pref('comment', false)$q$, '42501', 'Sign in first');
RESET ROLE;

SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.expect_error($q$SELECT public.set_notification_pref('likes', false)$q$, '22023', 'Unknown notification type');
SELECT tests.expect_error($q$SELECT public.set_notification_pref(NULL, false)$q$, '22023', 'Unknown notification type');
SELECT tests.expect_error($q$SELECT public.set_notification_pref('comment', NULL)$q$, '22023');
SELECT tests.assert_eq(public.set_notification_pref(' Comment ', false), '{"off": ["comment"]}'::jsonb,
  'switching comments off (any letter case, spaces ignored)');
SELECT tests.assert_eq(public.set_notification_pref('reaction', false), '{"off": ["comment", "reaction"]}'::jsonb,
  '...and reactions: the kinds now off, sorted');
SELECT tests.assert_eq(public.set_notification_pref('reaction', false), '{"off": ["comment", "reaction"]}'::jsonb,
  'switching off twice is fine');
SELECT tests.assert_eq(public.set_notification_pref('follow', true), '{"off": ["comment", "reaction"]}'::jsonb,
  'switching on a kind that is on is fine');
SELECT tests.assert_eq(tests.query_count('SELECT * FROM public.notification_prefs'), 2, 'olly reads his own two switches');
SELECT tests.expect_error(format($q$INSERT INTO public.notification_prefs (user_id, type) VALUES (%L, 'follow')$q$, :'olly'),
  '42501', '%permission denied%');
SELECT tests.expect_error('UPDATE public.notification_prefs SET off = false', '42501', '%permission denied%');
SELECT tests.expect_error('DELETE FROM public.notification_prefs', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count('SELECT * FROM public.notification_prefs'), 0, 'carl can''t see olly''s switches');
RESET ROLE;
UPDATE public.notification_prefs SET updated_at = now() - interval '1 day' WHERE user_id = :'olly';
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('comment', false);
RESET ROLE;
SELECT tests.assert_true((SELECT updated_at > now() - interval '1 minute' FROM public.notification_prefs
                          WHERE user_id = :'olly' AND type = 'comment'), '(the time it was switched is kept up to date)');


-- ----------------------------------------------------------------------------
-- 2. reaction and comment (notifications_hardening.sql's trigger)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.reactions', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'reaction_type', 'fire'));
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'content', 'Great round'));
RESET ROLE;
SELECT tests.assert_eq(ARRAY[pg_temp.notes(:'olly', 'reaction'), pg_temp.notes(:'olly', 'comment')], ARRAY[0, 0]::bigint[],
  'olly switched reactions and comments off: neither is written');
SELECT tests.assert_eq((SELECT count(*) FROM public.reactions WHERE round_id = :'r'), 1, '(the reaction itself is there)');
SELECT tests.assert_eq((SELECT count(*) FROM public.comments WHERE round_id = :'r'), 2, '(and the comment)');
SELECT tests.assert_eq(pg_temp.notes(:'rita', 'reply'), 1, 'rita, who didn''t switch anything off, hears about the reply');

SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_notification_pref('reaction', true), '{"off": ["comment"]}'::jsonb, 'reactions back on');
SELECT public.set_notification_pref('comment', true);
RESET ROLE;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.reactions', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'reaction_type', 'clap'));
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'content', 'Really great'));
RESET ROLE;
SELECT tests.assert_eq(ARRAY[pg_temp.notes(:'olly', 'reaction'), pg_temp.notes(:'olly', 'comment')], ARRAY[1, 1]::bigint[],
  'switched back on: the next reaction and comment come through');


-- ----------------------------------------------------------------------------
-- 3. follow
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('follow', false);
RESET ROLE;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'carl', 'following_id', :'olly'));
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'olly', 'follow'), 0, 'follows off: no "started following you"');
SELECT tests.assert_eq((SELECT follower_count FROM public.profiles WHERE id = :'olly'), 3, '(the follow itself counts)');
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('follow', true);
RESET ROLE;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.exec_count(format('DELETE FROM public.follows WHERE follower_id = %L AND following_id = %L', :'carl', :'olly'));
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'carl', 'following_id', :'olly'));
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'olly', 'follow'), 1, 'back on: the next follow is told');


-- ----------------------------------------------------------------------------
-- 4. mention and reply (social_growth.sql's comment trigger)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT public.set_notification_pref('mention', false);
RESET ROLE;
SELECT tests.login_as(:'rita');
SET ROLE authenticated;
SELECT public.set_notification_pref('reply', false);
RESET ROLE;
DELETE FROM public.notifications WHERE user_id = :'rita';
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'content', 'Look @mia'));
RESET ROLE;
SELECT tests.assert_eq(ARRAY[pg_temp.notes(:'mia', 'mention'), pg_temp.notes(:'rita', 'reply')], ARRAY[0, 0]::bigint[],
  'mentions off (mia) and replies off (rita): neither is written');
SELECT tests.login_as(:'mia');
SET ROLE authenticated;
SELECT public.set_notification_pref('mention', true);
RESET ROLE;
SELECT tests.login_as(:'rita');
SET ROLE authenticated;
SELECT public.set_notification_pref('reply', true);
RESET ROLE;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'content', 'Again @mia'));
RESET ROLE;
SELECT tests.assert_eq(ARRAY[pg_temp.notes(:'mia', 'mention'), pg_temp.notes(:'rita', 'reply')], ARRAY[1, 1]::bigint[],
  'back on: the next mention and reply come through (no "already told" rule kicks in)');


-- ----------------------------------------------------------------------------
-- 5. friend_round / milestone (the round trigger) and partner_tag
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT public.set_notification_pref('friend_round', false);
SELECT public.set_notification_pref('milestone', false);
SELECT public.set_notification_pref('partner_tag', false);
RESET ROLE;
DELETE FROM public.notifications WHERE user_id = :'fan';
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'olly', 'total_score', 86)) ->> 'id' AS r2 \gset
SELECT public.set_round_partners(:'r2', ARRAY[:'fan']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'fan'), 0,
  'fan switched friends'' rounds and playing partners off: nothing about olly''s round or the tag');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r2' AND partner_id = :'fan'), 1,
  '(fan is tagged all the same)');

SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT public.set_notification_pref('friend_round', true);
SELECT public.set_notification_pref('milestone', true);
SELECT public.set_notification_pref('partner_tag', true);
RESET ROLE;
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'olly', 'total_score', 87)) ->> 'id' AS r3 \gset
SELECT public.set_round_partners(:'r3', ARRAY[:'fan']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'fan' AND type IN ('friend_round', 'milestone')), 1,
  'back on: the next round reaches fan (the 12-hour rule found nothing to skip)');
SELECT tests.assert_eq(pg_temp.notes(:'fan', 'partner_tag'), 1, '...and so does the next tag');


-- ----------------------------------------------------------------------------
-- 6. With "Playing partners" off, link_partner_round keeps the round note
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('partner_tag', false);
RESET ROLE;
DELETE FROM public.notifications WHERE user_id = :'olly';
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'fan', 'total_score', 95)) ->> 'id' AS rf \gset
SELECT public.link_partner_round(:'r3', :'rf') ->> 'status' AS link_status \gset
RESET ROLE;
SELECT tests.assert_eq(:'link_status', 'linked', 'fan links his round to olly''s');
SELECT tests.assert_eq(
  (SELECT array_agg(type IN ('friend_round', 'milestone')) FROM public.notifications WHERE user_id = :'olly' AND actor_id = :'fan'),
  ARRAY[true], 'olly (playing partners off) keeps the note about fan''s round, and gets no partner_tag');
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('partner_tag', true);
RESET ROLE;

-- dogleg_notify says whether it wrote anything
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('leaderboard', false);
RESET ROLE;
SELECT tests.assert_false(public.dogleg_notify(:'olly', 'leaderboard', :'carl', 'x'), 'switched off: dogleg_notify says false');
SELECT tests.assert_true(public.dogleg_notify(:'olly', 'welcome', :'carl', 'x'), 'otherwise: true');
SELECT tests.assert_eq(ARRAY[pg_temp.notes(:'olly', 'leaderboard'), pg_temp.notes(:'olly', 'welcome')], ARRAY[0, 1]::bigint[],
  '(and the table agrees)');


-- ----------------------------------------------------------------------------
-- 7. invite_joined, and notes written straight into the table
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('invite_joined', false);
SELECT public.set_notification_pref('welcome', false);
RESET ROLE;
SELECT tests.create_user('new1@prefs.test') AS new1 \gset
SELECT tests.login_as(:'new1');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('olly', 'share') ->> 'status', 'followed', '(new1 joins from olly''s invite)');
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'olly', 'invite_joined'), 0, '"joined from your invite" off: not written');
INSERT INTO public.notifications (user_id, type, actor_id, message) VALUES (:'olly', 'welcome', :'carl', 'Welcome!');
SELECT tests.assert_eq(pg_temp.notes(:'olly', 'welcome'), 1,
  'welcome off: a note written straight into the table is skipped too (only the earlier one is there)');
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT public.set_notification_pref('invite_joined', true);
RESET ROLE;
SELECT tests.create_user('new2@prefs.test') AS new2 \gset
SELECT tests.login_as(:'new2');
SET ROLE authenticated;
SELECT public.accept_invite('olly', 'share');
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'olly', 'invite_joined'), 1, 'back on: the next one comes through');


-- ----------------------------------------------------------------------------
-- 8. Mute all
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_notification_pref('all', false), '{"off": ["all"]}'::jsonb, 'carl mutes everything');
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'carl', 'total_score', 90)) ->> 'id' AS rc \gset
RESET ROLE;
SELECT count(*) AS carl_before FROM public.notifications WHERE user_id = :'carl' \gset
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'olly', 'following_id', :'carl'));
SELECT tests.api_insert('public.reactions', jsonb_build_object('user_id', :'olly', 'round_id', :'rc', 'reaction_type', 'fire'));
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'olly', 'round_id', :'rc', 'content', 'Nice @carl'));
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'olly', 'round_id', :'r', 'content', 'Thanks @carl'));
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('user_id', :'olly', 'total_score', 80)) ->> 'id' AS r4 \gset
SELECT public.set_round_partners(:'r4', ARRAY[:'carl']::uuid[], NULL);
RESET ROLE;
INSERT INTO public.notifications (user_id, type, actor_id, message) VALUES (:'carl', 'leaderboard', :'olly', 'x');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'carl'), :'carl_before'::bigint,
  'Mute all: no follow, reaction, comment, mention, reply, round, tag or other note reaches carl');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r4' AND partner_id = :'carl'), 1,
  '(everything else still happened: carl is tagged)');
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.reactions', jsonb_build_object('user_id', :'carl', 'round_id', :'r4', 'reaction_type', 'fire'));
RESET ROLE;
SELECT tests.assert_true(EXISTS (SELECT 1 FROM public.notifications
                                 WHERE user_id = :'olly' AND actor_id = :'carl' AND type = 'reaction' AND round_id = :'r4'),
  'carl''s Mute all doesn''t stop anyone else''s notifications (olly hears carl reacted)');
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_notification_pref('all', true), '{"off": []}'::jsonb, 'Mute all off');
RESET ROLE;
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.api_insert('public.reactions', jsonb_build_object('user_id', :'olly', 'round_id', :'rc', 'reaction_type', 'clap'));
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'carl', 'reaction'), 1, '...and notifications reach carl again');


-- ----------------------------------------------------------------------------
-- 9. The check never blocks anything
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgname = 'trg_dogleg_notification_prefs'),
  1, 'the check is on the notifications table once');
-- (the end of this test: the switches table is dropped, so the check fails inside)
DROP TABLE public.notification_prefs;
SELECT tests.login_as(:'carl');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'carl', 'round_id', :'r', 'content', 'Still here'));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.comments WHERE content = 'Still here'), 1,
  'with its table gone, the comment still posts');
SELECT tests.assert_true(EXISTS (SELECT 1 FROM public.notifications n JOIN public.comments c ON c.id = n.comment_id
                                 WHERE c.content = 'Still here' AND n.user_id = :'olly' AND n.type = 'comment'),
  '...and olly is still told');
