-- ============================================================================
-- test_loop2_40_visibility.sql — who sees what (first_round_notes.sql parts
-- 3, 6 and 7)
-- ============================================================================
-- * The inviter reads the note in the app. It disappears for them while
--   the round is private or hidden, or the invitee is banned, and comes
--   back after. Nobody else can read it.
-- * The record (invite_first_round_notes) can't be read or written by
--   signed-in golfers or visitors.
-- * The new dogleg_* functions can't be called from the app.
-- ============================================================================

SELECT tests.create_user('ivy@vis.test')  AS ivy  \gset
SELECT tests.create_user('nick@vis.test') AS nick \gset
SELECT tests.create_user('eve@vis.test')  AS eve  \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'nick', :'ivy', 'share');

SELECT tests.login_as(:'nick');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'nick', 'total_score', 91, 'holes_declared', 18,
  'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00', 'club_name', 'Rancho Park Golf Course')) ->> 'id' AS n1 \gset
RESET ROLE;
SELECT id AS note FROM public.notifications WHERE user_id = :'ivy' AND type = 'invite_first_round' \gset

CREATE FUNCTION pg_temp.ivy_sees() RETURNS bigint
LANGUAGE sql AS $$ SELECT tests.query_count('SELECT 1 FROM public.notifications WHERE type = ''invite_first_round''') $$;


-- ----------------------------------------------------------------------------
-- 1. The inviter reads it; it hides with its round
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 1, 'ivy reads the note in the app');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('actor', actor_id, 'round', round_id) FROM public.notifications WHERE id = :'note'),
  jsonb_build_object('actor', :'nick', 'round', :'n1'), '...from nick, about his round');
RESET ROLE;

SELECT tests.login_as(:'eve');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.notifications'), 0, 'eve can''t read ivy''s note');
RESET ROLE;

UPDATE public.rounds SET is_private = true WHERE id = :'n1';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 0, 'the round made private: the note disappears');
RESET ROLE;
UPDATE public.rounds SET is_private = false WHERE id = :'n1';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 1, '...and comes back when it is public again');
RESET ROLE;

UPDATE public.rounds SET is_deleted = true WHERE id = :'n1';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 0, 'the round hidden: the note disappears');
RESET ROLE;
UPDATE public.rounds SET is_deleted = false WHERE id = :'n1';

UPDATE public.profiles SET is_banned = true WHERE id = :'nick';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 0, 'nick banned: the note disappears');
RESET ROLE;
UPDATE public.profiles SET is_banned = false WHERE id = :'nick';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(pg_temp.ivy_sees(), 1, '...and every one of them comes back after');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE id = :'note'), 1, '(it was hidden, never deleted)');

-- Other kinds are not affected by the new rule
INSERT INTO public.notifications (user_id, type, actor_id, round_id, message) VALUES (:'ivy', 'reaction', :'nick', :'n1', 'x');
UPDATE public.rounds SET is_private = true WHERE id = :'n1';
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.assert_eq(tests.query_count('SELECT 1 FROM public.notifications WHERE type = ''reaction'''), 1,
  'a reaction note about the private round still shows, as before');
RESET ROLE;
UPDATE public.rounds SET is_private = false WHERE id = :'n1';


-- ----------------------------------------------------------------------------
-- 2. Nobody reads or writes the record from the app
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq((SELECT count(*) FROM public.invite_first_round_notes), 1, '(the record has nick''s row)');
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.invite_first_round_notes', '42501', '%permission denied%');
SELECT tests.expect_error(format($q$INSERT INTO public.invite_first_round_notes (invitee_id, inviter_id, outcome) VALUES (%L, %L, 'sent')$q$,
  :'eve', :'ivy'), '42501', '%permission denied%');
SELECT tests.expect_error('DELETE FROM public.invite_first_round_notes', '42501', '%permission denied%');
SELECT tests.expect_error('UPDATE public.invite_first_round_notes SET outcome = ''muted''', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.login_as(:'nick');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.invite_first_round_notes', '42501', '%permission denied%');
SELECT tests.expect_error('DELETE FROM public.invite_first_round_notes', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT * FROM public.invite_first_round_notes', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.logout();
SELECT tests.assert_false(
  has_table_privilege('authenticated', 'public.invite_first_round_notes', 'SELECT')
  OR has_table_privilege('anon', 'public.invite_first_round_notes', 'SELECT')
  OR has_table_privilege('authenticated', 'public.invite_first_round_notes', 'INSERT')
  OR has_table_privilege('authenticated', 'public.invite_first_round_notes', 'UPDATE')
  OR has_table_privilege('authenticated', 'public.invite_first_round_notes', 'DELETE'),
  'no grants on the record (the README''s check)');
SELECT tests.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.invite_first_round_notes'::regclass),
  '...and row level security is on');
SELECT tests.assert_eq((SELECT count(*) FROM public.invite_first_round_notes), 1, '(the record is untouched)');


-- ----------------------------------------------------------------------------
-- 3. The new functions are for the database only
-- ----------------------------------------------------------------------------
SELECT tests.assert_false(
  has_function_privilege('authenticated', 'public.dogleg_first_round_notes_on()', 'EXECUTE')
  OR has_function_privilege('anon', 'public.dogleg_first_round_notes_on()', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.dogleg_invite_first_round_note()', 'EXECUTE')
  OR has_function_privilege('anon', 'public.dogleg_invite_first_round_note()', 'EXECUTE')
  OR has_function_privilege('authenticated', 'public.dogleg_invite_note_take_back()', 'EXECUTE')
  OR has_function_privilege('anon', 'public.dogleg_invite_note_take_back()', 'EXECUTE'),
  'nobody in the app can call the three new dogleg_* functions');
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.dogleg_first_round_notes_on()', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.dogleg_first_round_notes_on()', '42501', '%permission denied%');
RESET ROLE;
SELECT tests.logout();

-- ...and the triggers still run for a golfer posting from the app
SELECT tests.create_user('ann@vis.test') AS ann \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'ann', :'ivy', 'share');
SELECT tests.login_as(:'ann');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'ann', 'total_score', 99, 'holes_declared', 18,
  'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00'));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'ann' AND type = 'invite_first_round'), 1,
  'with the functions locked, ann''s first round from the app still tells ivy');
