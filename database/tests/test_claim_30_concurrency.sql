-- ============================================================================
-- test_claim_30_concurrency.sql — claims made at the same moment
-- (claim_links.sql part 7: the row lock and the one-claim-at-a-time lock)
-- ============================================================================
-- Two real database sessions (through the dblink extension) claim at the
-- same moment. The first keeps its transaction open, so the second has to
-- wait for it, and this test checks that it really did wait before the
-- first one finishes:
--   * two golfers, one name: exactly one winner; the other is told
--     already_claimed (by the winner's username) and gets no follow and no
--     referral;
--   * one golfer, two tabs, the same name: both say claimed, the second
--     with already = true; one referral;
--   * one golfer, two tabs, two names on the same round: the second is
--     told on_round.
-- If dblink can't be used here, the test says so with a WARNING and only
-- the one-after-the-other checks of test_claim_20_claim.sql remain.
-- ============================================================================

SELECT tests.create_user('mike@race.test')  AS mike  \gset
SELECT tests.create_user('ann@race.test')   AS ann   \gset
SELECT tests.create_user('bea@race.test')   AS bea   \gset
SELECT tests.create_user('cal@race.test')   AS cal   \gset
SELECT tests.create_user('dee@race.test')   AS dee   \gset
SELECT tests.create_course('rancho') AS course \gset

SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'mike', 'course_id', :'course',
  'total_score', 84, 'holes_declared', 18,
  'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00')) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', NULL, ARRAY['One', 'Two', 'Three', 'Four']);
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS group_token \gset
RESET ROLE;
SELECT tests.logout();

SELECT id AS one_row,   claim_token AS one_token   FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'One'   \gset
SELECT id AS two_row,   claim_token AS two_token   FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Two'   \gset
SELECT id AS three_row, claim_token AS three_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Three' \gset
SELECT id AS four_row,  claim_token AS four_token  FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Four'  \gset

-- Can this server open a second session to this test database?
SELECT set_config('claimtest.connstr',
  format('host=localhost port=%s dbname=%s user=%s', current_setting('port'), current_database(), current_user), false);
DO $probe$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS dblink;
    PERFORM dblink_connect('probe', current_setting('claimtest.connstr'));
    PERFORM dblink_disconnect('probe');
    PERFORM set_config('claimtest.ok', 'yes', false);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'test_claim_30: dblink can''t be used here (%), so the simultaneous claims were NOT tested; test_claim_20_claim.sql still checks them one after the other', SQLERRM;
    PERFORM set_config('claimtest.ok', 'no', false);
  END;
END $probe$;

-- Two sessions, each signed in as a golfer with a transaction open. The
-- first claims and holds its transaction open; the second's claim is sent
-- and must be seen WAITING for a lock; then the first commits and the
-- second finishes. Returns both answers (as text).
CREATE FUNCTION pg_temp.race(p_user1 uuid, p_token1 text, p_row1 uuid,
                             p_user2 uuid, p_token2 text, p_row2 uuid) RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE
  r1 text;
  r2 text;
  pid2 int;
  tries int := 0;
BEGIN
  PERFORM dblink_connect('s1', current_setting('claimtest.connstr'));
  PERFORM dblink_connect('s2', current_setting('claimtest.connstr'));
  SELECT x.pid INTO pid2 FROM dblink('s2', 'SELECT pg_backend_pid()') AS x(pid int);
  PERFORM dblink_exec('s1', 'BEGIN');
  PERFORM dblink_exec('s2', 'BEGIN');
  PERFORM dblink_exec('s1', format('SET LOCAL request.jwt.claims = %L',
                                   jsonb_build_object('sub', p_user1, 'role', 'authenticated')::text));
  PERFORM dblink_exec('s2', format('SET LOCAL request.jwt.claims = %L',
                                   jsonb_build_object('sub', p_user2, 'role', 'authenticated')::text));
  PERFORM dblink_exec('s1', 'SET LOCAL ROLE authenticated');
  PERFORM dblink_exec('s2', 'SET LOCAL ROLE authenticated');

  -- 1st claims and keeps its transaction (and its locks) open
  SELECT x.res INTO r1
  FROM dblink('s1', format('SELECT public.claim_partner_spot(%L, %L)::text', p_token1, p_row1)) AS x(res text);

  -- 2nd claims at the same time...
  PERFORM dblink_send_query('s2', format('SELECT public.claim_partner_spot(%L, %L)::text', p_token2, p_row2));
  -- ...and must be waiting for the 1st (pg_locks is read fresh each time)
  LOOP
    EXIT WHEN EXISTS (SELECT 1 FROM pg_locks WHERE pid = pid2 AND NOT granted);
    tries := tries + 1;
    IF tries > 200 THEN
      RAISE EXCEPTION 'ASSERTION FAILED: the second claim did not wait for the first (it answered %)',
        (SELECT x.res FROM dblink_get_result('s2') AS x(res text));
    END IF;
    PERFORM pg_sleep(0.02);
  END LOOP;

  PERFORM dblink_exec('s1', 'COMMIT');
  SELECT x.res INTO r2 FROM dblink_get_result('s2') AS x(res text);
  PERFORM x.res FROM dblink_get_result('s2') AS x(res text);   -- (the end of its results)
  PERFORM dblink_exec('s2', 'COMMIT');
  PERFORM dblink_disconnect('s1');
  PERFORM dblink_disconnect('s2');
  RETURN ARRAY[r1, r2];
END $$;

SELECT current_setting('claimtest.ok') = 'yes' AS have_dblink \gset
\if :have_dblink


-- ----------------------------------------------------------------------------
-- 1. Two golfers, one name: exactly one winner
-- ----------------------------------------------------------------------------
SELECT pg_temp.race(:'ann', :'group_token', :'one_row', :'bea', :'one_token', :'one_row') AS race1 \gset
SELECT tests.assert_eq(((:'race1'::text[])[1])::jsonb ->> 'status', 'claimed', 'ann, first: claimed');
SELECT tests.assert_eq(((:'race1'::text[])[2])::jsonb,
  '{"status": "already_claimed", "claimed_username": "ann"}'::jsonb,
  'bea, at the same moment: already claimed, by ann');
SELECT tests.assert_eq(
  (SELECT partner_id FROM public.round_partners WHERE id = :'one_row'), :'ann'::uuid, 'the name is ann''s');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.round_partners WHERE round_id = :'r' AND partner_id IN (:'ann', :'bea')), 1,
  'one row, one winner');
SELECT tests.assert_eq(
  (SELECT array_agg(invitee_id::text ORDER BY invitee_id) FROM public.referrals WHERE inviter_id = :'mike'),
  ARRAY[:'ann'], 'only the winner is recorded as brought by mike');
SELECT tests.assert_false(
  EXISTS (SELECT 1 FROM public.follows WHERE :'bea' IN (follower_id, following_id)),
  'the loser follows nobody and nobody follows her');


-- ----------------------------------------------------------------------------
-- 2. One golfer, two tabs, the same name: claimed once, the second says already
-- ----------------------------------------------------------------------------
SELECT pg_temp.race(:'cal', :'two_token', :'two_row', :'cal', :'group_token', :'two_row') AS race2 \gset
SELECT tests.assert_eq(
  ARRAY[((:'race2'::text[])[1])::jsonb ->> 'already', ((:'race2'::text[])[2])::jsonb ->> 'already'],
  ARRAY['false', 'true'], 'cal''s two tabs: claimed, then "already" (the second waited for the first)');
SELECT tests.assert_eq(((:'race2'::text[])[2])::jsonb ->> 'status', 'claimed', '...both say claimed');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.referrals WHERE invitee_id = :'cal'), 1, 'one referral');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.follows WHERE follower_id = :'cal' AND following_id = :'mike'), 1, 'one follow');


-- ----------------------------------------------------------------------------
-- 3. One golfer, two tabs, two names on the same round: one name only
-- ----------------------------------------------------------------------------
SELECT pg_temp.race(:'dee', :'three_token', :'three_row', :'dee', :'four_token', :'four_row') AS race3 \gset
SELECT tests.assert_eq(((:'race3'::text[])[1])::jsonb ->> 'status', 'claimed', 'dee claims Three');
SELECT tests.assert_eq(((:'race3'::text[])[2])::jsonb, '{"status": "on_round"}'::jsonb,
  '...and, at the same moment, Four: on_round');
SELECT tests.assert_eq(
  (SELECT partner_name FROM public.round_partners WHERE id = :'four_row'), 'Four', 'Four is still waiting');

SELECT tests.assert_eq((SELECT count(*) FROM public.notifications), 0, 'no claim wrote a notification');
\endif
