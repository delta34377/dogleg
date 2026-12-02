-- ============================================================================
-- test_claim_10_links.sql — claim links: who can see what
-- (claim_links.sql parts 2, 4, 5, 6 and 9)
-- ============================================================================
-- * Nobody can read the new round_partners columns (claim_token,
--   first_opened_at, claimed_at, claimed_name, claim_followed_back),
--   round_claim_links,
--   round_name_removals or round_claim_blocks;
--   notification_prefs: your own rows only, and nobody writes it directly.
--   Each function is callable by exactly the roles it should be.
-- * get_my_claim_links: the round's golfer only; makes the links once (the
--   same links on the next call, a link for a name added since, never a
--   link for a golfer tagged directly); nothing for a round that can't be
--   claimed, with the reason (private, old, off, unavailable); the
--   opened / claimed / removed states.
-- * get_public_claim: every unusable link (private, hidden, banned golfer,
--   no username, typed in after the fact, 30+ days, claims off, unknown or
--   garbage link, removed name, a name re-saved away, a group link whose
--   names were all taken off) gives exactly
--   {"status": "unavailable"}. A usable one shows the round, the golfer's
--   own score, the names waiting and who claimed, and never another score,
--   an account id, an email or a link. Anyone may call it. It notes the
--   first open only when asked, never for the round's golfer, and only
--   once.
-- ============================================================================

SELECT tests.create_user('mike@claim.test')     AS mike     \gset
SELECT tests.create_user('jake@claim.test')     AS jake     \gset
SELECT tests.create_user('sam@claim.test')      AS sam      \gset
SELECT tests.create_user('stranger@claim.test') AS stranger \gset
SELECT tests.create_course('rancho') AS course \gset
UPDATE public.profiles SET avatar_url = 'https://img.test/mike.png', full_name = '  Michael   Jordan '
WHERE id = :'mike';
-- sam follows mike, so mike can tag him directly
INSERT INTO public.follows (follower_id, following_id) VALUES (:'sam', :'mike');

SELECT to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00'      AS today        \gset
SELECT to_char(current_date - 10, 'YYYY-MM-DD') || 'T00:00:00' AS ten_days_ago \gset
SELECT to_char(current_date - 31, 'YYYY-MM-DD') || 'T00:00:00' AS month_ago    \gset

SELECT jsonb_build_object('course_id', :'course', 'tee_id', :'course' || '-white',
  'club_name', 'RANCHO PARK GOLF COURSE', 'course_name', 'Rancho Park', 'holes_declared', 18,
  'played_at', :'today', 'user_id', :'mike') AS base \gset

-- mike posts today's round (84) and tags sam (a golfer) plus Jake and Dave (names)
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 84}'::jsonb) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', ARRAY[:'sam']::uuid[], ARRAY['Jake', 'Dave']);
-- ...and a private round with a name on it
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 85, "is_private": true}'::jsonb) ->> 'id' AS r_priv \gset
SELECT public.set_round_partners(:'r_priv', NULL, ARRAY['Pat']);
-- ...and one typed in ten days after playing it
SELECT tests.api_insert('public.rounds', :'base'::jsonb || jsonb_build_object('total_score', 86, 'played_at', :'ten_days_ago')) ->> 'id' AS r_late \gset
SELECT public.set_round_partners(:'r_late', NULL, ARRAY['Lee']);
RESET ROLE;

-- sam logs his own round of the game (113), linked to mike's
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'sam', 'course_id', :'course',
  'total_score', 113, 'played_at', :'today', 'holes_declared', 18)) ->> 'id' AS r_sam \gset
SELECT public.link_partner_round(:'r', :'r_sam');
RESET ROLE;

SELECT id AS jake_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT id AS dave_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Dave' \gset
SELECT id AS sam_row  FROM public.round_partners WHERE round_id = :'r' AND partner_id = :'sam' \gset


-- ----------------------------------------------------------------------------
-- 1. Nobody reads the new columns or tables; functions have the right grants
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count(format(
  'SELECT id, round_id, tagger_id, partner_id, partner_name, partner_round_id, created_at FROM public.round_partners WHERE round_id = %L',
  :'r')), 3, 'the app still reads the partner columns it always could');
SELECT tests.expect_error('SELECT claim_token FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT first_opened_at FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT claimed_at FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT claimed_name FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT claim_followed_back FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT * FROM public.round_partners', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT * FROM public.round_claim_links', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT * FROM public.round_name_removals', '42501', '%permission denied%');
SELECT tests.expect_error('SELECT * FROM public.round_claim_blocks', '42501', '%permission denied%');
SELECT tests.expect_error(format($q$INSERT INTO public.round_claim_blocks (round_id, partner_id) VALUES (%L, %L)$q$, :'r', :'mike'),
  '42501', '%permission denied%');
SELECT tests.expect_error(format($q$INSERT INTO public.round_claim_links (round_id, token) VALUES (%L, 'abcdefghjkmn')$q$, :'r'),
  '42501', '%permission denied%');
SELECT tests.expect_error(format($q$INSERT INTO public.round_name_removals (round_id, name_lower) VALUES (%L, 'x')$q$, :'r'),
  '42501', '%permission denied%');
SELECT tests.expect_error(format($q$UPDATE public.round_partners SET claim_token = 'abcdefghjkmn' WHERE id = %L$q$, :'jake_row'),
  '42501', '%permission denied%');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT id FROM public.round_partners', '42501');
SELECT tests.expect_error('SELECT claim_token FROM public.round_partners', '42501');
SELECT tests.expect_error('SELECT * FROM public.round_claim_links', '42501');
SELECT tests.expect_error('SELECT * FROM public.round_name_removals', '42501');
SELECT tests.expect_error('SELECT * FROM public.round_claim_blocks', '42501');
SELECT tests.expect_error('SELECT * FROM public.notification_prefs', '42501');
SELECT tests.expect_error(format('SELECT public.get_my_claim_links(%L)', :'r'), '42501', '%permission denied%');
SELECT tests.expect_error(format('SELECT public.claim_partner_spot(%L, %L)', 'abcdefghjkmn', :'jake_row'), '42501', '%permission denied%');
SELECT tests.expect_error('SELECT public.claim_signup_claim()', '42501', '%permission denied%');
SELECT tests.expect_error($q$SELECT public.set_notification_pref('comment', false)$q$, '42501', '%permission denied%');
RESET ROLE;

SELECT tests.assert_true(
  has_function_privilege('anon', 'public.get_public_claim(text, boolean)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_public_claim(text, boolean)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.remove_partner_name(text, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.remove_partner_name(text, uuid)', 'EXECUTE'),
  'anyone may open a claim link or remove a name');
SELECT tests.assert_true(
  has_function_privilege('authenticated', 'public.get_my_claim_links(uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.claim_partner_spot(text, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.claim_signup_claim()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.set_notification_pref(text, boolean)', 'EXECUTE'),
  'signed-in golfers may call the other four');
SELECT tests.assert_false(
  has_function_privilege('anon', 'public.get_my_claim_links(uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.claim_partner_spot(text, uuid)', 'EXECUTE')
  OR has_function_privilege('anon', 'public.claim_signup_claim()', 'EXECUTE')
  OR has_function_privilege('anon', 'public.set_notification_pref(text, boolean)', 'EXECUTE'),
  '...signed-out visitors may not');
SELECT tests.assert_eq(
  (SELECT array_agg(p.oid::regprocedure::text ORDER BY p.proname)
   FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND (p.proname LIKE 'dogleg\_claim%' OR p.proname IN ('dogleg_notification_allowed', 'dogleg_card_counts_referral'))
     AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  NULL::text[], 'no dogleg_claim* helper (or the notification check) is callable from the app');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('get_public_claim', 'remove_partner_name', 'get_my_claim_links', 'claim_partner_spot',
                       'claim_signup_claim', 'set_notification_pref')
     AND p.prosecdef), 6, 'the six app functions run as the owner (SECURITY DEFINER)');


-- ----------------------------------------------------------------------------
-- 2. get_my_claim_links: the round's golfer only
-- ----------------------------------------------------------------------------
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.get_my_claim_links(%L)', :'r'), '42501', 'Sign in first');
RESET ROLE;
SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.get_my_claim_links(%L)', :'r'), '42501',
  'You can only share claim links for your own rounds');
SELECT tests.expect_error(format('SELECT public.get_my_claim_links(%L)', gen_random_uuid()), '42501',
  'You can only share claim links for your own rounds');
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.get_my_claim_links(%L)', :'r'), '42501', '%own rounds%');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE claim_token IS NOT NULL), 0,
  'nothing was made for anyone else');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_links), 0, '(no group link either)');


-- ----------------------------------------------------------------------------
-- 3. get_my_claim_links: makes the links once
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.get_my_claim_links(:'r') AS links \gset
SELECT public.get_my_claim_links(:'r') AS links2 \gset
RESET ROLE;

SELECT tests.assert_eq((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'links'::jsonb) k),
  ARRAY['eligible', 'group_opened', 'group_token', 'reason', 'rows'], 'the answer''s keys');
SELECT tests.assert_true((:'links'::jsonb ->> 'eligible')::boolean, 'today''s public round can be claimed');
SELECT tests.assert_eq(:'links'::jsonb -> 'reason', 'null'::jsonb, '...no reason');
SELECT tests.assert_true((:'links'::jsonb ->> 'group_token') ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$',
  'a group link of 12 letters and digits without look-alikes');
SELECT tests.assert_eq((SELECT token FROM public.round_claim_links WHERE round_id = :'r'), :'links'::jsonb ->> 'group_token',
  '...stored for the round');
SELECT tests.assert_eq(
  (SELECT array_agg(e ->> 'name' ORDER BY o) FROM jsonb_array_elements(:'links'::jsonb -> 'rows') WITH ORDINALITY x(e, o)),
  ARRAY['Dave', 'Jake'], 'one row per name (saved together: A to Z); a golfer tagged directly (sam) isn''t in it');
SELECT tests.assert_eq(:'links'::jsonb -> 'rows' -> 1,
  jsonb_build_object('row_id', :'jake_row', 'name', 'Jake',
                     'token', (SELECT claim_token FROM public.round_partners WHERE id = :'jake_row'),
                     'opened', false, 'claimed_username', NULL, 'removed', false),
  'a name row: its own link, not opened');
SELECT tests.assert_true(
  (SELECT bool_and(claim_token ~ '^[abcdefghjkmnpqrstuvwxyz23456789]{12}$') FROM public.round_partners
   WHERE round_id = :'r' AND partner_name IS NOT NULL), 'every name has a link');
SELECT tests.assert_null((SELECT claim_token FROM public.round_partners WHERE id = :'sam_row'),
  'a golfer tagged directly gets no link');
SELECT tests.assert_eq(
  (SELECT count(DISTINCT t) FROM (SELECT claim_token AS t FROM public.round_partners WHERE claim_token IS NOT NULL
                                  UNION ALL SELECT token FROM public.round_claim_links) x), 3,
  'three different links');
SELECT tests.assert_eq(:'links2'::jsonb, :'links'::jsonb, 'the second call gives the same links');

SELECT :'links'::jsonb ->> 'group_token' AS group_token \gset
SELECT claim_token AS jake_token FROM public.round_partners WHERE id = :'jake_row' \gset
SELECT claim_token AS dave_token FROM public.round_partners WHERE id = :'dave_row' \gset

-- A name added later gets its own link; the others keep theirs. A
-- case-only rename keeps the row and its link.
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'sam']::uuid[], ARRAY['JAKE', 'Dave', 'Ann']);
SELECT public.get_my_claim_links(:'r') AS links3 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg((e ->> 'name') || ':' || coalesce(e ->> 'token', '-') ORDER BY o)
   FROM jsonb_array_elements(:'links3'::jsonb -> 'rows') WITH ORDINALITY x(e, o)),
  ARRAY['Dave:' || :'dave_token', 'JAKE:' || :'jake_token',
        'Ann:' || (SELECT claim_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Ann')],
  'Ann gets a link (added later, so last); JAKE (renamed) and Dave keep theirs');
SELECT tests.assert_eq(:'links3'::jsonb ->> 'group_token', :'group_token', 'the group link stays the same');
SELECT id AS ann_row, claim_token AS ann_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Ann' \gset


-- ----------------------------------------------------------------------------
-- 4. Rounds that can't be claimed: a reason, and nothing is made
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_my_claim_links(:'r_priv'),
  '{"eligible": false, "reason": "private", "group_token": null, "group_opened": false, "rows": []}'::jsonb,
  'a private round: reason private, no links');
SELECT tests.assert_eq(public.get_my_claim_links(:'r_late') ->> 'reason', 'old',
  'a round typed in 10 days after playing it: old');
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.round_partners WHERE round_id IN (:'r_priv', :'r_late') AND claim_token IS NOT NULL), 0,
  'no name links were made for them');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_links WHERE round_id IN (:'r_priv', :'r_late')), 0,
  '...nor group links');

-- The kill switch
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'false') WHERE key = 'claims';
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_my_claim_links(:'r'),
  '{"eligible": false, "reason": "off", "group_token": null, "group_opened": false, "rows": []}'::jsonb,
  'claims switched off: reason off, no links shown');
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'group_token'), '{"status": "unavailable"}'::jsonb,
  'claims switched off: the group link is unavailable');
SELECT tests.assert_eq(public.get_public_claim(:'jake_token', true), '{"status": "unavailable"}'::jsonb,
  '...and so is a name link');
RESET ROLE;
-- (a typo in the switch never turns claims off)
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', '"maybe"') WHERE key = 'claims';
SELECT tests.assert_true(public.dogleg_claims_on(), 'a typo in the switch leaves claims on');
DELETE FROM public.app_settings WHERE key = 'claims';
SELECT tests.assert_true(public.dogleg_claims_on(), '...and so does a missing row');
INSERT INTO public.app_settings (key, value)
VALUES ('claims', '{"enabled": true, "mutual_follow": true, "count_on_weekly_card": false, "poster_name": "username"}');
SELECT tests.assert_null((SELECT first_opened_at FROM public.round_partners WHERE id = :'jake_row'),
  '(nothing was noted while claims were off)');


-- ----------------------------------------------------------------------------
-- 5. get_public_claim: a usable link
-- ----------------------------------------------------------------------------
SELECT tests.login_anon();
SET ROLE anon;
SELECT public.get_public_claim(:'group_token') AS pub \gset
SELECT public.get_public_claim(upper('  ' || :'jake_token' || ' ')) AS pub_jake \gset
RESET ROLE;

SELECT tests.assert_eq(:'pub'::jsonb, jsonb_build_object(
  'status', 'ok',
  'kind', 'group',
  'mutual_follow', true,
  'round', jsonb_build_object(
    'code', (SELECT short_code FROM public.rounds WHERE id = :'r'),
    'place', 'Rancho Park Golf Course',
    'played_on', to_char(current_date, 'YYYY-MM-DD'),
    'tee_name', 'White',
    'holes', 18, 'score_min', 18, 'score_max', 200),
  'poster', jsonb_build_object('username', 'mike', 'name', 'mike', 'avatar_url', 'https://img.test/mike.png', 'score', 84),
  'slots', jsonb_build_array(
    jsonb_build_object('row_id', :'dave_row', 'name', 'Dave'),
    jsonb_build_object('row_id', :'jake_row', 'name', 'JAKE'),
    jsonb_build_object('row_id', :'ann_row', 'name', 'Ann')),
  'claimed', '[]'::jsonb,
  'viewer', NULL),
  'the group link: the round, mike''s own score, every name waiting; signed out');
SELECT tests.assert_eq(:'pub_jake'::jsonb - 'round' - 'poster', jsonb_build_object(
  'status', 'ok', 'kind', 'name', 'mutual_follow', true,
  'slots', jsonb_build_array(jsonb_build_object('row_id', :'jake_row', 'name', 'JAKE')),
  'claimed', '[]'::jsonb, 'viewer', NULL),
  'a name link (any letter case, spaces around it): just that name');

-- No leaks: no other score, account id, email or link anywhere in it
SELECT tests.assert_false(
  jsonb_path_exists(:'pub'::jsonb, '$.** ? (@ == 113)') OR jsonb_path_exists(:'pub_jake'::jsonb, '$.** ? (@ == 113)'),
  'sam''s score (113), from his linked round, is never shown');
SELECT tests.assert_eq(
  (SELECT array_agg(v ORDER BY v) FROM jsonb_path_query(:'pub'::jsonb, '$.** ? (@.type() == "number")') v),
  ARRAY['18', '18', '84', '200']::jsonb[], 'its only numbers: holes, the score limits and mike''s own 84');
SELECT tests.assert_false(
  (:'pub'::jsonb)::text ILIKE '%@claim.test%' OR (:'pub_jake'::jsonb)::text ILIKE '%@claim.test%',
  'no email');
SELECT tests.assert_eq(
  (SELECT array_agg(DISTINCT m[1] ORDER BY m[1])
   FROM regexp_matches((:'pub'::jsonb)::text, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') AS m),
  (SELECT array_agg(x ORDER BY x) FROM unnest(ARRAY[:'jake_row', :'dave_row', :'ann_row']) x),
  'the only ids are the waiting names'' row ids (no golfer, round or linked-round id)');
SELECT tests.assert_false(
  (SELECT bool_or((:'pub'::jsonb)::text LIKE '%' || t || '%' OR (:'pub_jake'::jsonb)::text LIKE '%' || t || '%')
   FROM (SELECT claim_token AS t FROM public.round_partners WHERE claim_token IS NOT NULL
         UNION ALL SELECT token FROM public.round_claim_links) x),
  'no link (not even its own) is in the answer');
SELECT tests.assert_false((:'pub'::jsonb)::text ~ 'sam', 'a golfer tagged directly (sam) is never named');

-- Signed in: the viewer part
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_public_claim(:'group_token', true) -> 'viewer',
  '{"is_poster": true, "on_round": false}'::jsonb, 'the round''s golfer sees is_poster');
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'viewer',
  '{"is_poster": false, "on_round": true}'::jsonb, 'a golfer already on the round sees on_round');
RESET ROLE;
SELECT tests.login_as(:'stranger');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'viewer',
  '{"is_poster": false, "on_round": false}'::jsonb, 'anyone else: neither');
RESET ROLE;

-- Nine holes: the score limits follow; tees from the round when the tee isn't known
UPDATE public.rounds SET holes_declared = 9, tee_id = 'no-such-tee', tee_data = '{"tee_name": " Blue "}'
WHERE id = :'r';
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq((public.get_public_claim(:'group_token') -> 'round') - 'code' - 'place' - 'played_on',
  '{"tee_name": "Blue", "holes": 9, "score_min": 9, "score_max": 120}'::jsonb,
  'a nine: 9 holes, scores 9-120; the tee name from the round''s own tee data, trimmed');
RESET ROLE;
UPDATE public.rounds SET tee_data = NULL WHERE id = :'r';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'round' -> 'tee_name', 'null'::jsonb,
  'no tee name anywhere: null');
UPDATE public.rounds SET holes_declared = 18, tee_id = :'course' || '-white' WHERE id = :'r';

-- The poster's name: username by default, first name with the founder's switch
UPDATE public.app_settings SET value = jsonb_set(value, '{poster_name}', '"first_name"') WHERE key = 'claims';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'poster' ->> 'name', 'Michael',
  'poster_name first_name: the first word of the full name');
UPDATE public.profiles SET full_name = '   ' WHERE id = :'mike';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'poster' ->> 'name', 'mike',
  '...or the username when there is no full name');
UPDATE public.profiles SET full_name = 'Bartholomewthethirdofhisname Smith' WHERE id = :'mike';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'poster' ->> 'name', 'Bartholomewthethirdo',
  '...at most 20 characters');
UPDATE public.app_settings SET value = jsonb_set(value, '{poster_name}', '"username"') WHERE key = 'claims';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'poster' ->> 'name', 'mike', 'back to usernames');

-- mutual_follow follows the founder's switch (default yes; a typo keeps yes)
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'false') WHERE key = 'claims';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'mutual_follow', 'false'::jsonb, 'mutual follow off');
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', '"sure"') WHERE key = 'claims';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'mutual_follow', 'true'::jsonb, 'a typo: the default (yes)');
UPDATE public.app_settings SET value = jsonb_set(value, '{mutual_follow}', 'true') WHERE key = 'claims';


-- ----------------------------------------------------------------------------
-- 6. Opens are noted only when asked, never for the round's golfer, once
-- ----------------------------------------------------------------------------
SELECT tests.assert_null((SELECT first_opened_at FROM public.round_claim_links WHERE round_id = :'r'),
  'reading the links (as a link preview does) noted no open of the group link');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r' AND first_opened_at IS NOT NULL), 0,
  '...nor of a name link');
SELECT tests.assert_null((SELECT first_opened_at FROM public.round_claim_links WHERE round_id = :'r'),
  'the round''s golfer opening his own link with p_count_open noted nothing (section 5)');

SELECT tests.login_anon();
SET ROLE anon;
SELECT public.get_public_claim(:'dave_token', true);
RESET ROLE;
SELECT first_opened_at AS dave_opened FROM public.round_partners WHERE id = :'dave_row' \gset
SELECT tests.assert_not_null(:'dave_opened'::timestamptz, 'opening Dave''s link in the app notes it');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'r' AND first_opened_at IS NOT NULL), 1,
  '...only Dave''s');
SELECT tests.assert_null((SELECT first_opened_at FROM public.round_claim_links WHERE round_id = :'r'), '...not the group link');

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.get_my_claim_links(:'r') AS links4 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT jsonb_object_agg(e ->> 'name', e -> 'opened') FROM jsonb_array_elements(:'links4'::jsonb -> 'rows') e),
  '{"JAKE": false, "Dave": true, "Ann": false}'::jsonb, 'mike sees Dave''s link opened');
SELECT tests.assert_false((:'links4'::jsonb ->> 'group_opened')::boolean, '...and the group link not yet');

SELECT tests.login_anon();
SET ROLE anon;
SELECT public.get_public_claim(:'group_token', true);
SELECT public.get_public_claim(:'dave_token', true);
RESET ROLE;
SELECT tests.assert_not_null((SELECT first_opened_at FROM public.round_claim_links WHERE round_id = :'r'),
  'opening the group link notes it');
SELECT tests.assert_eq((SELECT first_opened_at FROM public.round_partners WHERE id = :'dave_row'), :'dave_opened'::timestamptz,
  'opening a link again keeps the first time');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.get_my_claim_links(:'r') AS links5 \gset
RESET ROLE;
SELECT tests.assert_true((:'links5'::jsonb ->> 'group_opened')::boolean, 'group_opened');
-- A name's "opened" is about its own link only: the group link holds every
-- name, so it can't say which friend opened it (the app says "Group link
-- opened" once instead)
SELECT tests.assert_eq(
  (SELECT jsonb_object_agg(e ->> 'name', e -> 'opened') FROM jsonb_array_elements(:'links5'::jsonb -> 'rows') e),
  '{"JAKE": false, "Dave": true, "Ann": false}'::jsonb,
  'the group link being opened doesn''t mark every name opened');


-- ----------------------------------------------------------------------------
-- 7. Claimed and removed names, as the round's golfer and the link see them
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_partner_spot(:'jake_token', :'jake_row') ->> 'status', 'claimed', '(jake claims JAKE)');
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.remove_partner_name(:'group_token', :'ann_row'), '{"status": "removed"}'::jsonb,
  '(Ann takes her name off from the group link)');
SELECT public.get_public_claim(:'group_token') AS pub2 \gset
SELECT public.get_public_claim(:'jake_token') AS pub2_jake \gset
SELECT tests.assert_eq(public.get_public_claim(:'ann_token'), '{"status": "unavailable"}'::jsonb,
  'a removed name''s own link is unavailable');
RESET ROLE;

SELECT tests.assert_eq(:'pub2'::jsonb -> 'slots', jsonb_build_array(jsonb_build_object('row_id', :'dave_row', 'name', 'Dave')),
  'the group link: only Dave is still waiting');
SELECT tests.assert_eq(:'pub2'::jsonb -> 'claimed', '["jake"]'::jsonb, '...jake claimed his');
SELECT tests.assert_eq(:'pub2_jake'::jsonb -> 'slots', '[]'::jsonb, 'jake''s own link: no slot any more');
SELECT tests.assert_eq(:'pub2_jake'::jsonb -> 'claimed', '["jake"]'::jsonb, '...it says who claimed it');

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.get_my_claim_links(:'r') AS links6 \gset
RESET ROLE;
SELECT tests.assert_eq(:'links6'::jsonb -> 'rows', jsonb_build_array(
  jsonb_build_object('row_id', :'dave_row', 'name', 'Dave', 'token', :'dave_token', 'opened', true,
                     'claimed_username', NULL, 'removed', false),
  jsonb_build_object('row_id', :'jake_row', 'name', NULL, 'token', :'jake_token', 'opened', true,
                     'claimed_username', 'jake', 'removed', false),
  jsonb_build_object('row_id', NULL, 'name', 'ann', 'token', NULL, 'opened', true,
                     'claimed_username', NULL, 'removed', true)),
  'mike sees: claimed by jake (link kept), Dave waiting, ann took her name off');

-- A banned claimer is never shown
UPDATE public.profiles SET is_banned = true WHERE id = :'jake';
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'claimed', '[]'::jsonb, 'a banned claimer isn''t listed');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(jsonb_array_length(public.get_my_claim_links(:'r') -> 'rows'), 2,
  '...nor in mike''s list');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'jake';


-- ----------------------------------------------------------------------------
-- 8. Every unusable link gives exactly {"status": "unavailable"}
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.unavailable(p_token text) RETURNS boolean
LANGUAGE sql AS $$ SELECT public.get_public_claim(p_token, true) = '{"status": "unavailable"}'::jsonb $$;

SELECT tests.assert_true(pg_temp.unavailable(NULL), 'no link');
SELECT tests.assert_true(pg_temp.unavailable(''), 'an empty link');
SELECT tests.assert_true(pg_temp.unavailable('abcdefghjkmn'), 'an unknown link');
SELECT tests.assert_true(pg_temp.unavailable('abcdefghjkm'), 'too short');
SELECT tests.assert_true(pg_temp.unavailable(:'group_token' || 'a'), 'too long');
SELECT tests.assert_true(pg_temp.unavailable('abcdefghijkl'), 'look-alike letters (i, l) are never in a link');
SELECT tests.assert_true(pg_temp.unavailable($$x' OR '1'='1$$), 'garbage');
SELECT tests.assert_true(pg_temp.unavailable(:'jake_row'), 'a row id is not a link');

-- Re-saved away: mike saves the list without Dave; Dave's link goes with the row
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r', ARRAY[:'sam', :'jake']::uuid[], ARRAY[]::text[]);
RESET ROLE;
SELECT tests.assert_true(pg_temp.unavailable(:'dave_token'), 'a name re-saved away: unavailable');
SELECT tests.assert_false(pg_temp.unavailable(:'group_token'), '(the group link still works: jake''s claim shows)');

-- A group link with nothing left on it: every name taken off, none claimed.
-- It says "unavailable" (not the round, the golfer or their score), and it
-- isn't noted as opened.
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 88}'::jsonb) ->> 'id' AS r_gone \gset
SELECT public.set_round_partners(:'r_gone', NULL, ARRAY['Zed', 'Yan']);
SELECT public.get_my_claim_links(:'r_gone') ->> 'group_token' AS gone_token \gset
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'gone_token') ->> 'status', 'ok', '(two names waiting: ok)');
SELECT public.remove_partner_name(:'gone_token', (SELECT (e ->> 'row_id')::uuid FROM jsonb_array_elements(public.get_public_claim(:'gone_token') -> 'slots') e LIMIT 1));
SELECT tests.assert_eq(public.get_public_claim(:'gone_token') ->> 'status', 'ok', '(one name left: ok)');
SELECT public.remove_partner_name(:'gone_token', (SELECT (e ->> 'row_id')::uuid FROM jsonb_array_elements(public.get_public_claim(:'gone_token') -> 'slots') e LIMIT 1));
RESET ROLE;
SELECT tests.assert_true(pg_temp.unavailable(:'gone_token'), 'every name taken off, none claimed: unavailable');
SELECT tests.assert_null((SELECT first_opened_at FROM public.round_claim_links WHERE round_id = :'r_gone'),
  '...and not noted as opened');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_public_claim(:'gone_token'), '{"status": "unavailable"}'::jsonb,
  '...the same for the round''s golfer');
SELECT tests.assert_eq(
  (SELECT jsonb_agg(e ->> 'name' ORDER BY e ->> 'name') FROM jsonb_array_elements(public.get_my_claim_links(:'r_gone') -> 'rows') e),
  '["yan", "zed"]'::jsonb, '(mike still sees both names were taken off)');
RESET ROLE;

-- The round itself
UPDATE public.rounds SET is_private = true WHERE id = :'r';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token') AND pg_temp.unavailable(:'jake_token'), 'a private round');
UPDATE public.rounds SET is_private = false, is_deleted = true WHERE id = :'r';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token') AND pg_temp.unavailable(:'jake_token'), 'a hidden round');
UPDATE public.rounds SET is_deleted = false WHERE id = :'r';
UPDATE public.profiles SET is_banned = true WHERE id = :'mike';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token'), 'a banned golfer''s round');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_my_claim_links(:'r') ->> 'reason', 'unavailable', '(mike, banned, sees reason unavailable)');
RESET ROLE;
UPDATE public.profiles SET is_banned = false, username = NULL WHERE id = :'mike';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token'), 'a golfer without a username');
UPDATE public.profiles SET username = 'mike' WHERE id = :'mike';
UPDATE public.rounds SET played_at = :'ten_days_ago' WHERE id = :'r';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token'), 'typed in 10 days after playing it');
UPDATE public.rounds SET played_at = :'month_ago' WHERE id = :'r';
UPDATE public.rounds SET created_at = now() - interval '30 days' WHERE id = :'r';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token'), 'played 31 days ago (posted the next day): links stop');
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_my_claim_links(:'r') ->> 'reason', 'old', '(mike sees reason old)');
RESET ROLE;
UPDATE public.rounds SET played_at = :'today', created_at = now() WHERE id = :'r';
SELECT tests.assert_false(pg_temp.unavailable(:'group_token'), '(and back: the same links work again)');
DELETE FROM public.rounds WHERE id = :'r';
SELECT tests.assert_true(pg_temp.unavailable(:'group_token') AND pg_temp.unavailable(:'jake_token'), 'a deleted round');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_claim_links WHERE round_id = :'r'), 0,
  '(its group link went with it)');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_name_removals WHERE round_id = :'r'), 0,
  '(and its removed names)');


-- ----------------------------------------------------------------------------
-- 9. tee_data stored as json (some databases) works too
-- ----------------------------------------------------------------------------
ALTER TABLE public.rounds ALTER COLUMN tee_data TYPE json USING to_json(tee_data);
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', :'base'::jsonb || '{"total_score": 87, "tee_id": "unknown-tee", "tee_data": {"tee_name": "Gold"}}'::jsonb) ->> 'id' AS r_json \gset
SELECT public.set_round_partners(:'r_json', NULL, ARRAY['Kim']);
SELECT public.get_my_claim_links(:'r_json') ->> 'group_token' AS json_token \gset
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'json_token') -> 'round' ->> 'tee_name', 'Gold',
  'a json tee_data column: the tee name still comes through');
RESET ROLE;
