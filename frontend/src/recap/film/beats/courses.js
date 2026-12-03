// B5 Courses (`tiles` 6.0 s; `one` 5.0 s; lite 3.0 s). Clubs are counted,
// not courses (a 27-hole club is one place). Each club is one row of a
// labelled bar chart: its name, its number of rounds ("14 rounds") and a
// green bar as long as that, against the club played most, so it reads at
// a glance (the old per-hole "skylines" didn't; founder feedback round 1).
// With one club, its holes are drawn big: one bar per hole, as tall as the
// hole is long (or by par without yardages), numbered under it.
// Never "home", "most played" or "go-to".

import { COLORS } from '../theme'
import { clamp, out, seg } from '../ease'
import { fitText, measure, paint } from '../text'
import { oneTiming, tilesTiming } from '../../plan'
import { coursesTitle } from '../../copy'
import { COL_W, X0, X1, big, dot, drawWatermark, faded, fillRound, flag, sans } from '../kit'

export function barHeight(kind, v, box) {
  if (kind === 'yards') return box * clamp(0.2 + (0.8 * (v - 100)) / 500, 0.2, 1)
  const byPar = { 3: 0.4, 4: 0.65, 5: 0.9, 6: 1 }
  return box * (byPar[v] || 0.65)
}

// The rows of the chart, between the title block and the caption band
export const ROWS_TOP = 184
export const ROWS_BOTTOM = 526
export function rowsLayout(count) {
  const n = Math.max(1, count)
  const step = clamp((ROWS_BOTTOM - ROWS_TOP) / n, 26, 72)
  const namePx = step >= 44 ? 17 : step >= 32 ? 15 : 13
  const barH = step >= 56 ? 14 : step >= 44 ? 10 : step >= 32 ? 8 : 6
  return { step, namePx, countPx: namePx >= 15 ? 15 : 13, barH, barDy: step >= 32 ? 9 : 5, top: ROWS_TOP }
}

// A tile's rounds: the number in its count ("14 rounds"); 0 when unknown
export function tileRounds(tile) {
  if (Number.isFinite(tile.rounds)) return tile.rounds
  const m = /\d[\d,]*/.exec(String(tile.count || ''))
  return m ? Number(m[0].replace(/,/g, '')) : 0
}

function prepareTiles(d, env) {
  const tiles = d.tiles
  const layout = rowsLayout(tiles.length)
  const f = env.fonts.sans
  const most = Math.max(1, ...tiles.filter((t) => !t.more).map(tileRounds))
  const rows = tiles.map((tile) => {
    if (tile.more) return { more: tile.more }
    const countW = measure(env.measure, tile.count, layout.countPx, f, 600)
    // A name gets the row's width less its count; without a name the count
    // is the row's label
    const name = tile.name ? fitText(env.measure, tile.name, COL_W - countW - 16, { px: layout.namePx, minPx: 13, family: f, weight: 700 }) : null
    const r = tileRounds(tile)
    return { name, count: tile.count, frac: r > 0 ? r / most : 0 }
  })
  return { layout, rows, timing: tilesTiming(tiles) }
}

function drawTiles(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  const { layout, rows, timing } = p
  // The title comes in, whole, with the first row (a count running behind
  // the rows read "1 course" over two bars; verify round 2)
  faded(ctx, base, seg(t, 0.8, 1.1), () => {
    big(ctx, prep, coursesTitle(d.n), X0, 130, { px: 44, color: COLORS.ink })
  })
  if (d.statesLine) {
    faded(ctx, base, seg(t, timing.captionAt, timing.captionAt + 0.4), () => {
      paint(ctx, d.statesLine, X0, 158, { px: 15, family: f, color: COLORS.ink2 })
    })
  }
  rows.forEach((row, k) => {
    const top = layout.top + k * layout.step
    const nameY = top + layout.namePx
    const start = 0.5 + 0.15 * k
    if (t < start) return
    if (row.more) {
      faded(ctx, base, seg(t, start, start + 0.3), () => {
        paint(ctx, row.more, X0, nameY, { px: layout.countPx, family: f, weight: 600, color: COLORS.ink2 })
      })
      return
    }
    // The bar grows from the left on its pale track
    const barY = nameY + layout.barDy - layout.barH / 2 + 2
    const g = out(seg(t, start, start + 0.5))
    fillRound(ctx, X0, barY, COL_W, layout.barH, layout.barH / 2, COLORS.track)
    if (row.frac > 0) fillRound(ctx, X0, barY, Math.max(layout.barH, COL_W * row.frac * g), layout.barH, layout.barH / 2, COLORS.green)
    faded(ctx, base, seg(t, start + 0.1, start + 0.35), () => {
      if (row.name) {
        paint(ctx, row.name.text, X0, nameY, { px: row.name.px, family: f, weight: 700, color: COLORS.ink })
        paint(ctx, row.count, X1, nameY, { px: layout.countPx, family: f, weight: 600, color: COLORS.ink2, align: 'right' })
      } else {
        paint(ctx, row.count, X0, nameY, { px: layout.countPx, family: f, weight: 600, color: COLORS.ink })
      }
    })
  })
}

const GREEN = Object.freeze({ x: 180, y: 380, rx: 64, ry: 20 })

function prepareOne(d, env) {
  const title = fitText(env.measure, d.title, COL_W, { px: 44, minPx: 28, family: env.fonts.display, weight: 800 })
  const h = d.skyline ? d.skyline.values.length : 0
  return { title, timing: oneTiming(h || null), numW: h ? measure(env.measure, '18', 13, env.fonts.sans) : 0 }
}

function drawOne(ctx, t, d, p, prep, base) {
  const f = sans(prep)
  faded(ctx, base, seg(t, 0.35, 0.75), () => {
    big(ctx, prep, p.title.text, X0, 130, { px: p.title.px, color: COLORS.ink })
  })
  if (d.stateLine) {
    faded(ctx, base, seg(t, 0.6, 1.0), () => paint(ctx, d.stateLine, X0, 158, { px: 15, family: f, color: COLORS.ink2 }))
  }
  const sky = d.skyline
  if (sky) {
    // Its holes, 1 to 18: one rounded bar each, as tall as the hole is long
    const h = sky.values.length
    const gap = 4
    const bw = (COL_W - (h - 1) * gap) / h
    fillRound(ctx, X0, 386, COL_W, 2, 1, COLORS.hair)
    sky.values.forEach((v, i) => {
      const start = 0.7 + 0.08 * i
      const g = out(seg(t, start, start + 0.3))
      if (g <= 0) return
      const bh = barHeight(sky.kind, v, 160) * g
      fillRound(ctx, X0 + i * (bw + gap), 386 - bh, bw, bh, Math.min(bw / 2, 4), COLORS.green)
      faded(ctx, base, g, () => {
        paint(ctx, d.numbers[i], X0 + i * (bw + gap) + bw / 2, 408, { px: 13, family: f, weight: 600, color: COLORS.ink2, align: 'center' })
      })
    })
  } else {
    // No card to draw from: the flag on its green, in the middle of the frame
    faded(ctx, base, out(seg(t, 0.7, 1.1)), () => {
      ctx.beginPath()
      ctx.ellipse(GREEN.x, GREEN.y, GREEN.rx, GREEN.ry, 0, 0, Math.PI * 2)
      ctx.fillStyle = COLORS.soft
      ctx.fill()
      dot(ctx, GREEN.x, GREEN.y, 3, COLORS.ink)
    })
    flag(ctx, GREEN.x, GREEN.y, { h: 64, pw: 24, ph: 15, lw: 2, k: seg(t, 0.9, 1.4) })
  }
  const { lineAt, countAt } = p.timing
  if (d.line) faded(ctx, base, seg(t, lineAt, lineAt + 0.4), () => paint(ctx, d.line, X0, 452, { px: 17, family: f, weight: 700, color: COLORS.ink }))
  if (d.count) faded(ctx, base, seg(t, countAt, countAt + 0.4), () => paint(ctx, d.count, X0, 478, { px: 15, family: f, color: COLORS.ink2 }))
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
      faded(ctx, base, seg(t, 0.35, 0.75), () => big(ctx, prep, d.title, X0, 130, { px: 44, color: COLORS.ink }))
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default courses
