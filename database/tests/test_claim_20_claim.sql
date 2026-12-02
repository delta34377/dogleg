-- ============================================================================
-- test_claim_20_claim.sql — claiming a name (claim_links.sql part 7)
-- ============================================================================
-- * claim_partner_spot refuses: signed out / banned (42501), no username
--   (22023), an unknown link, a name that isn't the link's own or isn't on
--   its round, a round that can't be claimed, claims switched off, someone
--   who took themselves off the round (P0002, one message for all), the
--   round's own golfer (42501); answers already_claimed (the claimer's
--   username only for a claim made through a link), on_round, daily_cap
--   (the 6th claim in 24 hours).
-- * A claim: the name becomes the golfer (the golfer-or-name rule holds,
--   the link is kept), they follow each other (one way with mutual follow
--   switched off), no notification of any kind is left behind, a "claim"
--   referral only for an account 30 days old or newer, never invite_joined.
--   A retry by the same golfer gives the same answer (already: true) and
--   changes nothing. Of two golfers claiming the same name, one wins.
-- * Then the claimer posts their round: link_partner_round works, and the
--   round's golfer has exactly ONE notification from them (partner_tag,
--   "logged their score"): the "posted their first round" note is gone.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

SELECT pg_temp.golfer('mike@claim.test', now() - interval '200 days')    AS mike     \gset
SELECT pg_temp.golfer('jake@claim.test', now() - interval '1 hour')      AS jake     \gset
SELECT pg_temp.golfer('dave@claim.test', now() - interval '29 days')     AS dave     \gset
SELECT pg_temp.golfer('sam@claim.test', now() - interval '31 days')      AS sam      \gset
SELECT pg_temp.golfer('olly@claim.test', now() - interval '2 days')      AS olly     \gset
SELECT pg_temp.golfer('tess@claim.test', now() - interval '300 days')    AS tess     \gset
SELECT pg_temp.golfer('quitter@claim.test', now() - interval '300 days') AS quitter  \gset
SELECT pg_temp.golfer('banned@claim.test', now() - interval '1 day')     AS banned   \gset
SELECT pg_temp.golfer('nameless@claim.test', now() - interval '1 day')   AS nameless \gset
SELECT pg_temp.golfer('capper@claim.test', now() - interval '1 day')     AS capper   \gset
SELECT pg_temp.golfer('other@claim.test', now() - interval '300 days')   AS other    \gset
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';
UPDATE public.profiles SET username = NULL WHERE id = :'nameless';
-- dave was already brought to Dogleg by someone else
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'dave', :'other', 'share');
-- tess and quitter follow mike, so he can tag them directly
INSERT INTO public.follows (follower_id, following_id) VALUES (:'tess', :'mike'), (:'quitter', :'mike');
SELECT tests.create_course('rancho') AS course \gset

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00' AS today \gset
SELECT jsonb_build_object('course_id', :'course', 'tee_id', :'course' || '-white',
  'club_name', 'Rancho Park Golf Course', 'holes_declared', 18,
  'played_at', :'today', 'user_id', :'mike') AS base \gset

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 84}'::jsonb) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', ARRAY[:'tess', :'quitter']::uuid[], ARRAY['Jake', 'Dave', 'Sam', 'Olly', 'Bob']);
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS group_token \gset
-- another round of mike's, with its own names
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 88}'::jsonb) ->> 'id' AS r2 \gset
SELECT public.set_round_partners(:'r2', NULL, ARRAY['Zed']);
SELECT public.get_my_claim_links(:'r2') ->> 'group_token' AS group_token2 \gset
RESET ROLE;

SELECT id AS jake_row, claim_token AS jake_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT id AS dave_row, claim_token AS dave_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Dave' \gset
SELECT id AS sam_row,  claim_token AS sam_token  FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Sam' \gset
SELECT id AS olly_row, claim_token AS olly_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Olly' \gset
SELECT id AS bob_row,  claim_token AS bob_token  FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Bob' \gset
SELECT id AS tess_row FROM public.round_partners WHERE round_id = :'r' AND partner_id = :'tess' \gset
SELECT id AS zed_row,  claim_token AS zed_token  FROM public.round_partners WHERE round_id = :'r2' AND partner_name = 'Zed' \gset

-- quitter takes himself off mike's round
SELECT tests.login_as(:'quitter');
SET ROLE authenticated;
SELECT public.remove_me_from_round(:'r');
RESET ROLE;

-- (the notifications so far, to show a claim adds none)
SELECT count(*) AS notes_before FROM public.notifications \gset


-- ----------------------------------------------------------------------------
-- 1. Who may claim
-- ----------------------------------------------------------------------------
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), '42501', 'Sign in first');
RESET ROLE;
SELECT tests.login_as(:'nameless');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), '22023', 'Pick a username first');
RESET ROLE;
SELECT tests.login_as(:'banned');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), '42501',
  'This account can''t claim rounds');
RESET ROLE;
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), '42501',
  'This is your own round');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'group_token', :'dave_row'), '42501',
  'This is your own round');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. Links that don't fit: P0002, one message
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', 'abcdefghjkmn', :'jake_row'), 'P0002',
  'This link has expired or the round isn''t available any more.');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', 'not a link', :'jake_row'), 'P0002');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, NULL)', :'group_token'), 'P0002');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'dave_row'), 'P0002',
  '%expired%');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'group_token', :'zed_row'), 'P0002',
  '%expired%');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'group_token2', :'jake_row'), 'P0002');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'group_token', gen_random_uuid()), 'P0002');
RESET ROLE;

UPDATE public.rounds SET is_private = true WHERE id = :'r';
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), 'P0002');
RESET ROLE;
UPDATE public.rounds SET is_private = false WHERE id = :'r';
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'false') WHERE key = 'claims';
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'jake_token', :'jake_row'), 'P0002');
RESET ROLE;
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = 'claims';

-- Someone who took themselves off the round can't come back by claiming a name
SELECT tests.login_as(:'quitter');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'group_token', :'bob_row'), 'P0002', '%expired%');
RESET ROLE;

SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE claimed_at IS NOT NULL), 0, 'nothing claimed so far');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), :'notes_before'::bigint, '...and no notification');


-- ----------------------------------------------------------------------------
-- 3. jake claims his name: what changes
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT public.claim_partner_spot(upper(:'jake_token'), :'jake_row') AS c1 \gset
RESET ROLE;

SELECT tests.assert_eq(:'c1'::jsonb, jsonb_build_object(
  'status', 'claimed', 'already', false,
  'round_id', :'r', 'code', (SELECT short_code FROM public.rounds WHERE id = :'r'),
  'poster', jsonb_build_object('username', 'mike', 'name', 'mike'),
  'new_account', true, 'referral', true),
  'claimed: the round to open, mike''s name, a new account and a referral');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('partner_id', partner_id, 'partner_name', partner_name, 'token', claim_token,
                             'claimed', claimed_at IS NOT NULL, 'opened', first_opened_at IS NOT NULL,
                             'linked', partner_round_id)
   FROM public.round_partners WHERE id = :'jake_row'),
  jsonb_build_object('partner_id', :'jake', 'partner_name', NULL, 'token', :'jake_token',
                     'claimed', true, 'opened', true, 'linked', NULL),
  'the row is now jake (a golfer, not a name), its link kept, not linked to a round yet');
SELECT tests.assert_eq((SELECT claimed_name FROM public.round_partners WHERE id = :'jake_row'), 'Jake',
  '...and it remembers the name he claimed (so an out-of-date partner list keeps him)');
SELECT tests.assert_true(
  EXISTS (SELECT 1 FROM public.follows WHERE follower_id = :'jake' AND following_id = :'mike')
  AND EXISTS (SELECT 1 FROM public.follows WHERE follower_id = :'mike' AND following_id = :'jake'),
  'jake and mike follow each other');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), :'notes_before'::bigint,
  'no notification of any kind (the follow notes were taken back)');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('inviter', inviter_id, 'channel', channel) FROM public.referrals WHERE invitee_id = :'jake'),
  jsonb_build_object('inviter', :'mike', 'channel', 'claim'), 'a "claim" referral: mike brought jake');
SELECT tests.assert_eq((SELECT follower_count FROM public.profiles WHERE id = :'jake'), 1, '(follower counts kept up to date)');

-- The round card shows jake as a golfer now
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_true(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r' @> jsonb_build_array(
  jsonb_build_object('partner_id', :'jake', 'username', 'jake', 'partner_name', NULL)), 'mike''s card: jake, the golfer');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 4. A retry is safe; the name is taken for everyone else
-- ----------------------------------------------------------------------------
SELECT count(*) AS follows_before FROM public.follows \gset
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'jake_token', :'jake_row'), :'c1'::jsonb || '{"already": true, "referral": false}',
  'jake again (a lost connection, a second tab): the same answer, already: true');
SELECT tests.assert_eq(public.claim_partner_spot(:'group_token', :'jake_row') ->> 'already', 'true',
  '...from the group link too');
SELECT tests.assert_eq(public.claim_partner_spot(:'group_token', :'dave_row'), '{"status": "on_round"}'::jsonb,
  'jake can''t take a second name on the same round');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows), :'follows_before'::bigint, '(a retry adds no follow)');
SELECT tests.assert_eq((SELECT count(*) FROM public.referrals WHERE invitee_id = :'jake'), 1, '(nor a referral)');

SELECT tests.login_as(:'dave');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'jake_token', :'jake_row'),
  '{"status": "already_claimed", "claimed_username": "jake"}'::jsonb, 'dave on jake''s link: already claimed, by jake');
SELECT tests.assert_eq(public.claim_partner_spot(:'group_token', :'jake_row'),
  '{"status": "already_claimed", "claimed_username": "jake"}'::jsonb, '...the same from the group link');
SELECT tests.assert_eq(public.claim_partner_spot(:'group_token', :'tess_row'),
  '{"status": "already_claimed", "claimed_username": null}'::jsonb,
  'a golfer mike tagged directly is never named (and never claimable)');
RESET ROLE;
SELECT tests.assert_eq((SELECT partner_id FROM public.round_partners WHERE id = :'jake_row'), :'jake'::uuid,
  'one winner: still jake''s');
UPDATE public.profiles SET is_banned = true WHERE id = :'jake';
SELECT tests.login_as(:'dave');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'jake_token', :'jake_row'),
  '{"status": "already_claimed", "claimed_username": null}'::jsonb, 'a banned claimer is never named');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'jake';


-- ----------------------------------------------------------------------------
-- 5. Referrals: new accounts only, once
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'sam_token', :'sam_row') AS c_sam \gset
RESET ROLE;
SELECT tests.assert_eq(:'c_sam'::jsonb - 'round_id' - 'code' - 'poster',
  '{"status": "claimed", "already": false, "new_account": false, "referral": false}'::jsonb,
  'sam''s account is 31 days old: claimed, but no referral');
SELECT tests.assert_eq((SELECT count(*) FROM public.referrals WHERE invitee_id = :'sam'), 0, '(none recorded)');

SELECT tests.login_as(:'dave');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'group_token', :'dave_row') AS c_dave \gset
RESET ROLE;
SELECT tests.assert_eq(:'c_dave'::jsonb - 'round_id' - 'code' - 'poster',
  '{"status": "claimed", "already": false, "new_account": true, "referral": false}'::jsonb,
  'dave (29 days old) was already brought by someone else: no second referral');
SELECT tests.assert_eq((SELECT inviter_id FROM public.referrals WHERE invitee_id = :'dave'), :'other'::uuid,
  '(his referral is unchanged)');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'invite_joined'), 0,
  'claims never send "joined from your invite"');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), :'notes_before'::bigint,
  'still no new notification after three claims');

-- "claim" always means a real claim: an invite link can't set it (a
-- visitor who joins from the claim page's "See the round" link without
-- claiming is an ordinary invite), so the claims scoreboard can trust it
SELECT pg_temp.golfer('linkonly@claim.test', now() - interval '1 hour') AS linkonly \gset
SELECT tests.login_as(:'linkonly');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('mike', 'claim') ->> 'status', 'followed', '(an invite link with ch=claim)');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('inviter', inviter_id, 'channel', channel) FROM public.referrals WHERE invitee_id = :'linkonly'),
  jsonb_build_object('inviter', :'mike', 'channel', NULL), 'an invite link can''t record the "claim" channel');
SELECT tests.assert_null(public.dogleg_invite_channel('claim'), '(it isn''t one of the link channels)');
DELETE FROM public.notifications WHERE actor_id = :'linkonly' OR user_id = :'linkonly';
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 6. Mutual follow switched off: the friend follows, the golfer doesn't
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'false') WHERE key = 'claims';
SELECT tests.login_as(:'olly');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'olly_token', :'olly_row') ->> 'status', 'claimed', 'olly claims');
RESET ROLE;
SELECT tests.assert_true(EXISTS (SELECT 1 FROM public.follows WHERE follower_id = :'olly' AND following_id = :'mike'),
  'olly follows mike');
SELECT tests.assert_false(EXISTS (SELECT 1 FROM public.follows WHERE follower_id = :'mike' AND following_id = :'olly'),
  '...mike doesn''t follow olly back');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), :'notes_before'::bigint, '...and nobody was told');
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'true') WHERE key = 'claims';

-- An "x joined from your invite" note from the claimer (the round page's
-- invite link, accepted a moment before the claim) is taken back too
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r2', NULL, ARRAY['Zed', 'Newbie']);
SELECT public.get_my_claim_links(:'r2');
RESET ROLE;
SELECT pg_temp.golfer('newbie@claim.test', now() - interval '5 minutes') AS newbie \gset
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
-- (the claim page's "See the round" link carries ch=partner)
SELECT tests.assert_eq(public.accept_invite('mike', 'partner') ->> 'status', 'followed', '(newbie accepted mike''s invite link)');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'invite_joined' AND user_id = :'mike'), 1,
  '(mike got "newbie joined from your invite")');
SELECT tests.login_as(:'newbie');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'group_token2',
  (SELECT id FROM public.round_partners WHERE round_id = :'r2' AND partner_name = 'Newbie')) AS c_newbie \gset
RESET ROLE;
SELECT tests.assert_eq(:'c_newbie'::jsonb ->> 'referral', 'false', 'the referral was already recorded (by the invite)');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'newbie'), 'partner',
  '...with the invite''s channel (the claim doesn''t change it)');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'mike' AND actor_id = :'newbie'), 0,
  'mike has no note from newbie at all: the claim took back "joined" and "started following you"');


-- ----------------------------------------------------------------------------
-- 7. At most 5 claims in 24 hours
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
DO $$
DECLARE
  rid uuid;
BEGIN
  FOR i IN 1..6 LOOP
    rid := (tests.api_insert('public.rounds', jsonb_build_object(
      'user_id', tests.user_id('mike@claim.test'), 'total_score', 90 + i,
      'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00')) ->> 'id')::uuid;
    PERFORM public.set_round_partners(rid, NULL, ARRAY['Cap']);
    PERFORM public.get_my_claim_links(rid);
  END LOOP;
END $$;
RESET ROLE;

CREATE FUNCTION pg_temp.cap_claim(p_score int) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT public.claim_partner_spot(rp.claim_token, rp.id)
  FROM public.round_partners rp JOIN public.rounds r ON r.id = rp.round_id
  WHERE r.total_score = p_score AND r.user_id = tests.user_id('mike@claim.test') AND rp.claim_token IS NOT NULL
$$;
-- (as the owner, but with capper's sign-in: the function reads the links
-- as the owner and claims as capper)
SELECT tests.login_as(:'capper');
SELECT tests.assert_eq(
  (SELECT array_agg(pg_temp.cap_claim(90 + i) ->> 'status' ORDER BY i) FROM generate_series(1, 6) i),
  ARRAY['claimed', 'claimed', 'claimed', 'claimed', 'claimed', 'daily_cap'],
  'five claims in a day; the sixth is refused');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'capper'), 5, '(five rows are capper''s)');
UPDATE public.round_partners SET claimed_at = now() - interval '25 hours'
WHERE id = (SELECT id FROM public.round_partners WHERE partner_id = :'capper' ORDER BY claimed_at LIMIT 1);
SELECT tests.assert_eq(pg_temp.cap_claim(96) ->> 'status', 'claimed', 'a day later there is room again');
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 8. jake posts his round: linked, and mike hears exactly once
-- ----------------------------------------------------------------------------
SELECT count(*) AS mike_notes_before FROM public.notifications WHERE user_id = :'mike' \gset
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'jake', 'course_id', :'course',
  'tee_id', :'course' || '-white', 'total_score', 91, 'played_at', :'today', 'holes_declared', 18)) ->> 'id' AS rj \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type) FROM public.notifications WHERE user_id = :'mike' AND actor_id = :'jake'),
  ARRAY['milestone'], '(posting it told mike, a follower, "jake posted their first round")');

SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT public.link_partner_round(:'r', :'rj') AS linked \gset
RESET ROLE;
SELECT tests.assert_eq(:'linked'::jsonb ->> 'status', 'linked', 'link_partner_round works for a claimed name');
SELECT tests.assert_true((:'linked'::jsonb ->> 'tagged_back')::boolean, '...and tags mike back on jake''s round');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE id = :'jake_row'), :'rj'::uuid,
  'mike''s round points at jake''s');
SELECT tests.assert_eq(
  (SELECT array_agg(type || ': ' || message) FROM public.notifications WHERE user_id = :'mike' AND actor_id = :'jake'),
  ARRAY['partner_tag: jake logged their score from your round: 91'],
  'mike has exactly one notification from jake: "logged their score" (the first-round note is gone)');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'mike'), :'mike_notes_before'::bigint + 1,
  'one new notification for mike in all');
SELECT tests.assert_true(
  (SELECT bool_and((partner_id IS NULL) <> (partner_name IS NULL)) FROM public.round_partners),
  'every row is still a golfer or a name, never both or neither');
