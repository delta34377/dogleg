// THE SHARE-SAFE RULE, proved (the founder, 2026-12-04): a shared output may
// only show numbers and text that a private round's DAY (moved anywhere
// within its month) or COURSE (swapped for another course, holding the
// round's own score, par, holes and hole scores fixed) cannot change; the
// handicap index is the one exception. (recap/shareSafe.js)
//
// Seeded synthetic seasons (public and private rounds, nines and 18s, a
// private best round, a private round tying the public best, every round
// private, one round, one month, nines only, two private nines tied on
// to-par with different pars as the best nine, more than 150 rounds, more
// than 40 clubs, a first season, a first season of 18s only (a new index
// "built from N rounds"), no 1 January index, totals only at one club (an
// end card short enough for its ROUNDS cell), every 18 past +9 (the best
// round's bogeys squared with no to-par), and the lite film from v1
// keys alone; every season has a private round), each built the
// way get_year_recap and get_year_wrap build them (__fixtures__/personas.js
// buildPersona plays the SQL's part: clubs and courses ranked counting
// private rounds, a course's hole lengths from its newest round, the newest
// 150 rounds, v1's best round the lowest counting 18 and the later of a
// tie, its course count, v1's hole counts from cards of 18 pars only, a
// nine-hole course's card read twice, ...). For every season:
// - its private rounds are mirrored within their month (the 3rd becomes
//   the 26th, so a month's private rounds come in the reverse order), and
//   moved: each to another day of its month and to
//   another course with the same par on every hole (an 18-hole course, or
//   a nine-hole course played twice when its nine is the 18's front and
//   back), which may give it another records flag (whether it "counts"
//   needs a plausible differential from the course's rating and slope),
//   and may give a public hole-by-hole 18 another one too (its holes are
//   capped by the golfer's index on its day, which counts private rounds,
//   and a differential over 150 is none; review of the rule, round 2),
//   and may make a round rated or not (whether it has a differential at
//   all: a private round's with its course, a public hole-by-hole round's
//   or a public nine's with the index on its day; round 3), and the year
//   is built again;
// - (round photos on about two rounds in three, public and private: the
//   shared photos part, and plan:CMHp with Photos off, must not change;
//   moved and fuzzed, a private round's photo is another one, or none)
// - (the shared best round's scorecard marks, bogeys too past +9 since the
//   founder's decision of 2026-12-04: they must come from its own scores
//   and pars alone, and never change either)
// - every value the rule says moves with that is fuzzed, whatever it is:
//   every round's Dogleg Score, strokes better than usual, badges and
//   same-day count, whether it is rated, and every 18's records flag,
//   public or private; v1's
//   weeks in a row, badges count and list, best Dogleg Score round,
//   average Dogleg Score and 18-hole score, course count, first and last
//   day, most played course and best round (any 18, or none: the lowest
//   counting 18); get_year_wrap's club and course order, their round
//   counts (private ones counted), first and last days, a course's pars
//   and hole lengths (from its newest round, private or not), and the club
//   and course totals; (round 7) every private round's nine_course,
//   every round's short code, every course row's private_only and the
//   names of a course played only in private rounds; and (round 8) the
//   keys of a course or club played only in private rounds;
// and every shared output must be byte for byte the same
// (__fixtures__/sharedOutputs.js): the share plan of all 8 switch sets, the
// poster and the end card as drawn, the picture that stands in for the
// film's (with and without the film's data, "Your handicap" on and off:
// every path FilmView falls back on), the simpler version's picture, and
// the share text and file names.
// The handicap is the exception (v1's start, end and change, the series,
// which rounds are rated, and so a new index's "built from N rounds": they
// all count private rounds' differentials). The moves and fuzzes above
// hold v1's handicap and the series; where they still change the share
// film's reading (only in a first season of 18s, where N counts the rated
// rounds), the outputs that show it ("Your handicap" on) are left out of
// that one comparison. And with "Your handicap" off, the handicap itself
// and everything derived from it is fuzzed (v1's start, end and change,
// the series, every round's rated flag, and the film's own reading: its
// kind, chart, start, change, low, points and N): every output with the
// switch off must stay byte for byte the same (round 3).

import { buildPersona, CLUBS, COURSES, TODAY, YEAR } from './__fixtures__/personas'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap, photoBase } from './normalizeWrap'
import { buildFilmData } from './derive'
import { forAudience } from './audience'
import { noteFor, planFilm } from './plan'
import { ALL_TOGGLES } from './__fixtures__/films'
import { installCanvasMock } from './__fixtures__/recordingCtx'
import { sharedOutputs } from './__fixtures__/sharedOutputs'

let mock
const RealImage = global.Image
beforeAll(() => {
  mock = installCanvasMock()
  // (StoryFallback's logo: never loads in jsdom; fail at once instead of
  // its 3 s wait)
  global.Image = class {
    set src(_) { setTimeout(() => this.onerror && this.onerror(), 0) }
  }
})
afterAll(() => {
  mock.restore()
  global.Image = RealImage
})

// ---- A seeded generator ---------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const int = (r, n) => Math.floor(r() * n)
const pick = (r, list) => list[int(r, list.length)]
const pad = (n) => String(n).padStart(2, '0')
const LAST_DAY = Number(TODAY.slice(8, 10))
const dayIn = (r, month) => `${YEAR}-${pad(month)}-${pad(1 + int(r, month === 12 ? LAST_DAY : 28))}`

// Synthetic clubs for a year of more than 40 (made up, in Texas), each
// with its own stroke indexes (so which courses get_year_wrap's 40 hold
// changes a hole of the year that is judged by them)
const P72 = COURSES.papago.pars
for (let i = 1; i <= 46; i++) {
  CLUBS[`syn${i}`] = { club_key: `club-syn-${i}`, name: `Prairie Run ${i} Golf Club`, lat: 29.5 + (i % 9) * 0.6, lng: -100 + Math.floor(i / 9) * 0.9, state: 'TX', country: 'USA' }
  COURSES[`syn${i}`] = {
    club: `syn${i}`, course_key: `course-syn-${i}`, course: `Prairie Run ${i}`, num_holes: 18, pars: P72,
    si: COURSES.papago.si.map((v) => ((v - 1 + i) % 18) + 1), tee_yards: COURSES.papago.tee_yards.map((y) => y + i),
  }
}
const SYN = Array.from({ length: 46 }, (_, i) => `syn${i + 1}`)

// Courses with the same par on every hole (a private round moved to one
// keeps its card): the par-72 18s, and Encanto's 18 with the nine-hole
// Winter Park, whose nine played twice is Encanto's front and back nine
const SAME_PARS = ['papago', 'kenmac', 'grayhawk', 'starrpass', 'firecliff', 'kierlandIA', 'kierlandAM', 'torrey', 'bobbyjones',
  'cabo', 'dobson', 'coyote', 'harbor', 'tidewater', 'lantern', 'quarry', 'millpond', 'cypress', 'egret', 'gulfpines',
  'orangegrove', 'bluebonnet']
const NINE_PAIR = ['encanto', 'winterpark']
const PRIVATE_POOL = [...SAME_PARS, ...NINE_PAIR]
const familyOf = (c) => (NINE_PAIR.includes(c) ? NINE_PAIR : SAME_PARS)
// Public rounds also play courses with other pars
const ANY = [...SAME_PARS, ...NINE_PAIR, 'rancho']

// One round: 18 or 9 holes, hole by hole (with birdies, now and then an
// eagle or an ace) or a total
function roundSpec(r, { c, on, priv = false, holes = 18, score = null, hbh = r() < 0.6 }) {
  const course = COURSES[c]
  const back = holes === 9 && r() < 0.3
  const slots = holes === 18 ? Array.from({ length: 18 }, (_, i) => i) : Array.from({ length: 9 }, (_, i) => i + (back ? 9 : 0))
  const parSum = slots.reduce((a, i) => a + course.pars[i], 0)
  const specials = {}
  if (hbh) {
    const k = int(r, holes === 18 ? 4 : 3)
    for (let j = 0; j < k; j++) {
      const i = pick(r, slots)
      const par = course.pars[i]
      specials[i + 1] = r() < 0.08 ? (par === 3 ? 1 : par - 2) : par - 1
    }
  }
  const under = Object.entries(specials).reduce((a, [k, v]) => a + (course.pars[k - 1] - v), 0)
  const low = parSum - under + 1
  const total = score ?? (holes === 18 ? low + 1 + int(r, 34) : low + int(r, 15))
  return { c, on, score: Math.max(total, low), holes, hbh, ...(hbh ? { specials } : {}), ...(back ? { back: true } : {}), ...(priv ? { private: true } : {}) }
}

function season(seed, kind) {
  const r = rng(seed)
  const specs = []
  const add = (o) => specs.push(roundSpec(r, o))
  const month = () => 1 + int(r, 12)
  const course = (pool = ANY) => pick(r, pool)
  const n = kind === 'one' ? 1 : kind === 'truncated' ? 152 + int(r, 14) : kind === 'manyClubs' ? 50 + int(r, 10)
    : kind === 'first18' || kind === 'totals' ? 3 + int(r, 16) : 3 + int(r, 34)
  const privShare = kind === 'allPrivate' ? 1 : 0.15 + r() * 0.35
  for (let i = 0; i < n; i++) {
    const m = kind === 'oneMonth' ? 11 : kind === 'truncated' && i < 40 ? 1 + int(r, 3) : month()
    // (a first season of 18s only: its new index is "built from N rounds")
    const nine = kind === 'nines' || kind === 'ninesTie' || kind === 'liteNines'
      || (kind !== 'tie' && kind !== 'privateBest' && kind !== 'first18' && r() < 0.2)
    // (one round: a private one, else the season would test nothing)
    const priv = kind === 'one' ? (r(), true) : r() < privShare
    // (totals only: the public rounds at one club and no card, so the end
    // card has a best round, holes and shots, and with "Your handicap" off
    // its ROUNDS cell)
    const pool = kind === 'manyClubs' ? (i < 46 ? [SYN[i]] : SYN) : priv ? PRIVATE_POOL : kind === 'totals' ? ['papago'] : ANY
    // (two private nines tied as the best nine: every other nine is +4 or
    // worse on its par of 35 or 36. Past nine: every 18 at +12 or worse,
    // mostly hole by hole, so the best round's card has its bogeys squared
    // and no to-par)
    add({
      c: course(pool), on: dayIn(r, m), priv, holes: nine ? 9 : 18,
      ...(kind === 'ninesTie' ? { score: 40 + int(r, 10) } : {}),
      ...(kind === 'totals' ? { hbh: false } : {}),
      ...(kind === 'pastNine' && !nine ? { score: 84 + int(r, 15), hbh: r() < 0.8 } : {}),
    })
  }
  if (kind === 'ninesTie') {
    // The best nine: two private nines in one month, the same to-par on
    // nines of other pars (36 at a par-72 course, 35 at Encanto or the
    // nine-hole Winter Park), so their scores differ by one: the later of
    // them was the shared hero, and its score told their days' order
    // (review of the rule, round 1). Sometimes a public nine ties them too
    const t = 1 + int(r, 3)
    const m = month()
    add({ c: course(SAME_PARS), on: dayIn(r, m), priv: true, holes: 9, score: 36 + t, hbh: false })
    add({ c: course(NINE_PAIR), on: dayIn(r, m), priv: true, holes: 9, score: 35 + t, hbh: false })
    if (r() < 0.3) add({ c: course(SAME_PARS), on: dayIn(r, month()), holes: 9, score: 36 + t, hbh: false })
  }
  if (kind === 'tie' || kind === 'privateBest') {
    // the lowest 18 of the year: a public one, and a private one that ties
    // it (or beats it), in the same month
    const best = Math.min(...specs.filter((s) => s.holes === 18).map((s) => s.score), 90) - 2
    const m = month()
    add({ c: course(SAME_PARS), on: dayIn(r, m), holes: 18, score: best, hbh: false })
    add({ c: course(SAME_PARS), on: dayIn(r, m), priv: true, holes: 18, score: kind === 'tie' ? best : best - 3, hbh: false })
  }
  if (kind === 'truncated') {
    // private rounds in the month where the newest 150 begin
    const sorted = specs.slice().sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
    const cut = sorted[sorted.length - 150].on.slice(5, 7)
    for (let k = 0; k < 3; k++) add({ c: course(SAME_PARS), on: dayIn(r, Number(cut)), priv: true, holes: 18 })
  }
  // Round photos on about two rounds in three, public and private (their
  // own draw, so the rest of the season is as before): the shared photos
  // part has only public rounds' photos, whatever a private round's day or
  // course (the photos part, 2026-12-04)
  const rp = rng(seed ^ 0x9e37)
  specs.forEach((x, i) => { if (rp() < 0.65) x.photo = `${photoBase()}inv/${seed}-${i}.jpg` })
  // Every season has a private round (one without would test nothing)
  if (!specs.some((x) => x.private)) {
    add({ c: course(kind === 'manyClubs' ? SYN : PRIVATE_POOL), on: dayIn(r, kind === 'oneMonth' ? 11 : month()), priv: true, holes: 18 })
  }
  const opts = {
    tenure: kind === 'firstSeason' || kind === 'first18' ? { joined_on: `${YEAR}-01-03`, rounds_before_year: 0 } : { joined_on: '2024-05-01', rounds_before_year: 20 },
    handicap: kind === 'noIndex' || kind === 'first18' ? { start: null, end: 18.4 } : { start: 17.2 + int(r, 30) / 10, end: 15.1 + int(r, 30) / 10 },
    series: [{ on: `${YEAR}-04-12`, index: 16.6 }, { on: `${YEAR}-08-23`, index: 15.9 }],
    video: true,
  }
  return { specs, opts, lite: kind === 'lite' || kind === 'liteNines' }
}

// The same year with every private round on another day of its month and
// at another course with the same par on every hole (an 18 or a nine-hole
// course played twice), where its 18 may or may not count for records
// (the course's rating and slope decide whether its differential is
// plausible), and so may a public hole-by-hole 18 (its holes are capped
// by the index on its day, which counts the private rounds before it). A
// round may then be rated or not (whether it has a differential at all,
// -10 to 150: a private round's with its course; a public hole-by-hole
// round's, and a public nine's, whose other nine is expected from the
// index on its day, with that index; round 3). A private round at a Texas
// course of a year of more than 40 moves to another of them (same pars).
// A private round's photo is another photo too (another day or course, a
// new URL; with a photo or without: the photos part, review round 1), so a
// private photo in any shared output shows as a difference
function moved(specs, seed) {
  const r = rng(seed)
  // (the public rounds' flags from their own draw, so the private rounds
  // move as they did before round 2, and the rated flags from theirs, so
  // both move as they did before round 3; the photos from theirs)
  const rp = rng(seed ^ 0x2b1c)
  const rr = rng(seed ^ 0x7a7e)
  const rf = rng(seed ^ 0x6f70)
  return specs.map((s, i) => {
    if (!s.private) {
      const flags = s.holes === 18 && s.hbh ? { ...s, counts: rp() < 0.5 } : s
      return s.hbh || s.holes === 9 ? { ...flags, rated: rr() < 0.5 } : flags
    }
    const family = SYN.includes(s.c) ? SYN : familyOf(s.c)
    return {
      ...s,
      on: dayIn(r, Number(s.on.slice(5, 7))),
      c: pick(r, family),
      ...(s.holes === 18 ? { counts: r() < 0.5 } : {}),
      rated: rr() < 0.5,
      photo: rf() < 0.8 ? `${photoBase()}inv/${seed}-moved-${i}.jpg` : null,
    }
  })
}

// The same year with every private round's day mirrored within its month
// (the 3rd becomes the 26th): private rounds of one month in the reverse
// order, among each other and among the public rounds, every time (a
// random move leaves two of them in the same order half the time)
function mirrored(specs) {
  return specs.map((s) => {
    if (!s.private) return s
    const m = Number(s.on.slice(5, 7))
    const d = Number(s.on.slice(8, 10))
    return { ...s, on: `${YEAR}-${pad(m)}-${pad((m === 12 ? LAST_DAY : 28) + 1 - d)}` }
  })
}

const BADGES = ['broke_70', 'broke_80', 'broke_90', 'broke_100', 'personal_best', 'course_pr', 'most_birdies', 'best_vs_par', 'rounds_milestone', 'first_round']
const dec = (r) => Math.round(r() * 100) / 10
const shuffle = (r, list) => {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = int(r, i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Every value the rule says a private round's day or course moves, made
// up (only where a private round exists: otherwise it could not move)
function fuzzed(raw, seed) {
  const r = rng(seed)
  const x = JSON.parse(JSON.stringify(raw))
  const day = () => dayIn(r, 1 + int(r, 12))
  x.longest_streak_weeks = int(r, 30)
  x.achievements_count = int(r, 40)
  x.achievements = r() < 0.3 ? [] : [{ type: pick(r, BADGES), label: '🏅 A badge', count: 1 + int(r, 3), round_id: 'x', played_at: day() }]
  x.avg_dogleg_score = r() < 0.2 ? null : dec(r)
  x.courses = int(r, 60)
  x.first_round_on = day()
  x.last_round_on = day()
  x.most_played_course = r() < 0.2 ? null : { course_id: 'course-x', course_name: 'Somewhere', club_name: 'Somewhere Golf Club', rounds: int(r, 9), best_score: 80 + int(r, 20), private_only: r() < 0.5 }
  x.avg_score_18 = r() < 0.2 ? null : 70 + int(r, 600) / 10
  const rounds = x.wrap ? x.wrap.rounds : null
  // v1's best round is the lowest counting 18 (the later of a tie), and
  // every 18's records flag can move (a private round's with its course,
  // a public hole-by-hole round's with the index on its day): any 18 of
  // the year, or none
  const eighteens = (rounds || []).filter((t) => t.holes === 18)
  if (eighteens.length) {
    const t = r() < 0.15 ? null : pick(r, eighteens)
    x.best_round = t
      ? { ...(x.best_round || {}), id: t.id, short_code: t.code, total_score: t.score, par: t.par ?? 72, vs_par: t.score - (t.par ?? 72), played_at: t.on, course_id: t.course_key, course_name: t.course, club_name: t.club, dogleg_score: dec(r), is_private: t.private }
      : null
  } else if (x.best_round) {
    x.best_round = { ...x.best_round, played_at: day(), course_name: 'Somewhere', vs_par: x.best_round.vs_par + int(r, 5) - 2, is_private: r() < 0.5, dogleg_score: dec(r) }
  }
  x.best_dogleg_round = r() < 0.2 ? null : {
    id: 'dog-x', short_code: 'DOGX', dogleg_score: dec(r), strokes_vs_usual: dec(r) - 5, total_score: 70 + int(r, 40),
    holes_played: r() < 0.5 ? 18 : 9, played_at: day(), course_id: 'course-x', course_name: 'Somewhere', club_name: 'Somewhere Golf Club', is_private: r() < 0.5,
  }
  if (x.wrap) {
    for (const t of x.wrap.rounds) {
      t.dog = r() < 0.15 ? null : dec(r)
      t.better = r() < 0.15 ? null : dec(r) - 5
      t.badges = BADGES.filter(() => r() < 0.2)
      t.same_day = 1 + int(r, 4)
      // (any 18's records flag, public or private: review of the rule,
      // round 2)
      if (t.holes === 18) t.counts = r() < 0.5
    }
    // (any round's rated flag, from its own draw so the rest is fuzzed as
    // before: round 3)
    const rr = rng(seed ^ 0x7a7e)
    for (const t of x.wrap.rounds) t.rated = rr() < 0.6
    // (a private round's photo: another photo, or none; from its own draw
    // too. The photos part, review round 1)
    const rf = rng(seed ^ 0x6f70)
    x.wrap.rounds.forEach((t, i) => {
      if (!t.private) return
      if (rf() < 0.8) t.photo = `${photoBase()}inv/${seed}-fuzzed-${i}.jpg`
      else delete t.photo
    })
    x.wrap.clubs = shuffle(r, x.wrap.clubs).map((c) => ({ ...c, rounds: c.public_rounds + int(r, 4), first_on: day(), last_on: day() }))
    x.wrap.clubs_total += int(r, 3)
    x.wrap.courses = shuffle(r, x.wrap.courses).map((c) => ({
      ...c,
      rounds: c.public_rounds + int(r, 4),
      best: 70 + int(r, 30),
      last_on: day(),
      pars: c.pars ? c.pars.map(() => 3 + int(r, 3)) : null,
      tee_yards: r() < 0.3 ? null : Array.from({ length: 18 }, () => 100 + int(r, 500)),
    }))
    x.wrap.courses_total += int(r, 3)
    // The rows the field inventory gained in round 7 of the review
    // (docs/share_safe_inventory.md): every private round's nine_course,
    // which its course decides (a nine played twice or an 18 with the same
    // pars), and what nothing shared reads: every round's short code, every
    // course row's private_only, and the names of a course played only in
    // private rounds (from their own draw, so the rest is fuzzed as before)
    const rn = rng(seed ^ 0x9c0e)
    for (const t of x.wrap.rounds) {
      if (t.private) t.nine_course = rn() < 0.5
      t.code = rn() < 0.2 ? null : `Z${int(rn, 1000000)}`
    }
    x.wrap.courses = x.wrap.courses.map((c) => ({
      ...c,
      private_only: rn() < 0.5,
      ...(c.public_rounds > 0 ? {} : { course: `Somewhere ${int(rn, 99)}`, club: rn() < 0.3 ? null : 'Somewhere Golf Club' }),
    }))
    // Round 8: the keys of a course or club played only in private rounds,
    // which are that private course or club (a custom course's key is its
    // club and course name), as another course's or club's: renamed in
    // every round, course row and club row that has them (from their own
    // draw)
    const rk = rng(seed ^ 0x6b3d)
    const keys = new Map()
    x.wrap.courses.forEach((c, i) => {
      if (!(c.public_rounds > 0) && c.course_key && !keys.has(c.course_key)) keys.set(c.course_key, `name:somewhere ${int(rk, 1000)}-${i}|${int(rk, 99)}`)
    })
    x.wrap.clubs.forEach((c, i) => {
      if (!(c.public_rounds > 0) && c.club_key && !keys.has(c.club_key)) keys.set(c.club_key, `course:name:elsewhere ${int(rk, 1000)}-${i}`)
    })
    const rekey = (k) => (keys.has(k) ? keys.get(k) : k)
    for (const t of x.wrap.rounds) {
      t.course_key = rekey(t.course_key)
      t.club_key = rekey(t.club_key)
    }
    x.wrap.courses = x.wrap.courses.map((c) => ({ ...c, course_key: rekey(c.course_key), club_key: rekey(c.club_key) }))
    x.wrap.clubs = x.wrap.clubs.map((c) => ({ ...c, club_key: rekey(c.club_key) }))
  }
  return x
}

// The handicap and what it is made from, made up ("Your handicap" off:
// round 3): v1's start, end and change (any of them missing), the series
// (any days of the year, a point on 1 January or not), and every round's
// rated flag
const idx = (r) => Math.round((r() * 42 - 2) * 10) / 10
function handicapFuzzed(raw, seed) {
  const r = rng(seed)
  const x = JSON.parse(JSON.stringify(raw))
  const start = r() < 0.3 ? null : idx(r)
  const end = r() < 0.15 ? null : idx(r)
  x.handicap = { start, end, change: start !== null && end !== null && r() < 0.8 ? Math.round((end - start) * 10) / 10 : null }
  if (x.wrap) {
    const days = Array.from({ length: int(r, 16) }, () => (r() < 0.1 ? `${YEAR}-01-01` : dayIn(r, 1 + int(r, 12)))).sort()
    x.wrap.handicap_series = [...new Set(days)].map((on) => ({ on, index: idx(r) }))
    for (const t of x.wrap.rounds) t.rated = r() < 0.6
  }
  return x
}

// The film's own reading of the handicap, made up, every field of it
// (derive.js deriveHandicap: kind, chart, start, end, change, the month,
// low, the points, and a new index's "built from N rounds"), in the film
// and in its lite twin (a year of more than 150 rounds shares that)
function readingFuzzed(film, seed) {
  const r = rng(seed)
  const reading = () => {
    const end = idx(r)
    const kind = pick(r, ['down', 'up', 'steady', 'first'])
    const start = kind === 'first' && r() < 0.5 ? null : idx(r)
    const days = Array.from({ length: int(r, 12) }, () => dayIn(r, 1 + int(r, 12))).sort()
    const series = [
      ...(start !== null ? [{ on: `${YEAR}-01-01`, index: start, start: true }] : []),
      ...days.map((on) => ({ on, index: idx(r) })),
      { on: TODAY, index: end },
    ]
    const low = Math.min(...series.map((p) => p.index))
    const built = r() < 0.3 ? null : 3 + int(r, 18)
    return {
      kind,
      chart: (kind === 'down' || kind === 'up') && series.length >= 2 && r() < 0.8,
      series,
      start: start ?? series[0].index,
      end,
      delta: Math.round(r() * 90) / 10,
      sinceMonth: 1 + int(r, 12),
      low,
      lowOn: series.find((p) => p.index === low).on,
      showLow: r() < 0.5,
      firstRounds: kind === 'first' ? built : null,
      builtFrom: built,
    }
  }
  const out = { ...film, handicap: film.handicap?.end === null && r() < 0.5 ? film.handicap : reading() }
  if (film.liteTwin) out.liteTwin = { ...film.liteTwin, handicap: reading() }
  return out
}

// The outputs that can show the handicap (the rule's exception), by the
// reading they show: the film's, with "Your handicap" on (the share plans,
// posters and end cards of switch sets with H, and the stand-in picture
// made with the film's data), and v1's own (the stand-in made before the
// film's data, and the simpler version's picture, which has no switch)
const filmHandicapShown = (k) => /^(plan|poster|end):..H/.test(k) || k === 'standIn:on'
const v1HandicapShown = (k) => k === 'standIn:noData' || k === 'simpler'
const keep = (out, drop) => Object.fromEntries(Object.entries(out).filter(([k]) => !drop(k)))
// Every output with "Your handicap" off: the share plans, posters and end
// cards of switch sets with h, the stand-in picture with it off, and the
// share text and file names
const switchedOff = (out) => keep(out, (k) => filmHandicapShown(k) || v1HandicapShown(k))

// The share film's reading of the handicap ("Your handicap" on)
function shareReading(raw) {
  const copy = JSON.parse(JSON.stringify(raw))
  const recap = normalizeRecap(copy, copy.year)
  const film = buildFilmData({ recap, wrap: copy.wrap ? normalizeWrap(copy.wrap) : null, username: 'alex_fairway', today: TODAY })
  return JSON.stringify(forAudience(film, 'share').handicap)
}

function build(pid, { specs, opts, lite }) {
  const p = buildPersona(pid, specs, opts)
  const raw = p.raw
  if (lite) delete raw.wrap
  return raw
}

// The first output that differs, and where
function firstDifference(a, b) {
  for (const key of Object.keys(a)) {
    if (a[key] === b[key]) continue
    const x = a[key]
    const y = b[key] || ''
    let i = 0
    while (i < x.length && x[i] === y[i]) i++
    return `${key} differs at ${i}: ...${x.slice(Math.max(0, i - 120), i + 80)}... vs ...${y.slice(Math.max(0, i - 120), i + 80)}...`
  }
  return Object.keys(b).length === Object.keys(a).length ? null : 'different outputs'
}

const KINDS = [
  ['mixed', 1], ['mixed', 2], ['mixed', 3], ['mixed', 4], ['mixed', 5], ['mixed', 6], ['mixed', 7], ['mixed', 8],
  ['mixed', 9], ['mixed', 10], ['mixed', 14], ['mixed', 15], ['mixed', 16], ['mixed', 17],
  ['tie', 11], ['tie', 12], ['tie', 13], ['tie', 18], ['tie', 19], ['privateBest', 21], ['privateBest', 22], ['privateBest', 23],
  ['allPrivate', 31], ['allPrivate', 32], ['one', 41], ['one', 42], ['one', 43], ['one', 44], ['oneMonth', 51], ['oneMonth', 52],
  ['nines', 61], ['nines', 62], ['ninesTie', 63], ['ninesTie', 64], ['ninesTie', 65], ['ninesTie', 66], ['firstSeason', 71], ['first18', 72], ['first18', 73], ['first18', 74], ['noIndex', 81], ['totals', 82], ['totals', 83], ['truncated', 91], ['truncated', 92],
  ['manyClubs', 101], ['manyClubs', 102], ['lite', 111], ['lite', 112], ['lite', 113], ['liteNines', 121], ['liteNines', 122],
  ['pastNine', 131], ['pastNine', 132], ['pastNine', 133], ['pastNine', 134],
]

describe('the share-safe rule: a private round\'s day and course, and every value they move, change no shared output', () => {
  // (the seasons whose shared film has the photos part: the rule must hold
  // for it in plenty of them)
  const withPhotos = new Set()
  afterAll(() => expect(withPhotos.size).toBeGreaterThanOrEqual(20))
  // (and the seasons whose shared best round has its bogeys squared with
  // its to-par hidden, past +9)
  const squaresPastNine = new Set()
  afterAll(() => expect(squaresPastNine.size).toBeGreaterThanOrEqual(3))
  test.each(KINDS)('%s season (seed %i)', async (kind, seed) => {
    const year = season(seed, kind)
    const pid = `5afe${String(seed).padStart(4, '0')}`
    const base = build(pid, year)
    const privates = year.specs.filter((s) => s.private).length
    expect(privates).toBeGreaterThan(0)
    // (a few switch sets drawn, all 8 planned)
    const posters = [
      { courseNames: true, map: true, handicap: true },
      { courseNames: false, map: true, handicap: false },
    ]
    const run = (raw, patchFilm = null) => sharedOutputs(raw, { username: 'alex_fairway', today: TODAY, posters, patchFilm })
    const want = await run(base)
    if (want['plan:CMH'].includes('"id":"photos"')) withPhotos.add(`${kind}:${seed}`)
    // The best round's marks: each hole's from its own score and par on the
    // card, nothing else; its par totals only with its to-par shown
    const best = JSON.parse(want['plan:CMH']).beats.find((b) => b.id === 'best')
    const card = (best && best.data.card) || []
    const num = (v) => (v === null ? null : Number(v))
    for (const bl of card) {
      for (const h of bl.holes) expect([h.slot, h.note]).toEqual([h.slot, noteFor(num(h.score), num(h.par), 'marks')])
      expect(bl.parTotal === null || best.data.toPar !== null).toBe(true)
    }
    const squared = card.some((bl) => bl.holes.some((h) => h.note === 'square' || h.note === 'double-square'))
    if (squared && best.data.toPar === null) squaresPastNine.add(`${kind}:${seed}`)
    const reading = shareReading(base)
    const movedFuzzed = fuzzed(build(pid, { ...year, specs: moved(year.specs, seed * 7 + 3) }), seed * 7 + 4)
    const variants = [
      ['mirrored', build(pid, { ...year, specs: mirrored(year.specs) })],
      ['moved', build(pid, { ...year, specs: moved(year.specs, seed * 7 + 1) })],
      ['fuzzed', fuzzed(base, seed * 7 + 2)],
      ['moved and fuzzed', movedFuzzed],
    ]
    for (const [what, raw] of variants) {
      const got = await run(raw)
      // (the share film's handicap reads otherwise only in a first season
      // of 18s, whose new index is "built from N rounds", N its rated
      // rounds: the exception, so the outputs with "Your handicap" on are
      // left out of this one comparison)
      const exception = shareReading(raw) !== reading
      expect([what, exception && !/^first/.test(kind)]).toEqual([what, false])
      const shown = exception ? (out) => keep(out, filmHandicapShown) : (out) => out
      expect([what, firstDifference(shown(want), shown(got))]).toEqual([what, null])
    }
    // "Your handicap" off: the handicap and everything derived from it
    // fuzzed, the film's own reading of it too, and every output with the
    // switch off stays the same (round 3)
    const off = switchedOff(want)
    expect(Object.keys(off)).toHaveLength(4 + 1 + 1 + 1 + 1)
    const offVariants = [
      ['handicap fuzzed', () => run(handicapFuzzed(base, seed * 7 + 5))],
      ['moved, fuzzed and handicap fuzzed', () => run(handicapFuzzed(movedFuzzed, seed * 7 + 6))],
      ['the film\'s reading fuzzed', () => run(base, (film) => readingFuzzed(film, seed * 7 + 7))],
      ['moved, fuzzed and the film\'s reading fuzzed', () => run(movedFuzzed, (film) => readingFuzzed(film, seed * 7 + 8))],
    ]
    for (const [what, get] of offVariants) {
      expect([what, firstDifference(off, switchedOff(await get()))]).toEqual([what, null])
    }
  }, 20000)
})

// The leaks the rule closed, with the real engine's numbers (get_year_recap
// and get_year_wrap on a local test database, synthetic golfers whose years
// differ only in one private round; recorded for the founder's decision of
// 2026-12-04). Each of these told two such years apart in some version of
// the code, or guards a way it could: seven differ at f1dd4a4 (before the
// rule) and on origin/master (every Dogleg Score; badges and weeks in a
// row; how many courses; the lite film's best round; a private birdie's
// hole number at a nine-hole course; a private round's records flag;
// get_year_wrap's 40 courses), one differed after the rule's round 0 (two
// private nines tied on to-par), one after its round 1 (a public round's
// records flag, moved by a private round's day or course), and three are
// guards that none of origin/master, f1dd4a4, cf3341c, 3956cdf or 047f79a
// failed (a tie with the best round, two public ties of it, a private
// round from other tees).
describe('the leaks the share-safe rule closed', () => {
  const specs = (privOn, privCourse) => [
    { c: 'papago', on: `${YEAR}-03-01`, score: 95, hbh: true, specials: { 3: 2 } },
    { c: 'papago', on: `${YEAR}-05-04`, score: 92 },
    { c: 'grayhawk', on: `${YEAR}-05-11`, score: 89, hbh: true, specials: { 2: 3 } },
    { c: 'papago', on: `${YEAR}-05-25`, score: 91 },
    { c: 'grayhawk', on: `${YEAR}-12-01`, score: 93 },
    { c: privCourse, on: privOn, score: 94, private: true },
  ]
  const OPTS = { tenure: { joined_on: '2024-04-01', rounds_before_year: 5 }, handicap: { start: 19.6, end: 15.0 } }
  const same = async (a, b) => {
    const run = (raw) => sharedOutputs(raw, { username: 'alex_fairway', today: TODAY, posters: [{ courseNames: true, map: true, handicap: true }] })
    expect(firstDifference(await run(a), await run(b))).toBeNull()
  }
  const yearOf = (privOn, privCourse, patch) => {
    const raw = buildPersona('5afe1eac', specs(privOn, privCourse), OPTS).raw
    patch(raw)
    return raw
  }

  // A private round on May 3 or May 28: the public May 4 round's Dogleg
  // Score 7.0 or 7.2 (its baseline, the median of the rounds before it,
  // has the private round or not; the May 11 round read 8.1 both times),
  // and the year's best Dogleg Score the private round's own, 9.7 or 9.5;
  // the best round's chip, the end card's DOGLEG SCORE and the stand-in's
  // BEST DOGLEG SCORE showed them. (The pair below gives the May 11 round
  // 8.1 or 8.4 and makes it the best: any value may move)
  test('every Dogleg Score', async () => {
    const dogs = (may11, others) => (raw) => {
      raw.wrap.rounds.forEach((r) => { r.dog = r.on === `${YEAR}-05-11` ? may11 : others })
      const best = raw.wrap.rounds.find((r) => r.on === `${YEAR}-05-11`)
      raw.best_dogleg_round = { id: best.id, short_code: best.code, dogleg_score: may11, strokes_vs_usual: 5.1, total_score: 89, holes_played: 18, played_at: best.on, course_id: best.course_key, course_name: best.course, club_name: best.club, is_private: false }
      raw.best_round = { ...raw.best_round, dogleg_score: may11 }
    }
    await same(yearOf(`${YEAR}-05-03`, 'papago', dogs(8.1, 7.0)), yearOf(`${YEAR}-05-28`, 'papago', dogs(8.4, 7.2)))
  })

  // The same private round: v1's badges 4 or 8, the public rounds' own
  // badges ([] or "personal_best", "broke_90" on May 11), weeks in a row 3
  // or 2; the stand-in's BADGES and WEEK STREAK tiles and the simpler
  // version's picture showed them
  test('badges and weeks in a row', async () => {
    const v1 = (badges, weeks, may11) => (raw) => {
      raw.achievements_count = badges
      raw.longest_streak_weeks = weeks
      raw.wrap.rounds.forEach((r) => { r.badges = r.on === `${YEAR}-05-11` ? may11 : [] })
    }
    await same(yearOf(`${YEAR}-05-03`, 'papago', v1(4, 3, [])), yearOf(`${YEAR}-05-28`, 'papago', v1(8, 2, ['personal_best', 'broke_90'])))
  })

  // A private round at a course with public rounds, or at one without: v1
  // counts 2 or 3 courses, get_year_wrap 2 or 3 clubs (one private-only);
  // the shared film's "N courses", its end card's COURSES and the
  // stand-in's line showed it
  test('how many courses', async () => {
    await same(yearOf(`${YEAR}-05-20`, 'papago', () => {}), yearOf(`${YEAR}-05-20`, 'kenmac', () => {}))
  })

  // The lite film (v1 keys only) of a year without a counting 18: its hero
  // came from best_dogleg_round, the public 8.4 on May 11 (with its course
  // and date) when the tied private 8.4 was on May 3, the private one on
  // May 28
  test('the lite film\'s best round never comes from best_dogleg_round', async () => {
    const lite = (priv) => (raw) => {
      delete raw.wrap
      raw.best_round = null
      raw.best_dogleg_round = priv
        ? { id: 'p', short_code: 'P1', dogleg_score: 8.4, strokes_vs_usual: 4, total_score: 44, holes_played: 9, played_at: `${YEAR}-05-28`, course_id: null, course_name: null, club_name: null, is_private: true }
        : { id: 'q', short_code: 'Q1', dogleg_score: 8.4, strokes_vs_usual: 4, total_score: 44, holes_played: 9, played_at: `${YEAR}-05-11`, course_id: 'course-grayhawk-raptor', course_name: 'Raptor', club_name: 'Grayhawk Golf Club', is_private: false }
    }
    await same(yearOf(`${YEAR}-05-03`, 'papago', lite(false)), yearOf(`${YEAR}-05-28`, 'papago', lite(true)))
  })

  // Founder, 2026-12-04: the best round's bogeys squared whatever its
  // score. The public May 11 89 (+17, so no to-par and no par totals) with
  // its card: its marks are its own, wherever and whenever the private
  // round was
  test("the best round's marks past +9", async () => {
    const noop = () => {}
    const a = yearOf(`${YEAR}-05-03`, 'papago', noop)
    await same(a, yearOf(`${YEAR}-05-28`, 'kenmac', noop))
    const film = buildFilmData({ recap: normalizeRecap(a, YEAR), wrap: normalizeWrap(a.wrap), username: 'alex_fairway', today: TODAY })
    const best = planFilm(forAudience(film, 'share'), { audience: 'share' }).beats.find((b) => b.id === 'best')
    expect([best.data.score, best.data.toPar]).toEqual(['89', null])
    const notes = best.data.card.flatMap((bl) => bl.holes.map((h) => h.note))
    expect(notes).toContain('circle')
    expect(notes.filter((n) => n === 'square' || n === 'double-square').length).toBeGreaterThanOrEqual(9)
    expect(best.data.card.map((bl) => bl.parTotal)).toEqual([null, null])
  })

  // A private 89 tying the public May 11 89: v1's best round is the later
  // of the two, so its to-par (a par 70 course for the private one: +19 or
  // +17) and whether it is private moved with the private round's day
  test('a tie with the best round', async () => {
    const tie = (privOn) => yearOf(privOn, 'papago', (raw) => {
      const priv = raw.wrap.rounds.find((r) => r.private)
      priv.score = 89
      const pub = raw.wrap.rounds.find((r) => r.on === `${YEAR}-05-11`)
      const later = privOn > pub.on ? priv : pub
      raw.best_round = { ...raw.best_round, id: later.id, total_score: 89, par: later.private ? 70 : 72, vs_par: later.private ? 19 : 17, played_at: later.on, is_private: later.private }
    })
    await same(tie(`${YEAR}-05-03`), tie(`${YEAR}-05-28`))
  })

  // The review of the rule, round 0 (real engine, synthetic golfers, pairs
  // that differ only in one private round's course): a private hole by
  // hole 18 at an 18-hole course, or at a nine-hole course whose nine is
  // that 18's front and back (the same 18 pars and scores). get_year_wrap
  // gives the same round but for nine_course; the shared film numbered a
  // private birdie on the 14th hole played "14" or "5" (and a private
  // round's birdies on its 3rd and 12th holes "3, 12" or "3, 3"); v1
  // (get_year_recap) counted its birdies only at the 18-hole course (a
  // card of 9 pars isn't counted), so the pictures' BIRDIES tile, the lite
  // film's birdies part and its BIRDIES cell came and went
  const nineYear = (c, specials) => buildPersona('5afe9a9e', [
    { c: 'papago', on: `${YEAR}-03-01`, score: 95 },
    { c: 'grayhawk', on: `${YEAR}-04-12`, score: 92, hbh: true, specials: { 2: 3 } },
    { c: 'papago', on: `${YEAR}-06-07`, score: 90 },
    { c, on: `${YEAR}-07-11`, score: 87, hbh: true, specials, private: true },
    { c: 'kenmac', on: `${YEAR}-09-20`, score: 93 },
  ], OPTS).raw
  test('a private birdie\'s hole number, and v1\'s birdies, at a nine-hole course played twice', async () => {
    for (const specials of [{ 14: 3 }, { 3: 2, 12: 3 }, { 3: 2, 12: 3, 13: 2 }]) {
      const at18 = nineYear('encanto', specials)
      const at9 = nineYear('winterpark', specials)
      const priv = (raw) => raw.wrap.rounds.find((r) => r.private)
      // (the same round to get_year_wrap but for its course; v1's counts differ)
      expect([priv(at18).nine_course, priv(at9).nine_course]).toEqual([false, true])
      expect(priv(at9).scores).toEqual(priv(at18).scores)
      expect(priv(at9).pars).toEqual(priv(at18).pars)
      expect(at9.birdies).toBeLessThan(at18.birdies)
      await same(at18, at9)
      // ...and the lite film (v1's numbers alone)
      const lite = (raw) => { const x = JSON.parse(JSON.stringify(raw)); delete x.wrap; return x }
      await same(lite(at18), lite(at9))
    }
  })

  // A private 18's records flag: it "counts" only with a plausible
  // differential, from its course's rating and slope. Real engine: public
  // 152 and 155, a private 148 that counted at one course (v1's best round:
  // the private 148) and not at another (the public 152); public 66 and 68,
  // a private 59 (v1's best: the private 59, or the public 66). Every
  // shared output showed which
  test('whether a private round counts for records', async () => {
    const year = (scores, privScore, counts) => buildPersona('5afec0a7', [
      { c: 'papago', on: `${YEAR}-03-01`, score: scores[0] },
      { c: 'papago', on: `${YEAR}-04-05`, score: scores[1] },
      { c: 'kenmac', on: `${YEAR}-05-03`, score: privScore, private: true, counts },
    ], OPTS).raw
    for (const [scores, priv] of [[[152, 155], 148], [[66, 68], 59]]) {
      const yes = year(scores, priv, true)
      const no = year(scores, priv, false)
      expect([yes.best_round.total_score, no.best_round.total_score]).toEqual([priv, scores[0]])
      await same(yes, no)
    }
  })

  // The review of the rule, round 2 (real engine, synthetic golfers n1, n2
  // and n3): a public round's records flag moves too. A hole-by-hole
  // round's holes are capped by the golfer's index on its day (net double
  // bogey; par + 5 before there is an index), that index counts private
  // rounds, and a differential over 150 is none, so the round doesn't
  // count. Two rated rounds in 2025 (100 and 102: no index yet), a public
  // hole-by-hole 126 (7 on every hole) on May 15 at a course of 18 par 3s
  // (par 54, slope 55, rating 52), a public 155 at a par-72 course on June
  // 20, and a private 150 at that par-72 course on May 3 (an index before
  // May 15: the 126's differential is 96.6, and it counts; v1's best round
  // is the 126) or May 28 (no index on May 15: the 126 has no
  // differential and doesn't count; v1's best is the private 150), or on
  // May 3 at a course with the same pars, slope 55 and rating 60 (the 150
  // itself has no differential, so no index on May 15 either; v1's best
  // is the public 155). The shared best round read "Best round: 126" with
  // its course, date and card, or "Best round: 150" (all 8 share plans,
  // the poster, the end card and every picture differed, "Your handicap"
  // off too). Now no round's records flag is read
  test('a public round\'s records flag, moved by a private round\'s day or course', async () => {
    CLUBS.cholla = { club_key: 'club-cholla', name: 'Cholla Flats Golf Club', lat: 33.52, lng: -111.86, state: 'AZ', country: 'USA' }
    COURSES.cholla = {
      club: 'cholla', course_key: 'course-cholla', course: 'Cholla Flats Par 3', num_holes: 18, pars: Array(18).fill(3),
      si: Array.from({ length: 18 }, (_, i) => i + 1), tee_yards: Array(18).fill(120),
    }
    // (the real engine's flags for each world; the handicap and which
    // rounds are rated are its own too, below)
    const world = { n1: ['papago', `${YEAR}-05-03`, true, true], n2: ['papago', `${YEAR}-05-28`, true, false], n3: ['grayhawk', `${YEAR}-05-03`, false, false] }
    const INDEX = { n1: 24.8, n2: 23.8, n3: 22.8 }
    const year = (w, { realHandicap = false } = {}) => {
      const [privCourse, privOn, privCounts, pubCounts] = world[w]
      const rated = (flag) => (realHandicap ? flag : true)
      return buildPersona('5afe0126', [
        { c: privCourse, on: privOn, score: 150, private: true, counts: privCounts, rated: rated(privCounts) },
        { c: 'cholla', on: `${YEAR}-05-15`, score: 126, hbh: true, card: Array(18).fill(7), counts: pubCounts, rated: rated(pubCounts) },
        { c: 'papago', on: `${YEAR}-06-20`, score: 155 },
      ], { tenure: { joined_on: '2025-08-01', rounds_before_year: 2 }, handicap: { start: null, end: realHandicap ? INDEX[w] : 24.8 } }).raw
    }
    // (v1's best round in each world, as the real engine gave it)
    const v1Best = (raw) => [raw.best_round.total_score, raw.best_round.is_private]
    expect([v1Best(year('n1')), v1Best(year('n2')), v1Best(year('n3'))]).toEqual([[126, false], [150, true], [155, false]])
    await same(year('n1'), year('n2'))
    await same(year('n1'), year('n3'))
    // ...and with the engine's own handicap (24.8, 23.8, 22.8, and which
    // rounds are rated: the exception), every output with "Your handicap"
    // off is the same too
    const off = async (raw) => {
      const out = await sharedOutputs(raw, { username: 'alex_fairway', today: TODAY, posters: [{ courseNames: true, map: true, handicap: false }] })
      return Object.fromEntries(Object.entries(out).filter(([k]) => /^(plan|poster|end):..h$/.test(k) || k === 'standIn:off' || k === 'files'))
    }
    const real = await off(year('n1', { realHandicap: true }))
    expect(Object.keys(real)).toHaveLength(4 + 1 + 1 + 1 + 1)
    for (const w of ['n2', 'n3']) expect([w, firstDifference(real, await off(year(w, { realHandicap: true })))]).toEqual([w, null])
    // (the shared best round: the public 126, with its card, in all three)
    const shared = (raw) => {
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: TODAY })
      const best = planFilm(forAudience(film, 'share'), { audience: 'share' }).beats.find((b) => b.id === 'best')
      return [best.data.score, best.caption]
    }
    expect(shared(year('n2'))).toEqual(shared(year('n1')))
    expect(shared(year('n1'))[0]).toBe('126')
  })

  // Two public rounds tie the best (88, March and June) and a private 88
  // in June comes before or after the June one: v1 names the latest of
  // them, so the shared best round followed it (a public twin that was the
  // earliest tie showed March 1 one way and June 10 the other)
  test('two public ties of the best round and a private one', async () => {
    const year = (privOn) => buildPersona('5afe7101', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 88 },
      { c: 'kenmac', on: `${YEAR}-04-12`, score: 93 },
      { c: 'grayhawk', on: `${YEAR}-06-10`, score: 88 },
      { c: 'papago', on: `${YEAR}-08-02`, score: 95 },
      { c: 'starrpass', on: privOn, score: 88, private: true },
    ], OPTS).raw
    await same(year(`${YEAR}-06-05`), year(`${YEAR}-06-20`))
  })

  // One club, and a private round there from other tees early or late in
  // May: get_year_wrap's course row takes its hole lengths from the newest
  // round there, private or not ("18 holes, 6,902 yards" or "6,182")
  test('a private round from other tees at a public club', async () => {
    const tees = COURSES.papago.tee_yards.map((y) => y - 40)
    const year = (privOn) => buildPersona('5afe7ee5', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 95 },
      { c: 'papago', on: `${YEAR}-05-10`, score: 92 },
      { c: 'papago', on: privOn, score: 90, private: true, teeYards: tees },
    ], OPTS).raw
    await same(year(`${YEAR}-05-02`), year(`${YEAR}-05-28`))
  })

  // The review of the rule, round 1 (real engine, synthetic golfers n1 and
  // n2): a year of nines only, public 49, 48 and 50 on a par-36 nine
  // (March 4, April 12, August 2), a private 42 on a par-36 nine on June 15
  // and a private 41 on a par-35 nine on June 5 or June 25. Both private
  // nines are +6, the best nine; the tie went to the later of them, so the
  // shared "Best nine" (the best round part, the end card's BEST NINE and
  // the poster) read 42 one way and 41 the other. Now it goes to the lower
  // score, then the lower id, never by day
  test('two private nines tied on to-par', async () => {
    const year = (privOn) => buildPersona('5afe0909', [
      { c: 'papago', on: `${YEAR}-03-04`, score: 49, holes: 9 },
      { c: 'papago', on: `${YEAR}-04-12`, score: 48, holes: 9 },
      { c: 'kenmac', on: `${YEAR}-06-15`, score: 42, holes: 9, private: true },
      { c: 'winterpark', on: privOn, score: 41, holes: 9, private: true },
      { c: 'papago', on: `${YEAR}-08-02`, score: 50, holes: 9 },
    ], OPTS).raw
    const early = year(`${YEAR}-06-05`)
    const late = year(`${YEAR}-06-25`)
    // (the same rounds but for that one day: pars 36 and 35, both +6)
    const priv = (raw) => raw.wrap.rounds.filter((r) => r.private).map((r) => [r.score, r.par, r.holes]).sort()
    expect(priv(early)).toEqual([[41, 35, 9], [42, 36, 9]])
    expect(priv(late)).toEqual(priv(early))
    expect(early.best_round).toBeNull()
    await same(early, late)
    // ...and the shared best nine is the lower score, whichever came later
    const shared = (raw) => {
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: TODAY })
      return planFilm(forAudience(film, 'share'), { audience: 'share' }).beats.find((b) => b.id === 'best').data.score
    }
    expect([shared(early), shared(late)]).toEqual(['41', '41'])
  })

  // 40 courses with public rounds, and two private rounds at one of them or
  // at a 41st course, which then pushes the 40th out of get_year_wrap's 40
  // (ranked counting private rounds). The year's only birdie is on the
  // 40th course's hardest hole: "Birdie on the hardest hole at Mesa Draw
  // 40" or "Birdie on a 412-yard par 4"
  test('get_year_wrap\'s 40 courses', async () => {
    for (let i = 1; i <= 41; i++) {
      CLUBS[`mesa${i}`] = { club_key: `club-mesa-${i}`, name: `Mesa Draw ${i} Golf Club`, lat: 31 + (i % 7) * 0.5, lng: -104 + Math.floor(i / 7) * 0.8, state: 'NM', country: 'USA' }
      COURSES[`mesa${i}`] = { club: `mesa${i}`, course_key: `course-mesa-${String(i).padStart(2, '0')}`, course: `Mesa Draw ${i}`, num_holes: 18, pars: P72, si: COURSES.papago.si, tee_yards: COURSES.papago.tee_yards }
    }
    const year = (privCourse) => {
      const specs = []
      for (let i = 1; i <= 40; i++) {
        specs.push(i === 40
          ? { c: `mesa${i}`, on: `${YEAR}-01-05`, score: 88, hbh: true, specials: { 1: 3 } }
          : { c: `mesa${i}`, on: `${YEAR}-${pad(2 + (i % 10))}-${pad(10 + (i % 15))}`, score: 96 })
      }
      specs.push({ c: privCourse, on: `${YEAR}-11-03`, score: 97, private: true })
      specs.push({ c: privCourse, on: `${YEAR}-11-05`, score: 98, private: true })
      return buildPersona('5afe4040', specs, OPTS).raw
    }
    await same(year('mesa1'), year('mesa41'))
  })
})

// A first season of 18s only: its new index is "built from N rounds", N
// the year's rated rounds, and a private round's course decides whether
// that round is rated (a differential needs its course's rating and
// slope, and one outside -10 to 150 is none), so N is 5 or 4. That is the
// handicap, the rule's exception: with "Your handicap" on the shared
// handicap part says either. With it off, every output is the same
// (review of the rule, round 3: no test changed a rated flag before)
describe('the handicap, the rule\'s one exception', () => {
  test('a new index\'s "built from N rounds", with "Your handicap" off', async () => {
    const year = (rated) => buildPersona('5afe0b17', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 95 },
      { c: 'grayhawk', on: `${YEAR}-04-12`, score: 92 },
      { c: 'papago', on: `${YEAR}-06-07`, score: 90 },
      { c: 'kenmac', on: `${YEAR}-07-11`, score: 88, private: true, rated },
      { c: 'papago', on: `${YEAR}-09-20`, score: 93 },
    ], { tenure: { joined_on: `${YEAR}-01-03`, rounds_before_year: 0 }, handicap: { start: null, end: 21.4 } }).raw
    const built = (raw) => {
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: TODAY })
      return planFilm(forAudience(film, 'share'), { audience: 'share' }).beats.find((b) => b.id === 'handicap').facts.filter((f) => f.startsWith('built:'))
    }
    expect([built(year(true)), built(year(false))]).toEqual([['built:5'], ['built:4']])
    const off = async (raw) => switchedOff(await sharedOutputs(raw, { username: 'alex_fairway', today: TODAY, posters: [{ courseNames: true, map: true, handicap: false }] }))
    const a = await off(year(true))
    expect(Object.keys(a)).toHaveLength(4 + 1 + 1 + 1 + 1)
    expect(firstDifference(a, await off(year(false)))).toBeNull()
  })
})

// The boundary's own guard (shareSafe.js bareLite): a year of more than 150
// rounds shares its lite twin made from v1's numbers; without one (which
// buildFilmData always makes) the share keeps nothing from get_year_wrap's
// newest 150 rounds, which move with a private round's day
describe('a year of more than 150 rounds without its lite twin', () => {
  test('shares nothing a private round\'s day moves', () => {
    const year = (privOn) => {
      const specs = []
      for (let m = 1; m <= 12; m++) {
        for (let d = 2; d <= 28 && specs.length < 156; d += 2) specs.push({ c: 'papago', on: `${YEAR}-${pad(m)}-${pad(d)}`, score: 84 + (specs.length % 15), hbh: d % 6 === 0, specials: { 3: 2 } })
      }
      specs.push({ c: 'kenmac', on: privOn, score: 82, private: true, hbh: true, specials: { 1: 3 } })
      const raw = JSON.parse(JSON.stringify(buildPersona('5afeb16b', specs, { tenure: { joined_on: '2024-04-01', rounds_before_year: 5 }, handicap: { start: 19.6, end: 15.0 } }).raw))
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: TODAY })
      expect(film.truncated).toBe(true)
      return { ...film, liteTwin: undefined }
    }
    const plans = (film) => ALL_TOGGLES.map((t) => JSON.stringify(planFilm(forAudience(film, 'share', t), { audience: 'share' }).beats
      .map((b) => [b.id, b.variant, b.caption, b.data])))
    // (the private round inside the newest 150, or outside them)
    const a = year(`${YEAR}-01-01`)
    const b = year(`${YEAR}-01-29`)
    expect(a.rounds.some((r) => r.private)).toBe(false)
    expect(b.rounds.some((r) => r.private)).toBe(true)
    expect(plans(b)).toEqual(plans(a))
    const share = forAudience(a, 'share')
    expect([share.lite, share.best, share.holes.counts, share.monthRounds.every((n) => n === 0), share.handicap.kind])
      .toEqual([true, null, { birdies: 0, eagles: 0, aces: 0, pars: 0 }, true, null])
  })
})
