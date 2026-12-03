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
import { fitText, measure, paint, roundRectPath } from '../text'
import { MAP_BOX, OVERVIEW, baseProjection, cameraAt, toScreen, viewRect } from '../../mapTour'
import { COL_W, X0, big, ctxScale, dot, drawWatermark, faded, fillRound, sans } from '../kit'

export { MAP_BOX }
const LABEL_BOUNDS = [24, 180, 336, 500]
const MAX_LABELS = 8
// The replay's arcs: green lines this wide
export const ARC_WIDTH = 2

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const inside = (a, b) => a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3]

export function placeLabels(pins, measureFn) {
  const placed = []
  // Every pin may wear a ring (r 7.5 while the replay stops there, r 9 round
  // the app's most-played pin): labels keep clear of it
  const taken = pins.map((p) => [p.xy[0] - 9, p.xy[1] - 9, p.xy[0] + 9, p.xy[1] + 9])
  const out_ = new Map()
  const labelled = []
  for (const pin of pins) {
    if (!pin.label || placed.length >= MAX_LABELS) continue
    // Pins on (nearly) the same spot at this scale share the first one's label
    if (labelled.some((q) => Math.hypot(q.xy[0] - pin.xy[0], q.xy[1] - pin.xy[1]) < 10)) continue
    const w = measureFn(pin.label)
    const [x, y] = pin.xy
    const o = pin.big ? 13 : 12
    const d = o - 3
    const candidates = [
      { x: x + o, y: y + 4.5, align: 'left', box: [x + o, y - 6, x + o + w, y + 7] },
      { x: x - o, y: y + 4.5, align: 'right', box: [x - o - w, y - 6, x - o, y + 7] },
      { x, y: y - 14, align: 'center', box: [x - w / 2, y - 25, x + w / 2, y - 12] },
      { x, y: y + 24, align: 'center', box: [x - w / 2, y + 13, x + w / 2, y + 26] },
      { x: x + d, y: y - d - 2, align: 'left', box: [x + d, y - d - 13, x + d + w, y - d] },
      { x: x + d, y: y + d + 11, align: 'left', box: [x + d, y + d, x + d + w, y + d + 13] },
      { x: x - d, y: y - d - 2, align: 'right', box: [x - d - w, y - d - 13, x - d, y - d] },
      { x: x - d, y: y + d + 11, align: 'right', box: [x - d - w, y + d, x - d, y + d + 13] },
    ]
    const ok = candidates.find((c) => inside(c.box, LABEL_BOUNDS)
      && !placed.some((b) => overlaps(b, c.box))
      && !taken.some((b, i) => pins[i] !== pin && overlaps(b, c.box)))
    if (ok) {
      placed.push(ok.box)
      labelled.push(pin)
      out_.set(pin.clubKey, { text: pin.label, x: ok.x, y: ok.y, align: ok.align })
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
// a little wider so they still read; verify round 2)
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

// A label with a white halo, so it reads over land and borders
function haloText(ctx, text, x, y, { px, family, weight = 600, color, align = 'left' }) {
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
// replay caption and the watermark (verify round 3)
export function clipToMap(ctx) {
  const [[x0, y0], [x1, y1]] = MAP_BOX
  ctx.beginPath()
  ctx.rect(x0, y0, x1 - x0, y1 - y0)
  ctx.clip()
}

// (the land sits in a card with rounded corners; a regional map fills it)
function paintBorders(ctx, rings, view, scope) {
  ctx.save()
  try {
    const [[x0, y0], [x1, y1]] = MAP_BOX
    roundRectPath(ctx, x0, y0, x1 - x0, y1 - y0, 18)
    ctx.clip()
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
// miles"), so a long pair of names never cuts off the miles (verify round 3)
export const END_LINE_Y = 522
export const END_LINES_Y = [518, 537]
export function fitEndLine(mctx, d, family) {
  if (!d.endLine) return null
  if (measure(mctx, d.endLine, 15, family) <= COL_W || !Array.isArray(d.endParts)) {
    const one = fitText(mctx, d.endLine, COL_W, { px: 15, minPx: 13, family })
    return [{ ...one, y: END_LINE_Y }]
  }
  return d.endParts.map((part, i) => ({ ...fitText(mctx, part, COL_W, { px: 15, minPx: 13, family }), y: END_LINES_Y[i] }))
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

// When pin i of n pops in (all in by 1.45 s, before the replay at 1.5 s)
const popAt = (i, n) => 0.4 + (0.8 * i) / Math.max(1, n)

const NO_TOUR = Object.freeze({ views: [OVERVIEW], moves: [], stopAt: [], arcs: [], replayEnd: null, endAt: 5.6 })

// Which view's labels show, and how far in: they ride with their pins, fade
// out as the camera starts to move and in as it comes to rest
function labelsAt(tour, t, cam) {
  if (cam.move) {
    const m = cam.move
    if (t < m.t0 + 0.15) return { set: m.from, alpha: 1 - seg(t, m.t0, m.t0 + 0.15) }
    return { set: m.to, alpha: seg(t, m.t1 - 0.2, m.t1) }
  }
  return { set: cam.at, alpha: 1 }
}

// The state borders fade out as the camera zooms in: the basemap is drawn
// for the whole country, and in a close-up of a few towns its simplified
// coastlines and borders would be a few straight lines in the wrong place
export const bordersAlpha = (view) => 1 - seg(Math.log(view.s), Math.log(3), Math.log(10))

// The land is the map's card; in a close-up, as the land fades out, the card
// fills in plain (as a regional map fills it), so the pins and arcs still
// sit on it and its edge still frames them
function paintCloseUpCard(ctx) {
  const [[x0, y0], [x1, y1]] = MAP_BOX
  fillRound(ctx, x0, y0, x1 - x0, y1 - y0, 18, COLORS.track)
}

const mapBeat = {
  id: 'map',
  prepare(beat, env) {
    const d = beat.data
    const tour = d.tour && Array.isArray(d.tour.views) ? d.tour : NO_TOUR
    const project = baseProjection(d.scope, d.pins.map((p) => [p.lng, p.lat]))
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
    // Each view's labels, placed clear of each other and of the pins there.
    // In a close-up the stops shown in it go first (two clubs a mile apart
    // share one label: the one the caption names, not the one played more)
    const shownIn = tour.views.map(() => [])
    d.stops.forEach((st, i) => {
      const a = tour.arcs[Math.max(0, i - 1)]
      if (a && a.view > 0) shownIn[a.view].push(st.clubKey)
    })
    const labels = tour.views.map((v, k) => {
      const first = (pin) => (shownIn[k].includes(pin.clubKey) ? shownIn[k].indexOf(pin.clubKey) : Infinity)
      const ordered = pins.map((pin, i) => ({ pin, i })).sort((a, b) => (first(a.pin) - first(b.pin)) || a.i - b.i).map((x) => x.pin)
      const shown = ordered.map((pin) => ({ ...pin, xy: toScreen(pin.base, v) })).filter((pin) => inMapBox(pin.xy))
      const placed = placeLabels(shown, (s) => measure(env.measure, s, 13, f, 600))
      const byKey = new Map(shown.map((pin) => [pin.clubKey, pin]))
      return [...placed.entries()].map(([key, l]) => ({ ...l, clubKey: key, dx: l.x - byKey.get(key).xy[0], dy: l.y - byKey.get(key).xy[1] }))
    })
    const byKey = new Map(pins.map((p) => [p.clubKey, p]))
    const stops = d.stops.map((s) => ({ ...s, base: byKey.get(s.clubKey).base }))
    const arcs = stops.slice(1).map((s, i) => arcInView(stops[i].base, s.base, i % 2 ? -1 : 1, tour.views[tour.arcs[i]?.view ?? 0] || OVERVIEW))
    const endLines = fitEndLine(env.measure, d, f)
    const layerKey = `map:${d.scope}:${pins.map((p) => `${p.base[0].toFixed(1)},${p.base[1].toFixed(1)}`).join(';')}`
    return { pins, byKey, rings, labels, stops, arcs, endLines, tour, layerKey }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.map
    const base = ctx.globalAlpha
    const f = sans(prep)
    const tour = p.tour
    const cam = cameraAt(tour, t)
    const view = cam.view

    const closeUp = 1 - bordersAlpha(view)
    if (closeUp > 0) faded(ctx, base, out(seg(t, 0, 0.8)) * closeUp, () => paintCloseUpCard(ctx))
    if (p.rings.length) {
      faded(ctx, base, out(seg(t, 0, 0.8)) * bordersAlpha(view), () => {
        // A resting camera's borders come from the layer cache; a moving one's are drawn
        const layer = cam.at !== null && prep.layers
          ? prep.layers.get(`${p.layerKey}:${cam.at}`, ctxScale(ctx), 360, 640, (lctx) => paintBorders(lctx, p.rings, view, d.scope))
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
      // The replay: arcs between the stops, in date order, each drawn in its view
      ctx.strokeStyle = COLORS.green
      ctx.lineWidth = ARC_WIDTH
      ctx.lineCap = 'round'
      p.arcs.forEach((pts, i) => {
        const a = tour.arcs[i]
        if (!a || t < a.at) return
        const k = out(seg(t, a.at, a.at + a.dur))
        const dim = 1 - 0.65 * seg(t, a.at + a.dur, a.at + a.dur + 0.3)
        faded(ctx, base, dim, () => drawPolyline(ctx, pts.map((q) => toScreen(q, view)), k))
      })

      // Pins pop in on the whole map, then ride with the camera
      p.pins.forEach((pin, i) => {
        const s = popAt(i, p.pins.length)
        const k = out(seg(t, s, s + 0.25))
        if (k <= 0) return
        const [x, y] = toScreen(pin.base, view)
        if (x < 14 || x > 346 || y < 170 || y > 510) return
        // A green pin with a white edge (the app's most-played pin bigger, ringed)
        dot(ctx, x, y, (pin.big ? 6.5 : 4.5) * k, COLORS.white)
        dot(ctx, x, y, (pin.big ? 5 : 3.25) * k, COLORS.green)
        if (pin.big) {
          ctx.strokeStyle = COLORS.green
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(x, y, 9 * k, 0, Math.PI * 2)
          ctx.stroke()
        }
      })
      // Labels of the view the camera rests on (or is leaving)
      const ls = labelsAt(tour, t, cam)
      if (ls.set !== null && ls.alpha > 0) {
        for (const l of p.labels[ls.set] || []) {
          const pin = p.byKey.get(l.clubKey)
          const s = popAt(p.pins.indexOf(pin), p.pins.length)
          const [x, y] = toScreen(pin.base, view)
          faded(ctx, base, ls.alpha * seg(t, s + 0.1, s + 0.4), () => haloText(ctx, l.text, x + l.dx, y + l.dy, { px: 13, family: f, color: COLORS.ink, align: l.align }))
        }
      }
      if (active >= 0 && n >= 2) {
        const stop = p.stops[active]
        const s = tour.stopAt[active]
        const end = tour.replayEnd ?? s
        faded(ctx, base, seg(t, s, s + 0.15) * (1 - seg(t, end, end + 0.2)), () => {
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
      const stop = p.stops[active]
      const s = tour.stopAt[active]
      if (stop.caption) faded(ctx, base, seg(t, s, s + 0.15), () => paint(ctx, stop.caption, X0, 158, { px: 15, family: f, weight: 600, color: COLORS.ink2 }))
    }
    // The end line is fully in from tour.endAt + 0.4 to the next beat's
    // cross-fade (1.65 s; beats.test.js checks >= 1.5 s)
    if (p.endLines) {
      faded(ctx, base, seg(t, tour.endAt, tour.endAt + 0.4), () => p.endLines.forEach((l) => paint(ctx, l.text, X0, l.y, { px: l.px, family: f, weight: 600, color: COLORS.ink })))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default mapBeat
