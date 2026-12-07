-- ============================================================================
-- test_handicap_10_estimate.sql — the /handicap page's estimate equals the
-- handicap index the app shows after saving the same rounds
-- (handicap_page.sql get_handicap_estimate)
-- ============================================================================
-- Each case: a brand-new golfer (no other rounds, no handicap of their own)
-- saves the rounds exactly the way "Add your recent rounds" does (a total
-- only, oldest first, same-day rounds in list order, one post at a time,
-- through the API as that golfer), and the stats engine works out their
-- index. The estimate for the same list must give the same index and the
-- same differential for every round.
--   3, 5, 8 and 20 rounds; several tees and courses; dates typed out of
--   order and on the same day; a tee without ratings (par at slope 113); an
--   18-hole score the handicap doesn't rate; nine-hole rounds on a
--   nine-hole course and on an 18-hole course (pending nines paired into an
--   index, then converted), with 18s mixed in.
-- Also: the explanation (which differentials the WHS table averages)
-- agrees with dogleg_index_from_diffs for every number of rounds.
-- The rounds in sections 1 to 7 were all played more than a week before
-- they were posted, as rounds typed on "Add your recent rounds" are (those
-- are 9 or more days old): they tell nobody and never take a new golfer's
-- Welcome Committee place (checked in section 1).
-- Section 8: a golfer who arrives with rounds from the calculator saves
-- all of them there with one Save, whatever their dates. With rounds from
-- the last 8 days the estimate still equals the saved index. A round
-- played in the last 7 days is then a fresh round to the database:
-- followers can be told (once for the whole Save), it can take a Welcome
-- Committee place and it counts on the Weekly Card. It is also the
-- golfer's first round for the "posted their first round" welcome, which
-- is used up at that Save even when nobody follows them yet.
-- ============================================================================

-- Course A: tee white 71.5 / 130 (front 35.8/128, back 35.7/132), par 72;
-- tee blue 73.8 / 138. Course B: tee white 69.2 / 121. Course N: a
-- nine-hole course, front nine 35.8 / 128. Course U: a tee with no ratings.
SELECT tests.create_course('hp-a') AS course_a \gset
INSERT INTO public.tees (tee_id, course_id, tee_name, tee_color, slope, course_rating,
                         slope_front9, cr_front9, slope_back9, cr_back9)
VALUES ('hp-a-blue', 'hp-a', 'Blue', 'Blue', 138, 73.8, 136, 36.9, 140, 36.9);
SELECT tests.create_course('hp-b') AS course_b \gset
UPDATE public.tees SET slope = 121, course_rating = 69.2, slope_front9 = 119, cr_front9 = 34.6,
                       slope_back9 = 123, cr_back9 = 34.6
WHERE tee_id = 'hp-b-white';
SELECT tests.create_course('hp-n', 9) AS course_n \gset
SELECT tests.create_course('hp-u') AS course_u \gset
UPDATE public.tees SET slope = NULL, course_rating = NULL, slope_front9 = NULL, cr_front9 = NULL,
                       slope_back9 = NULL, cr_back9 = NULL
WHERE tee_id = 'hp-u-white';

-- One round as the page sends it
CREATE FUNCTION pg_temp.rnd(p_tee text, p_days_ago int, p_score int, p_holes int DEFAULT NULL)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('tee_id', p_tee, 'date', to_char(current_date - p_days_ago, 'YYYY-MM-DD'),
                            'score', p_score)
         || CASE WHEN p_holes IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('holes', p_holes) END
$$;

-- The statements "Add your recent rounds" makes for a list, in the order
-- it saves them, one API post each: (SET ROLE, the post, RESET ROLE), for
-- psql's \gexec (each its own transaction, like each tap's request). The
-- row has what the app sends: the course and tee, the date, the total, 9
-- or 18 holes (a nine as the front nine) and the course's par (72 if none).
CREATE FUNCTION pg_temp.save_statements(p_user uuid, p_rounds jsonb)
RETURNS TABLE (a text, b text, c text) LANGUAGE sql AS $$
  SELECT 'SET ROLE authenticated',
         format('SELECT (tests.api_insert(%L, %L::jsonb) ->> %L) IS NOT NULL AS saved', 'public.rounds',
                jsonb_build_object(
                  'user_id', p_user, 'course_id', t.course_id, 'tee_id', t.tee_id,
                  'course_name', co.course_name, 'club_name', 'Club ' || t.course_id,
                  'played_at', (e ->> 'date') || 'T00:00:00', 'total_score', (e ->> 'score')::int,
                  'holes_declared', h.holes,
                  'front9', CASE WHEN h.holes = 9 THEN (e ->> 'score')::int END,
                  'par', coalesce(co.total_par, 72),
                  'created_at', now())::text,
                'id'),
         'RESET ROLE'
  FROM jsonb_array_elements(p_rounds) WITH ORDINALITY AS x(e, o)
  JOIN public.tees t ON t.tee_id = e ->> 'tee_id'
  JOIN public.courses co ON co.course_id = t.course_id
  CROSS JOIN LATERAL (SELECT coalesce((e ->> 'holes')::int,
                                      CASE WHEN co.num_holes = 9 THEN 9 ELSE 18 END) AS holes) h
  ORDER BY (e ->> 'date')::date, o
$$;

-- The saved golfer vs the estimate: index, and each round's differential
-- (both oldest first)
CREATE FUNCTION pg_temp.check_parity(p_user uuid, p_rounds jsonb, p_label text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  est jsonb := public.get_handicap_estimate(p_rounds);
  saved_index numeric;
  saved_diffs numeric[];
  est_diffs numeric[];
BEGIN
  PERFORM tests.assert_eq(est ->> 'ok', 'true', p_label || ': the estimate answers');
  SELECT handicap_index INTO saved_index FROM public.profiles WHERE id = p_user;
  PERFORM tests.assert_eq((est ->> 'index')::numeric, saved_index,
    p_label || ': the estimate equals the index the app shows after saving');
  SELECT array_agg(differential ORDER BY played_at, created_at) INTO saved_diffs
  FROM public.rounds WHERE user_id = p_user;
  SELECT array_agg((r ->> 'differential')::numeric ORDER BY (r ->> 'date')::date, (r ->> 'i')::int)
  INTO est_diffs FROM jsonb_array_elements(est -> 'rounds') r;
  PERFORM tests.assert_eq(est_diffs, saved_diffs, p_label || ': every round''s differential matches');
  PERFORM tests.assert_eq(jsonb_array_length(est -> 'rounds'), jsonb_array_length(p_rounds),
    p_label || ': one row per round');
END $$;


-- ----------------------------------------------------------------------------
-- 1. Three rounds, one tee: 88 / 92 / 95 at 71.5 / 130 are differentials
--    14.3 / 17.8 / 20.4; three rounds use the lowest minus 2.0: 12.3
-- ----------------------------------------------------------------------------
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 40, 92), pg_temp.rnd('hp-a-white', 30, 88),
                         pg_temp.rnd('hp-a-white', 20, 95))::text AS case3 \gset
SELECT tests.create_user('three@hcp.test') AS u3 \gset
-- a friend (a mutual follow) before anything is saved, so any notification
-- the rounds sent would reach them (checked below)
SELECT tests.create_user('threefan@hcp.test') AS u3fan \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'u3fan', :'u3'), (:'u3', :'u3fan');
SELECT tests.login_as(:'u3');
SELECT * FROM pg_temp.save_statements(:'u3', :'case3') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u3', :'case3', '3 rounds');
SELECT tests.assert_eq((public.get_handicap_estimate(:'case3') ->> 'index')::numeric, 12.3,
  '3 rounds: 14.3 - 2.0 = 12.3 (the WHS table for 3 differentials)');
SELECT tests.assert_eq(public.get_handicap_estimate(:'case3') - 'rounds',
  '{"ok": true, "index": 12.3, "needed": 3, "used": 1, "counting": 3, "adjustment": -2.0, "nine_pairs": false}'::jsonb,
  '3 rounds: the explanation');
SELECT tests.assert_eq(
  (SELECT jsonb_agg(jsonb_build_object('i', r -> 'i', 'd', r -> 'differential', 'in', r -> 'in_index',
                                       'rating', r -> 'rating', 'slope', r -> 'slope') ORDER BY (r ->> 'i')::int)
   FROM jsonb_array_elements(public.get_handicap_estimate(:'case3') -> 'rounds') r),
  '[{"i": 0, "d": 17.8, "in": false, "rating": 71.5, "slope": 130},
    {"i": 1, "d": 14.3, "in": true, "rating": 71.5, "slope": 130},
    {"i": 2, "d": 20.4, "in": false, "rating": 71.5, "slope": 130}]'::jsonb,
  '3 rounds: in the order given, the lowest marked as used, with the tee''s numbers');

-- These three rounds were all played more than a week before they were
-- posted, as rounds typed on "Add your recent rounds" are: nobody heard
-- (their friend followed them before the first one was saved), and
-- none is a new golfer's Welcome round. (Section 8 has rounds from the
-- last 8 days, which a golfer can bring from the calculator.)
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'u3' AND round_id IS NOT NULL), 0,
  'rounds added after the fact notify nobody, not even a mutual follow');
SELECT tests.assert_eq(
  (SELECT bool_or(public.dogleg_card_new_golfer_round(r)) FROM public.rounds r WHERE r.user_id = :'u3'), false,
  '...and none takes a new golfer''s Welcome Committee place');
SELECT tests.assert_eq(
  (SELECT bool_and(public.dogleg_card_backdated(r)) FROM public.rounds r WHERE r.user_id = :'u3'), true,
  '(each is entered after the fact by its date)');
SELECT tests.assert_eq(
  (SELECT bool_or(public.dogleg_card_counted(r)) FROM public.rounds r WHERE r.user_id = :'u3'), false,
  '...and none scores on the Weekly Card (rounds typed on "Add your recent rounds" are 9 or more days old)');


-- ----------------------------------------------------------------------------
-- 2. Five rounds, three tees on two courses, typed out of order
-- ----------------------------------------------------------------------------
SELECT jsonb_build_array(pg_temp.rnd('hp-b-white', 15, 84), pg_temp.rnd('hp-a-blue', 200, 97),
                         pg_temp.rnd('hp-a-white', 60, 90), pg_temp.rnd('hp-a-blue', 9, 89),
                         pg_temp.rnd('hp-b-white', 120, 86))::text AS case5 \gset
SELECT tests.create_user('five@hcp.test') AS u5 \gset
SELECT tests.login_as(:'u5');
SELECT * FROM pg_temp.save_statements(:'u5', :'case5') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u5', :'case5', '5 rounds');
SELECT tests.assert_eq((public.get_handicap_estimate(:'case5') ->> 'used')::int, 1, '5 rounds: the lowest one, no adjustment');


-- ----------------------------------------------------------------------------
-- 3. Eight rounds, two on the same day (list order breaks the tie), one on
--    a tee without ratings (par 72 at slope 113), one 18-hole score the
--    handicap doesn't rate (41: a nine typed as 18)
-- ----------------------------------------------------------------------------
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 100, 91), pg_temp.rnd('hp-u-white', 100, 87),
                         pg_temp.rnd('hp-a-blue', 80, 99), pg_temp.rnd('hp-b-white', 75, 41),
                         pg_temp.rnd('hp-b-white', 50, 85), pg_temp.rnd('hp-a-white', 33, 93),
                         pg_temp.rnd('hp-a-white', 25, 88), pg_temp.rnd('hp-u-white', 11, 90))::text AS case8 \gset
SELECT tests.create_user('eight@hcp.test') AS u8 \gset
SELECT tests.login_as(:'u8');
SELECT * FROM pg_temp.save_statements(:'u8', :'case8') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u8', :'case8', '8 rounds');
SELECT tests.assert_eq(
  (SELECT jsonb_build_object('counting', e -> 'counting', 'used', e -> 'used',
                             'unrated', (SELECT r - 'date' - 'i' - 'course_id' - 'in_index' FROM jsonb_array_elements(e -> 'rounds') r WHERE (r ->> 'i') = '1'),
                             'not_rated', (SELECT r -> 'differential' FROM jsonb_array_elements(e -> 'rounds') r WHERE (r ->> 'i') = '3'))
   FROM (SELECT public.get_handicap_estimate(:'case8') AS e) x),
  '{"counting": 7, "used": 2, "unrated": {"holes": 18, "score": 87, "slope": null, "rating": null, "tee_id": "hp-u-white", "differential": 15.0}, "not_rated": null}'::jsonb,
  '8 rounds: 41 for 18 holes isn''t rated (7 count, best 2 averaged); the unrated tee is scored at par 72 / 113');


-- ----------------------------------------------------------------------------
-- 4. Twenty rounds (the most the page sends) over the last 12 months
-- ----------------------------------------------------------------------------
SELECT jsonb_agg(pg_temp.rnd((ARRAY['hp-a-white', 'hp-a-blue', 'hp-b-white', 'hp-u-white'])[1 + i % 4],
                             10 + (i * 37) % 350 - CASE WHEN i = 7 THEN 0 ELSE 0 END,
                             78 + (i * 7) % 23) ORDER BY i)::text AS case20
FROM generate_series(1, 20) i \gset
SELECT tests.create_user('twenty@hcp.test') AS u20 \gset
SELECT tests.login_as(:'u20');
SELECT * FROM pg_temp.save_statements(:'u20', :'case20') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u20', :'case20', '20 rounds');
SELECT tests.assert_eq((public.get_handicap_estimate(:'case20') ->> 'used')::int, 8, '20 rounds: best 8 of 20');
SELECT tests.assert_eq(
  (SELECT count(*) FROM jsonb_array_elements(public.get_handicap_estimate(:'case20') -> 'rounds') r
   WHERE (r ->> 'in_index')::boolean), 8, '...and 8 are marked as used');
SELECT tests.assert_eq(
  (SELECT round(avg((r ->> 'differential')::numeric), 1)
   FROM jsonb_array_elements(public.get_handicap_estimate(:'case20') -> 'rounds') r WHERE (r ->> 'in_index')::boolean),
  (public.get_handicap_estimate(:'case20') ->> 'index')::numeric, '...whose average is the index');


-- ----------------------------------------------------------------------------
-- 5. Nine-hole rounds. A nine waits for a handicap; two waiting nines pair
--    up into an 18-hole differential; once there is an index they are
--    converted with it (WHS 2024), all as the engine does after each post
-- ----------------------------------------------------------------------------
-- a. six nines on the nine-hole course: three pairs make an index
SELECT jsonb_build_array(pg_temp.rnd('hp-n-white', 90, 44), pg_temp.rnd('hp-n-white', 80, 47),
                         pg_temp.rnd('hp-n-white', 70, 42), pg_temp.rnd('hp-n-white', 60, 45),
                         pg_temp.rnd('hp-n-white', 50, 49), pg_temp.rnd('hp-n-white', 40, 43))::text AS case9a \gset
SELECT tests.create_user('ninea@hcp.test') AS u9a \gset
SELECT tests.login_as(:'u9a');
SELECT * FROM pg_temp.save_statements(:'u9a', :'case9a') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u9a', :'case9a', '6 nines');
SELECT tests.assert_not_null((public.get_handicap_estimate(:'case9a') ->> 'index')::numeric, '6 nines: an index');
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE user_id = :'u9a' AND holes_played = 9), 6::bigint,
  '(saved as nines)');

-- b. two 18s and two nines on the 18-hole course's front nine (holes: 9)
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 90, 90), pg_temp.rnd('hp-a-white', 80, 44, 9),
                         pg_temp.rnd('hp-a-white', 70, 93), pg_temp.rnd('hp-a-white', 60, 46, 9))::text AS case9b \gset
SELECT tests.create_user('nineb@hcp.test') AS u9b \gset
SELECT tests.login_as(:'u9b');
SELECT * FROM pg_temp.save_statements(:'u9b', :'case9b') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u9b', :'case9b', '2 eighteens + 2 nines');
SELECT tests.assert_not_null((public.get_handicap_estimate(:'case9b') ->> 'index')::numeric,
  '2 eighteens + 2 nines: the nines pair up, then convert');

-- c. three nines then three 18s, and an odd nine left waiting
SELECT jsonb_build_array(pg_temp.rnd('hp-n-white', 150, 48), pg_temp.rnd('hp-n-white', 140, 45),
                         pg_temp.rnd('hp-n-white', 130, 51), pg_temp.rnd('hp-b-white', 120, 88),
                         pg_temp.rnd('hp-b-white', 110, 92), pg_temp.rnd('hp-a-white', 100, 95))::text AS case9c \gset
SELECT tests.create_user('ninec@hcp.test') AS u9c \gset
SELECT tests.login_as(:'u9c');
SELECT * FROM pg_temp.save_statements(:'u9c', :'case9c') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u9c', :'case9c', '3 nines then 3 eighteens');

-- d. five nines only: two pairs aren't enough for an index; nothing converts
SELECT jsonb_build_array(pg_temp.rnd('hp-n-white', 50, 44), pg_temp.rnd('hp-n-white', 40, 47),
                         pg_temp.rnd('hp-n-white', 30, 42), pg_temp.rnd('hp-n-white', 20, 45),
                         pg_temp.rnd('hp-n-white', 10, 49))::text AS case9d \gset
SELECT tests.create_user('nined@hcp.test') AS u9d \gset
SELECT tests.login_as(:'u9d');
SELECT * FROM pg_temp.save_statements(:'u9d', :'case9d') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u9d', :'case9d', '5 nines');
SELECT tests.assert_eq(public.get_handicap_estimate(:'case9d') - 'rounds',
  '{"ok": true, "index": null, "needed": 3, "used": null, "counting": 0, "adjustment": null, "nine_pairs": false}'::jsonb,
  '5 nines: no index yet (two pairs), none counted');

-- e. one 18 and two nines, mixed dates: two real + one pair = 3
SELECT jsonb_build_array(pg_temp.rnd('hp-n-white', 30, 46), pg_temp.rnd('hp-a-white', 45, 89),
                         pg_temp.rnd('hp-b-white', 20, 87), pg_temp.rnd('hp-n-white', 12, 44))::text AS case9e \gset
SELECT tests.create_user('ninee@hcp.test') AS u9e \gset
SELECT tests.login_as(:'u9e');
SELECT * FROM pg_temp.save_statements(:'u9e', :'case9e') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'u9e', :'case9e', '2 eighteens + 2 nines on two courses');


-- ----------------------------------------------------------------------------
-- 6. Fewer than 3 counting rounds: no index, and says how many count
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(
  public.get_handicap_estimate(jsonb_build_array(pg_temp.rnd('hp-a-white', 20, 88), pg_temp.rnd('hp-a-white', 10, 91))) - 'rounds',
  '{"ok": true, "index": null, "needed": 3, "used": null, "counting": 2, "adjustment": null, "nine_pairs": false}'::jsonb,
  'two rounds: no estimate yet');


-- ----------------------------------------------------------------------------
-- 7. The explanation matches the WHS table for every number of rounds:
--    the average of the "used" lowest differentials plus the adjustment is
--    dogleg_index_from_diffs, for 3 to 20 differentials
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  n int;
  diffs numeric[];
  t jsonb;
  mine numeric;
BEGIN
  FOR n IN 3 .. 20 LOOP
    SELECT array_agg(d ORDER BY d) INTO diffs
    FROM (SELECT round((5 + ((i * 7919 + n * 104729) % 300) / 10.0)::numeric, 1) AS d
          FROM generate_series(1, n) i) x;
    t := public.dogleg_hcp_table(n);
    SELECT least(round(avg(d) + (t ->> 'adjustment')::numeric, 1), 54.0) INTO mine
    FROM (SELECT d FROM unnest(diffs) d ORDER BY d LIMIT (t ->> 'used')::int) y;
    PERFORM tests.assert_eq(mine, public.dogleg_index_from_diffs(diffs),
      format('the table explanation for %s differentials matches the engine', n));
  END LOOP;
  PERFORM tests.assert_null(public.dogleg_hcp_table(2), 'no explanation under 3');
END $$;


-- ----------------------------------------------------------------------------
-- 8. Rounds from the last 8 days. A golfer who arrives with rounds from the
--    calculator saves every one of them with the one Save on "Add your
--    recent rounds", whatever its date, the same way as the cases above.
--    The estimate must still equal the saved index. A round played 0 to 7
--    days before it is saved is a fresh round to the database, like one
--    posted with Add Round.
-- ----------------------------------------------------------------------------
-- a. Six rounds played 0, 1, 1, 7, 8 and 8 days ago, typed newest first, two
--    of them nine-hole rounds. A friend (a mutual follow) is there before
--    anything is saved.
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 0, 86), pg_temp.rnd('hp-n-white', 1, 44),
                         pg_temp.rnd('hp-b-white', 1, 93), pg_temp.rnd('hp-a-white', 7, 88),
                         pg_temp.rnd('hp-n-white', 8, 46), pg_temp.rnd('hp-a-white', 8, 91))::text AS case_recent \gset
SELECT tests.create_user('recent@hcp.test') AS ur \gset
SELECT tests.create_user('recentfan@hcp.test') AS urfan \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'urfan', :'ur'), (:'ur', :'urfan');
SELECT tests.login_as(:'ur');
SELECT * FROM pg_temp.save_statements(:'ur', :'case_recent') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'ur', :'case_recent', 'rounds from the last 8 days');
SELECT tests.assert_not_null((public.get_handicap_estimate(:'case_recent') ->> 'index')::numeric,
  'rounds from the last 8 days: an index');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.rounds r WHERE r.user_id = :'ur' AND NOT public.dogleg_card_backdated(r)), 4,
  'played 0 to 7 days before saving: 4 of the 6 are fresh rounds, not entered after the fact');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.rounds r WHERE r.user_id = :'ur' AND public.dogleg_card_new_golfer_round(r)), 3,
  '...three of them take the new golfer''s Welcome Committee places');
SELECT tests.assert_eq(
  (SELECT bool_and(public.dogleg_card_counted(r)) FROM public.rounds r WHERE r.user_id = :'ur'), true,
  '...and all six count on the Weekly Card (played within 8 days of saving)');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE actor_id = :'ur' AND user_id = :'urfan' AND round_id IS NOT NULL), 1,
  '...and their friend is told once for the whole Save (one note per golfer per 12 hours)');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications n JOIN public.rounds r ON r.id = n.round_id
   WHERE n.actor_id = :'ur' AND n.user_id = :'urfan' AND n.message LIKE '%posted their first round on Dogleg%'
     AND r.total_score = 88), 1,
  '...as their first round: the round from 7 days ago (the 88) is the first one anyone could be told about');

-- b. An example: three rounds, one played 3 days ago, typed newest
--    first, and nobody follows them yet. 90 / 88 / 92 are differentials
--    16.1 / 17.6 / 17.8; three rounds use the lowest minus 2.0: 14.1
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 3, 90), pg_temp.rnd('hp-b-white', 30, 88),
                         pg_temp.rnd('hp-a-white', 60, 92))::text AS case_one \gset
SELECT tests.create_user('onerecent@hcp.test') AS uo \gset
SELECT tests.login_as(:'uo');
SELECT * FROM pg_temp.save_statements(:'uo', :'case_one') \gexec
SELECT tests.logout();
SELECT pg_temp.check_parity(:'uo', :'case_one', '3 rounds, one from 3 days ago');
SELECT tests.assert_eq((public.get_handicap_estimate(:'case_one') ->> 'index')::numeric, 14.1,
  '3 rounds, one from 3 days ago: 16.1 - 2.0 = 14.1 (the round from this week counts)');
SELECT tests.assert_eq((SELECT count(*) FROM public.notifications WHERE actor_id = :'uo'), 0,
  'no followers: nobody is told');

-- c. Nobody followed that golfer when the rounds were saved, so the "posted
--    their first round" welcome reached nobody and is used up. A friend who
--    follows afterwards hears about the next round as an ordinary round,
--    not as a first round.
SELECT tests.create_user('onefan@hcp.test') AS uofan \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'uofan', :'uo'), (:'uo', :'uofan');
SELECT jsonb_build_array(pg_temp.rnd('hp-a-white', 0, 99))::text AS case_next \gset
SELECT tests.login_as(:'uo');
SELECT * FROM pg_temp.save_statements(:'uo', :'case_next') \gexec
SELECT tests.logout();
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE actor_id = :'uo' AND user_id = :'uofan' AND round_id IS NOT NULL), 1,
  'the next round the golfer posts is told to a friend who followed since');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE actor_id = :'uo' AND user_id = :'uofan' AND type = 'friend_round'), 1,
  '...as an ordinary round');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.notifications
   WHERE actor_id = :'uo' AND message LIKE '%posted their first round%'), 0,
  '...not as a first round: that welcome went with the calculator round from 3 days ago, when nobody followed');
