-- ============================================================================
-- test_claim_40_partner_rules.sql — the partner list after claims, removed
-- names, and the 7-day rule (social_growth.sql part 6, claim_links.sql
-- part 8)
-- ============================================================================
-- * Re-saving the partner list (with the claimed golfer's id, as the app
--   does) keeps the claimed row, its link and every name's link; a
--   case-only rename keeps the row and its link. A list from before the
--   claim (the typed name, not the golfer) keeps the claimed golfer; a
--   list with both the golfer and the same name adds a second friend.
-- * remove_partner_name ("Remove my name", no account needed): only a name
--   not claimed yet, from that round's group link or the name's own link;
--   anything else is {"status": "unavailable"}. It sends nothing. The name
--   then stays off: saving the list with it again (any letter case, extra
--   spaces) quietly leaves it off.
-- * The 7-day rule: set_round_partners and link_partner_round tell nobody
--   about a round typed in more than 7 days after playing it, or played
--   more than 7 days ago; the tagging and linking still happen. A round
--   played exactly 7 days ago still counts.
-- * When "logged their score" goes out (from link_partner_round, or when
--   set_round_partners links two rounds of the same day), the "x posted a
--   round" note about the same round is taken back: one message, not two.
-- ============================================================================

SELECT tests.create_user('mike@rules.test')  AS mike  \gset
SELECT tests.create_user('jake@rules.test')  AS jake  \gset
SELECT tests.create_user('sam@rules.test')   AS sam   \gset
SELECT tests.create_user('bo@rules.test')    AS bo    \gset
SELECT tests.create_course('rancho') AS course \gset
-- mike <-> sam, bo -> mike
INSERT INTO public.follows (follower_id, following_id) VALUES (:'mike', :'sam'), (:'sam', :'mike'), (:'bo', :'mike');

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00'      AS d0  \gset
SELECT to_char(current_date - 7, 'YYYY-MM-DD') || 'T00:00:00'  AS d7  \gset
SELECT to_char(current_date - 8, 'YYYY-MM-DD') || 'T00:00:00'  AS d8  \gset
SELECT to_char(current_date - 10, 'YYYY-MM-DD') || 'T00:00:00' AS d10 \gset
SELECT jsonb_build_object('course_id', :'course', 'club_name', 'Rancho Park', 'holes_declared', 18) AS base \gset

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 84, 'played_at', :'d0')) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', NULL, ARRAY['Jake', 'Dave', 'Ann']);
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS group_token \gset
RESET ROLE;
SELECT id AS jake_row, claim_token AS jake_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT id AS dave_row, claim_token AS dave_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Dave' \gset
SELECT id AS ann_row,  claim_token AS ann_token  FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Ann'  \gset

SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'jake_token', :'jake_row');
RESET ROLE;
SELECT claimed_at AS jake_claimed_at FROM public.round_partners WHERE id = :'jake_row' \gset


-- ----------------------------------------------------------------------------
-- 1. Re-saving keeps claimed rows and every link
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
-- the app passes the claimed golfer's id, and the names as shown (Dave renamed "DAVE")
SELECT public.set_round_partners(:'r', ARRAY[:'jake']::uuid[], ARRAY['DAVE', 'Ann']);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('partner_id', partner_id, 'token', claim_token, 'claimed_at', claimed_at)
   FROM public.round_partners WHERE id = :'jake_row'),
  jsonb_build_object('partner_id', :'jake', 'token', :'jake_token', 'claimed_at', :'jake_claimed_at'::timestamptz),
  'jake''s claimed row is the same row, with its link and claim time');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('id', id, 'name', partner_name, 'token', claim_token)
   FROM public.round_partners WHERE round_id = :'r' AND lower(partner_name) = 'dave'),
  jsonb_build_object('id', :'dave_row', 'name', 'DAVE', 'token', :'dave_token'),
  'a case-only rename keeps the row and its link');
SELECT tests.assert_eq((SELECT claim_token FROM public.round_partners WHERE id = :'ann_row'), :'ann_token',
  'Ann keeps her link');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'partner_tag'), 0,
  'a re-save tells nobody (jake was already on the round)');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_my_claim_links(:'r') ->> 'group_token', :'group_token', 'the group link stays');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. remove_partner_name: what it refuses
-- ----------------------------------------------------------------------------
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.remove_partner_name('abcdefghjkmn', :'dave_row'), '{"status": "unavailable"}'::jsonb,
  'an unknown link');
SELECT tests.assert_eq(public.remove_partner_name('', :'dave_row'), '{"status": "unavailable"}'::jsonb, 'no link');
SELECT tests.assert_eq(public.remove_partner_name(:'group_token', NULL), '{"status": "unavailable"}'::jsonb, 'no name');
SELECT tests.assert_eq(public.remove_partner_name(:'ann_token', :'dave_row'), '{"status": "unavailable"}'::jsonb,
  'a name''s own link can''t remove another name');
SELECT tests.assert_eq(public.remove_partner_name(:'group_token', :'jake_row'), '{"status": "unavailable"}'::jsonb,
  'a claimed name can''t be removed this way');
SELECT tests.assert_eq(public.remove_partner_name(:'jake_token', :'jake_row'), '{"status": "unavailable"}'::jsonb,
  '...not even from its own link');
SELECT tests.assert_eq(public.remove_partner_name(:'group_token', gen_random_uuid()), '{"status": "unavailable"}'::jsonb,
  'a name that isn''t on the round');
RESET ROLE;
UPDATE public.rounds SET is_private = true WHERE id = :'r';
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.remove_partner_name(:'dave_token', :'dave_row'), '{"status": "unavailable"}'::jsonb,
  'a round that can''t be claimed (private)');
RESET ROLE;
UPDATE public.rounds SET is_private = false WHERE id = :'r';
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r'), 3, '(nothing was removed)');


-- ----------------------------------------------------------------------------
-- 3. remove_partner_name works, and the name stays off
-- ----------------------------------------------------------------------------
SELECT count(*) AS notes_before FROM public.notifications \gset
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.remove_partner_name(upper(:'dave_token'), :'dave_row'), '{"status": "removed"}'::jsonb,
  'Dave removes his name from his own link, signed out');
SELECT tests.assert_eq(public.remove_partner_name(:'dave_token', :'dave_row'), '{"status": "unavailable"}'::jsonb,
  '...once (the link went with the name)');
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_partner_name(:'group_token', :'ann_row'), '{"status": "removed"}'::jsonb,
  'someone signed in can remove a name from the group link too');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(name_lower ORDER BY name_lower) FROM public.round_name_removals WHERE round_id = :'r'),
  ARRAY['ann', 'dave'], 'only the names are kept, in small letters');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r'), 1, 'only jake is left');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), :'notes_before'::bigint, 'nobody was told');

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'jake']::uuid[], ARRAY['  dAvE ', 'ANN', 'Eve']) -> :'r' AS saved \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(:'saved'::jsonb) WITH ORDINALITY x(e, o)),
  ARRAY['jake', 'Eve'], 'saving Dave and Ann again quietly leaves them off; the rest is saved');


-- ----------------------------------------------------------------------------
-- 4. The 7-day rule in set_round_partners
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
-- typed in today, played 10 days ago
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 90, 'played_at', :'d10')) ->> 'id' AS r_late \gset
SELECT public.set_round_partners(:'r_late', ARRAY[:'bo']::uuid[], NULL);
-- played exactly 7 days ago (posted then): still counts
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 91, 'played_at', :'d7')) ->> 'id' AS r7 \gset
-- played 8 days ago (posted then)
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 92, 'played_at', :'d8')) ->> 'id' AS r8 \gset
RESET ROLE;
UPDATE public.rounds SET created_at = now() - interval '7 days' WHERE id = :'r7';
UPDATE public.rounds SET created_at = now() - interval '8 days' WHERE id = :'r8';
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r7', ARRAY[:'bo']::uuid[], NULL);
SELECT public.set_round_partners(:'r8', ARRAY[:'bo']::uuid[], NULL);
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT array_agg(round_id::text ORDER BY round_id) FROM public.round_partners WHERE partner_id = :'bo'),
  (SELECT array_agg(x ORDER BY x) FROM unnest(ARRAY[:'r_late', :'r7', :'r8']) x),
  'bo is tagged on all three rounds');
SELECT tests.assert_eq(
  (SELECT array_agg(round_id::text) FROM public.notifications WHERE user_id = :'bo' AND type = 'partner_tag'),
  ARRAY[:'r7'],
  'bo hears only about the round played 7 days ago; not the one typed in 10 days late, nor the one played 8 days ago');


-- ----------------------------------------------------------------------------
-- 5. The 7-day rule in link_partner_round (linking still happens)
-- ----------------------------------------------------------------------------
-- bo logs his own round of the late game, today (so typed in 10 days late)
SELECT tests.login_as(:'bo');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'bo', 'total_score', 100, 'played_at', :'d10')) ->> 'id' AS rb_late \gset
SELECT public.link_partner_round(:'r_late', :'rb_late') AS link1 \gset
-- ...and of the 8-day-old game, posted back then
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'bo', 'total_score', 101, 'played_at', :'d8')) ->> 'id' AS rb8 \gset
RESET ROLE;
UPDATE public.rounds SET created_at = now() - interval '8 days' WHERE id = :'rb8';
SELECT tests.login_as(:'bo');
SET ROLE authenticated;
SELECT public.link_partner_round(:'r8', :'rb8') AS link2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  ARRAY[:'link1'::jsonb ->> 'status', :'link1'::jsonb ->> 'tagged_back', :'link2'::jsonb ->> 'status', :'link2'::jsonb ->> 'tagged_back'],
  ARRAY['linked', 'true', 'linked', 'true'], 'both rounds link, and mike is tagged back on each');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'r_late' AND partner_id = :'bo'),
  :'rb_late'::uuid, '(mike''s late round points at bo''s)');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'mike' AND actor_id = :'bo' AND type <> 'follow'), 0,
  'mike is told about neither (typed in 10 days late; played 8 days ago)');


-- ----------------------------------------------------------------------------
-- 6. One message, not two
-- ----------------------------------------------------------------------------
-- sam (mutual follow) posts today's round: mike gets "sam posted a round"
-- (sam already has a round, so it isn't his first)
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 79, 'played_at', :'d10')) ->> 'id' AS rs_old \gset
RESET ROLE;
UPDATE public.rounds SET created_at = now() - interval '10 days' WHERE id = :'rs_old';
-- mike tags sam on a new round of today
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 83, 'played_at', :'d0')) ->> 'id' AS rm \gset
SELECT public.set_round_partners(:'rm', ARRAY[:'sam']::uuid[], NULL);
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 88, 'played_at', :'d0')) ->> 'id' AS rs \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type IN ('friend_round', 'milestone')) FROM public.notifications
   WHERE user_id = :'mike' AND actor_id = :'sam' AND round_id = :'rs'),
  ARRAY[true], '(mike got "sam posted a round: 88", or a big-moment note about it)');
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT public.link_partner_round(:'rm', :'rs');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type || ': ' || message) FROM public.notifications WHERE user_id = :'mike' AND actor_id = :'sam' AND round_id = :'rs'),
  ARRAY['partner_tag: sam logged their score from your round: 88'],
  'link_partner_round: mike has one note about sam''s round, "logged their score"');

-- The same when set_round_partners links two rounds of the same day:
-- sam tags mike first (sam's round), then mike posts and tags sam
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 87, 'played_at', :'d0')) ->> 'id' AS rs2 \gset
SELECT public.set_round_partners(:'rs2', ARRAY[:'mike']::uuid[], NULL);
RESET ROLE;
-- (12 hours later, so mike's next round reaches sam again)
UPDATE public.notifications SET created_at = now() - interval '13 hours' WHERE user_id = :'sam' AND actor_id = :'mike';
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 82, 'played_at', :'d0')) ->> 'id' AS rm2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type IN ('friend_round', 'milestone')) FROM public.notifications
   WHERE user_id = :'sam' AND actor_id = :'mike' AND round_id = :'rm2'),
  ARRAY[true], '(sam got "mike posted a round: 82", or a big-moment note about it)');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'rm2', ARRAY[:'sam']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rs2' AND partner_id = :'mike'),
  :'rm2'::uuid, '(the two rounds of the same day are linked)');
SELECT tests.assert_eq(
  (SELECT array_agg(type || ': ' || message) FROM public.notifications WHERE user_id = :'sam' AND actor_id = :'mike' AND round_id = :'rm2'),
  ARRAY['partner_tag: mike logged their score from your round: 82'],
  'set_round_partners: sam has one note about mike''s round, "logged their score"');


-- ----------------------------------------------------------------------------
-- 7. A list saved by an app that hadn't seen the claim yet keeps the claim
-- ----------------------------------------------------------------------------
-- Mike's picker loaded "Jake, Dave" before Jake claimed his name. When Mike
-- saves that list (with a new name), it still sends the name "Jake", not
-- Jake's account. Jake stays on the round as the same row (his link, his
-- claim and his round's link kept) and "Jake" isn't added again as a name.
SELECT tests.create_user('kim@rules.test') AS kim \gset
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'mike', 'total_score', 81, 'played_at', :'d0')) ->> 'id' AS r7 \gset
SELECT public.set_round_partners(:'r7', NULL, ARRAY['Jake', 'Dave']);
SELECT public.get_my_claim_links(:'r7') ->> 'group_token' AS group7 \gset
RESET ROLE;
SELECT id AS jake7_row, claim_token AS jake7_token FROM public.round_partners WHERE round_id = :'r7' AND partner_name = 'Jake' \gset
SELECT tests.login_as(:'kim');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'group7', :'jake7_row') ->> 'status', 'claimed', '(kim claims "Jake")');
-- ...and logs her own round from Mike's
SELECT tests.api_insert('public.rounds', :'base'::jsonb
  || jsonb_build_object('user_id', :'kim', 'total_score', 92, 'played_at', :'d0')) ->> 'id' AS rk7 \gset
SELECT public.link_partner_round(:'r7', :'rk7');
RESET ROLE;
SELECT tests.assert_eq((SELECT claimed_name FROM public.round_partners WHERE id = :'jake7_row'), 'Jake',
  'the claim keeps the typed name with the claimed row');
SELECT claimed_at AS kim_claimed_at FROM public.round_partners WHERE id = :'jake7_row' \gset
SELECT count(*) AS notes7 FROM public.notifications WHERE user_id IN (:'mike', :'kim') \gset

-- The out-of-date list: no golfers, the names Jake and Dave, plus Tom
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r7', ARRAY[]::uuid[], ARRAY['Jake', 'Dave', 'Tom']) -> :'r7' AS stale7 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('partner_id', partner_id, 'name', partner_name, 'token', claim_token,
                             'claimed_at', claimed_at, 'their_round', partner_round_id)
   FROM public.round_partners WHERE id = :'jake7_row'),
  jsonb_build_object('partner_id', :'kim', 'name', NULL, 'token', :'jake7_token',
                     'claimed_at', :'kim_claimed_at'::timestamptz, 'their_round', :'rk7'),
  'kim stays on the round: the same row, with its link, claim time and her round');
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(:'stale7'::jsonb) WITH ORDINALITY x(e, o)),
  ARRAY['kim', 'Dave', 'Tom'], 'the saved list (what the app shows next): kim, Dave, Tom; no second "Jake"');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r7' AND lower(partner_name) = 'jake'), 0,
  '"Jake" isn''t added again as a name');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id IN (:'mike', :'kim')), :'notes7'::bigint,
  'nothing sent and nothing taken back (mike''s "kim logged their score" stays)');
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'jake7_token') -> 'claimed', '["kim"]'::jsonb,
  'Jake''s own link still says who claimed it');
RESET ROLE;

-- Any letter case and extra spaces
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r7', NULL, ARRAY['  jAKE ', 'Dave', 'Tom']);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name) ORDER BY partner_name NULLS FIRST)
   FROM public.round_partners WHERE round_id = :'r7'),
  ARRAY[:'kim', 'Dave', 'Tom'], '" jAKE " keeps kim too (no name "jAKE" added)');

-- The golfer and the name both sent: a list that already shows kim is up
-- to date, so "Jake" is a second friend called Jake, and is added
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r7', ARRAY[:'kim']::uuid[], ARRAY['Jake', 'Dave']);
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(partner_id::text, partner_name) ORDER BY partner_name NULLS FIRST)
   FROM public.round_partners WHERE round_id = :'r7'),
  ARRAY[:'kim', 'Dave', 'Jake'], 'kim and "Jake" together: kim, and a new name "Jake" (another friend)');
SELECT tests.assert_eq((SELECT id FROM public.round_partners WHERE round_id = :'r7' AND partner_id = :'kim'), :'jake7_row'::uuid,
  '(kim is still the same row)');

-- The 7-partner limit counts kim once
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(:'r7', NULL,
  ARRAY['Jake', 'Dave', 'Al', 'Bea', 'Cy', 'Di', 'Ed']) -> :'r7'), 7, 'Jake (kim) and six names: 7, allowed');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, %L::text[])', :'r7',
  ARRAY['Jake', 'Dave', 'Al', 'Bea', 'Cy', 'Di', 'Ed', 'Fay']), '22023', '%up to 7%');

-- Taking kim off on purpose (neither her nor "Jake" on the list) still works
SELECT public.set_round_partners(:'r7', NULL, ARRAY['Dave']);
RESET ROLE;
SELECT tests.assert_eq((SELECT array_agg(coalesce(partner_id::text, partner_name)) FROM public.round_partners WHERE round_id = :'r7'),
  ARRAY['Dave'], 'leaving both off the list takes kim off the round');

-- Before claim_links.sql (no claim columns), a save works exactly as before
ALTER TABLE public.round_partners DROP COLUMN claimed_name, DROP COLUMN claimed_at;
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'partner_name' ORDER BY e ->> 'partner_name')
   FROM jsonb_array_elements(public.set_round_partners(:'r7', NULL, ARRAY['Dave', 'Jake']) -> :'r7') e),
  ARRAY['Dave', 'Jake'], 'without the claim columns, names save as before');
RESET ROLE;
\ir ../claim_links.sql
SELECT tests.assert_eq((SELECT count(*) FROM pg_catalog.pg_attribute
                        WHERE attrelid = 'public.round_partners'::regclass AND attname IN ('claimed_at', 'claimed_name')
                          AND NOT attisdropped), 2::bigint, '(claim_links.sql puts the columns back)');
