# Dogleg: technical briefing

The one technical briefing for AI assistants and developers. Read it before
changing code or SQL. Last checked against the code on 2026-11-30.

Related docs: [readme.md](readme.md) (human overview),
[project_status.md](project_status.md) (what's shipped, gaps, next steps),
[../database/README.md](../database/README.md) (how to run the SQL, checks,
rollback), [stats_pivot_plan.md](stats_pivot_plan.md) (stats design and
history), [weekly_card.md](weekly_card.md) (the Weekly Card's rules, copy and
contracts).

## What Dogleg is

Dogleg (dogleg.io) is a mobile-first web app for golfers. You post a round in
about 30 seconds, and the database works out a WHS-style handicap index, a
0.0–10.0 **Dogleg Score** (how good the round was for *you*), and achievement
badges. Friends follow each other and react to and comment on rounds in a feed.

**Positioning: stats-first, "The Strava for golf" (since July 2026).** The
landing page headline is "Strava for golf. Track every round. Watch your
handicap drop." (`frontend/src/pages/LandingPage.js`), and the title, meta tags
and manifest say "The Strava for Golf". Social stays as the growth loop: the
pivot changed what leads the message, it didn't remove the feed. User-facing
copy should lead with stats. The "social-first, de-emphasize Strava" text in
`google_ads.md` and `feature_ideas.md` is from June 2026 and is superseded
(both files say so at the top).

## Working with the founder

- The founder is not a professional developer. Give step-by-step
  instructions with exact file paths and full commands, and explain what each
  step does.
- SQL changes reach production only when the founder pastes a file into the
  Supabase SQL editor. Write SQL files that are safe to paste twice (see
  [Changing SQL](#changing-sql)).
- Never ask for keys or passwords in chat, and never put them in the repo.

## Stack

- **Frontend:** React 19, React Router 6, Create React App (`react-scripts`
  5), Tailwind CSS 3, Recharts 3 (Stats tab, admin charts), lucide-react
  (admin icons), `browser-image-compression`. No state library: auth state
  comes from `AuthContext`, and pages fetch their own data through
  `src/services/`.
- **Backend:** Supabase: Postgres, Auth (email/password and Google OAuth),
  Storage. There is no app server of our own.
- **Hosting:** Vercel. `frontend/` holds `vercel.json` and the serverless
  functions: `frontend/api/og/round.js` and `api/og/invite.js` (link
  previews) and `api/geo.js` (is this visitor in the EEA/UK/CH? yes/no
  only). Vercel Web Analytics (`<Analytics />` in `App.js`).
- **Analytics:** Google Analytics with Consent Mode v2 (see
  [Analytics and error reporting](#analytics-and-error-reporting)).
- **PWA:** a web manifest and an iOS "Add to Home Screen" prompt
  (`IOSInstallPrompt.js`). A small **service worker** runs in the installed
  iPhone app only, and a **boot guard** in `public/index.html` replaces the
  blank white screen when the app fails to start. See
  [When the app doesn't open](#when-the-app-doesnt-open-boot-guard-and-service-worker).

## Repo layout

```
frontend/                  React app; also the Vercel project
  src/App.js               routes
  src/components/          pages and UI (AppShell, Feed, ScoreEntry, ...)
  src/components/admin/    admin pages
  src/pages/               LandingPage, HandicapPage, SearchUsers, PrivacyPolicy, TermsOfService
  src/services/            Supabase calls (roundsService, statsService, ...)
  src/recap/               the year film's engine (pure data, plan, canvas drawing, MP4 export), lazy-loaded with /recap
  src/components/recap/    the year film's React side (FilmView, FilmPlayer, EndScreen, SaveSheet, TextView, StoryFallback)
  src/context/AuthContext.js
  src/utils/               pure helpers, most with *.test.js next to them
  src/service-worker.js    the installed iPhone app's worker (NEVER delete: see the runbook)
  src/sw/swRules.js        its rules, tested in Jest
  src/serviceWorkerRegistration.js  registers it (installed iPhone app only) / kill switch
  public/index.html        also holds the boot guard (inline script, src/bootGuard.test.js)
  api/og/round.js          Vercel function: link previews for shared rounds
  api/og/invite.js         Vercel function: link previews for invite links (/join, /j)
  api/geo.js               Vercel function: { eea: true|false } from Vercel's country header
  api/_lib/                their helpers and tests ("_" folders are not endpoints)
  vercel.json              bot rewrites for link previews + SPA catch-all (not /static/)
database/                  SQL run by hand in Supabase; README.md explains how
database/tests/            local Postgres test harness (run.sh)
scripts/import-golf-data.js  one-off CSV import of clubs/courses/tees
.github/workflows/ci.yml   CI
config/, prototypes/       early config file and HTML prototype; the app does not use them
```

## Routes

Defined in `frontend/src/App.js`. Everything except login, password reset,
legal and admin pages renders inside one layout route (`AppLayout`), which
picks the frame:

| Path | Page | Notes |
|---|---|---|
| `/` | Feed (signed in), `LandingPage` (signed out) | `AppShell` keeps the Feed mounted (hidden) on other tabs, so Back returns to the same scroll spot |
| `/add` | `CourseSearch` then `ScoreEntry`, then `PostRoundModal` | Add Round tab. The form's "Who'd you play with?" picks are saved right after the round (`partnersService.addRoundPartners`); `PostRoundModal` leads with the round's share picture (`RoundShareHero`). See [Loop 2](#loop-2-tagging-in-add-round-the-sign-up-code-first-round-notes-the-share-picture) |
| `/stats` | `StatsPage` | `get_user_stats` RPC |
| `/my-rounds` | `MyRounds` | `get_my_rounds_with_everything` RPC |
| `/profile` | `Profile` | your own profile: edit details, avatar, manual handicap, your Weekly Card Book (`#card-book`) |
| `/profile/:username` | `UserProfile` | someone else's profile, follow button, their Card Book (totals only) |
| `/courses/:courseId` | `CoursePage` | leaderboard, `get_course_page` RPC |
| `/search-users` | `SearchUsers` | find golfers to follow |
| `/rounds/:roundId` | `SingleRound` | short code or round id. Signed in: inside `AppShell`. Signed out: `PublicShell` with read-only data from `get_public_round`; a shared link's `?via=<username>&ch=share` saves the sharer as the visitor's pending invite |
| `/login` | `AuthScreen` | returns you to the page you came from. It opens at the top whichever page you came from, and puts the window at the top before it sends you on after sign-in. After an email sign-up that needs confirming, the check-email panel also takes the 6-digit code from the email (`AuthContext.verifySignupCode`). A sign-in before the email is confirmed opens the same panel, and the panel can send the email again (`AuthContext.resendSignupEmail`). See [the sign-up screen fixes](#loop-2-tagging-in-add-round-the-sign-up-code-first-round-notes-the-share-picture) (under part B; their status is there) |
| `/reset-password` | `ResetPassword` | |
| `/terms`, `/privacy` | legal pages | the Privacy page has the analytics on/off switch |
| `/add?with=<round id>` | `CourseSearch` → `ScoreEntry` prefilled | log your own score from a round a friend tagged you on (`partner_tag` notification); after saving, `link_partner_round` links the two rounds. If you already posted a round at that course within a day of that date, it first offers "Link my 88" (links that round instead) or "It's a different round", so the same game isn't logged twice. `&claim=1` (score in the history state, `{ claimScore }`; an older `&score=` is still read): opened by a claim, with the claimer's score filled in and the banner "Your round from @mike's scorecard. Check it and tap Save Round." In both, the friend whose round it is shows as a fixed "@mike ✓" chip in the form's "Who'd you play with?", and the form's picks are saved after `link_partner_round` (which tags mike back), keeping him on |
| `/recap` (`?year=YYYY`) | `YearRecap` | "Your 2026 film": the year as a short canvas film ending on a poster, shared as an MP4 or PNG plus the golfer's link, `get_year_wrap` (lite film from `get_year_recap` when it is missing or fails); the old tap-through story (`StoryFallback`) when the browser can't draw it. Feed banner "Your 2026 film is ready" Dec 1 – Jan 15 once `get_year_recap` answers with at least one round (`checkRecapReady`), link on Profile. See [Year in review (the film)](#year-in-review-the-film) |
| `/join/:username` (`?ch=<channel>`) | `InvitePage` | invite link: signed out, "x invited you" and the invite (and its channel) is remembered; signed in, the inviter's profile |
| `/handicap` | `HandicapPage` (`src/pages/`) | the handicap calculator, the Google Ads landing page for handicap searches. Public: signed out in `PublicShell`, signed in inside the shell. "Coming soon" until `handicap_page.sql` is in. See [Handicap calculator and recent rounds](#handicap-calculator-and-recent-rounds) |
| `/recent-rounds` | `RecentRounds` | "Add your recent rounds": a few rounds from earlier in the year, saved on Save, then the new handicap index. Signed-in only; its entry points (welcome screen, Stats tab) are hidden and the page itself says "coming soon" until `handicap_page.sql` is in. `?from=recap` (the film's "Add past rounds", the empty film's "Add rounds you played in {year}", or the film landing after sign-up): heading "Add rounds you played in {year}", "Already in your film" (the film's rounds from router state `{ fromFilm, filmRounds }`, newest 10), a link to the film above the form ("Back to my {year} film" from the end screen; otherwise "Watch my {year} film" only once a head count finds a round of that year on Dogleg, so a brand-new golfer never gets an empty film from it), and the done screen's first button "Watch my {year} film (again)" → `/recap`; `ProtectedRoute` holds the welcome screen while a new golfer is on it and through the `/recap` visit opened straight from it (the welcome shows on the next page after that film) |
| `/c/:token` | `ClaimPage` | "Claim your round": the link a golfer sends the friends they typed by name. Public (signed out in `PublicShell`, signed in inside the shell), lazy-loaded, never in `SIGNED_IN_ONLY_PATHS`. Bots get `/api/og/claim`; noindex. See [Claim your round](#claim-your-round) |
| `/j/:username/:code` | `InvitePage` | the short invite link printed in share images (`r` = recap, `c` = card): the same page, the code is the channel. Same bot preview and noindex header as `/join`. **Code `r` from 1 Dec to 15 Jan** (`isRecapSeason` on New York's calendar, `newYorkDay`, like the link preview; the phone's date only without time-zone data), signed out, valid username: the film landing (a white card in the film's look: the film art `og-recap-v2.png` above the avatar on screens at least 640 px tall), "@{username}'s {year} in golf", "Make yours: …" and one button, Make my film → `/login` with `{ mode: 'signup', from: '/recent-rounds?from=recap' }` (GA4 `recap_landing_view` / `recap_landing_start`, `{ year }` only); `PublicShell`'s header "Sign up free" does exactly the same there (`filmLandingYear` and `startFilmSignUp`, exported from `InvitePage.js`, judged at the tap), and its "Log in" is unchanged; otherwise exactly the invite page (and the header's plain sign-up) |
| `/admin/*` | `AdminHub`: overview, `analytics`, `stats-engine`, `feed-algorithm`, `moderation`, `growth` | outside the shell; `ProtectedRoute` + `AdminGate`. `growth`: newsletter CSV, the opt-outs CSV (upload it to the email tool as unsubscribes before each send: a fresh import never removes anyone) and the "Dogleg picks" |

- The four tabs (Feed, Add Round, Stats, My Rounds) are URLs, defined in
  `AppShell.js`. Re-tapping Feed refreshes it, and re-tapping My Rounds
  scrolls to the top.
- When signed out, the signed-in-only paths send you to `/login` and back
  again afterwards. Any other unknown path goes to `/`. Signed in, an unknown
  path shows "Page not found" inside the shell.
- `ProtectedRoute` is the only place that redirects to `/login`. It also shows
  `UsernameSetup` to signed-in users without a username (new Google users),
  then `WelcomeFlow` once to brand-new accounts (`utils/welcome.js`: created
  within 7 days, on or after the release date `WELCOME_RELEASED_AT`
  (2026-11-29), and not done yet; "done" is `user_metadata.welcome_completed_at`
  plus a localStorage flag). The welcome screen applies a pending invite,
  offers `get_starter_follows` with the best 8 ticked, then Invite and "Post
  your first round" (plus "Add your recent rounds" from December to
  February, `RECENT_ROUNDS_MONTHS` in `utils/handicapRounds.js`, and always,
  first, when the golfer brings rounds from `/handicap`; only once
  `handicap_page.sql` is in). A golfer who already has a handicap index
  when they reach that last screen (they saved their calculator rounds on
  "Add your recent rounds" first; `hasIndex` in `WelcomeFlow.js`
  `StartStep`) reads, with their own number, "Your handicap index is 14.2,
  and every round you post updates it. Your followers will see your rounds
  in their feed." The button reads "Post a round" (still `/add`, still
  `welcome_done` with choice `first_round`), and the winter line "No round
  this week? Add a few from earlier this year and get your handicap now."
  is not shown. They are not told to post their last round to start a
  handicap: that round is already saved, and Add Round would save it a
  second time. Everyone else reads the words as before. (Part of the
  one-Save change: "Handicap calculator and recent rounds" below.) The page
  underneath (e.g. a shared round) shows after it.
  Exceptions: a new golfer who opens `/recent-rounds` with
  calculator rounds waiting sees that page first, and the welcome screen on
  the next page they open; the same while a claim is under way (on `/c/...`,
  on `/add?claim=1` and while they stay on `/add`, or with a claim the shell
  is about to apply: `pendingClaimWaiting`); and on the trip from a friend's
  year film (`nextFilmTripStep`): on `/recent-rounds?from=recap` (and while
  they stay there) and the `/recap` visit opened straight from it, then the
  welcome screen on the next page, whichever it is. When that page is
  "Add rounds" (closing the film goes back in history to it), closing the
  welcome screen goes to the Feed (`navigate('/', { replace: true })` in
  its `onDone`, before `WelcomeFlow`'s own `navigate(destination)`): the
  form under it was unmounted and would come back empty. Not when the
  film's own "Add past rounds" opened it (router state `fromFilm`): closing
  the welcome there shows the page they asked for. That trip happens at
  most once per app load (a ref, moved on in a layout effect), so it can't
  hold the welcome screen back for good; `/recap` reached any other way
  (a reload, after a detour) shows the welcome screen first.
- Pages are code-split with `React.lazy`. If a chunk is missing after a
  deploy, `lazyPage()` reloads the page once.

## Data model highlights

The base schema (tables, most RLS policies, about 19 RPCs) lives **only in
production**, not in git. `database/tests/mock_schema.sql` is a
reconstruction, not a copy. The parts below are the ones the code relies on.

- **Course data:** `clubs` → `courses` → `tees`, imported from CSV
  (`scripts/import-golf-data.js`). The IDs are **text**. Courses have hole
  pars and stroke indexes, and tees have slope and course rating. The app
  says "22,000+ courses in the United States". Course search uses name,
  location (city/state/zip) and nearby (geolocation, 15 miles, via the
  `search_golf_courses` RPC).
- **`profiles`:** one row per auth user (use it, not `users`). Rounds,
  comments and notifications reference it, and the app joins through
  `profiles!rounds_user_id_fkey` and similar. `handicap` is the golfer's own
  manual entry and the app writes it. `handicap_index` is computed by the
  stats engine and is server-only. `is_admin` and `is_banned` are also
  server-only. `last_notifications_check` drives the notification dot.
- **`rounds`:** written by the app: course/club/tee fields, `tee_id`,
  `tee_data` (display only), `played_at`, `total_score`, `front9`, `back9`,
  `scores_by_hole`, `course_pars`, `par`, `caption`, `photo_url`,
  `holes_declared` (9 or 18), `stats_by_hole` (putts) and `total_putts`.
  **Server-only:** `holes_played`, `differential`, `dogleg_score`,
  `strokes_vs_usual`, `achievements`, `short_code`, `is_deleted`. Also
  `is_private`, which RLS enforces, but the app has no control to set it yet.
- **`reactions`** (`reaction_type`: fire, clap, dart, goat, vomit, clown,
  skull, laugh), **`comments`** (`content`, at most 280 characters;
  `is_deleted`), **`follows`** (`follower_id`, `following_id`),
  **`notifications`** (written only by triggers and SECURITY DEFINER
  functions; see `database/notifications_hardening.sql` and
  `database/social_growth.sql`), and **`app_settings`** (key `'feed'`: the
  global feed mode; key `'onboarding'`: `featuredUserIds`, the admin's
  "Dogleg picks"; key `'weekly_card'`: `enabled` (the Weekly Card's kill
  switch), `launch_week`, `backfill_from`; key `'year_wrap'`: `video`,
  the year film's video switch, read by `get_year_wrap`).
- **Notification types:** `reaction`, `comment`, `follow` (the original
  triggers) and, from `social_growth.sql`: `invite_joined`, `milestone` (to all
  followers when a round earns a big badge), `friend_round` (to mutual
  follows), `mention`, `reply` ("also commented"), `partner_tag` (two
  messages: "played with you... Log your score" and "logged their score from
  your round"), `leaderboard`, and from `first_round_notes.sql`:
  `invite_first_round` ("jake posted their first round at … You brought them
  to Dogleg, so give them a welcome 👋", to the golfer who brought them;
  see [Loop 2](#loop-2-tagging-in-add-round-the-sign-up-code-first-round-notes-the-share-picture)).
  `message` is a full sentence that starts with the actor's
  username. RESTRICTIVE policies hide the newer kinds while their round is
  private/hidden or a golfer is banned. `NotificationDropdown.js` renders each.
- **New tables (`social_growth.sql`):** `email_preferences` (the newsletter
  choice, private to its owner; write only through `set_newsletter_opt_in` /
  `claim_signup_newsletter`; `profiles.wants_newsletter` is legacy and kept
  empty by a trigger), `referrals` (who invited whom, written by
  `accept_invite`; `channel` from `growth_tracking.sql`), `round_partners` ("Played with": Dogleg golfers or plain
  names; write only through `set_round_partners` / `link_partner_round`,
  readable where the round is, by named columns only: `linked_at` and the
  claim columns `claim_token`, `first_opened_at`, `claimed_at`,
  `claimed_name`, `claim_followed_back` aren't among them), `round_name_removals` (typed names taken off a round from
  its claim link; read by `set_round_partners`, so it lives here, not in
  `claim_links.sql`). Partner notifications follow the 7-day rule (see
  [Claim your round](#claim-your-round)).
- **Weekly Card tables (`weekly_card.sql`):** `weekly_cards` (one frozen row
  per golfer per finished week, unsigned weeks included but never shown;
  `voided` strikes one), `weekly_card_state` (each golfer's locked time
  zone and how far their weeks are settled) and `weekly_card_seasons` (the
  title and bag-tag numbers each ended season was graded with, stored by
  the first read on or after 1 January, so a later tune never re-grades it
  and a tune from New Year's Day on is for the new season).
  RLS on with no policies and no grants: the app reads them only through
  the RPCs below. No notifications
  and no new columns on profiles, rounds or comments. Two server-clock
  triggers: `trg_dogleg_comment_clock` (a comment inserted from the app gets
  the server's `now()`; an app edit can't change its `created_at` or
  `round_id`) and `trg_dogleg_round_keep_created` (an app edit can't change
  `rounds.created_at`). One new column, `round_partners.linked_at` (when a
  row linked two rounds as the same game), kept by a third trigger,
  `trg_dogleg_partner_linked_at`: a link counts in the week it was made if
  that is later than both rounds (within `link_days`, 8), so a partner
  linking after your week was stored still scores for you both. Only the
  card reads it: the app's read right on `round_partners` is by named
  columns, without it (a link time could date a partner's private round).
  `weekly_cards.welcome_ids` (never returned) keeps
  "welcome a new golfer once ever" true after a comment is deleted. There is
  no cron: a finished week is "settled" by the first read after Monday 00:00
  in the golfer's zone.
- **Social RPCs:** `get_starter_follows`, `accept_invite`,
  `get_referral_stats`, `get_round_partners`, `get_recent_partners`,
  `get_weekly_cup` (the Dogleg Cup), `get_year_recap`, `get_year_wrap`
  (`year_wrap.sql`, the film's data; see [Year in review](#year-in-review-the-film)), and the admin
  `get_newsletter_subscribers_admin`, `get_newsletter_optouts_admin`
  (golfers who switched it off in the app, and banned golfers),
  `get_onboarding_settings_admin`,
  `set_featured_golfers_admin`. From `growth_tracking.sql` (see [Where
  golfers come from](#where-golfers-come-from)): `accept_invite(username,
  channel)` (the app's call; the one-part `accept_invite(username)` still
  works and delegates to the same rules), `claim_signup_invite()` and
  `record_signup_attribution(record)`, plus the private table
  `signup_attribution`. The frontend calls them through
  `growthService`, `partnersService`, `leaderboardService` and
  `recapService`, which treat a missing function (`PGRST202`/`42883`) as
  "feature not installed yet" and hide it.
- **Handicap calculator RPCs** (`handicap_page.sql`, through
  `services/handicapService.js`, same missing-function rule; anyone may
  call them, signed in or not): `get_handicap_estimate(p_rounds)` (an
  estimate for 1-20 `{tee_id, date, score, holes}`, saving nothing),
  `search_courses_public(p_query, p_limit)` (every typed word found in the
  club name, course name, city or state, in any order; see [Handicap
  calculator and recent rounds](#handicap-calculator-and-recent-rounds)) and
  `get_course_tees_public(p_course_id)` (public course data only).
- **Weekly Card RPCs** (`weekly_card.sql`, all through
  `services/cardService.js`, same missing-function rule; pure copy and
  helpers in `utils/weeklyCard.js`): `get_weekly_card(p_tz)` (this week
  live, last week's result, friends in the red, the season, hints; settles
  your ended weeks), `get_card_book(p_user_id)` (no id: your own, with
  `ace_names`, `next_title`, `this_week`; someone else's: totals only, and
  it settles only their last week), `get_card_flair(p_user_ids)` (last
  week's red/gold rings, at most 100 ids; settles at most 10 golfers' last
  week per call, and none after 1 second) and the admin `void_weekly_card_admin(p_user_id,
  p_week_start)`. Any of them answers `{"enabled": false}` (flair: `{}`)
  when the kill switch is off. The rules (no streaks, a golf score never
  counts, only established golfers count on the "together" holes, private
  and hidden content never scores) are in [weekly_card.md](weekly_card.md);
  every tuning number is in `dogleg_card_rules()`. Rounds entered after the
  fact (played more than 7 days before they were posted:
  `dogleg_round_backdated` in `social_growth.sql`, the round notifications'
  rule, which the card calls through `dogleg_card_backdated`) never count
  as a new golfer's first 3 rounds, so `weekly_card.sql` needs
  `social_growth.sql`'s December 2026 version. The card reads only a
  comment's first 300 characters (the app sends at most 280; the database
  has no limit), so an oversized comment can't slow every card that reads it.
- **Storage:** `round-photos` (public; files at `{userId}/{roundId}.jpg` when
  posted with the round, `{userId}/{roundId}-{tag}.jpg` when added or changed
  later through `roundsService.setRoundPhoto`) and `profile-pictures`. The
  storage rules (`database/storage_policies.sql`, SECURITY-9) let a signed-in
  golfer upload, replace, see and delete files only in their own folder
  (`{userId}/...`) of either bucket; visitors have no rule, and pictures are
  public by URL only. A new upload path must stay inside `{userId}/`, and the
  app must never list a bucket or remove another golfer's file (a blocked
  remove returns 200 with an empty list, not an error).
- **Deleting:** a user's own rounds and comments are **hard-deleted**
  (`roundsService.deleteRound` also removes the round's photo).
  `deleteComment` hard-deletes too. Moderators **hide** rounds and comments
  with `is_deleted` through the admin RPCs, and every reader filters out
  hidden content. The admin RPCs live only in production. Whether they write
  an audit trail (`moderation_log`) is **unverified**: nothing in git writes
  it, except the test mock's own guess.

## Security model

The browser uses the public anon key plus the signed-in user's JWT, and talks
straight to Supabase. **Row Level Security, column grants and RPCs are the
only security boundary.** Anything the UI hides can still be called directly,
so check every rule in the database too.

`database/security_hardening.sql` (November 2026):

- **Column grants.** The app may write every column of `profiles`, `rounds`
  and `comments` except a server-only list: `profiles.is_admin`, `is_banned`
  and `handicap_index` (plus follower/following counts and ban details where
  those exist), the computed round columns listed above, and `is_deleted`
  plus the moderation columns. The stats engine and admin RPCs still write
  them because they run as `SECURITY DEFINER`.
- **Second lock:** trigger `trg_dogleg_guard_profile_columns` blocks API-role
  changes to `is_admin`, `is_banned` and `handicap_index`, even if a later
  `GRANT ALL` brings the table-wide write right back.
- **RESTRICTIVE policies** (`dogleg_guard_*`) on `profiles`, `rounds`,
  `reactions`, `comments` and `follows`: you can only write your own rows,
  and banned users can't post. A banned user can still delete their own
  things.
- **Privacy:** other people's private rounds and rounds by banned users are
  hidden on every API read (`dogleg_guard_rounds_select_privacy`) and in the
  live feed RPC. You always see your own.
- **`get_public_round(p_code)`:** a function signed-out visitors call.
  It returns only a public round, with its author, reaction counts and
  comments. The others are the handicap calculator's three
  (`handicap_page.sql`): an estimate that saves nothing and public course
  data, with every input bounded (Postgres can't rate-limit, so each call
  is small and fixed in cost instead).
- The internal `dogleg_*` helpers are not callable from the app.
  Notifications can't be edited through the API.

**Admin check:** `profiles.is_admin`. On the server, `public.is_admin()`
(`database/admin_stats_engine.sql`) reads it, and every `*_admin` RPC should
start with `IF NOT is_admin() THEN RAISE EXCEPTION`. In the frontend, use
`isAdmin(profile)` from `src/utils/admin.js`, which only hides and shows UI.
Never hard-code an email address to mean "admin".

## Stats engine

Lives in `database/stats_layer.sql`, which does all the computing in Postgres
triggers. It reads ratings from `public.tees` and pars from `public.courses`,
never from what the client sent.

- **Differential:** `(adjusted gross − course rating) × 113 / slope`.
  Hole-by-hole rounds get the net-double-bogey adjustment. Ratings are used in
  tiers: the picked tee, then the course's median-rated tee, then par at slope
  113. A differential below −10 is treated as a data-entry mistake and not
  counted.
- **Handicap index:** WHS best 8 of the last 20 differentials, with the
  official small-sample table. It needs 3 counting rounds and is capped at
  54.0.
- **9-hole rounds:** `rounds.holes_declared` (the app's 9/18 switch) decides
  how a bare total is read. A nine is combined with an expected differential
  for the unplayed nine (WHS 2024). Before a golfer has an index, pending
  nines are paired into 18-hole differentials.
- **Dogleg Score:** `6.0 + 0.4 × (baseline − differential)`, clamped to
  0.0–10.0. The baseline is the median of your last 20 differentials, not
  your index. It always shows as "x.x/10".
- **Achievements:** first round, personal bests, breaking 100/90/80/70,
  course PR, most birdies, round-count milestones. Stamped at post time.
- **Score limits:** total 9–200, each hole 1–20, each nine 1–120, and no date
  more than a day in the future. A broken limit raises SQLSTATE `23514` with a
  readable message. `src/utils/scoreValidation.js` checks the same limits in
  the browser.
- **Recompute later rounds:** posting an older round, deleting, hiding or
  restoring one, or editing a score re-scores that golfer's later rounds, as
  if they had been posted in date order. The ordering key is always
  `(played_at, created_at, id)`.
- **RPCs:** `get_user_stats(uuid)` (Stats tab) and `get_course_page(text)`.
- **The handicap calculator** (`handicap_page.sql`) reuses these functions
  (`dogleg_round_differential`, `dogleg_nine_differential`,
  `dogleg_nine_to_18`, `dogleg_index_from_diffs`) on rounds held in memory,
  scored in the order "Add your recent rounds" saves them, so its estimate
  equals the index after saving (proved in
  `database/tests/test_handicap_10_estimate.sql`). Change the stats engine
  and that test tells you if the two drift apart.
- **One-off scripts:** `database/stats_backfill.sql` rewrites every user's
  history, so run it only deliberately (read its warning).
  `database/repair_nine_hole_totals.sql` lists nine-hole rounds that the old
  engine scored as 18 holes, and fixes them one at a time.

## Feed

The live feed is `get_feed_chronological_mixed` (`database/feed_algorithm.sql`;
the frontend calls it from `roundsService.getFeedWithDiscovery`). It is
chronological. The admin Feed Algorithm panel sets a global `mode`
(`following`, `mixed` or `discover`) and `feedLimit` in `app_settings`.
Discovery rounds are filtered in by mode, not mixed in by quota. The
discovery-ratio slider currently **does nothing** (the live function ignores
the parameter), and the popular threshold isn't saved. A golfer who follows
fewer than 5 people also gets every public round of the last 30 days
(reason `'Recent on Dogleg'`), in every mode, so a new account never opens an
empty feed (`discoveryLabel` in `Feed.js` maps the reasons to chips). The
Feed's top holds, in order: the year-recap banner (Dec 1 – Jan 15) and
`GettingStartedCard` (accounts under 30 days); then it starts with rounds.
The Weekly Card and the Dogleg Cup live in three places that always show
the same card (one shared copy per golfer, `services/weeklyStore.js`): a
"⛳ −2" chip in `AppShell`'s top bar on every page (`WeeklyCardChip`; red
when the card is in the red, gold for Lights out, a dot when last week's
result is waiting or the card improved since the sheet last showed it; not
hidden by Getting started), the "This week" sheet it opens
(`WeeklySheet`: `WeeklyCardStrip` and `WeeklyCupCard` in their
`mode="sheet"`, always open, never gated; a bottom sheet on phones, a
centred pop-up from md; closes on Escape, backdrop, × and any page change),
and one compact "This week" card after the 4th round of the non-empty Feed
(`ThisWeekCard`: "⛳ Your card: −1 thru 2 · 1 more signs it" or, Monday to
Wednesday, last week's result, or "⛳ New: a weekly card · how it works"
before the golfer has ever opened it, then "🏆 Dogleg Cup: you're 3rd ·
@mike leads"; it opens the same sheet, its × hides it for the week, and it waits
while the Getting started card is showing, shown at once when that card is
hidden or finished, which it announces as `dogleg:getting-started`). The
card is read once when the top bar first shows and again on each Feed
refresh; the Cup when the "This week" card first shows, on each Feed
refresh, and when the sheet opens. A sign-out (the shell closing) forgets
both copies and cardService's remembered card, so a late read of the last
golfer's is never kept. On phones the top bar hides the "Dogleg.io"
wordmark (the logo stays; under 350px on detail pages the back arrow stands
in for it) so it fits 320px. The sheet, "How the card works" and every
other pop-up share one counted scroll lock (`utils/scrollLock.js`). Each page
of rounds also makes one `get_card_flair` call (`cardService.getCardFlair`,
every author on the page, you included) and puts `card_flair` on each
round, which `RoundCard` draws as a red or gold ring around the author
avatar (`CardRing`; nowhere else on the card). The
profiles show the same ring, a "−4 last week" chip and the season title on
one row under the name, and the Card Book (`CardBook.js`, `id="card-book"`;
`/profile#card-book` scrolls to it; the card's "Your Card Book →" shows
only once the golfer has a signed card, since the profile doesn't draw an
empty book). After your own comment (Feed or SingleRound),
`cardService.checkProgress()` re-reads the card and fires the window events
`dogleg:card-updated` (the chip, the sheet and the "This week" card
redraw, always with the newest card read;
a slow check that comes back after a newer one says nothing) and, if a
hole's mark went up, `dogleg:card-progress` (AppShell's lowest-priority
toast, "⛳ Birdie on Gallery · Your card: −2 thru 3"). It compares against
the newest card read this session: the chip's first read starts it, and
every later read replaces it (the post-round screen's too, which also
redraws the chip, so a comment after posting a round never re-announces the
round's Tee It Up mark). AppShell forgets it whenever the signed-in user
changes (an email sign-out and sign-in doesn't reload the page), and forgets
the shared card and Cup when it closes, so a new golfer never sees the last
one's card. The post-round
screen adds a Tee It Up line under the badges and a Playing Partners line
under "Who'd you play with?", both only for a round that can count
(`roundMayCount`). Every number in the card's copy (the strip, its rows, the
How-it-works sheet, the chip, the "This week" card) comes from `get_weekly_card` (`rules`, each hole's `n`
and `next.need`), so tuning `dogleg_card_rules()` shows up in the app.
`rules` carries `sign_needed`, `red_at`, `lights_out_at` and every hole's
bars (`gallery_birdie` ... `partners_eagle`); `DEFAULT_RULES` only fills
gaps for an older `weekly_card.sql`. The sheet builds each hole's line from
the bars (a mark a tune makes impossible is left out), says "fewer under
winter rules" only when `rules.sign_needed_winter` is sent and is smaller,
and "full foursome" only while `partners_eagle` is 3. The older scored
blends in `feed_algorithm.sql` (`get_feed_with_discovery`, ...) are legacy
and unused. Read the file's header before you touch it.

## Changing SQL

1. Put the change in a file in `database/`: one transaction
   (`BEGIN`/`COMMIT`), and safe to re-run.
2. Add it to `database/tests/apply_order.txt` in the order the founder will
   run it, and add a `test_*.sql`. The harness applies every file twice, to
   prove it is safe to re-run.
3. Run `database/tests/run.sh`.
4. The founder pastes the file into the Supabase SQL editor. The run order,
   post-run checks and rollback steps are in
   [database/README.md](../database/README.md). Link to that file rather than
   repeating it.

Rules worth knowing:

- **New columns:** `profiles`, `rounds` and `comments` use per-column grants.
  If the app must write a new column, re-run `security_hardening.sql` or
  grant that column. Otherwise the app gets "permission denied for column".
- **New `dogleg_*` functions** are callable from the app until
  `security_hardening.sql` is re-run.
- Make a function `SECURITY DEFINER` only if it checks the caller
  (`auth.uid()` or `is_admin()`), and pin its `search_path`.
- Production's base schema is not in git. `database/README.md` explains how
  to pull it with the Supabase CLI (or `pg_dump`). Until then, the harness
  guesses, and its README lists the known differences.

## Testing and CI

```bash
cd frontend && npm test                          # Jest unit tests (watch mode; add -- --watchAll=false for one run)
cd frontend && node --test "api/**/*.test.js"    # link-preview function tests
database/tests/run.sh                            # SQL tests on a local PostgreSQL 16
```

`frontend/.env.test` gives Jest dummy Supabase settings. These are not
secrets. The harness's setup and options are in
[database/tests/README.md](../database/tests/README.md).

`.github/workflows/ci.yml` runs on every push and pull request:

- **frontend:** Node 22, `npm ci`, ESLint (it fails on errors only), the unit
  tests in the `America/Los_Angeles` time zone, the function tests, and a
  production build.
- **database:** a `postgres:16` service and `run.sh`, run twice (the second
  time with the alternate column types).

## Link previews

Preview bots don't run JavaScript. So `frontend/vercel.json` rewrites
`/rounds/:code` to `/api/og/round?code=:code`, but only for known bot user
agents (facebookexternalhit, Twitterbot, Slackbot, WhatsApp, ...). People get
the normal app. `api/og/round.js` reads `get_public_round` over the Supabase
REST API and answers with Open Graph and Twitter tags for that round. On any
problem it falls back to the generic Dogleg preview, always with status 200.
The pure helpers are in `api/_lib/roundPreview.js`. Its course-name rules copy
`src/utils/courseNameUtils.js`, so keep the two in step. Invite links
(`/join/:username` and the short `/j/:username/:code`) get the same bot
rule, to `api/og/invite.js`, which never reads the database (the rewrite
passes the `/j` code too: code `r` from 1 Dec to 15 Jan, judged in New York
time, gets "@{username}'s {year} in golf", the film line and
`/og-recap-v2.png` (the Daylight art; the first look's `/og-recap.png`
stays in `public/` for previews made with it), kept by the edge
(`s-maxage`) for a day, or for an hour when the season starts or ends
within the next 24 hours (`previewCacheSeconds`); everything else is byte
for byte the invite preview, kept for a day. Chat apps keep their own
copies of a preview as long as they like: a message already sent keeps
the preview it was sent with). Claim links
(`/c/:token`) go to `api/og/claim.js` (helpers in `api/_lib/claimPreview.js`,
which reuses `roundPreview.js`'s `renderPage` and its escaping): it calls
`get_public_claim` with the token only (never `p_count_open`, so a preview
never counts as an open), always uses the stock `/og-image.png`, never
shows a score or any name but a per-name link's own, and is cached for 60
seconds (both found and unavailable) so the kill switch reaches previews
quickly. All of them send `X-Robots-Tag: noindex` on those paths. Preview URLs use `www.dogleg.io`
(a bare `dogleg.io` Host becomes `www`), like `index.html`'s `og:url`.

## Where golfers come from

"Step 1a" of growth (November 2026): every sign-up records where it came
from. Database side: `database/growth_tracking.sql` (after
`social_growth.sql`; its README section has the checks and rollback).
Until that file is pasted, every new call fails as a missing function and
the app behaves exactly as before.

- **One address.** Links made for sharing use `https://www.dogleg.io`
  (`utils/siteUrl.js` `shareOrigin()`); off dogleg.io (localhost, a Vercel
  preview) they use the current origin. Share IMAGES print
  `www.dogleg.io/...` (`PRINTED_SITE`), since people type them by hand.
- **Invite channels.** `buildInviteUrl(username, channel)` makes
  `/join/<username>?ch=<channel>`; the channel must be one of
  `INVITE_CHANNELS` in `utils/invite.js` (welcome, profile, search, feed,
  card, recap, partner, share, postround, crew (reserved), newsletter,
  claim (the claim page's "See the round" link)), else
  it is left out. The same list is in `growth_tracking.sql`
  (`dogleg_invite_channel` and two CHECKs): change them together. Every
  `InviteButton` passes `channel` (Welcome: welcome; Profile: profile;
  Find golfers: search; Feed empty state and Getting started: feed; the
  card's Bring a Friend hole and the Monday reveal share: card; year in
  review: recap; "Who'd you play with?": partner; ShareModal: share;
  PostRoundModal: postround). `InviteButton` and the reveal's "Share my
  link" share the link alone (`navigator.share({ url })`, no title or
  text: the founder's link-only rule, Dec 3 2026). The pending invite is `{ username, channel,
  savedAt }`; `InvitePage` reads `?ch` (or the `/j` code) and drops
  anything not on the list. `applyPendingInvite` sends it as
  `accept_invite(username, channel)` and falls back to the one-part call
  while the two-part one is missing. (The two-part version has no default
  on purpose: a default would make the one-part call ambiguous.)
- **Short printed link.** `/j/<username>/<code>` (`SHORT_CHANNEL_CODES`:
  `r` = recap, `c` = card), `printedInviteLink()`. The year-in-review
  image prints `www.dogleg.io/j/<username>/r`. The Weekly Card's reveal
  share is text only, so `c` isn't printed anywhere yet. `AuthScreen` treats
  `/j/...` like `/join/...`; `InvitePage` sends sign-ups on as
  `from: /join/<username>`.
- **Shared rounds credit the sharer.** `buildRoundShareUrl(round, { via,
  channel })` makes `/rounds/<code>?via=<sharer>&ch=share` (ShareModal and
  the post-round picture's Share and Copy link;
  the partner picker's round link uses `ch=partner`). `via` is whoever taps
  Share, not always the owner. On the public round page a valid `?via`
  saves a pending invite for the sharer (`SingleRound.js`, marked
  `from: 'round'`), so signing up from there follows them even without a
  tap. Unlike an invite link, `applyPendingInvite` just drops such an invite
  for an account made before it was saved (an existing golfer logging in
  there; `user.created_at` vs `savedAt`, one hour of clock leeway,
  `CLOCK_GRACE_MS`). The round's share image prints
  `printedRoundLink(round)` (`www.dogleg.io/rounds/<code>`); short codes are
  upper case, so `SingleRound` retries a code typed in lower case in upper
  case when it finds nothing (`upperCaseRetryCode`).
- **Invites survive confirming email elsewhere.** `AuthContext.signUp`
  adds `signupTrackingMetadata()` to the sign-up details (user metadata):
  `invited_by`, `invite_channel`, `first_visit`, and since December 2026
  `pending_claim` and `pending_action` (see [Claim your
  round](#claim-your-round)); the form's own fields win. When a signed-in browser has no pending invite, `applyPendingInvite`
  calls `claim_signup_invite()` (only if the metadata holds a valid
  username that isn't yours, once per user per browser:
  `dogleg_signup_invite_claimed:<id>`). The database applies accept_invite's
  rules from the caller's OWN `raw_user_meta_data`, treats it as untrusted,
  answers `expired` after 30 days, and does nothing once a referral exists
  (so an unfollow sticks). Google sign-in needs none of this: same browser.
- **The first-visit record** (`utils/firstVisit.js`, captured once from
  `src/index.js` before anything changes the address; key
  `dogleg_first_visit`): `utm_source/medium/campaign/term/content` (trimmed,
  100 characters), `ad_click` (gclid/gbraid/wbraid present: a boolean, never
  the id), `referrer_host` (name only, never our own sites or the Supabase
  host), `landing_path` (no query), and the friend tags `inviter`,
  `channel`, `via_round_code` (from `/join`, `/j` or `/rounds/<code>?via=`).
  A claim link landing (`/c/<token>`) is stored as just `/c`: the token
  never goes into the record.
  Nothing at all is `source: 'direct'`. A page opened by a sign-in redirect
  (`?code=`, `#access_token=`) is not captured.
- **Consent.** Analytics turned off on the Privacy page, or a visitor in the
  EEA/UK/CH: only the friend tags are kept (`eu_limited: true`). Location
  comes from `api/geo.js` (`{ eea }` from `x-vercel-ip-country`; no IP, no
  logging, `no-store`); no answer, an error or localhost counts as EEA. The
  record is saved limited first and filled in only after `/api/geo` says
  otherwise. Turning analytics off later trims it (`limitSavedFirstVisit`,
  Privacy page) and limits what is sent, but doesn't change a row already
  stored (the Privacy Policy says so). `api/_lib/geo.js`'s country list
  is the same as Consent Mode's region list in `index.html` (EEA, UK, CH,
  plus the EU places with their own country codes: GF, GP, MQ, RE, YT, MF,
  AX); `api/_lib/geo.test.js` checks the two match.
- **Stored once.** After sign-in with a profile, `AuthContext` calls
  `sendSignupAttribution` → `record_signup_attribution(record)` (the
  metadata copy first, else this browser's), only for accounts under 14
  days old. This browser's record is used only if it was saved before the
  account was made (`SIGNUP_CLOCK_GRACE_MS`, one hour of clock leeway); one
  saved later (a golfer from before opening the app, or a second device) is
  dropped, never sent. After a final answer the local record becomes `{
  savedAt, sent: true }`, the golfer is marked done in this browser
  (`dogleg_first_visit_sent:<id>`, per golfer, so a shared browser still
  sends a new golfer's metadata copy), and the metadata copy is removed
  (`growthService.forgetSignupFirstVisit`: `updateUser({ data: {
  first_visit: null } })`, best effort; `invited_by` stays). The
  database re-checks every field (types, allow-lists, lengths, host and path
  shapes), works out `source` itself (round, invite, ad, campaign, website,
  direct, or unknown for a limited record without friend tags), keeps only
  friend tags on `eu_limited` rows (a CHECK enforces it), refuses accounts
  over 14 days, and writes `signup_attribution` once (RLS on, no grants:
  admins read it in the SQL editor). Golfers from before have no row.
- **Google Ads.** `utils/adsConversion.js`: the sign-up conversion, and
  `trackFirstRoundIfFirst` (called by `ScoreEntry` after a save, and by
  `RecentRounds` after each round it saves; a round with the `first_round`
  badge, once per golfer per browser). Its label
  `FIRST_ROUND_CONVERSION` is the live "First round" action, which is
  SECONDARY (observe only; Sign-up stays the only primary goal). An empty
  label switches it off. Consent Mode applies to both. The ads side's rules
  and the working agreement with the ads session are in
  `docs/google_ads.md` ("App <-> Ads alignment"): tell the ads session
  before changing the landing page, sign-up flow, URLs or these calls.

## Handicap calculator and recent rounds

December 2026 (growth plan; ships after the founder approves the Privacy
Policy wording). Database: `database/handicap_page.sql`, pasted last (its
README section has the order, checks and rollback; it also adds the
missing index on `tees.course_id`). Until it is in, `/handicap` says
"coming soon" and "Add your recent rounds" is hidden
(`checkHandicapPage()` in `services/handicapService.js` asks once per
page load with an empty list: 'ready', 'missing', or 'unreachable' for any
other failure. The calculator shows "coming soon" only on 'missing'; the
entry points to "Add your recent rounds" (`isHandicapPageReady()`) only
show on 'ready').

**One Save after sign-up.** On a visit to "Add your recent rounds" that
opens with rounds from the calculator, every round is a row in the form
whatever its date, one tap on Save saves them all, and the same screen
shows the handicap. Before, a calculator round played in the last 8 days
was left out of that Save and listed apart with "Post with Add Round", a
second form; a new golfer could end one round short of the number the
calculator showed, and the round could be lost behind the welcome screens.
The bullets below describe the app with this change in: it is live since
2026-12-07 (PR #32; the founder approved the Privacy Policy wording,
section 1.5, on 2026-12-06). No database change: the Save is the same insert as before,
and the database has no rule against recent dates.

- **`/handicap`** (`pages/HandicapPage.js`): heading "Calculate your golf
  handicap", then a short top (the founder's ask, 2026-12-06, so the first
  round starts high on a phone's first screen): one line, `INTRO_LINE`
  ("Enter 3 to 5 recent rounds and get your handicap estimate. Free, no
  sign-up needed."; left out in "coming soon", where there is no form), and
  for signed-out visitors `APP_LINE` (what Dogleg is). Then rows
  (`components/handicap/RoundRows.js` with `CoursePicker.js`: course
  search, tees, date, gross score; 3 rows, up to 20; a course picked on one
  row is filled in on the untouched rows below and on added rows,
  `autoCourse`, which stay blank until a date or score goes in). The
  explanation of how a handicap is
  worked out, which used to sit under the heading, is the last thing on the
  page: a section with the h2 `HOW_HEADING` ("How a golf handicap is
  calculated") and the paragraphs of `HOW_TEXT`, below the calculator and
  the result, in every state (while the page is checking, "Loading..." is
  one screen tall so the section doesn't show under the heading and then
  jump down). Its numbers (best 8 of 20; minus 2.0 with 3 rounds, minus 1.0
  with 4) are the database's own: change `dogleg_index_from_diffs` and
  `dogleg_hcp_table` first. Every ad promise must stay on the page before a
  visitor calculates: the file's header and `docs/google_ads.md` ("Where
  the page shows each one") list where, and `HandicapPage.test.js` checks
  it. "Calculate my handicap" checks the rows
  (`utils/handicapRounds.js` `checkRows`: at least 3; 18-hole scores
  45-160, nines 25-90, the range the handicap rates) and calls
  `get_handicap_estimate`. The result: "Your handicap estimate: 14.2" with
  the label "WHS-style estimate, not an official Handicap Index" right next
  to it, "An official index comes from a golf association.", how it was
  worked out and a table of differentials (scrolled into view and
  focused). The note under "Save these" (`saveNote`) is the same whatever
  the rounds' dates. Signed out: "Free account. Your handicap updates
  itself every time you post a round. These rounds are saved only when you
  tap Save after signing in." Signed in: "These rounds are saved only when
  you tap Save on the next screen." It no longer has a sentence about
  rounds from the last 8 days and Add Round. Copy rules
  (`docs/google_ads.md`): never "official handicap", "USGA" or "GHIN" as a
  claim. It sets `document.title` ("Golf Handicap Calculator (Free) |
  Dogleg") and the meta description while open, and never changes the
  address (gclid and utm tags stay for gtag and the first-visit record,
  which notes `landing_path: '/handicap'`). `vercel.json` sends it no
  noindex (`api/_lib/handicapPage.test.js`).
- **The Date box in the rows** (`RoundRows.js`, used by `/handicap` and
  "Add your recent rounds"; 2026-12-06). On an iPhone the empty Date box
  was drawn wider than its half of the row and ran into the Score box:
  iPhone Safari sizes a date box its own way (wider than `w-full`) unless
  the box's built-in look is switched off. The box therefore carries
  `supports-[-webkit-touch-callout:none]:appearance-none` (off on iPhone
  and iPad only, so Android and desktop look as before), a fixed height
  shared with the Score box (`h-[46px]`; an empty date box with its look
  off can collapse on iPhone), `align-top`, `overflow-hidden
  whitespace-nowrap` (a long date is cut off inside its box, never drawn
  over the Score box) and `max-[359px]:px-1` (less side padding on the
  narrowest phones). The comment at the top of `RoundRows.js` says what
  each is for. Tests can only check the classes are there
  (`HandicapPage.test.js`); the layout itself has to be looked at on a real
  iPhone. Add Round's date box (`ScoreEntry.js`) has plain
  `appearance-none` (everywhere, not only on iPhone) and a fixed height,
  and has had no such report. If the boxes still touch on an iPhone, the
  fallback is that plain `appearance-none` here too (`DATE_IPHONE_FIX` in
  `RoundRows.js`, and the matching line in `HandicapPage.test.js`).
- **The course search** (`CoursePicker.js` → `handicapService.searchCourses`
  → `search_courses_public(p_query, p_limit)`; the SQL is
  `dogleg_hcp_course_search` in `handicap_page.sql`, and the comment above
  it is the full rule list). The picker waits 300 ms after the last
  keystroke, asks for 20 and shows the first 8. Since 2026-12-05:
  - every typed word must be found somewhere in the club name, course
    name, city or state, in any order ("torrey pines south", "bethpage
    black", "papago phoenix", "papago az", "papago arizona", "pinehurst no.
    2"). Words of three letters or more match anywhere ("torr"); words of
    one or two letters must start a word or be the state ("portland or" is
    Oregon only; "we-ko-pa" does not find Weber Park in Skokie);
  - the little words golf, course, club, country, links, resort, gc, cc,
    the, at, of, and, no never rule a course out ("papago golf course"
    finds Papago Golf Club); typed alone they are searched normally. The
    last word, while it is the start of a little word, never empties the
    list: three letters or more ("cou") count as a little word, one or
    two ("c", "co") are searched like any word and only left out when no
    course has them ("bethpage black co" keeps Bethpage Black; "denver
    co" is Colorado);
  - apostrophes (straight, curly, backtick) are dropped and "&" is the
    word "and", in what is typed and in the names ("dyes valley" finds
    Dye’s Valley, "golf and country club" finds a Golf & Country Club); a
    name with an accent is lower-cased by the database's own rules, like
    the typed text ("île" finds Île);
  - the order, in eight rules: the typed text in one piece in club name,
    course name or city first (what the search found before 2026-12-05:
    "little club" starts with The Little Club, "kansas city" with the
    clubs of Kansas City); all words in the course's own name (its state
    code counts), then courses that needed their city, then their
    state's full name; the exact state code ("columbus in": Indiana
    before an Indian Springs in Columbus, Ohio; not among courses with
    every word in their own name, so "club de golf" is not Delaware);
    whole words ("bay hill" before "Bay Hills"); names that start with
    what was typed; courses that have the little words; A to Z by club
    (same name: the one in a typed city first); and inside a club the
    course that has a typed word, then number order (#2 before #10);
  - limits: 2-60 characters, 20 results by default and never more than
    25, `%` `_` `\` literal, never an error (all as before), and at most
    8 different words that have to be found (`search_words` in
    `dogleg_hcp_limits`; little words that may be missing don't count).
    Only the first 8,000 characters typed are read (`max_chars`), and
    the typed text is cleaned once per search;
  - not done: spelling correction, accents ("montreal" for "Montréal"),
    other spellings ("saint" for "St.", "bayhill" for "Bay Hill").
    "Unknown Course" (the course list's name for about 4,000 clubs' only
    course) is not searched.

  It is one `LANGUAGE sql STABLE` function that reads the course list once
  (on production, timed on 2026-12-06 by reading only: about 65 ms
  against about 105 for the old search; 150 to 195 ms, against about 110,
  when nearly every course matches, such as "go" or "golf c", because all
  courses found are put in order before the best 25 are kept; a
  signed-out caller's limit is 3 seconds); no index, no extension. A quick
  first pass (`loose`, the words anywhere in the lower-cased names) picks
  the candidates, and only those get their signs cleaned and the exact
  word-start check. Same name, parameters and JSON as before, so a change to it
  needs only `handicap_page.sql` pasted again, never a deploy. Tests:
  `database/tests/test_handicap_30_search.sql` (clubs and courses named as
  production has them, plus a few marked "Fixture"; a section for the
  order with every rule, one for typing a search letter by letter, one for
  22,500 courses). Measured on a copy of production's course list (22,587
  courses) before it went on the branch: typed as "club + course", "club +
  city" or "club, city, ST", the course meant was in the first 8 rows 97
  to 99 times in 100 (0 before), and 89 in 100 for "... golf course" in
  place of the club name's last word.
- **"Save these and keep it automatic"** keeps the rounds in localStorage
  (`dogleg_handicap_rounds`: `{ savedAt, rounds: [{ c, t, d, s, h }] }`, 30
  days) and opens sign-up (`/login`, `from: '/recent-rounds'`).
  `AuthContext.signUp` adds them to the sign-up details as
  `handicap_rounds` (like the invite), so they survive confirming the email
  in another browser. Untrusted: `cleanCarryRounds` drops anything odd, and
  the form looks up each course and tee again. Sign-out forgets the
  browser copy. `pendingCarryRounds` uses the sign-up details' copy
  (accounts under 30 days) unless the browser copy is newer (saved after
  the account was made). AuthContext removes a sign-up details' copy left
  on an account over 30 days old (`staleCarryMetadata`).
- **`/recent-rounds`** (`components/RecentRounds.js`): pre-filled from the
  account's `handicap_rounds` (accounts under 30 days) or the browser copy;
  else 3 empty rows. Saved only on Save, oldest first (same-day rounds in
  the order typed, `sortForSaving`), through `roundsService.saveRound` as
  Add Round's Quick Score does (a total only; a nine as the front nine),
  one id per row so a retry never doubles a round. Then
  `trackFirstRoundIfFirst` per round, `recent_rounds_saved`, and "Your
  handicap index: 14.2" (or "2 more rated rounds until your handicap
  index.", as after posting). Reached from the welcome screen and the
  Stats tab (while there is no handicap).
  - **The date rule for rounds typed there:** dates from 12 months ago to
    9 days ago (`latestRecentRoundDate`, `RECENT_MIN_DAYS_AGO`, by the
    earlier of the local and UTC date), so every round is "entered after
    the fact" by the database's rule (no notifications, never a Welcome
    Committee place) and older than anything the Weekly Card scores
    (`posted_within_days`, 8). A newer date is refused: "Played in the
    last 8 days? Post it with Add Round instead." (`rowError`). The grey
    note reads: "These are rounds from more than a week ago, saved by the
    date you played them, so nobody gets a notification. Played in the
    last 8 days? Post it with Add Round, like any new round."
  - **A visit that opens with calculator rounds** (`carried > 0`) takes
    any date up to today. It is one line, `const latest = carried > 0 ?
    today : latestRecentRoundDate()`, and that one value feeds the check
    at Save, the button's count and the date boxes. Every carried round
    is a row in the form, whatever its date, and one Save takes them all.
    A round the golfer adds by hand on that visit may be from the last 8
    days too. A date after today is still refused ("The date can't be in
    the future."). The grey note reads: "Rounds are saved by the date you
    played them. For a round from the last 8 days, golfers who follow you
    can get a notification, like any new round." It is on screen from
    the first time the form is drawn (`loadingCarry` starts true when
    calculator rounds are waiting), so the first note and blank rows
    that can be typed in never show for a moment first. The rule is lifted per visit, not per
    row: `rowError` and `RoundRows.js` (shared with `/handicap`) are
    unchanged. Clear sets `carried` back to 0, so the
    9-day rule and the first note come back. The year film's version of
    the page (`?from=recap`) does the same when the golfer brings
    calculator rounds.
  - **What a round from the last week then is to the database.** No
    database change was made, so a round played in the last 7 days and
    saved here is a fresh round, like one posted with Add Round: followers
    can be told (a friend hears from one golfer at most once in 12 hours,
    so one Save sends each of them at most one note), it can take one of a
    new golfer's three Welcome Committee places, and it counts on the
    Weekly Card. For a new golfer it is also their "first round" for the
    "posted their first round" welcome. That note is used up at this Save
    even when nobody follows them yet, and the next round they post is no
    longer announced as their first round. It goes out as an ordinary
    round, or as a big moment (a personal best and so on) if it is one.
    The days are counted from the server's UTC date on the day of the
    Save (`dogleg_round_backdated`). When the golfer's own date is a
    different one (for example evenings in the Americas, mornings in Asia
    and Australia), the line sits a day earlier or later on their calendar.
    By the UTC count, a round played exactly 8 days ago tells nobody but
    still counts on the Weekly Card. The app says "the last 8 days", and
    that must stay 8, not 7: for a golfer whose date is ahead of UTC, a
    round 8 days old on their calendar is 7 days old to the database and
    does notify.
  - A carried round already in the account (same course, date played and
    score) is left out (`alreadySaved`), so nothing is saved twice. The
    page asks the account when it opens.
  - **The check at Save (the same page open in a second tab).** A second
    tab still shows the calculator rounds after the first tab has saved
    them. So on every Save tap that still has a calculator round to send
    (a row with `carry` that is not in `nowSaved`), `save()` asks
    `alreadySaved` again. A row found there counts as saved and is not
    sent again. It asks after the page has saved rounds itself too: a
    Save that stopped part-way in one tab may have been finished in the
    other. The details that matter:
    - the ids of the rounds this page sent itself (`ownIds`) are left out
      of the comparison. So a retry after a lost reply still goes through
      `saveRound` (which knows its own id) and the first-round call still
      fires, and a row that reads the same as a round this page saved is
      not taken for it;
    - a row whose own round is in the account (the row was sent before,
      the round went in and only the reply was lost; `ownId`) is not
      matched to any other round. Its retry goes through `saveRound`, and
      another round that reads the same (the other tab's) is left for
      the other row. Without this rule, two rounds that read the same, a
      lost reply and a Save finished in the other tab ended with one of
      the two saved once too often;
    - the order of the list given to `alreadySaved`: the rounds left out
      when the page opened (`leftOutRef`), then the rows found already
      saved on an earlier tap (the rows in `elsewhereRef`), then the rows
      still to send. So one saved round is never matched to two carried
      ones. The rows this page saved itself are not in the list: their
      rounds are the ones left out by id;
    - rows typed by hand are not checked and cause no request, and a tap
      with no calculator round left to send asks nothing;
    - it fails open: if the check can't be read, the rounds still to send
      are sent.

    Rows found this way (`elsewhereRef`) are in the done card's count but
    not in `recent_rounds_saved`, which counts only the rounds the page
    sent and is not sent when that is none. Covered since the check runs
    on every such tap: a Save that stopped part-way in one tab after that
    tab had saved a round itself, was finished in the other tab, and is
    then tapped again in the first. The first tab asks again, finds the
    rest already saved and does not send it again. Not covered: a round
    whose course, date or score differs between the two tabs (changed in
    either one); rounds typed by hand; Save tapped in two tabs at the
    same moment; and a check that can't be read (the rounds are sent).
  - The carried copies shrink round by round (`removeFromBrowserCarry`,
    and one `updateUser` for the sign-up details): a round leaves both
    once it is saved (even if a later one fails) or found already saved;
    Clear empties both. Clear can't be tapped while a Save is running
    (the rounds would be saved all the same).
  - **After a full Save the order matters.** The handicap is read first
    (`countRatedRounds` and `loadProfile`). Only then is the sign-up
    details' copy emptied (`tidyAccountCarry`, an `updateUser`), and the
    done card waits for that, 3 seconds at most (`TIDY_WAIT_MS`,
    `atMost`). The wait is there so the welcome screens that come next
    don't read the old copy and say the rounds are "ready to save". The
    reason for the order: supabase-js runs `updateUser` under its sign-in
    lock, and every table read waits for that lock first. Started before
    the two reads, a slow update would hold them back for as long as it
    takes, and the 3 seconds would mean nothing. The update is started
    before the "is the page still open?" check on purpose, so it still
    goes out if the golfer has left. The comment in `save()` says the
    same. The tests use a stand-in for the database, so they pin the
    order of the calls, not the lock itself.
  - **The done card:** "3 rounds saved", "Your handicap index: 14.2"
    and "From here it's automatic: every round you post updates your
    handicap." On a visit with calculator rounds (`carried > 0`), when
    the account has more rated rounds than this page saved
    (`otherRounds`), one small line under the number: "Worked out from
    all your rounds on Dogleg, not only these." Without calculator rounds
    the card is as it was before.
  - **Add Round no longer gets rounds from here.** The amber "Post with
    Add Round" box and `isRecentlyPlayed` are gone. Add Round still reads
    the router state `recentRound` (`readRecentRound` in
    `CourseSearch.js`, ScoreEntry's prefill), for a golfer who is mid-way
    on the day the change goes live, and for tests. Removing that reader
    is a later tidy-up.
  - **Tests:** `RecentRounds.test.js` (the Save screen), `WelcomeFlow.test.js`
    (the last welcome screen) and `App.oneSave.test.js`, the only test
    that puts the Save and the welcome screens together (the real router,
    `ProtectedRoute`, `RecentRounds` and `WelcomeFlow`, with stand-ins for
    sign-in and the database).
- **Parity:** the estimate and the saved rounds give the same index for a
  golfer with no other rounds and no handicap of their own (the stats
  engine's own functions, the same order). A golfer with older rounds or a
  manual handicap sees the engine's real number after saving. The SQL
  test (`database/tests/test_handicap_10_estimate.sql`, section 8) now
  covers rounds from the last 8 days too: six rounds played 0, 1, 1, 7, 8
  and 8 days ago, two of them nine-hole rounds, and three rounds with one
  played 3 days ago.

## Claim your round

December 2026, merged as PR #23 and #24 (live once its SQL is pasted)
([growth_plan.md](growth_plan.md) section 6; 6.11 lists where the build
differs from the spec). Database: `database/claim_links.sql`, pasted
after the December `social_growth.sql`, `weekly_card.sql` and
`growth_tracking.sql`, and before loop 2's `first_round_notes.sql` (it checks; order, checks, kill switch and rollback
in [database/README.md](../database/README.md), "Claim your round"). Until
it is in, every new call fails as a missing function and the app behaves
exactly as before.

**The flow.** Mike saves "Jake" and "Dave" in "Who'd you play with?"
(`PartnerPicker`). `ClaimLinks` calls `get_my_claim_links(round)`, which
makes one group link (`round_claim_links`) and one link per name
(`round_partners.claim_token`) the first time. Mike shares
`www.dogleg.io/c/<token>` with `shareLinkOnly` (`navigator.share({ url })`
only, else the clipboard, else a box to copy by hand: never any text). Jake
opens `/c/<token>` (`ClaimPage`), which calls `get_public_claim(token,
p_count_open => true)`, picks his name, types his score and taps "Claim my
round". Signed in, `claim_partner_spot(token, row)` runs at once; signed
out, the claim is saved (below) and he signs in or up. Then the app opens
`/add?with=<Mike's round id>&claim=1` with `{ claimScore: 91 }` in the
history state (never in the address, so analytics never sees it);
`loadTaggedRound` builds the course, tees and date (Jake is now a tagged
golfer on Mike's round) and the score comes from that state. Nothing posts until Save Round; then the
usual `link_partner_round` sends Mike the one `partner_tag` ("jake logged
their score from your round: 91") and deletes Jake's `friend_round` /
`milestone` note about the same round. Dave can tap "Remove my name"
(`remove_partner_name`, no account needed).

**Database** (`claim_links.sql`; every function `SECURITY DEFINER`,
`search_path = public`):
- **Tables and columns.** `round_partners` + `claim_token` (12 characters
  from `abcdefghjkmnpqrstuvwxyz23456789`, about 59 bits, from
  `gen_random_uuid()` bytes; CHECK on the shape, unique), `first_opened_at`,
  `claimed_at`, `claimed_name` (the typed name that was claimed),
  `claim_followed_back` (the claim made the poster follow the claimer; no
  grant: the app can't read any of them).
  `round_claim_links(round_id PK, token, created_at, first_opened_at)` and
  `round_name_removals(round_id, name_lower, removed_at)` (that one is in
  `social_growth.sql`): RLS on, no grants. `notification_prefs(user_id,
  type, off, updated_at)`: a golfer can SELECT their own rows; writes only
  through `set_notification_pref`.
- **Switches:** `app_settings` key `claims` = `{"enabled": true,
  "mutual_follow": true, "count_on_weekly_card": false, "poster_name":
  "username"}`, written once (re-runs never touch it). Read by
  `dogleg_claims_on()`, `dogleg_claims_flag(key, default)`,
  `dogleg_claim_poster_name(profile)`, and by `weekly_card.sql`'s
  `dogleg_card_counts_referral(channel)` for hole 6. A typo never raises.
- **Which rounds:** `dogleg_claim_reason(round)` is NULL when a round's
  links work, else the first of `off` (kill switch), `unavailable`
  (hidden, no date, banned poster, no username), `private`, `old` (posted
  more than 7 days after play, by `dogleg_round_backdated`, or played 30+
  days ago).
- **`get_my_claim_links(p_round_id)`** (signed in, your own visible round,
  else 42501): `{ eligible, reason, group_token, group_opened, rows: [{
  row_id, name, token, opened, claimed_username, removed }] }`. Mints
  links only when eligible. `opened` = that name's OWN link was opened by
  someone (`group_opened` is the group link; the app shows "Group link
  opened" once and no per-name chip for names whose own link wasn't
  opened). Claimed rows have `name: null` and
  `claimed_username`; removed names have `row_id`/`token` null, the name in
  lower case and `removed: true`. Names saved together come back A to Z.
- **`get_public_claim(p_token, p_count_open default false)`** (anon and
  signed in; VOLATILE, so PostgREST must call it with POST, which
  `supabase.rpc` does): `{ status: 'ok', kind: 'group'|'name',
  mutual_follow, round: { code, place, played_on, tee_name, holes,
  score_min, score_max }, poster: { username, name, avatar_url, score },
  slots: [{ row_id, name }], claimed: [usernames], viewer: null | {
  is_poster, on_round } }`. Every failure is exactly `{"status":
  "unavailable"}`, and so is a link with nothing left on it (no slot and
  nobody claimed). Never another score, an account id, an email or a
  token. `p_count_open` stamps `first_opened_at` once, never for the
  poster.
- **`claim_partner_spot(p_token, p_row_id)`** (signed in): 42501 (signed
  out, banned, your own round), 22023 (no username), P0002 (link unusable,
  name not the link's, you took yourself off that round before, or the
  round's golfer took you off it after a claim: `round_claim_blocks`), else
  `{ status: 'already_claimed', claimed_username }`, `{ status: 'on_round'
  }`, `{ status: 'daily_cap' }` (5 claims in 24 hours already: claimed rows plus
  `round_claim_blocks` rows created in the last 24 hours), or `{ status:
  'claimed', already, round_id, code, poster: { username, name },
  new_account, referral }`. A per-golfer advisory lock, the round `FOR
  SHARE` and the row `FOR UPDATE`: of two simultaneous claims one wins; a
  retry by the same golfer answers `already: true`. Effects: the row
  becomes the golfer (`partner_name` NULL and kept in `claimed_name`,
  token kept), follows (both ways
  unless `mutual_follow` is off), the follow notes it caused and any
  `invite_joined` from the claimer (last day) are deleted, and an account
  30 days old or newer gets a `referrals` row with channel `claim`. Only
  this writes that channel: `dogleg_invite_channel` leaves `claim` out, so
  `accept_invite` and `signup_attribution` never store it, and the
  scoreboard's claim counts are real claims. **No notification of any
  kind.**
- **`claim_signup_claim()`** (signed in): the same from the sign-up details'
  `pending_claim { token, row_id, score }` (untrusted, re-checked), then
  removes it there (inside its own error guard; the app removes it too).
  Answers `none`, `expired` (account over 30 days), `unavailable`, or the
  claim's answer, always with `score`.
- **`remove_partner_name(p_token, p_row_id)`** (anon too): `{ status:
  'removed' | 'unavailable' }`; deletes the row and records the name in
  `round_name_removals`, so `set_round_partners` never puts it back.
- **`set_notification_pref(p_type, p_on)`** (signed in): `{ off: [types] }`.
  Types: the known notification types plus `all`; 22023 for anything else.
- **Enforced for every notification:** a BEFORE INSERT trigger on
  `notifications` (`trg_dogleg_notification_prefs` →
  `dogleg_notification_allowed()`) skips a switched-off type (or
  everything, with `all`), whatever writes it (`create_notification`,
  `dogleg_notify`, `dogleg_round_social`, direct inserts). It never raises.
  `dogleg_notify` now returns whether a row was really written.
- **Claims survive an out-of-date partner list** (`social_growth.sql`):
  when `set_round_partners` gets a typed name equal (any case) to a
  claimed row's `claimed_name` (read through `to_jsonb`, so it works
  before `claim_links.sql`), it keeps that golfer row (token, claim,
  `partner_round_id`) and drops the name. Not when the list also has that
  golfer's id (then the name is a second friend and is added), nor when
  the golfer is in the new optional `p_dropped uuid[]` (the golfers the
  app showed and the user took off in this edit: "remove @eve, type Jake
  again" is one save). A list with neither the golfer nor the name still
  takes them off. The 7-partner limit counts them once. The file drops
  the old three-part `set_round_partners(uuid, uuid[], text[])` before
  creating the four-part one (two versions would make PostgREST's call
  ambiguous); the grant is on `(uuid, uuid[], text[], uuid[])`.
- **Taking a claimer off** (`social_growth.sql`): when `set_round_partners`
  deletes a golfer row that had `claimed_at`, it records `(round_id,
  partner_id)` in `round_claim_blocks` (RLS on, no grants, ids only);
  `dogleg_claim_spot` refuses that golfer on that round (P0002), so the
  same group link can't put them back or force the mutual follow again.
  Only claims are blocked: the round's golfer can still tag them.
  `remove_me_from_round` on a claimed row also records the `claimed_name`
  in `round_name_removals` (like "Remove my name") and writes
  `round_claim_blocks` too (so it counts toward the daily cap). Both paths
  then call `dogleg_undo_claim_follow(poster, claimer, claimed_at)` when
  the row had `claim_followed_back`: if the claimer is still on another of
  the poster's rounds the follow stays (and a remaining claimed row takes
  over the flag); otherwise poster -> claimer is deleted unless the
  follow's `created_at` is after the claim (the poster followed again
  himself). Both paths, and `dogleg_claim_spot`, take the per-claimer
  advisory lock (`hashtextextended('dogleg_claim:' || claimer, 0)`;
  `set_round_partners` takes it for the round's claimers, sorted, before
  the round's `FOR UPDATE`).
- **The 7-day rule** (`social_growth.sql`): `set_round_partners` and
  `link_partner_round` send `partner_tag` only for a round played in the
  last 7 days and posted within 7 days of play (tagging and linking still
  happen). When "logged their score" really goes out, the duplicate
  `friend_round` / `milestone` note about that round is deleted (so a
  golfer who muted Playing partners keeps the friend_round).
- **Locking:** internal helpers are `dogleg_*` with no grants. No public
  RPC is named `dogleg_*`: a re-run of `security_hardening.sql` revokes
  every `dogleg_*` function.

**Frontend:**
- `services/claimService.js`: the RPC wrappers (`getPublicClaim`,
  `getMyClaimLinks`, `claimSpot`, `claimSignupClaim`, `removeName`,
  `forgetSignupClaim`, `claimsInstalled`) and defensive normalizers. Each
  resolves `{ data, error }` and never throws; `error.missing` (PGRST202,
  42883, 404, 42P01, PGRST205) is remembered until reload. The database's
  own message is shown only for P0002, 42501 and 22023. `claimsInstalled()`
  asks `get_public_claim('')` once per page load. What the page load knows
  so far (true / false / null) is in `utils/claimsInstalled.js`
  (`claimsKnownInstalled()`, no imports, so boot-time code can read it).
- **Pending claim** (`utils/pendingClaim.js`): localStorage
  `dogleg_pending_claim` = `{ token, rowId, score, poster, savedAt }`, 30
  days, one at a time, every access in try/catch. Applied only when armed
  in this tab (sessionStorage `dogleg_pending_claim_armed`, set by the
  claim page before Google sign-in and by `AuthScreen` on submit) or when
  the account was made after it was saved, so another person signing in on
  a shared computer never gets it (and the "made after" rule only covers an
  account made within a day of saving). Closing the sign-up sheet and signing
  out forget it. An email sign-up also carries `pending_claim` in the
  sign-up details (`signupTrackingMetadata`), applied by
  `claim_signup_claim` in another browser, but only a claim saved in the
  last day (`pendingClaimForSignup`, the same day as the local rule; the
  database only checks the account's age). The token lives in
  `utils/claimToken.js` so boot-time code doesn't load the Supabase client.
- `components/usePendingClaim.js`: the app shell's hook (called **before**
  the invite hook, so it can hold back a pending invite from the same
  poster, who is credited once, by the claim; when the claim doesn't go
  through, the invite is put back exactly as saved and applied with
  `applyPendingInvite`). The claim page no longer clears that invite; an
  email sign-up leaves it out of the sign-up details only while a claim
  from the same poster goes with it. It applies the claim, opens Add
  Round, and shows a toast for `already_claimed`, `on_round`, `daily_cap`,
  `banned`, `unavailable`/`expired` or a failure (your own round: no
  toast). The score travels as `{ claimScore }` history state, never in
  the address. `ClaimPage` shows "Saving your
  round…" meanwhile and listens for `dogleg:pending-claim-done`.
- `ClaimPage.js` (`/c/:token`): states loading, unavailable, pick your
  name, per-name intro, score (limits from the reply), sign-up sheet ("Already
  on Dogleg? Sign in" first; Google hidden inside Instagram, Facebook,
  Messenger, TikTok and WhatsApp, `utils/inAppBrowser.js`, with the line
  "Signed up with Google? Open this page in Safari or Chrome (in most apps:
  tap ••• and choose Open in browser)."; where the Google button shows,
  the Google line sits under the three buttons and above "Not now", see
  the next bullet; a "Not now" button closes it), poster view (the group link: share
  it to the group chat; a name's own link: "This is Jake's own link. Send
  it to Jake." / "Send Jake this link"; with nothing left to claim, the
  claimed list), already on this round (plus "To log your score from it,
  tap See the round."), a banned account's "This account can't claim
  rounds", already
  claimed, all claimed, daily cap, Remove my name (confirm, done). "See the
  round" goes to `/rounds/<code>?via=<poster>&ch=partner` (never `claim`).
  The open and `claim_page_view` count once per link per page load (signing
  in swaps the shell and shows the page again).
- **"Continue with Google": the line that goes with it, and in-app
  browsers** (part of the sign-up screen fixes; their status is in
  [Loop 2, part B](#loop-2-tagging-in-add-round-the-sign-up-code-first-round-notes-the-share-picture)).
  - **The Google line** (`components/auth/GoogleTermsNote.js`): "By
    continuing with Google, you confirm you are at least 13 years old and
    agree to the Terms of Service and Privacy Policy." The two names are
    links to `/terms` and `/privacy` (new tab), underlined and in the
    darker green (`text-green-700 underline`), because the line is small
    and a phone has no pointer to show that they can be tapped. (The tick
    box's own two links keep their older look.) It is a plain line, with
    nothing to tick and nothing stored, so Google still starts with one
    tap. It says what the email form's tick box says; a Google sign-up
    has no box. One component, used right under the Google button on
    `/login` (sign-in and sign-up forms) and under the buttons of the
    claim sheet, so the words can't drift apart. It must not contain the
    words "I am at least 13 years old": tests find the tick box by them.
  - **`/login` inside those five apps' browsers** (`hideGoogle` in
    `AuthScreen.js`, read once from `isInAppBrowser()`): no Google
    button, no "Or continue with email" divider and no Google line,
    whichever page the golfer came from. (Before, only from a claim
    link, an invite link or a friend's year film.) One line, `googleHint`,
    says how to get Google back:
    - from a claim link, on both forms: "Signed up with Google? Go back
      to the claim link and open it in Safari or Chrome (in most apps:
      tap ••• and choose Open in browser).";
    - from an invite link, a friend's year film
      (`/recent-rounds?from=recap`) or a shared round (`/rounds/…`):
      "Signed up with Google? Go back to the link and open it in Safari
      or Chrome (…)" when signing in and "Want to use Google? Go back to
      the link and open it in Safari or Chrome (…)" when signing up;
    - from anywhere else (the home page, the calculator, a bare
      `/login`): the sign-in form says "Signed up with Google? Open this
      page in Safari or Chrome (…)", and when calculator rounds are
      waiting it adds "Your calculator rounds stay in this browser, so
      they won't be waiting there."; the sign-up form says nothing about
      Google (email is the way in there, and it keeps what this browser
      is holding).
  - Every other browser keeps the Google button and shows no such line.
    The list of apps in `utils/inAppBrowser.js` is unchanged.
- `ClaimLinks.js` inside `PartnerPicker`: the hint, "Send to the group
  chat", "Or send one person their own link", `{name}'s link`, and a chip
  per name ("Opened" = that name's own link; "Group link opened" once;
  "{Name}'s name was removed from this round"). Before the SQL exists it
  shows the old "Send Jake this round" (with its canned text) unchanged,
  and also while the first answer is pending or failed in a page load
  where no claim call has worked yet (PartnerPicker asks
  `claimsInstalled()` on mount so that is usually known). Re-read after each save and when the
  page becomes visible again (the poster back from the group chat); the
  picker then also re-reads the partners so a name claimed meanwhile is a
  golfer chip and a re-save keeps them.
- `TagGroupSheet.js`: "👥 Tag your group" in your own card's menu (only
  once `claimsInstalled()`, through `useClaimsInstalled.js`; under the old
  SQL, tagging an old round there would still notify). `RoundCard` loads
  it with `React.lazy` inside `OptionalChunk.js` (Suspense with no
  fallback, and an error guard that closes the sheet if the download
  fails), so the picker isn't in the first download. `PartnerPicker`
  sends the golfers taken off since the last save as `droppedIds`
  (`p_dropped`) unless the page load knows claims are missing;
  `partnersService.setRoundPartners` retries without them if the database
  answers "missing" (without marking partners missing).
- `NotificationSettings.js` on Profile: the switches (Reactions, Comments,
  Replies and mentions → reply + mention, New followers → follow +
  invite_joined, Playing partners → partner_tag, Friends' rounds →
  friend_round + milestone, Mute all → all). Renders nothing until the
  first read succeeds (not while loading, not when the table is missing,
  and after a failed first read only when `claimsKnownInstalled()` is
  true). While Mute all is on, every other switch reads as off. Loaded
  lazily from `Profile` (inside `OptionalChunk`).
- `ProtectedRoute` holds the welcome screen back while a claim is under
  way; `CourseSearch` shows the claim banner, prefills the score and sends
  `claim_post_done` (also `{ existing: true }` when the claimer links a
  round they had already posted); `PostRoundModal` (`fromClaim`) offers "Played earlier
  this year? Add your recent rounds →" once that page is ready.
- **Pending reaction or comment through sign-up** (goes live with
  `claim_links.sql`: `signupTrackingMetadata` adds it only when
  `claimsKnownInstalled()` is true, and `AuthScreen` asks
  `claimsInstalled()` on mount when a tap is saved): an email sign-up also carries `pending_action`;
  `usePendingRoundAction` puts it back in the new browser (never armed, so
  the shell always asks "Send 🔥 to @mike?") and removes it from the
  sign-up details (`growthService.forgetSignupPendingAction`).

**Guardrails** (the founder's rules): shares send the link only; no
pre-written comments; no fake social proof or scarcity (the page shows only
real names and claims); no points to farm (claims don't count on hole 6 by
default, 5 claims a day); never a losing score (only the poster's own
score, never a claimer's; previews never show a score); no notification
floods (a claim adds none, the 7-day rule, dedup, the existing cap of 3
"played with you" a day, and every type can be switched off); never a
contact of a non-user (only the typed first name); the Privacy Policy
paragraph waits for the founder's approval. `trackSignUpIfNew` and gclid
handling are untouched.

**Metrics:** `database/scoreboard/claims.sql` (counts only, read-only; the
weekly run) for the funnel, K_claim and guardrails; Google Analytics events
for shares and page views (listed under
[Analytics and error reporting](#analytics-and-error-reporting)).

**Keep in step when changing:**
- the token alphabet: `src/utils/claimToken.js`, `api/_lib/claimPreview.js`
  and `claim_links.sql`;
- the notification types: `NOTIFICATION_PREF_TYPES`
  (`services/notificationsService.js`), the switches in
  `NotificationSettings.js`, the maps in `NotificationDropdown.js`
  (`NOTIFICATION_ICONS`, `FALLBACK_TEXT`, `STARTS_WITH_USERNAME`,
  `NO_ROUND_LINE`), the `notification_prefs` CHECK and
  `set_notification_pref` in `claim_links.sql`, `social_growth.sql`'s
  known types, and `first_round_notes.sql`'s PART 1 list (it refuses to run
  until `claim_links.sql` knows `invite_first_round`);
- the invite channels: `INVITE_CHANNELS` and the three lists in
  `growth_tracking.sql`.

**Tests:** `database/tests/test_claim_10..70_*.sql` (links, claims,
concurrency through `dblink`, partner rules, notification switches,
sign-up details, hole 6 and re-runs, taking a claimer off) and
`test_scoreboard_20_claims.sql`;
Jest files next to each component and util; `api/_lib/claimPreview.test.js`
and `vercelConfig.test.js` for the preview and the rewrite order.

## Loop 2: tagging in Add Round, the sign-up code, first-round notes, the share picture

December 2026, built in the worktree branch `loop2-work`, not merged
([growth_plan.md](growth_plan.md) section 2, loop 2; as built in 6.12).
Database: `database/first_round_notes.sql`, pasted after the latest
`claim_links.sql` and only after the app is merged (the merge puts the
Privacy Policy that describes the note live; order, checks, kill switch
and rollback in [database/README.md](../database/README.md), "First-round
notes"). Parts A, B and D need no new SQL.

**A. "Who'd you play with?" inside the score form.**
- `PartnerPicker` has a **pending mode** (`pending`, `value`, `onChange`,
  `locked`, `disabled`, `notice`) used by `ScoreEntry`, between the note
  and Save Round. It shares the chips, follower search and names UI with
  the saved mode (`PartnerControls` inside `PartnerPicker.js`), so the rules
  are the same (7 at most including `locked`, followers only, names cleaned
  and counted once). It reads `getRecentPartners(8)` (and followers on a
  search) and never writes; it renders nothing while the partners SQL is
  missing, and while `getRecentPartners` is on its way it already shows
  the heading, search and "+ Add a friend" (only the chips wait, so Save
  Round moves 40 px at most, not 200). `locked` is the tagger in a
  tag/claim flow ("@mike ✓"), never in `value`. Its ref has
  `commitDraft()`: ScoreEntry calls it on Save Round so a name still in the
  name box ("Add" not tapped) is added with the same rules and goes with
  the picks; it returns `null` (ScoreEntry stops the save) when that text
  `looksLikeContact`. The saved picker's `needsSave()`/`save()` include
  such a name too (Done / View round / "Save changes"); both take
  `{ draft: false }`, which `PostRoundModal.handleDismiss` and
  `TagGroupSheet.dismiss` pass, so Escape / a tap outside doesn't save a
  half-typed name. `PartnerControls` exposes
  `draftName()`/`clearDraft()`/`refuseDraft()`.
- Names only: `partnersService.looksLikeContact(name)` (an "@" inside a
  word, an "@" before a domain-like word as in "dave @ gmail.com", "at …
  dot …" or "at gmail.com" spelled out, "(at)"/"[at]"/"(dot)" and a
  full-width "＠" read as at/dot/@ first, or 7+ digits; "Dave @ work" and
  "Dave @ St. Andrews" pass; a heuristic) makes `withName` refuse it; "Add", the search's
  "Add … by name" (hidden for such text) and Save Round show
  `CONTACT_NOT_NAME` ("Just their name, please (no email or phone
  number)."). In the saved picker, Done refuses such a draft once and the
  second tap leaves without it. `PartnerControls` gives the name box a red
  border while that message shows and scrolls the message into view
  (`block: 'nearest'`) 350 ms after it appears (after the keyboard). Not enforced in SQL (`set_round_partners`
  lives in `social_growth.sql`; a re-paste of it was avoided).
- The search box and the name box are `text-base` (16 px: iPhone Safari
  zooms into smaller inputs); the search results call
  `scrollIntoView({ block: 'nearest' })` when they open.
- `ScoreEntry` calls `onComplete(row, { partners })` (second argument new),
  also after "Post without photo". A date more than 7 days before today's
  UTC date (`postedTooLateToNotify`, the same sum as
  `dogleg_round_backdated` at save time) shows "Played a week or more
  ago, so tagging won't notify anyone." (a hint; the database's 7-day rule
  is the real one).
- `CourseSearch.savePicks` saves them right after the round (after
  `link_partner_round` in a tag/claim flow, worked or not) through
  `partnersService.addRoundPartners(roundId, { partnerIds, names },
  { stopped })`: it reads the round's partners, puts the picks after them
  (trimmed to 7, no write if nothing is new) and calls
  `set_round_partners` with the whole list, because that function
  **replaces** the list. One retry after 2 s unless the error is
  `missing` or 22023/42501/P0002. Each try is raced against
  `PICKS_ATTEMPT_MS` (10 s; supabase-js has no time limit): a try that
  runs out counts as `{ code: 'timeout' }` (retryable), and its
  `stopped()` then answers true, so its late read never writes. The wait
  for `after` (the link) is raced too, but if the link hasn't answered in
  10 s nothing is read or written at all (`failed`, `timeout`): a list
  read before the link commits lacks the friend it tags back, and
  `set_round_partners` would delete that row and their partner_tag note.
  So `done` always settles (about 22 s at worst, 10 s when the link
  stalls, 32 s when the link answers just in time and the tries then
  stall). State `picksSave`
  (`saving`/`saved`/`failed`/`missing`, with a `done` promise) goes to
  `PostRoundModal` as `pendingPartners`; `partnersReady` is false while it
  saves. CourseSearch does this (not the modal) because it outlives the
  modal, so a quick Done never loses the picks (and a Done after a
  failed save waits for the picker to have them; see below).
- `PostRoundModal` shows "Saving who you played with…" meanwhile, then the
  saved picker with `announceSaved` ("✓ Saved.") and the names' claim links
  (`ClaimLinks`) at once; on `failed`, the picker gets `retryPicks` and
  `retryError` (the picks shown unsaved with the reason and "Try again";
  Done / View round try once more). Until the picker has read the round
  (`pickerRead`, from the saved picker's `onReadState('loading' | 'ready'
  | 'hidden')`, reported from a layout effect after its
  `useImperativeHandle`, and 'loading' again on unmount), `failed` shows
  "Who you played with isn't saved yet. Waiting for a connection…"
  instead (the link hasn't answered, so `partnersReady` is false, or the
  read is slow); `failed` with `pickerRead === 'hidden'` shows "We
  couldn't save who you played with." (the picks are lost). `leave()`
  with `failed` and `pickerRead` still 'loading' waits for the read
  (`whenPickerRead(CLOSE_WAIT_MS)`, via `savePicksOnceRead`), then saves
  through the picker's `needsSave()` / `save()`; 'hidden' stays once (the
  line says why); still 'loading' after 5 s stays once with
  `unreadPicksNote` ("Tap Done again to leave without saving who you
  played with.", near the button tapped), and the next tap leaves without
  waiting. When `leave()` was waiting for a running save that failed
  (`picksSettled`), it also waits up to `CLOSE_WAIT_MS` for the read (so
  the note doesn't flash before a quick read) and then stays: the picker
  shows the picks with "Try again", or the note if it still hasn't read.
  The read arriving clears the note. `dismissedRef`: Escape
  or a tap outside while `leave()` (or `openShare`) is still waiting makes
  it go nowhere afterwards (no `navigate` from a closed screen). `leave()` waits for a running save
  (bounded by `PICKS_ATTEMPT_MS` above), and so does `handleDismiss`
  (Escape / backdrop, `leaving = 'close'`), but for `CLOSE_WAIT_MS` (5 s)
  at most: it stays if the save failed within that time (the picker shows
  "Try again"), and otherwise closes (once the save worked, or when the
  timer runs out; a `settled` flag stops a second `onClose`). While
  closing waits, "Saving who you played with…" shows under the hero
  (the one in the partners area is hidden), Done reads "Saving…", and the
  hero's Share / Save image / Copy link stay enabled (`disabled={!!leaving
  && leaving !== 'close'}`; only the fallback Share button is off, via
  `fallbackDisabled`). A button under the picture's buttons ("Dave isn't
  on Dogleg yet: send their link ↓"; two or three names joined, then "N
  friends") scrolls to `[data-claim-links]` (the wrapper around
  `ClaimLinks` in the saved picker). It shows only when the form's picks
  are `saved` (or `failed` and then saved by the picker, `picksHandled`),
  the round can have claim links (not private, not
  `postedTooLateToNotify`), and `ClaimLinks` reports `'links'` through
  `onClaimState(kind, openNames)` (passed through `PartnerPicker`;
  `claimStateOf` in `ClaimLinks.js`: `'links'` with the names that have an
  open link, `'legacy'` for the old "Send Jake this round" buttons, else
  `'none'`, and `'none'` on unmount); the line lists only the form's names
  among those open names. So never with claims off/unavailable, before
  `claim_links.sql` (legacy buttons share written words), after a failed
  save not tried again, or for a name removed since.

**B. The 6-digit sign-up code.** `AuthContext.verifySignupCode(email,
code)` calls `supabase.auth.verifyOtp({ email, token, type: 'signup' })`
(digits only, trimmed email; never throws). After an email sign-up with no
session, `AuthScreen` swaps the form (and Google, the divider and the
bottom toggle) for the check-email panel: the kept green success text, "We
sent it to …" and "Not there? Check your spam or junk folder.", the line
above the panel reworded to "Confirm your email …" (see the list below),
the code box (no
placeholder digits; `inputMode="numeric"`,
`autoComplete="one-time-code"`, 6-10 digits, Confirm from 6), "Didn't get
it? Send it again" (see the sign-up screen fixes below), "Wrong email?
Start again" (disarms, empty form) and "Already confirmed? Sign in" (sign-in
with the email filled in). Nothing is disarmed when the code is tried, so
the armed claim or saved tap goes through in this tab. Focusing the code
box scrolls Confirm into view after 350 ms (the numeric keypad has no
return key); the three text buttons are `min-h-[44px]`. `trackSignUpIfNew`
and attribution run off the signed-in user as with the link. Errors map to
three fixed sentences (`describeSignupCodeError`: 429/`over_*` → too many
tries; 403/`otp_expired`/"expired|invalid" → didn't work; else → couldn't
check); Supabase's words never show. The didn't-work sentence now reads
"That code didn't work. Check the numbers and try again, or send the email
again below." (it ended "or tap the link in the email."). The message
(`#signup-code-error`, `role="alert"`) sits between the code box and
Confirm, the box gets `border-red-500` (and `focus:border-red-500`, so it
stays red under the focus ring) while it shows, and an effect on
`codeError` scrolls Confirm into view (`block: 'nearest'`), so the box,
the message and Confirm all stay above the keypad (Enter keeps the box
focused). Nothing is stored in the browser. Needs `{{ .Token }}` in the
Supabase "Confirm signup" email template. `mountedRef` is set to true on
mount (React's development double mount left it false).

The line above the panel, by where the golfer came from (`checkingEmail`
picks the "Confirm your email" form of each):
- a claim link with the round kept in this browser: "Confirm your email to
  save your round from @mike's scorecard. Nothing posts until you tap Save
  Round." (as before);
- an invite link: "@mike invited you. Confirm your email to follow them.",
  and from a friend's year film "Confirm your email to make your 2026
  film. You'll follow @mike." (as before);
- the calculator (new): "Confirm your email and your 3 rounds will be
  waiting. Nothing is saved until you tap Save.";
- a shared round (new): "Confirm your email to react and comment on this
  round.", or with a saved tap "Confirm your email to send your 🔥 to
  @mike." (`pendingActionAuthLine(action, 'confirm')` in
  `utils/pendingAction.js`);
- one line is not reworded: a claim link whose round this browser did not
  keep still reads "Create a free account to claim your round." (or "Sign
  in to claim your round.") above the panel.

**The sign-up screen fixes (December 2026).** Live since 2026-12-07
(PR #33). The founder asked for the sign-up screen to be fixed, and said
to go ahead and merge after being shown the Google line. Still with the
founder: their look at the email allowance of the sign-in service, the
note to the ads session, and the checks on a real phone
(`project_status.md`, the entry at the top). All of it is in
`components/auth/AuthScreen.js` unless said. No SQL, and nothing new is
tracked or stored.
- **It opens at the top.** The app changes page without reloading, and the
  browser keeps the scroll position of the page the golfer left. `/login`
  is outside the signed-in shell (whose own reset is in `AppShell.js`), so
  a golfer who tapped a button low on a long page, such as the
  calculator's "Save these and keep it automatic", landed part-way down
  the screen. Now a `useLayoutEffect` on `[authMode, checkingEmail]` calls
  `window.scrollTo(0, 0)` when the screen opens and on each change of
  form (Sign Up, Sign In, Forgot password?, Back to Sign In). It runs
  before the screen is drawn and never while they type. It only scrolls
  the window, so router state (`mode`, `from`) is untouched. Don't use
  `scrollIntoView` there: `AuthScreen.code.test.js` expects none when the
  panel opens.
- **The check-email panel is placed by its green box.** The logo and the
  lines under it stay above the panel, so the same effect lines the
  window up with the green box instead (`successRef`: the box's top, less
  16 px). This relies on `confirmEmail` and `success` being set in the
  same render.
- **Leaving after a sign-in starts the next page at the top.** `leave()`
  calls `window.scrollTo(0, 0)` and then `navigate(from, { replace: true
  })`; every handler that sends a golfer on uses it (a password sign-in,
  the code, a sign-up that needs no confirming, the phone form). A second
  layout effect does the same when `user` appears before the handler
  answers (the `<Navigate>` path). The shell's reset skips the Feed
  (`/`), where many sign-ins land, so this is needed.
- **The red message sits just above the button they tapped.** `errorBox`
  (`role="alert"`, `tabIndex={-1}`) is drawn inside each of the four forms
  right before its submit button; the one box above the Google button is
  gone. The words are unchanged. `setError` is now a wrapper that also
  counts (`errorCount`), so an effect on `[error, errorCount]` runs even
  when the same words are set again: it focuses the box (`preventScroll`)
  and calls `scrollIntoView({ block: 'center' })`. Moving focus off the
  text box should also put a phone's keyboard away; nobody has seen that
  on a real phone yet. `onChange={clearError}` on each `<form>` takes the
  message away at the first edit, so it never sits above the button after
  the mistake is fixed. Known: when the message goes, the form gets
  shorter by the height of the message, so what is on the screen slides
  down by that much. In the test browser the box they were typing in
  stayed on the screen at every size tried; nobody has seen it with a
  real keyboard up.
- **A sign-in before the email is confirmed.** `handleEmailSignIn` looks
  at the error with `isEmailNotConfirmed` (code `email_not_confirmed`, or
  "email not confirmed" in the message; the sign-in service gives that
  answer only when the password was right). Then there is no "Invalid
  email or password": `confirmEmail` is set to the typed address, the
  password box is emptied, nothing is disarmed, and the green box reads
  "Your email isn't confirmed yet. Tap the link in the email we sent you.
  Can't find it, or the link no longer works? Send it again below."
  (`NOT_CONFIRMED_YET`). `checkingEmail` is now true in sign-in mode too,
  so the sign-in form gives way to the same panel, and the code typed
  there signs them in in this tab with the claim or saved tap still
  armed. Every other sign-in failure still reads "Invalid email or
  password" and disarms. "Already confirmed? Sign in" (`signInInstead`)
  closes the panel itself, because the form does not change in this case;
  "Wrong email? Start again" (`startSignupAgain`) opens the sign-up form
  from here too, with the email and the passwords empty (anything they
  typed on that form earlier in the visit is still there). Known: on
  this path the line above the panel ("…your 3 rounds will be waiting",
  or the saved-tap line) holds in this browser. `signUp` puts calculator
  rounds and a saved tap into the account's sign-up details; `signIn` and
  `resendSignupEmail` add nothing. So for an account made before they
  were typed in, the email's link opened in another browser signs them
  in without them; the code typed here, or the link opened in this same
  browser, finds them. They stay in the first browser either way.
- **"Didn't get it? Send it again"** (`handleResend`): the first of the
  panel's three text buttons. It reads "Sending…" while it works, ignores
  a second tap, and is disabled while a code is being checked. It calls
  `AuthContext.resendSignupEmail(confirmEmail, from)`, which calls
  `supabase.auth.resend({ type: 'signup', email, options: {
  emailRedirectTo } })` with the return address built as `signUp` builds
  it (never throws). After a sign-up the new email's link opens the same
  page as the first one's. After a sign-in before confirming it opens the
  page they were heading for this time. One line under the button
  (`resendNote`, a paragraph with `aria-live="polite"` that is always on
  the page; green or red) says how it went:
  - for a minute after this screen's own sign-up or its own last send
    (`RESEND_HOLD_MS`, `lastSentAtRef`): "Too soon to send another email.
    Wait a minute, then try again." Nothing is asked for. (The app takes
    it that an address can be sent one email a minute. A sign-in before
    confirming does not start the minute, and neither does a send that
    failed.)
  - after a sign-up (`RESEND_ASKED`): "Asked for a new email. Use the
    newest one: older ones stop working. Still nothing? You may already
    have an account: sign in below."
  - after a sign-in before confirming (`RESEND_SENT`): "Sent. Use the
    newest email: older ones stop working."
  - Why two: the sign-in service answers the same whether or not it sent
    an email. After a sign-in the password was right, so the account is
    known to be waiting for its email, and "Sent." is true. After a
    sign-up the screen can't know, so that line is worded to be true
    either way and says what to do when nothing comes.
  - a refusal or a failure (`describeResendError`, exported): 429 or
    `over_*` with "after N seconds" in the message → the "Too soon…"
    line; any other 429 or `over_*` → "Can't send another email right
    now. Try again later."; anything else → "Couldn't send the email.
    Check your connection and try again." Supabase's words never show.

  When the line appears, an effect scrolls the three buttons into view
  (`panelButtonsRef`, `block: 'nearest'`), because the line can push
  "Already confirmed? Sign in" off a small screen. Tapping the button also
  takes away an old wrong-code message. It disarms nothing, stores
  nothing and sends no analytics event.

  A slow answer belongs to the panel it was asked on. `leavePanel()`, run
  by "Wrong email? Start again" and "Already confirmed? Sign in", adds one
  to `panelTurnRef` and clears the "Sending…" state. `handleResend` notes
  the number before it asks; if it has moved when the answer comes, the
  answer sets no line and starts no minute. So a panel opened afterwards
  (for another address, say) has a ready button and no line of its own
  until they tap.
- **The Google line and in-app browsers:** `GoogleTermsNote.js`,
  `hideGoogle` and `googleHint`, described under
  [Claim your round](#claim-your-round) (the bullet after `ClaimPage.js`).
- **Tests:** `AuthScreen.fixes.test.js` (grouped by what the golfer sees),
  `resendSignupEmail` in `AuthContext.test.js`, the Google line in
  `ClaimPage.test.js`, and one more wording in `pendingAction.test.js`.
  One older test was reversed on purpose (`AuthScreen.claim.test.js`,
  "inside Instagram from anywhere else"). The three older `AuthScreen`
  test files set `window.scrollTo = jest.fn()` first, because the test
  browser cannot scroll (its own `scrollTo` only logs "Not implemented").
- **Checked and not checked:** Jest, lint, the production build, and a
  walk in a test browser (Chromium at four phone sizes) against a
  stand-in for the database. Not checked: a real phone, Safari, a real
  on-screen keyboard, a real in-app browser, and the live sign-in service
  (how it answers a sign-in before confirming, and its email limits).

**C. `invite_first_round` ("your friend posted their first round").**
- `first_round_notes.sql`: AFTER INSERT trigger `trg_dogleg_round_social_invite`
  on `rounds` (its name sorts after `trg_dogleg_round_social`, so it fires
  second and sees that trigger's notes) runs
  `dogleg_invite_first_round_note()`: a `referrals` lookup first; then the
  switch (`app_settings` `first_round_notes`), once per invitee
  (`invite_first_round_notes`, ids only, RLS on, no grants); hidden or
  backdated rounds decide nothing. Outcomes: `not_first`, `private`,
  `banned`, `already_told` (the inviter already has a `friend_round`,
  `milestone` or `partner_tag` note from the invitee about that round),
  `capped` (5 `sent` per inviter per 24 h, advisory lock per inviter),
  `sent`, and `muted` when `dogleg_notify` declines (switched off). The
  whole body is wrapped so a problem only logs a WARNING. On a first paste
  the file locks `rounds` first (SHARE ROW EXCLUSIVE, 3 s timeout) before
  touching `notifications`, so it can't deadlock with a round being
  posted; a re-paste whose type CHECK already has the kind doesn't touch
  `notifications`, and a re-paste doesn't lock `invite_first_round_notes`
  either (its index and RLS are created only when missing: `CREATE INDEX
  IF NOT EXISTS` and `ENABLE ROW LEVEL SECURITY` lock the table even when
  there is nothing to do); every lock wait catches `lock_not_available` and
  `deadlock_detected`. A record is written the first time a fresh round of
  a referred golfer is checked while the switch is on: for a golfer who had
  posted before (before the paste, while switched off, or before the
  referral), that is their next fresh round, as `not_first`.
- "First round": no other visible round that wasn't backdated, and,
  once `rnd.created_at` is more than 30 days after `auth.users.created_at`,
  no other visible round at all (backdated rounds are set aside only in
  the first 30 days, as social_growth's welcome; a golfer with no rounds
  is told at any age).
- Dedup is "skip if they already heard" (`already_told`), plus `trg_dogleg_invite_note_take_back`
  (AFTER INSERT on `notifications` WHEN `type = 'partner_tag'`): a partner
  note from the invitee about that round (the form's tagging, the claim
  flow's "logged their score") deletes the first-round note. A golfer who
  switched off Playing partners keeps it (the prefs trigger skipped the
  partner note). Untagging later deletes the partner note and nothing
  brings the first-round note back.
- RESTRICTIVE policy `dogleg_invite_notifications_visible` hides it while
  the round is private/hidden or the invitee is banned.
- Frontend: `NOTIFICATION_PREF_TYPES`, the "Invited friends' first rounds"
  switch in `NotificationSettings` (hidden for the page load if saving it
  answers 22023, i.e. an older `claim_links.sql`;
  `resetNotificationSettingsForTests` resets that), and the
  `NotificationDropdown` maps (icon 🏌️, starts with the username, no
  "Course • score" line, taps to the round).

**D. The share picture up front.**
- `utils/roundShareImage.js` holds the drawing moved out of `ShareModal`
  (same picture: printed round link, "{username} posted a score", course,
  date/place, score, vs par, Dogleg Score, top badge, scorecard or tiles;
  never partner names), plus `makeRoundShareImage` (PNG blob + object URL,
  1080x1350), `imageFile`, `canShareImageFile`, `isAppleTouchDevice`,
  `shareImageWithLink` (`navigator.share({ files: [png], text: url })`, no
  title, no words), `saveImage` and `copyText`. Photo and logo load at
  once, with 4 s (default; the hero passes 1.5 s, then 6 s for a late
  photo; ShareModal 20 s) and 2 s limits; `makeRoundShareImage` also
  returns `photo` ('drawn', 'missing' or 'none'); no 2D canvas throws
  "Canvas unavailable".
- `components/RoundShareHero.js`, at the top of `PostRoundModal` under the
  Dogleg Score: a grey "Making your picture…" box, then the picture (4:5,
  `.round-share-hero` in `index.css`: at most `calc(40svh - 40px)` wide,
  `vh` where `svh` isn't supported, so Share and Save/Copy stay above the
  fold down to a 375x553 viewport) and the buttons: phones that can share
  files get Share, Save image and Copy link; others get Save image (a
  download) and Copy link; iPhones and in-app browsers (`isInAppBrowser`)
  without file sharing get Copy link and "Press and hold the picture to
  save it." Copy link is enabled while drawing. It draws after the screen
  paints, waits for the Dogleg Score (or 2 s, `PICTURE_WAIT_MS` in the
  modal), redraws when the score or a photo arrives (keeping the old
  picture) and once more for a photo that missed the 1.5 s wait, and a
  first draw that fails or takes over 8 s swaps in the old green Share
  button (`openShare` → `ShareModal`). The modal keeps that failure
  (`alreadyFailed` / `onFailed`), so closing the Share card doesn't draw or
  count `post_round_image` again, and the photo tile's hint then reads
  "Show your friends the course" (and a photo added shows as a
  `RoundPhoto`, as on master). `shareRound` is memoised. On iPhone, Save
  image is `saveImage({ apple: true })`: the share sheet with the file
  only, and `round_share { method: 'save_image' }` counts whatever app was
  picked there.
- `ShareModal` draws through the module (waiting up to 20 s for the
  photo); its "Share Image" now sends the same file + link with no words
  (`buildShareText` is gone), and is left out (with its hint line) when
  `previewUrl === 'error'`. "Copy for group chat" is unchanged.
- Private rounds: a new round can't be private (no control), and
  `ShareModal` has no private-round rule, so neither does the picture.

**Tests:** `database/tests/test_loop2_10..50_*.sql` (the note, dedup, caps
and switches, simultaneous posts through `dblink`, visibility, re-runs and
type lists); Jest: `PartnerPicker.test.js`, `ScoreEntry.test.js`,
`CourseSearch.picks.test.js`, `partnersService.test.js`,
`PostRoundModal.share.test.js`, `RoundShareHero.test.js`,
`utils/roundShareImage.test.js`, `ShareModal.test.js`,
`AuthScreen.code.test.js`, `AuthContext.test.js`,
`NotificationSettings.test.js`, `NotificationDropdown.test.js`,
`notificationsService.test.js`. In jsdom the canvas has no 2D context, so
PostRoundModal tests that don't mock `utils/roundShareImage` see the
fallback Share button (and print "Not implemented: getContext").

## Year in review (the film)

December 2026 ("Your 2026 film", year wrap v2), live since 2026-12-03
(PR #26) in its first look (dark green and cream, a serif face). The
founder's round-1 feedback (pacing, counts from 1, the map's camera, no
season print), the "Daylight" look they picked and the fixes from its
review (B2 as towers of rounds, one cover line, the short-phone band) and
the founder's **share-safe rule** of 2026-12-04 (lifted on 2026-12-05 for one film, below; history:
[project_status.md](project_status.md#the-share-safe-rule-founder-decision-2026-12-04))
were merged as PR #27 (`7b8eff8`, with the approved Privacy 3.6 wording,
`2bebcc4`) and are live since 2026-12-04 (status:
[project_status.md](project_status.md#year-film-founder-feedback-round-1-and-the-daylight-look-built-2026-12-03-live-since-2026-12-04)).
The fixes from the rule's seventh, eighth and ninth reviews (rounds 6
to 8: the tap-through cards only the golfer sees, the field inventory,
wording) and the founder's next changes of 2026-12-04, "film v2", shipped
together in PR #28 (`861bd90`) and are **live since 2026-12-04** (status:
[project_status.md](project_status.md#year-film-v2-photos-page-scorecard-marks-and-no-best-ball-card-live-2026-12-04)):
the "My year in photos" page, the best round's marks for bogeys too, and
no best-ball card. The new `year_wrap.sql` (each round's `photo`) was
applied right after the release.

**One film** (the founder's feedback round of 2026-12-05, approved that
day with the rewritten Privacy Policy 3.6, whose paragraph 1 also says
the photo storage may keep smaller copies of the photos for a short
time; status:
[project_status.md](project_status.md#year-film-founder-feedback-on-film-v2-one-film-button-label-faster-start-2026-12-05)).
The founder lifted the share-safe rule ("No one's video should be
different from what they see"; for private rounds, "Show everything"):
what the golfer watches in the app is exactly what the video and the
poster show, private rounds included like any other round, and the end
screen's four switches change that one film. The share button says what
it gives ("Save or share your video"), and the film starts faster
(film-sized photos, the year's data asked for during the first render).
This section describes that code; `docs/share_safe_inventory.md` is now
the one-film inventory (every number shown and where it comes from).
`/recap` plays the
golfer's year as a short silent film drawn on a `<canvas>`, ending on a
poster; the phone turns that same film into an MP4, and its last frame
into a PNG.
Founder decisions behind it: everything in one release, the video on for
everyone (with a kill switch), the map in the shared film,
the handicap shown in every direction in neutral words, and the
`/j/{username}/r` landing. Status and founder steps:
[project_status.md](project_status.md#year-in-review-v2-your-2026-film-2026-12-02-live-since-2026-12-03).

**Database.** `database/year_wrap.sql` (pasted last, after
`claim_links.sql`; README section "Year wrap v2"):
`get_year_wrap(p_year, p_tz)` returns `get_year_recap(year)` unchanged plus
`wrap` (version 2): the caller's rounds of that year (newest 150, oldest
first) with 18-slot scores, pars and yards, the real par and the round's
photo address (`photo`, its `photo_url`: the photos page), courses (pars,
stroke index, tee yards), clubs (coordinates, state, country), the
handicap index after each rated day (60 points at most; with more rated
days, each month's last and 49 evenly spread), tenure, and
`settings.video` (admins always true, else `app_settings.year_wrap.video`).
`p_tz` is used for "today" and never stored. Its paste runs a self-test as
every golfer with rounds and rolls everything back on any error. **The v1
keys are `get_year_recap`'s, unchanged**, so they still include the biggest
fan and top partner (usernames, names, avatars) and the reactions,
comments, fans and invite counts: the film never reads them (`derive.js`
copies none); the in-app fallback story shows them, and of these only the
count of reactions on the golfer's rounds reaches anything shared (the
simpler version's REACTIONS tile, `StoryFallback.js` `storyPicture`),
never a name or the other counts. Never wire a v1 key into the film or the poster.

**Where the code lives** (all of the film in the lazy `/recap` chunk; the
main bundle has only `services/recapService.js`, which the Feed banner,
the landing, sign-up, the profile and the "Add rounds" page use for the
season's dates, the banner's hide flag and `checkRecapReady`, one
`get_year_recap` call that asks whether the year has rounds):
- `components/YearRecap.js`: the route shell (loading, missing, error, no
  rounds; it waits up to 4 s for a profile still loading, and keys
  `FilmView` on the username, so the @username and link are never lost),
  then `FilmView` when `recap/film/support.js` `filmSupport()` says
  the browser can draw it, else `components/recap/StoryFallback.js` (the
  v1 story, with link-only sharing and no `Average 18` or `Most played`).
- `recap/wrapService.js`: `getYearWrap(year)` → `get_year_wrap`; signed out
  is an error; **any other error falls back to `get_year_recap`** (the lite
  film, reported to Sentry unless the function is just missing or there
  was no answer at all, such as a dropped connection; a reply that isn't a
  wrap is reported and the `recap_view` event carries `fallback:
  'bad_wrap'`).
- The pure engine: `recap/normalizeWrap.js` (coerces the SQL's JSON),
  `derive.js` (`buildFilmData`: every fact, including the best round, the
  hole of the year, skylines, states, the map and the
  handicap kinds `down` / `up` / `first` / `steady`), `switches.js`
  (**one film**, below: `withSwitches(film, toggles)`, what each of the
  four switches takes off everywhere in the film, and `listSwitches(film)`,
  which switches the end screen offers), `plan.js` (`planFilm(film, {
  toggles, exclude })`: the switches applied first, so no plan is ever
  made without them; then which parts play, their durations, captions,
  facts and the no-repeat rule; B2 runs `WIPE` (0.5 s) longer when no
  best round part follows it, so its line is fully in for 1.75 s either
  way; the best round's caption says its Dogleg Score pill too), `mapTour.js`
  (the map's camera: groups of nearby courses (60 miles), "places" (clubs
  within 2 miles of a club played more are one), the replay stops
  (`pickStops`: a stop for every trip to another group while there are at
  most 6, else 6 trips spread over the season, each another place than
  the one before (`sampleTrips`); never the same place twice in a row)
  and the views and timing (`planTour`: each arc is drawn where it is
  at least 40 u long, on the whole map or zoomed in on its group, the
  camera rests at least 1.6 s on each close-up (`TOUR.zoomRest`; the
  opening whole map shortens from 1.5 s to 1.0 s before anything else is
  squeezed, and a very busy replay squeezed into 11.5 s can still bring a
  close-up's rest down to about 1.0 s), and it ends on the whole map; the
  map beat is 8.0 to 11.5 s)), `copy.js` (every film string, `BANNED_WORDS`, `lintText`),
  `format.js`, `states.js`, `contracts.js` (the frozen shapes and
  constants).
- Drawing: `recap/film/` (`prepare.js`, `validate.js`, `drawFilm.js`,
  `timeline.js`, `layers.js` (at most 3 cached offscreen canvases,
  cleared when `FilmView` unmounts),
  `poster.js`, `fonts.js` with `fonts/Outfit-ExtraBold.woff2` (OFL) and
  `art/dogleg-dog.png` (the dog, cut out of `public/icon-512.png`),
  `albers.js` and `usStates.json` (lower 48 + DC, its own chunk, started
  as /recap opens on a phone that can play the film and waited for only by
  a plan with a map), and one module per part in `film/beats/`: cover, shots,
  best, birdies, courses, map, handicap, photos, end).
- Video: `recap/film/exportFilm.js` (`probeVideo`: WebCodecs, sharing an
  MP4 file (`navigator.canShare` with a `video/mp4` file) and H.264
  support in 1.5 s; `exportFilm`: draws the film's plan at 30 fps through
  Mediabunny 1.66.0, H.264, fast start, silent, 1080p or 720p, with no
  creation time in the file (`setMetadataTags({ creationTime: null })`)) and `film/encoder.js` (re-exports the five Mediabunny pieces used,
  so the encoder chunk is about 59 KB gz; the page fetches it only when a
  video will be made, as soon as the probe says yes, and the service worker
  precaches it like every lazy chunk).
  Never `captureStream` or `MediaRecorder`.
- React: `components/recap/FilmView.js` (builds the one plan, prepares
  and validates it, the poster, the probe and the encode, one job queue so
  the poster and the encode never run together, the local error boundary
  and the 8 s prepare cap; a switch makes the film again (`rebuild`: its
  photos part waits only `REBUILD_PHOTOS_MS`, 300 ms, since the photos it
  had are kept loaded), and "Watch again" plays the film as it now stands
  or, tapped while it is made again, waits for it and says so ("Getting
  your film ready…", `aria-busy`); × or Escape during a replay goes back
  to the end screen, switches kept; when the film's poster can't be drawn
  the stand-in `filmPicture` is the poster: only what the end card says,
  as the switches leave it), `FilmPlayer.js` (the canvas, overlaid
  controls, tap zones, hold to pause, keys, captions, reduced-motion step
  mode; no chips, since what plays is what is sent; it frees its canvas on unmount; the bottom bar turns
  opaque where the watermark would show through it, at 375x553; it passes
  `drawFilm` the band between its bars, `frameLayout().view` in u, so on a
  short phone (390x664 or 375x553 in Safari) the cover's hole is drawn
  smaller towards its green, the end card's hole smaller under the link
  (or left out under half size) and the end card's header card and tiles
  start 24 or 48 u lower; the poster and the MP4 get `FULL_VIEW` and never
  change),
  `EndScreen.js` (the poster, capped so the share buttons right under it
  stay above the fold, then the four switches Course names / Map / Your
  handicap / Photos under "In your video and poster" (where no video can
  be made, "In your film", and the note and the Instagram line say only
  the poster is shared), the share buttons behind one in-flight guard, the
  notes, Add past rounds, Watch again and Done),
  `SaveSheet.js` (press-and-hold save on iPhones and in the installed app),
  `TextView.js` ("Show as text").

**What it looks like and how long it runs** (the Daylight look; tokens
and contrast notes in `film/theme.js`, layout per part in the header of
each `film/beats/*.js`). White, Dogleg's Tailwind greens (`#16a34a` for
big numbers, bars and lines; `#15803d` for cards and small green text),
gray text, one orange (`#f97316`: the pin flag, the hole of the year, and
on the map the arc being drawn and the ring of the stop it reaches). Big
numbers and titles in Outfit ExtraBold (800, bundled, registered as
"Dogleg Display"; without it the system sans at the same weight);
everything else in the system sans. No gradients, shadows, filters or
emoji. The frame is 360 x 640 u (`FRAME`); every part keeps its words
inside y 80-545 (the player's content zone), which a phone's bars never
cover. The parts (seconds; each cross-fades into the next over 0.35 s,
`XF`; `BEAT_DURATIONS` and `MAP_MAX_DUR` in `contracts.js`):
- B1 cover, 2.8 s: the dog and "dogleg.io", the year in big green type,
  "My season in golf" (or "My first season on Dogleg"), the handle, and a
  dogleg hole drawn from above, the ball's dotted path drawing down its
  fairway.
- B2 every shot, 6.5 s (2+ rounds; 7.0 s when no best round part
  follows): the stroke count runs 1, 2, 3 ... up
  to the year's total while towers of rounds build, one column per month,
  each round a block as tall as its strokes; one line under them ("11
  rounds in 9 months").
- B3 best round, 7.5 s (5.0 s without a card): a green card with the
  score, to par, the milestone tag, course and date, and the round's own
  scorecard as a white app-style card with golf's marks on every hole
  with a par (`plan.js` `noteFor`, `film/notation.js`; founder,
  2026-12-04: "show birdies and bogeys"): a birdie circled and an eagle
  or better double-circled in green-700, filled light green (`leaf`,
  `sprout`); a bogey squared and a double bogey or worse double-squared
  in orange-700 (`rust`), filled light orange (`peach`). The shape says
  it without colour (red-green colour blindness), the tint backs it up
  and matches the app's green under par and orange over par. Each mark's
  line draws on after its score prints (0.25 s, a double's second line
  0.1 s later) and its tint fades in under the number just behind the
  line. The marks show whatever the score; past +9 on an 18 (+5 on a
  nine: `derive.js` `toParFor`) the big to-par and the par totals beside
  OUT / IN stay hidden as before (`cardBlocks` `parTotals`: only with the
  to-par). No marks without the round's pars (`BestInfo.notation` 'marks'
  or 'none'); a private best round has its card and marks like any other. The green card never moves or changes
  size; what the round has decides where it sits in it (`bestLayout`,
  from the beat's own data only): with the Dogleg Score chip the chip
  sits at the card's foot; without it, the block from the eyebrow's top
  to the scorecard's foot (a best round with an 18-hole card and no chip: 43 u of green over and under it; a nine's one-block card:
  about 76 u) or to its last line (no card) is centred in the green
  card.
- B4 birdies, 6.5 to 9.5 s (lite 6.0 s): badges land one at a time (0.34 s
  apart for up to 13 badges; with 14 or more, the ones after the sixth
  land faster, all at one pace, 0.325 s at 14 and 0.19 s at 20, so the
  last has landed by about 5.4 s) while the count goes up
  by one; the hole of the year is the solid green badge
  with the orange dot; the finished grid holds at least 3.0 s
  (`BIRDIE_PACE`). With no birdies, the pars.
- B5 courses, 6.0 s (one club 5.0 s, lite 3.0 s): a labelled list, each
  club's name, "N rounds" and a bar that long; with one club, its holes
  as bars by length.
- The map, 8.0 to 11.5 s (2+ pinned clubs): the whole map with its pins
  (1.5 s, shortened to 1.0 s first when the replay is long; every name on
  it fully in at least 0.35 s before the camera can first move,
  `INTRO_HOLD`), then the
  season replayed in date order, an arc to each stop (0.65 s per stop on
  the whole map, 0.85 s in a close-up). Where an arc would be under 40 u
  on the whole map, the camera flies (0.7 s) to a close-up of that group
  of nearby courses (courses within 60 miles of each other; clubs within 2
  miles of a club played more count as one place), rests there at least
  1.6 s with the club names fully in for all but 0.15 s of it (less only
  when a very busy replay is squeezed: about 1.0 s with six one-club stops
  in a row), and names the state (or two) in a free corner. Names
  (`placeLabels`, five rules in this order, every view, every caption;
  `map.labels.test.js` checks them as properties): 1. only next to its
  own pin: nearer it than any other pin (pins within 10 u, `SAME_SPOT`,
  share one name) and on no other club's row (another pin's centre on its
  rows within 40 u across, `ROW_AIR`, or its dot reaching them within 16
  u, `PIN_AIR`: `levelWith`), else left out;
  2. the most played club (the first pin) is placed first on the whole
  map, and where every place next to its pin lies over a line of its own
  it takes one of those (fewest crossings, on a tag); 3. while a replay
  stop's ring is on, its club's spot wears that club's name, placed round
  the names that stay, or none (`focusLabels`; no other name moves), and
  a ring left without a name has no other club's name over or under it
  (`besideRing`: within 30 u of its pin, across the ring's column; that
  name gives way for the stop), the most played club's on the whole map
  excepted; a stop's names fade in with its caption and ring (0.15 s) and
  the view's own come back as the last ring fades at the replay's end
  (0.2 s), so the end line's clubs named on the whole map are named
  under it (`focusAt`, `namesAt`); where names go and others come at
  once, the ones going fade out (0.1 s, `NAME_SWAP`) before the new ones
  fade in (0.1 s), so two names never print over each other on one spot;
  a view the camera is leaving keeps the names it had as the move began,
  fading out; the last caption stays to the end of the map; 4. no other
  name over a line to or from its own pin; 5. the end line's clubs
  (`endKeys`) placed right after the most played; from the replay's end
  the whole map wears `endLabels`: an end-line club left unnamed has no
  other club's name on its spot or over or under its pin (`besideRing`),
  the most played club's and the other end club's excepted. Then:
  never touching
  another name, a pin's ring or the map's edge; on the land map 10 u from
  other names (`LABEL_GAP`; a close-up's card may go nearer rather than
  leave a club out); 16 u from other pins where it can (`PIN_AIR`); a
  name an arc still crosses sits on a white tag. It
  ends on the whole map with one
  line about distance, fully in for 1.65 s ("Farthest from A: B, N
  miles" or "N of them within 25 miles of A"; none with Course names
  off). Over
  11.5 s the stops and moves are squeezed alike, never below 0.5 s each
  (`planTour`, `TOUR` in `mapTour.js`).
- B6 handicap, 5.5 s with the chart (down, up), 4.0 s without (first,
  steady).
- My year in photos, 4.3 to 5.85 s (3+ usable photos; never in the lite
  film): the golfer's round photos as small white prints landing on a
  page about 0.2 s apart, oldest first, then the best round's photo as
  the big print in the middle with its score, "Best round" and its day;
  the finished page holds still 2.3 s (`recap/photos.js`
  `photosTiming`, `film/beats/photos.js`). Up to 9 photos (`PHOTOS`):
  the best round's, then one a month spread over the year, then more
  from the longest gaps (`pickPhotos`), private rounds' photos like any
  other's; none with the end screen's **Photos** switch off; no course
  name is ever drawn on it. It goes in
  last, just before the end card, and never shortens or drops another
  part: the longest film has room for all nine (`plan.js` `fitPhotos`;
  under a smaller cap it would take fewer photos, then leave the page
  out). Photos load in `prepare` (`film/photoLoader.js`): a film-sized
  copy of each from Supabase Storage's image service
  (`/storage/v1/render/image/public/...?width=720&height=720&resize=contain&quality=80`,
  `filmSizedUrl`: about 30-90 KB instead of a 4 MB camera JPEG, upright,
  metadata stripped, one size for every print), all at once; the full-size
  original when a copy fails or is late, two at a time (its slot free as
  soon as it has decoded); at most 2.5 s for a copy (`FILM_SIZED_TIMEOUT_MS`,
  so a stalled image service still leaves its originals time), 4 s for an
  original, and 5 s in all (300 ms for a film made again after a switch,
  which keeps the photos it had); fewer than 3 loaded, no page. Image transformations are billed per distinct
  source photo per billing cycle (Pro: 100 included, then $5 per 1,000);
  if they stop, the originals keep the page working. The page starts the
  photos as soon as the year's data is there (YearRecap
  `warmYearPhotos`), and frees them when the film closes (FilmView) or
  the page closes (YearRecap), whether or not a film was shown
  (`releasePhotos`, which also stops every download under way). Only the
  project's own round photos are ever
  fetched (`normalizeWrap.js` `photoUrlOf`: an address in the
  round-photos bucket, with no `..` and no %-escapes in its path, that
  still points inside the bucket once the browser reads it).
- B7 end card, 5.0 s, and the poster (its last frame at x3): a green
  header card with the year, the handle, "So far in {year}" while the
  year is still going, the dog and "dogleg.io"; up to six numbers as
  tiles, two across; the golfer's `www.dogleg.io/j/{username}/r` on a
  green button ("Make your own year in golf"); a finishing hole with its
  flag under it. No "season print" band (removed in round 1).
Both caps are 60 s (`CAPS`); the longest possible plan is 51.85 s, 57.35 s
with nine photos (no best-ball card since 2026-12-04: it held 8.0 s), and
over a cap the planner drops parts in `DROP_ORDER` (never with real data). A 1-round film is 4
parts, about 17 s, without a hole-by-hole scorecard or a handicap part;
up to 6 (about 31 s) with a scorecard that has a birdie and an index from
earlier rounds.

**Data flow.** YearRecap asks for `get_year_wrap` during its first
render, not in an effect (React holds a lazy page's first paint for up to
300 ms): one request per signed-in golfer, year and Retry, and an answer
for anyone else is never used. In the same render, on a phone that can
play the film, it starts the film's font, the dog and the map's outlines
(`FilmView` `warmFilmAssets`); the film's own `loadFilmAssets` and
`loadBasemap` calls get those same loads (one kept once complete; a
fallback is tried again by the next film). The request itself is kept
outside React (`wrapService.js` `yearWrapRequest(key, year)`, one per
key, dropped once the page has it, and never given to a page opened more
than 30 s later), so a render React throws away before it shows the page
(a cold open draws it several times while the profile loads) never asks
again. `getYearWrap` →
`buildFilmData({ recap, wrap, username, today })` → `planFilm(film, {
toggles, exclude })` → `prepareFilm` + `validatePlan` (a part that
can't draw is dropped and the plan made again; cover or end failing, or
anything else in the engine, → StoryFallback) → `FilmPlayer` plays that
plan, and the same plan and prep feed the poster (`renderPoster`, its
last frame at x3) and the MP4 (`exportFilm`). A switch makes the film
again: a new plan, a new poster, the video made again, and "Watch again"
plays it.

**The video.** Made only when `wrap.settings.video` is true, the film is
not lite, the end screen is open and `probeVideo` is ok; it waits while a
film plays and restarts (twice) after the phone locks. On any failure (no
WebCodecs or H.264, no file sharing, an encoder error, a part that throws,
8 s without progress) the primary button shares the poster; a video is
never downloaded. The primary says what it gives (`EndScreen.js`
`PRIMARY_LABELS`): "Save or share your video", else "Save or share the
poster", else, with no poster at all, "Send my link" (the second "Send my
link" is then hidden); "Getting your video ready… N%" while it is made,
and already on the end screen's first paint when a video is allowed
(`FilmView` passes 'probing' until the check has started), so a phone
about to make the video never flashes the poster's label. **Kill
switch:** `update public.app_settings set value =
jsonb_set(value, '{video}', 'false') where key = 'year_wrap';` (admins keep
it; `'true'` turns it back on).

**Rules the code enforces** (tests: `copy.lint.test.js`,
`recap/switches.test.js`, `film/drawFilm.oneFilm.test.js`,
`recap/oneFilm.guard.test.js`, `FilmView.test.js`): share text is the
link only (`buildShortInviteUrl(username, 'recap')`, no title: files go
as `{ files, text: link }`, "Send my link" as `{ url: link }`); no other
golfer's name (v1's fan, partner and most-played are never copied); no
weekday, time of day, tee time, average, `home`, `most played` or
`go-to`; the to-par only at +9 or better on an 18 and +5 on a nine (par
totals hidden with it); no hidden or deleted round (the SQL filters
`is_deleted`); one plan for the player, the poster and the MP4 (the
player's frames equal the export's, `drawFilm.oneFilm.test.js`), private
rounds in it like any other round (their course, day, card, photo, map
pin, Dogleg Score and milestones: `switches.test.js`), and each switch
taking off exactly what it names everywhere (Course names: every name,
the birdie cells' months, the map's labels, dated captions and end line;
Map: the map; Your handicap: the handicap part and the HANDICAP cell;
Photos: the photos part); no chip, preview or "what friends see" wording
anywhere in the film's source (`oneFilm.guard.test.js`). Every picture
(`StoryFallback` `drawRecapImage`) draws one of two sets of numbers: the
stand-in poster's (`FilmView` `filmPicture`, only when the film's poster
can't be drawn: only what the end card says, as the switches leave it,
its under-par tile the end card's cell as it is, BIRDIES & EAGLES 15
"including 1 hole in one", never a number the film doesn't show) or the
simpler version's (`storyPicture`: what its own cards say, private rounds
counted like any other; v1's rounds, holes, strokes and course count, its
best round with "+N vs par" only at +9 or better, MY ROUND in a year of
one round, the handicap, birdies with eagles and holes in one named apart
("+ 1 eagle, 1 hole in one", as its card now says "1 eagle" and "1 hole
in one"; v1 counts a hole in one among the eagles), BEST DOGLEG SCORE
where a card shows it, REACTIONS, BADGES and WEEK STREAK; never a course
name, a date or another golfer; after "Your handicap" was switched off in
the film before it failed, no HANDICAP tile and no handicap card); at
most six tiles, two to a row, an odd last one across the row, one row
170 u tall and the block in the middle of the band, the label, number and
line of a tile one block in its middle (`pictureTiles`, `tileBlock`); the tap-through cards' box never centres
a card (the card's wrapper's own `my-auto` does), so a card taller than its box
would scroll from its top; a card fits its box (the screen less 128
px of bars) in two steps, down to a floor below which it scrolls
(`FIT_FLOOR`, below). First the size classes lay it out for the kind
of screen (round 5 of the share-safe rule's review; before, a falling
handicap's two-line unit, the crew card and the last card's Invite
friends ran past it at 568x320, 740x360, 375x667 and 360x640), with
arbitrary media variants,
not a `screens` entry (which would break the app's `min-[...]` and
`max-[...]` variants): on a phone on its side (landscape, 500 px tall
or less, `[@media(orientation:landscape)_and_(max-height:500px)]:`;
the installed app asks for portrait in `manifest.json`, but a browser
tab turns) a card is two columns (`StoryCard`: the emoji, heading, big
number, unit and `more`, a little smaller, on the left; the lines, chips
and note on the right; a card with nothing under its number keeps one
column; the last card: the preview left, the words and buttons right,
"Bring your golf buddies" beside Invite friends), with its sizes from
`..._and_(min-height:360px)_and_(max-height:500px)]` and a step smaller
from `..._and_(max-height:359px)]` (568x320: no "That's a wrap"), which
never overlap; on a screen 700 px tall or less the stage has 8 px over
and under its card (16 above that), and upright the last card's preview
is 128 px wide (`[@media(min-height:601px)_and_(max-height:700px)]`)
with smaller spaces; 600 px tall or less, the emoji and big number a
step smaller, the spaces between lines too, and the last card's preview
96 px wide, without "That's a wrap". Tailwind puts arbitrary
variants in the order of their names, so where a short-screen class and
a phone-on-its-side one set the same thing the second wins; two
phone-on-its-side sizes set a thing only from their own exclusive
variants. Then the story measures the card against the room in its box
(`components/recap/cardFit.js`, in a layout effect and a
`ResizeObserver` on the stage and the card's wrapper, `recap-fit`): a
card that fits has no style at all, and nothing is set on the page to
measure it (its wrapper's computed height, which its transform and
margins never change), so a card that fitted before is drawn as before;
a taller one is laid out as always, at the box's width (`max-w-sm`, on
its side `max-w-2xl`), and drawn smaller by the room over its height, in
thousandths, rounded down, from its top centre, its margins giving back
the height it no longer shows. Between the size classes (600 and 700 px
tall upright, 360 and 500 on its side, where the card is laid out again
for the new size) its lines never re-wrap as the height changes, so a
window that grows taller draws the same card a little bigger (a wider or
narrower one lays its lines out again at the new width, as on live)
(round 6 laid it out box / scale wide through a `--fit` variable, and a
4 px taller window could re-wrap a line and draw the card 20 to 42 px
taller; round 7). Below `FIT_FLOOR` (0.6) the card scrolls, drawn
`FIT_SLACK` (4) px shorter than at the floor, so a card at most 4 px too
tall there fits without a scroll and the words never change size where
the scroll ends; a "Scroll for more" cue then shows in a row of its own
under the box (`recap-scroll-row`; the room is worked out with that row
given back, so a card fits the same after one that scrolled) until the
card's end. Long words (a typed partner's name of up to 40 characters,
a 20-letter username) wrap anywhere (`[overflow-wrap:anywhere]` on the
unit, `more`, lines, chips and footnote), and the stage scrolls sideways
only if something still runs past it (round 6's `overflow-x-hidden` cut
such a word at the screen's edge; round 7). Every test season and the
founder's year fit above the floor from 320x440 upright and from 560x280
on its side; the harness's busiest variant of `rich` (outside the repo:
every Highlights chip, three of the longest badge labels
`stats_layer.sql` stamps and a full crew card) scrolls on its side at
560x280 to 304 and 568x280 to 292 (its Highlights card). Laid out at the
box's width, a busy card on a short screen is drawn smaller than round 6
drew it (the review's busier Highlights 0.62 on its side, against 0.76).
Round 6: the harness swept every card at every 4 px of height, upright
and on its side, in both stories: before, browser tabs, which are 50 to 110 px shorter than the
phone's screen, cut the last card's Invite friends at 375x601 to 614,
the crew card at 360x512 and 640x290, and a busy Highlights card ran 36
px past its box at 568x320. The best round's place and day are joined with
non-breaking spaces, so a line opens with the dot only when one word of
the place fills the card's line (from about 29 letters on its side at 568
wide, 32 upright at 320, 40 at 390), and the card draws the day in a span
that never wraps (`dayLine`): a place word too long for the card wraps
anywhere but in "Jul 4" (round 7's `[overflow-wrap:anywhere]` split the
date of a word of 24 letters or more, "Apr 1" over "2"; round 8). The crew card's "and N comments, from N golfers" is the
card's `more`, drawn under its unit, never the first of its lines (on
its side it opened the right-hand column, above the phrase it ends);
"Watch again" sits in the bottom bar next to Done, outside the box that
scrolls, so it is in view at every size; to par only from a real par at +9 or
better (+5 or better on a nine); a rising handicap is "From {start} in {Month}", plain ink (not the green accent), no arrow;
every caption and drawn string passes `lintText` (`BANNED_WORDS` in
`copy.js`: `worse`, `bad`, `lost`, `up`, `average`, `home`, …); no
text under 13 u (13 CSS px or more on an upright screen at least 360 px
wide and 553 px tall, about 11.6 px at 320 wide from 502 px tall; the
stage is the whole tab, `s = min(w / 360, (h - 88) / 465, 4 / 3)`, so a shorter
browser tab scales the film to its height: about 11.9 px at 360x512,
11.0 at 360x480 and 10.4 at 320x460; on a phone on its side the film is
scaled to the height between the bars too, so 13 u is about 8.4 px at
844x390, 8.0 px at 667x375 and 6.5 px at 568x320: the installed app
asks for portrait, but a browser tab turns); B6's chart spans at least 2.0 strokes (`MIN_RANGE`,
centred on the season, so a 0.1 change isn't a full-height cliff) and its
start, end and low labels are placed where the chart's line never crosses
them; every count runs 1, 2, 3 ... with its unit singular at 1 (`unitFor`);
a counting hero's unit waits past the widest count still to come in the
shown count's run (its number of digits, and at the total's length its
first digit; `countUnit`'s `slots`, `unitSlots`, `unitXFollow`; `byLen`
past 100,000), only steps left within a run, glides right when a new run
starts and settles next to the final number; the birdie grid never
cuts a club name mid-word unless a single word is wider than its badge
(it wraps the name onto two lines or keeps whole words, `clubLabel`;
elsewhere, in the courses list, the best round's course line and the
map's captions and end line, `fitText` still shortens a very long name
with "…"; `shortName` keeps "GC" / "CC" on a club
named after a state or country, so "Colorado Golf Club" is never just
"Colorado" under "Across 3 states"); the map's layer cache is keyed by the
view a layer paints (`viewKey`), never by its place in one film's tour,
since the player, the poster and the video share it; rounded rectangles via
`roundRectPath` (never `ctx.roundRect`, iOS 15).

**One film** (the founder, 2026-12-05; `recap/switches.js`). The
share-safe rule of 2026-12-04 (`recap/shareSafe.js`, `audience.js` and
their invariance tests) is gone: its only purpose was to protect private
rounds, and the founder chose "Show everything" for them. What the golfer
watches in the app is exactly what the video and the poster show: one
plan, made by `planFilm(film, { toggles, exclude })` with the golfer's
four switches applied first (`withSwitches`), played by `FilmPlayer`,
drawn as the poster (its last frame) and encoded as the MP4. A part that
can't draw (in the player, the poster or the video) is left out of that
one film, and the film made again without it. Private rounds are in it
like any other round: their course, day, scorecard, photo and map pin,
the best round's Dogleg Score pill and milestone ("First time under 80",
"Personal best", "Course best"), the course counts and the app's own
best-round pick (a year of more than 150 rounds: v1's best round, with
its score, course and day and no card). The handicap chart places a point
per rated day by date. "Your handicap" is the handicap index only; the
Dogleg Score is not tied to it. Still never: another golfer's name or
data, a hidden or deleted round, anything a switch turned off, a to-par
past the shaming limits. The simpler version (StoryFallback) follows the
same idea: its picture is previewed on its last card exactly as it is
shared, and every number in it is on one of its cards (its cards, in the
app only, also show course names, the best round's day and other golfers'
usernames, which the picture never does). Before adding anything to the
film, read `docs/share_safe_inventory.md` (now the one-film inventory:
every number shown, its source, and the switch that takes it off) and add
its row there; Privacy Policy 3.6 lists what the video and the pictures
show and must stay true.

**Testing it.** Jest runs the engine against `recap/__fixtures__/personas.js`
(raw `get_year_wrap` JSON for every case: 1 round, typical, 40 rounds,
private rounds, every handicap kind, lite) and a recording 2D context
(`__fixtures__/recordingCtx.js`); jsdom has no `Path2D`/`FontFace`, so the
component tests mock `filmSupport`. The Playwright harness (contact
sheets at one frame per second with Playwright's clock, posters, the MP4
smoke with `ffprobe`, the landing) lives outside the repo, in the build's
scratch folder.

## Analytics and error reporting

- **Google Analytics** with Consent Mode v2 is set up in
  `frontend/public/index.html`. Analytics and advertising cookies are off by
  default in the EEA, UK and Switzerland, and on elsewhere. The visitor's
  choice is stored in localStorage under `dogleg_analytics_optout` (`'1'` =
  off everywhere, `'0'` = analytics on), and the Privacy page's switch
  (`src/utils/analyticsConsent.js`) updates it. Both files use that key, so
  change them together.
- **Vercel Web Analytics:** `<Analytics beforeSend={hideClaimToken} />` in `App.js` (a claim link `/c/<token>` is counted as `/c`, and an older `/add?...&claim=1&score=91` is sent without `score`, `utils/analyticsPath.js`; Google Analytics still sees `/c/<token>`; the score is no longer in any address).
- There is no first-party event or page-view tracking (the only
  first-party record is "how you found Dogleg", stored once at sign-up: see
  [Where golfers come from](#where-golfers-come-from)). The old
  `analyticsService.js` was never imported and has been deleted. Product
  events go to Google Analytics through `trackEvent` (`src/utils/track.js`):
  e.g. `welcome_start`, `welcome_follow`, `welcome_done`, `invite_share`
  (`from`: welcome, getting_started, weekly_card, share, postround, and
  since 2026-12-11 profile, search, recap and feed_empty with `method`:
  share or copy), the sign-up funnel's `landing_cta` (`page`, `cta`),
  `auth_view` (`form`, `from`), `signup_submit` (`method`, `from`; the
  claim page's own "Continue with Google" sends it too, with `from`
  claim and no `auth_view`), `email_confirmed` (`method`) and
  `username_set` (`method`) (`src/utils/signupFunnel.js`,
  docs/google_ads.md; `sign_up` comes after `signup_submit` but before
  `username_set`, so they are not one ordered chain),
  `partners_saved`, `round_intent_saved`,
  `round_intent_sent`, `share_group_chat`, and the Weekly Card's
  `card_sheet_open` (`from`: `chip` or `feed`), `card_this_week_hide`,
  `card_hole_cta`, `card_howto_open`, `card_reveal_shown` (once per golfer
  and week on each page load, from the Feed's "This week" line or the
  sheet, whichever shows it first), `card_reveal_share`,
  `card_reveal_dismiss`, `card_progress_toast`, the Cup's
  `weekly_cup_open_round`, `weekly_cup_cta`, and the handicap calculator's
  `handicap_page_view`, `handicap_estimate_shown` (`rounds`),
  `handicap_save_click` (`rounds`) and `recent_rounds_saved` (`count`)
  (`welcome_done`'s `choice` can be `recent_rounds`), and the claim links'
  `claim_link_share` (`kind`, `method`), `claim_page_view` (`kind`),
  `claim_name_pick`, `claim_signup_start` (`method`), `claim_done`
  (`new_account`), `claim_post_done`, `claim_name_removed` and
  `notif_pref_change` (`type`, `on`), loop 2's `partners_saved` with
  `source: 'score_entry'` (`golfers`, `names`: counts of the form's
  picks), `partners_save_failed` (`source`), `post_round_image` (`status`:
  ready or failed, once per post-round screen), `round_share` (`from`:
  post_round or share_modal; `method`: share_sheet, save_image or
  copy_link; only when it worked) and `signup_code_verify` (`status`: ok,
  invalid, rate_limited or failed), and the year film's `recap_view`
  (`source`, `film`, `fallback`), `recap_film_play`, `recap_finish`,
  `recap_share` (`method`, `res`), `recap_video` (`ok`, `res`, `ms`,
  `stage`, `restarts`), `recap_film_error` (`stage`, `beat`),
  `recap_toggle` (`item`, `on`; `recap_preview_friends` is gone with the
  preview, one film),
  `recap_text_view`, `recap_add_rounds_open`, `recap_landing_view` and
  `recap_landing_start` (all with `year`, never names or ids). Page views of `/c/<token>` do reach
  Google Analytics and Vercel Analytics with the token in the address (the
  gtag setup was left alone for the ads rules). (`card_strip_toggle` and
  `weekly_cup_toggle` belong to the strip's and the Cup's feed modes, which
  nothing draws any more, so they can't fire.) Never pass names, emails or
  other personal details as parameters.
- **Errors:** `ErrorBoundary` wraps the whole app (`src/index.js`) and each
  page in the shell, and shows Reload / Go home. An error that gets past
  every boundary goes to `onUncaughtError` (`src/utils/fatalError.js`),
  which shows the boot guard's "Something went wrong" card (code E5)
  instead of React's blank page. **Sentry** is optional. It
  loads lazily only when `REACT_APP_SENTRY_DSN` is set
  (`src/utils/monitoring.js`), with no PII, no replay and no tracing, and
  tags reports with the user id only.

## When the app doesn't open (boot guard and service worker)

Added in December 2026 after the founder twice came back to the installed
iPhone app (home-screen icon) after an hour or more and found it broken:
first iOS's "A problem repeatedly occurred" page, then a pure white
screen. Every screen React can draw has colour or text, so pure white
means the app's code never started: the `/admin` page, `main.css` or
`main.js` (about 840 KB) did not arrive or failed when iOS reloaded the
page after throwing it out of memory.

**Boot guard** (inline in `frontend/public/index.html`, plain ES5, tests in
`src/bootGuard.test.js`). `#root` starts with a placeholder that React
replaces on its first render:

- In the installed app it shows a grey "Loading Dogleg…" spinner from the
  first frame. In a browser tab it stays invisible for 1 s, so normal loads
  (the ads landing pages included) look exactly as before. On a slow load
  a browser-tab visitor (ad visitors included) sees the grey spinner
  instead of white from 1 s after the first frame until the page draws;
  Chrome's first-paint and LCP timings were measured unchanged.
- With JavaScript turned off, a `<noscript>` style hides the placeholder,
  so the "You need to enable JavaScript" message shows as before.
- If the app has not started, it shows a card with **Try again** and a
  small grey code (for example `E1 · 3 s · sw`). A screenshot of the card
  tells you which stage failed:

| Code | Meaning |
|---|---|
| E1 | `main.js` didn't download (network error or 404) |
| E2 | `main.js` arrived but failed while starting (for example a web page came back instead of code: "Unexpected token '<'") |
| E3 | not started after 12 s: "Still loading Dogleg…", spinner still going, Try again as the quieter button (still downloading, or stuck). React replaces the card if the code does arrive |
| E5 | the app started, then crashed past every error screen (`src/utils/fatalError.js`) |
| `· sw` | the service worker was in charge of the page |
| `· offline` | the phone said it was offline |
| `· 3 s` | seconds since the page started loading |

**Reading a pure white screen.** The browser draws nothing at all, the grey
splash included, until `main.css` has arrived (a stylesheet in `<head>`
blocks all drawing). So:

- White for up to about 12 s can also be a slow or stuck `main.css`, even
  though the page and `main.js` arrived. If `main.css` isn't there after
  5 s, the guard starts a second copy that blocks nothing and switches to
  it once it has loaded. At 12 s it stops waiting for the first copy, so
  the page can draw (at worst unstyled for a moment, until the second copy
  arrives). In a browser tab the splash then fades in 1 s after that first
  frame.
- White for well over 12 s means the page itself never (fully) arrived, for
  example it was cut off inside `<head>`, or WebKit is not drawing at all.
  Nothing inside the page can help then. (A page cut off after `<body>`
  but before the placeholder shows the E3 card at 12 s.) In the installed
  app, leaving the app and coming back makes it try again.

- Try again first checks that Dogleg can be reached (`GET
  /manifest.json?boot-check=…`, no cookies, not cached, 4 s limit) and
  reloads only then; a second tap within 60 s reloads anyway. For E1-E3 the
  tap also removes the service worker and its stored copy first (it comes
  back on the next good start). While the phone says it is offline a tap
  still checks (in case the phone is wrong) and reloads only if Dogleg
  answers; otherwise it waits for the connection, and never "reloads
  anyway" (in the installed app a failed reload lands on iOS's own error
  page, which has no button).
- In the installed app only, it also retries by itself: straight after
  E1/E2, when the app comes back to the front (1 s later), and when the
  connection comes back. If that check fails (the network may still be
  waking up) and the code is E1 or E2, it checks again after 5, 10 and 20 s
  and then every 30 s while the card is on screen: `main.js` has already
  failed, so no download is cut short. E3 (the code may still be
  downloading) is never retried on a timer, and on coming back to the front
  only once the page has waited 30 s in all (a quick app switch doesn't
  throw a slow download away; after a long time in the background the
  download is usually dead). Never offline, never in a browser tab, never
  for E5.
- Automatic reloads are 15 s apart, then 30 s, then 60 s, and at most 3 in
  a row happen on their own; after that only reopening the app, the
  connection coming back or a tap tries again. When `main.js` fails again
  on the reloaded page (a flaky network on waking), the next try waits for
  the end of the gap instead of giving up. Stored in sessionStorage
  `dogleg-boot-retry` (the time of the last automatic reload) and
  `dogleg-boot-retries` (how many in a row), written just before an
  automatic reload and removed as soon as React draws. No storage: no
  automatic reloads. So a `main.js` that is missing for good gives 3
  automatic reloads over about 45 s, then one more each time the app comes
  back to the front or online.
- A `main.css` that errors is replaced at once, as above. At most one extra
  copy per page.
- It never acts once React has drawn, so it can't reload a running app (or
  count a sign-up twice). `location.reload()` keeps the whole address, gclid
  and utm included. A card it had to draw on `<body>` (the page was cut
  short before the placeholder) is removed as soon as React draws.

**`vercel.json`:** the catch-all is `/((?!static/).*)`, so a missing
`/static` file (an old `main.js` after a deploy) gets a 404 instead of
`index.html` with status 200. That HTML used to run as code and could be
stored by the phone under the `.js` address. Tested in
`api/_lib/vercelConfig.test.js`. Vercel's own `@vercel/routing-utils`
(6.6.1, run outside the repo) turns it into `^(?:/((?!static/).*))$`: pages
still match, `/static/...` doesn't. The preview check under "Checks by
hand" is still the real proof.

**Service worker** (`src/service-worker.js`, rules in `src/sw/swRules.js`,
registration in `src/serviceWorkerRegistration.js`):

- Registered only when `navigator.standalone === true` (the iPhone/iPad
  home-screen app, whose storage iOS keeps apart from Safari), in a
  production build, 3 s after the page's `load`. Safari, Android, desktop
  and everyone arriving from an ad never get it.
- It stores this build's `index.html` and `/static` files (Cache Storage
  `workbox-precache-v2-…`): the app's own code, no personal data. Measured
  on the Daylight build (2026-12-04, `claude/sleepy-carson-xx3ek6` with the
  share-safe rule, the seventh review's fixes and the rule's review rounds
  0 to 2): 37 files, about 2.3 MB
  on the phone, about 717 kB to download with default gzip (32 files, 1.8
  MB and 535 kB before the year-in-review film; the live build, before
  Daylight: 36 files, 687 kB). The film's share of that: the `/recap`
  chunk (200 kB, 66.9 kB gz), Mediabunny (228 kB, 59 kB
  gz), the US map (36 KB, 11 KB gz), the Outfit ExtraBold font (14 KB) and
  the dog (`art/dogleg-dog.png`, 25 KB). Many more entries than the build's
  `asset-manifest.json` lists can be normal after a failed install (the
  next version's files fetched before the failure); the next good install
  removes them. Files in `public/` other than `index.html` are not
  stored, so in an offline launch the header logo (`/icon-192.png`) shows
  as a broken image. Cosmetic; the app works. A response that isn't a plain 200, or HTML where
  `.js`/`.css` was expected, fails the install, and the phone keeps the
  version it had.
- Page loads go to the server first, so a phone whose connection answers
  within 3 s gets the newest deploy. Only when the server hasn't answered in
  3 s, fails or sends a 5xx does the stored `index.html` open instead
  (looked up for at most 2 s when the server is only slow, 8 s when it has
  failed, since then the stored copy is the only way in; if the lookup was
  too slow and the server then fails or sends a 5xx, it looks once more).
  Page responses (and so gclid/utm addresses) are never stored. These
  decisions are `routeFor`, `pageLoadResponse` and `staticFileResponse` in
  `src/sw/swRules.js`, with a test for each branch.
- So, right after a deploy, a launch on a slow connection (more than 3 s)
  opens the PREVIOUS version from the phone's copy. The new worker takes
  over a few seconds later; the first old page file the open version then
  needs gets a 404, and `importWithRecovery` reloads once into the new
  version. Nothing goes white. Expected, and worth knowing if the founder
  reports "it showed the old version, then reloaded". If no old page file
  is needed (for example the person stays on `/admin`), the previous version
  stays on screen until the next launch.
- **So database changes must keep working with the previous frontend for at
  least one deploy** (no renaming or removing an RPC, column or parameter
  the live app still calls in the same deploy). Slow launches can run the
  previous version from the phone's copy, and pages left open have always
  had the same exposure.
- Page redirects: `handlesNavigation` (`src/sw/swRules.js`) handles every
  page address. A same-site redirect that takes more than 3 s would open
  the app at the OLD address. `vercel.json` has no page redirects today (the
  www redirect is on another domain). If one is ever added, exclude its
  path in `handlesNavigation`.
- `/static` files of this build come from the stored copy. Everything else
  (`/api`, `/_vercel`, Supabase, Google, other files, older builds' files)
  is not touched at all. No navigation preload, no runtime caching.
- A new deploy's worker takes over at once (`skipWaiting` +
  `clientsClaim`). A page still open on the old version that needs an old
  page file gets a 404 and `importWithRecovery` (`App.js`) reloads it once,
  as before.

**Kill switch (to turn the service worker off). NEVER delete
`src/service-worker.js`, revert its pull request, or roll back to a deploy
from before it to do this: phones keep an installed worker until they
download one that removes itself.**

1. Vercel > the Dogleg project > Settings > Environment Variables: add
   `REACT_APP_SW_OFF` = `1` for Production.
2. Deployments > the current production deployment > Redeploy (about a
   minute). A developer session can do steps 1 and 2 with the Vercel tools.
3. Each installed app picks it up the next time it opens a page **with a
   working connection** (while the app stays open, also when it comes back
   to the front, at most every 30 minutes). It checks `/service-worker.js`
   without using its own copy (`updateViaCache: 'none'`, whatever cache
   header Vercel sends), gets the self-removing worker, which deletes its stored
   copy and unregisters. The new page code also unregisters it and deletes
   the copy on load, but only when the page came from the network (the
   phone's stored copy is the old code). A phone that stays offline keeps
   the worker until it next has signal. After a slow first launch (the old
   copy opened, then re-registered the worker 3 s later) an empty
   registration of the self-removing worker can stay until the next normal
   launch. It has no stored copy and handles nothing.
4. Check: `/service-worker.js` on production does **not** contain
   `addEventListener("fetch"` (only the normal worker has a fetch handler).
   Don't check for `unregister`: both versions contain it. On a phone,
   check for 0 stored entries, not 0 registrations (see step 3). An empty
   `workbox-precache-v2-…` cache (0 entries) may show up for a moment: the
   old worker recreated it while it was being removed. It holds nothing and
   the next load deletes it; it doesn't mean the kill failed.
5. To turn it back on: delete the variable and redeploy.

On one phone, without a deploy: Try again on an E1-E3 card removes the
worker on that phone. Last resort: delete the home-screen icon and add it
again (this also signs the person out).

Instant Rollback between deploys made after the worker shipped is safe
(each has its own worker). A rollback to a deploy from before it leaves the
worker in place: harmless, but it may open the newer stored copy when the
network takes more than 3 s, so pair such a rollback with the kill switch on
a fresh deploy of current code. The boot guard, `ErrorBoundary` and
`vercel.json` changes leave nothing on phones: any normal undo works.

**Inspecting it:** a Mac with Safari > Develop > (the iPhone) > the Dogleg
web app. On iOS 18 the worker may not show in Web Inspector. In Chromium,
DevTools > Application > Service workers / Cache storage (it only registers
there when `navigator.standalone` is faked to `true`).

**Checks by hand** (Jest and the Node tests can't cover these):

- Boot guard PR, on its Vercel preview (`mcp__Vercel__web_fetch_vercel_url`).
  This is a hard gate before merging, because if Vercel read the new
  catch-all differently, every page would 404: `/`, `/admin`,
  `/handicap?gclid=x` and `/rounds/x` return 200 `text/html` containing
  `dogleg-boot-guard`; `/static/js/main.00000000.js` returns 404; `/api/geo`
  still works. Repeat on production after merging.
- Service worker PR, on its preview: `/service-worker.js` returns 200
  JavaScript, holds the precache list and contains `addEventListener("fetch"`.
  (Its cache header doesn't matter: the registration uses
  `updateViaCache: 'none'`, so the phone always asks the server for it.)
- The boot guard on real WebKit (all the splash and card results so far
  come from Chromium): on an iPhone, from the home-screen icon, block or
  slow `/static/js/main.*.js` (Safari Web Inspector request blocking, or
  Network Link Conditioner) and confirm the grey splash, then the E1 or E3
  card, then recovery.
- On a real iPhone (iOS 18 and 26, opened from the home-screen icon), with
  the worker active: a fresh install shows the grey spinner, then the app;
  Airplane Mode, swipe the app away, reopen: it opens; a round-photo upload
  (`src/services/roundsService.js`), an avatar upload
  (`src/components/AvatarUpload.js`) and Google sign-in all work (WebKit
  sends every request through the worker first, cross-site uploads
  included; only Chromium could be tested here); after an hour away,
  Supabase calls aren't visibly slower (the worker starts up first on every
  page load); time a cold relaunch; one device with Screen Time "Limit
  Adult Websites" on (if it shows white, use the kill switch); Safari >
  Develop shows the worker and a cache holding only code.

**"A problem repeatedly occurred on …"** is iOS's own page after the page's
process died twice (usually memory pressure across the whole phone). Dogleg's
code doesn't cause it and nothing inside the page, worker included, can
prevent it. Swipe the app away and reopen it.

## Environment variables

Names only. Put real values in `frontend/.env.local` (git-ignored) for local
work and in Vercel's project settings for deploys.

| Name | Used by | Required |
|---|---|---|
| `REACT_APP_SUPABASE_URL` | `src/services/supabase.js`, `api/_lib/roundPreview.js` | yes |
| `REACT_APP_SUPABASE_ANON_KEY` | same | yes (public key) |
| `REACT_APP_SENTRY_DSN` | `src/utils/monitoring.js` | no; Sentry is off without it |
| `REACT_APP_VERCEL_ENV`, `REACT_APP_VERCEL_GIT_COMMIT_SHA` | `src/utils/monitoring.js` (Sentry environment and release) | no; Vercel provides them |
| `REACT_APP_SW_OFF` | `src/service-worker.js`, `src/serviceWorkerRegistration.js` | no; `1` = the service worker kill switch (see [When the app doesn't open](#when-the-app-doesnt-open-boot-guard-and-service-worker)) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | `scripts/import-golf-data.js` (in `scripts/.env`) | only for the course import |

The service key bypasses RLS. Never use it in the frontend.

## Conventions and gotchas

- **Never send server-computed columns** (`holes_played`, `differential`,
  `dogleg_score`, `strokes_vs_usual`, `achievements`, `short_code`,
  `is_deleted`). The database refuses them. `saveRound` sends only what the
  golfer entered, and reads the computed values back from the inserted row.
- **Error codes the app handles:**
  - `23514`: a score limit; show the database's message.
  - `23505`: a duplicate. `saveRound` sends a client-made round id, so a
    retry that hits `23505` counts as success.
  - `PGRST204`: an unknown column. Retry once without `holes_declared`.
- **Things remembered in localStorage** (always in try/catch; a failure
  just means "nothing saved"): `dogleg_pending_invite` (invite link or a
  shared round's `?via`, `{ username, channel, savedAt }` plus `from:
  'round'` for `?via`, 30 days,
  `utils/invite.js`), `dogleg_first_visit` (how the visitor found Dogleg,
  until it is sent; then only `{ savedAt, sent: true }`,
  `utils/firstVisit.js`), `dogleg_first_visit_sent:<id>`,
  `dogleg_signup_invite_claimed:<id>`,
  `dogleg_signup_tracked_<id>` and `dogleg_first_round_tracked_<id>`
  (`utils/adsConversion.js`), `dogleg_handicap_rounds` (rounds from the
  handicap calculator waiting to be saved, 30 days, `utils/handicapRounds.js`;
  forgotten on save, Clear and sign-out), `dogleg_pending_action` (a signed-out
  visitor's reaction or comment on a shared round, 2 days, applied once after
  sign-in by `AppShell`, `utils/pendingAction.js`; forgotten on "Not now"
  and on sign-out), `dogleg_welcome_done:<id>`,
  `dogleg_getting_started:<id>`, `dogleg_invite_shared:<id>`, and the
  Weekly Card's `dogleg_weekly_card_open:<id>` (`'1'` while the feed-mode
  strip is expanded; nothing draws that strip now),
  `dogleg_weekly_card_reveal:<id>` (the `week_start` of the Monday reveal
  you dismissed), `dogleg_weekly_card_intro:<id>` (`'1'`
  once the one-time intro has shown), `dogleg_weekly_card_seen:<id>` (JSON:
  what the "This week" sheet last showed this week, for the chip's dot) and
  `dogleg_this_week_hidden:<id>` (when the Feed's "This week" card hidden
  with its × shows again), plus the Cup's `dogleg_weekly_cup_collapsed:<id>`. The saved tap
  is sent without asking only when the sign-in started from that round in
  the same tab (`AuthScreen` sets `dogleg_pending_action_armed` in
  sessionStorage); any other sign-in on that browser gets "Send 🔥 to
  @mike?" with Send / Discard first, so nothing is posted in someone's name
  that they didn't type.
- **No pre-written comments.** The one-tap comment chips ("Heater 🔥",
  "What was the highlight?"...) were removed in November 2026 at the
  founder's request: every comment is typed by the golfer. Don't add them
  back. `utils/commentStarters.js` keeps its name but now only holds the
  box's placeholder ("Be the first to tell @mike how that 84 went"), Reply
  and @mention helpers. The @mention pattern there matches the one the database uses
  for `mention` notifications and the one `weekly_card.sql` uses
  (`dogleg_card_mentions`, `dogleg_card_letters`): change all three
  together.
- **Photos** are always re-encoded to JPEG in the browser
  (`src/utils/roundPhoto.js`: at most 1 MB and 2048 px), which strips
  EXIF/GPS data. Never upload the original file.
- **Dates:** use `src/utils/dateFormat.js`. `new Date('2026-07-04')` shows
  the day before for anyone west of Greenwich. For course names, use
  `getDisplayName` (`src/utils/courseNameUtils.js`).
- **Auth (`AuthContext.js`):** the `onAuthStateChange` listener is the source
  of truth. Event handlers read `userRef.current`, not a stale `user`.
  `rechecking` must stay in the `useMemo` dependency list. On
  `visibilitychange`/`pageshow` (never `focus`), the session is refreshed
  only when the token expires within 30 seconds.
- **After login:** use `src/utils/safeRedirect.js`. It accepts only in-app
  paths, and Google sign-in comes back to `/` and then finishes the trip.
- **Detail pages** (`/profile/:username`, `/courses/:courseId`,
  `/rounds/:roundId`) are wrapped in `RemountOnPathChange`, so moving from
  one profile to another never shows stale data.
- **Infinite scroll** (Feed, My Rounds, profiles) keeps "loading", the next
  offset and "has more" in refs, and shows Retry after a failed page. Copy
  that pattern for any new list.
- **Comments in code** are plain English and explain *why*. Keep that style.
  The founder reads them.
