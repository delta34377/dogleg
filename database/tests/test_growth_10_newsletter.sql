-- ============================================================================
-- test_growth_10_newsletter.sql — newsletter opt-in (social_growth.sql part 1)
-- ============================================================================
-- * The choice lives in email_preferences, which only its owner can read and
--   nobody can write directly; set_newsletter_opt_in is the only way in.
-- * Turning it on stamps the consent time and where it came from; off keeps
--   the original consent time and stamps the opt-out.
-- * claim_signup_newsletter picks up the sign-up box once; a later choice
--   (even "off") always wins.
-- * The old app's profiles.wants_newsletter = true is moved into
--   email_preferences and never left readable in profiles.
-- * get_newsletter_subscribers_admin: admins only, subscribed users only,
--   no banned users, with their email.
-- * get_newsletter_optouts_admin: admins only; everyone who switched it off
--   in the app (and banned golfers who still said yes), so they can be
--   unsubscribed in the email tool: re-importing a list never removes them.
-- ============================================================================

-- Alice ticked the box at sign-up (it is in her account details)
INSERT INTO auth.users (email, raw_user_meta_data)
VALUES ('alice@news.test', '{"username": "alice", "wants_newsletter": true}')
RETURNING id AS alice \gset
INSERT INTO public.profiles (id, username) VALUES (:'alice', 'alice');

SELECT tests.create_user('bob@news.test')     AS bob     \gset
SELECT tests.create_user('admin@news.test')   AS admin   \gset
SELECT tests.make_admin(:'admin');


-- ----------------------------------------------------------------------------
-- 1. Nobody writes email_preferences directly
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.email_preferences',
  jsonb_build_object('user_id', %L, 'newsletter', true))$q$, :'bob'), '42501', '%permission denied%');
SELECT tests.expect_error(format($q$SELECT tests.api_insert('public.email_preferences',
  jsonb_build_object('user_id', %L, 'newsletter', true))$q$, :'alice'), '42501', '%permission denied%');
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.email_preferences'), 0::bigint,
  'Bob sees no rows yet');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.set_newsletter_opt_in(true)', '42501');
SELECT tests.expect_error('SELECT * FROM public.email_preferences', '42501');
RESET ROLE;
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 2. Turning it on and off
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.assert_eq((public.set_newsletter_opt_in(true, 'onboarding') ->> 'newsletter')::boolean, true,
  'Bob opts in');
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.email_preferences WHERE newsletter'), 1::bigint,
  'Bob can read his own choice');
RESET ROLE;
SELECT newsletter_opted_in_at AS bob_in_at FROM public.email_preferences WHERE user_id = :'bob' \gset
SELECT tests.assert_eq((SELECT newsletter_source FROM public.email_preferences WHERE user_id = :'bob'),
  'onboarding', 'the source is recorded');

SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT public.set_newsletter_opt_in(false);
SELECT public.set_newsletter_opt_in(false);   -- twice is fine
RESET ROLE;
SELECT tests.assert_false((SELECT newsletter FROM public.email_preferences WHERE user_id = :'bob'), 'Bob opted out');
SELECT tests.assert_eq((SELECT newsletter_opted_in_at FROM public.email_preferences WHERE user_id = :'bob'),
  :'bob_in_at'::timestamptz, 'opting out keeps when he had opted in');
SELECT tests.assert_not_null((SELECT newsletter_opted_out_at FROM public.email_preferences WHERE user_id = :'bob'),
  'and stamps the opt-out');

-- an unknown source is stored as 'settings'
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT public.set_newsletter_opt_in(true, 'hacker-supplied');
SELECT tests.expect_error('SELECT public.set_newsletter_opt_in(NULL)', '22004');
RESET ROLE;
SELECT tests.assert_eq((SELECT newsletter_source FROM public.email_preferences WHERE user_id = :'bob'),
  'settings', 'only known sources are stored');


-- ----------------------------------------------------------------------------
-- 3. The sign-up box: claimed once, later choices win
-- ----------------------------------------------------------------------------
-- Alice signed up before the migration: running it (again) copies her "yes"
-- (an old-app profile row with wants_newsletter = true is copied the same way)
INSERT INTO auth.users (email) VALUES ('erin@news.test') RETURNING id AS erin \gset
ALTER TABLE public.profiles DISABLE TRIGGER trg_dogleg_capture_profile_newsletter;
INSERT INTO public.profiles (id, username, wants_newsletter) VALUES (:'erin', 'erin', true);
ALTER TABLE public.profiles ENABLE TRIGGER trg_dogleg_capture_profile_newsletter;
\ir ../social_growth.sql
SELECT tests.assert_true((SELECT newsletter FROM public.email_preferences WHERE user_id = :'erin'),
  'the migration copied Erin''s old profile "yes"');
SELECT tests.assert_false((SELECT wants_newsletter FROM public.profiles WHERE id = :'erin'),
  '...and emptied the profile copy');
SELECT tests.assert_true((SELECT newsletter FROM public.email_preferences WHERE user_id = :'alice'),
  'the migration copied Alice''s sign-up "yes"');

-- A new sign-up after the migration
INSERT INTO auth.users (email, raw_user_meta_data)
VALUES ('carol@news.test', '{"username": "carol", "wants_newsletter": true}')
RETURNING id AS carol \gset
INSERT INTO public.profiles (id, username) VALUES (:'carol', 'carol');

SELECT tests.login_as(:'carol');
SET ROLE authenticated;
SELECT tests.assert_eq((public.claim_signup_newsletter() ->> 'claimed')::boolean, true, 'Carol''s box is claimed');
SELECT tests.assert_eq((public.claim_signup_newsletter() ->> 'claimed')::boolean, false, '...only once');
SELECT public.set_newsletter_opt_in(false);
SELECT tests.assert_eq((public.claim_signup_newsletter() ->> 'newsletter')::boolean, false,
  'after opting out, the sign-up box does not sign her up again');
RESET ROLE;
SELECT tests.assert_eq((SELECT newsletter_source FROM public.email_preferences WHERE user_id = :'carol'),
  'signup', 'the consent came from sign-up');

-- No box ticked: nothing saved, "not decided"
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_newsletter(),
  '{"claimed": false, "decided": false, "newsletter": false}'::jsonb, 'no box, no row');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.email_preferences WHERE user_id = :'admin'), 0::bigint,
  'nothing was saved for the admin');


-- ----------------------------------------------------------------------------
-- 4. The old app's profiles.wants_newsletter is captured, never left readable
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (email) VALUES ('dave@news.test') RETURNING id AS dave \gset
SELECT tests.login_as(:'dave');
SET ROLE authenticated;
-- exactly what the old AuthContext.createProfile sends
SELECT tests.api_insert('public.profiles', jsonb_build_object(
  'id', :'dave', 'username', 'dave', 'full_name', 'Dave', 'avatar_url', NULL,
  'phone', NULL, 'wants_newsletter', true, 'created_at', now())) AS dave_profile \gset
RESET ROLE;
SELECT tests.assert_false((:'dave_profile'::jsonb ->> 'wants_newsletter')::boolean,
  'the readable profile copy stays false');
SELECT tests.assert_true((SELECT newsletter FROM public.email_preferences WHERE user_id = :'dave'),
  'Dave is subscribed in email_preferences');

-- ...and an old-style profile edit can't override a later "off"
SELECT tests.login_as(:'dave');
SET ROLE authenticated;
SELECT public.set_newsletter_opt_in(false);
SELECT tests.api_update('public.profiles', '{"wants_newsletter": true}', format('id = %L', :'dave'));
RESET ROLE;
SELECT tests.assert_false((SELECT newsletter FROM public.email_preferences WHERE user_id = :'dave'),
  'Dave stays opted out');
SELECT tests.assert_eq((SELECT count(*) FROM public.profiles WHERE wants_newsletter), 0::bigint,
  'no profile shows a newsletter choice');

-- Other users can't see anyone's choice
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.email_preferences'), 1::bigint,
  'Bob sees only his own row');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 5. The subscriber list (admins only)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.get_newsletter_subscribers_admin()', 'P0001', '%Admin access required%');
RESET ROLE;

UPDATE public.profiles SET is_banned = true WHERE id = :'alice';
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(
  (SELECT array_agg(email ORDER BY email) FROM public.get_newsletter_subscribers_admin()),
  ARRAY['bob@news.test', 'erin@news.test'],
  'subscribed only: Bob and Erin (Carol and Dave opted out, Alice is banned)');
SELECT tests.assert_eq(
  (SELECT username FROM public.get_newsletter_subscribers_admin() WHERE email = 'bob@news.test'), 'bob',
  'with the username');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 6. Who to unsubscribe in the email tool (admins only)
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.get_newsletter_optouts_admin()', 'P0001', '%Admin access required%');
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT * FROM public.get_newsletter_optouts_admin()', '42501');
RESET ROLE;

-- Carol and Dave switched it off; Alice still said yes but is banned (so she
-- is missing from the subscriber list and must be removed from the tool too)
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(
  (SELECT array_agg(email || ' ' || reason ORDER BY email) FROM public.get_newsletter_optouts_admin()),
  ARRAY['alice@news.test banned', 'carol@news.test opted_out', 'dave@news.test opted_out'],
  'everyone to unsubscribe in the email tool; not Bob or Erin (subscribed), not the admin (never said yes)');
SELECT tests.assert_eq(
  (SELECT username FROM public.get_newsletter_optouts_admin() WHERE email = 'carol@news.test'), 'carol',
  'with the username');
SELECT tests.assert_not_null(
  (SELECT opted_out_at FROM public.get_newsletter_optouts_admin() WHERE email = 'dave@news.test'),
  '...and when they opted out');
SELECT tests.assert_eq(
  (SELECT array_agg(email ORDER BY email) FROM public.get_newsletter_optouts_admin(now() + interval '1 minute')),
  ARRAY['alice@news.test'], 'p_since keeps only newer opt-outs (banned subscribers are always listed)');
RESET ROLE;

-- Bob switches it off: he leaves the subscriber list and joins this one
SELECT tests.login_as(:'bob');
SET ROLE authenticated;
SELECT public.set_newsletter_opt_in(false);
SELECT tests.login_as(:'admin');
SELECT tests.assert_false(EXISTS (SELECT 1 FROM public.get_newsletter_subscribers_admin() WHERE email = 'bob@news.test'),
  'Bob is off the subscriber list');
SELECT tests.assert_true(EXISTS (SELECT 1 FROM public.get_newsletter_optouts_admin() WHERE email = 'bob@news.test'),
  '...and on the unsubscribe list');
RESET ROLE;
SELECT tests.logout();
