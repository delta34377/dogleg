// forAudience(film, 'app' | 'share', toggles) -> FilmData
// listShareToggles(film) -> { courseNames, map, handicap }
//
// THE PRIVACY BOUNDARY. The share film is what the video, the poster and
// "Preview what friends see" draw, so everything that must never be posted is
// removed here, before planning: drawing never sees what it must not draw.
// It starts from shareSafeFilm(film) (shareSafe.js: the founder's share-safe
// rule, 2026-12-04: nothing a private round's day within its month, or its
// course, could change, the handicap excepted), so no Dogleg Score, badge,
// weeks in a row, course count with private rounds' courses, private-only
// club, or round past get_year_wrap's caps reaches it.
//
// 'app' returns the film unchanged (the golfer's own view; toggles ignored).
// 'share', on top of shareSafeFilm:
// - private rounds keep only their numbers: no date, course or club name or
//   key, and no hole-by-hole card (scores, pars, yards, out/in); they
//   still count in the totals, and their month stays for B2's month
//   towers (one block per round, its total); their B4 cells keep only the
//   hole number (as every cell does with course names off; the holes were
//   found from the app film), and that number is the hole of the round
//   (its slot: 1 to 18), never a nine-hole course's own number;
// - the rounds go in their own order (shareOrder): month by month, a
//   month's public rounds in date order, then its private rounds by id, so
//   nothing drawn in round order (B2's blocks, ROUND n, the pars
//   rows, the B4 cells) tells where a private round's day
//   falls among the public rounds' days; the B4 cells and pars rows are
//   worked out again in that order;
// - the best round (shareSafe.js safeBest, picked again by derive.js
//   pickShareHero: never a round's records flag, a tie always to
//   the latest public round, never to a private round by its day): a
//   private hero keeps only its score and the tag that score gives
//   ("Broke 90"); no to-par, card, course or date;
//   every shared hero's tag is only what its score says (never a badge's
//   "First time under 80", "Personal best" or "Course best") and it has no
//   Dogleg Score chip;
// - the hole of the year is picked again from the cells as shared (a
//   private cell has no stroke index or length to win with);
// - clubs: only clubs with public rounds (shareSafe.js drops private-only
//   clubs, and counts clubsTotal and the states line from the clubs with
//   public rounds, so a private round at another course changes neither;
//   a film whose clubs all are private-only has no courses part at all);
//   counts are public rounds; a map close-up names its public pins' own
//   state (deriveMap); the tiles' order and each tile's skyline (course,
//   tees, hole lengths or pars) come from public rounds only
//   (get_year_wrap ranks clubs and courses, and picks a course's hole
//   lengths and pars, from every round, private ones included);
// - the map is recomputed: pins of clubs with public rounds, in the
//   public order, stops from public rounds (whether it replays at all is
//   judged from public rounds' days too), all pins equal; labels, replay
//   captions and the end line only with course names; null when the Map
//   switch is off or < 2 pins;
// - hbhShare (the share of rounds with hole scores) counts the rounds as
//   shared (a private round is a total there); no beat draws it any more
//   (the cover's "My season, hole by hole" is gone), but the film's model
//   stays true to what is shared;
// - the handicap beat goes when the "Your handicap" switch is off (every
//   kind is shown when it is on, neutrally); with a 1 January index, its
//   chart has that start, then one point per month, the index after the
//   month's last rated day, and never a day (a dot placed by date gives
//   back the day of every rated round, private ones included, and so the
//   golfer's weekdays; and a month's points, one per rated day, told where
//   a private round's day fell among the public ones), and no season low
//   (the lowest month end is not the low); without one, it is a first
//   handicap, with no chart, start or change (shareHandicap);
// - with course names off, every course and club name and short name is null;
// - photos (the photos part, "My year in photos"): a private round's photo
//   never leaves (it can show the course and the day: shareSafe.js drops
//   it first, shareRound again), so the shared part is made from photos of
//   rounds that aren't private only; with the Photos switch off no round
//   has a photo and the part is simply absent. No course name is ever drawn
//   on it, so "Course names" changes nothing there.
// v1's fan, partner and most-played names were never copied into the film.

import { DEFAULT_TOGGLES } from './contracts'
import {
  compareHoles, datesReliableFor, deriveHoles, deriveMap, lastPublicDays, skylineFor,
} from './derive'
import { shareSafeFilm } from './shareSafe'
import { photoPool } from './photos'

const cleanToggles = (t) => ({
  courseNames: t?.courseNames !== false,
  map: t?.map !== false,
  handicap: t?.handicap !== false,
  photos: t?.photos !== false,
})

function shareRound(r, names) {
  if (r.private) {
    return {
      ...r,
      on: null,
      courseKey: null,
      clubKey: `private:${r.id}`,
      courseName: null,
      clubName: null,
      displayName: null,
      clubShort: null,
      // The card stays on the phone: drawnStrokes() falls back to the total
      scores: null,
      pars: null,
      yards: null,
      f9: null,
      b9: null,
      // A photo can show the course and the day
      photo: null,
    }
  }
  if (!names) {
    return { ...r, courseName: null, clubName: null, displayName: null, clubShort: null }
  }
  return { ...r }
}

const cmpAsc = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// The share film's round order: month by month, the month's public rounds
// in date order (as the app film), then its private rounds in a fixed order
// (by id), never by their days. A private round's month is shown anyway;
// its day is not, and in date order its place among public rounds with
// dates (the map's replay captions, the best round's date) narrowed it down
// (final pass round 2)
export function shareOrder(rounds) {
  return rounds
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.month - b.r.month)
      || ((a.r.private ? 1 : 0) - (b.r.private ? 1 : 0))
      || (a.r.private ? cmpAsc(String(a.r.id), String(b.r.id)) : 0)
      || a.i - b.i)
    .map(({ r }) => r)
}

// The best round as shareSafeFilm left it (safeBest: picked again, a tie
// to the latest public round, no chip, the score's own tag), with its
// round as the share film has it
function shareBest(best, roundsById, names) {
  if (!best) return null
  const hero = best.hero.private
    ? { ...shareRound(best.hero, names), id: best.hero.id }
    : roundsById.get(best.hero.id) || { ...shareRound(best.hero, names), photo: null }
  return { ...best, hero }
}

function shareHoles(holes, names) {
  const strip = (h) => {
    // A private cell: its number is the hole of the round it was (its
    // slot), never the course's own hole number. On a nine-hole course
    // played twice the 14th hole played is "hole 5", so the number told a
    // nine-hole course from an 18 with the same pars (review of the share-
    // safe rule, round 0)
    if (h.private) return { ...h, hole: h.slot, month: null, clubShort: null, si: null, yards: null }
    // Names off: every cell shows its hole number only (SPEC 2.5)
    return names ? { ...h } : { ...h, clubShort: null, month: null }
  }
  const underPar = holes.underPar.map(strip)
  // The hole of the year, picked again from the cells as shared: a private
  // cell's stroke index and length are not shared, so they can't pick it
  // either (final pass round 2)
  let heroIndex = null
  underPar.forEach((h, i) => {
    if (heroIndex === null || compareHoles(h, underPar[heroIndex]) < 0) heroIndex = i
  })
  return {
    ...holes,
    underPar,
    heroIndex,
    parsRows: holes.parsRows.map((p) => ({ ...p, label: p.private || !names ? null : p.label })),
  }
}

// The handicap in the shared film.
// - With a 1 January index (derive.js marks that point `start: true`; a
//   point get_year_wrap dates 1 January is a day someone played, private
//   rounds included, and goes into January like any other day): the app
//   film's kind, start and change (v1's start and end, which no round's day
//   moves), and a chart of the start, then ONE point per month, the index
//   after the month's last rated day (or the film's day), which counts every
//   round of that month whatever their order. Points are { on: null, month:
//   'YYYY-MM', index, start }, never a day: get_year_wrap gives one point per
//   rated day, so a month's points (how many, which one dropped, the low)
//   told where a private round's day fell among the public rounds' days
//   (final pass round 3); it always keeps each month's last rated day. No
//   "Low": the lowest month-end point is not the season low, and a friend
//   would read it as one (final pass round 5); the chart simply leaves it
//   out, as it leaves out the points between month ends.
// - Without one (fewer than 3 rated rounds before the year): a first
//   handicap, the year's end index and "Built from k rounds" when every
//   round behind it is this year's; no chart, start or change. The app
//   film's start there is the first rated day's index, which counts only
//   the rounds before it, so it moved with a private round's day (round 3);
//   the first month's end gave the shared film another start and change
//   than the golfer's own film, even the other direction (round 4). A first
//   index that came this year is the golfer's first Dogleg handicap (the
//   film says "my Dogleg handicap": the number is the year's end index,
//   not the first one; round 5).
// A lite film (no series) keeps v1's reading.
export function shareHandicap(h, year, on) {
  const series = h.series || []
  const hasStart = series.length > 0 && series[0].start === true
  const pts = hasStart ? [{ on: null, month: `${year}-01`, index: series[0].index, start: true }] : []
  const lastOfMonth = new Map()
  series.forEach((p, i) => {
    if (hasStart && i === 0) return
    const month = typeof p.on === 'string' ? p.on.slice(0, 7) : null
    lastOfMonth.set(month, { on: null, month, index: p.index, start: false })
  })
  pts.push(...lastOfMonth.values())
  let out = { ...h, series: pts, lowOn: null }
  if (series.length && h.kind) {
    if (hasStart) {
      // No "Low" in the shared film: the lowest month-end point is not the
      // season low (the index can dip and come back within a month), so a
      // friend would read a false low (final pass round 5)
      out = {
        ...out,
        low: null,
        chart: (h.kind === 'down' || h.kind === 'up') && pts.length >= 2,
        showLow: false,
      }
    } else {
      const built = h.builtFrom !== undefined ? h.builtFrom : h.firstRounds
      out = {
        ...out,
        kind: 'first',
        series: [],
        start: null,
        delta: null,
        sinceMonth: null,
        low: null,
        chart: false,
        showLow: false,
        firstRounds: Number.isInteger(built) ? built : null,
      }
    }
  }
  return on ? out : { ...out, kind: null, chart: false, showLow: false }
}

// A club's skyline in the share film, from its public rounds only: the
// course with the most public rounds there (then the newest public round,
// then the key), drawn with the hole lengths of the newest public round on
// it that has them (a full card before a nine read as a nine-hole course,
// as get_year_wrap), else the pars of such a round, else none. Never
// get_year_wrap's own pick, which counts private rounds and takes the hole
// lengths of the newest round there, private or not, from whatever tees
// (final pass round 2); and never the course row's pars, which are the
// newest full card there, private or not (a club whose public rounds have
// no card got a skyline only when a private card was played there; final
// pass round 5)
function shareSkyline(list, courses) {
  const byCourse = new Map()
  for (const r of list || []) {
    if (!r.courseKey) continue
    const g = byCourse.get(r.courseKey) || { key: r.courseKey, n: 0, last: '', rounds: [] }
    g.n += 1
    if (r.on && r.on > g.last) g.last = r.on
    g.rounds.push(r)
    byCourse.set(r.courseKey, g)
  }
  let pick = null
  for (const g of byCourse.values()) {
    if (!pick || g.n > pick.n || (g.n === pick.n && (g.last > pick.last || (g.last === pick.last && g.key < pick.key)))) pick = g
  }
  if (!pick) return null
  const course = courses.get(pick.key) || {}
  // A nine-hole course from its row, else from its public rounds
  // (get_year_wrap marks every round at a nine-hole course): with the
  // course list cut (shareSafe.js coursesWhole) there is no row, and a
  // nine's 18 slots of lengths (its nine read twice) drew "18 holes" and
  // twice its yards (review of the share-safe rule, round 1)
  const nine = course.num_holes != null ? course.num_holes === 9 : pick.rounds.every((r) => r.nineCourse === true)
  const h = nine ? 9 : 18
  const full = (a, min) => Array.isArray(a) && a.length >= h && a.slice(0, h).every((v) => Number.isInteger(v) && v >= min)
  const newest = pick.rounds.slice().sort((a, b) => ((a.nineCourse ? 1 : 0) - (b.nineCourse ? 1 : 0))
    || cmpAsc(b.on || '', a.on || ''))
  const withYards = newest.find((r) => full(r.yards, 1))
  const withPars = newest.find((r) => full(r.pars, 3))
  return skylineFor({
    course_key: pick.key,
    num_holes: nine ? 9 : (course.num_holes ?? 18),
    tee_yards: withYards ? withYards.yards : null,
    pars: withPars ? withPars.pars : null,
  })
}

// clubs: shareSafeFilm's (only clubs with public rounds); rounds: the app
// film's (private flags kept); courses: its course rows
function shareClubs(clubs, names, rounds, courses) {
  const publicAt = new Map()
  for (const r of rounds) {
    if (r.private || !r.clubKey) continue
    if (!publicAt.has(r.clubKey)) publicAt.set(r.clubKey, [])
    publicAt.get(r.clubKey).push(r)
  }
  const lastPublic = lastPublicDays(rounds)
  return clubs
    .filter((c) => !c.privateOnly && c.publicRounds > 0)
    .map((c) => ({
      ...c,
      name: names ? c.name : null,
      short: names ? c.short : null,
      rounds: c.publicRounds,
      firstOn: null,
      lastOn: null,
      skyline: shareSkyline(publicAt.get(c.clubKey), courses),
      order: null,
      lastPublic: lastPublic.get(c.clubKey) || '',
    }))
    // Public rounds, then the newest public round's day, then the key: never
    // get_year_wrap's own order, which counts private rounds (the tiles'
    // order gave away which club a private round was played at; final pass
    // round 2)
    .sort((a, b) => (b.rounds - a.rounds) || cmpAsc(b.lastPublic, a.lastPublic) || cmpAsc(a.clubKey, b.clubKey))
    .map(({ lastPublic: _, ...c }, i) => ({ ...c, order: i }))
}

// Whether the shared map replays at all, from public rounds only: a round's
// sameDay counts every round that day, private ones too, so it is counted
// again here from the public rounds' own days (final pass round 1: the
// replay depended on how private rounds were bunched on one day)
export function shareDatesReliable(rounds) {
  const pub = rounds.filter((r) => !r.private)
  const perDay = new Map()
  for (const r of pub) if (r.on) perDay.set(r.on, (perDay.get(r.on) || 0) + 1)
  return datesReliableFor(pub.map((r) => ({ ...r, sameDay: (r.on && perDay.get(r.on)) || 1 })))
}

export function forAudience(appFilm, audience, toggles = DEFAULT_TOGGLES) {
  if (!appFilm || audience !== 'share') return appFilm
  // The share-safe rule first: from here on, nothing a private round's day
  // or course could change
  const film = shareSafeFilm(appFilm)
  const t = cleanToggles(toggles)
  const names = t.courseNames

  // (the app film's rounds, in the share film's order, private flags kept)
  const ordered = film.lite ? film.rounds : shareOrder(film.rounds)
  // (the Photos switch off: no round has a photo, so there is no photos part)
  const rounds = ordered.map((r) => shareRound(r, names)).map((r) => (t.photos ? r : { ...r, photo: null }))
  const byId = new Map(rounds.map((r) => [r.id, r]))
  const courses = film.courses ? new Map(Object.entries(film.courses)) : new Map()

  const datesReliable = film.lite ? film.datesReliable : shareDatesReliable(film.rounds)
  const map = film.lite || !t.map
    ? null
    : deriveMap(film.rounds, film.clubs, { datesReliable, audience: 'share', names })

  const handicap = shareHandicap(film.handicap || {}, film.year, t.handicap)

  const hbh = (r) => Array.isArray(r.scores) && r.scores.some((v) => Number.isInteger(v))
  const out = {
    ...film,
    rounds,
    hbhShare: film.lite || !rounds.length ? film.hbhShare : rounds.filter(hbh).length / rounds.length,
    best: shareBest(film.best, byId, names),
    // B4's cells and pars rows in the share film's round order
    holes: shareHoles(film.lite ? film.holes : deriveHoles(ordered, courses), names),
    clubs: shareClubs(film.clubs, names, film.rounds, courses),
    states: film.states,
    handicap,
    map,
    datesReliable,
    audience: 'share',
    toggles: t,
  }
  // The raw course list (names, keys) never leaves the app film
  delete out.courses
  return out
}

// Which switches the end screen lists. A switch's listing never depends on
// its own current value (switching one off never hides it): each is read
// off the share film with every switch on. "Course names" only when that
// film has a name to take off (a film of private rounds has none, so the
// switch would do nothing; verify round 2). "Photos" only when that film
// has the photos part's PHOTOS.min photos (of rounds that aren't private):
// a photo that then fails to load can still leave the video without it.
export function listShareToggles(film) {
  if (!film) return { courseNames: false, map: false, handicap: false, photos: false }
  const share = forAudience(film, 'share', { ...DEFAULT_TOGGLES })
  const hasName = (share.rounds || []).some((r) => r.courseName || r.clubName)
    || (share.clubs || []).some((c) => c.name)
    || !!(share.best?.hero && (share.best.hero.courseName || share.best.hero.clubName))
    || (share.holes?.underPar || []).some((h) => h.clubShort)
    || !!share.map?.pins?.some((p) => p.short)
  return {
    courseNames: hasName,
    map: share.map != null,
    handicap: film.handicap?.kind != null,
    photos: !share.lite && photoPool(share) !== null,
  }
}

export default forAudience
