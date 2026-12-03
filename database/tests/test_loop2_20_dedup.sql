-- ============================================================================
-- test_loop2_20_dedup.sql — one note about a first round, not two
-- (first_round_notes.sql parts 4 and 5)
-- ============================================================================
-- * The inviter follows the invitee: social_growth.sql's "posted their
--   first round on Dogleg" reaches them first (its trigger runs first), so
--   the invite note isn't sent (already_told).
-- * The claim flow with mutual follow on (claim_partner_spot, post,
--   link_partner_round): the inviter ends with exactly one note about the
--   round, "logged their score". With mutual follow off: the invite note
--   goes, then link_partner_round's note takes it back; still exactly one.
-- * The invitee tags the inviter on that round with set_round_partners
--   ("played with you"): the invite note is taken back. A partner note
--   about another round, or from someone else, leaves it alone.
-- * The inviter switched off "Playing partners": the partner note isn't
--   written, so the invite note stays.
-- * trg_dogleg_round_social_invite fires after trg_dogleg_round_social.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.round_row(p_user uuid, p_score int) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT jsonb_build_object('user_id', p_user, 'total_score', p_score, 'holes_declared', 18,
    'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00',
    'course_id', 'rancho', 'tee_id', 'rancho-white',
    'club_name', 'Rancho Park Golf Course', 'course_name', 'Rancho Park')
$$;

-- Every note p_user has from p_actor, as "type: message", oldest first
CREATE FUNCTION pg_temp.notes(p_user uuid, p_actor uuid) RETURNS text[]
LANGUAGE sql AS $$
  SELECT coalesce(array_agg(type || ': ' || message ORDER BY created_at, type), ARRAY[]::text[])
  FROM public.notifications WHERE user_id = p_user AND actor_id = p_actor
$$;

SELECT tests.create_course('rancho') AS course \gset
SELECT pg_temp.golfer('max@dedup.test',  now() - interval '200 days') AS max  \gset
SELECT pg_temp.golfer('tom@dedup.test',  now() - interval '1 hour')   AS tom  \gset
SELECT pg_temp.golfer('mike@dedup.test', now() - interval '200 days') AS mike \gset
SELECT pg_temp.golfer('jake@dedup.test', now() - interval '1 hour')   AS jake \gset
SELECT pg_temp.golfer('dan@dedup.test',  now() - interval '1 hour')   AS dan  \gset
SELECT pg_temp.golfer('pat@dedup.test',  now() - interval '200 days') AS pat  \gset
SELECT pg_temp.golfer('gus@dedup.test',  now() - interval '1 hour')   AS gus  \gset
SELECT pg_temp.golfer('quin@dedup.test', now() - interval '200 days') AS quin \gset
SELECT pg_temp.golfer('rex@dedup.test',  now() - interval '1 hour')   AS rex  \gset
SELECT pg_temp.golfer('zed@dedup.test',  now() - interval '200 days') AS zed  \gset


-- ----------------------------------------------------------------------------
-- 1. The triggers run in the right order
-- ----------------------------------------------------------------------------
SELECT tests.assert_true(
  (SELECT array_position(array_agg(tgname::text ORDER BY tgname COLLATE "C"), 'trg_dogleg_round_social')
          < array_position(array_agg(tgname::text ORDER BY tgname COLLATE "C"), 'trg_dogleg_round_social_invite')
   FROM pg_trigger WHERE tgrelid = 'public.rounds'::regclass AND NOT tgisinternal),
  'trg_dogleg_round_social_invite fires after trg_dogleg_round_social (same-event triggers fire in name order)');


-- ----------------------------------------------------------------------------
-- 2. The inviter follows the invitee: the first-round welcome only
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'tom');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('max', 'share') ->> 'status', 'followed', '(tom joins from max''s invite)');
RESET ROLE;
SELECT tests.login_as(:'max');
SET ROLE authenticated;
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'max', 'following_id', :'tom'));
RESET ROLE;
DELETE FROM public.notifications;
SELECT tests.login_as(:'tom');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'tom', 92)) ->> 'id' AS t1 \gset
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'max', :'tom'),
  ARRAY['milestone: tom posted their first round on Dogleg. Give them a welcome 👋'],
  'max follows tom: he hears through the first-round welcome only');
SELECT tests.assert_eq(
  (SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'tom'), 'already_told', 'recorded: already_told');


-- ----------------------------------------------------------------------------
-- 3. The claim flow, mutual follow on: one note, "logged their score"
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'mike', 84)) ->> 'id' AS m1 \gset
SELECT public.set_round_partners(:'m1', NULL, ARRAY['Jake', 'Dan']);
SELECT public.get_my_claim_links(:'m1') ->> 'group_token' AS g1 \gset
RESET ROLE;
SELECT id AS jake_row FROM public.round_partners WHERE round_id = :'m1' AND partner_name = 'Jake' \gset
SELECT id AS dan_row  FROM public.round_partners WHERE round_id = :'m1' AND partner_name = 'Dan' \gset

SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g1', :'jake_row') ->> 'status', 'claimed', '(jake claims his name)');
RESET ROLE;
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'jake'), :'mike'::uuid,
  '(the claim recorded mike as the one who brought jake)');
DELETE FROM public.notifications WHERE user_id = :'mike';
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'jake', 91)) ->> 'id' AS j1 \gset
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'mike', :'jake'),
  ARRAY['milestone: jake posted their first round on Dogleg. Give them a welcome 👋'],
  'mike follows jake (the claim made them follow each other): the first-round welcome, no invite note');
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.assert_eq(public.link_partner_round(:'m1', :'j1') ->> 'status', 'linked', '(jake links his round to mike''s)');
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'mike', :'jake'),
  ARRAY['partner_tag: jake logged their score from your round: 91'],
  'mike ends with exactly one note about jake''s round: "logged their score"');
SELECT tests.assert_eq(
  (SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'jake'), 'already_told', 'recorded: already_told');


-- ----------------------------------------------------------------------------
-- 4. The claim flow, mutual follow off: the invite note, then taken back
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'false') WHERE key = 'claims';
SELECT tests.login_as(:'dan');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g1', :'dan_row') ->> 'status', 'claimed', '(dan claims his name)');
RESET ROLE;
SELECT tests.assert_false(EXISTS (SELECT 1 FROM public.follows WHERE follower_id = :'mike' AND following_id = :'dan'),
  '(mike doesn''t follow dan)');
DELETE FROM public.notifications WHERE user_id = :'mike';
SELECT tests.login_as(:'dan');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'dan', 90)) ->> 'id' AS d1 \gset
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'mike', :'dan'),
  ARRAY['invite_first_round: dan posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋'],
  'mike doesn''t follow dan: the invite note goes');
SELECT tests.login_as(:'dan');
SET ROLE authenticated;
SELECT tests.assert_eq(public.link_partner_round(:'m1', :'d1') ->> 'status', 'linked', '(dan links his round to mike''s)');
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'mike', :'dan'),
  ARRAY['partner_tag: dan logged their score from your round: 90'],
  '"logged their score" takes the invite note back: still exactly one');
SELECT tests.assert_eq(
  (SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'dan'), 'sent', '(the record stays sent)');
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'true') WHERE key = 'claims';


-- ----------------------------------------------------------------------------
-- 5. The invitee tags the inviter on that round: the invite note goes
-- ----------------------------------------------------------------------------
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'gus', :'pat', 'share');
SELECT tests.login_as(:'gus');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'gus', 95)) ->> 'id' AS g_r1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type) FROM public.notifications WHERE user_id = :'pat' AND actor_id = :'gus'),
  ARRAY['invite_first_round'], '(pat hears about gus''s first round)');
-- pat follows gus back, so gus can tag him
SELECT tests.login_as(:'pat');
SET ROLE authenticated;
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'pat', 'following_id', :'gus'));
RESET ROLE;

-- A partner note from someone else about that round, or from gus about
-- another round, leaves it alone
INSERT INTO public.notifications (user_id, type, actor_id, round_id, message)
VALUES (:'pat', 'partner_tag', :'zed', :'g_r1', 'zed played with you');
SELECT tests.login_as(:'gus');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'gus', 97)) ->> 'id' AS g_r2 \gset
SELECT public.set_round_partners(:'g_r2', ARRAY[:'pat']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type || ' ' || (round_id = :'g_r1')::text ORDER BY type) FROM public.notifications
   WHERE user_id = :'pat' AND actor_id = :'gus'),
  ARRAY['invite_first_round true', 'partner_tag false'],
  'a tag on gus''s second round doesn''t take back the note about his first');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'pat' AND type = 'invite_first_round'), 1,
  '...nor does a partner note from someone else about the first round');

SELECT tests.login_as(:'gus');
SET ROLE authenticated;
SELECT public.set_round_partners(:'g_r1', ARRAY[:'pat']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type || ': ' || message ORDER BY type) FROM public.notifications
   WHERE user_id = :'pat' AND actor_id = :'gus' AND round_id = :'g_r1'),
  ARRAY['partner_tag: gus played with you at Rancho Park Golf Course. Log your score from the round →'],
  'gus tags pat on his first round: "played with you" replaces the invite note');
SELECT tests.assert_eq(
  (SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'gus'), 'sent', '(the record stays sent)');


-- ----------------------------------------------------------------------------
-- 6. The inviter switched off "Playing partners": the invite note stays
-- ----------------------------------------------------------------------------
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'rex', :'quin', 'share');
SELECT tests.login_as(:'quin');
SET ROLE authenticated;
SELECT public.set_notification_pref('partner_tag', false);
SELECT tests.api_insert('public.follows', jsonb_build_object('follower_id', :'quin', 'following_id', :'rex'));
RESET ROLE;
-- (quin follows rex, but switched off friends' big moments, so the first-round welcome doesn't reach him)
SELECT tests.login_as(:'quin');
SET ROLE authenticated;
SELECT public.set_notification_pref('milestone', false);
RESET ROLE;
SELECT tests.login_as(:'rex');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'rex', 99)) ->> 'id' AS x1 \gset
RESET ROLE;
SELECT tests.assert_eq(pg_temp.notes(:'quin', :'rex'),
  ARRAY['invite_first_round: rex posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋'],
  'the welcome was switched off (not written), so the invite note goes');
SELECT tests.login_as(:'rex');
SET ROLE authenticated;
SELECT public.set_round_partners(:'x1', ARRAY[:'quin']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'x1' AND partner_id = :'quin'), 1,
  '(rex tagged quin)');
SELECT tests.assert_eq(pg_temp.notes(:'quin', :'rex'),
  ARRAY['invite_first_round: rex posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋'],
  'quin switched off playing partners: no partner note, so the invite note stays');
