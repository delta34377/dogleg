-- ============================================================================
-- test_loop2_50_reruns_lists.sql — pasting the files again, and the lists
-- of notification kinds (first_round_notes.sql, claim_links.sql,
-- social_growth.sql)
-- ============================================================================
-- * first_round_notes.sql pasted again with data in place keeps the record
--   and a switched-off switch, adds nothing twice, and its report ends with
--   "first round notes | ok".
-- * With a production-style CHECK on notifications.type (the old list), the
--   file widens it and invite_first_round notes can be written; pasting
--   social_growth.sql again afterwards still allows them.
-- * claim_links.sql pasted again with an invite_first_round switch saved
--   works and keeps it.
-- * first_round_notes.sql stops, changing nothing, when claim_links.sql's
--   list (its CHECK or set_notification_pref) doesn't know the new kind,
--   claim_links.sql was never pasted, or social_growth.sql's round trigger
--   is missing.
-- * When the rounds table is busy (another session holds a lock on it for
--   3 seconds), the file stops, changing nothing; a round posted while the
--   file runs is waited for, not deadlocked with (needs dblink; skipped
--   with a WARNING where it can't be used).
-- * Pasting it again when the CHECK already allows the kind leaves the
--   CHECK alone.
-- * Pasting it again while an invited golfer's round holds the record
--   table neither waits nor stops (needs dblink).
-- ============================================================================

SELECT tests.create_user('ivy@rerun.test')  AS ivy  \gset
SELECT tests.create_user('nick@rerun.test') AS nick \gset
SELECT tests.create_user('ann@rerun.test')  AS ann  \gset
SELECT tests.create_user('bob@rerun.test')  AS bob  \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES
  (:'nick', :'ivy', 'share'), (:'ann', :'ivy', 'share'), (:'bob', :'ivy', 'share');

CREATE FUNCTION pg_temp.post(p_invitee uuid, p_score int) RETURNS uuid
LANGUAGE sql AS $$
  INSERT INTO public.rounds (user_id, total_score, played_at, club_name, holes_declared)
  VALUES (p_invitee, p_score, current_date, 'Rancho Park Golf Course', 18)
  RETURNING id
$$;

-- What the file is made of, to show a stopped run changed nothing
CREATE FUNCTION pg_temp.state() RETURNS jsonb
LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'switch', (SELECT value FROM public.app_settings WHERE key = 'first_round_notes'),
    'triggers', (SELECT coalesce(jsonb_agg(tgname ORDER BY tgname), '[]'::jsonb) FROM pg_trigger
                 WHERE NOT tgisinternal AND tgname IN ('trg_dogleg_round_social_invite', 'trg_dogleg_invite_note_take_back')),
    'policy', (SELECT count(*) FROM pg_policies WHERE tablename = 'notifications'
               AND policyname = 'dogleg_invite_notifications_visible'),
    'ledger', to_regclass('public.invite_first_round_notes') IS NOT NULL,
    'note_fn', (SELECT prosrc LIKE '%marker%' FROM pg_proc WHERE oid = 'public.dogleg_invite_first_round_note()'::regprocedure),
    'type_check', (SELECT pg_get_constraintdef(oid) FROM pg_constraint
                   WHERE conrelid = 'public.notifications'::regclass AND conname = 'dogleg_notifications_type_check'))
$$;


-- ----------------------------------------------------------------------------
-- 1. Pasted again with data in place
-- ----------------------------------------------------------------------------
SELECT pg_temp.post(:'nick', 90);
SELECT tests.assert_eq((SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'nick'), 'sent', '(nick: sent)');
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'false') WHERE key = 'first_round_notes';
SELECT string_agg(invitee_id || ':' || outcome || ':' || created_at, ',') AS ledger_before FROM public.invite_first_round_notes \gset

\ir ../first_round_notes.sql

SELECT tests.assert_eq(
  (SELECT string_agg(invitee_id || ':' || outcome || ':' || created_at, ',') FROM public.invite_first_round_notes),
  :'ledger_before', 'pasted again: the record is kept');
SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'first_round_notes'), '{"enabled": false}'::jsonb,
  '...and the switch stays off');
SELECT tests.assert_eq(
  (SELECT array_agg(item || ' | ' || result ORDER BY n) FROM dogleg_first_round_report),
  ARRAY['notification types | ok (no restriction on type)',
        'first round switch | OFF (app_settings first_round_notes)',
        'first round ledger | ok (already there)',
        'first round trigger | ok (already on)',
        'partner notes take it back | ok (already on)',
        'hidden with its round | ok',
        'first round notes | ok'],
  'the report, ending with "first round notes | ok"');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal
     AND tgname IN ('trg_dogleg_round_social_invite', 'trg_dogleg_invite_note_take_back')), 2,
  'each trigger is on once');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'dogleg_invite_notifications_visible'), 1,
  '...and the policy once');
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = 'first_round_notes';


-- ----------------------------------------------------------------------------
-- 2. A production-style CHECK on notifications.type
-- ----------------------------------------------------------------------------
-- (NOT VALID: the table already has newer kinds)
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('reaction', 'comment', 'follow')) NOT VALID;
SELECT tests.expect_error(
  format($q$INSERT INTO public.notifications (user_id, type, actor_id, message) VALUES (%L, 'invite_first_round', %L, 'x')$q$,
         :'ivy', :'bob'), '23514');

\ir ../first_round_notes.sql

SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report WHERE item = 'notification types'),
  'widened the old check (notifications_type_check)', 'the file widens the old check');
SELECT tests.assert_false(EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass
                                  AND conname = 'notifications_type_check'), '(the old one is gone)');
SELECT tests.assert_true(
  (SELECT pg_get_constraintdef(oid) LIKE '%''invite_first_round''%' AND pg_get_constraintdef(oid) LIKE '%''partner_tag''%'
   FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass AND conname = 'dogleg_notifications_type_check'),
  'the new one allows every kind, invite_first_round too');
SELECT pg_temp.post(:'ann', 91);
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'ann' AND type = 'invite_first_round'), 1,
  'ann''s first round is told');
SELECT tests.expect_error(
  format($q$INSERT INTO public.notifications (user_id, type, actor_id, message) VALUES (%L, 'nonsense', %L, 'x')$q$,
         :'ivy', :'bob'), '23514');

-- Pasting social_growth.sql again keeps the new kind allowed
\ir ../social_growth.sql
SELECT tests.assert_true(
  (SELECT pg_get_constraintdef(oid) LIKE '%''invite_first_round''%'
   FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass AND conname = 'dogleg_notifications_type_check'),
  'after social_growth.sql again, the check still allows invite_first_round');
SELECT pg_temp.post(:'bob', 92);
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'bob' AND type = 'invite_first_round'), 1,
  '...and bob''s first round is told');
SELECT oid AS type_check_oid FROM pg_constraint
WHERE conrelid = 'public.notifications'::regclass AND conname = 'dogleg_notifications_type_check' \gset
\ir ../first_round_notes.sql
SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report WHERE item = 'notification types'),
  'ok (already allows it)', 'pasting first_round_notes.sql again then leaves the list alone');
SELECT tests.assert_eq(
  (SELECT oid FROM pg_constraint WHERE conrelid = 'public.notifications'::regclass AND conname = 'dogleg_notifications_type_check'),
  :'type_check_oid'::oid, '...without dropping and adding it again (no lock on notifications)');


-- ----------------------------------------------------------------------------
-- 3. claim_links.sql pasted again with an invite_first_round switch saved
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'ivy');
SET ROLE authenticated;
SELECT public.set_notification_pref('invite_first_round', false);
RESET ROLE;
SELECT tests.logout();

\ir ../claim_links.sql

SELECT tests.assert_eq((SELECT result FROM dogleg_claim_report ORDER BY n DESC LIMIT 1), 'ok',
  'claim_links.sql pasted again with an invite_first_round switch saved: "claims | ok"');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notification_prefs WHERE user_id = :'ivy' AND type = 'invite_first_round' AND off), 1,
  '...and the switch is kept');


-- ----------------------------------------------------------------------------
-- 4. Stops, changing nothing, without the latest claim_links.sql
-- ----------------------------------------------------------------------------
-- Markers a run would undo: no take-back trigger, no switch row, a
-- different note function
DROP TRIGGER trg_dogleg_invite_note_take_back ON public.notifications;
DELETE FROM public.app_settings WHERE key = 'first_round_notes';
CREATE OR REPLACE FUNCTION public.dogleg_invite_first_round_note() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN /* marker */ RETURN NULL; END $$;
SELECT pg_temp.state() AS state_before \gset

-- a) an older set_notification_pref (without the new kind)
DO $$
BEGIN
  EXECUTE replace(pg_get_functiondef('public.set_notification_pref(text, boolean)'::regprocedure),
                  ' ''invite_first_round'',', '');
END $$;
SELECT tests.assert_false(pg_get_functiondef('public.set_notification_pref(text, boolean)'::regprocedure)
                          LIKE '%invite_first_round%', '(set_notification_pref without the new kind)');
\set ON_ERROR_STOP 0
\ir ../first_round_notes.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'set_notification_pref doesn''t know the kind: first_round_notes.sql changed nothing');
\ir ../claim_links.sql
SELECT tests.assert_true(pg_get_functiondef('public.set_notification_pref(text, boolean)'::regprocedure)
                         LIKE '%''invite_first_round''%', '(claim_links.sql put the latest one back)');

-- b) an older notification_prefs CHECK (without the new kind)
DELETE FROM public.notification_prefs WHERE type = 'invite_first_round';
ALTER TABLE public.notification_prefs DROP CONSTRAINT notification_prefs_type_check,
  ADD CONSTRAINT notification_prefs_type_check CHECK (
    type IN ('reaction', 'comment', 'follow', 'invite_joined', 'welcome', 'friend_round', 'milestone',
             'mention', 'reply', 'partner_tag', 'leaderboard', 'all'));
\set ON_ERROR_STOP 0
\ir ../first_round_notes.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'the switches table''s list doesn''t know the kind: first_round_notes.sql changed nothing');
\ir ../claim_links.sql

-- c) claim_links.sql never pasted (no switches table)
ALTER TABLE public.notification_prefs RENAME TO notification_prefs_old;
\set ON_ERROR_STOP 0
\ir ../first_round_notes.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'no switches table at all: first_round_notes.sql changed nothing');
ALTER TABLE public.notification_prefs_old RENAME TO notification_prefs;

-- d) no round trigger from social_growth.sql
DROP TRIGGER trg_dogleg_round_social ON public.rounds;
\set ON_ERROR_STOP 0
\ir ../first_round_notes.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_before'::jsonb,
  'social_growth.sql''s round trigger missing: first_round_notes.sql changed nothing');
CREATE TRIGGER trg_dogleg_round_social AFTER INSERT ON public.rounds
  FOR EACH ROW EXECUTE FUNCTION public.dogleg_round_social();

-- With everything in place, it runs and puts it all back
\ir ../first_round_notes.sql
SELECT tests.assert_eq(
  pg_temp.state() - 'type_check',
  jsonb_build_object('switch', '{"enabled": true}'::jsonb,
                     'triggers', '["trg_dogleg_invite_note_take_back", "trg_dogleg_round_social_invite"]'::jsonb,
                     'policy', 1, 'ledger', true, 'note_fn', false),
  'with the latest claim_links.sql in, it runs: switch, triggers, policy, record and the note function are all there');


-- ----------------------------------------------------------------------------
-- 5. A busy rounds table: stops, changing nothing (needs dblink)
-- ----------------------------------------------------------------------------
SELECT set_config('loop2.connstr',
  format('host=localhost port=%s dbname=%s user=%s', current_setting('port'), current_database(), current_user), false);
DO $probe$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS dblink;
    PERFORM dblink_connect('probe', current_setting('loop2.connstr'));
    PERFORM dblink_disconnect('probe');
    PERFORM set_config('loop2.dblink', 'on', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'test_loop2_50: dblink can''t be used here (%), so the busy-table case was NOT tested', SQLERRM;
    PERFORM set_config('loop2.dblink', 'off', false);
  END;
END $probe$;
SELECT current_setting('loop2.dblink') AS have_dblink \gset

\if :have_dblink
DROP TRIGGER trg_dogleg_round_social_invite ON public.rounds;
SELECT pg_temp.state() AS state_busy \gset
-- another session is posting a round (it holds the lock an insert takes)
SELECT dblink_connect('busy', current_setting('loop2.connstr'));
SELECT dblink_exec('busy', 'BEGIN');
SELECT dblink_exec('busy', 'LOCK TABLE public.rounds IN ROW EXCLUSIVE MODE');
\set ON_ERROR_STOP 0
\ir ../first_round_notes.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(pg_temp.state(), :'state_busy'::jsonb,
  'the rounds table busy for 3 seconds: the file stops and changes nothing');
SELECT dblink_exec('busy', 'ROLLBACK');
SELECT dblink_disconnect('busy');
\ir ../first_round_notes.sql
SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report WHERE item = 'first round trigger'), 'on (added)',
  'run again once it isn''t busy: the trigger is added');

-- ----------------------------------------------------------------------------
-- 6. Lock order: a round being posted while the file runs (first paste,
--    with an old CHECK on notifications.type to widen). The poster holds
--    rounds, then writes a notification a second later. The file takes
--    rounds first, so it waits for the poster instead of deadlocking with it.
-- ----------------------------------------------------------------------------
DROP TRIGGER trg_dogleg_round_social_invite ON public.rounds;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('reaction', 'comment', 'follow')) NOT VALID;
SELECT dblink_connect('poster', current_setting('loop2.connstr'));
SELECT dblink_send_query('poster', format($q$
  DO $poster$
  BEGIN
    LOCK TABLE public.rounds IN ROW EXCLUSIVE MODE;
    PERFORM pg_sleep(1);
    INSERT INTO public.notifications (user_id, type, actor_id, message) VALUES (%L, 'follow', %L, 'lock order');
  END $poster$ $q$, :'ivy', :'bob'));
-- (let the poster take its lock first)
SELECT pg_sleep(0.3);
\ir ../first_round_notes.sql
SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report ORDER BY n DESC LIMIT 1), 'ok',
  'a round posted meanwhile: the file waits for it and runs');
SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report WHERE item = 'first round trigger'), 'on (added)',
  '...adding the trigger');
SELECT tests.assert_eq((SELECT status FROM dblink_get_result('poster') AS t(status text)), 'DO',
  '...and the poster''s notification went through');
SELECT count(*) AS poster_done FROM dblink_get_result('poster') AS t(status text) \gset
SELECT dblink_disconnect('poster');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'bob' AND message = 'lock order'), 1,
  '(the poster''s notification is there)');

-- ----------------------------------------------------------------------------
-- 7. Pasted again while an invited golfer's round is being posted: the
--    poster holds the record table in the mode its insert takes. A re-run
--    needs no lock on that table (the index and row level security are
--    only touched when missing), so it neither waits nor stops. With a
--    2-second lock_timeout here, a re-run that tried to lock the table
--    would stop with an error instead.
-- ----------------------------------------------------------------------------
SELECT dblink_connect('ledger', current_setting('loop2.connstr'));
SELECT dblink_exec('ledger', 'BEGIN');
SELECT dblink_exec('ledger', 'LOCK TABLE public.invite_first_round_notes IN ROW EXCLUSIVE MODE');
SET lock_timeout = '2s';
\ir ../first_round_notes.sql
RESET lock_timeout;
SELECT tests.assert_eq((SELECT result FROM dogleg_first_round_report ORDER BY n DESC LIMIT 1), 'ok',
  'pasted again while an invited golfer''s round holds the record table: runs without waiting');
SELECT tests.assert_eq(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.invite_first_round_notes'::regclass)
  AND to_regclass('public.invite_first_round_notes_sent_idx') IS NOT NULL, true,
  '...and row level security and the index are still there');
SELECT dblink_exec('ledger', 'ROLLBACK');
SELECT dblink_disconnect('ledger');
\endif
