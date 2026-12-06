# 📣 Dogleg — Google Ads Copy & Keywords

## ✅ App ↔ Ads alignment: the source of truth (updated 2026-11-30)

Everything below this section is **history** (the June social-first campaign
and the July positioning flip). When they disagree, this section wins.

Two Claude sessions work on this with the founder:
- **Ads session** ("Manage Dogleg's Google Ads"): owns the Google Ads account, ad
  copy, keywords, bids and budget. It doesn't touch the app's code.
- **App session**: owns the app, its landing pages and the conversion code.

Neither changes the spend rules (below) without the founder.

### Working agreement
- The app tells Ads **before** anything changes the landing page, the sign-up
  flow, the URLs or the conversion calls, and again when each change ships.
- Ads tells the app **before** ad copy promises a feature, and before the final URL
  or URL suffix changes.

### The live campaign
- **Campaign:** Search | Dogleg Core | US. It has two ad groups (since about
  13:30 UTC 2026-11-30):
  - **"Handicap calculator"** lands on `https://www.dogleg.io/handicap`.
    Keywords: golf handicap calculator, handicap calculator, calculate golf
    handicap, how to calculate golf handicap, how to get a golf handicap,
    golf handicap estimate, free golf handicap, golf handicap app, golf
    handicap tracker. Last week's only converting keywords were handicap
    searches, so this page now carries most paid sign-ups.
  - **"Ad group 1"** lands on the homepage and keeps the score and stats
    keywords. Its handicap keywords are paused. If /handicap clearly does
    worse than the homepage at about 100 clicks (on active golfers per
    click), Ads unpauses them.
- **Bidding:** Maximize Clicks, $2.50 max CPC, $25/day budget.
  - Google may spend up to 2× on a day, and caps a month near 30.4× the daily
    budget (about $760).
- **Geos:** FL, AZ, CA, TX, NV, SC (golf is played there in winter).
- **Negatives:** "handicap" is NOT blocked in the live campaign. Its negatives are
  set at ad group and campaign level. The one shared list ("Account negatives",
  38 terms) is attached only to the paused Search-Core campaign. Keep the
  `simulator` and `ghin` negatives.
- **Ads:** two responsive search ads are in a test. The new "Track Every Golf
  Round | Free Golf Handicap App" is running against the older "Strava for
  Golf" ad. The verdict is due about Dec 6, and the weaker ad gets paused. Both
  land on `https://www.dogleg.io/`.
- **Callouts:** Free forever, Automatic handicap, Post in 30 seconds and 22,000+
  courses. The homepage visibly shows "Post a round in 30 seconds", "22,000+
  courses built in" and "free, forever".
- **Keywords:**
  - **Phrase match:** golf handicap app, golf handicap tracker, golf score
    tracker, golf score app, golf scorecard app, golf stats app, golf stats
    tracker, free golf handicap, social golf app, golf app for friends.
  - **Exact match:** golf handicap app, golf tracking app, strava for golf.
- **Paused:** "Campaign #1" and "Search-Core". They still use the bare
  `dogleg.io` and stay paused.
- **Search demand (Nov 22-28):**
  - Most clicks: "handicap calculator" (15), "handicap calculator golf" (5),
    "golf score tracker" (3) and "golf handicap calculator free" (3).
  - Searches that led to a sign-up: "handicap calculator", "how do you
    calculate a handicap in golf" and "how to get your golf handicap".
  - **People search to calculate their handicap.**

### Landing pages
| URL | Status | What it promises |
|---|---|---|
| `https://www.dogleg.io/` | live | Track every round. Post a round in 30 seconds. Automatic handicap ("a real handicap that updates itself"). 0-10 Dogleg Score for every round. 22,000+ courses built in. Free, forever. **No calculator on this page**: the handicap appears once a golfer posts rounds. Since 2026-11-30 its footer has a small "Handicap calculator" link to /handicap, beside Terms and Privacy. It was added after a live estimate was confirmed, and the ads session was told first. Nothing else on the page changed. Source: `frontend/src/pages/LandingPage.js`. |
| `https://www.dogleg.io/handicap` | **app live 2026-11-30** (PR #17); the founder pasted the SQL the same day. Ads wait for the app session's go-ahead, given once a real estimate has been checked on the live site | Signed out, no sign-up needed. Heading "Calculate your golf handicap" and a 2-3 sentence answer (score differentials from course rating and slope; your best recent ones). **On the branch since 2026-12-06, not live yet (the founder's ask):** under the heading there is one short line instead, "Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.", and the answer sits below the calculator and the result, under its own heading "How a golf handicap is calculated". Search a course, pick the tees, type 3-5 recent rounds (up to 20; date and gross score) and tap "Calculate my handicap": "Your handicap estimate: 14.2" with the label "WHS-style estimate, not an official Handicap Index" right next to it, the note "An official index comes from a golf association.", how it was worked out and each round's differential. "Save these and keep it automatic" leads to sign-up, and the rounds carry over: after sign-in "Add your recent rounds" is filled in and the golfer taps Save (nothing is posted without that tap). One exception, stated under the button: a round played in the last 8 days counts in the estimate, but after sign-up it is posted with Add Round (it opens filled in, the golfer taps Save Round), like any new round, because "Add your recent rounds" only takes rounds from before then (so they notify nobody). The estimate equals the handicap the app shows once the same rounds are in (saved there, and posted with Add Round for any from the last 8 days). Page title "Golf Handicap Calculator (Free) \| Dogleg"; indexable. Until its SQL is pasted it says "The calculator is coming soon" (and still offers a free account), so don't send traffic before the app session says it's live. Source: `frontend/src/pages/HandicapPage.js`. |

`dogleg.io` redirects to `www.dogleg.io`, so final URLs use `https://www.dogleg.io/`.

When /handicap went live (2026-11-30):
- Ads moved the handicap keywords into their own ad group pointing there.
- The test runs about 100 clicks to each page.
- Judge the two pages on **active golfers per click**, not sign-ups.

#### What the /handicap ads promise (live 2026-11-30)
The page must keep showing every one of these. Before a change that would
make any of them untrue (for example the 3-5 round range, picking the course
and tees, or "no sign-up to calculate"), tell the founder and the ads
session, so the ad is edited first. `frontend/src/pages/HandicapPage.js`
says so in its header, and `HandicapPage.test.js` checks the page text.

- **Headlines:** Calculate Your Golf Handicap; Free Golf Handicap Calculator;
  No Sign-Up Needed to Calculate; Handicap From 3-5 Rounds; Uses Course Rating
  and Slope; Get Your Handicap Estimate; Free Golf Handicap Estimate; Keep It
  Automatic for Free; Type Your Recent Scores; Pick Your Course and Tees; Your
  Handicap Is Waiting; Golf Handicap Calculator; Track Every Golf Round; Free
  Golf Handicap App; Handicap Calculator for Golf.
- **Descriptions:**
  - "Pick your course and tees, type 3-5 recent scores and get a free handicap
    estimate."
  - "No sign-up needed to calculate. Save your rounds to keep your handicap
    automatic."
  - "Uses course rating and slope for each round. A free account keeps it
    updating."
  - "Calculate free, then save your scores to a free Dogleg account to keep it
    going."
- **Where the page shows each one:**

  This table is the page as it is on the branch
  `claude/beautiful-heisenberg-56xqqc` (2026-12-06: the founder asked for a
  short top, so the explanation moved below the calculator). It is not live
  until that branch is merged. On the live page until then, "3-5 rounds" and
  "course rating and slope" are in the long intro under the heading, and
  "free, no sign-up" is only in the note under the button.

  | Promise | Where on the page |
  |---|---|
  | Calculate your golf handicap | the heading |
  | Free, no sign-up to calculate | the intro ("Free, no sign-up needed."), and the note under the button |
  | 3-5 rounds, recent scores | the intro ("Enter 3 to 5 recent rounds"), the rows, and "How a golf handicap is calculated" below the calculator |
  | Pick the course and tees | the rows, and "How a golf handicap is calculated" ("when you pick your course and tees") |
  | Course rating and slope | "How a golf handicap is calculated", below the calculator and shown in every state (moved out of the intro 2026-12-06: the founder wanted the top short); each tee in the Tees list also shows its rating and slope as numbers |
  | An estimate | the intro ("get your handicap estimate"), the note under the button, "How a golf handicap is calculated" ("WHS-style estimate"), and the result |
  | Keep it automatic with a free account | before calculating, `APP_LINE` ("your handicap updates itself each time you post one", signed-out visitors); after, the result's "Save these and keep it automatic" and its note |
  | A free golf app that tracks every round | the line under the intro (`APP_LINE`, signed-out visitors), added 2026-11-30 for "Track Every Golf Round" and "Free Golf Handicap App" |

  The words, in `frontend/src/pages/HandicapPage.js`: the intro is
  `INTRO_LINE` ("Enter 3 to 5 recent rounds and get your handicap estimate.
  Free, no sign-up needed."), and the section below the calculator is
  `HOW_HEADING` and `HOW_TEXT`. In "coming soon" the intro is left out (it
  asks for rounds there is no form for); the heading, `APP_LINE` and the
  section below still show.

### Copy rules
- Never say "official", "USGA", "GHIN" or "Handicap Index" (the last is the
  USGA's term). Dogleg's handicap is WHS-style, not an official index. "A real
  handicap" matches the landing page and is fine.
- The homepage's own "📈 Automatic handicap index" (lower case) stays: the
  founder's call, 2026-11-30. The ad copy rule above is unchanged.
- No "calculator" until /handicap ships. After that, only in ads that land on
  /handicap.
- Every claim must be visible on the page the ad lands on. On /handicap
  that means: free, no sign-up to calculate, an estimate from 3-5 recent
  rounds, course rating and slope, "keep it automatic" after a free
  account. It is an estimate, never "official".
- The founder's rules apply to ads too:
  - no made-up social proof (no "join 10,000 golfers" unless it's true)
  - no vanity scarcity
  - no shaming

### Tracking
- **Final URL suffix** (campaign level):
  `utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&utm_term={keyword}`
- **Sign-up** (conversion action 7643722212): the **primary** goal.
  - Fired by `trackSignUpIfNew` in `frontend/src/utils/adsConversion.js`, from a
    `useEffect` in `frontend/src/context/AuthContext.js`, once per new account.
  - Keep it that way. Sign-ups from /handicap fire it exactly the same way.
- **First round** (`AW-17893516910/dRU9CIrOhcIdEO7MpdRC`): **secondary**, observe
  only.
  - Category "Page view", $1 value. Because it's secondary, it isn't counted in
    "Conversions" and doesn't affect bidding.
  - One per click, 90-day window, enhanced conversions off.
  - Fired once per golfer, when they post their first round, with the same
    consent rules as Sign-up. Rounds saved with "Add your recent rounds"
    count too (the first one saved is the golfer's first round).
- **GA4 events for /handicap** (observe only): `handicap_page_view`,
  `handicap_estimate_shown` (`rounds`), `handicap_save_click` (`rounds`), and
  `recent_rounds_saved` (`count`) after sign-up.
- **gclid:**
  - The app never strips it from the landing URL, so gtag's conversion linker
    reads it as usual.
  - Dogleg's own "how you found Dogleg" record stores only a yes/no for "an ad
    click id was present", never the id itself.
  - That record also stores the five utm fields, the referring site's host and
    the landing path, once per golfer at sign-up.
- **Consent:**
  - Google consent defaults to denied in the EEA, UK and Switzerland
    (`frontend/public/index.html`). Ads run in the US only.
  - People who turn analytics off on the Privacy page are respected by both
    conversions.

### Spend rules (approved by the founder in the app session, 2026-11-30)
- **Any budget raise still needs the founder's yes each time**, even when a
  rule's threshold is met. The rules say when to ask, not what to do without
  asking.
- **Active golfer:** posted (or entered) a round and follows 3 or more golfers
  within 7 days of signing up.
- **Hold spend** at today's level until Google has brought 30 sign-ups and 10
  active golfers. At today's pace, that's late December to mid-January.
- **Then, by cost per active golfer from Google:**
  - **$75 or less:** raise spend by about 50%, mostly in the Sunbelt.
  - **$75-150:** adjust (point the handicap ad group at /handicap) and test again.
  - **Over about $150-200**, with fewer than 0.1 referred sign-ups per paid golfer:
    cut to $15-25/day or pause.
- **Don't switch to conversion-based bidding** while sign-ups run about 1 a day.
  There isn't enough data.

### App changes that touch ads (dates are targets)
| Change | When |
|---|---|
| Sign-up source tracking (the utm fields, the ad-click yes/no and invite tags) and the Privacy Policy update | live 2026-11-30 (the app side; the founder still pastes `database/growth_tracking.sql`) |
| First round conversion wired in | live 2026-11-30 |
| GA4 events for each sign-up step: `landing_cta`, `auth_view`, `signup_submit`, `email_confirmed`, `username_set` (shows where visitors drop off before signing up) | about Dec 7-9 |
| "Add your recent rounds" in the welcome flow (a handicap straight away, without playing in winter) | live 2026-11-30 |
| `/handicap` page | live 2026-11-30 (ads go there only after the go-ahead) |
| Year in review v2 ("Your 2026 film"): from 1 Dec to 15 Jan, `www.dogleg.io/j/{username}/r` (the link golfers share with their film) shows signed-out visitors "@{username}'s {year} in golf" with one "Make my film" button (sign-up, then "Add rounds you played in {year}" = the existing Add your recent rounds page with `?from=recap`, then their own film), and its link preview reads "@{username}'s {year} in golf" with `og-recap-v2.png` (the film's "Daylight" art: the dog, a dogleg hole and "A year of golf, drawn." on white; no ad wording, names, numbers or year; the first look's `og-recap.png` stays in `public/` for previews made before), and the landing is a white card in the film's look. The header's "Sign up free" on that landing takes the same path as Make my film (and also sends `recap_landing_start`). Outside those dates, other `/j/` codes, `/join/` links and signed-in visitors: today's page and preview (still noindex; our edge keeps the `/r` preview page for a day as before, and for an hour only when the season starts or ends within the next 24 hours, so the season's start and end show within the hour there; chat apps keep their own copies as long as they like). No change to `/`, `/handicap`, `gclid`, the gtag tag or the Sign-up and First round conversions (rounds saved there count as a first round, as today); two observe-only GA4 events, `recap_landing_view` and `recap_landing_start` (year only). No ad copy or final URL needs to change. Live since 2026-12-03 (heads-up sent that day). The Daylight restyle of the landing card and the preview picture is on `claude/sleepy-carson-xx3ek6`; the ads session was told on 2026-12-03, before the merge (the white landing card, `og-recap-v2.png` with `og-recap.png` kept, and the Feed banner and "Watch my 2026 film" button colours on signed-in screens; the banner also gained a small dog picture and the landing card the dog-and-hole art, details the message didn't spell out, not resent); no URL, route, redirect, gclid, gtag, conversion, `trackSignUpIfNew` or sign-up change, and no new tracking | live 2026-12-03; restyle at its merge |
| Course search on `/handicap` and "Add your recent rounds" finds several words in any order ("torrey pines south", "papago phoenix", "papago golf course"); before, those found nothing. Only the search's results change: no change to the page, its address, `gclid`, the gtag tag, sign-up or the Sign-up and First round conversions. No ad copy or final URL needs to change. | live 2026-12-06 (database only, no deploy; the note still has to be passed to the ads session) |
| The top of `/handicap` is shorter, and the explanation moved below the calculator (the founder's ask, 2026-12-06). Under the heading there is now one line, "Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.", then the line about what Dogleg is (unchanged), then the rounds. How a handicap is worked out (course rating and slope, the best 8 of the last 20) is now below the calculator and the result, under the heading "How a golf handicap is calculated", in every state of the page. Every promise in the ads is still shown before a visitor calculates (the table under "What the /handicap ads promise" says where). The same change carries a fix for the Date box running into the Score box on iPhone (the rows are shared with "Add your recent rounds"); it still has to be seen on a real iPhone. No change to the heading, the page's address, title or description, `gclid`, the gtag tag, sign-up or the Sign-up and First round conversions, and no new tracking. No ad copy or final URL needs to change. | on the branch, not live yet (`claude/beautiful-heisenberg-56xqqc`; the note still has to be passed to the ads session, before the merge) |

---

*History below.*


> ## ⚠️ POSITIONING FLIPPED (July 5, 2026) — account restructure needed
> The product and landing page are now stats-first: **"The Strava for golf"**
> (auto handicap, Dogleg Score, stats + the social feed). The social-first
> campaign below is SUPERSEDED for Google Search. To-do in the ads account:
> 1. **Remove the `handicap` account-level negative keyword** (the feature
>    exists now — that traffic is exactly who we want).
> 2. Add a stat-intent ad group: `"golf handicap tracker"`,
>    `"golf handicap app"`, `"free golf handicap calculator"`,
>    `"golf stat tracker"`, `"golf stats app"`, `[strava for golf]`.
> 3. New RSA headlines (≤30 chars): `Your Handicap, Automatic` (24) ·
>    `The Strava For Golf` (19) · `Every Round Gets A Score` (24) ·
>    `Track Rounds In 30 Seconds` (26) · `Free Golf Handicap Tracker` (26) ·
>    `Watch Your Handicap Drop` (24).
> 4. New description (≤90): `Post a round in 30 seconds. Get an automatic
>    handicap, a 0-10 score for every round, and more.` (89)
> 5. Keep the friends-angle creative for Meta/Instagram — social is still the
>    growth loop; Search now sells stats.

*(Original social-first campaign below, kept for the Meta channel and history.)*

Source of truth for the Google Ads account (updated June 2026).
**Positioning: social-first.** We sell "follow, react to, and comment on your friends'
rounds" — NOT stat tracking. Avoid "track your stats," "improve your game," "handicap,"
and "Strava" framing in ad copy. The landing page (dogleg.io) was updated to match this
message, so ad → page relevance is aligned.

All character counts respect Google Ads limits
(headlines ≤30, descriptions ≤90, callouts ≤25, paths ≤15).

---

## Campaign structure

| Campaign | Ad group | Angle |
|---|---|---|
| Search — Core | 1. Social golf | The differentiated pitch (friends, feed, comments) |
| Search — Core | 2. Scorecard intent | High-volume generic searches, answered with social copy |
| Search — Brand | 3. Brand | "dogleg app" navigational searches |

Final URL for everything: `https://dogleg.io`
Display path: `dogleg.io/golf/with-friends` (path1: `golf`, path2: `with-friends`)

---

## Responsive Search Ad — headlines (≤30 chars)

Use up to 15 per RSA. Mix and match across both non-brand ad groups.

| # | Headline | Chars |
|---|---|---|
| 1 | Follow Your Buddies' Rounds | 27 |
| 2 | The Social Golf Scorecard | 25 |
| 3 | See Every Round They Play | 25 |
| 4 | React & Comment on Rounds | 25 |
| 5 | Your Golf Group, One Feed | 25 |
| 6 | Post a Round in 30 Seconds | 26 |
| 7 | 22,000+ Courses Built In | 24 |
| 8 | Free Golf Scorecard App | 23 |
| 9 | Share Scorecards Anywhere | 25 |
| 10 | Golf Is Better With Friends | 27 |
| 11 | The Group Chat For Golf | 23 |
| 12 | Never Miss a Buddy's Round | 26 |
| 13 | Keep Score. Talk Trash. | 23 |
| 14 | Trash Talk With Receipts | 24 |
| 15 | Dogleg: Social Golf App | 23 |

Pin #15 to position 1 in the Brand ad group only; leave everything unpinned elsewhere.

## Responsive Search Ad — descriptions (≤90 chars)

| # | Description | Chars |
|---|---|---|
| 1 | Follow your friends' rounds, drop reactions, and pile into the comments. Free to join. | 86 |
| 2 | Post a round in under 30 seconds — 22,000+ courses, photos, captions, full scorecards. | 86 |
| 3 | Every round becomes a clean scorecard graphic, ready for Instagram or the group chat. | 85 |
| 4 | Golf doesn't end on 18. See every round your buddies play — and never miss a brag. | 82 |

## Assets (extensions)

**Callouts (≤25):** `Free to join` · `22,000+ courses` · `Post in 30 seconds` ·
`Built for the group chat` · `Works on any phone`

**Sitelinks:** `Create Free Account` → dogleg.io/login ·
`See How It Works` → dogleg.io
*(Add more once public course pages / a sample shared round page exist — see
feature_ideas.md #5. A "See a Real Scorecard" sitelink to a shared round URL
would be strong.)*

---

## Keywords

### Ad group 1 — Social golf (the differentiated angle)
```
"golf app for friends"
"social golf app"
"golf with friends app"
"share golf scores with friends"
"app to share golf rounds"
"golf group app"
"golf buddies app"
[golf social network]
```

### Ad group 2 — Scorecard intent (high volume, generic)
```
"golf scorecard app"
"free golf scorecard app"
"golf score app"
"app to keep golf scores"
"digital golf scorecard"
"golf score tracker"
```
Note: "golf score tracker" stays even though our messaging isn't tracker-led — the
search intent (log my scores) is something Dogleg does; we just answer it with
social-flavored copy.

### Ad group 3 — Brand
```
[dogleg app]
[dogleg golf app]
[dogleg io]
```
Brand caution: "dogleg" is also a generic golf term. Add these as **negatives on the
Brand campaign**: `what is`, `meaning`, `definition`, `hole`, `left`, `right`.

### Negative keywords (account level)
```
handicap          (searchers want GHIN/USGA index — we don't offer auto handicap yet;
                   REMOVE this negative when the handicap feature ships)
gps
rangefinder
simulator
lessons
swing
launch monitor
clubs for sale
tee time
tee times
booking
disc golf
mini golf
topgolf
top golf
video game
ps5
xbox
jobs
betting
```

---

## Channel note

Search ads capture **solo intent** (someone looking for a scorecard app). The
"your buddies are on it" angle inherently performs better on social channels —
Meta/Instagram and r/golf — where the existing share-card graphics are ready-made
creative. Treat Google Search as the intent-capture net, and the social channels as
the place to sell the friends angle. (Per the growth plan in readme.md: ProductHunt,
golf subreddits, Facebook golf groups.)

## Measurement

GA4 is already installed (`G-5H72L3N9MF` in `frontend/public/index.html`). Before
spending: mark a `sign_up` event as a conversion in GA4, link GA4 ↔ Google Ads, and
import that conversion so campaigns can optimize toward signups rather than clicks.
