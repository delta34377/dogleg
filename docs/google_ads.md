# 📣 Dogleg — Google Ads Copy & Keywords

## ✅ App ↔ Ads alignment: the source of truth (updated 2026-12-24)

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
- **Ads:** the responsive search ad test is over. "Strava for Golf" lost to
  "Track Every Golf Round | Free Golf Handicap App" on 2026-12-06 and stays
  paused (the ads thread, reported 2026-12-11).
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

- **Results, 2026-12-01 to 12-11** (the ads thread, read in Google Ads on
  2026-12-11; the app's database agrees on the sign-ups):
  - $269 spent at $25/day, 235 clicks, **13 sign-ups at $20.69 each**
    (November: $524.49, 261 clicks, 12 conversions, $43.71 each).
  - The "Handicap calculator" ad group took $265 of the $269 and 12 of the
    13 sign-ups. Their searches: "handicap calculator" 7, "golf handicap
    calculator" 2, "golf handicap estimate" 2, "calculate golf handicap" 1.
    The homepage group: 1 sign-up ("golf score tracker"), about $4.
  - Paused 2026-12-11: "how to calculate golf handicap" and "how to get a
    golf handicap" ($55 this month, no sign-ups). The six homepage keywords
    stay on. No budget change.
  - Billing: in good standing; the Dec 1 charge ($427) went through, next
    charge Jan 1.
- **Results, 2026-12-12 to 12-22** (read in Google Ads through Adspirer on
  2026-12-23; the app's database has the same 9 sign-ups, on the same days
  in ET and from the same keywords):
  - $268.27 spent, 243 clicks, **9 sign-ups at $29.81 each**, 8 "First
    round" conversions (secondary). Dec 1-11 in the same report: $278.88,
    244 clicks, 13 sign-ups, $21.45 each (the reading above was probably
    taken before Dec 11 ended). So about the same clicks and spend, fewer
    sign-ups.
  - All 9 came through the "Handicap calculator" ad group and landed on
    `/handicap` (it spent $265.91; the homepage group $2.36, no sign-up).
    By keyword: free golf handicap 4 ($9.39 each, all on Dec 12-14; 0 from
    20 clicks in Dec 1-11), handicap calculator 2 ($52.24 each; 7 in
    Dec 1-11), calculate golf handicap 1, golf handicap estimate 1, golf
    handicap tracker 1. golf handicap calculator: 0 from 33 clicks ($35.90;
    2 from 43 in Dec 1-11). Over Dec 1-22, "handicap calculator" brings the
    most: 9 of 22 sign-ups at $22.40 each.
  - **Question searches still get through, and they do sign up.** The two
    "how to" keywords paused on 2026-12-11 had no traffic, but the same
    searches now match other keywords, probably "calculate golf handicap"
    (16 → 36 clicks) and "golf handicap estimate" (27 → 37). That is an
    inference: the report names the keyword for only 3 search terms. In
    Dec 12-22 alone, page 1 of the search terms (the top 60 of 372, by
    cost) made them look weak: question searches ("how to calculate…",
    "how do I figure out…", "what is my…") took 43 terms, 71 clicks and
    $85.10 (32% of all spend) for 1 sign-up. **Over Dec 1-22 they don't:**
    sorted by sign-ups (read 2026-12-24), 7 of the 14 sign-ups Google
    shows a search for came from question searches ("how do you calculate
    golf handicap", "how to calculate a golf handicap", "how do you figure
    out your handicap", "how to figure out my golf handicap", "how to
    figure out your golf handicap", "how to figure your golf handicap",
    "how to get a usga handicap for free"). The other 7: golf handicap
    calculator 2, and 1 each for calculate my handicap golf, free handicap
    calculator, handicap calculator, handicap tracker and simple golf
    handicap calculator.
  - **No negatives for question searches.** A negative list was drafted on
    2026-12-23 from the Dec 12-22 page 1 (phrase "how is", "what is", "find
    out"…; broad determine, figure, know…) and dropped on 2026-12-24 after
    the Dec 1-22 check: broad "figure" alone would have blocked 4 of those
    7 sign-ups. Leave the question searches on; the Dec 12-22 dip in them
    looks like chance. Still open, small: "ghin post score handicap" was
    served ($1.20), so the ghin negative probably doesn't cover the
    "Handicap calculator" group. "golf handicap calculator" stays on: 2
    sign-ups from 69 clicks over Dec 1-22.
  - Keep Maximize Clicks, the $2.50 cap and $25/day. Google's weekly email
    (2026-12-14) suggests turning on recommendations and automated bidding:
    decline both (Spend rules; auto-applied recommendations can also add or
    remove keywords).
  - **Trend:** Dec 12-15 brought 6 sign-ups for $90, Dec 16-22 3 for $178
    ($59 each). Too few to be sure: about 1 in 5 to 1 in 11 by chance, and
    the split date was picked after seeing the data. Impressions fell to
    92-115 a day on Dec 20-22 (holiday week). No ad change after 2026-12-11
    15:09 ET, and nothing merged to `master` after PR #34.
  - December so far: $547.15 by Dec 22, 22 sign-ups, $24.87 each. At
    $25/day the month would reach about $772, so it ends at Google's
    monthly cap (about $760).
- **Traffic, 2026-11-11 to 12-11** (Vercel Web Analytics, read in the
  dashboard; the Vercel connector's query API answers "not found" on this
  plan, and UTM breakdowns need Web Analytics Plus):
  - 682 visitors, 2,030 page views, 65% bounce. About 0-3 visitors a day
    until about Nov 21, then about 35-49 a day since Dec 2.
  - Visitors by page: `/` 330, `/handicap` 322, `/login` 97. Referrers:
    google.com 426. Mobile 84% (iOS 69%), US 95%.
  - About 322 `/handicap` visitors gave 12 December sign-ups (about 4%).
    The funnel events (Tracking, below) show where the rest stop.
  - Not read again on 2026-12-23: the query API still answers "not found"
    (the dashboard can still be read by hand). In Google Ads, Dec 12-22
    clicks gave sign-ups at 3.7% (9 of 243).
- **After sign-up** (the app's database, 2026-12-11): 11 of the 13 December
  ad sign-ups entered rounds within 7 days, but **none is an "active
  golfer"** (Spend rules): new golfers follow nobody, because apart from
  the founder every golfer with rounds joined in the last three weeks.
  Only 2 of 10 posted again after their first day. No sign-up has come
  through an invite, a claim or a shared round yet. Since 2026-12-11 the
  welcome screen's "Dogleg picks" is the founder's account, so it is the
  first golfer offered (ticked) to follow.
  - **Updated 2026-12-23** (the app's database, read about 2026-12-24
    02:30 UTC; sign-up dates in UTC, the founder left out; counts only):
    - Sign-ups: Nov 23-30 14, Dec 1-11 13, Dec 12-22 9 (36). All 22
      December ones came from a Google ad (21 via `/handicap`, 1 via the
      homepage). Still 0 invites, claims or referrals. 2 of the Nov 23-30
      ones never confirmed their email, so they could never sign in.
    - Of the accounts made in December, none stopped at the email or
      username step: 22 of 22 confirmed and have a username (email
      sign-ups confirmed in a median 41 s). Attempts that never became an
      account can only be seen in GA4.
    - Entered a round within 7 days: 5 of 14, 11 of 13, 8 of 9. All 24
      entered their first round on sign-up day, within an hour (median
      3-4 minutes). 101 of their 120 rounds (84%) were entered on sign-up
      day, 60 of them dated before that day. At least 6 December sign-ups
      (3 in each period, 23 rounds) saved a batch of calculator rounds
      right after signing up; rounds have no source column, so that is a
      lower bound. So the Ads "First round" conversion measures rounds
      typed in during the first hour, not golfers coming back.
    - **Where they stop: coming back.** Only 6 of the 24 who entered rounds
      entered one on a later day (2, 3 and 1 by cohort). Dec 12-22 is not
      final: 6 of 9 have had 7 days, none 14.
    - **Follows: none since the "Dogleg pick".** 1 of 36 has ever followed
      anyone (they followed the founder on 2026-12-02, before the pick).
      Since the pick was set (2026-12-11 20:10 UTC), 6 Dec 12-22 sign-ups
      finished the welcome screen and none follows anyone. The list itself
      fills (read on 2026-12-24 from the server side, not as a new golfer:
      20 golfers, the founder first as "Dogleg pick"; the app ticks the
      first 8), and no follow was made and later undone. On 2026-12-24 a
      follow was also tried in the database as one of those 6 golfers (the
      same insert the app makes, as that signed-in golfer, with its
      triggers; undone straight after, nothing kept): it went through. So
      the database doesn't block it. Most likely they tap "Skip for now"
      (which sends no event) or untick everyone; a failure inside the app
      is still possible but less likely. GA4 can tell once it can be read:
      `welcome_start` against `welcome_follow` (Tracking).
    - The founder follows 24 of the 36 and gave 70 of the 72 reactions on
      their rounds. 74 of the 76 notifications they got came from him; 0
      have been read. In-app notes don't reach golfers who don't come back.
    - **Active golfer: 0 of 36.** With round + 1 follow: 1. With "a round on
      a later day within 14 days" (proposed): 6 of 36; from Google ads in
      December 4 of 22, about $137 each ($547.15 / 4; Dec 12-22 can still
      rise).
    - Spend rule: Google has brought 22 recorded sign-ups (Dec 1-22; 24
      with Dec 23) of the 30, and 0 of the 10 active golfers. **The hold
      stays**; nothing here supports a raise.

### Landing pages
| URL | Status | What it promises |
|---|---|---|
| `https://www.dogleg.io/` | live | Track every round. Post a round in 30 seconds. Automatic handicap ("a real handicap that updates itself"). 0-10 Dogleg Score for every round. 22,000+ courses built in. Free, forever. **No calculator on this page**: the handicap appears once a golfer posts rounds. Since 2026-11-30 its footer has a small "Handicap calculator" link to /handicap, beside Terms and Privacy. It was added after a live estimate was confirmed, and the ads session was told first. Nothing else on the page changed. Source: `frontend/src/pages/LandingPage.js`. |
| `https://www.dogleg.io/handicap` | **app live 2026-11-30** (PR #17); the founder pasted the SQL the same day. Ads wait for the app session's go-ahead, given once a real estimate has been checked on the live site | Signed out, no sign-up needed. Heading "Calculate your golf handicap" and a 2-3 sentence answer (score differentials from course rating and slope; your best recent ones). **Since 2026-12-06 (PR #31, the founder's ask):** under the heading there is one short line instead, "Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.", and the answer sits below the calculator and the result, under its own heading "How a golf handicap is calculated". Search a course, pick the tees, type 3-5 recent rounds (up to 20; date and gross score) and tap "Calculate my handicap": "Your handicap estimate: 14.2" with the label "WHS-style estimate, not an official Handicap Index" right next to it, the note "An official index comes from a golf association.", how it was worked out and each round's differential. "Save these and keep it automatic" leads to sign-up, and the rounds carry over: after sign-in "Add your recent rounds" is filled in and the golfer taps Save (nothing is posted without that tap). **Since 2026-12-07 (PR #32, the one-Save change):** after sign-in "Add your recent rounds" is filled in with every round, whatever its date, and one tap on Save saves them all. For a round from the last 8 days, golfers who follow the new golfer can get a notification, like any new round; a grey note on that screen says so before the tap. The note under "Save these and keep it automatic" no longer mentions Add Round. Before that change a round played in the last 8 days counted in the estimate but was left out of that Save: it was posted with Add Round, a second form, and the note under the button said so. The estimate equals the handicap the app shows once the same rounds are in (all saved there by the one Save). Page title "Golf Handicap Calculator (Free) \| Dogleg"; indexable. Until its SQL is pasted it says "The calculator is coming soon" (and still offers a free account), so don't send traffic before the app session says it's live. Source: `frontend/src/pages/HandicapPage.js`. |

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

  This table is the page since 2026-12-06 (PR #31: the founder asked for a
  short top, so the explanation moved below the calculator). Before that,
  "3-5 rounds" and "course rating and slope" were in a long intro under the
  heading, and "free, no sign-up" was only in the note under the button.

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
- **GA4 sign-up funnel** (observe only; live 2026-12-11, PR #34). Five
  events, one per step:
  - `landing_cta` (`page`, `cta`): a button on a public page that opens
    sign-up or sign-in.
  - `auth_view` (`form`, `from`): `/login` shows a form.
  - `signup_submit` (`method`, `from`): a sign-up is sent (email, or
    "Continue with Google" on the sign-up form, or on the claim page's
    sign-up sheet, which goes straight to Google with no `auth_view`).
  - `email_confirmed` (`method`: `code` or `link`): email sign-ups only.
  - `username_set` (`method`: `google`): Google sign-ups only.
  - The `sign_up` event (as before) is not a step after these. It is sent
    when the new account first signs in: after `signup_submit`, at about
    the same moment as `email_confirmed` (just before or just after it), and
    before `username_set`. So build the funnel as `landing_cta` →
    `auth_view` → `signup_submit` → `sign_up`, and read `email_confirmed`
    (email path) and `username_set` (Google path) as separate checks, not
    as later steps in one chain.
  - What each one means: "App changes that touch ads" below, and
    `frontend/src/utils/signupFunnel.js`. No names, emails, usernames or ids.
  - **Not read yet (2026-12-23).** GA4 could not be read: Google Analytics
    is disconnected in Adspirer (its Connections tab), and only the founder
    can reconnect it. The app's database doesn't get these events (its
    `analytics_events` table is filled only by database triggers on rounds,
    follows, reactions and comments), so until then nothing we can read
    shows step by step where the ~96% of `/handicap` clicks that don't sign
    up stop.
  - **GA4 custom definitions to register** (Admin → Custom definitions,
    event scope; nothing records that any are registered, and neither this
    doc nor `docs/ai_context.md` said to). Dimensions: `page`, `cta`, `form`,
    `from`, `method`, `choice`, `status`, `found`. Metrics: `rounds`,
    `count`, `followed`, `offered`. They aren't retroactive: the details
    sent since 2026-12-11 can be broken down only from the day they are
    registered (counts by event name need nothing). `method` may already
    be offered for `sign_up`; check before adding it. `from` means the
    origin page on `auth_view` and `signup_submit`, and the button's place
    on `invite_share`.
  - **Gaps, from reading the code:** no event for tapping "Calculate my
    handicap" or for a calculation that fails (red rows, too few rounds,
    no connection); `handicap_estimate_shown` skips a result with no
    index; `handicap_page_view` doesn't say if the visitor is signed in;
    `from` = `handicap` mixes the Save button and the header's buttons (tell
    them apart by `handicap_save_click` or `landing_cta` before it); the
    welcome screen's "Skip for now" sends nothing (nor does "Continue" with
    nobody ticked), so `welcome_follow` (`followed`, `offered`) is sent
    only when Follow is tapped with someone ticked. Its `followed` counts
    the follows that went through, so it can tell a failing follow from a
    skip.
- **`invite_share`** (`from`; and, on the four added 2026-12-11, `method`:
  `share` or `copy`): sent by every Invite button except the film's end
  card, which sends `recap_invite` (`year`, `method`). The four that sent
  nothing before 2026-12-11 (live at the same merge): Profile (`profile`),
  Find golfers (`search`), the year in review (`recap`) and the empty Feed
  (`feed_empty`).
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
  - **Open with the founder (suggested in the 2026-12-11 review; no answer
    recorded):** change this definition? On 2026-12-23 it counted 0 of 36
    sign-ups since Nov 23, because almost nobody follows anyone (1 of 36),
    so it can't tell one month from the next. "Entered a round on a later
    day within 14 days" counted 6 of 36 (4 of the 22 December ad
    sign-ups). Until the founder decides, the definition above stands.
- **Hold spend** at today's level until Google has brought 30 sign-ups and 10
  active golfers. At today's pace, that's late December to mid-January.
  (2026-12-23: the 30 sign-ups come in early January at about 0.8 a day;
  the 10 active golfers don't come at all under today's definition.)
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
| GA4 events for each sign-up step (shows where visitors drop off before signing up). Five events, one per step. (1) `landing_cta` (`page`, `cta`): a signed-out visitor taps a button that opens sign-up or sign-in. `page` is `home`, `handicap`, `round` (a shared round), `invite`, `recap` (a friend's year film) or `claim`. `cta` says which button: on `/`, `header_signin`, `header_signup`, `hero_signup`, `hero_signin` and `footer_signup` (the green box at the bottom); in the header of shared rounds, invites, claim links and `/handicap`, `header_signin` and `header_signup` (on the film landing, `header_signin` only: its "Sign up free" sends `recap_landing_start`, see below); on `/handicap` while the calculator is "coming soon", `coming_soon_signup`; on an invite page, `invite_signup` and `invite_signin`, and `film_signin` on the film landing; on a shared round, `join_signup` and `join_signin` (under the round), `sheet_signup` and `sheet_signin` (the sheet after a reaction or comment), `unavailable_signin` and `unavailable_signup` (a round that can't be shown). Buttons that already had their own event keep it and send no `landing_cta`: `/handicap`'s "Save these and keep it automatic" (`handicap_save_click`), the film landing's "Make my film" and the header's "Sign up free" on that landing, which goes the same way (both `recap_landing_start`), and the claim page's buttons (`claim_signup_start`). So each tap sends one start event, never two, and adding `landing_cta` to those events never counts a tap twice. (2) `auth_view` (`form`, `from`): `/login` shows a form, once when it opens and again each time the visitor switches form. `form` is `signup`, `signin` or `reset` (Forgot password?). `from` is where they came from: `handicap`, `invite`, `claim`, `recap`, `round` or `direct` (the home page, a bookmark). Not sent to a signed-in visitor who is sent straight on. (3) `signup_submit` (`method`, `from`): an email sign-up that passed the form's own checks is sent (`email`; not sent when, say, the passwords don't match), or "Continue with Google" is tapped on the sign-up form (`google`; on the sign-in form it is a sign-in and isn't counted). `from` as in `auth_view`. The claim page's sign-up sheet ("Save your round") is a sign-up form too: its own "Continue with Google" goes straight to Google without opening `/login`, so it sends `signup_submit` (`google`, `from` `claim`) after its `claim_signup_start`, with no `auth_view` before it. Its "Sign up with email" and "Sign in" open `/login`, which counts them as above. (4) `email_confirmed` (`method`): an email sign-up's address is confirmed, by the 6-digit code on the check-your-email step (`code`; `signup_code_verify` is still sent too) or by the link in the email (`link`: an email account's sign-in with its address confirmed, within a day of the account being created, the same test as the Sign-up conversion). Once per account per browser, like the Sign-up conversion (so a golfer who confirms on one browser and signs in on another the same day counts once on each). Google accounts never send it. (5) `username_set` (`method`: `google`): a new Google account saves its username on the "choose a username" step. Email sign-ups type their username in the sign-up form, so they never send it. Once per account. **Order:** these are not one chain ending in `sign_up`. The `sign_up` event (as before, from `trackSignUpIfNew`) is sent when the new account first signs in: after `signup_submit`, at about the same moment as `email_confirmed` (just before or just after it) and before `username_set` (the "choose a username" step only shows to an account that is signed in). So a GA4 funnel exploration should use `landing_cta` → `auth_view` → `signup_submit` → `sign_up`, with `email_confirmed` (email path) and `username_set` (Google path) as separate checks. (Put `sign_up` after `username_set` in a strict-order funnel and it shows about 0 for Google sign-ups, which send `sign_up` first.) None of them carries a name, email, username or id. The same change makes the four Invite buttons that sent nothing send `invite_share` (`from`: `profile`, `search`, `recap`, `feed_empty`; `method`: `share` or `copy`), like the other Invite buttons (which send `from` only; the film's end card sends `recap_invite` instead). **Tracking:** observe only. No change to any page, visible text, address or route, `gclid`, the gtag tag in `index.html`, `trackSignUpIfNew` or the Sign-up and First round conversion calls. No ad copy or final URL needs to change. The events start on the day of the merge, so read the funnel from that date. | **live 2026-12-11** (PR #34; merged at the founder's yes). The ads thread was told before the merge that these observe-only events were coming |
| "Add your recent rounds" in the welcome flow (a handicap straight away, without playing in winter) | live 2026-11-30 |
| `/handicap` page | live 2026-11-30 (ads go there only after the go-ahead) |
| Year in review v2 ("Your 2026 film"): from 1 Dec to 15 Jan, `www.dogleg.io/j/{username}/r` (the link golfers share with their film) shows signed-out visitors "@{username}'s {year} in golf" with one "Make my film" button (sign-up, then "Add rounds you played in {year}" = the existing Add your recent rounds page with `?from=recap`, then their own film), and its link preview reads "@{username}'s {year} in golf" with `og-recap-v2.png` (the film's "Daylight" art: the dog, a dogleg hole and "A year of golf, drawn." on white; no ad wording, names, numbers or year; the first look's `og-recap.png` stays in `public/` for previews made before), and the landing is a white card in the film's look. The header's "Sign up free" on that landing takes the same path as Make my film (and also sends `recap_landing_start`). Outside those dates, other `/j/` codes, `/join/` links and signed-in visitors: today's page and preview (still noindex; our edge keeps the `/r` preview page for a day as before, and for an hour only when the season starts or ends within the next 24 hours, so the season's start and end show within the hour there; chat apps keep their own copies as long as they like). No change to `/`, `/handicap`, `gclid`, the gtag tag or the Sign-up and First round conversions (rounds saved there count as a first round, as today); two observe-only GA4 events, `recap_landing_view` and `recap_landing_start` (year only). No ad copy or final URL needs to change. Live since 2026-12-03 (heads-up sent that day). The Daylight restyle of the landing card and the preview picture is on `claude/sleepy-carson-xx3ek6`; the ads session was told on 2026-12-03, before the merge (the white landing card, `og-recap-v2.png` with `og-recap.png` kept, and the Feed banner and "Watch my 2026 film" button colours on signed-in screens; the banner also gained a small dog picture and the landing card the dog-and-hole art, details the message didn't spell out, not resent); no URL, route, redirect, gclid, gtag, conversion, `trackSignUpIfNew` or sign-up change, and no new tracking | live 2026-12-03; restyle at its merge |
| Course search on `/handicap` and "Add your recent rounds" finds several words in any order ("torrey pines south", "papago phoenix", "papago golf course"); before, those found nothing. Only the search's results change: no change to the page, its address, `gclid`, the gtag tag, sign-up or the Sign-up and First round conversions. No ad copy or final URL needs to change. | live 2026-12-06 (database only, no deploy; the note was passed to the ads session on 2026-12-11) |
| The top of `/handicap` is shorter, and the explanation moved below the calculator (the founder's ask, 2026-12-06). Under the heading there is now one line, "Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.", then the line about what Dogleg is (unchanged), then the rounds. How a handicap is worked out (course rating and slope, the best 8 of the last 20) is now below the calculator and the result, under the heading "How a golf handicap is calculated", in every state of the page. Every promise in the ads is still shown before a visitor calculates (the table under "What the /handicap ads promise" says where). The same change carries a fix for the Date box running into the Score box on iPhone (the rows are shared with "Add your recent rounds"); it still has to be seen on a real iPhone. No change to the heading, the page's address, title or description, `gclid`, the gtag tag, sign-up or the Sign-up and First round conversions, and no new tracking. No ad copy or final URL needs to change. | live 2026-12-06 (PR #31; the founder was given the note, ready to paste, the same day; it was passed to the ads session on 2026-12-11) |
| One Save after sign-up (the founder's ask). **On `/handicap`** one sentence goes. The small note under "Save these and keep it automatic" used to add, when a round was from the last 8 days: "Your round from the last 8 days is posted with Add Round instead (filled in for you), like any new round, so friends see it." Now, for a signed-out visitor, the note always reads: "Free account. Your handicap updates itself every time you post a round. These rounds are saved only when you tap Save after signing in." (A signed-in visitor reads "These rounds are saved only when you tap Save on the next screen.") Nothing else on the page changes, and every promise in the ads is still shown where the table under "What the /handicap ads promise" says. **After sign-up,** "Add your recent rounds" opens with every calculator round filled in, rounds from the last 8 days too. One tap on Save saves them all, and the same screen shows the handicap. Before, a round from the last 8 days was left out of that Save and sent to a second form (Add Round), so a new golfer could end one round short of the number the calculator showed. A grey note on the Save screen says, before the tap: "Rounds are saved by the date you played them. For a round from the last 8 days, golfers who follow you can get a notification, like any new round." The Privacy Policy (section 1.5) says the same. The sign-up screen itself is unchanged. The last welcome screen no longer tells a golfer who already has a handicap to post a round to start one: it shows the number ("Your handicap index is 14.2, and every round you post updates it. Your followers will see your rounds in their feed.") and its button reads "Post a round" where it read "Post my first round". **Tracking:** no change to the heading, the page's address, title or description, `gclid`, the gtag tag, sign-up or the Sign-up and First round conversion calls, and no new tracking. The First round conversion and `recent_rounds_saved` can be counted for more `/handicap` sign-ups, because rounds from the last 8 days are now saved by that one tap and no longer need a second form. So note the date when reading the `/handicap` against homepage comparison. `recent_rounds_saved` now counts only the rounds the page sent itself (a round it finds already in the account is not counted), and is not sent when it sent none. No ad copy or final URL needs to change. | **live 2026-12-07** (PR #32; the founder approved the Privacy Policy wording, section 1.5, on 2026-12-06). The note was passed to the ads session on 2026-12-11 |
| The sign-up / sign-in screen (`/login`): the founder asked for the sign-up screen to be fixed (2026-12-07). It stays the same screen at the same address, with the same headline and the same form. Five things change for a visitor. (1) It opens at the top. Before, a visitor who tapped "Save these and keep it automatic" on `/handicap`, or another button low on a long page, landed part-way down the sign-up screen, with the headline, the line "Create your free account and your N rounds will be waiting. Nothing is saved until you tap Save." and "Continue with Google" out of sight. That line is unchanged on the sign-up form. The page a visitor is sent to after signing in on this screen opens at its top too. (2) A red message such as "Passwords do not match" shows just above the button that was tapped, and goes as soon as the form is changed. Before, it showed above "Continue with Google", out of sight for someone at the bottom of the form. (3) A sign-in with the right password before the email is confirmed opens the check-your-email step, which says "Your email isn't confirmed yet. Tap the link in the email we sent you. Can't find it, or the link no longer works? Send it again below." Before, it said "Invalid email or password". That step has a new button, "Didn't get it? Send it again" (after an email sign-up too). On that step the calculator line reads "Confirm your email and your N rounds will be waiting. Nothing is saved until you tap Save." (4) With every "Continue with Google" button there is one small new line: "By continuing with Google, you confirm you are at least 13 years old and agree to the Terms of Service and Privacy Policy." It sits right under the button on `/login`, and under the buttons of the claim page's "Save your round" sheet. No tick box and no extra step. (5) Inside Instagram's, Facebook's, Messenger's, TikTok's and WhatsApp's own browsers, where Google refuses to sign in, `/login` has no "Continue with Google" button, whichever page the visitor came from. Before, it was hidden there only from claim links, invite links and friends' year films. Those visitors sign up with email. **Tracking:** no change to the address `/login` or how visitors reach it, `/`, `/handicap`, page titles, `gclid`, the gtag tag or the Sign-up conversion call (still once per new account, when it first signs in, within 24 hours of being created); the First round conversion is untouched; no new tracking (the five sign-up step events listed earlier in this table are still not built, and this change does not add them). None of the new sentences uses a word the copy rules ban. Sign-up conversions can rise once this is live, with no change in clicks, because more visitors who start an email sign-up can finish it; (1) helps `/handicap` visitors who tap "Save these and keep it automatic" in particular. So note the date when reading the `/handicap` against homepage comparison. "Send it again" emails are sent by the same sign-in service as the confirmation emails of new sign-ups, which is why its email allowance is on the founder's list to look at (see the When cell). No ad copy or final URL needs to change. | **live 2026-12-07** (PR #33; the founder was shown the Google line on 2026-12-07 and said to go ahead and merge). The note was passed to the ads session on 2026-12-11. The founder's look at the email allowance of the sign-in service has not been done yet |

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
