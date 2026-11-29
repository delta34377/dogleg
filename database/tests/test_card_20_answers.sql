-- ============================================================================
-- test_card_20_answers.sql — hole 3, Back and Forth (weekly_card.sql part 4)
-- and the established-golfer gate
-- ============================================================================
-- * Counts different ESTABLISHED golfers who answered you this week: a
--   scoring comment by someone else on a public, visible round (owner not
--   banned), after one of your scoring comments on that round and no more
--   than 72 hours after it (yours may be from last week), by the round's
--   golfer or @mentioning you. On your own round only @mentions count.
--   Par 1, birdie 2, eagle 3. Answering someone scores on THEIR card.
-- * Established, at the time of the answer: not banned, a username, an
--   account at least 7 days old, a counting round posted before it, and a
--   follower who isn't banned and isn't you or themselves.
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
-- the golfers on a hole, as usernames in the card's order
CREATE FUNCTION pg_temp.who(p_user uuid, p_week date, p_key text) RETURNS text[]
LANGUAGE sql AS $$
  SELECT coalesce(array_agg(p.username ORDER BY i.o), '{}')
  FROM jsonb_array_elements_text(pg_temp.hole(p_user, p_week, p_key) -> 'ids') WITH ORDINALITY i(id, o)
  JOIN public.profiles p ON p.id = i.id::uuid
$$;


-- ----------------------------------------------------------------------------
-- Golfers. mark comments; est1-est3 are established (old accounts, a
-- counting round in May, followed by an outsider). The others each miss
-- one part of "established".
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('mark@ans.test', '2026-01-01')     AS mark \gset
SELECT pg_temp.golfer('est1@ans.test', '2026-01-01')     AS est1 \gset
SELECT pg_temp.golfer('est2@ans.test', '2026-01-01')     AS est2 \gset
SELECT pg_temp.golfer('est3@ans.test', '2026-01-01')     AS est3 \gset
SELECT pg_temp.golfer('outsider@ans.test', '2026-01-01') AS outsider \gset
-- (young's account is 3 days old at the answer below)
SELECT pg_temp.golfer('young@ans.test', '2026-07-04 12:00-04') AS young \gset
SELECT pg_temp.golfer('noround@ans.test', '2026-01-01')  AS noround \gset
SELECT pg_temp.golfer('onlyme@ans.test', '2026-01-01')   AS onlyme \gset
SELECT pg_temp.golfer('bannedest@ans.test', '2026-01-01') AS bannedest \gset
SELECT pg_temp.golfer('nameless@ans.test', '2026-01-01') AS nameless \gset

SELECT pg_temp.round(g, '2026-05-01 10:00-04', '2026-05-01')
FROM unnest(ARRAY[:'mark', :'est1', :'est2', :'est3', :'onlyme', :'bannedest', :'nameless']::uuid[]) g;
SELECT pg_temp.round(:'young', '2026-07-05 10:00-04', '2026-07-05');
SELECT pg_temp.round(:'noround', '2026-05-01 10:00-04', '2026-05-01', p_private => true);   -- not a counting round

INSERT INTO public.follows (follower_id, following_id)
SELECT :'outsider', g
FROM unnest(ARRAY[:'mark', :'est1', :'est2', :'est3', :'young', :'noround', :'bannedest', :'nameless']::uuid[]) g;
INSERT INTO public.follows (follower_id, following_id) VALUES (:'mark', :'onlyme'), (:'onlyme', :'onlyme');

-- Each part of "established", checked on its own (at Jul 7 noon)
SELECT tests.assert_true(public.dogleg_card_established(:'est1', :'mark', '2026-07-07 12:00-04'), 'est1 is established');
SELECT tests.assert_false(public.dogleg_card_established(:'young', :'mark', '2026-07-07 12:00-04'),
  'an account 3 days old is not');
SELECT tests.assert_true(public.dogleg_card_established(:'young', :'mark', '2026-07-11 12:00-04'),
  '...7 days later it is (account age at the time of the event)');
SELECT tests.assert_false(public.dogleg_card_established(:'noround', :'mark', '2026-07-07 12:00-04'),
  'no counting round (only a private one)');
SELECT tests.assert_false(public.dogleg_card_established(:'est1', :'mark', '2026-05-01 09:00-04'),
  'a counting round posted only AFTER the event doesn''t count');
SELECT tests.assert_false(public.dogleg_card_established(:'onlyme', :'mark', '2026-07-07 12:00-04'),
  'followed only by the viewer (and themselves)');
SELECT tests.assert_true(public.dogleg_card_established(:'onlyme', :'est1', '2026-07-07 12:00-04'),
  '...is established for anyone else, who isn''t that follower');
UPDATE public.profiles SET is_banned = true WHERE id = :'bannedest';
SELECT tests.assert_false(public.dogleg_card_established(:'bannedest', :'mark', '2026-07-07 12:00-04'), 'banned');
UPDATE public.profiles SET username = NULL WHERE id = :'nameless';
SELECT tests.assert_false(public.dogleg_card_established(:'nameless', :'mark', '2026-07-07 12:00-04'), 'no username');
-- a banned follower doesn't count as the outside follower
SELECT pg_temp.golfer('lonely@ans.test', '2026-01-01') AS lonely \gset
SELECT pg_temp.round(:'lonely', '2026-05-01 10:00-04', '2026-05-01');
INSERT INTO public.follows (follower_id, following_id) VALUES (:'bannedest', :'lonely');
SELECT tests.assert_false(public.dogleg_card_established(:'lonely', :'mark', '2026-07-07 12:00-04'),
  'followed only by a banned golfer');


-- ----------------------------------------------------------------------------
-- 1. What counts (week of Jun 1)
-- ----------------------------------------------------------------------------
-- The round's golfer answers me on their round
SELECT pg_temp.round(:'est1', '2026-06-01 12:00-04', '2026-06-01') AS r1 \gset
SELECT pg_temp.comment(:'mark', :'r1', '2026-06-02 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'r1', '2026-06-02 12:00-04', 'Thanks so much');
-- On my own round: someone @mentions me after my comment
SELECT pg_temp.round(:'mark', '2026-06-01 12:00-04', '2026-06-01') AS m1 \gset
SELECT pg_temp.comment(:'mark', :'m1', '2026-06-03 10:00-04', 'Thanks for looking');
SELECT pg_temp.comment(:'est2', :'m1', '2026-06-03 11:00-04', '@Mark what a finish');
-- est1 comments on my round and I (its golfer) answer: that scores on
-- est1's card, not mine; and a later comment without a mention on my own
-- round doesn't count for me either
SELECT pg_temp.comment(:'est1', :'m1', '2026-06-04 09:00-04', 'Great finish there mate');
SELECT pg_temp.comment(:'mark', :'m1', '2026-06-04 10:00-04', 'Thanks a lot buddy');

SELECT tests.assert_eq(pg_temp.hole(:'mark', '2026-06-01', 'answers') - 'ids',
  '{"key": "answers", "mark": "birdie", "n": 2}'::jsonb, 'an owner reply and an @mention reply: 2 golfers, birdie');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-06-01', 'answers'), ARRAY['est1', 'est2'],
  '...est1 and est2, in the order they answered');
SELECT tests.assert_eq(pg_temp.who(:'est1', '2026-06-01', 'answers'), ARRAY['mark'],
  'my answer on my own round scores on est1''s card');
SELECT tests.assert_eq(pg_temp.who(:'est2', '2026-06-01', 'answers'), ARRAY['mark'],
  'the round''s golfer replying answers everyone who commented in the 72 hours before (est2 too)');


-- ----------------------------------------------------------------------------
-- 2. What doesn't (one case per week)
-- ----------------------------------------------------------------------------
-- Jun 8: I comment first on my own round; a later comment without a mention
SELECT pg_temp.round(:'mark', '2026-06-08 12:00-04', '2026-06-08') AS m2 \gset
SELECT pg_temp.comment(:'mark', :'m2', '2026-06-09 10:00-04', 'Who else played today');
SELECT pg_temp.comment(:'est1', :'m2', '2026-06-09 11:00-04', 'Great scoring there');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-08', 'answers'), '-',
  'on my own round, commenting first doesn''t collect later commenters');

-- Jun 15: the answer 72 hours and 1 second later; Jun 22: exactly 72 hours
SELECT pg_temp.round(:'est1', '2026-06-15 08:00-04', '2026-06-15') AS r3 \gset
SELECT pg_temp.comment(:'mark', :'r3', '2026-06-15 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'r3', '2026-06-18 10:00:01-04', 'Thanks so much');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-15', 'answers'), '-', 'an answer after 72 hours');
SELECT pg_temp.round(:'est1', '2026-06-22 08:00-04', '2026-06-22') AS r4 \gset
SELECT pg_temp.comment(:'mark', :'r4', '2026-06-22 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'r4', '2026-06-25 10:00-04', 'Thanks so much');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-22', 'answers'), 'par', 'exactly 72 hours: par');
SELECT tests.assert_eq(pg_temp.mark(:'est1', '2026-06-22', 'answers'), '-',
  'est1 answered me: that scores on my card, not on est1''s');

-- Jun 29: the "answer" came before my comment
SELECT pg_temp.round(:'est1', '2026-06-29 08:00-04', '2026-06-29') AS r5 \gset
SELECT pg_temp.comment(:'est1', :'r5', '2026-06-30 09:00-04', 'Anyone fancy a game');
SELECT pg_temp.comment(:'mark', :'r5', '2026-06-30 10:00-04', 'Count me in please');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-29', 'answers'), '-', 'a comment before mine is no answer');

-- Jul 6: the round's golfer answers, but their account is 3 days old
SELECT pg_temp.round(:'young', '2026-07-06 08:00-04', '2026-07-06') AS ry \gset
SELECT pg_temp.comment(:'mark', :'ry', '2026-07-07 10:00-04', 'Welcome to Dogleg');
SELECT pg_temp.comment(:'young', :'ry', '2026-07-07 12:00-04', 'Thanks, happy to be here');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-06', 'answers'), '-', 'an answerer whose account is 3 days old');

-- Jul 13: an answerer with no counting round before the answer (their
-- round there is a 12-hole partial; a counting one comes only afterwards)
SELECT pg_temp.round(:'noround', '2026-07-13 08:00-04', '2026-07-13', p_holes => 12, p_total => 55) AS rn \gset
SELECT pg_temp.comment(:'mark', :'rn', '2026-07-14 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'noround', :'rn', '2026-07-14 12:00-04', 'Thanks so much');
SELECT pg_temp.round(:'noround', '2026-07-15 08:00-04', '2026-07-15');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-13', 'answers'), '-', 'an answerer with no counting round before it');

-- Jul 20: an answerer followed only by me
SELECT pg_temp.round(:'onlyme', '2026-07-20 08:00-04', '2026-07-20') AS ro \gset
SELECT pg_temp.comment(:'mark', :'ro', '2026-07-21 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'onlyme', :'ro', '2026-07-21 12:00-04', 'Thanks so much');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-20', 'answers'), '-', 'an answerer followed only by me');
SELECT tests.assert_eq(pg_temp.who(:'onlyme', '2026-07-20', 'answers'), ARRAY[]::text[],
  '(and nothing for onlyme: my comment was first)');

-- Jul 27: a banned golfer @mentions me on est1's round
SELECT pg_temp.round(:'est1', '2026-07-27 08:00-04', '2026-07-27') AS rb \gset
SELECT pg_temp.comment(:'mark', :'rb', '2026-07-28 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'bannedest', :'rb', '2026-07-28 12:00-04', '@mark agreed, great round');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-27', 'answers'), '-', 'a banned answerer');

-- Aug 3: a private round
SELECT pg_temp.round(:'est1', '2026-08-03 08:00-04', '2026-08-03', p_private => true) AS rp \gset
SELECT pg_temp.comment(:'mark', :'rp', '2026-08-04 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'rp', '2026-08-04 12:00-04', 'Thanks so much');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-03', 'answers'), '-', 'a private round');

-- Aug 31: too few letters, on either side; Sep 7: a hidden answer
SELECT pg_temp.round(:'est1', '2026-08-31 08:00-04', '2026-08-31') AS rg1 \gset
SELECT pg_temp.round(:'est2', '2026-08-31 08:00-04', '2026-08-31') AS rg2 \gset
SELECT pg_temp.comment(:'mark', :'rg1', '2026-09-01 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'rg1', '2026-09-01 12:00-04', 'ty 🙏');
SELECT pg_temp.comment(:'mark', :'rg2', '2026-09-01 10:00-04', 'gg');
SELECT pg_temp.comment(:'est2', :'rg2', '2026-09-01 12:00-04', 'Thanks so much for that');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-31', 'answers'), '-',
  'both comments need 6 letters ("ty 🙏" doesn''t answer, "gg" can''t be answered)');
SELECT pg_temp.round(:'est1', '2026-09-07 08:00-04', '2026-09-07') AS rh \gset
SELECT pg_temp.comment(:'mark', :'rh', '2026-09-08 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'rh', '2026-09-08 12:00-04', 'Thanks so much', p_deleted => true);
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-09-07', 'answers'), '-', 'a hidden answer');


-- ----------------------------------------------------------------------------
-- 3. Eagle, and the week boundary
-- ----------------------------------------------------------------------------
-- Aug 10: est1 answers on their round, est2 on theirs, and est3 @mentions
-- me on est1's round (anyone may answer with an @mention)
SELECT pg_temp.round(:'est1', '2026-08-10 08:00-04', '2026-08-10') AS rj1 \gset
SELECT pg_temp.round(:'est2', '2026-08-10 08:00-04', '2026-08-10') AS rj2 \gset
SELECT pg_temp.comment(:'mark', :'rj1', '2026-08-11 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'mark', :'rj2', '2026-08-11 10:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'rj1', '2026-08-11 12:00-04', 'Thanks so much');
SELECT pg_temp.comment(:'est2', :'rj2', '2026-08-11 13:00-04', 'Thanks so much');
SELECT pg_temp.comment(:'est3', :'rj1', '2026-08-11 14:00-04', 'Agree with @mark, lovely');
-- answering three times still counts each golfer once
SELECT pg_temp.comment(:'est1', :'rj1', '2026-08-11 15:00-04', 'Thanks again everyone');
SELECT tests.assert_eq(pg_temp.hole(:'mark', '2026-08-10', 'answers') - 'ids',
  '{"key": "answers", "mark": "eagle", "n": 3}'::jsonb, '3 golfers: eagle');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-10', 'answers'), ARRAY['est1', 'est2', 'est3'], '...each once');

-- Aug 17 / Aug 24: my comment on Sunday night, the answer on Monday
SELECT pg_temp.round(:'est1', '2026-08-23 08:00-04', '2026-08-23') AS rk \gset
SELECT pg_temp.comment(:'mark', :'rk', '2026-08-23 22:00-04', 'Great round today');
SELECT pg_temp.comment(:'est1', :'rk', '2026-08-24 01:00-04', 'Thanks so much');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-17', 'answers'), '-', 'the answer landed on Monday: not on that week');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-24', 'answers'), 'par',
  '...it counts on the next week (my comment may be from last week)');

-- What the app gets for the hole (that week, read on its Thursday): the
-- usernames, never the ids, and what the next mark needs
SELECT public.dogleg_card_weekly(:'mark', 'America/New_York', '2026-08-13 12:00-04') -> 'holes' -> 2 AS h3 \gset
SELECT tests.assert_eq(:'h3'::jsonb,
  '{"key": "answers", "mark": "eagle", "n": 3, "who": ["est1", "est2", "est3"], "next": null}'::jsonb,
  'the app sees an eagle with 3 usernames and nothing next');

-- The live card follows hidden content: hiding est2's answer drops it
UPDATE public.comments SET is_deleted = true WHERE user_id = :'est2' AND round_id = :'rj2';
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-10', 'answers'), 'birdie', 'a hidden answer drops out on the next read');
SELECT tests.assert_eq(public.dogleg_card_weekly(:'mark', 'America/New_York', '2026-08-13 12:00-04') -> 'holes' -> 2,
  '{"key": "answers", "mark": "birdie", "n": 2, "who": ["est1", "est3"], "next": {"mark": "eagle", "need": 1}}'::jsonb,
  '...the app sees a birdie, 1 more golfer for an eagle');
