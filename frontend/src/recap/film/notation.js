// Golf scorecard notation, drawn as it is written: circles stroke from the
// top clockwise, squares along their perimeter. `progress` 0..1.
//   birdie: circle · eagle or better: double circle
//   bogey: square · double bogey or worse: double square
// The shape carries the meaning (it reads without colour); a soft tint
// inside the inner shape backs it up (fillNote: green under par, orange
// over it, as the app colours scores).

import { clamp01, inout } from './ease'
import { roundRectPath } from './text'

const TAU = Math.PI * 2

// Sizes (logical units). A hole column is 30.4 u wide; a score's digit is
// about 10 x 12.4 u, and there are 32 u from the par's baseline to the
// card's bottom edge:
// - the inner circle and square clear a digit by 1.4 u or more (corner to
//   ring) and 2.7 u or more (side to side, top to bottom);
// - a double's two lines (`lw2` each) keep 1 u of white between them;
// - an outer ring on hole 1 or 10 keeps 2 u inside the card's left edge,
//   an outer square 2 u over its bottom edge, and its corner (rounded,
//   `q2`) 1.5 u inside the card's rounded corner there;
// - two outer shapes side by side keep 4 u or more of white between them.
// The squares' corners are a little rounded (`q1`, `q2`), like the card's.
export const MARK = Object.freeze({ r1: 10.25, r2: 12.5, s1: 19.5, s2: 24, q1: 1.5, q2: 2, lw: 1.75, lw2: 1.25 })

export function circle(ctx, cx, cy, r, progress) {
  const p = clamp01(progress)
  if (p <= 0 || r <= 0) return
  ctx.beginPath()
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * p)
  ctx.stroke()
}

// A square of side `side` with corners rounded by `round`, stroked along its
// perimeter from the top left, clockwise
export function square(ctx, cx, cy, side, progress, round = 0) {
  const p = clamp01(progress)
  if (p <= 0 || side <= 0) return
  const h = side / 2
  const rc = Math.max(0, Math.min(round, h))
  const edge = side - 2 * rc
  const bend = (Math.PI / 2) * rc
  // each side, then the corner after it: [x, y, dx, dy] from where the side
  // starts, and the corner's centre and start angle
  const sides = [
    [cx - h + rc, cy - h, 1, 0, cx + h - rc, cy - h + rc, -Math.PI / 2],
    [cx + h, cy - h + rc, 0, 1, cx + h - rc, cy + h - rc, 0],
    [cx + h - rc, cy + h, -1, 0, cx - h + rc, cy + h - rc, Math.PI / 2],
    [cx - h, cy + h - rc, 0, -1, cx - h + rc, cy - h + rc, Math.PI],
  ]
  let left = p * 4 * (edge + bend)
  ctx.beginPath()
  ctx.moveTo(sides[0][0], sides[0][1])
  for (const [x, y, dx, dy, ax, ay, a0] of sides) {
    if (left <= 0) break
    const s = Math.min(edge, left)
    ctx.lineTo(x + dx * s, y + dy * s)
    left -= s
    if (left <= 0 || rc <= 0) continue
    const a = Math.min(bend, left)
    ctx.arc(ax, ay, rc, a0, a0 + a / rc)
    left -= a
  }
  if (p >= 1) ctx.closePath()
  ctx.stroke()
}

const isDouble = (kind) => kind === 'double-circle' || kind === 'double-square'
const isCircle = (kind) => kind === 'circle' || kind === 'double-circle'

// The second ring or square starts `lag` (0.10 s) after the first; times in
// seconds from the note's start, each shape takes `dur` (0.25 s). The
// stroke colour is the caller's; the width is MARK.lw, a double's two lines
// a little thinner (MARK.lw2) so the white between them stays open
export function drawNote(ctx, kind, cx, cy, t, { dur = 0.25, lag = 0.1, scale = 1 } = {}) {
  if (!kind || t <= 0) return
  const p1 = t / dur
  const p2 = (t - lag) / dur
  ctx.lineWidth = (isDouble(kind) ? MARK.lw2 : MARK.lw) * scale
  if (kind === 'circle') circle(ctx, cx, cy, MARK.r1 * scale, p1)
  else if (kind === 'double-circle') {
    circle(ctx, cx, cy, MARK.r1 * scale, p1)
    circle(ctx, cx, cy, MARK.r2 * scale, p2)
  } else if (kind === 'square') square(ctx, cx, cy, MARK.s1 * scale, p1, MARK.q1 * scale)
  else if (kind === 'double-square') {
    square(ctx, cx, cy, MARK.s1 * scale, p1, MARK.q1 * scale)
    square(ctx, cx, cy, MARK.s2 * scale, p2, MARK.q2 * scale)
  }
}

// The tint inside the mark's inner shape (a double's gap stays white, so
// its two lines still read as two), drawn under the number. It fades up
// while the first line draws, starting a little after it (`lead`), so the
// line always leads and the two finish together
export const FILL = Object.freeze({ lead: 0.08, dur: 0.17 })

export function fillNote(ctx, kind, cx, cy, t, color, { scale = 1 } = {}) {
  if (!kind || !color) return
  const k = inout(clamp01((t - FILL.lead) / FILL.dur))
  if (k <= 0) return
  const a = ctx.globalAlpha
  ctx.globalAlpha = a * k
  ctx.fillStyle = color
  if (isCircle(kind)) {
    ctx.beginPath()
    ctx.arc(cx, cy, MARK.r1 * scale, 0, TAU)
  } else {
    const s = MARK.s1 * scale
    roundRectPath(ctx, cx - s / 2, cy - s / 2, s, s, MARK.q1 * scale)
  }
  ctx.fill()
  ctx.globalAlpha = a
}

export const noteSettles = (kind, { dur = 0.25, lag = 0.1 } = {}) => (kind && kind.startsWith('double') ? dur + lag : kind ? dur : 0)
