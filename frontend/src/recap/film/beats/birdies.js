// B4 Birdies (or Pars), 6.0-9.5 s. The year's holes under par, one badge
// each in date order (a pale green disc with the hole number, the club and
// month under it), the hole of the year the one solid green badge with the
// orange dot; the count goes up by one as each badge lands. Layouts by
// count: `one` (a big badge and the hole's story), `few` (2-6), `grid` (7+).
// With no hole under par, `pars`: only the pars are drawn, never the holes
// that weren't.

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { fitText, measure, paint, wrapText } from '../text'
import { circle } from '../notation'
import { birdieTiming } from '../../plan'
import { COL_W, X0, UNIT_GAP, big, caps, countUnit, countUp, dot, drawWatermark, faded, fillRound, flag, heroWithUnit, measureBig, sans, unitFor, unitXFollow } from '../kit'
import { formatCount } from '../../format'

// Cell centres and sizes by layout
export function birdieLayout(count, { wrap = false } = {}) {
  if (count <= 3) {
    // Two or three holes: big badges, so the frame isn't mostly empty
    const xs = Array.from({ length: count }, (_, i) => X0 + (COL_W * (i + 0.5)) / count)
    return { r: 40, numPx: 40, clubDy: 58, monthDy: 76, cells: xs.map((x) => ({ x, y: 290 })) }
  }
  if (count <= 6) {
    const xs = [76, 180, 284]
    return { r: 28, numPx: 28, clubDy: 46, monthDy: 62, cells: Array.from({ length: count }, (_, i) => ({ x: xs[i % 3], y: i < 3 ? 250 : 360 })) }
  }
  // (the labels keep about 9 u of air under the badges; verify round 2: at
  // 3 u they read as part of the ring)
  if (count <= 12) {
    const xs = [76, 180, 284]
    return { r: 15, numPx: 17, clubDy: 33, monthDy: 49, cells: Array.from({ length: count }, (_, i) => ({ x: xs[i % 3], y: 206 + Math.floor(i / 3) * 66 + 16 })) }
  }
  // 13 to 20 cells, four across, the block centred between the hero (and
  // its "Including" line) and the hole-of-year lines (holeLineY). The badge is
  // 14 u with its number at 14 u, so "17" keeps clear of the ring. Up to 16
  // cells, a club name that doesn't fit one line takes two (`wrap`): the
  // rows are then 70 u apart, not 56
  const n = Math.min(count, 20)
  const rows = Math.ceil(n / 4)
  const step = wrap && n <= 16 ? 70 : 56
  const blockH = (rows - 1) * step + 14 + 32 + (step > 56 ? CLUB_LINE : 0) + 3
  const y0 = Math.round(336 - blockH / 2 + 14)
  const xs = [63, 141, 219, 297]
  return { r: 14, numPx: 14, clubDy: 32, monthDy: null, clubLines: step > 56 ? 2 : 1, cells: Array.from({ length: n }, (_, i) => ({ x: xs[i % 4], y: y0 + Math.floor(i / 4) * step })) }
}

// A club's name under its badge, at 13 u: whole on one line when it fits;
// else on two lines, broken between words, where the layout has room for
// them; else whole words from its start ("Pebble Creek" for "Pebble Creek
// North"), and an ellipsis only for a single word too long for the cell.
// (Names used to be cut mid-word, "Ken McD…"; a golfer's course name is
// never cut short, as the founder asked of the hole line.)
export const CLUB_LINE = 15
export function clubLabel(m, name, room, family, { lines = 1, px = 13, weight = 600 } = {}) {
  if (!name) return null
  const w = (s) => measure(m, s, px, family, weight)
  const text = String(name).trim()
  if (w(text) <= room) return [text]
  const words = text.split(/\s+/)
  if (lines >= 2 && words.length >= 2) {
    // the most even break where both lines fit
    let best = null
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ')
      const b = words.slice(i).join(' ')
      if (w(a) <= room && w(b) <= room && (!best || Math.max(w(a), w(b)) < best.widest)) best = { lines: [a, b], widest: Math.max(w(a), w(b)) }
    }
    if (best) return best.lines
  }
  // Whole words from the start (a leading "The" goes first), on as many
  // lines as there are
  const core = words[0].toLowerCase() === 'the' && words.length > 1 ? words.slice(1) : words
  const out = []
  let i = 0
  while (out.length < lines && i < core.length) {
    let k = core.length
    while (k > i && w(core.slice(i, k).join(' ')) > room) k -= 1
    if (k === i) break
    out.push(core.slice(i, k).join(' '))
    i = k
  }
  return out.length ? out : [fitText(m, core[0], room, { px, minPx: px, family, weight }).text]
}

function prepareOne(d, env) {
  const m = env.measure
  const f = env.fonts.sans
  const w = wrapText(m, d.line1, COL_W, 2, { px: 17, family: f, weight: 700 })
  const unitX = X0 + measureBig(m, d.nText, 64, env.fonts.display) + UNIT_GAP
  // The flag at the end of the hole's length: big enough to read at phone
  // width (pole 36, pennant 16 x 11; verify round 3), smaller only when it
  // would touch the month line under the par line
  let flagSize = FLAG_BIG
  if (Number.isInteger(d.yards) && d.line2 && d.line3) {
    const flagX = X0 + (COL_W * Math.min(d.yards, 650)) / 650
    if (flagX < X0 + measure(m, d.line3, 15, f) + 8) flagSize = FLAG_SMALL
  }
  return { lines1: w.lines, labelW: measure(m, d.label, 13, f, 600), unitX, flagSize }
}
export const FLAG_BIG = Object.freeze({ h: 36, pw: 16, ph: 11 })
const FLAG_SMALL = Object.freeze({ h: 20, pw: 9, ph: 6 })

function drawOne(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  faded(ctx, base, seg(t, 0.35, 0.75), () => {
    dot(ctx, 28, 116, 4, COLORS.flag)
    caps(ctx, prep, d.label, 38, 121, COLORS.ink)
  })
  faded(ctx, base, seg(t, 0.5, 0.9), () => {
    heroWithUnit(ctx, prep, { text: d.nText, unit: d.unit, unitX: p.unitX, y: 176, px: 64 })
  })
  const cx = 180
  const cy = 300
  // The badge: a pale green disc (solid green for an ace), its ring drawn
  const ring = out(seg(t, 0.8, 1.6))
  const ace = d.kind === 'ace'
  dot(ctx, cx, cy, 64 * ring, ace ? COLORS.panel : COLORS.soft)
  ctx.lineWidth = 3
  ctx.strokeStyle = COLORS.green
  circle(ctx, cx, cy, 64, ring)
  if (d.kind === 'eagle' || ace) {
    ctx.strokeStyle = ace ? COLORS.flag : COLORS.green
    ctx.lineWidth = 2
    circle(ctx, cx, cy, 73, out(seg(t, 0.9, 1.7)))
  }
  faded(ctx, base, seg(t, 1.4, 1.7), () => {
    big(ctx, prep, d.hole, cx, cy + 25, { px: 72, color: ace ? COLORS.white : COLORS.deep, align: 'center' })
  })
  faded(ctx, base, seg(t, 2.0, 2.4), () => {
    p.lines1.forEach((line, i) => paint(ctx, line, X0, 410 + i * 22, { px: 17, family: f, weight: 700, color: COLORS.ink }))
  })
  faded(ctx, base, seg(t, 2.4, 2.8), () => {
    paint(ctx, d.line2, X0, 462, { px: 15, family: f, color: COLORS.ink2 })
    if (d.line3) paint(ctx, d.line3, X0, d.line2 ? 484 : 462, { px: 15, family: f, color: COLORS.ink2 })
  })
  if (Number.isInteger(d.yards)) {
    // The hole's length: a strip of fairway from the tee to the flag
    const k = out(seg(t, 2.6, 3.6))
    const len = (COL_W * Math.min(d.yards, 650)) / 650
    if (k > 0) {
      fillRound(ctx, X0, 502, Math.max(8, len * k), 8, 4, COLORS.leaf)
      dot(ctx, X0 + 4, 506, 2.5, COLORS.green)
    }
    flag(ctx, X0 + len, 506, { ...p.flagSize, k: seg(t, 3.6, 3.8) })
  }
}

// The hole-of-the-year line, never cut short (founder feedback round 2: "...
// at The Par..."): one line at 15 u (or 14) when it fits, else two, broken
// before " at <club>" (or " on the course") when both halves fit, else
// wherever the words allow; 14 and 13 u before a third line
export function fitHoleLine(m, text, family, { px = 15, minPx = 13, weight = 600 } = {}) {
  if (!text) return { lines: [], px }
  const fits = (s, size) => measure(m, s, size, family, weight) <= COL_W
  for (let size = px; size >= px - 1; size -= 1) if (fits(text, size)) return { lines: [text], px: size }
  const at = text.lastIndexOf(' at ') > 0 ? text.lastIndexOf(' at ') : text.indexOf(' on the course')
  for (let size = px; size >= minPx; size -= 1) {
    if (at > 0 && fits(text.slice(0, at), size) && fits(text.slice(at + 1), size)) return { lines: [text.slice(0, at), text.slice(at + 1)], px: size }
    const w = wrapText(m, text, COL_W, 2, { px: size, family, weight })
    if (w.fits) return { lines: w.lines, px: size }
  }
  return { lines: wrapText(m, text, COL_W, 3, { px: minPx, family, weight }).lines, px: minPx }
}
export const HOLE_LINE_STEP = 20

// Where the hole-of-the-year line starts (its first baseline). Under four
// rows of two-line club names (13-16 badges) or five rows (17-20) a fixed
// 492 left about 9 u between the last name and the line's capitals, the
// grid's own gap from a name to the next badge, so the line read as one
// more row, or as a third line of the name above it. It now keeps
// HOLE_LINE_AIR from the last name's baseline: about 23 u of air over its
// capitals (two lines end at 524, three at 544, clear of the watermark)
export const HOLE_LINE_AIR = 34
export function holeLineY(count, layout) {
  if (count <= 6) return 470
  if (count <= 12) return 500
  const last = layout.cells[layout.cells.length - 1]
  if (!last) return 492
  const nameBaseline = last.y + layout.clubDy + ((layout.clubLines || 1) - 1) * CLUB_LINE
  return Math.max(492, nameBaseline + HOLE_LINE_AIR)
}

function prepareCells(d, env) {
  const cells = d.cells
  const timing = birdieTiming(cells.length)
  const m = env.measure
  const f = env.fonts.sans
  // The yards go on the end only when the whole line still fits on one line
  const withYards = d.yardsSuffix ? `${d.line}${d.yardsSuffix}` : null
  const text = withYards && measure(m, withYards, 15, f, 600) <= COL_W ? withYards : d.line
  // (no line: a private birdie shared in a year of birdies only)
  const lineFit = fitHoleLine(m, text, f)
  // Club names fitted to the cell, with 8 u between neighbours in the
  // four-across grid (two whole names there used to nearly touch)
  const cellW = cells.length <= 6 ? 100 : cells.length <= 12 ? 96 : 70
  const oneLine = (c) => c.club && measure(m, c.club, 13, f, 600) <= cellW
  const wrap = cells.length > 12 && cells.length <= 16 && cells.some((c) => c.club && !oneLine(c))
  const layout = birdieLayout(cells.length, { wrap })
  const clubs = cells.map((c) => (c.club ? clubLabel(m, c.club, cellW, f, { lines: layout.clubLines || 1 }) : null))
  // The hero counts as the cells land: the moment the last one has
  const doneAt = timing.starts[cells.length - 1] + 0.3
  return { layout, timing, lines: lineFit.lines, linePx: lineFit.px, clubs, unit: { ...countUnit(env, d.n, d.nText, { unit: d.unit }), doneAt } }
}

function drawCells(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const { layout, timing } = p
  const cells = d.cells
  const count = cells.length
  // One more as each circle lands (1, 2, 3 ...); the "+N more" cell adds
  // the rest. Nothing until the first lands: "0 birdies" would read as a fact
  const shownAt = (tt) => {
    let landed = 0
    let more = false
    cells.forEach((cell, k) => {
      if (tt < timing.starts[k] + 0.3) return
      if (cell.more) more = true
      else landed += 1
    })
    return more || landed >= count ? d.n : landed
  }
  const shown = shownAt(t)
  if (shown >= 1) {
    const unit = shown === d.n ? d.unit : ((d.units && d.units[shown - 1]) || d.unit)
    heroWithUnit(ctx, prep, { text: formatCount(shown), unit, px: p.unit.px, unitX: unitXFollow(t, p.unit, shownAt) })
  }
  if (d.including) {
    faded(ctx, base, seg(t, 0.4, 0.8), () => paint(ctx, d.including, X0, 184, { px: 15, family: f, color: COLORS.ink2 }))
  }
  const accent = out(seg(t, timing.ringAt, timing.ringAt + 0.3))
  cells.forEach((cell, k) => {
    const pos = layout.cells[k]
    if (!pos) return
    const s = timing.starts[k]
    if (t < s) return
    if (cell.more) {
      faded(ctx, base, seg(t, s, s + 0.3), () => paint(ctx, cell.more, pos.x, pos.y + 5, { px: 15, family: f, weight: 600, color: COLORS.ink, align: 'center' }))
      return
    }
    // A badge: the pale disc grows with its green ring; the hole of the
    // year turns solid green and gets the orange dot
    const g = out(seg(t, s, s + 0.3))
    const solid = cell.hero && accent > 0
    dot(ctx, pos.x, pos.y, layout.r * g, COLORS.soft)
    if (solid) faded(ctx, base, accent, () => dot(ctx, pos.x, pos.y, layout.r, COLORS.panel))
    ctx.lineWidth = 1.5
    ctx.strokeStyle = COLORS.green
    circle(ctx, pos.x, pos.y, layout.r, g)
    if (solid) {
      faded(ctx, base, accent, () => {
        dot(ctx, pos.x + layout.r * 0.707, pos.y - layout.r * 0.707, 5.5, COLORS.white)
        dot(ctx, pos.x + layout.r * 0.707, pos.y - layout.r * 0.707, 4, COLORS.flag)
      })
    }
    faded(ctx, base, seg(t, s + 0.3, s + 0.45), () => {
      big(ctx, prep, cell.hole, pos.x, pos.y + layout.numPx * 0.36, { px: layout.numPx, color: solid ? COLORS.white : COLORS.deep, align: 'center' })
    })
    faded(ctx, base, seg(t, s + 0.3, s + 0.5), () => {
      if (p.clubs[k]) p.clubs[k].forEach((line, j) => paint(ctx, line, pos.x, pos.y + layout.clubDy + j * CLUB_LINE, { px: 13, family: f, weight: 600, color: COLORS.ink, align: 'center' }))
      if (cell.month && layout.monthDy) paint(ctx, cell.month, pos.x, pos.y + layout.monthDy, { px: 13, family: f, color: COLORS.ink3, align: 'center' })
    })
  })
  faded(ctx, base, seg(t, timing.lineAt, timing.lineAt + 0.4), () => {
    const y0 = holeLineY(count, layout)
    p.lines.forEach((line, i) => paint(ctx, line, X0, y0 + i * HOLE_LINE_STEP, { px: p.linePx || 15, family: f, weight: 600, color: COLORS.ink }))
  })
}

function prepareParsOrLite(d, env, variant) {
  if (variant === 'pars') return { unit: { ...countUnit(env, d.p, d.pText, { unit: d.unit }), doneAt: 3.6 }, grid: parsGrid(d.rows) }
  return { unitX: X0 + measureBig(env.measure, d.nText, 96, env.fonts.display) + UNIT_GAP }
}

// The pars grid: up to 8 rows (one per round) of squares, each under its
// label: 16 u with 4 u between them while a row's pars fit, smaller for
// long rows (18 across still fits in 312 u). Eight rows fill the band from
// PARS_TOP to PARS_BOTTOM; four or fewer get bigger squares (up to 24 u,
// rows 56 u apart), and fewer than eight sit in the band's middle (three
// rows at its top left the lower half of the frame white, as the courses
// list and the lite badges no longer do)
export const PARS_TOP = 220
export const PARS_BOTTOM = 520
export function parsGrid(rows) {
  const n = Math.max(1, rows.length)
  const most = Math.max(1, ...rows.map((r) => r.pars))
  const roomy = n <= 4
  const pitch = Math.min(roomy ? 28 : 20, (COL_W + 4) / most)
  const size = Math.min(roomy ? 24 : 16, pitch - 4)
  const rowStep = roomy ? 56 : 38
  // from the first row's top (its label) to the last row's squares
  const used = (n - 1) * rowStep + 18 + size
  const top = PARS_TOP + Math.max(0, Math.round((PARS_BOTTOM - PARS_TOP - used) / 2))
  return { pitch, size, rowStep, top }
}

function drawPars(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const total = d.rows.reduce((a, r) => a + r.pars, 0)
  const filledAt = (tt) => Math.max(0, Math.min(total, Math.floor(total * seg(tt, 0.6, 3.6) + 1e-9)))
  const filled = filledAt(t)
  // The count runs with the squares, from 1 ("1 par") to the total
  const shownAt = (tt) => (filledAt(tt) >= total ? d.p : countUp(d.p, filledAt(tt) / Math.max(1, total)))
  const shown = shownAt(t)
  if (shown >= 1) heroWithUnit(ctx, prep, { text: formatCount(shown), unit: unitFor(shown, d.unit, d.unitOne), px: p.unit.px, unitX: unitXFollow(t, p.unit, shownAt) })
  if (d.mostLine) faded(ctx, base, seg(t, 0.4, 0.8), () => paint(ctx, d.mostLine, X0, 184, { px: 15, family: f, color: COLORS.ink2 }))
  const g = p.grid
  let k = 0
  d.rows.forEach((row, i) => {
    const top = g.top + i * g.rowStep
    faded(ctx, base, seg(t, 0.4, 0.8), () => caps(ctx, prep, row.label, X0, top + 13))
    for (let j = 0; j < row.pars; j++) {
      if (k < filled) fillRound(ctx, X0 + j * g.pitch, top + 18, g.size, g.size, Math.min(4, g.size / 3), COLORS.green)
      k += 1
    }
  })
}

// The lite film knows how many, not which holes: one plain badge each (up
// to 12, six to a row), as big as the row allows, in the middle of the
// frame (they used to be 12 u dots under the number over an empty frame)
export function liteBadges(n) {
  const count = Math.max(0, Math.min(12, n))
  const perRow = Math.min(6, Math.max(1, count))
  const rows = Math.ceil(count / perRow)
  const step = COL_W / perRow
  const r = Math.min(34, step * 0.36)
  const pitch = 2 * r + 18
  const y0 = 330 - ((rows - 1) * pitch) / 2
  return Array.from({ length: count }, (_, k) => {
    const row = Math.floor(k / perRow)
    const inRow = Math.min(perRow, count - row * perRow)
    const x0 = 180 - (inRow * step) / 2
    return { x: x0 + step * ((k % perRow) + 0.5), y: y0 + row * pitch, r }
  })
}

function drawLite(ctx, t, d, p, prep) {
  heroWithUnit(ctx, prep, { text: d.nText, unit: d.unit, unitX: p.unitX })
  ctx.lineWidth = 2
  ctx.strokeStyle = COLORS.green
  liteBadges(d.circles).forEach((b, k) => {
    const g = out(seg(t, 0.6 + 0.12 * k, 0.9 + 0.12 * k))
    dot(ctx, b.x, b.y, b.r * g, COLORS.soft)
    circle(ctx, b.x, b.y, b.r, g)
  })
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
