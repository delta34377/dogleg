-- ============================================================================
-- test_claim_70_taken_off.sql — the round's golfer takes a claimer off
-- (social_growth.sql part 6: set_round_partners p_dropped,
-- round_claim_blocks, remove_me_from_round; claim_links.sql part 7)
-- ============================================================================
-- Eve isn't Jake, but she has the group link and claims "Jake" on Mike's
-- round. Mike sees "Claimed by @eve" and takes her off.
-- * One save: he removes her chip and types "Jake" again. The app says it
--   took eve off (p_dropped), so eve goes and the name Jake comes back
--   with a new link. Without p_dropped (an app that loaded the list before
--   the claim) eve stays, as before.
-- * Two saves (eve off, then Jake back): the same.
-- * Either way eve can't claim a name on that round again, with the same
--   group link, so Mike isn't made to follow her again. The real Jake can
--   still claim the new name. Mike can still tag eve himself.
-- * A golfer tagged directly (not through a claim) leaves no block.
-- * A second friend with the claimer's first name can be added.
-- * A claimer who takes themselves off (remove_me_from_round) leaves the
--   name off the round too, like "Remove my name".
-- * Either way, the follow back the claim made for the round's golfer is
--   taken back (a follow he already had, or made again himself, stays; so
--   does the follow while the claimer is still on another of his rounds),
--   and the claim still counts toward the claimer's 5 claims a day.
-- * social_growth.sql keeps exactly one set_round_partners (an older
--   three-part one is dropped), the app's older call (three named parts)
--   still works, and re-runs keep the blocks.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

SELECT pg_temp.golfer('mike@off.test', now() - interval '200 days') AS mike \gset
SELECT pg_temp.golfer('eve@off.test',  now() - interval '1 hour')   AS eve  \gset
SELECT pg_temp.golfer('jake@off.test', now() - interval '1 hour')   AS jake \gset
SELECT pg_temp.golfer('zoe@off.test',  now() - interval '1 hour')   AS zoe  \gset
SELECT pg_temp.golfer('sam@off.test',  now() - interval '300 days') AS sam  \gset
SELECT pg_temp.golfer('ted@off.test',  now() - interval '1 hour')   AS ted  \gset
-- sam follows mike, so mike can tag him directly
INSERT INTO public.follows (follower_id, following_id) VALUES (:'sam', :'mike');
SELECT tests.create_course('rancho') AS course \gset
SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00' AS today \gset
SELECT jsonb_build_object('course_id', :'course', 'tee_id', :'course' || '-white', 'club_name', 'Rancho Park',
  'holes_declared', 18, 'played_at', :'today', 'user_id', :'mike') AS base \gset

-- mike's round with the name "Jake"; eve claims it from the group link
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 84}'::jsonb) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', NULL, ARRAY['Jake']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS g \gset
RESET ROLE;
SELECT id AS jake_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g', :'jake_row') ->> 'status', 'claimed', '(eve claims "Jake")');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'eve'), 1::bigint,
  '(the claim made mike follow eve)');


-- ----------------------------------------------------------------------------
-- 1. An app that loaded the list before the claim still keeps eve
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[]::uuid[], ARRAY['Jake']) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name)) FROM public.round_partners WHERE round_id = :'r'),
  ARRAY[:'eve'], 'without p_dropped the list (still "Jake") keeps the claimed golfer');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks), 0::bigint, '(and blocks nobody)');

-- An id in both the list and p_dropped: the list wins
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'eve']::uuid[], ARRAY[]::text[], ARRAY[:'eve']::uuid[]) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name)) FROM public.round_partners WHERE round_id = :'r'),
  ARRAY[:'eve'], 'a golfer both on the list and in p_dropped stays');


-- ----------------------------------------------------------------------------
-- 2. One save: eve's chip removed and "Jake" typed again
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[]::uuid[], ARRAY['Jake'], ARRAY[:'eve']::uuid[]) -> :'r' AS swapped \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name')) FROM jsonb_array_elements(:'swapped'::jsonb) e),
  ARRAY['Jake'], 'the saved list (what the app shows next): just the name Jake');
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name)) FROM public.round_partners WHERE round_id = :'r'),
  ARRAY['Jake'], 'eve is off the round; "Jake" is a typed name again');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.round_claim_blocks WHERE round_id = :'r' AND partner_id = :'eve'), 1::bigint,
  'eve can''t claim on this round again');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'eve'), 0::bigint,
  'the follow the claim made for mike is taken back');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'eve' AND following_id = :'mike'), 1::bigint,
  '(eve''s own follow of mike stays: she can unfollow herself)');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.get_my_claim_links(:'r') AS links2 \gset
RESET ROLE;
SELECT id AS jake_row2, claim_token AS jake_token2 FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT tests.assert_true(:'jake_row2'::uuid <> :'jake_row'::uuid AND :'jake_token2' IS NOT NULL,
  'the name Jake is a new row with its own new link');
SELECT tests.assert_eq(:'links2'::jsonb ->> 'group_token', :'g', 'the group link stays the same');
SELECT tests.assert_false(:'links2'::jsonb::text LIKE '%eve%', 'mike''s links no longer mention eve');

-- eve tries again with the same group link
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'g', :'jake_row2'), 'P0002', '%expired%');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'eve'), 0::bigint,
  'mike isn''t made to follow eve again');
SELECT tests.assert_eq((SELECT partner_name FROM public.round_partners WHERE id = :'jake_row2'), 'Jake',
  'the name is still waiting for the real Jake');
-- the link still works for everyone else
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'g') -> 'slots' -> 0 ->> 'name', 'Jake', 'the group link still offers "Jake"');
RESET ROLE;
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g', :'jake_row2') ->> 'status', 'claimed', 'the real Jake can claim it');
RESET ROLE;

-- mike can still tag eve himself (she follows him since her claim)
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'jake', :'eve']::uuid[], ARRAY[]::text[]) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.round_partners WHERE round_id = :'r' AND partner_id IN (:'jake', :'eve')), 2::bigint,
  'the block only stops claims: mike can tag eve directly');


-- ----------------------------------------------------------------------------
-- 3. Two saves: eve off, then "Jake" back (and a golfer tagged directly)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 85}'::jsonb) ->> 'id' AS r3 \gset
SELECT public.set_round_partners(:'r3', ARRAY[:'sam']::uuid[], ARRAY['Dave']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r3') ->> 'group_token' AS g3 \gset
RESET ROLE;
SELECT id AS dave_row FROM public.round_partners WHERE round_id = :'r3' AND partner_name = 'Dave' \gset
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g3', :'dave_row') ->> 'status', 'claimed', '(eve claims "Dave")');
RESET ROLE;
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
-- the app sends eve and sam as dropped; neither name
SELECT public.set_round_partners(:'r3', ARRAY[]::uuid[], ARRAY[]::text[], ARRAY[:'eve', :'sam']::uuid[]) IS NOT NULL;
SELECT public.set_round_partners(:'r3', ARRAY[]::uuid[], ARRAY['Dave']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r3') IS NOT NULL;
RESET ROLE;
SELECT id AS dave_row2 FROM public.round_partners WHERE round_id = :'r3' AND partner_name = 'Dave' \gset
SELECT tests.assert_eq(
  (SELECT array_agg(partner_id ORDER BY partner_id) FROM public.round_claim_blocks WHERE round_id = :'r3'),
  ARRAY[:'eve'::uuid], 'only the golfer who had claimed is blocked (sam was tagged directly)');
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'g3', :'dave_row2'), 'P0002', '%expired%');
RESET ROLE;
-- sam, who was only tagged directly, can still claim a name there
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g3', :'dave_row2') ->> 'status', 'claimed',
  'a golfer the round''s golfer untagged (never a claimer) isn''t blocked');
RESET ROLE;
-- the block is for that round only
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 86}'::jsonb) ->> 'id' AS r4 \gset
SELECT public.set_round_partners(:'r4', NULL, ARRAY['Pat']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r4') ->> 'group_token' AS g4 \gset
RESET ROLE;
SELECT id AS pat_row FROM public.round_partners WHERE round_id = :'r4' AND partner_name = 'Pat' \gset
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g4', :'pat_row') ->> 'status', 'claimed',
  'eve can still claim on another round (blocks are per round)');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 4. A second friend with the claimer's first name
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 87}'::jsonb) ->> 'id' AS r5 \gset
SELECT public.set_round_partners(:'r5', NULL, ARRAY['Jake']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r5') ->> 'group_token' AS g5 \gset
RESET ROLE;
SELECT id AS jake5_row FROM public.round_partners WHERE round_id = :'r5' AND partner_name = 'Jake' \gset
SELECT tests.login_as(:'zoe');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g5', :'jake5_row') ->> 'status', 'claimed', '(zoe claims "Jake")');
RESET ROLE;
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r5', ARRAY[:'zoe']::uuid[], ARRAY['Jake']) -> :'r5' AS two_jakes \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY coalesce(e ->> 'username', e ->> 'partner_name'))
   FROM jsonb_array_elements(:'two_jakes'::jsonb) e),
  ARRAY['Jake', 'zoe'], 'zoe and a new "Jake": both on the round');
SELECT tests.assert_eq((SELECT id FROM public.round_partners WHERE round_id = :'r5' AND partner_id = :'zoe'), :'jake5_row'::uuid,
  '(zoe keeps her row)');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks WHERE round_id = :'r5'), 0::bigint, '(nobody blocked)');


-- ----------------------------------------------------------------------------
-- 5. A claimer who takes themselves off leaves the name off too
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 88}'::jsonb) ->> 'id' AS r6 \gset
SELECT public.set_round_partners(:'r6', NULL, ARRAY['Jake', 'Dave']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r6') ->> 'group_token' AS g6 \gset
RESET ROLE;
SELECT id AS jake6_row FROM public.round_partners WHERE round_id = :'r6' AND partner_name = 'Jake' \gset
SELECT tests.login_as(:'ted');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g6', :'jake6_row') ->> 'status', 'claimed', '(ted claims "Jake")');
SELECT tests.assert_eq(public.remove_me_from_round(:'r6') ->> 'status', 'removed', '(then takes himself off)');
RESET ROLE;
SELECT tests.assert_eq((SELECT array_agg(name_lower) FROM public.round_name_removals WHERE round_id = :'r6'), ARRAY['jake'],
  'the name he had claimed is noted as taken off (small letters)');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks WHERE round_id = :'r6' AND partner_id = :'ted'), 1::bigint,
  'the claim he took back is noted (it counts toward his 5 a day)');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'ted'), 0::bigint,
  'the follow the claim made for mike is taken back');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'ted' AND following_id = :'mike'), 1::bigint,
  '(ted''s own follow of mike stays)');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
-- an older list (or Jake typed again) doesn't put the name back
SELECT public.set_round_partners(:'r6', ARRAY[]::uuid[], ARRAY['Jake', 'Dave']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r6') AS links6 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name)) FROM public.round_partners WHERE round_id = :'r6'),
  ARRAY['Dave'], '"Jake" isn''t added back');
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'name' ORDER BY e ->> 'name') FROM jsonb_array_elements(:'links6'::jsonb -> 'rows') e
   WHERE (e ->> 'removed')::boolean),
  ARRAY['jake'], 'mike''s links show "jake" as removed');
SELECT tests.login_as(:'ted');
SET ROLE authenticated;
SELECT id AS dave6_row FROM public.round_partners WHERE round_id = :'r6' AND partner_name = 'Dave' \gset
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'g6', :'dave6_row'), 'P0002', '%expired%');
RESET ROLE;
-- a golfer tagged directly who takes themselves off leaves no name behind
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r6', ARRAY[:'sam']::uuid[], ARRAY['Dave']) IS NOT NULL;
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_me_from_round(:'r6') ->> 'status', 'removed', '(sam takes himself off)');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_name_removals WHERE round_id = :'r6'), 1::bigint,
  'no name noted for a golfer who never claimed one');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks WHERE round_id = :'r6' AND partner_id = :'sam'), 0::bigint,
  '(and no claim noted for him)');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'sam' AND following_id = :'mike'), 1::bigint,
  '(follows are left alone when no claim made them)');


-- ----------------------------------------------------------------------------
-- 5b. A follow the round's golfer already had stays when the claimer goes
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('kay@off.test', now() - interval '1 hour') AS kay \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'mike', :'kay');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 89}'::jsonb) ->> 'id' AS r7 \gset
SELECT public.set_round_partners(:'r7', NULL, ARRAY['Lou']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r7') ->> 'group_token' AS g7 \gset
RESET ROLE;
SELECT id AS lou_row FROM public.round_partners WHERE round_id = :'r7' AND partner_name = 'Lou' \gset
SELECT tests.login_as(:'kay');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'g7', :'lou_row') ->> 'status', 'claimed', '(kay claims "Lou")');
RESET ROLE;
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r7', ARRAY[]::uuid[], ARRAY[]::text[], ARRAY[:'kay']::uuid[]) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks WHERE round_id = :'r7' AND partner_id = :'kay'), 1::bigint,
  '(kay is off and blocked)');
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'kay'), 1::bigint,
  'mike already followed kay before her claim: he still does');


-- ----------------------------------------------------------------------------
-- 5d. The same friend claimed names on two of the poster's rounds
-- ----------------------------------------------------------------------------
-- Coming off one round keeps the follow (the other claim still stands);
-- coming off the last one takes it back. Both ways: Remove me, and the
-- round's golfer taking them off.
SELECT pg_temp.golfer('moe@off.test', now() - interval '1 hour') AS moe \gset
SELECT pg_temp.golfer('tom@off.test', now() - interval '1 hour') AS tom \gset
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 141}'::jsonb) ->> 'id' AS m1 \gset
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 142}'::jsonb) ->> 'id' AS m2 \gset
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 143}'::jsonb) ->> 'id' AS t1 \gset
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 144}'::jsonb) ->> 'id' AS t2 \gset
SELECT public.set_round_partners(:'m1', NULL, ARRAY['Moe']) IS NOT NULL;
SELECT public.set_round_partners(:'m2', NULL, ARRAY['Moe']) IS NOT NULL;
SELECT public.set_round_partners(:'t1', NULL, ARRAY['Tom']) IS NOT NULL;
SELECT public.set_round_partners(:'t2', NULL, ARRAY['Tom']) IS NOT NULL;
SELECT public.get_my_claim_links(:'m1') ->> 'group_token' AS gm1 \gset
SELECT public.get_my_claim_links(:'m2') ->> 'group_token' AS gm2 \gset
SELECT public.get_my_claim_links(:'t1') ->> 'group_token' AS gt1 \gset
SELECT public.get_my_claim_links(:'t2') ->> 'group_token' AS gt2 \gset
RESET ROLE;
SELECT id AS m1_row FROM public.round_partners WHERE round_id = :'m1' AND partner_name = 'Moe' \gset
SELECT id AS m2_row FROM public.round_partners WHERE round_id = :'m2' AND partner_name = 'Moe' \gset
SELECT id AS t1_row FROM public.round_partners WHERE round_id = :'t1' AND partner_name = 'Tom' \gset
SELECT id AS t2_row FROM public.round_partners WHERE round_id = :'t2' AND partner_name = 'Tom' \gset
SELECT tests.login_as(:'moe');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'gm1', :'m1_row') ->> 'status', 'claimed', '(moe claims round 1)');
SELECT tests.assert_eq(public.claim_partner_spot(:'gm2', :'m2_row') ->> 'status', 'claimed', '(and round 2)');
RESET ROLE;
SELECT tests.login_as(:'tom');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'gt1', :'t1_row') ->> 'status', 'claimed', '(tom claims round 1)');
SELECT tests.assert_eq(public.claim_partner_spot(:'gt2', :'t2_row') ->> 'status', 'claimed', '(and round 2)');
RESET ROLE;

-- Remove me on round 1: still claimed on round 2, so mike still follows moe
SELECT tests.login_as(:'moe');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_me_from_round(:'m1') ->> 'status', 'removed', '(moe takes himself off round 1)');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'moe'), 1::bigint,
  'Remove me on one round: mike still follows moe (his claim on round 2 stands)');
SELECT tests.assert_true((SELECT claim_followed_back FROM public.round_partners WHERE id = :'m2_row'),
  '(round 2''s claim now carries the follow note)');
-- ...and off round 2 as well: now the follow goes
SELECT tests.login_as(:'moe');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_me_from_round(:'m2') ->> 'status', 'removed', '(then off round 2)');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'moe'), 0::bigint,
  'off the last round he claimed on: the follow the claims made goes');

-- The round's golfer takes tom off round 1: tom's claim on round 2 keeps the follow
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'t1', ARRAY[]::uuid[], ARRAY[]::text[], ARRAY[:'tom']::uuid[]) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'tom'), 1::bigint,
  'taken off one round by mike: mike still follows tom (his claim on round 2 stands)');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'t2', ARRAY[]::uuid[], ARRAY[]::text[], ARRAY[:'tom']::uuid[]) IS NOT NULL;
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'tom'), 0::bigint,
  'taken off his last claimed round too: the follow goes');

-- A follow the round's golfer made again himself after the claim stays
SELECT pg_temp.golfer('ria@off.test', now() - interval '1 hour') AS ria \gset
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 145}'::jsonb) ->> 'id' AS q1 \gset
SELECT public.set_round_partners(:'q1', NULL, ARRAY['Ria']) IS NOT NULL;
SELECT public.get_my_claim_links(:'q1') ->> 'group_token' AS gq1 \gset
RESET ROLE;
SELECT id AS q1_row FROM public.round_partners WHERE round_id = :'q1' AND partner_name = 'Ria' \gset
SELECT tests.login_as(:'ria');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'gq1', :'q1_row') ->> 'status', 'claimed', '(ria claims)');
RESET ROLE;
-- mike unfollows ria and follows her again, a minute later
DELETE FROM public.follows WHERE follower_id = :'mike' AND following_id = :'ria';
INSERT INTO public.follows (follower_id, following_id, created_at) VALUES (:'mike', :'ria', now() + interval '1 minute');
SELECT tests.login_as(:'ria');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_me_from_round(:'q1') ->> 'status', 'removed', '(ria takes herself off)');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.follows WHERE follower_id = :'mike' AND following_id = :'ria'), 1::bigint,
  'a follow mike made again himself after the claim is left alone');

-- The helper is internal
SELECT tests.assert_false(
  has_function_privilege('authenticated', 'public.dogleg_undo_claim_follow(uuid, uuid, timestamptz)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.dogleg_undo_claim_follow(uuid, uuid, timestamptz)', 'EXECUTE'),
  'nobody can call dogleg_undo_claim_follow directly');


-- ----------------------------------------------------------------------------
-- 5c. A claim taken back still counts toward 5 claims a day
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('cap@off.test', now() - interval '1 hour') AS capper \gset
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
DO $$
DECLARE
  rid uuid;
BEGIN
  FOR i IN 1..6 LOOP
    rid := (tests.api_insert('public.rounds', jsonb_build_object(
      'user_id', tests.user_id('mike@off.test'), 'total_score', 150 + i,
      'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00')) ->> 'id')::uuid;
    PERFORM public.set_round_partners(rid, NULL, ARRAY['Cap']);
    PERFORM public.get_my_claim_links(rid);
  END LOOP;
END $$;
RESET ROLE;
CREATE FUNCTION pg_temp.cap_round(p_score int) RETURNS uuid
LANGUAGE sql AS $$
  SELECT r.id FROM public.rounds r
  WHERE r.total_score = p_score AND r.user_id = tests.user_id('mike@off.test')
$$;
CREATE FUNCTION pg_temp.cap_claim(p_score int) RETURNS text
LANGUAGE sql AS $$
  SELECT public.claim_partner_spot(rp.claim_token, rp.id) ->> 'status'
  FROM public.round_partners rp
  WHERE rp.round_id = pg_temp.cap_round(p_score) AND rp.claim_token IS NOT NULL
$$;
-- (as the owner, with capper's sign-in: the function reads the links as the
-- owner and claims as capper)
SELECT tests.login_as(:'capper');
SELECT tests.assert_eq(
  (SELECT array_agg(pg_temp.cap_claim(150 + i) ORDER BY i) FROM generate_series(1, 5) i),
  ARRAY['claimed', 'claimed', 'claimed', 'claimed', 'claimed'], '(capper claims 5 names)');
SELECT tests.assert_eq(public.remove_me_from_round(pg_temp.cap_round(151)) ->> 'status', 'removed',
  '(then takes himself off one of them)');
SELECT tests.assert_eq(pg_temp.cap_claim(156), 'daily_cap', 'a 6th claim the same day is still refused');
SELECT tests.login_as(:'mike');
SELECT public.set_round_partners(pg_temp.cap_round(152), ARRAY[]::uuid[], ARRAY[]::text[], ARRAY[:'capper']::uuid[]) IS NOT NULL;
SELECT tests.login_as(:'capper');
SELECT tests.assert_eq(pg_temp.cap_claim(156), 'daily_cap', '...also after the round''s golfer took him off another');
-- a day later the limit is free again
UPDATE public.round_partners SET claimed_at = claimed_at - interval '25 hours' WHERE partner_id = :'capper';
UPDATE public.round_claim_blocks SET created_at = created_at - interval '25 hours' WHERE partner_id = :'capper';
SELECT tests.assert_eq(pg_temp.cap_claim(156), 'claimed', 'a day later he can claim again');
SELECT tests.login_anon();


-- ----------------------------------------------------------------------------
-- 6. One set_round_partners; the older call still works; re-runs keep blocks
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq((SELECT count(*) FROM pg_catalog.pg_proc
                        WHERE proname = 'set_round_partners' AND pronamespace = 'public'::regnamespace), 1::bigint,
  'exactly one set_round_partners');
-- the app's older call names three parts
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(
  p_round_id => :'r4', p_partner_ids => ARRAY[]::uuid[], p_names => ARRAY['Pat', 'Al']) -> :'r4'), 2,
  'a call with the three older parts still saves');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name) ORDER BY partner_name NULLS FIRST)
   FROM public.round_partners WHERE round_id = :'r4'),
  ARRAY[:'eve', 'Al'], '(eve, who claimed "Pat", stays: that call is an older list still saying "Pat")');
SELECT count(*) AS blocks_before FROM public.round_claim_blocks \gset
-- a database that still has the older three-part version: pasting the file drops it
CREATE OR REPLACE FUNCTION public.set_round_partners(p_round_id uuid, p_partner_ids uuid[] DEFAULT NULL, p_names text[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
\ir ../security_hardening.sql
\ir ../social_growth.sql
\ir ../weekly_card.sql
\ir ../growth_tracking.sql
\ir ../claim_links.sql
SELECT tests.assert_eq((SELECT count(*) FROM pg_catalog.pg_proc
                        WHERE proname = 'set_round_partners' AND pronamespace = 'public'::regnamespace), 1::bigint,
  'pasting social_growth.sql over the older version leaves one set_round_partners');
SELECT tests.assert_true(
  has_function_privilege('authenticated', 'public.set_round_partners(uuid, uuid[], text[], uuid[])', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.set_round_partners(uuid, uuid[], text[], uuid[])', 'EXECUTE'),
  'signed-in golfers can call it, visitors can''t');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_blocks), :'blocks_before'::bigint, 'blocks survive re-runs');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r3', ARRAY[:'sam']::uuid[], ARRAY['Kim']) IS NOT NULL;
SELECT public.get_my_claim_links(:'r3') IS NOT NULL;
RESET ROLE;
SELECT id AS kim_row FROM public.round_partners WHERE round_id = :'r3' AND partner_name = 'Kim' \gset
SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', :'g3', :'kim_row'), 'P0002');
RESET ROLE;
