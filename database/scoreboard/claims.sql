-- ============================================================================
-- Dogleg "Claim your round" scoreboard (read-only, counts only)
-- ============================================================================
-- WHAT IT IS
--   The weekly numbers for "Claim your round" (docs/growth_plan.md section
--   4): the north star (active groups), each step of the claim funnel (tag,
--   open, claim, post, come back, first-round answer), K_claim, ad
--   activation, unconfirmed accounts, the source mix, and the guardrails
--   (claims undone, "Remove my name", muted notifications).
--
-- IT CHANGES NOTHING
--   One SELECT. It only reads. It shows counts and shares only: never a
--   golfer's name, username, email, id, a typed partner name, a claim link
--   or a score.
--
-- HOW TO RUN IT
--   Supabase dashboard -> SQL Editor -> New query -> paste this whole file
--   -> Run. One table comes back: section, metric, value, target. The last
--   row is "End of report"; if you can't see it, scroll down or raise the
--   row limit.
--
-- READING IT
--   * "Eligible round" = a public round that isn't hidden, posted within 7
--     days of the day it was played (the same rule the claim links use).
--   * "Since launch" = rounds posted on or after the day the first claim
--     link was made. "Last 7 days" = rounds posted in the last 7 days.
--   * "Named row" = a friend typed by name on an eligible round: still
--     waiting, already claimed, or taken off with "Remove my name".
--   * "Opened" = a person (not the round's golfer, never a link preview)
--     opened that name's own link or the round's group link.
--   * A claim stays counted while the claimer is still on the round.
--   * "Claim sign-up" = a new account (30 days old or less) that joined by
--     claiming its name (referrals with channel "claim"). Only the claim
--     itself writes that channel; a link can't. Someone who signs up from
--     the claim page's "See the round" link without claiming is an
--     ordinary friend sign-up (channel "partner"), not a claim.
--   * Shares and page views are not stored in the database: they are in
--     Google Analytics (events claim_link_share, claim_page_view).
--   * Small numbers: at 10-15 rounds a week, judge on counts of 30-40
--     events, not on the percentages.
--   * "Confirmed" = Supabase recorded the email (or phone) as confirmed.
--   * Needs claim_links.sql (and the files before it). If it is missing,
--     the error names the table or column it couldn't find.
-- ============================================================================

WITH RECURSIVE
settings AS (
  SELECT (SELECT value FROM public.app_settings WHERE key = 'claims') AS v
),
rnd AS (
  SELECT r.id, r.user_id,
         r.created_at::timestamptz  AS posted_at,
         r.played_at::date          AS played_on,
         coalesce(r.is_private, false) AS is_private
  FROM public.rounds r
  WHERE NOT coalesce(r.is_deleted, false)
),
-- the day the first claim link was made
launch AS (
  SELECT date_trunc('day', min(created_at)) AS t FROM public.round_claim_links
),
-- the two windows every funnel row is shown for
win AS (
  SELECT 1 AS w, 'since launch' AS label, (SELECT t FROM launch) AS since
  UNION ALL
  SELECT 2, 'last 7 days', now() - interval '7 days'
),
elig AS (
  SELECT rd.*
  FROM rnd rd
  WHERE NOT rd.is_private
    AND rd.played_on IS NOT NULL
    AND rd.played_on >= (rd.posted_at AT TIME ZONE 'UTC')::date - 7
),
-- every named row on an eligible round: waiting, claimed, or removed
named AS (
  SELECT e.id AS round_id, e.posted_at,
         (rp.first_opened_at IS NOT NULL OR l.first_opened_at IS NOT NULL OR rp.claimed_at IS NOT NULL) AS opened,
         rp.claimed_at IS NOT NULL AS claimed,
         rp.claimed_at IS NOT NULL AND rp.partner_round_id IS NOT NULL AS posted,
         false AS removed
  FROM public.round_partners rp
  JOIN elig e ON e.id = rp.round_id
  LEFT JOIN public.round_claim_links l ON l.round_id = rp.round_id
  WHERE rp.partner_name IS NOT NULL OR rp.claimed_at IS NOT NULL
  UNION ALL
  SELECT e.id, e.posted_at, true, false, false, true
  FROM public.round_name_removals x
  JOIN elig e ON e.id = x.round_id
),
-- each claim that is still on its round, with the claimer's round from it
claim AS (
  SELECT rp.partner_id AS claimer, rp.claimed_at, mine.posted_at AS my_posted_at
  FROM public.round_partners rp
  LEFT JOIN rnd mine ON mine.id = rp.partner_round_id
  WHERE rp.claimed_at IS NOT NULL AND rp.partner_id IS NOT NULL
),
claim_back AS (
  SELECT c.*,
         EXISTS (SELECT 1 FROM rnd x WHERE x.user_id = c.claimer
                   AND x.posted_at >= c.my_posted_at + interval '24 hours'
                   AND x.posted_at <  c.my_posted_at + interval '14 days') AS back14
  FROM claim c WHERE c.my_posted_at IS NOT NULL
),
-- claimers whose first round on Dogleg came after their claim (new golfers)
first_round AS (
  SELECT DISTINCT ON (rd.user_id) rd.user_id, rd.id, rd.posted_at
  FROM rnd rd
  WHERE rd.user_id IN (SELECT claimer FROM claim)
  ORDER BY rd.user_id, rd.posted_at, rd.id
),
claimer_first AS (
  SELECT f.*,
         EXISTS (SELECT 1 FROM public.reactions x
                 WHERE x.round_id = f.id AND x.user_id <> f.user_id
                   AND x.created_at::timestamptz < f.posted_at + interval '24 hours')
         OR EXISTS (SELECT 1 FROM public.comments c
                    WHERE c.round_id = f.id AND c.user_id <> f.user_id AND NOT coalesce(c.is_deleted, false)
                      AND c.created_at::timestamptz < f.posted_at + interval '24 hours') AS answered
  FROM first_round f
  WHERE f.posted_at >= (SELECT min(c.claimed_at) FROM claim c WHERE c.claimer = f.user_id)
),
acct AS (
  SELECT u.id, u.created_at::timestamptz AS joined,
         coalesce(u.email_confirmed_at, u.phone_confirmed_at) IS NOT NULL AS confirmed,
         sa.source,
         rf.channel AS ref_channel,
         rf.invitee_id IS NOT NULL AS referred,
         (SELECT min(rd.posted_at) FROM rnd rd WHERE rd.user_id = u.id) AS first_post
  FROM auth.users u
  LEFT JOIN public.signup_attribution sa ON sa.user_id = u.id
  LEFT JOIN public.referrals rf ON rf.invitee_id = u.id
),
-- North star: golfers who posted in the last 14 days, linked to each other
-- by tags (a claim is a tag too); groups of 3 or more
active AS (
  SELECT DISTINCT user_id FROM rnd WHERE posted_at >= now() - interval '14 days'
),
edge AS (
  SELECT DISTINCT least(rd.user_id::text, rp.partner_id::text) AS a,
                  greatest(rd.user_id::text, rp.partner_id::text) AS b
  FROM public.round_partners rp
  JOIN rnd rd ON rd.id = rp.round_id
  WHERE rp.partner_id IS NOT NULL AND rp.partner_id <> rd.user_id
    AND rd.user_id IN (SELECT user_id FROM active)
    AND rp.partner_id IN (SELECT user_id FROM active)
),
link AS (
  SELECT a AS x, b AS y FROM edge
  UNION
  SELECT b, a FROM edge
),
reach (x, y) AS (
  SELECT DISTINCT x, x FROM link
  UNION
  SELECT r.x, l.y FROM reach r JOIN link l ON l.x = r.y
),
grp AS (
  SELECT label, count(*) AS size
  FROM (SELECT x, min(y) AS label FROM reach GROUP BY x) z
  GROUP BY label
),
-- Muted notifications: of the golfers who got a kind in the last 60 days,
-- how many have since switched it (or everything) off
recv AS (
  SELECT DISTINCT n.type, n.user_id FROM public.notifications n
  WHERE n.created_at::timestamptz >= now() - interval '60 days'
),
out AS (
  -- 0. Switches ---------------------------------------------------------------
  SELECT 0 AS o, 0 AS s, 'Switches' AS section, 'Claims (kill switch)' AS metric,
         CASE WHEN lower(btrim(coalesce(v ->> 'enabled', 'true'))) IN ('false', 'f', '0', 'no', 'off')
              THEN 'OFF' ELSE 'on' END AS value, '' AS target
  FROM settings
  UNION ALL
  SELECT 0, 1, 'Switches', 'Founder choices',
         'mutual follow: ' || coalesce(v ->> 'mutual_follow', 'true')
           || '; count on Weekly Card hole 6: ' || coalesce(v ->> 'count_on_weekly_card', 'false')
           || '; name shown: ' || coalesce(v ->> 'poster_name', 'username'), ''
  FROM settings
  UNION ALL
  SELECT 0, 2, 'Switches', 'Claim links live since (first link made)',
         coalesce(to_char(t, 'YYYY-MM-DD'), 'no claim links yet'), ''
  FROM launch

  -- 1. North star -------------------------------------------------------------
  UNION ALL
  SELECT 10, 0, 'North star', 'Active groups (3+ golfers linked by tags, all posted in the last 14 days)',
         count(*) FILTER (WHERE size >= 3) || ' groups, ' || coalesce(sum(size) FILTER (WHERE size >= 3), 0) || ' golfers',
         '2 by Dec 31, 6 by Jan 31, 12 by Feb 28'
  FROM grp
  UNION ALL
  SELECT 10, 1, 'North star', 'Pairs (2 linked golfers, both posted in the last 14 days)',
         count(*) FILTER (WHERE size = 2)::text, ''
  FROM grp

  -- 2. The claim funnel ---------------------------------------------------------
  UNION ALL
  SELECT 15 + 5 * w.w, 0, 'Funnel (' || w.label || ')', 'Tag rate: eligible rounds with a typed name',
         CASE WHEN w.since IS NULL THEN 'no claim links yet' ELSE
           count(DISTINCT e.id) FILTER (WHERE EXISTS (SELECT 1 FROM named n WHERE n.round_id = e.id)) || ' of '
           || count(DISTINCT e.id)
           || coalesce(' (' || round(100.0 * count(DISTINCT e.id) FILTER (WHERE EXISTS (SELECT 1 FROM named n WHERE n.round_id = e.id))
                                     / nullif(count(DISTINCT e.id), 0)) || '%)', '') END,
         '35%+ by Jan 1; under 15% after 3 weeks and 40 rounds: move tagging into score entry'
  FROM win w LEFT JOIN elig e ON w.since IS NOT NULL AND e.posted_at >= w.since
  GROUP BY w.w, w.label, w.since
  UNION ALL
  SELECT 15 + 5 * w.w, 1, 'Funnel (' || w.label || ')', 'Open rate: named rows whose link a person opened',
         count(n.round_id) FILTER (WHERE n.opened) || ' of ' || count(n.round_id)
           || coalesce(' (' || round(100.0 * count(n.round_id) FILTER (WHERE n.opened) / nullif(count(n.round_id), 0)) || '%)', ''),
         '50%+; under 25% after 30 names: make per-name links the default'
  FROM win w LEFT JOIN named n ON w.since IS NOT NULL AND n.posted_at >= w.since
  GROUP BY w.w, w.label
  UNION ALL
  SELECT 15 + 5 * w.w, 2, 'Funnel (' || w.label || ')', 'Claim rate: claimed of opened',
         count(n.round_id) FILTER (WHERE n.claimed) || ' of ' || count(n.round_id) FILTER (WHERE n.opened)
           || coalesce(' (' || round(100.0 * count(n.round_id) FILTER (WHERE n.claimed)
                                     / nullif(count(n.round_id) FILTER (WHERE n.opened), 0)) || '%)', ''),
         '15%+; under 8% after 40 opens: fix the claim page first'
  FROM win w LEFT JOIN named n ON w.since IS NOT NULL AND n.posted_at >= w.since
  GROUP BY w.w, w.label
  UNION ALL
  SELECT 15 + 5 * w.w, 3, 'Funnel (' || w.label || ')', 'Claim to post: claims whose claimer posted the round',
         count(n.round_id) FILTER (WHERE n.posted) || ' of ' || count(n.round_id) FILTER (WHERE n.claimed)
           || coalesce(' (' || round(100.0 * count(n.round_id) FILTER (WHERE n.posted)
                                     / nullif(count(n.round_id) FILTER (WHERE n.claimed), 0)) || '%)', ''),
         '80%+; under 60%: fix the prefill and Save Round'
  FROM win w LEFT JOIN named n ON w.since IS NOT NULL AND n.posted_at >= w.since
  GROUP BY w.w, w.label
  UNION ALL
  SELECT 15 + 5 * w.w, 4, 'Funnel (' || w.label || ')', 'Guardrail: "Remove my name" of opened names',
         count(n.round_id) FILTER (WHERE n.removed) || ' of ' || count(n.round_id) FILTER (WHERE n.opened)
           || coalesce(' (' || round(100.0 * count(n.round_id) FILTER (WHERE n.removed)
                                     / nullif(count(n.round_id) FILTER (WHERE n.opened), 0)) || '%)', ''),
         'pause claims above 5%'
  FROM win w LEFT JOIN named n ON w.since IS NOT NULL AND n.posted_at >= w.since
  GROUP BY w.w, w.label

  -- 3. After the claim -------------------------------------------------------------
  UNION ALL
  SELECT 30, 0, 'After the claim', 'Comes back: posted again 24h+ later, within 14 days (claimed round posted 14+ days ago)',
         count(*) FILTER (WHERE back14) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE back14) / nullif(count(*), 0)) || '%)', ''),
         '40%+ (watch)'
  FROM claim_back WHERE my_posted_at <= now() - interval '14 days'
  UNION ALL
  SELECT 30, 1, 'After the claim', 'Comes back so far (any claimed round posted)',
         count(*) FILTER (WHERE back14) || ' of ' || count(*), ''
  FROM claim_back
  UNION ALL
  SELECT 31, 0, 'After the claim', 'First-round answer: new claimers'' first round got a reaction or comment from another golfer within 24h',
         count(*) FILTER (WHERE answered) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE answered) / nullif(count(*), 0)) || '%)', ''),
         '70%+ (watch)'
  FROM claimer_first WHERE posted_at <= now() - interval '24 hours'

  -- 4. Growth ---------------------------------------------------------------------
  UNION ALL
  SELECT 40, 0, 'Growth', 'K_claim: claim sign-ups in the last 30 days per golfer who posted in the last 30 days',
         (SELECT count(*) FROM public.referrals WHERE channel = 'claim' AND created_at >= now() - interval '30 days') || ' / '
           || (SELECT count(DISTINCT user_id) FROM rnd WHERE posted_at >= now() - interval '30 days') || ' = '
           || coalesce(round((SELECT count(*) FROM public.referrals WHERE channel = 'claim' AND created_at >= now() - interval '30 days')::numeric
                             / nullif((SELECT count(DISTINCT user_id) FROM rnd WHERE posted_at >= now() - interval '30 days'), 0), 2)::text, '-'),
         '0.15 by Jan 31, 0.25 by Feb 28; under 0.1 after 6 weeks and 60 tagged rounds: stop building loops'
  UNION ALL
  SELECT 41, 0, 'Growth', 'Source mix: sign-ups in the last 30 days from a claim / from any friend link (claim or invite)',
         count(*) FILTER (WHERE ref_channel = 'claim') || ' / ' || count(*) FILTER (WHERE referred) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE referred) / nullif(count(*), 0)) || '% from a friend)', ''),
         '25%+ by Feb 28; below: stop adding loops'
  FROM acct WHERE joined >= now() - interval '30 days'
  UNION ALL
  SELECT 42, 0, 'Growth', 'Ad activation: ad sign-ups (last 60 days, 7+ days old) who posted within 7 days',
         count(*) FILTER (WHERE first_post < joined + interval '7 days') || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE first_post < joined + interval '7 days') / nullif(count(*), 0)) || '%)', ''),
         '50% (was 38%); under 45% after 20 ad sign-ups: don''t raise the budget'
  FROM acct WHERE source = 'ad' AND joined >= now() - interval '60 days' AND joined <= now() - interval '7 days'
  UNION ALL
  SELECT 43, 0, 'Growth', 'Unconfirmed: accounts made 1-30 days ago that never confirmed',
         count(*) FILTER (WHERE NOT confirmed) || ' of ' || count(*)
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE NOT confirmed) / nullif(count(*), 0)) || '%)', ''),
         'under 5% (was 12%)'
  FROM acct WHERE joined >= now() - interval '30 days' AND joined <= now() - interval '1 day'

  -- 5. Guardrails ------------------------------------------------------------------
  UNION ALL
  SELECT 50, 0, 'Guardrails', 'Claims undone (new accounts): claim sign-ups no longer on any of that golfer''s rounds',
         count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.round_partners rp JOIN rnd rd ON rd.id = rp.round_id
                                            WHERE rd.user_id = rf.inviter_id AND rp.partner_id = rf.invitee_id))
           || ' of ' || count(*),
         'pause claims above 3%'
  FROM public.referrals rf WHERE rf.channel = 'claim'
  UNION ALL
  SELECT 50, 1, 'Guardrails', 'Golfers who took themselves off a round that has claim links',
         count(*)::text, '(a golfer untagged by the round''s golfer isn''t recorded)'
  FROM public.round_partner_removals x
  WHERE EXISTS (SELECT 1 FROM public.round_claim_links l WHERE l.round_id = x.round_id)
  UNION ALL
  SELECT 51, row_number() OVER (ORDER BY count(*) DESC, t.type), 'Guardrails', 'Muted: ' || left(t.type, 30),
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.notification_prefs np
                                        WHERE np.user_id = t.user_id AND np.off AND np.type IN (t.type, 'all')))
           || ' of the ' || count(*) || ' golfers who got one in the last 60 days have it off'
           || coalesce(' (' || round(100.0 * count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.notification_prefs np
                                        WHERE np.user_id = t.user_id AND np.off AND np.type IN (t.type, 'all')))
                                     / nullif(count(*), 0)) || '%)', ''),
         'pause that notification above 10%'
  FROM recv t
  GROUP BY t.type
  UNION ALL
  SELECT 52, 0, 'Guardrails', 'Golfers with Mute all on / with any kind switched off',
         count(DISTINCT user_id) FILTER (WHERE off AND type = 'all') || ' / ' || count(DISTINCT user_id) FILTER (WHERE off), ''
  FROM public.notification_prefs

  -- 6. Totals (all time) --------------------------------------------------------------
  UNION ALL
  SELECT 60, 0, 'Totals (all time)', 'Group links / name links made',
         (SELECT count(*) FROM public.round_claim_links) || ' / '
           || (SELECT count(*) FROM public.round_partners WHERE claim_token IS NOT NULL), ''
  UNION ALL
  SELECT 60, 1, 'Totals (all time)', 'Claims (still on the round) / in the last 7 days / claimers',
         count(*) || ' / ' || count(*) FILTER (WHERE claimed_at >= now() - interval '7 days') || ' / ' || count(DISTINCT claimer), ''
  FROM claim
  UNION ALL
  SELECT 60, 2, 'Totals (all time)', 'Claim sign-ups (referrals, channel claim) / in the last 7 days',
         count(*) || ' / ' || count(*) FILTER (WHERE created_at >= now() - interval '7 days'), ''
  FROM public.referrals WHERE channel = 'claim'
  UNION ALL
  SELECT 60, 3, 'Totals (all time)', 'Names taken off with "Remove my name" / in the last 7 days',
         count(*) || ' / ' || count(*) FILTER (WHERE removed_at >= now() - interval '7 days'), ''
  FROM public.round_name_removals
  UNION ALL
  SELECT 60, 4, 'Totals (all time)', 'Links shared, claim pages viewed',
         'not stored in the database (Google Analytics events claim_link_share, claim_page_view)', ''

  UNION ALL
  SELECT 999, 0, 'End', 'End of report', 'if you can see this row, nothing was cut off', ''
)
SELECT section, metric, value, target FROM out ORDER BY o, s, metric;
