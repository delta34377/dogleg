-- ============================================================================
-- test_claim_60_signup_card_reruns.sql — the claim saved in the sign-up
-- details, Weekly Card hole 6, the "claim" channel, and re-running the files
-- (claim_links.sql part 7, weekly_card.sql hole 6, growth_tracking.sql)
-- ============================================================================
-- * claim_signup_claim: signed-in golfers with a username only (no
--   username: 22023 and the saved claim is kept). Nothing saved: none,
--   nothing changed. Anything unusable: none. An account older than 30
--   days: expired. A link that can't be claimed (or the caller's own
--   round): unavailable. Otherwise claim_partner_spot's answer. Every
--   answer carries the saved score (a whole number 1-200, else null), and
--   pending_claim is removed from the sign-up details while every other key
--   stays.
-- * Weekly Card hole 6 (Bring a Friend): a "claim" referral gives no par
--   and no hole-in-one by default; with the founder's switch
--   count_on_weekly_card it does; other channels are unchanged.
-- * The "claim" channel is the database's own: referrals store it for a
--   claim, but no link can set it (dogleg_invite_channel leaves it out, so
--   accept_invite and signup_attribution store no channel for it).
-- * Re-running claim_links.sql changes no switch and no link; re-running
--   social_growth.sql, weekly_card.sql, growth_tracking.sql and
--   security_hardening.sql afterwards keeps claims working and the new
--   columns private. claim_links.sql refuses to run (changing nothing)
--   when one of the three files it needs is an older version.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz, p_meta jsonb DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined,
                        raw_user_meta_data = raw_user_meta_data || coalesce(p_meta, '{}'::jsonb)
  WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.meta(p_user uuid) RETURNS jsonb
LANGUAGE sql AS $$ SELECT raw_user_meta_data FROM auth.users WHERE id = p_user $$;

SELECT pg_temp.golfer('mike@signup.test', now() - interval '10 days') AS mike \gset
SELECT tests.create_course('rancho') AS course \gset
SELECT tests.login_as(:'mike');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'mike', 'course_id', :'course',
  'total_score', 84, 'holes_declared', 18,
  'played_at', to_char(current_date, 'YYYY-MM-DD') || 'T00:00:00')) ->> 'id' AS r \gset
SELECT public.set_round_partners(:'r', NULL, ARRAY['Al', 'Bo', 'Cy', 'Di']);
SELECT public.get_my_claim_links(:'r') ->> 'group_token' AS group_token \gset
RESET ROLE;
SELECT tests.logout();
SELECT id AS al_row, claim_token AS al_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Al' \gset
SELECT id AS bo_row, claim_token AS bo_token FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Bo' \gset
SELECT id AS cy_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Cy' \gset


-- ----------------------------------------------------------------------------
-- 1. claim_signup_claim
-- ----------------------------------------------------------------------------
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.claim_signup_claim()', '42501', 'Sign in first');
RESET ROLE;

SELECT pg_temp.golfer('nameless@signup.test', now() - interval '1 hour',
  jsonb_build_object('pending_claim', jsonb_build_object('token', :'al_token', 'row_id', :'al_row', 'score', 91))) AS nameless \gset
UPDATE public.profiles SET username = NULL WHERE id = :'nameless';
SELECT tests.login_as(:'nameless');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.claim_signup_claim()', '22023', 'Pick a username first');
RESET ROLE;
SELECT tests.assert_true(pg_temp.meta(:'nameless') ? 'pending_claim', 'no username yet: the saved claim is kept for later');

-- nothing saved
SELECT pg_temp.golfer('none@signup.test', now() - interval '1 hour', '{"invited_by": "mike"}') AS u_none \gset
SELECT pg_temp.meta(:'u_none') AS none_meta_before \gset
SELECT tests.login_as(:'u_none');
SET ROLE authenticated;
SELECT tests.assert_eq(public.claim_signup_claim(), '{"status": "none", "score": null}'::jsonb, 'nothing saved: none');
RESET ROLE;
SELECT tests.assert_eq(pg_temp.meta(:'u_none'), :'none_meta_before'::jsonb, '...and the sign-up details are untouched');

-- unusable things: none, and removed
CREATE FUNCTION pg_temp.try_meta(p_user uuid, p_pending jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE res jsonb;
BEGIN
  UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || jsonb_build_object('pending_claim', p_pending)
  WHERE id = p_user;
  PERFORM tests.login_as(p_user);
  res := public.claim_signup_claim();   -- (as the owner, with that golfer's sign-in: auth.uid() is them)
  RETURN res;
END $$;
SELECT pg_temp.golfer('junk@signup.test', now() - interval '1 hour', '{"invited_by": "mike"}') AS u_junk \gset
SELECT tests.assert_eq(pg_temp.try_meta(:'u_junk', '"hello"'), '{"status": "none", "score": null}'::jsonb, 'a string: none');
SELECT tests.assert_false(pg_temp.meta(:'u_junk') ? 'pending_claim', '...removed');
SELECT tests.assert_eq(pg_temp.meta(:'u_junk') ->> 'invited_by', 'mike', '...the other keys stay');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_junk', 'null'), '{"status": "none", "score": null}'::jsonb,
  'null (what the app writes to clear it): none');
SELECT tests.assert_false(pg_temp.meta(:'u_junk') ? 'pending_claim', '...removed');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_junk', jsonb_build_object('token', :'al_token', 'row_id', 'x', 'score', 91)),
  '{"status": "none", "score": 91}'::jsonb, 'a row id that isn''t one: none (with the score)');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_junk', jsonb_build_object('token', 'nope', 'row_id', :'al_row')),
  '{"status": "none", "score": null}'::jsonb, 'a link of the wrong shape: none');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_junk', jsonb_build_object('token', 12, 'row_id', :'al_row')),
  '{"status": "none", "score": null}'::jsonb, 'a link that isn''t text: none');
SELECT tests.assert_false(pg_temp.meta(:'u_junk') ? 'pending_claim', '(removed every time)');
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE partner_id = :'u_junk'), 0, '(nothing claimed)');

-- too old
SELECT pg_temp.golfer('old@signup.test', now() - interval '31 days') AS u_old \gset
SELECT tests.assert_eq(pg_temp.try_meta(:'u_old', jsonb_build_object('token', :'al_token', 'row_id', :'al_row', 'score', 91)),
  '{"status": "expired", "score": 91}'::jsonb, 'an account older than 30 days: expired');
SELECT tests.assert_false(pg_temp.meta(:'u_old') ? 'pending_claim', '...removed');
SELECT tests.assert_null((SELECT partner_id FROM public.round_partners WHERE id = :'al_row'), '(Al is still unclaimed)');

-- a link that can't be claimed, or your own round
SELECT pg_temp.golfer('gone@signup.test', now() - interval '1 hour') AS u_gone \gset
SELECT tests.assert_eq(pg_temp.try_meta(:'u_gone', jsonb_build_object('token', 'abcdefghjkmn', 'row_id', :'al_row', 'score', 91)),
  '{"status": "unavailable", "score": 91}'::jsonb, 'an unknown link: unavailable');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_gone', jsonb_build_object('token', :'bo_token', 'row_id', :'al_row')),
  '{"status": "unavailable", "score": null}'::jsonb, 'a name link with another name: unavailable');
SELECT tests.assert_false(pg_temp.meta(:'u_gone') ? 'pending_claim', '...removed');
SELECT tests.assert_eq(pg_temp.try_meta(:'mike', jsonb_build_object('token', :'al_token', 'row_id', :'al_row')),
  '{"status": "unavailable", "score": null}'::jsonb, 'mike''s own round: unavailable (no error)');

-- claimed
SELECT pg_temp.golfer('al@signup.test', now() - interval '1 hour', '{"invited_by": "mike", "invite_channel": "claim"}') AS u_al \gset
SELECT pg_temp.try_meta(:'u_al', jsonb_build_object('token', upper(:'al_token'), 'row_id', upper(:'al_row'), 'score', 91)) AS res_al \gset
SELECT tests.assert_eq(:'res_al'::jsonb, jsonb_build_object(
  'status', 'claimed', 'already', false, 'round_id', :'r', 'code', (SELECT short_code FROM public.rounds WHERE id = :'r'),
  'poster', jsonb_build_object('username', 'mike', 'name', 'mike'), 'new_account', true, 'referral', true, 'score', 91),
  'claimed from the sign-up details, with the score');
SELECT tests.assert_eq((SELECT partner_id FROM public.round_partners WHERE id = :'al_row'), :'u_al'::uuid, 'Al is now al');
SELECT tests.assert_eq(pg_temp.meta(:'u_al') - 'username',
  '{"invited_by": "mike", "invite_channel": "claim"}'::jsonb, 'pending_claim removed; every other key kept');
SELECT tests.login_as(:'u_al');
SELECT tests.assert_eq(public.claim_signup_claim(), '{"status": "none", "score": null}'::jsonb, 'a second call: none');

-- the other answers come through, with the score
SELECT pg_temp.golfer('late@signup.test', now() - interval '1 hour') AS u_late \gset
SELECT tests.assert_eq(pg_temp.try_meta(:'u_late', jsonb_build_object('token', :'group_token', 'row_id', :'al_row', 'score', 88)),
  '{"status": "already_claimed", "claimed_username": "al", "score": 88}'::jsonb, 'already claimed');
SELECT tests.assert_eq(pg_temp.try_meta(:'u_al', jsonb_build_object('token', :'group_token', 'row_id', :'bo_row', 'score', 90)),
  '{"status": "on_round", "score": 90}'::jsonb, 'on the round already');

-- the score: a whole number 1-200 only
SELECT pg_temp.golfer('bo@signup.test', now() - interval '1 hour') AS u_bo \gset
SELECT tests.assert_eq(
  ARRAY[pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 91.5)) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', '91')) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 0)) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 201)) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 200)) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 1)) -> 'score',
        pg_temp.try_meta(:'u_bo', jsonb_build_object('token', :'bo_token', 'row_id', :'bo_row', 'score', 90.0)) -> 'score'],
  ARRAY['null', 'null', 'null', 'null', '200', '1', '90']::jsonb[],
  'scores: 91.5, "91", 0 and 201 are dropped; 200, 1 and 90.0 are kept');
SELECT tests.assert_eq((SELECT partner_id FROM public.round_partners WHERE id = :'bo_row'), :'u_bo'::uuid,
  '(Bo was claimed once, the later calls answered already)');
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 2. The "claim" channel: written by a claim only, never by a link
-- ----------------------------------------------------------------------------
SELECT tests.assert_null(public.dogleg_invite_channel(' CLAIM '), 'dogleg_invite_channel leaves claim out (links can''t set it)');
SELECT tests.assert_eq((SELECT channel FROM public.referrals WHERE invitee_id = :'u_al'), 'claim', 'referrals store it for a claim');
SELECT tests.login_as(:'u_al');
SET ROLE authenticated;
SELECT tests.assert_eq(public.record_signup_attribution(jsonb_build_object(
  'inviter', 'mike', 'channel', 'claim', 'landing_path', '/c', 'eu_limited', false)) ->> 'status', 'recorded',
  'a sign-up from a claim link is recorded');
RESET ROLE;
SELECT tests.assert_eq((SELECT coalesce(channel, '-') || ' ' || inviter || ' ' || landing_path FROM public.signup_attribution WHERE user_id = :'u_al'),
  '- mike /c', '...with no channel (and the landing page /c, never the link)');
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 3. Weekly Card hole 6: claims don't count unless the founder says so
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.round(p_user uuid, p_created timestamptz, p_played date) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played, differential, created_at)
  VALUES (p_user, 'Course', 'Club', p_played, 88, 18, 14.2, p_created)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;
CREATE FUNCTION pg_temp.mark(p_user uuid, p_week date) RETURNS text
LANGUAGE sql AS $$
  SELECT coalesce((SELECT h ->> 'mark'
                   FROM jsonb_array_elements(public.dogleg_card_compute(p_user, p_week, 'America/New_York') -> 'holes') h
                   WHERE h ->> 'key' = 'friend'), '-')
$$;
CREATE FUNCTION pg_temp.invitee(p_email text, p_inviter uuid, p_channel text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := pg_temp.golfer(p_email, '2026-06-02 09:00-04');
BEGIN
  INSERT INTO public.referrals (invitee_id, inviter_id, channel, created_at) VALUES (v, p_inviter, p_channel, '2026-06-02 10:00-04');
  RETURN v;
END $$;
UPDATE public.app_settings SET value = jsonb_set(value, '{backfill_from}', '"2026-05-25"') WHERE key = 'weekly_card';

SELECT pg_temp.golfer('host_claim@card.test', '2026-01-01') AS host_claim \gset
SELECT pg_temp.golfer('host_share@card.test', '2026-01-01') AS host_share \gset
SELECT pg_temp.golfer('host_none@card.test', '2026-01-01')  AS host_none  \gset
SELECT pg_temp.invitee('i_claim@card.test', :'host_claim', 'claim') AS i_claim \gset
SELECT pg_temp.invitee('i_share@card.test', :'host_share', 'share') AS i_share \gset
SELECT pg_temp.invitee('i_none@card.test', :'host_none', NULL)      AS i_none  \gset
-- each invitee posts their first round the next week
SELECT pg_temp.round(i, '2026-06-10 10:00-04', '2026-06-10') FROM unnest(ARRAY[:'i_claim', :'i_share', :'i_none']::uuid[]) i;

SELECT tests.assert_eq(
  ARRAY[pg_temp.mark(:'host_claim', '2026-06-01'), pg_temp.mark(:'host_claim', '2026-06-08')], ARRAY['-', '-'],
  'a friend who joined by claiming their name: no par, no hole-in-one (the default)');
SELECT tests.assert_eq(
  ARRAY[pg_temp.mark(:'host_share', '2026-06-01'), pg_temp.mark(:'host_share', '2026-06-08'),
        pg_temp.mark(:'host_none', '2026-06-01'), pg_temp.mark(:'host_none', '2026-06-08')],
  ARRAY['par', 'ace', 'par', 'ace'], 'other channels (and none) count as before');
UPDATE public.app_settings SET value = jsonb_set(value, '{count_on_weekly_card}', 'true') WHERE key = 'claims';
SELECT tests.assert_eq(
  ARRAY[pg_temp.mark(:'host_claim', '2026-06-01'), pg_temp.mark(:'host_claim', '2026-06-08')], ARRAY['par', 'ace'],
  'with count_on_weekly_card switched on, claims count like any invite');
UPDATE public.app_settings SET value = jsonb_set(value, '{count_on_weekly_card}', '"yes please"') WHERE key = 'claims';
SELECT tests.assert_eq(pg_temp.mark(:'host_claim', '2026-06-01'), '-', 'anything but a clear yes: they don''t');
DELETE FROM public.app_settings WHERE key = 'claims';
SELECT tests.assert_eq(pg_temp.mark(:'host_claim', '2026-06-01'), '-', '...nor without the claims row');
SELECT tests.assert_eq(pg_temp.mark(:'host_share', '2026-06-01'), 'par', '(and the others still do)');
INSERT INTO public.app_settings (key, value)
VALUES ('claims', '{"enabled": true, "mutual_follow": true, "count_on_weekly_card": false, "poster_name": "username"}');


-- ----------------------------------------------------------------------------
-- 4. Re-running claim_links.sql changes no switch and no link
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = value || '{"enabled": false, "mutual_follow": false, "poster_name": "first_name"}'
WHERE key = 'claims';
SELECT value AS settings_before FROM public.app_settings WHERE key = 'claims' \gset
SELECT tests.login_as(:'u_al');
SET ROLE authenticated;
SELECT public.set_notification_pref('comment', false);
RESET ROLE;
SELECT tests.logout();
SELECT string_agg(id || ':' || coalesce(claim_token, '-') || ':' || coalesce(claimed_at::text, '-'), ',' ORDER BY id) AS links_before
FROM public.round_partners \gset

\ir ../claim_links.sql

SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'claims'), :'settings_before'::jsonb,
  'a re-run keeps every switch as set (claims stay off)');
SELECT tests.assert_eq(
  (SELECT string_agg(id || ':' || coalesce(claim_token, '-') || ':' || coalesce(claimed_at::text, '-'), ',' ORDER BY id)
   FROM public.round_partners), :'links_before', '...and every link and claim');
SELECT tests.assert_eq((SELECT token FROM public.round_claim_links WHERE round_id = :'r'), :'group_token', '...and the group link');
SELECT tests.assert_eq((SELECT count(*) FROM public.notification_prefs WHERE user_id = :'u_al'), 1, '...and the switches golfers set');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgname = 'trg_dogleg_notification_prefs'),
  1, '...with one check on notifications');
UPDATE public.app_settings SET value = value || '{"enabled": true, "mutual_follow": true, "poster_name": "username"}'
WHERE key = 'claims';


-- ----------------------------------------------------------------------------
-- 5. Re-running the other files afterwards keeps claims working and private
-- ----------------------------------------------------------------------------
\ir ../security_hardening.sql
\ir ../social_growth.sql
\ir ../weekly_card.sql
\ir ../growth_tracking.sql

SELECT tests.assert_true(has_function_privilege('anon', 'public.get_public_claim(text, boolean)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.remove_partner_name(text, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.claim_partner_spot(text, uuid)', 'EXECUTE'),
  'after re-running the other files, the claim functions are still callable');
SELECT tests.assert_false(
  has_column_privilege('authenticated', 'public.round_partners', 'claim_token', 'SELECT')
  OR has_column_privilege('authenticated', 'public.round_partners', 'first_opened_at', 'SELECT')
  OR has_column_privilege('authenticated', 'public.round_partners', 'claimed_at', 'SELECT')
  OR has_column_privilege('authenticated', 'public.round_partners', 'claimed_name', 'SELECT')
  OR has_table_privilege('anon', 'public.round_partners', 'SELECT'),
  '...and the claim columns are still private');
SELECT id AS di_row FROM public.round_partners WHERE round_id = :'r' AND partner_name = 'Di' \gset
SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.assert_eq(public.get_public_claim(:'group_token') -> 'slots',
  jsonb_build_array(jsonb_build_object('row_id', :'cy_row', 'name', 'Cy'), jsonb_build_object('row_id', :'di_row', 'name', 'Di')),
  '...and links work as before');
RESET ROLE;
SELECT tests.assert_eq(public.dogleg_card_counts_referral('claim'), false, '(hole 6 still leaves claims out)');


-- ----------------------------------------------------------------------------
-- 6. claim_links.sql stops, changing nothing, without the latest versions
--    of the three files it needs
-- ----------------------------------------------------------------------------
-- A marker the file would replace if it ran
CREATE OR REPLACE FUNCTION public.get_public_claim(p_token text, p_count_open boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"status": "marker"}'::jsonb $$;

-- an older weekly_card.sql
DROP FUNCTION public.dogleg_card_counts_referral(text);
\set ON_ERROR_STOP 0
\ir ../claim_links.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(public.get_public_claim('x'), '{"status": "marker"}'::jsonb,
  'without weekly_card.sql''s latest version, claim_links.sql changed nothing');
\ir ../weekly_card.sql

-- an older growth_tracking.sql (referrals can't store the claim channel)
-- (NOT VALID: this test's own "claim" referrals are already in the table)
ALTER TABLE public.referrals DROP CONSTRAINT referrals_channel_check,
  ADD CONSTRAINT referrals_channel_check CHECK (
    channel IS NULL OR channel IN ('welcome', 'profile', 'search', 'feed', 'card', 'recap',
                                   'partner', 'share', 'postround', 'crew', 'newsletter')) NOT VALID;
\set ON_ERROR_STOP 0
\ir ../claim_links.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(public.get_public_claim('x'), '{"status": "marker"}'::jsonb,
  'without growth_tracking.sql''s claim channel, claim_links.sql changed nothing');
\ir ../growth_tracking.sql

-- an older social_growth.sql (no round_name_removals)
ALTER TABLE public.round_name_removals RENAME TO round_name_removals_old;
\set ON_ERROR_STOP 0
\ir ../claim_links.sql
\set ON_ERROR_STOP 1
SELECT tests.assert_eq(public.get_public_claim('x'), '{"status": "marker"}'::jsonb,
  'without social_growth.sql''s latest version, claim_links.sql changed nothing');
ALTER TABLE public.round_name_removals_old RENAME TO round_name_removals;

-- with all three, it runs
\ir ../claim_links.sql
SELECT tests.assert_eq(public.get_public_claim('x'), '{"status": "unavailable"}'::jsonb, 'with all three in place it runs');
