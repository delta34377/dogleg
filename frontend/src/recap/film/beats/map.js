// The map (8.0 s, both audiences when it has 2+ pins): the courses of the
// year on a map of the lower 48, then the season replayed in date order,
// an arc from each course to the next, and one line about distance.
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
import { fitText, measure, paint } from '../text'
import { nationalProjection, regionalProjection } from '../albers'
import { COL_W, X0, ctxScale, display, dot, drawWatermark, faded, sans } from '../kit'

export const MAP_BOX = Object.freeze([[24, 180], [336, 500]])
const LABEL_BOUNDS = [24, 180, 336, 500]
const MAX_LABELS = 8
const REPLAY = [1.8, 5.4]
// When the end line fades in (seconds into the beat)
export const END_LINE_IN = Object.freeze([5.6, 6.0])

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const inside = (a, b) => a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3]

export function placeLabels(pins, measureFn) {
  const placed = []
  // Every pin may wear a ring (r 7 while the replay stops there, r 8 round
  // the app's most-played pin): labels keep 5 u clear of it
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

// State borders: a regional map shows only a few states, often one, so its
// borders are drawn stronger (at cream 12% they all but vanished behind a
// handful of pins; verify round 2)
const BORDERS = Object.freeze({ regional: { color: COLORS.cream25, width: 1 }, national: { color: COLORS.hair, width: 0.8 } })

function strokeRings(ctx, rings, scope) {
  const b = BORDERS[scope] || BORDERS.national
  ctx.strokeStyle = b.color
  ctx.lineWidth = b.width
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const ring of rings) {
    ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.closePath()
  }
  ctx.stroke()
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

function paintBorders(ctx, rings, scope) {
  ctx.save()
  try {
    clipToMap(ctx)
    strokeRings(ctx, rings, scope)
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

const mapBeat = {
  id: 'map',
  prepare(beat, env) {
    const d = beat.data
    const lonlats = d.pins.map((p) => [p.lng, p.lat])
    const project = d.scope === 'regional' ? regionalProjection(lonlats, MAP_BOX) : nationalProjection(MAP_BOX)
    const pins = d.pins.map((p) => ({ ...p, xy: project([p.lng, p.lat]) }))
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
        // (only rings that reach into the map box: the rest are clipped away)
        if (maxX >= MAP_BOX[0][0] && minX <= MAP_BOX[1][0] && maxY >= MAP_BOX[0][1] && minY <= MAP_BOX[1][1]) rings.push(pts)
      }
    }
    const f = env.fonts.sans
    const labels = placeLabels(pins, (s) => measure(env.measure, s, 13, f))
    const byKey = new Map(pins.map((p) => [p.clubKey, p]))
    const stops = d.stops.map((s) => ({ ...s, xy: byKey.get(s.clubKey).xy }))
    const arcs = stops.slice(1).map((s, i) => arcInBox(stops[i].xy, s.xy, i % 2 ? -1 : 1))
    const endLines = fitEndLine(env.measure, d, f)
    const layerKey = `map:${d.scope}:${pins.map((p) => `${p.xy[0].toFixed(1)},${p.xy[1].toFixed(1)}`).join(';')}`
    return { pins, rings, labels, stops, arcs, endLines, layerKey }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.map
    const base = ctx.globalAlpha
    const f = sans(prep)

    if (p.rings.length) {
      faded(ctx, base, out(seg(t, 0, 0.8)), () => {
        const layer = prep.layers ? prep.layers.get(p.layerKey, ctxScale(ctx), 360, 640, (lctx) => paintBorders(lctx, p.rings, d.scope)) : null
        if (layer) ctx.drawImage(layer, 0, 0, 360, 640)
        else paintBorders(ctx, p.rings, d.scope)
      })
    }
    faded(ctx, base, seg(t, 0.2, 0.6), () => paint(ctx, d.title, X0, 130, { px: 44, family: display(prep), color: COLORS.cream }))

    // The replay: arcs between the stops, in date order
    const n = p.stops.length
    const step = n >= 2 ? (REPLAY[1] - REPLAY[0]) / n : 0
    let active = -1
    if (n >= 2) {
      ctx.save()
      try {
        clipToMap(ctx)
        ctx.strokeStyle = COLORS.cream
        ctx.lineWidth = 1.2
        ctx.lineCap = 'round'
        p.arcs.forEach((pts, i) => {
          const s = REPLAY[0] + (i + 1) * step
          if (t < s) return
          const drawn = Math.min(0.35, step)
          const k = out(seg(t, s, s + drawn))
          const a = 1 - 0.65 * seg(t, s + drawn, s + drawn + 0.3)
          faded(ctx, base, a, () => drawPolyline(ctx, pts, k))
        })
      } finally {
        ctx.restore()
      }
      p.stops.forEach((s, i) => { if (t >= REPLAY[0] + i * step) active = i })
    }

    // Pins pop in, then their labels
    p.pins.forEach((pin, i) => {
      const s = 0.6 + (1.2 * i) / Math.max(1, p.pins.length)
      const k = out(seg(t, s, s + 0.25))
      if (k <= 0) return
      dot(ctx, pin.xy[0], pin.xy[1], (pin.big ? 5 : 3) * k, COLORS.cream)
      if (pin.big) {
        ctx.strokeStyle = COLORS.cream
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(pin.xy[0], pin.xy[1], 8 * k, 0, Math.PI * 2)
        ctx.stroke()
      }
      const label = p.labels.get(pin.clubKey)
      if (label) {
        faded(ctx, base, seg(t, s + 0.1, s + 0.4), () => paint(ctx, label.text, label.x, label.y, { px: 13, family: f, color: COLORS.cream85, align: label.align }))
      }
    })

    if (active >= 0) {
      const stop = p.stops[active]
      const s = REPLAY[0] + active * step
      faded(ctx, base, seg(t, s, s + 0.15) * (1 - seg(t, REPLAY[1], REPLAY[1] + 0.2)), () => {
        ctx.strokeStyle = COLORS.cream
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(stop.xy[0], stop.xy[1], 7, 0, Math.PI * 2)
        ctx.stroke()
      })
      if (stop.caption) {
        faded(ctx, base, seg(t, s, s + 0.15), () => paint(ctx, stop.caption, X0, 158, { px: 15, family: f, color: COLORS.cream }))
      }
    }
    // The end line is fully in from END_LINE_IN[1] to the next beat's
    // cross-fade (8.0 s beat: 1.65 s; plan.test.js checks >= 1.5 s)
    if (p.endLines) {
      faded(ctx, base, seg(t, END_LINE_IN[0], END_LINE_IN[1]), () => p.endLines.forEach((l) => paint(ctx, l.text, X0, l.y, { px: l.px, family: f, color: COLORS.cream })))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default mapBeat
