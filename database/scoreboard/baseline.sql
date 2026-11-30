-- ============================================================================
-- Dogleg scoreboard: where Dogleg stands today (baseline)
-- ============================================================================
-- WHAT IT IS
--   A one-page snapshot of the app, to look at now and again later and compare:
--     * Report     when it ran, and how weeks are counted
--     * Accounts   total accounts (email confirmed or not), with a username
--                  or not, golfers who have posted a round, rounds posted
--     * Setup      which SQL files are installed (security_hardening.sql,
--                  invites, the Year Recap, the Weekly Card), whether the
--                  Weekly Card is switched on, how many "Dogleg picks" are set
--     * Active golfers           people who posted a round, reacted or
--                                commented, each of the last 8 weeks and
--                                this week so far (each person counted once)
--     * Where golfers played     the top 15 US states for rounds posted in
--                                the last 60 days
--     * New accounts by week     sign-ups each week since 1 September 2026,
--                                and how many of them posted a round within
--                                7 days of signing up
--     * Joined from an invite    each week (and by channel: where in the app
--                                the link was shared from, once
--                                growth_tracking.sql is in)
--     * How new golfers found Dogleg   each week, by source (invite, ad,
--                                direct...), once growth_tracking.sql is in
--     * End                      the last row (see "If rows seem to be missing")
--
-- IT CHANGES NOTHING
--   It is one read-only query: it only reads, and it creates, changes or
--   removes nothing. Run it as often as you like. It shows counts only:
--   never a golfer's name, username, email or id.
--
-- HOW TO RUN IT
--   1. Supabase dashboard -> SQL Editor -> New query.
--   2. Paste this WHOLE file (Ctrl+A / Cmd+A here, copy, paste) and press Run.
--   3. You get one table with three columns: section, label, value.
--      To keep a copy for comparing later, export the results as CSV from
--      the results panel, or copy them into a spreadsheet.
--
-- READING IT
--   * Weeks start on Monday, US Eastern time. The newest week says "so far".
--   * "Posted a round" means when the round was posted, not the date it was
--     played. Rounds and comments hidden by a moderator don't count; rounds
--     a golfer removed themselves are gone, so they don't count either.
--   * "missing" means that part isn't installed yet (that SQL file hasn't
--     been run), or the column it needs doesn't exist. Nothing is wrong:
--     that row simply has nothing to count.
--   * "still counting" on a sign-up week: some of those accounts are less
--     than 7 days old, so the "posted a round within 7 days" number can still
--     go up.
--
-- IF ROWS SEEM TO BE MISSING
--   The last row is "End of report". If you can't see it, scroll down in
--   the results, or raise the editor's row limit if it has one (about 65
--   rows today, up to 3 more each week).
--
-- For developers: every part that reads a table or column that may not exist
-- is a query kept as text, run by query_to_xml() only when the catalog checks
-- in "has" say it is there, so a missing table is never named in SQL that
-- runs. Test: database/tests/test_scoreboard_10_baseline.sql.
-- ============================================================================

WITH
-- 1. What exists in this database (catalog lookups only)
has AS (
  SELECT
    EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = to_regclass('auth.users') AND a.attname = 'email_confirmed_at'
              AND a.attnum > 0 AND NOT a.attisdropped)                 AS email_confirmed_at,
    EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = to_regclass('public.reactions') AND a.attname = 'created_at'
              AND a.attnum > 0 AND NOT a.attisdropped)                 AS reactions_created_at,
    to_regclass('public.app_settings') IS NOT NULL                     AS app_settings,
    -- security_hardening.sql creates this guard function (and its trigger)
    EXISTS (SELECT 1 FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname = 'dogleg_guard_profile_columns')          AS security_hardening,
    to_regclass('public.referrals') IS NOT NULL                        AS referrals,
    EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = to_regclass('public.referrals') AND a.attname = 'created_at'
              AND a.attnum > 0 AND NOT a.attisdropped)                 AS referrals_created_at,
    EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = to_regclass('public.referrals') AND a.attname = 'channel'
              AND a.attnum > 0 AND NOT a.attisdropped)                 AS referrals_channel,
    EXISTS (SELECT 1 FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname = 'accept_invite')                         AS accept_invite,
    EXISTS (SELECT 1 FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname = 'get_year_recap')                        AS get_year_recap,
    to_regclass('public.weekly_cards') IS NOT NULL                     AS weekly_cards,
    to_regclass('public.weekly_card_state') IS NOT NULL                AS weekly_card_state,
    -- growth_tracking.sql: one row per new golfer saying how they found
    -- Dogleg. Its time column is recorded_at (created_at would do too), and
    -- it is counted by source (or by channel if it has no source column).
    to_regclass('public.signup_attribution') IS NOT NULL               AS signup_attribution,
    (SELECT a.attname::text FROM pg_attribute a
     WHERE a.attrelid = to_regclass('public.signup_attribution')
       AND a.attname IN ('recorded_at', 'created_at') AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY a.attname = 'recorded_at' DESC LIMIT 1)                  AS signup_attribution_time,
    (SELECT a.attname::text FROM pg_attribute a
     WHERE a.attrelid = to_regclass('public.signup_attribution')
       AND a.attname IN ('source', 'channel') AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY a.attname = 'source' DESC LIMIT 1)                       AS signup_attribution_group
),

-- 2. One "by week" query shared by the invite and sign-up-source sections.
--    %1$s = the table, %2$s = its time column, %3$s = the column to break
--    each week down by (or NULL::text for none), %4$L = the section name.
--    The weeks run from the first week with a row (on or after 1 September
--    2026) to now. Only that one column's values are shown, never anything
--    else from the row.
by_week AS (
  SELECT $t$
    WITH r AS (
      SELECT date_trunc('week', x.%2$s::timestamptz AT TIME ZONE 'America/New_York')::date AS week_start,
             %3$s AS ch
      FROM %1$s x
      WHERE x.%2$s::timestamptz >= timestamp '2026-09-01' AT TIME ZONE 'America/New_York'
    ),
    weeks AS (
      SELECT d::date AS week_start
      FROM generate_series((SELECT min(week_start) FROM r)::timestamp,
                           date_trunc('week', now() AT TIME ZONE 'America/New_York'),
                           interval '1 week') AS d
    )
    SELECT 1 AS o, w.week_start, %4$L AS section,
           'Week of ' || to_char(w.week_start, 'YYYY-MM-DD')
             || CASE WHEN w.week_start < date '2026-09-01' THEN ' (from 2026-09-01)'
                     WHEN w.week_start = date_trunc('week', now() AT TIME ZONE 'America/New_York')::date
                       THEN ' (so far)'
                     ELSE '' END AS label,
           (SELECT count(*) FROM r WHERE r.week_start = w.week_start)
             || coalesce(' (' || (SELECT string_agg(c.ch || ' ' || c.n, ', '
                                                  ORDER BY c.ch IN ('no channel', 'not known'), c.n DESC, c.ch)
                                  FROM (SELECT r.ch, count(*) AS n FROM r
                                        WHERE r.week_start = w.week_start AND r.ch IS NOT NULL
                                        GROUP BY r.ch) c) || ')', '') AS value
    FROM weeks w
    UNION ALL
    SELECT 2, NULL, %4$L, 'Since 2026-09-01', 'none recorded yet'
    WHERE NOT EXISTS (SELECT 1 FROM r)
    ORDER BY 1, 2
  $t$ AS q
),

-- 3. The report, as queries kept as text, in the order the rows are shown.
--    Each query returns the columns section, label, value.
parts (ord, q) AS (
  SELECT v.ord, v.q
  FROM has h
  CROSS JOIN by_week bw
  CROSS JOIN LATERAL (VALUES

    -- Report -----------------------------------------------------------------
    (10, $q$
      SELECT 'Report' AS section, 'Run at (US Eastern time)' AS label,
             to_char(now() AT TIME ZONE 'America/New_York', 'YYYY-MM-DD HH24:MI') AS value
      UNION ALL
      SELECT 'Report', 'Weeks', 'start on Monday, US Eastern time'
    $q$),

    -- Accounts ---------------------------------------------------------------
    (20, $q$
      SELECT 'Accounts' AS section, 'Total accounts' AS label, count(*)::text AS value
      FROM auth.users
    $q$),

    (21, CASE WHEN h.email_confirmed_at THEN $q$
      SELECT 'Accounts' AS section, x.label, x.n::text AS value
      FROM (SELECT count(*) FILTER (WHERE email_confirmed_at IS NOT NULL) AS confirmed,
                   count(*) FILTER (WHERE email_confirmed_at IS NULL) AS unconfirmed
            FROM auth.users) u
      CROSS JOIN LATERAL (VALUES (1, 'Email confirmed', u.confirmed),
                                 (2, 'Email not confirmed yet', u.unconfirmed)) AS x(o, label, n)
      ORDER BY x.o
    $q$ ELSE $q$
      SELECT 'Accounts' AS section, 'Email confirmed' AS label, 'missing' AS value
      UNION ALL
      SELECT 'Accounts', 'Email not confirmed yet', 'missing'
    $q$ END),

    (22, $q$
      SELECT 'Accounts' AS section, x.label, x.n::text AS value
      FROM (SELECT
              (SELECT count(*) FROM public.profiles p
               WHERE btrim(coalesce(p.username, '')) <> '') AS with_username,
              (SELECT count(*) FROM auth.users u
               WHERE NOT EXISTS (SELECT 1 FROM public.profiles p
                                 WHERE p.id = u.id AND btrim(coalesce(p.username, '')) <> '')) AS without_username
           ) s
      CROSS JOIN LATERAL (VALUES (1, 'With a username', s.with_username),
                                 (2, 'No username yet', s.without_username)) AS x(o, label, n)
      ORDER BY x.o
    $q$),

    (23, $q$
      SELECT 'Accounts' AS section, x.label, x.n::text AS value
      FROM (SELECT count(DISTINCT r.user_id) AS golfers, count(*) AS rounds
            FROM public.rounds r
            WHERE NOT coalesce(r.is_deleted, false)) s
      CROSS JOIN LATERAL (VALUES (1, 'Have posted a round (ever)', s.golfers),
                                 (2, 'Rounds posted (all time)', s.rounds)) AS x(o, label, n)
      ORDER BY x.o
    $q$),

    -- Setup: what is installed -------------------------------------------------
    (30, format('SELECT %L AS section, %L AS label, %L AS value',
                'Setup', 'Security fixes (security_hardening.sql)',
                CASE WHEN h.security_hardening THEN 'installed' ELSE 'missing' END)),

    (31, CASE WHEN h.referrals THEN $q$
      SELECT 'Setup' AS section, 'Invites table (referrals, social_growth.sql)' AS label,
             'installed, ' || count(*) || CASE WHEN count(*) = 1 THEN ' invite' ELSE ' invites' END
               || ' recorded' AS value
      FROM public.referrals
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Invites table (referrals, social_growth.sql)', 'missing') END),

    (32, format('SELECT %L AS section, %L AS label, %L AS value',
                'Setup', 'Invite channels (referrals.channel, growth_tracking.sql)',
                CASE WHEN h.referrals_channel THEN 'installed' ELSE 'missing' END)),

    (33, format('SELECT %L AS section, %L AS label, %L AS value',
                'Setup', 'Invite links (accept_invite, social_growth.sql)',
                CASE WHEN h.accept_invite THEN 'installed' ELSE 'missing' END)),

    (34, format('SELECT %L AS section, %L AS label, %L AS value',
                'Setup', 'Year Recap (get_year_recap, social_growth.sql)',
                CASE WHEN h.get_year_recap THEN 'installed' ELSE 'missing' END)),

    (35, CASE WHEN h.weekly_cards THEN $q$
      SELECT 'Setup' AS section, 'Weekly Card (weekly_cards, weekly_card.sql)' AS label,
             CASE WHEN count(*) = 0 THEN 'installed, no cards stored yet'
                  ELSE 'installed, ' || count(*) || CASE WHEN count(*) = 1 THEN ' card' ELSE ' cards' END
                       || ' stored for ' || count(DISTINCT user_id)
                       || CASE WHEN count(DISTINCT user_id) = 1 THEN ' golfer' ELSE ' golfers' END
             END AS value
      FROM public.weekly_cards
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Weekly Card (weekly_cards, weekly_card.sql)', 'missing') END),

    (36, CASE WHEN h.weekly_card_state THEN $q$
      SELECT 'Setup' AS section, 'Weekly Card state (weekly_card_state, weekly_card.sql)' AS label,
             'installed, opened by ' || count(*)
               || CASE WHEN count(*) = 1 THEN ' golfer' ELSE ' golfers' END AS value
      FROM public.weekly_card_state
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Weekly Card state (weekly_card_state, weekly_card.sql)', 'missing') END),

    -- The kill switch: on unless app_settings 'weekly_card' says enabled is
    -- false (the same rule as dogleg_card_enabled() in weekly_card.sql)
    (37, CASE WHEN h.app_settings AND h.weekly_cards THEN $q$
      SELECT 'Setup' AS section, 'Weekly Card switch' AS label,
             CASE WHEN coalesce((SELECT lower(btrim(s.value::jsonb ->> 'enabled')) IN ('false', 'f', '0', 'no', 'off')
                                 FROM public.app_settings s WHERE s.key = 'weekly_card'), false)
                  THEN 'off' ELSE 'on' END AS value
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Weekly Card switch', 'missing') END),

    -- The admin's "Dogleg picks": app_settings 'onboarding' -> featuredUserIds
    -- (social_growth.sql, set_featured_golfers_admin). Counted only.
    (38, CASE WHEN h.app_settings THEN $q$
      WITH ids AS (
        SELECT f.id
        FROM public.app_settings s
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(s.value::jsonb -> 'featuredUserIds') = 'array'
               THEN s.value::jsonb -> 'featuredUserIds' ELSE '[]'::jsonb END) AS f(id)
        WHERE s.key = 'onboarding'
      ),
      c AS (
        SELECT (SELECT count(*) FROM ids) AS n,
               (SELECT count(*) FROM ids
                WHERE EXISTS (SELECT 1 FROM public.profiles p
                              WHERE p.id::text = ids.id AND NOT coalesce(p.is_banned, false))) AS active
      )
      SELECT 'Setup' AS section, 'Dogleg picks (Admin > Growth)' AS label,
             CASE WHEN c.n = 0 THEN 'none set'
                  ELSE c.n || ' set'
                       || CASE WHEN c.active < c.n
                               THEN ' (' || (c.n - c.active) || ' banned or no longer on Dogleg)'
                               ELSE '' END
             END AS value
      FROM c
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Dogleg picks (Admin > Growth)', 'missing') END),

    (39, CASE WHEN h.signup_attribution THEN $q$
      SELECT 'Setup' AS section, 'Sign-up sources (signup_attribution, growth_tracking.sql)' AS label,
             'installed, ' || count(*) || CASE WHEN count(*) = 1 THEN ' golfer' ELSE ' golfers' END
               || ' recorded' AS value
      FROM public.signup_attribution
    $q$ ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                    'Setup', 'Sign-up sources (signup_attribution, growth_tracking.sql)', 'missing') END),

    -- Active golfers: the last 8 full weeks and this week so far -------------
    (40, format($q$
      WITH this_week AS (
        SELECT date_trunc('week', now() AT TIME ZONE 'America/New_York')::date AS d
      ),
      weeks AS (
        SELECT t.d - 7 * i AS week_start, i FROM this_week t, generate_series(0, 8) AS i
      ),
      acts AS (
        SELECT 'posted' AS kind, r.user_id, r.created_at::timestamptz AS at
        FROM public.rounds r
        WHERE NOT coalesce(r.is_deleted, false)
          AND r.created_at::timestamptz >= now() - interval '70 days'
        UNION ALL
        SELECT 'commented', c.user_id, c.created_at::timestamptz
        FROM public.comments c
        WHERE NOT coalesce(c.is_deleted, false)
          AND c.created_at::timestamptz >= now() - interval '70 days'
        %s
      ),
      per_week AS (
        SELECT w.i, w.week_start,
               count(DISTINCT a.user_id) AS golfers,
               count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'posted') AS posted,
               count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'reacted') AS reacted,
               count(DISTINCT a.user_id) FILTER (WHERE a.kind = 'commented') AS commented
        FROM weeks w
        LEFT JOIN acts a
          ON date_trunc('week', a.at AT TIME ZONE 'America/New_York')::date = w.week_start
        GROUP BY w.i, w.week_start
      )
      SELECT 'Active golfers (posted, reacted or commented)' AS section,
             CASE WHEN i = 0 THEN 'This week so far (from ' || to_char(week_start, 'YYYY-MM-DD') || ')'
                  ELSE 'Week of ' || to_char(week_start, 'YYYY-MM-DD') END AS label,
             golfers || CASE WHEN golfers = 1 THEN ' golfer: ' ELSE ' golfers: ' END
               || posted || ' posted a round, '
               || %s
               || commented || ' commented' AS value
      FROM per_week
      ORDER BY week_start
    $q$,
      CASE WHEN h.reactions_created_at THEN $f$
        UNION ALL
        SELECT 'reacted', x.user_id, x.created_at::timestamptz
        FROM public.reactions x
        WHERE x.created_at::timestamptz >= now() - interval '70 days'
      $f$ ELSE '' END,
      CASE WHEN h.reactions_created_at THEN $f$reacted || ' reacted, '$f$
           ELSE $f$'reactions missing, '$f$ END)),

    -- Where golfers played: top 15 states, rounds posted in the last 60 days
    -- (the club's state from the course list; the round's own state for
    -- custom courses)
    (50, $q$
      WITH s AS (
        SELECT coalesce(nullif(btrim(cl.state), ''), nullif(btrim(r.state), ''), 'Unknown') AS state,
               count(*) AS rounds, count(DISTINCT r.user_id) AS golfers
        FROM public.rounds r
        LEFT JOIN public.courses co ON co.course_id::text = r.course_id::text
        LEFT JOIN public.clubs cl ON cl.club_id::text = co.club_id::text
        WHERE NOT coalesce(r.is_deleted, false)
          AND r.created_at::timestamptz >= now() - interval '60 days'
        GROUP BY 1
      ),
      top AS (
        SELECT row_number() OVER (ORDER BY rounds DESC, golfers DESC, state) AS rank, *
        FROM s
      )
      SELECT 1 AS o, rank, 'Where golfers played (last 60 days)' AS section,
             rank || '. ' || left(state, 40) AS label,
             rounds || CASE WHEN rounds = 1 THEN ' round by ' ELSE ' rounds by ' END
               || golfers || CASE WHEN golfers = 1 THEN ' golfer' ELSE ' golfers' END AS value
      FROM top
      WHERE rank <= 15
      UNION ALL
      SELECT 2, NULL, 'Where golfers played (last 60 days)', 'Any state', 'no rounds posted in the last 60 days'
      WHERE NOT EXISTS (SELECT 1 FROM s)
      ORDER BY 1, 2
    $q$),

    -- New accounts by week, and how many posted a round within 7 days -----
    (60, $q$
      WITH weeks AS (
        SELECT d::date AS week_start
        FROM generate_series(date_trunc('week', timestamp '2026-09-01'),
                             date_trunc('week', now() AT TIME ZONE 'America/New_York'),
                             interval '1 week') AS d
      ),
      signups AS (
        SELECT u.created_at::timestamptz AS joined,
               date_trunc('week', u.created_at::timestamptz AT TIME ZONE 'America/New_York')::date AS week_start,
               EXISTS (SELECT 1 FROM public.rounds r
                       WHERE r.user_id = u.id
                         AND NOT coalesce(r.is_deleted, false)
                         AND r.created_at::timestamptz < u.created_at::timestamptz + interval '7 days') AS posted
        FROM auth.users u
        WHERE u.created_at::timestamptz >= timestamp '2026-09-01' AT TIME ZONE 'America/New_York'
      ),
      per_week AS (
        SELECT w.week_start,
               count(s.week_start) AS n,
               count(*) FILTER (WHERE s.posted) AS posted,
               max(s.joined) AS newest
        FROM weeks w
        LEFT JOIN signups s ON s.week_start = w.week_start
        GROUP BY w.week_start
      )
      SELECT 'New accounts by week' AS section,
             'Week of ' || to_char(week_start, 'YYYY-MM-DD')
               || CASE WHEN week_start < date '2026-09-01' THEN ' (from 2026-09-01)'
                       WHEN week_start = date_trunc('week', now() AT TIME ZONE 'America/New_York')::date
                         THEN ' (so far)'
                       ELSE '' END AS label,
             CASE WHEN n = 0 THEN '0 sign-ups'
                  ELSE n || CASE WHEN n = 1 THEN ' sign-up, ' ELSE ' sign-ups, ' END
                       || posted || ' posted a round within 7 days ('
                       || round(100.0 * posted / n) || '%)'
                       || CASE WHEN newest > now() - interval '7 days'
                               THEN ', still counting (some are under 7 days old)' ELSE '' END
             END AS value
      FROM per_week
      ORDER BY week_start
    $q$),

    -- Joined from an invite (public.referrals, written by accept_invite),
    -- by channel once growth_tracking.sql has added it -----------------------
    (70, CASE WHEN h.referrals AND h.referrals_created_at THEN
      format(bw.q, 'public.referrals', 'created_at',
             CASE WHEN h.referrals_channel
                  THEN $f$coalesce(nullif(left(btrim(x.channel::text), 30), ''), 'no channel')$f$
                  ELSE 'NULL::text' END,
             'Joined from an invite, by week')
    ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                'Joined from an invite, by week', 'Invites table (referrals)', 'missing') END),

    -- How new golfers found Dogleg (public.signup_attribution) ---------------
    (80, CASE WHEN h.signup_attribution AND h.signup_attribution_time IS NOT NULL THEN
      format(bw.q, 'public.signup_attribution', quote_ident(h.signup_attribution_time),
             CASE WHEN h.signup_attribution_group IS NOT NULL
                  THEN format($f$coalesce(nullif(left(btrim(x.%s::text), 30), ''), 'not known')$f$,
                              quote_ident(h.signup_attribution_group))
                  ELSE 'NULL::text' END,
             'How new golfers found Dogleg, by week')
    ELSE format('SELECT %L AS section, %L AS label, %L AS value',
                'How new golfers found Dogleg, by week', 'Sign-up sources (signup_attribution)', 'missing') END),

    -- End ------------------------------------------------------------------
    (999, $q$
      SELECT 'End' AS section, 'End of report' AS label,
             'if you can see this row, nothing was cut off' AS value
    $q$)
  ) AS v(ord, q)
)

-- 4. Run each part and show its rows, in order
SELECT r.section, r.label, r.value
FROM parts p
CROSS JOIN LATERAL XMLTABLE('/table/row'
       PASSING query_to_xml(p.q, false, false, '')
       COLUMNS n FOR ORDINALITY, section text, label text, value text) AS r
ORDER BY p.ord, r.n;
