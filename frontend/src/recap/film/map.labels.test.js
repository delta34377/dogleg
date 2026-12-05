// The map's names (review round 5). Four review rounds patched label edge
// cases one at a time; these are the rules every name now keeps, checked as
// properties: over many synthetic geometries (placeLabels alone), and over
// planned films (the fixture personas with a map, a season shaped like a
// real golfer's: a home metro with two clubs a mile apart and a winter trip
// to three clubs near each other, a three-club season, and seeded synthetic
// seasons), app and share, every view and every replay caption:
// 1. A name is only ever next to its own pin: nearer it than any other pin
//    (pins within 10 u are one spot), on no other club's row (another
//    pin's centre on its rows within ROW_AIR, or its dot reaching them
//    within PIN_AIR).
// 2. The most played club (the first pin) is named on the whole map
//    whenever a place next to its pin exists (over a line of its own, on a
//    tag, only when every such place lies over one).
// 3. While a stop's ring is on, its club's spot wears that club's name or
//    none; a ring left bare has no other club's name over or under it
//    (within 30 u, across its column; the most played club's name on the
//    whole map excepted, rule 2); every other name stays where it was.
// 4. No other name lies over a line to or from its own pin.
// 5. The end line's clubs are placed right after the most played, and are
//    drawn under the end line when named on the whole map; one left
//    unnamed has no other club's name on its spot or over or under its
//    pin there (the most played club's excepted), and none is on the most
//    played club's spot but that club.
// And as drawn, frame by frame: no name appears or vanishes in one frame
// (a stop's names fade in with its ring and out with it), no two names at
// once on one spot or over each other, and none fades in while the camera
// leaves its view.
// Every club and name here is made up.

import { buildPersona, CLUBS, COURSES, YEAR } from '../__fixtures__/personas'
import { DEFAULT_TOGGLES } from '../contracts'
import { TEST_FONTS, filmOf } from '../__fixtures__/films'
import { createRecordingCtx, installCanvasMock, texts } from '../__fixtures__/recordingCtx'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'
import { buildFilmData } from '../derive'
import { forAudience } from '../audience'
import { planFilm } from '../plan'
import { cameraAt, toScreen } from '../mapTour'
import { prepareFilm } from './prepare'
import { measure } from './text'
import { BEATS } from './beats'
import {
  CARD_LABEL_BOUNDS, LABEL_BOUNDS, LABEL_GAP, MAP_BOX, NAME_SWAP, PIN_AIR, ROW_AIR, arcPoints, bordersAlpha, crossings, focusAt, labelPlaces, labelsAt, ownLines, placeLabels,
} from './beats/map'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

// ---- The rules, written out again here (not imported) ------------------------

const SPOT = 10
const RING = 9
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const toBox = (xy, b) => Math.hypot(Math.max(b[0] - xy[0], 0, xy[0] - b[2]), Math.max(b[1] - xy[1], 0, xy[1] - b[3]))
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const padBox = (b, g) => [b[0] - g, b[1] - g, b[2] + g, b[3] + g]
const within = (b, bounds) => b[0] >= bounds[0] && b[2] <= bounds[2] && b[1] >= bounds[1] && b[3] <= bounds[3]
// (a pin on the box's rows: its centre on them within ROW_AIR of it across,
// or its dot, r 5, reaching into them within PIN_AIR; review round 7)
const across = (xy, b) => Math.max(b[0] - xy[0], 0, xy[0] - b[2])
const onRow = (xy, b) => (xy[1] >= b[1] && xy[1] <= b[3] && across(xy, b) < ROW_AIR)
  || (xy[1] + 5 > b[1] && xy[1] - 5 < b[3] && across(xy, b) < PIN_AIR)
const ringOf = (xy) => [xy[0] - RING, xy[1] - RING, xy[0] + RING, xy[1] + RING]
// Rule 1
const nextToOwn = (own, box, pins) => pins.every((q) => dist(q.xy, own.xy) < SPOT
  || (toBox(q.xy, box) > toBox(own.xy, box) && !onRow(q.xy, box)))
// Rule 3: a name over or under a ring (r 7.5), within 30 u of its pin
const overRing = (box, xy) => toBox(xy, box) < 30 && box[0] < xy[0] + 7.5 && box[2] > xy[0] - 7.5
// A place a name could take: on the map, clear of the other pins' rings and
// of the names already there, next to its own pin
const open = (own, c, pins, bounds, boxes) => within(c.box, bounds)
  && !pins.some((q) => q !== own && overlaps(ringOf(q.xy), c.box))
  && !boxes.some((b) => overlaps(b, c.box))
  && nextToOwn(own, c.box, pins)

// Every rule a set of names keeps in one view. pins: { clubKey, label, xy,
// big }; names: placeLabels' entries or a prepared view's ({ clubKey, box })
function checkNames(where, pins, names, lines, bounds, { strict, lead = null, w = null }) {
  const byKey = new Map(pins.map((p) => [p.clubKey, p]))
  const bad = []
  names.forEach((l, i) => {
    const own = byKey.get(l.clubKey)
    const b = l.box
    if (!within(b, bounds)) bad.push(`${l.clubKey}: off the map`)
    if (pins.some((q) => q !== own && overlaps(ringOf(q.xy), b))) bad.push(`${l.clubKey}: on a pin's ring`)
    if (!nextToOwn(own, b, pins)) bad.push(`${l.clubKey}: not next to its own pin (rule 1)`)
    names.slice(i + 1).forEach((m) => {
      if (overlaps(b, m.box)) bad.push(`${l.clubKey}/${m.clubKey}: names overlap`)
      else if (strict && overlaps(padBox(b, LABEL_GAP), m.box)) bad.push(`${l.clubKey}/${m.clubKey}: names nearer than LABEL_GAP`)
      if (dist(own.xy, byKey.get(m.clubKey).xy) < SPOT) bad.push(`${l.clubKey}/${m.clubKey}: two names on one spot`)
    })
    const mine = ownLines(own.xy, lines)
    if (crossings(b, mine) > 0) {
      // Rule 4; the most played only where every place next to it lies over a line of its own
      const free = lead === l.clubKey && labelPlaces(own.xy, l.w, own.big).some((c) => open(own, c, pins, bounds, []) && crossings(c.box, mine) === 0)
      if (lead !== l.clubKey || free) bad.push(`${l.clubKey}: over a line of its own (rule 4)`)
    }
  })
  // Rule 2: named whenever a place next to its pin exists
  if (lead && w) {
    const own = byKey.get(lead)
    const can = labelPlaces(own.xy, w, own.big).some((c) => open(own, c, pins, bounds, []))
    if (can && !names.some((l) => l.clubKey === lead)) bad.push(`${lead}: the most played club unnamed with room (rule 2)`)
  }
  return bad.map((x) => `${where}: ${x}`)
}

// ---- placeLabels over synthetic geometries -------------------------------------

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

// Pins in one to three clusters (some on one spot, some a few u apart,
// some far), a replay's arcs between them, names 40 to 140 u wide
function geometry(r, bounds) {
  const [x0, y0, x1, y1] = bounds
  const centres = Array.from({ length: 1 + Math.floor(r() * 3) }, () => [x0 + 20 + r() * (x1 - x0 - 40), y0 + 20 + r() * (y1 - y0 - 40)])
  const n = 2 + Math.floor(r() * 9)
  const pins = Array.from({ length: n }, (_, i) => {
    const c = centres[Math.floor(r() * centres.length)]
    const spread = [2, 14, 40, 120][Math.floor(r() * 4)]
    const xy = [Math.min(x1 - 2, Math.max(x0 + 2, c[0] + (r() - 0.5) * 2 * spread)), Math.min(y1 - 2, Math.max(y0 + 2, c[1] + (r() - 0.5) * 2 * spread))]
    return { clubKey: `k${i}`, label: `Synthetic ${i}`, xy, big: i === 0 && r() < 0.5, w: 40 + Math.floor(r() * 100) }
  })
  const seq = []
  const stops = 2 + Math.floor(r() * 7)
  for (let i = 0; i < stops; i++) {
    let k = Math.floor(r() * n)
    if (seq.length && k === seq[seq.length - 1]) k = (k + 1) % n
    seq.push(k)
  }
  const lines = seq.slice(1).map((k, i) => arcPoints(pins[seq[i]].xy, pins[k].xy, i % 2 ? -1 : 1))
  return { pins, lines }
}

test('placeLabels keeps rules 1, 2 and 4 in 1,200 synthetic geometries, on the land map and on a close-up\'s card', () => {
  const r = rng(52026)
  const bad = []
  let named = 0
  let leadOverOwnLine = 0
  let grazed = 0
  for (let trial = 0; trial < 600; trial++) {
    for (const [strict, bounds] of [[true, LABEL_BOUNDS], [false, CARD_LABEL_BOUNDS]]) {
      const { pins, lines } = geometry(r, bounds)
      const w = (s) => pins.find((p) => p.label === s).w
      const keepFirst = strict
      const placed = placeLabels(pins, w, lines, bounds, { strict, keepFirst })
      const names = [...placed.entries()].map(([clubKey, l]) => ({ ...l, clubKey }))
      named += names.length
      bad.push(...checkNames(`trial ${trial} ${strict ? 'land' : 'card'}`, pins, names, lines, bounds, { strict, lead: keepFirst ? 'k0' : null, w: pins[0].w }))
      const lead = names.find((l) => l.clubKey === 'k0')
      if (keepFirst && lead && crossings(lead.box, ownLines(pins[0].xy, lines))) leadOverOwnLine += 1
      // (names with another pin's dot only grazing their rows, its centre
      // off them, farther across than PIN_AIR: what review round 7 allowed)
      for (const l of names) {
        const own = pins.find((q) => q.clubKey === l.clubKey)
        if (pins.some((q) => dist(q.xy, own.xy) >= SPOT && (q.xy[1] < l.box[1] || q.xy[1] > l.box[3]) && q.xy[1] + 5 > l.box[1] && q.xy[1] - 5 < l.box[3] && across(q.xy, l.box) < ROW_AIR)) grazed += 1
      }
    }
  }
  expect(bad).toEqual([])
  // (the geometries are not all degenerate: most pins get a name)
  expect(named).toBeGreaterThan(2000)
  expect(leadOverOwnLine).toBeLessThan(60)
  expect(grazed).toBeGreaterThan(0)
})

// `fixed`: the names already there are kept clear of and never moved
test('placeLabels with fixed names places only the labelled pin, clear of them', () => {
  const pins = [
    { clubKey: 'a', label: null, xy: [150, 300] },
    { clubKey: 'b', label: 'Synthetic Bee', xy: [151, 302] },
    { clubKey: 'c', label: null, xy: [250, 400] },
  ]
  const fixed = [{ clubKey: 'c', box: [262, 394, 330, 407] }]
  const placed = placeLabels(pins, () => 70, [], LABEL_BOUNDS, { strict: true, fixed })
  expect([...placed.keys()]).toEqual(['b'])
  expect(overlaps(padBox(placed.get('b').box, LABEL_GAP), fixed[0].box)).toBe(false)
})

// ---- Planned films ----------------------------------------------------------------

const VETERAN = { joined_on: '2025-06-01', rounds_before_year: 12 }
const HANDICAP = { handicap: { start: 18.0, end: 16.5 }, series: [{ on: `${YEAR}-04-05`, index: 17.4 }, { on: `${YEAR}-07-12`, index: 16.5 }] }
function seasonFilm(pid, specs) {
  const p = buildPersona(pid, specs, { tenure: VETERAN, ...HANDICAP })
  const raw = JSON.parse(JSON.stringify(p.raw))
  return buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
}
function club(id, name, lat, lng, state) {
  CLUBS[id] = { club_key: `club-${id}`, name, lat, lng, state, country: 'USA' }
  COURSES[id] = { club: id, course_key: `course-${id}`, course: name, num_holes: 18, pars: COURSES.papago.pars, si: COURSES.papago.si, tee_yards: COURSES.papago.tee_yards }
}
const day = (m, d) => `${YEAR}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const S = (c, m, d, extra = {}) => ({ c, on: day(m, d), score: 88, ...extra })

const inMapBox = ([x, y]) => x >= MAP_BOX[0][0] && x <= MAP_BOX[1][0] && y >= MAP_BOX[0][1] && y <= MAP_BOX[1][1]
const mctx = createRecordingCtx()
const widthOf = (s) => measure(mctx, s, 13, TEST_FONTS.sans, 600)

// One prepared map: its pins and arcs on screen in view k
function viewOf(p, k) {
  const v = p.tour.views[k]
  const pins = p.pins.map((pin) => ({ ...pin, xy: toScreen(pin.base, v) })).filter((pin) => inMapBox(pin.xy))
  let last = -1
  p.tour.arcs.forEach((a, i) => { if (a.view === k) last = i })
  const arcs = k === 0 ? p.arcs : p.arcs.slice(0, last + 1)
  const lines = arcs.map((pts) => pts.map((q) => toScreen(q, v)))
  const strict = bordersAlpha(v, p.baseZoom || 1) >= 0.5
  return { pins, lines, strict, bounds: strict ? LABEL_BOUNDS : CARD_LABEL_BOUNDS }
}

// Every rule over one planned film's map; returns what breaks
function auditMap(name, beat, p) {
  const bad = []
  const lead = p.pins[0]
  p.tour.views.forEach((_, k) => {
    const { pins, lines, strict, bounds } = viewOf(p, k)
    const leadHere = k === 0 && lead.label ? lead.clubKey : null
    bad.push(...checkNames(`${name} view ${k}`, pins, p.labels[k], lines, bounds, { strict, lead: leadHere, w: leadHere ? widthOf(lead.label) : null }))
  })
  // Rule 5: an end-line club left off the whole map has no place there
  // round the names placed before it (the most played, the other end club)
  const v0 = viewOf(p, 0)
  const names0 = p.labels[0]
  const before = [lead.clubKey]
  for (const key of beat.data.endKeys || []) {
    if (key === lead.clubKey) continue
    const pin = v0.pins.find((q) => q.clubKey === key)
    if (pin && pin.label && !names0.some((l) => l.clubKey === key)) {
      const fixed = names0.filter((l) => before.includes(l.clubKey))
      // (a club on the spot of one named before it shares that name)
      const shares = fixed.some((l) => dist(v0.pins.find((q) => q.clubKey === l.clubKey).xy, pin.xy) < SPOT)
      const alone = v0.pins.map((q) => (q.clubKey === key ? q : { ...q, label: null }))
      const could = placeLabels(alone, widthOf, v0.lines, v0.bounds, { strict: v0.strict, fixed })
      if (could.size && !shares) bad.push(`${name}: end-line club ${key} unnamed though it had room (rule 5)`)
    }
    before.push(key)
    // (review round 7) never a club on the most played club's spot but that
    // club: that spot wears the most played club's name (rule 2)
    if (key !== lead.clubKey && pin && dist(pin.xy, v0.pins.find((q) => q.clubKey === lead.clubKey).xy) < SPOT) bad.push(`${name}: the end line names ${key}, on the most played club's spot`)
  }
  // The end-line set: the whole map's own names less those by an unnamed
  // end-line club (on its spot, or over or under its pin), never the most
  // played club's or an end-line club's
  const endSet = (p.endLabels && p.endLabels[0]) || names0
  if (endSet.some((l) => !names0.includes(l))) bad.push(`${name}: the end-line set has a name the whole map hasn't`)
  for (const l of names0.filter((m) => !endSet.includes(m))) {
    const xy = v0.pins.find((q) => q.clubKey === l.clubKey).xy
    const by = (beat.data.endKeys || []).filter((key) => !names0.some((m) => m.clubKey === key)).map((key) => v0.pins.find((q) => q.clubKey === key)).filter(Boolean)
      .some((q) => dist(q.xy, xy) < SPOT || overRing(l.box, q.xy))
    if (l.clubKey === lead.clubKey || (beat.data.endKeys || []).includes(l.clubKey) || !by) bad.push(`${name}: ${l.clubKey} left out under the end line`)
  }
  // Rule 3, and 2 and 4 while each caption is on, in every view its club is in
  p.stops.forEach((st, i) => {
    if (!p.captions || !p.captions[i]) return
    p.tour.views.forEach((_, k) => {
      const { pins, lines, strict, bounds } = viewOf(p, k)
      const me = pins.find((q) => q.clubKey === st.clubKey)
      if (!me) return
      const set = p.focusLabels.get(`${k}:${st.clubKey}`) || p.labels[k]
      const where = `${name} stop ${i} view ${k}`
      bad.push(...checkNames(where, pins, set, lines, bounds, { strict, lead: k === 0 ? lead.clubKey : null }))
      const at = (l) => pins.find((q) => q.clubKey === l.clubKey).xy
      set.filter((l) => l.clubKey !== st.clubKey && dist(at(l), me.xy) < SPOT).forEach((l) => bad.push(`${where}: the caption's spot wears ${l.clubKey} (rule 3)`))
      const bare = !set.some((l) => l.clubKey === st.clubKey)
      const kept = (l) => k === 0 && l.clubKey === lead.clubKey
      if (bare) set.filter((l) => !kept(l) && overRing(l.box, me.xy)).forEach((l) => bad.push(`${where}: ${l.clubKey}'s name over or under the bare ring (rule 3)`))
      // every other name stays where it was; a bare ring's neighbour over or under it gives way
      const off = (s) => JSON.stringify(s.filter((l) => dist(at(l), me.xy) >= SPOT).map((l) => [l.clubKey, l.x, l.y]))
      const gave = bare ? (l) => !kept(l) && overRing(l.box, me.xy) : () => false
      if (off(set) !== off(p.labels[k].filter((l) => !gave(l)))) bad.push(`${where}: names off the caption's spot moved`)
      if (k === 0 && p.labels[0].some((l) => l.clubKey === lead.clubKey) && dist(pins.find((q) => q.clubKey === lead.clubKey).xy, me.xy) >= SPOT
        && !set.some((l) => l.clubKey === lead.clubKey)) bad.push(`${where}: the most played club's name dropped (rule 2)`)
    })
  })
  return bad
}

async function mapsOf(film) {
  const out = []
  for (const audience of ['app', 'share']) {
    const plan = planFilm(audience === 'app' ? forAudience(film, 'app') : forAudience(film, 'share', DEFAULT_TOGGLES), { audience })
    const beat = plan.beats.find((b) => b.id === 'map')
    if (!beat) continue
    const prep = await prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: null })
    out.push({ audience, plan, beat, prep, p: prep.byBeat.map })
  }
  return out
}

// A season shaped like a real golfer's (all made up): a home metro of five
// clubs, two of them about a mile apart; a winter trip to three clubs a few
// miles apart on one coast and one inland; one club far west of home
club('fs_home', 'Synthetic Brookside Golf Club', 40.08, -75.31, 'PA')
club('fs_twin', 'Synthetic Mill Run Golf Club', 40.071, -75.296, 'PA')
club('fs_hill', 'Synthetic Hillcrest Golf Club', 40.22, -75.27, 'PA')
club('fs_west', 'Synthetic Westover Links', 39.96, -75.62, 'PA')
club('fs_shore', 'Synthetic Shore Links', 39.83, -75.4, 'PA')
club('fs_heron', 'Synthetic Heron Bay', 27.62, -80.39, 'FL')
club('fs_inlet', 'Synthetic Inlet Golf Club', 27.65, -80.36, 'FL')
club('fs_dunes', 'Synthetic Dunes Golf Club', 27.33, -80.37, 'FL')
club('fs_orchard', 'Synthetic Orchard Hills', 29.19, -82.14, 'FL')
club('fs_prairie', 'Synthetic Prairie Club', 32.75, -97.33, 'TX')
const realShape = () => seasonFilm('77200001', [
  S('fs_home', 1, 10), S('fs_inlet', 2, 14), S('fs_heron', 2, 16), S('fs_dunes', 2, 18, { private: true }), S('fs_heron', 2, 20),
  S('fs_twin', 3, 28), S('fs_orchard', 4, 4), S('fs_home', 4, 18), S('fs_twin', 5, 2), S('fs_home', 5, 9),
  S('fs_hill', 5, 23), S('fs_home', 6, 6), S('fs_twin', 6, 20), S('fs_home', 7, 4), S('fs_west', 7, 18),
  S('fs_home', 8, 1), S('fs_twin', 8, 15), S('fs_prairie', 9, 12), S('fs_home', 9, 26), S('fs_shore', 10, 10),
  S('fs_twin', 10, 24), S('fs_home', 11, 7), S('fs_home', 11, 21), S('fs_twin', 11, 28),
])

// Three clubs, the most played in the middle (review round 5: a caption's
// club placed first took the only room the most played club's name had)
club('tc_home', 'Synthetic Club Home', 39.346, -105.126, 'CO')
club('tc_east', 'Synthetic Club East', 39.972, -75.136, 'PA')
club('tc_west', 'Synthetic Club West', 47.6, -122.305, 'WA')
const threeClubs = () => seasonFilm('77200002', [
  ...Array.from({ length: 30 }, (_, i) => S('tc_home', 1 + Math.floor(i / 3), 1 + (i % 3) * 9)),
  S('tc_east', 3, 15), S('tc_west', 5, 15), S('tc_east', 7, 15), S('tc_west', 9, 15), S('tc_east', 11, 15), S('tc_home', 12, 1),
])

// Seeded synthetic seasons: a home metro and one to four trips
const CENTRES = [[47.6, -122.3], [33.4, -111.9], [40.0, -75.2], [27.9, -82.4], [39.7, -105.0], [36.1, -115.1], [41.9, -87.7], [32.8, -96.8], [29.9, -90.1], [44.9, -93.3]]
const WORDS = ['Harbor', 'Ridge', 'River', 'Mesa', 'Prairie', 'Lakeside', 'Pines', 'Canyon', 'Meadow', 'Bluff', 'Creek', 'Summit', 'Hollow', 'Grove']
function synthetic(seed) {
  const r = rng(seed)
  const home = CENTRES[Math.floor(r() * CENTRES.length)]
  const groups = [home, ...Array.from({ length: 1 + Math.floor(r() * 4) }, () => CENTRES[Math.floor(r() * CENTRES.length)])]
  const ids = []
  groups.forEach((g, gi) => {
    const n = gi === 0 ? 1 + Math.floor(r() * 5) : 1 + Math.floor(r() * 3)
    for (let i = 0; i < n; i++) {
      const id = `sy${seed}_${gi}_${i}`
      const spread = [0.02, 0.1, 0.3, 0.6][Math.floor(r() * 4)]
      const words = 1 + Math.floor(r() * 3)
      const name = `${Array.from({ length: words }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' ')} Golf Club`
      club(id, name, g[0] + (r() - 0.5) * spread, g[1] + (r() - 0.5) * spread, 'CO')
      ids.push({ id, gi })
    }
  })
  const specs = []
  const rounds = 8 + Math.floor(r() * 30)
  for (let i = 0; i < rounds; i++) {
    const pick = r() < 0.5 ? ids[0] : ids[Math.floor(r() * ids.length)]
    specs.push(S(pick.id, 1 + Math.floor(r() * 11), 1 + Math.floor(r() * 28), r() < 0.15 ? { private: true } : {}))
  }
  specs.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
  return seasonFilm(String(77300000 + seed), specs)
}

const PERSONAS_WITH_MAPS = ['typical', 'twoClubs', 'rich', 'richPrivate', 'homeCourse', 'mapMixed', 'allPrivate', 'big', 'roadTrip']

test('every name in every view and under every caption keeps the rules: the personas, a real-shaped season, three clubs', async () => {
  const bad = []
  let maps = 0
  const films = [...PERSONAS_WITH_MAPS.map((id) => [id, filmOf(id)]), ['real-shaped', realShape()], ['three clubs', threeClubs()]]
  for (const [id, film] of films) {
    for (const { audience, beat, p } of await mapsOf(film)) {
      maps += 1
      bad.push(...auditMap(`${id} ${audience}`, beat, p))
      // (these seasons all name their most played club on the whole map)
      if (p.pins[0].label && !p.labels[0].some((l) => l.clubKey === p.pins[0].clubKey)) bad.push(`${id} ${audience}: the most played club unnamed on the whole map`)
    }
  }
  expect(bad).toEqual([])
  expect(maps).toBeGreaterThanOrEqual(19)
}, 60000)

test('...and in 40 seeded synthetic seasons', async () => {
  const bad = []
  let maps = 0
  for (let seed = 1; seed <= 40; seed++) {
    for (const { audience, beat, p } of await mapsOf(synthetic(seed))) {
      maps += 1
      bad.push(...auditMap(`season ${seed} ${audience}`, beat, p))
    }
  }
  expect(bad).toEqual([])
  expect(maps).toBeGreaterThan(40)
}, 120000)

// ---- As drawn ------------------------------------------------------------------------

// The names drawn at t, and where the camera rests
function drawnAt(beat, prep, t) {
  const ctx = createRecordingCtx()
  BEATS.map.draw(ctx, t, beat, prep)
  const p = prep.byBeat.map
  const cam = cameraAt(p.tour, t)
  return { texts: texts(ctx), cam, ls: labelsAt(p.tour, t, cam) }
}

// Review round 5 (focus sets): with three clubs and the most played in the
// middle, its name went missing at every stop at one club (that club's
// name, placed first, took its only room) and from the last stop to the end
// of the map, under "Farthest from (it): ..."
test('three clubs: the most played club\'s name is drawn whenever the camera rests on the whole map', async () => {
  for (const { audience, beat, prep, p } of await mapsOf(threeClubs())) {
    const name = p.pins[0].label
    expect(name).toBe('Synthetic Club Home')
    let checked = 0
    const missing = []
    for (let t = 0; t < beat.dur; t += 0.05) {
      const { texts: drawn, cam, ls } = drawnAt(beat, prep, t)
      if (cam.at !== 0 || ls.set !== 0 || ls.alpha < 1 || t < p.tour.intro) continue
      checked += 1
      if (!drawn.includes(name)) missing.push(+t.toFixed(2))
    }
    expect([audience, missing]).toEqual([audience, []])
    expect(checked).toBeGreaterThan(40)
    // through the end line
    const end = drawnAt(beat, prep, p.tour.endAt + 0.5)
    expect(end.texts).toEqual(expect.arrayContaining([name, expect.stringMatching(/^Farthest/)]))
  }
})

// Review round 5: richPrivate's app film, stop 3 ("Jul 25 · Papago") on the
// whole map. Papago's pin sits on the most played club's spot (1.2 u off);
// the ring wore the most played club's name ("Kierland", on a tag) while the
// caption said Papago. The spot now wears Papago's name or none
test('richPrivate: while a caption is on, the ring never wears another club\'s name', async () => {
  const [{ beat, prep, p }] = (await mapsOf(filmOf('richPrivate'))).filter((m) => m.audience === 'app')
  const i = p.stops.findIndex((st, j) => j > 0 && st.clubKey === 'club-papago')
  expect(i).toBe(3)
  expect(p.captions[i].text).toBe('Jul 25 · Papago')
  const from = p.tour.stopAt[i]
  const to = p.tour.stopAt[i + 1] ?? beat.dur
  let checked = 0
  for (let t = from + 0.2; t < to; t += 0.05) {
    const { texts: drawn, cam, ls } = drawnAt(beat, prep, t)
    if (cam.at !== 0 || ls.set !== 0) continue
    checked += 1
    expect([+t.toFixed(2), drawn.includes('Kierland')]).toEqual([+t.toFixed(2), false])
    // (the other names stay)
    expect(drawn).toContain('Bobby Jones')
  }
  expect(checked).toBeGreaterThan(5)
})

// Every name drawn at t, matched to its entry (two clubs can share a name):
// { clubKey, a: how far in, box } (the map's own and its stops' sets)
function namesDrawnAt(beat, prep, t) {
  const p = prep.byBeat.map
  const ctx = createRecordingCtx()
  BEATS.map.draw(ctx, t, beat, prep)
  const view = cameraAt(p.tour, t).view
  const entries = [...p.labels.flat(), ...[...p.focusLabels.values()].flat()]
  const texts0 = new Set(entries.map((l) => l.text))
  let alpha = 1
  let align = 'start'
  const out = []
  for (const e of ctx.__log) {
    if (e[0] === 'set:globalAlpha') alpha = e[1]
    if (e[0] === 'set:textAlign') align = e[1]
    if (e[0] !== 'fillText' || !texts0.has(String(e[1]))) continue
    const drawn = { text: e[1], align, x: e[2], y: e[3] }
    const hit = entries.find((l) => {
      const q = toScreen(p.byKey.get(l.clubKey).base, view)
      return l.text === drawn.text && l.align === drawn.align && Math.abs(q[0] + l.dx - drawn.x) < 0.5 && Math.abs(q[1] + l.dy - drawn.y) < 0.5
    })
    if (!hit) throw new Error(`a name drawn that no set has, at ${t}`)
    const q = toScreen(p.byKey.get(hit.clubKey).base, view)
    const x0 = q[0] + hit.dx + hit.box[0] - hit.x
    out.push({ clubKey: hit.clubKey, id: `${hit.clubKey}:${hit.align}:${hit.dx},${hit.dy}`, a: alpha, box: [x0, q[1] + hit.dy - 10.5, x0 + (hit.box[2] - hit.box[0]), q[1] + hit.dy + 2] })
  }
  return out
}

// The film without its basemap (borders are no names, and slow to record)
const noLand = (prep) => ({ ...prep, byBeat: { ...prep.byBeat, map: { ...prep.byBeat.map, rings: [] } } })

// Review round 6, as drawn at the video's 30 frames a second, over every
// map: (a) no name appears or vanishes in one frame (a stop's set swapped
// in and out at once: "Kierland" at full strength in one frame and gone in
// the next); (b) while a stop's ring is fully in, its spot wears its
// club's name or none, and a bare ring has no other club's name over or
// under it, the most played club's excepted (in a close-up the ringed pin
// had no name and its neighbour's sat 25 u above it, over the ring's
// column); (c) under the end line, every end-line club named on the whole
// map is drawn (the last stop's set outlived its ring and left the club
// the end line names unnamed)
// Review round 7, the same frames: (d) no two names on screen at once on
// one spot, nor over each other (a swap on one spot cross-faded, the two
// names printed over each other); (e) while the camera leaves a view no
// name there fades in (a name the last stop hid came back, to about 19%,
// as the camera flew out of the close-up); (f) under the end line an
// end-line club with no name has no other club's name on its spot or over
// or under its pin, the most played club's and the other end club's
// excepted (the only name by the unnamed Winter Park pin, under the line
// that named it, was "Bobby Jones")
async function auditDrawn(name, film) {
  const bad = []
  let frames = 0
  for (const { audience, beat, prep: full } of await mapsOf(film)) {
    const prep = noLand(full)
    const p = prep.byBeat.map
    const tour = p.tour
    const where = `${name} ${audience}`
    const lead = p.pins[0].clubKey
    const endKeys = beat.data.endKeys || []
    let prev = new Map()
    let prevMove = null
    for (let f = 0; f / 30 < beat.dur; f++) {
      const t = f / 30
      const drawn = namesDrawnAt(beat, prep, t)
      frames += 1
      const now = new Map(drawn.map((n) => [n.id, n.a]))
      for (const id of new Set([...now.keys(), ...prev.keys()])) {
        if (Math.abs((now.get(id) || 0) - (prev.get(id) || 0)) > 0.5) bad.push(`${where} t ${t.toFixed(2)}: ${id.split(':')[0]} in one frame (${prev.get(id) || 0} to ${now.get(id) || 0})`)
      }
      const cam = cameraAt(tour, t)
      // (e)
      if (cam.move && prevMove === cam.move) {
        for (const [id, a] of now) if (a > (prev.get(id) || 0) + 1e-9) bad.push(`${where} t ${t.toFixed(2)}: ${id.split(':')[0]} fades in while the camera leaves`)
      }
      prevMove = cam.move
      prev = now
      // (d)
      if (cam.at !== null) {
        const on = drawn.filter((n) => n.a > 0)
        const xyOf = (n) => toScreen(p.byKey.get(n.clubKey).base, cam.view)
        on.forEach((n, j) => on.slice(j + 1).forEach((m) => {
          if (n.clubKey !== m.clubKey && dist(xyOf(n), xyOf(m)) < SPOT) bad.push(`${where} t ${t.toFixed(2)}: ${n.clubKey} and ${m.clubKey} at once on one spot`)
          if (n.id !== m.id && overlaps(n.box, m.box)) bad.push(`${where} t ${t.toFixed(2)}: ${n.clubKey} and ${m.clubKey} over each other`)
        }))
      }
      // (f)
      if (cam.at === 0 && t >= tour.endAt + 0.4) {
        const on = drawn.filter((n) => n.a > 0)
        for (const key of endKeys) {
          if (on.some((n) => n.clubKey === key)) continue
          const xy = toScreen(p.byKey.get(key).base, cam.view)
          on.filter((n) => n.clubKey !== lead && !endKeys.includes(n.clubKey))
            .filter((n) => dist(toScreen(p.byKey.get(n.clubKey).base, cam.view), xy) < SPOT || overRing(n.box, xy))
            .forEach((n) => bad.push(`${where} t ${t.toFixed(2)}: ${n.clubKey}'s name by the unnamed end-line club ${key}`))
        }
      }
      let i = -1
      tour.stopAt.forEach((at, j) => { if (t >= at) i = j })
      if (i < 0 || !p.captions[i] || cam.at === null || t < tour.stopAt[i] + 0.15 || t >= tour.replayEnd || labelsAt(tour, t, cam).alpha < 1) continue
      const xy = toScreen(p.stops[i].base, cam.view)
      const on = drawn.filter((n) => n.a > 0.01)
      const spot = on.filter((n) => dist(toScreen(p.byKey.get(n.clubKey).base, cam.view), xy) < SPOT)
      if (spot.some((n) => n.clubKey !== p.stops[i].clubKey)) bad.push(`${where} t ${t.toFixed(2)}: the ring wears another club's name`)
      if (!spot.length) {
        on.filter((n) => !(cam.at === 0 && n.clubKey === lead) && overRing(n.box, xy))
          .forEach((n) => bad.push(`${where} t ${t.toFixed(2)}: ${n.clubKey}'s name over or under the bare ring`))
      }
    }
    const end = new Set(namesDrawnAt(beat, prep, tour.endAt + 0.5).filter((n) => n.a >= 1).map((n) => n.clubKey))
    for (const key of [lead, ...(beat.data.endKeys || [])]) {
      if (p.labels[0].some((l) => l.clubKey === key) && !end.has(key)) bad.push(`${where}: ${key} named on the whole map but not under the end line`)
    }
  }
  return { bad, frames }
}

test('as drawn, frame by frame: no name pops, a bare ring wears no neighbour\'s name, the end line\'s clubs are named', async () => {
  const bad = []
  let frames = 0
  const films = [
    ...PERSONAS_WITH_MAPS.map((id) => [id, filmOf(id)]), ['real-shaped', realShape()], ['three clubs', threeClubs()],
    ...Array.from({ length: 40 }, (_, i) => [`season ${i + 1}`, synthetic(i + 1)]),
  ]
  for (const [id, film] of films) {
    const r = await auditDrawn(id, film)
    bad.push(...r.bad)
    frames += r.frames
  }
  expect(bad).toEqual([])
  expect(frames).toBeGreaterThan(20000)
}, 180000)

// The cases the review found: the stop's set comes in with its ring and the
// map's own names come back as the last ring fades (0.2 s). Review round
// 7: on one spot the swap was a cross-fade, "Kierland" and "Papago" printed
// over each other for about 0.1 s in the shared film; now the name going
// is out (NAME_SWAP) before the one coming fades in (NAME_SWAP), out
// before the ring is fully in (CAPTION_IN)
test('richPrivate: on their spot Kierland\'s name is out before Papago\'s comes in; a season\'s last stop gives its spot back as its ring fades', async () => {
  expect(NAME_SWAP).toBe(0.1)
  const maps = await mapsOf(filmOf('richPrivate'))
  const name = (beat, prep, key) => (t) => namesDrawnAt(beat, prep, t).filter((n) => n.clubKey === key).reduce((a, n) => Math.max(a, n.a), 0)
  // the shared film's first stop, Papago, on the whole map
  const share = maps.find((m) => m.audience === 'share')
  const sp = share.p
  expect(sp.captions[0].text).toBe('Feb 7 · Papago')
  const s = sp.tour.stopAt[0]
  const kier = name(share.beat, noLand(share.prep), 'club-kierland')
  const papago = name(share.beat, noLand(share.prep), 'club-papago')
  expect(kier(s - 0.01)).toBe(1)
  expect(papago(s - 0.01)).toBe(0)
  expect(kier(s + NAME_SWAP / 2)).toBeCloseTo(0.5, 6)
  expect(kier(s + NAME_SWAP)).toBe(0)
  expect(papago(s + NAME_SWAP)).toBe(0)
  expect(papago(s + 1.5 * NAME_SWAP)).toBeCloseTo(0.5, 6)
  expect(papago(s + 2 * NAME_SWAP)).toBe(1)
  for (let t = s - 0.05; t < s + 0.3; t += 0.005) expect([+t.toFixed(3), kier(t) > 0 && papago(t) > 0]).toEqual([+t.toFixed(3), false])
  // the app film's Papago stop (3): Kierland's name goes, Papago's spot
  // stays bare, and Bobby Jones's, hidden by the Winter Park stop before
  // it, comes back only once Kierland's is out
  const app = maps.find((m) => m.audience === 'app')
  const p = app.p
  const i = p.stops.findIndex((st, j) => j > 0 && st.clubKey === 'club-papago')
  expect(p.captions[i].text).toBe('Jul 25 · Papago')
  const a = p.tour.stopAt[i]
  const kierApp = name(app.beat, noLand(app.prep), 'club-kierland')
  const bobby = name(app.beat, noLand(app.prep), 'club-bobbyjones')
  expect(bobby(a - 0.01)).toBe(0)
  expect(kierApp(a + NAME_SWAP)).toBe(0)
  expect(bobby(a + 2 * NAME_SWAP)).toBe(1)
  for (let t = a - 0.05; t < a + 0.3; t += 0.005) expect([+t.toFixed(3), kierApp(t) > 0 && bobby(t) > 0]).toEqual([+t.toFixed(3), false])
  expect(focusAt(p.tour, p.stops.map((st, j) => (p.captions[j] ? st.clubKey : null)), p.tour.replayEnd + 0.1)).toEqual(expect.objectContaining({ now: null, end: true, k: 0.5 }))
})

// Review round 7: a name the last stop's set hid (over or under its bare
// ring) faded back in, to about 19%, while the camera flew out of the
// close-up to the whole map. A seeded season whose last stop is in a
// close-up and hides a name there: while the camera leaves, only the names
// on screen as it began to move are drawn, each fading out
test('a name the last stop hid stays hidden while the camera flies out of the close-up', async () => {
  const [{ beat, prep: full, p }] = (await mapsOf(synthetic(7))).filter((m) => m.audience === 'share')
  const prep = noLand(full)
  const tour = p.tour
  const back = tour.moves[tour.moves.length - 1]
  expect([back.to, back.t0]).toEqual([0, tour.replayEnd])
  const last = p.stops[p.stops.length - 1].clubKey
  const hidden = p.labels[back.from].filter((l) => !(p.focusLabels.get(`${back.from}:${last}`) || p.labels[back.from]).includes(l))
  expect(hidden.length).toBeGreaterThan(0)
  const at0 = new Map(namesDrawnAt(beat, prep, back.t0).map((n) => [n.id, n.a]))
  expect(hidden.some((l) => [...at0.keys()].some((id) => id.startsWith(`${l.clubKey}:`)))).toBe(false)
  let prev = at0
  for (let t = back.t0; t <= back.t0 + 0.2; t += 1 / 120) {
    const now = new Map(namesDrawnAt(beat, prep, t).map((n) => [n.id, n.a]))
    for (const [id, a] of now) {
      expect([+t.toFixed(3), id, at0.has(id), a <= (prev.get(id) ?? 0) + 1e-9]).toEqual([+t.toFixed(3), id, true, true])
    }
    prev = now
  }
})
