-- ============================================================================
-- test_loop2_35_simultaneous.sql — first rounds posted at the same moment
-- (first_round_notes.sql part 4)
-- ============================================================================
-- Two real database sessions (through the dblink extension) post rounds at
-- the same moment:
-- * Two golfers one inviter brought in, when he has room for one more note
--   today: the second waits for the first (one inviter at a time), so
--   exactly one more note goes and the other is recorded "capped".
-- * One golfer posting two rounds at once (two tabs): one record, one note.
-- If dblink can't be used here, the test says so with a WARNING and skips
-- these cases; test_loop2_30_caps_prefs.sql still checks the cap one round
-- after the other.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = now() - interval '1 hour' WHERE id = v;
  UPDATE public.profiles SET created_at = now() - interval '1 hour' WHERE id = v;
  RETURN v;
END $$;

SELECT pg_temp.golfer('cap@same.test') AS cap \gset
SELECT pg_temp.golfer('ann@same.test') AS ann \gset
SELECT pg_temp.golfer('bea@same.test') AS bea \gset
SELECT pg_temp.golfer('cal@same.test') AS cal \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES
  (:'ann', :'cap', 'share'), (:'bea', :'cap', 'share'), (:'cal', :'cap', 'share');
-- cap was already told about 4 first rounds today
DO $$
DECLARE v uuid;
BEGIN
  FOR i IN 1..4 LOOP
    v := pg_temp.golfer('old' || i || '@same.test');
    INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (v, tests.user_id('cap@same.test'), 'share');
    INSERT INTO public.invite_first_round_notes (invitee_id, inviter_id, round_id, outcome)
    VALUES (v, tests.user_id('cap@same.test'), gen_random_uuid(), 'sent');
  END LOOP;
END $$;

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
    RAISE WARNING 'test_loop2_35: dblink can''t be used here (%), so first rounds posted at the same moment were NOT tested', SQLERRM;
    PERFORM set_config('loop2.dblink', 'off', false);
  END;
END $probe$;

-- Two sessions, each signed in as a golfer, each posting a round from the
-- app. The first posts and keeps its transaction open; the second posts
-- and must be seen WAITING; then the first commits and the second
-- finishes. Returns both new round ids.
CREATE FUNCTION pg_temp.race(p_user1 uuid, p_user2 uuid) RETURNS uuid[]
LANGUAGE plpgsql AS $$
DECLARE
  r1 uuid;
  r2 uuid;
  pid2 int;
  tries int := 0;
  q text := $q$SELECT (tests.api_insert('public.rounds', jsonb_build_object('user_id', %L::uuid, 'total_score', %s,
    'holes_declared', 18, 'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00',
    'club_name', 'Rancho Park Golf Course')) ->> 'id')::uuid$q$;
BEGIN
  PERFORM dblink_connect('s1', current_setting('loop2.connstr'));
  PERFORM dblink_connect('s2', current_setting('loop2.connstr'));
  SELECT x.pid INTO pid2 FROM dblink('s2', 'SELECT pg_backend_pid()') AS x(pid int);
  PERFORM dblink_exec('s1', 'BEGIN');
  PERFORM dblink_exec('s2', 'BEGIN');
  PERFORM dblink_exec('s1', format('SET LOCAL request.jwt.claims = %L',
                                   jsonb_build_object('sub', p_user1, 'role', 'authenticated')::text));
  PERFORM dblink_exec('s2', format('SET LOCAL request.jwt.claims = %L',
                                   jsonb_build_object('sub', p_user2, 'role', 'authenticated')::text));
  PERFORM dblink_exec('s1', 'SET LOCAL ROLE authenticated');
  PERFORM dblink_exec('s2', 'SET LOCAL ROLE authenticated');

  SELECT x.id INTO r1 FROM dblink('s1', format(q, p_user1, 90)) AS x(id uuid);
  PERFORM dblink_send_query('s2', format(q, p_user2, 91));
  LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_locks WHERE pid = pid2 AND NOT granted);
    tries := tries + 1;
    IF tries > 200 THEN
      RAISE EXCEPTION 'ASSERTION FAILED: the second round did not wait for the first (it answered %)',
        (SELECT x.id FROM dblink_get_result('s2') AS x(id uuid));
    END IF;
    PERFORM pg_sleep(0.02);
  END LOOP;

  PERFORM dblink_exec('s1', 'COMMIT');
  SELECT x.id INTO r2 FROM dblink_get_result('s2') AS x(id uuid);
  PERFORM x.id FROM dblink_get_result('s2') AS x(id uuid);   -- (the end of its results)
  PERFORM dblink_exec('s2', 'COMMIT');
  PERFORM dblink_disconnect('s1');
  PERFORM dblink_disconnect('s2');
  RETURN ARRAY[r1, r2];
END $$;

SELECT current_setting('loop2.dblink') AS have_dblink \gset
\if :have_dblink


-- ----------------------------------------------------------------------------
-- 1. Two invitees, room for one more: one note, one capped
-- ----------------------------------------------------------------------------
SELECT pg_temp.race(:'ann', :'bea') AS race1 \gset
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE id = ANY (:'race1'::uuid[])), 2, 'both rounds posted');
SELECT tests.assert_eq(
  ARRAY[(SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'ann'),
        (SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = :'bea')],
  ARRAY['sent', 'capped'], 'ann, first: told; bea, at the same moment: capped (she waited for ann)');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.invite_first_round_notes
   WHERE inviter_id = :'cap' AND outcome = 'sent' AND created_at > now() - interval '24 hours'), 5,
  'never more than 5 in a day');
SELECT tests.assert_eq(
  (SELECT array_agg(actor_id) FROM public.notifications WHERE user_id = :'cap' AND type = 'invite_first_round'),
  ARRAY[:'ann'::uuid], 'cap has one new note, about ann');


-- ----------------------------------------------------------------------------
-- 2. One golfer, two rounds at once: one record, one note
-- ----------------------------------------------------------------------------
UPDATE public.invite_first_round_notes SET created_at = created_at - interval '25 hours' WHERE inviter_id = :'cap';
SELECT pg_temp.race(:'cal', :'cal') AS race2 \gset
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE user_id = :'cal'), 2, 'both of cal''s rounds posted');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('outcome', outcome, 'round', round_id) FROM public.invite_first_round_notes WHERE invitee_id = :'cal'),
  jsonb_build_object('outcome', 'sent', 'round', (:'race2'::uuid[])[1]), 'one record: sent, for the first of the two');
SELECT tests.assert_eq(
  (SELECT array_agg(round_id) FROM public.notifications WHERE user_id = :'cap' AND actor_id = :'cal' AND type = 'invite_first_round'),
  ARRAY[(:'race2'::uuid[])[1]], 'one note, about the first round');

\endif
