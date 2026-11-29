-- ============================================================================
-- test_card_92_busy_threads.sql — Back and Forth stays fast on a busy or
-- spammed comment thread (weekly_card.sql part 4, hole 3; part 6 rings)
-- ============================================================================
-- Hole 3 pairs each of your comments with the comments after it on the same
-- round. Worked out pair by pair, a long thread costs (your comments) x
-- (theirs): five friends trading 400 comments each took seconds per card,
-- and a ring call for the five hit Supabase's 8-second limit, so nothing was
-- stored and every Feed showing them waited again on every load. One
-- account posting 10,000 comments on a round did the same to anyone who had
-- commented there. These cases must stay well under a second:
--   * one participant's week, worked out (dogleg_card_compute);
--   * the ring call that settles all five participants' week;
--   * the week of a golfer whose round thread was spammed with 10,000
--     comments;
--   * the week of a golfer who got 20 comments of a megabyte each, every
--     one @mentioning them (the app keeps comments to 280 characters, the
--     database doesn't: each comment's check must cost the same whatever
--     its size), and the ring call that settles it.
-- And the answers it finds are exactly the ones the pair-by-pair rule
-- finds, on a mixed thread with hidden comments, "gg"s, the round's
-- golfer, @mentions, the 72-hour edge and the week boundary.
-- Rows are written with triggers off (session_replication_role = replica).
-- Run with VERBOSE=1 to see the timings.
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = '2026-01-01' WHERE id = v;
  UPDATE public.profiles SET created_at = '2026-01-01' WHERE id = v;
  RETURN v;
END $$;

-- Everyone is established: an old account, a counting round in May, and a
-- follower who is nobody's viewer here
SELECT pg_temp.golfer(g || '@threads.test')
FROM unnest(ARRAY['bt1', 'bt2', 'bt3', 'bt4', 'bt5', 'host', 'victim', 'spammer', 'fan',
                  'mx1', 'mx2', 'mx3', 'mx4', 'mx5', 'mx6', 'ed1', 'ed2', 'edo', 'quiet', 'outsider']) g;
CREATE TEMP TABLE gs AS
SELECT g AS name, tests.user_id(g || '@threads.test') AS id
FROM unnest(ARRAY['bt1', 'bt2', 'bt3', 'bt4', 'bt5', 'host', 'victim', 'spammer', 'fan',
                  'mx1', 'mx2', 'mx3', 'mx4', 'mx5', 'mx6', 'ed1', 'ed2', 'edo', 'quiet', 'outsider']) g;
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM gs WHERE name = p $$;

SET session_replication_role = replica;
INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
SELECT id, 'Course', 'Club', '2026-05-01', 88, 18, 14.2, '2026-05-01 18:00-04' FROM gs WHERE name <> 'outsider';
INSERT INTO public.follows (follower_id, following_id)
SELECT pg_temp.u('outsider'), id FROM gs WHERE name <> 'outsider';

-- ----------------------------------------------------------------------------
-- The busy thread: bt1's round, Jun 3-5 2026. bt1..bt5 take turns, 400
-- comments each in 72 hours; each @mentions the next golfer round the ring
-- (bt5 mentions bt1), and bt1 owns the round. So bt1 is answered by bt5;
-- bt2 by bt1; bt3 by bt1 and bt2; bt4 by bt1 and bt3; bt5 by bt1 and bt4.
-- ----------------------------------------------------------------------------
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
VALUES ('00000000-0000-0000-0000-0000000000a1', pg_temp.u('bt1'), 'Course', 'Club', '2026-06-02', 88, 18, 14.2,
        '2026-06-02 20:00-04');
INSERT INTO public.comments (user_id, round_id, content, created_at)
SELECT pg_temp.u('bt' || (k % 5 + 1)), '00000000-0000-0000-0000-0000000000a1',
       '@bt' || ((k + 1) % 5 + 1) || ' great shot on that hole',
       '2026-06-03 00:00-04'::timestamptz + k * interval '129 seconds'
FROM generate_series(0, 1999) k;

-- ----------------------------------------------------------------------------
-- The spammed thread: the victim left 60 comments on host's round; then one
-- account posted 10,000 short comments there (no @mention, so none answers)
-- ----------------------------------------------------------------------------
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
VALUES ('00000000-0000-0000-0000-0000000000b1', pg_temp.u('host'), 'Course', 'Club', '2026-06-02', 88, 18, 14.2,
        '2026-06-02 20:00-04');
INSERT INTO public.comments (user_id, round_id, content, created_at)
SELECT pg_temp.u('victim'), '00000000-0000-0000-0000-0000000000b1', 'What a lovely round that was',
       '2026-06-03 08:00-04'::timestamptz + k * interval '30 minutes'
FROM generate_series(1, 60) k;
INSERT INTO public.comments (user_id, round_id, content, created_at)
SELECT pg_temp.u('spammer'), '00000000-0000-0000-0000-0000000000b1', 'lol nice one',
       '2026-06-03 09:00-04'::timestamptz + k * interval '20 seconds'
FROM generate_series(1, 10000) k;
-- host answers the victim once
INSERT INTO public.comments (user_id, round_id, content, created_at)
VALUES (pg_temp.u('host'), '00000000-0000-0000-0000-0000000000b1', 'Thanks so much', '2026-06-04 12:00-04');

-- ----------------------------------------------------------------------------
-- The oversized comments: quiet commented on another round of host's, and
-- host said thanks; then a brand new account (not established, so it can
-- never score, but its comments are still read) posted 20 comments of
-- about a megabyte each there: "@quiet great shot" and then 200,000 more
-- @mentions. (Sent straight to the API: the app would cut each to 280
-- characters.)
-- ----------------------------------------------------------------------------
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
VALUES ('00000000-0000-0000-0000-0000000000b2', pg_temp.u('host'), 'Course', 'Club', '2026-06-02', 88, 18, 14.2,
        '2026-06-02 21:00-04');
INSERT INTO public.comments (user_id, round_id, content, created_at)
VALUES (pg_temp.u('quiet'), '00000000-0000-0000-0000-0000000000b2', 'Lovely round, well played', '2026-06-03 07:00-04'),
       (pg_temp.u('host'), '00000000-0000-0000-0000-0000000000b2', '@quiet thanks a lot', '2026-06-03 08:00-04');
SELECT tests.create_user('bigmouth@threads.test') AS bigmouth \gset
INSERT INTO public.comments (user_id, round_id, content, created_at)
SELECT :'bigmouth', '00000000-0000-0000-0000-0000000000b2', '@quiet great shot ' || repeat('@abc ', 200000) || k,
       '2026-06-03 10:00-04'::timestamptz + k * interval '1 minute'
FROM generate_series(1, 20) k;

-- ----------------------------------------------------------------------------
-- The mixed thread (for the same-answers check): mx1..mx6 and the fan on 3
-- rounds over 2 weeks, every kind of comment that does and doesn't answer
-- ----------------------------------------------------------------------------
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at, is_private)
VALUES ('00000000-0000-0000-0000-0000000000c1', pg_temp.u('mx1'), 'Course', 'Club', '2026-06-06', 88, 18, 14.2,
        '2026-06-06 20:00-04', false),
       ('00000000-0000-0000-0000-0000000000c2', pg_temp.u('mx2'), 'Course', 'Club', '2026-06-06', 88, 18, 14.2,
        '2026-06-06 20:00-04', false),
       ('00000000-0000-0000-0000-0000000000c3', pg_temp.u('mx3'), 'Course', 'Club', '2026-06-06', 88, 18, 14.2,
        '2026-06-06 20:00-04', true);
INSERT INTO public.comments (user_id, round_id, content, created_at, is_deleted)
SELECT pg_temp.u(who.names[1 + abs(hashtext('by' || k)) % 7]),
       ('00000000-0000-0000-0000-0000000000c' || (1 + abs(hashtext('on' || k)) % 3))::uuid,
       replace(replace(CASE abs(hashtext('say' || k)) % 6
                         WHEN 0 THEN 'gg'
                         WHEN 1 THEN '@{to} how did you play the back nine'
                         WHEN 2 THEN '@{TO} nice'
                         WHEN 3 THEN 'Great round out there'
                         WHEN 4 THEN 'Thanks for the tip @{TO}!'
                         ELSE '@{to}@{to} brilliant stuff' END,
                       '{to}', t.name), '{TO}', upper(t.name)),
       -- about every 100 minutes from Saturday Jun 6, over 14 days
       '2026-06-06 06:00-04'::timestamptz + k * interval '1 hour 41 minutes',
       abs(hashtext('hide' || k)) % 13 = 0
FROM generate_series(0, 199) k
CROSS JOIN (SELECT ARRAY['mx1', 'mx2', 'mx3', 'mx4', 'mx5', 'mx6', 'fan'] AS names) who
CROSS JOIN LATERAL (SELECT who.names[1 + abs(hashtext('to' || k)) % 7] AS name) t;
-- On a quiet round of edo's: edo answers ed1 exactly 72 hours later
-- (counts), and ed2 72 hours and a second later (doesn't)
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
VALUES ('00000000-0000-0000-0000-0000000000d1', pg_temp.u('edo'), 'Course', 'Club', '2026-06-08', 88, 18, 14.2,
        '2026-06-08 20:00-04');
INSERT INTO public.comments (user_id, round_id, content, created_at)
VALUES (pg_temp.u('ed1'), '00000000-0000-0000-0000-0000000000d1', 'Lovely swing today',   '2026-06-09 07:00-04'),
       (pg_temp.u('edo'), '00000000-0000-0000-0000-0000000000d1', 'Thanks for that mate', '2026-06-12 07:00-04'),
       (pg_temp.u('ed2'), '00000000-0000-0000-0000-0000000000d1', 'Lovely swing today',   '2026-06-16 07:00-04'),
       (pg_temp.u('edo'), '00000000-0000-0000-0000-0000000000d1', 'Thanks for that mate', '2026-06-19 07:00:01-04');
-- At the same moment: edo answers at the very moment ed1 comments again (an
-- earlier comment of ed1's makes it an answer), and at the very moment ed2
-- comments for the first time on that round (not an answer: it isn't after
-- anything of ed2's)
INSERT INTO public.rounds (id, user_id, course_name, club_name, played_at, total_score, holes_played,
                           differential, created_at)
VALUES ('00000000-0000-0000-0000-0000000000d2', pg_temp.u('edo'), 'Course', 'Club', '2026-06-15', 88, 18, 14.2,
        '2026-06-15 20:00-04');
INSERT INTO public.comments (user_id, round_id, content, created_at)
VALUES (pg_temp.u('ed1'), '00000000-0000-0000-0000-0000000000d2', 'Lovely swing today',   '2026-06-16 09:00-04'),
       (pg_temp.u('ed1'), '00000000-0000-0000-0000-0000000000d2', 'What a putt at the end', '2026-06-16 10:00-04'),
       (pg_temp.u('edo'), '00000000-0000-0000-0000-0000000000d2', 'Thanks for that mate', '2026-06-16 10:00-04'),
       (pg_temp.u('ed2'), '00000000-0000-0000-0000-0000000000d2', 'Lovely swing today',   '2026-06-17 12:00-04'),
       (pg_temp.u('edo'), '00000000-0000-0000-0000-0000000000d2', 'Thanks for that mate', '2026-06-17 12:00-04');
RESET session_replication_role;
ANALYZE;

SELECT tests.assert_eq((SELECT count(*) FROM public.comments), 2000 + 10061 + 22 + 200 + 4 + 5, '(setup) the comments');
SELECT tests.assert_true((SELECT sum(length(content)) FROM public.comments WHERE user_id = :'bigmouth') > 20000000,
  '(setup) 20 MB of comments');


-- ----------------------------------------------------------------------------
-- 1. The answers are the ones the pair-by-pair rule finds
-- ----------------------------------------------------------------------------
-- The rule as written in docs/weekly_card.md (hole 3), one pair at a time:
-- my scoring comment m, their scoring comment a on the same public round,
-- m < a <= m + 72 hours, a this week, a by the round's golfer or
-- @mentioning me; the different established golfers, earliest first.
CREATE FUNCTION pg_temp.answers_by_pairs(p_user uuid, p_week date) RETURNS uuid[]
LANGUAGE sql AS $$
  SELECT coalesce(array_agg(x.uid ORDER BY x.first_at, x.uid), '{}')
  FROM (
    SELECT a.user_id AS uid, min(a.created_at) AS first_at, max(a.created_at) AS last_at
    FROM public.comments m
    JOIN public.rounds r ON r.id = m.round_id
    JOIN public.profiles ro ON ro.id = r.user_id
    JOIN public.comments a ON a.round_id = m.round_id
    CROSS JOIN (SELECT p_week::timestamp AT TIME ZONE 'America/New_York' AS w_from,
                       (p_week + 7)::timestamp AT TIME ZONE 'America/New_York' AS w_to) w
    WHERE m.user_id = p_user
      AND m.created_at >= w.w_from - interval '72 hours' AND m.created_at < w.w_to
      AND NOT coalesce(m.is_deleted, false)
      AND NOT coalesce(r.is_private, false) AND NOT coalesce(r.is_deleted, false)
      AND NOT coalesce(ro.is_banned, false)
      AND a.user_id <> p_user
      AND NOT coalesce(a.is_deleted, false)
      AND a.created_at > m.created_at AND a.created_at <= m.created_at + interval '72 hours'
      AND a.created_at >= w.w_from AND a.created_at < w.w_to
      AND (a.user_id = r.user_id
           OR public.dogleg_card_mentions(a.content, (SELECT username FROM public.profiles WHERE id = p_user)))
      AND public.dogleg_card_letters(m.content) >= 6
      AND public.dogleg_card_letters(a.content) >= 6
    GROUP BY a.user_id
  ) x
  WHERE public.dogleg_card_established(x.uid, p_user, x.last_at)
$$;
CREATE FUNCTION pg_temp.answers(p_user uuid, p_week date) RETURNS uuid[]
LANGUAGE sql AS $$
  SELECT coalesce(ARRAY(SELECT jsonb_array_elements_text(
           public.dogleg_card_compute(p_user, p_week, 'America/New_York') -> 'holes' -> 2 -> 'ids')::uuid), '{}')
$$;

SELECT tests.assert_eq(
  (SELECT count(*) FROM gs, unnest(ARRAY['2026-06-01', '2026-06-08', '2026-06-15']::date[]) w
   WHERE gs.name IN ('mx1', 'mx2', 'mx3', 'mx4', 'mx5', 'mx6', 'fan', 'ed1', 'ed2', 'edo')
     AND pg_temp.answers(gs.id, w) IS DISTINCT FROM pg_temp.answers_by_pairs(gs.id, w)),
  0::bigint, 'on a mixed thread, every golfer''s answers in every week match the pair-by-pair rule');
SELECT tests.assert_true(
  (SELECT sum(cardinality(pg_temp.answers(gs.id, w))) FROM gs, unnest(ARRAY['2026-06-01', '2026-06-08']::date[]) w
   WHERE gs.name IN ('mx1', 'mx2', 'mx3', 'mx4', 'mx5', 'mx6', 'fan')) >= 10,
  '(and there are plenty of answers to compare)');
SELECT tests.assert_eq(pg_temp.answers(pg_temp.u('ed1'), '2026-06-08'), ARRAY[pg_temp.u('edo')],
  'the round''s golfer answering exactly 72 hours later counts');
SELECT tests.assert_eq(pg_temp.answers(pg_temp.u('ed2'), '2026-06-15'), '{}'::uuid[],
  '...a second over 72 hours doesn''t, nor a reply at the very moment of my first comment there');
SELECT tests.assert_eq(pg_temp.answers(pg_temp.u('ed1'), '2026-06-15'), ARRAY[pg_temp.u('edo')],
  'a reply at the very moment of my second comment answers my first');

-- The busy thread's answers
SELECT tests.assert_eq(
  (SELECT array_agg(gs.name || ':' || (SELECT string_agg(p.username, ',' ORDER BY p.username)
                                       FROM unnest(pg_temp.answers(gs.id, '2026-06-01')) a
                                       JOIN public.profiles p ON p.id = a) ORDER BY gs.name)
   FROM gs WHERE gs.name IN ('bt1', 'bt2', 'bt3', 'bt4', 'bt5')),
  ARRAY['bt1:bt5', 'bt2:bt1', 'bt3:bt1,bt2', 'bt4:bt1,bt3', 'bt5:bt1,bt4'],
  'the busy thread: each golfer is answered by the round''s golfer and whoever @mentions them');
SELECT tests.assert_eq(pg_temp.answers(pg_temp.u('victim'), '2026-06-01'), ARRAY[pg_temp.u('host')],
  'the spammed thread: the victim is answered by the round''s golfer; the spam answers nobody');
SELECT tests.assert_eq(pg_temp.answers(pg_temp.u('quiet'), '2026-06-01'), ARRAY[pg_temp.u('host')],
  'the oversized comments: quiet is answered by the round''s golfer, not by the new account');
SELECT tests.assert_true(public.dogleg_card_mentions('@quiet great shot ' || repeat('@abc ', 200000), 'quiet')
                         AND public.dogleg_card_letters('@quiet great shot ' || repeat('@abc ', 200000)) >= 6,
  '(each of them would score, if its writer were established)');


-- ----------------------------------------------------------------------------
-- 2. Timings
-- ----------------------------------------------------------------------------
UPDATE public.app_settings SET value = jsonb_set(value, '{backfill_from}', '"2026-05-25"') WHERE key = 'weekly_card';
CREATE TEMP TABLE timings (what text, ms numeric);
CREATE FUNCTION pg_temp.timed(p_label text, p_sql text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  t0 timestamptz := clock_timestamp();
  result jsonb;
  ms numeric;
BEGIN
  EXECUTE p_sql INTO result;
  ms := round(extract(epoch FROM clock_timestamp() - t0) * 1000);
  INSERT INTO timings VALUES (p_label, ms);
  RAISE NOTICE '% took % ms', p_label, ms;
  RETURN result;
END $$;

-- The ring call's time budget (flair_settle_ms): once it is used up, the
-- call settles nobody else and answers with the rings already stored, so
-- one slow golfer can't hold up a whole Feed. With a budget of 0 it
-- settles nobody; the rules come back afterwards.
SELECT public.dogleg_card_rules()::text AS rules_before \gset
CREATE FUNCTION pg_temp.set_rules(p jsonb) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE format($q$CREATE OR REPLACE FUNCTION public.dogleg_card_rules() RETURNS jsonb
                    LANGUAGE sql IMMUTABLE SET search_path = public AS %L$q$, format('SELECT %L::jsonb', p));
END $f$;
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"flair_settle_ms": 0}');
SELECT tests.assert_eq(
  public.dogleg_card_flair((SELECT array_agg(id ORDER BY name) FROM gs WHERE name IN ('bt1', 'bt2')), '2026-06-08 12:00-04'),
  '{}'::jsonb, 'a used-up time budget: the ring call settles nobody');
SELECT tests.assert_eq((SELECT count(*) FROM public.weekly_cards), 0::bigint, '...and stores nothing');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);
SELECT tests.assert_eq(public.dogleg_card_rules() ->> 'flair_settle_ms', '1000', '(the rules are back: 1 second)');

-- (Without the fix these take seconds; a cap keeps a failing run short)
SET statement_timeout = '20s';
SELECT pg_temp.timed('one participant''s week (busy thread)',
  format($q$SELECT public.dogleg_card_compute(%L, '2026-06-01', 'America/New_York')$q$, pg_temp.u('bt3')));
SELECT pg_temp.timed('the spammed golfer''s week',
  format($q$SELECT public.dogleg_card_compute(%L, '2026-06-01', 'America/New_York')$q$, pg_temp.u('victim')));
SELECT pg_temp.timed('ring call settling all five participants',
  format($q$SELECT public.dogleg_card_flair(%L::uuid[], '2026-06-08 12:00-04')$q$,
         (SELECT array_agg(id ORDER BY name)::text FROM gs WHERE name IN ('bt1', 'bt2', 'bt3', 'bt4', 'bt5'))));
SELECT pg_temp.timed('the week of a golfer with 20 MB of comments',
  format($q$SELECT public.dogleg_card_compute(%L, '2026-06-01', 'America/New_York')$q$, pg_temp.u('quiet')));
SELECT pg_temp.timed('ring call settling the golfer with 20 MB of comments',
  format($q$SELECT public.dogleg_card_flair(ARRAY[%L, %L]::uuid[], '2026-06-08 12:00-04')$q$,
         pg_temp.u('bt1'), pg_temp.u('quiet')));
RESET statement_timeout;

SELECT tests.assert_eq(
  (SELECT count(*) FROM public.weekly_cards c JOIN gs ON gs.id = c.user_id
   WHERE gs.name IN ('bt1', 'bt2', 'bt3', 'bt4', 'bt5') AND c.week_start = '2026-06-01'), 5::bigint,
  'the ring call stored all five participants'' week');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'one participant%') < 300,
  'one participant''s week on a 2,000-comment thread: under 300 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'the spammed%') < 300,
  'a golfer whose thread got 10,000 spam comments: under 300 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'ring call settling all%') < 1000,
  'the ring call that settles all five: under a second');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'the week of a golfer with 20 MB%') < 300,
  'a golfer who got 20 comments of a megabyte each: under 300 ms');
SELECT tests.assert_true((SELECT ms FROM timings WHERE what LIKE 'ring call settling the golfer with 20 MB%') < 1000,
  '...and the ring call that settles their week: under a second');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.weekly_cards WHERE user_id = pg_temp.u('quiet') AND week_start = '2026-06-01'), 1::bigint,
  '...which stored it');
