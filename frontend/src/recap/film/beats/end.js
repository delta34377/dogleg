// B7 End card, the poster (5.0 s). The year, the golfer's handle, up to six
// numbers, and the personal invite link in a paper box. It never fades out:
// the poster PNG is its last frame. (The season print band, every round and
// every stroke in one strip, read as TV static and is gone; founder
// feedback round 1. plan.js placeCells sets the cells in its room.)

import { COLORS } from '../theme'
import { inout, out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath } from '../text'
import { formatCount } from '../../format'
import { CELL_LABEL_DY } from '../../plan'
import { X0, caps, countUp, display, drawBadge, drawStripes, faded, sans, unitFor } from '../kit'

const COL_X = [24, 186]
export const YEAR_Y = 222
export const HANDLE_Y = 254
export const SO_FAR_Y = 275
// The link box (the poster's call to action)
export const LINK_BOX = Object.freeze({ top: 482, height: 46 })

const endCard = {
  id: 'end',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    const name = d.handle ? fitText(env.measure, d.handle, 312, { px: 22, minPx: 15, family: f, weight: 600 }) : null
    const cells = d.cells.map((c) => ({
      ...c,
      x: COL_X[c.col],
      valueW: measure(env.measure, c.value, c.px || 34, env.fonts.display),
    }))
    const cta2 = fitText(env.measure, d.cta.line2, 288, { px: 17, minPx: 13, family: f, weight: 700 })
    return { name, cells, cta2 }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.end
    const base = ctx.globalAlpha
    const f = sans(prep)
    drawStripes(ctx, t)
    drawBadge(ctx, prep, d.brand)
    paint(ctx, d.year, X0, YEAR_Y, { px: 96, family: display(prep), color: COLORS.cream })
    if (p.name) paint(ctx, p.name.text, X0, HANDLE_Y, { px: p.name.px, family: f, weight: 600, color: COLORS.cream })
    if (d.soFar) paint(ctx, d.soFar, X0, SO_FAR_Y, { px: 13, family: f, color: COLORS.cream64 })

    // Stat cells: counts run 1, 2, 3 ... to the total together (eased, so
    // thousands start low too), the label singular at 1 ("1 HOLE"); scores,
    // indexes and BIRDIES & EAGLES fade in whole. (No rules between the rows.)
    p.cells.forEach((c, i) => {
      const a = 0.4 + 0.08 * i
      const px = c.px || 34
      const labelY = c.baseline + (c.labelDy || CELL_LABEL_DY)
      if (Number.isInteger(c.count)) {
        const shown = t >= a + 1.0 ? c.count : countUp(c.count, inout(seg(t, a, a + 1.0)))
        // Nothing until the first one counts: "0 HOLES" would read as a fact
        if (shown < 1) return
        faded(ctx, base, seg(t, a, a + 0.2), () => {
          paint(ctx, shown === c.count ? c.value : formatCount(shown), c.x, c.baseline, { px, family: display(prep), color: COLORS.cream })
          caps(ctx, prep, unitFor(shown, c.label, c.labelOne), c.x, labelY)
        })
        return
      }
      faded(ctx, base, out(seg(t, a, a + 1.0)), () => {
        paint(ctx, c.value, c.x, c.baseline, { px, family: display(prep), color: COLORS.cream })
        if (c.extra) paint(ctx, c.extra, c.x + c.valueW + 6, c.baseline, { px: 15, family: f, color: COLORS.accent })
      })
      faded(ctx, base, seg(t, a, a + 0.3), () => caps(ctx, prep, c.label, c.x, labelY))
    })

    // The link, on paper
    faded(ctx, base, seg(t, 1.6, 2.0), () => {
      ctx.fillStyle = COLORS.paper
      roundRectPath(ctx, X0, LINK_BOX.top, 312, LINK_BOX.height, 12)
      ctx.fill()
      paint(ctx, d.cta.line1, 36, LINK_BOX.top + 17, { px: 13, family: f, color: COLORS.ink70 })
      paint(ctx, p.cta2.text, 36, LINK_BOX.top + 38, { px: p.cta2.px, family: f, weight: 700, color: COLORS.ink })
    })
  },
}

export default endCard
