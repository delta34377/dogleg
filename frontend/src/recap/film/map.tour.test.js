// The map with synthetic clubs, built the way get_year_wrap builds a year:
// the layer cache the app and share films share, the label a replay
// caption's club wears, and where a close-up is.

import { buildPersona, CLUBS, COURSES, YEAR } from '../__fixtures__/personas'
import { DEFAULT_TOGGLES } from '../contracts'
import { TEST_FONTS } from '../__fixtures__/films'
import { createRecordingCtx, installCanvasMock, texts } from '../__fixtures__/recordingCtx'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'
import { buildFilmData } from '../derive'
import { forAudience } from '../audience'
import { planFilm } from '../plan'
import { TOUR, cameraAt, planTour, toScreen } from '../mapTour'
import { MAP_MAX_DUR, XF } from '../contracts'
import { prepareFilm } from './prepare'
import { drawFilm } from './drawFilm'
import { createLayerCache } from './layers'
import { COLORS } from './theme'
import { BEATS } from './beats'
import { INTRO_HOLD, LABELS_IN, LABEL_BOUNDS, LABEL_GAP, PIN_AIR, ROW_AIR, arcPoints, crossings, labelFadeIn, labelPlaces, labelsAt, levelWith, ownLines, placeLabels, popAt, regionLabel, viewKey } from './beats/map'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

const VETERAN = { joined_on: '2025-06-01', rounds_before_year: 12 }
const HANDICAP = { handicap: { start: 18.0, end: 16.5 }, series: [{ on: `${YEAR}-04-05`, index: 17.4 }, { on: `${YEAR}-07-12`, index: 16.5 }] }

function filmOf(p) {
  const raw = JSON.parse(JSON.stringify(p.raw))
  return buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
}
const year = (pid, specs) => filmOf(buildPersona(pid, specs, { tenure: VETERAN, ...HANDICAP }))

// Synthetic clubs (never a real golfer's): add one to the fixtures' tables
function club(id, name, lat, lng, state) {
  CLUBS[id] = { club_key: `club-${id}`, name, lat, lng, state, country: 'USA' }
  COURSES[id] = { club: id, course_key: `course-${id}`, course: name, num_holes: 18, pars: COURSES.papago.pars, si: COURSES.papago.si, tee_yards: COURSES.papago.tee_yards }
}
const day = (m, d) => `${YEAR}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const S = (c, m, d, extra = {}) => ({ c, on: day(m, d), score: 88, ...extra })

// ---- The layer cache: keyed by the view it paints ---------------------------
//
// Two chains of nearby clubs along one parallel, with a gap between them.
// A private round on 2 January puts chain P first in the app film's tour
// and chain Q first in the share film's: the same view index, another view.
// The layer used to be keyed by that index, so the share film drew the
// app film's borders there (drawn after it through the same cache)

const CHAIN = { p1: -80.0, p2: -78.9, p3: -77.8, p4: -76.7, q1: -75.4, q2: -74.3, q3: -73.2, q4: -72.1 }
Object.entries(CHAIN).forEach(([id, lng]) => club(`syn_${id}`, `Synthetic ${id.toUpperCase()} Golf Club`, 40.0, lng, 'PA'))
const chainYear = () => year('77100001', [
  S('syn_p1', 1, 2, { private: true }),
  S('syn_p2', 1, 5), S('syn_p2', 1, 12), S('syn_p2', 1, 19),
  S('syn_q1', 2, 7), S('syn_q1', 2, 14),
  S('syn_q2', 3, 7),
  S('syn_p3', 4, 4), S('syn_p4', 4, 18),
  S('syn_q3', 5, 2), S('syn_q4', 5, 16),
  S('syn_p1', 12, 1), S('syn_p1', 12, 5), S('syn_p1', 12, 9), S('syn_p1', 12, 13),
])

// Each canvas a recording ctx with its own id: a layer's content is its log
let seq = 0
const makeCanvas = (w, h) => {
  const ctx = createRecordingCtx()
  return { id: `layer${++seq}`, width: w, height: h, getContext: () => ctx }
}
const layerContent = (c) => JSON.stringify(c.getContext('2d').__log)

function mapFrames(plan, prep, scale, fps = 10) {
  const beat = plan.beats.find((b) => b.id === 'map')
  const out = []
  for (let t = beat.start; t < beat.start + beat.dur; t += 1 / fps) {
    const ctx = createRecordingCtx()
    drawFilm(ctx, t, prep, scale, (id, e) => { throw e })
    out.push(ctx.__log.filter((e) => e[0] === 'drawImage').map((e) => e[1]).filter((c) => c && c.id).map(layerContent))
  }
  return out
}

test('the share film never draws a layer the app film painted for another view', async () => {
  const film = chainYear()
  const appPlan = planFilm(forAudience(film, 'app'), { audience: 'app' })
  const sharePlan = planFilm(forAudience(film, 'share', DEFAULT_TOGGLES), { audience: 'share' })
  for (const scale of [3, 2]) {
    const layers = createLayerCache(3, makeCanvas)
    const appPrep = await prepareFilm(appPlan, { fonts: TEST_FONTS, logo: null, layers })
    const sharePrep = await prepareFilm(sharePlan, { fonts: TEST_FONTS, logo: null, layers })
    // (the case that went wrong: the same pins, another view at the same index)
    const a = appPrep.byBeat.map
    const s = sharePrep.byBeat.map
    expect(a.layerKey).toBe(s.layerKey)
    const k = s.tour.views.findIndex((v, i) => i > 0 && a.tour.views[i] && viewKey(v) !== viewKey(a.tour.views[i]))
    expect(k).toBeGreaterThan(0)
    mapFrames(appPlan, appPrep, scale)
    const shared = mapFrames(sharePlan, sharePrep, scale)
    const ownPrep = await prepareFilm(sharePlan, { fonts: TEST_FONTS, logo: null, layers: createLayerCache(3, makeCanvas) })
    const own = mapFrames(sharePlan, ownPrep, scale)
    expect(shared.some((f) => f.length > 0)).toBe(true)
    shared.forEach((f, i) => expect(f).toEqual(own[i]))
  }
}, 60000)

// ---- The label a replay caption's club wears -----------------------------------
//
// Two clubs about 1.7 km apart (one place at whole-map scale): A is played
// more, B less. While the replay stops at B on the whole map, the caption
// names B, and the label at the ring used to say A

club('syn_mesa', 'Synthetic Mesa Golf Club', 33.40, -111.80, 'AZ')
club('syn_dunes', 'Synthetic Dunes Golf Club', 33.41, -111.785, 'AZ')
club('syn_bend', 'Synthetic Bend Golf Club', 32.95, -112.70, 'AZ')
club('syn_gulf', 'Synthetic Gulf Golf Club', 27.95, -82.45, 'FL')
club('syn_ridge', 'Synthetic Ridge Golf Club', 33.62, -112.18, 'AZ')
const pairYear = () => year('77100002', [
  S('syn_mesa', 2, 1), S('syn_mesa', 2, 8), S('syn_mesa', 2, 15),
  S('syn_gulf', 3, 1),
  S('syn_dunes', 3, 5),
  S('syn_bend', 4, 2),
])

test('while the replay stops at a club, the label it shares with a neighbour is the caption\'s', async () => {
  for (const audience of ['app', 'share']) {
    const film = pairYear()
    const plan = planFilm(audience === 'app' ? forAudience(film, 'app') : forAudience(film, 'share', DEFAULT_TOGGLES), { audience })
    const beat = plan.beats.find((b) => b.id === 'map')
    const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
    const p = prep.byBeat.map
    const i = beat.data.stops.findIndex((st) => st.clubKey === 'club-syn_dunes')
    expect(i).toBeGreaterThan(0)
    expect(beat.data.stops[i].caption).toMatch(/Dunes$/)
    // from the stop's caption to the next one, at 20 fps
    const from = p.tour.stopAt[i]
    const to = p.tour.stopAt[i + 1] ?? p.tour.replayEnd
    let checked = 0
    for (let t = from + 0.2; t < to; t += 0.05) {
      const ctx = createRecordingCtx()
      BEATS.map.draw(ctx, t, beat, prep)
      const drawn = texts(ctx)
      const cam = cameraAt(p.tour, t)
      // (labels fade out while the camera moves)
      if (cam.at === null || !drawn.some((x) => /Dunes$/.test(x) && x.includes('·'))) continue
      checked += 1
      // the club's own name is on the map, and the neighbour's isn't in its place
      expect([t, drawn.includes('Synthetic Dunes')]).toEqual([t, true])
      const [bx, by] = toScreen(p.byKey.get('club-syn_dunes').base, cam.view)
      const [ax, ay] = toScreen(p.byKey.get('club-syn_mesa').base, cam.view)
      expect([t, Math.hypot(ax - bx, ay - by) < 10 && drawn.includes('Synthetic Mesa')]).toEqual([t, false])
    }
    expect(checked).toBeGreaterThan(3)
  }
})

// ---- Where a close-up is --------------------------------------------------------

test('a close-up names its state in a free corner of the card', async () => {
  const film = pairYear()
  const plan = planFilm(forAudience(film, 'app'), { audience: 'app' })
  const beat = plan.beats.find((b) => b.id === 'map')
  expect(beat.data.pins.find((x) => x.clubKey === 'club-syn_mesa').state).toBe('AZ')
  const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
  const p = prep.byBeat.map
  const k = p.tour.views.findIndex((v) => v.s >= 3)
  expect(k).toBeGreaterThan(0)
  expect(p.regions[k]).toEqual(expect.objectContaining({ text: 'ARIZONA' }))
  // the whole map is no close-up: no corner label there
  expect(p.regions[0]).toBeNull()
  // drawn while the camera rests on that close-up
  const move = p.tour.moves.find((m) => m.to === k)
  const ctx = createRecordingCtx()
  BEATS.map.draw(ctx, move.t1 + 0.2, beat, prep)
  expect(texts(ctx)).toContain('ARIZONA')
  // in ink2: 13 u caps on the card's `track` grey need 4.5:1 (ink3 there
  // was 4.39:1)
  let fill = null
  let color = null
  for (const e of ctx.__log) {
    if (e[0] === 'set:fillStyle') fill = e[1]
    if (e[0] === 'fillText' && e[1] === 'ARIZONA') color = fill
  }
  expect(color).toBe(COLORS.ink2)
  expect(contrast(color, COLORS.track)).toBeGreaterThanOrEqual(4.5)
  expect(contrast(COLORS.ink3, COLORS.track)).toBeLessThan(4.5)
})

// WCAG 2 contrast of two #rrggbb colours
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('regionLabel: one or two states, never three; a corner nothing else takes', () => {
  const w = (s) => s.length * 8
  expect(regionLabel(['AZ', 'AZ'], w, [])).toEqual(expect.objectContaining({ text: 'ARIZONA', align: 'left', y: 486 }))
  expect(regionLabel(['OR', 'WA'], w, []).text).toBe('OREGON · WASHINGTON')
  expect(regionLabel(['OR', 'WA', 'ID'], w, [])).toBeNull()
  expect(regionLabel([null], w, [])).toBeNull()
  // bottom left taken: bottom right
  const bl = regionLabel(['AZ'], w, [[30, 470, 120, 495]])
  expect(bl.align).toBe('right')
  // two long names with no corner wide enough: the codes
  const busy = [[100, 470, 260, 495], [100, 190, 260, 215]]
  expect(regionLabel(['OR', 'WA'], w, busy).text).toBe('OR · WA')
  // no corner at all: none
  expect(regionLabel(['AZ'], w, [[24, 180, 336, 500]])).toBeNull()
})

// ---- Labels and the arcs ----------------------------------------------------------

// A straight arc from x0 to x1 at height y, as the map's arcs are: many points
const flat = (x0, x1, y) => Array.from({ length: 41 }, (_, i) => [x0 + ((x1 - x0) * i) / 40, y])

test('a label goes where the fewest arcs cross it, and is marked when one still does', () => {
  const pin = { clubKey: 'a', label: 'Sample', xy: [180, 340], big: false }
  const w = () => 50
  // arcs through the places right and left of the pin, none above it
  const placed = placeLabels([pin], w, [flat(120, 300, 341), flat(60, 250, 343)]).get('a')
  expect(placed.align).toBe('center')
  expect(placed.y).toBeLessThan(340)
  expect(placed.crossed).toBe(false)
  // arcs through every place: one of those crossed least, marked for its tag
  const wall = [296, 318, 324, 330, 336, 341, 346, 352, 358, 364, 372].map((y) => flat(60, 300, y))
  const crossed = placeLabels([pin], w, wall).get('a')
  expect(crossed.crossed).toBe(true)
  expect(crossings([100, 0, 110, 10], [flat(40, 200, 5)])).toBe(1)
  expect(crossings([100, 0, 110, 10], [flat(40, 200, 50)])).toBe(0)
})

// ---- Two clubs a few miles apart in a close-up ------------------------------
//
// Verify round 1 (Daylight): the first label ran left of its pin, over the
// second club; the second sat 6 u under it, right of its own pin and right
// under the first pin, so the two names read as one block and neither pin
// had a clear name. Each label now keeps LABEL_GAP from the other and is
// nearer its own pin than any other

const CARD = [32, 188, 328, 492]
const labelBox = (l) => {
  const x0 = l.align === 'right' ? l.x - l.w : l.align === 'center' ? l.x - l.w / 2 : l.x
  return [x0, l.y - 11, x0 + l.w, l.y + 2.5]
}
const pinToBox = ([x, y], b) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]))
const boxGap = (a, b) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3])

test('two nearby clubs: their labels keep apart, each nearer its own pin', () => {
  const upper = { clubKey: 'u', label: 'Synthetic Upper Club', xy: [195.6, 215.4], big: false }
  const lower = { clubKey: 'l', label: 'Synthetic Lower Club', xy: [126.9, 248], big: false }
  const w = (s) => (s === upper.label ? 124.7 : 128.4)
  // arcs through the places right of and under the lower pin
  const lines = [flat(150, 300, 250), flat(40, 200, 268)]
  const placed = placeLabels([upper, lower], w, lines, CARD)
  expect(placed.size).toBe(2)
  const a = labelBox(placed.get('u'))
  const b = labelBox(placed.get('l'))
  expect(boxGap(a, b)).toBeGreaterThanOrEqual(LABEL_GAP - 0.5)
  for (const [own, other, box] of [[upper, lower, a], [lower, upper, b]]) {
    expect(pinToBox(own.xy, box)).toBeLessThan(pinToBox(other.xy, box))
    expect(pinToBox(other.xy, box)).toBeGreaterThanOrEqual(PIN_AIR - 2.5)
  }
  // (with no room to keep apart, a label still goes where it touches nothing)
  const tight = placeLabels([upper, lower], w, lines, [58, 200, 268, 262])
  expect(tight.size).toBeGreaterThanOrEqual(1)
})

// The labels are placed for the view at rest: they fade in once the camera
// is there, never while the pins are still closer together
test('labels are hidden while the camera moves in, and fade in once it rests', async () => {
  const film = pairYear()
  const plan = planFilm(forAudience(film, 'app'), { audience: 'app' })
  const beat = plan.beats.find((b) => b.id === 'map')
  const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
  const { tour, labels, byKey } = prep.byBeat.map
  expect(tour.moves.length).toBeGreaterThan(0)
  let shown = 0
  const inMove = []
  const touching = []
  for (let t = 0; t < beat.dur; t += 1 / 30) {
    const cam = cameraAt(tour, t)
    const ls = labelsAt(tour, t, cam)
    if (cam.move && t >= cam.move.t0 + 0.15 && ls.alpha > 0) inMove.push(t)
    if (ls.set === null || ls.alpha <= 0) continue
    shown += 1
    // drawn where they are at this moment: never on top of each other
    const boxes = (labels[ls.set] || []).map((l) => {
      const [x, y] = toScreen(byKey.get(l.clubKey).base, cam.view)
      return labelBox({ ...l, x: x + l.dx, y: y + l.dy })
    })
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => { if (boxGap(p, q) < 0) touching.push(t) }))
  }
  expect(inMove).toEqual([])
  expect(touching).toEqual([])
  expect(shown).toBeGreaterThan(30)
  const m = tour.moves[0]
  expect(labelsAt(tour, m.t1 + LABELS_IN / 2, cameraAt(tour, m.t1 + LABELS_IN / 2)).alpha).toBeCloseTo(0.5, 6)
  expect(labelsAt(tour, m.t1 + LABELS_IN, cameraAt(tour, m.t1 + LABELS_IN)).alpha).toBe(1)
})

// ---- How long a close-up's labels read ---------------------------------------------
//
// Verify round 2: the close-up of a group with one stop was at rest for
// 0.85 s, its labels fully in for 0.7 s (a close-up of two stops: 1.55 s)

const mpin = (clubKey, lat, lng) => ({ clubKey, lat, lng })
// A northeast metro, a Gulf coast trio, Austin, Orlando (synthetic)
const TOUR_PINS = [
  mpin('harbor', 42.25, -71.0), mpin('tidewater', 42.265, -71.012), mpin('lantern', 42.47, -71.06), mpin('quarry', 42.15, -71.25),
  mpin('cypress', 26.14, -81.76), mpin('egret', 26.28, -81.75), mpin('gulf', 26.02, -81.7), mpin('austin', 30.27, -97.74), mpin('orlando', 28.55, -81.38),
]

// Each visit on its own (review round 4: the time was added up per view, so
// two short visits to one close-up passed as one long one): the move that
// brought the camera there
const visitAt = (tour, t) => {
  let visit = -1
  tour.moves.forEach((m, i) => { if (m.t1 <= t) visit = i })
  return visit
}

test('every close-up\'s labels are fully in for at least 1.4 s; every pin is in before the camera first moves', () => {
  // (the fourth: three close-ups of one stop and five moves, squeezed into
  // MAP_MAX_DUR, every stop and move alike: still over 1 s; the fifth comes
  // back to a close-up after a stop on the whole map)
  for (const [keys, least] of [
    [['cypress', 'gulf', 'harbor', 'lantern', 'austin', 'orlando'], 1.4],
    [['harbor', 'lantern', 'austin'], 1.4],
    [['harbor', 'lantern', 'quarry', 'austin', 'cypress', 'gulf'], 1.4],
    [['austin', 'harbor', 'lantern', 'orlando', 'cypress', 'gulf'], 1.0],
    [['harbor', 'lantern', 'austin', 'harbor', 'quarry'], 1.4],
  ]) {
    const tour = planTour(TOUR_PINS, keys.map((clubKey) => ({ clubKey })), 'national', { xf: XF, maxDur: MAP_MAX_DUR })
    expect(tour.dur).toBeLessThanOrEqual(MAP_MAX_DUR)
    const full = new Map()
    const dt = 1 / 200
    for (let t = 0; t < tour.dur; t += dt) {
      const cam = cameraAt(tour, t)
      if (cam.at === null || cam.at === 0) continue
      if (labelsAt(tour, t, cam).alpha >= 1) full.set(visitAt(tour, t), (full.get(visitAt(tour, t)) || 0) + dt)
    }
    const visits = tour.moves.map((m, i) => (m.to > 0 ? i : null)).filter((i) => i !== null)
    expect([keys.join(), [...full.keys()].sort((a, b) => a - b)]).toEqual([keys.join(), visits])
    full.forEach((secs, visit) => expect([keys.join(), visit, secs >= least - 2 * dt]).toEqual([keys.join(), visit, true]))
    // the pins pop in (0.25 s each) and their labels fade in before the intro ends
    const n = TOUR_PINS.length
    expect(popAt(n - 1, n, tour.intro) + 0.25).toBeLessThanOrEqual(tour.intro)
    expect(popAt(0, n, tour.intro)).toBe(0.4)
    for (let i = 0; i < n; i++) {
      const [a, b] = labelFadeIn(i, n, tour.intro)
      expect(b).toBeLessThanOrEqual(tour.intro)
      expect(b - a).toBeGreaterThanOrEqual(0.15 - 1e-9)
    }
  }
  // (the revisit: the same close-up twice, each visit long enough on its own)
  const back = planTour(TOUR_PINS, ['harbor', 'lantern', 'austin', 'harbor', 'quarry'].map((clubKey) => ({ clubKey })), 'national', { xf: XF, maxDur: MAP_MAX_DUR })
  expect(back.moves.filter((m) => m.to > 0).map((m) => m.to)).toEqual([1, 1])
  expect(popAt(9, 10)).toBeCloseTo(0.4 + 0.5 * 0.9, 6)
  expect(TOUR.zoomRest - LABELS_IN).toBeGreaterThanOrEqual(1.4)
})

// Review round 4: with a 1.05 s intro (a replay with close-ups) the last
// name on the opening map was fully in just as the camera moved off, so the
// whole opening map read for about 0.2 s. Every opening name is now fully
// in for INTRO_HOLD before the camera can first move, whatever the intro
test('every name on the opening map is fully in for INTRO_HOLD before the camera first moves', async () => {
  expect(INTRO_HOLD).toBeGreaterThanOrEqual(0.35)
  for (const intro of [TOUR.minIntro, 1.05, 1.25, TOUR.intro]) {
    for (const n of [2, 4, 10, 40]) {
      for (let i = 0; i < n; i++) {
        const [a, b] = labelFadeIn(i, n, intro)
        expect([intro, n, i, b <= intro - INTRO_HOLD + 1e-9, b - a >= 0.15 - 1e-9]).toEqual([intro, n, i, true, true])
        expect(popAt(i, n, intro) + 0.25).toBeLessThanOrEqual(intro)
      }
    }
  }
  // drawn so in a planned film whose camera flies to a close-up at the intro
  const film = year('77100003', [
    S('syn_mesa', 2, 1), S('syn_ridge', 2, 8), S('syn_mesa', 2, 15), S('syn_mesa', 2, 22),
    S('syn_gulf', 3, 1), S('syn_bend', 4, 2),
  ])
  const plan = planFilm(forAudience(film, 'app'), { audience: 'app' })
  const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
  const { tour, labels, pins } = prep.byBeat.map
  expect(tour.moves[0].t0).toBeCloseTo(tour.intro, 6)
  expect(labels[0].length).toBeGreaterThan(1)
  const dt = 1 / 200
  for (const l of labels[0]) {
    const [a, b] = labelFadeIn(pins.findIndex((pin) => pin.clubKey === l.clubKey), pins.length, tour.intro)
    let held = 0
    for (let t = 0; t < tour.moves[0].t0 + 0.2; t += dt) {
      const cam = cameraAt(tour, t)
      const ls = labelsAt(tour, t, cam)
      if (ls.set === 0 && ls.alpha * Math.min(1, Math.max(0, (t - a) / (b - a))) >= 1) held += dt
    }
    expect([l.clubKey, held >= INTRO_HOLD - 2 * dt]).toEqual([l.clubKey, true])
  }
})

// ---- Two names stacked on the whole map --------------------------------------------
//
// Verify round 2: on the whole map one club's name sat diagonally under its
// own pin, on the row of a group of pins 27 u to its right, and the group's
// name sat 2 u under it, so the two names read as one block and the first
// read as the group's. On the land map a label is now never level with
// another club's pin within ROW_AIR, nor nearer than LABEL_GAP to another
// label: with no such place it is left out (if the club is one of the
// replay's stops, its caption names it while that stop is on)

test('on the whole map a label is never on another club\'s row beside its pin, nor stacked on another label', () => {
  const west = { clubKey: 'w', label: 'Synthetic West Club', xy: [272.2, 408.5], big: false }
  const east = { clubKey: 'e', label: 'Synthetic East Club', xy: [291, 423.5], big: false }
  const east2 = { clubKey: 'e2', label: 'Synthetic Palm Club', xy: [290, 421.5], big: false }
  const pins = [west, east, east2]
  const w = () => 100
  // arcs through the places left of, above and above-left of the first pin
  const lines = [flat(100, 250, 409), flat(150, 330, 390)]
  const lbox = (l) => labelBox(l)
  // (on a close-up's card the same rules come first: both clubs are named)
  for (const strict of [true, false]) {
    const placed = placeLabels(pins, w, lines, [24, 180, 336, 500], { strict })
    expect(placed.size).toBe(2)
    const boxes = [...placed.entries()].map(([k, l]) => [k, lbox(l)])
    for (const [k, box] of boxes) {
      const own = pins.find((q) => q.clubKey === k)
      for (const q of pins) {
        if (Math.hypot(q.xy[0] - own.xy[0], q.xy[1] - own.xy[1]) < 10) continue
        expect([strict, k, q.clubKey, levelWith(q.xy, box)]).toEqual([strict, k, q.clubKey, false])
        expect(pinToBox(q.xy, box)).toBeGreaterThanOrEqual(PIN_AIR - 2.5)
      }
    }
    boxes.forEach(([a, p], i) => boxes.slice(i + 1).forEach(([b, q]) => expect([a, b, boxGap(p, q) >= LABEL_GAP - 0.5]).toEqual([a, b, true])))
  }
  // (the rule itself: a pin on the box's rows within ROW_AIR across)
  expect(levelWith([300, 410], [100, 402, 263, 415])).toBe(true)
  expect(levelWith([263 + ROW_AIR + 1, 410], [100, 402, 263, 415])).toBe(false)
  expect(levelWith([290, 422], [100, 402, 263, 415])).toBe(false)
  // (review round 7: a pin whose centre is off the rows and whose dot only
  // reaches into them is beside the name only within PIN_AIR across)
  expect(levelWith([137, 350], [171.5, 353, 292.5, 366])).toBe(false)
  expect(levelWith([171.5 - PIN_AIR + 1, 350], [171.5, 353, 292.5, 366])).toBe(true)
  expect(levelWith([137, 353], [171.5, 353, 292.5, 366])).toBe(true)
  expect(levelWith([137, 366], [171.5, 353, 292.5, 366])).toBe(true)
  expect(levelWith([137, 369], [171.5, 353, 292.5, 366])).toBe(false)
  // with no place next to its own pin (each fits only on the other's row,
  // or as near the other pin), a name is left out, on the whole map and on
  // a close-up's card alike (review round 5: the card used to take any
  // place that touched nothing, beside the other club's pin)
  const tight = [{ clubKey: 'a', label: 'Synthetic A', xy: [180, 340] }, { clubKey: 'b', label: 'Synthetic B', xy: [205, 340] }]
  const walls = [296, 318, 324, 330, 336, 341, 346, 352, 358, 364, 372].map((y) => flat(60, 300, y))
  const strictly = placeLabels(tight, () => 140, walls, [60, 300, 300, 380], { strict: true })
  const loosely = placeLabels(tight, () => 140, walls, [60, 300, 300, 380])
  expect(strictly.size).toBe(0)
  expect(loosely.size).toBe(0)
  // ...while a card still takes a place nearer another name than LABEL_GAP
  // (never touching it) rather than leave a club unnamed
  const pair = [{ clubKey: 'a', label: 'Synthetic A', xy: [100, 340] }, { clubKey: 'b', label: 'Synthetic B', xy: [100, 362] }]
  const card = placeLabels(pair, () => 60, [], [60, 320, 300, 380])
  expect(card.size).toBe(2)
  expect(boxGap(labelBox(card.get('a')), labelBox(card.get('b')))).toBeLessThan(LABEL_GAP)
  expect(placeLabels(pair, () => 60, [], [60, 320, 300, 380], { strict: true }).size).toBe(1)
})

test('a planned film\'s whole map: no label on another club\'s row beside its pin, nor over a line to or from its pin', async () => {
  for (const film of [pairYear(), chainYear(), roamYear(false)]) {
    for (const audience of ['app', 'share']) {
      const plan = planFilm(audience === 'app' ? forAudience(film, 'app') : forAudience(film, 'share', DEFAULT_TOGGLES), { audience })
      const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
      const { labels, byKey, tour, arcs, pins } = prep.byBeat.map
      const v = tour.views[0]
      const pinsHere = [...byKey.values()].map((pin) => ({ key: pin.clubKey, xy: toScreen(pin.base, v) }))
      const lines = arcs.map((pts) => pts.map((q) => toScreen(q, v)))
      for (const l of labels[0]) {
        const own = pinsHere.find((q) => q.key === l.clubKey)
        const box = labelBox({ ...l, x: own.xy[0] + l.dx, y: own.xy[1] + l.dy })
        pinsHere.filter((q) => Math.hypot(q.xy[0] - own.xy[0], q.xy[1] - own.xy[1]) >= 10)
          .forEach((q) => expect([audience, l.clubKey, q.key, levelWith(q.xy, box)]).toEqual([audience, l.clubKey, q.key, false]))
        // (the box a label takes in any of its places; the most played club
        // takes such a place only when it has no other, as it does here in
        // the chain of clubs along one parallel)
        if (l.clubKey === pins[0].clubKey) continue
        const inner = [box[0], box[1] + 0.5, box[2], box[3] - 0.5]
        expect([audience, l.clubKey, crossings(inner, ownLines(own.xy, lines))]).toEqual([audience, l.clubKey, 0])
      }
    }
  }
})

// ---- The last trip's line, under its own club's name ---------------------------
//
// Review round 4: on the whole map the year's last trip ran into its club's
// name and vanished: the name's places right of the pin ran off the map,
// those below were on the row of a group of pins about 20 u to its right,
// above was on the row of the trip's first pin, so it went left of its pin,
// on a tag, right across the incoming line (only a 3 u stub reached the
// pin). A place a line to or from its own pin runs through is never taken on
// the whole map now. Review round 7: the place above was barred only by the
// trip's first pin, 34 u to the left, its dot reaching 2 u into the name's
// top row; such a pin is not beside the name (`levelWith`), so the name now
// sits centred over its own pin, clear of the trip (on their own film the
// last club was left unnamed, and at its stop a neighbour's name blinked
// off and on again)

test('on the whole map a label never sits over a line to or from its own pin', () => {
  const C = { clubKey: 'c', label: 'Synthetic Lakeside Club', xy: [232, 378], big: false }
  const T = { clubKey: 't', label: 'Synthetic Prairie', xy: [137, 350], big: false }
  const G = [[250, 391.5], [250.7, 391.2], [251, 393.5]].map((xy, i) => ({ clubKey: `g${i}`, label: `Synthetic Palm ${i}`, xy, big: false }))
  const N = { clubKey: 'n', label: 'Synthetic North', xy: [269.5, 274.7], big: false }
  const trip = arcPoints(T.xy, C.xy, 1)
  const lines = [arcPoints(G[0].xy, N.xy, -1), trip]
  const w = (s) => (s === C.label ? 121 : 70)
  // (the place left of C is the one the line runs through)
  const left = [C.xy[0] - 12 - 121, C.xy[1] - 6, C.xy[0] - 12, C.xy[1] + 7]
  expect(crossings(left, [trip])).toBe(1)
  expect(ownLines(C.xy, lines)).toEqual([trip])
  for (const order of [[N, C, T, ...G], [N, T, ...G, C]]) {
    const placed = placeLabels(order, w, lines, [24, 180, 336, 500], { strict: true, keepFirst: true })
    for (const pin of order) {
      const l = placed.get(pin.clubKey)
      if (!l) continue
      const x0 = l.align === 'right' ? l.x - l.w : l.align === 'center' ? l.x - l.w / 2 : l.x
      expect([pin.clubKey, crossings([x0, l.y - 10.5, x0 + l.w, l.y + 2], ownLines(pin.xy, lines))]).toEqual([pin.clubKey, 0])
    }
  }
  // C's name sits centred over its pin, never left of it over the trip
  // (placed after the group, the group's name above its own pins takes
  // that room, and C is left out)
  expect(placeLabels([N, T, ...G, C], w, lines, [24, 180, 336, 500], { strict: true, keepFirst: true }).has('c')).toBe(false)
  const c = placeLabels([N, C, T, ...G], w, lines, [24, 180, 336, 500], { strict: true, keepFirst: true }).get('c')
  expect(c).toEqual(expect.objectContaining({ align: 'center', x: C.xy[0] }))
  expect(c.y).toBeLessThan(C.xy[1])
  // (T's pin only grazes its top row, farther off than PIN_AIR)
  expect(T.xy[1] < c.box[1] && T.xy[1] + 5 > c.box[1]).toBe(true)
  expect(c.box[0] - T.xy[0]).toBeGreaterThan(PIN_AIR)
  expect(levelWith(T.xy, c.box)).toBe(false)
  // with the trip's first pin level with that place (its centre on the
  // name's rows), C is left out of the whole map
  const T2 = { ...T, xy: [137, 356] }
  const lines2 = [arcPoints(G[0].xy, N.xy, -1), arcPoints(T2.xy, C.xy, 1)]
  expect(placeLabels([N, C, T2, ...G], w, lines2, [24, 180, 336, 500], { strict: true, keepFirst: true }).has('c')).toBe(false)
  // with room for it below (no group there), C is named there
  const roomy = placeLabels([N, C, T], w, lines, [24, 180, 336, 500], { strict: true, keepFirst: true }).get('c')
  expect(roomy).toEqual(expect.objectContaining({ align: 'center', crossed: false }))
  expect(roomy.y).toBeGreaterThan(C.xy[1])
})

// ---- The most played club keeps its name ------------------------------------------
//
// Review round 4: the land map's rules (PIN_AIR from every pin, no other
// pin's row) were hard rules, so a home club ringed by trips lost its name
// in about a quarter of synthetic seasons while the smaller clubs around it
// kept theirs, and with no replay (a backfilled season) nothing named it at
// all. PIN_AIR is a preference again. Review round 5 (the lead's rules): the
// first pin (the most played, the anchor of "Farthest from ...") takes a
// place over a line of its own (on a tag) when every place next to its pin
// lies over one; it never takes a place on another club's row or nearer
// another pin (rule 1 comes first: there it is left out, and the end line
// or a caption names it)

// A straight line between two points, as many points as the map's arcs
const line = (a, b) => Array.from({ length: 41 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 40, a[1] + ((b[1] - a[1]) * i) / 40])

test('the most played club keeps its name over a line of its own, never beside another club\'s pin', () => {
  const H = { clubKey: 'h', label: 'Synthetic Harbor', xy: [180, 340], big: true }
  const R = { clubKey: 'r', label: 'Synthetic Ridge', xy: [323, 344], big: false }
  const L = { clubKey: 'l', label: 'Synthetic River', xy: [37, 336], big: false }
  // (bounds that leave only the places beside H, each on R's or L's row)
  const bounds = [60, 320, 300, 360]
  const w = () => 100
  expect(placeLabels([H, R, L], w, [], bounds, { strict: true }).has('h')).toBe(false)
  expect(placeLabels([H, R, L], w, [], bounds, { strict: true, keepFirst: true }).has('h')).toBe(false)
  // trips from H in eight directions: every place next to H lies over one
  const far = [[330, 340], [30, 340], [180, 190], [180, 490], [320, 200], [40, 200], [320, 480], [40, 480]]
  const trips = far.map((q) => line(H.xy, q))
  const F = { clubKey: 'f', label: 'Synthetic Far', xy: [60, 470], big: false }
  expect(placeLabels([H, F], () => 60, trips, LABEL_BOUNDS, { strict: true }).has('h')).toBe(false)
  const kept = placeLabels([H, F], () => 60, trips, LABEL_BOUNDS, { strict: true, keepFirst: true }).get('h')
  expect(kept).toEqual(expect.objectContaining({ crossed: true }))
  const ownCrossed = (l) => crossings(l.box, ownLines(H.xy, trips))
  // (the place the fewest of its lines cross)
  const least = Math.min(...labelPlaces(H.xy, 60, true).filter((c) => c.box[0] >= 24 && c.box[2] <= 336).map((c) => crossings(c.box, ownLines(H.xy, trips))))
  expect(least).toBeGreaterThan(0)
  expect(ownCrossed(kept)).toBe(least)
  // only the first pin: a club after it is still left out
  expect(placeLabels([F, H], () => 60, trips, LABEL_BOUNDS, { strict: true, keepFirst: true }).has('h')).toBe(false)
  // PIN_AIR is a preference, for every club: with only the places above and
  // below a pin, each 15 u from another pin (on neither's row, nearer its
  // own), the label still goes above
  const M = { clubKey: 'm', label: 'Synthetic Meadow', xy: [180, 340], big: false }
  const U = { clubKey: 'u', label: 'Synthetic Upper', xy: [180, 300], big: false }
  const D = { clubKey: 'd', label: 'Synthetic Lower', xy: [180, 381], big: false }
  const above = placeLabels([M, U, D], w, [], [120, 300, 240, 380], { strict: true }).get('m')
  expect(above).toEqual(expect.objectContaining({ align: 'center', crossed: false }))
  expect(above.y).toBeLessThan(M.xy[1])
})

// A home club in the north-west, trips about 150 and 230 miles away, one
// about 1,100 miles away (synthetic clubs): dated, and backfilled (no replay)
club('syn_home', 'Synthetic Harbor Golf Club', 47.6, -122.3, 'WA')
club('syn_east', 'Synthetic Ridge Golf Club', 47.66, -117.4, 'WA')
club('syn_south', 'Synthetic River Golf Club', 45.5, -122.7, 'OR')
club('syn_far', 'Synthetic Mesa Links', 33.5, -111.9, 'AZ')
const roamYear = (backfilled) => {
  const order = ['syn_home', 'syn_home', 'syn_east', 'syn_home', 'syn_south', 'syn_home', 'syn_far', 'syn_home']
  const specs = order.map((c, i) => S(c, backfilled ? 6 : 2 + i, backfilled ? 1 : 3 + i))
  if (backfilled) specs.push(S('syn_home', 7, 4))
  return year(backfilled ? '77100005' : '77100004', specs)
}

test('a planned film\'s whole map names the most played club, with or without a replay', async () => {
  for (const backfilled of [false, true]) {
    const film = roamYear(backfilled)
    expect(film.datesReliable).toBe(!backfilled)
    for (const audience of ['app', 'share']) {
      const plan = planFilm(audience === 'app' ? forAudience(film, 'app') : forAudience(film, 'share', DEFAULT_TOGGLES), { audience })
      const beat = plan.beats.find((b) => b.id === 'map')
      expect(beat.data.stops.length > 0).toBe(!backfilled)
      expect(beat.data.pins[0].clubKey).toBe('club-syn_home')
      const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
      expect([backfilled, audience, prep.byBeat.map.labels[0].map((l) => l.clubKey)]).toEqual([backfilled, audience, expect.arrayContaining(['club-syn_home'])])
    }
  }
})
