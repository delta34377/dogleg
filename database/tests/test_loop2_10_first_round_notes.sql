-- ============================================================================
-- test_loop2_10_first_round_notes.sql — "your friend posted their first
-- round" (first_round_notes.sql part 4)
-- ============================================================================
-- * A golfer brought in by someone (a referral written by accept_invite, or
--   straight into referrals) posts a fresh public round: the inviter gets
--   exactly one invite_first_round note, with the round, the invitee as
--   the sender and the exact message (with and without a place); the
--   record says "sent".
-- * Once per invitee, ever: a second round, or the first deleted and
--   posted again, tells nobody.
-- * Nothing, and nothing recorded: no referral; a round entered after the
--   fact ("Add your recent rounds", then a fresh round is the first); a
--   round hidden when posted; the switch off (and turning it back on
--   doesn't send it later).
-- * Rounds entered after the fact only stand aside in the invitee's first
--   30 days: after that, any earlier visible round makes the fresh one
--   not_first (no "posted their first round" for a golfer who has logged
--   late rounds for months); a golfer with no rounds at all is told at any
--   age.
-- * Recorded without a note: an invitee who had posted a fresh round
--   before (not_first), a private first round (private; a public round
--   afterwards tells nobody), a banned inviter, a banned invitee, an
--   invitee without a username (banned).
-- * The switch reads "off" only for a clear no; a typo leaves it on.
-- * Posting never fails: with the record table broken, the round posts
--   (with a WARNING) and nobody is told.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

-- A round as the app sends it: played p_days_ago days ago, at Rancho Park
-- unless p_club is NULL (then no course or club name at all)
CREATE FUNCTION pg_temp.round_row(p_user uuid, p_days_ago int, p_score int, p_club text DEFAULT 'Rancho Park Golf Course')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'user_id', p_user, 'total_score', p_score, 'holes_declared', 18,
    'played_at', to_char(current_date - p_days_ago, 'YYYY-MM-DD') || 'T00:00:00',
    'club_name', p_club,
    'course_name', CASE WHEN p_club IS NOT NULL THEN 'Rancho Park' END))
$$;

CREATE FUNCTION pg_temp.invite_notes(p_inviter uuid) RETURNS bigint
LANGUAGE sql AS $$ SELECT count(*) FROM public.notifications WHERE user_id = p_inviter AND type = 'invite_first_round' $$;

CREATE FUNCTION pg_temp.outcome(p_invitee uuid) RETURNS text
LANGUAGE sql AS $$ SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = p_invitee $$;

SELECT pg_temp.golfer('ivy@first.test',  now() - interval '200 days') AS ivy  \gset
SELECT pg_temp.golfer('nick@first.test', now() - interval '3 days')   AS nick \gset
SELECT pg_temp.golfer('ann@first.test',  now() - interval '1 hour')   AS ann  \gset
SELECT pg_temp.golfer('lone@first.test', now() - interval '1 hour')   AS lone \gset
SELECT pg_temp.golfer('bea@first.test',  now() - interval '1 hour')   AS bea  \gset
SELECT pg_temp.golfer('ole@first.test',  now() - interval '10 days')  AS ole  \gset
SELECT pg_temp.golfer('pia@first.test',  now() - interval '1 hour')   AS pia  \gset
SELECT pg_temp.golfer('hid@first.test',  now() - interval '1 hour')   AS hid  \gset
SELECT pg_temp.golfer('bad@first.test',  now() - interval '200 days') AS bad  \gset
SELECT pg_temp.golfer('bo@first.test',   now() - interval '1 hour')   AS bo   \gset
SELECT pg_temp.golfer('banjo@first.test', now() - interval '1 hour')  AS banjo \gset
SELECT pg_temp.golfer('anon1@first.test', now() - interval '1 hour')  AS noname \gset
SELECT pg_temp.golfer('kim@first.test',  now() - interval '1 hour')   AS kim  \gset
SELECT pg_temp.golfer('lee@first.test',  now() - interval '1 hour')   AS lee  \gset
SELECT pg_temp.golfer('ken@first.test',  now() - interval '1 hour')   AS ken  \gset
SELECT pg_temp.golfer('gus@first.test',  now() - interval '300 days') AS gus  \gset
SELECT pg_temp.golfer('jo@first.test',   now() - interval '120 days') AS jo   \gset
SELECT pg_temp.golfer('max@first.test',  now() - interval '120 days') AS max  \gset
SELECT pg_temp.golfer('nia@first.test',  now() - interval '29 days')  AS nia  \gset

-- Brought in by ivy (written straight in, as accept_invite or a claim would)
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES
  (:'nick', :'ivy', 'share'), (:'bea', :'ivy', 'recap'), (:'pia', :'ivy', 'share'),
  (:'hid', :'ivy', 'share'), (:'banjo', :'ivy', 'share'), (:'noname', :'ivy', 'share'),
  (:'kim', :'ivy', 'share'), (:'lee', :'ivy', 'share'), (:'ken', :'ivy', 'share'),
  (:'bo', :'bad', 'share'),
  (:'jo', :'gus', 'share'), (:'max', :'gus', 'share'), (:'nia', :'gus', 'share');
DELETE FROM public.notifications;

SELECT tests.assert_true(public.dogleg_first_round_notes_on(), 'the switch starts on');
SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'first_round_notes'), '{"enabled": true}'::jsonb,
  '(app_settings first_round_notes)');


-- ----------------------------------------------------------------------------
-- 1. nick's first round: one note to ivy, with the place
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'nick');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'nick', 0, 91)) ->> 'id' AS n1 \gset
RESET ROLE;

SELECT tests.assert_eq(
  (SELECT jsonb_agg(jsonb_build_object('type', type, 'actor', actor_id, 'round', round_id, 'message', message))
   FROM public.notifications WHERE user_id = :'ivy'),
  jsonb_build_array(jsonb_build_object('type', 'invite_first_round', 'actor', :'nick', 'round', :'n1',
    'message', 'nick posted their first round at Rancho Park Golf Course. You brought them to Dogleg, so give them a welcome 👋')),
  'ivy gets exactly one note: nick''s first round, about the round, from nick, with the place');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('inviter', inviter_id, 'round', round_id, 'outcome', outcome) FROM public.invite_first_round_notes
   WHERE invitee_id = :'nick'),
  jsonb_build_object('inviter', :'ivy', 'round', :'n1', 'outcome', 'sent'), 'the record: sent, for that round');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id <> :'ivy'), 0, 'nobody else is told');

-- A second round: nothing
SELECT tests.login_as(:'nick');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'nick', 0, 88)) ->> 'id' AS n2 \gset
RESET ROLE;
SELECT tests.assert_eq(pg_temp.invite_notes(:'ivy'), 1, 'nick''s second round: no second note');
SELECT tests.assert_eq(
  (SELECT round_id FROM public.invite_first_round_notes WHERE invitee_id = :'nick'), :'n1'::uuid, '(the record is unchanged)');

-- Both rounds deleted for good, then a new one: still nothing
DELETE FROM public.rounds WHERE user_id = :'nick';
SELECT tests.assert_eq(pg_temp.invite_notes(:'ivy'), 0, '(deleting the round took its note with it)');
SELECT tests.login_as(:'nick');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'nick', 0, 85));
RESET ROLE;
SELECT tests.assert_eq(pg_temp.invite_notes(:'ivy'), 0, 'deleted and posted again: once per invitee, ever (the record stays)');
SELECT tests.assert_eq(pg_temp.outcome(:'nick'), 'sent', '(still recorded as sent)');


-- ----------------------------------------------------------------------------
-- 2. ann joins from ivy's invite link (accept_invite): a round with no place
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'ann');
SET ROLE authenticated;
SELECT tests.assert_eq(public.accept_invite('ivy', 'share') ->> 'status', 'followed', '(ann accepts ivy''s invite)');
RESET ROLE;
DELETE FROM public.notifications WHERE user_id = :'ivy';
SELECT tests.login_as(:'ann');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'ann', 1, 102, NULL)) ->> 'id' AS a1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(type || ': ' || message) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'ann'),
  ARRAY['invite_first_round: ann posted their first round. You brought them to Dogleg, so give them a welcome 👋'],
  'without a course or club name, the place is left out');
SELECT tests.assert_eq((SELECT round_id FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'ann'), :'a1'::uuid,
  '(it opens the round)');
SELECT tests.assert_eq(pg_temp.outcome(:'ann'), 'sent', 'recorded: sent');


-- ----------------------------------------------------------------------------
-- 3. No referral: nothing, nothing recorded
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'lone');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'lone', 0, 95));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'lone'), 0, 'lone wasn''t brought by anyone: no note');
SELECT tests.assert_eq((SELECT count(*) FROM public.invite_first_round_notes WHERE invitee_id = :'lone'), 0, '...and no record');


-- ----------------------------------------------------------------------------
-- 4. Rounds entered after the fact decide nothing; the next fresh one is first
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'bea');
SET ROLE authenticated;
-- "Add your recent rounds": played 9 and 20 days ago, saved today
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'bea', 9, 99));
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'bea', 20, 104));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'bea'), 0,
  'rounds entered after the fact: no note');
SELECT tests.assert_null(pg_temp.outcome(:'bea'), '...and nothing recorded (they don''t use the note up)');
-- 8 days ago is still after the fact; 7 days ago isn't
SELECT tests.login_as(:'bea');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'bea', 8, 97));
RESET ROLE;
SELECT tests.assert_null(pg_temp.outcome(:'bea'), 'played 8 days ago: still nothing recorded');
SELECT tests.login_as(:'bea');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'bea', 7, 96)) ->> 'id' AS b1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(round_id) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'bea' AND type = 'invite_first_round'),
  ARRAY[:'b1'::uuid], 'played 7 days ago, posted today: bea''s first round, and ivy hears');
SELECT tests.assert_eq(pg_temp.outcome(:'bea'), 'sent', '(sent)');


-- ----------------------------------------------------------------------------
-- 4b. ...but only in the first 30 days. jo joined 120 days ago and has only
--     ever logged rounds late (visible on his profile for months): his
--     fresh round isn't his first. max, the same age with no rounds at all,
--     really is posting his first; nia, 29 days in, gets the "Add your
--     recent rounds" rule.
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'jo');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'jo', 10, 99));
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'jo', 15, 101));
RESET ROLE;
SELECT tests.assert_null(pg_temp.outcome(:'jo'), '(jo''s late rounds decide nothing by themselves)');
SELECT tests.login_as(:'jo');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'jo', 0, 97));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'gus' AND actor_id = :'jo'), 0,
  'jo, 120 days in with rounds on his profile: no "posted their first round"');
SELECT tests.assert_eq(pg_temp.outcome(:'jo'), 'not_first', 'recorded: not_first');

SELECT tests.login_as(:'max');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'max', 0, 92)) ->> 'id' AS m1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(round_id) FROM public.notifications WHERE user_id = :'gus' AND actor_id = :'max' AND type = 'invite_first_round'),
  ARRAY[:'m1'::uuid], 'max, 120 days in with no rounds at all: his first round, and gus hears');

SELECT tests.login_as(:'nia');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'nia', 12, 104));
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'nia', 0, 100)) ->> 'id' AS ni1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(round_id) FROM public.notifications WHERE user_id = :'gus' AND actor_id = :'nia' AND type = 'invite_first_round'),
  ARRAY[:'ni1'::uuid], 'nia, 29 days in, after a round entered late: her first fresh round, and gus hears');


-- ----------------------------------------------------------------------------
-- 5. ole posted before ivy's referral was recorded: not his first round
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'ole');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'ole', 2, 90));
RESET ROLE;
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'ole', :'ivy', 'share');
SELECT tests.login_as(:'ole');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'ole', 0, 89));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'ole' AND type = 'invite_first_round'), 0,
  'ole had posted a round before: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'ole'), 'not_first', 'recorded: not_first');


-- ----------------------------------------------------------------------------
-- 6. A private first round uses the note up quietly
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'pia');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'pia', 0, 93) || '{"is_private": true}');
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'pia'), 0, 'a private first round: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'pia'), 'private', 'recorded: private');
SELECT tests.login_as(:'pia');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'pia', 0, 92));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'pia' AND type = 'invite_first_round'), 0,
  '...and her next, public round isn''t announced as a first round');


-- ----------------------------------------------------------------------------
-- 7. Hidden when posted: nothing, nothing recorded
-- ----------------------------------------------------------------------------
INSERT INTO public.rounds (user_id, total_score, played_at, club_name, is_deleted)
VALUES (:'hid', 94, current_date, 'Rancho Park Golf Course', true);
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'hid'), 0, 'a hidden round: no note');
SELECT tests.assert_null(pg_temp.outcome(:'hid'), '...and nothing recorded');
SELECT tests.login_as(:'hid');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'hid', 0, 95)) ->> 'id' AS h1 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(round_id) FROM public.notifications WHERE user_id = :'ivy' AND actor_id = :'hid'),
  ARRAY[:'h1'::uuid], 'a hidden round doesn''t count: the next one is hid''s first, and ivy hears');


-- ----------------------------------------------------------------------------
-- 8. Banned golfers, a golfer without a username
-- ----------------------------------------------------------------------------
UPDATE public.profiles SET is_banned = true WHERE id = :'bad';
SELECT tests.login_as(:'bo');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'bo', 0, 90));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE user_id = :'bad'), 0, 'a banned inviter: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'bo'), 'banned', 'recorded: banned');
UPDATE public.profiles SET is_banned = false WHERE id = :'bad';

-- (a banned golfer can't post from the app; as the owner, to be sure)
UPDATE public.profiles SET is_banned = true WHERE id = :'banjo';
INSERT INTO public.rounds (user_id, total_score, played_at, club_name) VALUES (:'banjo', 90, current_date, 'Rancho Park Golf Course');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'banjo'), 0, 'a banned invitee: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'banjo'), 'banned', 'recorded: banned');

UPDATE public.profiles SET username = NULL WHERE id = :'noname';
INSERT INTO public.rounds (user_id, total_score, played_at, club_name) VALUES (:'noname', 90, current_date, 'Rancho Park Golf Course');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'noname'), 0, 'no username: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'noname'), 'banned', 'recorded: banned (no name to tell anyone)');


-- ----------------------------------------------------------------------------
-- 9. The switch
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'false') WHERE key = 'first_round_notes';
SELECT tests.assert_false(public.dogleg_first_round_notes_on(), 'switched off');
SELECT tests.login_as(:'kim');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'kim', 0, 98));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'kim'), 0, 'switched off: no note');
SELECT tests.assert_null(pg_temp.outcome(:'kim'), '...and nothing recorded');

UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = 'first_round_notes';
SELECT tests.login_as(:'kim');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'kim', 0, 97));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'kim' AND type = 'invite_first_round'), 0,
  'back on: kim''s round posted while it was off is not told later (her next round isn''t her first)');
SELECT tests.assert_eq(pg_temp.outcome(:'kim'), 'not_first', '(recorded: not_first)');
SELECT tests.login_as(:'lee');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'lee', 0, 96));
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'lee' AND type = 'invite_first_round'), 1,
  'back on: the next fresh first round of a new invitee is told');

-- Only a clear "no" switches it off
UPDATE public.app_settings SET value = '{"enabled": " OFF "}' WHERE key = 'first_round_notes';
SELECT tests.assert_false(public.dogleg_first_round_notes_on(), '" OFF " is off (any case, spaces ignored)');
UPDATE public.app_settings SET value = '{"enabled": "nope"}' WHERE key = 'first_round_notes';
SELECT tests.assert_true(public.dogleg_first_round_notes_on(), 'a typo leaves it on');
UPDATE public.app_settings SET value = '{}' WHERE key = 'first_round_notes';
SELECT tests.assert_true(public.dogleg_first_round_notes_on(), 'no "enabled" at all: on');
DELETE FROM public.app_settings WHERE key = 'first_round_notes';
SELECT tests.assert_true(public.dogleg_first_round_notes_on(), 'no row at all: on');
INSERT INTO public.app_settings (key, value) VALUES ('first_round_notes', '{"enabled": true}');


-- ----------------------------------------------------------------------------
-- 10. Posting never fails, even with the record table broken
-- ----------------------------------------------------------------------------
ALTER TABLE public.invite_first_round_notes RENAME TO invite_first_round_notes_gone;
SELECT tests.login_as(:'ken');
SET ROLE authenticated;
SELECT tests.api_insert('public.rounds', pg_temp.round_row(:'ken', 0, 87)) ->> 'id' AS k1 \gset
RESET ROLE;
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE id = :'k1'), 1, 'with the record table gone, ken''s round still posts');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'ken' AND type = 'invite_first_round'), 0,
  '...and nobody is told (a WARNING is logged instead)');
ALTER TABLE public.invite_first_round_notes_gone RENAME TO invite_first_round_notes;
SELECT tests.assert_null(pg_temp.outcome(:'ken'), '(nothing was recorded for ken)');

-- The whole record, counts only, as the README's check reads it
SELECT tests.assert_eq(
  (SELECT jsonb_object_agg(outcome, n) FROM (SELECT outcome, count(*) AS n FROM public.invite_first_round_notes GROUP BY outcome) x),
  '{"sent": 7, "not_first": 3, "private": 1, "banned": 3}'::jsonb,
  'the record: nick, ann, bea, hid, lee, max and nia sent; ole, kim and jo not_first; pia private; bo, banjo and the nameless golfer banned');
