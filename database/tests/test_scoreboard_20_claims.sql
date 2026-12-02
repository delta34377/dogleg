-- ============================================================================
-- test_scoreboard_20_claims.sql — database/scoreboard/claims.sql, the weekly
-- counts-only "Claim your round" scoreboard (docs/growth_plan.md section 4)
-- ============================================================================
-- The report is run twice, each time with \ir exactly as written (one
-- SELECT, as pasted into the Supabase SQL editor), its rows captured through
-- a temp file into report_lines and checked line by line:
--   1. on the freshly migrated database: every row is there, in order, with
--      zeros and "no claim links yet", ending with the end marker;
--   2. after a real claim flow (a round with three typed names: one claimed
--      and posted, one claimed from the sign-up details, one removed with
--      "Remove my name"; a group link opened; a reaction on the claimer's
--      first round; a switched-off notification): the funnel, after-claim,
--      growth, guardrail and total rows count the right things, in both
--      windows (since launch, last 7 days).
-- Each run is read-only (default_transaction_read_only is on, so any write,
-- CREATE or temp table would be an error) and leaves no object behind. The
-- report never contains a username, a typed name, an email, a claim link or
-- an id.
-- ============================================================================

\set outfile '/tmp/dogleg_scoreboard_claims_' :DBNAME '.txt'

-- Production's auth.users has these (Supabase Auth); the mock doesn't
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz,
                       ADD COLUMN IF NOT EXISTS phone_confirmed_at timestamptz;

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
\ir ../scoreboard/claims.sql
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

SELECT tests.assert_true((SELECT bool_and(array_length(string_to_array(line, '|'), 1) = 4) FROM report_lines),
                         'every row is section | metric | value | target');
SELECT tests.assert_eq((SELECT line FROM report_lines ORDER BY n DESC LIMIT 1),
                       'End|End of report|if you can see this row, nothing was cut off|', 'the last row is the end marker');
SELECT tests.assert_eq(
  (SELECT array_agg(section ORDER BY first_n) FROM (SELECT section, min(n) AS first_n FROM report_lines GROUP BY section) s),
  ARRAY['Switches', 'North star', 'Funnel (since launch)', 'Funnel (last 7 days)', 'After the claim', 'Growth',
        'Guardrails', 'Totals (all time)', 'End'],
  'run 1: the sections, in order');
SELECT tests.assert_eq(
  (SELECT count(*) FROM (SELECT section, max(n) - min(n) + 1 AS span, count(*) AS rows
                         FROM report_lines GROUP BY section) s WHERE span <> rows),
  0::bigint, 'run 1: each section is one block of rows');
SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Switches|Claims (kill switch)|on',
    'Switches|Founder choices|mutual follow: true; count on Weekly Card hole 6: false; name shown: username',
    'Switches|Claim links live since (first link made)|no claim links yet',
    'North star|Active groups (3+ golfers linked by tags, all posted in the last 14 days)|0 groups, 0 golfers',
    'Funnel (since launch)|Tag rate: eligible rounds with a typed name|no claim links yet',
    'Funnel (since launch)|Open rate: named rows whose link a person opened|0 of 0',
    'Funnel (last 7 days)|Tag rate: eligible rounds with a typed name|0 of 0',
    'After the claim|Comes back so far (any claimed round posted)|0 of 0',
    'Growth|K_claim: claim sign-ups in the last 30 days per golfer who posted in the last 30 days|0 / 0 = -',
    'Guardrails|Claims undone (new accounts): claim sign-ups no longer on any of that golfer''s rounds|0 of 0',
    'Totals (all time)|Group links / name links made|0 / 0',
    'Totals (all time)|Claims (still on the round) / in the last 7 days / claimers|0 / 0 / 0'
  ]) e WHERE e NOT IN (SELECT section || '|' || label || '|' || value FROM report_lines)),
  NULL, 'run 1: lines missing from the report');


-- ----------------------------------------------------------------------------
-- 2. A real claim flow
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

SELECT pg_temp.golfer('mike@sbclaims.test', now() - interval '200 days') AS mike \gset
SELECT pg_temp.golfer('jake@sbclaims.test', now() - interval '4 days')   AS jake \gset
SELECT pg_temp.golfer('sam@sbclaims.test',  now() - interval '1 hour')   AS sam  \gset
-- jake confirmed his email; ghost signed up 2 days ago and never confirmed
UPDATE auth.users SET email_confirmed_at = now() - interval '4 days' WHERE id = :'jake';
INSERT INTO auth.users (email, created_at) VALUES ('ghost@sbclaims.test', now() - interval '2 days');
SELECT tests.create_course('sbclaims') AS course \gset
SELECT to_char(current_date - 1, 'YYYY-MM-DD') || 'T00:00:00' AS yesterday \gset

-- Mike posts yesterday's round and types three friends
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'mike', 'course_id', :'course', 'tee_id', :'course' || '-white', 'holes_declared', 18,
  'played_at', :'yesterday', 'total_score', 84)) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', NULL, ARRAY['Jake', 'Dave', 'Sam']);
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS group_token \gset
RESET ROLE;
SELECT id AS jake_row, claim_token AS jake_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Jake' \gset
SELECT id AS dave_row, claim_token AS dave_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Dave' \gset
SELECT id AS sam_row,  claim_token AS sam_token  FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Sam' \gset

-- Someone opens the group link; Dave takes his name off
SELECT tests.login_anon();
SET ROLE anon;
SELECT public.get_public_claim(:'group_token', true);
SELECT public.remove_partner_name(:'dave_token', :'dave_row');
RESET ROLE;
SELECT tests.logout();

-- Jake claims and posts his round from Mike's; Sam claims and hasn't posted
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'group_token', :'jake_row');
SELECT tests.api_insert('public.rounds', jsonb_build_object(
  'user_id', :'jake', 'course_id', :'course', 'tee_id', :'course' || '-white', 'holes_declared', 18,
  'played_at', :'yesterday', 'total_score', 91)) ->> 'id' AS jr \gset
SELECT public.link_partner_round(:'r', :'jr');
SELECT public.set_notification_pref('comment', false);
RESET ROLE;
SELECT tests.login_as(:'sam');
SET ROLE authenticated;
SELECT public.claim_partner_spot(:'sam_token', :'sam_row');
RESET ROLE;
-- Mike switches off "Playing partners" after Jake's message reached him
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT public.set_notification_pref('partner_tag', false);
RESET ROLE;
SELECT tests.logout();

-- Move Jake's part back in time: claimed 3 days ago, his round (played 3
-- days ago) posted 2 days ago, and Mike reacted to it an hour later. His
-- round is then in "last 7 days" but before the day the first link was made.
UPDATE public.round_partners SET claimed_at = now() - interval '3 days' WHERE id = :'jake_row';
UPDATE public.rounds SET created_at = now() - interval '2 days', played_at = played_at - interval '2 days' WHERE id = :'jr';
INSERT INTO public.reactions (round_id, user_id, reaction_type, created_at)
VALUES (:'jr', :'mike', 'fire', now() - interval '47 hours');

SELECT (SELECT count(*) FROM pg_class) AS cls0, (SELECT count(*) FROM pg_proc) AS proc0,
       (SELECT count(*) FROM pg_type) AS typ0, (SELECT count(*) FROM pg_namespace) AS ns0 \gset
SET default_transaction_read_only = on;
\o :outfile
\ir ../scoreboard/claims.sql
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

SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Switches|Claim links live since (first link made)|' || to_char(current_date, 'YYYY-MM-DD'),
    -- Mike and Jake both posted in the last 14 days and are tagged together
    'North star|Active groups (3+ golfers linked by tags, all posted in the last 14 days)|0 groups, 0 golfers',
    'North star|Pairs (2 linked golfers, both posted in the last 14 days)|1',
    -- since launch: Mike's round only; last 7 days: Jake's round too
    'Funnel (since launch)|Tag rate: eligible rounds with a typed name|1 of 1 (100%)',
    'Funnel (last 7 days)|Tag rate: eligible rounds with a typed name|1 of 2 (50%)',
    -- Jake (claimed), Sam (claimed), Dave (removed): all opened
    'Funnel (since launch)|Open rate: named rows whose link a person opened|3 of 3 (100%)',
    'Funnel (since launch)|Claim rate: claimed of opened|2 of 3 (67%)',
    'Funnel (since launch)|Claim to post: claims whose claimer posted the round|1 of 2 (50%)',
    'Funnel (since launch)|Guardrail: "Remove my name" of opened names|1 of 3 (33%)',
    'Funnel (last 7 days)|Claim rate: claimed of opened|2 of 3 (67%)',
    'After the claim|Comes back: posted again 24h+ later, within 14 days (claimed round posted 14+ days ago)|0 of 0',
    'After the claim|Comes back so far (any claimed round posted)|0 of 1',
    -- Jake's first round got Mike's reaction within the day; Sam hasn't posted
    'After the claim|First-round answer: new claimers'' first round got a reaction or comment from another golfer within 24h|1 of 1 (100%)',
    -- Jake and Sam joined by claiming (ghost didn't); Mike and Jake posted in 30 days
    'Growth|K_claim: claim sign-ups in the last 30 days per golfer who posted in the last 30 days|2 / 2 = 1.00',
    'Growth|Source mix: sign-ups in the last 30 days from a claim / from any friend link (claim or invite)|2 / 2 of 3 (67% from a friend)',
    'Growth|Unconfirmed: accounts made 1-30 days ago that never confirmed|1 of 2 (50%)',
    'Guardrails|Claims undone (new accounts): claim sign-ups no longer on any of that golfer''s rounds|0 of 2',
    'Guardrails|Golfers who took themselves off a round that has claim links|0',
    'Guardrails|Muted: partner_tag|1 of the 1 golfers who got one in the last 60 days have it off (100%)',
    'Guardrails|Golfers with Mute all on / with any kind switched off|0 / 2',
    -- (Dave's row went with his name, and its link with it)
    'Totals (all time)|Group links / name links made|1 / 2',
    'Totals (all time)|Claims (still on the round) / in the last 7 days / claimers|2 / 2 / 2',
    'Totals (all time)|Claim sign-ups (referrals, channel claim) / in the last 7 days|2 / 2',
    'Totals (all time)|Names taken off with "Remove my name" / in the last 7 days|1 / 1'
  ]) e WHERE e NOT IN (SELECT section || '|' || label || '|' || value FROM report_lines)),
  NULL, 'run 2: lines missing from the report');

-- Two visitors join from Mike's links WITHOUT claiming anything. Pat opened
-- the group link, tapped "See the round" (ch=partner) and signed up from
-- the round page; Quinn's link was edited by hand to say ch=claim. Neither
-- is a claim, so neither may count as one (no false K_claim, and no false
-- "pause claims" alarm from "Claims undone").
SELECT pg_temp.golfer('pat@sbclaims.test', now() - interval '1 hour')   AS pat   \gset
SELECT pg_temp.golfer('quinn@sbclaims.test', now() - interval '1 hour') AS quinn \gset
SELECT tests.login_as(:'pat');
SET ROLE authenticated;
SELECT public.accept_invite('mike', 'partner');
RESET ROLE;
SELECT tests.login_as(:'quinn');
SET ROLE authenticated;
SELECT public.accept_invite('mike', 'claim');
RESET ROLE;
SELECT tests.logout();

-- Jake leaves Mike's round: his claim is undone
SELECT tests.login_as(:'jake');
SET ROLE authenticated;
SELECT public.remove_me_from_round(:'r');
RESET ROLE;
SELECT tests.logout();
SET default_transaction_read_only = on;
\o :outfile
\ir ../scoreboard/claims.sql
\o
SET default_transaction_read_only = off;
\set report `cat :'outfile'`
\set rm_outfile `rm -f :'outfile'`
DROP TABLE IF EXISTS pg_temp.report_lines;
CREATE TEMP TABLE report_lines AS
SELECT t.n, t.line, split_part(t.line, '|', 1) AS section, split_part(t.line, '|', 2) AS label,
       split_part(t.line, '|', 3) AS value
FROM regexp_split_to_table(:'report', E'\n') WITH ORDINALITY AS t(line, n)
WHERE t.line <> '';
SELECT tests.assert_eq(
  (SELECT string_agg(e, ' / ') FROM unnest(ARRAY[
    'Guardrails|Claims undone (new accounts): claim sign-ups no longer on any of that golfer''s rounds|1 of 2',
    'Guardrails|Golfers who took themselves off a round that has claim links|1',
    'Totals (all time)|Claims (still on the round) / in the last 7 days / claimers|1 / 1 / 1',
    -- Pat and Quinn joined from Mike's links but claimed nothing: friend
    -- sign-ups, not claim sign-ups
    'Growth|K_claim: claim sign-ups in the last 30 days per golfer who posted in the last 30 days|2 / 2 = 1.00',
    'Growth|Source mix: sign-ups in the last 30 days from a claim / from any friend link (claim or invite)|2 / 4 of 5 (80% from a friend)',
    'Totals (all time)|Claim sign-ups (referrals, channel claim) / in the last 7 days|2 / 2'
  ]) e WHERE e NOT IN (SELECT section || '|' || label || '|' || value FROM report_lines)),
  NULL, 'run 3: lines missing from the report');
SELECT tests.assert_eq(
  (SELECT array_agg(coalesce(channel, '-') ORDER BY channel NULLS FIRST) FROM public.referrals WHERE invitee_id IN (:'pat', :'quinn')),
  ARRAY['-', 'partner'], '(their referrals: partner, and no channel for the edited link)');

-- Counts only: no username, typed name, email, claim link or id anywhere
SELECT tests.assert_eq(
  (SELECT count(*) FROM report_lines
   WHERE line ~* '(mike|jake|dave|\msam\M|\mpat\M|quinn|@|sbclaims)'
      OR line ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      OR position(:'group_token' IN line) > 0 OR position(:'jake_token' IN line) > 0
      OR position(:'sam_token' IN line) > 0 OR position(:'dave_token' IN line) > 0),
  0::bigint, 'the report shows counts only');
