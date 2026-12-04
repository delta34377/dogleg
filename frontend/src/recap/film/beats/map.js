// The map (8.0-11.5 s, both audiences when it has 2+ pins): the courses of
// the year on a map of the lower 48 (or of their region), then the season
// replayed in date order, an arc from each course to the next, and one line
// about distance. A camera (recap/mapTour.js) draws each arc where it reads:
// on the whole map when it is long enough there, else zoomed in on the group
// of nearby courses it belongs to (or the two groups it joins), and comes
// back to the whole map for the end line (founder feedback round 1: trips
// between nearby clubs drew lines too short to see).
// In the shared film every pin is the same size (no "home" spot); labels,
// dated replay captions and the end line need course names on.
//
// Basemap: film/usStates.json, generated once from us-atlas 3.0.1
// states-10m.json (US Census Bureau boundaries; us-atlas is ISC licensed,
// Copyright 2013-2019 Michael Bostock), simplified with topojson-simplify
// 3.0.3 (keep 0.2), converted with topojson-client 3.1.0 feature(): lower 48
// + DC, [lon, lat] rounded to 3 decimals. prepareFilm loads it by dynamic
// import (its own chunk) only when a plan has a map. No runtime topojson or
// d3-geo: film/albers.js projects.

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath, trackedWidth } from '../text'
import { MAP_BOX, OVERVIEW, SAME_SPOT, TOUR, baseProjection, cameraAt, toScreen, viewRect } from '../../mapTour'
import { nationalProjection } from '../albers'
import { segmentHitsBox } from './handicap'
import { COL_W, X0, big, caps, ctxScale, dot, drawWatermark, faded, fillRound, sans } from '../kit'
import { stateName } from '../../states'

export { MAP_BOX }
// Labels stay in the map box; on the card (a close-up, or a map drawn as
// close as a metro area) they keep 8 u inside its edge, which they used to
// run up to
export const LABEL_BOUNDS = [24, 180, 336, 500]
export const CARD_LABEL_BOUNDS = [32, 188, 328, 492]
const MAX_LABELS = 8
const CARD_R = 18
// The replay's arcs (founder feedback round 2: the settled arcs, faded to a
// third in light green on the light map, all but vanished): green-700, at
// least this wide (7.5 px in the 1080 video) and 3 u in a close-up, so a
// line is never a hairline nor fat at any zoom. The arc being drawn is
// orange (the flag's colour) until the next one starts; then it settles to
// green, never below SETTLED_ALPHA
export const ARC_WIDTH = 2.5
export const ARC_WIDTH_CLOSE = 3
export const SETTLED_ALPHA = 0.85
export const arcWidth = (view) => ARC_WIDTH + (ARC_WIDTH_CLOSE - ARC_WIDTH) * seg(Math.log(view.s), 0, Math.log(4))

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const inside = (a, b) => a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3]

// (does a polyline pass through a label's box, with 2 u of air? Its first
// and last 20 u leave or reach a pin, so run beside that pin's label)
const END_AIR = 20
const crossesLine = (box, pts) => pts.some((q, i) => {
  if (i === 0) return false
  const a = pts[i - 1]
  const near = (p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < END_AIR || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) < END_AIR
  if (near(a) && near(q)) return false
  return segmentHitsBox(a, q, box, 2)
})
// How many arcs run through a label's box
export const crossings = (box, lines) => lines.filter((pts) => crossesLine(box, pts)).length

// The names on the map (`placeLabels`). After four review rounds of
// patched edge cases (review round 5, the lead's rules), these hold in
// every view, for every name, in this order:
// 1. A name is only ever drawn next to its own pin: nearer its own pin than
//    any other pin, and never level with another club's pin (its centre on
//    the name's rows within ROW_AIR across, or its dot reaching them within
//    PIN_AIR: a name on a pin's row, beside it, reads as that pin's name;
//    verify round 2, `levelWith`). With no such place the name is left out
//    (the replay's caption or the end line names the club).
// 2. The most played club (the first pin, `keepFirst`: the app film's
//    ringed pin, the anchor of "Farthest from ...") is named on the whole
//    map: it is placed first, so another name gives way to it, and where
//    every place next to its pin lies over a line of its own it takes the
//    one fewest of them cross, on a tag. Only where no place is next to its
//    own pin (rule 1) is it left out.
// 3. While a replay stop's ring is on (its caption up, until the replay
//    ends), the names on its club's spot (pins within 10 u, which share
//    one name) are the caption's club's or none (`focusLabels` in prepare,
//    never a re-placed view: the other names stay as they are), and a ring
//    left bare has no other club's name over or under it (`besideRing`:
//    that name read as the ringed pin's; review round 6). The most played
//    club's name on the whole map stays (rule 2). The names change with
//    the ring: in as it fades in, back as it fades out (`focusAt`); where
//    names go and others come, the ones going are out before the new ones
//    come in (`namesAt`, NAME_SWAP), never two at once on one spot.
// 4. No other name covers a line to or from its own pin (review round 4:
//    the year's last trip ran into its club's name, on a tag, and only a
//    3 u stub reached the pin).
// 5. The end line's clubs come right after the most played (prepare
//    orders the whole map's pins so), named where 1 to 4 allow. Under the
//    end line, one left unnamed has no other club's name on its spot or
//    over or under its pin (`endLabels`, as rule 3 for a bare ring; the
//    most played club's name stays), and the shared film's end line never
//    names a club on the most played club's spot but that club
//    (derive.js).
// Within those: a name never touches another name, a pin's ring (r 9) or
// the map's edge; on the land map (`strict`) it keeps LABEL_GAP from the
// names placed, while a close-up's card takes a place nearer than that
// rather than leave a club unnamed (verify round 1: two names 6 u apart
// read as one block). PIN_AIR from other pins is a preference. Then a
// place beside, above or below the pin that no arc crosses, else a
// diagonal one, else the one the fewest arcs cross (a straight place
// first), on a small white tag (`crossed`) so the arc runs under the name,
// not through its letters.
// `fixed`: names already on the map ({ box }), kept clear of, as a focus
// set's are; a pin without a label is never named but counts as a pin
export const LABEL_GAP = 10
export const PIN_AIR = 16
export const ROW_AIR = 40
const near = (box, gap) => [box[0] - gap, box[1] - gap, box[2] + gap, box[3] + gap]
const pinToBox = (xy, b) => Math.hypot(Math.max(b[0] - xy[0], 0, xy[0] - b[2]), Math.max(b[1] - xy[1], 0, xy[1] - b[3]))
// (a pin on the box's rows: its centre on them, within ROW_AIR of the box
// across, or its dot (r 5) reaching into them within PIN_AIR. A pin that
// only grazes the rows from above or below, farther off than a name sits
// from its own pin, is not beside it: their own film's last club lost the
// only place it had, centred over its pin, to a pin 35 u to the left whose
// dot reached 2 u into the name's top row; review round 7)
export const levelWith = (xy, b) => {
  const across = Math.max(b[0] - xy[0], 0, xy[0] - b[2])
  if (xy[1] >= b[1] && xy[1] <= b[3]) return across < ROW_AIR
  return xy[1] + 5 > b[1] && xy[1] - 5 < b[3] && across < PIN_AIR
}
// (the lines that start or end at a pin, or at a pin on the same spot)
export const ownLines = (xy, lines) => lines.filter((pts) => pts.length > 1
  && [pts[0], pts[pts.length - 1]].some((q) => Math.hypot(q[0] - xy[0], q[1] - xy[1]) < 10))
// Pins closer than this on screen are one spot: they share one name
// (mapTour.js, where the shared film's end line uses it too)
export { SAME_SPOT }
// The places a name of width w can take round a pin at [x, y] (the app's
// most played pin, `big`, is ringed wider), its text's anchor and its box
export function labelPlaces([x, y], w, big = false) {
  const o = big ? 13 : 12
  const d = o - 3
  return [
    { x: x + o, y: y + 4.5, align: 'left', box: [x + o, y - 6, x + o + w, y + 7] },
    { x: x - o, y: y + 4.5, align: 'right', box: [x - o - w, y - 6, x - o, y + 7] },
    { x, y: y - 14, align: 'center', box: [x - w / 2, y - 25, x + w / 2, y - 12] },
    { x, y: y + 24, align: 'center', box: [x - w / 2, y + 13, x + w / 2, y + 26] },
    { x: x + d, y: y - d - 2, align: 'left', box: [x + d, y - d - 13, x + d + w, y - d] },
    { x: x + d, y: y + d + 11, align: 'left', box: [x + d, y + d, x + d + w, y + d + 13] },
    { x: x - d, y: y - d - 2, align: 'right', box: [x - d - w, y - d - 13, x - d, y - d] },
    { x: x - d, y: y + d + 11, align: 'right', box: [x - d - w, y + d, x - d, y + d + 13] },
  ]
}
// Rule 3 for a bare ring: another club's name over or under it, within
// RING_NAME_AIR of its pin and across the ring's column (r 7.5), reads as
// the ringed pin's name (review round 6: in a close-up the ringed pin had
// no name and its neighbour's sat 25 u above it, the ring under the
// middle of its text)
export const RING_NAME_AIR = 30
export const besideRing = (box, xy) => pinToBox(xy, box) < RING_NAME_AIR && box[0] < xy[0] + 7.5 && box[2] > xy[0] - 7.5
// Rule 1 for a box: nearer the pin at xy than any pin of `pins` off its
// spot, and level with none of them
const nextToOwnPin = (xy, box, pins) => pins.every((q) => Math.hypot(q.xy[0] - xy[0], q.xy[1] - xy[1]) < SAME_SPOT
  || (pinToBox(q.xy, box) > pinToBox(xy, box) && !levelWith(q.xy, box)))
export function placeLabels(pins, measureFn, lines = [], bounds = LABEL_BOUNDS, { strict = false, keepFirst = false, fixed = [] } = {}) {
  const placed = fixed.map((l) => l.box)
  // Every pin may wear a ring (r 7.5 while the replay stops there, r 9 round
  // the app's most-played pin): labels keep clear of it
  const taken = pins.map((p) => [p.xy[0] - 9, p.xy[1] - 9, p.xy[0] + 9, p.xy[1] + 9])
  const out_ = new Map()
  const labelled = []
  const lead = keepFirst ? pins.find((p) => p.label) : null
  for (const pin of pins) {
    if (!pin.label || placed.length >= MAX_LABELS) continue
    // Pins on (nearly) the same spot at this scale share the first one's label
    if (labelled.some((q) => Math.hypot(q.xy[0] - pin.xy[0], q.xy[1] - pin.xy[1]) < SAME_SPOT)) continue
    const w = measureFn(pin.label)
    const candidates = labelPlaces(pin.xy, w, pin.big)
    const touches = (c) => !inside(c.box, bounds)
      || placed.some((b) => overlaps(b, c.box))
      || taken.some((b, i) => pins[i] !== pin && overlaps(b, c.box))
    const own = ownLines(pin.xy, lines)
    const unstacked = (c) => !placed.some((b) => overlaps(near(b, LABEL_GAP), c.box))
    const pinAir = (c) => !pins.some((q) => Math.hypot(q.xy[0] - pin.xy[0], q.xy[1] - pin.xy[1]) >= SAME_SPOT && pinToBox(q.xy, c.box) < PIN_AIR)
    const ownCrossings = (c) => crossings(c.box, own)
    // Rule 1, and a place clear of the other names, rings and the edge
    const nextTo = candidates.filter((c) => !touches(c) && nextToOwnPin(pin.xy, c.box, pins))
    // Rule 4
    const sound = nextTo.filter((c) => !ownCrossings(c))
    const apart = sound.filter(unstacked)
    const roomy = apart.filter(pinAir)
    let fits = roomy.length ? roomy : apart.length || strict ? apart : sound
    if (!fits.length && pin === lead) {
      // Rule 2: the most played club over a line of its own rather than unnamed
      const kept = strict ? nextTo.filter(unstacked) : nextTo
      const least = Math.min(...kept.map(ownCrossings))
      fits = kept.filter((c) => ownCrossings(c) === least)
    }
    let ok = null
    let crossed = 0
    if (fits.length) {
      const scored = fits.map((c) => ({ c, n: crossings(c.box, lines), straight: candidates.indexOf(c) < 4 }))
      const best = scored.find((s) => s.straight && !s.n) || scored.find((s) => !s.n)
        || scored.reduce((a, b) => (b.n < a.n || (b.n === a.n && b.straight && !a.straight) ? b : a))
      ok = best.c
      crossed = best.n
    }
    if (ok) {
      placed.push(ok.box)
      labelled.push(pin)
      out_.set(pin.clubKey, { text: pin.label, x: ok.x, y: ok.y, align: ok.align, crossed: crossed > 0, w, box: ok.box })
    }
  }
  return out_
}

// A quadratic arc from a to b, its control point 25% of the chord to one side
export function arcPoints(a, b, side, n = 24) {
  const mx = (a[0] + b[0]) / 2
  const my = (a[1] + b[1]) / 2
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const cx = mx - dy * 0.25 * side
  const cy = my + dx * 0.25 * side
  const pts = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    pts.push([
      (1 - u) * (1 - u) * a[0] + 2 * (1 - u) * u * cx + u * u * b[0],
      (1 - u) * (1 - u) * a[1] + 2 * (1 - u) * u * cy + u * u * b[1],
    ])
  }
  return pts
}

// The land: states filled pale gray with white borders, like a light map
// app (a regional map shows only a few states, often one: its borders are
// a little wider so they still read; verify round 2). The sea is the
// frame's white; closer in, the land fades into the card (bordersAlpha)
const BORDERS = Object.freeze({ regional: { color: COLORS.white, width: 1.5 }, national: { color: COLORS.white, width: 1 } })

// (zoomed in on a national map, the few borders left in view are drawn as
// a regional map's)
function strokeRings(ctx, rings, view, scope) {
  const b = scope === 'regional' || view.s >= 1.5 ? BORDERS.regional : BORDERS.national
  const rect = viewRect(view)
  ctx.beginPath()
  for (const ring of rings) {
    if (!overlaps(ring.box, rect) && !inside(ring.box, rect) && !inside(rect, ring.box)) continue
    ring.pts.forEach((q, i) => {
      const [x, y] = toScreen(q, view)
      if (i) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    })
    ctx.closePath()
  }
  ctx.fillStyle = COLORS.track
  ctx.fill()
  ctx.strokeStyle = b.color
  ctx.lineWidth = b.width
  ctx.lineJoin = 'round'
  ctx.stroke()
}

// A label with a white halo, so it reads over land and borders; on a white
// tag when an arc runs through its place (`w`: its measured width)
function haloText(ctx, text, x, y, { px, family, weight = 600, color, align = 'left', tag = false, w = 0 }) {
  if (tag && w > 0) {
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    fillRound(ctx, x0 - 4, y - px * 0.78 - 3, w + 8, px + 5, 6, COLORS.white)
  }
  ctx.save()
  try {
    ctx.font = `${weight} ${px}px ${family}`
    ctx.textAlign = align
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 3.5
    ctx.strokeStyle = COLORS.white
    ctx.strokeText(String(text), x, y)
  } finally {
    ctx.restore()
  }
  paint(ctx, text, x, y, { px, family, weight, color, align })
}

// Borders and arcs are drawn inside the map box only: a state or the
// border with Mexico that runs past it would otherwise cross the title, the
// replay caption and the watermark (verify round 3). The box's corners are
// rounded like the card's, so an arc that leaves a close-up never pokes
// past a corner
export function clipToMap(ctx) {
  const [[x0, y0], [x1, y1]] = MAP_BOX
  roundRectPath(ctx, x0, y0, x1 - x0, y1 - y0, CARD_R)
  ctx.clip()
  ctx.beginPath()
  ctx.rect(x0, y0, x1 - x0, y1 - y0)
  ctx.clip()
}

// (the land sits in a card with rounded corners; a regional map fills it)
function paintBorders(ctx, rings, view, scope) {
  ctx.save()
  try {
    clipToMap(ctx)
    strokeRings(ctx, rings, view, scope)
  } finally {
    ctx.restore()
  }
}

const inMapBox = ([x, y]) => x >= MAP_BOX[0][0] && x <= MAP_BOX[1][0] && y >= MAP_BOX[0][1] && y <= MAP_BOX[1][1]

// An arc bends to its usual side unless that takes it out of the map box and
// the other side doesn't (the clip still guards the rest)
export function arcInBox(a, b, side) {
  const first = arcPoints(a, b, side)
  if (first.every(inMapBox)) return first
  const other = arcPoints(a, b, -side)
  return other.filter(inMapBox).length > first.filter(inMapBox).length ? other : first
}

function drawPolyline(ctx, pts, k) {
  const m = Math.max(1, Math.round((pts.length - 1) * k))
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i <= m; i++) ctx.lineTo(pts[i][0], pts[i][1])
  ctx.stroke()
}

// The end line: one line at 15 u when it fits (baseline 522); otherwise two,
// broken after the colon ("Farthest from Papago:" / "Coyote Hills, 344
// miles"), so a long pair of names never cuts off the miles (verify round 3).
// Measured at the weight it is drawn at
export const END_LINE_Y = 522
export const END_LINES_Y = [518, 537]
const LINE_WEIGHT = 600
export function fitEndLine(mctx, d, family) {
  if (!d.endLine) return null
  const fit = (s) => fitText(mctx, s, COL_W, { px: 15, minPx: 13, family, weight: LINE_WEIGHT })
  if (measure(mctx, d.endLine, 15, family, LINE_WEIGHT) <= COL_W || !Array.isArray(d.endParts)) {
    return [{ ...fit(d.endLine), y: END_LINE_Y }]
  }
  return d.endParts.map((part, i) => ({ ...fit(part), y: END_LINES_Y[i] }))
}

// An arc between two points of the whole map (base u), bending to its usual
// side unless that takes it out of the box in the view it is drawn in
export function arcInView(a, b, side, view) {
  const inBox = (pts) => pts.filter((q) => inMapBox(toScreen(q, view))).length
  const first = arcPoints(a, b, side)
  if (inBox(first) === first.length) return first
  const other = arcPoints(a, b, -side)
  return inBox(other) > inBox(first) ? other : first
}

// When pin i of n pops in (0.25 s each), from 0.4 s, so that every label
// on the whole map is fully in INTRO_HOLD before the replay starts (at the
// tour's intro: 1.5 s, or down to 1.0 s when a busy replay needs the time),
// when the camera may fly to a close-up. (Review round 4: with a 1.05 s
// intro the last name was fully in just as the camera moved off, the whole
// opening map readable for about 0.2 s; at 1.5 s the last name never held
// either.) With the shortest intro every pin pops at 0.4 s
export const INTRO_HOLD = 0.35
export const popAt = (i, n, intro = TOUR.intro) => 0.4 + (Math.max(0, intro - 0.65 - INTRO_HOLD) * i) / Math.max(1, n)
// Its label fades in just after it (over 0.15 s at least), fully in by
// INTRO_HOLD before the intro's end
export const labelFadeIn = (i, n, intro = TOUR.intro) => {
  const s = popAt(i, n, intro)
  return [s + 0.1, Math.min(s + 0.4, intro - INTRO_HOLD)]
}

// A view as a cache key: what it shows, to 0.01 u and 0.0001x
export const viewKey = (v) => `${v.cx.toFixed(2)},${v.cy.toFixed(2)},${v.s.toFixed(4)}`

const NO_TOUR = Object.freeze({ views: [OVERVIEW], moves: [], stopAt: [], arcs: [], replayEnd: null, endAt: 5.6, intro: TOUR.intro })

// Which view's labels show, and how far in: they ride with their pins, fade
// out as the camera starts to move and in once it is at rest. (They were
// placed for the view at rest: fading in over the move's last 0.2 s, while
// the pins were still closer together, two of them overlapped for a frame)
export const LABELS_IN = 0.15
export function labelsAt(tour, t, cam) {
  if (cam.move) {
    const m = cam.move
    if (t < m.t0 + 0.15) return { set: m.from, alpha: 1 - seg(t, m.t0, m.t0 + 0.15) }
    return { set: m.to, alpha: 0 }
  }
  let arrived = null
  for (const m of tour.moves || []) if (m.t1 <= t) arrived = m.t1
  return { set: cam.at, alpha: arrived === null ? 1 : seg(t, arrived, arrived + LABELS_IN) }
}

// The land (its fill and the state borders) fades out as the camera zooms
// in, gone by 3x: the basemap is drawn for the whole country, and closer in
// its simplified coastlines and borders are a few straight lines in the
// wrong place (founder feedback round 2: coastal courses "in the sea"). A
// regional map drawn about as close as a metro area (`baseZoom`, its scale
// over the national map's) is a close-up from the start: a plain card
export const LAND_FADE = Object.freeze({ from: 1.5, to: 3, regionalFrom: 12, regionalTo: 24 })
export const bordersAlpha = (view, baseZoom = 1) => (1 - seg(Math.log(view.s), Math.log(LAND_FADE.from), Math.log(LAND_FADE.to)))
  * (1 - seg(Math.log(baseZoom * view.s), Math.log(LAND_FADE.regionalFrom), Math.log(LAND_FADE.regionalTo)))

// As the land fades out, the map's card fills in plain, in the land's own
// colour (as a metro-area map, all land, fills it): the pins and arcs still
// sit on it, its edge still frames them, and nothing draws a coastline
function paintCloseUpCard(ctx) {
  const [[x0, y0], [x1, y1]] = MAP_BOX
  fillRound(ctx, x0, y0, x1 - x0, y1 - y0, CARD_R, COLORS.track)
}

// Where a close-up is: the state (or two) of the pins in it, in the card's
// corner, as the land fades out (the plain card alone gave no cue of where
// the camera had gone). A corner the view's pins and labels leave free:
// bottom left, bottom right, top left, top right; none when all are taken
const REGION_PLACES = [
  { x: 36, y: 486, align: 'left' }, { x: 324, y: 486, align: 'right' },
  { x: 36, y: 206, align: 'left' }, { x: 324, y: 206, align: 'right' },
]
export function regionLabel(statesInView, measureW, taken) {
  const codes = [...new Set(statesInView.filter(Boolean))].filter((c) => stateName(c))
  if (!codes.length || codes.length > 2) return null
  // The states' names, or (two long names in a busy card) their codes
  for (const text of [codes.map(stateName).join(' · ').toUpperCase(), codes.join(' · ')]) {
    const w = measureW(text)
    for (const pl of REGION_PLACES) {
      const x0 = pl.align === 'right' ? pl.x - w : pl.x
      const box = [x0 - 2, pl.y - 12, x0 + w + 2, pl.y + 4]
      if (!taken.some((b) => overlaps(b, box))) return { text, x: pl.x, y: pl.y, align: pl.align, box }
    }
  }
  return null
}

// Rule 3 over time: whose names are in force at t (`now`, the current
// stop's club while its ring is on, else null: the view's own names), the
// ones before (`was`) and how far the change is in (k). A stop's names
// come in with its caption and ring (CAPTION_IN) and the view's own come
// back as the last ring fades at the replay's end (RING_OUT). (Review
// round 6: a stop's set swapped in in one frame, and the last stop's set
// stayed through the end line, after its ring had gone, leaving a club the
// end line names unnamed.) captioned[i]: stop i's club key when it has a
// caption, else null
// `end`: from the replay's end (or, with no replay, from the end line) the
// whole map wears its end-line set (`endLabels`); `was` is then the last
// stop's club, or null (the view's own names) with no replay
export const CAPTION_IN = 0.15
export const RING_OUT = 0.2
export function focusAt(tour, captioned, t) {
  let i = -1
  ;(tour.stopAt || []).forEach((at, j) => { if (t >= at) i = j })
  const endAt = tour.replayEnd ?? (i < 0 && Number.isFinite(tour.endAt) ? tour.endAt : null)
  const key = (j) => (j >= 0 ? captioned[j] || null : null)
  if (endAt != null && t >= endAt) return { now: null, was: key(i), end: true, k: seg(t, endAt, endAt + RING_OUT), at: endAt }
  if (i < 0) return { now: null, was: null, end: false, k: 1, at: null }
  return { now: key(i), was: key(i - 1), end: false, k: seg(t, tour.stopAt[i], tour.stopAt[i] + CAPTION_IN), at: tour.stopAt[i] }
}

// The names drawn in a view at t, each with how far in it is: those of
// the set in force, and, while it comes in, those of the one before that
// it doesn't keep, fading out. (No fade from the set before when the
// camera came to rest on this view as the change began: none of its names
// were on screen.) When names go and others come in, the ones going fade
// out first (NAME_SWAP) and the new ones then fade in (NAME_SWAP): a swap
// on one spot used to cross-fade in place, two names printed over each
// other for about 0.1 s ("Kierland" under "Papago" in a test season;
// review round 7). sets(key, end): the view's set for a club's stop (key
// null: its own names; end: its end-line set)
export const NAME_SWAP = 0.1
export function namesAt(tour, captioned, t, sets) {
  const fz = focusAt(tour, captioned, t)
  const now = sets(fz.now, fz.end)
  if (fz.at === null) return now.map((l) => ({ l, a: 1 }))
  let arrived = null
  for (const m of tour.moves || []) if (m.t1 <= t) arrived = m.t1
  const was = arrived !== null && arrived >= fz.at - 1e-6 ? now : sets(fz.was, false)
  if (was === now) return now.map((l) => ({ l, a: 1 }))
  const same = (a, b) => a === b || (a.clubKey === b.clubKey && a.dx === b.dx && a.dy === b.dy && a.text === b.text)
  const going = was.filter((m) => !now.some((l) => same(l, m)))
  const coming = now.filter((l) => !was.some((m) => same(l, m)))
  const swap = going.length > 0 && coming.length > 0
  const d = t - fz.at
  const out_ = swap ? 1 - seg(d, 0, NAME_SWAP) : 1 - fz.k
  const in_ = swap ? seg(d, NAME_SWAP, 2 * NAME_SWAP) : fz.k
  return [
    ...now.map((l) => ({ l, a: coming.includes(l) ? in_ : 1 })),
    ...going.map((l) => ({ l, a: out_ })).filter((x) => x.a > 0),
  ]
}

// Arc i at t: null before it starts, else how much of it is drawn (k) and
// how far it has settled from orange (the replay's newest arc, until the
// next one starts or the replay ends) to green
function arcState(tour, i, t) {
  const a = tour.arcs[i]
  if (!a || t < a.at) return null
  const next = tour.arcs[i + 1]
  const until = next ? next.at : (tour.replayEnd ?? a.at + a.dur)
  return { k: out(seg(t, a.at, a.at + a.dur)), settle: seg(t, until, until + 0.3) }
}

const mapBeat = {
  id: 'map',
  prepare(beat, env) {
    const d = beat.data
    const tour = d.tour && Array.isArray(d.tour.views) ? d.tour : NO_TOUR
    const project = baseProjection(d.scope, d.pins.map((p) => [p.lng, p.lat]))
    // (a regional map's scale over the national map's: a few for a region
    // of a few states, about 100 for a metro area)
    const baseZoom = d.scope === 'regional' && Number.isFinite(project.k) ? project.k / nationalProjection(MAP_BOX).k : 1
    const pins = d.pins.map((p) => ({ ...p, base: project([p.lng, p.lat]) }))
    // Borders on the whole map (base u), each ring with its box: only rings
    // that reach into one of the camera's views are kept
    const rects = tour.views.map((v) => viewRect(v))
    const rings = []
    for (const state of env.basemap?.states || []) {
      for (const ring of state.rings || []) {
        const pts = ring.map(project)
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        for (const [x, y] of pts) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
        const box = [minX, minY, maxX, maxY]
        if (rects.some((r) => overlaps(box, r) || inside(box, r))) rings.push({ pts, box })
      }
    }
    const f = env.fonts.sans
    // Each view's labels, placed clear of each other and of the pins there
    // (placeLabels' rules). The whole map: the most played club first (rule
    // 2), then the clubs the end line names (rule 5), then the rest, most
    // played first. A close-up: the stops shown in it first, so two clubs a
    // mile apart share the name of the one the replay stops at
    const shownIn = tour.views.map(() => [])
    d.stops.forEach((st, i) => {
      const a = tour.arcs[Math.max(0, i - 1)]
      if (a && a.view > 0) shownIn[a.view].push(st.clubKey)
    })
    const byKey = new Map(pins.map((p) => [p.clubKey, p]))
    const stops = d.stops.map((s) => ({ ...s, base: byKey.get(s.clubKey).base }))
    const arcs = stops.slice(1).map((s, i) => arcInView(stops[i].base, s.base, i % 2 ? -1 : 1, tour.views[tour.arcs[i]?.view ?? 0] || OVERVIEW))
    // The arcs on screen while the camera rests on view k: up to its last
    // arc (the whole map, back for the end line, has them all)
    const arcsIn = (k) => {
      let last = -1
      tour.arcs.forEach((a, i) => { if (a.view === k) last = i })
      return k === 0 ? arcs : arcs.slice(0, last + 1)
    }
    const endKeys = Array.isArray(d.endKeys) ? d.endKeys : []
    const rank = (k, pin, i) => {
      if (k > 0) return shownIn[k].includes(pin.clubKey) ? shownIn[k].indexOf(pin.clubKey) : Infinity
      if (i === 0) return -1
      return endKeys.includes(pin.clubKey) ? endKeys.indexOf(pin.clubKey) : Infinity
    }
    // The pins in view k, in the order their names are placed, on screen
    const pinsIn = (k) => pins.map((pin, i) => ({ pin, i, r: rank(k, pin, i) }))
      .sort((a, b) => (a.r - b.r) || a.i - b.i)
      .map(({ pin }) => ({ ...pin, xy: toScreen(pin.base, tour.views[k]) }))
      .filter((pin) => inMapBox(pin.xy))
    const placeIn = (k, shown, { fixed = [], keepFirst = false } = {}) => {
      const v = tour.views[k]
      const lines = arcsIn(k).map((pts) => pts.map((q) => toScreen(q, v)))
      const onCard = bordersAlpha(v, baseZoom) < 0.5
      const placed = placeLabels(shown, (s) => measure(env.measure, s, 13, f, LINE_WEIGHT), lines, onCard ? CARD_LABEL_BOUNDS : LABEL_BOUNDS, { strict: !onCard, keepFirst, fixed })
      const byKeyHere = new Map(shown.map((pin) => [pin.clubKey, pin]))
      return [...placed.entries()].map(([key, l]) => ({ ...l, clubKey: key, dx: l.x - byKeyHere.get(key).xy[0], dy: l.y - byKeyHere.get(key).xy[1] }))
    }
    const labels = tour.views.map((_, k) => placeIn(k, pinsIn(k), { keepFirst: k === 0 }))
    // Rule 3: while a captioned stop is on, the names on its club's spot
    // (pins within SAME_SPOT, which share one name) give way to the
    // caption's club's, placed by the same rules round the names that stay;
    // with no such place the spot has no name (its ring and the caption
    // name it). Every other name stays where it is (review round 5: a view
    // placed again round the caption's club dropped the most played club's
    // name for that stop, and the strict rules could leave the caption's
    // club unnamed so the ring wore its neighbour's name). Where the
    // caption's club gets no name, a name over or under its ring
    // (`besideRing`) gives way too, except the most played club's on the
    // whole map (rule 2; review round 6: the bare ring sat under a
    // neighbour's name, which read as its own). Only where that changes
    // what the view shows
    const focusLabels = new Map()
    const lead = pins.find((pin) => pin.label)
    d.stops.forEach((st) => {
      if (!st.caption) return
      tour.views.forEach((v, k) => {
        const id = `${k}:${st.clubKey}`
        if (focusLabels.has(id) || labels[k].some((l) => l.clubKey === st.clubKey)) return
        const shown = pinsIn(k)
        const me = shown.find((pin) => pin.clubKey === st.clubKey)
        if (!me) return
        const spot = new Set(shown.filter((pin) => Math.hypot(pin.xy[0] - me.xy[0], pin.xy[1] - me.xy[1]) < SAME_SPOT).map((pin) => pin.clubKey))
        let stay = labels[k].filter((l) => !spot.has(l.clubKey))
        const mine = placeIn(k, shown.map((pin) => (pin === me ? pin : { ...pin, label: null })), { fixed: stay })
        if (!mine.length) stay = stay.filter((l) => (k === 0 && l.clubKey === lead?.clubKey) || !besideRing(l.box, me.xy))
        if (mine.length || stay.length < labels[k].length) focusLabels.set(id, [...stay, ...mine])
      })
    })
    // Rule 5 under the end line, as rule 3 under a caption: an end-line
    // club the whole map leaves unnamed has no other club's name on its
    // spot, nor over or under its pin (`besideRing`), the most played
    // club's and the other end-line club's excepted (review round 7: the
    // end line named a club whose pin had no name, and the only name by it
    // was its neighbour's, "Bobby Jones" under the unnamed Winter Park pin
    // in a test season). In force from the replay's end (focusAt's `end`);
    // the opening map keeps every name
    const endLabels = tour.views.map((_, k) => {
      if (k !== 0) return null
      const shown = pinsIn(0)
      const xyOf = (key) => shown.find((pin) => pin.clubKey === key)?.xy
      const bare = endKeys.filter((key) => !labels[0].some((l) => l.clubKey === key)).map(xyOf).filter(Boolean)
      const reads = (l) => bare.some((xy) => {
        const own = xyOf(l.clubKey)
        return (own && Math.hypot(own[0] - xy[0], own[1] - xy[1]) < SAME_SPOT) || besideRing(l.box, xy)
      })
      const kept = labels[0].filter((l) => l.clubKey === lead?.clubKey || endKeys.includes(l.clubKey) || !reads(l))
      return kept.length < labels[0].length ? kept : null
    })
    // Each view's corner label, where the land has faded (a close-up)
    const regions = tour.views.map((v, k) => {
      if (bordersAlpha(v, baseZoom) >= 1) return null
      const here = pins.map((pin) => ({ pin, xy: toScreen(pin.base, v) })).filter((x) => inMapBox(x.xy))
      const taken = [
        ...here.map(({ xy }) => [xy[0] - 9, xy[1] - 9, xy[0] + 9, xy[1] + 9]),
        ...[labels[k], ...[...focusLabels.entries()].filter(([id]) => id.startsWith(`${k}:`)).map(([, set]) => set)].flat().map((l) => {
          const pin = byKey.get(l.clubKey)
          const [x, y] = toScreen(pin.base, v)
          const lx = x + l.dx
          const x0 = l.align === 'right' ? lx - l.w : l.align === 'center' ? lx - l.w / 2 : lx
          return [x0 - 4, y + l.dy - 13, x0 + l.w + 4, y + l.dy + 4]
        }),
        // the arcs drawn there, as boxes around each segment
        ...arcsIn(k).flatMap((pts) => pts.slice(1).map((q, i) => {
          const a = toScreen(pts[i], v)
          const b = toScreen(q, v)
          return [Math.min(a[0], b[0]) - 3, Math.min(a[1], b[1]) - 3, Math.max(a[0], b[0]) + 3, Math.max(a[1], b[1]) + 3]
        })),
      ]
      return regionLabel(here.map((x) => x.pin.state), (s) => trackedWidth(env.measure, s, 13, f, 600), taken)
    })
    const endLines = fitEndLine(env.measure, d, f)
    // The replay captions ("Feb 7 · Papago"), fitted at the weight they are drawn at
    const captions = d.stops.map((s) => (s.caption ? fitText(env.measure, s.caption, COL_W, { px: 15, minPx: 13, family: f, weight: LINE_WEIGHT }) : null))
    const layerKey = `map:${d.scope}:${pins.map((p) => `${p.base[0].toFixed(1)},${p.base[1].toFixed(1)}`).join(';')}`
    return { pins, byKey, rings, labels, focusLabels, endLabels, regions, stops, arcs, endLines, captions, tour, layerKey, baseZoom }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.map
    const base = ctx.globalAlpha
    const f = sans(prep)
    const tour = p.tour
    const cam = cameraAt(tour, t)
    const view = cam.view

    const land = bordersAlpha(view, p.baseZoom || 1)
    if (land < 1) faded(ctx, base, out(seg(t, 0, 0.8)) * (1 - land), () => paintCloseUpCard(ctx))
    if (p.rings.length) {
      faded(ctx, base, out(seg(t, 0, 0.8)) * land, () => {
        // A resting camera's borders come from the layer cache; a moving
        // one's are drawn. The layer is keyed by the view it paints, never
        // by its place in this film's tour: the app film and the share film
        // share the cache, and their tours can differ at the same index
        const layer = cam.at !== null && prep.layers
          ? prep.layers.get(`${p.layerKey}:${viewKey(view)}`, ctxScale(ctx), 360, 640, (lctx) => paintBorders(lctx, p.rings, view, d.scope))
          : null
        if (layer) ctx.drawImage(layer, 0, 0, 360, 640)
        else paintBorders(ctx, p.rings, view, d.scope)
      })
    }
    faded(ctx, base, seg(t, 0.2, 0.6), () => big(ctx, prep, d.title, X0, 130, { px: 44, color: COLORS.ink }))

    const n = p.stops.length
    let active = -1
    tour.stopAt.forEach((at, i) => { if (t >= at) active = i })

    ctx.save()
    try {
      clipToMap(ctx)
      // The replay: arcs between the stops, in date order, each drawn in its
      // view; the settled ones first, so the newest (orange) is on top
      ctx.lineWidth = arcWidth(view)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const states = p.arcs.map((_, i) => arcState(tour, i, t))
      const order = states.map((_, i) => i).filter((i) => states[i]).sort((a, b) => (states[b].settle - states[a].settle) || a - b)
      for (const i of order) {
        const st = states[i]
        const pts = p.arcs[i].map((q) => toScreen(q, view))
        if (st.settle < 1) {
          ctx.strokeStyle = COLORS.flag
          faded(ctx, base, 1 - st.settle, () => drawPolyline(ctx, pts, st.k))
        }
        if (st.settle > 0) {
          ctx.strokeStyle = COLORS.panel
          faded(ctx, base, SETTLED_ALPHA * st.settle, () => drawPolyline(ctx, pts, st.k))
        }
      }

      // Pins pop in on the whole map, then ride with the camera
      p.pins.forEach((pin, i) => {
        const s = popAt(i, p.pins.length, tour.intro)
        const k = out(seg(t, s, s + 0.25))
        if (k <= 0) return
        const [x, y] = toScreen(pin.base, view)
        if (x < 14 || x > 346 || y < 170 || y > 510) return
        // A green pin with a white edge (the app's most-played pin bigger, ringed)
        dot(ctx, x, y, (pin.big ? 6.5 : 5) * k, COLORS.white)
        dot(ctx, x, y, (pin.big ? 5 : 3.75) * k, COLORS.panel)
        if (pin.big) {
          ctx.strokeStyle = COLORS.panel
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(x, y, 9 * k, 0, Math.PI * 2)
          ctx.stroke()
        }
      })
      // Labels of the view the camera rests on (or is leaving); while a
      // captioned stop's ring is on, its spot wears the caption's club's
      // name or none (its focus set, rule 3), faded in and out with it.
      // A view the camera is leaving keeps the names it had as the move
      // began: a name the last stop had hidden used to fade back in (to
      // about 19%) while the camera flew out of the close-up (review
      // round 7). From the replay's end the whole map wears its end-line
      // set (rule 5)
      const ls = labelsAt(tour, t, cam)
      if (ls.set !== null && ls.alpha > 0) {
        const captioned = p.stops.map((st, i) => (p.captions && p.captions[i] ? st.clubKey : null))
        const sets = (key, end) => (key && p.focusLabels && p.focusLabels.get(`${ls.set}:${key}`))
          || (end && p.endLabels && p.endLabels[ls.set]) || p.labels[ls.set] || []
        for (const { l, a: k } of namesAt(tour, captioned, cam.move ? Math.min(t, cam.move.t0) : t, sets)) {
          const pin = p.byKey.get(l.clubKey)
          const [a, b] = labelFadeIn(p.pins.indexOf(pin), p.pins.length, tour.intro)
          const [x, y] = toScreen(pin.base, view)
          faded(ctx, base, ls.alpha * k * seg(t, a, b), () => haloText(ctx, l.text, x + l.dx, y + l.dy, { px: 13, family: f, color: COLORS.ink, align: l.align, tag: l.crossed, w: l.w }))
        }
        // Where a close-up is, in its corner, as the land fades
        const region = p.regions && p.regions[ls.set]
        if (region && land < 1) {
          // (ink2: on the card's `track` grey ink3 is 4.4:1, under the 4.5 small text needs)
          faded(ctx, base, ls.alpha * (1 - land) * seg(t, 0.4, 0.8), () => caps(ctx, prep, region.text, region.x, region.y, COLORS.ink2, { align: region.align }))
        }
      }
      if (active >= 0 && n >= 2) {
        const stop = p.stops[active]
        const s = tour.stopAt[active]
        const end = tour.replayEnd ?? s
        faded(ctx, base, seg(t, s, s + CAPTION_IN) * (1 - seg(t, end, end + RING_OUT)), () => {
          const [x, y] = toScreen(stop.base, view)
          ctx.strokeStyle = COLORS.flag
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(x, y, 7.5, 0, Math.PI * 2)
          ctx.stroke()
        })
      }
    } finally {
      ctx.restore()
    }

    if (active >= 0 && n >= 2) {
      const s = tour.stopAt[active]
      const cap = p.captions && p.captions[active]
      if (cap) faded(ctx, base, seg(t, s, s + CAPTION_IN), () => paint(ctx, cap.text, X0, 158, { px: cap.px, family: f, weight: LINE_WEIGHT, color: COLORS.ink2 }))
    }
    // The end line is fully in from tour.endAt + 0.4 to the next beat's
    // cross-fade (1.65 s; beats.test.js checks >= 1.5 s)
    if (p.endLines) {
      faded(ctx, base, seg(t, tour.endAt, tour.endAt + 0.4), () => p.endLines.forEach((l) => paint(ctx, l.text, X0, l.y, { px: l.px, family: f, weight: LINE_WEIGHT, color: COLORS.ink })))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default mapBeat
