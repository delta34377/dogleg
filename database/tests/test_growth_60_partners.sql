-- ============================================================================
-- test_growth_60_partners.sql — "Played with" playing-partner tags
-- (social_growth.sql part 6)
-- ============================================================================
-- * Nobody writes round_partners directly, and signed-out visitors can't
--   read it or call the functions.
-- * set_round_partners: only on your own (visible) round, not when banned;
--   a newly tagged golfer must follow you or have tagged you before (YOU
--   following THEM is not enough: anyone can follow anyone), not banned,
--   with a username; names are tidied, each once, 1-40 characters; at most 7
--   partners; no Dogleg golfers on a private round. Re-saving the same list
--   changes nothing (same rows, no new notifications); a partner taken off
--   loses their row and their notification; someone already tagged stays
--   even after an unfollow. Newly tagged golfers get one 'partner_tag'
--   notification, at most 3 a day from the same golfer.
-- * link_partner_round: only a tagged golfer, with their own public round;
--   links both rounds, tags the original golfer back and tells them once;
--   re-linking moves the link. Tagging each other on rounds played the same
--   day links them too (with the "logged their score" message).
-- * Privacy: rows, partner scores and notifications disappear while a round
--   is private or hidden, or a golfer is banned.
-- * remove_me_from_round: a tagged golfer takes themselves off (only
--   themselves), loses the notification, their own round is unlinked, and
--   they can't be put back on that round (set_round_partners quietly leaves
--   them off; link_partner_round doesn't tag them back on it).
-- * get_recent_partners; deleting rounds (cascade / unlink) still works for
--   the app; the file and security_hardening.sql re-run without losing tags.
-- ============================================================================

SELECT tests.create_user('mark@partner.test')     AS mark     \gset
SELECT tests.create_user('sam@partner.test')      AS sam      \gset
SELECT tests.create_user('fan@partner.test')      AS fan      \gset
SELECT tests.create_user('idol@partner.test')     AS idol     \gset
SELECT tests.create_user('stranger@partner.test') AS stranger \gset
SELECT tests.create_user('banned@partner.test')   AS banned   \gset
SELECT tests.create_user('nameless@partner.test') AS nameless \gset
SELECT tests.create_user('oldpal@partner.test')   AS oldpal   \gset
SELECT tests.create_user('chatty@partner.test')   AS chatty   \gset
SELECT tests.create_user('quiet@partner.test')    AS quiet    \gset
SELECT tests.create_user('celeb@partner.test')    AS celeb    \gset
SELECT tests.create_course('torrey') AS course \gset

-- mark <-> sam, fan -> mark, idol -> mark, banned <-> mark (banned),
-- nameless -> mark (no username), oldpal -> mark, quiet -> chatty, and
-- mark -> celeb (mark follows celeb; celeb doesn't follow mark)
INSERT INTO public.follows (follower_id, following_id) VALUES
  (:'mark', :'sam'), (:'sam', :'mark'),
  (:'fan', :'mark'),
  (:'idol', :'mark'),
  (:'banned', :'mark'), (:'mark', :'banned'),
  (:'nameless', :'mark'),
  (:'oldpal', :'mark'),
  (:'quiet', :'chatty'),
  (:'mark', :'celeb');
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';
UPDATE public.profiles SET username = NULL WHERE id = :'nameless';

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00'     AS today     \gset
SELECT to_char(current_date - 1, 'YYYY-MM-DD') || 'T00:00:00' AS yesterday \gset

SELECT jsonb_build_object('course_id', :'course', 'tee_id', :'course' || '-white',
                          'club_name', 'TORREY PINES GOLF COURSE', 'course_name', 'South',
                          'holes_declared', 18, 'played_at', :'today') AS base_row \gset

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'mark', 'total_score', 84)) ->> 'id' AS r \gset
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'mark', 'total_score', 86, 'is_private', true)) ->> 'id' AS r_priv \gset
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'mark', 'total_score', 95, 'played_at', '2026-08-01T00:00:00')) ->> 'id' AS r_old \gset
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 1. Nobody writes the table directly; signed-out visitors get nothing
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.round_partners',
  jsonb_build_object('round_id', %L, 'tagger_id', %L, 'partner_id', %L))$q$, :'r', :'mark', :'sam'),
  '42501', '%permission denied%');
SELECT tests.expect_error(format($q$UPDATE public.round_partners SET partner_name = 'x' WHERE round_id = %L$q$, :'r'),
  '42501', '%permission denied%');
SELECT tests.expect_error(format($q$DELETE FROM public.round_partners WHERE round_id = %L$q$, :'r'),
  '42501', '%permission denied%');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT 1 FROM public.round_partners', '42501');
SELECT tests.expect_error(format('SELECT public.get_round_partners(ARRAY[%L]::uuid[])', :'r'), '42501');
SELECT tests.expect_error(format($q$SELECT public.set_round_partners(%L, ARRAY[]::uuid[], ARRAY['x'])$q$, :'r'), '42501');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'r'), '42501');
SELECT tests.expect_error('SELECT public.get_recent_partners()', '42501');
RESET ROLE;

-- The authenticated role without a signed-in user
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT public.set_round_partners(%L, NULL, ARRAY['x'])$q$, :'r'), '42501', 'Sign in first');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'r'), '42501', 'Sign in first');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 2. mark tags three golfers and two names
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'sam', :'fan', :'idol', :'mark', :'sam']::uuid[],
  ARRAY['  Uncle   Bob ', 'uncle bob', 'Dave', '', '   ', NULL]) AS saved \gset
RESET ROLE;

SELECT tests.assert_eq((SELECT array_agg(k) FROM jsonb_object_keys(:'saved'::jsonb) k), ARRAY[:'r'],
  'returns the round''s partners, keyed by round id');
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(:'saved'::jsonb -> :'r') WITH ORDINALITY AS x(e, o)),
  ARRAY['fan', 'idol', 'sam', 'Dave', 'Uncle Bob'],
  'golfers first, then names; yourself, repeats and blanks dropped; names tidied');
SELECT tests.assert_eq(
  (SELECT e FROM jsonb_array_elements(:'saved'::jsonb -> :'r') e WHERE e ->> 'username' = 'sam'),
  jsonb_build_object('partner_id', :'sam', 'username', 'sam', 'full_name', 'Sam', 'avatar_url', NULL,
                     'partner_name', NULL, 'partner_round_id', NULL, 'partner_score', NULL),
  'a golfer entry, not linked yet');
SELECT tests.assert_eq(
  (SELECT e FROM jsonb_array_elements(:'saved'::jsonb -> :'r') e WHERE e ->> 'partner_name' = 'Dave'),
  '{"partner_id": null, "username": null, "full_name": null, "avatar_url": null, "partner_name": "Dave",
    "partner_round_id": null, "partner_score": null}'::jsonb,
  'a name entry');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r' AND tagger_id = :'mark'), 5,
  'five rows, all tagged by mark');

SELECT tests.assert_eq(
  (SELECT array_agg(user_id ORDER BY user_id) FROM public.notifications WHERE type = 'partner_tag'),
  (SELECT array_agg(u ORDER BY u) FROM unnest(ARRAY[:'sam', :'fan', :'idol']::uuid[]) u),
  'each tagged golfer gets one partner_tag notification');
SELECT tests.assert_eq(
  (SELECT DISTINCT actor_id::text || ' ' || round_id::text || ' ' || message
   FROM public.notifications WHERE type = 'partner_tag'),
  :'mark' || ' ' || :'r' || ' mark played with you at Torrey Pines Golf Course. Log your score from the round →',
  'from mark, about the round, naming the course');

-- The tagged golfer reads it through the app, and sees the partners
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count($q$SELECT 1 FROM public.notifications WHERE type = 'partner_tag'$q$), 1,
  'sam can read his notification');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.round_partners WHERE round_id = %L', :'r')), 5,
  'anyone signed in can read the partners of a public round');
SELECT tests.assert_eq(jsonb_array_length(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r'), 5,
  'get_round_partners for someone else''s public round');
SELECT tests.assert_eq(public.get_round_partners(
  ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 100)) || ARRAY[:'r']::uuid[]), '{}'::jsonb,
  'only the first 100 ids are looked at');
SELECT tests.assert_true(public.get_round_partners(
  ARRAY[:'r', :'r']::uuid[] || ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 150))) ? :'r',
  '(repeats count once)');
SELECT tests.assert_eq(public.get_round_partners(NULL), '{}'::jsonb, 'no ids: {}');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 3. What can't be tagged (and nothing changes when refused)
-- ----------------------------------------------------------------------------
SELECT array_agg(id ORDER BY id)::text AS ids_before FROM public.round_partners WHERE round_id = :'r' \gset

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L, %L]::uuid[], NULL)', :'r', :'sam', :'stranger'),
  '22023', 'stranger doesn''t follow you yet, so you can''t tag them. Add them by name instead.');
-- Following someone yourself is not enough (anyone can follow anyone)
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L]::uuid[], NULL)', :'r', :'celeb'),
  '22023', 'celeb doesn''t follow you yet%');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L]::uuid[], NULL)', :'r', :'banned'),
  '22023', '%can''t be tagged%');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L]::uuid[], NULL)', :'r', :'nameless'),
  '22023', '%can''t be tagged%');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[gen_random_uuid()], NULL)', :'r'),
  '22023', '%can''t be tagged%');
SELECT tests.expect_error(format($q$SELECT public.set_round_partners(%L, NULL, ARRAY['a','b','c','d','e','f','g','h'])$q$, :'r'),
  '22023', '%up to 7%');
SELECT tests.expect_error(format($q$SELECT public.set_round_partners(%L, ARRAY[%L, %L, %L]::uuid[], ARRAY['a','b','c','d','e'])$q$,
  :'r', :'sam', :'fan', :'idol'), '22023', '%up to 7%');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, ARRAY[%L])', :'r', repeat('x', 41)),
  '22023', '%40 characters%');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, ARRAY[''x''])', gen_random_uuid()),
  '42501', '%own rounds%');
SELECT tests.login_as(:'sam');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, ARRAY[''x''])', :'r'),
  '42501', '%own rounds%');
RESET ROLE;

SELECT tests.assert_eq((SELECT array_agg(id ORDER BY id)::text FROM public.round_partners WHERE round_id = :'r'),
  :'ids_before', 'refused saves changed nothing');

-- Exactly 7 is fine, and a 40-character name is fine
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(:'r_old', NULL,
  ARRAY['a', 'b', 'c', 'd', 'e', 'f', repeat('y', 40)]) -> :'r_old'), 7, 'seven partners is the most');
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(:'r_old', NULL, NULL) -> :'r_old'), 0,
  'and an empty list clears them');
RESET ROLE;

-- A banned golfer can't tag anyone
UPDATE public.profiles SET is_banned = true WHERE id = :'mark';
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, ARRAY[''x''])', :'r'),
  '42501', '%can''t tag%');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'mark';


-- ----------------------------------------------------------------------------
-- 4. Re-saving: same list = no change; removals; already tagged stays
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'idol', :'sam', :'fan']::uuid[], ARRAY['Dave', 'Uncle Bob']);
RESET ROLE;
SELECT tests.assert_eq((SELECT array_agg(id ORDER BY id)::text FROM public.round_partners WHERE round_id = :'r'),
  :'ids_before', 'the same list again keeps the same rows');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'partner_tag'), 3,
  '...and tells nobody again');

SELECT id AS bob_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Uncle Bob' \gset
SELECT id AS sam_row FROM public.round_partners WHERE round_id = :'r' AND partner_id = :'sam' \gset

-- fan and Dave come off; "Uncle Bob" is re-spelled
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'sam', :'idol']::uuid[], ARRAY['UNCLE bob']) AS saved \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(:'saved'::jsonb -> :'r') WITH ORDINALITY AS x(e, o)),
  ARRAY['idol', 'sam', 'UNCLE bob'], 'fan and Dave are off the round');
SELECT tests.assert_eq((SELECT partner_name FROM public.round_partners WHERE id = :'bob_row'), 'UNCLE bob',
  'a kept name keeps its row and takes the new spelling');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE id = :'sam_row'), 1, 'sam keeps his row');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'partner_tag' AND user_id = :'fan'), 0,
  'fan''s "played with you" is taken back');

-- Already tagged golfers stay after an unfollow; a NEW tag needs the follow
DELETE FROM public.follows WHERE follower_id = :'sam' AND following_id = :'mark';
DELETE FROM public.follows WHERE follower_id = :'mark' AND following_id = :'sam';
DELETE FROM public.follows WHERE follower_id = :'fan' AND following_id = :'mark';
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(:'r', ARRAY[:'sam', :'idol']::uuid[],
  ARRAY['UNCLE bob']) -> :'r'), 3, 'sam stays tagged after they stopped following each other');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L, %L, %L]::uuid[], NULL)',
  :'r', :'sam', :'idol', :'fan'), '22023', 'fan doesn''t follow you yet%');
RESET ROLE;
INSERT INTO public.follows (follower_id, following_id) VALUES
  (:'sam', :'mark'), (:'mark', :'sam'), (:'fan', :'mark');

-- fan back on (fan follows mark): told again
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'sam', :'idol', :'fan']::uuid[], ARRAY['UNCLE bob']);
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE type = 'partner_tag' AND user_id = :'fan'), 1,
  'fan is told again');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r'), 4,
  'sam, idol, fan and Uncle Bob');


-- ----------------------------------------------------------------------------
-- 5. Private rounds
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L]::uuid[], NULL)', :'r_priv', :'sam'),
  '22023', '%private%by name instead%');
SELECT tests.assert_eq(jsonb_array_length(public.set_round_partners(:'r_priv', NULL, ARRAY['Dave']) -> :'r_priv'), 1,
  'names are fine on a private round');
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.round_partners WHERE round_id = %L', :'r_priv')), 0,
  'nobody else can read a private round''s partners');
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r_priv']::uuid[]), '{}'::jsonb,
  '...or get them from get_round_partners');
RESET ROLE;
-- Still sam, but run as the owner (no RLS), the way set_round_partners and
-- link_partner_round call it: it checks privacy itself
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r_priv', :'r']::uuid[]) ?| ARRAY[:'r_priv'], false,
  'get_round_partners hides a private round even without RLS');

-- mark's tagged round made private afterwards: it all disappears for sam
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_update('public.rounds', '{"is_private": true}', format('id = %L', :'r'));
SELECT tests.assert_eq(jsonb_array_length(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r'), 4,
  'mark still sees the partners of his own private round');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, ARRAY[%L]::uuid[], NULL)', :'r', :'sam'),
  '22023', '%private%');
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.round_partners WHERE round_id = %L', :'r')), 0,
  'private now: sam can''t read the rows');
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r']::uuid[]), '{}'::jsonb, '...or get them');
SELECT tests.assert_eq(tests.query_count($q$SELECT 1 FROM public.notifications WHERE type = 'partner_tag'$q$), 0,
  '...and his notification about it is hidden');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'r_priv'), '42501');
RESET ROLE;
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_update('public.rounds', '{"is_private": false}', format('id = %L', :'r'));
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count($q$SELECT 1 FROM public.notifications WHERE type = 'partner_tag'$q$), 1,
  'public again: the notification is back');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 6. Hidden rounds and banned golfers
-- ----------------------------------------------------------------------------
UPDATE public.rounds SET is_deleted = true WHERE id = :'r';   -- a moderator hides it
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.round_partners WHERE round_id = %L', :'r')), 0,
  'hidden round: no rows');
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r']::uuid[]), '{}'::jsonb, 'hidden round: not in the result');
SELECT tests.assert_eq(tests.query_count($q$SELECT 1 FROM public.notifications WHERE type = 'partner_tag'$q$), 0,
  'hidden round: notification hidden');
SELECT tests.login_as(:'mark');
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r']::uuid[]), '{}'::jsonb, 'not even for its golfer');
SELECT tests.expect_error(format('SELECT public.set_round_partners(%L, NULL, NULL)', :'r'), '42501', '%own rounds%');
RESET ROLE;
UPDATE public.rounds SET is_deleted = false WHERE id = :'r';

UPDATE public.profiles SET is_banned = true WHERE id = :'idol';
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r') WITH ORDINALITY AS x(e, o)),
  ARRAY['sam', 'fan', 'UNCLE bob'], 'a banned partner is left out (the rest in the order they were added)');
SELECT tests.assert_eq(tests.query_count(format('SELECT 1 FROM public.round_partners WHERE partner_id = %L', :'idol')), 0,
  '...of table reads too');
-- (set_round_partners builds its answer as the owner, so it filters itself)
SELECT tests.login_as(:'mark');
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(e ->> 'username', e ->> 'partner_name') ORDER BY o)
   FROM jsonb_array_elements(public.set_round_partners(:'r', ARRAY[:'sam', :'idol', :'fan']::uuid[], ARRAY['UNCLE bob']) -> :'r')
        WITH ORDINALITY AS x(e, o)),
  ARRAY['sam', 'fan', 'UNCLE bob'], '...and of what set_round_partners returns');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r'), 4,
  '(idol is still tagged, and shows again if unbanned)');
UPDATE public.profiles SET is_banned = false WHERE id = :'idol';

UPDATE public.profiles SET is_banned = true WHERE id = :'mark';
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_round_partners(ARRAY[:'r']::uuid[]), '{}'::jsonb, 'a banned golfer''s round: nothing');
SELECT tests.assert_eq(tests.query_count($q$SELECT 1 FROM public.notifications WHERE type = 'partner_tag'$q$), 0,
  'a banned golfer''s partner_tag notifications are hidden');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'mark';


-- ----------------------------------------------------------------------------
-- 7. sam logs his score from the round and links it
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 88)) ->> 'id' AS rs \gset
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 90, 'is_private', true)) ->> 'id' AS rs_priv \gset
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'rs_priv'),
  '22023', '%private%');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'r'),
  '42501', '%your own round%');
SELECT public.link_partner_round(:'r', :'rs') AS linked \gset
RESET ROLE;

SELECT tests.assert_eq(:'linked'::jsonb ->> 'status', 'linked', 'linked');
SELECT tests.assert_eq((:'linked'::jsonb ->> 'tagged_back')::boolean, true, 'mark is tagged back');
SELECT tests.assert_eq((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'linked'::jsonb -> 'partners') k),
  (SELECT array_agg(k ORDER BY k) FROM unnest(ARRAY[:'r', :'rs']) k), 'with both rounds'' partners');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE id = :'sam_row'), :'rs'::uuid,
  'mark''s round points at sam''s');
SELECT tests.assert_eq(
  (SELECT tagger_id::text || ' ' || partner_id::text || ' ' || partner_round_id::text
   FROM public.round_partners WHERE round_id = :'rs'),
  :'sam' || ' ' || :'mark' || ' ' || :'r', 'sam''s round tags mark, pointing at mark''s round');
SELECT tests.assert_eq(
  (SELECT array_agg(actor_id::text || ' ' || round_id::text || ' ' || message)
   FROM public.notifications WHERE user_id = :'mark' AND type = 'partner_tag'),
  ARRAY[:'sam' || ' ' || :'rs' || ' sam logged their score from your round: 88'],
  'mark hears once, about sam''s round');

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_eq(
  (SELECT e ->> 'partner_round_id' || ' ' || (e ->> 'partner_score')
   FROM jsonb_array_elements(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r') e
   WHERE e ->> 'username' = 'sam'),
  :'rs' || ' 88', 'mark''s round card shows sam''s score');
RESET ROLE;

-- Again (a retry): nothing new
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.link_partner_round(:'r', :'rs') ->> 'status', 'already_linked', 'a retry is a no-op');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'mark' AND type = 'partner_tag'), 1,
  'still one notification');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'rs'), 1, 'still one tag-back');

-- Not tagged = not allowed (and says nothing about the round)
SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'stranger', 'total_score', 99)) ->> 'id' AS r_stranger \gset
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'r_stranger'),
  '42501', '%weren''t tagged%');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', gen_random_uuid(), :'r_stranger'),
  '42501', '%weren''t tagged%');
RESET ROLE;

-- The tagged round is hidden: no linking to it
UPDATE public.rounds SET is_deleted = true WHERE id = :'r';
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'rs'), 'P0002', '%available%');
RESET ROLE;
UPDATE public.rounds SET is_deleted = false WHERE id = :'r';

-- A banned golfer can't link
UPDATE public.profiles SET is_banned = true WHERE id = :'sam';
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'r', :'rs'), '42501');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'sam';

-- sam links a different round instead: the link moves, nobody is told again
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'sam', 'total_score', 87)) ->> 'id' AS rs2 \gset
SELECT tests.assert_eq(public.link_partner_round(:'r', :'rs2') ->> 'status', 'relinked', 'relinked');
RESET ROLE;
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE id = :'sam_row'), :'rs2'::uuid,
  'mark''s round now points at the new round');
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rs' AND partner_id = :'mark'),
  'the old round still tags mark but no longer claims the game');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rs2' AND partner_id = :'mark'),
  :'r'::uuid, 'the new round tags mark back');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'mark' AND type = 'partner_tag'), 1,
  'no second notification');

-- sam's round made private: mark no longer sees its score (sam still does)
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_update('public.rounds', '{"is_private": true}', format('id = %L', :'rs2'));
SELECT tests.assert_eq(
  (SELECT (e ->> 'partner_score')::int FROM jsonb_array_elements(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r') e
   WHERE e ->> 'username' = 'sam'), 87, 'sam sees his own private round''s score');
SELECT tests.login_as(:'mark');
SELECT tests.assert_eq(
  (SELECT e - 'username' - 'full_name' - 'avatar_url' - 'partner_name'
   FROM jsonb_array_elements(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r') e
   WHERE e ->> 'username' = 'sam'),
  jsonb_build_object('partner_id', :'sam', 'partner_round_id', NULL, 'partner_score', NULL),
  'mark doesn''t: no score, no link');
SELECT tests.assert_eq(
  (SELECT e - 'username' - 'full_name' - 'avatar_url' - 'partner_name'
   FROM jsonb_array_elements(public.set_round_partners(:'r', ARRAY[:'sam', :'idol', :'fan']::uuid[],
                                                       ARRAY['UNCLE bob']) -> :'r') e
   WHERE e ->> 'username' = 'sam'),
  jsonb_build_object('partner_id', :'sam', 'partner_round_id', NULL, 'partner_score', NULL),
  '...nor in what set_round_partners returns');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE id = :'sam_row'), :'rs2'::uuid,
  '(the link itself is kept)');
RESET ROLE;
UPDATE public.rounds SET is_private = false WHERE id = :'rs2';
UPDATE public.rounds SET is_deleted = true WHERE id = :'rs2';
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_null(
  (SELECT e ->> 'partner_score' FROM jsonb_array_elements(public.get_round_partners(ARRAY[:'r']::uuid[]) -> :'r') e
   WHERE e ->> 'username' = 'sam'), 'a hidden partner round gives no score either');
RESET ROLE;
UPDATE public.rounds SET is_deleted = false WHERE id = :'rs2';


-- ----------------------------------------------------------------------------
-- 8. Tagging each other on rounds played the same day links them
-- ----------------------------------------------------------------------------
-- idol posts the same game and tags mark. mark doesn't follow idol, but
-- he tagged idol on his own round, so idol may tag him back.
SELECT tests.login_as(:'idol');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'idol', 'total_score', 90)) ->> 'id' AS ri \gset
SELECT public.set_round_partners(:'ri', ARRAY[:'mark']::uuid[], NULL) AS saved \gset
RESET ROLE;
SELECT tests.assert_eq((:'saved'::jsonb -> :'ri' -> 0 ->> 'partner_round_id'), :'r', 'idol''s round points at mark''s');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'r' AND partner_id = :'idol'),
  :'ri'::uuid, '...and mark''s at idol''s');
SELECT tests.assert_eq(
  (SELECT array_agg(round_id::text || ' ' || message)
   FROM public.notifications WHERE user_id = :'mark' AND actor_id = :'idol' AND type = 'partner_tag'),
  ARRAY[:'ri' || ' idol logged their score from your round: 90'],
  'mark is told idol logged their score (not asked to log his own)');

-- A different day: not the same game. fan's round from yesterday tags mark
-- (fan follows mark): mark is asked to log his score.
SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'fan', 'total_score', 101, 'played_at', :'yesterday',
                        'club_name', NULL, 'course_name', 'Unknown Course')) ->> 'id' AS rf \gset
SELECT public.set_round_partners(:'rf', ARRAY[:'mark']::uuid[], NULL);
RESET ROLE;
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rf'), 'not linked');
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'r' AND partner_id = :'fan'),
  'mark''s tag of fan isn''t linked either');
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE user_id = :'mark' AND actor_id = :'fan' AND type = 'partner_tag'),
  'fan played with you. Log your score from the round →', 'no usable course name: just "played with you"');

-- mark links his round to fan's: a nine says so
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base_row'::jsonb
  || jsonb_build_object('user_id', :'mark', 'total_score', 45, 'played_at', :'yesterday', 'holes_declared', 9)) ->> 'id' AS r9 \gset
SELECT public.link_partner_round(:'rf', :'r9');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT message FROM public.notifications WHERE user_id = :'fan' AND actor_id = :'mark' AND round_id = :'r9'),
  'mark logged their score from your round: 45 (9 holes)', 'a nine says "9 holes"');


-- ----------------------------------------------------------------------------
-- 9. At most 3 "played with you" a day from the same golfer
--    (rounds from this week: since December 2026 an older round tags its
--    partners without telling them, see test_claim_40_partner_rules.sql)
-- ----------------------------------------------------------------------------
SELECT to_char(current_date - 2, 'YYYY-MM-DD') || 'T00:00:00' AS two_days_ago \gset
SELECT tests.login_as(:'chatty');
SET ROLE authenticated;
DO $$
DECLARE
  rid uuid;
BEGIN
  FOR i IN 1..4 LOOP
    rid := (tests.api_insert('public.rounds', jsonb_build_object(
      'user_id', tests.user_id('chatty@partner.test'), 'total_score', 90 + i,
      'played_at', to_char(current_date - i, 'YYYY-MM-DD') || 'T00:00:00')) ->> 'id')::uuid;
    PERFORM public.set_round_partners(rid, ARRAY[tests.user_id('quiet@partner.test')], NULL);
  END LOOP;
END $$;
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'quiet'), 4,
  'quiet is tagged on all four rounds');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'quiet' AND type = 'partner_tag'), 3,
  '...but hears about three of them');


-- ----------------------------------------------------------------------------
-- 9b. A tagged golfer takes themselves off a round
-- ----------------------------------------------------------------------------
SELECT id AS rc1 FROM public.rounds WHERE user_id = :'chatty' AND total_score = 91 \gset
SELECT id AS rc2 FROM public.rounds WHERE user_id = :'chatty' AND total_score = 92 \gset

-- quiet logged his own score from rc2 first (so the two rounds are linked)
SELECT tests.login_as(:'quiet');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'quiet', 'total_score', 100,
  'played_at', :'two_days_ago')) ->> 'id' AS rq \gset
SELECT public.link_partner_round(:'rc2', :'rq');
RESET ROLE;
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rq' AND partner_id = :'chatty'),
  :'rc2'::uuid, '(quiet''s round tags chatty back, pointing at rc2)');

SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.assert_eq(public.remove_me_from_round(:'rc1') ->> 'status', 'not_tagged',
  'someone who isn''t on the round removes nothing');
SELECT tests.login_as(:'quiet');
SELECT tests.assert_eq(public.remove_me_from_round(:'rc1') ->> 'status', 'removed', 'quiet takes himself off rc1');
SELECT tests.assert_eq(public.remove_me_from_round(:'rc1') ->> 'status', 'not_tagged', '...once');
SELECT tests.assert_eq(public.remove_me_from_round(:'rc2') ->> 'status', 'removed', '...and off rc2');
SELECT tests.assert_eq(public.remove_me_from_round(gen_random_uuid()) ->> 'status', 'not_tagged', 'an unknown round');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'quiet' AND round_id IN (:'rc1', :'rc2')),
  0::bigint, 'quiet is off both rounds');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'quiet'), 2::bigint,
  '...and still on chatty''s other two (only the rounds he asked about)');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'quiet' AND type = 'partner_tag' AND round_id IN (:'rc1', :'rc2')),
  0::bigint, 'his "played with you" notifications about them are gone');
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'rq' AND partner_id = :'chatty'),
  'his own round no longer claims to be the same game as rc2 (chatty is still tagged on it: quiet''s to edit)');

-- chatty can't put him back on those rounds (an old list is still saved, quietly)
SELECT tests.login_as(:'chatty');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_round_partners(:'rc1', ARRAY[:'quiet']::uuid[], ARRAY['Dave']) -> :'rc1',
  jsonb_build_array(jsonb_build_object('partner_id', NULL, 'username', NULL, 'full_name', NULL, 'avatar_url', NULL,
    'partner_name', 'Dave', 'partner_round_id', NULL, 'partner_score', NULL)),
  'tagging quiet on rc1 again leaves him off; the rest of the list is saved');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'quiet' AND round_id = :'rc1'),
  0::bigint, 'quiet stays off rc1');

-- Nor does linking a round tag him back on a round he left
SELECT tests.login_as(:'chatty');
SET ROLE authenticated;
SELECT public.remove_me_from_round(:'rq');             -- chatty leaves quiet's round
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'chatty', 'total_score', 95,
  'played_at', :'two_days_ago')) ->> 'id' AS rc5 \gset
SELECT public.set_round_partners(:'rc5', ARRAY[:'quiet']::uuid[], NULL);
SELECT tests.login_as(:'quiet');
SELECT tests.assert_false((public.link_partner_round(:'rc5', :'rq') ->> 'tagged_back')::boolean,
  'quiet links rq to rc5: chatty, who left rq, is not tagged back on it');
SELECT tests.expect_error(format('SELECT public.link_partner_round(%L, %L)', :'rc1', :'rq'), '42501', '%weren''t tagged%');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'rq' AND partner_id = :'chatty'),
  0::bigint, '(no row for chatty on rq)');

SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.remove_me_from_round(%L)', :'rc1'), '42501', 'Sign in first');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 10. get_recent_partners
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r_old', ARRAY[:'oldpal']::uuid[], NULL);
SELECT public.get_recent_partners() AS recent \gset
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'username' ORDER BY e ->> 'username')
   FROM jsonb_array_elements(:'recent'::jsonb) e WHERE e ->> 'username' <> 'oldpal'),
  ARRAY['fan', 'idol', 'sam'], 'mark played with fan, idol and sam (tagged or tagged by), never a name');
SELECT tests.assert_eq(:'recent'::jsonb -> -1 ->> 'username', 'oldpal', 'the August game comes last');
SELECT tests.assert_eq(
  (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'recent'::jsonb -> 0) k),
  ARRAY['avatar_url', 'full_name', 'id', 'username'], 'each entry: id, username, full_name, avatar_url');
SELECT tests.assert_eq(jsonb_array_length(public.get_recent_partners(3)), 3, 'p_limit');
SELECT tests.assert_false(public.get_recent_partners(3) @> '[{"username": "oldpal"}]', '...keeps the most recent');
SELECT tests.login_as(:'quiet');
SELECT tests.assert_eq(public.get_recent_partners() -> 0 ->> 'username', 'chatty', 'tagged by someone counts too');
SELECT tests.login_as(:'stranger');
SELECT tests.assert_eq(public.get_recent_partners(), '[]'::jsonb, 'nobody yet');
RESET ROLE;

UPDATE public.profiles SET is_banned = true WHERE id = :'sam';
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_false(public.get_recent_partners() @> '[{"username": "sam"}]', 'banned golfers are left out');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'sam';


-- ----------------------------------------------------------------------------
-- 11. The files re-run without losing anything; grants hold
-- ----------------------------------------------------------------------------
SELECT count(*) AS tags_before FROM public.round_partners \gset
\ir ../security_hardening.sql
\ir ../social_growth.sql
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners), :'tags_before'::bigint, 'tags survive re-runs');
SELECT tests.assert_eq((SELECT partner_round_id FROM public.round_partners WHERE id = :'sam_row'), :'rs2'::uuid,
  '...with their links');
SELECT tests.assert_true(
  has_function_privilege('authenticated', 'public.set_round_partners(uuid, uuid[], text[], uuid[])', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.link_partner_round(uuid, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_round_partners(uuid[])', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_recent_partners(integer)', 'EXECUTE'),
  'signed-in golfers can call the four functions');
SELECT tests.assert_false(
  has_function_privilege('anon', 'public.set_round_partners(uuid, uuid[], text[], uuid[])', 'EXECUTE')
  OR has_function_privilege('anon', 'public.link_partner_round(uuid, uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.get_round_partners(uuid[])', 'EXECUTE')
  OR has_function_privilege('anon', 'public.get_recent_partners(integer)', 'EXECUTE'),
  'signed-out visitors can''t');
SELECT tests.assert_false(
  has_table_privilege('authenticated', 'public.round_partners', 'INSERT')
  OR has_table_privilege('authenticated', 'public.round_partners', 'UPDATE')
  OR has_table_privilege('authenticated', 'public.round_partners', 'DELETE')
  OR has_table_privilege('anon', 'public.round_partners', 'SELECT'),
  'the table is read-only for the app');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.remove_me_from_round(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.remove_me_from_round(uuid)', 'EXECUTE'),
  'signed-in golfers (only) can take themselves off a round');
SELECT tests.assert_false(
  has_table_privilege('authenticated', 'public.round_partner_removals', 'SELECT')
  OR has_table_privilege('authenticated', 'public.round_partner_removals', 'INSERT')
  OR has_table_privilege('anon', 'public.round_partner_removals', 'SELECT'),
  'the app can''t read or write who left which round');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partner_removals WHERE partner_id = :'quiet'), 2::bigint,
  'removals survive the re-runs');
SELECT tests.assert_eq(
  (SELECT array_agg(proname::text ORDER BY proname) FROM pg_proc
   WHERE pronamespace = 'public'::regnamespace AND prosecdef
     AND proname IN ('set_round_partners', 'link_partner_round', 'get_round_partners', 'get_recent_partners')),
  ARRAY['link_partner_round', 'set_round_partners'], 'only the two writers run as the owner');


-- ----------------------------------------------------------------------------
-- 12. Deleting rounds from the app still works
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.exec_count(format('DELETE FROM public.rounds WHERE id = %L', :'rs2')), 1,
  'sam deletes his linked round');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'rs2'), 0, 'its tags go with it');
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE id = :'sam_row'),
  'mark''s round still tags sam, unlinked');

SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.exec_count(format('DELETE FROM public.rounds WHERE id = %L', :'r')), 1,
  'mark deletes his round');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r'), 0, 'all its tags go');
SELECT tests.assert_null((SELECT partner_round_id FROM public.round_partners WHERE round_id = :'ri'),
  'idol''s round still tags mark, unlinked');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE round_id = :'r'), 0,
  'and its notifications go');

-- A round someone took themselves off (it has a removal row)
SELECT tests.login_as(:'chatty');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.exec_count(format('DELETE FROM public.rounds WHERE id = %L', :'rc1')), 1,
  'chatty deletes rc1, which quiet left');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partner_removals WHERE round_id = :'rc1'), 0::bigint,
  'its removal record goes with it');
SELECT tests.logout();
