# Project status

Last updated: 2026-12-03

## Where things stand

- **Production:** dogleg.io, on Vercel and Supabase. Merging to `master`
  deploys it. As of 2026-11-30, `master` holds everything through PR #17:
  - the hardening pass and the social growth release;
  - the Weekly Card;
  - sign-up source tracking (growth step 1a);
  - the handicap calculator (`/handicap`) and "Add your recent rounds".
- **SQL:** the founder pasted all of it, up to and including
  `handicap_page.sql`, on 2026-11-30.
- **iPhone "A problem repeatedly occurred" on /admin (2026-12-01):** this
  appeared after /admin was left open for about an hour. It was not
  reproduced in Chromium (cold loads with an expired token, resume after an
  hour, an hour left open, every token-refresh outcome), so the likeliest
  cause is iOS ending the page's process when the phone woke.
  The wake-up path was hardened anyway:
  - with a saved sign-in, the app now waits up to 10 s (was 2 s) for the
    token renewal, instead of bouncing through /login;
  - a token refresh with an unchanged user keeps the same user object, so
    pages don't re-render.

  The second change also removes a runaway loop on /profile that needs the
  phone's clock about an hour ahead, or a JWT expiry of 90 s or less. Tests
  are in `AuthContext.resume.test.js`. If it happens again, note the app the
  link was opened from and the iOS version, and try Safari itself.
- **iPhone white screen after a long time away (2026-12-02; both parts
  live: PR A as #21, PR B as #22; the founder's real-iPhone check is
  pending):** after another hour away, the installed app (home-screen icon)
  showed a pure white screen. Every screen the app can draw has colour or
  text, so pure white means its code never started: when iOS reloaded
  /admin after throwing the page out of memory, the page, `main.css` or
  `main.js` did not arrive or failed. One cause was reproduced exactly: a
  missing `main.js` after a deploy came back as a web page (Vercel's
  catch-all) and ran as code. The fix, in two pull requests:
  - **PR A:** a boot guard in `public/index.html` shows a grey "Loading
    Dogleg…" screen and, if the app doesn't start, a card with Try again
    and a code (E1-E5); in the installed app it also retries by itself
    (at most 3 automatic reloads in a row, 15/30/60 s apart, never
    offline; a slow start is never thrown away by a quick app switch). `ErrorBoundary`
    now also catches thrown `undefined`/`null`, and errors past every
    boundary show the card (E5). `vercel.json` answers a missing `/static` file with a 404.
  - **PR B:** a small service
    worker, in the installed iPhone app only, so the app opens from the
    phone's own copy when the network is slow (3 s) or gone. Page loads
    still go to the server first, so right after a deploy a slow launch
    can open the previous version; it reloads into the new one when it
    next needs an old page file (another tab), otherwise at the next
    launch. **So database changes must keep working with the previous
    frontend for at least one deploy** (no renaming or removing an RPC,
    column or parameter the live app still calls).
    Kill switch: `REACT_APP_SW_OFF=1` and a redeploy (phones drop the
    worker the next time they open the app with signal); never delete
    `src/service-worker.js`.

  Runbook, codes and kill switch: [ai_context.md](ai_context.md#when-the-app-doesnt-open-boot-guard-and-service-worker).
  If it happens again, a screenshot of the card's code says which step
  failed. Pure white for up to about 12 s can also be a slow or stuck
  `main.css` (nothing, the splash included, can be drawn before it
  arrives); pure white for well over 12 s means the page itself never
  arrived, or WebKit is not drawing. Still to do by hand (list in the
  runbook, "Checks by hand"): on the PR A preview, `/`, `/admin`,
  `/handicap?gclid=x` and `/rounds/x` must still return the page and a
  missing `/static/js/main.00000000.js` must be a 404 (a hard gate before
  merging); then a real iPhone (Airplane Mode relaunch, photo and avatar
  uploads and Google sign-in with the worker on, a device with Screen
  Time "Limit Adult Websites" on, and the grey splash and card on real
  WebKit with `main.js` blocked).
- **Claim your round v1 (2026-12-02):** merged (PR #23, then #24 "Played
  with: adding someone saves at once") and live. Its section below was
  written while it was being built; the founder steps there are history.
- **Year in review v2, "Your 2026 film" (2026-12-02):** built and verified
  on `claude/sleepy-carson-xx3ek6`, not merged, `year_wrap.sql` not
  pasted. Before it ships: the founder approves the Privacy Policy 3.6
  text, and the ads session gets the `/j/{username}/r` heads-up. Details,
  founder steps, the video kill switch and known limits:
  [below](#year-in-review-v2-your-2026-film-2026-12-02-built-on-the-branch-not-live).
- **Older notes:** the sections below describe each release as it was
  being built. Their "on a branch" and "not yet on master" lines are
  history.

## Year in review v2: "Your 2026 film" (2026-12-02, built on the branch, not live)

Built on `claude/sleepy-carson-xx3ek6`, with the founder's decisions of
2026-12-02 (everything in one release, the video on for everyone, the map
in the shared film, the handicap shown in every direction, the
`/j/{username}/r` landing as a growth priority). Code map and rules:
[ai_context.md](ai_context.md#year-in-review-the-film).

**What it does.** `/recap` (the Feed banner "Your 2026 film is ready", 1 Dec
to 15 Jan) plays a short silent film of the golfer's year, drawn on the
phone in dark green and cream with a serif display face, no emoji. Up to
nine parts, each only when the golfer's data has something to say: the
year ("My first season on Dogleg" for this year's sign-ups); every shot,
each round drawn as a strip (2+ rounds); the best round inked on a paper
scorecard (circles for birdies); the best-ball card (best score on every
hole of a course played 2+ times hole by hole, only when it beats the best
round there); birdies circled one by one, or pars; the courses as little
skylines from their hole lengths (or one big one); a map with the season
replayed in date order (2+ clubs with coordinates in the lower 48); the
handicap index (down, up, first or steady, neutral words, a chart for down
and up); and an end card that is also the poster, with the golfer's
`www.dogleg.io/j/{username}/r`. Films run 7 to 50 s; a 1-round film is 4
parts (about 17 s). Pause, hold to pause, tap zones, "Show as text",
captions for screen readers, and reduced motion (one still per part) all
work.

At the end the phone makes a video (MP4, H.264, 1080 x 1920, silent; 720p
on a slow phone) and a picture (PNG 1080 x 1920) of the **share film**: the
same film without private-round names, dates and cards (a private round's
bars are drawn from its total) or private-only clubs (not even their
state: with one, the share film names no state at all) and with its
handicap chart placed by month, never by day, and
without what the golfer switched off (Course names, Map, Your handicap). "Send to my golf group" (right under the poster, above the
fold even at 375x553) shares the video (or the poster) plus the link and
no text, with "Share the poster" next to it; the switches, "Send my link"
and "Preview what friends see" follow. Closing the preview goes back to
the end screen with the switches as they were. Nothing is posted, stored or uploaded. If the phone can't make
the video (no WebCodecs or H.264, no file sharing, an encoder error, 8 s
without progress) the button shares the poster at once; there is never a
dead button. "Add past rounds" opens `/recent-rounds?from=recap` ("Add
rounds you played in 2026", the rounds already in the film, then "Watch my
2026 film again").

From 1 Dec to 15 Jan, `www.dogleg.io/j/{username}/r` shows signed-out
visitors the film's art (on screens 640 px tall or more), "@{username}'s
2026 in golf", "Make yours: add a few rounds you
remember…" and one button, Make my film (sign-up, then "Add rounds you
played in 2026", then their own film); the header's "Sign up free" goes
the same way there. A brand-new golfer who comes this way sees the 3-step
welcome screen only after their first film, on the next page they open
(never before or over the film); closing it there goes to the Feed when
that page is "Add rounds" (where closing the film leads back to). Inside
Instagram's, Facebook's, TikTok's and WhatsApp's own browsers the sign-up
from the film, like any invite link's, offers email only (Google refuses
to sign in there). Chat apps show the preview
"@{username}'s 2026 in golf" with `og-recap.png`. Outside those dates,
other codes, `/join/...` and signed-in visitors get exactly today's page.

**Until `year_wrap.sql` is pasted** the new app plays the **lite film**
from `get_year_recap` (fewer parts, no scorecards, map or chart, no video;
the poster and link work). The same happens if `get_year_wrap` ever fails
(reported to Sentry, except a dropped connection, which only logs a
warning). A browser that can't draw the film gets the old
story (StoryFallback) with its share fixes.

**Founder steps to go live**
1. Approve the Privacy Policy 3.6 text (`pages/PrivacyPolicy.js`, marked
   FOUNDER APPROVAL NEEDED; the text is in the build report).
2. The ads session gets the `/j/{username}/r` heads-up before the deploy
   ([google_ads.md](google_ads.md), "App changes that touch ads").
3. Merge and deploy; then paste `database/year_wrap.sql` last (after
   `claim_links.sql`). The report must end with `self-test | ok (N
   golfer-years)`, `video switch | true`, `get_year_wrap | ok`. Either order
   works; details, checks and rollback in
   [database/README.md](../database/README.md), "Year wrap v2".
4. Right after launch, the phone check ("After launch: the founder's phone
   check" in the database README): watch your film to the end in the installed app and
   in Safari, wait for "Send to my golf group" (under about 30 s), share
   the video to Messages, WhatsApp and Instagram (save, then post), check
   the serif face, and lock the phone mid-way (it starts again by itself).

**How the founder turns the video off** (one line in the Supabase SQL
editor; no deploy; the film, the poster and the link keep working; admins
keep the video for testing):

```sql
update public.app_settings set value = jsonb_set(value, '{video}', 'false') where key = 'year_wrap';
```

Back on: the same line with `'true'`. Re-pasting `year_wrap.sql` never
changes the switch.

**Checked before merge (integrator, 2026-12-02):**
- Jest 146 suites, 2,269 tests passed (1 todo), ESLint (only the 2 known
  AuthContext warnings), production build, `node --test` api 73/73,
  `run.sh year_wrap` in all 12 column-type variants (28/28 each), the full
  SQL suite (75/75, `integer[]`/`date`, production's types).
- Main bundle +465 B gzipped JS and +516 B gzipped CSS against a build of
  HEAD (all film code is in the lazy `/recap` chunk, about 50 KB gz;
  Mediabunny is its own chunk, 59 KB gz, fetched by the page only when a
  video will be made (the service worker precaches it like every lazy
  chunk); the US map 11 KB gz, only for a map).
- Playwright on the production build: 1-frame-per-second contact sheets
  for 13 personas at 390x844, 390x664, 375x667 and 375x553, plus three
  real `get_year_wrap` answers from the local Postgres; no page errors; no
  film text under 13 CSS px (13.0 at 375x553); posters 1080 x 1920; the
  privacy of "Preview what friends see"; reduced motion.
- The MP4 in headless Chromium for the 40-round persona: H.264 High,
  1080 x 1920, 30 fps, 48.5 s (= the plan then; 49.0 s since the round-3 fixes), moov before mdat, no audio,
  6.9 MB, about 10 s to make; its last frame is the poster. The automatic
  poster fallback with no WebCodecs, an encoder that throws mid-way and
  an encoder that stalls.
- `/j/alex_fairway/r` in and out of season, Make my film to sign-up, and
  the link preview through `vercel.json`'s bot rule and `api/og/invite.js`.

**Re-checked after the review fixes (2026-12-03):** a private round's
card no longer reaches the share film (its bars could be measured back
into hole scores) and a private-only club's state is gone from it; the v1
picture used as the poster follows "Your handicap"; B6's labels are never
crossed by the line; count-ups never run into their unit; closing the
preview goes back to the end screen; the share buttons are above the fold
at 375x553 and the bottom bar is opaque there; the film waits for a
profile that loads late (so the @username and link are in it); Privacy
3.6 says the film is on the profile all year. Jest 146 suites, 2,317
tests (1 todo), ESLint (the 2 known AuthContext warnings), the build,
`node --test` api 73/73, `run.sh year_wrap` in all 12 variants (28/28
each) and the full SQL suite (75/75); Playwright contact sheets for the
touched personas, the fold check at 375x553 to 390x844 and the controls.

**Re-checked after the round-2 fixes (2026-12-03):** the shared film's
handicap chart no longer places its dots by date (they gave back the
day, and so the weekday, of every rated round, private ones included): the
share film keeps each point's month only and the season low has no date;
on the end card and poster every stat label sits under its own number
(rows 314/366/418, the header 14 u higher, one stat drawn large); the
best round without a card, 7 to 20 birdies, the pars, a one-course film
without a skyline and the map borders were re-laid; the MP4 carries no
creation time; a phone that can share pictures but not videos gets the
poster at once; a dropped connection no longer reports to Sentry; the
landing shows the film art (on screens 640 px tall or more, so Make my
film stays above the fold at 375x553); Privacy 3.6 lists everything the
film can draw. Jest 146 suites, 2,339 tests (1 todo), ESLint (the 2 known
AuthContext warnings), the build, `node --test` api 73/73, `run.sh
year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75); Playwright contact sheets and posters for all 22 personas and
the three real SQL answers at 390x844, 375x667 and 375x553 (69 runs, no
page errors, no film text under 13 CSS px), the MP4 smoke (no creation
time in the file) and the landing at 375x553 to 390x844.

**Re-checked after the round-3 fixes (2026-12-03):** the map's state
borders and replay arcs no longer run outside the map (one crossed the
title, a caption and, in the shared video, the `@username` watermark): they
are clipped to the map box, and a long end line wraps onto two lines; the
shared map's line is now the two named courses farthest apart ("Farthest
apart: Papago and Starr Pass, 101 miles"), and the shared film names no
state when a private-only club is in another one; the end card's
under-par label says what the year had (`EAGLES`, `HOLES IN ONE`,
`BIRDIES & EAGLES`), not always `BIRDIES`; the birdie grid is 6.5 s, so
its last line is readable for at least 1.7 s (was about 0.35 s); count-ups
start at 10; the 2-column course tiles, the handicap card without a chart
and the birdie flag were re-laid; the player's chip says "Different in
your video" for the map; shares carry no title (the file and the link
only); the landing judges the season on New York's calendar like the
preview, and the preview is cached for a day except near the season's
ends; the sign-up form after Make my film says what happens next; the v1
picture used as the poster leaves out a private best round's to-par;
a course's card in `year_wrap.sql` never comes from a nine read as a
nine-hole course when a full card exists. Jest 146 suites, 2,364 tests (1
todo), also with the clock moved to 10 Feb and 4 Jul 2027; ESLint (the 2
known AuthContext warnings); the build; `node --test` api 74/74; `run.sh
year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75). Main bundle against a build of `master`: +2.2 KB gzipped JS and
+0.6 KB gzipped CSS; the `/recap` chunk 54 KB gz. The service worker's
precache: 36 files, about 2.25 MB (680 KB to download), against 32 files
and 1.8 MB before. Playwright contact sheets for every persona at 390x844,
the touched ones at 375x667 and 375x553 and the three real SQL answers
(41 runs, no page errors, no film text under 13 CSS px);
the exported MP4s: `rich` 49.0 s and the mixed-states map 35.7 s, with no
stroke outside the map box in any map frame.

**Founder tweaks (2026-12-03, after round 3):** a new golfer from the
landing now sees their first film before the welcome screen
(`ProtectedRoute.js`: the wait covers `/recent-rounds?from=recap` and the
`/recap` visit opened from there, then ends for good on the next page, so
a golfer who never opens the film gets it on the first other page); the
header's "Sign up free" on the landing goes the way of Make my film
(`PublicShell.js`, same `recap_landing_start`, same invite channel, gclid
untouched), and everywhere else is unchanged. Jest 147 suites, 2,379
tests (1 todo), also with the clock moved to 10 Feb and 4 Jul 2027; ESLint
(the 2 known AuthContext warnings); the build (main bundle +0.4 KB gzipped
JS against the round-3 build); `node --test` api 74/74. Playwright on the
production build: the header's "Sign up free" on `/j/alex_fairway/r` (also
with `?gclid=`) in season opens sign-up with the film line and then
`/recent-rounds?from=recap`, sends `recap_landing_start { year }`, keeps the
invite's `recap` channel and the first-visit record's `ad_click`; out of
season, on `/join/...` and on `/j/.../c` it is the plain invite sign-up.

**Re-checked after the final-pass fixes (2026-12-03):** the shared film
no longer reads where a club played only in private rounds is (comparing
its state with the public clubs' told viewers whether the private rounds
were played elsewhere): with such a club it names no state
(`shareStates`); whether the shared map replays is judged from public
rounds only; the map part is 8.0 s, so its end line ("Farthest apart:
…") reads for 1.65 s (was 0.65 s; films now run up to 50.0 s, `rich`
50.0 s) and the handicap chart's line for 1.75 s (was 1.35 s); after the
first film, the welcome screen's "Take me to my feed" opens the Feed, not
an empty "Add rounds" form (`ProtectedRoute`); inside Instagram's and the
other in-app browsers the film's sign-up (and any invite link's) hides
"Continue with Google", which Google refuses there; the sign-up success
line on the film path says where the email link leads; "Add rounds you
played in 2026" says the film's year in its text, keeps its date box to
that year and links to the film before any round is saved; the v1
picture standing in for the poster leaves out the to-par when v1's best
round is private (a year of 150+ rounds), and the v1 story's picture
after an engine failure on the end screen keeps the golfer's switches.
Jest 147 suites, 2,404 tests (1 todo), also with the clock moved to 10
Feb and 4 Jul 2027; ESLint (the 2 known AuthContext warnings); the build;
`node --test` api 74/74; the full SQL suite (75/75; `year_wrap.sql`
unchanged). The reviewers' privacy probes (the differential one over 146
cases and 137,730 frames now finds 0 differences) and, on the production
build in Chromium, the funnel at 390x844 and 375x667 ("Take me to my
feed" ends on the Feed; one `sign_up`), the Instagram sign-up (no Google
button), the fillText timeline (the map's end line fully in for 1.6-1.7
s, the chart line 1.7-1.8 s) and the `rich` MP4 (50.0 s).

**Re-checked after the final-pass round 2 fixes (2026-12-03):** nothing in
the shared film depends any more on where or when a private round was
played. Before, `get_year_wrap` ranks clubs and courses and picks a
course's hole lengths from every round, private ones included, and the
share film used that: the course tiles' and map pins' order changed with
the club of a private round, a club's skyline could be the course or tees
of private rounds (one club: "18 holes, 7,712 yards" from a private round
off the back tees, while the public rounds were from the 6,902-yard
tees), and the rounds' date order put a private round between the public
rounds whose dates the map prints ("Papago / ROUND 2 / Grayhawk", "Dec 3",
"Dec 10"). Now the share film orders its rounds month by month, public
ones by date and then private ones; its tiles, pins and skylines come
from public rounds only; its hole of the year never wins on a private
hole's stroke index; its best-ball card is judged against public rounds;
a private best round's tag is only what the score says ("Broke 80", never
"First time under 80"); and "hole by hole" on the cover counts private
rounds as totals. `year_wrap.sql`: a course typed in by hand takes its
state and name from its public rounds when it has any. Also: the
add-rounds form links to the film only when the golfer already has a
round of that year on Dogleg (a brand-new golfer from the landing opened
"No rounds in 2026 yet" from it, and closing that put the welcome screen
over the form and lost the film path); the empty film offers "Add rounds
you played in 2026"; the welcome screen over the film's own "Add past
rounds" closes onto that page; inside Instagram and the other in-app
browsers the sign-up form says "Want to use Google? Go back to the link
and open it in Safari or Chrome (…)" (sign-in keeps "Signed up with
Google? …"). Privacy 3.6 is unchanged (the code now matches "only its
numbers and its month" more closely). Jest 148 suites, 2,422 tests (1
todo), also with the clock moved to 10 Feb 2027; ESLint (the 2 known
AuthContext warnings); the build (main bundle +40 B gzipped against the
round-1 fixes; the `/recap` chunk 55.0 KB gz); `node --test` api 74/74;
`run.sh year_wrap` in all 12 variants (28/28 each) and the full SQL suite
(75/75, `integer[]`/`date`). The reviewers' probes again (the
differential one over 146 cases and 137,730 frames, the sweep over 944
switch sets and 132,698 frames: 0 differences) and their real
`get_year_wrap` answers replayed through the client; on the production
build in Chromium, the share MP4 of the two-course case (the shared tile
draws its public course's own hole lengths), the funnel (no film link on
a new golfer's form, then 3 rounds, the film, the welcome, the Feed; one
`sign_up`), "Add past rounds" after the first film and the empty film at
390x844 and 375x553.

**Known limits**
- Two leftovers in the shared film's privacy, both rare: when a private
  round ties the year's best score with a public one, which of the two is
  the shared best round follows v1's rule (the latest), so it tells
  whether the private one came after; and with more than 40 clubs (or
  150 rounds) the clubs and rounds `get_year_wrap` returns are its own
  pick, private rounds counted.
- **No iPhone yet.** Encode speed on a phone, the share sheet with an MP4,
  press-and-hold save and the installed app are only tested in Chromium.
  That is the founder's post-launch check; the kill switch is the answer
  if the video misbehaves.
- The lite film can't tell a first handicap from an older one when v1's
  January value is empty (it says "My first Dogleg handicap").
- The welcome screen's wait through the first film lives in memory: if
  the film page itself is reloaded, the welcome screen shows first (as
  for `/recap` opened any other way).
- A Google sign-up from the landing comes back to the home address and
  the app then opens the saved page, "Add rounds you played in 2026" (the
  username comes first there). In a real browser the profile is usually
  still loading at that moment, so there is no welcome screen first;
  only if the profile has already loaded can the welcome screen show
  before the page (the trip then continues after it). A rare timing case;
  email sign-ups go straight to the page.
- The preview and the landing both judge the season on New York's
  calendar (the landing falls back to the phone's date only when the
  browser has no time-zone data). A `/j/.../r` preview is cached for a
  day, or for an hour when the season starts or ends within the next 24
  hours, so a chat app's copy never outlives the season by more than an
  hour.
- `tenure.joined_on` is the UTC sign-up date, so "My first season" can be
  off by a day around New Year.
- A regional map zooms to at least 0.25° around the courses (the spec said
  0.6°), so a one-metro year fills the frame.

## Claim your round v1 (2026-12-02, merged as PRs #23 and #24, live)

Built from [growth_plan.md](growth_plan.md) section 6 (section 6.11 lists
where the build differs from the spec). Merged (PR #23, then #24 "Played
with: adding someone saves at once") and live. This section was written
while it was being built: its "not merged" founder steps are history.

**What it does.** Mike types "Jake" and "Dave" in "Who'd you play with?"
and sends one link to his group chat (or each friend their own link),
shared as the link alone. Jake opens `www.dogleg.io/c/<link>`, taps his
name, types his score and taps "Claim my round"; signs up or in if he
needs to; then Add Round opens filled in with Mike's course, tees, date
and Jake's score. Nothing posts until Jake taps Save Round. Mike hears
once, through the existing "jake logged their score from your round: 91".
A claim itself notifies nobody. Dave can tap "Remove my name" without an
account. Mike sees each name's state (Not opened, Opened, Claimed by
@jake, taken off) and whether the group link was opened. Also built:
- "👥 Tag your group" in your own round card's menu, to tag (and get
  links for) a round you posted earlier;
- **Profile → Notifications:** switches for Reactions, Comments, Replies
  and mentions, New followers, Playing partners, Friends' rounds and Mute
  all, enforced by the database for every kind of notification;
- the link preview in chat apps ("mike logged your round at Rancho Park"),
  never with a score;
- partner notifications ("played with you", "logged their score") now go
  out only for a round played in the last 7 days and posted within 7 days
  of playing it;
- the counts-only weekly scoreboard, `database/scoreboard/claims.sql`
  (growth plan section 4).

**Until the SQL is pasted the app behaves exactly as today** (the picker
still shows "Send Jake this round"; no Tag your group, no Notifications
section; a sign-up sends the same details as today). The only difference
is invisible: a few "Failed to load resource" 404s in the browser console
while the app checks whether the claim functions exist. Also waiting for
the SQL: a reaction or comment tapped on a shared round before an email
sign-up will survive confirming the email in another browser (kept in the
sign-up details; the app always asks before sending it). The app adds it
to the sign-up details only once `claim_links.sql` is in, so it goes live
with the claim links and the privacy wording.

**Founder steps to go live** (details, checks and rollback:
[database/README.md](../database/README.md), "Claim your round"):
1. Approve the Privacy Policy wording (`PrivacyPolicy.js`, marked FOUNDER
   APPROVAL NEEDED): the "Names your playing partners type." paragraph
   (growth plan 6.7, plus "and the usernames of golfers who already
   claimed theirs", since the group page shows them, and two sentences on
   what is kept after "Remove my name" and on the poster seeing whether
   each link was opened, plus what happens when a claimer is taken off),
   the claim sentence under "Invites" in section 1, the Notifications
   sentence in section 4 and the browser storage and sign-up details
   sentences in section 6. It goes live with the app (step 3), before the
   SQL, so approve it first and paste the SQL (step 4) the same day.
2. Supabase → Authentication → URL Configuration → Redirect URLs: allow
   `https://www.dogleg.io/c/**`.
3. Merge the app.
4. Paste, in this order, each whole file: `social_growth.sql`,
   `weekly_card.sql`, `growth_tracking.sql` (all three changed), then
   `claim_links.sql` (new). The last report line must be `claims | ok`.
5. A test claim with a second account, then the checks by hand on an
   iPhone and an Android phone (iMessage and WhatsApp previews, email
   confirmation in the Gmail app, sign-up inside Instagram's browser).
   **Go-live blocker:** a claim link tapped inside WhatsApp must open the
   app, not the preview page. If it opens the preview page, switch claims
   off with the kill switch below until `vercel.json` is fixed.

**The three founder choices** (built with the recommended defaults; each
is one line in the SQL editor, no re-paste, no app change):
- Mutual follow when a friend claims: **yes**. To turn it off:
  `update public.app_settings set value = jsonb_set(value, '{mutual_follow}', 'false') where key = 'claims';`
  Worth knowing when deciding: anyone holding the group link can claim a
  typed name, and with mutual follow on the poster then follows them
  (which also lets them tag the poster). The poster sees "Claimed by
  @username" and can take them off (and type the name again in the same
  save). They then can't claim on that round again, and the follow their
  claim made for the poster is taken back (unless they are still on
  another of his rounds), so they can't tag him any more either.
- Claims count on Weekly Card hole 6 (Bring a Friend): **no**. To count
  them: `update public.app_settings set value = jsonb_set(value, '{count_on_weekly_card}', 'true') where key = 'claims';`
- Previews and the claim page show the poster's **username**. For first
  names: `update public.app_settings set value = jsonb_set(value, '{poster_name}', '"first_name"') where key = 'claims';`
- Kill switch (every link "unavailable", nothing deleted):
  `update public.app_settings set value = jsonb_set(value, '{enabled}', 'false') where key = 'claims';`

**Known limits** (say so to the founder):
- The 7-day rule also covers a claim: a friend who claims and posts more
  than 7 days after the round (links work for 30 days) links quietly, and
  the poster isn't told.
- Google Analytics sees `/c/<link>` page addresses (the Google tag setup
  was left alone because of the ads rules). Vercel Analytics and the
  first-visit record keep only `/c`. The claimer's score is in no
  address (it travels in the page's history state).
- Anyone holding a group link can claim any typed name, or take every
  typed name off, without limit beyond 5 claims a day per golfer (a
  claim taken off again still counts for 24 hours after it was taken
  off). If the poster takes a wrong claimer off, the follow back the claim
  made for him goes too, unless they are still on another of his rounds. The
  scoreboard's guardrail rows are the check. The poster's chip says
  "Dave's name was removed from this round" (not that the friend did it),
  and a taken-off name can't be typed on that round again. The group link
  can't be changed for a new one, and the poster can't put a removed name
  back.
- In WhatsApp's own browser, a claim link may open the preview page
  instead of the app if WhatsApp says "WhatsApp" in its browser's name
  (the preview rule in `vercel.json` matches it). `/rounds/` and
  `/join/` links already work that way. Check on real phones.
- `claim_signup_claim` removes the claim from the sign-up details itself
  if Supabase lets the database do that; if not, it carries on (the app
  removes it too). Only production can tell.
- An "already on Dogleg" golfer with an old username that doesn't follow
  today's username rules (3-20 letters, digits or _) can't be shown on a
  claim page; the app's username screen has always enforced the rule.

**Checks run on the branch:** the full SQL suite in all 12 column-type
variants (71 of 71 files in each, including seven new claim test files and
the new scoreboard test); a real end-to-end of the claim flow in the
local test database, with the app's own code reading those exact replies;
Jest (122 suites, 1,840 tests), ESLint (no errors), the production build,
and the link-preview tests (60). After the review fixes the README's
rollback block was run again on a scratch copy (the columns go, partner
saves still work, `claim_links.sql` pastes again cleanly). After the
second review: taking a wrong claimer off now sticks (new
`test_claim_70_taken_off.sql`), the sign-up details never carry a claim
older than a day, Profile → Notifications no longer flashes before the
SQL is in, and the first download is about 5 kB smaller again ("Tag your
group" and Notifications load only when shown). After the third review
(all three reviewers: ship): taking a claimer off (or the claimer taking
themselves off) also takes back the follow the claim made for the poster,
a claim taken off still counts toward 5 a day, the claimer's score moved
out of the Add Round address into the page's history state, a new
claimer's "Add your recent rounds" no longer opens the welcome screens,
opening your own link signed out no longer shows "expired", and two sign-in
screen lines were fixed.

## Baseline (2026-11-30, from `database/scoreboard/baseline.sql`)

Google Ads started about 2026-11-22. Compare later runs with this one.

- **Accounts:** 99 in total.
  - 87 have confirmed their email; 12 haven't.
  - 91 have a username; 8 don't.
  - 16 have ever posted a round, with 130 rounds posted in all.
- **Sign-ups:** none from 2026-09-01 through the week of 2026-11-16.
  - Week of 2026-11-23 (the first week of ads): 13 sign-ups. 5 of them
    (38%) posted a round within 7 days, and that count is still rising.
  - Week of 2026-11-30, so far: 1.
- **Active golfers** (posted, reacted or commented):
  - 0-1 a week through mid-November.
  - Week of 2026-11-23: 6 (5 posted a round, 1 reacted, 1 commented).
- **Where golfers played (last 60 days):** FL 8 rounds, AZ 8, TX 7, NV 3,
  CA 2, AL 1. These match the ad states.
- **Invites and sign-up sources:** none recorded yet. Recording started on
  2026-11-30, when `growth_tracking.sql` went in.
- **Weekly Card:** 4 cards stored for 1 golfer; 2 golfers have opened it.

## Social growth release (2026-11-29, on a branch)

Built on `claude/sleepy-carson-xx3ek6`, not yet on `master`. To go live:
merge the app first, then paste `database/feed_algorithm.sql`,
`database/social_growth.sql` and, last, `database/weekly_card.sql` (order,
checks and rollback: [database/README.md](../database/README.md), "The
social growth release" and "The Weekly Card"). The new app hides every new
section until its SQL exists, so a skipped file shows no error: that
feature just never appears.

- **Newsletter opt-in:** the unticked box at email sign-up and now at Google
  sign-up (username screen), a switch on Profile, the choice stored privately
  in `email_preferences` with consent time and source, and Admin → Growth →
  Download CSV for an email tool, plus a Download opt-outs CSV to upload
  there as unsubscribes before each send (a fresh import never removes
  anyone who switched it off in the app).
- **Welcome screen for new accounts:** follow suggestions (the inviter's
  circle, the admin's "Dogleg picks", golfers near me, popular and active
  golfers; the best 8 ticked), search for friends, Invite, then "Post my
  first round". Feeds of golfers following fewer than 5 people are
  backfilled with recent community rounds; the empty feed shows golfers to
  follow.
- **Invites:** joining from a link follows the inviter, the inviter
  gets "joined from your invite", profiles show how many golfers someone
  brought in.
- **Notifications:** milestones to followers, rounds to mutual follows,
  @mentions, "also commented", partner tags, "joined from your invite"; the
  bell renders every type and offers "return the favor" reactions.
- **Posting and photos:** add a photo or caption after posting (card menu,
  photo tile, post-round screen), bigger photo button in score entry.
- **Comments:** Reply, @mention links, "Be the first to tell @mike...".
  The one-tap comment chips were removed (November 2026): comments are
  always typed by the golfer.
- **"Who'd you play with?"** partner tags, with a prefilled "Log your
  score" for the partner and linked rounds (or "Link my 88" when they
  already posted that game).
- **The Dogleg Cup** (weekly friends board by Dogleg Score), a **Getting
  started** checklist, **shared-round intents** (react or comment signed
  out, sent after sign-up; any sign-in that didn't start from that round is
  asked first), **Copy for group chat**, and **Your 2026 on Dogleg** at
  `/recap`.
- **The Weekly Card** (`weekly_card.sql`, design in
  [weekly_card.md](weekly_card.md)): a six-hole social scorecard every
  Monday (post a round, cheer friends, get answered, welcome a new golfer,
  play with a Dogleg friend, bring a friend in), scored like golf with no
  bogeys. A ⛳ chip in the top bar that opens a "This week" sheet (the card
  and the Dogleg Cup), a "This week" card after the 4th round on the Feed,
  a red or gold avatar ring after a
  week 4 or 6 under, the Card Book on profiles, and the Monday reveal with a
  share card. Kill switch, tuning and rollback:
  [database/README.md](../database/README.md), "The Weekly Card".
- **Privacy Policy** updated (newsletter switch and email service, invites,
  location for nearby golfers).
- **Where golfers come from** (2026-11-30, `database/growth_tracking.sql`,
  paste it after `social_growth.sql`): every invite link says where it was
  shared from (`?ch=`, or the short `www.dogleg.io/j/<username>/r` printed
  on the year-in-review image), round share links name the sharer
  (`?via=`) so a sign-up from a shared round follows and credits them,
  invites survive confirming the email in another browser, and each new
  golfer's first visit (campaign tags, ad click yes/no, referring site,
  landing page, friend tags; friend tags only in the EEA/UK/CH or with
  analytics off) is stored once in the private `signup_attribution` table.
  Invite buttons on the share and post-round screens, links on
  `www.dogleg.io`, and a first-round Google Ads conversion waiting for its
  label. The Privacy Policy covers it; the founder approves that wording
  before it goes live. Details: [ai_context.md](ai_context.md), "Where
  golfers come from".
- **Handicap calculator and "Add your recent rounds"** (2026-11-30, built,
  ships after the founder approves the Privacy Policy wording; growth plan):
  - `www.dogleg.io/handicap`, signed out (the Google Ads landing page for
    "handicap calculator" searches): pick course and tees, type 3-5 recent
    rounds (up to 20), and get "Your handicap estimate: 14.2", labelled
    "WHS-style estimate, not an official Handicap Index", with each round's
    differential. `database/handicap_page.sql` (new) works it out with the
    stats engine's own functions and saves nothing; the SQL tests prove it
    equals the index the app shows after saving the same rounds. "Save these
    and keep it automatic" carries the rounds through sign-up (browser and
    sign-up details; each round leaves both once saved or handed to Add
    Round, and the sign-up details' copy goes after 30 days).
  - "Add your recent rounds" (`/recent-rounds`): rounds from the last 12
    months played 9 or more days ago, saved as total-only rounds when the
    golfer taps Save; shows the new handicap index. A calculator round from
    the last 8 days is listed apart with "Post with Add Round" (Add Round
    opens with it filled in and it posts like any new round); one already
    in the account is left out. Offered on the welcome screen from December
    to February (always, and first, with calculator rounds) and on the
    Stats tab while there is no handicap.
  - Weekly Card fix: rounds entered after the fact (played more than 7 days
    before posting, the notifications' rule) never take a new golfer's
    Welcome Committee places; the first real round still does, and (in the
    golfer's first 30 days) still gets the "posted their first round" note
    to followers (`social_growth.sql` and `weekly_card.sql`, December
    versions).
  - `handicap_page.sql` also adds an index on `tees.course_id` (none
    existed), so the public functions read only the tees they need.
  - To go live: paste `social_growth.sql`, `weekly_card.sql`,
    `growth_tracking.sql`, then `handicap_page.sql`
    ([database/README.md](../database/README.md), "The handicap
    calculator"). Until `handicap_page.sql` is in, /handicap says "coming
    soon" and "Add your recent rounds" stays hidden. Tell the ads session
    about /handicap before it ships. The founder confirmed a live estimate
    on 2026-11-30; the homepage footer then got a "Handicap calculator" link.

The ranked list of what to build next is in
[feature_ideas.md](feature_ideas.md).

## Shipped

This list was checked against the code on 2026-11-20. How it works is in
[ai_context.md](ai_context.md).

### Accounts
- Email/password and Google sign-in (Supabase Auth), and password reset. An
  expired or used reset link now offers a new one.
- New Google users pick a username before using the app.
- After signing in you go back to the page you started from, including
  shared round links and Google sign-in.
- Switching tabs on a phone doesn't log you out. The session is refreshed
  only when it's about to expire.

### Posting rounds
- Course search across 22,000+ US courses by name, by location
  (city/state/zip) or nearby (within 15 miles).
- Score entry:
  - Quick Score with an 18/9-holes switch and front/back nine, or hole by
    hole with optional putts.
  - The tee you used last at that course is picked for you.
  - Photo and caption.
- Score limits are checked in the browser and again in the database.
  Saving is retry-safe, so a lost reply never posts a round twice.
- Photos are re-encoded to JPEG before upload, which removes GPS and other
  EXIF data. If an upload fails, you can try again or post without the photo.
- After posting, a summary shows the Dogleg Score, strokes vs your usual,
  badges, handicap progress, and Share / View round buttons.
- My Rounds. You can delete your own round, and that also removes its photo.

### Stats (shipped July 5–6, 2026)
- Automatic WHS-style handicap index: best 8 of the last 20 differentials.
  Nine-hole rounds count through the WHS 2024 expected-score method, and
  pairs of nines can bootstrap a first index.
- Dogleg Score (0.0–10.0) and achievement badges on every round card.
- A Stats tab (the fourth tab) with trends, splits, putting and most-played
  courses.
- Course pages with a leaderboard at `/courses/:courseId`.
- The brand flipped to "The Strava for golf" on the landing page, title,
  meta tags and manifest. Background:
  [stats_pivot_plan.md](stats_pivot_plan.md).

### Social
- The feed is chronological. An admin sets one mode for everyone
  (following, mixed or discover), and discovery rounds show why they appear.
- Follow and unfollow, follower/following lists, user search.
- Emoji reactions (8 types) and comments (up to 280 characters; you can
  delete your own).
- In-app notifications for comments, reactions and follows:
  - a bell with a red dot, the last 30 days, and follow-back buttons;
  - the app checks every 30 seconds;
  - database triggers create them, with duplicates removed since July 2026.
- Profiles: edit your own (avatar, bio, manual handicap), and view other
  golfers' profiles.
- Round pages with short links (`/rounds/ABC123`) and a share sheet with a
  share-card image. Since November 2026, shared links open for signed-out
  visitors and give a proper link preview.

### Admin (for accounts with `profiles.is_admin`)
- `/admin`: overview.
- `/admin/analytics`: growth, activity, engagement, top rounds and emoji
  breakdown. Its RPCs live only in production.
- `/admin/stats-engine`: engine health, a per-user "why no handicap?"
  diagnostic, retention cohorts.
- `/admin/feed-algorithm`: feed mode and page size, saved in `app_settings`.
- `/admin/moderation`: users, rounds and comments. You can hide a round or
  comment, remove all of a user's content, and ban or unban a user.

### Infrastructure
- Analytics: Google Analytics with Consent Mode v2 and an on/off switch on
  the Privacy page, plus Vercel Web Analytics.
- Errors: an error boundary with Reload / Go home, and optional Sentry (when
  `REACT_APP_SENTRY_DSN` is set).
- Unit tests, link-preview function tests, a local Postgres harness for the
  SQL, and GitHub Actions CI on every push.

## November 2026 hardening pass (2026-11-20)

These come from the branch's commit messages (`git log 76adfc1..`):

- **Test harness:** a local Postgres harness for `database/*.sql`, with
  Supabase's roles, `auth.uid()` and default grants. It applies every file
  twice.
- **App shell:**
  - One shell for every signed-in page, with the tabs in the URL, so Back,
    refresh and links behave.
  - Safer auth flows: you return to the page you started from, password
    reset checks for real errors, and the username gate covers every page.
  - Code splitting cut the main bundle from 321 kB to 155 kB (gzipped).
  - An error boundary, plus optional Sentry.
  - `isAdmin(profile)` reads `profiles.is_admin`, the hard-coded admin
    email is gone, and Ban/Unban works again in moderation.
- **Public round page and link previews:**
  - Shared links work signed out, read-only, through `get_public_round`.
  - The share text is honest: "I shot" only for your own round.
  - A Vercel function serves Open Graph tags to preview bots.
- **Lists:** the Feed, My Rounds and profiles no longer fetch a page twice
  or skip one. A failed load shows Retry. Other people's private rounds
  are hidden on profiles.
- **Stats engine:**
  - Stats can't be forged: the insert trigger ignores client-sent stats and
    reads ratings and pars from the database.
  - `holes_declared` (9/18), and score limits (SQLSTATE `23514`).
  - Posting an older round, deleting, hiding or editing one re-scores the
    golfer's later rounds.
  - Faster: a normal post went from 479 ms to about 40 ms for a 300-round
    golfer on the harness.
  - `stats_layer.sql` is now safe to re-run and never rewrites history. The
    full recompute moved to `stats_backfill.sql`, and
    `repair_nine_hole_totals.sql` fixes nine-hole rounds that were scored as
    18 holes.
- **Score entry:** the 9/18 switch, the limits, retry-safe saves, photo
  re-encoding that strips EXIF/GPS, "Try again / Post without photo", and
  the post-round summary instead of an alert.
- **Images:** icons and logos at their real sizes. Before, a first-time
  visitor downloaded about 7 MB of 2048 px originals. Added a maskable
  icon, an Apple touch icon and a link-preview image.
- **Privacy:** Google Analytics Consent Mode v2 with the Privacy-page
  switch. The Privacy Policy and Terms were rewritten to describe only what
  exists.
- **Security SQL** (`security_hardening.sql`):
  - Closes the hole that let any user make themselves an admin, lift a ban
    or set their own handicap index.
  - Computed round columns are server-only.
  - Policies for own rows only, no posting while banned, and hiding private
    or banned users' rounds.
  - `get_public_round`.
  - Keeps the production stopgap trigger as a second lock.
- **Tests and CI:** real unit tests for the helpers that PRs #3–#6 kept
  fixing, and `.github/workflows/ci.yml`.
- **Clean-up:** removed `analyticsService.js` (never imported),
  `store.js`, `reportWebVitals.js` and template files, and uninstalled
  zustand, web-vitals, react-icons and html2canvas.

## Corrections to earlier versions of these docs

- **"Soft delete pattern with is_deleted flags (never hard delete)":**
  wrong. A user's own rounds and comments are hard-deleted
  (`roundsService.deleteRound` and `deleteComment`). Only moderators hide
  content with `is_deleted`.
- **"Session tracking and page view analytics" (admin analytics):** never
  shipped. `analyticsService.js` was never imported and is now deleted.
  Analytics is Google Analytics (Consent Mode v2) plus Vercel Web Analytics.
- **"Moderation actions logged for audit trail":** unverified. Nothing in git
  writes `moderation_log`, and the moderation RPCs live only in production.
- **"Smart blended feed, 70% following / 30% discovery, 0.6·recency + ...":**
  out of date. The live feed is chronological
  (`get_feed_chronological_mixed`), and the scored blend is legacy and
  unused. The admin discovery-ratio slider has no effect.
- **Feed settings "stored in localStorage":** they're global, in
  `app_settings`. localStorage is only a fallback copy.
- **Admin "restricted by email":** admin is `profiles.is_admin`, and the
  hard-coded email was removed.
- **"Auth not yet implemented", "works offline", "offline-first":** auth is
  live. The app is not offline-first: only the installed iPhone app has a
  service worker (since December 2026), and it only keeps a copy of the
  app's own code so the app can open with a slow or missing connection.
  Data still needs the network.
- **"Rounds can be public or private", "users control who can follow
  them":** the database hides private rounds, but the app has no control to
  make a round private. There are no follow approvals.
- **"De-emphasize the Strava angle":** superseded in July 2026. Dogleg is
  stats-first.
- **Older tech claims:**
  - Vite, Zustand: wrong. The app uses Create React App and has no state
    library. Workbox is used only for the installed iPhone app's small
    service worker (December 2026), through Create React App's build.
  - "3-tab navigation": there are 4 tabs.
  - The reactions column is called `reaction_type`, not `emoji`.
  - Photos are re-encoded to at most 1 MB, not "target 4.9 MB".
  - `database/schema.sql`, `schema-social.sql`, `admin/index.html` and
    `npm run import` don't exist.

## Known gaps

- **The production base schema is not in git:** the tables, most policies
  and about 19 RPCs. How to pull it is in
  [database/README.md](../database/README.md) ("Put the real production
  schema in git").
- **Production-only checks still to do by hand** (database/README.md, "Still
  to check by hand in production"):
  - whether `get_my_rounds_with_everything` is `SECURITY DEFINER`;
  - that each admin analytics RPC checks `is_admin()`;
  - the storage bucket policies.
- **Moderation:** whether there's an audit trail is unknown (see above).
  Banned users' comments still show inside the signed-in app; "Delete All
  Content" removes them.
- **No in-app control** to make a round private.
- **Feed:** the discovery-ratio slider does nothing, and the popular
  threshold isn't saved (see the header of `database/feed_algorithm.sql`).
- **Notifications** are in-app only (no push, no email), and nothing works
  offline. Push is the top "needs keys" item in feature_ideas.md.
- **Partner tags by name** (friends not on Dogleg) stay names after the
  friend joins; claim links are on the roadmap.
- **Production-only checks for the social release:** the "update own rounds"
  policy (adding a photo or caption after posting) and the round-photos
  storage policy for `{userId}/{roundId}-{tag}.jpg` (database/README.md,
  "Things only production can answer").
- **No in-app account deletion.** The Privacy Policy describes the manual
  request.
- **Google Ads:** the Search account still needs its stats-first restructure
  (the checklist at the top of [google_ads.md](google_ads.md)).

## Next steps

0. Ship the social growth release: merge the app, then paste
   `feed_algorithm.sql`, `social_growth.sql` and `weekly_card.sql` (in that
   order), then pick 5-10 "Dogleg picks" in Admin → Growth.
   0a. The handicap calculator: approve its Privacy Policy wording, tell the
   ads session, then paste the four files in the order database/README.md
   gives ("The handicap calculator") and do its checks.
   0b. Claim your round v1 is merged and live ([Claim your round
   v1](#claim-your-round-v1-2026-12-02-merged-as-prs-23-and-24-live));
   run `database/scoreboard/claims.sql` weekly.

1. Run the November SQL in production and do its checks
   ([database/README.md](../database/README.md)), then merge this branch to
   `master`.
2. Put the production schema in git, then do the production-only checks
   above.
3. Restructure the Google Ads Search account
   ([google_ads.md](google_ads.md)).
4. Feed upgrades that `database/feed_algorithm.sql` lists as approved but not
   built: adaptive per-user discovery backfill, and stat-aware discovery
   ranking.
