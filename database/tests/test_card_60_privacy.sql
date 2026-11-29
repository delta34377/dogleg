-- ============================================================================
-- test_card_60_privacy.sql — who can see and do what with the Weekly Card
-- (weekly_card.sql parts 2, 6 and 7)
-- ============================================================================
-- * Nobody reads or writes weekly_cards / weekly_card_state /
--   weekly_card_seasons directly (anon or signed in): every read goes
--   through the functions. Nor reads round_partners.linked_at (when two
--   partners' rounds were linked), also after social_growth.sql runs again.
-- * The internal dogleg_card_* helpers can't be called from the app (also
--   after security_hardening.sql is run again); signed-out visitors can't
--   call the app functions; signed-in ones can.
-- * Someone else's Card Book has no ace names, next title or this week; a
--   banned golfer's book is all zeros; no book contains round or comment ids.
-- * Private rounds never score, the owner's own included; the hints never
--   show private, hidden or banned golfers' rounds, your own, or rounds you
--   already commented on.
-- * Rings: banned golfers have none; only the first 100 ids are read.
-- * Only admins can strike a card.
-- Everything here runs through the real app functions (get_weekly_card,
-- get_card_book, get_card_flair) as a signed-in user, on rows dated
-- relative to now().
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
  p_private boolean DEFAULT false, p_deleted boolean DEFAULT false, p_code text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO public.rounds (user_id, course_name, club_name, played_at, total_score, holes_played,
                             differential, is_private, is_deleted, created_at, short_code)
  VALUES (p_user, 'Course', 'Club', p_played, p_total, p_holes, p_diff, p_private, p_deleted, p_created, p_code)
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

SELECT pg_temp.golfer('me@priv.test', now() - interval '200 days') AS me \gset
SELECT pg_temp.golfer('pal@priv.test', now() - interval '200 days') AS pal \gset
SELECT pg_temp.golfer('banned@priv.test', now() - interval '200 days') AS banned \gset
SELECT pg_temp.golfer('admin@priv.test', now() - interval '200 days') AS admin \gset
SELECT tests.make_admin(:'admin');


-- ----------------------------------------------------------------------------
-- 1. The tables: no direct access at all
-- ----------------------------------------------------------------------------
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed, tier)
VALUES (:'pal', date_trunc('week', now() AT TIME ZONE 'America/New_York')::date - 7, 'America/New_York', 2026, 6,
        false, '[]', 4, -5, true, 'red');

SELECT tests.login_as(:'pal');
SET ROLE authenticated;
SELECT tests.expect_error('SELECT * FROM public.weekly_cards', '42501');
SELECT tests.expect_error('SELECT * FROM public.weekly_card_state', '42501');
SELECT tests.expect_error('SELECT * FROM public.weekly_card_seasons', '42501');
SELECT tests.expect_error($q$INSERT INTO public.weekly_card_seasons (season, rules) VALUES (2030, '{}')$q$, '42501');
SELECT tests.expect_error(format($q$INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter,
  holes, thru, to_par, signed, tier) VALUES (%L, '2026-06-01', 'UTC', 2026, 6, false, '[]', 6, -9, true, 'lights_out')$q$,
  :'pal'), '42501');
SELECT tests.expect_error(format($q$INSERT INTO public.weekly_card_state (user_id, tz) VALUES (%L, 'UTC')$q$, :'pal'), '42501');
SELECT tests.expect_error(format($q$UPDATE public.weekly_cards SET to_par = -9 WHERE user_id = %L$q$, :'pal'), '42501');
SELECT tests.expect_error('UPDATE public.weekly_card_state SET tz = ''UTC''', '42501');
SELECT tests.expect_error(format($q$DELETE FROM public.weekly_cards WHERE user_id = %L$q$, :'pal'), '42501');
SELECT tests.expect_error('DELETE FROM public.weekly_card_state', '42501');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT * FROM public.weekly_cards', '42501');
SELECT tests.expect_error('SELECT * FROM public.weekly_card_state', '42501');
SELECT tests.expect_error(format($q$DELETE FROM public.weekly_cards WHERE user_id = %L$q$, :'pal'), '42501');
SELECT tests.expect_error(format($q$INSERT INTO public.weekly_card_state (user_id) VALUES (%L)$q$, :'pal'), '42501');
RESET ROLE;
SELECT tests.logout();

SELECT tests.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.weekly_cards'::regclass),
  'row level security is on (weekly_cards)');
SELECT tests.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.weekly_card_state'::regclass),
  'row level security is on (weekly_card_state)');
SELECT tests.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.weekly_card_seasons'::regclass),
  'row level security is on (weekly_card_seasons)');
SELECT tests.assert_eq((SELECT count(*) FROM pg_policies
                        WHERE tablename IN ('weekly_cards', 'weekly_card_state', 'weekly_card_seasons')), 0::bigint,
  'and there are no policies: nothing gets through');


-- ----------------------------------------------------------------------------
-- 2. Who may call what (also after security_hardening.sql runs again)
-- ----------------------------------------------------------------------------
\ir ../security_hardening.sql

SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'dogleg\_card\_%'
     AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  0, 'no dogleg_card_* helper is callable by anon or authenticated');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'dogleg\_card\_%'
     AND (p.prosecdef OR NOT coalesce(p.proconfig, '{}') @> ARRAY['search_path=public'])),
  0, 'none of them is SECURITY DEFINER, and each pins its search_path');
SELECT tests.assert_eq(
  (SELECT count(*) FROM pg_proc p
   WHERE p.oid IN ('public.get_weekly_card(text)'::regprocedure, 'public.get_card_book(uuid)'::regprocedure,
                   'public.get_card_flair(uuid[])'::regprocedure, 'public.void_weekly_card_admin(uuid, date)'::regprocedure)
     AND p.prosecdef AND p.proconfig @> ARRAY['search_path=public']
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')),
  4, 'the 4 app functions: SECURITY DEFINER, search_path pinned, signed-in golfers only');

SELECT tests.login_as(:'pal');
SET ROLE authenticated;
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_compute(%L, '2026-06-01', 'UTC')$q$, :'me'), '42501');
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_settle(%L)$q$, :'me'), '42501');
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_weekly(%L, 'UTC', now())$q$, :'me'), '42501');
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_book(%L, %L, now())$q$, :'me', :'me'), '42501');
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_flair(ARRAY[%L]::uuid[], now())$q$, :'me'), '42501');
SELECT tests.expect_error(format($q$SELECT public.dogleg_card_established(%L, %L, now())$q$, :'me', :'pal'), '42501');
SELECT tests.expect_error('SELECT public.dogleg_card_rules()', '42501');
SELECT tests.expect_error(format($q$SELECT public.void_weekly_card_admin(%L, '2026-06-01')$q$, :'me'), '42501', 'Admins only');
RESET ROLE;

SELECT tests.login_anon();
SET ROLE anon;
SELECT tests.expect_error('SELECT public.get_weekly_card()', '42501');
SELECT tests.expect_error('SELECT public.get_card_book()', '42501');
SELECT tests.expect_error(format($q$SELECT public.get_card_book(%L)$q$, :'pal'), '42501');
SELECT tests.expect_error(format($q$SELECT public.get_card_flair(ARRAY[%L]::uuid[])$q$, :'pal'), '42501');
SELECT tests.expect_error(format($q$SELECT public.void_weekly_card_admin(%L, '2026-06-01')$q$, :'pal'), '42501');
RESET ROLE;
SELECT tests.logout();
SET ROLE authenticated;
SELECT tests.expect_error('SELECT public.get_weekly_card()', '42501', 'Sign in first');
SELECT tests.expect_error('SELECT public.get_card_book()', '42501', 'Sign in first');
SELECT tests.expect_error('SELECT public.get_card_flair(ARRAY[]::uuid[])', '42501', 'Sign in first');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 3. Private rounds never score (your own included); the hints
-- ----------------------------------------------------------------------------
INSERT INTO public.follows (follower_id, following_id) VALUES (:'me', :'pal'), (:'me', :'banned');
SELECT pg_temp.round(:'me', now(), current_date, p_private => true);
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_card('America/New_York') AS card \gset
RESET ROLE;
SELECT tests.assert_eq(:'card'::jsonb -> 'holes' -> 0 ->> 'mark', NULL, 'my own private round doesn''t score on my own card');
SELECT tests.assert_eq(:'card'::jsonb -> 'holes' -> 0 ->> 'n', '0', '...it isn''t even counted');
SELECT tests.assert_false(:'card'::jsonb::text LIKE '%"ids"%', 'the card never carries golfer ids');

-- Friend rounds for the Gallery hint: pal's newest public round wins over
-- the private, hidden and older ones; a banned golfer's never shows
SELECT pg_temp.round(:'pal', now() - interval '3 hours', current_date, p_code => 'PALOLD');
SELECT pg_temp.round(:'pal', now() - interval '2 hours', current_date, p_code => 'PALNEW') AS palnew \gset
SELECT pg_temp.round(:'pal', now() - interval '1 hour', current_date, p_private => true, p_code => 'PALPRV');
SELECT pg_temp.round(:'pal', now() - interval '30 minutes', current_date, p_deleted => true, p_code => 'PALHID');
SELECT pg_temp.round(:'banned', now() - interval '10 minutes', current_date, p_code => 'BANNED');
UPDATE public.profiles SET is_banned = true WHERE id = :'banned';

-- New golfers for the Welcome hint (accounts from this week)
SELECT pg_temp.golfer(g || '@priv.test', now() - interval '2 days')
FROM unnest(ARRAY['n_quiet', 'n_one', 'n_busy', 'n_priv', 'n_hidden', 'n_banned', 'n_seen', 'c1', 'c2', 'c3']) g;
CREATE FUNCTION pg_temp.u(p text) RETURNS uuid LANGUAGE sql AS $$ SELECT tests.user_id(p || '@priv.test') $$;
SELECT pg_temp.round(pg_temp.u('n_quiet'), now() - interval '5 hours', current_date, p_code => 'NQUIET') AS nquiet \gset
SELECT pg_temp.round(pg_temp.u('n_one'), now() - interval '4 hours', current_date, p_code => 'NONE') AS none_r \gset
SELECT pg_temp.round(pg_temp.u('n_busy'), now() - interval '3 hours', current_date, p_code => 'NBUSY') AS nbusy \gset
SELECT pg_temp.round(pg_temp.u('n_priv'), now() - interval '3 hours', current_date, p_private => true, p_code => 'NPRIV');
SELECT pg_temp.round(pg_temp.u('n_hidden'), now() - interval '3 hours', current_date, p_deleted => true, p_code => 'NHIDE');
SELECT pg_temp.round(pg_temp.u('n_banned'), now() - interval '3 hours', current_date, p_code => 'NBAN');
UPDATE public.profiles SET is_banned = true WHERE id = pg_temp.u('n_banned');
SELECT pg_temp.round(pg_temp.u('n_seen'), now() - interval '3 hours', current_date, p_code => 'NSEEN') AS nseen \gset
SELECT pg_temp.comment(pg_temp.u('c1'), :'none_r', now() - interval '1 hour', 'Welcome to Dogleg!');
SELECT pg_temp.comment(pg_temp.u('n_one'), :'none_r', now() - interval '50 minutes', 'Thanks a lot');   -- the golfer's own: not a commenter
SELECT pg_temp.comment(pg_temp.u(c), :'nbusy', now() - interval '1 hour', 'Welcome to Dogleg!') FROM unnest(ARRAY['c1', 'c2', 'c3']) c;
SELECT pg_temp.comment(:'me', :'nseen', now() - interval '1 hour', 'Welcome to Dogleg!');
-- my own new-looking account's round never shows to me
SELECT pg_temp.round(:'me', now(), current_date, p_code => 'MINE');

SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_card('America/New_York') AS card \gset
RESET ROLE;
SELECT tests.assert_eq(:'card'::jsonb -> 'hints' -> 'friend_round',
  jsonb_build_object('round_id', :'palnew', 'short_code', 'PALNEW', 'username', 'pal'),
  'Gallery hint: the newest public round of someone I follow (not private, hidden or banned)');
SELECT tests.assert_eq(:'card'::jsonb -> 'hints' -> 'follows', '1'::jsonb, 'I follow 1 golfer who isn''t banned');
SELECT tests.assert_eq(
  (SELECT array_agg((h ->> 'short_code') || ' ' || (h ->> 'commenters') ORDER BY o)
   FROM jsonb_array_elements(:'card'::jsonb -> 'hints' -> 'new_golfer_rounds') WITH ORDINALITY x(h, o)),
  ARRAY['NQUIET 0', 'NONE 1'],
  'Welcome hint: fewest commenters first; never 3 commenters, private, hidden, banned, mine or already greeted');
SELECT tests.assert_eq(
  (SELECT h ->> 'username' FROM jsonb_array_elements(:'card'::jsonb -> 'hints' -> 'new_golfer_rounds') h
   WHERE h ->> 'short_code' = 'NQUIET'), 'n_quiet', '...with the golfer''s name');

-- Only a new golfer's first 3 rounds, posted within 30 days of joining:
-- n_four's first three already have 3 commenters each, and its quiet 4th
-- round never shows; nor does n_late's first round, 31 days after joining
SELECT pg_temp.golfer('n_four@priv.test', now() - interval '6 days') AS nfour \gset
SELECT pg_temp.golfer('n_late@priv.test', now() - interval '31 days') AS nlate \gset
SELECT pg_temp.round(:'nfour', now() - interval '5 days', (now() - interval '5 days')::date) AS nf1 \gset
SELECT pg_temp.round(:'nfour', now() - interval '4 days', (now() - interval '4 days')::date) AS nf2 \gset
SELECT pg_temp.round(:'nfour', now() - interval '3 days', (now() - interval '3 days')::date) AS nf3 \gset
SELECT pg_temp.comment(pg_temp.u(c), r, now() - interval '2 hours', 'Welcome to Dogleg!')
FROM unnest(ARRAY[:'nf1', :'nf2', :'nf3']::uuid[]) r, unnest(ARRAY['c1', 'c2', 'c3']) c;
SELECT pg_temp.round(:'nfour', now() - interval '20 minutes', current_date, p_code => 'NFOURTH');
SELECT pg_temp.round(:'nlate', now() - interval '10 minutes', current_date, p_code => 'NLATE');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_card('America/New_York') AS card2 \gset
RESET ROLE;
SELECT tests.assert_eq(
  (SELECT array_agg(h ->> 'short_code' ORDER BY o)
   FROM jsonb_array_elements(:'card2'::jsonb -> 'hints' -> 'new_golfer_rounds') WITH ORDINALITY x(h, o)),
  ARRAY['NQUIET', 'NONE'],
  'Welcome hint: never a new golfer''s 4th round, or a round posted more than 30 days after joining');
SELECT tests.assert_eq(:'card'::jsonb -> 'holes' -> 0 ->> 'mark', 'par', '(my public round counts)');

-- Commenting on pal's round moves the hint to the next one (a "gg" doesn't
-- score, so pal doesn't count yet)...
SELECT pg_temp.comment(:'me', :'palnew', now(), 'gg');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_weekly_card('America/New_York') -> 'hints' -> 'friend_round' ->> 'short_code', 'PALOLD',
  'a round I commented on is no longer the hint');
RESET ROLE;
-- ...and once a comment of mine scores, pal counts on Gallery this week, so
-- none of pal's rounds is offered (a second comment can't raise the hole)
SELECT pg_temp.comment(:'me', :'palnew', now(), 'Nice round mate');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_weekly_card('America/New_York') AS card3 \gset
RESET ROLE;
SELECT tests.assert_eq(:'card3'::jsonb -> 'holes' -> 1 ->> 'mark', 'par', '(pal cheered: Gallery par)');
SELECT tests.assert_eq(:'card3'::jsonb -> 'hints' -> 'friend_round', 'null'::jsonb,
  'a friend already cheered this week is no longer the hint');
SELECT tests.assert_false(:'card3'::jsonb::text LIKE '%"ids"%', 'the card still never carries golfer ids');


-- ----------------------------------------------------------------------------
-- 4. Books: yours, someone else's, a banned golfer's
-- ----------------------------------------------------------------------------
-- pal invited jake; jake's first round aced on pal's card last week
SELECT pg_temp.golfer('jake@priv.test', now() - interval '20 days') AS jake \gset
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed, tier, ace_ids)
VALUES (:'pal', date_trunc('week', now() AT TIME ZONE 'America/New_York')::date - 14, 'America/New_York', 2026, 6,
        false, '[]', 4, -4, true, 'red', ARRAY[:'jake']::uuid[]);

SELECT tests.login_as(:'pal');
SET ROLE authenticated;
SELECT public.get_card_book() AS own \gset
SELECT public.get_card_book(:'pal') AS own2 \gset
RESET ROLE;
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_card_book(:'pal') AS theirs \gset
SELECT public.get_card_book(:'banned') AS bannedbook \gset
SELECT public.get_card_book(gen_random_uuid()) AS nobody \gset
RESET ROLE;

SELECT tests.assert_eq(:'own'::jsonb ->> 'is_me', 'true', 'my own book');
SELECT tests.assert_eq(:'own'::jsonb -> 'ace_names', '["jake"]'::jsonb, '...names the golfers whose first round aced');
SELECT tests.assert_true(:'own'::jsonb ? 'next_title' AND :'own'::jsonb ? 'this_week', '...with the next title and this week');
SELECT tests.assert_eq(:'own2'::jsonb, :'own'::jsonb, 'passing my own id is the same as passing none');
SELECT tests.assert_eq(:'theirs'::jsonb ->> 'is_me', 'false', 'someone else''s book');
SELECT tests.assert_false(:'theirs'::jsonb ? 'ace_names', '...has no ace names');
SELECT tests.assert_false(:'theirs'::jsonb ? 'next_title', '...no next title');
SELECT tests.assert_false(:'theirs'::jsonb ? 'this_week', '...and nothing about this week');
SELECT tests.assert_eq(:'theirs'::jsonb ->> 'aces', '1', '...only the count of hole-in-ones');
SELECT tests.assert_eq(:'theirs'::jsonb -> 'last_week', '{"to_par": -5, "tier": "red"}'::jsonb, '...and last week''s ring');
SELECT tests.assert_false(:'theirs'::jsonb::text LIKE '%' || :'jake' || '%', 'no invitee ids in it');
SELECT tests.assert_false(:'own'::jsonb::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-', 'no ids of any kind in a book (not even my own)');

-- a banned golfer (with a red card stored) and an unknown id: all zeros
INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes, thru, to_par, signed, tier)
VALUES (:'banned', date_trunc('week', now() AT TIME ZONE 'America/New_York')::date - 7, 'America/New_York', 2026, 6,
        false, '[]', 6, -7, true, 'lights_out');
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT public.get_card_book(:'banned') AS bannedbook \gset
SELECT public.get_card_flair(ARRAY[:'banned', :'pal']::uuid[]) AS flair \gset
RESET ROLE;
SELECT tests.assert_eq(:'bannedbook'::jsonb - 'season',
  '{"enabled": true, "is_me": false, "signed": 0, "red": 0, "lights_out": 0, "best": null, "title": null,
    "past_titles": [], "tags": [], "full_bag": false, "card_pr": null, "aces": 0, "welcomes": 0,
    "foursomes": 0, "lights_out_total": 0, "last_week": null}'::jsonb,
  'a banned golfer''s book: zeros, empty lists, nulls');
SELECT tests.assert_eq(:'nobody'::jsonb - 'season', :'bannedbook'::jsonb - 'season', 'an unknown id: the same');
SELECT tests.assert_eq(:'flair'::jsonb, jsonb_build_object(:'pal', jsonb_build_object('tier', 'red', 'to_par', -5)),
  'rings: a banned golfer has none');

-- The banned golfer's own reads
SELECT tests.login_as(:'banned');
SET ROLE authenticated;
SELECT tests.assert_eq(public.get_weekly_card(), '{"enabled": false}'::jsonb, 'a banned golfer has no card');
SELECT tests.assert_eq(public.get_card_book() ->> 'signed', '0', '...and an empty book');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 5. Rings: the first 100 ids only; struck cards and other weeks don't show
-- ----------------------------------------------------------------------------
SELECT tests.login_as(:'me');
SET ROLE authenticated;
SELECT tests.assert_eq(
  public.get_card_flair(array_cat(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 100)), ARRAY[:'pal']::uuid[])),
  '{}'::jsonb, 'only the first 100 ids are read');
SELECT tests.assert_eq(public.get_card_flair(ARRAY[:'pal', :'pal', NULL]::uuid[]) -> :'pal' ->> 'tier', 'red',
  'duplicates and nulls are fine');
SELECT tests.assert_eq(public.get_card_flair(NULL), '{}'::jsonb, 'no ids: {}');
RESET ROLE;


-- ----------------------------------------------------------------------------
-- 6. Only admins strike cards
-- ----------------------------------------------------------------------------
SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date - 7 AS last_week \gset
SELECT tests.login_as(:'pal');
SET ROLE authenticated;
SELECT tests.expect_error(format('SELECT public.void_weekly_card_admin(%L, %L)', :'pal', :'last_week'), '42501', 'Admins only');
RESET ROLE;
SELECT tests.assert_false((SELECT voided FROM public.weekly_cards WHERE user_id = :'pal' AND week_start = :'last_week'),
  'not even your own card');
SELECT tests.login_as(:'admin');
SET ROLE authenticated;
SELECT tests.assert_eq(public.void_weekly_card_admin(:'pal', :'last_week'), '{"voided": 1}'::jsonb, 'an admin can');
SELECT tests.assert_eq(public.get_card_flair(ARRAY[:'pal']::uuid[]), '{}'::jsonb, '...and the ring is gone');
SELECT tests.assert_eq(public.get_card_book(:'pal') -> 'last_week', 'null'::jsonb, '...and the chip');
RESET ROLE;
SELECT tests.logout();


-- ----------------------------------------------------------------------------
-- 7. When two partners' rounds were linked (round_partners.linked_at) is
--    for the card only. Signed-in golfers may read round_partners where
--    they can see the round (social_growth.sql), but not that column: it
--    would tell them when the partner's round, maybe private or hidden by
--    now, was linked. Also after social_growth.sql runs again.
-- ----------------------------------------------------------------------------
SELECT pg_temp.golfer('fan@priv.test', now() - interval '200 days') AS fan \gset
INSERT INTO public.follows (follower_id, following_id) VALUES (:'fan', :'me');
SELECT pg_temp.round(:'me', now() - interval '2 hours', current_date) AS my_game \gset
SELECT pg_temp.round(:'pal', now() - interval '1 hour', current_date, p_private => true) AS pal_game \gset
INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id)
VALUES (:'my_game', :'me', :'pal', :'pal_game');
SELECT tests.assert_true((SELECT linked_at IS NOT NULL FROM public.round_partners WHERE round_id = :'my_game'),
  '(the link has a time)');

CREATE FUNCTION pg_temp.link_time_hidden(p_label text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM tests.assert_false(has_column_privilege('authenticated', 'public.round_partners', 'linked_at', 'SELECT'),
    p_label || ': signed-in golfers can''t read linked_at');
  PERFORM tests.assert_true(has_column_privilege('authenticated', 'public.round_partners', 'partner_round_id', 'SELECT'),
    p_label || ': ...but can still read the columns social_growth.sql gives them');
  PERFORM tests.assert_false(has_column_privilege('anon', 'public.round_partners', 'linked_at', 'SELECT')
                             OR has_column_privilege('authenticated', 'public.round_partners', 'linked_at', 'UPDATE')
                             OR has_column_privilege('authenticated', 'public.round_partners', 'linked_at', 'INSERT'),
    p_label || ': nobody in the app writes it, and signed-out visitors read nothing');
END $f$;
SELECT pg_temp.link_time_hidden('after weekly_card.sql');

SELECT tests.login_as(:'fan');
SET ROLE authenticated;
SELECT tests.assert_eq((SELECT count(*) FROM public.round_partners WHERE round_id = :'my_game'), 1::bigint,
  'a follower sees my round''s partner row');
SELECT tests.expect_error(format('SELECT linked_at FROM public.round_partners WHERE round_id = %L', :'my_game'), '42501');
SELECT tests.expect_error('SELECT * FROM public.round_partners', '42501');
SELECT tests.assert_eq((SELECT count(*) FROM public.rounds WHERE id = :'pal_game'), 0::bigint,
  '(pal''s round of the game is private: the follower can''t see it)');
RESET ROLE;
SELECT tests.logout();

\ir ../social_growth.sql
SELECT pg_temp.link_time_hidden('after social_growth.sql runs again');
