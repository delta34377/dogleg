// B5 Courses (`tiles` 6.0 s; `one` 5.0 s; lite 3.0 s). Clubs are counted,
// not courses (a 27-hole club is one place). Each club is drawn as a little
// skyline of its real card: one bar per hole, as tall as the hole is long
// (or by par without yardages). With one club, its skyline is drawn big.
// Never "home", "most played" or "go-to".

import { COLORS } from '../theme'
import { clamp, out, seg } from '../ease'
import { fitText, measure, paint } from '../text'
import { oneTiming, tilesTiming } from '../../plan'
import { coursesTitle } from '../../copy'
import { COL_W, X0, display, drawWatermark, faded, flag, sans } from '../kit'

export function barHeight(kind, v, box) {
  if (kind === 'yards') return box * clamp(0.2 + (0.8 * (v - 100)) / 500, 0.2, 1)
  const byPar = { 3: 0.4, 4: 0.65, 5: 0.9, 6: 1 }
  return box * (byPar[v] || 0.65)
}

export function tilesLayout(count) {
  if (count <= 4) {
    // (four or fewer: taller skylines and rows, so the tiles fill the frame
    // down to about y 450 instead of leaving its lower third empty; verify
    // round 3)
    return { cols: 2, w: 150, gap: 12, top: 196, step: 148, boxH: 64, namePx: 15, nameDy: 84, countDy: 103 }
  }
  return { cols: 3, w: 96, gap: 12, top: 184, step: 78, boxH: 30, namePx: 13, nameDy: 46, countDy: 63 }
}

function drawSkyline(ctx, sky, x, yBottom, w, boxH, gap, t, start, color = COLORS.cream85) {
  const h = sky.values.length
  const bw = (w - (h - 1) * gap) / h
  ctx.fillStyle = color
  sky.values.forEach((v, i) => {
    const g = out(seg(t, start + 0.012 * i, start + 0.012 * i + 0.3))
    if (g <= 0) return
    const bh = barHeight(sky.kind, v, boxH) * g
    ctx.fillRect(x + i * (bw + gap), yBottom - bh, bw, bh)
  })
}

function prepareTiles(d, env) {
  const layout = tilesLayout(d.tiles.length)
  const f = env.fonts.sans
  const names = d.tiles.map((tile) => (tile.name ? fitText(env.measure, tile.name, layout.w, { px: layout.namePx, minPx: layout.namePx, family: f }).text : null))
  return { layout, names, timing: tilesTiming(d.tiles) }
}

function drawTiles(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const { layout, names, timing } = p
  // The title comes in, whole, with the first tile (a count running behind
  // the tiles read "1 course" over two skylines; verify round 2)
  faded(ctx, base, seg(t, 0.8, 1.1), () => {
    paint(ctx, coursesTitle(d.n), X0, 130, { px: 44, family: display(prep), color: COLORS.cream })
  })
  if (d.statesLine) {
    faded(ctx, base, seg(t, timing.captionAt, timing.captionAt + 0.4), () => {
      paint(ctx, d.statesLine, X0, 158, { px: 15, family: f, color: COLORS.cream64 })
    })
  }
  d.tiles.forEach((tile, k) => {
    const col = k % layout.cols
    const row = Math.floor(k / layout.cols)
    const x = X0 + col * (layout.w + layout.gap)
    const top = layout.top + row * layout.step
    const start = 0.5 + 0.15 * k
    if (t < start) return
    if (tile.more) {
      faded(ctx, base, seg(t, start, start + 0.3), () => {
        paint(ctx, tile.more, x + layout.w / 2, top + layout.boxH / 2 + 5, { px: 15, family: f, color: COLORS.cream, align: 'center' })
      })
      return
    }
    if (tile.skyline) {
      drawSkyline(ctx, tile.skyline, x, top + layout.boxH, layout.w, layout.boxH, 1.2, t, start)
    } else {
      flag(ctx, x + 2, top + layout.boxH, { h: layout.boxH * 0.6, pw: 8, ph: 5, pole: COLORS.cream85, pennant: COLORS.cream85, k: seg(t, start, start + 0.3) })
    }
    const h = tile.skyline ? tile.skyline.values.length : 1
    const labelsAt = start + 0.3 + 0.012 * (h - 1)
    faded(ctx, base, seg(t, labelsAt, labelsAt + 0.2), () => {
      if (names[k]) paint(ctx, names[k], x, top + layout.nameDy, { px: layout.namePx, family: f, color: COLORS.cream })
      paint(ctx, tile.count, x, top + (names[k] ? layout.countDy : layout.nameDy), { px: 13, family: f, color: COLORS.cream64 })
    })
  })
}

const GREEN = Object.freeze({ x: 180, y: 380, rx: 60, ry: 18 })

function prepareOne(d, env) {
  const title = fitText(env.measure, d.title, COL_W, { px: 44, minPx: 28, family: env.fonts.display })
  const h = d.skyline ? d.skyline.values.length : 0
  return { title, timing: oneTiming(h || null), numW: h ? measure(env.measure, '18', 13, env.fonts.sans) : 0 }
}

function drawOne(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  faded(ctx, base, seg(t, 0.35, 0.75), () => {
    paint(ctx, p.title.text, X0, 130, { px: p.title.px, family: display(prep), color: COLORS.cream })
  })
  if (d.stateLine) {
    faded(ctx, base, seg(t, 0.6, 1.0), () => paint(ctx, d.stateLine, X0, 158, { px: 15, family: f, color: COLORS.cream64 }))
  }
  const sky = d.skyline
  if (sky) {
    const h = sky.values.length
    const gap = 4
    const bw = (COL_W - (h - 1) * gap) / h
    sky.values.forEach((v, i) => {
      const start = 0.7 + 0.08 * i
      const g = out(seg(t, start, start + 0.3))
      if (g <= 0) return
      const bh = barHeight(sky.kind, v, 160) * g
      ctx.fillStyle = COLORS.cream85
      ctx.fillRect(X0 + i * (bw + gap), 386 - bh, bw, bh)
      faded(ctx, base, g, () => {
        paint(ctx, d.numbers[i], X0 + i * (bw + gap) + bw / 2, 408, { px: 13, family: f, color: COLORS.cream64, align: 'center' })
      })
    })
  } else {
    // No card to draw a skyline from: the flag on its green, in the middle
    // of the frame (a lone flag over a hairline read as a placeholder)
    faded(ctx, base, out(seg(t, 0.7, 1.1)), () => {
      ctx.beginPath()
      ctx.ellipse(GREEN.x, GREEN.y, GREEN.rx, GREEN.ry, 0, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.cream12
      ctx.fill()
      ctx.strokeStyle = COLORS.cream50
      ctx.lineWidth = 1
      ctx.stroke()
    })
    flag(ctx, GREEN.x, GREEN.y, { h: 64, pw: 24, ph: 15, pole: COLORS.cream85, pennant: COLORS.cream85, k: seg(t, 0.9, 1.4) })
  }
  const { lineAt, countAt } = p.timing
  if (d.line) faded(ctx, base, seg(t, lineAt, lineAt + 0.4), () => paint(ctx, d.line, X0, 452, { px: 17, family: f, color: COLORS.cream }))
  if (d.count) faded(ctx, base, seg(t, countAt, countAt + 0.4), () => paint(ctx, d.count, X0, 478, { px: 15, family: f, color: COLORS.cream64 }))
}

const courses = {
  id: 'courses',
  prepare(beat, env) {
    if (beat.variant === 'tiles') return prepareTiles(beat.data, env)
    if (beat.variant === 'one') return prepareOne(beat.data, env)
    return {}
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.courses
    const base = ctx.globalAlpha
    if (beat.variant === 'tiles') drawTiles(ctx, t, d, p, prep, base)
    else if (beat.variant === 'one') drawOne(ctx, t, d, p, prep, base)
    else {
      faded(ctx, base, seg(t, 0.35, 0.75), () => paint(ctx, d.title, X0, 130, { px: 44, family: display(prep), color: COLORS.cream }))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default courses
