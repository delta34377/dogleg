-- ============================================================================
-- test_card_70_clock.sql — comments are dated by the server's clock, not
-- the phone's, and a round's posting time never moves (weekly_card.sql
-- part 8: trg_dogleg_comment_clock, trg_dogleg_round_keep_created,
-- trg_dogleg_partner_linked_at)
-- ============================================================================
-- * The card reads when things happened: Back and Forth's "after your
--   comment, within 72 hours", Welcome Committee's first 5 commenters and
--   its look-back, Gallery's week, Tee It Up's week. If the app could pick
--   those times, a golfer could date a comment before someone else's
--   "thanks" and score an answer nobody gave them, or fill in the weeks
--   before their first read that aren't settled yet.
-- * So for the app (signed-in or signed-out API calls): a new comment gets
--   the server's time whatever it sends; an edit can't move a comment in
--   time or onto another round; an edit can't move a round's posting time.
--   Editing the words of a comment, or a round's date, photo and scores,
--   still works.
-- * Server code and the SQL editor (the database owner) are not affected.
-- * All of it still works after security_hardening.sql is run again, and a
--   partner link made through the app gets the server's link time (the
--   rest of trg_dogleg_partner_linked_at is in test_card_40).
-- The browser's calls go through tests.api_insert / tests.api_update as the
-- signed-in golfer; everything else is written as the owner, with triggers
-- off, relative to now().
-- ============================================================================

CREATE FUNCTION pg_temp.golfer(p_email text, p_joined timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := tests.create_user(p_email);
BEGIN
  UPDATE auth.users SET created_at = p_joined WHERE id = v;
  UPDATE public.profiles SET created_at = p_joined WHERE id = v;
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.round(p_user uuid, p_created timestamptz, p_played date) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                             differential, created_at)
  VALUES (p_user, 'Course', 'Club', p_played, 88, 18, 14.2, p_created)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.comment(p_user uuid, p_round uuid, p_at timestamptz, p_text text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.comments (user_id, round_id, content, created_at) VALUES (p_user, p_round, p_text, p_at)
  RETURNING id INTO v;
  PERFORM set_config('session_replication_role', 'origin', true);
  RETURN v;
END $$;

CREATE FUNCTION pg_temp.hole(p_user uuid, p_week date, p_key text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT h FROM jsonb_array_elements(public.dogleg_card_compute(p_user, p_week, 'America/New_York') -> 'holes') h
  WHERE h ->> 'key' = p_key
$$;

-- ----------------------------------------------------------------------------
-- Everyone is established (an old account, an old counting round, an
-- outside follower), so only the times decide what scores. Each owner
-- posted a round 2 hours ago and thanked someone else on it 30 minutes ago.
-- Mark never talked to them.
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('mark@clock.test', now() - interval '60 days') AS mark \gset
SELECT pg_temp.golfer('own1@clock.test', now() - interval '60 days') AS own1 \gset
SELECT pg_temp.golfer('own2@clock.test', now() - interval '60 days') AS own2 \gset
SELECT pg_temp.golfer('own3@clock.test', now() - interval '60 days') AS own3 \gset
SELECT pg_temp.golfer('outsider@clock.test', now() - interval '60 days') AS outsider \gset
SELECT pg_temp.round(g, now() - interval '20 days', (now() - interval '20 days')::date)
FROM unnest(ARRAY[:'mark', :'own1', :'own2', :'own3']::uuid[]) g;
INSERT INTO public.follows (follower_id, following_id)
SELECT :'outsider', g FROM unnest(ARRAY[:'mark', :'own1', :'own2', :'own3']::uuid[]) g;

SELECT pg_temp.round(:'own1', now() - interval '2 hours', current_date) AS r1 \gset
SELECT pg_temp.round(:'own2', now() - interval '2 hours', current_date) AS r2 \gset
SELECT pg_temp.round(:'own3', now() - interval '2 hours', current_date) AS r3 \gset
SELECT pg_temp.comment(o, r, now() - interval '30 minutes', 'Thanks Sam, great day out')
FROM unnest(ARRAY[:'own1', :'own2', :'own3']::uuid[], ARRAY[:'r1', :'r2', :'r3']::uuid[]) x(o, r);


-- ----------------------------------------------------------------------------
-- 1. Mark tries to date his comments before those "thanks"
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
SELECT clock_timestamp() AS before_posts \gset
-- two comments sent with a time an hour ago...
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'mark', 'round_id', :'r1',
  'content', 'Lovely round mate', 'created_at', now() - interval '60 minutes')) ->> 'created_at' AS c1_at \gset
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'mark', 'round_id', :'r2',
  'content', 'Lovely round mate', 'created_at', now() - interval '60 minutes')) ->> 'created_at' AS c2_at \gset
-- ...and one posted normally, then edited back an hour (and onto another round)
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'mark', 'round_id', :'r3',
  'content', 'Lovely round mate')) AS c3 \gset
SELECT :'c3'::jsonb ->> 'id' AS c3_id, :'c3'::jsonb ->> 'created_at' AS c3_at \gset
SELECT tests.assert_eq(tests.api_update('public.comments',
  jsonb_build_object('created_at', now() - interval '60 minutes'), format('id = %L', :'c3_id')), 1,
  '(the edit itself goes through: it is my own comment)');
SELECT tests.assert_eq(tests.api_update('public.comments',
  jsonb_build_object('round_id', :'r1'), format('id = %L', :'c3_id')), 1, '(so does this one)');
-- editing the words still works
SELECT tests.assert_eq(tests.api_update('public.comments',
  jsonb_build_object('content', 'Lovely round, mate!'), format('id = %L', :'c3_id')), 1, '(and this one)');
RESET ROLE;
SELECT tests.logout();

SELECT tests.assert_true(:'c1_at'::timestamptz >= :'before_posts'::timestamptz
                         AND :'c2_at'::timestamptz >= :'before_posts'::timestamptz,
  'a comment sent with a time an hour ago gets the server''s time instead');
SELECT tests.assert_eq((SELECT created_at FROM public.comments WHERE id = :'c3_id'), :'c3_at'::timestamptz,
  'an edit can''t move a comment back in time');
SELECT tests.assert_eq((SELECT round_id FROM public.comments WHERE id = :'c3_id'), :'r3'::uuid,
  '...or onto another round');
SELECT tests.assert_eq((SELECT content FROM public.comments WHERE id = :'c3_id'), 'Lovely round, mate!',
  '...but editing the words still works');

-- So nobody answered Mark: the "thanks" all came before his comments
SELECT tests.assert_eq(pg_temp.hole(:'mark', public.dogleg_card_week_of(now(), 'America/New_York'), 'answers') - 'ids',
  '{"key": "answers", "mark": null, "n": 0}'::jsonb,
  'back-dated comments don''t turn earlier "thanks" into answers (Back and Forth stays blank)');
SELECT tests.assert_eq(
  pg_temp.hole(:'mark', public.dogleg_card_week_of(now() - interval '1 hour', 'America/New_York'), 'answers') ->> 'n',
  '0', '(nor in the week an hour ago was in)');

-- A real answer, after his comment, still scores
SELECT tests.login_as(:'own1');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'own1', 'round_id', :'r1',
  'content', 'Cheers Mark, it was a good one')) ->> 'created_at' AS answer_at \gset
RESET ROLE;
SELECT tests.logout();
SELECT tests.assert_eq(
  pg_temp.hole(:'mark', public.dogleg_card_week_of(:'answer_at'::timestamptz, 'America/New_York'), 'answers') ->> 'mark',
  'par', 'own1 answering Mark for real: par');


-- ----------------------------------------------------------------------------
-- 2. A round's posting time never moves
-- ----------------------------------------------------------------------------
SELECT pg_temp.round(:'mark', now() - interval '100 days', (now() - interval '100 days')::date) AS old_round \gset
SELECT created_at AS old_created FROM public.rounds WHERE id = :'old_round' \gset
SELECT tests.login_as(:'mark');
SET ROLE authenticated;
-- re-dating last summer's round into this week, with a photo
SELECT tests.assert_eq(tests.api_update('public.rounds',
  jsonb_build_object('created_at', now(), 'played_at', current_date, 'photo_url', 'https://x.test/old.jpg'),
  format('id = %L', :'old_round')), 1, '(my own round: the edit goes through)');
-- a new round sent with a time a month ago (stats_layer.sql already stamps these)
SELECT clock_timestamp() AS before_round \gset
SELECT tests.api_insert('public.rounds', jsonb_build_object('user_id', :'mark', 'course_name', 'Course',
  'played_at', current_date, 'total_score', 90, 'created_at', now() - interval '30 days')) ->> 'created_at' AS new_round_at \gset
RESET ROLE;
SELECT tests.logout();

SELECT tests.assert_eq((SELECT created_at FROM public.rounds WHERE id = :'old_round'), :'old_created'::timestamptz,
  'an edit can''t move when a round was posted');
SELECT tests.assert_eq((SELECT photo_url FROM public.rounds WHERE id = :'old_round'), 'https://x.test/old.jpg',
  '...the rest of the edit still applies');
SELECT tests.assert_true(:'new_round_at'::timestamptz >= :'before_round'::timestamptz,
  'a new round is dated by the server too');
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.rounds
   WHERE user_id = :'mark'
     AND created_at >= public.dogleg_card_week_of(:'new_round_at'::timestamptz, 'America/New_York')::timestamp
                       AT TIME ZONE 'America/New_York'), 1,
  'so only the round really posted this week is in this week (the re-dated one stays where it was)');


-- ----------------------------------------------------------------------------
-- 3. Server code and the SQL editor are not affected
-- ----------------------------------------------------------------------------
UPDATE public.comments SET created_at = '2026-06-01 10:00-04' WHERE id = :'c3_id';
SELECT tests.assert_eq((SELECT created_at FROM public.comments WHERE id = :'c3_id'), '2026-06-01 10:00-04'::timestamptz,
  'the database owner can still change a comment''s time');
INSERT INTO public.comments (user_id, round_id, content, created_at)
VALUES (:'own2', :'r2', 'Imported from the old app', '2026-06-01 11:00-04') RETURNING created_at AS imported_at \gset
SELECT tests.assert_eq(:'imported_at'::timestamptz, '2026-06-01 11:00-04'::timestamptz, '...and insert one with its own time');
UPDATE public.rounds SET created_at = '2026-06-01 10:00-04' WHERE id = :'old_round';
SELECT tests.assert_eq((SELECT created_at FROM public.rounds WHERE id = :'old_round'), '2026-06-01 10:00-04'::timestamptz,
  '...and a round''s');

-- (the triggers doing this)
SELECT tests.assert_eq((SELECT count(*) FROM pg_trigger
                        WHERE tgname IN ('trg_dogleg_comment_clock', 'trg_dogleg_round_keep_created',
                                         'trg_dogleg_partner_linked_at')
                          AND tgenabled <> 'D'), 3, 'all three clock triggers are in place');


-- ----------------------------------------------------------------------------
-- 4. They keep working after security_hardening.sql is run again (it takes
--    EXECUTE away from every dogleg_* function; a trigger doesn't need it)
-- ----------------------------------------------------------------------------
\ir ../security_hardening.sql
SELECT tests.login_as(:'own3');
SET ROLE authenticated;
SELECT tests.api_insert('public.comments', jsonb_build_object('user_id', :'own3', 'round_id', :'r1',
  'content', 'Back again', 'created_at', '2020-01-01')) ->> 'created_at' AS again_at \gset
RESET ROLE;
SELECT tests.assert_true(:'again_at'::timestamptz > now() - interval '1 minute',
  'after the re-run, a comment from the app still gets the server''s time');
-- own1 tags own2 (who follows own1) on r1; own2 then links r2, its round of
-- the same game: the link gets the server's time
INSERT INTO public.follows (follower_id, following_id) VALUES (:'own2', :'own1');
SELECT tests.login_as(:'own1');
SET ROLE authenticated;
SELECT public.set_round_partners(:'r1', ARRAY[:'own2']::uuid[], NULL);
RESET ROLE;
SELECT tests.login_as(:'own2');
SET ROLE authenticated;
SELECT tests.assert_eq(public.link_partner_round(:'r1', :'r2') ->> 'status', 'linked', '(own2 links the rounds)');
RESET ROLE;
SELECT tests.logout();
SELECT tests.assert_eq(
  (SELECT count(*) FROM public.round_partners
   WHERE partner_round_id IN (:'r1', :'r2') AND linked_at > now() - interval '1 minute'), 2::bigint,
  '...and a partner link made through the app gets its link time, both ways');
