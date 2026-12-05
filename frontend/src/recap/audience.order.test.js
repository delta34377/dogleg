// Final pass round 2: years that differ ONLY in where or when a private round
// was played must give the same shared film, in every switch combination.
// (Final pass round 3 added the handicap chart, built the way get_year_wrap
// builds it, and a public best round's tag, a first season's and the
// badges' own; round 4 a beginner's "Personal best", a private rated
// round on 1 January and a tie between nines on different pars.)
//
// Each pair is built the way get_year_wrap builds it (buildPersona plays the
// SQL's part): clubs and courses ranked by every round, private ones
// included, and a course's hole lengths taken from its newest round, from
// whatever tees. The share film used to take its tile order, map pin order,
// skylines and yards line from that, its B2 rows, ROUND n, B4 cells and
// the end card's (since removed) season print from the rounds' date order, its hole of the year from a
// private hole's stroke index, its (since removed) best-ball card from a
// private round's score, and a private best round's milestone tag from its
// place in the year: each pair below told the shared films apart.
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

// The handicap series the way get_year_wrap builds it: one point per day
// with a rated round, private ones included, the index after that day (a
// WHS-like index here: the best 40% of the last 20 differentials, from 3
// rounds, the year's after `prior`, the differentials of earlier years),
// and v1's start (the 1 January index, or null) and end
function sqlHandicap(specs, start, prior = []) {
  const rated = specs.filter((x) => x.rated !== false && (x.holes || 18) === 18)
    .slice().sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : 0))
  const indexOf = (diffs) => {
    if (diffs.length < 3) return null
    const last = diffs.slice(-20).sort((x, y) => x - y)
    const k = Math.max(1, Math.min(8, Math.round(last.length * 0.4)))
    return Math.round((last.slice(0, k).reduce((x, y) => x + y, 0) / k) * 0.96 * 10) / 10
  }
  const series = [...new Set(rated.map((x) => x.on))]
    .map((on) => ({ on, index: indexOf([...prior, ...rated.filter((x) => x.on <= on).map((x) => x.score - 72)]) }))
    .filter((pt) => pt.index !== null)
  return { series, handicap: { start, end: series.length ? series[series.length - 1].index : null } }
}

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
  // Two public cards at Encanto; a low private 18 at Encanto or at Papago
  // (it moved the best-ball card, since removed)
  [
    'the course of a low private round',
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
  // Final pass round 3. A private rated round before, on or after a public
  // round's day in July (the map replays Jul 12): the chart had a point per
  // rated day, so July had one or two points, a different one dropped, and
  // a 'Low' could appear
  [
    'the day of a private rated round (handicap chart)',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-05`, score: 90 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 88 },
      { c: 'papago', on: `${YEAR}-06-14`, score: 86 },
      { c: 'grayhawk', on: `${YEAR}-07-12`, score: 87 },
      { c: 'kenmac', on: `${YEAR}-07-05`, score: 81, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 6 ? { ...s, on: `${YEAR}-07-19` } : s)),
    { sqlSeries: 16.4 },
  ],
  [
    'a private rated round on a public round\'s day or a week later (handicap chart)',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-05`, score: 90 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 88 },
      { c: 'grayhawk', on: `${YEAR}-07-12`, score: 87 },
      { c: 'kenmac', on: `${YEAR}-07-12`, score: 84, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 5 ? { ...s, on: `${YEAR}-07-19` } : s)),
    { sqlSeries: 16.4 },
  ],
  // A first season, no index on 1 January: the first index comes after the
  // third rated round, a private one or a public one, and the start ("Down
  // 3.1 since April") was that first index
  [
    'the day of a private rated round in the month of the first index',
    [
      { c: 'papago', on: `${YEAR}-04-01`, score: 98 },
      { c: 'grayhawk', on: `${YEAR}-04-05`, score: 96 },
      { c: 'papago', on: `${YEAR}-04-12`, score: 94 },
      { c: 'encanto', on: `${YEAR}-04-19`, score: 93 },
      { c: 'papago', on: `${YEAR}-05-03`, score: 90 },
      { c: 'grayhawk', on: `${YEAR}-06-07`, score: 89 },
      { c: 'kenmac', on: `${YEAR}-04-08`, score: 88, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 6 ? { ...s, on: `${YEAR}-04-15` } : s)),
    { tenure: FIRST_SEASON, sqlSeries: null },
  ],
  // Final pass round 4. No 1 January index (2 rated rounds the year before):
  // the first index came after a private rated round on 1 January or on 3
  // January. get_year_wrap's point for 1 January was taken for the year's
  // start (it was told from v1's start by its date), so the shared film said
  // "from 9.0 in January" with 5 points, or "from 11.0" with 4
  [
    'the day of a private rated round on 1 January, no 1 January index',
    [
      { c: 'kenmac', on: `${YEAR}-01-01`, score: 81, private: true },
      { c: 'papago', on: `${YEAR}-01-10`, score: 90 },
      { c: 'grayhawk', on: `${YEAR}-01-20`, score: 92 },
      { c: 'papago', on: `${YEAR}-03-01`, score: 89 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 91 },
      { c: 'papago', on: `${YEAR}-07-12`, score: 88 },
    ],
    (specs) => specs.map((s, i) => (i === 0 ? { ...s, on: `${YEAR}-01-03` } : s)),
    { tenure: { joined_on: `${YEAR - 1}-10-01`, rounds_before_year: 2 }, sqlSeries: null, sqlPrior: [20, 21] },
  ],
  // ... a public and a private rated round both on 1 January, or the private
  // one on 3 January
  [
    'the day of a private rated round played on 1 January with a public one',
    [
      { c: 'kenmac', on: `${YEAR}-01-01`, score: 81, private: true },
      { c: 'papago', on: `${YEAR}-01-01`, score: 90 },
      { c: 'grayhawk', on: `${YEAR}-01-20`, score: 92 },
      { c: 'papago', on: `${YEAR}-03-01`, score: 89 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 91 },
      { c: 'papago', on: `${YEAR}-07-12`, score: 88 },
    ],
    (specs) => specs.map((s, i) => (i === 0 ? { ...s, on: `${YEAR}-01-03` } : s)),
    { tenure: { joined_on: `${YEAR - 1}-10-01`, rounds_before_year: 2 }, sqlSeries: null, sqlPrior: [20, 21] },
  ],
  // ... and with a 1 January index: that day's point goes into January
  [
    'the day of a private rated round on 1 January, with a 1 January index',
    [
      { c: 'kenmac', on: `${YEAR}-01-01`, score: 81, private: true },
      { c: 'papago', on: `${YEAR}-01-10`, score: 90 },
      { c: 'grayhawk', on: `${YEAR}-01-20`, score: 92 },
      { c: 'papago', on: `${YEAR}-03-01`, score: 89 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 91 },
      { c: 'papago', on: `${YEAR}-07-12`, score: 88 },
    ],
    (specs) => specs.map((s, i) => (i === 0 ? { ...s, on: `${YEAR}-01-03` } : s)),
    { sqlSeries: 19.5, sqlPrior: [20, 21, 19, 23, 18] },
  ],
  // A first season: a PUBLIC best round, the first under 80, with 4 rounds
  // before it and a private round earlier or later in its month ("First
  // time under 80" needs 5 rounds before it, counted in date order)
  [
    'the day of a private round in a public best round\'s month (first season)',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-03-08`, score: 94 },
      { c: 'papago', on: `${YEAR}-04-05`, score: 90 },
      { c: 'encanto', on: `${YEAR}-05-03`, score: 88 },
      { c: 'papago', on: `${YEAR}-06-14`, score: 79, badges: ['broke_80', 'personal_best'] },
      { c: 'grayhawk', on: `${YEAR}-06-07`, score: 86, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 5 ? { ...s, on: `${YEAR}-06-21` } : s)),
    { tenure: FIRST_SEASON },
  ],
  // A private 78 before or after a public 76 in June: it took "First time
  // under 80" from the 76 when it came first (the badges as stats_layer.sql
  // gives them: from every round played before, private ones included)
  [
    'the day of a private round that took a public best round\'s milestone',
    [
      ...[1, 5, 9].map((d, k) => ({ c: 'papago', on: `${YEAR}-0${3 + k}-${String(d).padStart(2, '0')}`, score: 86 + k })),
      { c: 'papago', on: `${YEAR}-06-14`, score: 76, badges: ['personal_best'] },
      { c: 'grayhawk', on: `${YEAR}-06-07`, score: 78, private: true, badges: ['personal_best', 'broke_80'] },
    ],
    (specs) => specs.map((s, i) => (i === 3 ? { ...s, badges: ['personal_best', 'broke_80'] }
      : i === 4 ? { ...s, on: `${YEAR}-06-21`, badges: [] } : s)),
  ],
  // Final pass round 4. A first season whose earlier rounds were all nines:
  // a public 101 in June, the year's best 18, and a private 106 the week
  // before or after it. The engine gives "Personal best" only over an
  // earlier 18 (and there is no "First time under N" above 100), so the 101
  // got it only when the private 106 came first, which told a viewer that
  // the undated June round came before June 14
  [
    'the day of a private 18 that made a public best round a personal best (nines before)',
    [
      ...[2, 5, 8, 11, 14, 17].map((d) => ({ c: 'papago', on: `${YEAR}-02-${String(d).padStart(2, '0')}`, score: 50, holes: 9 })),
      { c: 'papago', on: `${YEAR}-06-14`, score: 101, badges: ['personal_best'] },
      { c: 'papago', on: `${YEAR}-08-01`, score: 104 },
      { c: 'papago', on: `${YEAR}-06-07`, score: 106, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 6 ? { ...s, badges: [] } : i === 8 ? { ...s, on: `${YEAR}-06-21` } : s)),
    { tenure: FIRST_SEASON },
  ],
  // A public 84 at Papago, the first round there ("Course best" needs an
  // earlier one) unless a private March round was at Papago too
  [
    'the course of a private round before a public best round ("Course best")',
    [
      { c: 'encanto', on: `${YEAR}-02-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-04-05`, score: 90 },
      { c: 'papago', on: `${YEAR}-06-14`, score: 84, badges: ['course_pr'] },
      { c: 'papago', on: `${YEAR}-03-08`, score: 95, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 2 ? { ...s, badges: [] } : i === 3 ? { ...s, c: 'encanto' } : s)),
  ],
  // A private 79 ties a public 79 in June, before or after it: v1 picks the
  // latest, so the shared best round was the public one (dated) or the
  // private one (undated)
  [
    'the day of a private round that ties the best round',
    [
      ...[1, 5, 9, 13, 17].map((d, k) => ({ c: 'papago', on: `${YEAR}-0${3 + (k % 3)}-${String(d).padStart(2, '0')}`, score: 86 + k })),
      { c: 'grayhawk', on: `${YEAR}-06-14`, score: 79 },
      { c: 'encanto', on: `${YEAR}-06-07`, score: 79, private: true, badges: ['broke_80', 'personal_best'] },
    ],
    (specs) => specs.map((s, i) => (i === 5 ? { ...s, badges: ['broke_80', 'personal_best'] }
      : i === 6 ? { ...s, on: `${YEAR}-06-21`, badges: [] } : s)),
  ],
  // Final pass round 4. A nines-only year: a private 40 on Rancho's front
  // (par 35) and a public 41 on its back (par 36) are both +5, a tie for
  // the best nine, before or after each other in May (the shared best was
  // "41, +5 to par ... on May 9" or the undated "40")
  [
    'the day of a private best nine that ties a public nine against par',
    [
      { c: 'rancho', on: `${YEAR}-04-04`, score: 46, holes: 9 },
      { c: 'rancho', on: `${YEAR}-05-09`, score: 41, holes: 9, back: true },
      { c: 'rancho', on: `${YEAR}-06-06`, score: 47, holes: 9 },
      { c: 'rancho', on: `${YEAR}-05-02`, score: 40, holes: 9, private: true },
    ],
    (specs) => specs.map((s, i) => (i === 3 ? { ...s, on: `${YEAR}-05-20` } : s)),
    { tenure: FIRST_SEASON, handicap: {}, series: [] },
  ],
  // A private round entered hole by hole or as a total (the cover's old
  // "My season, hole by hole" counted it; B2's old per-hole bars drew it)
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
  // Final pass round 5. A private card from tees whose first hole is a par
  // 5, at Papago (two public cards there) or at Ken McDonald:
  // get_year_wrap's course row is the newest full card at a course, private
  // or not, and the shared best-ball card (since removed) took its pars from
  // it ("par 5" on hole 1 only when the private round was at Papago)
  [
    'the course of a private card from other tees (a course row\'s pars)',
    [
      { c: 'papago', on: `${YEAR}-03-07`, score: 86, hbh: true, specials: { 3: 2 } },
      { c: 'papago', on: `${YEAR}-04-11`, score: 87, hbh: true, specials: { 7: 3 } },
      { c: 'grayhawk', on: `${YEAR}-05-02`, score: 90 },
      { c: 'kenmac', on: `${YEAR}-06-13`, score: 84 },
      { c: 'papago', on: `${YEAR}-07-15`, score: 89, hbh: true, private: true, teePars: [5, ...COURSES.papago.pars.slice(1)] },
    ],
    (specs) => specs.map((s, i) => (i === 4 ? { ...s, c: 'kenmac' } : s)),
  ],
  // ...and Encanto's public rounds are totals (no card, and the course list
  // has no hole lengths for it): its tile got a skyline of pars only when
  // the private card was played there
  [
    'the club of a private card where the public rounds have none (a skyline of pars)',
    [
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'encanto', on: `${YEAR}-04-05`, score: 94 },
      { c: 'papago', on: `${YEAR}-05-10`, score: 90 },
      { c: 'encanto', on: `${YEAR}-06-14`, score: 93 },
      { c: 'encanto', on: `${YEAR}-07-12`, score: 91, hbh: true, private: true, teePars: COURSES.papago.pars },
    ],
    (specs) => specs.map((s, i) => (i === 4 ? { ...s, c: 'papago' } : s)),
  ],
]

// Pairs the golfer's own film no longer draws either, though their data
// differs: the courses list stopped drawing each club's holes (founder
// feedback round 2: bars of rounds), so a private round's tees at one of
// several clubs reach no frame of either film; and with B2 as towers of
// rounds and one cover line for every season, whether a private round has
// a card reaches no frame either. The pairs stay, so a beat that draws
// them again is checked; their data must still differ
const APP_DATA_ONLY = new Set(['the tees of a private round', 'whether a private round has a card'])

describe('the shared film never depends on where or when a private round was played', () => {
  test.each(PAIRS.map(([name, specs, move, opts], k) => [name, specs, move, opts, k]))('%s', async (name, specs, move, opts = {}, k) => {
    const pid = `4000000${k}`
    // (a series built from each year's own rounds, as get_year_wrap does)
    const own = (sp) => {
      if (!('sqlSeries' in opts)) return opts
      const { sqlSeries, sqlPrior, ...rest } = opts
      return { ...rest, ...sqlHandicap(sp, sqlSeries, sqlPrior) }
    }
    const a = year(pid, specs, own(specs))
    const b = year(pid, move(specs), own(move(specs)))
    // (each pair really differs in the golfer's own film, or in its data)
    const mine = (x) => (APP_DATA_ONLY.has(name) ? forAudience(x, 'app') : planFilm(forAudience(x, 'app'), { audience: 'app' }))
    expect(JSON.stringify(mine(a))).not.toBe(JSON.stringify(mine(b)))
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

  // Review of the share-safe rule, round 1: with the course list cut
  // (public courses plus private rounds over get_year_wrap's 40), a club's
  // skyline has no course row; a nine-hole course's nine (its 18 slots of
  // lengths: the nine read twice) drew "18 holes" and twice its yards
  test("a nine-hole course's skyline without its course row", () => {
    COURSES.winterpark18 = { ...COURSES.papago, club: 'winterpark', course_key: 'course-winterpark-18', course: 'Winter Park 18' }
    const specs = [
      { c: 'winterpark', on: `${YEAR}-02-07`, score: 40, holes: 9 },
      { c: 'winterpark', on: `${YEAR}-03-14`, score: 42, holes: 9 },
      { c: 'winterpark', on: `${YEAR}-05-09`, score: 41, holes: 9 },
      { c: 'winterpark18', on: `${YEAR}-04-04`, score: 90 },
    ]
    const priv = Array.from({ length: 39 }, (_, i) => ({ c: 'papago', on: `${YEAR}-${String(1 + (i % 11)).padStart(2, '0')}-${String(2 + (i % 20)).padStart(2, '0')}`, score: 95, private: true }))
    const line = (film) => planFilm(forAudience(film, 'share'), { audience: 'share' }).beats.find((x) => x.id === 'courses').data.line
    const cut = year('40000095', [...specs, ...priv])
    // (one club with public rounds, two public courses: 1 + 39 clubs, 2 + 39 courses)
    expect(forAudience(cut, 'share').clubs).toHaveLength(1)
    expect(line(cut)).toBe('9 holes · 2,791 yards')
    // the same as with its course row (38 private rounds)
    expect(line(year('40000094', [...specs, ...priv.slice(1)]))).toBe('9 holes · 2,791 yards')
    delete COURSES.winterpark18
  })

  // Final pass round 5 (it pinned the best-ball card's pars too, a card
  // since removed)
  test("the best round's card has its own pars, and a skyline never the course row's pars", () => {
    const P5 = [5, ...COURSES.papago.pars.slice(1)]
    const film = year('40000097', [
      { c: 'papago', on: `${YEAR}-03-07`, score: 86, hbh: true, specials: { 3: 2 } },
      { c: 'papago', on: `${YEAR}-04-11`, score: 87, hbh: true, specials: { 7: 3 } },
      { c: 'encanto', on: `${YEAR}-05-02`, score: 94 },
      { c: 'papago', on: `${YEAR}-07-15`, score: 89, hbh: true, private: true, teePars: P5 },
      { c: 'encanto', on: `${YEAR}-08-02`, score: 91, hbh: true, private: true },
    ])
    // The golfer's own film: Encanto's skyline from the course row's pars
    expect(film.clubs.find((c) => c.clubKey === 'club-encanto').skyline).toEqual(expect.objectContaining({ kind: 'pars' }))
    const s = forAudience(film, 'share')
    // the best round (the public 86 at Papago) with its own pars and marks,
    // never the course row's (the private round's tees: par 5 on hole 1)
    for (const [f, aud] of [[film, 'app'], [s, 'share']]) {
      const card = planFilm(f, { audience: aud }).beats.find((x) => x.id === 'best').data.card
      expect([aud, card[0].holes[0].par]).toEqual([aud, '4'])
      expect([aud, card[0].holes.some((h) => h.note)]).toEqual([aud, true])
    }
    // Encanto's public round has no card and no hole lengths: no skyline
    expect(s.clubs.find((c) => c.clubKey === 'club-encanto').skyline).toBeNull()
  })

  test('a public best round over nines: no "Personal best" with a private 18 in its month', () => {
    const nines = [2, 5, 8, 11, 14, 17].map((d) => ({ c: 'papago', on: `${YEAR}-02-${String(d).padStart(2, '0')}`, score: 50, holes: 9 }))
    const film = year('40000096', [
      ...nines,
      { c: 'papago', on: `${YEAR}-06-14`, score: 101, badges: ['personal_best'] },
      { c: 'papago', on: `${YEAR}-06-07`, score: 106, private: true },
    ], { tenure: FIRST_SEASON })
    // the golfer's own film keeps it; the shared one has no tag at all
    expect(film.best.tag).toBe('Personal best')
    expect(forAudience(film, 'share').best.tag).toBeNull()
    // a private 18 in an earlier month: since the share-safe rule a shared
    // tag is only ever what the score says (no badge), so none here either
    const may = year('40000095', [
      ...nines,
      { c: 'papago', on: `${YEAR}-06-14`, score: 101, badges: ['personal_best'] },
      { c: 'papago', on: `${YEAR}-05-07`, score: 106, private: true },
    ], { tenure: FIRST_SEASON })
    expect(may.best.tag).toBe('Personal best')
    expect(forAudience(may, 'share').best.tag).toBeNull()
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
