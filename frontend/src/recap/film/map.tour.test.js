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
import { cameraAt, toScreen } from '../mapTour'
import { prepareFilm } from './prepare'
import { drawFilm } from './drawFilm'
import { createLayerCache } from './layers'
import { COLORS } from './theme'
import { BEATS } from './beats'
import { LABELS_IN, LABEL_GAP, PIN_AIR, crossings, labelsAt, placeLabels, regionLabel, viewKey } from './beats/map'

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
