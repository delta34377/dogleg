-- ============================================================================
-- test_scoreboard_10_baseline.sql — database/scoreboard/baseline.sql, the
-- founder's read-only "where Dogleg stands today" report
-- ============================================================================
-- The report is run three times, each time with \ir exactly as written
-- (one SELECT, as pasted into the Supabase SQL editor), its rows captured
-- through a temp file into report_lines and checked line by line:
--   1. on the freshly migrated database (no golfers yet): every section is
--      there, in order, with zeros and "none recorded yet";
--   2. with golfers, rounds, reactions, comments, invites, sign-up sources,
--      a Weekly Card, Dogleg picks and auth.users.email_confirmed_at (which
--      the mock lacks; production has it) all present: the counts are right
--      (hidden rounds and comments never count, posting within 7 days of
--      signing up, weeks in US Eastern time, states from the course list
--      with the round's own state for custom courses, top states first);
--   3. after this test's own copy of the database loses every optional
--      table, column and function: those rows say "missing", the rest still
--      works.
-- Each run is read-only (default_transaction_read_only is on, so any write,
-- CREATE or temp table would be an error) and leaves no object behind
-- (pg_class/pg_proc/pg_type/pg_namespace counts unchanged). The report never
-- contains an email, a username or a golfer's id.
-- Optional parts that growth_tracking.sql adds (referrals.channel,
-- signup_attribution) are made here when the migrations didn't, so the test
-- doesn't depend on that file being in apply_order.txt.
-- ============================================================================

-- How a run is captured: psql writes the report's rows (section|label|value)
-- to a temp file named after this test's own database, reads it back into
-- :report and removes it at once.
\set outfile '/tmp/dogleg_scoreboard_' :DBNAME '.txt'

SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date AS this_monday \gset
SELECT (:'this_monday'::date - 21) AS w3, (:'this_monday'::date - 14) AS w2 \gset

SELECT tests.assert_eq((SELECT count(*) FROM auth.users), 0, 'the migrated database starts with no accounts');
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds), 0, 'the migrated database starts with no rounds');


-- ----------------------------------------------------------------------------
-- 1. The freshly migrated database
-- ----------------------------------------------------------------------------
SELECT (SELECT count(*) FROM pg_class) AS cls0, (SELECT count(*) FROM pg_proc) AS proc0,
       (SELECT count(*) FROM pg_type) AS typ0, (SELECT count(*) FROM pg_namespace) AS ns0 \gset
\pset format unaligned
\pset tuples_only on
\pset fieldsep '|'
SET default_transaction_read_only = on;
\o :outfile
\ir ../scoreboard/baseline.sql
\o
SET default_transaction_read_only = off;
\set report `cat :'outfile'`
\set rm_outfile `rm -f :'outfile'`
SELECT tests.assert_eq(
  ARRAY[(SELECT count(*) FROM pg_class), (SELECT count(*) FROM pg_proc),
        (SELECT count(*) FROM pg_type), (SELECT count(*) FROM pg_namespace)],
  ARRAY[:cls0, :proc0, :typ0, :ns0]::bigint[], 'run 1 leaves no object behind');

DROP TABLE IF EXISTS pg_temp.report_lines;
CREATE TEMP TABLE report_lines AS
SELECT t.n, t.line, split_part(t.line, '|', 1) AS section, split_part(t.line, '|', 2) AS label,
       split_part(t.line, '|', 3) AS value
FROM regexp_split_to_table(:'report', E'\n') WITH ORDINALITY AS t(line, n)
WHERE t.line <> '';

SELECT tests.assert_true((SELECT count(*) FROM report_lines) > 40, 'run 1 returns rows');
SELECT tests.assert_true((SELECT bool_and(array_length(string_to_array(line, '|'), 1) = 3) FROM report_lines),
                         'every row is section | label | value');
SELECT tests.assert_eq((SELECT line FROM report_lines ORDER BY n LIMIT 1) LIKE 'Report|Run at (US Eastern time)|____-__-__ __:__',
                       true, 'the first row says when it ran');
SELECT tests.assert_eq((SELECT line FROM report_lines ORDER BY n DESC LIMIT 1),
                       'End|End of report|if you can see this row, nothing was cut off', 'the last row is the end marker');

-- The sections come in this order, each in one block
SELECT tests.assert_eq(
  (SELECT array_agg(section ORDER BY first_n) FROM (SELECT section, min(n) AS first_n FROM report_lines GROUP BY section) s),
  ARRAY['Report', 'Accounts', 'Setup', 'Active golfers (posted, reacted or commented)',
        'Where golfers played (last 60 days)', 'New accounts by week', 'Joined from an invite, by week',
        'How new golfers found Dogleg, by week', 'End'],
  'run 1: the sections, in order');
SELECT tests.assert_eq(
  (SELECT count(*) FROM (SELECT section, max(n) - min(n) + 1 AS span, count(*) AS rows
                         FROM report_lines GROUP BY section) s WHERE span <> rows),
  0::bigint, 'run 1: each section is one block of rows');

SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Accounts|Total accounts|0',
    'Accounts|Email confirmed|missing',
    'Accounts|Email not confirmed yet|missing',
    'Accounts|With a username|0',
    'Accounts|No username yet|0',
    'Accounts|Have posted a round (ever)|0',
    'Accounts|Rounds posted (all time)|0',
    'Setup|Security fixes (security_hardening.sql)|installed',
    'Setup|Invites table (referrals, social_growth.sql)|installed, 0 invites recorded',
    'Setup|Invite links (accept_invite, social_growth.sql)|installed',
    'Setup|Year Recap (get_year_recap, social_growth.sql)|installed',
    'Setup|Weekly Card (weekly_cards, weekly_card.sql)|installed, no cards stored yet',
    'Setup|Weekly Card state (weekly_card_state, weekly_card.sql)|installed, opened by 0 golfers',
    'Setup|Weekly Card switch|on',
    'Setup|Dogleg picks (Admin > Growth)|none set',
    'Active golfers (posted, reacted or commented)|This week so far (from ' || :'this_monday' || ')|0 golfers: 0 posted a round, 0 reacted, 0 commented',
    'Active golfers (posted, reacted or commented)|Week of ' || :'w2' || '|0 golfers: 0 posted a round, 0 reacted, 0 commented',
    'Where golfers played (last 60 days)|Any state|no rounds posted in the last 60 days',
    'New accounts by week|Week of 2026-08-31 (from 2026-09-01)|0 sign-ups',
    'New accounts by week|Week of ' || :'this_monday' || ' (so far)|0 sign-ups',
    'Joined from an invite, by week|Since 2026-09-01|none recorded yet'
  ]) e WHERE e NOT IN (SELECT line FROM report_lines)),
  NULL, 'run 1: lines missing from the report');

-- 8 full weeks and this week so far; every week since 1 September
SELECT tests.assert_eq((SELECT count(*) FROM report_lines WHERE section = 'Active golfers (posted, reacted or commented)'),
                       9::bigint, 'run 1: 9 rows of active golfers');
SELECT tests.assert_eq((SELECT count(*) FROM report_lines WHERE section = 'New accounts by week'),
                       ((:'this_monday'::date - date '2026-08-31') / 7 + 1)::bigint, 'run 1: one row per week since 1 September');


-- ----------------------------------------------------------------------------
-- 2. Golfers, rounds and every optional part present
-- ----------------------------------------------------------------------------
-- Production's auth.users has email_confirmed_at; the mock doesn't
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz;
-- growth_tracking.sql's parts, when the migrations didn't make them
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS channel text;
CREATE TABLE IF NOT EXISTS public.signup_attribution (
  user_id     uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  source      text NOT NULL,
  channel     text,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

-- Times, in US Eastern: three golfers sign up on the Tuesday three weeks
-- ago; the week after holds a round 8 days after sign-up, a reaction, a
-- comment, a hidden comment and a custom-course round.
SELECT ((:'w3'::date + 1) + time '10:00') AT TIME ZONE 'America/New_York' AS t_signup,
       ((:'w3'::date + 2) + time '10:00') AT TIME ZONE 'America/New_York' AS t_a_round,
       ((:'w2'::date + 2) + time '10:00') AT TIME ZONE 'America/New_York' AS t_b_round,
       ((:'w2'::date + 3) + time '10:00') AT TIME ZONE 'America/New_York' AS t_social,
       ((:'w2'::date + 4) + time '10:00') AT TIME ZONE 'America/New_York' AS t_old_round,
       now() - interval '1 minute' AS t_d_signup,
       now() - interval '30 seconds' AS t_d_round \gset

SELECT tests.create_user('alpha@scoreboard.test', 'sbalpha')   AS ua \gset
SELECT tests.create_user('bravo@scoreboard.test', 'sbbravo')   AS ub \gset
SELECT tests.create_user('charlie@scoreboard.test', 'sbcharlie') AS uc \gset
SELECT tests.create_user('delta@scoreboard.test', 'sbdelta')   AS ud \gset
SELECT tests.create_user('oldtimer@scoreboard.test', 'sboldtimer') AS uold \gset
SELECT tests.create_user('nameless@scoreboard.test', 'sbnameless') AS unone \gset
UPDATE public.profiles SET username = NULL WHERE id = :'unone';

UPDATE auth.users SET created_at = :'t_signup' WHERE id IN (:'ua', :'ub', :'uc');
UPDATE auth.users SET created_at = :'t_d_signup' WHERE id = :'ud';
UPDATE auth.users SET created_at = '2026-08-15 10:00:00-04' WHERE id = :'uold';
UPDATE auth.users SET created_at = '2026-08-20 10:00:00-04' WHERE id = :'unone';
UPDATE public.profiles p SET created_at = u.created_at FROM auth.users u WHERE u.id = p.id;
UPDATE auth.users SET email_confirmed_at = created_at WHERE id IN (:'ua', :'ub', :'ud');

SELECT tests.create_course('sb-tx') AS course_tx \gset
SELECT tests.create_course('sb-ca') AS course_ca \gset
UPDATE public.clubs SET state = 'CA' WHERE club_id = 'club-sb-ca';

-- Rows are written with triggers off, so the test sets every time itself
SET session_replication_role = replica;

-- alpha: posted 1 day after signing up (the round's own state is ignored:
-- the course list says TX). bravo: 8 days after (too late). charlie: a
-- hidden round (never counts). delta: signed up a minute ago, posted now.
-- oldtimer: a custom course (no course id) with its own state NV.
INSERT INTO public.rounds (id, user_id, course_id, course_name, state, played_at, total_score, created_at, is_deleted)
VALUES (gen_random_uuid(), :'ua',   'sb-tx', 'Test Course sb-tx', 'Texas', :'t_a_round',   90, :'t_a_round',   false),
       (gen_random_uuid(), :'ub',   'sb-ca', 'Test Course sb-ca', NULL,    :'t_b_round',   91, :'t_b_round',   false),
       (gen_random_uuid(), :'uc',   'sb-tx', 'Test Course sb-tx', NULL,    :'t_a_round',   92, :'t_a_round',   true),
       (gen_random_uuid(), :'ud',   'sb-tx', 'Test Course sb-tx', NULL,    :'t_d_round',   93, :'t_d_round',   false),
       (gen_random_uuid(), :'uold', '-1',    'Backyard Links',    'NV',    :'t_old_round', 94, :'t_old_round', false);
SELECT id AS bravo_round FROM public.rounds WHERE user_id = :'ub' \gset

INSERT INTO public.reactions (round_id, user_id, reaction_type, created_at)
VALUES (:'bravo_round', :'uc', 'fire', :'t_social');
INSERT INTO public.comments (round_id, user_id, content, created_at, is_deleted)
VALUES (:'bravo_round', :'ua',    'Great round', :'t_social', false),
       (:'bravo_round', :'unone', 'Hidden one',  :'t_social', true);

-- Two invites (one with a channel), two sign-up sources
INSERT INTO public.referrals (invitee_id, inviter_id, created_at, channel)
VALUES (:'ub', :'ua', (:'t_signup'::timestamptz + interval '1 hour'), 'recap'),
       (:'uc', :'ua', (:'t_signup'::timestamptz + interval '1 hour'), NULL);
INSERT INTO public.signup_attribution (user_id, source, channel, recorded_at)
VALUES (:'ub', 'invite', 'recap', :'t_signup'),
       (:'ud', 'direct', NULL, :'t_d_signup');

-- A stored Weekly Card, a golfer who opened one, the switch turned off,
-- and three Dogleg picks (one of them no longer an account)
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed)
VALUES (:'ua', :'w3', 'America/New_York', 2026, 11, false, '[]', 0, 0, false);
INSERT INTO public.weekly_card_state (user_id) VALUES (:'ua');
UPDATE public.app_settings SET value = value || '{"enabled": false}' WHERE key = 'weekly_card';
INSERT INTO public.app_settings (key, value)
VALUES ('onboarding', jsonb_build_object('featuredUserIds',
          jsonb_build_array(:'ua', :'ub', '00000000-0000-0000-0000-000000000001')))
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

SET session_replication_role = origin;

SELECT (SELECT count(*) FROM pg_class) AS cls0, (SELECT count(*) FROM pg_proc) AS proc0,
       (SELECT count(*) FROM pg_type) AS typ0, (SELECT count(*) FROM pg_namespace) AS ns0 \gset
SET default_transaction_read_only = on;
\o :outfile
\ir ../scoreboard/baseline.sql
\o
SET default_transaction_read_only = off;
\set report `cat :'outfile'`
\set rm_outfile `rm -f :'outfile'`
SELECT tests.assert_eq(
  ARRAY[(SELECT count(*) FROM pg_class), (SELECT count(*) FROM pg_proc),
        (SELECT count(*) FROM pg_type), (SELECT count(*) FROM pg_namespace)],
  ARRAY[:cls0, :proc0, :typ0, :ns0]::bigint[], 'run 2 leaves no object behind');

DROP TABLE IF EXISTS pg_temp.report_lines;
CREATE TEMP TABLE report_lines AS
SELECT t.n, t.line, split_part(t.line, '|', 1) AS section, split_part(t.line, '|', 2) AS label,
       split_part(t.line, '|', 3) AS value
FROM regexp_split_to_table(:'report', E'\n') WITH ORDINALITY AS t(line, n)
WHERE t.line <> '';

-- delta's sign-up and round are a minute old: normally this week, but
-- just after midnight on a Monday they may still be in last week
SELECT date_trunc('week', :'t_d_signup'::timestamptz AT TIME ZONE 'America/New_York')::date AS d_signup_week,
       date_trunc('week', :'t_d_round'::timestamptz AT TIME ZONE 'America/New_York')::date AS d_round_week \gset
SELECT 'Week of ' || :'d_signup_week'
         || CASE WHEN :'d_signup_week'::date = :'this_monday'::date THEN ' (so far)' ELSE '' END AS d_signup_label,
       CASE WHEN :'d_round_week'::date = :'this_monday'::date
            THEN 'This week so far (from ' || :'this_monday' || ')'
            ELSE 'Week of ' || :'d_round_week' END AS d_round_label \gset

SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Accounts|Total accounts|6',
    'Accounts|Email confirmed|3',
    'Accounts|Email not confirmed yet|3',
    'Accounts|With a username|5',
    'Accounts|No username yet|1',
    'Accounts|Have posted a round (ever)|4',
    'Accounts|Rounds posted (all time)|4',
    'Setup|Invites table (referrals, social_growth.sql)|installed, 2 invites recorded',
    'Setup|Invite channels (referrals.channel, growth_tracking.sql)|installed',
    'Setup|Weekly Card (weekly_cards, weekly_card.sql)|installed, 1 card stored for 1 golfer',
    'Setup|Weekly Card state (weekly_card_state, weekly_card.sql)|installed, opened by 1 golfer',
    'Setup|Weekly Card switch|off',
    'Setup|Dogleg picks (Admin > Growth)|3 set (1 banned or no longer on Dogleg)',
    'Setup|Sign-up sources (signup_attribution, growth_tracking.sql)|installed, 2 golfers recorded',
    -- hidden rounds and comments never count; each golfer once a week
    'Active golfers (posted, reacted or commented)|Week of ' || :'w3' || '|1 golfer: 1 posted a round, 0 reacted, 0 commented',
    'Active golfers (posted, reacted or commented)|Week of ' || :'w2' || '|4 golfers: 2 posted a round, 1 reacted, 1 commented',
    'Active golfers (posted, reacted or commented)|' || :'d_round_label' || '|1 golfer: 1 posted a round, 0 reacted, 0 commented',
    'Where golfers played (last 60 days)|1. TX|2 rounds by 2 golfers',
    'Where golfers played (last 60 days)|2. CA|1 round by 1 golfer',
    'Where golfers played (last 60 days)|3. NV|1 round by 1 golfer',
    -- signed up before 1 September: not in the weekly rows
    'New accounts by week|Week of 2026-08-31 (from 2026-09-01)|0 sign-ups',
    'New accounts by week|Week of ' || :'w3' || '|3 sign-ups, 1 posted a round within 7 days (33%)',
    'New accounts by week|Week of ' || :'w2' || '|0 sign-ups',
    'New accounts by week|' || :'d_signup_label' || '|1 sign-up, 1 posted a round within 7 days (100%), still counting (some are under 7 days old)',
    'Joined from an invite, by week|Week of ' || :'w3' || '|2 (recap 1, no channel 1)',
    'Joined from an invite, by week|Week of ' || :'w2' || '|0',
    'How new golfers found Dogleg, by week|Week of ' || :'w3' || '|1 (invite 1)',
    'How new golfers found Dogleg, by week|' || :'d_signup_label' || '|1 (direct 1)'
  ]) e WHERE e NOT IN (SELECT line FROM report_lines)),
  NULL, 'run 2: lines missing from the report');

SELECT tests.assert_eq((SELECT count(*) FROM report_lines WHERE section = 'Where golfers played (last 60 days)'),
                       3::bigint, 'run 2: three states (the hidden round adds none)');
-- The invite weeks start at the first invite and run to this week
SELECT tests.assert_eq((SELECT count(*) FROM report_lines WHERE section = 'Joined from an invite, by week'),
                       4::bigint, 'run 2: invite weeks from the first invite to this week');
SELECT tests.assert_eq((SELECT line FROM report_lines ORDER BY n DESC LIMIT 1),
                       'End|End of report|if you can see this row, nothing was cut off', 'run 2: the end marker is last');

-- Counts only: no email, username or id anywhere
SELECT tests.assert_eq(
  (SELECT string_agg(line, ' / ') FROM report_lines
   WHERE line ILIKE '%scoreboard.test%' OR line ILIKE '%@%' OR line ILIKE '%sbalpha%' OR line ILIKE '%sbbravo%'
      OR line ILIKE '%sbcharlie%' OR line ILIKE '%sbdelta%' OR line ILIKE '%sboldtimer%'
      OR line ILIKE '%Great round%' OR line ILIKE '%Backyard%'
      OR line ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'),
  NULL, 'run 2: the report names nobody');


-- ----------------------------------------------------------------------------
-- 3. Every optional table, column and function gone (this test's own copy)
-- ----------------------------------------------------------------------------
DROP TABLE public.referrals, public.weekly_cards, public.weekly_card_state,
           public.signup_attribution, public.app_settings CASCADE;
DO $$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('accept_invite', 'get_year_recap', 'dogleg_guard_profile_columns') LOOP
    EXECUTE format('DROP FUNCTION %s CASCADE', f);
  END LOOP;
END $$;
ALTER TABLE auth.users DROP COLUMN email_confirmed_at;
ALTER TABLE public.reactions DROP COLUMN created_at CASCADE;

SELECT (SELECT count(*) FROM pg_class) AS cls0, (SELECT count(*) FROM pg_proc) AS proc0,
       (SELECT count(*) FROM pg_type) AS typ0, (SELECT count(*) FROM pg_namespace) AS ns0 \gset
SET default_transaction_read_only = on;
\o :outfile
\ir ../scoreboard/baseline.sql
\o
SET default_transaction_read_only = off;
\set report `cat :'outfile'`
\set rm_outfile `rm -f :'outfile'`
SELECT tests.assert_eq(
  ARRAY[(SELECT count(*) FROM pg_class), (SELECT count(*) FROM pg_proc),
        (SELECT count(*) FROM pg_type), (SELECT count(*) FROM pg_namespace)],
  ARRAY[:cls0, :proc0, :typ0, :ns0]::bigint[], 'run 3 leaves no object behind');

DROP TABLE IF EXISTS pg_temp.report_lines;
CREATE TEMP TABLE report_lines AS
SELECT t.n, t.line, split_part(t.line, '|', 1) AS section, split_part(t.line, '|', 2) AS label,
       split_part(t.line, '|', 3) AS value
FROM regexp_split_to_table(:'report', E'\n') WITH ORDINALITY AS t(line, n)
WHERE t.line <> '';

SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Accounts|Total accounts|6',
    'Accounts|Email confirmed|missing',
    'Accounts|Email not confirmed yet|missing',
    'Accounts|With a username|5',
    'Setup|Security fixes (security_hardening.sql)|missing',
    'Setup|Invites table (referrals, social_growth.sql)|missing',
    'Setup|Invite channels (referrals.channel, growth_tracking.sql)|missing',
    'Setup|Invite links (accept_invite, social_growth.sql)|missing',
    'Setup|Year Recap (get_year_recap, social_growth.sql)|missing',
    'Setup|Weekly Card (weekly_cards, weekly_card.sql)|missing',
    'Setup|Weekly Card state (weekly_card_state, weekly_card.sql)|missing',
    'Setup|Weekly Card switch|missing',
    'Setup|Dogleg picks (Admin > Growth)|missing',
    'Setup|Sign-up sources (signup_attribution, growth_tracking.sql)|missing',
    'Active golfers (posted, reacted or commented)|Week of ' || :'w2' || '|3 golfers: 2 posted a round, reactions missing, 1 commented',
    'Where golfers played (last 60 days)|1. TX|2 rounds by 2 golfers',
    'New accounts by week|Week of ' || :'w3' || '|3 sign-ups, 1 posted a round within 7 days (33%)',
    'Joined from an invite, by week|Invites table (referrals)|missing',
    'How new golfers found Dogleg, by week|Sign-up sources (signup_attribution)|missing',
    'End|End of report|if you can see this row, nothing was cut off'
  ]) e WHERE e NOT IN (SELECT line FROM report_lines)),
  NULL, 'run 3: lines missing from the report');
SELECT tests.assert_eq((SELECT count(*) FROM report_lines WHERE section = 'Joined from an invite, by week'),
                       1::bigint, 'run 3: one "missing" row for invites');
