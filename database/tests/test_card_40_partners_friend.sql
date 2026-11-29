-- ============================================================================
-- test_card_40_partners_friend.sql — hole 5, Playing Partners, and hole 6,
-- Bring a Friend (weekly_card.sql part 4)
-- ============================================================================
-- * Playing Partners counts different ESTABLISHED golfers whose round is
--   linked to one of yours (a round_partners row with partner_round_id set,
--   on either round). Both are counting rounds of the same game (played
--   within a day of each other), and both golfers are credited in the week
--   the LATER of the two was posted, or the week they were linked if that
--   was later (within 8 days, link_days: round_partners.linked_at, the
--   server's time), each only if the other is established from their side.
--   Name-only tags and tags that were never linked don't count. Par 1,
--   birdie 2, eagle 3 (a "full foursome", stored on the card). A tune of
--   posted_within_days or link_days still credits both golfers.
-- * Bring a Friend: par when a golfer joins from your invite this week (a
--   referral); a hole-in-one when an invitee posts their first counting
--   round this week, after joining and within 30 days of it. Each invitee
--   aces once, ever (earlier cards' ace_ids, struck cards included); banned
--   invitees never count.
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

-- A tag on p_round (by its golfer) of p_partner, linked to their round p_theirs (or not)
CREATE FUNCTION pg_temp.tag(p_round uuid, p_partner uuid, p_theirs uuid) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id)
  SELECT p_round, r.user_id, p_partner, p_theirs FROM public.rounds r WHERE r.id = p_round
$$;
-- Two rounds of the same game, linked both ways (what link_partner_round leaves behind)
CREATE FUNCTION pg_temp.link(p_a uuid, p_b uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_temp.tag(p_a, (SELECT user_id FROM public.rounds WHERE id = p_b), p_b);
  SELECT pg_temp.tag(p_b, (SELECT user_id FROM public.rounds WHERE id = p_a), p_a);
$$;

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

-- Settle from May 25 so the weeks below can be stored
UPDATE public.app_settings SET value = jsonb_set(value, '{backfill_from}', '"2026-05-25"') WHERE key = 'weekly_card';


-- ============================================================================
-- PLAYING PARTNERS
-- ============================================================================
-- mark, p1-p3, p7, p8: established (old accounts, a counting round in May,
-- followed by an outsider). p4: an account created Jun 5.
SELECT pg_temp.golfer(g || '@partners.test', '2026-01-01')
FROM unnest(ARRAY['mark', 'p1', 'p2', 'p3', 'p6', 'p7', 'p8', 'outsider']) g;
SELECT pg_temp.golfer('p4@partners.test', '2026-06-05') AS p4 \gset
SELECT tests.user_id('mark@partners.test') AS mark, tests.user_id('p1@partners.test') AS p1,
       tests.user_id('p2@partners.test') AS p2, tests.user_id('p3@partners.test') AS p3,
       tests.user_id('p6@partners.test') AS p6, tests.user_id('p7@partners.test') AS p7,
       tests.user_id('p8@partners.test') AS p8 \gset
SELECT pg_temp.round(tests.user_id(g || '@partners.test'), '2026-05-01 10:00-04', '2026-05-01')
FROM unnest(ARRAY['mark', 'p1', 'p2', 'p3', 'p6', 'p7', 'p8']) g;
SELECT pg_temp.round(:'p4', '2026-06-06 10:00-04', '2026-06-06');
INSERT INTO public.follows (follower_id, following_id)
SELECT tests.user_id('outsider@partners.test'), tests.user_id(g || '@partners.test')
FROM unnest(ARRAY['mark', 'p1', 'p2', 'p3', 'p4', 'p6', 'p7', 'p8']) g;

-- Week of Jun 1: linked with p1 both ways; plus a name-only tag, p6 tagged
-- but never linked, and a row for p2 that points at p1's round
SELECT pg_temp.round(:'mark', '2026-06-02 10:00-04', '2026-06-01') AS ma \gset
SELECT pg_temp.round(:'p1', '2026-06-02 12:00-04', '2026-06-01') AS ta \gset
SELECT pg_temp.link(:'ma', :'ta');
INSERT INTO public.round_partners (round_id, tagger_id, partner_name) VALUES (:'ma', :'mark', 'Uncle Bob');
SELECT pg_temp.tag(:'ma', :'p6', NULL);
SELECT pg_temp.tag(:'ma', :'p2', :'ta');
SELECT tests.assert_eq(pg_temp.hole(:'mark', '2026-06-01', 'partners') - 'ids',
  '{"key": "partners", "mark": "par", "n": 1}'::jsonb,
  'linked both ways: 1 partner (not the name-only tag, not the unlinked one)');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-06-01', 'partners'), ARRAY['p1'], '...p1');
SELECT tests.assert_eq(pg_temp.who(:'p1', '2026-06-01', 'partners'), ARRAY['mark'], 'p1 is credited too');
SELECT tests.assert_eq(pg_temp.mark(:'p2', '2026-06-01', 'partners'), '-', 'a row pointing at someone else''s round: nothing for p2');
SELECT tests.assert_eq(pg_temp.mark(:'p6', '2026-06-01', 'partners'), '-', 'tagged, never logged their own score: nothing');

-- Linked one way only (a row on their round) still counts
DELETE FROM public.round_partners WHERE round_id = :'ma' AND partner_id = :'p1';
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-06-01', 'partners'), ARRAY['p1'], 'a link on their round only: still counts');
SELECT tests.assert_eq(pg_temp.who(:'p1', '2026-06-01', 'partners'), ARRAY['mark'], '...for both');

-- Week of Jun 8: p4's account is 4 days old at the link
SELECT pg_temp.round(:'mark', '2026-06-08 10:00-04', '2026-06-08') AS mb \gset
SELECT pg_temp.round(:'p4', '2026-06-09 10:00-04', '2026-06-08') AS t4 \gset
SELECT pg_temp.link(:'mb', :'t4');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-08', 'partners'), '-', 'a partner who isn''t established: 0');
SELECT tests.assert_eq(pg_temp.who(:'p4', '2026-06-08', 'partners'), ARRAY['mark'],
  '...while p4 scores me: each side checks the OTHER golfer');

-- Week of Jun 15 / Jun 22: my round on Sunday night, p2's on Monday
SELECT pg_temp.round(:'mark', '2026-06-21 20:00-04', '2026-06-21') AS mc \gset
SELECT pg_temp.round(:'p2', '2026-06-22 09:00-04', '2026-06-21') AS tc \gset
SELECT pg_temp.tag(:'tc', :'mark', :'mc');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-15', 'partners'), '-', 'not in the week of the earlier round');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-06-22', 'partners'), ARRAY['p2'], 'credit goes to the later round''s week');
SELECT tests.assert_eq(pg_temp.who(:'p2', '2026-06-22', 'partners'), ARRAY['mark'], '...for both golfers');
SELECT tests.assert_eq(pg_temp.mark(:'p2', '2026-06-15', 'partners'), '-', '(not the week before)');

-- Week of Jun 29: a private partner round; a partner round that isn't a
-- counting round (12 holes); my own round not counting (played 9 days before)
SELECT pg_temp.round(:'mark', '2026-06-30 10:00-04', '2026-06-29') AS md \gset
SELECT pg_temp.link(:'md', pg_temp.round(:'p7', '2026-06-30 12:00-04', '2026-06-29', p_private => true));
SELECT pg_temp.link(:'md', pg_temp.round(:'p8', '2026-06-30 12:00-04', '2026-06-29', p_holes => 12, p_total => 60));
SELECT pg_temp.link(pg_temp.round(:'mark', '2026-07-01 10:00-04', '2026-06-22'),
                    pg_temp.round(:'p1', '2026-06-23 12:00-04', '2026-06-22'));
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-06-29', 'partners'), '-',
  'a private partner round, a 12-hole one, and my own backdated round: 0');
SELECT tests.assert_eq(pg_temp.mark(:'p7', '2026-06-29', 'partners'), '-', '(p7''s private round doesn''t count for p7 either)');

-- Week of Jul 6: three partners, a full foursome
SELECT pg_temp.round(:'mark', '2026-07-07 10:00-04', '2026-07-06') AS me5 \gset
SELECT pg_temp.link(:'me5', pg_temp.round(p, '2026-07-07 12:00-04'::timestamptz + o * interval '1 minute', '2026-07-06'))
FROM unnest(ARRAY[:'p1', :'p2', :'p3']::uuid[]) WITH ORDINALITY u(p, o);
SELECT tests.assert_eq(pg_temp.hole(:'mark', '2026-07-06', 'partners') - 'ids',
  '{"key": "partners", "mark": "eagle", "n": 3}'::jsonb, '3 partners: eagle');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-07-06', 'partners'), ARRAY['p1', 'p2', 'p3'], '...p1, p2 and p3');

-- Week of Jul 13: an old tag re-linked to this week's round scores nothing
-- (it isn't the same game), so one old tag can't be cashed in every week
SELECT pg_temp.round(:'p3', '2026-06-03 10:00-04', '2026-06-02') AS p3old \gset
SELECT pg_temp.link(pg_temp.round(:'mark', '2026-07-14 10:00-04', '2026-07-14'), :'p3old');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-13', 'partners'), '-',
  'an old round of theirs linked to my new one: 0 (played weeks apart)');
-- a day apart is fine (a round played late at night, a zone apart)
SELECT pg_temp.link(pg_temp.round(:'mark', '2026-07-15 10:00-04', '2026-07-15'),
                    pg_temp.round(:'p2', '2026-07-16 10:00-04', '2026-07-14'));
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-07-13', 'partners'), ARRAY['p2'], 'played a day apart: par');

-- Settled: the full foursome is stored on the card (counts only, no ids)
SELECT tests.assert_true(public.dogleg_card_settle(:'mark', '2026-07-14 12:00-04') > 0, '(settled)');
SELECT tests.assert_eq((SELECT foursome FROM public.weekly_cards WHERE user_id = :'mark' AND week_start = '2026-07-06'),
  true, 'the full foursome is stored');
SELECT tests.assert_eq((SELECT holes -> 4 FROM public.weekly_cards WHERE user_id = :'mark' AND week_start = '2026-07-06'),
  '{"key": "partners", "mark": "eagle", "n": 3}'::jsonb, 'stored holes have counts only, never ids');
SELECT tests.assert_eq((SELECT foursome FROM public.weekly_cards WHERE user_id = :'mark' AND week_start = '2026-06-01'),
  false, 'one partner is no foursome');

-- A banned partner stops counting (on the live card)
UPDATE public.profiles SET is_banned = true WHERE id = :'p2';
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-07-13', 'partners'), '-', 'a banned partner: 0');
UPDATE public.profiles SET is_banned = false WHERE id = :'p2';



-- ----------------------------------------------------------------------------
-- A link made after a week has ended counts in the week it was made. The
-- server notes when two rounds were linked (round_partners.linked_at); a
-- link counts in the week of the later of: the two rounds being posted, and
-- the link. So a golfer whose week was already stored when their partner
-- linked still gets the stroke, in the week that is still open, and both
-- golfers get it in the same week, once.
-- ----------------------------------------------------------------------------

-- The link time is the server's: set when a row links two rounds (whatever
-- time it is sent with), kept by other changes, cleared when it's unlinked
SELECT pg_temp.round(:'mark', '2026-08-22 10:00-04', '2026-08-22') AS mg \gset
SELECT pg_temp.round(:'p3', '2026-08-22 12:00-04', '2026-08-22') AS tg \gset
SELECT pg_temp.round(:'p2', '2026-08-22 12:00-04', '2026-08-22') AS tg2 \gset
INSERT INTO public.round_partners (round_id, tagger_id, partner_id, partner_round_id, linked_at)
VALUES (:'mg', :'mark', :'p3', :'tg', '2020-01-01'), (:'mg', :'mark', :'p2', NULL, '2020-01-01');
SELECT tests.assert_true((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p3')
                         > now() - interval '1 minute', 'a row that links two rounds gets the server''s time');
SELECT tests.assert_null((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p2'),
  'a tag that links nothing has no link time');
UPDATE public.round_partners SET linked_at = '2026-08-23 10:00-04' WHERE round_id = :'mg' AND partner_id = :'p3';
UPDATE public.round_partners SET partner_round_id = :'tg' WHERE round_id = :'mg' AND partner_id = :'p3';
SELECT tests.assert_eq((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p3'),
  '2026-08-23 10:00-04'::timestamptz, 'linking to the same round again keeps the time');
UPDATE public.round_partners SET partner_round_id = :'tg2' WHERE round_id = :'mg' AND partner_id = :'p2';
SELECT tests.assert_true((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p2')
                         > now() - interval '1 minute', 'linking a tag later: the time of the link');
UPDATE public.round_partners SET partner_round_id = NULL WHERE round_id = :'mg' AND partner_id = :'p3';
SELECT tests.assert_null((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p3'),
  'unlinked: no link time');
DELETE FROM public.rounds WHERE id = :'tg2';
SELECT tests.assert_null((SELECT linked_at FROM public.round_partners WHERE round_id = :'mg' AND partner_id = :'p2'),
  'their round deleted (the link goes with it): no link time');

-- Week of Aug 3 / Aug 10 (the link times are set by hand to travel in time)
SELECT pg_temp.round(:'mark', '2026-08-08 18:00-04', '2026-08-08') AS mf \gset
SELECT pg_temp.round(:'p1', '2026-08-08 20:00-04', '2026-08-08') AS tf \gset
SELECT pg_temp.link(:'mf', :'tf');
CREATE FUNCTION pg_temp.linked(p_mine uuid, p_theirs uuid, p_mine_row timestamptz, p_their_row timestamptz)
RETURNS void LANGUAGE sql AS $$
  UPDATE public.round_partners SET linked_at = p_mine_row WHERE round_id = p_mine AND partner_round_id = p_theirs;
  UPDATE public.round_partners SET linked_at = p_their_row WHERE round_id = p_theirs AND partner_round_id = p_mine;
$$;
SELECT pg_temp.linked(:'mf', :'tf', '2026-08-10 10:00-04', '2026-08-10 10:00-04');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-03', 'partners'), '-',
  'posted on Saturday, linked on Monday: not on the week the rounds were posted...');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-10', 'partners'), ARRAY['p1'], '...but on the week of the link');
SELECT tests.assert_eq(pg_temp.who(:'p1', '2026-08-10', 'partners'), ARRAY['mark'], '...for both golfers');
SELECT tests.assert_eq(pg_temp.mark(:'p1', '2026-08-03', 'partners'), '-', '(once: not the week before)');
-- exactly 8 days after the later round: still the week of the link
SELECT pg_temp.linked(:'mf', :'tf', '2026-08-16 20:00-04', '2026-08-16 20:00-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-10', 'partners'), ARRAY['p1'], 'linked 8 days later: the week of the link');
-- later than that, a link counts where the rounds are, as before (so a
-- game long past can't be linked into a new week)
SELECT pg_temp.linked(:'mf', :'tf', '2026-08-16 20:01-04', '2026-08-16 20:01-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-03', 'partners'), ARRAY['p1'],
  'linked more than 8 days after both were posted: the week the rounds were posted');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-10', 'partners'), '-', '...not the week of the link');
-- the two rows of one link: the earlier counts (one linked before the
-- server kept link times has none: the rounds' week, as before)
SELECT pg_temp.linked(:'mf', :'tf', NULL, '2026-08-10 10:00-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-03', 'partners'), ARRAY['p1'],
  'a link with no time on one of its rows: the week the rounds were posted');
SELECT pg_temp.linked(:'mf', :'tf', '2026-08-11 10:00-04', '2026-08-10 10:00-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-10', 'partners'), ARRAY['p1'], 'two link times: the earlier one''s week');

-- The longest gap: I posted the day after we played, my partner 8 days
-- after, and we linked 8 days after that (my round is 16 days old by then)
SELECT pg_temp.round(:'mark', '2026-08-01 10:00-04', '2026-07-31') AS mh \gset
SELECT pg_temp.round(:'p1', '2026-08-09 10:00-04', '2026-08-01') AS th \gset
SELECT pg_temp.link(:'mh', :'th');
SELECT pg_temp.linked(:'mh', :'th', '2026-08-17 09:00-04', '2026-08-17 09:00-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-17', 'partners'), ARRAY['p1'],
  'my round posted 16 days before the link still counts');
SELECT tests.assert_eq(pg_temp.who(:'p1', '2026-08-17', 'partners'), ARRAY['mark'], '...for both');

-- The real thing, dated from today: A and B play; each posts their round
-- the evening before this week started (New York), and A tags B. A opens
-- the app on Monday morning, which stores A's finished week, without B.
-- Then B links the round B had already posted (link_partner_round).
SELECT pg_temp.golfer(g || '@partners.test', now() - interval '200 days') FROM unnest(ARRAY['late_a', 'late_b']) g;
SELECT tests.user_id('late_a@partners.test') AS late_a, tests.user_id('late_b@partners.test') AS late_b \gset
INSERT INTO public.follows (follower_id, following_id)
VALUES (tests.user_id('outsider@partners.test'), :'late_a'), (tests.user_id('outsider@partners.test'), :'late_b'),
       (:'late_b', :'late_a');
SELECT pg_temp.round(u, now() - interval '30 days', (now() - interval '30 days')::date)
FROM unnest(ARRAY[:'late_a', :'late_b']::uuid[]) u;
SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date AS this_week \gset
SELECT (:'this_week'::date)::timestamp AT TIME ZONE 'America/New_York' AS monday \gset
SELECT pg_temp.round(:'late_a', :'monday'::timestamptz - interval '3 hours', :'this_week'::date - 1) AS late_ra \gset
SELECT pg_temp.round(:'late_b', :'monday'::timestamptz - interval '2 hours', :'this_week'::date - 1) AS late_rb \gset
SELECT tests.login_as(:'late_a');
SET ROLE authenticated;
SELECT public.set_round_partners(:'late_ra', ARRAY[:'late_b']::uuid[], NULL);
RESET ROLE;
SELECT public.dogleg_card_settle(:'late_a', :'monday'::timestamptz + interval '9 hours');
SELECT tests.login_as(:'late_b');
SET ROLE authenticated;
SELECT tests.assert_eq(public.link_partner_round(:'late_ra', :'late_rb') ->> 'status', 'linked', '(B links the round)');
RESET ROLE;
SELECT tests.logout();
SELECT public.dogleg_card_settle(:'late_b', :'monday'::timestamptz + interval '11 hours');
SELECT tests.assert_eq(
  (SELECT holes -> 4 ->> 'n' FROM public.weekly_cards WHERE user_id = :'late_a' AND week_start = :'this_week'::date - 7),
  '0', '(A''s finished week was stored before the link)');
SELECT tests.assert_eq(pg_temp.who(:'late_a', :'this_week', 'partners'), ARRAY['late_b'],
  'A still gets the partner, on this week''s card');
SELECT tests.assert_eq(pg_temp.who(:'late_b', :'this_week', 'partners'), ARRAY['late_a'], '...and so does B, the same week');
SELECT tests.assert_eq(
  (SELECT holes -> 4 ->> 'n' FROM public.weekly_cards WHERE user_id = :'late_b' AND week_start = :'this_week'::date - 7),
  '0', '...and B only there: one game counts once');

-- ----------------------------------------------------------------------------
-- The two windows follow the rules, separately: posted_within_days (how
-- long after a game its round may be posted) and link_days (how long after
-- both rounds a link still counts in its own week). How far back the hole
-- reads my rounds is worked out from both, so a tune never credits only one
-- golfer of a pair.
-- ----------------------------------------------------------------------------
SELECT tests.assert_eq(public.dogleg_card_rules() ->> 'link_days', '8', 'the link window is its own number: 8 days');
SELECT public.dogleg_card_rules()::text AS rules_before \gset
CREATE FUNCTION pg_temp.set_rules(p jsonb) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE format($q$CREATE OR REPLACE FUNCTION public.dogleg_card_rules() RETURNS jsonb
                    LANGUAGE sql IMMUTABLE SET search_path = public AS %L$q$, format('SELECT %L::jsonb', p));
END $f$;

-- Both raised to 10. I posted the evening before we played (Aug 2, for
-- Aug 3), p2 posted 10 days after playing (Aug 14, for Aug 4), and we
-- linked 10 days after that: my round is 22 days old by then
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"posted_within_days": 10, "link_days": 10}');
SELECT pg_temp.round(:'mark', '2026-08-02 21:00-04', '2026-08-03') AS mt \gset
SELECT pg_temp.round(:'p2', '2026-08-14 10:00-04', '2026-08-04') AS tt \gset
SELECT pg_temp.link(:'mt', :'tt');
SELECT pg_temp.linked(:'mt', :'tt', '2026-08-24 09:00-04', '2026-08-24 09:00-04');
SELECT tests.assert_eq(pg_temp.who(:'p2', '2026-08-24', 'partners'), ARRAY['mark'],
  'both windows at 10 days: p2 gets me in the week of the link...');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-24', 'partners'), ARRAY['p2'],
  '...and I get p2 the same week, though my round is 22 days old');

-- The posting window lowered to 3 days leaves the link window at 8: a link
-- 5 days after both rounds still counts in its own week
SELECT pg_temp.set_rules(:'rules_before'::jsonb || '{"posted_within_days": 3}');
SELECT pg_temp.round(:'mark', '2026-09-01 10:00-04', '2026-09-01') AS mu \gset
SELECT pg_temp.round(:'p3', '2026-09-02 10:00-04', '2026-09-01') AS tu \gset
SELECT pg_temp.link(:'mu', :'tu');
SELECT pg_temp.linked(:'mu', :'tu', '2026-09-07 10:00-04', '2026-09-07 10:00-04');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-09-07', 'partners'), ARRAY['p3'],
  'a shorter posting window doesn''t shorten the link window: the week of the link');
SELECT tests.assert_eq(pg_temp.who(:'p3', '2026-09-07', 'partners'), ARRAY['mark'], '...for both');
SELECT tests.assert_eq(pg_temp.mark(:'mark', '2026-08-31', 'partners'), '-', '(not the week the rounds were posted)');

-- A rules statement saved before link_days existed (the README says to
-- keep one and run it again after a re-run of the file): 8 days, as before
SELECT pg_temp.set_rules(:'rules_before'::jsonb - 'link_days');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-09-07', 'partners'), ARRAY['p3'],
  'rules without link_days: a link 5 days later still counts in its own week');
SELECT tests.assert_eq(pg_temp.who(:'mark', '2026-08-17', 'partners'), ARRAY['p1'],
  '...and the 16-day look-back still works');
SELECT pg_temp.set_rules(:'rules_before'::jsonb);
SELECT tests.assert_eq(public.dogleg_card_rules(), :'rules_before'::jsonb, '(the rules are back)');

-- ============================================================================
-- BRING A FRIEND (each inviter has one case)
-- ============================================================================
SELECT pg_temp.golfer(g || '@friend.test', '2026-01-01')
FROM unnest(ARRAY['host_a', 'host_b', 'host_c', 'host_d', 'host_e', 'host_e2', 'host_f', 'host_g']) g;
SELECT tests.user_id('host_a@friend.test') AS host_a, tests.user_id('host_b@friend.test') AS host_b,
       tests.user_id('host_c@friend.test') AS host_c, tests.user_id('host_d@friend.test') AS host_d,
       tests.user_id('host_e@friend.test') AS host_e, tests.user_id('host_e2@friend.test') AS host_e2,
       tests.user_id('host_f@friend.test') AS host_f, tests.user_id('host_g@friend.test') AS host_g \gset

-- The invitees joined Jun 2; referrals are written by accept_invite
CREATE FUNCTION pg_temp.invitee(p_email text, p_inviter uuid, p_at timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v uuid := pg_temp.golfer(p_email, p_at - interval '1 hour');
BEGIN
  INSERT INTO public.referrals (invitee_id, inviter_id, created_at) VALUES (v, p_inviter, p_at);
  RETURN v;
END $$;
SELECT pg_temp.invitee('i1@friend.test', :'host_a', '2026-06-02 10:00-04') AS i1 \gset
SELECT pg_temp.invitee('i2@friend.test', :'host_b', '2026-06-02 10:00-04') AS i2 \gset
SELECT pg_temp.invitee('i3@friend.test', :'host_c', '2026-06-02 10:00-04') AS i3 \gset
SELECT pg_temp.invitee('i4@friend.test', :'host_d', '2026-06-02 10:00-04') AS i4 \gset
SELECT pg_temp.invitee('i5@friend.test', :'host_e', '2026-06-02 10:00-04') AS i5 \gset
SELECT pg_temp.invitee('i5b@friend.test', :'host_e2', '2026-06-02 10:00-04') AS i5b \gset
SELECT pg_temp.invitee('i6@friend.test', :'host_f', '2026-06-02 10:00-04') AS i6 \gset
SELECT pg_temp.golfer('i7@friend.test', '2026-05-31') AS i7 \gset

-- a join: par
SELECT tests.assert_eq(pg_temp.hole(:'host_a', '2026-06-01', 'friend'),
  '{"key": "friend", "mark": "par", "n": 1, "ids": []}'::jsonb, 'a friend joined from my invite: par');
SELECT tests.assert_eq(pg_temp.mark(:'host_a', '2026-06-08', 'friend'), '-', '(only in the week they joined)');

-- joins one week, first round the next: par, then a hole-in-one
SELECT pg_temp.round(:'i2', '2026-06-10 10:00-04', '2026-06-10');
SELECT tests.assert_eq(pg_temp.mark(:'host_b', '2026-06-01', 'friend'), 'par', 'joined: par');
SELECT tests.assert_eq(pg_temp.hole(:'host_b', '2026-06-08', 'friend'),
  jsonb_build_object('key', 'friend', 'mark', 'ace', 'n', 0, 'ids', jsonb_build_array(:'i2')),
  'their first counting round the next week: a hole-in-one');
SELECT tests.assert_eq(pg_temp.mark(:'i2', '2026-06-08', 'friend'), '-', '(nothing for the invitee)');

-- 31 days after joining from the invite: nothing
SELECT pg_temp.round(:'i3', '2026-07-03 10:01-04', '2026-07-03');
SELECT tests.assert_eq(pg_temp.mark(:'host_c', '2026-06-29', 'friend'), '-', 'a first round 31 days after joining: 0');

-- a private first round, then a public one: the ace is on the public one
SELECT pg_temp.round(:'i4', '2026-06-05 10:00-04', '2026-06-05', p_private => true);
SELECT pg_temp.round(:'i4', '2026-06-12 10:00-04', '2026-06-12');
SELECT tests.assert_eq(pg_temp.hole(:'host_d', '2026-06-01', 'friend') ->> 'mark', 'par',
  'the private first round: just the join''s par');
SELECT tests.assert_eq(pg_temp.mark(:'host_d', '2026-06-08', 'friend'), 'ace', 'the public one: the hole-in-one');

-- joined and posted the same week: the ace (it beats the par)
SELECT pg_temp.round(:'i5', '2026-06-03 10:00-04', '2026-06-03') AS i5r1 \gset
SELECT pg_temp.round(:'i5b', '2026-06-03 10:00-04', '2026-06-03') AS i5br1 \gset
SELECT tests.assert_eq(pg_temp.hole(:'host_e', '2026-06-01', 'friend'),
  jsonb_build_object('key', 'friend', 'mark', 'ace', 'n', 1, 'ids', jsonb_build_array(:'i5')),
  'joined and posted the same week: hole-in-one');

-- An invitee aces once, ever. host_e's week is settled (ace_ids = {i5});
-- then i5's first round goes and their next one becomes the "first".
SELECT public.dogleg_card_settle(:'host_e', '2026-06-09 12:00-04');
SELECT tests.assert_eq((SELECT ace_ids FROM public.weekly_cards WHERE user_id = :'host_e' AND week_start = '2026-06-01'),
  ARRAY[:'i5']::uuid[], 'the ace is stored with the invitee');
DELETE FROM public.rounds WHERE id IN (:'i5r1', :'i5br1');
SELECT pg_temp.round(:'i5', '2026-06-10 10:00-04', '2026-06-10');
SELECT pg_temp.round(:'i5b', '2026-06-10 10:00-04', '2026-06-10');
SELECT tests.assert_eq(pg_temp.mark(:'host_e', '2026-06-08', 'friend'), '-',
  'an invitee whose ace was already counted never aces again');
SELECT tests.assert_eq(pg_temp.mark(:'host_e2', '2026-06-08', 'friend'), 'ace',
  '(the same thing without the earlier stored ace would: the stored ace_ids are the guard)');
UPDATE public.weekly_cards SET voided = true WHERE user_id = :'host_e' AND week_start = '2026-06-01';
SELECT tests.assert_eq(pg_temp.mark(:'host_e', '2026-06-08', 'friend'), '-', '...even after that card was struck');

-- a banned invitee: nothing at all
SELECT pg_temp.round(:'i6', '2026-06-03 10:00-04', '2026-06-03');
UPDATE public.profiles SET is_banned = true WHERE id = :'i6';
SELECT tests.assert_eq(pg_temp.mark(:'host_f', '2026-06-01', 'friend'), '-', 'a banned invitee: no par, no ace');

-- a round posted before joining from the invite is no hole-in-one
SELECT pg_temp.round(:'i7', '2026-06-01 10:00-04', '2026-06-01');
INSERT INTO public.referrals (invitee_id, inviter_id, created_at) VALUES (:'i7', :'host_g', '2026-06-03 10:00-04');
SELECT tests.assert_eq(pg_temp.mark(:'host_g', '2026-06-01', 'friend'), 'par',
  'their first round came before they joined from my invite: just par');
