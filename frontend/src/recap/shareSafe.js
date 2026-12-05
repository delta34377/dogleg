// THE SHARE-SAFE RULE (the founder, 2026-12-04): a shared output may only
// show numbers and text that a private round's DAY (moved anywhere within
// its month) or COURSE (swapped for another course, holding the round's own
// score, par, holes and hole scores fixed) cannot change. The one exception
// is the handicap index, which has its own "Your handicap" switch (and is
// named in the Privacy Policy, 3.6). Holding its hole scores fixed holds
// its par on every hole too (another course "with the same par and score on
// every hole"): which course, how many holes the course has (a nine played
// twice or an 18), its rating, slope, stroke indexes and hole lengths may
// all change.
//
// Shared outputs: the share film (its video, its poster and "Preview what
// friends see"), the lite film's share and poster, every picture that
// stands in for the film's (the poster's fallback, the v1 story's picture
// after any engine failure), the simpler version's own picture on a phone
// that can't play the film, the save sheet, the share text and file names,
// and the /j/{username}/r landing and its link preview (those two read no
// year data at all). The film the golfer watches in the app is not shared
// and keeps everything.
//
// This module is the one place their data comes from:
//   shareSafeFilm(film)          the film data forAudience(film, 'share')
//                                starts from (audience.js), so a share plan,
//                                its poster and its video never see an
//                                unsafe value;
//   shareSafeRecap(recap, opts)  the only numbers a stand-in picture or the
//                                simpler version's picture draws
//                                (StoryFallback drawRecapImage /
//                                recapShareTiles).
// Its proof: shareSafe.invariance.test.js (seeded seasons; every unsafe
// value fuzzed, private rounds moved within their month and to another
// course; every shared output compared byte for byte).
//
// What moves with a private round's day or course (database/*.sql; checked
// against the real get_year_recap / get_year_wrap), and so never leaves:
// - every Dogleg Score (a round's is measured against the median of the 20
//   rounds before it, private ones included, and its course's rating), so
//   no "Dogleg Score" chip, no DOGLEG SCORE end cell, no BEST DOGLEG SCORE
//   tile, and never a hero taken from best_dogleg_round;
// - badges (worked out from every earlier round in date order, and per
//   course), so no BADGES tile and no milestone that comes from a badge
//   ("First time under 80", "Personal best", "Course best"): a shared best
//   round's tag is only what its own score says ("Broke 90");
// - weeks in a row (a private round's week), so no WEEK STREAK tile;
// - how many courses were played, counting private rounds (a private
//   round at another course is one more): the shared count is the clubs
//   with public rounds, and the states line is theirs; with no year's
//   rounds to count them from (the lite film, a year of more than 150
//   rounds) no count at all;
// - whether a round "counts for records" (an 18 with a plausible
//   differential): v1's best_round is the lowest counting 18. A private
//   round's own flag moves with its course's rating and slope, and a
//   public hole-by-hole round's with the golfer's index on its day (each
//   hole is capped by it, and it counts private rounds: a public 126 at a
//   par-54 course counted with a private round on May 3 and not with it
//   on May 28), so no round's flag is ever read. The shared best round is
//   picked again from the year's rounds (an 18 stands when its own score
//   and par say it could count somewhere, public or private), a tie going
//   to the latest public round, else to the tied private round with the
//   lowest score, never by date (derive.js pickShareHero, mayCount); the
//   order of private rounds' days decides nothing; without the year's
//   rounds (the lite film, a year of more than 150 rounds, a picture
//   before the film's data is built) nothing shared shows a best round;
// - v1's hole counts (birdies, eagles, holes in one, pars, holes with
//   scores): get_year_recap counts only cards of 18 pars, so a hole-by-hole
//   round at a nine-hole course (its 9 pars) is left out, and a private
//   round's course moved them. get_year_wrap reads a nine-hole course's
//   card twice, so the film's own counts (derive.js deriveHoles) are the
//   same whatever the course: the pictures take theirs, and without the
//   year's rounds nothing shared counts birdies, eagles or pars;
// - a private birdie's hole number on a nine-hole course played twice
//   (the 14th hole played is "hole 5" there): shared, a private round's
//   cell is numbered by the hole of the round it was (audience.js);
// - a private round's photo (it can show the course and the day): the
//   shared photos part only ever has photos of rounds that aren't private;
// - get_year_wrap's own caps: the newest 150 rounds (a private round's day
//   moves a round across the cut) and the 40 most played clubs and courses
//   (ranked counting private rounds): a year over 150 rounds shares the
//   lite film made from its v1 numbers, and the club and course lists are
//   used only when they surely hold every club or course with a public
//   round (public ones plus private rounds, at most 40).
// The handicap's own numbers (the index, how it changed, its chart, and
// how many rounds a first index is built from) all count private rounds'
// differentials: they are the exception.

import { deriveStates, hasFullCard, pickShareHero, scoreTag, toParFor } from './derive'
import { CELL, EYEBROW_MINE } from './copy'
// get_year_wrap's caps (database/year_wrap.sql max_rounds, max_clubs,
// max_courses), the same constant normalizeWrap slices by (one copy: the
// clubsWhole / coursesWhole checks below hold only with the caps the lists
// really have; normalizeWrap.test.js pins it to the SQL)
import { WRAP_CAPS } from './normalizeWrap'

// A shared private best round's id, never the round's own: its facts and
// its place among the rounds must not say which private round it is (of
// two private rounds with the same score, which one pickShareHero names
// is only its id's order)
export const PRIVATE_BEST_ID = 'private-best'

const NO_STATES = Object.freeze({ count: 0, onlyCode: null, onlyName: null, abroad: 0 })
const noHoles = () => ({
  underPar: [], counts: { birdies: 0, eagles: 0, aces: 0, pars: 0 }, heroIndex: null, parsRows: [], mostParsInRound: null,
})

// The year's rounds, when the film has all of them (not the lite film, not
// a year of more than 150 rounds): null otherwise
function yearRounds(film) {
  if (!film || film.lite || film.truncated === true || !Array.isArray(film.rounds) || !film.rounds.length) return null
  return film.rounds
}

// The best round as it may be shared (derive.js pickShareHero: never a
// round's records flag, a tie to the latest public round, never to a
// private round by its day): a private one keeps only its score and
// the tag its score gives; no Dogleg Score; no tag from a badge
function safeBest(rounds) {
  const picked = pickShareHero(rounds)
  if (!picked) return null
  const h = picked.hero
  const priv = h.private === true
  const hero = { ...h, dog: null, better: null, badges: [], photo: priv ? null : (h.photo ?? null) }
  const toPar = priv ? null : toParFor(h)
  return {
    hero: priv ? { ...hero, id: PRIVATE_BEST_ID } : hero,
    eyebrow: picked.eyebrow,
    hasCard: !priv && hasFullCard(h),
    toPar,
    // (the marks: from the round's own scores and pars only, so no private
    // round's day or course moves them; none on a private round's, which
    // has no card)
    notation: priv || !h.pars ? 'none' : 'marks',
    tag: scoreTag(h),
    dogChip: null,
    outIn: !priv && Number.isInteger(h.f9) && Number.isInteger(h.b9),
    standing: picked.standing === true,
  }
}

// The lite film's share (no rounds, v1 numbers only): no best round (v1's
// best_round is the lowest counting 18, and whether a round counts moves
// with a private round's course and day), no birdies, eagles or pars (v1 counts no
// nine-hole course's card), no course count (v1's counts private rounds'
// courses) and so no courses part. What is left: the rounds by month, the
// totals of rounds, holes and shots, and the handicap
function safeLite(film) {
  return {
    ...film,
    firstSeason: false,
    best: null,
    holes: noHoles(),
    clubs: [],
    clubsTotal: 0,
    states: { ...NO_STATES },
    map: null,
    shareSafe: true,
  }
}

// A year of more than 150 rounds without its lite twin (buildFilmData always
// makes one; this is the boundary's own guard): nothing from get_year_wrap's
// newest 150 rounds, which move with a private round's day, only the
// totals (v1's for such a year) and no handicap reading
function bareLite(film) {
  return safeLite({
    year: film.year,
    username: film.username,
    today: film.today,
    complete: film.complete,
    lite: true,
    truncated: false,
    rounds: [],
    monthRounds: Array(12).fill(0),
    totals: { ...film.totals },
    hbhShare: 0,
    handicap: {
      kind: null, chart: false, series: [], start: null, end: null, delta: null, sinceMonth: null,
      low: null, lowOn: null, showLow: false, firstRounds: null, builtFrom: null,
    },
    datesReliable: false,
    audience: 'app',
    toggles: null,
  })
}

// What the year's rounds say about the lists get_year_wrap caps, from the
// rounds alone (all of them: not a truncated year)
function publicCounts(rounds) {
  const pub = rounds.filter((r) => !r.private)
  const clubs = new Set(pub.map((r) => r.clubKey).filter(Boolean))
  const courses = new Set(pub.map((r) => r.courseKey).filter(Boolean))
  return { clubs: clubs.size, courses: courses.size, privateRounds: rounds.length - pub.length }
}

// shareSafeFilm(film) -> FilmData: the film forAudience(film, 'share')
// starts from. Pure. A film already made safe comes back as it is.
export function shareSafeFilm(film) {
  if (!film || film.shareSafe === true) return film
  if (film.lite) return safeLite(film)
  // More than 150 rounds: which rounds get_year_wrap returns moves with a
  // private round's day, so the share is the lite film of v1's numbers
  // (derive.js liteTwin), with its own v1 reading of the handicap
  if (film.truncated) return film.liteTwin ? safeLite(film.liteTwin) : bareLite(film)
  // (a private round's photo never leaves: it can show the course and the
  // day. audience.js drops it too; this is a second lock)
  const rounds = film.rounds.map((r) => ({ ...r, dog: null, better: null, badges: [], photo: r.private ? null : (r.photo ?? null) }))
  const n = publicCounts(film.rounds)
  // The club and course lists are get_year_wrap's 40 most played, ranked
  // counting private rounds: only when every club (course) there can be
  // is surely in them do they hold every one with a public round, whatever
  // a private round's course (a private round can add one club at most)
  const clubsWhole = n.clubs + n.privateRounds <= WRAP_CAPS.clubs
  const coursesWhole = n.courses + n.privateRounds <= WRAP_CAPS.courses
  const clubs = clubsWhole ? film.clubs.filter((c) => !c.privateOnly && c.publicRounds > 0) : []
  return {
    ...film,
    rounds,
    best: safeBest(film.rounds),
    clubs,
    // clubs with public rounds (a private round can't add one or take one
    // away); the courses part, the map and the end card count these
    clubsTotal: n.clubs,
    states: clubs.length ? deriveStates(clubs, { publicOnly: true }) : { ...NO_STATES },
    courses: coursesWhole ? film.courses : {},
    liteTwin: undefined,
    shareSafe: true,
  }
}

// ---- The pictures (StoryFallback drawRecapImage) -----------------------------

const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0)

// The best round a picture may show: the shared best round
// (pickShareHero) when it is an 18 that stands (its own score and par say
// it could count somewhere), as v1's best round always was an 18; its
// to-par only when it isn't private (from its own par, as the shared
// film's). Never without the year's rounds (no film data: buildFilmData
// threw, or the lite film; nor a year of more than 150 rounds): v1's
// best_round is the lowest counting 18, and whether a round counts moves
// with a private round's course and day. Its label is the end card's: MY
// ROUND in a year of one round, as the shared film's "My round" (review
// of the rule, round 3), else BEST ROUND
export function pictureBest(film) {
  const rounds = yearRounds(film)
  const b = rounds ? safeBest(rounds) : null
  if (!b || !b.standing) return null
  const h = b.hero
  const vsPar = h.private !== true && Number.isInteger(h.par) && Number.isInteger(h.score) ? h.score - h.par : null
  return Object.freeze({ score: h.score, vsPar, label: b.eyebrow === EYEBROW_MINE ? CELL.MY_ROUND : CELL.BEST_ROUND })
}

// How many courses a picture may say: the clubs with public rounds, from
// the year's own rounds (not the lite film, not a truncated year)
export function pictureCourses(film) {
  const rounds = yearRounds(film)
  return rounds ? publicCounts(rounds).clubs : null
}

// The birdies and eagles a picture may count: the film's own counts
// (deriveHoles, from get_year_wrap's cards, a nine-hole course's read
// twice), the same whatever a private round's course; eagles with the
// holes in one, as v1 counted them (`aces`: how many of those eagles were
// holes in one, so a picture never calls one an eagle). None without the
// year's rounds (v1's counts leave out every card of 9 pars)
export function pictureHoles(film) {
  const c = yearRounds(film) ? film.holes?.counts : null
  return { birdies: count(c?.birdies), eagles: count(c?.eagles) + count(c?.aces), aces: count(c?.aces) }
}

// shareSafeRecap(recap, { film, handicap }) -> the only numbers a picture
// that stands in for the film's, or the simpler version's own picture, may
// draw: the year, rounds, holes, strokes, reactions, and, when the year's
// rounds are known, the courses with public rounds, the best round's score
// (pictureBest: its to-par only when it isn't private) and the birdies and
// eagles (pictureHoles); the handicap (the exception; `handicap`: a ready
// tile from the film's reading, false when "Your handicap" is off,
// undefined for v1's own reading). Never a Dogleg Score, badges, weeks in a
// row, a date, a course's name or another golfer.
export function shareSafeRecap(recap, { film = null, handicap } = {}) {
  const r = recap || {}
  const h = r.handicap || {}
  const holes = pictureHoles(film)
  return Object.freeze({
    shareSafe: true,
    year: r.year,
    rounds: count(r.rounds),
    holes: count(r.holes),
    strokes: count(r.strokes),
    courses: pictureCourses(film),
    best: pictureBest(film),
    handicap: Object.freeze({
      start: Number.isFinite(h.start) ? h.start : null,
      end: Number.isFinite(h.end) ? h.end : null,
      change: Number.isFinite(h.change) ? h.change : null,
    }),
    handicapTile: handicap === undefined ? undefined : handicap,
    birdies: holes.birdies,
    eagles: holes.eagles,
    aces: holes.aces,
    reactions: count(r.reactions_received),
  })
}

export default shareSafeFilm
