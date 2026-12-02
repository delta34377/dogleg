# 💡 Dogleg — Feature Ideas Backlog

> **December 2026:** the current growth plan, ranked loops and the "Claim your round" spec are in [growth_plan.md](growth_plan.md). It supersedes the order below where they differ (claim links, push, crew links).

## 🚀 Social growth roadmap (November 29, 2026)

Made from a structured brainstorm: eight angles (viral loops, habit
psychology, golf culture, posting friction, conversation, re-engagement,
competition, cold start) produced 96 ideas, a skeptic cut the gimmicks and
the spammy ones, and the rest were merged and ranked by impact on invites,
posts, comments and photos per hour of work.

### Built on the social-growth branch (goes live with `database/social_growth.sql`)

- **Newsletter opt-in** that's usable later: unticked box at email *and*
  Google sign-up, a switch on Profile, consent time and source stored
  privately, Admin → Growth → Download CSV.
- **Welcome screen** for new accounts: the inviter's golf circle, your
  "Dogleg picks" (Admin → Growth), golfers near me, popular and active
  golfers, the best 8 already ticked; then Invite; then "Post my first
  round". New golfers' feeds are backfilled with community rounds until they
  follow 5 people, and an empty feed shows golfers to follow inline.
- **Invite loop closed**: joining from your link follows you (with a "follow
  them back?" note to you),
  the inviter is told ("@jake joined Dogleg from your invite"), and profiles
  show "brought 3 golfers to Dogleg".
- **Friends hear about rounds**: milestones go to all followers ("mark broke
  90 for the first time. Send congrats 🎉"), other rounds to mutual follows.
  Never backdated, private or hidden rounds; one per friend per 12 hours.
- **Conversation**: @mentions and "also commented" notifications, Reply on
  every comment, "Be the first to tell @mike how that 84 went". (Comment
  starter chips shipped too, then were removed at the founder's request:
  no pre-written comments.)
- **Photos and captions after posting**: card menu, a photo tile on your
  recent photo-less rounds, and a photo tile plus caption ideas right after
  posting.
- **Notification bell**: every new type has its own text and destination,
  plus one-tap "return the favor" reactions on the round of whoever reacted
  to yours.
- **Getting started checklist** on the Feed for a new golfer's first 30 days.
- **"Who'd you play with?"**: tag partners after posting; tagged golfers
  get "Log your score", which opens Add Round prefilled and links the two
  rounds; friends not on Dogleg get the round plus your invite link.
- **The Dogleg Cup**: this week's board among you and who you follow, ranked
  by Dogleg Score so every handicap can win.
- **Shared round links that convert**: a signed-out visitor can react or
  comment; it's sent once they sign up (and they follow the golfer).
- **"Copy for group chat"**: a Wordle-style emoji scorecard.
- **"Your 2026 on Dogleg"**: a year-in-review story and share image at
  `/recap`, with a Feed banner Dec 1 – Jan 15.
- **The Weekly Card** (goes live with its own file, `database/weekly_card.sql`,
  run after `social_growth.sql`; design in [weekly_card.md](weekly_card.md)):
  a blank six-hole social scorecard every Monday (post a round, cheer
  friends, get answered, welcome a new golfer, play with a Dogleg friend,
  bring a friend in), scored like golf with no bogeys and never by golf
  score. A ⛳ chip in the top bar opening a "This week" sheet, a compact
  "This week" card after the 4th round on the Feed, a Monday reveal with a
  Wordle-style share ending in your invite link, a red (−4) or gold (−6)
  ring on your round-card and profile avatar all next week, and a Card Book
  on profiles (bag tags, card PR, season titles). Eagles need company, so
  the best cards always need real friends; no streaks and no card
  leaderboard. It also covers part of "Say hi to new golfers" (#3 below):
  Welcome Committee points at new golfers' first rounds that few people
  have commented on.

### Next, ranked (no new accounts or keys needed unless marked)

1. **Notification center, part 2**: a number on the bell instead of a dot
   (and "(3) Dogleg" in the tab title), grouped reactions ("mike, sara + 3
   others reacted 🔥👏"), reply to a comment right in the bell, and "mute this
   conversation".
2. **Attribution on every link**: round links and share cards carry
   `?via=<sharer>`, so a sign-up from a shared round counts as that golfer's
   invite; tell the inviter when their friend posts their first round ("Be
   the first to react 👏").
3. **"Say hi to new golfers"**: a strip with up to 3 first rounds from the
   last 48 hours that have few reactions, with a one-tap 👏 and a comment
   box the golfer types in (no pre-written text). A first round met with
   silence is the biggest leak in the funnel.
4. **Your welcome queue** (`/admin/welcome`): "5 minutes a day: make sure
   nobody's first round gets silence." New accounts, who invited them, their
   first round and its reactions, with Follow / 👏 / Comment buttons that you
   tap yourself (never automated).
5. **Share pack**: a 9:16 Story card, an automatic Milestone card for a big
   badge, every image footed with the round's short link.
6. **"What'd you shoot? 👀"**: a button on a friend's profile that asks them
   to post; they get a notification, and you hear back when they do.
7. **Web push** *(needs keys and a small Supabase function)*: comments,
   replies, mentions, follows, invites and partner tags on the lock screen,
   asked for only after someone first reacts to your round. Per-type
   switches and quiet hours. On iPhone it works only once Dogleg is on the
   Home Screen.
8. **Claim links** (partner tagging, part 2): type a buddy's name and score;
   he gets "your 91 at Rancho Park is waiting on Dogleg. Claim it and start
   your handicap". *(Built differently as "Claim your round" v1, December
   2026, on the branch: the friend types his own score, because a forwarded
   link must never show a non-user's score. See
   [growth_plan.md](growth_plan.md) section 6.)*
9. **Crew board**: three podiums on the Cup (best Dogleg Score, most rounds,
   most friends' rounds commented on), "@mark just passed you", and a
   Monday results image for the group chat.
10. **Activity email** *(needs an email provider)*: "Mike and 2 others
    commented on your 84", only when there's something real and you haven't
    opened Dogleg for a day; later a Sunday digest. Separate opt-out from the
    newsletter.
11. **More badges for real golfers**: first birdie, first eagle, bogey-free
    nine, new course #12, and handicap milestones (under 20 for the first
    time), which feed the milestone notifications.
12. **Quick history**: add your last 3-5 rounds in a minute and get a
    handicap index today.
13. **One-tap posting**: "Your courses" strip on Add Round, drafts that
    survive bad signal, "At Torrey Pines? Post your round".
14. **Round of the Week**, picked by you and pinned for everyone.
15. **"Where do you usually play?"** on the welcome screen (home course and a
    rough handicap) for local suggestions without sharing location.
16. **Link previews with the scorecard image** for shared rounds and invites.
17. **Course crowns**: King/Queen of the Course and Local Legend, with
    "@sam took your crown" alerts.
18. **Group result strip** on linked rounds ("Low gross: Mark 84 · Best day:
    Jen 8.1").
19. **Crew links**: one group-chat link that makes the whole foursome follow
    each other.
20. **"While you were away"** card and a "3 new rounds ↑" pill.
21. **Hole talk**: tap a scorecard hole to comment on it.
22. **Course photo galleries.**
23. Later: challenges, up to 4 photos per round, a heart from the round's
    owner on comments, golf-week streaks with rain checks and a winter rule.

### Deliberately not doing

- Auto-posting canned comments, bot or scheduled engagement (including from
  the founder's account), or made-up social proof ("photos get 2.4× more
  reactions" unless real data says so).
- Pre-written or suggested comments of any kind (one-tap chips, prefilled
  comment text), even ones that only fill the box: every comment is typed
  by the golfer (founder's call, November 2026).
- Shaming: "Blow-up of the week", bottom-of-the-board lists, public "off by
  15" guesses. Celebrate wins publicly, keep losses private.
- Vanity scarcity ("Golfer #412", "588 founding spots left") and farmable
  points or badges for comments and reactions.
- Broadcasting where and when someone will be (tee-time check-ins).
- Anonymous writes from signed-out visitors (they stay in the visitor's
  browser until a real account exists).
- Notification floods: every new kind needs a dedup window, a cap and an
  opt-out, and never fires for backdated, private or hidden rounds.
- Pre-ticked marketing consent. The newsletter box stays unticked; activity
  emails would get their own switch.
- A cache-first service worker, or one for every visitor. The worker added
  in December 2026 is deliberately narrow: installed iPhone app only,
  page loads go to the server first (the stored copy is used only after 3 s
  or a failure), and only this build's own files are stored. That keeps
  reload-after-deploy working: an old page's missing file gets a 404 and
  `importWithRecovery` reloads it into the new version. Don't add runtime
  caching of Supabase, `/api` or images (personal data). Push would need
  only push/notificationclick handlers added to `src/service-worker.js`.

---

## 📜 Earlier backlog (June 2026)

Captured June 2026 from a product brainstorm. Parking these here to refer back to later.

## 📌 Current strategy (June 2026)

**Lead with the social side, not the stats side.** The growth bet is people who want to
follow, react to, and comment on their friends' rounds — "Instagram for golf" — so
user-facing copy and ads de-emphasize the stat-tracking / "Strava" angle for now.
The single-player stats ideas below are deliberately **parked**, not dead: they're the
retention layer to build once the social loop is bringing people in.

> **Update (July 5, 2026): the stats-first pivot HAPPENED.** The parked
> "Strava half" below is built and live (auto handicap, Dogleg Score, Stats
> tab, course leaderboards, putts tracking), and the brand flipped to
> "The Strava for golf" on all product surfaces. The social-growth items above
> remain the growth loop — social wasn't removed, just re-led. Full record:
> `stats_pivot_plan.md`.

---

## 🟢 Aligned with the social-growth strategy (build these first)

### 1. Playing-partner tagging ("Played with @mark")
The single best growth mechanic available. Golf is played in groups of 2–4, but rounds
are currently solo objects.
- Tag a friend who's on Dogleg → they get notified, rounds are linked, and they can
  one-tap "log my score from this round" (course/tee/date pre-filled — also makes
  entry faster than 30 seconds).
- Tag a friend who's NOT on Dogleg → invite link. Organic acquisition baked into the
  core action (like Strava's "with X" tagging).
- Group rounds make richer feed content than solo scores.

### 2. "Find golfers to follow" onboarding
Already on the roadmap. Suggest people who play your courses (the affinity logic
already exists in the feed RPC). Make following someone during onboarding nearly
mandatory — a new user with 0 follows has an empty social experience.

### 3. Push notifications
Already on the roadmap. Current 30-second polling only works while the app is open.
Web push works on iOS PWAs (16.4+). "X commented on your round" on the lock screen is
the re-engagement loop.

### 4. Friends leaderboards
Weekly/monthly among people you follow: most rounds, best round, best net (net needs
handicap, see parked section). Lightweight — no new data capture needed.

### 5. Course pages
22,563 courses are currently just a search dropdown. Each course should be a page:
recent rounds played there, photos, average score vs par, course leaderboard.
Three jobs at once: in-app discovery surface, competitive reason to post
("I'm #3 at my home course"), and public SEO surface for dogleg.io.

### 6. Comment & feed upgrades
- @mentions in comments (with notifications)
- Multiple photos per round
- User-facing feed toggle: Following / For You (admin has feed modes; users don't,
  and some users simply hate discovery content)

---

## 🅿️ Parked: single-player stats (the "Strava half")

These give Day-1 value to users with zero friends on the platform — the retention
layer for later.

### 7. "My Stats" view
Scoring average (overall + last 5/10), best round, score-vs-par trend over time,
rounds per month, most-played courses. Recharts is already in the admin dashboard —
reuse it user-facing.

### 8. Auto-calculated handicap index
The killer feature hiding in the database: 94k tees imported **with slope and course
rating**, so every round can get a real WHS-style differential
(`(score − rating) × 113 / slope`), rolled up as best 8 of last 20.
Today handicap is a manually-typed integer on the profile. Also unlocks net
leaderboards (#4 above).

### 9. Hole-by-hole insights
For rounds entered in holes mode: par-3/4/5 scoring averages, birdie/par/bogey
distribution, front-9 vs back-9 splits. Also creates an incentive to use hole-by-hole
entry instead of totals, which deepens the data.

### 10. Milestones & achievements
"Broke 90 for the first time," "10th round logged," "5 different courses played."
Golf improvement is slow — celebrating small markers lands well, and each milestone is
a shareable moment (the canvas share-card system already exists and is perfect for it).

### 11. "Year in Dogleg" annual recap
Rounds, total strokes, best score, most-played course. Cheap to build, extremely
shareable. Spotify-Wrapped energy, ship in December.

---

## 🔧 Quality-of-life wins (a weekend each)

### 12. Recent courses / home course quick entry
Most golfers play the same 2–3 courses. "Play it again" with course + tee pre-filled
gets entry well under the 30-second target.

### 13. Offline score entry (queue-and-sync)
Golf courses famously have bad cell coverage, and the PWA pitch already promises
offline. Queue the post locally, sync when signal returns.

### 14. Round enrichment
Weather auto-tag, walked vs rode.

---

## 🎲 Big bet (hold for later)

### 15. Live scoring "Play" mode
Score hole-by-hole *during* the round, optionally live-visible to followers (like a
Strava activity in progress). Turns Dogleg from "post after golf" into "the app open
in the cart all round." Biggest lift (offline, battery, group scoring, state) and
competes head-on with 18Birdies/Golf Gamebook — earn it after the social loop and
stats foundation exist.

---

## If only picking three (under the social-growth strategy)

1. **Playing-partner tagging** — the growth loop
2. **Push notifications** — the re-engagement loop
3. **Find golfers to follow** — fixes the empty-network cold start

(Under the old stats-first framing the picks were: auto handicap + stats page,
partner tagging, push notifications.)
