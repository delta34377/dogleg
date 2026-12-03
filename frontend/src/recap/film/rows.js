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

// rows: [{ label, rounds: [{ strokes, scores|null }] }]
export function rowGeometry(rows, box = ROWS_BOX) {
  const n = Math.max(1, rows.length)
  const step = Math.min(56, (box.bottom - box.top) / n)
  const A = clamp((step - 22) / 2, 4, 14)
  const widest = Math.max(1, ...rows.map((r) => rowLength(r.rounds)))
  const p = box.width / widest
  let s = 0
  const out = rows.map((row, i) => {
    const rowTop = box.top + i * step
    const yc = rowTop + 16 + A
    let x = box.x0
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
    return { label: row.label, labelY: rowTop + 13, rowTop, yc, x1: x, marks }
  })
  const last = out[out.length - 1]
  return {
    step,
    A,
    p,
    rows: out,
    totalStrokes: s,
    bottom: last ? last.yc + A : box.top,
  }
}

// The lite film: one block per round (strokes per round are unknown)
export function liteGeometry(rows, box = ROWS_BOX) {
  const n = Math.max(1, rows.length)
  const step = Math.min(56, (box.bottom - box.top) / n)
  const A = clamp((step - 22) / 2, 4, 14)
  const most = Math.max(1, ...rows.map((r) => r.blocks))
  const w = Math.min(18, (box.width - 6 * (most - 1)) / most)
  const gap = w < 18 ? Math.max(1, w / 3) : 6
  let k = 0
  const out = rows.map((row, i) => {
    const rowTop = box.top + i * step
    const yc = rowTop + 16 + A
    const blocks = []
    for (let b = 0; b < row.blocks; b++) {
      blocks.push({ x: box.x0 + b * (w + gap), w, h: A, yc, k })
      k += 1
    }
    return { label: row.label, labelY: rowTop + 13, yc, blocks }
  })
  const last = out[out.length - 1]
  return { step, A, rows: out, count: k, bottom: last ? last.yc + A : box.top }
}
