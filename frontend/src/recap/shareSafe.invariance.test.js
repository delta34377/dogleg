// THE SHARE-SAFE RULE, proved (the founder, 2026-12-04): a shared output may
// only show numbers and text that a private round's DAY (moved anywhere
// within its month) or COURSE (swapped for another course, holding the
// round's own score, par, holes and hole scores fixed) cannot change; the
// handicap index is the one exception. (recap/shareSafe.js)
//
// Seeded synthetic seasons (public and private rounds, nines and 18s, a
// private best round, a private round tying the public best, every round
// private, one round, one month, nines only, more than 150 rounds, more
// than 40 clubs, a first season, no 1 January index, and the lite film
// from v1 keys alone), each built the way get_year_recap and get_year_wrap
// build them (__fixtures__/personas.js buildPersona plays the SQL's part:
// clubs and courses ranked counting private rounds, a course's hole
// lengths from its newest round, the newest 150 rounds, v1's best round the
// later of a tie, its course count, ...). For every season:
// - its private rounds are moved: each to another day of its month and to
//   another course (same pars, so the same card), and the year is built
//   again;
// - every value the rule says moves with that is fuzzed, whatever it is:
//   every round's Dogleg Score, strokes better than usual, badges and
//   same-day count; v1's weeks in a row, badges count and list, best Dogleg
//   Score round, average Dogleg Score, course count, first and last day,
//   most played course and which of a tied best round's rounds it names;
//   get_year_wrap's club and course order, their round counts (private
//   ones counted), first and last days, a course's pars and hole lengths
//   (from its newest round, private or not), and the club and course totals;
// and every shared output must be byte for byte the same
// (__fixtures__/sharedOutputs.js): the share plan of all 8 switch sets, the
// poster and the end card as drawn, the picture that stands in for the
// film's (with and without the film's data, "Your handicap" on and off:
// every path FilmView falls back on), the simpler version's picture, and
// the share text and file names. The handicap (v1's start and end, the
// series) stays as it is: it is the exception.

import { buildPersona, CLUBS, COURSES, TODAY, YEAR } from './__fixtures__/personas'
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

// Synthetic clubs for a year of more than 40 (made up, in Texas)
const P72 = COURSES.papago.pars
for (let i = 1; i <= 46; i++) {
  CLUBS[`syn${i}`] = { club_key: `club-syn-${i}`, name: `Prairie Run ${i} Golf Club`, lat: 29.5 + (i % 9) * 0.6, lng: -100 + Math.floor(i / 9) * 0.9, state: 'TX', country: 'USA' }
  COURSES[`syn${i}`] = { club: `syn${i}`, course_key: `course-syn-${i}`, course: `Prairie Run ${i}`, num_holes: 18, pars: P72, si: COURSES.papago.si, tee_yards: COURSES.papago.tee_yards.map((y) => y + i) }
}
const SYN = Array.from({ length: 46 }, (_, i) => `syn${i + 1}`)

// Courses with the same pars (a private round moved to one keeps its card)
const SAME_PARS = ['papago', 'kenmac', 'grayhawk', 'starrpass', 'firecliff', 'kierlandIA', 'kierlandAM', 'torrey', 'bobbyjones',
  'cabo', 'dobson', 'coyote', 'harbor', 'tidewater', 'lantern', 'quarry', 'millpond', 'cypress', 'egret', 'gulfpines',
  'orangegrove', 'bluebonnet']
// Public rounds also play courses with other pars, and a nine-hole course
const ANY = [...SAME_PARS, 'encanto', 'rancho', 'winterpark']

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
  const n = kind === 'one' ? 1 : kind === 'truncated' ? 152 + int(r, 14) : kind === 'manyClubs' ? 50 + int(r, 10) : 3 + int(r, 34)
  const privShare = kind === 'allPrivate' ? 1 : 0.15 + r() * 0.35
  for (let i = 0; i < n; i++) {
    const m = kind === 'oneMonth' ? 11 : kind === 'truncated' && i < 40 ? 1 + int(r, 3) : month()
    const nine = kind === 'nines' || kind === 'liteNines' || (kind !== 'tie' && kind !== 'privateBest' && r() < 0.2)
    const priv = kind === 'one' ? r() < 0.5 : r() < privShare
    const pool = kind === 'manyClubs' ? (i < 46 ? [SYN[i]] : SYN) : priv ? SAME_PARS : ANY
    add({ c: course(pool), on: dayIn(r, m), priv, holes: nine ? 9 : 18 })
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
  const opts = {
    tenure: kind === 'firstSeason' ? { joined_on: `${YEAR}-01-03`, rounds_before_year: 0 } : { joined_on: '2024-05-01', rounds_before_year: 20 },
    handicap: kind === 'noIndex' ? { start: null, end: 18.4 } : { start: 17.2 + int(r, 30) / 10, end: 15.1 + int(r, 30) / 10 },
    series: [{ on: `${YEAR}-04-12`, index: 16.6 }, { on: `${YEAR}-08-23`, index: 15.9 }],
    video: true,
  }
  return { specs, opts, lite: kind === 'lite' || kind === 'liteNines' }
}

// The same year with every private round on another day of its month and
// at another course with the same pars
function moved(specs, seed) {
  const r = rng(seed)
  return specs.map((s) => (s.private ? { ...s, on: dayIn(r, Number(s.on.slice(5, 7))), c: pick(r, SAME_PARS) } : s))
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
  const rounds = x.wrap ? x.wrap.rounds : null
  if (x.best_round) {
    // v1's best round is the later of a tie: a private round's day decides
    // whether that is the latest public round of the tie or a private one
    const tied = (rounds || []).filter((t) => t.holes === 18 && t.counts && t.score === x.best_round.total_score)
    const latestPublic = tied.filter((t) => !t.private).slice(-1)
    const can = [...latestPublic, ...tied.filter((t) => t.private)]
    const t = can.length ? pick(r, can) : null
    x.best_round = t
      ? { ...x.best_round, id: t.id, short_code: t.code, par: t.par ?? 72, vs_par: t.score - (t.par ?? 72), played_at: t.on, course_id: t.course_key, course_name: t.course, club_name: t.club, is_private: t.private }
      : { ...x.best_round, played_at: day(), course_name: 'Somewhere', vs_par: x.best_round.vs_par + int(r, 5) - 2, is_private: r() < 0.5 }
    x.best_round.dogleg_score = dec(r)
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
    }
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
  }
  return x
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
  ['nines', 61], ['nines', 62], ['firstSeason', 71], ['noIndex', 81], ['truncated', 91], ['truncated', 92],
  ['manyClubs', 101], ['manyClubs', 102], ['lite', 111], ['lite', 112], ['lite', 113], ['liteNines', 121], ['liteNines', 122],
]

describe('the share-safe rule: a private round\'s day and course, and every value they move, change no shared output', () => {
  test.each(KINDS)('%s season (seed %i)', async (kind, seed) => {
    const year = season(seed, kind)
    const pid = `5afe${String(seed).padStart(4, '0')}`
    const base = build(pid, year)
    const privates = year.specs.filter((s) => s.private).length
    // (a few switch sets drawn, all 8 planned)
    const posters = [
      { courseNames: true, map: true, handicap: true },
      { courseNames: false, map: true, handicap: false },
    ]
    const run = (raw) => sharedOutputs(raw, { username: 'alex_fairway', today: TODAY, posters })
    const want = await run(base)
    const variants = privates
      ? [
        ['moved', build(pid, { ...year, specs: moved(year.specs, seed * 7 + 1) })],
        ['fuzzed', fuzzed(base, seed * 7 + 2)],
        ['moved and fuzzed', fuzzed(build(pid, { ...year, specs: moved(year.specs, seed * 7 + 3) }), seed * 7 + 4)],
      ]
      : []
    for (const [what, raw] of variants) {
      const got = await run(raw)
      expect([what, firstDifference(want, got)]).toEqual([what, null])
    }
  }, 20000)
})

// The leaks the rule closed, with the real engine's numbers (get_year_recap
// and get_year_wrap on a local test database, synthetic golfers whose years
// differ only in one private round; recorded for the founder's decision of
// 2026-12-04). Each of these told two such years apart before.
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

  // A private round on May 3 or May 28: the public May 11 round's Dogleg
  // Score 8.1 or 8.4 (its baseline, the median of the rounds before it,
  // has the private round or not) and the year's best Dogleg Score that
  // public round's; the best round's chip, the end card's DOGLEG SCORE and
  // the stand-in's BEST DOGLEG SCORE showed it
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
})
