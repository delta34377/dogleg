// The geometry of "every shot" (B2): the season as towers of rounds. Pure.
//
// One column per month (plan.js shotColumns; per round in a one-month
// year), each round a block stacked on its column, as tall as its strokes.
// The tallest column reaches the top of the box; a short year's blocks stay
// a sensible size (at most MAX_UNIT u per stroke) and simply stand lower.
// Columns share the width evenly; blocks are centred in their column and
// never wider than MAX_BLOCK_W. (The old rows of per-hole bars, one row per
// month, read as another golf app's sound-wave strips, and the founder asked
// for a film that looks less like that app's.)

import { clamp } from './ease'

export const TOWERS_BOX = Object.freeze({ top: 206, floor: 464, x0: 24, width: 312 })
export const BLOCK_GAP = 2
export const MAX_UNIT = 1.25
export const MAX_BLOCK_W = 56

const sum = (xs) => xs.reduce((a, b) => a + b, 0)

// columns: [{ label, rounds: [strokes, ...] }] -> the blocks, bottom up,
// each with its stroke offset (s0) in reveal order: column by column, and
// within a column from the bottom
export function towerGeometry(columns, box = TOWERS_BOX) {
  const n = Math.max(1, columns.length)
  const pitch = box.width / n
  const blockW = clamp(pitch * 0.72, 3, MAX_BLOCK_W)
  const room = box.floor - box.top
  const most = Math.max(1, ...columns.map((c) => c.rounds.length))
  const gap = most > 40 ? 1 : BLOCK_GAP
  const fits = columns.map((c) => {
    const total = sum(c.rounds)
    return total > 0 ? (room - gap * (c.rounds.length - 1)) / total : Infinity
  })
  const unit = Math.max(0.01, Math.min(MAX_UNIT, ...fits))
  let s0 = 0
  let k = 0
  let top = box.floor
  const cols = columns.map((c, i) => {
    const x = box.x0 + pitch * i + (pitch - blockW) / 2
    let y = box.floor
    const blocks = c.rounds.map((strokes) => {
      const h = Math.max(1, strokes * unit)
      const b = { x, y: y - h, w: blockW, h, s0, strokes, k }
      y -= h + gap
      s0 += strokes
      k += 1
      return b
    })
    top = Math.min(top, y + gap)
    return { label: c.label, x, cx: x + blockW / 2, blocks }
  })
  return { pitch, blockW, unit, gap, columns: cols, totalStrokes: s0, count: k, floor: box.floor, top, x0: box.x0, width: box.width }
}
