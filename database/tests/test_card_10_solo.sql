-- ============================================================================
-- test_card_10_solo.sql — the Weekly Card's solo holes: 1 Tee It Up and
-- 2 Gallery (weekly_card.sql parts 3 and 4), and the comment helpers
-- ============================================================================
-- * Tee It Up counts COUNTING rounds POSTED this week: public, not hidden,
--   9 or 18 holes, played no more than 8 days before posting (or a day
--   after), not an 18 the stats engine rejected as a typo (45-160 with no
--   differential). Pending nines and a 165 count. A photo (added later too)
--   or rounds on 2 days makes a birdie; the same day twice is par. The week
--   is Monday 00:00 to Monday 00:00 in the golfer's zone, by created_at.
-- * Gallery counts different friends (golfers you follow) whose public,
--   visible round got a scoring comment (6+ letters, @mentions not
--   counted) from you this week, played no more than 10 days before the
--   comment (30 under winter rules). Never your own round, a banned golfer's
--   or a hidden comment; 10 comments on one friend = 1; 3 = birdie, no eagle.
--   Its hint (the "Comment" button) is the newest recent round of a friend
--   not cheered yet this week, so the comment it leads to can score.
-- Rows are written straight into the tables with triggers off
-- (session_replication_role = replica), so the test sets holes_played,
-- differential and created_at itself; holes are checked by calling
-- dogleg_card_compute(golfer, week, zone) as the owner.
-- ============================================================================

-- A golfer whose account was created at p_joined
CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

-- A round with exactly these computed values (triggers off)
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

-- One hole of a golfer's card for the week of p_week ('-' for blank)
CREATE FUNCTION pg_temp.hole(p_user uuid, p_week date, p_key text, p_tz text DEFAULT 'America/New_York')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT h FROM jsonb_array_elements(public.dogleg_card_compute(p_user, p_week, p_tz) -> 'holes') h
  WHERE h ->> 'key' = p_key
$$;
CREATE FUNCTION pg_temp.mark(p_user uuid, p_week date, p_key text, p_tz text DEFAULT 'America/New_York')
RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(pg_temp.hole(p_user, p_week, p_key, p_tz) ->> 'mark', '-')
$$;
CREATE FUNCTION pg_temp.n(p_user uuid, p_week date, p_key text, p_tz text DEFAULT 'America/New_York')
RETURNS int LANGUAGE sql AS $$
  SELECT (pg_temp.hole(p_user, p_week, p_key, p_tz) ->> 'n')::int
$$;


-- ----------------------------------------------------------------------------
-- 0. The helpers: letters, mentions, weeks, winter
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.dogleg_card_letters('Nice shot'), 8, '"Nice shot": 8 letters');
SELECT tests.assert_eq(public.dogleg_card_letters('Heater 🔥'), 6, '"Heater 🔥": 6 letters (scores)');
SELECT tests.assert_eq(public.dogleg_card_letters('gg'), 2, '"gg": 2');
SELECT tests.assert_eq(public.dogleg_card_letters('Wow!!'), 3, '"Wow!!": 3');
SELECT tests.assert_eq(public.dogleg_card_letters('🔥🔥🔥 100%'), 0, 'emoji, digits and punctuation are not letters');
SELECT tests.assert_eq(public.dogleg_card_letters('@mike_b @sara nice'), 4, '@mentions are taken out');
SELECT tests.assert_eq(public.dogleg_card_letters('me@gmail.com'), 10, 'an email address is not a mention');
SELECT tests.assert_eq(public.dogleg_card_letters('@abcdefghijklmnopqrstu hi'), 23,
  'a 21-letter "@name" is not a mention (same rule as the mention notifications)');
SELECT tests.assert_eq(public.dogleg_card_letters(NULL), 0, 'no text: 0');

SELECT tests.assert_true(public.dogleg_card_mentions('@Mark nice round', 'mark'), 'a mention, whatever the case');
SELECT tests.assert_true(public.dogleg_card_mentions('great putt, @mark!', 'mark'), 'after punctuation');
SELECT tests.assert_false(public.dogleg_card_mentions('@marky nice', 'mark'), 'a longer name is someone else');
SELECT tests.assert_false(public.dogleg_card_mentions('mail me@mark.com', 'mark'), 'an email address');
SELECT tests.assert_false(public.dogleg_card_mentions('@ab hi', 'ab'), 'a name too short to mention');
SELECT tests.assert_false(public.dogleg_card_mentions('@m.rk hi', 'm.rk'), 'a name that isn''t a username');
SELECT tests.assert_false(public.dogleg_card_mentions('@mark', NULL), 'no username');

SELECT tests.assert_eq(public.dogleg_card_week_of('2026-06-01 03:59:59+00', 'America/New_York'), '2026-05-25'::date,
  'Sunday 23:59:59 in New York is still the week before');
SELECT tests.assert_eq(public.dogleg_card_week_of('2026-06-01 04:00:00+00', 'America/New_York'), '2026-06-01'::date,
  'Monday 00:00 in New York starts the week');
SELECT tests.assert_eq(public.dogleg_card_week_of('2026-11-02 04:30:00+00', 'America/New_York'), '2026-10-26'::date,
  'the Sunday the clocks went back: 23:30 EST is still the old week');
SELECT tests.assert_eq(public.dogleg_card_week_of('2026-11-02 05:00:00+00', 'America/New_York'), '2026-11-02'::date,
  '...and 00:00 Monday (EST) the new one');
SELECT tests.assert_eq(public.dogleg_card_zone('Mars/Olympus'), 'America/New_York', 'not a zone: New York');
SELECT tests.assert_eq(public.dogleg_card_zone('UTC+3'), 'America/New_York', 'not a zone name: New York');
SELECT tests.assert_eq(public.dogleg_card_zone(NULL), 'America/New_York', 'no zone: New York');
SELECT tests.assert_eq(public.dogleg_card_zone('Asia/Kolkata'), 'Asia/Kolkata', 'a real zone');
SELECT tests.assert_true(public.dogleg_card_winter('2026-11-30'), 'Nov 30 - Dec 6 2026 (Thursday Dec 3): winter rules');
SELECT tests.assert_false(public.dogleg_card_winter('2026-11-23'), 'Nov 23 - 29 (Thursday Nov 26): not winter');
SELECT tests.assert_true(public.dogleg_card_winter('2027-02-22'), 'Feb 22 - 28 2027: winter');
SELECT tests.assert_false(public.dogleg_card_winter('2027-03-01'), 'Mar 1 - 7 2027: not winter');


-- ----------------------------------------------------------------------------
-- 1. Tee It Up (one case per week, all New York)
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('tee@card.test', '2026-01-01') AS tee \gset
SELECT pg_temp.golfer('tee2@card.test', '2026-01-01') AS tee2 \gset
SELECT pg_temp.golfer('scratch@card.test', '2026-01-01') AS scratch \gset
SELECT pg_temp.golfer('banned@card.test', '2026-01-01') AS banned \gset

-- private, hidden, played 9 days before posting
SELECT pg_temp.round(:'tee', '2026-06-02 10:00-04', '2026-06-01', p_private => true);
SELECT pg_temp.round(:'tee', '2026-06-09 10:00-04', '2026-06-08', p_deleted => true);
SELECT pg_temp.round(:'tee', '2026-06-16 10:00-04', '2026-06-07');
-- played 8 days before posting: still counts
SELECT pg_temp.round(:'tee', '2026-06-23 10:00-04', '2026-06-15');
-- a 12-hole partial; an 18 the engine rejected (72, no differential)
SELECT pg_temp.round(:'tee', '2026-06-30 10:00-04', '2026-06-29', p_holes => 12, p_total => 50);
SELECT pg_temp.round(:'tee', '2026-07-07 10:00-04', '2026-07-06', p_total => 72, p_diff => NULL);
-- a nine waiting to be paired (no differential yet); a 165 (no differential)
SELECT pg_temp.round(:'tee', '2026-07-14 10:00-04', '2026-07-13', p_holes => 9, p_total => 44, p_diff => NULL);
SELECT pg_temp.round(:'tee', '2026-07-21 10:00-04', '2026-07-20', p_total => 165, p_diff => NULL);
-- with a photo; a "photo" that is only spaces
SELECT pg_temp.round(:'tee', '2026-07-28 10:00-04', '2026-07-27', p_photo => 'https://x.test/p.jpg');
SELECT pg_temp.round(:'tee', '2026-08-25 10:00-04', '2026-08-24', p_photo => '   ');
-- two days: Sunday's round posted on Monday, and Tuesday's
SELECT pg_temp.round(:'tee', '2026-08-03 09:00-04', '2026-08-02');
SELECT pg_temp.round(:'tee', '2026-08-04 18:00-04', '2026-08-04');
-- the same day twice
SELECT pg_temp.round(:'tee', '2026-08-11 09:00-04', '2026-08-10');
SELECT pg_temp.round(:'tee', '2026-08-11 18:00-04', '2026-08-10');
-- a 118, and someone else's 72 the same week
SELECT pg_temp.round(:'tee', '2026-08-18 10:00-04', '2026-08-17', p_total => 118, p_diff => 40.1);
SELECT pg_temp.round(:'scratch', '2026-08-18 10:00-04', '2026-08-17', p_total => 72, p_diff => 0.4);
-- a day after posting counts, two days doesn't
SELECT pg_temp.round(:'tee', '2026-09-08 10:00-04', '2026-09-09');
SELECT pg_temp.round(:'tee', '2026-09-15 10:00-04', '2026-09-17');
-- a photo added later in the week
SELECT pg_temp.round(:'tee', '2026-08-31 10:00-04', '2026-08-31') AS later_photo \gset
-- a banned golfer's perfectly good round
SELECT pg_temp.round(:'banned', '2026-06-02 10:00-04', '2026-06-01', p_photo => 'https://x.test/b.jpg');
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';

SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-06-01', 'tee'), '-', 'a private round never counts (not even your own)');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-06-08', 'tee'), '-', 'a hidden round');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-06-15', 'tee'), '-', 'played 9 days before it was posted');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-06-22', 'tee'), 'par', 'played 8 days before: par');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-06-29', 'tee'), '-', 'a 12-hole partial');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-07-06', 'tee'), '-', 'an 18 the stats engine threw out as a typo');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-07-13', 'tee'), 'par', 'a nine waiting to be paired counts');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-07-20', 'tee'), 'par', 'a 165 counts');
SELECT tests.assert_eq(pg_temp.hole(:'tee', '2026-07-27', 'tee') - 'ids',
  '{"key": "tee", "mark": "birdie", "n": 1, "days": 1, "photo": true}'::jsonb, 'a photo: birdie');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-08-24', 'tee'), 'par', 'a blank photo is no photo');
SELECT tests.assert_eq(pg_temp.hole(:'tee', '2026-08-03', 'tee'),
  '{"key": "tee", "mark": "birdie", "n": 2, "days": 2, "photo": false}'::jsonb,
  'rounds on 2 days: birdie (a Sunday round posted Monday counts on the new week)');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-07-27', 'tee'), 'birdie', '(...and not on the week it was played)');
SELECT tests.assert_eq(pg_temp.hole(:'tee', '2026-08-10', 'tee'),
  '{"key": "tee", "mark": "par", "n": 2, "days": 1, "photo": false}'::jsonb, 'the same day twice: par');
SELECT tests.assert_eq(pg_temp.hole(:'tee', '2026-08-17', 'tee'), pg_temp.hole(:'scratch', '2026-08-17', 'tee'),
  'a 118 scores exactly what a 72 does');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-09-07', 'tee'), 'par', 'played the day after posting (a zone ahead)');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-09-14', 'tee'), '-', 'played 2 days after posting');
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-08-31', 'tee'), 'par', 'no photo yet: par');
UPDATE public.rounds SET photo_url = 'https://x.test/late.jpg' WHERE id = :'later_photo';
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-08-31', 'tee'), 'birdie', 'the photo added later: birdie on the next read');
UPDATE public.rounds SET is_private = true WHERE id = :'later_photo';
SELECT tests.assert_eq(pg_temp.mark(:'tee', '2026-08-31', 'tee'), '-', 'made private: gone on the next read');

SELECT tests.assert_eq(public.dogleg_card_compute(:'banned', '2026-06-01', 'America/New_York') ->> 'thru', '0',
  'a banned golfer''s card is blank');
SELECT tests.assert_eq(pg_temp.n(:'banned', '2026-06-01', 'tee'), 0, '...even with a good round');

-- The week is by when it was POSTED, Monday 00:00 to Monday 00:00 in the zone
SELECT pg_temp.round(:'tee2', '2026-06-01 03:59:59+00', '2026-05-31');   -- Sunday 23:59:59 in New York
SELECT pg_temp.round(:'tee2', '2026-06-08 04:00:00+00', '2026-06-07');   -- Monday 00:00 in New York
SELECT tests.assert_eq(pg_temp.mark(:'tee2', '2026-06-01', 'tee'), '-', 'posted just before and just after the week: blank');
SELECT tests.assert_eq(pg_temp.mark(:'tee2', '2026-05-25', 'tee'), 'par', 'Sunday night counts on that week');
SELECT tests.assert_eq(pg_temp.mark(:'tee2', '2026-06-08', 'tee'), 'par', 'Monday 00:00 counts on the new week');
SELECT tests.assert_eq(pg_temp.mark(:'tee2', '2026-06-01', 'tee', 'Europe/London'), 'par',
  'in London the Sunday-night (New York) round is already Monday');
SELECT tests.assert_eq(pg_temp.mark(:'tee2', '2026-06-01', 'tee', 'Pacific/Kiritimati'), 'par',
  'Kiritimati (+14): the same round is in its week of Jun 1 too');


-- ----------------------------------------------------------------------------
-- 2. Gallery
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('fan@card.test', '2026-01-01') AS fan \gset
SELECT pg_temp.golfer('f1@card.test', '2026-01-01') AS f1 \gset
SELECT pg_temp.golfer('f2@card.test', '2026-01-01') AS f2 \gset
SELECT pg_temp.golfer('f3@card.test', '2026-01-01') AS f3 \gset
SELECT pg_temp.golfer('f4@card.test', '2026-01-01') AS f4 \gset
SELECT pg_temp.golfer('fbanned@card.test', '2026-01-01') AS fbanned \gset
SELECT pg_temp.golfer('stranger@card.test', '2026-01-01') AS stranger \gset
INSERT INTO public.follows (follower_id, following_id) VALUES
  (:'fan', :'f1'), (:'fan', :'f2'), (:'fan', :'f3'), (:'fan', :'f4'), (:'fan', :'fbanned'), (:'fan', :'fan');

-- week of Jun 1: a stranger's round, and my own round (I follow myself)
SELECT pg_temp.round(:'stranger', '2026-06-01 12:00-04', '2026-06-01') AS r_stranger \gset
SELECT pg_temp.round(:'fan', '2026-06-01 12:00-04', '2026-06-01') AS r_own \gset
SELECT pg_temp.comment(:'fan', :'r_stranger', '2026-06-02 10:00-04', 'Great round mate');
SELECT pg_temp.comment(:'fan', :'r_own', '2026-06-02 10:00-04', 'Thanks for looking everyone');
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-06-01', 'gallery'), '-', 'a golfer I don''t follow, and my own round: 0');

-- week of Jun 8: comments without 6 letters
SELECT pg_temp.round(:'f1', '2026-06-08 12:00-04', '2026-06-08') AS r_f1a \gset
SELECT pg_temp.comment(:'fan', :'r_f1a', '2026-06-09 10:00-04', 'gg');
SELECT pg_temp.comment(:'fan', :'r_f1a', '2026-06-09 10:01-04', '🔥🔥🔥');
SELECT pg_temp.comment(:'fan', :'r_f1a', '2026-06-09 10:02-04', 'Wow!!');
SELECT pg_temp.comment(:'fan', :'r_f1a', '2026-06-09 10:03-04', 'Great');
SELECT pg_temp.comment(:'fan', :'r_f1a', '2026-06-09 10:04-04', '@someone hi 😀');
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-06-08', 'gallery'), '-', '"gg", emoji, "Wow", 5 letters, a mention + "hi": 0');
SELECT tests.assert_eq(public.dogleg_card_compute(:'fan', '2026-06-08', 'America/New_York') ->> 'thru', '0',
  '(non-scoring comments still post, they just don''t score)');

-- week of Jun 15: a hidden comment
SELECT pg_temp.round(:'f1', '2026-06-15 12:00-04', '2026-06-15') AS r_f1b \gset
SELECT pg_temp.comment(:'fan', :'r_f1b', '2026-06-16 10:00-04', 'Lovely round today', p_deleted => true);
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-06-15', 'gallery'), '-', 'a hidden comment: 0');

-- week of Jun 22: a friend's private round, a banned friend's round
SELECT pg_temp.round(:'f1', '2026-06-22 12:00-04', '2026-06-22', p_private => true) AS r_f1p \gset
SELECT pg_temp.round(:'fbanned', '2026-06-22 12:00-04', '2026-06-22') AS r_fb \gset
SELECT pg_temp.comment(:'fan', :'r_f1p', '2026-06-23 10:00-04', 'Lovely round today');
SELECT pg_temp.comment(:'fan', :'r_fb', '2026-06-23 10:00-04', 'Lovely round today');
UPDATE public.profiles SET is_banned = true WHERE id = :'fbanned';
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-06-22', 'gallery'), '-', 'a private round, a banned golfer''s round: 0');

-- week of Jun 29: a round played 11 days before the comment
SELECT pg_temp.round(:'f1', '2026-06-20 12:00-04', '2026-06-19') AS r_f1old \gset
SELECT pg_temp.comment(:'fan', :'r_f1old', '2026-06-30 10:00-04', 'Catching up on this one');
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-06-29', 'gallery'), '-', 'played 11 days before the comment: 0');

-- week of Jul 6: exactly 10 days (by the comment's local date)
SELECT pg_temp.round(:'f1', '2026-06-28 12:00-04', '2026-06-27') AS r_f1ten \gset
SELECT pg_temp.comment(:'fan', :'r_f1ten', '2026-07-07 23:30-04', 'Catching up on this one');
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-07-06', 'gallery'), 'par',
  'played 10 days before the comment''s local date: par (it is already Jul 8 in UTC)');

-- winter (week of Dec 7 2026, Thursday Dec 10): 25 days back counts
SELECT pg_temp.round(:'f1', '2026-11-16 12:00-05', '2026-11-15') AS r_f1w \gset
SELECT pg_temp.comment(:'fan', :'r_f1w', '2026-12-10 10:00-05', 'Catching up on this one');
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-12-07', 'gallery'), 'par', 'winter rules: a 25-day-old round counts');

-- week of Jul 13: ten comments on one friend's rounds
SELECT pg_temp.round(:'f1', '2026-07-13 12:00-04', '2026-07-13') AS r_f1c \gset
SELECT pg_temp.round(:'f1', '2026-07-15 12:00-04', '2026-07-15') AS r_f1d \gset
SELECT pg_temp.comment(:'fan', CASE WHEN i <= 5 THEN :'r_f1c'::uuid ELSE :'r_f1d'::uuid END,
                       '2026-07-16 10:00-04'::timestamptz + i * interval '1 minute',
                       CASE WHEN i = 1 THEN 'Heater 🔥' ELSE 'Nice shot number ' || i END)
FROM generate_series(1, 10) i;
SELECT tests.assert_eq(pg_temp.hole(:'fan', '2026-07-13', 'gallery') - 'ids', '{"key": "gallery", "mark": "par", "n": 1}'::jsonb,
  'ten comments on one friend: 1 friend, par');

-- week of Jul 20: three friends; week of Jul 27: four
SELECT pg_temp.comment(:'fan', pg_temp.round(f, '2026-07-20 12:00-04', '2026-07-20'), '2026-07-21 10:00-04', 'Nice shot out there')
FROM unnest(ARRAY[:'f1', :'f2', :'f3']::uuid[]) f;
SELECT tests.assert_eq(pg_temp.hole(:'fan', '2026-07-20', 'gallery') - 'ids', '{"key": "gallery", "mark": "birdie", "n": 3}'::jsonb,
  'three friends: birdie');
SELECT pg_temp.comment(:'fan', pg_temp.round(f, '2026-07-27 12:00-04', '2026-07-27'), '2026-07-28 10:00-04', 'Nice shot out there')
FROM unnest(ARRAY[:'f1', :'f2', :'f3', :'f4']::uuid[]) f;
SELECT tests.assert_eq(pg_temp.hole(:'fan', '2026-07-27', 'gallery') - 'ids', '{"key": "gallery", "mark": "birdie", "n": 4}'::jsonb,
  'four friends: still a birdie (solo holes have no eagle)');
SELECT tests.assert_eq(pg_temp.mark(:'f1', '2026-07-27', 'gallery'), '-', 'being commented on scores nothing for the golfer');

-- The solo holes add up to -3 at most: a photo round, 3 friends... (Welcome
-- adds the third stroke; see test_card_30_welcome.sql)
SELECT pg_temp.round(:'fan', '2026-07-20 15:00-04', '2026-07-19', p_photo => 'https://x.test/f.jpg');
SELECT tests.assert_eq(public.dogleg_card_compute(:'fan', '2026-07-20', 'America/New_York') - 'holes',
  '{"week_start": "2026-07-20", "winter": false, "thru": 2, "to_par": -2, "signed": false, "tier": null}'::jsonb,
  'tee birdie + gallery birdie: -2 thru 2, not signed (3 holes sign a card in season)');

-- A friend is someone you follow NOW
DELETE FROM public.follows WHERE follower_id = :'fan' AND following_id = :'f1';
SELECT tests.assert_eq(pg_temp.mark(:'fan', '2026-07-13', 'gallery'), '-', 'unfollowed: no longer a friend on the live card');


-- ----------------------------------------------------------------------------
-- The Gallery hint (the row's "Comment" button) points at a friend who would
-- raise the count: Gallery counts different friends, so a friend already
-- cheered this week is skipped. With nobody cheered yet it is simply the
-- newest friend's round you haven't commented on.
-- dogleg_card_weekly(golfer, zone, now), week of Aug 31 2026
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('eve@card.test', '2026-01-01') AS eve \gset
SELECT pg_temp.golfer('mike@card.test', '2026-01-01') AS mike \gset
SELECT pg_temp.golfer('sara@card.test', '2026-01-01') AS sara \gset
SELECT pg_temp.golfer('jen@card.test', '2026-01-01') AS jen \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'eve', :'mike'), (:'eve', :'sara'), (:'eve', :'jen');
SELECT pg_temp.round(:'jen', '2026-08-29 12:00-04', '2026-08-29') AS jen1 \gset
SELECT pg_temp.round(:'mike', '2026-08-31 09:00-04', '2026-08-31') AS mike1 \gset
SELECT pg_temp.round(:'sara', '2026-08-31 10:00-04', '2026-08-31') AS sara1 \gset
SELECT pg_temp.round(:'mike', '2026-09-01 18:00-04', '2026-09-01') AS mike2 \gset
CREATE FUNCTION pg_temp.gallery_hint(p_user uuid, p_now timestamptz) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce((h -> 'hints' -> 'friend_round' ->> 'username') || ' ' || (h -> 'hints' -> 'friend_round' ->> 'round_id'), '-')
         || ' / ' || coalesce(h -> 'holes' -> 1 ->> 'mark', '-') || ' ' || (h -> 'holes' -> 1 ->> 'n')
  FROM (SELECT public.dogleg_card_weekly(p_user, 'America/New_York', p_now) AS h) x
$$;

SELECT tests.assert_eq(pg_temp.gallery_hint(:'eve', '2026-09-02 12:00-04'), 'mike ' || :'mike2' || ' / - 0',
  'nobody cheered yet: the newest friend''s round');
SELECT pg_temp.comment(:'eve', :'mike1', '2026-08-31 20:00-04', 'Great round mate');
SELECT tests.assert_eq(pg_temp.gallery_hint(:'eve', '2026-09-02 12:00-04'), 'sara ' || :'sara1' || ' / par 1',
  'mike already cheered this week: his newer round is skipped for a friend who would count');
SELECT pg_temp.comment(:'eve', :'sara1', '2026-09-02 12:30-04', 'Lovely stuff out there');
SELECT tests.assert_eq(pg_temp.gallery_hint(:'eve', '2026-09-02 13:00-04'), 'jen ' || :'jen1' || ' / par 2',
  '...then jen (an older round, still within 10 days)');
SELECT pg_temp.comment(:'eve', :'jen1', '2026-09-02 13:30-04', 'Lovely stuff out there');
SELECT tests.assert_eq(pg_temp.gallery_hint(:'eve', '2026-09-02 14:00-04'), '- / birdie 3',
  'every friend with a recent round already counts: no hint, rather than a comment that can''t score');
-- A comment last week doesn't count this week: mike is a new friend again
SELECT tests.assert_eq(pg_temp.gallery_hint(:'eve', '2026-09-07 12:00-04'), 'mike ' || :'mike2' || ' / - 0',
  'next week every friend counts again');

-- ----------------------------------------------------------------------------
-- The card sends the app every number its copy uses (sign, red and gold bars,
-- and each hole's birdie/eagle counts), so a tune of dogleg_card_rules()
-- shows up in the app's text too, and how many days after a game its round
-- may be posted (the post-round screen's "can this round count?"). Winter
-- weeks send the winter sign count.
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  public.dogleg_card_weekly(:'eve', 'America/New_York', '2026-09-02 12:00-04') -> 'rules',
  '{"sign_needed":3,"sign_needed_winter":2,"red_at":-4,"lights_out_at":-6,"gallery_birdie":3,"answers_birdie":2,
    "answers_eagle":3,"welcome_birdie":2,"partners_birdie":2,"partners_eagle":3,"posted_within_days":8}'::jsonb,
  'rules: every bar the app shows');
SELECT tests.assert_eq(
  (public.dogleg_card_weekly(:'eve', 'America/New_York', '2026-12-09 12:00-05') -> 'rules' ->> 'sign_needed')::int, 2,
  'rules: 2 holes sign a winter card');

