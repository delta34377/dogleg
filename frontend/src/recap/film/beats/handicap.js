// B6 Handicap (5.5 s with the chart; 4.0 s without). The index at the end
// of the season, in every direction, stated neutrally (founder decision):
//   down   "Down 2.1 since May" (accent), with the chart
//   up     "From 12.0 in January" (cream), with the chart: a rising line, no
//          arrow, no colour that reads as good or bad
//   first  "my Dogleg handicap", "Built from 5 rounds" when knowable
//   steady "Steady all season"
// Chart: lower values lower on screen, over at least 2.0 strokes (MIN_RANGE);
// start value at the first point, end value at the last; the season low
// marked when it sits below both (the golfer's own film only).

import { COLORS } from '../theme'
import { inout, inoutTimeAt, out, seg } from '../ease'
import { measure, paint } from '../text'
import { COL_W, X0, X1, UNIT_GAP, caps, display, dot, drawWatermark, faded, heroWithUnit, sans } from '../kit'

const BOX = { x0: 24, x1: 336, y0: 232, y1: 460 }
// Without the chart (first, steady) the number, its line and the rule sit
// 150 u lower, in the middle of the frame, not at its top over an empty
// two thirds (number baseline 300, line 338, rule 360; verify round 3)
export const SHORT_DY = 150
const LINE = [0.8, 3.0]

const boxOf = (x, y, w, align) => {
  const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
  return [left, y - 12, left + w, y + 3]
}
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const clampX = (x, w, align) => {
  if (align === 'left') return Math.min(Math.max(x, BOX.x0), BOX.x1 - w)
  if (align === 'right') return Math.max(Math.min(x, BOX.x1), BOX.x0 + w)
  return Math.min(Math.max(x, BOX.x0 + w / 2), BOX.x1 - w / 2)
}
const clampY = (y) => Math.min(Math.max(y, BOX.y0 + 13), BOX.y1)

// Does the segment a-b touch the box (grown by pad)? Liang-Barsky clipping.
export function segmentHitsBox(a, b, box, pad = 0) {
  const [x0, y0, x1, y1] = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad]
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let lo = 0
  let hi = 1
  const edges = [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
    } else {
      const r = q / p
      if (p < 0) lo = Math.max(lo, r)
      else hi = Math.min(hi, r)
      if (lo > hi) return false
    }
  }
  return true
}

// How many of the line's segments cross a label's box (3 u of air around it,
// which also keeps the r 3 dots off the text)
const LABEL_AIR = 3
const crossings = (box, pts) => {
  let n = 0
  for (let i = 1; i < pts.length; i++) if (segmentHitsBox(pts[i - 1], pts[i], box, LABEL_AIR)) n += 1
  return n
}

// The first candidate the line doesn't cross and that misses the labels
// already placed; failing that, the one crossed least
function placeLabel(text, w, align, candidates, pts, placed) {
  let best = null
  for (const c of candidates) {
    const x = clampX(c.x, w, c.align || align)
    const y = clampY(c.y)
    const box = boxOf(x, y, w, c.align || align)
    if (placed.some((b) => overlaps(box, b))) continue
    const hits = crossings(box, pts)
    const label = { text, align: c.align || align, x, y, box, hits }
    if (hits === 0) return label
    if (!best || hits < best.hits) best = label
  }
  return best
}

// The vertical scale spans at least this many strokes, centred on the
// season, so a change of 0.1 or 0.5 is drawn as the small move it is, not
// as a full-height cliff (final pass round 5; neutral in every direction)
export const MIN_RANGE = 2.0

export function chartGeometry(chart, measureFn) {
  const values = chart.points.map((p) => p.index)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = Math.max(max - min, MIN_RANGE)
  const mid = (min + max) / 2
  const lo = mid - range / 2 - 0.15 * range
  const hi = mid + range / 2 + 0.15 * range
  const pts = chart.points.map((p) => [
    BOX.x0 + (BOX.x1 - BOX.x0) * p.x,
    BOX.y0 + ((hi - p.index) / (hi - lo)) * (BOX.y1 - BOX.y0),
  ])
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = cum[cum.length - 1] || 1
  const n = pts.length
  const dotIdx = n > 30 ? [...new Set([0, n - 1, chart.lowIdx])] : pts.map((_, i) => i)
  const rising = values[n - 1] > values[0]
  // Labels sit off the line: the end value (the beat's number) first, below
  // the last point of a falling line and above a rising one, else the other
  // side, else beside the point; then the start value the same way round.
  // The line never runs through either.
  const startW = measureFn(chart.startLabel, 15, 400)
  const endW = measureFn(chart.endLabel, 15, 700)
  const [ex, ey] = pts[n - 1]
  const [sx, sy] = pts[0]
  const endBelow = { x: ex + 2, y: ey + 22 }
  const endAbove = { x: ex + 2, y: ey - 10 }
  const end = placeLabel(chart.endLabel, endW, 'right', [
    ...(rising ? [endAbove, endBelow] : [endBelow, endAbove]),
    { x: ex - 8, y: ey + 5 },
    { x: ex + 2, y: ey + 36 },
    { x: ex + 2, y: ey - 24 },
    { x: ex + 2, y: ey + 52 },
    { x: ex + 2, y: ey - 40 },
  ], pts, [])
  const startAbove = { x: sx - 2, y: sy - 10 }
  const startBelow = { x: sx - 2, y: sy + 22 }
  const startCandidates = [
    ...(rising ? [startBelow, startAbove] : [startAbove, startBelow]),
    { x: sx + 8, y: sy + 5 },
    { x: sx - 2, y: sy + 36 },
    { x: sx - 2, y: sy - 24 },
    { x: sx - 2, y: sy + 52 },
    { x: sx - 2, y: sy - 40 },
  ]
  // (every place overlapping the end label can only happen in a tiny box)
  const start = placeLabel(chart.startLabel, startW, 'left', startCandidates, pts, [end.box])
    || placeLabel(chart.startLabel, startW, 'left', startCandidates, pts, [])
  let low = null
  if (chart.lowLabel) {
    const lw = measureFn(chart.lowLabel, 13, 400)
    const [lx, ly] = pts[chart.lowIdx]
    const cand = placeLabel(chart.lowLabel, lw, 'center', [{ x: lx, y: ly + 20 }, { x: lx, y: ly + 34 }], pts, [start.box, end.box])
    // The season low is optional: left out rather than crossed by the line
    if (cand && cand.hits === 0) low = cand
  }
  const reachAt = cum.map((c) => inoutTimeAt(c / total, LINE[0], LINE[1]))
  return { pts, cum, total, dotIdx, start, end, low, reachAt, lowIdx: chart.lowIdx }
}

function drawPartial(ctx, pts, cum, total, k) {
  const want = total * k
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] <= want) {
      ctx.lineTo(pts[i][0], pts[i][1])
      continue
    }
    const f = (want - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
    ctx.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f)
    break
  }
  ctx.stroke()
}

const handicap = {
  id: 'handicap',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    const m = (s, px, weight) => measure(env.measure, s, px, f, weight)
    const bigW = measure(env.measure, d.big, 96, env.fonts.display)
    const unitW = m(d.unit, 17, 400)
    const unitWraps = X0 + bigW + UNIT_GAP + unitW > X1
    const dy = d.chart ? 0 : SHORT_DY
    return {
      unitX: X0 + bigW + UNIT_GAP,
      unitWraps,
      bigY: 150 + dy,
      lineY: (unitWraps ? 206 : 188) + dy,
      ruleY: (unitWraps ? 224 : 210) + dy,
      chart: d.chart ? chartGeometry(d.chart, (s, px, weight) => m(s, px, weight)) : null,
    }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.handicap
    const base = ctx.globalAlpha
    const f = sans(prep)
    faded(ctx, base, seg(t, 0.35, 0.75), () => {
      if (p.unitWraps) {
        paint(ctx, d.big, X0, p.bigY, { px: 96, family: display(prep), color: COLORS.cream })
        paint(ctx, d.unit, X0, p.bigY + 28, { px: 17, family: f, color: COLORS.cream64 })
      } else {
        heroWithUnit(ctx, prep, { text: d.big, unit: d.unit, unitX: p.unitX, y: p.bigY })
      }
    })
    const lineColor = d.lineAccent ? COLORS.accent : COLORS.cream64
    const c = p.chart
    if (c) {
      const k = inout(seg(t, LINE[0], LINE[1]))
      faded(ctx, base, seg(t, LINE[0], LINE[0] + 0.4), () => {
        caps(ctx, prep, d.chart.firstMonth, X0, 484)
        // (a season inside one month: the month once)
        if (d.chart.lastMonth !== d.chart.firstMonth) caps(ctx, prep, d.chart.lastMonth, X1, 484, undefined, { align: 'right' })
      })
      if (k > 0) {
        ctx.strokeStyle = COLORS.cream
        ctx.lineWidth = 2
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        drawPartial(ctx, c.pts, c.cum, c.total, k)
      }
      c.dotIdx.forEach((i) => {
        const g = out(seg(t, c.reachAt[i], c.reachAt[i] + 0.15))
        const r = i === c.lowIdx && c.low ? 4 : 3
        dot(ctx, c.pts[i][0], c.pts[i][1], r * g, COLORS.cream)
      })
      faded(ctx, base, seg(t, c.reachAt[0], c.reachAt[0] + 0.3), () => {
        paint(ctx, c.start.text, c.start.x, c.start.y, { px: 15, family: f, color: COLORS.cream64 })
      })
      if (c.low) {
        const at = c.reachAt[c.lowIdx] + 0.15
        faded(ctx, base, seg(t, at, at + 0.3), () => paint(ctx, c.low.text, c.low.x, c.low.y, { px: 13, family: f, color: COLORS.cream64, align: 'center' }))
      }
      faded(ctx, base, seg(t, 3.0, 3.4), () => {
        paint(ctx, c.end.text, c.end.x, c.end.y, { px: 15, family: f, weight: 700, color: COLORS.cream, align: 'right' })
      })
      // with the end label, so the line reads for 1.75 s before the
      // cross-fade (it was 1.35 s from 3.8 s; final pass round 1)
      if (d.line) faded(ctx, base, seg(t, 3.0, 3.4), () => paint(ctx, d.line, X0, p.lineY, { px: 17, family: f, color: lineColor }))
    } else {
      const k = out(seg(t, 0.8, 1.8))
      if (k > 0) {
        ctx.fillStyle = COLORS.cream64
        ctx.fillRect(X0, p.ruleY - 0.5, COL_W * k, 1)
      }
      if (d.line) faded(ctx, base, seg(t, 1.6, 2.0), () => paint(ctx, d.line, X0, p.lineY, { px: 17, family: f, color: lineColor }))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default handicap
