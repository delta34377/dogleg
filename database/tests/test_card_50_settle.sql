-- ============================================================================
-- test_card_50_settle.sql — tiers, seasons, settling finished weeks, the
-- zone lock, last week's news, the launch settings and the kill switch
-- (weekly_card.sql parts 1, 5 and 6)
-- ============================================================================
-- * Tiers: -3 is "signed", -4 and -5 "In the red", -6 or better "Lights
--   out"; 3 holes sign a card in season, 2 under winter rules. Titles at 3,
--   10 and 20 cards in the red.
-- * Winter rules and the season follow each week's Thursday: the week of
--   Dec 28 2026 is season 2026, month 12.
-- * Settling stores every ended week once (empty ones too), from the latest
--   of backfill_from, the week the account was created, 26 weeks back and
--   the week after the last settled one. Settling twice changes nothing.
--   Other people's reads (p_last_only) store only last week and never touch
--   weekly_card_state. Struck (voided) cards are left out of every read.
-- * The zone is locked for the week: a new zone mid-week is ignored and
--   adopted at the next week (moving west, at the first read after Monday
--   00:00 in the new zone, even if the first read of the week came before
--   that, on Sunday evening there); a week settled in one zone and the
--   next week in another are contiguous (nothing counts twice, nothing is
--   lost).
-- * Last week's news: a title, a bag tag (the card that reached the
--   month's count), a card PR. Friends in the red.
-- * A tune of the title or bag-tag numbers re-grades the season under way;
--   a season that has ended keeps the numbers it ended with (stored by the
--   first read of the next season), so its titles, tags and reveal stay.
-- * Re-running the file keeps the launch settings; the kill switch turns
--   every read off.
-- The internal functions take the time as a parameter (p_now), so the test
-- travels in time; rows are written with triggers off where it needs exact
-- created_at values.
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

CREATE FUNCTION pg_temp.comment(p_user uuid, p_round uuid, p_at timestamptz, p_text text)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.comments (user_id, round_id, content, created_at) VALUES (p_user, p_round, p_text, p_at)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;

-- A stored card with this score (six blank holes; only the totals matter here)
CREATE FUNCTION pg_temp.card(p_user uuid, p_week date, p_to_par int, p_signed boolean DEFAULT true)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed, tier)
  VALUES (p_user, p_week, 'America/New_York', extract(year FROM p_week + 3), extract(month FROM p_week + 3),
          public.dogleg_card_winter(p_week),
          (SELECT jsonb_agg(jsonb_build_object('key', k, 'mark', NULL, 'n', 0) ORDER BY o)
           FROM unnest(ARRAY['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']) WITH ORDINALITY u(k, o)),
          CASE WHEN p_signed THEN 4 ELSE 1 END, p_to_par, p_signed, public.dogleg_card_tier(p_to_par, p_signed))
$$;

-- Weeks stored for a golfer, oldest first
CREATE FUNCTION pg_temp.weeks(p_user uuid) RETURNS date[] LANGUAGE sql AS $$
  SELECT coalesce(array_agg(week_start ORDER BY week_start), '{}') FROM public.weekly_cards WHERE user_id = p_user
$$;

CREATE FUNCTION pg_temp.set_backfill(p_date date) RETURNS void LANGUAGE sql AS $$
  UPDATE public.app_settings SET value = jsonb_set(value, '{backfill_from}', to_jsonb(p_date::text))
  WHERE key = 'weekly_card'
$$;


-- ----------------------------------------------------------------------------
-- 1. Tiers, titles, the next mark, signing
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.dogleg_card_tier(0, true), 'signed', 'E, signed: "Card signed"');
SELECT tests.assert_eq(public.dogleg_card_tier(-3, true), 'signed', '-3: signed');
SELECT tests.assert_eq(public.dogleg_card_tier(-4, true), 'red', '-4: in the red');
SELECT tests.assert_eq(public.dogleg_card_tier(-5, true), 'red', '-5: in the red');
SELECT tests.assert_eq(public.dogleg_card_tier(-6, true), 'lights_out', '-6: Lights out');
SELECT tests.assert_eq(public.dogleg_card_tier(-9, true), 'lights_out', '-9: Lights out');
SELECT tests.assert_null(public.dogleg_card_tier(-6, false), 'unsigned: no tier');
SELECT tests.assert_null(public.dogleg_card_title(2), '2 in the red: no title');
SELECT tests.assert_eq(public.dogleg_card_title(3), 'regular', '3: Regular');
SELECT tests.assert_eq(public.dogleg_card_title(9), 'regular', '9: Regular');
SELECT tests.assert_eq(public.dogleg_card_title(10), 'club_captain', '10: Club Captain');
SELECT tests.assert_eq(public.dogleg_card_title(20), 'clubhouse_legend', '20: Clubhouse Legend');
SELECT tests.assert_eq(public.dogleg_card_strokes('ace') + public.dogleg_card_strokes('eagle')
                       + public.dogleg_card_strokes('birdie') + public.dogleg_card_strokes('par')
                       + public.dogleg_card_strokes(NULL), -5, 'strokes: ace -2, eagle -2, birdie -1, par 0, blank 0');
SELECT tests.assert_eq(public.dogleg_card_next('tee', NULL, 0), '{"mark": "par", "need": 1}'::jsonb, 'blank: par next');
SELECT tests.assert_eq(public.dogleg_card_next('tee', 'par', 1), '{"mark": "birdie", "need": 1}'::jsonb, 'tee: par -> birdie');
SELECT tests.assert_eq(public.dogleg_card_next('gallery', 'par', 1), '{"mark": "birdie", "need": 2}'::jsonb,
  'gallery: 2 more friends for a birdie');
SELECT tests.assert_eq(public.dogleg_card_next('answers', 'par', 1), '{"mark": "birdie", "need": 1}'::jsonb, 'answers: par -> birdie');
SELECT tests.assert_eq(public.dogleg_card_next('partners', 'birdie', 2), '{"mark": "eagle", "need": 1}'::jsonb,
  'partners: birdie -> eagle');
SELECT tests.assert_eq(public.dogleg_card_next('welcome', 'par', 1), '{"mark": "birdie", "need": 1}'::jsonb, 'welcome: par -> birdie');
SELECT tests.assert_eq(public.dogleg_card_next('friend', 'par', 1), '{"mark": "ace", "need": 1}'::jsonb, 'friend: par -> ace');
SELECT tests.assert_null(public.dogleg_card_next('welcome', 'birdie', 2), 'the top of a solo hole: nothing next');
SELECT tests.assert_null(public.dogleg_card_next('answers', 'eagle', 3), 'eagle: nothing next');
SELECT tests.assert_null(public.dogleg_card_next('friend', 'ace', 0), 'hole-in-one: nothing next');

-- Two holes (Tee It Up and Gallery at par): unsigned in June, signed in December
SELECT pg_temp.golfer('signer@settle.test', '2026-01-01') AS signer \gset
SELECT pg_temp.golfer('friend@settle.test', '2026-01-01') AS friend \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'signer', :'friend');
SELECT pg_temp.round(:'signer', '2026-06-02 10:00-04', '2026-06-02');
SELECT pg_temp.comment(:'signer', pg_temp.round(:'friend', '2026-06-02 10:00-04', '2026-06-02'),
                       '2026-06-03 10:00-04', 'Lovely round today');
SELECT pg_temp.round(:'signer', '2026-12-08 10:00-05', '2026-12-08');
SELECT pg_temp.comment(:'signer', pg_temp.round(:'friend', '2026-12-08 10:00-05', '2026-12-08'),
                       '2026-12-09 10:00-05', 'Lovely round today');
SELECT tests.assert_eq(public.dogleg_card_compute(:'signer', '2026-06-01', 'America/New_York') - 'holes',
  '{"week_start": "2026-06-01", "winter": false, "thru": 2, "to_par": 0, "signed": false, "tier": null}'::jsonb,
  'in season 2 holes don''t sign a card');
SELECT tests.assert_eq(public.dogleg_card_compute(:'signer', '2026-12-07', 'America/New_York') - 'holes',
  '{"week_start": "2026-12-07", "winter": true, "thru": 2, "to_par": 0, "signed": true, "tier": "signed"}'::jsonb,
  'under winter rules 2 holes do');


-- ----------------------------------------------------------------------------
-- 2. Seasons and winter follow the Thursday; empty weeks are stored;
--    settling twice changes nothing; the floors
-- ----------------------------------------------------------------------------
SELECT pg_temp.set_backfill('2026-11-16');
SELECT pg_temp.golfer('cal@settle.test', '2026-01-01') AS cal \gset
SELECT pg_temp.round(:'cal', '2026-12-29 10:00-05', '2026-12-29');   -- the week of Dec 28
SELECT tests.assert_eq(public.dogleg_card_settle(:'cal', '2027-01-12 12:00-05'), 8,
  'Nov 16 (backfill_from) to Jan 4 (last week): 8 weeks stored');
SELECT tests.assert_eq(pg_temp.weeks(:'cal'),
  ARRAY['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']::date[],
  '...one row per week, the empty ones too, and nothing before backfill_from');
SELECT tests.assert_eq(
  (SELECT array_agg(week_start || ' ' || season || '/' || month || CASE WHEN winter THEN ' winter' ELSE '' END ORDER BY week_start)
   FROM public.weekly_cards WHERE user_id = :'cal' AND week_start IN ('2026-11-23', '2026-11-30', '2026-12-28', '2027-01-04')),
  ARRAY['2026-11-23 2026/11', '2026-11-30 2026/12 winter', '2026-12-28 2026/12 winter', '2027-01-04 2027/1 winter'],
  'season and month are the Thursday''s: Dec 28 - Jan 3 is 2026, December');
SELECT tests.assert_eq(
  (SELECT thru || ' ' || signed || ' ' || coalesce(tier, '-') || ' ' || (holes -> 0 ->> 'mark')
   FROM public.weekly_cards WHERE user_id = :'cal' AND week_start = '2026-12-28'),
  '1 false - par', 'the week of Dec 28 has its round (one hole: not signed)');
SELECT tests.assert_eq(
  (SELECT thru || ' ' || signed || ' ' || coalesce(tier, '-') FROM public.weekly_cards
   WHERE user_id = :'cal' AND week_start = '2026-11-16'),
  '0 false -', 'an empty week is stored too (never shown)');
SELECT tests.assert_eq((SELECT settled_through FROM public.weekly_card_state WHERE user_id = :'cal'), '2027-01-04'::date,
  'settled through last week');

CREATE TEMP TABLE cal_before AS SELECT * FROM public.weekly_cards WHERE user_id = :'cal';
SELECT tests.assert_eq(public.dogleg_card_settle(:'cal', '2027-01-12 12:00-05'), 0, 'settling again writes nothing');
SELECT tests.assert_eq(public.dogleg_card_settle(:'cal', '2027-01-17 23:00-05'), 0, '...all week long');
SELECT tests.assert_eq(
  (SELECT count(*) FROM (SELECT * FROM public.weekly_cards WHERE user_id = :'cal'
                         EXCEPT SELECT * FROM cal_before) x), 0, '...and the rows are exactly as they were');
-- Frozen: a round deleted afterwards doesn't change a settled week
DELETE FROM public.rounds WHERE user_id = :'cal';
SELECT public.dogleg_card_settle(:'cal', '2027-01-12 12:00-05');
SELECT tests.assert_eq((SELECT holes -> 0 ->> 'mark' FROM public.weekly_cards WHERE user_id = :'cal' AND week_start = '2026-12-28'),
  'par', 'a finished week is final');
-- Only weeks after the last settled one are settled again
DELETE FROM public.weekly_cards WHERE user_id = :'cal' AND week_start = '2026-12-07';
SELECT tests.assert_eq(public.dogleg_card_settle(:'cal', '2027-01-19 12:00-05'), 1, 'the next Monday: one new week');
SELECT tests.assert_eq(cardinality(pg_temp.weeks(:'cal')), 8, '(a gap before settled_through is not filled again)');

-- The week the account was created is the first one
SELECT pg_temp.golfer('newbie@settle.test', '2026-12-02 10:00-05') AS newbie \gset
SELECT public.dogleg_card_settle(:'newbie', '2027-01-12 12:00-05');
SELECT tests.assert_eq((pg_temp.weeks(:'newbie'))[1], '2026-11-30'::date, 'no week before the account was created');
SELECT tests.assert_eq(cardinality(pg_temp.weeks(:'newbie')), 6, '...Nov 30 to Jan 4');

-- At most 26 ended weeks on one read (a long gap, an early backfill_from)
SELECT pg_temp.set_backfill('2025-06-02');
SELECT pg_temp.golfer('oldtimer@settle.test', '2025-01-01') AS oldtimer \gset
SELECT tests.assert_eq(public.dogleg_card_settle(:'oldtimer', '2027-01-12 12:00-05'), 26, '26 weeks at most');
SELECT tests.assert_eq((pg_temp.weeks(:'oldtimer'))[1], '2026-07-13'::date, '...the 26 weeks before this one');
SELECT pg_temp.set_backfill('2026-05-04');


-- ----------------------------------------------------------------------------
-- 3. Other people's reads: last week only, and no state row
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('other@settle.test', '2026-01-01') AS other \gset
SELECT tests.assert_eq(public.dogleg_card_settle(:'other', '2026-06-10 12:00-04', true), 1, 'p_last_only: one week');
SELECT tests.assert_eq(pg_temp.weeks(:'other'), ARRAY['2026-06-01']::date[], '...last week');
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_card_state WHERE user_id = :'other'), 0,
  '...and weekly_card_state is untouched');
SELECT tests.assert_eq(public.dogleg_card_settle(:'other', '2026-06-10 12:00-04', true), 0, '...once');
-- the golfer's own read then fills in the rest
SELECT tests.assert_eq(public.dogleg_card_settle(:'other', '2026-06-10 12:00-04'), 4, 'their own read: May 4 to May 25');
SELECT tests.assert_eq((SELECT settled_through FROM public.weekly_card_state WHERE user_id = :'other'), '2026-06-01'::date,
  '...and their state');
SELECT tests.assert_eq(public.dogleg_card_settle(:'other', '2026-06-17 12:00-04', true), 1, 'a week later: last week again');
SELECT tests.assert_eq((SELECT settled_through FROM public.weekly_card_state WHERE user_id = :'other'), '2026-06-01'::date,
  '...without moving settled_through');
-- nobody, a banned golfer, an unknown id
SELECT tests.assert_eq(public.dogleg_card_settle(NULL, '2026-06-10 12:00-04'), 0, 'NULL: nothing');
SELECT tests.assert_eq(public.dogleg_card_settle(gen_random_uuid(), '2026-06-10 12:00-04'), 0, 'an unknown id: nothing');
SELECT pg_temp.golfer('banned@settle.test', '2026-01-01') AS banned \gset
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';
SELECT tests.assert_eq(public.dogleg_card_settle(:'banned', '2026-06-10 12:00-04'), 0, 'a banned golfer has no card');


-- ----------------------------------------------------------------------------
-- 4. Last week's news, the season, friends in the red, the book
--    (now: Wednesday May 20 2026, so last week is May 11)
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('newsy@settle.test', '2025-01-01') AS newsy \gset
-- 2025: three cards in the red (a past title)
SELECT pg_temp.card(:'newsy', w, -4) FROM unnest(ARRAY['2025-06-02', '2025-06-09', '2025-06-16']::date[]) w;
-- 2026 so far: -4 in April, -5 in May; last week -6 (May again)
SELECT pg_temp.card(:'newsy', '2026-04-27', -4);
SELECT pg_temp.card(:'newsy', '2026-05-04', -5);
SELECT pg_temp.card(:'newsy', '2026-05-11', -6);
SELECT public.dogleg_card_weekly(:'newsy', 'America/New_York', '2026-05-20 12:00-04') AS card \gset
SELECT tests.assert_eq(:'card'::jsonb -> 'last_week',
  jsonb_build_object('week_start', '2026-05-11', 'thru', 4, 'to_par', -6, 'tier', 'lights_out',
                     'holes', (SELECT jsonb_agg(jsonb_build_object('key', k, 'mark', NULL) ORDER BY o)
                               FROM unnest(ARRAY['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend'])
                                    WITH ORDINALITY u(k, o)),
                     'news', jsonb_build_object('card_pr', true, 'new_tag', 5, 'new_title', 'regular')),
  'last week: -6 Lights out; a new card PR, May''s bag tag (2 cards) and "Regular" (3 in the red)');
SELECT tests.assert_eq(:'card'::jsonb -> 'season',
  '{"year": 2026, "signed": 3, "red": 3, "lights_out": 1, "best": {"to_par": -6, "week_start": "2026-05-11"},
    "title": "regular", "next_title": {"key": "club_captain", "at": 10, "to_go": 7},
    "tags": [{"month": 5, "tier": "lights_out", "winter": false}]}'::jsonb,
  'the season: April has one card (no tag yet), May has two');

-- No news: not a PR, the month's tag came earlier, no new title
SELECT pg_temp.golfer('plain@settle.test', '2025-01-01') AS plain \gset
SELECT pg_temp.card(:'plain', '2026-04-27', -5);
SELECT pg_temp.card(:'plain', '2026-05-04', -2);
SELECT pg_temp.card(:'plain', '2026-05-11', -3);
SELECT tests.assert_eq(public.dogleg_card_weekly(:'plain', 'America/New_York', '2026-05-20 12:00-04') -> 'last_week' -> 'news',
  '{"card_pr": false, "new_tag": 5, "new_title": null}'::jsonb, 'the second May card earns the tag; -3 is no PR');
SELECT pg_temp.card(:'plain', '2026-05-18', -2);
SELECT tests.assert_eq(public.dogleg_card_weekly(:'plain', 'America/New_York', '2026-05-27 12:00-04') -> 'last_week' -> 'news',
  '{"card_pr": false, "new_tag": null, "new_title": null}'::jsonb, 'a third May card: no news at all');
-- The very first signed card is no PR (there is nothing to beat); a winter month's tag needs one card
SELECT pg_temp.golfer('first@settle.test', '2026-01-01') AS first \gset
SELECT pg_temp.card(:'first', '2026-12-07', -2);
SELECT tests.assert_eq(public.dogleg_card_weekly(:'first', 'America/New_York', '2026-12-16 12:00-05') -> 'last_week' -> 'news',
  '{"card_pr": false, "new_tag": 12, "new_title": null}'::jsonb, 'a first card: no PR; December''s tag with one card');
-- Unsigned or struck last week: no last_week at all
SELECT pg_temp.card(:'first', '2026-12-14', 0, false);
SELECT tests.assert_eq(public.dogleg_card_weekly(:'first', 'America/New_York', '2026-12-23 12:00-05') -> 'last_week',
  'null'::jsonb, 'an unsigned week: no reveal');

-- Friends in the red (stored cards only, positive only)
SELECT pg_temp.golfer('fol@settle.test', '2026-01-01') AS fol \gset
SELECT pg_temp.golfer('red2@settle.test', '2026-01-01') AS red2 \gset
SELECT pg_temp.golfer('meh@settle.test', '2026-01-01') AS meh \gset
SELECT pg_temp.golfer('struck@settle.test', '2026-01-01') AS struck \gset
SELECT pg_temp.golfer('redban@settle.test', '2026-01-01') AS redban \gset
SELECT pg_temp.golfer('stranger@settle.test', '2026-01-01') AS stranger \gset
SELECT pg_temp.card(:'red2', '2026-05-11', -4);
SELECT pg_temp.card(:'meh', '2026-05-11', -3);
SELECT pg_temp.card(:'struck', '2026-05-11', -7);
UPDATE public.weekly_cards SET voided = true WHERE user_id = :'struck';
SELECT pg_temp.card(:'redban', '2026-05-11', -6);
UPDATE public.profiles SET is_banned = true WHERE id = :'redban';
SELECT pg_temp.card(:'stranger', '2026-05-11', -8);
INSERT INTO public.follows (follower_id, following_id)
SELECT :'fol', g FROM unnest(ARRAY[:'newsy', :'red2', :'meh', :'struck', :'redban', :'fol']::uuid[]) g;
SELECT public.dogleg_card_weekly(:'fol', 'America/New_York', '2026-05-20 12:00-04') AS fcard \gset
SELECT tests.assert_eq(
  (SELECT array_agg((f ->> 'username') || ' ' || (f ->> 'to_par') || ' ' || (f ->> 'tier'))
   FROM jsonb_array_elements(:'fcard'::jsonb -> 'friends_in_red') f),
  ARRAY['newsy -6 lights_out', 'red2 -4 red'],
  'friends in the red, best first: not a -3, a struck card, a banned golfer or someone I don''t follow');
SELECT tests.assert_eq((:'fcard'::jsonb ->> 'friends_in_red_count')::int, 2, '...2 of them');

-- The book, yours and someone else's
SELECT public.dogleg_card_book(:'newsy', :'newsy', '2026-05-20 12:00-04') AS book \gset
SELECT tests.assert_eq(:'book'::jsonb - 'tags',
  '{"enabled": true, "is_me": true, "season": 2026, "signed": 3, "red": 3, "lights_out": 1,
    "best": {"to_par": -6, "week_start": "2026-05-11"}, "title": "regular",
    "past_titles": [{"season": 2025, "title": "regular"}], "full_bag": false,
    "card_pr": {"to_par": -6, "week_start": "2026-05-11"}, "aces": 0, "welcomes": 0, "foursomes": 0,
    "lights_out_total": 1, "last_week": {"to_par": -6, "tier": "lights_out"},
    "ace_names": [], "next_title": {"key": "club_captain", "at": 10, "to_go": 7},
    "this_week": {"thru": 0, "to_par": 0, "tier": null}}'::jsonb,
  'my book');
SELECT tests.assert_eq(public.dogleg_card_book(:'newsy', :'fol', '2026-05-20 12:00-04'),
  (:'book'::jsonb - 'ace_names' - 'next_title' - 'this_week') || '{"is_me": false}'::jsonb,
  'someone else''s view: the same totals, without ace names, the next title or this week');
-- A full bag: two signed cards in each of 12 months (December needs one)
SELECT pg_temp.golfer('bagger@settle.test', '2025-01-01') AS bagger \gset
SELECT pg_temp.card(:'bagger', w::date, CASE WHEN extract(month FROM w + interval '3 days') = 7 THEN -6 ELSE -1 END)
FROM generate_series(timestamp '2025-12-29', timestamp '2026-12-21', interval '14 days') w;
SELECT public.dogleg_card_book(:'bagger', :'bagger', '2026-12-30 12:00-05') AS bag \gset
SELECT tests.assert_eq(jsonb_array_length(:'bag'::jsonb -> 'tags'), 12, '12 bag tags');
SELECT tests.assert_true((:'bag'::jsonb ->> 'full_bag')::boolean, '...a full bag');
SELECT tests.assert_eq(
  (SELECT array_agg((t ->> 'month') || ' ' || (t ->> 'tier') || CASE WHEN (t ->> 'winter')::boolean THEN ' ❄' ELSE '' END
                    ORDER BY (t ->> 'month')::int)
   FROM jsonb_array_elements(:'bag'::jsonb -> 'tags') t WHERE (t ->> 'month')::int IN (1, 6, 7, 12)),
  ARRAY['1 signed ❄', '6 signed', '7 lights_out', '12 signed ❄'], 'in month order, coloured by the month''s best tier');


-- ----------------------------------------------------------------------------
-- 5. Struck cards are left out of everything
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('admin@settle.test', '2026-01-01') AS admin \gset
SELECT tests.make_admin(:'admin');
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(public.void_weekly_card_admin(:'newsy', '2026-05-11'), '{"voided": 1}'::jsonb, 'an admin strikes a card');
SELECT tests.assert_eq(public.void_weekly_card_admin(:'newsy', '2026-05-11'), '{"voided": 1}'::jsonb, '...again: no harm');
SELECT tests.expect_error(format('SELECT public.void_weekly_card_admin(%L, %L)', :'newsy', '2026-05-12'), '22023');
SELECT tests.assert_eq(public.void_weekly_card_admin(gen_random_uuid(), '2026-05-11'), '{"voided": 0}'::jsonb, 'an unknown golfer');
RESET ROLE;
SELECT tests.logout();
SELECT public.dogleg_card_book(:'newsy', :'fol', '2026-05-20 12:00-04') AS vbook \gset
SELECT tests.assert_eq(:'vbook'::jsonb -> 'last_week', 'null'::jsonb, 'no ring for a struck card');
SELECT tests.assert_eq((:'vbook'::jsonb ->> 'signed')::int || ' ' || (:'vbook'::jsonb ->> 'lights_out_total'), '2 0',
  'the season and collectibles leave it out');
SELECT tests.assert_eq(:'vbook'::jsonb -> 'card_pr', '{"to_par": -5, "week_start": "2026-05-04"}'::jsonb, '...and the card PR');
SELECT tests.assert_eq(:'vbook'::jsonb -> 'title', 'null'::jsonb, '...and the title (2 in the red now)');
SELECT tests.assert_eq(public.dogleg_card_flair(ARRAY[:'newsy', :'red2']::uuid[], '2026-05-20 12:00-04'),
  jsonb_build_object(:'red2', jsonb_build_object('tier', 'red', 'to_par', -4)), 'rings: not the struck card');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'newsy', 'America/New_York', '2026-05-20 12:00-04') -> 'last_week',
  'null'::jsonb, 'no reveal for a struck card');
-- Striking a week that isn't stored yet stores it struck, so settling can't bring it back
SELECT pg_temp.golfer('later@settle.test', '2026-01-01') AS later \gset
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(public.void_weekly_card_admin(:'later', '2026-06-01'), '{"voided": 1}'::jsonb, 'a week not stored yet');
SELECT tests.assert_eq(public.void_weekly_card_admin(:'later', date_trunc('week', now() + interval '1 year')::date),
  '{"voided": 0}'::jsonb, 'a week that hasn''t started');
RESET ROLE;
SELECT tests.logout();
SELECT public.dogleg_card_settle(:'later', '2026-06-10 12:00-04');
SELECT tests.assert_true((SELECT voided FROM public.weekly_cards WHERE user_id = :'later' AND week_start = '2026-06-01'),
  '...stays struck after settling');


-- ----------------------------------------------------------------------------
-- 5b. A season that has ended keeps its titles and bag tags: the first read
--     in the next season stores the numbers it was graded with
--     (weekly_card_seasons), so a later tune of dogleg_card_rules() never
--     re-grades it. The season under way follows a tune.
-- ----------------------------------------------------------------------------
SELECT public.dogleg_card_rules()::text AS rules_before \gset
CREATE FUNCTION pg_temp.set_rules(p jsonb) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE format($q$CREATE OR REPLACE FUNCTION public.dogleg_card_rules() RETURNS jsonb
                    LANGUAGE sql IMMUTABLE SET search_path = public AS %L$q$, format('SELECT %L::jsonb', p));
END $f$;
-- (earlier sections already travelled to 2027: start this one clean)
DELETE FROM public.weekly_card_seasons;

-- 2026: three cards in the red (Regular), November's and December's bag tags
SELECT pg_temp.golfer('keeper@settle.test', '2025-01-01') AS keeper \gset
SELECT pg_temp.card(:'keeper', w, -4) FROM unnest(ARRAY['2026-11-02', '2026-11-09', '2026-12-07']::date[]) w;
SELECT pg_temp.card(:'keeper', '2026-12-14', -1);
SELECT public.dogleg_card_book(:'keeper', :'keeper', '2026-12-30 12:00-05') AS kbook \gset
SELECT tests.assert_eq(
  jsonb_build_object('title', :'kbook'::jsonb -> 'title', 'months', jsonb_path_query_array(:'kbook'::jsonb, '$.tags[*].month')),
  '{"title": "regular", "months": [11, 12]}'::jsonb, '(December 2026: Regular, two bag tags)');
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_card_seasons WHERE season = 2026), 0::bigint,
  '(2026 is still under way: nothing stored for it)');

-- During the season a tune re-grades it (a raised bar takes the title away)
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"titles": {"regular": 4, "club_captain": 10, "clubhouse_legend": 20}}');
SELECT tests.assert_eq(
  public.dogleg_card_book(:'keeper', :'keeper', '2026-12-30 12:00-05') - 'tags' - 'best' - 'card_pr' - 'last_week'
    - 'this_week' - 'ace_names' - 'past_titles',
  '{"enabled": true, "is_me": true, "season": 2026, "signed": 4, "red": 3, "lights_out": 0, "title": null,
    "full_bag": false, "aces": 0, "welcomes": 0, "foursomes": 0, "lights_out_total": 0,
    "next_title": {"key": "regular", "at": 4, "to_go": 1}}'::jsonb,
  'the season under way follows a tune');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);

-- New Year: Jan 1-3 2027 are still 2026's last week, but a tune from New
-- Year's Day on is for 2027. The first read on or after 1 January stores
-- 2026's numbers. (fol reads, so keeper's week of Dec 28 stays unsettled
-- for the reveal check below.)
SELECT public.dogleg_card_weekly(:'fol', 'America/New_York', '2026-12-31 23:30-05') IS NOT NULL AS ny_read \gset
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_card_seasons WHERE season = 2026), 0::bigint,
  '(New Year''s Eve: 2026 is still under way)');
SELECT public.dogleg_card_weekly(:'fol', 'America/New_York', '2027-01-01 00:30-05') IS NOT NULL AS ny_read \gset
SELECT tests.assert_eq((SELECT rules -> 'titles' ->> 'regular' FROM public.weekly_card_seasons WHERE season = 2026), '3',
  'a read on New Year''s Day stores how 2026 was graded');
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"titles": {"regular": 4, "club_captain": 10, "clubhouse_legend": 20}}');
SELECT public.dogleg_card_weekly(:'fol', 'America/New_York', '2027-01-05 12:00-05') IS NOT NULL AS ny_read \gset
SELECT tests.assert_eq(public.dogleg_card_season(:'keeper', 2026) ->> 'title', 'regular',
  'a tune on Jan 2 doesn''t take 2026''s title away');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);

-- January 2027: someone's read settles keeper's last week, and stores how
-- 2026 was graded
SELECT public.dogleg_card_book(:'keeper', :'fol', '2027-01-20 12:00-05') -> 'past_titles' AS kpast \gset
SELECT tests.assert_eq(:'kpast'::jsonb, '[{"season": 2026, "title": "regular"}]'::jsonb, '2026: Regular');
SELECT tests.assert_eq((SELECT rules FROM public.weekly_card_seasons WHERE season = 2026),
  '{"titles": {"regular": 3, "club_captain": 10, "clubhouse_legend": 20}, "tag_cards": 2, "tag_cards_winter": 1}'::jsonb,
  'the first read in 2027 stored the numbers 2026 was graded with');

-- Then the bars go up: 2026 keeps its title and its tags
SELECT pg_temp.set_rules(:'rules_before'::jsonb
  || '{"titles": {"regular": 4, "club_captain": 10, "clubhouse_legend": 20}, "tag_cards": 3, "tag_cards_winter": 2}');
SELECT tests.assert_eq(public.dogleg_card_book(:'keeper', :'fol', '2027-01-20 12:00-05') -> 'past_titles',
  '[{"season": 2026, "title": "regular"}]'::jsonb, 'a later tune never takes a past season''s title away');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('title', s -> 'title', 'months', jsonb_path_query_array(s, '$.tags[*].month'))
   FROM (SELECT public.dogleg_card_season(:'keeper', 2026) AS s) x),
  '{"title": "regular", "months": [11, 12]}'::jsonb, '...nor its bag tags');
-- Last week's reveal, for the last week of 2026, uses 2026's numbers: a
-- 4th card in the red brings no "new title" (Regular came with the 3rd)
SELECT pg_temp.card(:'keeper', '2026-12-28', -4);
SELECT tests.assert_eq(
  public.dogleg_card_weekly(:'keeper', 'America/New_York', '2027-01-06 12:00-05') -> 'last_week' -> 'news',
  '{"card_pr": false, "new_tag": null, "new_title": null}'::jsonb, 'the reveal of 2026''s last week: 2026''s numbers');
-- A struck card still counts for nothing (the numbers are kept, not the
-- titles): two of 2026's four red cards struck, no title
UPDATE public.weekly_cards SET voided = true WHERE user_id = :'keeper' AND week_start IN ('2026-11-02', '2026-11-09');
SELECT tests.assert_eq(public.dogleg_card_book(:'keeper', :'keeper', '2027-01-20 12:00-05') -> 'past_titles',
  '[]'::jsonb, 'striking past cards still takes their title away');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);
SELECT tests.assert_eq(public.dogleg_card_rules(), :'rules_before'::jsonb, '(the rules are back)');


-- ----------------------------------------------------------------------------
-- 6. The zone lock (dogleg_card_weekly(golfer, browser zone, now))
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('traveller@settle.test', '2026-01-01') AS traveller \gset
SELECT tests.assert_eq(public.dogleg_card_weekly(:'traveller', 'America/New_York', '2026-06-01 12:00-04') ->> 'tz',
  'America/New_York', 'first read: New York');
SELECT tests.assert_eq((SELECT tz || ' ' || tz_week FROM public.weekly_card_state WHERE user_id = :'traveller'),
  'America/New_York 2026-06-01', '...locked for the week of Jun 1');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'traveller', 'Asia/Tokyo', '2026-06-03 12:00-04') ->> 'tz',
  'America/New_York', 'a new zone mid-week is ignored');
SELECT public.dogleg_card_weekly(:'traveller', 'Asia/Tokyo', '2026-06-08 12:00-04') AS moved \gset
SELECT tests.assert_eq(:'moved'::jsonb ->> 'tz', 'Asia/Tokyo', '...and adopted once a new week started in New York');
SELECT tests.assert_eq(:'moved'::jsonb ->> 'week_start', '2026-06-08', '...this week');
SELECT tests.assert_eq((:'moved'::jsonb ->> 'ends_at')::timestamptz, '2026-06-15 00:00+09'::timestamptz,
  '...ending next Monday 00:00 in Tokyo');
SELECT tests.assert_eq((SELECT tz FROM public.weekly_card_state WHERE user_id = :'traveller'), 'Asia/Tokyo', '(stored)');
SELECT tests.assert_eq((SELECT tz FROM public.weekly_cards WHERE user_id = :'traveller' AND week_start = '2026-06-01'),
  'America/New_York', 'the finished week was settled in the zone stored for it');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'traveller', 'America/New_York', '2026-06-10 12:00-04') ->> 'tz',
  'Asia/Tokyo', 'back to New York mid-week: still Tokyo');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'traveller', 'Mars/Olympus', '2026-06-10 12:00-04') ->> 'tz',
  'Asia/Tokyo', 'junk mid-week: still Tokyo');

-- Never back into a week that is already settled: at 00:30 Monday in
-- Kiritimati (+14) it is still Saturday in Pago Pago (-11)
SELECT pg_temp.golfer('hopper@settle.test', '2026-01-01') AS hopper \gset
SELECT public.dogleg_card_weekly(:'hopper', 'Pacific/Kiritimati', '2026-06-03 12:00+14');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'hopper', 'Pacific/Pago_Pago', '2026-06-08 00:30+14') ->> 'tz',
  'Pacific/Kiritimati', 'a zone where the new week hasn''t started yet is not adopted');
SELECT tests.assert_eq((SELECT tz_week FROM public.weekly_card_state WHERE user_id = :'hopper'), '2026-06-01'::date,
  '...and that refusal doesn''t lock the new week in the old zone');
SELECT public.dogleg_card_weekly(:'hopper', 'Pacific/Pago_Pago', '2026-06-10 12:00+14') AS hop \gset
SELECT tests.assert_eq(:'hop'::jsonb ->> 'tz', 'Pacific/Pago_Pago',
  '...so it is adopted once the new week has started there too (Tuesday in Pago Pago)');
SELECT tests.assert_eq(:'hop'::jsonb ->> 'week_start', '2026-06-08', '...this week');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'hopper', 'Pacific/Kiritimati', '2026-06-12 12:00-11') ->> 'tz',
  'Pacific/Pago_Pago', '...and then locked for the rest of the week');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'hopper', 'Pacific/Pago_Pago', '2026-06-15 12:00-11') ->> 'tz',
  'Pacific/Pago_Pago', '(the week after: still Pago Pago)');

-- Flying east: a round posted late on Sunday in Pago Pago is already
-- Monday in Kiritimati. It counts on the finished week only, never twice.
SELECT pg_temp.golfer('east@settle.test', '2026-01-01') AS east \gset
SELECT public.dogleg_card_weekly(:'east', 'Pacific/Pago_Pago', '2026-06-03 12:00-11');
SELECT pg_temp.round(:'east', '2026-06-07 18:00-11', '2026-06-07');
SELECT public.dogleg_card_weekly(:'east', 'Pacific/Kiritimati', '2026-06-09 13:00+14') AS east_card \gset
SELECT tests.assert_eq(:'east_card'::jsonb ->> 'tz', 'Pacific/Kiritimati', '(moved east)');
SELECT tests.assert_eq((SELECT holes -> 0 ->> 'mark' FROM public.weekly_cards WHERE user_id = :'east' AND week_start = '2026-06-01'),
  'par', 'the round is on the finished week (Pago Pago)');
SELECT tests.assert_eq(:'east_card'::jsonb -> 'holes' -> 0 ->> 'mark', NULL, '...and not again on this week (Kiritimati)');
-- Flying west: a round posted between the end of a Kiritimati week and the
-- start of the Pago Pago one is not lost
SELECT pg_temp.golfer('west@settle.test', '2026-01-01') AS west \gset
SELECT public.dogleg_card_weekly(:'west', 'Pacific/Kiritimati', '2026-06-03 12:00+14');
SELECT pg_temp.round(:'west', '2026-06-07 20:00+00', '2026-06-07');
SELECT public.dogleg_card_weekly(:'west', 'Pacific/Pago_Pago', '2026-06-08 12:00+00') AS west_card \gset
SELECT tests.assert_eq(:'west_card'::jsonb ->> 'tz', 'Pacific/Pago_Pago', '(moved west)');
SELECT tests.assert_eq((SELECT holes -> 0 ->> 'mark' FROM public.weekly_cards WHERE user_id = :'west' AND week_start = '2026-06-01'),
  NULL, 'the round is after the Kiritimati week ended');
SELECT tests.assert_eq(:'west_card'::jsonb -> 'holes' -> 0 ->> 'mark', 'par', '...so this week starts there and has it');

-- Weeks stored out of order. At launch most golfers' last week is settled
-- by someone else's Feed (get_card_flair) before their own first read, in
-- New York because no zone is stored for them yet. Their own first read
-- then fills in the weeks before it in their own zone: each of those ends
-- exactly where the stored week starts, so nothing counts twice or in none.
SELECT pg_temp.set_backfill('2026-11-30');
-- Los Angeles: a photo round late on Sunday (already Monday in New York)
SELECT pg_temp.golfer('la@settle.test', '2026-01-01') AS la \gset
SELECT pg_temp.round(:'la', '2026-12-13 22:30-08', '2026-12-13', p_photo => 'https://x.test/la.jpg');
SELECT public.dogleg_card_flair(ARRAY[:'la']::uuid[], '2026-12-21 12:00-05');
SELECT tests.assert_eq((SELECT tz FROM public.weekly_cards WHERE user_id = :'la' AND week_start = '2026-12-14'),
  'America/New_York', '(last week was settled by a friend''s Feed, in New York)');
SELECT public.dogleg_card_weekly(:'la', 'America/Los_Angeles', '2026-12-21 09:00-08');
SELECT tests.assert_eq((SELECT tz FROM public.weekly_cards WHERE user_id = :'la' AND week_start = '2026-12-07'),
  'America/Los_Angeles', '(the week before by their own read, in Los Angeles)');
SELECT tests.assert_eq(
  (SELECT array_agg(week_start ORDER BY week_start) FROM public.weekly_cards
   WHERE user_id = :'la' AND (holes -> 0 ->> 'n')::int > 0),
  ARRAY['2026-12-14']::date[], 'a round late on Sunday in Los Angeles is on one card, not two');
-- London: a round early on Monday (still Sunday in New York)
SELECT pg_temp.golfer('ldn@settle.test', '2026-01-01') AS ldn \gset
SELECT pg_temp.round(:'ldn', '2026-12-14 03:00+00', '2026-12-14');
SELECT public.dogleg_card_flair(ARRAY[:'ldn']::uuid[], '2026-12-21 12:00-05');
SELECT public.dogleg_card_weekly(:'ldn', 'Europe/London', '2026-12-21 17:00+00');
SELECT tests.assert_eq(
  (SELECT array_agg(week_start ORDER BY week_start) FROM public.weekly_cards
   WHERE user_id = :'ldn' AND (holes -> 0 ->> 'n')::int > 0),
  ARRAY['2026-12-07']::date[], 'a round early on Monday in London is on one card, not lost');
-- A hole-in-one stored on a later week counts as the one: i8's first
-- round was private when the friend's Feed settled last week (so the next
-- one aced there), and made public afterwards
SELECT pg_temp.golfer('host8@settle.test', '2026-01-01') AS host8 \gset
SELECT pg_temp.golfer('i8@settle.test', '2026-12-01 09:00-05') AS i8 \gset
INSERT INTO public.referrals (invitee_id, inviter_id, created_at) VALUES (:'i8', :'host8', '2026-12-01 10:00-05');
SELECT pg_temp.round(:'i8', '2026-12-09 10:00-05', '2026-12-09', p_private => true) AS i8r1 \gset
SELECT pg_temp.round(:'i8', '2026-12-15 10:00-05', '2026-12-15');
SELECT public.dogleg_card_flair(ARRAY[:'host8']::uuid[], '2026-12-21 12:00-05');
UPDATE public.rounds SET is_private = false WHERE id = :'i8r1';
SELECT public.dogleg_card_settle(:'host8', '2026-12-21 12:00-05');
SELECT tests.assert_eq(
  (SELECT array_agg(week_start ORDER BY week_start) FROM public.weekly_cards
   WHERE user_id = :'host8' AND cardinality(ace_ids) > 0),
  ARRAY['2026-12-14']::date[], 'an invitee aces on one stored card only, even when the weeks were stored out of order');


-- Moving west, first read in the gap. A Los Angeles golfer whose first card
-- read was their own Card Book (no zone is sent there, so New York is
-- stored) opens the Feed on Sunday evening, when New York's week is already
-- over but Los Angeles's isn't. Los Angeles can't be adopted then (that
-- week is already settled), but it is at the next read after Los Angeles's
-- own Monday, and it then stays: the week ends at Monday 00:00 in Los
-- Angeles, not at 21:00 on Sunday, every week after.
SELECT pg_temp.golfer('la1@settle.test', '2026-01-01') AS la1 \gset
SELECT public.dogleg_card_book(:'la1', :'la1', '2026-12-02 12:00-08');
SELECT tests.assert_eq((SELECT tz || ' ' || coalesce(tz_week::text, '-') FROM public.weekly_card_state WHERE user_id = :'la1'),
  'America/New_York -', '(the book read stored New York, with no week locked)');
SELECT pg_temp.round(:'la1', '2026-12-06 21:30-08', '2026-12-06');   -- Sunday evening there, Monday in New York
SELECT tests.assert_eq(public.dogleg_card_weekly(:'la1', 'America/Los_Angeles', '2026-12-06 21:40-08') ->> 'tz',
  'America/New_York', 'Sunday 21:40 in Los Angeles: its week isn''t over, so New York stays for now');
SELECT public.dogleg_card_weekly(:'la1', 'America/Los_Angeles', '2026-12-07 09:00-08') AS la1_mon \gset
SELECT tests.assert_eq(:'la1_mon'::jsonb ->> 'tz', 'America/Los_Angeles', '...Monday morning: Los Angeles is adopted');
SELECT tests.assert_eq((:'la1_mon'::jsonb ->> 'ends_at')::timestamptz, '2026-12-14 00:00-08'::timestamptz,
  '...the week ends at Monday 00:00 in Los Angeles');
SELECT tests.assert_eq(:'la1_mon'::jsonb -> 'holes' -> 0 ->> 'mark', 'par',
  'the Sunday-evening round is on this week (it starts where the New York week ended)...');
SELECT tests.assert_eq((SELECT holes -> 0 ->> 'mark' FROM public.weekly_cards WHERE user_id = :'la1' AND week_start = '2026-11-30'),
  NULL, '...and not on the week before, so it counts once');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'la1', 'America/Los_Angeles', '2026-12-13 21:30-08') ->> 'week_start',
  '2026-12-07', 'a week later, Sunday 21:30 in Los Angeles is still this week');


-- ----------------------------------------------------------------------------
-- 7. The launch settings survive a re-run; the kill switch
-- ----------------------------------------------------------------------------
UPDATE public.app_settings
SET value = '{"enabled": false, "launch_week": "2026-01-05", "backfill_from": "2025-12-08"}'::jsonb
WHERE key = 'weekly_card';
\ir ../weekly_card.sql
SELECT tests.assert_eq((SELECT value FROM public.app_settings WHERE key = 'weekly_card'),
  '{"enabled": false, "launch_week": "2026-01-05", "backfill_from": "2025-12-08"}'::jsonb,
  'running the file again never moves the dates or turns the card back on');

-- The kill switch is on: every read answers "off" and nothing is written
SELECT pg_temp.golfer('switch@settle.test', '2026-01-01') AS switch \gset
SELECT tests.login_as(:'switch');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_weekly_card('America/New_York'), '{"enabled": false}'::jsonb, 'off: the card');
SELECT tests.assert_eq(public.get_card_book(), '{"enabled": false}'::jsonb, 'off: my book');
SELECT tests.assert_eq(public.get_card_book(:'red2'), '{"enabled": false}'::jsonb, 'off: someone else''s book');
SELECT tests.assert_eq(public.get_card_flair(ARRAY[:'red2']::uuid[]), '{}'::jsonb, 'off: no rings');
RESET ROLE;
SELECT tests.logout();
SELECT tests.assert_eq(public.dogleg_card_settle(:'switch', now()), 0, 'off: nothing is settled');
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_card_state WHERE user_id = :'switch'), 0, '...or remembered');
SELECT tests.assert_true((SELECT count(*) FROM public.weekly_cards) > 0, '...and nothing was deleted');

-- A value that isn't a clear "false" leaves it on
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', '"maybe"') WHERE key = 'weekly_card';
SELECT tests.assert_true(public.dogleg_card_enabled(), 'a typo doesn''t switch it off');
UPDATE public.app_settings SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = 'weekly_card';
SELECT tests.login_as(:'switch');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_weekly_card('America/New_York') ->> 'enabled', 'true', 'back on');
RESET ROLE;
SELECT tests.logout();
DELETE FROM public.app_settings WHERE key = 'weekly_card';
SELECT tests.assert_true(public.dogleg_card_enabled(), 'no setting at all: on');


-- ----------------------------------------------------------------------------
-- 8. Deleting an account deletes its cards
-- ----------------------------------------------------------------------------
SELECT tests.assert_true((SELECT count(*) FROM public.weekly_cards WHERE user_id = :'cal') > 0, '(cal has cards)');
DELETE FROM auth.users WHERE id = :'cal';
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_cards WHERE user_id = :'cal'), 0, 'account deleted: cards gone');
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_card_state WHERE user_id = :'cal'), 0, '...and its state');
