// Persona fixtures for the year film: raw get_year_wrap JSON (every v1 key of
// get_year_recap, plus `wrap`, or v1 keys only), shared by the engine's Jest
// tests, the shell's component tests and the Playwright harness.
//
//   PERSONAS[id] = { username, today, raw }
//   loadPersona(id) = { recap: normalizeRecap(raw, 2026), wrap: normalizeWrap(raw.wrap), username, today }
//
// The data is made up but shaped like production (database/year_wrap.sql,
// section 3.1 of the build plan): round ids, keys and coordinates look real,
// names never contain a word the copy lint bans. Every persona's v1 keys
// carry a biggest_fan / top_partner / most_played_course, so the privacy
// tests can prove those never reach the film.
//
// The generator below plays the SQL's part: it builds wrap.rounds, courses,
// clubs and the v1 totals from one list of rounds per persona.

import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'

export const YEAR = 2026
export const TODAY = '2026-12-14'
export const USERNAME = 'alex_fairway'

// ---- Clubs and courses ---------------------------------------------------------

const P72 = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]

export const CLUBS = {
  papago: { club_key: 'club-papago', name: 'Papago Golf Club', lat: 33.4573, lng: -111.9455, state: 'AZ', country: 'USA' },
  encanto: { club_key: 'club-encanto', name: 'Encanto Golf Course', lat: 33.4791, lng: -112.0871, state: 'AZ', country: 'USA' },
  kenmac: { club_key: 'club-kenmac', name: 'Ken McDonald Golf Course', lat: 33.3681, lng: -111.9233, state: 'Arizona', country: 'USA' },
  grayhawk: { club_key: 'club-grayhawk', name: 'Grayhawk Golf Club', lat: 33.6797, lng: -111.8931, state: 'AZ', country: 'US' },
  starrpass: { club_key: 'club-starrpass', name: 'Starr Pass Golf Club', lat: 32.2167, lng: -111.04, state: 'AZ', country: 'USA' },
  desertwillow: { club_key: 'club-desertwillow', name: 'Desert Willow Golf Resort', lat: 33.6106, lng: -111.8906, state: 'AZ', country: 'USA' },
  kierland: { club_key: 'club-kierland', name: 'Kierland Golf Club', lat: 33.6268, lng: -111.9276, state: 'AZ', country: 'USA' },
  torrey: { club_key: 'club-torrey', name: 'Torrey Pines Golf Course', lat: 32.905, lng: -117.245, state: 'CA', country: 'USA' },
  rancho: { club_key: 'club-rancho', name: 'Rancho Park Golf Course', lat: 34.045, lng: -118.414, state: 'California', country: 'USA' },
  bobbyjones: { club_key: 'club-bobbyjones', name: 'Bobby Jones Golf Club', lat: 27.333, lng: -82.507, state: 'FL', country: 'USA' },
  winterpark: { club_key: 'club-winterpark', name: 'Winter Park Golf Course', lat: 28.6, lng: -81.353, state: 'FL', country: 'USA' },
  cabo: { club_key: 'club-cabo', name: 'Cabo Real Golf Club', lat: 23.021, lng: -109.715, state: null, country: 'Mexico' },
  dobson: { club_key: 'club-dobson', name: 'Dobson Ranch Golf Course', lat: null, lng: null, state: 'AZ', country: 'USA' },
  coyote: { club_key: 'club-coyote', name: 'Coyote Hills Golf Course', lat: 33.889, lng: -117.903, state: 'CA', country: 'USA' },
  // roadTrip: a metro of five clubs (two of them 1.2 miles apart), a winter
  // trip to three clubs near each other, two one-club trips (made up)
  harbor: { club_key: 'club-harbor', name: 'Harbor Field Golf Club', lat: 42.25, lng: -71.0, state: 'MA', country: 'USA' },
  tidewater: { club_key: 'club-tidewater', name: 'Tidewater Links', lat: 42.265, lng: -71.012, state: 'MA', country: 'USA' },
  lantern: { club_key: 'club-lantern', name: 'Lantern Hill Golf Club', lat: 42.47, lng: -71.06, state: 'MA', country: 'USA' },
  quarry: { club_key: 'club-quarry', name: 'Quarry Brook Golf Club', lat: 42.15, lng: -71.25, state: 'MA', country: 'USA' },
  millpond: { club_key: 'club-millpond', name: 'Mill Pond Golf Course', lat: 42.05, lng: -70.9, state: 'MA', country: 'USA' },
  cypress: { club_key: 'club-cypress', name: 'Cypress Hollow Golf Club', lat: 26.14, lng: -81.76, state: 'FL', country: 'USA' },
  egret: { club_key: 'club-egret', name: 'Egret Point Golf Club', lat: 26.28, lng: -81.75, state: 'FL', country: 'USA' },
  gulfpines: { club_key: 'club-gulfpines', name: 'Gulf Pines Golf Course', lat: 26.02, lng: -81.7, state: 'FL', country: 'USA' },
  orangegrove: { club_key: 'club-orangegrove', name: 'Orange Grove Golf Club', lat: 28.55, lng: -81.38, state: 'FL', country: 'USA' },
  bluebonnet: { club_key: 'club-bluebonnet', name: 'Bluebonnet Ranch Golf Club', lat: 30.27, lng: -97.74, state: 'TX', country: 'USA' },
}

const yardsFor = (pars, seed) => pars.map((p, i) => {
  const base = p === 3 ? 160 : p === 4 ? 385 : 525
  return base + ((seed * 37 + i * 53) % (p === 3 ? 50 : p === 4 ? 70 : 60))
})
const siFor = (seed) => {
  const order = [1, 7, 15, 11, 3, 13, 17, 9, 5, 2, 8, 16, 12, 4, 14, 18, 10, 6]
  return order.map((v) => ((v - 1 + seed) % 18) + 1)
}

export const COURSES = {
  papago: {
    club: 'papago', course_key: 'course-papago', course: 'Papago', num_holes: 18, pars: P72,
    si: [1, 7, 15, 11, 3, 13, 17, 9, 5, 2, 8, 16, 12, 4, 14, 18, 10, 6],
    tee_yards: [412, 388, 176, 540, 401, 377, 165, 529, 415, 402, 391, 188, 551, 377, 420, 171, 566, 433],
  },
  encanto: {
    club: 'encanto', course_key: 'course-encanto', course: 'Encanto 18', num_holes: 18,
    pars: [4, 4, 3, 4, 4, 3, 4, 5, 4, 4, 4, 3, 4, 4, 3, 4, 5, 4],
    si: siFor(3), tee_yards: null,
  },
  kenmac: { club: 'kenmac', course_key: 'course-kenmac', course: 'Ken McDonald', num_holes: 18, pars: P72, si: siFor(5), tee_yards: yardsFor(P72, 2) },
  grayhawk: { club: 'grayhawk', course_key: 'course-grayhawk-raptor', course: 'Raptor', num_holes: 18, pars: P72, si: siFor(7), tee_yards: yardsFor(P72, 4) },
  starrpass: { club: 'starrpass', course_key: 'course-starrpass', course: 'Rattlesnake/Roadrunner', num_holes: 18, pars: P72, si: siFor(2), tee_yards: yardsFor(P72, 6) },
  firecliff: { club: 'desertwillow', course_key: 'course-desertwillow-firecliff', course: 'Firecliff', num_holes: 18, pars: P72, si: siFor(9), tee_yards: yardsFor(P72, 8) },
  kierlandIA: { club: 'kierland', course_key: 'course-kierland-ia', course: 'Ironwood/Acacia', num_holes: 18, pars: P72, si: siFor(4), tee_yards: yardsFor(P72, 10) },
  kierlandAM: { club: 'kierland', course_key: 'course-kierland-am', course: 'Acacia/Mesquite', num_holes: 18, pars: P72, si: siFor(6), tee_yards: yardsFor(P72, 12) },
  torrey: { club: 'torrey', course_key: 'course-torrey-south', course: 'South', num_holes: 18, pars: P72, si: siFor(1), tee_yards: yardsFor(P72, 14) },
  rancho: {
    club: 'rancho', course_key: 'course-rancho', course: 'Rancho Park', num_holes: 18,
    pars: [4, 4, 3, 5, 4, 4, 3, 4, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4], si: siFor(8), tee_yards: null,
  },
  bobbyjones: { club: 'bobbyjones', course_key: 'course-bobbyjones-american', course: 'American', num_holes: 18, pars: P72, si: siFor(10), tee_yards: yardsFor(P72, 16) },
  winterpark: {
    club: 'winterpark', course_key: 'course-winterpark', course: 'Winter Park 9', num_holes: 9,
    pars: [4, 4, 3, 4, 4, 3, 4, 5, 4, 4, 4, 3, 4, 4, 3, 4, 5, 4], si: null,
    tee_yards: [330, 342, 158, 351, 318, 140, 362, 455, 335, 330, 342, 158, 351, 318, 140, 362, 455, 335],
  },
  cabo: { club: 'cabo', course_key: 'course-cabo', course: 'Cabo Real', num_holes: 18, pars: P72, si: siFor(11), tee_yards: yardsFor(P72, 18) },
  dobson: { club: 'dobson', course_key: 'course-dobson', course: 'Dobson Ranch', num_holes: 18, pars: P72, si: null, tee_yards: null },
  coyote: { club: 'coyote', course_key: 'course-coyote', course: 'Coyote Hills', num_holes: 18, pars: P72, si: siFor(13), tee_yards: yardsFor(P72, 20) },
  harbor: { club: 'harbor', course_key: 'course-harbor', course: 'Harbor Field', num_holes: 18, pars: P72, si: siFor(2), tee_yards: yardsFor(P72, 3) },
  tidewater: { club: 'tidewater', course_key: 'course-tidewater', course: 'Tidewater', num_holes: 18, pars: P72, si: siFor(3), tee_yards: yardsFor(P72, 4) },
  lantern: { club: 'lantern', course_key: 'course-lantern', course: 'Lantern Hill', num_holes: 18, pars: P72, si: siFor(4), tee_yards: yardsFor(P72, 5) },
  quarry: { club: 'quarry', course_key: 'course-quarry', course: 'Quarry Brook', num_holes: 18, pars: P72, si: siFor(5), tee_yards: yardsFor(P72, 6) },
  millpond: { club: 'millpond', course_key: 'course-millpond', course: 'Mill Pond', num_holes: 18, pars: P72, si: siFor(6), tee_yards: yardsFor(P72, 7) },
  cypress: { club: 'cypress', course_key: 'course-cypress', course: 'Cypress Hollow', num_holes: 18, pars: P72, si: siFor(7), tee_yards: yardsFor(P72, 8) },
  egret: { club: 'egret', course_key: 'course-egret', course: 'Egret Point', num_holes: 18, pars: P72, si: siFor(8), tee_yards: yardsFor(P72, 9) },
  gulfpines: { club: 'gulfpines', course_key: 'course-gulfpines', course: 'Gulf Pines', num_holes: 18, pars: P72, si: siFor(9), tee_yards: yardsFor(P72, 10) },
  orangegrove: { club: 'orangegrove', course_key: 'course-orangegrove', course: 'Orange Grove', num_holes: 18, pars: P72, si: siFor(10), tee_yards: yardsFor(P72, 11) },
  bluebonnet: { club: 'bluebonnet', course_key: 'course-bluebonnet', course: 'Bluebonnet Ranch', num_holes: 18, pars: P72, si: siFor(11), tee_yards: yardsFor(P72, 12) },
}

// ---- Hole scores ------------------------------------------------------------------

const ADJUST_ORDER = [2, 5, 8, 11, 14, 17, 1, 4, 7, 10, 13, 16, 0, 3, 6, 9, 12, 15]

// A deterministic card adding up to `total` on the played slots: bogey golf,
// then holes turned into pars (to go lower) or doubles (to go higher), never
// under par except the `specials` ({ slot: score }, 1-based)
export function makeCard(pars, total, { specials = {}, slots = null } = {}) {
  const played = slots || Array.from({ length: 18 }, (_, i) => i)
  const s = Array(18).fill(null)
  played.forEach((i) => { s[i] = pars[i] + 1 })
  const fixed = new Set(Object.keys(specials).map((k) => Number(k) - 1))
  fixed.forEach((i) => { s[i] = specials[i + 1] })
  let diff = total - played.reduce((a, i) => a + s[i], 0)
  const order = ADJUST_ORDER.filter((i) => played.includes(i) && !fixed.has(i))
  let guard = 0
  while (diff !== 0 && guard < 200) {
    guard += 1
    let moved = false
    for (const i of order) {
      if (diff < 0 && s[i] > pars[i]) { s[i] -= 1; diff += 1; moved = true }
      else if (diff > 0 && s[i] < pars[i] + 3) { s[i] += 1; diff -= 1; moved = true }
      if (diff === 0) break
    }
    if (!moved) break
  }
  if (diff !== 0) throw new Error(`makeCard: can't reach ${total}`)
  return s
}

const sum = (a) => a.reduce((x, y) => x + (y || 0), 0)

// ---- The SQL's part ----------------------------------------------------------------

let codeSeq = 0
const nextCode = () => {
  codeSeq += 1
  return `R${String(codeSeq).padStart(5, '0')}`
}

// spec: { c: course id, on, score, hbh?, holes?, specials?, card?, private?, counts?, badges?, dog?, rated?, back?, teeYards?, teePars? }
// (teePars: tees whose pars differ from the course's, e.g. a par-5 first
// hole from the forward tees; card: an 18's hole scores as given, adding
// up to its score, instead of makeCard's, which stays within par + 3)
function buildRound(pid, i, spec) {
  const course = { ...COURSES[spec.c], ...(spec.teePars ? { pars: spec.teePars } : {}) }
  const club = CLUBS[course.club]
  const holes = spec.holes || 18
  const hbh = spec.hbh === true
  let scores = null
  let pars = null
  let yards = null
  let f9 = null
  let b9 = null
  // As get_year_wrap: a round at a nine-hole course (the course row's
  // num_holes) reads its card twice, whatever the round's own holes
  const nineCourse = course.num_holes === 9
  if (hbh) {
    const slots = holes === 18 ? null : (spec.back ? [9, 10, 11, 12, 13, 14, 15, 16, 17] : [0, 1, 2, 3, 4, 5, 6, 7, 8])
    scores = spec.card ? spec.card.slice() : makeCard(course.pars, spec.score, { specials: spec.specials || {}, slots })
    if (sum(scores) !== spec.score) throw new Error(`buildRound: a card of ${sum(scores)} for a score of ${spec.score}`)
    pars = course.pars.map((p, k) => (scores[k] === null ? null : p))
    if (holes === 18) {
      f9 = sum(scores.slice(0, 9))
      b9 = sum(scores.slice(9))
    }
  }
  // As get_year_wrap: every round has its tees' hole lengths, on all 18
  // slots, hole by hole or not (spec.teeYards: other tees than the course's)
  const tees = spec.teeYards || course.tee_yards
  yards = tees ? tees.slice() : null
  const parTotal = holes === 18 ? sum(course.pars) : sum(course.pars.slice(spec.back ? 9 : 0, spec.back ? 18 : 9))
  return {
    id: `${pid}-${String(i + 1).padStart(3, '0')}-0000-4000-8000-000000000000`,
    code: nextCode(),
    on: spec.on,
    course_key: course.course_key,
    club_key: club.club_key,
    course: course.course,
    club: club.name,
    holes,
    score: spec.score,
    f9,
    b9,
    par: spec.noPar ? null : parTotal,
    scores,
    pars,
    yards,
    nine_course: nineCourse,
    private: spec.private === true,
    counts: spec.counts !== false,
    rated: spec.rated !== undefined ? spec.rated : holes === 18,
    dog: spec.dog === undefined ? null : spec.dog,
    better: spec.better === undefined ? null : spec.better,
    badges: spec.badges || [],
    same_day: 1,
    // (spec.photo: the round's photo URL, as get_year_wrap would give it)
    ...(spec.photo ? { photo: spec.photo } : {}),
    _courseId: spec.c,
  }
}

const byKeyCount = (a, b, key) => (b.n - a.n) || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0) || (a[key] < b[key] ? -1 : 1)

function buildWrap(rounds, { tenure, series = [], video = false, truncatedFrom = null }) {
  const sameDay = new Map()
  rounds.forEach((r) => sameDay.set(r.on, (sameDay.get(r.on) || 0) + 1))
  rounds.forEach((r) => { r.same_day = sameDay.get(r.on) })

  const courseGroups = new Map()
  const clubGroups = new Map()
  for (const r of rounds) {
    if (!courseGroups.has(r._courseId)) courseGroups.set(r._courseId, [])
    courseGroups.get(r._courseId).push(r)
    const clubId = COURSES[r._courseId].club
    if (!clubGroups.has(clubId)) clubGroups.set(clubId, [])
    clubGroups.get(clubId).push(r)
  }
  const courses = [...courseGroups.entries()].map(([id, list]) => {
    const c = COURSES[id]
    const counting = list.filter((r) => r.counts).map((r) => r.score)
    return {
      n: list.length,
      last: list.reduce((m, r) => (r.on > m ? r.on : m), ''),
      course_key: c.course_key,
      club_key: CLUBS[c.club].club_key,
      course: c.course,
      club: CLUBS[c.club].name,
      rounds: list.length,
      public_rounds: list.filter((r) => !r.private).length,
      best: counting.length ? Math.min(...counting) : null,
      num_holes: c.num_holes,
      // As get_year_wrap: the newest full card there, private or not (from
      // whatever tees: teePars), else the course's pars when any round has a card
      pars: list.some((r) => r.pars)
        ? ((list.filter((r) => Array.isArray(r.pars) && r.pars.every((x) => x !== null))
          .sort((a, b) => (a.nine_course - b.nine_course) || (a.on < b.on ? 1 : a.on > b.on ? -1 : 0) || (a.id < b.id ? 1 : -1))[0] || {}).pars
          || c.pars).slice()
        : null,
      si: c.si,
      // As get_year_wrap: the hole lengths of the newest round there that has
      // them (a full card before a nine read as a nine-hole course), private
      // or not, from whatever tees it was played
      tee_yards: (list
        .filter((r) => Array.isArray(r.yards) && r.yards.some((y) => y !== null))
        .sort((a, b) => (a.nine_course - b.nine_course) || (a.on < b.on ? 1 : a.on > b.on ? -1 : 0) || (a.id < b.id ? 1 : -1))[0] || {}).yards || null,
      private_only: list.every((r) => r.private),
      last_on: list.reduce((m, r) => (r.on > m ? r.on : m), ''),
    }
  }).sort((a, b) => byKeyCount(a, b, 'course_key')).map(({ n, last, ...c }) => c)
  const clubs = [...clubGroups.entries()].map(([id, list]) => {
    const c = CLUBS[id]
    return {
      n: list.length,
      last: list.reduce((m, r) => (r.on > m ? r.on : m), ''),
      club_key: c.club_key,
      name: c.name,
      lat: c.lat,
      lng: c.lng,
      state: c.state,
      country: c.country,
      rounds: list.length,
      public_rounds: list.filter((r) => !r.private).length,
      first_on: list.reduce((m, r) => (!m || r.on < m ? r.on : m), null),
      last_on: list.reduce((m, r) => (r.on > m ? r.on : m), ''),
      private_only: list.every((r) => r.private),
    }
  }).sort((a, b) => byKeyCount(a, b, 'club_key')).map(({ n, last, ...c }) => c)

  const sorted = rounds.slice().sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
  const kept = truncatedFrom ? sorted.slice(-150) : sorted
  return {
    version: 2,
    today: TODAY,
    tz: 'America/Phoenix',
    settings: { video },
    tenure,
    rounds: kept.map(({ _courseId, ...r }) => r),
    rounds_total: rounds.length,
    truncated: rounds.length > 150,
    courses: courses.slice(0, 40),
    courses_total: courses.length,
    clubs: clubs.slice(0, 40),
    clubs_total: clubs.length,
    handicap_series: series,
  }
}

const OTHERS = {
  biggest_fan: {
    id: '99999999-0000-4000-8000-00000000f001', username: 'fan_should_not_show',
    full_name: 'Fan Should Not Show', avatar_url: null, reactions: 14, comments: 3,
  },
  top_partner: {
    id: '99999999-0000-4000-8000-00000000f002', username: 'partner_should_not_show',
    full_name: 'Partner Should Not Show', avatar_url: null, name: 'Partner Should Not Show', rounds: 4,
  },
}

function classifyHole(s, p) {
  if (s === null || p === null) return null
  if (s === 1) return 'ace'
  if (s <= p - 2) return 'eagle'
  if (s === p - 1) return 'birdie'
  if (s === p) return 'par'
  return null
}

// v1 (get_year_recap) keys from the same rounds
function buildV1(rounds, { handicap, extra = {} }) {
  const counting18 = rounds.filter((r) => r.holes === 18 && r.counts)
  const lowest = counting18.reduce((m, r) => (!m || r.score < m.score || (r.score === m.score && r.on >= m.on) ? r : m), null)
  const withDog = rounds.filter((r) => r.dog !== null)
  const topDog = withDog.reduce((m, r) => (!m || r.dog > m.dog ? r : m), null)
  const holeCounts = { birdies: 0, eagles: 0, aces: 0, pars: 0, holes_with_scores: 0 }
  let mostBirdies = null
  for (const r of rounds) {
    // As get_year_recap's hole_rows: only cards of 18 scores and 18 pars.
    // A nine-hole course's card is its 9 pars (ScoreEntry saves the
    // course's own), so no round there counts here, though get_year_wrap
    // reads that card twice (so a private round's course moved v1's
    // birdies; review of the share-safe rule, round 0)
    if (!r.scores || COURSES[r._courseId].num_holes === 9) continue
    let b = 0
    r.scores.forEach((s, k) => {
      if (s === null) return
      holeCounts.holes_with_scores += 1
      const kind = classifyHole(s, r.pars ? r.pars[k] : null)
      // (as get_year_recap: an eagle is two or more under par, so a hole
      // in one is counted among the eagles too, and among the aces)
      if (kind === 'ace') { holeCounts.aces += 1; holeCounts.eagles += 1 }
      if (kind === 'eagle') holeCounts.eagles += 1
      if (kind === 'birdie') { holeCounts.birdies += 1; b += 1 }
      if (kind === 'par') holeCounts.pars += 1
    })
    if (b > 0) mostBirdies = Math.max(mostBirdies || 0, b)
  }
  const months = Array(12).fill(0)
  rounds.forEach((r) => { months[Number(r.on.slice(5, 7)) - 1] += 1 })
  const busiest = months.reduce((m, n, i) => (n > 0 && (m === null || n > months[m - 1]) ? i + 1 : m), null)
  const perCourse = new Map()
  rounds.forEach((r) => perCourse.set(r._courseId, (perCourse.get(r._courseId) || 0) + 1))
  const topCourse = [...perCourse.entries()].sort((a, b) => b[1] - a[1])[0]
  const tc = topCourse ? COURSES[topCourse[0]] : null
  const avg = (list) => (list.length ? Math.round((sum(list) / list.length) * 10) / 10 : null)
  return {
    year: YEAR,
    through: TODAY,
    complete: false,
    rounds: rounds.length,
    rounds_18: rounds.filter((r) => r.holes === 18).length,
    rounds_9: rounds.filter((r) => r.holes === 9).length,
    holes: sum(rounds.map((r) => r.holes)),
    strokes: sum(rounds.map((r) => r.score)),
    courses: perCourse.size,
    avg_score_18: avg(counting18.map((r) => r.score)),
    avg_dogleg_score: avg(withDog.map((r) => r.dog)),
    most_played_course: tc ? {
      course_id: tc.course_key, course_name: tc.course, club_name: CLUBS[tc.club].name,
      rounds: topCourse[1], best_score: null, private_only: false,
    } : null,
    best_round: lowest ? {
      id: lowest.id, short_code: lowest.code, total_score: lowest.score, par: lowest.par ?? 72,
      vs_par: lowest.score - (lowest.par ?? 72), played_at: lowest.on, course_id: lowest.course_key,
      course_name: lowest.course, club_name: lowest.club, dogleg_score: lowest.dog, is_private: lowest.private,
    } : null,
    best_dogleg_round: topDog ? {
      id: topDog.id, short_code: topDog.code, dogleg_score: topDog.dog, strokes_vs_usual: topDog.better,
      total_score: topDog.score, holes_played: topDog.holes, played_at: topDog.on, course_id: topDog.course_key,
      course_name: topDog.course, club_name: topDog.club, is_private: topDog.private,
    } : null,
    handicap: {
      start: handicap.start ?? null,
      end: handicap.end ?? null,
      change: handicap.start != null && handicap.end != null ? Math.round((handicap.end - handicap.start) * 10) / 10 : null,
    },
    birdies: holeCounts.birdies,
    eagles: holeCounts.eagles,
    aces: holeCounts.aces,
    pars: holeCounts.pars,
    holes_with_scores: holeCounts.holes_with_scores,
    most_birdies_in_a_round: mostBirdies,
    achievements: [{ type: 'first_round', label: '🎉 First round', count: 1, round_id: rounds[0]?.id ?? null, played_at: rounds[0]?.on ?? null }],
    achievements_count: 1,
    reactions_received: 22,
    comments_received: 6,
    fans: 3,
    biggest_fan: OTHERS.biggest_fan,
    top_partner: OTHERS.top_partner,
    reactions_given: 9,
    comments_given: 2,
    golfers_invited: 1,
    rounds_by_month: months,
    busiest_month: busiest,
    longest_streak_weeks: 2,
    first_round_on: rounds.length ? rounds.reduce((m, r) => (r.on < m ? r.on : m), rounds[0].on) : null,
    last_round_on: rounds.length ? rounds.reduce((m, r) => (r.on > m ? r.on : m), rounds[0].on) : null,
    ...extra,
  }
}

// (exported for tests that build their own years, as buildPersona)
export function buildPersona(pid, specs, { tenure, handicap = {}, series = [], username = USERNAME, video = false, v1Extra } = {}) {
  const rounds = specs.map((s, i) => buildRound(pid, i, s))
  const wrap = buildWrap(rounds, { tenure, series, video, truncatedFrom: rounds.length > 150 ? rounds.length : null })
  const v1 = buildV1(rounds, { handicap, extra: v1Extra })
  return { username, today: TODAY, raw: { ...v1, wrap } }
}
const persona = buildPersona

function v1Persona(fields, { username = USERNAME } = {}) {
  const months = Array(12).fill(0)
  ;(fields.monthsWith || []).forEach(([m, n]) => { months[m - 1] = n })
  const { monthsWith, ...rest } = fields
  return {
    username,
    today: TODAY,
    raw: {
      year: YEAR,
      through: TODAY,
      complete: false,
      rounds: 0,
      rounds_18: 0,
      rounds_9: 0,
      holes: 0,
      strokes: 0,
      courses: 0,
      avg_score_18: null,
      avg_dogleg_score: null,
      most_played_course: { course_id: 'course-papago', course_name: 'Papago', club_name: 'Papago Golf Club', rounds: 3, best_score: 84, private_only: false },
      best_round: null,
      best_dogleg_round: null,
      handicap: { start: null, end: null, change: null },
      birdies: 0,
      eagles: 0,
      aces: 0,
      pars: 0,
      holes_with_scores: 0,
      most_birdies_in_a_round: null,
      achievements: [],
      achievements_count: 0,
      reactions_received: 4,
      comments_received: 1,
      fans: 2,
      biggest_fan: OTHERS.biggest_fan,
      top_partner: OTHERS.top_partner,
      reactions_given: 1,
      comments_given: 0,
      golfers_invited: 0,
      rounds_by_month: months,
      busiest_month: null,
      longest_streak_weeks: 1,
      first_round_on: null,
      last_round_on: null,
      ...rest,
    },
  }
}

// ---- The personas ------------------------------------------------------------------

const JOINED_THIS_YEAR = { joined_on: '2026-11-20', rounds_before_year: 0 }
const VETERAN = { joined_on: '2025-06-01', rounds_before_year: 12 }

// typical: 11 rounds in Arizona, 3 hole by hole at 3 courses, 8 totals, 4 clubs
const TYPICAL_ROUNDS = [
  { c: 'encanto', on: '2026-03-08', score: 95, dog: 4.1 },
  { c: 'papago', on: '2026-03-22', score: 92, dog: 4.8 },
  { c: 'kenmac', on: '2026-04-12', score: 94, dog: 4.4 },
  { c: 'papago', on: '2026-05-03', score: 88, hbh: true, specials: { 1: 3 }, dog: 6.0 },
  { c: 'grayhawk', on: '2026-05-17', score: 90, dog: 5.2 },
  { c: 'encanto', on: '2026-06-14', score: 89, dog: 5.0 },
  { c: 'kenmac', on: '2026-07-05', score: 86, hbh: true, specials: { 13: 4 }, dog: 6.2 },
  { c: 'papago', on: '2026-08-09', score: 87, dog: 5.9 },
  { c: 'grayhawk', on: '2026-09-13', score: 80, dog: 6.3 },
  { c: 'encanto', on: '2026-10-18', score: 82, hbh: true, dog: 6.4 },
  { c: 'papago', on: '2026-11-15', score: 85, dog: 6.1 },
]
const TYPICAL_SERIES = [
  { on: '2026-05-03', index: 16.1 }, { on: '2026-06-14', index: 15.4 }, { on: '2026-07-05', index: 14.9 },
  { on: '2026-08-09', index: 14.6 }, { on: '2026-09-13', index: 14.0 }, { on: '2026-10-18', index: 14.2 },
  { on: '2026-11-15', index: 14.0 },
]

// rich: 40 hole-by-hole rounds, 9 clubs (Kierland has 2 course ids), 3 states + abroad
const RICH_ROUNDS = [
  { c: 'papago', on: '2026-02-07', score: 45, hbh: true, holes: 9, dog: 5.1 },
  { c: 'encanto', on: '2026-02-21', score: 44, hbh: true, holes: 9, specials: { 3: 2 }, dog: 5.8 },
  { c: 'kenmac', on: '2026-03-01', score: 88, hbh: true, specials: { 8: 4 }, dog: 6.0 },
  { c: 'papago', on: '2026-03-14', score: 86, hbh: true, specials: { 4: 4 }, dog: 6.4 },
  { c: 'kierlandIA', on: '2026-03-28', score: 46, hbh: true, holes: 9, dog: 4.9 },
  { c: 'encanto', on: '2026-04-04', score: 85, hbh: true, dog: 6.1 },
  { c: 'torrey', on: '2026-04-11', score: 84, hbh: true, specials: { 2: 3 }, dog: 6.9 },
  { c: 'torrey', on: '2026-04-12', score: 79, hbh: true, specials: { 4: 4, 13: 4 }, dog: 8.6, badges: ['broke_80', 'personal_best'] },
  { c: 'rancho', on: '2026-04-25', score: 44, hbh: true, holes: 9, dog: 5.5 },
  { c: 'papago', on: '2026-05-02', score: 85, hbh: true, specials: { 7: 1 }, dog: 7.2, badges: ['hole_in_one'] },
  { c: 'kierlandAM', on: '2026-05-09', score: 87, hbh: true, dog: 6.0 },
  { c: 'kenmac', on: '2026-05-23', score: 45, hbh: true, holes: 9, dog: 5.0 },
  { c: 'encanto', on: '2026-06-06', score: 43, hbh: true, holes: 9, back: true, dog: 5.9 },
  { c: 'papago', on: '2026-06-13', score: 44, hbh: true, holes: 9, specials: { 1: 3 }, dog: 6.2 },
  { c: 'kierlandIA', on: '2026-06-20', score: 86, hbh: true, specials: { 13: 4 }, dog: 6.3 },
  { c: 'rancho', on: '2026-06-27', score: 87, hbh: true, dog: 5.8 },
  { c: 'bobbyjones', on: '2026-07-04', score: 88, hbh: true, specials: { 8: 4 }, dog: 5.6 },
  { c: 'winterpark', on: '2026-07-06', score: 82, hbh: true, specials: { 3: 2, 12: 2 }, dog: 6.6 },
  { c: 'bobbyjones', on: '2026-07-08', score: 86, hbh: true, dog: 6.1 },
  { c: 'winterpark', on: '2026-07-10', score: 84, hbh: true, dog: 5.9 },
  { c: 'papago', on: '2026-07-25', score: 84, hbh: true, specials: { 15: 3 }, dog: 6.8 },
  { c: 'kenmac', on: '2026-08-01', score: 44, hbh: true, holes: 9, dog: 5.7 },
  { c: 'encanto', on: '2026-08-08', score: 84, hbh: true, dog: 6.5 },
  { c: 'kierlandIA', on: '2026-08-15', score: 45, hbh: true, holes: 9, dog: 5.3 },
  { c: 'rancho', on: '2026-08-22', score: 85, hbh: true, dog: 6.4 },
  { c: 'kierlandAM', on: '2026-08-29', score: 44, hbh: true, holes: 9, specials: { 4: 3 }, dog: 6.2 },
  { c: 'cabo', on: '2026-09-05', score: 89, hbh: true, dog: 5.3 },
  { c: 'cabo', on: '2026-09-07', score: 86, hbh: true, dog: 6.0 },
  { c: 'kenmac', on: '2026-09-19', score: 84, hbh: true, dog: 6.6 },
  { c: 'papago', on: '2026-09-26', score: 43, hbh: true, holes: 9, dog: 6.0 },
  { c: 'encanto', on: '2026-10-03', score: 44, hbh: true, holes: 9, dog: 5.6 },
  { c: 'rancho', on: '2026-10-10', score: 42, hbh: true, holes: 9, dog: 6.1 },
  { c: 'kierlandIA', on: '2026-10-17', score: 85, hbh: true, dog: 6.2 },
  { c: 'kenmac', on: '2026-10-24', score: 43, hbh: true, holes: 9, dog: 5.9 },
  { c: 'winterpark', on: '2026-10-31', score: 83, hbh: true, dog: 6.3 },
  { c: 'papago', on: '2026-11-07', score: 42, hbh: true, holes: 9, dog: 6.4 },
  { c: 'encanto', on: '2026-11-14', score: 43, hbh: true, holes: 9, dog: 5.9 },
  { c: 'kierlandAM', on: '2026-11-21', score: 84, hbh: true, dog: 6.4 },
  { c: 'bobbyjones', on: '2026-11-28', score: 43, hbh: true, holes: 9, dog: 6.0 },
  { c: 'kierlandIA', on: '2026-12-05', score: 44, hbh: true, holes: 9, dog: 5.8 },
]
const RICH_SERIES = [
  { on: '2026-03-01', index: 15.6 }, { on: '2026-03-14', index: 15.2 }, { on: '2026-04-04', index: 14.9 },
  { on: '2026-04-12', index: 14.1 }, { on: '2026-05-02', index: 13.9 }, { on: '2026-06-20', index: 13.6 },
  { on: '2026-07-06', index: 13.1 }, { on: '2026-07-25', index: 13.0 }, { on: '2026-08-08', index: 12.8 },
  { on: '2026-09-19', index: 12.7 }, { on: '2026-10-17', index: 12.5 }, { on: '2026-11-21', index: 12.4 },
]

function bigRounds() {
  const clubs = ['papago', 'encanto', 'kenmac', 'grayhawk']
  const out = []
  for (let i = 0; i < 160; i++) {
    const month = 1 + Math.floor((i * 12) / 160)
    const day = 1 + ((i * 7) % 27)
    out.push({
      c: clubs[i % 4],
      on: `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      score: 84 + ((i * 13) % 17),
      dog: 4 + ((i * 7) % 30) / 10,
    })
  }
  return out
}

function build() {
  codeSeq = 0
  const P = {}

  P.thinTotal = persona('10000001', [
    { c: 'firecliff', on: '2026-11-22', score: 97, badges: ['first_round'], dog: 4.2 },
  ], { tenure: JOINED_THIS_YEAR })

  P.thinHbh = persona('10000002', [
    { c: 'papago', on: '2026-11-08', score: 88, hbh: true, specials: { 1: 3 }, badges: ['first_round'], dog: 7.4, better: 3.1 },
  ], { tenure: { joined_on: '2026-11-01', rounds_before_year: 0 } })

  P.backfill = persona('10000003', [
    { c: 'encanto', on: '2026-10-04', score: 101, dog: 3.9 },
    { c: 'encanto', on: '2026-10-04', score: 98, dog: 4.3 },
    { c: 'encanto', on: '2026-10-04', score: 104, dog: 3.5 },
    { c: 'encanto', on: '2026-10-04', score: 99, dog: 4.1 },
  ], { tenure: { joined_on: '2026-10-05', rounds_before_year: 0 } })

  P.twoClubs = persona('10000004', [
    { c: 'papago', on: '2026-04-11', score: 102, dog: 3.8 },
    { c: 'grayhawk', on: '2026-05-16', score: 99, dog: 4.4 },
    { c: 'papago', on: '2026-06-20', score: 104, dog: 3.6 },
    { c: 'papago', on: '2026-08-15', score: 97, dog: 4.9 },
    { c: 'grayhawk', on: '2026-09-12', score: 101, dog: 4.0 },
    { c: 'papago', on: '2026-10-17', score: 98, dog: 4.6 },
  ], {
    tenure: { joined_on: '2025-09-01', rounds_before_year: 2 },
    handicap: { start: null, end: 22.6 },
    series: [{ on: '2026-10-17', index: 22.6 }],
  })

  P.typical = persona('10000005', TYPICAL_ROUNDS, { tenure: VETERAN, handicap: { start: null, end: 14.0 }, series: TYPICAL_SERIES })
  P.noUsername = { ...persona('10000005', TYPICAL_ROUNDS, { tenure: VETERAN, handicap: { start: null, end: 14.0 }, series: TYPICAL_SERIES }), username: null }

  P.lateRise = persona('10000006', TYPICAL_ROUNDS, {
    tenure: VETERAN,
    handicap: { start: 15.0, end: 14.9 },
    series: [
      { on: '2026-03-08', index: 14.6 }, { on: '2026-04-12', index: 13.1 }, { on: '2026-06-14', index: 12.0 },
      { on: '2026-08-09', index: 13.2 }, { on: '2026-10-18', index: 14.1 }, { on: '2026-11-15', index: 14.9 },
    ],
  })

  P.upIndex = persona('10000007', TYPICAL_ROUNDS, {
    tenure: VETERAN,
    handicap: { start: 12.0, end: 13.4 },
    series: [
      { on: '2026-03-22', index: 11.9 }, { on: '2026-05-03', index: 11.8 }, { on: '2026-06-14', index: 11.6 },
      { on: '2026-08-09', index: 12.4 }, { on: '2026-10-18', index: 13.0 }, { on: '2026-11-15', index: 13.4 },
    ],
  })

  P.steadyIndex = persona('10000008', TYPICAL_ROUNDS, {
    tenure: VETERAN,
    handicap: { start: 14.0, end: 14.0 },
    series: [{ on: '2026-05-03', index: 14.3 }, { on: '2026-08-09', index: 13.9 }, { on: '2026-11-15', index: 14.0 }],
  })

  P.firstBuilt = persona('10000009', [
    { c: 'encanto', on: '2026-04-18', score: 99, dog: 4.0 },
    { c: 'kenmac', on: '2026-05-09', score: 96, dog: 4.5 },
    { c: 'encanto', on: '2026-06-13', score: 101, dog: 3.9 },
    { c: 'kenmac', on: '2026-07-11', score: 95, dog: 4.8 },
    { c: 'encanto', on: '2026-08-22', score: 97, dog: 4.4 },
  ], {
    tenure: { joined_on: '2026-04-01', rounds_before_year: 0 },
    handicap: { start: null, end: 24.3 },
    series: [{ on: '2026-06-13', index: 24.3 }, { on: '2026-07-11', index: 24.3 }, { on: '2026-08-22', index: 24.3 }],
  })

  P.rich = persona('10000010', RICH_ROUNDS, {
    tenure: { joined_on: '2024-03-01', rounds_before_year: 25 },
    handicap: { start: 15.8, end: 12.4 },
    series: RICH_SERIES,
  })

  // A season of trips (founder feedback round 1): a winter week near
  // Naples, a summer at home round Boston (Harbor Field and Tidewater are
  // 1.2 miles apart), Austin in October, Orlando in November
  P.roadTrip = persona('10000019', [
    { c: 'cypress', on: '2026-02-07', score: 92, hbh: true, specials: { 3: 2 }, dog: 5.0 },
    { c: 'egret', on: '2026-02-09', score: 90, dog: 5.2 },
    { c: 'gulfpines', on: '2026-02-12', score: 94, dog: 4.6 },
    { c: 'cypress', on: '2026-02-14', score: 89, dog: 5.5 },
    { c: 'harbor', on: '2026-04-18', score: 91, hbh: true, specials: { 8: 4 }, dog: 5.1 },
    { c: 'tidewater', on: '2026-05-02', score: 88, dog: 5.9 },
    { c: 'harbor', on: '2026-05-16', score: 90, dog: 5.4 },
    { c: 'lantern', on: '2026-05-30', score: 87, hbh: true, specials: { 13: 4 }, dog: 6.1 },
    { c: 'tidewater', on: '2026-06-13', score: 86, dog: 6.3 },
    { c: 'quarry', on: '2026-06-27', score: 89, dog: 5.6 },
    { c: 'harbor', on: '2026-07-11', score: 85, hbh: true, specials: { 4: 4 }, dog: 6.6 },
    { c: 'millpond', on: '2026-07-25', score: 88, dog: 5.8 },
    { c: 'tidewater', on: '2026-08-08', score: 84, dog: 6.7 },
    { c: 'harbor', on: '2026-08-22', score: 86, dog: 6.2 },
    { c: 'lantern', on: '2026-09-05', score: 87, dog: 6.0 },
    { c: 'bluebonnet', on: '2026-10-03', score: 90, dog: 5.3 },
    { c: 'bluebonnet', on: '2026-10-04', score: 88, dog: 5.7 },
    { c: 'orangegrove', on: '2026-11-07', score: 86, hbh: true, specials: { 2: 3 }, dog: 6.4 },
    { c: 'orangegrove', on: '2026-11-08', score: 85, dog: 6.5 },
  ], {
    tenure: VETERAN,
    handicap: { start: 14.2, end: 13.1 },
    series: [{ on: '2026-04-18', index: 14.0 }, { on: '2026-07-11', index: 13.5 }, { on: '2026-11-08', index: 13.1 }],
  })

  P.richPrivate = persona('10000011', [
    ...RICH_ROUNDS,
    { c: 'coyote', on: '2026-06-01', score: 86, hbh: true, specials: { 2: 3 }, private: true, dog: 6.7 },
  ], {
    tenure: { joined_on: '2024-03-01', rounds_before_year: 25 },
    handicap: { start: 15.8, end: 12.4 },
    series: RICH_SERIES,
  })

  P.homeCourse = persona('10000012', [
    { c: 'encanto', on: '2026-04-05', score: 86, hbh: true, specials: { 2: 3 }, dog: 5.9 },
    { c: 'encanto', on: '2026-05-10', score: 84, hbh: true, specials: { 11: 3 }, dog: 6.6 },
    { c: 'encanto', on: '2026-06-14', score: 88, hbh: true, specials: { 7: 3, 16: 2 }, private: true, dog: 5.4 },
    { c: 'encanto', on: '2026-07-19', score: 85, hbh: true, specials: { 4: 3 }, dog: 6.2 },
    { c: 'papago', on: '2026-08-23', score: 91, dog: 4.9 },
  ], { tenure: VETERAN, handicap: { start: 17.2, end: 15.9 }, series: [{ on: '2026-05-10', index: 16.8 }, { on: '2026-07-19', index: 15.9 }] })

  P.mapMixed = persona('10000013', [
    { c: 'papago', on: '2026-03-07', score: 93, dog: 4.6 },
    { c: 'starrpass', on: '2026-04-18', score: 95, dog: 4.2 },
    { c: 'coyote', on: '2026-05-30', score: 92, private: true, dog: 4.9 },
    { c: 'papago', on: '2026-07-11', score: 90, dog: 5.3 },
    { c: 'dobson', on: '2026-08-29', score: 94, dog: 4.4 },
    { c: 'starrpass', on: '2026-10-10', score: 91, dog: 5.0 },
    { c: 'papago', on: '2026-11-07', score: 89, dog: 5.5 },
  ], { tenure: VETERAN, handicap: { start: 19.0, end: 18.2 }, series: [{ on: '2026-07-11', index: 18.6 }, { on: '2026-11-07', index: 18.2 }] })

  P.nineTwice = persona('10000014', [
    { c: 'winterpark', on: '2026-09-20', score: 80, hbh: true, specials: { 3: 2, 12: 2 }, dog: 6.8 },
  ], { tenure: { joined_on: '2026-09-01', rounds_before_year: 0 } })

  P.onlyNines = persona('10000015', [
    { c: 'papago', on: '2026-05-10', score: 46, holes: 9, rated: false, dog: 4.5 },
    { c: 'papago', on: '2026-06-21', score: 44, holes: 9, rated: false, dog: 5.1 },
    { c: 'papago', on: '2026-08-02', score: 48, holes: 9, rated: false, dog: 4.0 },
  ], { tenure: { joined_on: '2026-05-01', rounds_before_year: 0 }, handicap: { start: null, end: 21.0 }, series: [] })

  P.parsOnly = persona('10000016', [
    { c: 'kenmac', on: '2026-06-07', score: 98, hbh: true, specials: { 3: 3, 9: 4 }, dog: 3.9 },
    { c: 'kenmac', on: '2026-07-19', score: 101, hbh: true, specials: { 5: 4, 11: 4 }, dog: 3.6 },
    { c: 'kenmac', on: '2026-09-06', score: 95, hbh: true, specials: { 1: 4, 7: 3, 16: 3 }, dog: 4.3 },
  ], { tenure: VETERAN })

  P.allPrivate = persona('10000017', [
    { c: 'papago', on: '2026-04-04', score: 96, private: true, dog: 4.2 },
    { c: 'encanto', on: '2026-05-16', score: 93, private: true, dog: 4.6 },
    { c: 'papago', on: '2026-06-27', score: 89, hbh: true, specials: { 1: 3 }, private: true, dog: 5.8 },
    { c: 'encanto', on: '2026-08-08', score: 91, private: true, dog: 5.0 },
    { c: 'papago', on: '2026-10-03', score: 87, hbh: true, private: true, dog: 6.7 },
  ], {
    tenure: VETERAN,
    handicap: { start: 20.1, end: 18.3 },
    series: [{ on: '2026-04-04', index: 19.8 }, { on: '2026-06-27', index: 19.0 }, { on: '2026-10-03', index: 18.3 }],
  })

  P.big = persona('10000018', bigRounds(), {
    tenure: VETERAN,
    handicap: { start: 13.0, end: 12.1 },
    series: [{ on: '2026-04-01', index: 12.8 }, { on: '2026-08-01', index: 12.4 }, { on: '2026-12-01', index: 12.1 }],
  })

  P.v1Only = v1Persona({
    rounds: 8, rounds_18: 8, holes: 144, strokes: 712, courses: 3,
    avg_score_18: 89.0,
    best_round: {
      id: 'v1only-best', short_code: 'V1BEST', total_score: 84, par: 72, vs_par: 12, played_at: '2026-08-16',
      course_id: 'course-papago', course_name: 'Papago', club_name: 'Papago Golf Club', dogleg_score: 6.1, is_private: false,
    },
    best_dogleg_round: {
      id: 'v1only-best', short_code: 'V1BEST', dogleg_score: 6.1, strokes_vs_usual: 2.0, total_score: 84, holes_played: 18,
      played_at: '2026-08-16', course_id: 'course-papago', course_name: 'Papago', club_name: 'Papago Golf Club', is_private: false,
    },
    handicap: { start: 18.2, end: 16.4, change: -1.8 },
    birdies: 3,
    pars: 40,
    monthsWith: [[3, 1], [4, 2], [6, 1], [8, 2], [10, 2]],
  })

  P.v1NoBest = v1Persona({
    rounds: 3, rounds_9: 3, holes: 27, strokes: 137, courses: 1,
    best_dogleg_round: {
      id: 'v1nobest-dog', short_code: 'V1DOG', dogleg_score: 5.4, strokes_vs_usual: 1.2, total_score: 45, holes_played: 9,
      played_at: '2026-07-12', course_id: 'course-encanto', course_name: 'Encanto 18', club_name: 'Encanto Golf Course', is_private: false,
    },
    monthsWith: [[6, 1], [7, 2]],
  })

  P.v1Bare = v1Persona({
    rounds: 1, rounds_9: 0, holes: 12, strokes: 61, courses: 1,
    monthsWith: [[9, 1]],
  })

  P.v1Up = v1Persona({
    rounds: 6, rounds_18: 6, holes: 108, strokes: 540, courses: 2,
    best_round: {
      id: 'v1up-best', short_code: 'V1UP', total_score: 86, par: 72, vs_par: 14, played_at: '2026-06-06',
      course_id: 'course-encanto', course_name: 'Encanto 18', club_name: 'Encanto Golf Course', dogleg_score: 5.9, is_private: false,
    },
    handicap: { start: 12.3, end: 13.4, change: 1.1 },
    monthsWith: [[4, 1], [6, 2], [9, 2], [11, 1]],
  })

  return P
}

export const PERSONAS = build()
export const PERSONA_IDS = Object.freeze(Object.keys(PERSONAS))

export function loadPersona(id) {
  const p = PERSONAS[id]
  if (!p) throw new Error(`No persona ${id}`)
  const raw = JSON.parse(JSON.stringify(p.raw))
  return {
    recap: normalizeRecap(raw, YEAR),
    wrap: normalizeWrap(raw.wrap),
    username: p.username,
    today: p.today,
  }
}

export default PERSONAS
