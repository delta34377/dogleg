// The geometry of "every shot" (B2). Pure. (The end card's season print
// that also used it is gone: founder feedback round 1.)
//
// Each round is drawn from its own strokes:
// - a hole-by-hole round is one bar per scored hole, as wide as its strokes
//   and as tall as the score is high (a 3 is short, an 8 tall: the round's
//   "sound");
// - a totals-only round is tally gates of five, never one flat bar (when the
//   pitch is under 0.9 u a gate becomes one bar, alternating heights, so the
//   rhythm stays visible).
// Lengths are proportional to strokes: the busiest row spans the full width.
//
// Rows are labelled above their track; with many rows (7 or more, short
// labels) the label goes on the left of the track instead (`labelW`), so a
// ten-month year's bars are three times taller than the few units a label
// line left them (founder feedback round 2).

import { clamp } from './ease'

export const ROWS_BOX = Object.freeze({ top: 196, bottom: 496, x0: 24, width: 312 })
export const ROUND_GAP = 2 // strokes of space between two rounds in a row

const roundStrokes = (r) => (r.scores ? r.scores.reduce((a, s) => a + s, 0) : r.strokes)

export const rowLength = (rounds) => rounds.reduce((a, r) => a + roundStrokes(r), 0) + ROUND_GAP * Math.max(0, rounds.length - 1)

// Marks for one round starting at x0; s0 is the global stroke offset
export function roundMarks(r, x0, yc, A, p, s0, extra = {}) {
  const marks = []
  let x = x0
  let s = s0
  if (r.scores) {
    r.scores.forEach((score, i) => {
      marks.push({
        type: 'bar',
        x,
        w: Math.max(0.2, score * p - Math.min(0.35 * p, 0.6)),
        h: A * clamp((score - 1) / 7, 0.2, 1),
        yc,
        s0: s,
        hole: i,
        ...extra,
      })
      x += score * p
      s += score
    })
    return { marks, x, s }
  }
  const strokes = r.strokes
  const gates = Math.floor(strokes / 5)
  const dense = p < 0.9
  const lw = Math.max(0.5, 0.45 * p)
  for (let g = 0; g < gates; g++) {
    if (dense) {
      marks.push({ type: 'bar', x, w: 4.7 * p, h: 0.55 * A * (g % 2 === 0 ? 1 : 0.75), yc, s0: s, gate: true, ...extra })
    } else {
      marks.push({ type: 'gate', x, p, h: 0.55 * A, lw, yc, s0: s, ...extra })
    }
    x += 5 * p
    s += 5
  }
  for (let k = 0; k < strokes % 5; k++) {
    marks.push({ type: 'tick', x: x + 0.5 * p, h: 0.55 * A, lw, yc, s0: s, ...extra })
    x += p
    s += 1
  }
  return { marks, x, s }
}

// The rows' vertical layout: label above (`labelW` 0) or on the left
function rowFrame(n, box, labelW) {
  const step = Math.min(56, (box.bottom - box.top) / n)
  if (!labelW) return { step, A: clamp((step - 22) / 2, 4, 14), x0: box.x0, width: box.width, yc: (top, A) => top + 16 + A, labelY: (top) => top + 13 }
  const A = clamp((step - 8) / 2, 4, 14)
  return { step, A, x0: box.x0 + labelW, width: box.width - labelW, yc: (top) => top + step / 2, labelY: (top) => top + step / 2 + 4.5 }
}

// rows: [{ label, rounds: [{ strokes, scores|null }] }]; labelW: the label
// column's width when labels go on the left (0: above)
export function rowGeometry(rows, box = ROWS_BOX, { labelW = 0 } = {}) {
  const n = Math.max(1, rows.length)
  const fr = rowFrame(n, box, labelW)
  const { step, A } = fr
  const widest = Math.max(1, ...rows.map((r) => rowLength(r.rounds)))
  const p = fr.width / widest
  let s = 0
  const out = rows.map((row, i) => {
    const rowTop = box.top + i * step
    const yc = fr.yc(rowTop, A)
    let x = fr.x0
    const marks = []
    row.rounds.forEach((r, k) => {
      if (k > 0) {
        x += ROUND_GAP * p
      }
      const res = roundMarks(r, x, yc, A, p, s)
      marks.push(...res.marks)
      x = res.x
      s = res.s
    })
    return { label: row.label, labelY: fr.labelY(rowTop), rowTop, yc, x1: x, marks }
  })
  const last = out[out.length - 1]
  return {
    step,
    A,
    p,
    x0: fr.x0,
    width: fr.width,
    rows: out,
    totalStrokes: s,
    bottom: last ? last.yc + A : box.top,
  }
}

// The lite film: one block per round (strokes per round are unknown)
export function liteGeometry(rows, box = ROWS_BOX, { labelW = 0 } = {}) {
  const n = Math.max(1, rows.length)
  const fr = rowFrame(n, box, labelW)
  const { step, A } = fr
  const most = Math.max(1, ...rows.map((r) => r.blocks))
  const w = Math.min(18, (fr.width - 6 * (most - 1)) / most)
  const gap = w < 18 ? Math.max(1, w / 3) : 6
  let k = 0
  const out = rows.map((row, i) => {
    const rowTop = box.top + i * step
    const yc = fr.yc(rowTop, A)
    const blocks = []
    for (let b = 0; b < row.blocks; b++) {
      blocks.push({ x: fr.x0 + b * (w + gap), w, h: A, yc, k })
      k += 1
    }
    return { label: row.label, labelY: fr.labelY(rowTop), yc, blocks }
  })
  const last = out[out.length - 1]
  return { step, A, x0: fr.x0, width: fr.width, rows: out, count: k, bottom: last ? last.yc + A : box.top }
}
