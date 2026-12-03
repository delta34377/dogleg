// Final pass round 2: years that differ ONLY in where or when a private round
// was played must give the same shared film, in every switch combination.
//
// Each pair is built the way get_year_wrap builds it (buildPersona plays the
// SQL's part): clubs and courses ranked by every round, private ones
// included, and a course's hole lengths taken from its newest round, from
// whatever tees. The share film used to take its tile order, map pin order,
// skylines and yards line from that, its B2 rows, ROUND n, B4 cells and
// season print from the rounds' date order, its hole of the year from a
// private hole's stroke index, its best-ball card from a private round's
// score, and a private best round's milestone tag from its place in the
// year: each pair below told the shared films apart.
import { buildPersona, COURSES, YEAR } from './__fixtures__/personas'
import { ALL_TOGGLES, TEST_FONTS } from './__fixtures__/films'
import { createRecordingCtx, installCanvasMock } from './__fixtures__/recordingCtx'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap } from './normalizeWrap'
import { buildFilmData } from './derive'
import { forAudience, shareOrder } from './audience'
import { planFilm } from './plan'
import { prepareFilm } from './film/prepare'
import { drawFilm } from './film/drawFilm'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

const VETERAN = { joined_on: '2025-06-01', rounds_before_year: 12 }
const FIRST_SEASON = { joined_on: `${YEAR}-01-02`, rounds_before_year: 0 }
const HANDICAP = { handicap: { start: 18.0, end: 16.5 }, series: [{ on: `${YEAR}-04-05`, index: 17.4 }, { on: `${YEAR}-07-12`, index: 16.5 }] }

function filmOf(p) {
  const raw = JSON.parse(JSON.stringify(p.raw))
  return buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
}

const year = (pid, specs, opts = {}) => filmOf(buildPersona(pid, specs, { tenure: VETERAN, ...HANDICAP, ...opts }))

// Everything the share plan says, and every canvas call drawn from it (every
// 0.25 s, and the poster frame at 3x)
async function sharedFilm(film, toggles) {
  const plan = planFilm(forAudience(film, 'share', toggles), { audience: 'share' })
  const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
  const ctx = createRecordingCtx()
  const frames = []
  for (let i = 0; i * 0.25 <= plan.total + 1e-9; i++) {
    ctx.__log.length = 0
    drawFilm(ctx, Math.min(i * 0.25, plan.total), prep, 1, () => {})
    frames.push(JSON.stringify(ctx.__log))
  }
  ctx.__log.length = 0
  drawFilm(ctx, plan.total, prep, 3, () => {})
  frames.push(JSON.stringify(ctx.__log))
  const beats = plan.beats.map((b) => ({ id: b.id, variant: b.variant, start: b.start, dur: b.dur, caption: b.caption, facts: b.facts, data: b.data }))
  return { plan: JSON.stringify({ beats, total: plan.total, signature: plan.signature }), frames, captions: plan.captions }
}

// The first difference between the two years' shared films, per switch set
async function differences(a, b) {
  const out = []
  for (const toggles of ALL_TOGGLES) {
    const x = await sharedFilm(a, toggles)
    const y = await sharedFilm(b, toggles)
    const tag = JSON.stringify(toggles)
    if (x.plan !== y.plan) {
      const caps = x.captions.map((c, i) => (c !== y.captions[i] ? `"${c}" vs "${y.captions[i]}"` : null)).filter(Boolean)
      out.push(`${tag}: plan differs${caps.length ? ` (${caps.join('; ')})` : ''}`)
      continue
    }
    const at = x.frames.findIndex((f, i) => f !== y.frames[i])
    if (at >= 0 || x.frames.length !== y.frames.length) out.push(`${tag}: frame ${at} differs`)
  }
  return out
}

// Pairs: [what moves, year A, year B]
const PAIRS = [
  // Two public clubs with 2 public rounds each; one private round at either
  [
    'the club of a private round (equal public counts)',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-05`, score: 90 },
      { c: 'grayhawk', on: `${YEAR}-04-12`, score: 91 },
      { c: 'papago', on: `${YEAR}-07-12`, score: 88, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 4 ? { ...s, c: 'grayhawk' } : s)),
  ],
  // Kierland has two courses: the public round is on Ironwood/Acacia, the
  // private ones on Acacia/Mesquite or on Ironwood/Acacia
  [
    'the course of private rounds at a two-course club',
    [
      { c: 'kierlandIA', on: `${YEAR}-03-01`, score: 92, hbh: true },
      { c: 'papago', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-12`, score: 91 },
      { c: 'kierlandAM', on: `${YEAR}-06-07`, score: 90, private: true, hbh: true },
      { c: 'kierlandAM', on: `${YEAR}-07-12`, score: 88, private: true },
    ],
    (specs) => specs.map((s, i) => (i >= 3 ? { ...s, c: 'kierlandIA' } : s)),
  ],
  // The newest round at Papago is private, from the course's tees or from
  // the back tees (get_year_wrap takes the course's hole lengths from it)
  [
    'the tees of a private round',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92, hbh: true },
      { c: 'encanto', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-12`, score: 91 },
      { c: 'papago', on: `${YEAR}-08-02`, score: 89, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 3 ? { ...s, teeYards: COURSES.papago.tee_yards.map((y) => y + 45) } : s)),
  ],
  // One club only: the yards line ("18 holes · 6,902 yards") is the tees'
  [
    'the tees of a private round, one club',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92, hbh: true },
      { c: 'papago', on: `${YEAR}-04-12`, score: 91, hbh: true },
      { c: 'papago', on: `${YEAR}-08-02`, score: 89, private: true, hbh: true },
    ],
    (specs) => specs.map((s, i) => (i === 2 ? { ...s, teeYards: COURSES.papago.tee_yards.map((y) => y + 45) } : s)),
  ],
  // A private round's day within June, before or after a public June round
  [
    'the day of a private round within its month',
    [
      { c: 'papago', on: `${YEAR}-06-03`, score: 92, hbh: true, specials: { 5: 3 } },
      { c: 'grayhawk', on: `${YEAR}-06-20`, score: 95 },
      { c: 'encanto', on: `${YEAR}-08-08`, score: 93 },
      { c: 'papago', on: `${YEAR}-09-19`, score: 90, hbh: true },
      { c: 'kenmac', on: `${YEAR}-06-10`, score: 85, private: true, hbh: true, specials: { 2: 3 } },
    ],
    (specs) => specs.map((s, i) => (i === 4 ? { ...s, on: `${YEAR}-06-25` } : s)),
  ],
  // A first December: every round in one month, so B2 has a row per round
  // (ROUND n for the private one); the map replays the public days
  [
    'the day of a private round in a one-month year',
    [
      { c: 'papago', on: `${YEAR}-12-03`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-12-10`, score: 95 },
      { c: 'encanto', on: `${YEAR}-12-06`, score: 89, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 2 ? { ...s, on: `${YEAR}-12-12` } : s)),
    { tenure: { joined_on: `${YEAR}-11-20`, rounds_before_year: 0 }, handicap: {}, series: [] },
  ],
  // Many rounds in one month (B2 rows of several rounds) and the pars rows
  [
    'the day of a private round among many in one month',
    [
      ...[2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26].map((d, k) => ({
        c: k % 2 ? 'papago' : 'kenmac', on: `${YEAR}-11-${String(d).padStart(2, '0')}`, score: 88 + (k % 5), hbh: true,
      })),
      { c: 'encanto', on: `${YEAR}-11-03`, score: 84, private: true, hbh: true },
    ],
    (specs) => specs.map((s, i) => (i === 13 ? { ...s, on: `${YEAR}-11-27` } : s)),
  ],
  // Best-ball at Encanto from two public cards; a low private 18 at Encanto
  // or at Papago
  [
    'the course of a low private round (best-ball card)',
    [
      { c: 'encanto', on: `${YEAR}-04-05`, score: 86, hbh: true, specials: { 2: 3 } },
      { c: 'encanto', on: `${YEAR}-05-10`, score: 84, hbh: true, specials: { 11: 3 } },
      { c: 'papago', on: `${YEAR}-06-21`, score: 91 },
      { c: 'encanto', on: `${YEAR}-08-02`, score: 76, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 3 ? { ...s, c: 'papago' } : s)),
  ],
  // A private birdie on the 12th, Encanto's hardest hole, or on the 12th at
  // Ken McDonald, its 3rd-hardest (the private hole's stroke index and
  // length picked the hole of the year over the public birdie on Papago's
  // 3rd-hardest)
  [
    'the course of a private birdie (hole of the year)',
    [
      { c: 'papago', on: `${YEAR}-05-03`, score: 88, hbh: true, specials: { 5: 3 } },
      { c: 'encanto', on: `${YEAR}-06-14`, score: 89, hbh: true, specials: { 12: 2 }, private: true },
      { c: 'papago', on: `${YEAR}-07-12`, score: 90 },
    ],
    (specs) => specs.map((s, i) => (i === 1 ? { ...s, c: 'kenmac' } : s)),
  ],
  // A first season: a private best round, the first under 80, early or late
  // in its month ("First time under 80" needs 5 rounds before it)
  [
    'the day of a private best round with a milestone',
    [
      ...[1, 5, 9, 13, 17, 21, 24].map((d, k) => ({ c: k % 2 ? 'papago' : 'grayhawk', on: `${YEAR}-06-${String(d).padStart(2, '0')}`, score: 86 + k })),
      { c: 'encanto', on: `${YEAR}-06-02`, score: 79, private: true, badges: ['broke_80', 'personal_best'] },
    ],
    (specs) => specs.map((s, i) => (i === 7 ? { ...s, on: `${YEAR}-06-27` } : s)),
    { tenure: FIRST_SEASON },
  ],
  // A private round entered hole by hole or as a total (the cover's "My
  // season, hole by hole" counted it)
  [
    'whether a private round has a card',
    [
      { c: 'papago', on: `${YEAR}-05-03`, score: 88, hbh: true, specials: { 5: 3 } },
      { c: 'grayhawk', on: `${YEAR}-06-14`, score: 92 },
      { c: 'papago', on: `${YEAR}-07-12`, score: 90 },
      { c: 'encanto', on: `${YEAR}-08-02`, score: 93, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 3 ? { ...s, hbh: true } : s)),
  ],
]

describe('the shared film never depends on where or when a private round was played', () => {
  test.each(PAIRS.map(([name, specs, move, opts], k) => [name, specs, move, opts, k]))('%s', async (_, specs, move, opts = {}, k) => {
    const pid = `4000000${k}`
    const a = year(pid, specs, opts)
    const b = year(pid, move(specs), opts)
    // (each pair really differs in the golfer's own film)
    expect(JSON.stringify(planFilm(forAudience(a, 'app'), { audience: 'app' })))
      .not.toBe(JSON.stringify(planFilm(forAudience(b, 'app'), { audience: 'app' })))
    expect(await differences(a, b)).toEqual([])
  }, 120000)
})

describe('shareOrder', () => {
  test('month by month: the public rounds in date order, then the private ones by id', () => {
    const r = (id, on, priv = false) => ({ id, on, month: Number(on.slice(5, 7)), private: priv })
    const rounds = [
      r('p1', `${YEAR}-06-01`), r('z', `${YEAR}-06-02`, true), r('p2', `${YEAR}-06-10`), r('a', `${YEAR}-06-20`, true),
      r('p3', `${YEAR}-06-25`), r('p4', `${YEAR}-07-01`), r('m', `${YEAR}-07-02`, true),
    ]
    expect(shareOrder(rounds).map((x) => x.id)).toEqual(['p1', 'p2', 'p3', 'a', 'z', 'p4', 'm'])
  })

  test('the app film keeps date order', () => {
    const film = year('40000099', [
      { c: 'papago', on: `${YEAR}-06-03`, score: 92 },
      { c: 'encanto', on: `${YEAR}-06-10`, score: 85, private: true },
      { c: 'grayhawk', on: `${YEAR}-06-20`, score: 95 },
    ])
    expect(film.rounds.map((x) => x.score)).toEqual([92, 85, 95])
    expect(forAudience(film, 'share').rounds.map((x) => x.score)).toEqual([92, 95, 85])
  })
})

describe('what the shared film takes from public rounds', () => {
  test("a club's skyline and the yards line are its public rounds' tees", () => {
    const back = COURSES.papago.tee_yards.map((y) => y + 45)
    const film = year('40000098', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'papago', on: `${YEAR}-04-12`, score: 91 },
      { c: 'papago', on: `${YEAR}-08-02`, score: 89, private: true, teeYards: back },
    ])
    // The golfer's own film: get_year_wrap's pick (the newest round there)
    expect(film.clubs[0].skyline.totalYards).toBe(back.reduce((x, y) => x + y, 0))
    const s = forAudience(film, 'share')
    expect(s.clubs[0].skyline).toEqual(expect.objectContaining({ kind: 'yards', values: COURSES.papago.tee_yards, totalYards: 6902 }))
    const courses = planFilm(s, { audience: 'share' }).beats.find((x) => x.id === 'courses')
    expect(courses.data.line).toBe('18 holes · 6,902 yards')
  })

  test("a private best round's tag is only what its score says", () => {
    const film = year('40000097', [
      ...[1, 5, 9, 13, 17, 21].map((d, k) => ({ c: 'papago', on: `${YEAR}-06-${String(d).padStart(2, '0')}`, score: 86 + k })),
      { c: 'encanto', on: `${YEAR}-06-27`, score: 79, private: true, badges: ['broke_80'] },
    ], { tenure: FIRST_SEASON })
    expect(film.best.tag).toBe('First time under 80')
    expect(forAudience(film, 'share').best.tag).toBe('Broke 80')
  })
})
