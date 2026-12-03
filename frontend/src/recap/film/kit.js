// Drawing pieces several beats share: the mowing stripes (B1, B7), the badge
// and brand, the watermark, a hero number with its unit, and the scorecard
// grid (B3 on paper, the best-ball card on green). Everything is in logical
// units; nothing here keeps state between frames.

import { COLORS } from './theme'
import { clamp01, out, seg } from './ease'
import { drawTracked, measure, paint } from './text'
import { drawNote } from './notation'
import { formatCount } from '../format'

export const W = 360
export const H = 640
export const X0 = 24
export const X1 = 336
export const COL_W = 312

export const display = (prep) => prep.fonts.display
export const sans = (prep) => prep.fonts.sans

// Run fn with globalAlpha = (the beat's alpha) x a; skipped when invisible
export function faded(ctx, base, a, fn) {
  const k = clamp01(a)
  if (k <= 0) return
  ctx.globalAlpha = base * k
  fn()
  ctx.globalAlpha = base
}

// The current device scale (for layers); 1 when the ctx can't say
export function ctxScale(ctx) {
  try {
    const m = ctx.getTransform ? ctx.getTransform() : null
    if (m && Number.isFinite(m.a) && m.a > 0) return Math.round(Math.hypot(m.a, m.b) * 1000) / 1000
  } catch {
    // not available
  }
  return 1
}

// ---- Mowing stripes: bands 44 u wide at 64° from horizontal, drifting -----

export const STRIPE_W = 44
const STRIPE_ANGLE = (64 * Math.PI) / 180

export function drawStripes(ctx, t) {
  const offset = (8 * Math.max(0, t)) % (STRIPE_W * 2)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, W, H)
  ctx.clip()
  ctx.translate(W / 2, H / 2)
  ctx.rotate(-STRIPE_ANGLE)
  ctx.fillStyle = COLORS.stripe
  const reach = Math.ceil(Math.hypot(W, H) / 2) + STRIPE_W * 2
  for (let y = -reach - (STRIPE_W * 2) + offset; y < reach; y += STRIPE_W * 2) {
    ctx.fillRect(-reach, y, reach * 2, STRIPE_W)
  }
  ctx.restore()
}

// ---- Badge and brand (B1, B7) --------------------------------------------------

export function drawBadge(ctx, prep, brand, color = COLORS.cream) {
  let x = X0
  if (prep.logo) {
    try {
      ctx.drawImage(prep.logo, X0, 98, 28, 28)
      x = 60
    } catch {
      x = X0
    }
  }
  paint(ctx, brand, x, 117, { px: 14, family: sans(prep), weight: 600, color })
}

// ---- Watermark (B2-B6) -----------------------------------------------------------

export function drawWatermark(ctx, prep, wm, { paper = false } = {}) {
  if (!wm) return
  const color = paper ? COLORS.ink50 : COLORS.cream50
  if (wm.left) paint(ctx, wm.left, X0, 572, { px: 13, family: sans(prep), color })
  paint(ctx, wm.right, X1, 572, { px: 13, family: sans(prep), color, align: 'right' })
}

// ---- A hero number with its unit ------------------------------------------------------
//
// The display serif's digits are proportional ('1' is about half as wide as
// '0'), so a count on its way up can be wider than the total it lands on
// ('1,000' on the way to '1,117'). Beats that count work out in prepare how
// wide the count can ever get (countWidth) and keep the unit past that while
// it counts, then let it settle next to the final number (unitXAt). Static
// heroes pass the measured x too, so nothing is measured per frame.

export const UNIT_GAP = 10

// The widest formatCount(k) for any whole k from 0 to n, measured. Candidates:
// n itself; every number below n that keeps a prefix of n, lowers the next
// digit and fills the rest with the widest digit; and the widest number of
// each shorter length. (Commas depend only on the number of digits.)
export function countWidth(measureFn, n) {
  const top = Math.max(0, Math.floor(Number(n) || 0))
  const digits = String(top)
  const L = digits.length
  const widths = Array.from({ length: 10 }, (_, d) => measureFn(String(d)))
  const widest = widths.indexOf(Math.max(...widths))
  const widestLead = widths.slice(1).indexOf(Math.max(...widths.slice(1))) + 1
  const candidates = new Set([top])
  for (let i = 0; i < L; i++) {
    const prefix = digits.slice(0, i)
    for (let c = i === 0 ? 1 : 0; c < Number(digits[i]); c++) {
      candidates.add(Number(`${prefix}${c}${String(widest).repeat(L - i - 1)}`))
    }
  }
  for (let len = 1; len < L; len++) {
    candidates.add(len === 1 ? widest : Number(`${widestLead}${String(widest).repeat(len - 1)}`))
  }
  let max = 0
  candidates.forEach((k) => {
    if (k <= top) max = Math.max(max, measureFn(formatCount(k)))
  })
  return max
}

// Where a counting hero's unit sits at local time t: past the widest the
// count can be until `doneAt`, then settling next to the final number
export function unitXAt(t, { maxX, finalX, doneAt, settle = 0.4 }) {
  if (t <= doneAt) return maxX
  return maxX + (finalX - maxX) * out(seg(t, doneAt, doneAt + settle))
}

// A count on its way up to n: 0 (nothing drawn) until a whole one counts,
// then 1, 2, 3 ... as frac grows, never past n. It used to jump from
// nothing to 10 (so "1 shots" never showed), and a year of 14 birdies read
// 10, 10, 10, 11 ... 14 (founder feedback round 1); now each beat draws the
// unit singular at 1 (unitFor) instead
export function countUp(n, frac) {
  const top = Math.max(0, Math.floor(Number(n) || 0))
  const v = Math.floor(top * clamp01(frac) + 1e-9)
  return Math.min(top, Math.max(0, v))
}

// The unit next to a count: `one` at exactly 1 (when there is one), else the plural
export const unitFor = (count, many, one) => (count === 1 && one ? one : many)

// For a beat's prepare: the unit's x for a count up to n (and for its final
// text), at the hero's size
export function countUnit(env, n, finalText, { px = 96, x = X0 } = {}) {
  const w = (s) => measure(env.measure, s, px, env.fonts.display)
  const finalX = x + w(finalText) + UNIT_GAP
  return { maxX: Math.max(finalX, x + countWidth(w, n) + UNIT_GAP), finalX }
}

export function heroWithUnit(ctx, prep, { text, finalText = text, unit, unitX = null, y = 150, px = 96, unitPx = 17, unitColor = COLORS.cream64, color = COLORS.cream, x = X0 }) {
  paint(ctx, text, x, y, { px, family: display(prep), color })
  if (unit) {
    const ux = Number.isFinite(unitX) ? unitX : x + measure(ctx, finalText, px, display(prep)) + UNIT_GAP
    paint(ctx, unit, ux, y, { px: unitPx, family: sans(prep), color: unitColor })
  }
}

// ---- Tracked caps label ------------------------------------------------------------

export function caps(ctx, prep, text, x, y, color = COLORS.cream64, { px = 13, weight = 500, align = 'left' } = {}) {
  drawTracked(ctx, String(text).toUpperCase(), x, y, { px, family: sans(prep), weight, color, align })
}

// ---- The scorecard grid -------------------------------------------------------------

export const CARD_TOP = 362
export const CARD_COL = 31.2
export const BLOCK_GAP = 66
export const colX = (c) => X0 + CARD_COL * (c + 0.5)

export const PAPER_CARD = Object.freeze({
  number: COLORS.ink60,
  header: COLORS.ink60,
  par: COLORS.ink60,
  hair: COLORS.ink18,
  score: COLORS.ink,
  circle: COLORS.inkGreen,
  square: COLORS.ink,
  double: COLORS.ink70,
})
export const GREEN_CARD = Object.freeze({
  number: COLORS.cream64,
  header: COLORS.cream64,
  par: COLORS.cream64,
  hair: COLORS.hair,
  score: COLORS.cream,
  circle: COLORS.cream,
  square: COLORS.cream64,
  double: COLORS.cream50,
})

// blocks: from plan.cardBlocks. timing: { gridAt, printAt(order), noteDur }
export function drawCard(ctx, prep, base, t, blocks, colors, { top = CARD_TOP, gridAt = 1.3, gridDur = 0.3, printAt, printDur = 0.12 }) {
  const f = sans(prep)
  blocks.forEach((block, bi) => {
    const y0 = top + bi * BLOCK_GAP
    // Grid: hole numbers, pars, hairline
    faded(ctx, base, seg(t, gridAt, gridAt + gridDur), () => {
      block.holes.forEach((h, c) => {
        paint(ctx, h.number, colX(c), y0 + 13, { px: 13, family: f, color: colors.number, align: 'center' })
        if (h.par !== null) paint(ctx, h.par, colX(c), y0 + 29, { px: 13, family: f, color: colors.par, align: 'center' })
      })
      paint(ctx, block.label, colX(9), y0 + 13, { px: 13, family: f, weight: 600, color: colors.header, align: 'center' })
      if (block.parTotal !== null) paint(ctx, block.parTotal, colX(9), y0 + 29, { px: 13, family: f, color: colors.par, align: 'center' })
      ctx.fillStyle = colors.hair
      ctx.fillRect(X0, y0 + 35, COL_W, 1)
    })
    // Scores print in playing order; notation strokes after each
    block.holes.forEach((h, c) => {
      if (h.score === null) return
      const at = printAt(h.order)
      faded(ctx, base, seg(t, at, at + printDur), () => {
        paint(ctx, h.score, colX(c), y0 + 53, { px: 17, family: f, weight: 600, color: colors.score, align: 'center' })
      })
      if (h.note && t > at + printDur) {
        ctx.lineWidth = 1.25
        ctx.strokeStyle = h.note.includes('circle') ? colors.circle : h.note === 'double-square' ? colors.double : colors.square
        drawNote(ctx, h.note, colX(c), y0 + 47, t - (at + printDur))
      }
    })
    const totalAt = printAt(block.totalAfter) + printDur
    faded(ctx, base, seg(t, totalAt, totalAt + printDur), () => {
      paint(ctx, block.total, colX(9), y0 + 53, { px: 17, family: f, weight: 700, color: colors.score, align: 'center' })
    })
  })
}

// ---- Small shapes ---------------------------------------------------------------------

export function dot(ctx, x, y, r, color) {
  if (r <= 0) return
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

export function hline(ctx, x, y, w, color, lw = 1) {
  if (w <= 0) return
  ctx.fillStyle = color
  ctx.fillRect(x, y - lw / 2, w, lw)
}

// A flag: pole of height h from (x, yBottom) and a small pennant
export function flag(ctx, x, yBottom, { h = 12, pw = 6, ph = 4, pole = COLORS.cream, pennant = COLORS.accent, k = 1 } = {}) {
  const s = clamp01(k)
  if (s <= 0) return
  const hh = h * out(s)
  ctx.fillStyle = pole
  ctx.fillRect(x - 0.5, yBottom - hh, 1, hh)
  ctx.fillStyle = pennant
  ctx.beginPath()
  ctx.moveTo(x + 0.5, yBottom - hh)
  ctx.lineTo(x + 0.5 + pw * s, yBottom - hh + ph / 2)
  ctx.lineTo(x + 0.5, yBottom - hh + ph)
  ctx.closePath()
  ctx.fill()
}
