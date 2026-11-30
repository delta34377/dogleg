-- ============================================================================
-- test_growth_90_attribution.sql — how each golfer found Dogleg
-- (growth_tracking.sql part 4: signup_attribution, record_signup_attribution)
-- ============================================================================
-- * Stored once per golfer; a second call changes nothing.
-- * Only accounts created in the last 14 days.
-- * eu_limited (EEA/UK/CH, or analytics off): only the friend tags are kept,
--   and the table itself refuses anything else on such a row.
-- * Every value is checked: wrong types, unknown channels, non-usernames,
--   URLs where a site name belongs, paths with a query string, long text,
--   control characters. The source is worked out here, never taken from the
--   app.
-- * Nobody reads or writes the table from the app (RLS on, no grants);
--   anon can't call the function.
-- * Re-running the file keeps the rows.
-- ============================================================================

SELECT tests.create_user('ads@attr.test')      AS ads      \gset
SELECT tests.create_user('euro@attr.test')     AS euro     \gset
SELECT tests.create_user('eunone@attr.test')   AS eunone   \gset
SELECT tests.create_user('messy@attr.test')    AS messy    \gset
SELECT tests.create_user('old@attr.test')      AS old      \gset
SELECT tests.create_user('fresh@attr.test')    AS fresh    \gset
SELECT tests.create_user('reader@attr.test')   AS reader   \gset
UPDATE auth.users SET created_at = now() - interval '15 days' WHERE id = :'old';
UPDATE auth.users SET created_at = now() - interval '13 days' WHERE id = :'fresh';


-- ----------------------------------------------------------------------------
-- 1. A full record (outside the EEA, analytics on)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'ads');
SET ROLE authenticated;
SELECT public.record_signup_attribution(jsonb_build_object(
  'utm_source', 'google', 'utm_medium', 'cpc', 'utm_campaign', 'winter_2026',
  'utm_term', 'golf handicap app', 'utm_content', 'ad_b',
  'ad_click', true, 'referrer_host', 'www.google.com', 'landing_path', '/',
  'eu_limited', false)) AS result \gset
RESET ROLE;
SELECT tests.assert_eq(:'result'::jsonb ->> 'status', 'recorded', 'recorded');
SELECT tests.assert_eq(:'result'::jsonb ->> 'source', 'ad', 'an ad click is source ad');
SELECT tests.assert_eq(
  (SELECT row(source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, ad_click, referrer_host, landing_path, eu_limited)::text
   FROM public.signup_attribution WHERE user_id = :'ads'),
  '(ad,google,cpc,winter_2026,"golf handicap app",ad_b,t,www.google.com,/,f)', 'every field stored as sent');
SELECT tests.assert_not_null((SELECT recorded_at FROM public.signup_attribution WHERE user_id = :'ads'), 'with the time');

-- Only once
SELECT tests.login_as(:'ads');
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution('{"utm_source": "facebook"}'::jsonb) ->> 'status',
  'already_recorded', 'a second record is ignored');
RESET ROLE;
SELECT tests.assert_eq((SELECT utm_source FROM public.signup_attribution WHERE user_id = :'ads'), 'google', 'the first one stays');
SELECT tests.assert_eq((SELECT count(*) FROM public.signup_attribution WHERE user_id = :'ads'), 1::bigint, 'one row');


-- ----------------------------------------------------------------------------
-- 2. The 14-day rule
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'old');
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution('{"utm_source": "google"}'::jsonb) ->> 'status',
  'too_old', 'an account over 14 days old is not recorded');
SELECT tests.login_as(:'fresh');
SELECT tests.assert_eq(public.record_signup_attribution('{"referrer_host": "www.reddit.com"}'::jsonb) ->> 'source',
  'website', 'a 13-day-old account is');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.signup_attribution WHERE user_id = :'old'), 0::bigint, 'no row for the old account');


-- ----------------------------------------------------------------------------
-- 3. eu_limited: only the friend tags are kept
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'euro');
SET ROLE authenticated;
SELECT public.record_signup_attribution(jsonb_build_object(
  'utm_source', 'google', 'utm_medium', 'cpc', 'utm_campaign', 'c', 'utm_term', 't', 'utm_content', 'x',
  'ad_click', true, 'referrer_host', 'www.google.com', 'landing_path', '/rounds/ABC123',
  'inviter', 'ads', 'channel', 'share', 'via_round_code', 'ABC123', 'eu_limited', true)) AS result \gset
RESET ROLE;
SELECT tests.assert_eq(:'result'::jsonb ->> 'source', 'round', 'a shared round is source round');
SELECT tests.assert_eq(
  (SELECT row(source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, ad_click, referrer_host, landing_path,
              inviter, channel, via_round_code, eu_limited)::text
   FROM public.signup_attribution WHERE user_id = :'euro'),
  '(round,,,,,,,,,ads,share,ABC123,t)', 'only inviter, channel and round kept; ad_click unknown (NULL)');

-- Limited with no friend tags: we don't know, so not "direct"
SELECT tests.login_as(:'eunone');
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution('{"utm_source": "google", "ad_click": true, "eu_limited": true}'::jsonb) ->> 'source',
  'unknown', 'limited and nothing else: unknown');
RESET ROLE;
SELECT tests.assert_null((SELECT utm_source FROM public.signup_attribution WHERE user_id = :'eunone'), 'utm dropped');

-- The table itself refuses a limited row with anything else in it
SELECT tests.create_user('sneaky@attr.test') AS sneaky \gset
SELECT tests.expect_error(format($q$INSERT INTO public.signup_attribution (user_id, source, utm_source, eu_limited)
  VALUES (%L, 'campaign', 'google', true)$q$, :'sneaky'), '23514');
SELECT tests.expect_error(format($q$INSERT INTO public.signup_attribution (user_id, source, ad_click, eu_limited)
  VALUES (%L, 'unknown', false, true)$q$, :'sneaky'), '23514');
SELECT tests.expect_error(format($q$INSERT INTO public.signup_attribution (user_id, source) VALUES (%L, 'tiktok')$q$, :'sneaky'), '23514');
SELECT tests.expect_error(format($q$INSERT INTO public.signup_attribution (user_id, source, channel) VALUES (%L, 'invite', 'bogus')$q$, :'sneaky'), '23514');
SELECT tests.expect_error(format($q$INSERT INTO public.signup_attribution (user_id, source, inviter) VALUES (%L, 'invite', '<b>')$q$, :'sneaky'), '23514');


-- ----------------------------------------------------------------------------
-- 4. Garbage is dropped, long text is cut, the source is ours
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'messy');
SET ROLE authenticated;
SELECT public.record_signup_attribution(jsonb_build_object(
  'source', 'ad',                                  -- ignored: worked out here
  'utm_source', 42,                                -- not a string
  'utm_medium', '  ' || chr(9) || 'email' || chr(10) || '  ',  -- tidied
  'utm_campaign', repeat('x', 500),                -- cut to 100
  'utm_term', '',                                  -- empty
  'utm_content', jsonb_build_array('a'),           -- not a string
  'ad_click', 'true',                              -- a string, not a yes/no
  'referrer_host', 'https://evil.example/path?q=1',-- a URL, not a site name
  'landing_path', '/join/mark?ch=recap',           -- has a query string
  'inviter', '<script>',                           -- not a username
  'channel', 'tiktok',                             -- not an allowed channel
  'via_round_code', 'ABC 123',                     -- not a round code
  'eu_limited', 'no',                              -- a string: not limited
  'gclid', 'Cj0KCQiA-should-never-be-stored'       -- unknown key: ignored
)) AS result \gset
RESET ROLE;
SELECT tests.assert_eq(:'result'::jsonb ->> 'status', 'recorded', 'recorded anyway');
SELECT tests.assert_eq(:'result'::jsonb ->> 'source', 'campaign', 'source from what survived (utm_medium, utm_campaign)');
SELECT tests.assert_eq(
  (SELECT row(utm_source, utm_medium, length(utm_campaign), utm_term, utm_content, ad_click, referrer_host, landing_path,
              inviter, channel, via_round_code, eu_limited)::text
   FROM public.signup_attribution WHERE user_id = :'messy'),
  '(,email,100,,,f,,,,,,f)', 'garbage dropped, control characters and spaces removed, long text cut');
SELECT tests.assert_false(
  (SELECT to_jsonb(a)::text ~* 'Cj0KCQiA' FROM public.signup_attribution a WHERE user_id = :'messy'),
  'an ad click id is never stored');

-- Site names: lower case, ours ignored
DO $hosts$
DECLARE
  v_case record;
  v_user uuid;
  i int := 0;
  v_got text;
BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('WWW.Reddit.com', 'www.reddit.com'),
    ('l.instagram.com', 'l.instagram.com'),
    ('www.dogleg.io', NULL),
    ('dogleg.io', NULL),
    ('evil.com:8080', NULL),
    ('-bad.com', NULL),
    ('bad.com.', NULL),
    ('user@evil.com', NULL),
    ('a b.com', NULL)
  ) v(sent, kept) LOOP
    i := i + 1;
    v_user := tests.create_user('host' || i || '@attr.test');
    PERFORM tests.login_as(v_user);
    PERFORM public.record_signup_attribution(jsonb_build_object('referrer_host', v_case.sent));
    SELECT referrer_host INTO v_got FROM public.signup_attribution WHERE user_id = v_user;
    IF v_got IS DISTINCT FROM v_case.kept THEN
      RAISE EXCEPTION 'ASSERTION FAILED: referrer % stored as %, expected %', v_case.sent, v_got, v_case.kept;
    END IF;
  END LOOP;
  PERFORM tests.logout();
END $hosts$;

-- Landing paths: a path on this site, without "?" or "#"
DO $paths$
DECLARE
  v_case record;
  v_user uuid;
  i int := 0;
  v_got text;
BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('/', '/'),
    ('/j/mark/r', '/j/mark/r'),
    ('/rounds/UM6QVL', '/rounds/UM6QVL'),
    ('/courses/abc%20def', '/courses/abc%20def'),
    ('/join/mark#x', NULL),
    ('join/mark', NULL),
    ('https://www.dogleg.io/', NULL),
    ('/a b', NULL),
    ('/<script>', NULL)
  ) v(sent, kept) LOOP
    i := i + 1;
    v_user := tests.create_user('path' || i || '@attr.test');
    PERFORM tests.login_as(v_user);
    PERFORM public.record_signup_attribution(jsonb_build_object('landing_path', v_case.sent));
    SELECT landing_path INTO v_got FROM public.signup_attribution WHERE user_id = v_user;
    IF v_got IS DISTINCT FROM v_case.kept THEN
      RAISE EXCEPTION 'ASSERTION FAILED: path % stored as %, expected %', v_case.sent, v_got, v_case.kept;
    END IF;
  END LOOP;
  PERFORM tests.logout();
END $paths$;

-- The source, in order: round, invite, (unknown,) ad, campaign, website, direct
DO $sources$
DECLARE
  v_case record;
  v_user uuid;
  i int := 0;
  v_got text;
BEGIN
  FOR v_case IN SELECT * FROM (VALUES
    ('{"via_round_code": "K7", "inviter": "ads", "ad_click": true}', 'round'),
    ('{"inviter": "ads", "channel": "recap", "utm_source": "x"}', 'invite'),
    ('{"ad_click": true, "utm_source": "google"}', 'ad'),
    ('{"utm_campaign": "launch", "referrer_host": "www.reddit.com"}', 'campaign'),
    ('{"referrer_host": "www.reddit.com"}', 'website'),
    ('{"landing_path": "/"}', 'direct'),
    ('{}', 'direct')
  ) v(rec, expected) LOOP
    i := i + 1;
    v_user := tests.create_user('src' || i || '@attr.test');
    PERFORM tests.login_as(v_user);
    v_got := public.record_signup_attribution(v_case.rec::jsonb) ->> 'source';
    IF v_got IS DISTINCT FROM v_case.expected THEN
      RAISE EXCEPTION 'ASSERTION FAILED: % gave source %, expected %', v_case.rec, v_got, v_case.expected;
    END IF;
  END LOOP;
  PERFORM tests.logout();
END $sources$;

-- Not an object, or far too big: refused, nothing stored
SELECT tests.create_user('wrongshape@attr.test') AS wrongshape \gset
SELECT tests.login_as(:'wrongshape');
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution('[]'::jsonb) ->> 'status', 'invalid', 'an array');
SELECT tests.assert_eq(public.record_signup_attribution('"direct"'::jsonb) ->> 'status', 'invalid', 'a string');
SELECT tests.assert_eq(public.record_signup_attribution('null'::jsonb) ->> 'status', 'invalid', 'JSON null');
SELECT tests.assert_eq(public.record_signup_attribution(NULL) ->> 'status', 'invalid', 'nothing');
SELECT tests.assert_eq(public.record_signup_attribution(jsonb_build_object('utm_source', repeat('x', 9000))) ->> 'status',
  'invalid', 'far too big');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.signup_attribution WHERE user_id = :'wrongshape'), 0::bigint, 'nothing stored');


-- ----------------------------------------------------------------------------
-- 5. Nobody reads or writes the table from the app
-- ----------------------------------------------------------------------------
SELECT tests.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.signup_attribution'::regclass), 'RLS is on');
SELECT tests.assert_eq((SELECT count(*) FROM pg_policies WHERE tablename = 'signup_attribution'), 0::bigint, 'no policies');

SELECT tests.login_as(:'ads');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.signup_attribution', '42501');
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.signup_attribution',
  jsonb_build_object('user_id', %L, 'source', 'direct'))$q$, :'reader'), '42501');
SELECT tests.expect_error(format($q$UPDATE public.signup_attribution SET source = 'direct' WHERE user_id = %L$q$, :'ads'), '42501');
SELECT tests.expect_error(format($q$DELETE FROM public.signup_attribution WHERE user_id = %L$q$, :'ads'), '42501');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT * FROM public.signup_attribution', '42501');
SELECT tests.expect_error($q$SELECT public.record_signup_attribution('{}'::jsonb)$q$, '42501');
RESET ROLE;

SELECT tests.assert_false(has_function_privilege('anon', 'public.record_signup_attribution(jsonb)', 'EXECUTE'), 'anon can''t call it');
SELECT tests.assert_true(has_function_privilege('authenticated', 'public.record_signup_attribution(jsonb)', 'EXECUTE'), 'signed-in golfers can');
SELECT tests.assert_false(has_function_privilege('authenticated', 'public.dogleg_attr_text(jsonb, integer)', 'EXECUTE'), 'the text helper is internal');

-- Signed out: refused
SELECT tests.logout();
SELECT tests.expect_error($q$SELECT public.record_signup_attribution('{}'::jsonb)$q$, '42501');

-- No profile yet (the browser makes it on first sign-in): wait, store nothing
INSERT INTO auth.users (email) VALUES ('noprofile@attr.test');
SELECT tests.login_as((SELECT id FROM auth.users WHERE email = 'noprofile@attr.test'));
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution('{}'::jsonb) ->> 'status', 'waiting', 'no profile yet');
RESET ROLE;

-- A deleted account takes its row with it
DELETE FROM public.profiles WHERE id = :'fresh';
SELECT tests.assert_eq((SELECT count(*) FROM public.signup_attribution WHERE user_id = :'fresh'), 0::bigint, 'deleted with the profile');


-- ----------------------------------------------------------------------------
-- 6. Re-running keeps the rows
-- ----------------------------------------------------------------------------
SELECT count(*) AS rows_before FROM public.signup_attribution \gset
\ir ../growth_tracking.sql
SELECT tests.assert_eq((SELECT count(*) FROM public.signup_attribution), :'rows_before'::bigint, 'every row kept');
SELECT tests.assert_eq((SELECT utm_campaign FROM public.signup_attribution WHERE user_id = :'ads'), 'winter_2026', 'values kept');
SELECT tests.assert_false(has_function_privilege('anon', 'public.record_signup_attribution(jsonb)', 'EXECUTE'), 'still not anon');
SELECT tests.login_as(:'ads');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.signup_attribution', '42501');
RESET ROLE;
SELECT tests.logout();
