// Drawing pieces several beats share ("Daylight" look): the hole motif and
// the dog (B1, B7), the watermark, a hero number with its unit, tracked caps,
// the scorecard (B3), pills and small shapes.
// Everything is in logical units; nothing here keeps state between frames.

import { COLORS, DISPLAY_WEIGHT } from './theme'
import { clamp01, out, seg } from './ease'
import { drawTracked, measure, paint, roundRectPath, trackedWidth } from './text'
import { drawNote, fillNote } from './notation'
import { formatCount } from '../format'

export const W = 360
export const H = 640
export const X0 = 24
export const X1 = 336
export const COL_W = 312

export const display = (prep) => prep.fonts.display
export const sans = (prep) => prep.fonts.sans

// The display face (Outfit ExtraBold): every big number and title
export function big(ctx, prep, text, x, y, { px, color = COLORS.ink, align = 'left' }) {
  paint(ctx, text, x, y, { px, family: display(prep), weight: DISPLAY_WEIGHT, color, align })
}
export const measureBig = (mctx, text, px, family) => measure(mctx, text, px, family, DISPLAY_WEIGHT)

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

// ---- Rounded shapes ----------------------------------------------------------------

export function fillRound(ctx, x, y, w, h, r, color) {
  if (w <= 0 || h <= 0) return
  ctx.fillStyle = color
  roundRectPath(ctx, x, y, w, h, r)
  ctx.fill()
}

export function strokeRound(ctx, x, y, w, h, r, color, lw = 1) {
  if (w <= 0 || h <= 0) return
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  roundRectPath(ctx, x + lw / 2, y + lw / 2, w - lw, h - lw, r)
  ctx.stroke()
}

// A pill: text on a rounded fill (or an outline when `outline`), baseline
// inside at y + h * 0.68
export function pill(ctx, prep, text, x, y, { px = 13, weight = 700, color, fill = null, outline = null, padX = 12, h = 26, w = null }) {
  const width = w || measure(ctx, text, px, sans(prep), weight) + padX * 2
  if (fill) fillRound(ctx, x, y, width, h, h / 2, fill)
  if (outline) strokeRound(ctx, x, y, width, h, h / 2, outline, 1.25)
  paint(ctx, text, x + padX, y + h / 2 + px * 0.36, { px, family: sans(prep), weight, color })
  return width
}

// ---- The hole: a dogleg fairway seen from above (B1, B7) ------------------------------
//
// A wide rounded fairway from the tee, bending once, to a round green with
// the pin. A dotted line (the ball's way) traces from the tee to the cup as
// `k` goes 0 -> 1; the ball sits at its head. Purely decorative. The cover's
// hole is wholly inside the frame, its tee 16 u off the bottom (it used to
// run out of the frame there; founder feedback round 2)

export const HOLE_PATH = Object.freeze([[62, 592], [62, 548], [206, 476]])
export const HOLE_GREEN = Object.freeze({ x: 262, y: 462, r: 40 })
export const HOLE_WIDTH = 64
export const HOLE_BUNKERS = Object.freeze([
  { x: 306, y: 506, rx: 16, ry: 8, rot: -0.3 },
  { x: 132, y: 558, rx: 13, ry: 7, rot: -0.45 },
])

// Every point the hole paints (fairway, green, bunkers, flag) as a box:
// [x0, y0, x1, y1] (for tests: it must sit inside the frame)
export function holeBox({ path = HOLE_PATH, green = HOLE_GREEN, bunkers = HOLE_BUNKERS, width = HOLE_WIDTH, flagH = 46, flagW = 20 } = {}) {
  const xs = []
  const ys = []
  path.forEach(([x, y]) => { xs.push(x - width / 2, x + width / 2); ys.push(y - width / 2, y + width / 2) })
  xs.push(green.x - green.r, green.x + green.r + flagW)
  ys.push(green.y - green.r, green.y + green.r, green.y - flagH)
  bunkers.forEach((b) => { const r = Math.max(b.rx, b.ry); xs.push(b.x - r, b.x + r); ys.push(b.y - r, b.y + r) })
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

export function drawHole(ctx, { path = HOLE_PATH, green = HOLE_GREEN, bunkers = HOLE_BUNKERS, width = HOLE_WIDTH, k = 1, fairway = COLORS.soft, rough = null, greenFill = COLORS.leaf, trace = COLORS.bright, ball = true } = {}) {
  ctx.save()
  try {
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (rough) {
      ctx.strokeStyle = rough
      ctx.lineWidth = width + 28
      ctx.beginPath()
      path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.stroke()
    }
    ctx.strokeStyle = fairway
    ctx.lineWidth = width
    ctx.beginPath()
    path.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.stroke()
    dot(ctx, green.x, green.y, green.r, greenFill)
    ctx.fillStyle = COLORS.sand
    for (const b of bunkers) {
      ctx.beginPath()
      ctx.ellipse(b.x, b.y, b.rx, b.ry, b.rot, 0, Math.PI * 2)
      ctx.fill()
    }
    // The ball's way: dots along the centre line, then to the cup
    const pts = [...path.slice(0, -1), [green.x, green.y]]
    const segs = []
    let total = 0
    for (let i = 1; i < pts.length; i++) {
      const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
      segs.push({ a: pts[i - 1], b: pts[i], len, at: total })
      total += len
    }
    const want = total * clamp01(k)
    const STEP = 11
    let head = pts[0]
    for (let d = 0; d <= want; d += STEP) {
      const s = segs.find((q) => d <= q.at + q.len) || segs[segs.length - 1]
      const u = s.len ? (d - s.at) / s.len : 0
      head = [s.a[0] + (s.b[0] - s.a[0]) * u, s.a[1] + (s.b[1] - s.a[1]) * u]
      dot(ctx, head[0], head[1], 2, trace)
    }
    // (all the way: the ball is in the cup, at the foot of the pin)
    if (k >= 1) head = [green.x + 4, green.y]
    if (ball && k > 0) {
      dot(ctx, head[0], head[1], 6, COLORS.white)
      ctx.strokeStyle = COLORS.line
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.arc(head[0], head[1], 6, 0, Math.PI * 2)
      ctx.stroke()
    }
  } finally {
    ctx.restore()
  }
  flag(ctx, green.x, green.y, { h: 46, pw: 20, ph: 13, pole: COLORS.ink })
}

// ---- Art on a short phone (B1, B7) ------------------------------------------------------
//
// In the player the two bars can cover the frame's top and bottom: on a
// 390 x 664 Safari screen the bottom bar starts at 578 u, on a 375 x 553
// one at 545 u (FilmPlayer frameLayout's `view`). The holes are drawn below
// the content zone (y 80-545), so there they ran under "‹ Back" and the
// chip, cut off. fitArt says how to draw art whose box is `box` so it ends
// `air` u above the view's bottom: as it is when it already does; else
// moved up to `top` (never above it) and, if that is not enough, scaled
// down about (ax, top); null (leave it out) when that would take it under
// `minScale`. The poster and the video (the whole frame in view) never
// change.
export const ART_AIR = 6
export function fitArt(box, view, { ax = (box[0] + box[2]) / 2, top = box[1], air = ART_AIR, minScale = 0.5 } = {}) {
  const bottom = (view && Number.isFinite(view.bottom) ? view.bottom : 640) - air
  if (box[3] <= bottom) return { k: 1, ax, y0: box[1], top: box[1] }
  const lifted = Math.min(box[1], top)
  const k = Math.min(1, (bottom - lifted) / (box[3] - box[1]))
  if (!(k >= minScale)) return null
  return { k, ax, y0: box[1], top: lifted }
}

// The box the art takes when drawn with `fit` (for tests and layout)
export const fittedBox = (box, fit) => (fit
  ? [fit.ax + (box[0] - fit.ax) * fit.k, fit.top + (box[1] - fit.y0) * fit.k, fit.ax + (box[2] - fit.ax) * fit.k, fit.top + (box[3] - fit.y0) * fit.k]
  : null)

// Draw with `fit` (fitArt's answer; nothing for null)
export function withFit(ctx, fit, draw) {
  if (!fit) return
  if (fit.k === 1 && fit.top === fit.y0) {
    draw()
    return
  }
  ctx.save()
  try {
    ctx.translate(fit.ax, fit.top)
    ctx.scale(fit.k, fit.k)
    ctx.translate(-fit.ax, -fit.y0)
    draw()
  } finally {
    ctx.restore()
  }
}

// ---- The dog and the brand (B1, B7) ------------------------------------------------------

// The dog (prep.logo, 400 x 387) at x, y, `size` u wide; false without it
export const DOG_ASPECT = 387 / 400
export function drawDog(ctx, prep, x, y, size) {
  if (!prep.logo) return false
  try {
    ctx.drawImage(prep.logo, x, y, size, size * DOG_ASPECT)
    return true
  } catch {
    return false
  }
}

// ---- Watermark (B2-B6) -----------------------------------------------------------

export function drawWatermark(ctx, prep, wm, { onPanel = false } = {}) {
  if (!wm) return
  const color = onPanel ? COLORS.mint : COLORS.ink3
  if (wm.left) paint(ctx, wm.left, X0, 572, { px: 13, family: sans(prep), color })
  paint(ctx, wm.right, X1, 572, { px: 13, family: sans(prep), weight: 700, color: onPanel ? COLORS.white : COLORS.greenText, align: 'right' })
}

// ---- A hero number with its unit ------------------------------------------------------
//
// The display face's digits are proportional ('1' is narrower than '0'), so
// a count on its way up can be wider than the total it lands on ('1,000' on
// the way to '1,117'). Beats that count work out in prepare where the unit
// waits at each count (countUnit's `slots`, unitSlots): past the widest
// count still to come in that count's run (its number of digits, and at the
// total's length its first digit). So it never touches the number nor
// jitters with each digit: within a run it only steps left, as the widest
// still to come goes by; it glides on when a new run starts, then settles
// next to the final number (unitXFollow). (It used to wait past the widest
// the whole count could reach: "1 shot" had "shot" 200 u away; founder
// feedback round 2. Then past the widest count of the shown length (byLen,
// still the fallback): in Outfit '1' is 27 u narrower than '0', so while a
// four-digit count with 1s in it slowed to its total, "shots" sat 50-70 u
// from it; verify round 1, Daylight.) Static heroes pass the measured x
// too, so nothing is measured per frame.

export const UNIT_GAP = 10
export const HERO_PX = 96
export const HERO_MIN_PX = 72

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

// The width of every count from 0 to n (formatCount) at one size, from each
// character's measure and each pair's: the face kerns some pairs (',1' by
// 6.5 u at 96 u), and a pair's kerning is all a count's width adds to its
// characters', so a count of 20,000 costs 132 measures, not 20,000
const COUNT_CHARS = '0123456789,'
export function countWidths(measureFn, n) {
  const top = Math.max(0, Math.floor(Number(n) || 0))
  const one = {}
  for (const c of COUNT_CHARS) one[c] = measureFn(c)
  const pair = {}
  for (const a of COUNT_CHARS) for (const b of COUNT_CHARS) pair[a + b] = measureFn(a + b) - one[a] - one[b]
  const widths = new Float64Array(top + 1)
  for (let k = 0; k <= top; k++) {
    const s = formatCount(k)
    let w = 0
    for (let i = 0; i < s.length; i++) w += one[s[i]] + (i ? pair[s[i - 1] + s[i]] : 0)
    widths[k] = w
  }
  return widths
}

// Where the unit waits while the count shows k (x of its left edge): past
// the widest count from k to the end of k's run: the last count of its
// length (99 for 42), or at the total's length, the last with its first
// digit (1,999 for 1,462 on the way to 2,350; the total for 2,100). So it
// moves left only as the widest still to come goes by, and right only when
// the count gains a digit or, at the total's length, its first digit goes
// up: the moments the number itself widens most. (By length alone, "1,462"
// waited past "2,000", about 50 u away)
const runOf = (k, top) => {
  const s = String(Math.max(0, Math.floor(k)))
  return s.length === String(top).length ? `${s.length}:${s[0]}` : `${s.length}`
}
// The first count of each run after the first (10, 100, ..., and at the
// total's length 2,000, 3,000 ...)
export function runStarts(top) {
  const out = []
  for (let k = 2; k <= top; k++) {
    if (runOf(k, top) !== runOf(k - 1, top)) out.push(k)
  }
  return out
}
export function unitSlots(widths, x) {
  const top = widths.length - 1
  const slots = new Float64Array(top + 1)
  let widest = -Infinity
  let run = runOf(top, top)
  for (let k = top; k >= 0; k--) {
    if (runOf(k, top) !== run) {
      run = runOf(k, top)
      widest = -Infinity
    }
    // (0 is never drawn, nothing is: it waits where 1 will)
    if (k > 0 || top === 0) widest = Math.max(widest, widths[k])
    slots[k] = x + widest + UNIT_GAP
  }
  return slots
}

// Where a counting hero's unit sits at local time t, given the count shown
// at any time (shownAt): at its slot until `doneAt` (past the widest count
// of the shown count's length without slots), then next to the final
// number. A move glides over GLIDE s (no state: the mean of where it should
// be over a GLIDE s window): to the right (a new run) it sets off early and
// is there when the wider number is, to the left (a step as the count goes
// on, and the settle) it sets off once the count has moved on, so it never
// touches it
export const GLIDE = 0.16
const digitsOf = (k) => String(Math.max(0, Math.floor(k))).length
export function unitXFollow(t, { byLen, maxX, finalX, doneAt, slots = null, starts = [] }, shownAt) {
  const shown = (tt) => shownAt(Math.max(0, tt))
  // Where it waits at tt: past every count shown over the last GLIDE s (the
  // widest of a run is often its first, x00, shown for a moment: held a
  // glide's length, the means below never flicker with it), so it is the
  // same or further left as tt goes on within a run
  const held = (tt) => {
    if (!(slots && slots.length)) return (byLen && byLen[digitsOf(shown(tt))]) ?? maxX
    const k = (v) => Math.min(slots.length - 1, Math.max(0, Math.floor(v)))
    const a = k(shown(tt - GLIDE))
    const b = k(shown(tt))
    let x = Math.max(slots[a], slots[b])
    for (const s of starts) if (s > Math.min(a, b) && s <= Math.max(a, b)) x = Math.max(x, slots[s])
    return x
  }
  const at = (tt) => (tt > doneAt ? finalX : held(tt))
  const n = 8
  let ahead = 0
  let behind = 0
  for (let k = 0; k < n; k++) {
    ahead += at(t + (GLIDE * k) / (n - 1))
    behind += at(t - (GLIDE * k) / (n - 1))
  }
  // (never short of where it waits now: a slot clears the count shown, and
  // the next ones may not, e.g. "1,000" on the way to 1,850)
  return Math.max(ahead / n, behind / n, at(t))
}

// A count on its way up to n: 0 (nothing drawn) until a whole one counts,
// then 1, 2, 3 ... as frac grows, never past n. It used to jump from
// nothing to 10 (so "1 shots" never showed), and a year of 12 birdies read
// 10, 10, 10, 11, 12 (founder feedback round 1); now each beat draws the
// unit singular at 1 (unitFor) instead
export function countUp(n, frac) {
  const top = Math.max(0, Math.floor(Number(n) || 0))
  const v = Math.floor(top * clamp01(frac) + 1e-9)
  return Math.min(top, Math.max(0, v))
}

// The unit next to a count: `one` at exactly 1 (when there is one), else the plural
export const unitFor = (count, many, one) => (count === 1 && one ? one : many)

// (a count past MAX_SLOTS waits by length, as it used to)
export const MAX_SLOTS = 100000

// For a beat's prepare: the unit's x for a count up to n (and for its final
// text), at the hero's size. The heavy face is wide: a five-digit count
// steps the size down (to 72 u at least) so the unit still fits the column.
export function countUnit(env, n, finalText, { px = HERO_PX, x = X0, unit = null } = {}) {
  const unitW = unit ? measure(env.measure, unit, 17, env.fonts.sans, 600) : 0
  const widthAt = (size) => (s) => measureBig(env.measure, s, size, env.fonts.display)
  const fits = (size) => x + Math.max(widthAt(size)(finalText), countWidth(widthAt(size), n)) + UNIT_GAP + unitW <= X1
  let size = px
  while (size > HERO_MIN_PX && !fits(size)) size -= 4
  const w = widthAt(size)
  const finalX = x + w(finalText) + UNIT_GAP
  const maxX = Math.max(finalX, x + countWidth(w, n) + UNIT_GAP)
  // byLen[L]: past the widest count of L digits on the way up (all of them,
  // 10 ... 99, below the total's length; up to the total at its length)
  const top = Math.max(0, Math.floor(Number(n) || 0))
  const D = digitsOf(top)
  const byLen = [null]
  for (let L = 1; L <= D; L++) byLen.push(L === D ? maxX : x + countWidth(w, 10 ** L - 1) + UNIT_GAP)
  const slots = top <= MAX_SLOTS ? unitSlots(countWidths(w, top), x) : null
  return { maxX, finalX, byLen, slots, starts: slots ? runStarts(top) : [], px: size }
}

export function heroWithUnit(ctx, prep, { text, finalText = text, unit, unitX = null, y = 150, px = HERO_PX, unitPx = 17, unitColor = COLORS.ink2, color = COLORS.green, x = X0 }) {
  big(ctx, prep, text, x, y, { px, color })
  if (unit) {
    const ux = Number.isFinite(unitX) ? unitX : x + measureBig(ctx, finalText, px, display(prep)) + UNIT_GAP
    paint(ctx, unit, ux, y, { px: unitPx, family: sans(prep), weight: 600, color: unitColor })
  }
}

// ---- Tracked caps label ------------------------------------------------------------

export function caps(ctx, prep, text, x, y, color = COLORS.ink3, { px = 13, weight = 600, align = 'left', em = 0.12 } = {}) {
  drawTracked(ctx, String(text).toUpperCase(), x, y, { px, family: sans(prep), weight, color, align, em })
}

// The tracking (em) at which caps fit `room`: 0.12 when they do, tighter
// down to none for a long label in a narrow place
export function capsEm(mctx, text, room, family, { px = 13, weight = 600 } = {}) {
  const s = String(text ?? '').toUpperCase()
  for (const em of [0.12, 0.09, 0.06, 0.03]) if (trackedWidth(mctx, s, px, family, weight, em) <= room) return em
  return 0
}

// ---- The scorecard ------------------------------------------------------------------
//
// Drawn as a real card: each nine is a small table with the hole numbers on
// a green header band, the pars on a pale band, then the scores, the
// OUT / IN column shaded. Golf notation (notation.js): a birdie circled
// and an eagle double-circled in green, a bogey squared and a double bogey
// or worse double-squared in orange, each filled with a soft tint of its
// colour (founder, 2026-12-04: "show birdies and bogeys ... a color or the
// square vs circle"; both, so the shape still says it without colour).

export const CARD_TOP = 362
// Nine hole columns and a wider OUT / IN column, together COL_W (312 u).
// With ten equal columns (31.2 u) the bold "OUT" ran into the card's right
// edge at its rounded corner (0.7 u of air in Inter, about the same in SF
// Pro); centred in 38.4 u it keeps about 5 u
export const CARD_COL = 30.4
export const TOTAL_COL = COL_W - 9 * CARD_COL
export const BLOCK_GAP = 66
// The centre of hole column c (0-8), or of the OUT / IN column (c = 9)
export const colX = (c) => (c < 9 ? X0 + CARD_COL * (c + 0.5) : X0 + 9 * CARD_COL + TOTAL_COL / 2)

export const SCORECARD = Object.freeze({
  head: COLORS.panel,
  headText: COLORS.white,
  parBand: COLORS.mist,
  par: COLORS.ink2,
  body: COLORS.white,
  edge: COLORS.hair,
  totalBand: COLORS.mist,
  score: COLORS.ink,
  total: COLORS.greenText,
  // The marks' lines: under par green-700 (5.0:1 on white), over par
  // orange-700 (5.2:1), as the app colours scores under and over par
  circle: COLORS.greenText,
  square: COLORS.rust,
  // The tint inside each mark's inner shape, by kind: one green deeper for
  // an eagle, one orange whatever the score over par (the double line
  // already says "double bogey or worse"). The score on it is ink, 12.6:1
  // or more
  fill: Object.freeze({ circle: COLORS.leaf, 'double-circle': COLORS.sprout, square: COLORS.peach, 'double-square': COLORS.peach }),
})
// The scores' baseline under a block's top, and a mark's centre: the
// middle of the score's digits (the row sits 1 u higher than it did before
// the double marks: a double's outer line ran onto the card's bottom edge;
// beats.test.js keeps 2 u of white under the outer square)
export const SCORE_DY = 53
export const MARK_DY = SCORE_DY - 6.2
// A two-digit score inside a mark (10 or more: always a double square)
// prints smaller (MIN_TEXT_U), so it clears the inner square by 1 u
const scorePx = (h) => (h.note && h.score.length > 1 ? 13 : 17)

// The card's outer box (for a beat that wants its edge, e.g. on a panel)
export const cardBox = (blocks, top = CARD_TOP) => ({ x: X0 - 4, y: top - 4, w: COL_W + 8, h: (blocks.length - 1) * BLOCK_GAP + 64 + 4 })

// blocks: from plan.cardBlocks. timing: { gridAt, printAt(order), noteDur }
export function drawCard(ctx, prep, base, t, blocks, colors = SCORECARD, { top = CARD_TOP, gridAt = 1.3, gridDur = 0.3, printAt, printDur = 0.12 }) {
  const f = sans(prep)
  blocks.forEach((block, bi) => {
    const y0 = top + bi * BLOCK_GAP
    // The table: body, header band, par band, the total column, hairlines
    faded(ctx, base, seg(t, gridAt, gridAt + gridDur), () => {
      fillRound(ctx, X0, y0 - 2, COL_W, 64, 9, colors.body)
      ctx.save()
      try {
        roundRectPath(ctx, X0, y0 - 2, COL_W, 64, 9)
        ctx.clip()
        ctx.fillStyle = colors.head
        ctx.fillRect(X0, y0 - 2, COL_W, 20)
        ctx.fillStyle = colors.parBand
        ctx.fillRect(X0, y0 + 18, COL_W, 17)
        ctx.fillStyle = colors.totalBand
        ctx.fillRect(X0 + 9 * CARD_COL, y0 + 35, TOTAL_COL, 27)
      } finally {
        ctx.restore()
      }
      strokeRound(ctx, X0, y0 - 2, COL_W, 64, 9, colors.edge, 1)
      block.holes.forEach((h, c) => {
        paint(ctx, h.number, colX(c), y0 + 13, { px: 13, family: f, weight: 600, color: colors.headText, align: 'center' })
        if (h.par !== null) paint(ctx, h.par, colX(c), y0 + 30, { px: 13, family: f, color: colors.par, align: 'center' })
      })
      paint(ctx, block.label, colX(9), y0 + 13, { px: 13, family: f, weight: 700, color: colors.headText, align: 'center' })
      if (block.parTotal !== null) paint(ctx, block.parTotal, colX(9), y0 + 30, { px: 13, family: f, weight: 600, color: colors.par, align: 'center' })
    })
    // Scores print in playing order; each mark comes in after its score:
    // its tint under the number, its line over it
    block.holes.forEach((h, c) => {
      if (h.score === null) return
      const at = printAt(h.order)
      const nt = t - (at + printDur)
      const x = colX(c)
      const cy = y0 + MARK_DY
      if (h.note && nt > 0 && colors.fill) fillNote(ctx, h.note, x, cy, nt, colors.fill[h.note])
      faded(ctx, base, seg(t, at, at + printDur), () => {
        const px = scorePx(h)
        // (a smaller score keeps its digits' middle on the mark's centre)
        paint(ctx, h.score, x, y0 + SCORE_DY - (17 - px) * 0.36, { px, family: f, weight: 700, color: colors.score, align: 'center' })
      })
      if (h.note && nt > 0) {
        ctx.strokeStyle = h.note.includes('circle') ? colors.circle : colors.square
        drawNote(ctx, h.note, x, cy, nt)
      }
    })
    const totalAt = printAt(block.totalAfter) + printDur
    faded(ctx, base, seg(t, totalAt, totalAt + printDur), () => {
      paint(ctx, block.total, colX(9), y0 + SCORE_DY, { px: 17, family: f, weight: 800, color: colors.total, align: 'center' })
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

// A flag: pole of height h from (x, yBottom) and a pennant, with the cup
export function flag(ctx, x, yBottom, { h = 12, pw = 6, ph = 4, pole = COLORS.ink, pennant = COLORS.flag, k = 1, lw = 1.5 } = {}) {
  const s = clamp01(k)
  if (s <= 0) return
  const hh = h * out(s)
  ctx.fillStyle = pole
  ctx.fillRect(x - lw / 2, yBottom - hh, lw, hh)
  ctx.fillStyle = pennant
  ctx.beginPath()
  ctx.moveTo(x + lw / 2, yBottom - hh)
  ctx.lineTo(x + lw / 2 + pw * s, yBottom - hh + ph / 2)
  ctx.lineTo(x + lw / 2, yBottom - hh + ph)
  ctx.closePath()
  ctx.fill()
}
