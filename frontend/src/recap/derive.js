// buildFilmData({ recap, wrap, username, today }) -> FilmData
//
// Every fact the year film can show, derived once from the golfer's own
// year: v1 `recap` (services/recapService normalizeRecap) plus the v2 `wrap`
// (recap/normalizeWrap; null = the lite film from v1 keys only). The
// FilmData shape is documented in recap/contracts.js.
//
// Pure: no clock (`today` comes in), no DOM, never throws on odd data. It
// never copies v1's biggest_fan, top_partner, most_played_course,
// reactions, comments, achievement labels or partners: the film is about the
// golfer's own golf and never names anyone else.
//
// The privacy boundary for anything shared is recap/audience.js: this module
// keeps every private flag so the app film can show the golfer everything,
// and the share film can drop what must not be posted.

import { getDisplayName } from '../utils/courseNameUtils'
import { isValidInviteUsername } from '../utils/invite'
import { monthOf, shortName } from './format'
import { isAbroad, normalizeState, stateName } from './states'
import {
  EYEBROW_BEST, EYEBROW_MINE, EYEBROW_NINE, TAG_COURSE_BEST, TAG_PERSONAL_BEST,
  dogChip, tagBroke, tagFirstUnder, toParText,
} from './copy'
import { MAX_STOPS, SAME_SPOT, haversineMiles, pickStops, tourGeometry } from './mapTour'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const isInt = (v) => Number.isInteger(v)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const asDate = (v) => {
  if (typeof v !== 'string') return null
  const s = v.slice(0, 10)
  return DATE_RE.test(s) ? s : null
}
const asText = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// ---- Names --------------------------------------------------------------------

// The B3 / best-ball course line: getDisplayName, or null when there is no name
export function displayNameOf(course, club) {
  const c = asText(course)
  const k = asText(club)
  if (!c && !k) return null
  try {
    const name = getDisplayName({ course_name: c, club_name: k })
    return name && name !== 'Unknown Course' ? name : null
  } catch {
    return k || c
  }
}

// ---- Rounds -------------------------------------------------------------------

function toFilmRound(r) {
  return {
    id: r.id,
    on: r.on,
    month: monthOf(r.on) || 1,
    courseKey: r.course_key || null,
    clubKey: r.club_key,
    courseName: r.course,
    clubName: r.club,
    displayName: displayNameOf(r.course, r.club),
    clubShort: shortName(r.club ?? r.course),
    holes: r.holes,
    score: r.score,
    f9: r.f9,
    b9: r.b9,
    par: r.par,
    scores: r.scores,
    pars: r.pars,
    yards: r.yards,
    nineCourse: r.nine_course === true,
    private: r.private === true,
    counts: r.counts === true,
    rated: r.rated === true,
    dog: num(r.dog),
    better: num(r.better),
    badges: Array.isArray(r.badges) ? r.badges : [],
    sameDay: isInt(r.same_day) && r.same_day >= 1 ? r.same_day : 1,
  }
}

const scoredCount = (r) => (Array.isArray(r.scores) ? r.scores.filter((s) => s !== null).length : 0)

// Holes a round counts for in the totals
const roundHoles = (r) => (isInt(r.holes) ? r.holes : scoredCount(r))

// The strokes a round is drawn with in B2: the sum of
// its scored holes when it is hole by hole, else its total
export function drawnStrokes(r) {
  if (Array.isArray(r.scores) && scoredCount(r) > 0) {
    return r.scores.reduce((a, s) => a + (s || 0), 0)
  }
  return r.score
}

// ---- B3: the hero round ----------------------------------------------------------

// Lowest by key; ties go to the latest round (later in date order)
function lowestBy(list, key) {
  let best = null
  for (const r of list) {
    if (best === null || key(r) <= key(best)) best = r
  }
  return best
}

export function pickHero(rounds, v1BestId = null) {
  if (!rounds.length) return null
  const single = rounds.length === 1
  const pick = (hero, eyebrow) => ({ hero, eyebrow: single ? EYEBROW_MINE : eyebrow })
  if (v1BestId) {
    const r = rounds.find((x) => x.id === v1BestId)
    if (r) return pick(r, EYEBROW_BEST)
  }
  const eighteens = rounds.filter((r) => r.holes === 18)
  if (eighteens.length) return pick(lowestBy(eighteens, (r) => r.score), EYEBROW_BEST)
  const nines = rounds.filter((r) => r.holes === 9)
  if (nines.length) {
    const allPar = nines.every((r) => isInt(r.par))
    return pick(lowestBy(nines, (r) => (allPar ? r.score - r.par : r.score)), EYEBROW_NINE)
  }
  return pick(lowestBy(rounds, (r) => r.score), EYEBROW_MINE)
}

// The hero's own card: hole scores on every hole it played
export function hasFullCard(r) {
  const n = scoredCount(r)
  if (n === 0) return false
  if (isInt(r.holes)) return n === r.holes
  return n === 18 || n === 9
}

// To par only from a real par, and only at +9 (18 holes) / +5 (9 holes) or better
export function toParFor(r) {
  if (!isInt(r.par) || !isInt(r.score)) return null
  const limit = r.holes === 18 ? 9 : r.holes === 9 ? 5 : null
  if (limit === null) return null
  const diff = r.score - r.par
  return diff <= limit ? toParText(diff) : null
}

const BREAKS = [70, 80, 90, 100]

// "Broke 90": read off the score alone (an 18 within 5 under 70, 80, 90 or 100)
export function scoreTag(hero) {
  if (!hero || hero.holes !== 18 || !isInt(hero.score)) return null
  const n = BREAKS.find((b) => b > hero.score)
  return n && n - hero.score <= 5 ? tagBroke(n) : null
}

export function tagFor(hero, earlier) {
  if (!hero || hero.holes !== 18) return null
  const badges = new Set(hero.badges || [])
  if (earlier >= 5) {
    const firstUnder = BREAKS.find((n) => badges.has(`broke_${n}`))
    if (firstUnder) return tagFirstUnder(firstUnder)
    if (badges.has('personal_best')) return TAG_PERSONAL_BEST
  }
  const broke = scoreTag(hero)
  if (broke) return broke
  if (badges.has('course_pr')) return TAG_COURSE_BEST
  return null
}

function bestOf(hero, eyebrow, rounds, roundsBefore) {
  const toPar = toParFor(hero)
  return {
    hero,
    eyebrow,
    hasCard: hasFullCard(hero),
    toPar,
    notation: hero.pars ? (toPar !== null ? 'full' : 'circles') : 'none',
    tag: tagFor(hero, roundsBefore + rounds.indexOf(hero)),
    dogChip: dogChip(hero.dog),
    outIn: isInt(hero.f9) && isInt(hero.b9),
  }
}

const cmpId = (x, y) => {
  const a = String(x.id)
  const b = String(y.id)
  return a < b ? -1 : a > b ? 1 : 0
}

// Whether an 18 could count for records on some course, from what stays
// the same whatever its course, and whatever any other round (the share-
// safe rule holds a private round's score and par fixed; a public round's
// are its own): the engine's own bounds (stats_layer.sql
// dogleg_round_differential: an 18 of 45 to 160 strokes;
// dogleg_sane_differential: a differential of -10 or more), the
// differential read against its own par at the neutral slope 113, as the
// engine rates an unrated course (par 54 to 80; a nine-hole course's par
// of 27 to 40 doubled; else 72). So a nine typed in as an 18 (a 40, or a
// 50 against par 72) never becomes the shared best round while an 18
// stands, where the golfer's own film never shows it (review of the rule,
// round 1)
export function mayCount(r) {
  if (!isInt(r.score) || r.score < 45 || r.score > 160) return false
  const par = isInt(r.par) && r.par >= 54 && r.par <= 80 ? r.par : isInt(r.par) && r.par >= 27 && r.par <= 40 ? 2 * r.par : 72
  return r.score - par >= -10
}

// The best round every shared output may show (shareSafe.js, the share-
// safe rule): pickHero's rule (the lowest 18, else the best nine against
// par, else the lowest round), except that no round's records flag is
// read and a tie always goes to a public round. Whether an 18 "counts"
// needs a plausible differential (stats_layer.sql), and that moves with a
// private round: a private round's own differential with its course's
// rating and slope (the same private 148 counted at one course and not at
// another, and friends saw either the private 148 or the public 152;
// review of the rule, round 0), and a public hole-by-hole round's with
// the golfer's index on its day, which counts private rounds (each hole
// is capped by it, and a differential over 150 is none: a public 126 at a
// par-54 course of slope 55 counted with a private 150 played on May 3,
// and not with it on May 28 or at another course, and friends saw either
// the public 126 with its course and card or the private 150; review of
// the rule, round 2). So an 18 stands here when it could count on some
// course, read off its own score and par alone (mayCount), public or
// private. Of the rounds tied on the key, the latest public one; else the
// tied private round with the lowest score, then the lowest id, never by
// date: a private hero is shared with its score alone, and two private
// nines tied on to-par can have different scores (a 41 on a par-35 nine,
// a 42 on a par-36 one), so the later of them gave the private round's day
// away (review of the rule, round 1). With no 18 standing, the lowest of
// all the 18s (the same tie rule). -> { hero, eyebrow, standing } | null
// (standing: picked from the 18s that stand; a picture's BEST ROUND is
// only such a round, as v1's was only an 18 that counts)
export function pickShareHero(rounds) {
  if (!Array.isArray(rounds) || !rounds.length) return null
  const lowest = (list, key, eyebrow) => {
    const low = Math.min(...list.map(key))
    const tied = list.filter((r) => key(r) === low)
    const pub = tied.filter((r) => !r.private)
    const priv = tied.slice().sort((x, y) => (x.score - y.score) || cmpId(x, y))
    return { hero: pub.length ? pub[pub.length - 1] : priv[0], eyebrow: rounds.length === 1 ? EYEBROW_MINE : eyebrow, standing: false }
  }
  const eighteens = rounds.filter((r) => r.holes === 18)
  const standing = eighteens.filter(mayCount)
  if (standing.length) return { ...lowest(standing, (r) => r.score, EYEBROW_BEST), standing: true }
  if (eighteens.length) return lowest(eighteens, (r) => r.score, EYEBROW_BEST)
  const nines = rounds.filter((r) => r.holes === 9)
  if (nines.length) {
    const allPar = nines.every((r) => isInt(r.par))
    return lowest(nines, (r) => (allPar ? r.score - r.par : r.score), EYEBROW_NINE)
  }
  return lowest(rounds, (r) => r.score, EYEBROW_MINE)
}

function bestFromV2(rounds, recap, tenure) {
  const picked = pickHero(rounds, recap?.best_round?.id ?? null)
  if (!picked) return null
  return bestOf(picked.hero, picked.eyebrow, rounds, tenure?.rounds_before_year || 0)
}

// A v1 best round (lite film) as a FilmRound
function v1Hero(raw, { holesKey }) {
  const on = asDate(raw.played_at)
  const course = asText(raw.course_name)
  const club = asText(raw.club_name)
  const score = Number(raw.total_score)
  const holes = Number(raw[holesKey])
  return {
    id: asText(String(raw.id ?? '')) || 'v1-best',
    on,
    month: monthOf(on) || 1,
    courseKey: asText(raw.course_id),
    clubKey: null,
    courseName: course,
    clubName: club,
    displayName: displayNameOf(course, club),
    clubShort: shortName(club ?? course),
    holes: isInt(holes) ? holes : null,
    score: isInt(score) ? score : Math.round(score),
    f9: null,
    b9: null,
    par: null,
    scores: null,
    pars: null,
    yards: null,
    nineCourse: false,
    private: raw.is_private === true,
    counts: true,
    rated: false,
    dog: null,
    better: null,
    badges: [],
    sameDay: 1,
  }
}

function bestFromV1(recap) {
  let hero = null
  let eyebrow = EYEBROW_MINE
  if (recap.best_round && Number.isFinite(Number(recap.best_round.total_score))) {
    hero = v1Hero(recap.best_round, { holesKey: 'holes' })
    if (hero.holes === null) hero.holes = 18
    eyebrow = recap.rounds === 1 ? EYEBROW_MINE : EYEBROW_BEST
  } else if (recap.best_dogleg_round && Number.isFinite(Number(recap.best_dogleg_round.total_score))) {
    // (the app film only: best_dogleg_round is picked by Dogleg Score, which
    // a private round's day or course moves, so it is never shared;
    // shareSafe.js)
    hero = v1Hero(recap.best_dogleg_round, { holesKey: 'holes_played' })
  }
  if (!hero) return null
  return { hero, eyebrow, hasCard: false, toPar: null, notation: 'none', tag: null, dogChip: null, outIn: false }
}

// ---- Best-ball card (A8) -------------------------------------------------------

const fullSlots = (a) => Array.isArray(a) && a.length === 18 && a.every((v) => isInt(v))

export function qualifiesForBestBall(r) {
  return r.holes === 18 && !r.nineCourse && fullSlots(r.scores) && fullSlots(r.pars) && !!r.courseKey
}

// rounds: the year's rounds (with private flags). publicOnly: the share film.
export function deriveBestBall(rounds, courses, { publicOnly = false, names = true } = {}) {
  const groups = new Map()
  for (const r of rounds) {
    if (!qualifiesForBestBall(r) || (publicOnly && r.private)) continue
    if (!groups.has(r.courseKey)) groups.set(r.courseKey, [])
    groups.get(r.courseKey).push(r)
  }
  let pick = null
  for (const [key, list] of groups) {
    const latest = list.reduce((m, r) => (r.on && r.on > m ? r.on : m), '')
    if (!pick
      || list.length > pick.list.length
      || (list.length === pick.list.length && latest > pick.latest)
      || (list.length === pick.list.length && latest === pick.latest && key < pick.key)) {
      pick = { key, list, latest }
    }
  }
  if (!pick || pick.list.length < 2) return null
  const used = pick.list
  const scores = Array.from({ length: 18 }, (_, i) => Math.min(...used.map((r) => r.scores[i])))
  const total = scores.reduce((a, b) => a + b, 0)
  // Only when it beats every 18 he played there (totals-only ones included;
  // in the share film only the public ones, so whether the card is shared
  // never depends on a private round's course or score; final pass round 2)
  const there = rounds.filter((r) => r.courseKey === pick.key && r.holes === 18 && !(publicOnly && r.private))
  if (!(total < Math.min(...there.map((r) => r.score)))) return null
  const latestRound = used[used.length - 1]
  const course = courses ? courses.get(pick.key) : null
  // The pars: the course's card in the app film; in the share film the
  // latest public round's own (every round used has a full card).
  // get_year_wrap's course row is the newest full card there, private or
  // not, and tees can differ in their pars, so a private round's tees could
  // change the shared card (final pass round 5)
  const pars = !publicOnly && course && fullSlots(course.pars) ? course.pars.slice() : latestRound.pars.slice()
  const parTotal = pars.reduce((a, b) => a + b, 0)
  return {
    courseKey: pick.key,
    displayName: names ? latestRound.displayName : null,
    total,
    k: used.length,
    scores,
    pars,
    notation: total - parTotal <= 9 ? 'full' : 'circles',
    private: used.some((r) => r.private),
  }
}

// ---- B4: holes of note ---------------------------------------------------------

export function classify(score, par) {
  if (!isInt(score) || !isInt(par)) return null
  if (score === 1) return 'ace'
  if (score <= par - 2) return 'eagle'
  if (score === par - 1) return 'birdie'
  if (score === par) return 'par'
  return null
}

const nullsLast = (a, b, dir) => {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return dir * (a - b)
}

// The hole of the year: aces, most under par, hardest (lowest SI), longest,
// latest, then slot
export function compareHoles(a, b) {
  const ace = (a.kind === 'ace' ? 0 : 1) - (b.kind === 'ace' ? 0 : 1)
  if (ace) return ace
  const under = (b.par - b.score) - (a.par - a.score)
  if (under) return under
  const si = nullsLast(a.si, b.si, 1)
  if (si) return si
  const yards = nullsLast(a.yards, b.yards, -1)
  if (yards) return yards
  if (a.order !== b.order) return b.order - a.order
  return a.slot - b.slot
}

export function deriveHoles(rounds, courses) {
  const underPar = []
  const counts = { birdies: 0, eagles: 0, aces: 0, pars: 0 }
  const parRounds = []
  rounds.forEach((r, order) => {
    if (!Array.isArray(r.scores) || !Array.isArray(r.pars)) return
    const course = r.courseKey && courses ? courses.get(r.courseKey) : null
    const nineHoleCourse = r.nineCourse || (course && course.num_holes === 9)
    let parsHere = 0
    for (let i = 0; i < 18; i++) {
      const kind = classify(r.scores[i], r.pars[i])
      if (!kind) continue
      if (kind === 'par') { counts.pars += 1; parsHere += 1; continue }
      counts[kind === 'ace' ? 'aces' : kind === 'eagle' ? 'eagles' : 'birdies'] += 1
      const slot = i + 1
      const si = !nineHoleCourse && course && Array.isArray(course.si) ? course.si[i] : null
      const yards = Array.isArray(r.yards) ? r.yards[i] : null
      underPar.push({
        roundId: r.id,
        slot,
        hole: r.nineCourse ? ((slot - 1) % 9) + 1 : slot,
        score: r.scores[i],
        par: r.pars[i],
        kind,
        albatross: kind === 'eagle' && r.pars[i] - r.scores[i] >= 3,
        month: r.month,
        clubShort: r.clubShort,
        private: r.private,
        si: isInt(si) ? si : null,
        yards: isInt(yards) ? yards : null,
        order,
      })
    }
    if (parsHere > 0) {
      parRounds.push({ roundId: r.id, label: r.clubShort, pars: parsHere, private: r.private, roundNo: order + 1 })
    }
  })
  let heroIndex = null
  underPar.forEach((h, i) => {
    if (heroIndex === null || compareHoles(h, underPar[heroIndex]) < 0) heroIndex = i
  })
  const most = parRounds.length >= 2 ? Math.max(...parRounds.map((p) => p.pars)) : null
  return {
    underPar,
    counts,
    heroIndex,
    parsRows: parRounds.slice(-8),
    mostParsInRound: most !== null && most >= 2 ? most : null,
  }
}

// ---- B5: clubs, skylines, states --------------------------------------------------

export function skylineFor(course) {
  if (!course) return null
  const h = course.num_holes === 9 ? 9 : 18
  const yards = Array.isArray(course.tee_yards) ? course.tee_yards.slice(0, h) : null
  if (yards && yards.length === h && yards.every((v) => isInt(v) && v > 0)) {
    return { kind: 'yards', values: yards, holes: h, totalYards: yards.reduce((a, b) => a + b, 0), courseKey: course.course_key }
  }
  const pars = Array.isArray(course.pars) ? course.pars.slice(0, h) : null
  if (pars && pars.length === h && pars.every((v) => isInt(v) && v >= 3)) {
    return { kind: 'pars', values: pars, holes: h, totalYards: null, courseKey: course.course_key }
  }
  return null
}

function deriveClubs(wrap) {
  const firstCourse = new Map()
  for (const c of wrap.courses) {
    if (!firstCourse.has(c.club_key)) firstCourse.set(c.club_key, c)
  }
  const clubs = wrap.clubs.map((c, i) => {
    const state = normalizeState(c.state)
    return {
      clubKey: c.club_key,
      name: c.name,
      short: shortName(c.name),
      rounds: c.rounds,
      publicRounds: c.public_rounds,
      privateOnly: c.private_only === true,
      state,
      abroad: isAbroad(c.country, state),
      lat: c.lat,
      lng: c.lng,
      firstOn: c.first_on,
      lastOn: c.last_on,
      skyline: skylineFor(firstCourse.get(c.club_key)),
      order: i,
    }
  })
  return clubs.sort((a, b) => (b.rounds - a.rounds)
    || ((b.lastOn || '') > (a.lastOn || '') ? 1 : (b.lastOn || '') < (a.lastOn || '') ? -1 : 0)
    || a.order - b.order)
}

export function deriveStates(clubs, { publicOnly = false } = {}) {
  const list = publicOnly ? clubs.filter((c) => c.publicRounds > 0 && !c.privateOnly) : clubs
  const codes = []
  for (const c of list) {
    if (!c.abroad && c.state && !codes.includes(c.state)) codes.push(c.state)
  }
  const onlyCode = codes.length === 1 ? codes[0] : null
  return {
    count: codes.length,
    onlyCode,
    onlyName: onlyCode ? stateName(onlyCode) : null,
    abroad: list.filter((c) => c.abroad).length,
  }
}

// ---- B6: handicap -----------------------------------------------------------------

const tenths = (v) => Math.round(v * 10)

export function deriveHandicap({ recap, wrap, year, today, rounds, lite }) {
  const v1 = recap?.handicap || {}
  const end = num(v1.end)
  const v1Start = num(v1.start)
  const none = {
    kind: null, chart: false, series: [], start: null, end, delta: null, sinceMonth: null,
    low: null, lowOn: null, showLow: false, firstRounds: null, builtFrom: null,
  }
  if (end === null) return none

  if (lite) {
    const change = num(v1.change)
    const c = change === null ? null : tenths(change)
    let kind = 'steady'
    if (v1Start !== null && c !== null && c <= -1) kind = 'down'
    else if (v1Start !== null && c !== null && c >= 1) kind = 'up'
    else if (v1Start === null) kind = 'first'
    return {
      ...none,
      kind,
      start: v1Start,
      delta: c === null ? null : Math.abs(c) / 10,
      sinceMonth: 1,
    }
  }

  // (the 1 January point is v1's start index, marked as such: get_year_wrap
  // also gives a point dated 1 January when a rated round was played that
  // day, private ones included, and only this one is the year's start for
  // the share film; audience.js shareHandicap, final pass round 4)
  const series = []
  if (v1Start !== null) series.push({ on: `${year}-01-01`, index: v1Start, start: true })
  for (const p of wrap?.handicap_series || []) {
    if (p && typeof p.on === 'string' && p.on.startsWith(String(year)) && num(p.index) !== null) {
      series.push({ on: p.on, index: p.index })
    }
  }
  const last = series[series.length - 1]
  if (!last || last.index !== end) series.push({ on: today, index: end })

  const start = series[0].index
  const d = Math.round((start - end) * 10) / 10
  let kind = 'steady'
  if (series.length >= 2 && d >= 0.1) kind = 'down'
  else if (series.length >= 2 && d <= -0.1) kind = 'up'
  else if (v1Start === null) kind = 'first'

  let low = series[0].index
  let lowOn = series[0].on
  for (const p of series) {
    if (p.index < low) { low = p.index; lowOn = p.on }
  }
  const chart = (kind === 'down' || kind === 'up') && series.length >= 2
  const showLow = chart && series.length >= 3 && low < Math.min(start, end) - 0.05

  // A9: "Built from {k} rounds" only when every differential behind the
  // first index is one of this year's rounds (builtFrom: the same whatever
  // the kind, for the share film, whose kind can differ: audience.js)
  let builtFrom = null
  if (!wrap?.truncated && (wrap?.tenure?.rounds_before_year || 0) === 0
    && rounds.length > 0 && rounds.every((r) => r.holes === 18)) {
    const k = rounds.filter((r) => r.rated).length
    if (k >= 3 && k <= 20) builtFrom = k
  }

  return {
    kind,
    chart,
    series,
    start,
    end,
    delta: Math.abs(d),
    sinceMonth: monthOf(series[0].on) || 1,
    low,
    lowOn,
    showLow,
    firstRounds: kind === 'first' ? builtFrom : null,
    builtFrom,
  }
}

// ---- Map (A5-A7) ------------------------------------------------------------------

export { haversineMiles }

// The lower 48 + DC
export const MAP_BOUNDS = Object.freeze({ latMin: 24.0, latMax: 49.5, lngMin: -125.0, lngMax: -66.5 })

export function onMap(c) {
  return c && num(c.lat) !== null && num(c.lng) !== null && !c.abroad
    && c.lat >= MAP_BOUNDS.latMin && c.lat <= MAP_BOUNDS.latMax
    && c.lng >= MAP_BOUNDS.lngMin && c.lng <= MAP_BOUNDS.lngMax
}

export const REGIONAL_MILES = 900
// (6 stops: 0.6 s per caption is about the least that reads; at 10 they
// flashed by in 0.36 s; verify round 2)
export { MAX_STOPS }

const cmpAsc = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const cmpDesc = (a, b) => cmpAsc(b, a)

// clubKey -> the day of the newest public round there (the film's rounds)
export function lastPublicDays(rounds) {
  const days = new Map()
  for (const r of rounds || []) {
    if (r.private || !r.on || !r.clubKey) continue
    if (!days.has(r.clubKey) || r.on > days.get(r.clubKey)) days.set(r.clubKey, r.on)
  }
  return days
}

// rounds / clubs: the film's own (private flags kept). audience 'share' keeps
// only clubs and stops from non-private rounds, and pins are all equal.
export function deriveMap(rounds, clubs, { datesReliable = true, audience = 'app', names = true } = {}) {
  const share = audience === 'share'
  const pins = []
  for (const c of clubs || []) {
    if (!onMap(c)) continue
    if (share && !(c.publicRounds > 0) ) continue
    pins.push({
      clubKey: c.clubKey,
      short: names ? c.short : null,
      // (its state: a close-up's corner says where it is; in the shared
      // film only clubs with public rounds have a pin)
      state: typeof c.state === 'string' && c.state ? c.state : null,
      lat: c.lat,
      lng: c.lng,
      rounds: share ? c.publicRounds : c.rounds,
      privateOnly: share ? false : c.privateOnly === true,
    })
  }
  if (pins.length < 2) return null
  if (share) {
    // Shared: public rounds first, then the newest public round's day, then
    // the key. Never the clubs' own order, which get_year_wrap ranks by every
    // round, private ones included (pin and label order gave away which club
    // a private round was played at; final pass round 2)
    const lastPublic = lastPublicDays(rounds)
    pins.sort((a, b) => (b.rounds - a.rounds)
      || cmpDesc(lastPublic.get(a.clubKey) || '', lastPublic.get(b.clubKey) || '')
      || cmpAsc(a.clubKey, b.clubKey))
  } else {
    // Most rounds first (stable: the clubs already come most played first)
    pins.sort((a, b) => b.rounds - a.rounds)
  }

  let span = 0
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) span = Math.max(span, haversineMiles(pins[i], pins[j]))
  }
  const byKey = new Map(pins.map((p) => [p.clubKey, p]))

  let stops = []
  if (datesReliable) {
    const seq = []
    for (const r of rounds || []) {
      if (!r.on || (share && r.private) || !byKey.has(r.clubKey)) continue
      if (seq.length && seq[seq.length - 1].clubKey === r.clubKey) continue
      seq.push({ roundId: r.id, clubKey: r.clubKey, on: r.on, short: names ? byKey.get(r.clubKey).short : null, private: r.private === true })
    }
    // One stop per place in a row, every trip to another group of courses
    // kept while there are at most MAX_STOPS (else that many trips sampled
    // evenly), never the same place twice in a row (mapTour.js; founder
    // feedback round 1: the evenly sampled stops were the same club three
    // times in a row, and hops between clubs a mile apart drew no line at all)
    stops = pickStops(seq, tourGeometry(pins, span <= REGIONAL_MILES ? 'regional' : 'national'), MAX_STOPS)
  }

  const anchor = pins[0]
  let farthest = null
  let within25 = null
  if (names && share) {
    // In the shared film no club is the centre of the map (a line measured
    // from the most played club reads as "home"): the two named courses
    // farthest apart, in alphabetical order, and no "within 25 miles of"
    // (verify round 3). The clubs on the most played club's spot of the
    // whole map (within SAME_SPOT there; they share its name, which rule 2
    // keeps) count as that club: the end line named a club in that spot,
    // a few miles farther off, whose pin had no name of its own while the
    // only name on it was the most played club's (review round 7)
    let far = null
    const xy = tourGeometry(pins, span <= REGIONAL_MILES ? 'regional' : 'national').xy
    const onAnchor = (i) => i > 0 && Math.hypot(xy[i][0] - xy[0][0], xy[i][1] - xy[0][1]) < SAME_SPOT
    const named = pins.filter((p, i) => p.short && !onAnchor(i))
    for (let i = 0; i < named.length; i++) {
      for (let j = i + 1; j < named.length; j++) {
        const miles = haversineMiles(named[i], named[j])
        if (!far || miles > far.miles) far = { a: named[i], b: named[j], miles }
      }
    }
    if (far && far.miles >= 10) {
      const [a, b] = [far.a, far.b].sort((x, y) => (x.short < y.short ? -1 : x.short > y.short ? 1 : 0))
      farthest = { apart: true, fromShort: a.short, toShort: b.short, miles: Math.round(far.miles), fromKey: a.clubKey, clubKey: b.clubKey }
    }
  } else if (names && anchor.short) {
    let far = null
    for (const p of pins.slice(1)) {
      const miles = haversineMiles(anchor, p)
      if (p.short && (!far || miles > far.miles)) far = { clubKey: p.clubKey, toShort: p.short, miles }
    }
    if (far && far.miles >= 10) {
      farthest = { fromShort: anchor.short, toShort: far.toShort, miles: Math.round(far.miles), fromKey: anchor.clubKey, clubKey: far.clubKey }
    }
    if (pins.length >= 4) {
      const k = pins.slice(1).filter((p) => haversineMiles(anchor, p) <= 25).length
      if (k >= 2) within25 = { k, ofShort: anchor.short }
    }
  }

  return {
    scope: span <= REGIONAL_MILES ? 'regional' : 'national',
    span,
    pins,
    stops: stops.map(({ private: priv, ...s }) => (share ? s : { ...s, private: priv })),
    captions: names && stops.length >= 2,
    labels: names,
    mostPlayedKey: share ? null : anchor.clubKey,
    farthest,
    within25,
    private: !share && (pins.some((p) => p.privateOnly) || stops.some((s) => s.private)),
  }
}

// ---- The whole film ------------------------------------------------------------------

export function datesReliableFor(rounds) {
  if (!rounds.length) return true
  const packed = rounds.filter((r) => r.sameDay >= 3).length
  return packed / rounds.length < 0.25
}

const emptyHoles = (counts = { birdies: 0, eagles: 0, aces: 0, pars: 0 }) => ({
  underPar: [], counts, heroIndex: null, parsRows: [], mostParsInRound: null,
})

export function buildFilmData({ recap, wrap = null, username = null, today = null } = {}) {
  const r1 = recap || {}
  const year = isInt(r1.year) ? r1.year : Number(String(today || '').slice(0, 4)) || new Date(0).getUTCFullYear()
  const lite = !wrap
  const day = (wrap && asDate(wrap.today)) || asDate(today) || `${year}-12-31`
  const user = isValidInviteUsername(username) ? username : null

  if (lite) {
    const months = Array.isArray(r1.rounds_by_month) && r1.rounds_by_month.length === 12
      ? r1.rounds_by_month.map((n) => (isInt(n) && n > 0 ? n : 0))
      : Array(12).fill(0)
    return {
      year,
      username: user,
      today: day,
      complete: day > `${year}-12-31`,
      firstSeason: false,
      lite: true,
      truncated: false,
      rounds: [],
      monthRounds: months,
      totals: { rounds: r1.rounds || 0, holes: r1.holes || 0, shots: r1.strokes || 0 },
      hbhShare: 0,
      best: bestFromV1(r1),
      bestBall: null,
      holes: emptyHoles({ birdies: r1.birdies || 0, eagles: r1.eagles || 0, aces: r1.aces || 0, pars: r1.pars || 0 }),
      clubs: [],
      clubsTotal: r1.courses || 0,
      states: { count: 0, onlyCode: null, onlyName: null, abroad: 0 },
      handicap: deriveHandicap({ recap: r1, wrap: null, year, today: day, rounds: [], lite: true }),
      map: null,
      datesReliable: false,
      audience: 'app',
      toggles: null,
    }
  }

  const rounds = wrap.rounds
    .map(toFilmRound)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.on < b.r.on ? -1 : a.r.on > b.r.on ? 1 : a.i - b.i))
    .map(({ r }) => r)
  const courses = new Map(wrap.courses.map((c) => [c.course_key, c]))
  const monthRounds = Array(12).fill(0)
  rounds.forEach((r) => { monthRounds[r.month - 1] += 1 })

  const totals = wrap.truncated
    ? { rounds: r1.rounds || wrap.rounds_total || rounds.length, holes: r1.holes || 0, shots: r1.strokes || 0 }
    : {
      rounds: rounds.length,
      holes: rounds.reduce((a, r) => a + roundHoles(r), 0),
      shots: rounds.reduce((a, r) => a + r.score, 0),
    }

  const clubs = deriveClubs(wrap)
  const datesReliable = datesReliableFor(rounds)
  const joined = wrap.tenure?.joined_on
  // More than 150 rounds: get_year_wrap keeps the newest 150, and which
  // ones moves with a private round's day, so the shared film is the lite
  // film made from v1's numbers (shareSafe.js)
  const liteTwin = wrap.truncated === true ? buildFilmData({ recap, wrap: null, username, today: day }) : undefined

  return {
    year,
    username: user,
    today: day,
    complete: day > `${year}-12-31`,
    firstSeason: !!joined && joined.startsWith(`${year}-`) && (wrap.tenure?.rounds_before_year || 0) === 0,
    lite: false,
    truncated: wrap.truncated === true,
    rounds,
    monthRounds,
    totals,
    hbhShare: rounds.length ? rounds.filter((r) => scoredCount(r) > 0).length / rounds.length : 0,
    best: bestFromV2(rounds, r1, wrap.tenure),
    bestBall: deriveBestBall(rounds, courses),
    holes: deriveHoles(rounds, courses),
    clubs,
    clubsTotal: Math.max(wrap.clubs_total || 0, clubs.length),
    states: deriveStates(clubs),
    handicap: deriveHandicap({ recap: r1, wrap, year, today: day, rounds, lite: false }),
    map: deriveMap(rounds, clubs, { datesReliable, audience: 'app', names: true }),
    datesReliable,
    audience: 'app',
    toggles: null,
    courses: Object.fromEntries(courses),
    ...(liteTwin ? { liteTwin } : {}),
  }
}

export default buildFilmData
