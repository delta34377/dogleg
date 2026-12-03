// B7 End card, the poster (5.0 s). The year, the golfer's handle, up to six
// numbers, the whole season printed in one band (every round, every
// stroke), and the personal invite link in a paper box. It never fades out:
// the poster PNG is its last frame.

import { COLORS } from '../theme'
import { inoutTimeAt, out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath } from '../text'
import { formatCount } from '../../format'
import { UNDER_PAR_CELLS } from '../../copy'
import { liteSeasonPrint, seasonPrint } from '../rows'
import { CELL_LABEL_DY } from '../../plan'
import { X0, caps, display, dot, drawBadge, drawStripes, faded, sans } from '../kit'
import { drawMark } from './shots'

const COL_X = [24, 186]
export const YEAR_Y = 222
export const HANDLE_Y = 254
export const SO_FAR_Y = 275
const PRINT = [0.6, 2.2]
const parseCount = (s) => Number(String(s).replace(/,/g, ''))
const COUNTED = new Set(['HOLES', ...UNDER_PAR_CELLS, 'PARS', 'COURSES', 'SHOTS', 'ROUNDS'])
// Small numbers fade in: a count from 0 to 2 only flashes "0 BIRDIE"
const COUNT_FROM = 10

const endCard = {
  id: 'end',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    const name = d.handle ? fitText(env.measure, d.handle, 312, { px: 22, minPx: 15, family: f, weight: 600 }) : null
    const cells = d.cells.map((c) => ({
      ...c,
      x: COL_X[c.col],
      count: COUNTED.has(c.label) && parseCount(c.value) >= COUNT_FROM ? parseCount(c.value) : null,
      valueW: measure(env.measure, c.value, c.px || 34, env.fonts.display),
    }))
    const box = { top: d.print.top, bottom: d.print.bottom }
    let print
    if (d.print.lite) {
      // Lite: one block per round; a lone block says nothing, so it's left out
      const geo = liteSeasonPrint(d.print.months || [], box)
      const count = Math.max(1, geo.count)
      print = geo.count >= 2
        ? { lite: true, geo, at: geo.blocks.map((b) => inoutTimeAt((b.k + 0.5) / count, PRINT[0], PRINT[1])) }
        : null
    } else {
      const geo = seasonPrint(d.print.rounds, box)
      const total = Math.max(1, geo.totalStrokes)
      print = {
        lite: false,
        geo,
        at: geo.marks.map((m) => inoutTimeAt(m.s0 / total, PRINT[0], PRINT[1])),
        dotAt: geo.dots.map((m) => inoutTimeAt(m.s0 / total, PRINT[0], PRINT[1])),
      }
    }
    const cta2 = fitText(env.measure, d.cta.line2, 288, { px: 17, minPx: 13, family: f, weight: 700 })
    return { name, cells, print, cta2 }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.end
    const base = ctx.globalAlpha
    const f = sans(prep)
    drawStripes(ctx, t)
    drawBadge(ctx, prep, d.brand)
    // (the header sits 14 u higher than it first did, so the stat rows can be
    // 52 u apart with the same 14 u of air above the first number)
    paint(ctx, d.year, X0, YEAR_Y, { px: 96, family: display(prep), color: COLORS.cream })
    if (p.name) paint(ctx, p.name.text, X0, HANDLE_Y, { px: p.name.px, family: f, weight: 600, color: COLORS.cream })
    if (d.soFar) paint(ctx, d.soFar, X0, SO_FAR_Y, { px: 13, family: f, color: COLORS.cream64 })

    // Stat cells: numbers of 10 or more count up together; scores, indexes
    // and small numbers fade in. (No rules between the rows.)
    p.cells.forEach((c, i) => {
      const a = 0.4 + 0.08 * i
      const k = out(seg(t, a, a + 1.0))
      const px = c.px || 34
      if (c.count !== null && Number.isFinite(c.count)) {
        const v = k >= 1 ? c.value : formatCount(Math.round(c.count * k))
        faded(ctx, base, seg(t, a, a + 0.2), () => paint(ctx, v, c.x, c.baseline, { px, family: display(prep), color: COLORS.cream }))
      } else {
        faded(ctx, base, k, () => {
          paint(ctx, c.value, c.x, c.baseline, { px, family: display(prep), color: COLORS.cream })
          if (c.extra) paint(ctx, c.extra, c.x + c.valueW + 6, c.baseline, { px: 15, family: f, color: COLORS.accent })
        })
      }
      faded(ctx, base, seg(t, a, a + 0.3), () => caps(ctx, prep, c.label, c.x, c.baseline + (c.labelDy || CELL_LABEL_DY)))
    })

    // The season print, left to right
    const pr = p.print
    if (!pr) {
      // no season print
    } else if (pr.lite) {
      pr.geo.blocks.forEach((b, i) => {
        const g = out(seg(t, pr.at[i], pr.at[i] + 0.12))
        if (g <= 0) return
        ctx.fillStyle = COLORS.cream85
        ctx.fillRect(b.x, b.yc - b.h * g, b.w, b.h * 2 * g)
      })
    } else {
      pr.geo.marks.forEach((m, i) => {
        drawMark(ctx, m, out(seg(t, pr.at[i], pr.at[i] + 0.12)), m.hero ? COLORS.cream : COLORS.cream64)
      })
      pr.geo.dots.forEach((m, i) => {
        const g = out(seg(t, pr.dotAt[i] + 0.1, pr.dotAt[i] + 0.25))
        if (g > 0) dot(ctx, m.x, m.y, Math.min(2.5, Math.max(1.2, pr.geo.A / 10)) * g, COLORS.accent)
      })
    }

    // The link, on paper
    faded(ctx, base, seg(t, 1.6, 2.0), () => {
      ctx.fillStyle = COLORS.paper
      roundRectPath(ctx, X0, 482, 312, 46, 12)
      ctx.fill()
      paint(ctx, d.cta.line1, 36, 499, { px: 13, family: f, color: COLORS.ink70 })
      paint(ctx, p.cta2.text, 36, 520, { px: p.cta2.px, family: f, weight: 700, color: COLORS.ink })
    })
  },
}

export default endCard
