-- ============================================================================
-- Dogleg — The Weekly Card (2026-11): a weekly six-hole social scorecard
-- ============================================================================
-- WHAT THIS ADDS (the design is docs/weekly_card.md)
--   Every Monday each golfer gets a blank six-hole card for the social side
--   of golf, scored like golf with no bogeys: a hole you skip just stays
--   blank. The holes: 1 Tee It Up (post a round), 2 Gallery (comment on
--   friends' rounds), 3 Back and Forth (golfers answer your comments),
--   4 Welcome Committee (say hi to new golfers), 5 Playing Partners (friends
--   log their own score of a game you played together), 6 Bring a Friend (a
--   friend joins from your invite; their first round is a hole-in-one).
--   Holes 1, 2 and 4 top out at birdie (-1); holes 3, 5 and 6 go to eagle
--   (-2), so the best cards always need real friends. 3 holes sign a card
--   (2 under winter rules, Dec-Feb); -4 or better is "In the red" (a red ring
--   on your avatar all next week), -6 or better is "Lights out" (gold). Your
--   golf score never counts.
--   * public.weekly_cards: one frozen row per golfer per finished week.
--   * public.weekly_card_state: each golfer's locked time zone and how far
--     their weeks are settled.
--   * public.weekly_card_seasons: the numbers each ended season was graded
--     with, so a later tune never changes its titles or bag tags.
--   * get_weekly_card(time zone): this week's card, live, plus last week's
--     result, friends in the red, the season so far and hints (the Feed).
--   * get_card_book(user): the Card Book on a profile (season, bag tags,
--     titles, card PR, collectibles, last week's ring).
--   * get_card_flair(user ids): last week's red or gold rings for the
--     authors on a Feed page.
--   * void_weekly_card_admin(user, week): admins strike a card.
--   There is no scheduled job: a finished week is scored ("settled") the
--   first time anyone reads it after Monday 00:00 in the golfer's zone.
--   Nobody can read the tables directly; every read goes through the
--   functions above, which check who is asking.
--
-- HOW TO RUN (details, checks and rollback: database/README.md)
--   Run it AFTER social_growth.sql (since December 2026 it needs that
--   file's latest version: it shares its "entered after the fact" rule, so
--   a golfer's old rounds typed in later never take a new golfer's
--   Welcome Committee places). Supabase dashboard -> SQL Editor -> New
--   query -> paste this ENTIRE file -> Run. One transaction: if anything
--   fails, NOTHING changes. Safe to re-run (it never moves the launch dates
--   and never deletes a card). It ends with a small report.
--   You do NOT need to re-run security_hardening.sql afterwards: this file
--   adds no columns to profiles/rounds/comments, writes no notifications,
--   and locks its own internal functions. Its only changes to posting are
--   tiny triggers (PART 8): two make the server's clock, not the phone's,
--   the time of a comment, and stop an edit moving a comment or a round in
--   time; a third notes when two playing partners' rounds were linked (a
--   new column, round_partners.linked_at, which only the card reads: the
--   app's read right on that table is narrowed to the columns it had
--   before). The card is scored by when
--   things happened, so those times must be real. They only set a time and
--   can never stop a post or a link; posting rounds, comments, reactions,
--   follows and partner tags otherwise works exactly as before.
--
-- KILL SWITCH (hides every card surface in the app; deletes nothing)
--   update public.app_settings set value = jsonb_set(value, '{enabled}', 'false')
--   where key = 'weekly_card';
--   ('true' turns it back on.)
--
-- CLAIMS ON HOLE 6 (December 2026). A friend who joins by claiming their
--   name on your round (claim_links.sql) does NOT count on Bring a Friend.
--   To make claims count from now on, run this one line (after
--   claim_links.sql):
--     update public.app_settings set value = jsonb_set(value, '{count_on_weekly_card}', 'true')
--     where key = 'claims';
--
-- TUNING NUMBERS
--   Every threshold (how many holes sign a card, the red and Lights out
--   bars, the title counts, how many friends make a birdie, ...) lives in
--   ONE function: public.dogleg_card_rules() in PART 1. Change a number
--   there and re-run that one CREATE OR REPLACE FUNCTION statement: this
--   week's cards use it on their next read. Finished weeks stay as they were
--   scored. Titles and bag tags are counted from the stored cards, so a
--   change to titles, tag_cards or tag_cards_winter re-grades the season
--   under way (raising one takes it away from golfers who have it this
--   season); a season that has ended keeps the numbers it had on 1 January,
--   so a tune from New Year's Day on is for the new season.
--   database/README.md has a read-only query to see how cards are doing
--   before you change anything. Re-running this whole file puts every
--   number back to these defaults, so keep a copy of your edited statement
--   and run it again afterwards.
-- ============================================================================

BEGIN;

DROP TABLE IF EXISTS pg_temp.dogleg_card_report;
CREATE TEMP TABLE dogleg_card_report (
  n      int GENERATED ALWAYS AS IDENTITY,
  item   text,
  result text
);

-- The earlier migrations must be in place
DO $prereq$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NULL
     OR to_regprocedure('public.dogleg_is_banned(uuid)') IS NULL
     OR to_regclass('public.referrals') IS NULL
     OR to_regclass('public.round_partners') IS NULL THEN
    RAISE EXCEPTION 'weekly_card.sql: nothing was changed. Run social_growth.sql first (it needs security_hardening.sql before it), then this file again.';
  END IF;
  -- The "entered after the fact" rule (dogleg_round_backdated) lives in
  -- social_growth.sql since December 2026; an older copy of that file
  -- doesn't have it yet
  IF to_regprocedure('public.dogleg_round_backdated(date, timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'weekly_card.sql: nothing was changed. Paste the latest social_growth.sql again first (this version needs its December 2026 update), then this file again.';
  END IF;
END $prereq$;


-- ============================================================================
-- PART 1 — Settings and rules
--   app_settings 'weekly_card' holds the on/off switch and the launch dates.
--   The first run writes it; re-runs never touch it, so the dates never move
--   and a switched-off card stays off.
--     launch_week:   the Monday (New York) of the week the file first ran
--     backfill_from: 4 weeks earlier. Those weeks are scored from existing
--                    rounds and comments on each golfer's first read, so
--                    long-time golfers open a real Card Book, not an empty one.
-- ============================================================================

INSERT INTO public.app_settings (key, value)
SELECT 'weekly_card',
       jsonb_build_object('enabled', true, 'launch_week', m, 'backfill_from', m - 28)
FROM (SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date AS m) launch
ON CONFLICT (key) DO NOTHING;

-- Every tuning number in one place (see TUNING NUMBERS above).
--   sign_holes / sign_holes_winter   holes that sign a card
--   red_at / lights_out_at           the two tier bars (to par)
--   titles                           season titles, by cards in the red
--   tag_cards / tag_cards_winter     signed cards in a month for its bag tag
--   min_letters                      letters a comment needs to score
--   gallery_birdie, gallery_days     friends for a birdie; how old a round may be
--   winter_days                      Gallery and Welcome look-back under winter rules
--   answers_birdie/_eagle, answer_hours   Back and Forth
--   welcome_birdie, welcome_days, new_golfer_days, new_golfer_rounds,
--   first_commenters                 Welcome Committee
--   partners_birdie/_eagle           Playing Partners
--   ace_days                         an invitee's first round within this many days of joining
--   established_days                 account age for an "established golfer"
--   posted_within_days               a round counts if posted within this many days of play
--                                    (get_weekly_card sends it to the app too, for the
--                                    post-round screen)
--   link_days                        a partner link made after both rounds were posted
--                                    counts in its own week up to this many days later
--                                    (8 if a saved copy of this statement doesn't have it)
--   max_settle_weeks                 ended weeks scored on one read, at most
--   flair_settle_per_call            other golfers settled by one Feed ring call, at most
--   flair_settle_ms                  ...and it starts no new one after this many milliseconds
CREATE OR REPLACE FUNCTION public.dogleg_card_rules()
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT '{"sign_holes":3,"sign_holes_winter":2,"red_at":-4,"lights_out_at":-6,
           "titles":{"regular":3,"club_captain":10,"clubhouse_legend":20},
           "tag_cards":2,"tag_cards_winter":1,"min_letters":6,
           "gallery_birdie":3,"gallery_days":10,"winter_days":30,
           "answers_birdie":2,"answers_eagle":3,"answer_hours":72,
           "welcome_birdie":2,"welcome_days":7,"new_golfer_days":30,"new_golfer_rounds":3,"first_commenters":5,
           "partners_birdie":2,"partners_eagle":3,"ace_days":30,"established_days":7,
           "posted_within_days":8,"link_days":8,"max_settle_weeks":26,"flair_settle_per_call":10,
           "flair_settle_ms":1000}'::jsonb
$$;

-- The kill switch. On unless app_settings says enabled is false (a missing
-- row, or a value that isn't a clear "false", leaves it on: a typo must
-- never break every card read with a cast error).
CREATE OR REPLACE FUNCTION public.dogleg_card_enabled()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT NOT coalesce((SELECT lower(btrim(s.value ->> 'enabled')) IN ('false', 'f', '0', 'no', 'off')
                       FROM public.app_settings s WHERE s.key = 'weekly_card'), false)
$$;

-- Does this referral count on hole 6 (Bring a Friend)? Every channel does,
-- except "claim" (a friend who claimed their name on a round you posted,
-- claim_links.sql): those count only when app_settings 'claims' says
-- count_on_weekly_card is clearly true. A missing row or key, or anything
-- that isn't a clear "true", means they don't. Never raises on a typo.
-- p_channel is the referral's channel (referrals.channel), read as text so
-- this file works whether or not growth_tracking.sql has added the column.
CREATE OR REPLACE FUNCTION public.dogleg_card_counts_referral(p_channel text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT p_channel IS DISTINCT FROM 'claim'
         OR coalesce((SELECT lower(btrim(s.value ->> 'count_on_weekly_card')) IN ('true', 't', '1', 'yes', 'on')
                      FROM public.app_settings s WHERE s.key = 'claims'), false)
$$;

-- The first week that may be scored from history (backfill_from), as a
-- Monday. NULL if the setting is missing or isn't a yyyy-mm-dd date.
CREATE OR REPLACE FUNCTION public.dogleg_card_backfill_from()
RETURNS date
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN v ~ '^\d{4}-\d{2}-\d{2}$' THEN date_trunc('week', v::date::timestamp)::date END
  FROM (SELECT (SELECT s.value ->> 'backfill_from' FROM public.app_settings s WHERE s.key = 'weekly_card') AS v) x
$$;


-- ============================================================================
-- PART 2 — Tables
--   Row Level Security is on and there are NO policies and NO grants: the
--   app can't read or write any of these tables directly. Every read goes through
--   the functions in PART 6, which decide what each golfer may see (other
--   people never see your hole-by-hole card, only your ring and your book's
--   totals). Deleting an account deletes its rows.
-- ============================================================================

-- One frozen row per golfer per finished week, empty weeks included (they
-- are never shown to anyone: they just mark the week as done).
CREATE TABLE IF NOT EXISTS public.weekly_cards (
  user_id    uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  week_start date NOT NULL,                 -- the Monday the week starts
  tz         text NOT NULL,                 -- the zone it was scored in
  season     smallint NOT NULL,             -- year of the week's Thursday
  month      smallint NOT NULL CHECK (month BETWEEN 1 AND 12),   -- month of the week's Thursday
  winter     boolean NOT NULL,
  holes      jsonb NOT NULL,                -- [{key, mark, n}] x 6: counts only, never ids
  thru       smallint NOT NULL,             -- holes with a mark
  to_par     smallint NOT NULL,
  signed     boolean NOT NULL,
  tier       text CHECK (tier IN ('signed', 'red', 'lights_out')),   -- NULL when unsigned
  welcomes   smallint NOT NULL DEFAULT 0,   -- new golfers welcomed (lifetime collectible)
  ace_ids    uuid[] NOT NULL DEFAULT '{}',  -- invitees whose first round aced (names shown to the owner only)
  foursome   boolean NOT NULL DEFAULT false,-- 3 linked partners
  voided     boolean NOT NULL DEFAULT false,-- struck by an admin: left out of everything
  settled_at timestamptz NOT NULL DEFAULT now(),
  welcome_ids uuid[] NOT NULL DEFAULT '{}', -- new golfers welcomed (never shown)
  PRIMARY KEY (user_id, week_start),
  CONSTRAINT weekly_cards_monday CHECK (extract(isodow FROM week_start) = 1)
);
-- Who was welcomed, so "each new golfer counts for you once, ever" still
-- holds after the comment, or the new golfer's round, is deleted. (A no-op
-- unless the table was made before this column was added.)
ALTER TABLE public.weekly_cards ADD COLUMN IF NOT EXISTS welcome_ids uuid[] NOT NULL DEFAULT '{}';

-- One row per golfer who has read a card.
CREATE TABLE IF NOT EXISTS public.weekly_card_state (
  user_id         uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  tz              text NOT NULL DEFAULT 'America/New_York',
  tz_week         date,          -- the week the zone is locked for
  settled_through date,          -- the newest week_start whose card is settled
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- One row per season that has ended: the numbers it was graded with
-- (titles, tag_cards, tag_cards_winter from dogleg_card_rules), stored by
-- the first read after it ended. Titles and bag tags are counted from the
-- stored cards each time, so without this a later tune would re-grade
-- every past season, taking away titles golfers had earned. (A struck card
-- still drops out of its season: the numbers are kept, not the titles.)
CREATE TABLE IF NOT EXISTS public.weekly_card_seasons (
  season    smallint PRIMARY KEY,           -- the year of the weeks' Thursdays
  rules     jsonb NOT NULL,                 -- {titles, tag_cards, tag_cards_winter}
  frozen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.weekly_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_card_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_card_seasons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_cards FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.weekly_card_state FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.weekly_card_seasons FROM PUBLIC, anon, authenticated;

INSERT INTO dogleg_card_report (item, result)
SELECT 'tables', format('weekly_cards: %s cards, weekly_card_state: %s golfers, weekly_card_seasons: %s ended seasons',
                        (SELECT count(*) FROM public.weekly_cards),
                        (SELECT count(*) FROM public.weekly_card_state),
                        (SELECT count(*) FROM public.weekly_card_seasons));

-- (The indexes the card reads need are added at the end of this file, so
-- the tables they are on are locked for as short a time as possible.)


-- ============================================================================
-- PART 3 — Internal helpers
--   None of these is SECURITY DEFINER and none can be called from the app
--   (PART 7). They run only inside the functions in PART 6, as the database
--   owner, so row level security doesn't apply to them: each one filters
--   privacy itself (private and hidden rounds, hidden comments, banned
--   golfers).
-- ============================================================================

-- The browser's time zone, if it is a real zone name; New York otherwise.
-- The same check as get_weekly_cup: only names Postgres lists (not "EST" or
-- "UTC+3", which it reads in surprising ways). Looking a name up takes a few
-- milliseconds, so New York, the default, skips it.
CREATE OR REPLACE FUNCTION public.dogleg_card_zone(p_tz text)
RETURNS text
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
BEGIN
  IF p_tz IS NOT NULL AND p_tz <> 'America/New_York' AND length(p_tz) <= 64 THEN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_tz) THEN
      RETURN p_tz;
    END IF;
  END IF;
  RETURN 'America/New_York';
END;
$$;

-- The Monday of the week p_at falls in, in zone p_tz. AT TIME ZONE turns the
-- moment into that zone's wall-clock time, so daylight-saving changes are
-- handled.
CREATE OR REPLACE FUNCTION public.dogleg_card_week_of(p_at timestamptz, p_tz text)
RETURNS date
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT date_trunc('week', p_at AT TIME ZONE p_tz)::date
$$;

-- When a golfer's week p_week starts: Monday 00:00 in their zone, or, if
-- the week before was scored in another zone (they moved, or someone else's
-- Feed stored it in New York before their own first read), exactly where
-- that week ended, so nothing counts in two weeks or in none.
CREATE OR REPLACE FUNCTION public.dogleg_card_week_start(p_user uuid, p_week date, p_tz text)
RETURNS timestamptz
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN prev.tz IS NOT NULL AND prev.tz <> z.tz
              THEN least(p_week::timestamp AT TIME ZONE prev.tz, (p_week + 7)::timestamp AT TIME ZONE z.tz)
              ELSE p_week::timestamp AT TIME ZONE z.tz END
  FROM (SELECT coalesce(p_tz, 'America/New_York') AS tz) z
  LEFT JOIN public.weekly_cards prev ON prev.user_id = p_user AND prev.week_start = p_week - 7
$$;

-- Winter rules: the week's Thursday is in December, January or February.
CREATE OR REPLACE FUNCTION public.dogleg_card_winter(p_week date)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT extract(month FROM p_week + 3) IN (12, 1, 2)
$$;

-- Letters in a comment once @mentions are taken out. Emoji, digits and
-- punctuation are not letters. "Nice shot" has 8; "gg", "Wow" and "🔥🔥🔥"
-- have too few to score. @mentions use the same pattern as the mention
-- notifications (dogleg_comment_social) and the app's commentStarters.js.
-- Only a comment's first 300 characters are read, here and in
-- dogleg_card_mentions: the app keeps comments to 280, and the database
-- doesn't limit them, so a megabyte comment sent straight to the API would
-- otherwise cost every card that reads it (Back and Forth reads other
-- golfers' comments) about half a second, and twenty of them would stop
-- that golfer's card, Card Book and Feed rings loading at all.
CREATE OR REPLACE FUNCTION public.dogleg_card_letters(p_text text)
RETURNS integer
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT length(regexp_replace(
           regexp_replace(left(coalesce(p_text, ''), 300),
                          '(^|[^A-Za-z0-9_])@[A-Za-z0-9_]{3,20}(?![A-Za-z0-9_])', '\1', 'g'),
           '[^[:alpha:]]', '', 'g'))
$$;

-- Does p_text @mention p_username (whatever the case)? Only for usernames
-- that can be mentioned at all (3-20 letters, digits or underscores), which
-- also means the name can't change the meaning of the pattern. (The first
-- 300 characters only, as in dogleg_card_letters.)
CREATE OR REPLACE FUNCTION public.dogleg_card_mentions(p_text text, p_username text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN coalesce(p_username, '') ~ '^[A-Za-z0-9_]{3,20}$'
              THEN left(coalesce(p_text, ''), 300) ~* ('(^|[^A-Za-z0-9_])@' || p_username || '(?![A-Za-z0-9_])')
              ELSE false END
$$;

-- A COUNTING ROUND: real golf, posted about when it was played.
--   * public and not hidden (so a card can never reveal a private round,
--     not even your own), by a golfer who isn't banned;
--   * 9 or 18 holes (the stats engine's holes_played: partial rounds don't
--     count; custom courses and nines still waiting to be paired do);
--   * played no more than 8 days (posted_within_days) before it was posted
--     (and at most a day after, so no time zone loses out): typing in last
--     summer's rounds earns nothing;
--   * not an 18-hole total the stats engine threw out as a typo (it only
--     leaves the differential empty for a 45-160 total when it works out
--     below -10). A 165 counts.
CREATE OR REPLACE FUNCTION public.dogleg_card_counted(r public.rounds)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce(
       NOT coalesce(r.is_private, false)
       AND NOT coalesce(r.is_deleted, false)
       AND r.holes_played IN (9, 18)
       AND r.played_at IS NOT NULL
       AND r.created_at IS NOT NULL
       AND r.played_at::date BETWEEN (r.created_at AT TIME ZONE 'UTC')::date
                                       - (public.dogleg_card_rules() ->> 'posted_within_days')::int
                                 AND (r.created_at AT TIME ZONE 'UTC')::date + 1
       AND NOT (r.holes_played = 18 AND coalesce(r.total_score BETWEEN 45 AND 160, false)
                AND r.differential IS NULL)
       AND NOT public.dogleg_is_banned(r.user_id),
     false)
$$;

-- When the golfer joined: the account's sign-up time (the profile's as a
-- fallback).
CREATE OR REPLACE FUNCTION public.dogleg_card_joined_at(p_user uuid)
RETURNS timestamptz
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce((SELECT u.created_at FROM auth.users u WHERE u.id = p_user),
                  (SELECT p.created_at FROM public.profiles p WHERE p.id = p_user))
$$;

-- An ESTABLISHED GOLFER: the other person on Back and Forth and Playing
-- Partners, so a fresh sock-puppet account can't hand out strokes. At the
-- time of the event p_at they:
--   * aren't banned and have a username;
--   * have an account at least 7 days old;
--   * had posted at least one counting round before it;
--   * and (now) are followed by someone who isn't banned and isn't p_viewer
--     or themselves, so a puppet needs a real outside follower.
-- (Every part only ever turns true as time passes, so the callers check a
-- golfer once, at their latest event of the week.)
CREATE OR REPLACE FUNCTION public.dogleg_card_established(p_golfer uuid, p_viewer uuid, p_at timestamptz)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT NOT coalesce(p.is_banned, false)
       AND btrim(coalesce(p.username, '')) <> ''
       AND public.dogleg_card_joined_at(p.id)
             <= p_at - make_interval(days => (public.dogleg_card_rules() ->> 'established_days')::int)
       AND EXISTS (SELECT 1 FROM public.rounds r
                   WHERE r.user_id = p.id AND r.created_at < p_at
                     AND public.dogleg_card_counted(r))
       AND EXISTS (SELECT 1 FROM public.follows f
                   JOIN public.profiles fp ON fp.id = f.follower_id
                   WHERE f.following_id = p.id
                     AND f.follower_id <> p.id
                     AND f.follower_id IS DISTINCT FROM p_viewer
                     AND NOT coalesce(fp.is_banned, false))
    FROM public.profiles p
    WHERE p.id = p_golfer), false)
$$;

-- ENTERED AFTER THE FACT: a round played more than 7 days before it was
-- posted (the "Add your recent rounds" screen, or anyone typing in last
-- month's rounds). The same rule the round notifications use
-- (dogleg_round_backdated, social_growth.sql): such a round reached nobody's
-- notifications, and feeds sort by date played, so it sits weeks down
-- everyone's feed. It is never one of a new golfer's first rounds here.
CREATE OR REPLACE FUNCTION public.dogleg_card_backdated(r public.rounds)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce(public.dogleg_round_backdated(r.played_at::date, r.created_at), false)
$$;

-- A NEW GOLFER'S ROUND (Welcome Committee): one of its golfer's first 3
-- rounds that aren't hidden and weren't entered after the fact (ordered by
-- when they were posted), posted no more than 30 days after they joined,
-- public and not hidden, by a golfer who isn't banned and has a username.
-- (Callers also check it isn't the reader's own.) So a new golfer who
-- first types in 5 old rounds still has all 3 places for the rounds they
-- go on to play and post.
CREATE OR REPLACE FUNCTION public.dogleg_card_new_golfer_round(r public.rounds)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT NOT coalesce(r.is_private, false)
       AND NOT coalesce(r.is_deleted, false)
       AND NOT public.dogleg_card_backdated(r)
       AND NOT coalesce(p.is_banned, false)
       AND btrim(coalesce(p.username, '')) <> ''
       AND r.created_at <= public.dogleg_card_joined_at(r.user_id)
                             + make_interval(days => (public.dogleg_card_rules() ->> 'new_golfer_days')::int)
       AND (SELECT count(*)
            FROM (SELECT 1 FROM public.rounds e
                  WHERE e.user_id = r.user_id
                    AND NOT coalesce(e.is_deleted, false)
                    AND NOT public.dogleg_card_backdated(e)
                    AND e.created_at <= r.created_at
                    AND (e.created_at, e.id) < (r.created_at, r.id)
                  LIMIT (public.dogleg_card_rules() ->> 'new_golfer_rounds')::int) earlier)
           < (public.dogleg_card_rules() ->> 'new_golfer_rounds')::int
    FROM public.profiles p
    WHERE p.id = r.user_id), false)
$$;

-- Strokes for a hole's mark (a blank hole costs nothing)
CREATE OR REPLACE FUNCTION public.dogleg_card_strokes(p_mark text)
RETURNS integer
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE p_mark WHEN 'birdie' THEN -1 WHEN 'eagle' THEN -2 WHEN 'ace' THEN -2 ELSE 0 END
$$;

-- The tier of a card: NULL when unsigned, else signed / red / lights_out
CREATE OR REPLACE FUNCTION public.dogleg_card_tier(p_to_par integer, p_signed boolean)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN NOT coalesce(p_signed, false) THEN NULL
              WHEN p_to_par <= (public.dogleg_card_rules() ->> 'lights_out_at')::int THEN 'lights_out'
              WHEN p_to_par <= (public.dogleg_card_rules() ->> 'red_at')::int THEN 'red'
              ELSE 'signed' END
$$;

-- The rules a season is graded with: today's, except that a season that
-- has ended keeps the titles and bag-tag counts it ended with
-- (weekly_card_seasons). NULL: today's.
CREATE OR REPLACE FUNCTION public.dogleg_card_season_rules(p_season integer)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT public.dogleg_card_rules()
         || coalesce((SELECT s.rules FROM public.weekly_card_seasons s WHERE s.season = p_season), '{}'::jsonb)
$$;

-- The season title for a number of cards in the red (Lights out included),
-- by season p_season's numbers (today's when it is NULL). (It took only the
-- count before seasons kept their numbers; that version goes.)
DROP FUNCTION IF EXISTS public.dogleg_card_title(integer);
CREATE OR REPLACE FUNCTION public.dogleg_card_title(p_red integer, p_season integer DEFAULT NULL)
RETURNS text
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT CASE WHEN p_red >= (t ->> 'clubhouse_legend')::int THEN 'clubhouse_legend'
              WHEN p_red >= (t ->> 'club_captain')::int THEN 'club_captain'
              WHEN p_red >= (t ->> 'regular')::int THEN 'regular' END
  FROM (SELECT public.dogleg_card_season_rules(p_season) -> 'titles' AS t) x
$$;

-- What the next mark on a hole needs: { mark, need } or NULL at the top.
--   tee: none -> par 1, par -> birdie 1; gallery: par -> birdie (3 - n);
--   answers / partners: par -> birdie (2 - n), birdie -> eagle (3 - n);
--   welcome: par -> birdie (2 - n); friend: par -> ace 1.
CREATE OR REPLACE FUNCTION public.dogleg_card_next(p_key text, p_mark text, p_n integer)
RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_mark IS NULL THEN jsonb_build_object('mark', 'par', 'need', 1)
    WHEN p_mark = 'par' AND p_key = 'tee' THEN jsonb_build_object('mark', 'birdie', 'need', 1)
    WHEN p_mark = 'par' AND p_key = 'friend' THEN jsonb_build_object('mark', 'ace', 'need', 1)
    WHEN p_mark = 'par' AND p_key IN ('gallery', 'welcome', 'answers', 'partners') THEN
      jsonb_build_object('mark', 'birdie',
                         'need', greatest(1, (j ->> (p_key || '_birdie'))::int - coalesce(p_n, 0)))
    WHEN p_mark = 'birdie' AND p_key IN ('answers', 'partners') THEN
      jsonb_build_object('mark', 'eagle',
                         'need', greatest(1, (j ->> (p_key || '_eagle'))::int - coalesce(p_n, 0)))
  END
  FROM (SELECT public.dogleg_card_rules() AS j) x
$$;


-- ============================================================================
-- PART 4 — Scoring one week: dogleg_card_compute(golfer, Monday, zone)
--   The week runs from Monday 00:00 to the next Monday 00:00 in the zone.
--   Each action counts in the week its own timestamp falls in (a round: when
--   it was POSTED, not played; a comment or answer: when it was written; a
--   join: the referral; a partner link: the later of the two rounds, or of
--   the link, within 8 days (link_days); an ace: the invitee's first
--   counting round).
--   If the week before was scored in a
--   different zone (the golfer moved), this week starts exactly where that
--   one ended; if the week after is already stored in a different zone
--   (someone else's read settled it, in New York, before the golfer's own
--   first read), this week ends exactly where that one starts. So nothing
--   ever counts in two weeks or in none.
--   Returns { week_start, winter, thru, to_par, signed, tier, holes: [
--     {key: tee, mark, n: rounds, days, photo},
--     {key: gallery, mark, n: friends, ids},
--     {key: answers, mark, n, ids}, {key: welcome, mark, n, ids},
--     {key: partners, mark, n, ids}, {key: friend, mark, n: joined, ids: aces}] }
--   (marks: null | par | birdie | eagle | ace; ids are golfers, earliest
--   first, and never leave the database except as usernames on your own card)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_card_compute(p_user uuid, p_week date, p_tz text)
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
DECLARE
  v_rules jsonb := public.dogleg_card_rules();
  v_tz text := coalesce(p_tz, 'America/New_York');
  v_from timestamptz;
  v_to timestamptz;
  v_winter boolean := public.dogleg_card_winter(p_week);
  v_next_tz text;
  v_me text;
  v_banned boolean;
  v_found boolean;
  v_letters int := (v_rules ->> 'min_letters')::int;
  v_answer_window interval := make_interval(hours => (v_rules ->> 'answer_hours')::int);
  v_gallery_days int;
  v_welcome_days int;
  v_first_commenters int := (v_rules ->> 'first_commenters')::int;
  v_ace_days interval := make_interval(days => (v_rules ->> 'ace_days')::int);
  -- (a rules statement saved before link_days existed gets the 8 days it
  -- always had)
  v_link_days interval := make_interval(days => coalesce((v_rules ->> 'link_days')::int, 8));
  -- How far back Playing Partners reads my rounds (see hole 5)
  v_partner_days interval := make_interval(
    days => (v_rules ->> 'posted_within_days')::int + coalesce((v_rules ->> 'link_days')::int, 8) + 4);
  -- what each hole found
  v_tee_n int := 0;
  v_tee_days int := 0;
  v_tee_photo boolean := false;
  v_gallery uuid[] := '{}';
  v_gallery_n int := 0;
  v_answers uuid[] := '{}';
  v_welcomes uuid[] := '{}';
  v_partners uuid[] := '{}';
  v_joined int := 0;
  v_aces uuid[] := '{}';
  -- marks and totals
  v_m_tee text;
  v_m_gallery text;
  v_m_answers text;
  v_m_welcome text;
  v_m_partners text;
  v_m_friend text;
  v_thru int;
  v_to_par int;
  v_signed boolean;
BEGIN
  v_gallery_days := CASE WHEN v_winter THEN (v_rules ->> 'winter_days')::int ELSE (v_rules ->> 'gallery_days')::int END;
  v_welcome_days := CASE WHEN v_winter THEN (v_rules ->> 'winter_days')::int ELSE (v_rules ->> 'welcome_days')::int END;

  -- (if the week before was scored in another zone, this one starts
  -- exactly where that one ended)
  v_from := public.dogleg_card_week_start(p_user, p_week, v_tz);
  v_to := (p_week + 7)::timestamp AT TIME ZONE v_tz;

  -- The week after is already stored in another zone: end where it starts.
  -- (At launch a friend's Feed settles most golfers' last week in New York,
  -- before their own first read fills in the weeks before it in their own
  -- zone. Without this, a Los Angeles round late on Sunday would count in
  -- both weeks, and a London round early on Monday in neither.)
  SELECT c.tz INTO v_next_tz
  FROM public.weekly_cards c
  WHERE c.user_id = p_user AND c.week_start = p_week + 7;
  IF v_next_tz IS NOT NULL AND v_next_tz <> v_tz THEN
    v_to := greatest(v_from, (p_week + 7)::timestamp AT TIME ZONE v_next_tz);
  END IF;

  SELECT p.username, coalesce(p.is_banned, false) INTO v_me, v_banned
  FROM public.profiles p WHERE p.id = p_user;
  v_found := FOUND;

  -- A banned golfer (or an unknown id) gets an all-blank card
  IF v_found AND NOT v_banned THEN

    -- HOLE 1 · TEE IT UP: counting rounds posted this week. A 118 scores
    -- exactly what a 72 does. Birdie: rounds on 2 different days, or one
    -- with a photo (added any time: the live card is re-read every time).
    SELECT count(*),
           count(DISTINCT r.played_at::date),
           coalesce(bool_or(btrim(coalesce(r.photo_url, '')) <> ''), false)
      INTO v_tee_n, v_tee_days, v_tee_photo
    FROM public.rounds r
    WHERE r.user_id = p_user
      AND r.created_at >= v_from AND r.created_at < v_to
      AND public.dogleg_card_counted(r);

    -- HOLE 2 · GALLERY: different golfers you follow whose (public, recent)
    -- round got a scoring comment from you this week. Ten comments on one
    -- friend still count as 1.
    SELECT coalesce(array_agg(x.owner ORDER BY x.first_at, x.owner), '{}') INTO v_gallery
    FROM (
      SELECT r.user_id AS owner, min(c.created_at) AS first_at
      FROM public.comments c
      JOIN public.rounds r ON r.id = c.round_id
      JOIN public.profiles o ON o.id = r.user_id
      WHERE c.user_id = p_user
        AND c.created_at >= v_from AND c.created_at < v_to
        AND NOT coalesce(c.is_deleted, false)
        AND r.user_id <> p_user
        AND NOT coalesce(r.is_private, false)
        AND NOT coalesce(r.is_deleted, false)
        AND NOT coalesce(o.is_banned, false)
        AND r.played_at IS NOT NULL
        AND r.played_at::date >= (c.created_at AT TIME ZONE v_tz)::date - v_gallery_days
        AND EXISTS (SELECT 1 FROM public.follows f
                    WHERE f.follower_id = p_user AND f.following_id = r.user_id)
        AND public.dogleg_card_letters(c.content) >= v_letters
      GROUP BY r.user_id
    ) x;
    v_gallery_n := cardinality(v_gallery);

    -- HOLE 3 · BACK AND FORTH: different established golfers who answered
    -- you this week. An answer is someone else's scoring comment on a
    -- public round, within 72 hours after one of your scoring comments on
    -- that round (yours may be from last week), written by the round's
    -- golfer or @mentioning you. On your own round that means only
    -- @mentions count, so commenting first on your own round can't collect
    -- every later commenter. Answering someone scores on THEIR card.
    -- (Each comment is checked once, and then the two lists are put in time
    -- order round by round, so a long thread costs its length, not your
    -- comments times theirs: matching every pair took seconds on a
    -- 2,000-comment thread, or one spammed with 10,000 comments.)
    WITH mine AS MATERIALIZED (
      -- my scoring comments, from 72 hours before the week to its end, on
      -- public, visible rounds whose golfer isn't banned
      SELECT m.round_id, m.created_at
      FROM public.comments m
      JOIN public.rounds r ON r.id = m.round_id
      JOIN public.profiles ro ON ro.id = r.user_id
      WHERE m.user_id = p_user
        AND m.created_at >= v_from - v_answer_window AND m.created_at < v_to
        AND NOT coalesce(m.is_deleted, false)
        AND NOT coalesce(r.is_private, false)
        AND NOT coalesce(r.is_deleted, false)
        AND NOT coalesce(ro.is_banned, false)
        AND public.dogleg_card_letters(m.content) >= v_letters
    ), theirs AS MATERIALIZED (
      -- everyone else's scoring comments this week on those rounds, by the
      -- round's golfer or @mentioning me
      SELECT a.user_id, a.round_id, a.created_at
      FROM (SELECT DISTINCT mine.round_id FROM mine) mr
      JOIN public.rounds r ON r.id = mr.round_id
      JOIN public.comments a ON a.round_id = mr.round_id
      WHERE a.user_id <> p_user
        AND a.created_at >= v_from AND a.created_at < v_to
        AND NOT coalesce(a.is_deleted, false)
        AND (a.user_id = r.user_id OR public.dogleg_card_mentions(a.content, v_me))
        AND public.dogleg_card_letters(a.content) >= v_letters
    ), timeline AS (
      -- both lists in time order, round by round: next to each of theirs,
      -- my latest comment strictly before it (at the same moment, theirs
      -- sorts first, so a comment of mine written at that very moment
      -- isn't "before" it)
      SELECT e.user_id, e.created_at, e.is_mine,
             max(e.created_at) FILTER (WHERE e.is_mine)
               OVER (PARTITION BY e.round_id ORDER BY e.created_at, e.is_mine
                     ROWS UNBOUNDED PRECEDING) AS my_last
      FROM (SELECT NULL::uuid AS user_id, mine.round_id, mine.created_at, true AS is_mine FROM mine
            UNION ALL
            SELECT theirs.user_id, theirs.round_id, theirs.created_at, false FROM theirs) e
    )
    SELECT coalesce(array_agg(x.uid ORDER BY x.first_at, x.uid), '{}') INTO v_answers
    FROM (
      -- an answer: no more than 72 hours after my latest comment before it
      SELECT t.user_id AS uid, min(t.created_at) AS first_at, max(t.created_at) AS last_at
      FROM timeline t
      WHERE NOT t.is_mine
        AND t.my_last >= t.created_at - v_answer_window
      GROUP BY t.user_id
    ) x
    WHERE public.dogleg_card_established(x.uid, p_user, x.last_at);

    -- HOLE 4 · WELCOME COMMITTEE: different new golfers you welcomed this
    -- week: your first scoring comment on one of their first 3 rounds
    -- (rounds entered after the fact don't count as one of those), within 7 days of it being posted (30 under winter rules), while fewer
    -- than 5 other golfers had commented on it. Each new golfer counts for
    -- you once, ever: any scoring comment of yours on their rounds before
    -- this week rules them out, and so does any other stored card of yours
    -- that welcomed them (struck ones included), so deleting that comment,
    -- or the new golfer re-posting the round, can't reset it. Reactions
    -- never count.
    SELECT coalesce(array_agg(x.owner ORDER BY x.first_at, x.owner), '{}') INTO v_welcomes
    FROM (
      SELECT nr.user_id AS owner, min(mine.first_at) AS first_at
      FROM (
        SELECT c.round_id, min(c.created_at) AS first_at
        FROM public.comments c
        WHERE c.user_id = p_user
          AND c.created_at >= v_from AND c.created_at < v_to
          AND NOT coalesce(c.is_deleted, false)
          AND public.dogleg_card_letters(c.content) >= v_letters
        GROUP BY c.round_id
      ) mine
      JOIN public.rounds nr ON nr.id = mine.round_id
      WHERE nr.user_id <> p_user
        AND nr.created_at >= mine.first_at - make_interval(days => v_welcome_days)
        AND public.dogleg_card_new_golfer_round(nr)
        AND (SELECT count(DISTINCT o.user_id)
             FROM public.comments o
             WHERE o.round_id = nr.id
               AND o.user_id <> nr.user_id
               AND o.user_id <> p_user
               AND NOT coalesce(o.is_deleted, false)
               AND o.created_at < mine.first_at) < v_first_commenters
        AND NOT EXISTS (
              SELECT 1
              FROM public.rounds er
              JOIN public.comments e ON e.round_id = er.id
              WHERE er.user_id = nr.user_id
                AND e.user_id = p_user
                AND e.created_at < v_from
                AND NOT coalesce(e.is_deleted, false)
                AND public.dogleg_card_letters(e.content) >= v_letters)
        AND NOT EXISTS (SELECT 1 FROM public.weekly_cards wc
                        WHERE wc.user_id = p_user
                          AND wc.week_start <> p_week
                          AND nr.user_id = ANY (wc.welcome_ids))
      GROUP BY nr.user_id
    ) x;

    -- HOLE 5 · PLAYING PARTNERS: different established golfers whose round
    -- is linked to one of yours (you both logged your own round of the same
    -- game: a round_partners row with partner_round_id set, either way
    -- round). Both rounds must be counting rounds, played within a day of
    -- each other (the same game: an old tag can't be re-linked to this
    -- week's round over and over). A link counts in the week the later of
    -- the two rounds was posted, or the week the rounds were linked, if
    -- that was later (but no more than 8 days, link_days, after both were
    -- posted, so a game long past can't be linked into a new week). So when
    -- your partner links after your week was already stored, you both still
    -- score, in the same week, once. (Links made before link times were
    -- kept have none, and count in the rounds' week, as they always did.)
    -- Name-only tags never count.
    -- (How far back your rounds are read follows the rules, so a tune never
    -- credits only one golfer of a pair: two counting rounds of the same
    -- game are always posted less than posted_within_days + 3 days apart
    -- (each from the day before its game to posted_within_days after, the
    -- games a day apart at most), and a link counts up to link_days after
    -- the later one; a day spare. 20 days with the defaults.)
    SELECT coalesce(array_agg(x.uid ORDER BY x.first_at, x.uid), '{}') INTO v_partners
    FROM (
      SELECT g.their_user AS uid, min(g.at) AS first_at, max(g.at) AS last_at
      FROM (
        -- each pair of linked rounds (mine, theirs) once, at the time it
        -- counts (with a row each way, the earlier link)
        SELECT l.my_id, l.their_id, l.their_user,
               min(greatest(l.my_at, l.their_at,
                            CASE WHEN l.linked_at <= greatest(l.my_at, l.their_at) + v_link_days
                                 THEN l.linked_at END)) AS at
        FROM (
          -- a row on my round pointing at their round
          SELECT m.id AS my_id, m.created_at AS my_at, m.played_at::date AS my_day,
                 t.id AS their_id, t.user_id AS their_user, t.created_at AS their_at,
                 t.played_at::date AS their_day, rp.linked_at
          FROM public.rounds m
          JOIN public.round_partners rp ON rp.round_id = m.id
          JOIN public.rounds t ON t.id = rp.partner_round_id AND t.user_id = rp.partner_id
          WHERE m.user_id = p_user
            AND m.created_at >= v_from - v_partner_days AND m.created_at < v_to
            AND public.dogleg_card_counted(m)
            AND public.dogleg_card_counted(t)
          UNION ALL
          -- a row on their round pointing at my round
          SELECT m.id, m.created_at, m.played_at::date,
                 t.id, t.user_id, t.created_at, t.played_at::date, rp.linked_at
          FROM public.rounds m
          JOIN public.round_partners rp ON rp.partner_round_id = m.id AND rp.partner_id = p_user
          JOIN public.rounds t ON t.id = rp.round_id
          WHERE m.user_id = p_user
            AND m.created_at >= v_from - v_partner_days AND m.created_at < v_to
            AND public.dogleg_card_counted(m)
            AND public.dogleg_card_counted(t)
        ) l
        WHERE l.their_user <> p_user
          AND abs(l.my_day - l.their_day) <= 1
        GROUP BY l.my_id, l.their_id, l.their_user
      ) g
      WHERE g.at >= v_from AND g.at < v_to
      GROUP BY g.their_user
    ) x
    WHERE public.dogleg_card_established(x.uid, p_user, x.last_at);

    -- HOLE 6 · BRING A FRIEND
    --   par: a golfer joined from your invite this week (a referral);
    --   hole-in-one: a golfer you invited posted their first counting round
    --   this week, within 30 days of joining from your invite. Each invitee
    --   aces once, ever (any other stored card's ace_ids, struck cards
    --   included: also a later week that someone else's read stored first).
    --   Banned invitees never count. Sharing your link scores nothing.
    --   A friend who joined by claiming their name on your round (a
    --   "claim" referral, claim_links.sql) doesn't count unless the
    --   founder's switch says so (dogleg_card_counts_referral).
    SELECT count(*) INTO v_joined
    FROM public.referrals rf
    JOIN public.profiles ip ON ip.id = rf.invitee_id
    WHERE rf.inviter_id = p_user
      AND rf.created_at >= v_from AND rf.created_at < v_to
      AND NOT coalesce(ip.is_banned, false)
      AND public.dogleg_card_counts_referral(to_jsonb(rf) ->> 'channel');

    SELECT coalesce(array_agg(x.invitee_id ORDER BY x.at, x.invitee_id), '{}') INTO v_aces
    FROM (
      SELECT rf.invitee_id, fr.created_at AS at
      FROM public.referrals rf
      JOIN public.profiles ip ON ip.id = rf.invitee_id
      CROSS JOIN LATERAL (
        SELECT r.created_at
        FROM public.rounds r
        WHERE r.user_id = rf.invitee_id
          AND public.dogleg_card_counted(r)
        ORDER BY r.created_at, r.id
        LIMIT 1
      ) fr
      WHERE rf.inviter_id = p_user
        AND rf.created_at >= v_from - v_ace_days AND rf.created_at < v_to
        AND NOT coalesce(ip.is_banned, false)
        AND public.dogleg_card_counts_referral(to_jsonb(rf) ->> 'channel')
        AND fr.created_at >= v_from AND fr.created_at < v_to
        AND fr.created_at >= rf.created_at
        AND fr.created_at <= rf.created_at + v_ace_days
        AND NOT EXISTS (SELECT 1 FROM public.weekly_cards wc
                        WHERE wc.user_id = p_user
                          AND wc.week_start <> p_week
                          AND rf.invitee_id = ANY (wc.ace_ids))
    ) x;
  END IF;

  -- Marks (thresholds from dogleg_card_rules)
  v_m_tee := CASE WHEN v_tee_days >= 2 OR (v_tee_n >= 1 AND v_tee_photo) THEN 'birdie'
                  WHEN v_tee_n >= 1 THEN 'par' END;
  v_m_gallery := CASE WHEN v_gallery_n >= (v_rules ->> 'gallery_birdie')::int THEN 'birdie'
                      WHEN v_gallery_n >= 1 THEN 'par' END;
  v_m_answers := CASE WHEN cardinality(v_answers) >= (v_rules ->> 'answers_eagle')::int THEN 'eagle'
                      WHEN cardinality(v_answers) >= (v_rules ->> 'answers_birdie')::int THEN 'birdie'
                      WHEN cardinality(v_answers) >= 1 THEN 'par' END;
  v_m_welcome := CASE WHEN cardinality(v_welcomes) >= (v_rules ->> 'welcome_birdie')::int THEN 'birdie'
                      WHEN cardinality(v_welcomes) >= 1 THEN 'par' END;
  v_m_partners := CASE WHEN cardinality(v_partners) >= (v_rules ->> 'partners_eagle')::int THEN 'eagle'
                       WHEN cardinality(v_partners) >= (v_rules ->> 'partners_birdie')::int THEN 'birdie'
                       WHEN cardinality(v_partners) >= 1 THEN 'par' END;
  v_m_friend := CASE WHEN cardinality(v_aces) >= 1 THEN 'ace'
                     WHEN v_joined >= 1 THEN 'par' END;

  SELECT count(m), coalesce(sum(public.dogleg_card_strokes(m)), 0) INTO v_thru, v_to_par
  FROM unnest(ARRAY[v_m_tee, v_m_gallery, v_m_answers, v_m_welcome, v_m_partners, v_m_friend]) m;
  v_signed := v_thru >= CASE WHEN v_winter THEN (v_rules ->> 'sign_holes_winter')::int
                             ELSE (v_rules ->> 'sign_holes')::int END;

  RETURN jsonb_build_object(
    'week_start', p_week,
    'winter', v_winter,
    'thru', v_thru,
    'to_par', v_to_par,
    'signed', v_signed,
    'tier', public.dogleg_card_tier(v_to_par, v_signed),
    'holes', jsonb_build_array(
      jsonb_build_object('key', 'tee', 'mark', v_m_tee, 'n', v_tee_n, 'days', v_tee_days, 'photo', v_tee_photo),
      jsonb_build_object('key', 'gallery', 'mark', v_m_gallery, 'n', v_gallery_n, 'ids', to_jsonb(v_gallery)),
      jsonb_build_object('key', 'answers', 'mark', v_m_answers, 'n', cardinality(v_answers), 'ids', to_jsonb(v_answers)),
      jsonb_build_object('key', 'welcome', 'mark', v_m_welcome, 'n', cardinality(v_welcomes), 'ids', to_jsonb(v_welcomes)),
      jsonb_build_object('key', 'partners', 'mark', v_m_partners, 'n', cardinality(v_partners), 'ids', to_jsonb(v_partners)),
      jsonb_build_object('key', 'friend', 'mark', v_m_friend, 'n', v_joined, 'ids', to_jsonb(v_aces))));
END;
$$;


-- ============================================================================
-- PART 5 — Settling finished weeks, and seasons
--   There is no scheduled job. At Monday 00:00 in the golfer's zone their
--   week ends, and the next read scores every ended week that isn't stored
--   yet and freezes it in weekly_cards (empty weeks too, so each is scored
--   only once). A frozen week never changes again, except that an admin
--   can strike it.
--   * The golfer's own reads settle every ended week: from the backfill
--     date (or the week they joined, or 26 weeks back, whichever is latest)
--     to last week, in the zone stored for them.
--   * Other people's reads (p_last_only) settle only that golfer's last
--     week, never touch weekly_card_state, and skip the golfer instead of
--     waiting if their card is being settled right now.
--   Two reads at once can't settle a week twice: an advisory lock per
--   golfer, plus ON CONFLICT DO NOTHING. Returns the number of weeks written.
--   * The first read (anyone's) on or after 1 January also stores the
--     numbers the season before was graded with (weekly_card_seasons), so
--     its titles and bag tags stay as they were whatever is tuned later
--     (a season's last week can run to Jan 3: it is graded with those
--     stored numbers too).
--   p_now exists so the tests can travel in time.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.dogleg_card_settle(
  p_user uuid, p_now timestamptz DEFAULT now(), p_last_only boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $$
DECLARE
  v_rules jsonb := public.dogleg_card_rules();
  v_tz text;
  v_through date;
  v_cur date;
  v_last date;
  v_floor date;
  v_joined date;
  v_week date;
  v_card jsonb;
  v_written int := 0;
  v_k int;
  v_ended int;
BEGIN
  IF p_user IS NULL OR p_now IS NULL OR NOT public.dogleg_card_enabled() OR public.dogleg_is_banned(p_user)
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user) THEN
    RETURN 0;
  END IF;

  IF p_last_only THEN
    -- Someone else's read: never make their Feed wait
    IF NOT pg_try_advisory_xact_lock(hashtext('dogleg_card:' || p_user::text)) THEN
      RETURN 0;
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('dogleg_card:' || p_user::text));
  END IF;

  SELECT s.tz, s.settled_through INTO v_tz, v_through
  FROM public.weekly_card_state s WHERE s.user_id = p_user;
  v_tz := coalesce(v_tz, 'America/New_York');

  v_cur := public.dogleg_card_week_of(p_now, v_tz);
  v_last := v_cur - 7;
  v_joined := public.dogleg_card_week_of(public.dogleg_card_joined_at(p_user), v_tz);

  -- The season before this one has ended: keep the numbers it is graded
  -- with, once (one index look-up on every read after that). A read that
  -- would have to wait for another one doing it right now skips it.
  -- "Ended" from 1 January (in this golfer's zone), not only from the new
  -- season's first Monday: Jan 1-3 2027 are still 2026's last week, but a
  -- founder tuning on New Year's Day means the new season, so 2026 is kept
  -- with the numbers it had when the year turned.
  v_ended := greatest(extract(year FROM v_cur + 3)::int,
                      extract(year FROM p_now AT TIME ZONE v_tz)::int) - 1;
  IF NOT EXISTS (SELECT 1 FROM public.weekly_card_seasons s WHERE s.season = v_ended)
     AND pg_try_advisory_xact_lock(hashtext('dogleg_card_seasons')) THEN
    INSERT INTO public.weekly_card_seasons (season, rules)
    VALUES (v_ended, jsonb_strip_nulls(jsonb_build_object('titles', v_rules -> 'titles',
                                                          'tag_cards', v_rules -> 'tag_cards',
                                                          'tag_cards_winter', v_rules -> 'tag_cards_winter')))
    ON CONFLICT (season) DO NOTHING;
  END IF;

  -- greatest() skips NULLs: a missing setting or date just doesn't limit
  IF p_last_only THEN
    v_floor := greatest(v_last, public.dogleg_card_backfill_from(), v_joined);
  ELSE
    v_floor := greatest(public.dogleg_card_backfill_from(), v_joined,
                        v_cur - 7 * (v_rules ->> 'max_settle_weeks')::int,
                        v_through + 7);
  END IF;

  -- Oldest first: a hole-in-one (or a welcome) stored for an earlier week
  -- stops the same invitee acing (or new golfer counting) again in a later one
  FOR v_week IN
    SELECT v_floor + 7 * i
    FROM generate_series(0, (v_last - v_floor) / 7) i
    WHERE v_floor <= v_last
      AND NOT EXISTS (SELECT 1 FROM public.weekly_cards x
                      WHERE x.user_id = p_user AND x.week_start = v_floor + 7 * i)
    ORDER BY 1
  LOOP
    v_card := public.dogleg_card_compute(p_user, v_week, v_tz);
    INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes,
                                     thru, to_par, signed, tier, welcomes, ace_ids, foursome,
                                     welcome_ids)
    VALUES (p_user, v_week, v_tz,
            extract(year FROM v_week + 3)::smallint,
            extract(month FROM v_week + 3)::smallint,
            public.dogleg_card_winter(v_week),
            -- counts only: the golfers behind them stay out of the stored card
            (SELECT jsonb_agg(jsonb_build_object('key', h ->> 'key', 'mark', h -> 'mark',
                                                 'n', coalesce((h ->> 'n')::int, 0)) ORDER BY o)
             FROM jsonb_array_elements(v_card -> 'holes') WITH ORDINALITY e(h, o)),
            (v_card ->> 'thru')::smallint,
            (v_card ->> 'to_par')::smallint,
            (v_card ->> 'signed')::boolean,
            v_card ->> 'tier',
            coalesce((v_card -> 'holes' -> 3 ->> 'n')::smallint, 0),
            coalesce(ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 5 -> 'ids')::uuid), '{}'),
            coalesce((v_card -> 'holes' -> 4 ->> 'n')::int >= (v_rules ->> 'partners_eagle')::int, false),
            coalesce(ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 3 -> 'ids')::uuid), '{}'))
    ON CONFLICT (user_id, week_start) DO NOTHING;
    GET DIAGNOSTICS v_k = ROW_COUNT;
    v_written := v_written + v_k;
  END LOOP;

  IF NOT p_last_only THEN
    INSERT INTO public.weekly_card_state AS s (user_id, settled_through)
    VALUES (p_user, v_last)
    ON CONFLICT (user_id) DO UPDATE
      SET settled_through = greatest(s.settled_through, EXCLUDED.settled_through),
          updated_at = now();
  END IF;

  RETURN v_written;
END;
$$;

-- A golfer's season (the calendar year of each week's Thursday, as /recap
-- counts years) from their frozen cards, struck ones left out:
-- { year, signed, red (In the red, Lights out included), lights_out,
--   best: {to_par, week_start} | null (ties: the earliest), title,
--   next_title: {key, at, to_go} | null,
--   tags: [{month, tier (the month's best), winter}] in month order: a
--   month's bag tag needs 2 signed cards (1 in December, January and
--   February) }
-- Graded with the season's numbers (dogleg_card_season_rules): today's
-- while it is under way, the ones it ended with once it has ended.
CREATE OR REPLACE FUNCTION public.dogleg_card_season(p_user uuid, p_season integer)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH rules AS (
    SELECT public.dogleg_card_season_rules(p_season) AS j
  ),
  cards AS (
    SELECT c.week_start, c.month, c.to_par, c.tier
    FROM public.weekly_cards c
    WHERE c.user_id = p_user AND c.season = p_season AND c.signed AND NOT c.voided
  ),
  totals AS (
    SELECT count(*)::int AS signed,
           (count(*) FILTER (WHERE tier IN ('red', 'lights_out')))::int AS red,
           (count(*) FILTER (WHERE tier = 'lights_out'))::int AS lights_out
    FROM cards
  ),
  months AS (
    SELECT c.month, count(*) AS cards,
           max(CASE c.tier WHEN 'lights_out' THEN 3 WHEN 'red' THEN 2 ELSE 1 END) AS best
    FROM cards c
    GROUP BY c.month
  ),
  ladder AS (
    -- the first title not reached yet
    SELECT l.key, l.at
    FROM rules,
         LATERAL (VALUES (1, 'regular', (j -> 'titles' ->> 'regular')::int),
                         (2, 'club_captain', (j -> 'titles' ->> 'club_captain')::int),
                         (3, 'clubhouse_legend', (j -> 'titles' ->> 'clubhouse_legend')::int)) l(o, key, at),
         totals t
    WHERE l.at > t.red
    ORDER BY l.o
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'year', p_season,
    'signed', t.signed,
    'red', t.red,
    'lights_out', t.lights_out,
    'best', (SELECT jsonb_build_object('to_par', c.to_par, 'week_start', c.week_start)
             FROM cards c ORDER BY c.to_par, c.week_start LIMIT 1),
    'title', public.dogleg_card_title(t.red, p_season),
    'next_title', (SELECT jsonb_build_object('key', l.key, 'at', l.at, 'to_go', l.at - t.red) FROM ladder l),
    'tags', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'month', m.month,
               'tier', CASE m.best WHEN 3 THEN 'lights_out' WHEN 2 THEN 'red' ELSE 'signed' END,
               'winter', m.month IN (12, 1, 2)) ORDER BY m.month)
      FROM months m, rules
      WHERE m.cards >= CASE WHEN m.month IN (12, 1, 2) THEN (j ->> 'tag_cards_winter')::int
                            ELSE (j ->> 'tag_cards')::int END), '[]'::jsonb))
  FROM totals t
$$;


-- ============================================================================
-- PART 6 — What the app calls
--   Each app function is a thin SECURITY DEFINER wrapper that checks who is
--   calling (auth.uid()) and hands the work to an internal dogleg_card_*
--   function, which takes the time as a parameter so the tests can travel
--   in time.
-- ============================================================================

-- The signed-in golfer's card for this week (the Feed strip). Steps:
--   1. lock the golfer's state row (the zone stored for this week);
--   2. settle every ended week, in that zone;
--   3. a different zone from the browser is adopted only once a new week
--      has started in the stored zone (and only if it doesn't step back
--      into a week that is already settled: moving west, that waits for
--      the first read after Monday 00:00 in the new zone). So flying or
--      switching zones only moves the end of the one week it happens in,
--      by the time difference, and nothing counts in two weeks or in none;
--   4. score this week live.
-- Returns { enabled: true, week_start, ends_at (next Monday 00:00 there),
--   tz, winter, rules: {sign_needed (this week's), sign_needed_winter,
--     red_at, lights_out_at, each hole's birdie/eagle bars
--     (gallery_birdie ... partners_eagle), posted_within_days},
--   holes: [{key, mark, n, days?, photo?, who: [<= 3 usernames for
--     answers, partners and friend], next: {mark, need} | null}] x 6,
--   thru, to_par, signed, tier,
--   last_week: {week_start, thru, to_par, tier, holes: [{key, mark}],
--     news: {card_pr, new_tag, new_title}} | null (only a signed card),
--   friends_in_red: [<= 5 {user_id, username, avatar_url, to_par, tier}]
--     (golfers you follow, best first; stored cards only, nobody is
--     settled for it), friends_in_red_count,
--   season: dogleg_card_season for this week's season,
--   hints: {follows, friend_round: {round_id, short_code, username} | null,
--     new_golfer_rounds: [<= 3 {round_id, short_code, user_id, username,
--     avatar_url, commenters}]} }
-- or { enabled: false } when switched off, banned or without a profile.
CREATE OR REPLACE FUNCTION public.dogleg_card_weekly(p_user uuid, p_tz text, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $$
DECLARE
  v_rules jsonb := public.dogleg_card_rules();
  v_state public.weekly_card_state;
  v_zone text;
  v_tz text;
  v_cur date;
  v_winter boolean;
  v_card jsonb;
  v_holes jsonb;
  v_last public.weekly_cards;
  v_last_json jsonb;
  v_red_through int;
  v_red_before int;
  v_month_signed int;
  v_prev_best int;
  v_last_rules jsonb;
  v_friends jsonb;
  v_friends_n int;
  v_today date;
  v_look_days int;
  v_new_days int;
  v_follows int;
  v_week_from timestamptz;
  v_cheered uuid[];
  v_welcomed uuid[];
  v_friend_round jsonb;
  v_new_rounds jsonb;
BEGIN
  IF p_user IS NULL OR p_now IS NULL OR NOT public.dogleg_card_enabled() OR public.dogleg_is_banned(p_user)
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user) THEN
    RETURN jsonb_build_object('enabled', false);
  END IF;

  -- 1. The same lock the settling takes, first, so two of this golfer's
  -- reads always take their locks in the same order
  PERFORM pg_advisory_xact_lock(hashtext('dogleg_card:' || p_user::text));
  SELECT * INTO v_state FROM public.weekly_card_state WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN
    v_zone := public.dogleg_card_zone(p_tz);
    INSERT INTO public.weekly_card_state (user_id, tz, tz_week)
    VALUES (p_user, v_zone, public.dogleg_card_week_of(p_now, v_zone))
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  -- 2. Settle ended weeks with the zone stored for them
  PERFORM public.dogleg_card_settle(p_user, p_now, false);
  SELECT * INTO v_state FROM public.weekly_card_state WHERE user_id = p_user FOR UPDATE;

  -- 3. The zone lock
  v_zone := CASE WHEN p_tz IS NOT DISTINCT FROM v_state.tz THEN v_state.tz
                 ELSE public.dogleg_card_zone(p_tz) END;
  v_cur := public.dogleg_card_week_of(p_now, v_state.tz);
  IF v_zone <> v_state.tz
     AND (v_state.tz_week IS NULL OR v_cur > v_state.tz_week)
     AND public.dogleg_card_week_of(p_now, v_zone) > coalesce(v_state.settled_through, '-infinity'::date) THEN
    UPDATE public.weekly_card_state
    SET tz = v_zone, tz_week = public.dogleg_card_week_of(p_now, v_zone), updated_at = now()
    WHERE user_id = p_user;
    -- (if it's already a later week there, the week that just ended in the
    -- old zone is settled now, so last week's result still shows)
    PERFORM public.dogleg_card_settle(p_user, p_now, false);
  ELSIF v_zone = v_state.tz AND (v_state.tz_week IS NULL OR v_cur > v_state.tz_week) THEN
    -- Same zone: lock it for the new week. (A different zone held back only
    -- because its own week hasn't ended yet, west of here on Sunday
    -- evening, leaves the lock alone, so it is adopted at the first read
    -- after its own Monday; locking now would keep the old zone all week,
    -- and again every week the golfer first opens the app on a Sunday
    -- evening.)
    UPDATE public.weekly_card_state SET tz_week = v_cur, updated_at = now() WHERE user_id = p_user;
  END IF;

  SELECT s.tz INTO v_tz FROM public.weekly_card_state s WHERE s.user_id = p_user;
  v_cur := public.dogleg_card_week_of(p_now, v_tz);
  v_winter := public.dogleg_card_winter(v_cur);

  -- 4. This week, live
  v_card := public.dogleg_card_compute(p_user, v_cur, v_tz);

  -- Who: at most 3 usernames for the holes played with someone else
  -- (golfers who answered you, partners, invitees who aced), and what the
  -- next mark needs
  SELECT jsonb_agg(
           (h - 'ids') || jsonb_build_object(
             'who', CASE WHEN h ->> 'key' IN ('answers', 'partners', 'friend') THEN coalesce((
                      SELECT jsonb_agg(p.username ORDER BY i.o)
                      FROM (SELECT y.x::uuid AS id, y.o
                            FROM jsonb_array_elements_text(h -> 'ids') WITH ORDINALITY y(x, o)
                            ORDER BY y.o LIMIT 3) i
                      JOIN public.profiles p ON p.id = i.id
                      WHERE btrim(coalesce(p.username, '')) <> ''
                        AND NOT coalesce(p.is_banned, false)), '[]'::jsonb)
                    ELSE '[]'::jsonb END,
             'next', public.dogleg_card_next(h ->> 'key', h ->> 'mark', (h ->> 'n')::int))
           ORDER BY e.o)
    INTO v_holes
  FROM jsonb_array_elements(v_card -> 'holes') WITH ORDINALITY e(h, o);

  -- Last week's result (the Monday reveal): only a signed card that wasn't
  -- struck. Its news: a new card PR (lower than every earlier signed card,
  -- when there is one), the bag tag its month earned with exactly this
  -- card, a title earned with this card (by its season's numbers: the
  -- last week of a season is revealed in the next one).
  v_last_json := NULL;
  SELECT * INTO v_last
  FROM public.weekly_cards c
  WHERE c.user_id = p_user AND c.week_start = v_cur - 7 AND c.signed AND NOT c.voided;
  IF FOUND THEN
    SELECT count(*) INTO v_red_through
    FROM public.weekly_cards c
    WHERE c.user_id = p_user AND c.season = v_last.season AND NOT c.voided
      AND c.tier IN ('red', 'lights_out') AND c.week_start <= v_last.week_start;
    v_red_before := v_red_through - CASE WHEN v_last.tier IN ('red', 'lights_out') THEN 1 ELSE 0 END;

    SELECT count(*) INTO v_month_signed
    FROM public.weekly_cards c
    WHERE c.user_id = p_user AND c.season = v_last.season AND c.month = v_last.month
      AND c.signed AND NOT c.voided AND c.week_start <= v_last.week_start;

    SELECT min(c.to_par) INTO v_prev_best
    FROM public.weekly_cards c
    WHERE c.user_id = p_user AND c.signed AND NOT c.voided AND c.week_start < v_last.week_start;

    v_last_rules := public.dogleg_card_season_rules(v_last.season);

    v_last_json := jsonb_build_object(
      'week_start', v_last.week_start,
      'thru', v_last.thru,
      'to_par', v_last.to_par,
      'tier', v_last.tier,
      'holes', (SELECT jsonb_agg(jsonb_build_object('key', h ->> 'key', 'mark', h -> 'mark') ORDER BY o)
                FROM jsonb_array_elements(v_last.holes) WITH ORDINALITY e(h, o)),
      'news', jsonb_build_object(
        'card_pr', v_prev_best IS NOT NULL AND v_last.to_par < v_prev_best,
        'new_tag', CASE WHEN v_month_signed = CASE WHEN v_last.month IN (12, 1, 2)
                                                   THEN (v_last_rules ->> 'tag_cards_winter')::int
                                                   ELSE (v_last_rules ->> 'tag_cards')::int END
                        THEN v_last.month END,
        'new_title', CASE WHEN public.dogleg_card_title(v_red_through, v_last.season)
                               IS DISTINCT FROM public.dogleg_card_title(v_red_before, v_last.season)
                          THEN public.dogleg_card_title(v_red_through, v_last.season) END));
  END IF;

  -- Golfers you follow who were in the red last week. Positive only: never
  -- who missed out. Stored cards only (nobody is settled for this).
  SELECT coalesce(jsonb_agg(f.j ORDER BY f.rn) FILTER (WHERE f.rn <= 5), '[]'::jsonb), count(*)
    INTO v_friends, v_friends_n
  FROM (
    SELECT jsonb_build_object('user_id', c.user_id, 'username', p.username, 'avatar_url', p.avatar_url,
                              'to_par', c.to_par, 'tier', c.tier) AS j,
           row_number() OVER (ORDER BY c.to_par, p.username, c.user_id) AS rn
    FROM public.follows fo
    JOIN public.weekly_cards c ON c.user_id = fo.following_id AND c.week_start = v_cur - 7
    JOIN public.profiles p ON p.id = c.user_id
    WHERE fo.follower_id = p_user
      AND fo.following_id <> p_user
      AND NOT c.voided
      AND c.tier IN ('red', 'lights_out')
      AND NOT coalesce(p.is_banned, false)
      AND btrim(coalesce(p.username, '')) <> ''
  ) f;

  -- Hints: public, visible rounds by golfers who aren't banned, only. And
  -- only rounds where a comment from you would still raise the hole: a
  -- button that leads to a comment that can't score is worse than none.
  v_today := (p_now AT TIME ZONE v_tz)::date;
  v_week_from := public.dogleg_card_week_start(p_user, v_cur, v_tz);
  -- friends already cheered this week (Gallery counts different friends)
  v_cheered := ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 1 -> 'ids')::uuid);
  -- new golfers already welcomed: this week, or on any stored card (each
  -- new golfer counts for you once, ever)
  v_welcomed := ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 3 -> 'ids')::uuid)
                || ARRAY(SELECT DISTINCT w.id
                         FROM public.weekly_cards c, unnest(c.welcome_ids) w(id)
                         WHERE c.user_id = p_user);
  v_look_days := CASE WHEN v_winter THEN (v_rules ->> 'winter_days')::int ELSE (v_rules ->> 'gallery_days')::int END;
  v_new_days := CASE WHEN v_winter THEN (v_rules ->> 'winter_days')::int ELSE (v_rules ->> 'welcome_days')::int END;

  SELECT count(*) INTO v_follows
  FROM public.follows fo
  JOIN public.profiles p ON p.id = fo.following_id
  WHERE fo.follower_id = p_user AND fo.following_id <> p_user AND NOT coalesce(p.is_banned, false);

  -- the newest recent round by someone you follow that you haven't
  -- commented on, by a friend you haven't cheered yet this week (Gallery's
  -- "Comment" button; none when every friend with a recent round already
  -- counts)
  SELECT jsonb_build_object('round_id', x.id, 'short_code', x.short_code, 'username', x.username)
    INTO v_friend_round
  FROM (
    SELECT r.id, r.short_code, p.username, r.created_at
    FROM public.follows fo
    JOIN public.profiles p ON p.id = fo.following_id
    CROSS JOIN LATERAL (
      SELECT r.id, r.short_code, r.created_at
      FROM public.rounds r
      WHERE r.user_id = fo.following_id
        AND r.created_at <= p_now
        -- (a round can't be posted more than a day before it was played)
        AND r.created_at >= p_now - make_interval(days => v_look_days + 2)
        AND r.played_at IS NOT NULL
        AND r.played_at::date >= v_today - v_look_days
        AND NOT coalesce(r.is_private, false)
        AND NOT coalesce(r.is_deleted, false)
        AND NOT EXISTS (SELECT 1 FROM public.comments mc WHERE mc.round_id = r.id AND mc.user_id = p_user)
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT 1
    ) r
    WHERE fo.follower_id = p_user
      AND fo.following_id <> p_user
      AND NOT (fo.following_id = ANY (v_cheered))
      AND NOT coalesce(p.is_banned, false)
      AND btrim(coalesce(p.username, '')) <> ''
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1
  ) x;

  -- new golfers' rounds from the last 7 days (30 under winter rules) with
  -- fewer than 3 commenters (and fewer than first_commenters, if that is
  -- tuned below 3, so a comment there still scores), that you haven't
  -- commented on, by new golfers
  -- who would still count for you: not one you already welcomed (this week
  -- or on a stored card), nor one you left a scoring comment for before
  -- this week (the same "once, ever" rule as the hole). One round per new
  -- golfer (their quietest, then newest), so one golfer's first 3 rounds
  -- can't take every place; fewest commenters first, then the newest
  -- (Welcome Committee's "Say hi").
  -- (This runs on every Feed load, so it starts from the few accounts
  -- young enough to have such a round, and reads only each one's first 3
  -- rounds: the work grows with the number of new golfers, not with how
  -- many rounds anyone posts. The same rule as dogleg_card_new_golfer_round:
  -- one of the first 3 rounds that aren't hidden or entered after the fact
  -- (a private one still takes a place), posted within 30 days of joining.)
  WITH new_golfers AS MATERIALIZED (
    SELECT p.id, p.username, p.avatar_url, coalesce(u.created_at, p.created_at) AS joined_at
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    -- joined recently enough to have posted a round in the look-back
    -- within 30 days of joining
    WHERE coalesce(u.created_at, p.created_at)
            > p_now - make_interval(days => v_new_days + (v_rules ->> 'new_golfer_days')::int)
      AND p.id <> p_user
      AND NOT (p.id = ANY (v_welcomed))
      AND NOT coalesce(p.is_banned, false)
      AND btrim(coalesce(p.username, '')) <> ''
  ), greeted AS MATERIALIZED (
    -- new golfers you left a scoring comment for before this week. Only
    -- your comments since the oldest of them joined are read (nobody
    -- comments on a round before its golfer joined; a day spare for an
    -- old phone clock), and their letters are counted last, only for
    -- comments on a new golfer's round (OFFSET 0 keeps it that way).
    SELECT DISTINCT x.user_id
    FROM (
      SELECT ng.id AS user_id, e.content
      FROM public.comments e
      JOIN public.rounds r ON r.id = e.round_id
      JOIN new_golfers ng ON ng.id = r.user_id
      WHERE e.user_id = p_user
        AND e.created_at < v_week_from
        AND e.created_at >= (SELECT min(n.joined_at) FROM new_golfers n) - interval '1 day'
        AND NOT coalesce(e.is_deleted, false)
      OFFSET 0
    ) x
    WHERE public.dogleg_card_letters(x.content) >= (v_rules ->> 'min_letters')::int
  ), firsts AS MATERIALIZED (
    SELECT ng.id AS user_id, ng.username, ng.avatar_url, ng.joined_at,
           f.id, f.short_code, f.created_at, f.is_private
    FROM new_golfers ng
    CROSS JOIN LATERAL (
      SELECT r.id, r.short_code, r.created_at, r.is_private
      FROM public.rounds r
      WHERE r.user_id = ng.id
        AND NOT coalesce(r.is_deleted, false)
        AND NOT public.dogleg_card_backdated(r)
      ORDER BY r.created_at, r.id
      LIMIT (v_rules ->> 'new_golfer_rounds')::int
    ) f
    WHERE NOT EXISTS (SELECT 1 FROM greeted g WHERE g.user_id = ng.id)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('round_id', y.id, 'short_code', y.short_code,
                                               'user_id', y.user_id, 'username', y.username,
                                               'avatar_url', y.avatar_url, 'commenters', y.commenters)
                            ORDER BY y.commenters, y.created_at DESC, y.id), '[]'::jsonb)
    INTO v_new_rounds
  FROM (
    SELECT w.*
    FROM (
      SELECT DISTINCT ON (z.user_id) z.*
      FROM (
        SELECT c.id, c.short_code, c.user_id, c.created_at, c.username, c.avatar_url,
               (SELECT count(DISTINCT o.user_id)
                FROM public.comments o
                WHERE o.round_id = c.id AND o.user_id <> c.user_id
                  AND NOT coalesce(o.is_deleted, false))::int AS commenters
        FROM firsts c
        WHERE NOT coalesce(c.is_private, false)
          AND c.created_at > p_now - make_interval(days => v_new_days)
          AND c.created_at <= p_now
          -- posted within 30 days of the account being created
          AND c.created_at <= c.joined_at + make_interval(days => (v_rules ->> 'new_golfer_days')::int)
          AND NOT EXISTS (SELECT 1 FROM public.comments mc WHERE mc.round_id = c.id AND mc.user_id = p_user)
      ) z
      WHERE z.commenters < least(3, (v_rules ->> 'first_commenters')::int)
      ORDER BY z.user_id, z.commenters, z.created_at DESC, z.id
    ) w
    ORDER BY w.commenters, w.created_at DESC, w.id
    LIMIT 3
  ) y;

  RETURN jsonb_build_object(
    'enabled', true,
    'week_start', v_cur,
    'ends_at', (v_cur + 7)::timestamp AT TIME ZONE v_tz,
    'tz', v_tz,
    'winter', v_winter,
    'rules', jsonb_build_object(
      'sign_needed', CASE WHEN v_winter THEN (v_rules ->> 'sign_holes_winter')::int
                          ELSE (v_rules ->> 'sign_holes')::int END,
      -- The winter number too, so "How the card works" can say winter
      -- needs fewer holes only when it really does
      'sign_needed_winter', (v_rules ->> 'sign_holes_winter')::int,
      'red_at', (v_rules ->> 'red_at')::int,
      'lights_out_at', (v_rules ->> 'lights_out_at')::int,
      -- Each hole's bars, so the app's copy and "How the card works" follow
      -- a tune of dogleg_card_rules()
      'gallery_birdie', (v_rules ->> 'gallery_birdie')::int,
      'answers_birdie', (v_rules ->> 'answers_birdie')::int,
      'answers_eagle', (v_rules ->> 'answers_eagle')::int,
      'welcome_birdie', (v_rules ->> 'welcome_birdie')::int,
      'partners_birdie', (v_rules ->> 'partners_birdie')::int,
      'partners_eagle', (v_rules ->> 'partners_eagle')::int,
      -- ...and how many days after a game its round may be posted, for the
      -- post-round screen's "can this round count?"
      'posted_within_days', (v_rules ->> 'posted_within_days')::int),
    'holes', v_holes,
    'thru', v_card -> 'thru',
    'to_par', v_card -> 'to_par',
    'signed', v_card -> 'signed',
    'tier', v_card -> 'tier',
    'last_week', v_last_json,
    'friends_in_red', v_friends,
    'friends_in_red_count', v_friends_n,
    'season', public.dogleg_card_season(p_user, extract(year FROM v_cur + 3)::int),
    'hints', jsonb_build_object(
      'follows', v_follows,
      'friend_round', v_friend_round,
      'new_golfer_rounds', v_new_rounds));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_weekly_card(p_tz text DEFAULT 'America/New_York')
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  RETURN public.dogleg_card_weekly(auth.uid(), p_tz, now());
END;
$$;

-- A golfer's Card Book (their profile). Your own read settles all your
-- ended weeks; anyone else's settles only that golfer's last week.
-- Returns { enabled: true, is_me, season (this season's year), signed,
--   red, lights_out, best, title, past_titles: [{season, title}] (newest
--   first, earned ones only), tags, full_bag (12 tags), card_pr:
--   {to_par, week_start} | null (lifetime), aces, welcomes, foursomes,
--   lights_out_total (lifetime collectibles), last_week: {to_par, tier} |
--   null (only red or Lights out: the ring and chip), and on your own book
--   only: ace_names (the golfers whose first round aced), next_title,
--   this_week: {thru, to_par, tier} }.
-- Never hole details, round ids or comment ids. A banned (or unknown)
-- golfer's book is all zeros, empty lists and nulls.
CREATE OR REPLACE FUNCTION public.dogleg_card_book(p_target uuid, p_viewer uuid, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $$
DECLARE
  v_me boolean := p_target IS NOT NULL AND p_target = p_viewer;
  v_tz text;
  v_cur date;
  v_season int;
  v_live boolean;
  v_s jsonb;
  v_tags jsonb;
  v_past jsonb := '[]'::jsonb;
  v_pr jsonb;
  v_aces int := 0;
  v_welcomes int := 0;
  v_foursomes int := 0;
  v_lights_out int := 0;
  v_last jsonb;
  v_now_card jsonb;
  v_book jsonb;
BEGIN
  IF NOT public.dogleg_card_enabled() THEN
    RETURN jsonb_build_object('enabled', false);
  END IF;

  v_live := p_target IS NOT NULL AND p_now IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_target AND NOT coalesce(p.is_banned, false));

  IF v_live THEN
    PERFORM public.dogleg_card_settle(p_target, p_now, NOT v_me);
  END IF;

  SELECT s.tz INTO v_tz FROM public.weekly_card_state s WHERE s.user_id = p_target;
  v_tz := coalesce(v_tz, 'America/New_York');
  v_cur := public.dogleg_card_week_of(coalesce(p_now, now()), v_tz);
  v_season := extract(year FROM v_cur + 3)::int;

  IF v_live THEN
    v_s := public.dogleg_card_season(p_target, v_season);

    -- (each by the numbers its season ended with: a later tune never takes
    -- a past title away)
    SELECT coalesce(jsonb_agg(jsonb_build_object('season', t.season, 'title', t.title) ORDER BY t.season DESC),
                    '[]'::jsonb)
      INTO v_past
    FROM (
      SELECT c.season,
             public.dogleg_card_title((count(*) FILTER (WHERE c.tier IN ('red', 'lights_out')))::int,
                                      c.season) AS title
      FROM public.weekly_cards c
      WHERE c.user_id = p_target AND NOT c.voided AND c.season < v_season
      GROUP BY c.season
    ) t
    WHERE t.title IS NOT NULL;

    SELECT jsonb_build_object('to_par', c.to_par, 'week_start', c.week_start) INTO v_pr
    FROM public.weekly_cards c
    WHERE c.user_id = p_target AND c.signed AND NOT c.voided
    ORDER BY c.to_par, c.week_start
    LIMIT 1;

    SELECT coalesce(sum(cardinality(c.ace_ids)), 0),
           coalesce(sum(c.welcomes), 0),
           count(*) FILTER (WHERE c.foursome),
           count(*) FILTER (WHERE c.tier = 'lights_out')
      INTO v_aces, v_welcomes, v_foursomes, v_lights_out
    FROM public.weekly_cards c
    WHERE c.user_id = p_target AND NOT c.voided;

    SELECT jsonb_build_object('to_par', c.to_par, 'tier', c.tier) INTO v_last
    FROM public.weekly_cards c
    WHERE c.user_id = p_target AND c.week_start = v_cur - 7
      AND NOT c.voided AND c.tier IN ('red', 'lights_out');
  ELSE
    v_s := jsonb_build_object('signed', 0, 'red', 0, 'lights_out', 0, 'best', NULL, 'title', NULL,
                              'next_title', NULL, 'tags', '[]'::jsonb);
  END IF;

  v_tags := coalesce(v_s -> 'tags', '[]'::jsonb);
  v_book := jsonb_build_object(
    'enabled', true,
    'is_me', v_me,
    'season', v_season,
    'signed', coalesce((v_s ->> 'signed')::int, 0),
    'red', coalesce((v_s ->> 'red')::int, 0),
    'lights_out', coalesce((v_s ->> 'lights_out')::int, 0),
    'best', coalesce(v_s -> 'best', 'null'::jsonb),
    'title', coalesce(v_s -> 'title', 'null'::jsonb),
    'past_titles', v_past,
    'tags', v_tags,
    'full_bag', jsonb_array_length(v_tags) >= 12,
    'card_pr', v_pr,
    'aces', v_aces,
    'welcomes', v_welcomes,
    'foursomes', v_foursomes,
    'lights_out_total', v_lights_out,
    'last_week', v_last);

  IF NOT v_me THEN
    RETURN v_book;
  END IF;

  IF v_live THEN
    v_now_card := public.dogleg_card_compute(p_target, v_cur, v_tz);
  END IF;
  RETURN v_book || jsonb_build_object(
    'ace_names', CASE WHEN v_live THEN coalesce((
        SELECT jsonb_agg(p.username ORDER BY a.week_start, a.o)
        FROM (SELECT c.week_start, u.id, u.o
              FROM public.weekly_cards c, unnest(c.ace_ids) WITH ORDINALITY u(id, o)
              WHERE c.user_id = p_target AND NOT c.voided) a
        JOIN public.profiles p ON p.id = a.id
        WHERE NOT coalesce(p.is_banned, false) AND btrim(coalesce(p.username, '')) <> ''), '[]'::jsonb)
      ELSE '[]'::jsonb END,
    'next_title', coalesce(v_s -> 'next_title', 'null'::jsonb),
    'this_week', CASE WHEN v_now_card IS NULL THEN NULL
                      ELSE jsonb_build_object('thru', v_now_card -> 'thru', 'to_par', v_now_card -> 'to_par',
                                              'tier', v_now_card -> 'tier') END);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_card_book(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  RETURN public.dogleg_card_book(coalesce(p_user_id, auth.uid()), auth.uid(), now());
END;
$$;

-- Last week's rings for the authors on a Feed page:
-- { "<user id>": {tier: red | lights_out, to_par} } for golfers whose last
-- week (in their own zone) was in the red and wasn't struck. The first 100
-- distinct ids; banned golfers are skipped. A golfer whose last week isn't
-- stored yet has it settled here (that week only, at most 10 golfers per
-- call, in the order given), so a friend's ring shows as soon as anyone's
-- Feed shows one of their rounds. The Feed waits for this call, so after
-- a second (flair_settle_ms) it starts settling nobody else: those rings
-- show on a later read instead of holding up the page.
CREATE OR REPLACE FUNCTION public.dogleg_card_flair(p_user_ids uuid[], p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE
SET search_path = public
AS $$
DECLARE
  v_rules jsonb := public.dogleg_card_rules();
  v_backfill date := public.dogleg_card_backfill_from();
  v_ids uuid[];
  v_tzs text[];
  v_lasts date[];
  v_id uuid;
  v_result jsonb;
  v_started timestamptz := clock_timestamp();
  v_budget interval := make_interval(secs => coalesce((v_rules ->> 'flair_settle_ms')::numeric, 1000) / 1000);
BEGIN
  IF NOT public.dogleg_card_enabled() OR p_user_ids IS NULL OR p_now IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT array_agg(x.id ORDER BY x.o), array_agg(x.tz ORDER BY x.o), array_agg(x.last ORDER BY x.o)
    INTO v_ids, v_tzs, v_lasts
  FROM (
    SELECT f.id, f.o, coalesce(s.tz, 'America/New_York') AS tz,
           public.dogleg_card_week_of(p_now, coalesce(s.tz, 'America/New_York')) - 7 AS last
    FROM (
      SELECT d.id, d.o
      FROM (SELECT DISTINCT ON (u.id) u.id, u.o
            FROM unnest(p_user_ids) WITH ORDINALITY u(id, o)
            WHERE u.id IS NOT NULL
            ORDER BY u.id, u.o) d
      ORDER BY d.o
      LIMIT 100
    ) f
    JOIN public.profiles p ON p.id = f.id
    LEFT JOIN public.weekly_card_state s ON s.user_id = f.id
    WHERE NOT coalesce(p.is_banned, false)
  ) x;

  IF v_ids IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  -- Settle the last week of golfers who don't have it stored yet (and are
  -- old enough to have one)
  FOR v_id IN
    SELECT t.id
    FROM unnest(v_ids, v_tzs, v_lasts) WITH ORDINALITY t(id, tz, last, o)
    WHERE NOT EXISTS (SELECT 1 FROM public.weekly_cards c WHERE c.user_id = t.id AND c.week_start = t.last)
      AND t.last >= coalesce(v_backfill, t.last)
      AND t.last >= coalesce(public.dogleg_card_week_of(public.dogleg_card_joined_at(t.id), t.tz), t.last)
    ORDER BY t.o
    LIMIT (v_rules ->> 'flair_settle_per_call')::int
  LOOP
    EXIT WHEN clock_timestamp() - v_started > v_budget;
    PERFORM public.dogleg_card_settle(v_id, p_now, true);
  END LOOP;

  SELECT coalesce(jsonb_object_agg(c.user_id::text, jsonb_build_object('tier', c.tier, 'to_par', c.to_par)),
                  '{}'::jsonb)
    INTO v_result
  FROM unnest(v_ids, v_lasts) t(id, last)
  JOIN public.weekly_cards c ON c.user_id = t.id AND c.week_start = t.last
  WHERE NOT c.voided AND c.tier IN ('red', 'lights_out');

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_card_flair(p_user_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  RETURN public.dogleg_card_flair(p_user_ids, now());
END;
$$;

-- Admins strike a golfer's card for a week (p_week_start: its Monday).
-- A struck card is left out of everything: rings, books, titles, tags, the
-- card PR. A week that isn't stored yet (unfinished, or not read yet) is
-- scored and stored struck, so settling it later can't bring it back. An
-- invitee whose hole-in-one was on a struck card can't ace again.
-- Returns { voided: 1 } (0 for an unknown golfer or a week that hasn't
-- started). Errors: 42501 not an admin; 22023 not a Monday.
CREATE OR REPLACE FUNCTION public.void_weekly_card_admin(p_user_id uuid, p_week_start date)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rules jsonb := public.dogleg_card_rules();
  v_tz text;
  v_card jsonb;
  v_n int := 0;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501';
  END IF;
  IF p_week_start IS NULL OR extract(isodow FROM p_week_start) <> 1 THEN
    RAISE EXCEPTION 'Pick the Monday that starts the week' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RETURN jsonb_build_object('voided', 0);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('dogleg_card:' || p_user_id::text));

  UPDATE public.weekly_cards SET voided = true
  WHERE user_id = p_user_id AND week_start = p_week_start;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF v_n = 0 THEN
    SELECT s.tz INTO v_tz FROM public.weekly_card_state s WHERE s.user_id = p_user_id;
    v_tz := coalesce(v_tz, 'America/New_York');
    IF p_week_start <= public.dogleg_card_week_of(now(), v_tz) THEN
      v_card := public.dogleg_card_compute(p_user_id, p_week_start, v_tz);
      INSERT INTO public.weekly_cards (user_id, week_start, tz, season, month, winter, holes,
                                       thru, to_par, signed, tier, welcomes, ace_ids, foursome, voided,
                                       welcome_ids)
      VALUES (p_user_id, p_week_start, v_tz,
              extract(year FROM p_week_start + 3)::smallint,
              extract(month FROM p_week_start + 3)::smallint,
              public.dogleg_card_winter(p_week_start),
              (SELECT jsonb_agg(jsonb_build_object('key', h ->> 'key', 'mark', h -> 'mark',
                                                   'n', coalesce((h ->> 'n')::int, 0)) ORDER BY o)
               FROM jsonb_array_elements(v_card -> 'holes') WITH ORDINALITY e(h, o)),
              (v_card ->> 'thru')::smallint,
              (v_card ->> 'to_par')::smallint,
              (v_card ->> 'signed')::boolean,
              v_card ->> 'tier',
              coalesce((v_card -> 'holes' -> 3 ->> 'n')::smallint, 0),
              coalesce(ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 5 -> 'ids')::uuid), '{}'),
              coalesce((v_card -> 'holes' -> 4 ->> 'n')::int >= (v_rules ->> 'partners_eagle')::int, false),
              true,
              coalesce(ARRAY(SELECT jsonb_array_elements_text(v_card -> 'holes' -> 3 -> 'ids')::uuid), '{}'))
      ON CONFLICT (user_id, week_start) DO UPDATE SET voided = true;
      GET DIAGNOSTICS v_n = ROW_COUNT;
    END IF;
  END IF;

  RETURN jsonb_build_object('voided', v_n);
END;
$$;


-- ============================================================================
-- PART 7 — Who may call what
--   The four app functions: signed-in golfers only (they check auth.uid()
--   or is_admin() themselves). Every dogleg_card_* helper: nobody but the
--   database owner (the app functions call them as the owner).
-- ============================================================================

DO $grants$
DECLARE
  fn regprocedure;
  n int := 0;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind = 'f'
      AND p.proname LIKE 'dogleg\_card\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    n := n + 1;
  END LOOP;
  INSERT INTO dogleg_card_report (item, result)
  VALUES ('internal functions', n || ' dogleg_card_* helpers, not callable from the app');
END $grants$;

REVOKE EXECUTE ON FUNCTION public.get_weekly_card(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_card_book(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_card_flair(uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.void_weekly_card_admin(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_card(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_card_book(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_card_flair(uuid[]) TO authenticated;
-- (checks is_admin() itself)
GRANT EXECUTE ON FUNCTION public.void_weekly_card_admin(uuid, date) TO authenticated;


-- ============================================================================
-- PART 8 — The server's clock for comments, and a round's posting time
--   The card is scored by WHEN things happened: Back and Forth needs the
--   answer to come after your comment (and within 72 hours), Welcome
--   Committee counts the first 5 commenters, and every hole counts in the
--   week its time falls in. The app sends a comment's time itself, and
--   could change it (and a round's posting time) with an edit later. So a
--   golfer could date a comment before someone else's "thanks" and score
--   an answer nobody gave them, or fill in the weeks before their first
--   read, which aren't settled yet. A phone whose clock is a few minutes
--   slow could also date an honest answer before the comment it answers.
--   These two triggers make the server's clock the time of everything the
--   app writes (signed-in or signed-out API calls):
--     * a new comment gets the server's time, whatever time it was sent with;
--     * editing a comment can't change its time or move it to another round;
--     * editing a round can't change when it was posted (stats_layer.sql
--       already gives a NEW round the server's time).
--   They only set values, so they can never stop a post, and they leave
--   server code and the SQL editor alone (those run as another role). The
--   app keeps sending created_at for now: it is simply replaced.
--   A third trigger notes WHEN two playing partners' rounds were linked as
--   the same game (round_partners.linked_at, a new column): a link made
--   after one golfer's week was already stored counts in the week it was
--   made, so both golfers still get the stroke. It runs for every writer
--   (the app links rounds only through set_round_partners and
--   link_partner_round), only sets the time, and can never stop a link.
--   Only the card reads the column: signed-in golfers can read
--   round_partners where they can see the round, but only the columns it
--   had before (a link time could date a partner's round that is private
--   or hidden by now).
--   Adding a trigger briefly holds up new comments (or round edits, or
--   partner tags), and only on the first run: a re-run finds them and skips
--   them. If a table is busy for more than 3 seconds, that trigger is
--   skipped and the report says so; run the file again later to add it.
--   (The new column can't be skipped: the card reads it. If the partners
--   table is busy for 3 seconds the whole file stops, changing nothing, and
--   asks to be run again.)
-- ============================================================================

DO $linked$
DECLARE
  v_old_timeout text := current_setting('lock_timeout');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
             WHERE attrelid = 'public.round_partners'::regclass AND attname = 'linked_at' AND NOT attisdropped) THEN
    INSERT INTO dogleg_card_report (item, result) VALUES ('partner link times', 'ok (already there)');
  ELSE
    PERFORM set_config('lock_timeout', '3s', true);
    BEGIN
      -- (no default, so adding it doesn't rewrite the table; links made
      -- before it have no time and count as they always did)
      ALTER TABLE public.round_partners ADD COLUMN linked_at timestamptz;
    EXCEPTION WHEN lock_not_available THEN
      RAISE EXCEPTION 'weekly_card.sql: nothing was changed. The playing partners table (round_partners) was busy; run this file again in a minute.';
    END;
    PERFORM set_config('lock_timeout', v_old_timeout, true);
    INSERT INTO dogleg_card_report (item, result) VALUES ('partner link times', 'added round_partners.linked_at');
  END IF;
END $linked$;

-- Signed-in golfers may read round_partners where they can see the round
-- (social_growth.sql), but never linked_at: it would tell them when a
-- partner's round, which may be private or hidden by now, was linked (and
-- so about when it was posted). Only the card reads it, as the owner. So
-- the app's read right is on the columns it had before, not the whole table
-- (social_growth.sql grants the same list, so re-running it keeps this).
REVOKE SELECT ON public.round_partners FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, round_id, tagger_id, partner_id, partner_name, partner_round_id, created_at)
  ON public.round_partners TO authenticated;

CREATE OR REPLACE FUNCTION public.dogleg_comment_clock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- The app's roles: PostgREST runs every browser request as one of them
  -- (the same check as trg_dogleg_guard_profile_columns)
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
    ELSE
      NEW.created_at := OLD.created_at;
      NEW.round_id := OLD.round_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.dogleg_round_keep_created()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- When a round was posted never moves after posting (an edit from the
  -- app can still change its date played, scores, photo and caption)
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.dogleg_partner_linked_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- When this row linked its round to the partner's: the server's time
  -- whenever it starts pointing at a round (a new one included), kept when
  -- it is saved again pointing at the same round, none once it is unlinked
  -- (whatever time it was sent with)
  IF NEW.partner_round_id IS NULL THEN
    NEW.linked_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.linked_at := now();
  ELSIF NEW.partner_round_id IS DISTINCT FROM OLD.partner_round_id THEN
    NEW.linked_at := now();
  ELSE
    NEW.linked_at := OLD.linked_at;
  END IF;
  RETURN NEW;
END;
$$;

-- A trigger function is not an API endpoint (PostgREST can't call it)
REVOKE ALL ON FUNCTION public.dogleg_comment_clock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dogleg_round_keep_created() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dogleg_partner_linked_at() FROM PUBLIC, anon, authenticated;

DO $clock$
DECLARE
  tg record;
  v_old_timeout text := current_setting('lock_timeout');
  v_added text[] := ARRAY[]::text[];
  v_skipped text[] := ARRAY[]::text[];
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  FOR tg IN
    SELECT * FROM (VALUES
      ('trg_dogleg_comment_clock', 'public.comments',
       'CREATE TRIGGER trg_dogleg_comment_clock BEFORE INSERT OR UPDATE OF created_at, round_id ON public.comments '
       'FOR EACH ROW EXECUTE FUNCTION public.dogleg_comment_clock()'),
      ('trg_dogleg_round_keep_created', 'public.rounds',
       'CREATE TRIGGER trg_dogleg_round_keep_created BEFORE UPDATE OF created_at ON public.rounds '
       'FOR EACH ROW EXECUTE FUNCTION public.dogleg_round_keep_created()'),
      ('trg_dogleg_partner_linked_at', 'public.round_partners',
       'CREATE TRIGGER trg_dogleg_partner_linked_at BEFORE INSERT OR UPDATE OF partner_round_id ON public.round_partners '
       'FOR EACH ROW EXECUTE FUNCTION public.dogleg_partner_linked_at()')
    ) v(name, tbl, ddl)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = tg.tbl::regclass AND tgname = tg.name);
    BEGIN
      EXECUTE tg.ddl;
      v_added := v_added || tg.name;
    EXCEPTION WHEN lock_not_available THEN
      v_skipped := v_skipped || tg.name;
    END;
  END LOOP;
  PERFORM set_config('lock_timeout', v_old_timeout, true);

  INSERT INTO dogleg_card_report (item, result)
  VALUES ('server clock', CASE
    WHEN cardinality(v_skipped) > 0
      THEN 'skipped (table busy, run the file again later): ' || array_to_string(v_skipped, ', ')
           || CASE WHEN cardinality(v_added) > 0 THEN '; added: ' || array_to_string(v_added, ', ') ELSE '' END
    WHEN cardinality(v_added) > 0 THEN 'added: ' || array_to_string(v_added, ', ')
    ELSE 'ok (already there)' END);
END $clock$;


-- ============================================================================
-- PART 9 — Indexes the card reads use
--   Last, so the tables are locked for as short a time as possible: adding
--   an index briefly holds up new rounds, comments or follows on that table
--   (only on the first run: a re-run finds them and skips them). If a table
--   is busy for more than 3 seconds, that index is skipped and the report
--   says so; the cards still work, just slower, and a re-run adds it.
--   (referrals and round_partners already have the indexes they need,
--   from social_growth.sql.)
-- ============================================================================

DO $indexes$
DECLARE
  ix record;
  v_old_timeout text := current_setting('lock_timeout');
  v_added text[] := ARRAY[]::text[];
  v_skipped text[] := ARRAY[]::text[];
BEGIN
  PERFORM set_config('lock_timeout', '3s', true);
  FOR ix IN
    SELECT * FROM (VALUES
      ('comments_user_created_idx', 'CREATE INDEX IF NOT EXISTS comments_user_created_idx ON public.comments (user_id, created_at DESC)'),
      ('comments_round_created_idx', 'CREATE INDEX IF NOT EXISTS comments_round_created_idx ON public.comments (round_id, created_at)'),
      ('rounds_user_created_idx', 'CREATE INDEX IF NOT EXISTS rounds_user_created_idx ON public.rounds (user_id, created_at DESC)'),
      ('rounds_created_idx', 'CREATE INDEX IF NOT EXISTS rounds_created_idx ON public.rounds (created_at DESC)'),
      ('follows_following_follower_idx', 'CREATE INDEX IF NOT EXISTS follows_following_follower_idx ON public.follows (following_id, follower_id)')
    ) v(name, ddl)
  LOOP
    CONTINUE WHEN to_regclass('public.' || ix.name) IS NOT NULL;
    BEGIN
      EXECUTE ix.ddl;
      v_added := v_added || ix.name;
    EXCEPTION WHEN lock_not_available THEN
      v_skipped := v_skipped || ix.name;
    END;
  END LOOP;
  PERFORM set_config('lock_timeout', v_old_timeout, true);

  INSERT INTO dogleg_card_report (item, result)
  VALUES ('indexes', CASE
    WHEN cardinality(v_skipped) > 0
      THEN 'skipped (table busy, run the file again later): ' || array_to_string(v_skipped, ', ')
           || CASE WHEN cardinality(v_added) > 0 THEN '; added: ' || array_to_string(v_added, ', ') ELSE '' END
    WHEN cardinality(v_added) > 0 THEN 'added: ' || array_to_string(v_added, ', ')
    ELSE 'ok (already there)' END);
END $indexes$;


INSERT INTO dogleg_card_report (item, result)
SELECT 'launch_week', coalesce(value ->> 'launch_week', 'missing') FROM public.app_settings WHERE key = 'weekly_card';
INSERT INTO dogleg_card_report (item, result)
SELECT 'backfill_from', coalesce(value ->> 'backfill_from', 'missing') FROM public.app_settings WHERE key = 'weekly_card';
INSERT INTO dogleg_card_report (item, result)
SELECT 'enabled', CASE WHEN public.dogleg_card_enabled() THEN 'on' ELSE 'off (the kill switch is set)' END;
INSERT INTO dogleg_card_report (item, result) VALUES ('done', 'weekly_card.sql applied');

COMMIT;

SELECT item, result FROM dogleg_card_report ORDER BY n;
