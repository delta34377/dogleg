-- ============================================================================
-- Dogleg growth snapshot (read-only, counts only)
-- ============================================================================
-- WHAT IT IS
--   The numbers behind a friends-invite-friends growth plan: sign-ups by week
--   and source, invites used, first-round activation by source, coming back,
--   partner tags (Dogleg golfers vs plain names), follows, reactions and
--   comments, the Weekly Card, notifications, where golfers play (state, club
--   clusters) and when rounds are played and posted.
--
-- IT CHANGES NOTHING
--   One SELECT. It only reads. It shows counts and shares only: never a
--   golfer's name, username, email, id, comment or partner name. Club names
--   come from the course list, and only for clubs with 2+ Dogleg golfers.
--
-- HOW TO RUN IT
--   Supabase dashboard -> SQL Editor -> New query -> paste this whole file
--   -> Run. One table comes back: section, metric, value. The last row is
--   "End of report"; if you can't see it, scroll down or raise the row limit.
--
-- READING IT
--   * Weeks start on Monday, US Eastern time.
--   * "Round" = a round that isn't hidden (is_deleted). "Posted" = when it
--     was entered, "played" = the date on the round.
--   * Reactions and comments count only those from OTHER golfers.
--   * "Came back" = posted another round at least 24 hours after the first
--     one (so entering several old rounds at once doesn't count).
--   * Needs social_growth.sql, weekly_card.sql and growth_tracking.sql
--     (all live since 2026-11-30). If one is missing, the error names the
--     table it couldn't find.
-- ============================================================================

WITH
rnd0 AS (
  SELECT r.id, r.user_id,
         r.created_at::timestamptz                         AS posted_at,
         r.played_at::date                                 AS played_on,
         coalesce(r.is_private, false)                     AS is_private,
         co.club_id::text                                  AS club_id,
         coalesce(nullif(btrim(cl.state), ''), nullif(btrim(r.state), '')) AS state,
         CASE WHEN jsonb_typeof(to_jsonb(r.scores_by_hole)) = 'array'
              THEN jsonb_array_length(to_jsonb(r.scores_by_hole)) > 0
              ELSE false END                               AS hole_by_hole,
         nullif(btrim(r.photo_url), '') IS NOT NULL         AS has_photo
  FROM public.rounds r
  LEFT JOIN public.courses co ON co.course_id::text = r.course_id::text
  LEFT JOIN public.clubs   cl ON cl.club_id::text   = co.club_id::text
  WHERE NOT coalesce(r.is_deleted, false)
),
-- each round's local time zone: the golfer's Weekly Card zone if known,
-- else a best guess from the state, else US Eastern
rnd AS (
  SELECT x.*,
         coalesce(
           (SELECT z.name FROM pg_timezone_names z WHERE z.name = ws.tz LIMIT 1),
           CASE
             WHEN upper(x.state) IN ('CA','CALIFORNIA','NV','NEVADA','WA','WASHINGTON','OR','OREGON') THEN 'America/Los_Angeles'
             WHEN upper(x.state) IN ('AZ','ARIZONA') THEN 'America/Phoenix'
             WHEN upper(x.state) IN ('CO','COLORADO','UT','UTAH','NM','NEW MEXICO','ID','IDAHO','MT','MONTANA','WY','WYOMING') THEN 'America/Denver'
             WHEN upper(x.state) IN ('TX','TEXAS','AL','ALABAMA','IL','ILLINOIS','LA','LOUISIANA','MN','MINNESOTA','MO','MISSOURI',
                                     'OK','OKLAHOMA','KS','KANSAS','NE','NEBRASKA','WI','WISCONSIN','IA','IOWA','AR','ARKANSAS',
                                     'MS','MISSISSIPPI','TN','TENNESSEE') THEN 'America/Chicago'
             WHEN upper(x.state) IN ('HI','HAWAII') THEN 'Pacific/Honolulu'
             ELSE 'America/New_York'
           END) AS tz
  FROM rnd0 x
  LEFT JOIN public.weekly_card_state ws ON ws.user_id = x.user_id
),
golfer AS (
  SELECT user_id, min(posted_at) AS first_post, count(*) AS n_rounds,
         count(*) FILTER (WHERE posted_at >= now() - interval '30 days') AS n30,
         count(*) FILTER (WHERE posted_at >= now() - interval '7 days')  AS n7
  FROM rnd GROUP BY user_id
),
acct AS (
  SELECT u.id, u.created_at::timestamptz AS joined,
         date_trunc('week', u.created_at::timestamptz AT TIME ZONE 'America/New_York')::date AS week_start,
         sa.user_id IS NOT NULL AS has_attr,
         coalesce(sa.source, CASE WHEN rf.invitee_id IS NOT NULL THEN 'invite' END,
                  CASE WHEN u.created_at::timestamptz < timestamp '2026-11-30' AT TIME ZONE 'America/New_York'
                       THEN 'before tracking' ELSE 'not recorded' END) AS src,
         g.first_post,
         (g.first_post IS NOT NULL AND g.first_post < u.created_at::timestamptz + interval '7 days') AS act7,
         u.created_at::timestamptz > now() - interval '7 days' AS young
  FROM auth.users u
  LEFT JOIN public.signup_attribution sa ON sa.user_id = u.id
  LEFT JOIN public.referrals rf ON rf.invitee_id = u.id
  LEFT JOIN golfer g ON g.user_id = u.id
),
ret AS (
  SELECT g.user_id, g.first_post, g.n_rounds,
         EXISTS (SELECT 1 FROM rnd x WHERE x.user_id = g.user_id
                   AND x.posted_at >= g.first_post + interval '24 hours'
                   AND x.posted_at <  g.first_post + interval '14 days') AS back14,
         EXISTS (SELECT 1 FROM rnd x WHERE x.user_id = g.user_id
                   AND x.posted_at >= g.first_post + interval '24 hours'
                   AND x.posted_at <  g.first_post + interval '30 days') AS back30,
         EXISTS (SELECT 1 FROM rnd x WHERE x.user_id = g.user_id
                   AND x.posted_at >= g.first_post + interval '24 hours') AS back_ever
  FROM golfer g
),
eng AS (
  SELECT rd.id, rd.user_id, rd.posted_at, rd.is_private,
         row_number() OVER (PARTITION BY rd.user_id ORDER BY rd.posted_at, rd.id) AS nth,
         (SELECT count(*) FROM public.reactions x
           WHERE x.round_id = rd.id AND x.user_id <> rd.user_id) AS reacts,
         (SELECT count(*) FROM public.comments c
           WHERE c.round_id = rd.id AND c.user_id <> rd.user_id AND NOT coalesce(c.is_deleted, false)) AS comments,
         (SELECT min(x.created_at::timestamptz) FROM public.reactions x
           WHERE x.round_id = rd.id AND x.user_id <> rd.user_id) AS first_react_at
  FROM rnd rd
),
tags AS (
  SELECT rp.round_id, rp.tagger_id, rp.partner_id, rp.partner_round_id,
         lower(btrim(rp.partner_name)) AS pname, rd.played_on, rd.club_id
  FROM public.round_partners rp
  JOIN rnd rd ON rd.id = rp.round_id
),
-- when tagging started: the first tag, or the first tagged round's post time
tag_start AS (
  SELECT least((SELECT min(created_at)::timestamptz FROM public.round_partners),
               (SELECT min(rd.posted_at) FROM rnd rd WHERE EXISTS (SELECT 1 FROM tags g WHERE g.round_id = rd.id))) AS t
),
fol AS (
  SELECT p.id,
         (SELECT count(*) FROM public.follows f WHERE f.follower_id  = p.id) AS following,
         (SELECT count(*) FROM public.follows f WHERE f.following_id = p.id) AS followers,
         (SELECT count(*) FROM public.follows f JOIN public.profiles q ON q.id = f.following_id
           WHERE f.follower_id = p.id AND NOT coalesce(q.is_admin, false)) AS following_non_admin,
         EXISTS (SELECT 1 FROM rnd WHERE rnd.user_id = p.id) AS posted
  FROM public.profiles p
),
club_play AS (
  SELECT user_id, club_id, count(*) AS n, max(posted_at) AS last
  FROM rnd WHERE club_id IS NOT NULL GROUP BY user_id, club_id
),
home AS (
  SELECT DISTINCT ON (user_id) user_id, club_id FROM club_play ORDER BY user_id, n DESC, last DESC
),
home_size AS (SELECT club_id, count(*) AS golfers FROM home GROUP BY club_id),
club_size AS (SELECT club_id, count(*) AS golfers, sum(n) AS rounds FROM club_play GROUP BY club_id),
same_club_pairs AS (
  SELECT a.user_id AS u1, b.user_id AS u2
  FROM club_play a JOIN club_play b ON a.club_id = b.club_id AND a.user_id < b.user_id
  GROUP BY 1, 2
),
same_day_pairs AS (
  SELECT DISTINCT a.id AS r1, b.id AS r2, a.user_id AS u1, b.user_id AS u2
  FROM rnd a JOIN rnd b ON a.club_id = b.club_id AND a.played_on = b.played_on AND a.user_id < b.user_id
  WHERE a.club_id IS NOT NULL
),
weeks AS (
  SELECT d::date AS week_start
  FROM generate_series(date_trunc('week', timestamp '2026-09-01'),
                       date_trunc('week', now() AT TIME ZONE 'America/New_York'),
                       interval '1 week') d
),
out AS (
  -- 1. Accounts by week ------------------------------------------------------
  SELECT 10 AS o, extract(epoch FROM w.week_start)::bigint AS s, 'Sign-ups by week (US Eastern)' AS section,
         'Week of ' || to_char(w.week_start, 'YYYY-MM-DD') AS metric,
         count(a.id) || ' sign-ups, ' || count(*) FILTER (WHERE a.act7) || ' posted a round within 7 days'
           || coalesce(' [' || (SELECT string_agg(z.src || ' ' || z.n, ', ' ORDER BY z.n DESC, z.src)
                                FROM (SELECT a2.src, count(*) AS n FROM acct a2
                                      WHERE a2.week_start = w.week_start GROUP BY a2.src) z) || ']', '') AS value
  FROM weeks w LEFT JOIN acct a ON a.week_start = w.week_start
  GROUP BY w.week_start
  UNION ALL
  SELECT 11, 0, 'Sign-ups by week (US Eastern)', 'Accounts before 2026-09-01', count(*)::text
  FROM acct WHERE joined < timestamp '2026-09-01' AT TIME ZONE 'America/New_York'
  UNION ALL
  SELECT 11, 1, 'Sign-ups by week (US Eastern)', 'Accounts in total', count(*)::text FROM acct

  -- 2. Source and activation -------------------------------------------------
  UNION ALL
  SELECT 20, row_number() OVER (ORDER BY count(*) DESC), 'Source and first-round activation',
         'Source: ' || src,
         count(*) || ' accounts; ' || count(*) FILTER (WHERE act7) || ' posted within 7 days ('
           || round(100.0 * count(*) FILTER (WHERE act7) / count(*)) || '%); '
           || count(*) FILTER (WHERE first_post IS NOT NULL) || ' ever posted; '
           || count(*) FILTER (WHERE young) || ' are under 7 days old'
  FROM acct GROUP BY src
  UNION ALL
  SELECT 21, 0, 'Source and first-round activation', 'Accounts since 2026-11-30 with no source row',
         count(*)::text
  FROM acct WHERE joined >= timestamp '2026-11-30' AT TIME ZONE 'America/New_York' AND NOT has_attr
  UNION ALL
  SELECT 22, 0, 'Source and first-round activation', 'Sign-up rows: ad click / came via a shared round / EEA-UK-CH limited',
         count(*) FILTER (WHERE ad_click) || ' / ' || count(*) FILTER (WHERE via_round_code IS NOT NULL)
           || ' / ' || count(*) FILTER (WHERE eu_limited)
  FROM public.signup_attribution
  UNION ALL
  SELECT 23, row_number() OVER (ORDER BY count(*) DESC), 'Source and first-round activation',
         'utm_source: ' || coalesce(left(utm_source, 30), '(none)'), count(*)::text
  FROM public.signup_attribution GROUP BY utm_source
  UNION ALL
  SELECT 24, row_number() OVER (ORDER BY count(*) DESC), 'Source and first-round activation',
         'Landing page: ' || coalesce(substring(landing_path FROM '^/[A-Za-z]*'), '(none)'), count(*)::text
  FROM public.signup_attribution GROUP BY substring(landing_path FROM '^/[A-Za-z]*')

  -- 3. Invites -----------------------------------------------------------------
  UNION ALL
  SELECT 30, 0, 'Invites (joined from a link)', 'Golfers who joined from an invite (referrals)', count(*)::text
  FROM public.referrals
  UNION ALL
  SELECT 30, 1, 'Invites (joined from a link)', 'Distinct inviters / inviters with 2+ joins',
         count(DISTINCT inviter_id) || ' / '
           || (SELECT count(*) FROM (SELECT inviter_id FROM public.referrals GROUP BY 1 HAVING count(*) >= 2) z)
  FROM public.referrals
  UNION ALL
  SELECT 31, row_number() OVER (ORDER BY count(*) DESC), 'Invites (joined from a link)',
         'Invite channel: ' || coalesce(channel, '(none)'), count(*)::text
  FROM public.referrals GROUP BY channel
  UNION ALL
  SELECT 32, 0, 'Invites (joined from a link)', 'Invitees who posted a round within 7 days',
         count(*) FILTER (WHERE a.act7) || ' of ' || count(*)
  FROM public.referrals rf JOIN acct a ON a.id = rf.invitee_id
  UNION ALL
  SELECT 33, 0, 'Invites (joined from a link)', 'Invite links sent (not stored in the database)',
         'only in Google Analytics (event invite_share)'

  -- 4. Coming back and volume ------------------------------------------------
  UNION ALL
  SELECT 40, 0, 'Coming back', 'Golfers who have posted (ever)', count(*)::text FROM golfer
  UNION ALL
  SELECT 40, 1, 'Coming back', 'Came back within 14 days of first round (first round 14+ days ago)',
         count(*) FILTER (WHERE back14) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE back14) / nullif(count(*), 0)) || '%)', '')
  FROM ret WHERE first_post <= now() - interval '14 days'
  UNION ALL
  SELECT 40, 2, 'Coming back', 'Came back within 30 days of first round (first round 30+ days ago)',
         count(*) FILTER (WHERE back30) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE back30) / nullif(count(*), 0)) || '%)', '')
  FROM ret WHERE first_post <= now() - interval '30 days'
  UNION ALL
  SELECT 40, 3, 'Coming back', 'Came back ever (another round 24h+ after the first)',
         count(*) FILTER (WHERE back_ever) || ' of ' || count(*)
  FROM ret
  UNION ALL
  SELECT 41, row_number() OVER (ORDER BY min(n_rounds)), 'Coming back', 'Golfers with ' || b || ' rounds', count(*)::text
  FROM (SELECT n_rounds, CASE WHEN n_rounds = 1 THEN '1' WHEN n_rounds <= 4 THEN '2-4'
                              WHEN n_rounds <= 9 THEN '5-9' WHEN n_rounds <= 24 THEN '10-24' ELSE '25+' END AS b
        FROM golfer) z GROUP BY b
  UNION ALL
  SELECT 42, 0, 'Coming back', 'Rounds per golfer: mean / median (all time)',
         round(avg(n_rounds), 1) || ' / ' || percentile_cont(0.5) WITHIN GROUP (ORDER BY n_rounds)
  FROM golfer
  UNION ALL
  SELECT 42, 1, 'Coming back', 'Last 30 days: rounds / golfers who posted / rounds per posting golfer',
         sum(n30) || ' / ' || count(*) FILTER (WHERE n30 > 0) || ' / '
           || coalesce(round(sum(n30)::numeric / nullif(count(*) FILTER (WHERE n30 > 0), 0), 1)::text, '-')
  FROM golfer
  UNION ALL
  SELECT 42, 2, 'Coming back', 'Last 7 days: rounds / golfers who posted',
         sum(n7) || ' / ' || count(*) FILTER (WHERE n7 > 0)
  FROM golfer
  UNION ALL
  SELECT 43, 0, 'Coming back', 'Accounts that opened notifications in the last 7 / 30 days',
         count(*) FILTER (WHERE last_notifications_check::timestamptz >= now() - interval '7 days') || ' / '
           || count(*) FILTER (WHERE last_notifications_check::timestamptz >= now() - interval '30 days')
  FROM public.profiles

  -- 5. Rounds: what's in them ----------------------------------------------------
  UNION ALL
  SELECT 50, 0, 'Rounds', 'Rounds (all time): total / private / hole-by-hole / with photo',
         count(*) || ' / ' || count(*) FILTER (WHERE is_private) || ' / ' || count(*) FILTER (WHERE hole_by_hole)
           || ' / ' || count(*) FILTER (WHERE has_photo)
  FROM rnd
  UNION ALL
  SELECT 51, row_number() OVER (ORDER BY min(d)), 'Rounds', 'Posted ' || lag_b || ' after playing', count(*)::text
  FROM (SELECT (posted_at AT TIME ZONE tz)::date - played_on AS d,
               CASE WHEN (posted_at AT TIME ZONE tz)::date - played_on <= 0 THEN 'same day'
                    WHEN (posted_at AT TIME ZONE tz)::date - played_on = 1 THEN '1 day'
                    WHEN (posted_at AT TIME ZONE tz)::date - played_on <= 7 THEN '2-7 days'
                    ELSE 'over 7 days (backdated)' END AS lag_b
        FROM rnd WHERE played_on IS NOT NULL) z
  GROUP BY lag_b

  -- 6. Partner tags ("Who'd you play with?") -----------------------------------
  UNION ALL
  SELECT 60, 0, 'Partner tags', 'Tagging live since (first tag)', coalesce(to_char(t AT TIME ZONE 'America/New_York', 'YYYY-MM-DD'), 'no tags yet')
  FROM tag_start
  UNION ALL
  SELECT 60, 1, 'Partner tags', 'Public rounds posted since then / with 1+ tag',
         count(*) || ' / ' || count(*) FILTER (WHERE EXISTS (SELECT 1 FROM tags g WHERE g.round_id = rnd.id))
  FROM rnd, tag_start WHERE NOT rnd.is_private AND rnd.posted_at >= date_trunc('day', tag_start.t)
  UNION ALL
  SELECT 60, 2, 'Partner tags', 'Tags in total / to Dogleg golfers / plain names (not on Dogleg)',
         count(*) || ' / ' || count(*) FILTER (WHERE partner_id IS NOT NULL) || ' / ' || count(*) FILTER (WHERE pname IS NOT NULL)
  FROM tags
  UNION ALL
  SELECT 60, 3, 'Partner tags', 'Golfer tags that got linked to the partner''s own round',
         count(*) FILTER (WHERE partner_round_id IS NOT NULL) || ' of ' || count(*) FILTER (WHERE partner_id IS NOT NULL)
  FROM tags
  UNION ALL
  SELECT 60, 4, 'Partner tags', 'Golfers who have tagged / tags per tagged round',
         count(DISTINCT tagger_id) || ' / ' || coalesce(round(count(*)::numeric / nullif(count(DISTINCT round_id), 0), 1)::text, '-')
  FROM tags
  UNION ALL
  SELECT 61, 0, 'Partner tags', 'Distinct non-Dogleg friends (tagger + name) / distinct names overall',
         count(DISTINCT (tagger_id, pname)) || ' / ' || count(DISTINCT pname)
  FROM tags WHERE pname IS NOT NULL
  UNION ALL
  SELECT 61, 1, 'Partner tags', 'Non-Dogleg friends tagged on 2+ rounds by the same golfer (regular group)',
         count(*)::text
  FROM (SELECT tagger_id, pname FROM tags WHERE pname IS NOT NULL GROUP BY 1, 2 HAVING count(DISTINCT round_id) >= 2) z
  UNION ALL
  SELECT 61, 2, 'Partner tags', 'Plain-name tags whose name exactly matches an existing username or full name',
         count(*)::text
  FROM tags g WHERE g.pname IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.profiles p
                WHERE lower(btrim(p.username)) = g.pname OR lower(btrim(p.full_name)) = g.pname)
  UNION ALL
  SELECT 62, 0, 'Partner tags', 'Pairs of golfers who played the same club on the same day (likely together)',
         count(DISTINCT (u1, u2)) || ' pairs, ' || count(*) || ' round pairs'
  FROM same_day_pairs
  UNION ALL
  SELECT 62, 1, 'Partner tags', '...of those round pairs, tagged as partners',
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.round_partners rp
                                        WHERE (rp.round_id = r1 AND rp.partner_id = u2)
                                           OR (rp.round_id = r2 AND rp.partner_id = u1))) || ' of ' || count(*)
  FROM same_day_pairs

  -- 7. Follows -------------------------------------------------------------------
  UNION ALL
  SELECT 70, 0, 'Follows', 'Follows in total / mutual pairs',
         (SELECT count(*) FROM public.follows) || ' / '
           || (SELECT count(*) FROM public.follows a JOIN public.follows b
                 ON a.follower_id = b.following_id AND a.following_id = b.follower_id
               WHERE a.follower_id < a.following_id)
  UNION ALL
  SELECT 70, 1, 'Follows', 'Following per account: mean / median',
         round(avg(following), 1) || ' / ' || percentile_cont(0.5) WITHIN GROUP (ORDER BY following)
  FROM fol
  UNION ALL
  SELECT 70, 2, 'Follows', 'Accounts following 0 / 1-4 / 5+ golfers',
         count(*) FILTER (WHERE following = 0) || ' / ' || count(*) FILTER (WHERE following BETWEEN 1 AND 4)
           || ' / ' || count(*) FILTER (WHERE following >= 5)
  FROM fol
  UNION ALL
  SELECT 70, 3, 'Follows', 'Accounts that follow nobody except admin accounts',
         count(*) FILTER (WHERE following > 0 AND following_non_admin = 0)::text
  FROM fol
  UNION ALL
  SELECT 70, 4, 'Follows', 'Share of all follows that point at an admin account',
         coalesce(round(100.0 * count(*) FILTER (WHERE coalesce(q.is_admin, false)) / nullif(count(*), 0)) || '%', '-')
  FROM public.follows f JOIN public.profiles q ON q.id = f.following_id
  UNION ALL
  SELECT 70, 5, 'Follows', 'Golfers who posted: followers mean / median',
         coalesce(round(avg(followers), 1)::text, '-') || ' / ' || coalesce((percentile_cont(0.5) WITHIN GROUP (ORDER BY followers))::text, '-')
  FROM fol WHERE posted
  UNION ALL
  SELECT 71, 0, 'Follows', 'Golfer pairs who played the same club but don''t follow each other (either way)',
         count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.follows f
                                            WHERE (f.follower_id = u1 AND f.following_id = u2)
                                               OR (f.follower_id = u2 AND f.following_id = u1)))
           || ' of ' || count(*)
  FROM same_club_pairs

  -- 8. Reactions and comments (from other golfers) ----------------------------------
  UNION ALL
  SELECT 80, 0, 'Reactions and comments', 'Public rounds: reactions per round / comments per round',
         coalesce(round(avg(reacts), 2)::text, '-') || ' / ' || coalesce(round(avg(comments), 2)::text, '-')
  FROM eng WHERE NOT is_private
  UNION ALL
  SELECT 80, 1, 'Reactions and comments', 'Public rounds with 1+ reaction / 1+ comment / neither',
         count(*) FILTER (WHERE reacts > 0) || ' / ' || count(*) FILTER (WHERE comments > 0) || ' / '
           || count(*) FILTER (WHERE reacts = 0 AND comments = 0) || ' of ' || count(*)
  FROM eng WHERE NOT is_private
  UNION ALL
  SELECT 80, 2, 'Reactions and comments', 'Same, last 30 days: rounds with 1+ reaction / 1+ comment / neither',
         count(*) FILTER (WHERE reacts > 0) || ' / ' || count(*) FILTER (WHERE comments > 0) || ' / '
           || count(*) FILTER (WHERE reacts = 0 AND comments = 0) || ' of ' || count(*)
  FROM eng WHERE NOT is_private AND posted_at >= now() - interval '30 days'
  UNION ALL
  SELECT 81, 0, 'Reactions and comments', 'FIRST rounds (public): got 0 reactions / 0 comments / nothing at all',
         count(*) FILTER (WHERE reacts = 0) || ' / ' || count(*) FILTER (WHERE comments = 0) || ' / '
           || count(*) FILTER (WHERE reacts = 0 AND comments = 0) || ' of ' || count(*)
  FROM eng WHERE nth = 1 AND NOT is_private
  UNION ALL
  SELECT 81, 1, 'Reactions and comments', 'FIRST rounds in the last 30 days: got nothing at all',
         count(*) FILTER (WHERE reacts = 0 AND comments = 0) || ' of ' || count(*)
  FROM eng WHERE nth = 1 AND NOT is_private AND posted_at >= now() - interval '30 days'
  UNION ALL
  SELECT 81, 2, 'Reactions and comments', 'FIRST rounds: median hours to the first reaction (when one came)',
         coalesce(round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_react_at - posted_at) / 3600))::numeric, 1)::text, '-')
  FROM eng WHERE nth = 1 AND first_react_at IS NOT NULL
  UNION ALL
  SELECT 81, 3, 'Reactions and comments', 'Came back (24h+) after a first round WITH vs WITHOUT any reaction/comment',
         count(*) FILTER (WHERE e.reacts + e.comments > 0 AND r.back_ever) || ' of ' || count(*) FILTER (WHERE e.reacts + e.comments > 0)
           || ' vs ' || count(*) FILTER (WHERE e.reacts + e.comments = 0 AND r.back_ever) || ' of ' || count(*) FILTER (WHERE e.reacts + e.comments = 0)
  FROM eng e JOIN ret r ON r.user_id = e.user_id WHERE e.nth = 1 AND NOT e.is_private
  UNION ALL
  SELECT 82, 0, 'Reactions and comments', 'Golfers who reacted / commented in the last 30 days',
         (SELECT count(DISTINCT user_id) FROM public.reactions WHERE created_at::timestamptz >= now() - interval '30 days') || ' / '
           || (SELECT count(DISTINCT user_id) FROM public.comments WHERE created_at::timestamptz >= now() - interval '30 days'
                 AND NOT coalesce(is_deleted, false))
  UNION ALL
  SELECT 83, row_number() OVER (ORDER BY count(*) DESC), 'Reactions and comments', 'Reaction type: ' || left(reaction_type, 20), count(*)::text
  FROM public.reactions GROUP BY reaction_type

  -- 9. Weekly Card, notifications, newsletter -----------------------------------------
  UNION ALL
  SELECT 90, 0, 'Weekly Card', 'Golfers who have opened the Weekly Card (state rows)', count(*)::text
  FROM public.weekly_card_state
  UNION ALL
  SELECT 90, 1, 'Weekly Card', 'Cards settled / golfers with a card / signed cards',
         count(*) || ' / ' || count(DISTINCT user_id) || ' / ' || count(*) FILTER (WHERE signed)
  FROM public.weekly_cards WHERE NOT voided
  UNION ALL
  SELECT 90, 2, 'Weekly Card', 'Year recap (/recap) opens', 'not stored in the database (Google Analytics event recap_view)'
  UNION ALL
  SELECT 91, row_number() OVER (ORDER BY count(*) DESC), 'Notifications (last 30 days)',
         'Type: ' || left(type, 30),
         count(*) || ' sent, ' || count(*) FILTER (WHERE is_read) || ' read, to ' || count(DISTINCT user_id) || ' golfers'
  FROM public.notifications WHERE created_at::timestamptz >= now() - interval '30 days' GROUP BY type
  UNION ALL
  SELECT 92, 0, 'Newsletter', 'Accounts opted in to the newsletter', count(*) FILTER (WHERE newsletter)::text
  FROM public.email_preferences

  -- 10. Where: states and club clusters -------------------------------------------------
  UNION ALL
  SELECT 100, row_number() OVER (ORDER BY count(*) DESC), 'Where (all time)',
         'State: ' || coalesce(left(state, 30), 'unknown'),
         count(*) || ' rounds by ' || count(DISTINCT user_id) || ' golfers; last 60 days: '
           || count(*) FILTER (WHERE posted_at >= now() - interval '60 days') || ' rounds'
  FROM rnd GROUP BY state
  UNION ALL
  SELECT 101, 0, 'Where (all time)', 'Golfers with a home club (most-played listed course) / home club shared with another golfer',
         count(*) || ' / ' || count(*) FILTER (WHERE hs.golfers >= 2)
  FROM home h JOIN home_size hs USING (club_id)
  UNION ALL
  SELECT 101, 1, 'Where (all time)', 'Clubs played by 2+ Dogleg golfers / by 3+ / by 4+',
         count(*) FILTER (WHERE golfers >= 2) || ' / ' || count(*) FILTER (WHERE golfers >= 3) || ' / ' || count(*) FILTER (WHERE golfers >= 4)
  FROM club_size
  UNION ALL
  SELECT 102, rk, 'Where (all time)', 'Club cluster #' || rk || ': ' || left(coalesce(cl.club_name, 'club'), 40)
           || ' (' || coalesce(cl.city, '?') || ', ' || coalesce(cl.state, '?') || ')',
         golfers || ' golfers, ' || rounds || ' rounds'
  FROM (SELECT club_id, golfers, rounds, row_number() OVER (ORDER BY golfers DESC, rounds DESC) AS rk
        FROM club_size WHERE golfers >= 2) cs
  LEFT JOIN public.clubs cl ON cl.club_id::text = cs.club_id
  WHERE rk <= 10
  UNION ALL
  SELECT 103, row_number() OVER (ORDER BY count(DISTINCT cp.user_id) DESC), 'Where (all time)',
         'City: ' || left(cl.city, 30) || ', ' || coalesce(cl.state, '?'),
         count(DISTINCT cp.user_id) || ' golfers'
  FROM club_play cp JOIN public.clubs cl ON cl.club_id::text = cp.club_id
  WHERE cl.city IS NOT NULL
  GROUP BY cl.city, cl.state HAVING count(DISTINCT cp.user_id) >= 2

  -- 11. When: rounds played and posted (golfer's local time) ------------------------------
  UNION ALL
  SELECT 110, min(extract(isodow FROM played_on))::int, 'When (local time)', 'Played on ' || trim(to_char(played_on, 'Day')),
         count(*) || ' rounds; ' || count(*) FILTER (WHERE EXISTS (SELECT 1 FROM tags g WHERE g.round_id = rnd.id)) || ' with partner tags'
  FROM rnd WHERE played_on IS NOT NULL GROUP BY trim(to_char(played_on, 'Day'))
  UNION ALL
  SELECT 111, min(extract(isodow FROM posted_at AT TIME ZONE tz))::int, 'When (local time)', 'Posted on ' || trim(to_char(posted_at AT TIME ZONE tz, 'Day')),
         count(*) || ' rounds'
  FROM rnd GROUP BY trim(to_char(posted_at AT TIME ZONE tz, 'Day'))
  UNION ALL
  SELECT 112, min(h), 'When (local time)', 'Posted between ' || b, count(*) || ' rounds'
  FROM (SELECT extract(hour FROM posted_at AT TIME ZONE tz)::int AS h,
               CASE WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 5  THEN '00-05 (night)'
                    WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 9  THEN '05-09 (early)'
                    WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 12 THEN '09-12 (morning)'
                    WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 15 THEN '12-15 (midday)'
                    WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 18 THEN '15-18 (afternoon)'
                    WHEN extract(hour FROM posted_at AT TIME ZONE tz) < 21 THEN '18-21 (evening)'
                    ELSE '21-24 (late)' END AS b
        FROM rnd) z
  GROUP BY b

  UNION ALL
  SELECT 999, 0, 'End', 'End of report', 'if you can see this row, nothing was cut off'
)
SELECT section, metric, value FROM out ORDER BY o, s, metric;
