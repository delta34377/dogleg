-- ============================================================================
-- test_card_30_welcome.sql — hole 4, Welcome Committee (weekly_card.sql
-- part 4)
-- ============================================================================
-- * Counts different NEW golfers you welcomed this week: your first scoring
--   comment on one of their first 3 rounds that aren't hidden (by when they
--   were posted), posted no more than 30 days after they joined, public,
--   visible, by a golfer who isn't banned and has a username, not yours;
--   the round posted no more than 7 days before your comment (30 under
--   winter rules); fewer than 5 other golfers (not the golfer, not you, not
--   hidden comments) had commented on it before you.
-- * Each new golfer counts for you once, ever: a scoring comment of yours on
--   any of their rounds before this week rules them out. Reactions never
--   count. Par 1, birdie 2 (no eagle).
-- * The "Say hi" hint only offers new golfers who would still count for
--   you (not welcomed this week or on a stored card, no scoring comment
--   from you before this week), one round each.
-- * Rounds entered after the fact (played more than 7 days before they
--   were posted, as rounds typed on "Add your recent rounds" are) are never
--   one of a new golfer's first 3: they score nothing and are never
--   offered, and the golfer's first real rounds after them still do (part 8).
-- Rows are written with triggers off (session_replication_role = replica);
-- holes come from dogleg_card_compute(golfer, week, zone) as the owner.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.round(p_user uuid, p_created timestamptz, p_played date,
  p_holes int DEFAULT 18, p_total int DEFAULT 88, p_diff numeric DEFAULT 14.2,
  p_private boolean DEFAULT false, p_deleted boolean DEFAULT false, p_photo text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                             differential, is_private, is_deleted, photo_url, created_at)
  VALUES (p_user, 'Course', 'Club', p_played, p_total, p_holes, p_diff, p_private, p_deleted, p_photo, p_created)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.comment(p_user uuid, p_round uuid, p_at timestamptz, p_text text,
  p_deleted boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.comments (user_id, round_id, content, created_at, is_deleted)
  VALUES (p_user, p_round, p_text, p_at, p_deleted)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.hole(p_user uuid, p_week date, p_key text, p_tz text DEFAULT 'America/New_York')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT h FROM jsonb_array_elements(public.dogleg_card_compute(p_user, p_week, p_tz) -> 'holes') h
  WHERE h ->> 'key' = p_key
$$;
CREATE FUNCTION pg_temp.mark(p_user uuid, p_week date, p_key text, p_tz text DEFAULT 'America/New_York')
RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(pg_temp.hole(p_user, p_week, p_key, p_tz) ->> 'mark', '-')
$$;
CREATE FUNCTION pg_temp.who(p_user uuid, p_week date, p_key text) RETURNS text[]
LANGUAGE sql AS $$
  SELECT coalesce(array_agg(p.username ORDER BY i.o), '{}')
  FROM jsonb_array_elements_text(pg_temp.hole(p_user, p_week, p_key) -> 'ids') WITH ORDINALITY i(id, o)
  JOIN public.profiles p ON p.id = i.id::uuid
$$;

-- Welcomers (old accounts). Most cases get their own welcomer, so each
-- one's card shows exactly that case.
SELECT pg_temp.golfer(w || '@welcome.test', '2026-01-01')
FROM unnest(ARRAY['wb', 'w4', 'w4b', 'w5', 'w5b', 'w6', 'w6b', 'w6c', 'w7', 'w8', 'w9', 'w9b', 'w10',
                  'wpriv', 'wban', 'wnameless', 'wgg', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6']) w;
SELECT tests.user_id('wb@welcome.test') AS wb,
       tests.user_id('w4@welcome.test') AS w4,
       tests.user_id('w4b@welcome.test') AS w4b,
       tests.user_id('w5@welcome.test') AS w5,
       tests.user_id('w5b@welcome.test') AS w5b,
       tests.user_id('w6@welcome.test') AS w6,
       tests.user_id('w6b@welcome.test') AS w6b,
       tests.user_id('w6c@welcome.test') AS w6c,
       tests.user_id('w7@welcome.test') AS w7 \gset


-- ----------------------------------------------------------------------------
-- 1. Two new golfers: birdie (week of Jun 1)
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('n1@welcome.test', '2026-05-30') AS n1 \gset
SELECT pg_temp.golfer('n2@welcome.test', '2026-05-30') AS n2 \gset
SELECT pg_temp.round(:'n1', '2026-06-01 12:00-04', '2026-06-01') AS n1r1 \gset
SELECT pg_temp.round(:'n1', '2026-06-02 12:00-04', '2026-06-02') AS n1r2 \gset
SELECT pg_temp.round(:'n2', '2026-06-02 12:00-04', '2026-06-02') AS n2r1 \gset
SELECT pg_temp.comment(:'wb', :'n1r1', '2026-06-02 09:00-04', 'Welcome to Dogleg!');
SELECT pg_temp.comment(:'wb', :'n1r2', '2026-06-03 09:00-04', 'Another good one');   -- same golfer: still 1
SELECT pg_temp.comment(:'wb', :'n2r1', '2026-06-03 10:00-04', 'Welcome aboard');
SELECT tests.assert_eq(pg_temp.hole(:'wb', '2026-06-01', 'welcome') - 'ids',
  '{"key": "welcome", "mark": "birdie", "n": 2}'::jsonb, 'two new golfers welcomed: birdie');
SELECT tests.assert_eq(pg_temp.who(:'wb', '2026-06-01', 'welcome'), ARRAY['n1', 'n2'], '...n1 (once) and n2');
SELECT tests.assert_eq(pg_temp.mark(:'n1', '2026-06-01', 'welcome'), '-', 'being welcomed scores nothing for the new golfer');

-- A third new golfer: still a birdie (solo holes top out there). And the
-- solo holes together: -3 at most, which is never In the red
SELECT pg_temp.golfer('n3x@welcome.test', '2026-05-30') AS n3x \gset
SELECT pg_temp.comment(:'wb', pg_temp.round(:'n3x', '2026-06-03 12:00-04', '2026-06-03'),
                       '2026-06-03 13:00-04', 'Welcome welcome');
SELECT tests.assert_eq(pg_temp.hole(:'wb', '2026-06-01', 'welcome') - 'ids',
  '{"key": "welcome", "mark": "birdie", "n": 3}'::jsonb, 'three: still a birdie');
SELECT pg_temp.golfer(f || '@welcome.test', '2026-01-01') FROM unnest(ARRAY['f1', 'f2', 'f3']) f;
INSERT INTO public.follows (follower_id, following_id)
SELECT :'wb', tests.user_id(f || '@welcome.test') FROM unnest(ARRAY['f1', 'f2', 'f3']) f;
SELECT pg_temp.comment(:'wb', pg_temp.round(tests.user_id(f || '@welcome.test'), '2026-06-01 12:00-04', '2026-06-01'),
                       '2026-06-04 10:00-04', 'Nice shot out there')
FROM unnest(ARRAY['f1', 'f2', 'f3']) f;
SELECT pg_temp.round(:'wb', '2026-06-01 18:00-04', '2026-06-01', p_photo => 'https://x.test/wb.jpg');
SELECT tests.assert_eq(public.dogleg_card_compute(:'wb', '2026-06-01', 'America/New_York') - 'holes',
  '{"week_start": "2026-06-01", "winter": false, "thru": 3, "to_par": -3, "signed": true, "tier": "signed"}'::jsonb,
  'every solo hole at birdie: -3, signed, not in the red (that needs someone else)');


-- ----------------------------------------------------------------------------
-- 2. Only the first 3 rounds, within 30 days of joining
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('n3@welcome.test', '2026-05-20') AS n3 \gset
SELECT pg_temp.round(:'n3', '2026-05-21 12:00-04', '2026-05-21');
SELECT pg_temp.round(:'n3', '2026-05-22 12:00-04', '2026-05-22') AS n3r2 \gset
SELECT pg_temp.round(:'n3', '2026-05-23 12:00-04', '2026-05-23');
SELECT pg_temp.round(:'n3', '2026-06-01 12:00-04', '2026-06-01') AS n3r4 \gset
SELECT pg_temp.comment(:'w4', :'n3r4', '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w4', '2026-06-01', 'welcome'), '-', 'a new golfer''s 4th round: 0');
UPDATE public.rounds SET is_deleted = true WHERE id = :'n3r2';
SELECT tests.assert_eq(pg_temp.mark(:'w4', '2026-06-01', 'welcome'), 'par',
  'with one of the first three hidden, it is one of the first 3 that aren''t: par');
-- a private round is still one of the first 3 (it isn't hidden), but can't be welcomed itself
SELECT pg_temp.golfer('n3p@welcome.test', '2026-05-20') AS n3p \gset
SELECT pg_temp.round(:'n3p', '2026-05-21 12:00-04', '2026-05-21', p_private => true);
SELECT pg_temp.round(:'n3p', '2026-05-22 12:00-04', '2026-05-22');
SELECT pg_temp.round(:'n3p', '2026-05-23 12:00-04', '2026-05-23');
SELECT pg_temp.comment(:'w4b', pg_temp.round(:'n3p', '2026-06-01 12:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w4b', '2026-06-01', 'welcome'), '-',
  'a private first round still counts as one of the first 3, so the 4th is out');

-- 31 days after joining: 0; exactly 30: par
SELECT pg_temp.golfer('n4@welcome.test', '2026-05-01 10:00-04') AS n4 \gset
SELECT pg_temp.round(:'n4', '2026-06-01 10:01-04', '2026-06-01') AS n4r \gset
SELECT pg_temp.comment(:'w5', :'n4r', '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w5', '2026-06-01', 'welcome'), '-',
  'the round was posted more than 30 days after the account was created: 0');
SELECT pg_temp.golfer('n4b@welcome.test', '2026-05-02 10:00-04') AS n4b \gset
SELECT pg_temp.comment(:'w5b', pg_temp.round(:'n4b', '2026-06-01 10:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w5b', '2026-06-01', 'welcome'), 'par', 'exactly 30 days: par');


-- ----------------------------------------------------------------------------
-- 3. Only the first 5 commenters
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('n5@welcome.test', '2026-05-30') AS n5 \gset
SELECT pg_temp.round(:'n5', '2026-06-01 08:00-04', '2026-06-01') AS n5r \gset
SELECT pg_temp.comment(tests.user_id('o' || i || '@welcome.test'), :'n5r',
                       '2026-06-01 09:00-04'::timestamptz + i * interval '1 minute', 'Welcome to Dogleg!')
FROM generate_series(1, 5) i;
SELECT pg_temp.comment(:'w6', :'n5r', '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w6', '2026-06-01', 'welcome'), '-', 'the 6th commenter: 0');
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('o5@welcome.test'), '2026-06-01', 'welcome'), 'par', 'the 5th: par');

-- 4 others before (the golfer's own comment and a hidden one don't count): the 5th scores
SELECT pg_temp.golfer('n5b@welcome.test', '2026-05-30') AS n5b \gset
SELECT pg_temp.round(:'n5b', '2026-06-01 08:00-04', '2026-06-01') AS n5br \gset
SELECT pg_temp.comment(tests.user_id('o' || i || '@welcome.test'), :'n5br',
                       '2026-06-01 09:00-04'::timestamptz + i * interval '1 minute', 'Welcome to Dogleg!')
FROM generate_series(1, 4) i;
SELECT pg_temp.comment(:'n5b', :'n5br', '2026-06-01 09:30-04', 'Thanks all of you');
SELECT pg_temp.comment(tests.user_id('o6@welcome.test'), :'n5br', '2026-06-01 09:40-04', 'Welcome to Dogleg!',
                       p_deleted => true);
SELECT pg_temp.comment(:'w6b', :'n5br', '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w6b', '2026-06-01', 'welcome'), 'par',
  'four others before me (the golfer and a hidden comment don''t count): par');

-- A "gg" early doesn't keep a place: it is your first SCORING comment that counts
SELECT pg_temp.golfer('n5c@welcome.test', '2026-05-30') AS n5c \gset
SELECT pg_temp.round(:'n5c', '2026-06-01 08:00-04', '2026-06-01') AS n5cr \gset
SELECT pg_temp.comment(:'w6c', :'n5cr', '2026-06-01 08:30-04', 'gg');
SELECT pg_temp.comment(tests.user_id('o' || i || '@welcome.test'), :'n5cr',
                       '2026-06-01 09:00-04'::timestamptz + i * interval '1 minute', 'Welcome to Dogleg!')
FROM generate_series(1, 5) i;
SELECT pg_temp.comment(:'w6c', :'n5cr', '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w6c', '2026-06-01', 'welcome'), '-',
  'a "gg" before the others doesn''t make a later welcome one of the first 5');


-- ----------------------------------------------------------------------------
-- 4. Once ever per new golfer; reactions; look-back
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('n6@welcome.test', '2026-05-20') AS n6 \gset
SELECT pg_temp.round(:'n6', '2026-05-26 12:00-04', '2026-05-26') AS n6r1 \gset
SELECT pg_temp.round(:'n6', '2026-06-01 12:00-04', '2026-06-01') AS n6r2 \gset
SELECT pg_temp.comment(:'w7', :'n6r1', '2026-05-27 10:00-04', 'Welcome aboard friend');
SELECT pg_temp.comment(:'w7', :'n6r2', '2026-06-02 10:00-04', 'Another good one');
SELECT tests.assert_eq(pg_temp.mark(:'w7', '2026-05-25', 'welcome'), 'par', 'welcomed in the week of May 25: par');
SELECT tests.assert_eq(pg_temp.mark(:'w7', '2026-06-01', 'welcome'), '-',
  '...the same golfer the next week: 0 (each new golfer counts once, ever)');

-- reactions never count
SELECT pg_temp.golfer('n7@welcome.test', '2026-05-30') AS n7 \gset
SELECT pg_temp.round(:'n7', '2026-06-01 12:00-04', '2026-06-01') AS n7r \gset
INSERT INTO public.reactions (round_id, user_id, reaction_type, created_at)
VALUES (:'n7r', tests.user_id('w8@welcome.test'), 'fire', '2026-06-02 10:00-04');
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('w8@welcome.test'), '2026-06-01', 'welcome'), '-', 'a reaction: 0');

-- posted 8 days before my comment: 0; exactly 7 days: par
SELECT tests.user_id('w9@welcome.test') AS w9 \gset
SELECT tests.user_id('w9b@welcome.test') AS w9b \gset
SELECT pg_temp.golfer('n8@welcome.test', '2026-05-23') AS n8 \gset
SELECT pg_temp.comment(:'w9', pg_temp.round(:'n8', '2026-05-24 10:00-04', '2026-05-24'),
                       '2026-06-01 10:01-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w9', '2026-06-01', 'welcome'), '-', 'posted more than 7 days before my comment: 0');
SELECT pg_temp.golfer('n8b@welcome.test', '2026-05-23') AS n8b \gset
SELECT pg_temp.comment(:'w9b', pg_temp.round(:'n8b', '2026-05-26 10:00-04', '2026-05-26'),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w9b', '2026-06-01', 'welcome'), 'par', 'exactly 7 days: par');

-- winter rules (week of Dec 7 2026): 22 days back still counts
SELECT tests.user_id('w10@welcome.test') AS w10 \gset
SELECT pg_temp.golfer('n9@welcome.test', '2026-11-10') AS n9 \gset
SELECT pg_temp.comment(:'w10', pg_temp.round(:'n9', '2026-11-16 10:00-05', '2026-11-16'),
                       '2026-12-08 10:00-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w10', '2026-12-07', 'welcome'), 'par',
  'winter rules: a round posted 22 days before the comment counts');


-- ----------------------------------------------------------------------------
-- 5. Never: your own round, a private round, a banned or nameless golfer, "gg"
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('selfnew@welcome.test', '2026-05-30') AS selfnew \gset
SELECT pg_temp.comment(:'selfnew', pg_temp.round(:'selfnew', '2026-06-01 10:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'My very first round here');
SELECT tests.assert_eq(pg_temp.mark(:'selfnew', '2026-06-01', 'welcome'), '-', 'my own first round: 0');

SELECT pg_temp.golfer('npriv@welcome.test', '2026-05-30') AS npriv \gset
SELECT pg_temp.comment(tests.user_id('wpriv@welcome.test'),
                       pg_temp.round(:'npriv', '2026-06-01 10:00-04', '2026-06-01', p_private => true),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('wpriv@welcome.test'), '2026-06-01', 'welcome'), '-', 'a private round: 0');

SELECT pg_temp.golfer('nban@welcome.test', '2026-05-30') AS nban \gset
SELECT pg_temp.comment(tests.user_id('wban@welcome.test'), pg_temp.round(:'nban', '2026-06-01 10:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
UPDATE public.profiles SET is_banned = true WHERE id = :'nban';
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('wban@welcome.test'), '2026-06-01', 'welcome'), '-', 'a banned new golfer: 0');

SELECT pg_temp.golfer('nnameless@welcome.test', '2026-05-30') AS nnameless \gset
SELECT pg_temp.comment(tests.user_id('wnameless@welcome.test'),
                       pg_temp.round(:'nnameless', '2026-06-01 10:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'Welcome to Dogleg!');
UPDATE public.profiles SET username = NULL WHERE id = :'nnameless';
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('wnameless@welcome.test'), '2026-06-01', 'welcome'), '-',
  'a new golfer without a username: 0');

SELECT pg_temp.golfer('ngg@welcome.test', '2026-05-30') AS ngg \gset
SELECT pg_temp.comment(tests.user_id('wgg@welcome.test'), pg_temp.round(:'ngg', '2026-06-01 10:00-04', '2026-06-01'),
                       '2026-06-02 10:00-04', 'hi 👋👋');
SELECT tests.assert_eq(pg_temp.mark(tests.user_id('wgg@welcome.test'), '2026-06-01', 'welcome'), '-',
  '"hi 👋👋" (2 letters): 0');

-- The live card follows hidden content: hiding n2's round drops the birdie to par
UPDATE public.rounds SET is_deleted = true WHERE id = :'n2r1';
SELECT tests.assert_eq(pg_temp.who(:'wb', '2026-06-01', 'welcome'), ARRAY['n1', 'n3x'],
  'a hidden round drops out of the live card on the next read');


-- ----------------------------------------------------------------------------
-- 6. Once ever holds after a delete. A settled week stores who was welcomed
--    (welcome_ids, never shown), so deleting the comment that scored, or
--    the new golfer deleting and re-posting the round, doesn't make the
--    same golfer count again (winter weeks: a 30-day look-back)
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = jsonb_set(value, '{backfill_from}', '"2026-11-30"') WHERE key = 'weekly_card';
SELECT pg_temp.golfer('w11@welcome.test', '2026-01-01') AS w11 \gset
SELECT pg_temp.golfer('w12@welcome.test', '2026-01-01') AS w12 \gset
SELECT pg_temp.golfer('n10@welcome.test', '2026-12-01') AS n10 \gset
SELECT pg_temp.round(:'n10', '2026-12-02 12:00-05', '2026-12-02') AS n10r \gset
SELECT pg_temp.comment(:'w11', :'n10r', '2026-12-08 10:00-05', 'Welcome to Dogleg!') AS w11c \gset
SELECT public.dogleg_card_settle(:'w11', '2026-12-14 12:00-05');
SELECT tests.assert_eq(
  (SELECT welcomes || ' ' || (holes -> 3 ->> 'mark') FROM public.weekly_cards
   WHERE user_id = :'w11' AND week_start = '2026-12-07'), '1 par', 'welcomed n10 in the week of Dec 7 (settled)');
SELECT tests.assert_eq((SELECT welcome_ids FROM public.weekly_cards WHERE user_id = :'w11' AND week_start = '2026-12-07'),
  ARRAY[:'n10']::uuid[], '...the card remembers who');
SELECT tests.assert_false((SELECT holes::text FROM public.weekly_cards WHERE user_id = :'w11' AND week_start = '2026-12-07')
                          LIKE '%' || :'n10' || '%', '(the stored holes still hold counts only)');

-- I delete that comment and say hi again the next week
DELETE FROM public.comments WHERE id = :'w11c';
SELECT pg_temp.comment(:'w11', :'n10r', '2026-12-15 10:00-05', 'Welcome to Dogleg again!');
SELECT tests.assert_eq(pg_temp.mark(:'w11', '2026-12-14', 'welcome'), '-',
  'deleting the welcome that scored doesn''t let the same golfer count again');

-- n10 deletes the round (its comments go with it) and posts it again
DELETE FROM public.rounds WHERE id = :'n10r';
SELECT pg_temp.round(:'n10', '2026-12-16 12:00-05', '2026-12-16') AS n10r2 \gset
SELECT pg_temp.comment(:'w11', :'n10r2', '2026-12-17 10:00-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w11', '2026-12-14', 'welcome'), '-',
  '...nor does the new golfer deleting and re-posting the round');
SELECT pg_temp.comment(:'w12', :'n10r2', '2026-12-17 11:00-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'w12', '2026-12-14', 'welcome'), 'par',
  '(someone who never welcomed n10 can: the guard is per welcomer)');

-- a struck card still counts as the one
SELECT pg_temp.golfer('w13@welcome.test', '2026-01-01') AS w13 \gset
SELECT pg_temp.golfer('n11@welcome.test', '2026-12-01') AS n11 \gset
SELECT pg_temp.round(:'n11', '2026-12-02 12:00-05', '2026-12-02') AS n11r \gset
SELECT pg_temp.comment(:'w13', :'n11r', '2026-12-08 10:00-05', 'Welcome to Dogleg!') AS w13c \gset
SELECT public.dogleg_card_settle(:'w13', '2026-12-14 12:00-05');
UPDATE public.weekly_cards SET voided = true WHERE user_id = :'w13' AND week_start = '2026-12-07';
DELETE FROM public.comments WHERE id = :'w13c';
SELECT pg_temp.comment(:'w13', :'n11r', '2026-12-15 10:00-05', 'Welcome to Dogleg again!');
SELECT tests.assert_eq(pg_temp.mark(:'w13', '2026-12-14', 'welcome'), '-', '...even when that card was struck');


-- ----------------------------------------------------------------------------
-- 7. The "Say hi" hint only offers new golfers who would still count for
--    you: never one you welcomed this week, one you left a scoring comment
--    for before this week, or one an earlier card of yours welcomed (each
--    new golfer counts for you once, ever). One round per new golfer, so a
--    new golfer's first 3 rounds can't take every place.
--    Each case is its own week, so only its golfers are new enough to show.
--    dogleg_card_weekly(golfer, zone, now)
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.coded(p_user uuid, p_created timestamptz, p_code text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                             differential, created_at, short_code)
  VALUES (p_user, 'Course', 'Club', (p_created AT TIME ZONE 'America/New_York')::date, 88, 18, 14.2, p_created, p_code)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;
-- "<welcome mark> <n> / <hinted rounds>"
CREATE FUNCTION pg_temp.hint(p_user uuid, p_now timestamptz) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(h -> 'holes' -> 3 ->> 'mark', '-') || ' ' || (h -> 'holes' -> 3 ->> 'n') || ' / '
         || coalesce((SELECT string_agg(r ->> 'short_code', ' ' ORDER BY o)
                      FROM jsonb_array_elements(h -> 'hints' -> 'new_golfer_rounds') WITH ORDINALITY x(r, o)), '-')
  FROM (SELECT public.dogleg_card_weekly(p_user, 'America/New_York', p_now) AS h) x
$$;
SELECT pg_temp.golfer(w || '@welcome.test', '2026-01-01') FROM unnest(ARRAY['tom', 'eve', 'ann', 'zed', 'ivy']) w;
SELECT tests.user_id('tom@welcome.test') AS tom, tests.user_id('eve@welcome.test') AS eve,
       tests.user_id('ann@welcome.test') AS ann, tests.user_id('zed@welcome.test') AS zed,
       tests.user_id('ivy@welcome.test') AS ivy, tests.user_id('o1@welcome.test') AS o1,
       tests.user_id('o2@welcome.test') AS o2 \gset

-- a. Tom said hi on jake's first round last week. Jake's second round this
-- week has nobody on it yet, but jake can't count for Tom again; kim can
SELECT pg_temp.golfer('jake@welcome.test', '2026-09-01') AS jake \gset
SELECT pg_temp.golfer('kim@welcome.test', '2026-09-06') AS kim \gset
SELECT pg_temp.coded(:'jake', '2026-09-02 10:00-04', 'JAKE01') AS jake1 \gset
SELECT pg_temp.comment(:'tom', :'jake1', '2026-09-03 10:00-04', 'Welcome to Dogleg!');
SELECT pg_temp.coded(:'jake', '2026-09-08 10:00-04', 'JAKE02') AS jake2 \gset
SELECT pg_temp.coded(:'kim', '2026-09-08 09:00-04', 'KIM01') AS kim1 \gset
SELECT pg_temp.comment(:'o1', :'kim1', '2026-09-08 11:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-09-09 12:00-04'), '- 0 / JAKE02 KIM01',
  '(someone who never said hi to either sees both)');
SELECT tests.assert_eq(pg_temp.hint(:'tom', '2026-09-09 12:00-04'), '- 0 / KIM01',
  'a new golfer I said hi to before this week isn''t offered again');
SELECT pg_temp.comment(:'tom', :'jake2', '2026-09-09 12:30-04', 'Welcome back, nice round!');
SELECT tests.assert_eq(pg_temp.hint(:'tom', '2026-09-09 13:00-04'), '- 0 / KIM01',
  '(...because saying hi there again scores nothing)');
SELECT pg_temp.comment(:'tom', :'kim1', '2026-09-09 13:30-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'tom', '2026-09-09 14:00-04'), 'par 1 / -', 'following the hint scores');

-- b. Eve welcomed lou this week; lou's next round isn't offered (lou is
-- already counted), ned's is, though 2 golfers said hi there
SELECT pg_temp.golfer('lou@welcome.test', '2026-09-18') AS lou \gset
SELECT pg_temp.golfer('ned@welcome.test', '2026-09-18') AS ned \gset
SELECT pg_temp.coded(:'lou', '2026-09-21 10:00-04', 'LOU01') AS lou1 \gset
SELECT pg_temp.comment(:'eve', :'lou1', '2026-09-21 12:00-04', 'Welcome to Dogleg!');
SELECT pg_temp.coded(:'lou', '2026-09-23 08:00-04', 'LOU02');
SELECT pg_temp.coded(:'ned', '2026-09-22 08:00-04', 'NED01') AS ned1 \gset
SELECT pg_temp.comment(c, :'ned1', '2026-09-22 09:00-04', 'Welcome to Dogleg!') FROM unnest(ARRAY[:'o1', :'o2']::uuid[]) c;
SELECT tests.assert_eq(pg_temp.hint(:'eve', '2026-09-23 12:00-04'), 'par 1 / NED01',
  'a new golfer I already welcomed this week isn''t offered: only one who makes the birdie');
SELECT pg_temp.comment(:'eve', :'ned1', '2026-09-23 12:30-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'eve', '2026-09-23 13:00-04'), 'birdie 2 / -', '...and it does');

-- c. An earlier card of Ann's welcomed max (stored, the comment since
-- deleted): max's new round isn't offered to Ann
SELECT pg_temp.golfer('max@welcome.test', '2026-09-28') AS max \gset
SELECT pg_temp.coded(:'max', '2026-10-06 12:00-04', 'MAX02');
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed,
                                 tier, welcomes, welcome_ids)
VALUES (:'ann', '2026-09-28', 'America/New_York', 2026, 10, false, '[]', 1, 0, false, NULL, 1, ARRAY[:'max']::uuid[]);
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-10-07 12:00-04'), '- 0 / MAX02', '(offered to someone else)');
SELECT tests.assert_eq(pg_temp.hint(:'ann', '2026-10-07 12:00-04'), '- 0 / -',
  'a new golfer an earlier card of mine welcomed isn''t offered, even with the comment gone');

-- d. bo posted 3 rounds and nobody said hi: one place, his quietest and
-- newest round
SELECT pg_temp.golfer('bo@welcome.test', '2026-10-17') AS bo \gset
SELECT pg_temp.coded(:'bo', '2026-10-20 07:00-04', 'BO01');
SELECT pg_temp.coded(:'bo', '2026-10-20 08:30-04', 'BO02');
SELECT pg_temp.coded(:'bo', '2026-10-21 09:00-04', 'BO03');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-10-21 12:00-04'), '- 0 / BO03', 'one round per new golfer');

-- e. Ivy's comment this week on pip's 4th round didn't count (only the first
-- 3 do), so pip can still count for her, and is offered
SELECT pg_temp.golfer('pip@welcome.test', '2026-10-30') AS pip \gset
SELECT pg_temp.coded(:'pip', '2026-10-31 10:00-04', 'PIP01');
SELECT pg_temp.coded(:'pip', '2026-11-01 10:00-05', 'PIP02');
SELECT pg_temp.coded(:'pip', '2026-11-02 10:00-05', 'PIP03') AS pip3 \gset
SELECT pg_temp.comment(:'ivy', pg_temp.coded(:'pip', '2026-11-03 10:00-05', 'PIP04'), '2026-11-03 11:00-05',
                       'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'ivy', '2026-11-04 12:00-05'), '- 0 / PIP03',
  'a comment this week that didn''t count doesn''t rule the new golfer out');
SELECT pg_temp.comment(:'ivy', :'pip3', '2026-11-04 12:30-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'ivy', '2026-11-04 13:00-05'), 'par 1 / -', '...and saying hi there scores');

-- f. The hint's "fewer than 3 commenters" never offers a round where a
-- comment can't score: with first_commenters tuned down to 2, a round 2
-- golfers already said hi on isn't offered (a 3rd comment there scores
-- nothing), one with a single comment is
SELECT public.dogleg_card_rules()::text AS rules_before \gset
CREATE FUNCTION pg_temp.set_rules(p jsonb) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE format($q$CREATE OR REPLACE FUNCTION public.dogleg_card_rules() RETURNS jsonb
                    LANGUAGE sql IMMUTABLE SET search_path = public AS %L$q$, format('SELECT %L::jsonb', p));
END $f$;
SELECT pg_temp.golfer('quin@welcome.test', '2026-11-14') AS quin \gset
SELECT pg_temp.golfer('rae@welcome.test', '2026-11-14') AS rae \gset
SELECT pg_temp.coded(:'quin', '2026-11-16 10:00-05', 'QUIN01') AS quin1 \gset
SELECT pg_temp.coded(:'rae', '2026-11-16 11:00-05', 'RAE01') AS rae1 \gset
SELECT pg_temp.comment(c, :'quin1', '2026-11-16 12:00-05', 'Welcome to Dogleg!') FROM unnest(ARRAY[:'o1', :'o2']::uuid[]) c;
SELECT pg_temp.comment(:'o1', :'rae1', '2026-11-16 12:00-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-11-18 12:00-05'), '- 0 / RAE01 QUIN01',
  '(with the first 5 commenters scoring, both are offered)');
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"first_commenters": 2}');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-11-18 12:00-05'), '- 0 / RAE01',
  'only the first 2 score: a round 2 golfers said hi on isn''t offered');
SELECT pg_temp.comment(:'zed', :'quin1', '2026-11-18 12:30-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-11-18 13:00-05'), '- 0 / RAE01', '(...because saying hi there scores nothing)');
SELECT pg_temp.comment(:'zed', :'rae1', '2026-11-18 13:30-05', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.hint(:'zed', '2026-11-18 14:00-05'), 'par 1 / -', 'the one offered scores');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);
SELECT tests.assert_eq(public.dogleg_card_rules(), :'rules_before'::jsonb, '(the rules are back)');


-- ----------------------------------------------------------------------------
-- 8. Rounds entered after the fact (played more than 7 days before they
--    were posted, the rule round notifications use: dogleg_round_backdated)
--    are never one of a new golfer's first 3 rounds. They reached nobody's
--    notifications and sit weeks down every feed, so they score nothing and
--    are never offered; the rounds the golfer goes on to play and post take
--    the 3 places. Week of Aug 3 2026, its own week for the hint.
-- ----------------------------------------------------------------------------
CREATE FUNCTION pg_temp.coded_played(p_user uuid, p_created timestamptz, p_played date, p_code text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                             differential, created_at, short_code)
  VALUES (p_user, 'Course', 'Club', p_played, 88, 18, 14.2, p_created, p_code)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;
SELECT pg_temp.golfer(w || '@welcome.test', '2026-01-01')
FROM unnest(ARRAY['bd1', 'bd2', 'bd3', 'bd4', 'bd5', 'bd6', 'bd7']) w;
SELECT tests.user_id('bd1@welcome.test') AS bd1, tests.user_id('bd2@welcome.test') AS bd2,
       tests.user_id('bd3@welcome.test') AS bd3, tests.user_id('bd4@welcome.test') AS bd4,
       tests.user_id('bd5@welcome.test') AS bd5, tests.user_id('bd6@welcome.test') AS bd6,
       tests.user_id('bd7@welcome.test') AS bd7 \gset

-- cal joins on Aug 1 and types in 5 rounds from the summer on Aug 3
SELECT pg_temp.golfer('cal@welcome.test', '2026-08-01') AS cal \gset
SELECT pg_temp.coded_played(:'cal', '2026-08-03 09:00-04'::timestamptz + i * interval '1 minute', d, 'CALOLD' || i)
FROM unnest(ARRAY['2026-05-10', '2026-05-20', '2026-06-15', '2026-07-01', '2026-07-26']::date[]) WITH ORDINALITY u(d, i);
SELECT id AS cal_old1 FROM public.rounds WHERE short_code = 'CALOLD1' \gset
SELECT pg_temp.comment(:'bd1', :'cal_old1', '2026-08-03 12:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd1', '2026-08-03', 'welcome'), '-',
  'saying hi on the first round cal posted scores nothing: it was entered after the fact');
SELECT tests.assert_eq(pg_temp.hint(:'bd3', '2026-08-03 13:00-04'), '- 0 / -',
  'and none of the 5 is offered by "Say hi": they never took a new golfer''s place');

-- cal plays on Aug 4 and posts it: their first real round, a new golfer's round
SELECT pg_temp.coded_played(:'cal', '2026-08-04 18:00-04', '2026-08-04', 'CALNEW1') AS cal_new1 \gset
SELECT tests.assert_eq(pg_temp.hint(:'bd3', '2026-08-04 19:00-04'), '- 0 / CALNEW1',
  'the first round cal just played is offered');
SELECT pg_temp.comment(:'bd2', :'cal_new1', '2026-08-04 20:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd2', '2026-08-03', 'welcome'), 'par',
  '...and counts for Welcome Committee, though 5 rounds were posted before it');
SELECT tests.assert_eq(pg_temp.who(:'bd2', '2026-08-03', 'welcome'), ARRAY['cal'], '(cal)');
-- bd1's hello on the old round still scores nothing; a hello on the real one does
SELECT pg_temp.comment(:'bd1', :'cal_new1', '2026-08-04 21:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd1', '2026-08-03', 'welcome'), 'par',
  'the comment on the old round didn''t rule cal out for bd1 (it was this week and didn''t count)');

-- only real rounds take the 3 places: cal's 2nd and 3rd still count, the 4th doesn't
SELECT pg_temp.coded_played(:'cal', '2026-08-05 18:00-04', '2026-08-05', 'CALNEW2');
SELECT pg_temp.coded_played(:'cal', '2026-08-06 18:00-04', '2026-08-06', 'CALNEW3') AS cal_new3 \gset
SELECT pg_temp.coded_played(:'cal', '2026-08-07 18:00-04', '2026-08-07', 'CALNEW4') AS cal_new4 \gset
SELECT pg_temp.comment(:'bd4', :'cal_new3', '2026-08-07 19:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd4', '2026-08-03', 'welcome'), 'par',
  'cal''s 3rd real round (8th round posted) is still one of the first 3');
SELECT pg_temp.comment(:'bd5', :'cal_new4', '2026-08-07 19:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd5', '2026-08-03', 'welcome'), '-', '...the 4th real one is not');

-- the line is the notifications' line: played exactly 7 days before it was
-- posted is not "after the fact"
SELECT pg_temp.golfer('dee@welcome.test', '2026-08-01') AS dee \gset
SELECT pg_temp.comment(:'bd6', pg_temp.coded_played(:'dee', '2026-08-03 10:00-04', '2026-07-27', 'DEE01'),
                       '2026-08-03 11:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd6', '2026-08-03', 'welcome'), 'par', 'played exactly 7 days before posting: counts');
SELECT pg_temp.golfer('eli@welcome.test', '2026-08-01') AS eli \gset
SELECT pg_temp.comment(:'bd7', pg_temp.coded_played(:'eli', '2026-08-03 10:00-04', '2026-07-26', 'ELI01'),
                       '2026-08-03 11:00-04', 'Welcome to Dogleg!');
SELECT tests.assert_eq(pg_temp.mark(:'bd7', '2026-08-03', 'welcome'), '-', '8 days: entered after the fact, 0');
SELECT tests.assert_eq(
  public.dogleg_card_backdated((SELECT r FROM public.rounds r WHERE short_code = 'ELI01'))::text
  || ' ' || public.dogleg_card_backdated((SELECT r FROM public.rounds r WHERE short_code = 'DEE01'))::text,
  'true false', '(the card''s rule is the shared one)');
