# The share-safe rule: field inventory

Every number and field a shared output of the year film reads, where it
comes from, and whether the rule lets it out, and every field
`get_year_recap` and `get_year_wrap` return (section F), whether or not
anything shared reads it. Use it to classify a new shared number before
it is drawn (last section). Kept in step with
`frontend/src/recap/shareSafe.js` (the boundary), `audience.js`,
`plan.js`, `components/recap/StoryFallback.js` and the SQL
(`database/social_growth.sql` `get_year_recap`, `database/year_wrap.sql`
`get_year_wrap`). Current as of the rule's review round 8 (2026-12-04),
with the founder's later changes of that day (the photos page, the best
round's marks for bogeys too, no best-ball card; live since 2026-12-04
in PR #28).

## The rule

The founder, 2026-12-04: a shared output may only show numbers and text
that a private round's **day** (moved anywhere within its month) or
**course** (swapped for another course, holding the round's own score,
par, holes and hole scores fixed) cannot change. Holding its hole scores
fixed holds its par on every hole too, but the course may change: which
course and club, how many holes the course has (a nine played twice or an
18), its rating, slope, stroke indexes and hole lengths. The handicap
index is the one exception: it has its own "Your handicap" switch on the
film's end screen (a picture made without that switch shows it: see
HANDICAP below), and is named in Privacy Policy 3.6.

Shared outputs: the share film (its video, its poster and "Preview what
friends see", with "Show as text"), the lite film's share and poster,
every picture that stands in for the film's (the poster's fallback, the v1
story's picture after any engine failure), the simpler version's picture
on a phone that can't play the film, the save sheet, the share text and
file names, and the `/j/{username}/r` landing and its link preview. The
film and the tap-through cards the golfer watches in the app are not
shared and keep everything.

Classes used below:

- **SAFE**: cannot move with a private round's day or course. May be shared.
- **UNSAFE**: can move. Never shared as it is; where the film needs the
  idea, shareSafe.js derives a safe version (named in the row).
- **HANDICAP**: the exception. Shared only with "Your handicap" on where
  that switch applies: the share film and its poster, the lite film's
  share, and a stand-in picture made with the film's data (the switch is
  on until the golfer turns it off). The simpler version's picture and a
  stand-in made before the film's data was built have no switch and show
  it whenever there is an index (as Privacy Policy 3.6 says: the picture
  "leaves out your handicap if you switched your handicap off").
- **OTHERS**: about other golfers (names, avatars, what they did). Never
  shared, whatever the rule says.

## Where shared data comes from

- The share film: `buildFilmData` (derive.js) -> `forAudience(film,
  'share', switches)` (audience.js), whose first step is
  `shareSafeFilm(film)` (shareSafe.js) -> `planFilm(..., { audience:
  'share' })` (plan.js; it refuses a film that did not go through
  `forAudience`) -> the beats draw only the plan's `data`.
- Every picture (stand-in and simpler): `drawRecapImage` /
  `recapShareTiles` (StoryFallback.js) draw only a `shareSafeRecap(recap,
  { film, handicap })` (anything else passed is made share-safe first).
  `FilmView` `standInShare` passes the film's data (or none before it is
  built) and the film's reading of the handicap; `YearRecap`
  `simplerPicture` builds the film's data from `get_year_wrap` when it
  answered.
- The year's rounds are "known" only for the full film: not the lite film
  (no `wrap`), not a year of more than 150 rounds (`truncated`), not a
  picture drawn before the film's data is built or after `buildFilmData`
  threw (shareSafe.js `yearRounds`). Without them nothing shared shows a
  best round, birdies, eagles, pars or a course count.

## A. The share film (video, poster, "Preview what friends see")

| shown | source | class | how it is shared |
|---|---|---|---|
| year, @username, watermark, link, "Play along" line | v1 `year`; the profile | SAFE | as is |
| cover line "My first season on Dogleg" / "My season in golf" | wrap `tenure` (`joined_on`, `rounds_before_year`) | SAFE | as is (never on the lite film) |
| "So far in {year}" | wrap `today`, v1 `complete` | SAFE | as is |
| B2: shots, rounds, holes, "N rounds in M months" | sums of the wrap rounds' totals (the lite film: v1 `rounds`, `holes`, `strokes`) | SAFE | as is |
| B2: one block per round in its month, as tall as its strokes | each round's month and total (a private round's total; a public round's card sum) | SAFE | in `shareOrder`: month by month, public rounds by date, then private rounds by id (never by day) |
| B3: the best round's score, eyebrow (BEST ROUND / BEST NINE / MY ROUND) | `pickShareHero` over the year's rounds: the lowest 18 that could count somewhere (`mayCount`: its own score and par), else the lowest 18, else the best nine to par, else the lowest round; ties to the latest public round, else the tied private round with the lowest score, then id | SAFE | `safeBest`; never v1's `best_round` (see section F) |
| B3: course, date, card, to-par, OUT/IN, par total | the hero round | SAFE for a public hero; a private hero's are private details | only for a public hero (a private one keeps its score and score tag; its id in the facts is `private-best`) |
| B3: the card's marks (circle a birdie, double circle an eagle or better, square a bogey, double square worse) | each hole's own score and par on the hero's card (`noteFor`) | SAFE for a public hero (held fixed by the rule) | shown whatever the score (founder, 2026-12-04); a private hero has no card, so no marks (`notation: 'none'`); the to-par and the par totals beside OUT / IN still only at +9 or better on an 18, +5 on a nine (`derive.js` `toParFor`; `cardBlocks` `parTotals`) |
| B3: tag ("Broke 90") | `scoreTag`: the hero's own score | SAFE | as is; never a badge's tag ("First time under 80", "Personal best", "Course best": UNSAFE) |
| B3: Dogleg Score chip | the round's `dog` | UNSAFE | never (`safeBest` `dogChip: null`) |
| B4: birdies count and unit (BIRDIES & EAGLES, holes in one) | the film's own counts (`deriveHoles` over get_year_wrap's cards; a nine-hole course's card is read twice, so a round's 18 hole scores and pars are the same whatever its course) | SAFE | as is |
| B4: the cells (hole number, club, month), the hole of the year, the pars rows, "most pars in a round" | the same cards; a course's stroke index (`si`) | SAFE (a private cell has no stroke index or length to win with) | a private cell is numbered by its slot (1 to 18), never a nine-hole course's own number; cells and rows in `shareOrder`; the hole of the year picked again from the cells as shared |
| B5 title "N courses", COURSES end cell | `clubsTotal`: clubs with public rounds, counted from the year's rounds (`publicCounts`) | SAFE | never wrap `clubs_total` or v1 `courses` (UNSAFE: a private round at another course is one more) |
| B5 states line ("in Arizona", "Across 3 states") | the clubs with public rounds (`deriveStates(..., { publicOnly })`) | SAFE | as is |
| B5 tiles: club name, public round count, order, skyline | wrap `clubs` rows of clubs with public rounds, `public_rounds`; skyline from public rounds' tees, lengths or pars | SAFE | only when every club there can be is surely in the capped list (public clubs + private rounds <= 40, `WRAP_CAPS`); else no tiles, map or states line |
| map: pins, stops, replay captions, "Farthest apart", close-up states | clubs and rounds with public rounds | SAFE | recomputed from public rounds; names only with "Course names" on; null with "Map" off or under 2 pins |
| B6: the index, its kind, start, change, monthly chart, "Built from N rounds" | v1 `handicap`; wrap `handicap_series`, rounds' `rated` | HANDICAP | only with "Your handicap" on; the chart one point per month (never a day), no season low; without a 1 January index a first handicap with no chart, start or change |
| "My year in photos" (video only, never the poster): up to 9 round photos, each with its month; the best round's score, "Best round" and its day on its photo | wrap rounds' `photo` (`rounds.photo_url`), month, score; `pickPhotos` (the best round's, one a month spread over the year, then the longest gaps) | SAFE for a round that isn't private; UNSAFE for a private one (a photo can show the course and the day) | only photos of rounds that aren't private (`shareSafeFilm` drops a private round's photo, `shareRound` again), picked from those alone; none with "Photos" off; no course name drawn; the best round's line only when the shared best round's own photo is the big print. A public round's photo can still show places and people (playing partners) whatever "Course names" says, so it is shared only with "Photos" on, and Privacy Policy 3.6 and the switch's hint say so. A photo is drawn as it is, so it can show anything written on it too (a name, a day): 3.6's "never include" sentence starts "Apart from what your photos themselves show" |
| B7 end cells BEST ROUND / BEST NINE / MY ROUND, HOLES, BIRDIES (BIRDIES & EAGLES ...), PARS, COURSES, HANDICAP, SHOTS, ROUNDS | as the rows above (`endCells`) | SAFE (HANDICAP: the exception) | as is |
| B7 DOGLEG SCORE cell | the hero's `dog` | UNSAFE | never in the share film (`endCells` skips it for `audience: 'share'`) |
| captions, "Show as text", the save sheet's alt text | the plan's captions | as the parts they describe | as is |
| a year of more than 150 rounds | get_year_wrap's newest 150 rounds | UNSAFE (a private round's day moves a round across the cut) | the share is the lite film of v1's numbers (`liteTwin`, section B); without one, `bareLite`: totals only |

## B. The lite film's share and poster (no `wrap`: v1 keys only), and a year of more than 150 rounds

`safeLite`: the share has the cover, B2 (the rounds by month and the
totals), the handicap and the end card (of HOLES, HANDICAP, SHOTS and
ROUNDS only). No best round, birdies, pars or course count.

| shown in the golfer's own lite film | source | class | in the share |
|---|---|---|---|
| rounds, holes, shots, rounds by month | v1 `rounds`, `holes`, `strokes`, `rounds_by_month` | SAFE | shown |
| best round part, BEST ROUND cell | v1 `best_round` (the lowest counting 18) | UNSAFE (section F) | left out; the app film marks it "Not in your video" |
| birdies part, BIRDIES cell | v1 `birdies` | UNSAFE (section F) | left out; marked "Not in your video" |
| courses part ("N courses"), COURSES cell | v1 `courses` | UNSAFE | left out; marked "Not in your video" |
| handicap | v1 `handicap` | HANDICAP | with the switch |
| end card | the cells above | | shown with HOLES, HANDICAP, SHOTS and ROUNDS only; the app film's is marked "Different in your video" |

A year of more than 150 rounds plays the full film in the app and shares
its lite twin: the app film's best round, courses, map and photos parts
(and its birdies part, where it has one) are marked "Not in your video",
and its shots, handicap and end parts "Different in your video". (Round 7
added the best-ball card to this list; the card is gone since
2026-12-04.)

## C. Every stand-in picture, and D. the simpler version's picture

`shareSafeRecap(recap, { film, handicap })`; `recapShareTiles` makes at
most four tiles from it.

| shown | source | class | how it is shared |
|---|---|---|---|
| MY {year} ON DOGLEG, @username, "Play along in {year + 1}", the link | v1 `year`; the profile | SAFE | as is |
| the big number (rounds), "N holes · N strokes" | v1 `rounds`, `holes`, `strokes` | SAFE | as is |
| "· N courses" | `pictureCourses`: clubs with public rounds, from the year's rounds | SAFE | only when the year's rounds are known; never v1 `courses` (UNSAFE) |
| BEST ROUND / MY ROUND tile: score | `pictureBest`: `pickShareHero` over the year's rounds, only an 18 that stands (`standing`) | SAFE | only when the year's rounds are known; never v1 `best_round` |
| that tile's "+N vs par" | the hero's own score and par | SAFE for a public hero | only when the hero isn't private (a tie goes to the latest public round, which keeps its to-par), at +9 or better (StoryFallback `MAX_SHOWN_VS_PAR`; the tile is only ever an 18 that stands, so there is no nine-hole rule here) |
| HANDICAP tile | the film's reading (`shareHandicapTile`) for a stand-in with the film's data; else v1 `handicap` | HANDICAP | a stand-in with the film's data: with the switch (none after "Your handicap" was switched off). A stand-in made before the film's data (`standInShare(null, recap)`) and the simpler version's picture (`simplerPicture`: `shareSafeRecap(recap, { film })`, no switch) show v1's tile whenever there is an index |
| BIRDIES / BIRDIE tile, "+ N eagles, N holes in one"; EAGLE(S) or HOLE(S) IN ONE with no birdie | `pictureHoles`: the film's own counts (`holes.counts`: birdies; eagles with holes in one; aces) | SAFE | only when the year's rounds are known; never v1 `birdies`, `eagles`, `aces` |
| REACTIONS tile | v1 `reactions_received` | SAFE (a private round's day within its month and its course don't change who reacted) | as is |
| BEST DOGLEG SCORE, BADGES, WEEK STREAK tiles | v1 `best_dogleg_round`, `achievements_count`, `longest_streak_weeks` | UNSAFE | never (gone since the rule) |
| a course name, a date, another golfer | | | never |

## E. Share text, files, the save sheet, the landing

- EndScreen: the poster `{ files: [dogleg-{year}.png], text: link }`, the
  video `{ files: [dogleg-{year}.mp4], text: link }`, "Send my link"
  `{ url: link }`, copy link. StoryFallback: `{ files:
  [dogleg-{year}-year-in-review.png], text: link }`; Invite friends: the
  link alone. Year and username only: SAFE.
- The save sheet shows the poster or picture already made (A, C or D) with
  the plan's end caption or "Your {year} on Dogleg" as its alt text: SAFE,
  nothing of its own.
- `/j/{username}/r` (InvitePage) and its preview (`api/og/invite.js`): the
  profile's username, name and avatar, the year from the date, a static
  image. They read no year data: SAFE.

## F. Every field get_year_recap and get_year_wrap return, and whether a shared output may read it

Every key the two functions return, whether a shared output reads it
(sections A to E) or not. (Round 7: this section was titled "What no
shared output reads", and `get_year_wrap`'s table had no row for a
round's `nine_course`, `id`, `code` or keys, or for the course rows'
names, keys and `private_only`. Round 8: it had no row for a round's
`private` flag, named a `tees` key the function does not return, and
marked every course row's `course_key` and `club_key` SAFE, while for a
course played only in private rounds they are that private course: a
custom course's key is its club and course name.)

`get_year_recap` (v1 keys; `get_year_wrap` returns them unchanged):

| field | class | why |
|---|---|---|
| `year`, `through`, `complete` | SAFE | the calendar |
| `rounds`, `rounds_18`, `rounds_9`, `holes`, `strokes` | SAFE | counts and sums of the rounds' own holes and scores |
| `rounds_by_month`, `busiest_month` | SAFE | a day moves only within its month |
| `courses` | UNSAFE | distinct courses, private rounds' included: a private round at another course is one more |
| `avg_score_18` | UNSAFE | averaged over the rounds that count for records (`counts`, from the differential): a private round's flag moves with its course's rating and slope (the same private 148 counted at one course and not at another; round 0 of the review), and a public hole-by-hole round's with the index on its day, which counts private rounds |
| `avg_dogleg_score` | UNSAFE | every Dogleg Score is measured against the 20 rounds before it, private ones included, and its course's rating |
| `most_played_course` (and its `best_score`, `private_only`) | UNSAFE | a private round's course changes which course is most played, and its best counts only counting rounds |
| `best_round` | UNSAFE | the lowest counting 18 (the `counts` flag, as `avg_score_18`), ties to the latest by date |
| `best_dogleg_round` | UNSAFE | Dogleg Scores |
| `handicap` (`start`, `end`, `change`) | HANDICAP | the exception |
| `birdies`, `eagles`, `aces`, `pars`, `holes_with_scores`, `most_birdies_in_a_round` | UNSAFE | counted only from cards of 18 scores and 18 pars (`hole_rows`: `array_length(pars_arr, 1) = 18`): a hole-by-hole round at a nine-hole course keeps 9 pars and is left out, so a private round's course moves every one of them (round 0 of the review: v1 birdies 1 against 0 for the same round). The film's own counts (`deriveHoles`) are shared instead |
| `achievements`, `achievements_count` | UNSAFE | badges are worked out from every earlier round in date order, and per course |
| `longest_streak_weeks` | UNSAFE | a private round's week |
| `first_round_on`, `last_round_on` | UNSAFE | dates, private rounds' included |
| `reactions_received` | SAFE | shared (section C) |
| `comments_received`, `fans` | SAFE by the rule | not shared |
| `biggest_fan`, `top_partner`, `reactions_given`, `comments_given`, `golfers_invited` | OTHERS | never shared |

`get_year_wrap`'s `wrap`:

| field | class | why / how the film uses it |
|---|---|---|
| `version`, `today`, `tz`, `settings`, `tenure` | SAFE | |
| `rounds_total`, `truncated` | SAFE | a count |
| a round's `id` | SAFE (a key, never drawn) | a private round's id fixes its place in `shareOrder` (by id, never by day) and names its club key in the share (`private:{id}`) |
| a round's `code` (its link's short code) | not read | `buildFilmData` drops it |
| a round's `private` | SAFE (the round's own setting: moving its day or changing its course never changes it) | never drawn as such; it decides what `shareRound` takes away (next rows), the share order (`shareOrder`: a month's public rounds by date, then its private rounds by id), the counts and clubs from public rounds only (`publicCounts`, `shareClubs`, `shareDatesReliable`), which rounds a club's skyline may use, and that a private cell is numbered by its slot (`shareHoles`) |
| a round's month, holes, score, par, `f9`, `b9`, 18 hole scores and pars | SAFE | held fixed by the rule |
| a public round's date, course, club, `course_key`, `club_key` and `yards` (from its tees) | SAFE | public |
| a private round's date, course, club, `course_key`, `club_key`, yards and card | private details | audience.js `shareRound` takes away its date, course and club (names and keys), card (`scores`, `pars`, `f9`, `b9`) and yards. It keeps its month, holes, score and par, and the flags below; each is read only as its own row says |
| a round's `nine_course` | SAFE for a public round; UNSAFE for a private one (its course decides it: a nine played twice or an 18 with the same pars) | read only to number and rate the cells (derive.js `deriveHoles`: the hole number, and no stroke index on a nine), and from public rounds only for a club's skyline; a private cell is numbered by its slot (1 to 18) and has no stroke index (audience.js `shareHoles`) |
| a round's `counts` (records flag) | UNSAFE | never read for a shared output (`pickShareHero` reads `mayCount` instead) |
| a round's `rated` | HANDICAP | only "Built from N rounds" |
| a round's `dog`, `better`, `badges`, `same_day` | UNSAFE | nulled or recomputed from public rounds for the share |
| a round's `photo` (`rounds.photo_url`) | SAFE for a public round; UNSAFE for a private one (it can show the course and the day) | the photos part only; a private round's is nulled in `shareSafeFilm` and `shareRound`, and every round's with "Photos" off. A public round's photo can show places and people (playing partners), or a name or day written on it, whatever "Course names" says: shared only with "Photos" on (Privacy Policy 3.6 says so) |
| `courses`: order, `rounds`, `best`, `last_on`, `pars`, `tee_yards`, `private_only`; `courses_total` | UNSAFE | ranked and picked counting private rounds; used only when the list is surely whole, a skyline only from public rounds |
| `courses`: `si`, `num_holes`, `public_rounds` of a course with public rounds | SAFE | the course's own (for a course played only in private rounds they are private details; a private cell never shows a stroke index) |
| `courses`: `course_key`, `club_key` | SAFE for a course with public rounds (keys, never drawn); private details for a course played only in private rounds (a custom course's key is `name:` and its club and course names, and its club key `course:` and that key) | the course map's keys: a round's row is found by its own `course_key` (a private cell then loses what the row gives it, `shareHoles`; the share film's skyline looks up public rounds' keys only), and the app film's skyline takes a club's first row by `club_key`; the list itself never leaves the app film (`delete out.courses`) |
| `courses`: `course`, `club` (names) | SAFE for a course with public rounds (taken from its newest public round); private details otherwise | not read by the film: its names come from the rounds and `clubs` |
| `clubs`: order, `rounds`, `first_on`, `last_on`, `private_only`; `clubs_total` | UNSAFE | counting private rounds |
| `clubs`: `club_key`, name, coordinates, state, country, `public_rounds` (clubs with public rounds) | SAFE | |
| `handicap_series` | HANDICAP | the chart, monthly |

## How to classify a new shared number

1. Trace it to the SQL: every column and function it reads, through
   `normalizeRecap` / `normalizeWrap` / `buildFilmData`.
2. Ask both questions of one private round, every input included:
   - Moving its day anywhere within its month (before or after the month's
     other rounds, into another week): does anything ordered by date, a
     date, a week, a "latest", a "first", a cut by count (the newest 150),
     a badge or a Dogleg Score (both read earlier rounds), or the handicap
     index on a later day (which caps a public round's holes and so its
     records flag) change?
   - Swapping its course for another with the same par on every hole
     (another club and state; a nine-hole course played twice for an 18;
     another rating, slope, stroke index or hole length): does a count of
     courses or clubs, a ranking or cap by rounds played, the records flag
     (differentials), anything filtered by "18 pars" or "a nine-hole
     course", or anything per course (a course best, a "most played")
     change?
3. Neither: SAFE. A handicap number: HANDICAP, behind the switch where it
   applies (the pictures without one: the HANDICAP tile row of C and D).
   Otherwise UNSAFE: leave it out, or derive a safe version from the
   year's rounds in shareSafe.js (public rounds only, a fixed order, the
   film's own counts), never from a v1 field marked UNSAFE above.
4. Put it through the boundary: `shareSafeFilm` for the share film,
   `shareSafeRecap` for a picture. Nothing shared may read the film or v1
   past it.
5. Prove it: the new output must be in `__fixtures__/sharedOutputs.js`,
   and `recap/shareSafe.invariance.test.js` must move and fuzz what it
   depends on (its seasons are built as the SQL builds them:
   `buildPersona`; a private round's photo moves too: another day or
   course is another photo). `recap/shareSafe.marks.test.js` also
   re-scores private cards and compares the share video frame by frame. Where the SQL decides it, check the real engine too:
   pairs of synthetic golfers in a local test Postgres (stats_layer.sql,
   social_growth.sql, year_wrap.sql loaded) whose years differ only in
   one private round's day or course, comparing `get_year_recap` and
   `get_year_wrap`; drop them afterwards.
6. Add its row here.
