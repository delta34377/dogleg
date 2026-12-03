// The best-ball card (5.0 s): his best score on every hole of the course he
// played most often hole by hole, drawn on green in cream with B3's grid and
// notation (pars from that course's own card).

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { fitText, paint } from '../text'
import { GREEN_CARD, X0, display, drawCard, drawWatermark, faded, sans } from '../kit'

const bestBall = {
  id: 'bestball',
  // (the course name is fitted once here, not on every frame)
  prepare(beat, env) {
    const d = beat.data
    return { course: d.course ? fitText(env.measure, d.course, 312, { px: 17, minPx: 15, family: env.fonts.sans }) : null }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.bestball
    const base = ctx.globalAlpha
    const f = sans(prep)
    faded(ctx, base, seg(t, 0.4, 0.8), () => {
      paint(ctx, d.eyebrow, X0, 128, { px: 30, family: display(prep), color: COLORS.cream })
    })
    const rise = out(seg(t, 0.5, 1.0))
    faded(ctx, base, rise, () => {
      paint(ctx, d.total, 20, 282 + 16 * (1 - rise), { px: 150, family: display(prep), color: COLORS.cream })
    })
    faded(ctx, base, seg(t, 0.8, 1.2), () => {
      if (p && p.course) paint(ctx, p.course.text, X0, 314, { px: p.course.px, family: f, color: COLORS.cream })
      paint(ctx, d.line, X0, 336, { px: 15, family: f, color: COLORS.cream64 })
    })
    drawCard(ctx, prep, base, t, d.card, GREEN_CARD, { gridAt: 1.2, printAt: (i) => 1.5 + 0.12 * i })
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default bestBall
