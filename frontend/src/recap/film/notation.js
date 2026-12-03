// Golf scorecard notation, drawn as it is written: circles stroke from the
// top clockwise, squares along their perimeter. `progress` 0..1.
//   birdie: circle (r 11) · eagle or better: double circle (r 11, 14)
//   bogey: square (22) · double bogey or worse: double square (22, 27)

import { clamp01 } from './ease'

const TAU = Math.PI * 2

export function circle(ctx, cx, cy, r, progress) {
  const p = clamp01(progress)
  if (p <= 0 || r <= 0) return
  ctx.beginPath()
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * p)
  ctx.stroke()
}

export function square(ctx, cx, cy, side, progress) {
  const p = clamp01(progress)
  if (p <= 0 || side <= 0) return
  const h = side / 2
  const pts = [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h], [cx - h, cy - h]]
  let left = p * 4 * side
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length && left > 0; i++) {
    const k = Math.min(1, left / side)
    ctx.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k)
    left -= side
  }
  if (p >= 1) ctx.closePath()
  ctx.stroke()
}

// The second ring or square starts `lag` (0.10 s) after the first; times in
// seconds from the note's start, each shape takes `dur` (0.25 s)
export function drawNote(ctx, kind, cx, cy, t, { dur = 0.25, lag = 0.1, scale = 1 } = {}) {
  if (!kind || t <= 0) return
  const p1 = t / dur
  const p2 = (t - lag) / dur
  if (kind === 'circle') circle(ctx, cx, cy, 11 * scale, p1)
  else if (kind === 'double-circle') {
    circle(ctx, cx, cy, 11 * scale, p1)
    circle(ctx, cx, cy, 14 * scale, p2)
  } else if (kind === 'square') square(ctx, cx, cy, 22 * scale, p1)
  else if (kind === 'double-square') {
    square(ctx, cx, cy, 22 * scale, p1)
    square(ctx, cx, cy, 27 * scale, p2)
  }
}

export const noteSettles = (kind, { dur = 0.25, lag = 0.1 } = {}) => (kind && kind.startsWith('double') ? dur + lag : kind ? dur : 0)
