-- ============================================================================
-- test_loop2_30_caps_prefs.sql — at most 5 a day, and the golfer's switch
-- (first_round_notes.sql part 4, claim_links.sql's notification switches)
-- ============================================================================
-- * Six golfers one inviter brought in post their first rounds: 5 notes,
--   the 6th is recorded "capped" and never sent later. 24 hours on, there
--   is room again. A muted note doesn't use one of the 5.
-- * set_notification_pref('invite_first_round', ...) works in any letter
--   case and the switches table accepts the row.
-- * The inviter switched "Invited friends' first rounds" off: no note,
--   recorded "muted", never sent after switching back on. Mute all the
--   same. One golfer's switch doesn't affect another inviter.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = now() - interval '1 hour' WHERE id = v;
  UPDATE public.profiles SET created_at = now() - interval '1 hour' WHERE id = v;
  RETURN v;
END $$;

-- A golfer brought in by p_inviter posts a fresh round (as the owner:
-- the trigger runs as the database owner either way)
CREATE FUNCTION pg_temp.post(p_invitee uuid, p_score int) RETURNS uuid
LANGUAGE sql AS $$
  INSERT INTO public.rounds (user_id, total_score, played_at, club_name, holes_declared)
  VALUES (p_invitee, p_score, current_date, 'Rancho Park Golf Course', 18)
  RETURNING id
$$;

CREATE FUNCTION pg_temp.invite_notes(p_inviter uuid) RETURNS bigint
LANGUAGE sql AS $$ SELECT count(*) FROM public.notifications WHERE user_id = p_inviter AND type = 'invite_first_round' $$;

CREATE FUNCTION pg_temp.outcome(p_invitee uuid) RETURNS text
LANGUAGE sql AS $$ SELECT outcome FROM public.invite_first_round_notes WHERE invitee_id = p_invitee $$;

SELECT pg_temp.golfer('cap@caps.test')  AS cap  \gset
SELECT pg_temp.golfer('mo@caps.test')   AS mo   \gset
SELECT pg_temp.golfer('all@caps.test')  AS mute \gset
SELECT pg_temp.golfer('else@caps.test') AS other \gset

-- cap brought in i1..i9
DO $$
BEGIN
  FOR i IN 1..9 LOOP
    INSERT INTO public.referrals (invitee_id, inviter_id, channel)
    VALUES (pg_temp.golfer('i' || i || '@caps.test'), tests.user_id('cap@caps.test'), 'share');
  END LOOP;
END $$;
SELECT tests.user_id('i1@caps.test') AS i1 \gset
SELECT tests.user_id('i5@caps.test') AS i5 \gset
SELECT tests.user_id('i6@caps.test') AS i6 \gset
SELECT tests.user_id('i7@caps.test') AS i7 \gset
SELECT tests.user_id('i8@caps.test') AS i8 \gset
SELECT tests.user_id('i9@caps.test') AS i9 \gset


-- ----------------------------------------------------------------------------
-- 1. At most 5 a day per inviter
-- ----------------------------------------------------------------------------
SELECT pg_temp.post(tests.user_id('i' || i || '@caps.test'), 90 + i) FROM generate_series(1, 6) i;
SELECT tests.assert_eq(pg_temp.invite_notes(:'cap'), 5, 'six first rounds in a day: cap gets 5 notes');
SELECT tests.assert_eq(
  (SELECT array_agg(pg_temp.outcome(tests.user_id('i' || i || '@caps.test')) ORDER BY i) FROM generate_series(1, 6) i),
  ARRAY['sent', 'sent', 'sent', 'sent', 'sent', 'capped'], 'the 6th is recorded as capped');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'i6'), 0, '(nothing from i6)');

-- The 6th is never sent later, even when there is room again
UPDATE public.invite_first_round_notes SET created_at = created_at - interval '25 hours' WHERE inviter_id = :'cap';
SELECT pg_temp.post(:'i6', 85);
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'i6'), 0,
  'i6 posts again a day later: still never told (once per invitee)');
SELECT tests.assert_eq(pg_temp.outcome(:'i6'), 'capped', '(still capped)');

-- 24 hours on, a new invitee's first round is told
SELECT pg_temp.post(:'i7', 88);
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'i7' AND type = 'invite_first_round'), 1,
  'a day on: there is room again, i7''s first round is told');
SELECT tests.assert_eq(pg_temp.outcome(:'i7'), 'sent', '(sent)');


-- ----------------------------------------------------------------------------
-- 2. The switch: set_notification_pref knows the new kind
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mo');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_notification_pref(' Invite_First_Round ', false), '{"off": ["invite_first_round"]}'::jsonb,
  'set_notification_pref(''invite_first_round'', false) works, any letter case');
SELECT tests.assert_eq(tests.query_count('SELECT * FROM public.notification_prefs WHERE type = ''invite_first_round'''), 1,
  'mo reads his switch');
RESET ROLE;
SELECT tests.assert_true(
  (SELECT pg_get_constraintdef(oid) LIKE '%''invite_first_round''%' FROM pg_constraint
   WHERE conrelid = 'public.notification_prefs'::regclass AND conname = 'notification_prefs_type_check'),
  'the switches table''s list has the new kind');


-- ----------------------------------------------------------------------------
-- 3. Switched off: no note, muted, never sent later
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('m1@caps.test') AS m1 \gset
SELECT pg_temp.golfer('m2@caps.test') AS m2 \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'m1', :'mo', 'share'), (:'m2', :'mo', 'share');
SELECT pg_temp.post(:'m1', 95);
SELECT tests.assert_eq(pg_temp.invite_notes(:'mo'), 0, 'mo switched it off: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'m1'), 'muted', 'recorded: muted');

SELECT tests.login_as(:'mo');
SET ROLE authenticated;
SELECT tests.assert_eq(public.set_notification_pref('invite_first_round', true), '{"off": []}'::jsonb, 'mo switches it back on');
RESET ROLE;
SELECT pg_temp.post(:'m1', 94);
SELECT tests.assert_eq(pg_temp.invite_notes(:'mo'), 0, 'm1''s next round: the muted note is never sent later');
SELECT pg_temp.post(:'m2', 93);
SELECT tests.assert_eq(pg_temp.invite_notes(:'mo'), 1, 'back on: the next invitee''s first round is told');


-- ----------------------------------------------------------------------------
-- 4. Mute all: the same
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('a1@caps.test') AS a1 \gset
SELECT pg_temp.golfer('a2@caps.test') AS a2 \gset
INSERT INTO public.referrals (invitee_id, inviter_id, channel) VALUES (:'a1', :'mute', 'share'), (:'a2', :'other', 'share');
SELECT tests.login_as(:'mute');
SET ROLE authenticated;
SELECT public.set_notification_pref('all', false);
RESET ROLE;
SELECT pg_temp.post(:'a1', 95);
SELECT tests.assert_eq(pg_temp.invite_notes(:'mute'), 0, 'Mute all: no note');
SELECT tests.assert_eq(pg_temp.outcome(:'a1'), 'muted', 'recorded: muted');
SELECT pg_temp.post(:'a2', 96);
SELECT tests.assert_eq(pg_temp.invite_notes(:'other'), 1, 'one golfer''s Mute all doesn''t affect another inviter');
SELECT tests.login_as(:'mute');
SET ROLE authenticated;
SELECT public.set_notification_pref('all', true);
RESET ROLE;
SELECT pg_temp.post(:'a1', 92);
SELECT tests.assert_eq(pg_temp.invite_notes(:'mute'), 0, 'Mute all off again: the muted note is never sent later');


-- ----------------------------------------------------------------------------
-- 5. Muted notes don't count towards the 5 either
-- ----------------------------------------------------------------------------
-- (cap: i1-i5 and i6 were aged a day back and i7 was told today; i8 is
-- told now. Then cap switches the notes off, i9's is muted, and he
-- switches them back on: three more can still go today, not two.)
SELECT pg_temp.post(:'i8', 87);
SELECT tests.assert_eq(pg_temp.outcome(:'i8'), 'sent', '(i8: sent)');
SELECT tests.login_as(:'cap');
SET ROLE authenticated;
SELECT public.set_notification_pref('invite_first_round', false);
RESET ROLE;
SELECT pg_temp.post(:'i9', 90);
SELECT tests.assert_eq(pg_temp.outcome(:'i9'), 'muted', '(i9: muted)');
SELECT tests.login_as(:'cap');
SET ROLE authenticated;
SELECT public.set_notification_pref('invite_first_round', true);
RESET ROLE;
DO $$
BEGIN
  FOR i IN 10..14 LOOP
    INSERT INTO public.referrals (invitee_id, inviter_id, channel)
    VALUES (pg_temp.golfer('i' || i || '@caps.test'), tests.user_id('cap@caps.test'), 'share');
    PERFORM pg_temp.post(tests.user_id('i' || i || '@caps.test'), 80 + i);
  END LOOP;
END $$;
SELECT tests.assert_eq(
  (SELECT array_agg(pg_temp.outcome(tests.user_id('i' || i || '@caps.test')) ORDER BY i) FROM generate_series(10, 14) i),
  ARRAY['sent', 'sent', 'sent', 'capped', 'capped'],
  'today: i7, i8 and three more are the 5 (the muted i9 didn''t use a place)');
