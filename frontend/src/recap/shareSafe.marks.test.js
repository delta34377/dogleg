// The best round's scorecard marks and the share-safe rule (founder,
// 2026-12-04: bogeys squared whatever the score; review of the change,
// round 1). Made-up seasons only. For each season, every private round is
//   - mirrored within its month (the 3rd becomes the 26th),
//   - moved to another day of its month and another course with the same
//     par on every hole,
//   - re-scored: a bogey and a double bogey trade holes within each nine,
//     so its total, front and back nine, birdies and pars stay the same
//     but the marks on its card would move,
//   - moved AND re-scored,
// and every shared output (__fixtures__/sharedOutputs.js: the plans and
// captions of all switch sets, the poster, the end card, the stand-in
// pictures, the share text) and EVERY FRAME of the share video (drawn
// every 0.1 s, five switch sets, photos loaded) must stay byte for byte
// the same. A private best round's marks are never drawn in the share
// video. (shareSafe.invariance.test.js moves and fuzzes far more; this one
// re-scores a card and compares the frames themselves.)

import { buildPersona, TODAY, YEAR } from './__fixtures__/personas'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap, photoBase } from './normalizeWrap'
import { buildFilmData } from './derive'
import { forAudience } from './audience'
import { planFilm } from './plan'
import { TEST_FONTS } from './__fixtures__/films'
import { fakePhoto } from './__fixtures__/photos'
import { createRecordingCtx, installCanvasMock } from './__fixtures__/recordingCtx'
import { sharedOutputs } from './__fixtures__/sharedOutputs'
import { prepareFilm } from './film/prepare'
import { drawFilm } from './film/drawFilm'
import { createLayerCache } from './film/layers'
import { loadPhotos } from './film/photoLoader'
import { drawNote, fillNote } from './film/notation'

jest.mock('./film/photoLoader', () => ({ ...jest.requireActual('./film/photoLoader'), loadPhotos: jest.fn() }))
jest.mock('./film/notation', () => {
  const a = jest.requireActual('./film/notation')
  return { ...a, drawNote: jest.fn(a.drawNote), fillNote: jest.fn(a.fillNote) }
})

let mock
const RealImage = global.Image
beforeAll(() => {
  mock = installCanvasMock()
  global.Image = class { set src(_) { setTimeout(() => this.onerror && this.onerror(), 0) } }
})
afterAll(() => {
  mock.restore()
  global.Image = RealImage
})
beforeEach(() => {
  loadPhotos.mockImplementation(async (items) => items.map((_, i) => (i % 2 ? fakePhoto(360, 480) : fakePhoto(480, 360))))
})

const P72 = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]
const card = (diffs) => P72.map((p, i) => p + diffs[i])
const sum = (a) => a.reduce((x, y) => x + y, 0)
const photo = (n) => `${photoBase()}review/${n}.jpg`
const SAME = ['papago', 'kenmac', 'grayhawk', 'starrpass', 'firecliff', 'torrey', 'bobbyjones', 'cabo', 'dobson', 'coyote', 'harbor']
const USER = 'alex_fairway'

// One round spec with an explicit card
const r18 = (c, on, diffs, extra = {}) => ({ c, on, score: sum(card(diffs)), hbh: true, card: card(diffs), ...extra })

// Swap the first +1 and the first +2 hole of each nine (same par count,
// same birdies, same f9 / b9, same total); a different card for sure
function rescore(diffs) {
  const d = diffs.slice()
  for (const [a, b] of [[0, 9], [9, 18]]) {
    const one = d.slice(a, b).findIndex((v) => v === 1)
    const two = d.slice(a, b).findIndex((v) => v === 2)
    if (one >= 0 && two >= 0) {
      d[a + one] = 2
      d[a + two] = 1
    }
  }
  return d
}

// Seasons: { specs, priv (the private rounds' over-par strokes by hole, by index) }
function seasons() {
  const out = {}
  // A: the public best is past +9 (+12, marks with no to-par); private
  // hole-by-hole rounds all over the year, one in the best round's month
  const aPriv = {
    3: [1, 2, 0, 1, 0, 3, 1, 0, 2, 1, 0, 2, 1, 1, 0, 2, 0, 1],
    4: [2, 1, 1, 0, 2, 1, 0, 1, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2],
    5: [1, 1, 2, 0, 1, 2, 2, 1, 0, 1, 2, 1, 1, 0, 2, 1, 1, 1],
  }
  out.publicBestPastNine = {
    specs: [
      r18('kenmac', `${YEAR}-06-14`, [1, 1, 0, 2, 0, 1, 1, 0, 1, 0, 2, 1, 0, 1, 0, 1, 0, 0], { photo: photo('a0') }),
      { c: 'papago', on: `${YEAR}-03-08`, score: 90, hbh: true, photo: photo('a1') },
      { c: 'grayhawk', on: `${YEAR}-09-20`, score: 92, hbh: false, photo: photo('a2') },
      r18('starrpass', `${YEAR}-06-03`, aPriv[3], { private: true, photo: photo('a3') }),
      r18('cabo', `${YEAR}-06-27`, aPriv[4], { private: true, photo: photo('a4') }),
      r18('torrey', `${YEAR}-10-05`, aPriv[5], { private: true }),
      { c: 'firecliff', on: `${YEAR}-11-02`, score: 88, hbh: true, photo: photo('a6') },
    ],
    priv: aPriv,
  }
  // B: the best round is PRIVATE and hole by hole (+10, a birdie, bogeys
  // and doubles): the share has its score only, never its card or marks
  const bPriv = {
    0: [1, 0, -1, 1, 2, 0, 1, 0, 1, 0, 1, 2, 0, 1, 0, 0, 1, 0],
    4: [2, 1, 1, 0, 2, 1, 0, 1, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2],
  }
  out.privateBestCard = {
    specs: [
      r18('papago', `${YEAR}-05-10`, bPriv[0], { private: true, photo: photo('b0') }),
      { c: 'kenmac', on: `${YEAR}-04-12`, score: 86, hbh: true, photo: photo('b1') },
      { c: 'grayhawk', on: `${YEAR}-05-24`, score: 88, hbh: true, photo: photo('b2') },
      { c: 'firecliff', on: `${YEAR}-08-09`, score: 91, hbh: false, photo: photo('b3') },
      r18('cabo', `${YEAR}-05-02`, bPriv[4], { private: true, photo: photo('b4') }),
    ],
    priv: bPriv,
  }
  // C: a private hole-by-hole 18 ties the public best in its month (the
  // tie goes to the public round, whose marks show)
  const cPriv = { 1: [1, 2, 0, 0, 1, 2, 1, 0, 1, 0, 2, 1, 1, 0, 1, 0, 1, 0] }
  out.tie = {
    specs: [
      r18('kenmac', `${YEAR}-07-11`, [1, 1, 0, 2, 0, 1, 1, 0, 1, 0, 2, 1, 0, 1, 1, 0, 1, 1], { photo: photo('c0') }),
      r18('cabo', `${YEAR}-07-19`, cPriv[1], { private: true, photo: photo('c1') }),
      { c: 'papago', on: `${YEAR}-02-08`, score: 90, hbh: true, photo: photo('c2') },
      { c: 'torrey', on: `${YEAR}-10-18`, score: 93, hbh: true, photo: photo('c3') },
    ],
    priv: cPriv,
  }
  return out
}

const pad = (n) => String(n).padStart(2, '0')
const lastDay = (m) => (m === 12 ? Number(TODAY.slice(8, 10)) : 28)
function mirrored(specs) {
  return specs.map((s) => {
    if (!s.private) return s
    const m = Number(s.on.slice(5, 7))
    const d = Number(s.on.slice(8, 10))
    return { ...s, on: `${YEAR}-${pad(m)}-${pad(lastDay(m) + 1 - d)}` }
  })
}
function moved(specs) {
  return specs.map((s, i) => {
    if (!s.private) return s
    const m = Number(s.on.slice(5, 7))
    const d = Number(s.on.slice(8, 10))
    const nd = ((d + 11 + i) % lastDay(m)) + 1
    const nc = SAME[(SAME.indexOf(s.c) + 3 + i) % SAME.length]
    return { ...s, on: `${YEAR}-${pad(m)}-${pad(nd)}`, c: nc }
  })
}
function rescored(specs, priv) {
  return specs.map((s, i) => {
    if (!s.private || !priv[i]) return s
    const d = rescore(priv[i])
    expect(d).not.toEqual(priv[i])
    return { ...s, card: card(d), score: sum(card(d)) }
  })
}

const OPTS = {
  tenure: { joined_on: '2024-05-01', rounds_before_year: 20 },
  handicap: { start: 17.4, end: 15.9 },
  series: [{ on: `${YEAR}-04-12`, index: 16.6 }, { on: `${YEAR}-08-23`, index: 15.9 }],
  video: true,
}
const rawOf = (pid, specs) => buildPersona(pid, specs, OPTS).raw

function filmOf(raw) {
  const copy = JSON.parse(JSON.stringify(raw))
  return buildFilmData({ recap: normalizeRecap(copy, copy.year), wrap: normalizeWrap(copy.wrap), username: USER, today: TODAY })
}

const SWITCHES = [
  { courseNames: true, map: true, handicap: true, photos: true },
  { courseNames: false, map: true, handicap: true, photos: true },
  { courseNames: true, map: false, handicap: false, photos: true },
  { courseNames: false, map: false, handicap: false, photos: true },
  { courseNames: true, map: true, handicap: true, photos: false },
]

// Every frame of the share video, every 0.1 s, for each switch set; and
// how many mark calls the drawing made
async function shareFrames(raw) {
  const film = filmOf(raw)
  const out = {}
  let marks = 0
  for (const t of SWITCHES) {
    const plan = planFilm(forAudience(film, 'share', t), { audience: 'share' })
    const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: createLayerCache(3) })
    const ctx = createRecordingCtx()
    drawNote.mockClear()
    fillNote.mockClear()
    const frames = []
    for (let i = 0; i * 0.1 <= plan.total + 1e-9; i++) {
      ctx.__log.length = 0
      const errs = []
      drawFilm(ctx, Math.min(i * 0.1, plan.total), prep, 1, (id, e) => errs.push(`${id}:${e && e.message}`))
      expect(errs).toEqual([])
      frames.push(JSON.stringify(ctx.__log))
    }
    marks += drawNote.mock.calls.length + fillNote.mock.calls.length
    out[JSON.stringify(t)] = { frames, ids: plan.beats.map((b) => b.id).join(','), total: plan.total }
  }
  return { out, marks }
}

function firstFrameDiff(a, b) {
  for (const k of Object.keys(a)) {
    if (a[k].ids !== b[k].ids) return `${k}: beats ${a[k].ids} vs ${b[k].ids}`
    const n = Math.max(a[k].frames.length, b[k].frames.length)
    for (let i = 0; i < n; i++) if (a[k].frames[i] !== b[k].frames[i]) return `${k}: frame at ${(i * 0.1).toFixed(1)} s`
  }
  return null
}
function firstOutputDiff(a, b) {
  for (const k of Object.keys(a)) if (a[k] !== b[k]) return k
  return Object.keys(a).length === Object.keys(b).length ? null : 'different keys'
}

// What the share film shows of the best round, and what the golfer's own
// film shows: the marks on each card by kind, the card's facts, to-par,
// par totals, course and day; whether any mark was drawn in the share
// video; the photos page's best-round line
const kinds = (card) => [...new Set((card || []).flatMap((bl) => bl.holes.map((h) => h.note)).filter(Boolean))].sort()
const bestOf = (plan) => plan.beats.find((b) => b.id === 'best')
function summary(plan, ownPlan, marks) {
  const best = bestOf(plan)
  const ph = plan.beats.find((b) => b.id === 'photos')
  return {
    marks: kinds(best.data.card),
    cardFacts: best.facts.some((f) => f.startsWith('card:')),
    toPar: best.data.toPar,
    parTotals: (best.data.card || []).map((bl) => bl.parTotal),
    courseAndDay: [best.data.course !== null, best.data.date !== null],
    marksDrawn: marks > 0,
    ownMarks: kinds(bestOf(ownPlan).data.card),
    photosBestLine: ph.data.best !== null,
    photos: ph.data.items.length,
  }
}
const ownPlanOf = (raw) => planFilm(forAudience(filmOf(raw), 'app'), { audience: 'app' })

// Public best round past +9: squares and double squares with no to-par and
// no par totals. Private best round: in the share no card, no to-par,
// course or day, not one mark (circle, square or tint) drawn in the whole
// video, and no best-round line on the photos page, while the golfer's own
// film marks that card
const PUBLIC_PAST_NINE = {
  marks: ['double-square', 'square'], cardFacts: true, toPar: null, parTotals: [null, null], courseAndDay: [true, true], marksDrawn: true, ownMarks: ['double-square', 'square'], photosBestLine: true,
}
const WANT = {
  publicBestPastNine: { ...PUBLIC_PAST_NINE, photos: 4 },
  privateBestCard: {
    marks: [], cardFacts: false, toPar: null, parTotals: [], courseAndDay: [false, false], marksDrawn: false, ownMarks: ['circle', 'double-square', 'square'], photosBestLine: false, photos: 3,
  },
  tie: { ...PUBLIC_PAST_NINE, photos: 3 },
}
// Whether re-scoring the private rounds changes the golfer's own film's
// best-round card (so a leak of it would show): where the own film's best
// round is private (in the tie, the later of the two: the private one; the
// share film's is the public one)
const OWN_CARD_RESCORED = { publicBestPastNine: false, privateBestCard: true, tie: true }

const S = seasons()
const NAMES = Object.keys(S)
describe.each(NAMES)('%s season', (name) => {
  test('private rounds mirrored, moved, re-scored: no shared output or frame changes; marks never on a private best round', async () => {
    const { specs, priv } = S[name]
    const pid = `7e57${String(NAMES.indexOf(name) + 1).padStart(4, '0')}`
    const base = rawOf(pid, specs)
    const want = await sharedOutputs(base, { username: USER, today: TODAY })
    const { out: wantFrames, marks } = await shareFrames(base)
    const plan = JSON.parse(want['plan:CMH'])
    expect(summary(plan, ownPlanOf(base), marks)).toEqual(WANT[name])

    const variants = [
      ['mirrored', mirrored(specs)],
      ['moved', moved(specs)],
      ['rescored', rescored(specs, priv)],
      ['moved and rescored', rescored(moved(specs), priv)],
    ]
    for (const [what, vs] of variants) {
      const raw = rawOf(pid, vs)
      // (the variant really changes the year: its own film differs)
      expect([what, JSON.stringify(raw.wrap.rounds) !== JSON.stringify(base.wrap.rounds)]).toEqual([what, true])
      const got = await sharedOutputs(raw, { username: USER, today: TODAY })
      expect([what, firstOutputDiff(want, got)]).toEqual([what, null])
      const { out: gotFrames, marks: gotMarks } = await shareFrames(raw)
      expect([what, firstFrameDiff(wantFrames, gotFrames)]).toEqual([what, null])
      expect([what, gotMarks]).toEqual([what, marks])
    }
    const a = bestOf(ownPlanOf(base))
    const b = bestOf(ownPlanOf(rawOf(pid, rescored(specs, priv))))
    expect(JSON.stringify(a.data.card) !== JSON.stringify(b.data.card)).toBe(OWN_CARD_RESCORED[name])
  }, 120000)
})
