// B4 Birdies (or Pars), 4.0-6.5 s. The year's holes under par circled one by
// one in date order (hole number, club, month), the hole of the year marked
// in accent green with the one warm dot. Layouts by count: `one` (a big
// circle and the hole's story), `few` (2-6), `grid` (7+). With no hole under
// par, `pars`: only the pars are drawn, never the holes that weren't.

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { fitText, measure, paint, wrapText } from '../text'
import { circle } from '../notation'
import { birdieTiming } from '../../plan'
import { COL_W, X0, UNIT_GAP, caps, countUnit, countUp, display, dot, drawWatermark, faded, flag, heroWithUnit, sans, unitXAt } from '../kit'
import { formatCount } from '../../format'

// Cell centres and sizes by layout
export function birdieLayout(count) {
  if (count <= 3) {
    // Two or three holes: big rings, so the frame isn't mostly empty
    const xs = Array.from({ length: count }, (_, i) => X0 + (COL_W * (i + 0.5)) / count)
    return { r: 40, numPx: 40, clubDy: 58, monthDy: 76, cells: xs.map((x) => ({ x, y: 290 })) }
  }
  if (count <= 6) {
    const xs = [76, 180, 284]
    return { r: 28, numPx: 28, clubDy: 46, monthDy: 62, cells: Array.from({ length: count }, (_, i) => ({ x: xs[i % 3], y: i < 3 ? 250 : 360 })) }
  }
  // (the labels keep about 9 u of air under the rings; verify round 2: at
  // 3 u they read as part of the ring)
  if (count <= 12) {
    const xs = [76, 180, 284]
    return { r: 15, numPx: 18, clubDy: 32, monthDy: 48, cells: Array.from({ length: count }, (_, i) => ({ x: xs[i % 3], y: 206 + Math.floor(i / 3) * 66 + 16 })) }
  }
  // 13 to 20 cells, four across, the block centred between the hero (and
  // its "Including" line) and the hole-of-year line at 500
  const n = Math.min(count, 20)
  const rows = Math.ceil(n / 4)
  const blockH = (rows - 1) * 56 + 13 + 31 + 3
  const y0 = Math.round(341 - blockH / 2 + 13)
  const xs = [63, 141, 219, 297]
  return { r: 13, numPx: 16, clubDy: 31, monthDy: null, cells: Array.from({ length: n }, (_, i) => ({ x: xs[i % 4], y: y0 + Math.floor(i / 4) * 56 })) }
}

// Small numbers don't count up (a count from 1 to 2 only flashes "1
// birdies"): they fade in, whole, as the first hole lands. As on the end card.
export const COUNT_FROM = 10

function prepareOne(d, env) {
  const m = env.measure
  const f = env.fonts.sans
  const w = wrapText(m, d.line1, COL_W, 2, { px: 17, family: f })
  const unitX = X0 + measure(m, d.nText, 64, env.fonts.display) + UNIT_GAP
  // The flag at the end of the hole's length: big enough to read at phone
  // width (pole 36, pennant 16 x 11; verify round 3), smaller only when it
  // would touch the month line under the par line
  let flagSize = FLAG_BIG
  if (Number.isInteger(d.yards) && d.line2 && d.line3) {
    const flagX = X0 + (COL_W * Math.min(d.yards, 650)) / 650
    if (flagX < X0 + measure(m, d.line3, 15, f) + 8) flagSize = FLAG_SMALL
  }
  return { lines1: w.lines, labelW: measure(m, d.label, 13, f, 500), unitX, flagSize }
}
export const FLAG_BIG = Object.freeze({ h: 36, pw: 16, ph: 11 })
const FLAG_SMALL = Object.freeze({ h: 20, pw: 9, ph: 6 })

function drawOne(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  faded(ctx, base, seg(t, 0.35, 0.75), () => {
    dot(ctx, 28, 116, 4, COLORS.flag)
    caps(ctx, prep, d.label, 38, 121, COLORS.cream)
  })
  faded(ctx, base, seg(t, 0.5, 0.9), () => {
    heroWithUnit(ctx, prep, { text: d.nText, unit: d.unit, unitX: p.unitX, y: 176, px: 64 })
  })
  const cx = 180
  const cy = 300
  const ring = out(seg(t, 0.8, 1.6))
  ctx.lineWidth = 2
  if (d.kind === 'ace') {
    faded(ctx, base, ring, () => dot(ctx, cx, cy, 64, COLORS.cream))
    ctx.strokeStyle = COLORS.flag
    circle(ctx, cx, cy, 72, out(seg(t, 0.9, 1.7)))
  } else {
    ctx.strokeStyle = COLORS.cream
    circle(ctx, cx, cy, 64, ring)
    if (d.kind === 'eagle') circle(ctx, cx, cy, 72, out(seg(t, 0.9, 1.7)))
  }
  faded(ctx, base, seg(t, 1.4, 1.7), () => {
    paint(ctx, d.hole, cx, cy + 25, { px: 72, family: display(prep), color: d.kind === 'ace' ? COLORS.bg : COLORS.cream, align: 'center' })
  })
  faded(ctx, base, seg(t, 2.0, 2.4), () => {
    p.lines1.forEach((line, i) => paint(ctx, line, X0, 410 + i * 22, { px: 17, family: f, color: COLORS.cream }))
  })
  faded(ctx, base, seg(t, 2.4, 2.8), () => {
    paint(ctx, d.line2, X0, 462, { px: 15, family: f, color: COLORS.cream64 })
    if (d.line3) paint(ctx, d.line3, X0, d.line2 ? 484 : 462, { px: 15, family: f, color: COLORS.cream64 })
  })
  if (Number.isInteger(d.yards)) {
    const k = out(seg(t, 2.6, 3.6))
    const len = (COL_W * Math.min(d.yards, 650)) / 650
    if (k > 0) {
      ctx.fillStyle = COLORS.cream64
      ctx.fillRect(X0, 505.5, len * k, 1)
      ctx.fillRect(X0, 503, 1, 6)
    }
    flag(ctx, X0 + len, 506, { ...p.flagSize, k: seg(t, 3.6, 3.8) })
  }
}

function prepareCells(d, env) {
  const cells = d.cells
  const layout = birdieLayout(cells.length)
  const timing = birdieTiming(cells.length)
  const m = env.measure
  const f = env.fonts.sans
  // The yards go on the end only when the whole line still fits on one line
  const withYards = d.yardsSuffix ? `${d.line}${d.yardsSuffix}` : null
  const text = withYards && measure(m, withYards, 15, f) <= COL_W ? withYards : d.line
  // (no line: a private birdie shared in a year of birdies only)
  const lineFit = !text ? { lines: [] } : d.cells.length <= 6
    ? wrapText(m, text, COL_W, 2, { px: 15, family: f })
    : { lines: [fitText(m, text, COL_W, { px: 15, minPx: 15, family: f }).text] }
  // Club names fitted to the cell (about 13 / 11 / 9 characters)
  const cellW = cells.length <= 6 ? 100 : cells.length <= 12 ? 96 : 74
  const clubs = cells.map((c) => (c.club ? fitText(m, c.club, cellW, { px: 13, minPx: 13, family: f }).text : null))
  // The hero counts as the cells land: the moment the last one has
  const doneAt = 0.6 + (cells.length - 1) * timing.step + 0.3
  return { layout, timing, lines: lineFit.lines, clubs, unit: { ...countUnit(env, d.n, d.nText), doneAt } }
}

function drawCells(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const { layout, timing } = p
  const cells = d.cells
  const count = cells.length
  let done = 0
  cells.forEach((cell, k) => {
    const s = 0.6 + k * timing.step
    if (t >= s + 0.3) done += 1
  })
  if (d.n >= COUNT_FROM) {
    const shown = done >= count ? d.n : countUp(d.n, done / count)
    // Nothing until the first hole lands: "0 birdies" would read as a fact
    if (shown >= 1) heroWithUnit(ctx, prep, { text: formatCount(shown), unit: d.unit, unitX: unitXAt(t, p.unit) })
  } else {
    faded(ctx, base, seg(t, 0.9, 1.2), () => heroWithUnit(ctx, prep, { text: d.nText, unit: d.unit, unitX: p.unit.finalX }))
  }
  if (d.including) {
    faded(ctx, base, seg(t, 0.4, 0.8), () => paint(ctx, d.including, X0, 184, { px: 15, family: f, color: COLORS.cream64 }))
  }
  const accent = out(seg(t, timing.ringAt, timing.ringAt + 0.3))
  cells.forEach((cell, k) => {
    const pos = layout.cells[k]
    if (!pos) return
    const s = 0.6 + k * timing.step
    if (t < s) return
    if (cell.more) {
      faded(ctx, base, seg(t, s, s + 0.3), () => paint(ctx, cell.more, pos.x, pos.y + 5, { px: 15, family: f, color: COLORS.cream, align: 'center' }))
      return
    }
    ctx.lineWidth = 1.5
    ctx.strokeStyle = cell.hero && accent > 0 ? COLORS.accent : COLORS.cream
    circle(ctx, pos.x, pos.y, layout.r, out(seg(t, s, s + 0.3)))
    if (cell.hero && accent > 0) {
      faded(ctx, base, accent, () => dot(ctx, pos.x + layout.r * 0.707, pos.y - layout.r * 0.707, 4, COLORS.flag))
    }
    faded(ctx, base, seg(t, s + 0.3, s + 0.45), () => {
      paint(ctx, cell.hole, pos.x, pos.y + layout.numPx * 0.34, { px: layout.numPx, family: display(prep), color: COLORS.cream, align: 'center' })
    })
    faded(ctx, base, seg(t, s + 0.3, s + 0.5), () => {
      if (p.clubs[k]) paint(ctx, p.clubs[k], pos.x, pos.y + layout.clubDy, { px: 13, family: f, color: COLORS.cream, align: 'center' })
      if (cell.month && layout.monthDy) paint(ctx, cell.month, pos.x, pos.y + layout.monthDy, { px: 13, family: f, color: COLORS.cream64, align: 'center' })
    })
  })
  faded(ctx, base, seg(t, timing.lineAt, timing.lineAt + 0.4), () => {
    const y0 = count <= 6 ? 470 : 500
    p.lines.forEach((line, i) => paint(ctx, line, X0, y0 + i * 20, { px: 15, family: f, color: COLORS.cream }))
  })
}

function prepareParsOrLite(d, env, variant) {
  if (variant === 'pars') return { unit: { ...countUnit(env, d.p, d.pText), doneAt: 3.6 }, grid: parsGrid(d.rows) }
  return { unitX: X0 + measure(env.measure, d.nText, 96, env.fonts.display) + UNIT_GAP }
}

// The pars grid: up to 8 rows (one per round) of squares, 16 u with 4 u
// between them while a row's pars fit, smaller for long rows (18 across
// still fits in 312 u)
export function parsGrid(rows) {
  const most = Math.max(1, ...rows.map((r) => r.pars))
  const pitch = Math.min(20, (COL_W + 4) / most)
  return { pitch, size: Math.min(16, pitch - 4), rowStep: 38 }
}

function drawPars(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const total = d.rows.reduce((a, r) => a + r.pars, 0)
  const filled = Math.max(0, Math.min(total, Math.floor(total * seg(t, 0.6, 3.6) + 1e-9)))
  if (d.p >= COUNT_FROM) {
    const shown = filled >= total ? d.p : countUp(d.p, filled / Math.max(1, total))
    if (shown >= 1) heroWithUnit(ctx, prep, { text: formatCount(shown), unit: d.unit, unitX: unitXAt(t, p.unit) })
  } else {
    faded(ctx, base, seg(t, 0.6, 0.9), () => heroWithUnit(ctx, prep, { text: d.pText, unit: d.unit, unitX: p.unit.finalX }))
  }
  if (d.mostLine) faded(ctx, base, seg(t, 0.4, 0.8), () => paint(ctx, d.mostLine, X0, 184, { px: 15, family: f, color: COLORS.cream64 }))
  const g = p.grid
  let k = 0
  d.rows.forEach((row, i) => {
    const top = 220 + i * g.rowStep
    faded(ctx, base, seg(t, 0.4, 0.8), () => caps(ctx, prep, row.label, X0, top + 13))
    for (let j = 0; j < row.pars; j++) {
      if (k < filled) {
        ctx.fillStyle = COLORS.cream
        ctx.fillRect(X0 + j * g.pitch, top + 18, g.size, g.size)
      }
      k += 1
    }
  })
}

function drawLite(ctx, t, d, p, prep) {
  heroWithUnit(ctx, prep, { text: d.nText, unit: d.unit, unitX: p.unitX })
  const step = COL_W / Math.max(1, d.circles)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = COLORS.cream
  for (let k = 0; k < d.circles; k++) {
    circle(ctx, X0 + step * (k + 0.5), 268, 12, out(seg(t, 0.6 + 0.12 * k, 0.9 + 0.12 * k)))
  }
}

const birdies = {
  id: 'birdies',
  prepare(beat, env) {
    const d = beat.data
    if (beat.variant === 'one') return prepareOne(d, env)
    if (beat.variant === 'few' || beat.variant === 'grid') return prepareCells(d, env)
    return prepareParsOrLite(d, env, beat.variant)
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.birdies
    const base = ctx.globalAlpha
    if (beat.variant === 'one') drawOne(ctx, t, d, p, prep, base)
    else if (beat.variant === 'few' || beat.variant === 'grid') drawCells(ctx, t, d, p, prep, base)
    else if (beat.variant === 'pars') drawPars(ctx, t, d, p, prep, base)
    else drawLite(ctx, t, d, p, prep)
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default birdies

