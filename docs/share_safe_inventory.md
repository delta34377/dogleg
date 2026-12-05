# The one film: what the year film shows, and where it comes from

(This file used to be the share-safe rule's field inventory. The founder
lifted that rule on 2026-12-05 and the file now holds the one-film
inventory; it keeps its name so links to it still work.)

Every number and piece of text the year film, its video, its poster and
the two stand-in pictures can show, where it comes from, and which switch
takes it off; then every field `get_year_recap` and `get_year_wrap`
return, and whether the film reads it. Kept in step with
`frontend/src/recap/switches.js` (the switches), `derive.js` (the film's
data), `plan.js` (the plan), `components/recap/FilmView.js`
(`filmPicture`, the stand-in), `components/recap/StoryFallback.js`
(`storyPicture`, the simpler version), the SQL
(`database/social_growth.sql` `get_year_recap`, `database/year_wrap.sql`
`get_year_wrap`) and Privacy Policy 3.6. Current as of 2026-12-05 (the
founder's feedback round on film v2). **Not live yet**: it ships only
together with the rewritten Privacy Policy 3.6, once the founder has
approved its wording ([project_status.md](project_status.md)).

## The rule: one film

The founder, 2026-12-05: "No one's video should be different from what
they see", and for private rounds, "Show everything". So:

- What the golfer watches in the app is exactly what the video and the
  poster show. One plan (`planFilm(film, { toggles, exclude })`) is
  played by `FilmPlayer`, drawn as the poster (`renderPoster`, its last
  frame) and encoded as the MP4 (`exportFilm`). There is no separate
  share film, no "what friends see" preview and no chip on a part.
- Private rounds are in it like any other round: their course, day,
  scorecard, photo and map pin, their Dogleg Score, badges and weeks in a
  row, and they count in every total.
- The four end-screen switches (Course names, Map, Your handicap, Photos;
  `switches.js` `withSwitches`) change that one film. "Watch again" plays
  it as it will be sent, and the poster and the video are made again from
  it. "Your handicap" is the handicap index only; the Dogleg Score is not
  tied to it.
- Never, whatever the switches: another golfer's name or data (apart from
  what a photo itself shows; v1's biggest fan, top partner and most-played
  course are never copied, `derive.js`), a round a moderator hid or the
  golfer deleted (both functions filter `is_deleted`), a weekday, a time
  of day or a tee time, an average, a to-par past +9 on an 18 or +5 on a
  nine (`derive.js` `toParFor`; par totals hidden with it), anything a
  switch turned off.

Shared outputs: the video (the whole film), the poster (its end card), the
stand-in poster (only when the poster itself can't be drawn), the simpler
version's picture (StoryFallback, on a phone that can't play the film or
after the engine fails), the share text and file names, and the
`/j/{username}/r` landing and its link preview.

## A. The film (and so the video)

The same frames in the app and in the MP4 (on a short phone the player
moves the cover's and end card's art into its visible band; the facts are
the same). Every part except the cover and the end card carries
"@username · YEAR" and "dogleg.io".

| part | what it shows | source | switch |
|---|---|---|---|
| cover | the year, "My first season on Dogleg" (joined this year, no earlier rounds) or "My season in golf", @username, the logo | v1 `year`; wrap `tenure`; the profile | none |
| shots | total strokes; "N rounds in M months" or "N rounds in {Month}"; holes (caption only); a column per month from the first month played to the last, each round a block as tall as its strokes (a one-month year: a column per round, in date order); the lite film: equal blocks per month | the wrap rounds' totals (lite: v1 `rounds`, `holes`, `strokes`, `rounds_by_month`) | none |
| best round | which round: v1's `best_round`, else the lowest 18, else the best nine, else the lowest round (a year of more than 150 rounds: v1's best round, with its score, course and day and no card); "Best round", "Best nine" or "My round" and the score; the to-par only at +9 or better on an 18, +5 on a nine; a milestone ("Broke N", "First time under N", "Personal best", "Course best"); course name and day ("Jul 4"); the Dogleg Score pill from 6.5 ("· Heater" from 8.0, "· Career Day" from 9.0); the scorecard (each hole's number, par and score, OUT and IN, par totals only when the to-par shows, the marks: circle a birdie, double circle an eagle or better, square a bogey, double square worse), else OUT and IN totals; the lite film: v1's best round (score, course, day) or v1's best Dogleg Score round as "My round", no card | `derive.js` (`best`, `tagFor`, `dogChip`); the hero round's own scores and pars | Course names off: no course name (the day stays) |
| birdies | the count and its unit (birdies, eagles, holes in one, or birdies & eagles), "including N holes in one"; up to 19 cells (hole number, the club's short name, the month with 12 cells or fewer) and "+N more"; the hole of the year (Hole in one, Albatross or Eagle on a par N; Birdie on the hardest or Nth-hardest hole [at a club]; Birdie on an N-yard par P); one birdie: "HOLE n · CLUB", "Par P · N yards", its month; no birdie but 5 or more pars: the pars count, up to 8 rows (club name or ROUND n) and "Most in a round: k"; the lite film: v1's birdie count | the film's own counts over the wrap's cards (`deriveHoles`); a course's stroke index and yards | Course names off: no club names, and no months in the cells |
| courses | "N courses"; "In {State}" or "Across N states" and "· N abroad"; up to 12 club rows (short name, "N rounds"); a one-club year: the club (or its state), "In {State}", the holes as bars by yards or par, "18 holes · N yards", "N rounds here" | wrap `clubs`, `courses`, the rounds | Course names off: no names (a one-club year whose club has no US state then has no courses part) |
| map | "N courses"; pins at the clubs (lower 48 and DC, up to 40), the most played ringed; club labels and state names on close-ups; the season replayed in date order with "Mon D · Club" captions (only when the dates are reliable); "Farthest from A: B, N miles" or "N of them within 25 miles of A" | wrap `clubs` (coordinates, state), the rounds' days | Map off: no map. Course names off: no labels, no dated captions, no end line (the pins and replay stay) |
| handicap | the year-end index ("handicap index" or "my Dogleg handicap"); "Down X since {Month}", "From X in {Month}", "Built from N rounds" or "Steady all season"; a chart only when it went down or up: a point per rated day placed by date (up to 60), the start and end labelled, first and last month labels, "Low X" | v1 `handicap`; wrap `handicap_series`, the rounds' `rated` | Your handicap off: no handicap part |
| my year in photos | up to 9 round photos, each with its month; the best round's photo as the big print with its score, label and day; whatever a photo itself shows (a place, people, a name or day written on it) | the rounds' `photo` (`photos.js` `pickPhotos`) | Photos off: no photos part |
| end card | the year, @username, "dogleg.io", the logo, "So far in YEAR" while the year isn't over; up to six cells (BEST ROUND / BEST NINE / MY ROUND; HOLES with 2 or more rounds; the under-par cell named as the birdies part's unit, else PARS with 5 or more; COURSES with 2 or more; HANDICAP with "↓X" when down; SHOTS with 2 or more rounds; HOLES and SHOTS for one round with no best-round part; ROUNDS with 3 or more rounds and fewer than 4 cells; DOGLEG SCORE only when the best part has its pill and the card would have fewer than 2 cells); "Make your own year in golf" and the printed link | `plan.js` `endCells` | Your handicap off: no HANDICAP cell (the card refills from the cells after it) |
| captions, "Show as text", the screen reader's list | each part's caption (the best round's says its Dogleg Score pill too) | `plan.js`, `copy.js` | as the parts |

## B. The poster

The end card exactly (`film/poster.js`: the plan's last frame, at x3). No
course, day, scorecard, photo or map pin is ever on it.

## C. The stand-in poster (only when the poster can't be drawn)

`FilmView.js` `filmPicture(plan, withSwitches(film, plan.toggles))`,
drawn by `StoryFallback.js` `drawRecapImage`: only what the film shows,
as the switches leave it. "MY YYYY ON DOGLEG", the logo, "dogleg.io", the
year faintly behind, @username; the rounds count, "H holes · S strokes"
and "· N courses" only when the end card has COURSES; tiles: the best
round with the end card's label and the film's to-par as "X vs par";
HANDICAP only with the handicap part (the film's reading); the end card's
under-par cell as it is (e.g. BIRDIES & EAGLES 15) with the birdies
part's "including N holes in one"; PARS only with the PARS cell; DOGLEG
SCORE "out of 10" only with that cell; "Play along in YEAR+1" and the
printed link. Every number on a tile is one of the end card's. Never a
name, a date, reactions, badges or weeks in a row.

## D. The simpler version (StoryFallback)

Its cards are in the app only (only the golfer sees them); its picture is
previewed on the last card exactly as it is shared (`storyPicture`), and
every number in the picture is on one of the cards. The cards also show
what the picture never does: course names and the best round's day, the
most played course, the busiest month, the biggest fan's and top
partner's @usernames, cheered, invited and comment counts, pars, "N in one
round" and badge names. After "Your handicap" was switched off in the
film before it failed, neither the cards nor the picture show the
handicap.

The picture: "MY YYYY ON DOGLEG", the logo, "dogleg.io", the faint year,
@username; rounds, holes, strokes and v1's course count; BEST ROUND (MY
ROUND for a year of one round) with "+N vs par" only at +9 or better;
HANDICAP ("down X since Jan", "from X", "new this year", "steady all
year"); BIRDIES (with "+ N eagles, M holes in one"), EAGLES or HOLES IN
ONE, only when the year has hole scores (v1 counts a hole in one among
the eagles; the card and the picture both name them apart); BEST DOGLEG
SCORE where a card shows it; REACTIONS "from friends", BADGES "earned",
WEEK STREAK (2 or more) "weeks in a row"; "Play along in YEAR+1" and the
printed link. Never a course name, a date or another golfer (the
reactions count is the one number about others).

## E. Share text, files, the save sheet, the landing

- What is sent: the file and the text of the personal link,
  `https://www.dogleg.io/j/<username>/r` (`https://www.dogleg.io` without
  a username); no title. "Send my link": `{ url: link }`.
- File names: `dogleg-YYYY.mp4`, `dogleg-YYYY.png`, and
  `dogleg-YYYY-year-in-review.png` from the simpler version. The MP4
  carries no creation time.
- The save sheet shows the poster or picture already made, with the end
  caption as its alt text.
- `/j/{username}/r` (InvitePage) and its preview (`api/og/invite.js`,
  `api/_lib/invitePreview.js`): the profile's username, name and avatar,
  "@user's YEAR in golf" from 1 December to 15 January. They read no year
  data.

## F. Every field get_year_recap and get_year_wrap return

`get_year_recap` (v1 keys; `get_year_wrap` returns them unchanged):

| field | read by |
|---|---|
| `year`, `through`, `complete` | the film (the year, "So far in") and the simpler version |
| `rounds`, `rounds_18`, `rounds_9`, `holes`, `strokes`, `rounds_by_month` | the lite film; the simpler version |
| `busiest_month` | the simpler version's cards only |
| `courses` | the simpler version (cards and picture) |
| `avg_score_18`, `avg_dogleg_score` | nothing (no averages anywhere) |
| `most_played_course` | the simpler version's cards only |
| `best_round` | the film's best round (and the lite film's); the simpler version |
| `best_dogleg_round` | the lite film's "My round" when there is no best round; the simpler version |
| `handicap` | the film's handicap part; the simpler version |
| `birdies`, `eagles` (holes in one included), `aces`, `pars`, `holes_with_scores`, `most_birdies_in_a_round` | the lite film (birdies only); the simpler version (the full film counts its own) |
| `achievements`, `achievements_count`, `longest_streak_weeks` | the simpler version |
| `first_round_on`, `last_round_on` | nothing |
| `reactions_received` | the simpler version (cards and picture) |
| `comments_received`, `fans`, `reactions_given`, `comments_given`, `golfers_invited` | the simpler version's cards only |
| `biggest_fan`, `top_partner` | the simpler version's cards only; never the film or any picture |

`get_year_wrap`'s `wrap`:

| field | read by |
|---|---|
| `version`, `today`, `tz`, `settings` (`video`), `tenure` | the film (the cover line, "So far", whether a video is made) |
| `rounds_total`, `truncated` | the film (a year of more than 150 rounds keeps v1's totals and best round) |
| a round's `id` | keys, never drawn |
| a round's `code` | nothing (`buildFilmData` drops it) |
| a round's `private` | nothing that changes what is shown (private rounds are in the film like any other) |
| a round's date, month, holes, score, par, `f9`, `b9`, 18 hole scores and pars, course, club, keys, yards, `nine_course` | the film |
| a round's `counts`, `rated`, `dog`, `better`, `badges`, `same_day` | the film (the best round's pick and milestone, the Dogleg Score pill, "Built from N rounds") |
| a round's `photo` | the photos part (Photos switch) |
| `courses`, `courses_total`, `clubs`, `clubs_total` | the film (birdie cells, courses part, map, COURSES) |
| `handicap_series` | the handicap chart |

## How to add something new to the film

1. Trace it to the SQL: every column and function it reads, through
   `normalizeRecap` / `normalizeWrap` / `buildFilmData`.
2. It must be the golfer's own: never another golfer's name or data, never
   a hidden or deleted round, never a weekday, time of day or tee time,
   never an average, and never a to-par past the shaming limits.
3. Decide which switch takes it off (a course or club name: Course names;
   anything on the map: Map; anything from the handicap index: Your
   handicap; a photo: Photos), and do it in `switches.js` `withSwitches`,
   so the app, the poster and the video all lose it together.
4. Put it in the plan's `data` (never read the film's data in a beat), so
   the player, the poster and the video draw the same thing; say it in the
   part's caption.
5. Prove it: `recap/switches.test.js` (private rounds in full, what each
   switch removes, never another golfer), `film/drawFilm.oneFilm.test.js`
   (the player's frames equal the export's), `FilmView.test.js` (the
   player, the poster and the video get the same plan; the stand-in says
   only what the end card says).
6. Add its row here, and check that Privacy Policy 3.6 still lists it.
