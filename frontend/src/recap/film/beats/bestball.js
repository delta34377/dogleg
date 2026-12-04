// The best-ball card (8.0 s: printed by about 4.0 s, then held 3.6 s): the
// golfer's best score on every hole of the course they played most often
// hole by hole, on white, with B3's scorecard (green header band, golf
// notation; pars from that course's own card).

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { fitText, paint } from '../text'
import { SCORECARD, X0, big, drawCard, drawWatermark, faded, sans } from '../kit'

const bestBall = {
  id: 'bestball',
  // (the course name is fitted once here, not on every frame)
  prepare(beat, env) {
    const d = beat.data
    return { course: d.course ? fitText(env.measure, d.course, 312, { px: 17, minPx: 15, family: env.fonts.sans, weight: 700 }) : null }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.bestball
    const base = ctx.globalAlpha
    const f = sans(prep)
    faded(ctx, base, seg(t, 0.4, 0.8), () => {
      big(ctx, prep, d.eyebrow, X0, 128, { px: 30, color: COLORS.ink })
    })
    const rise = out(seg(t, 0.5, 1.0))
    faded(ctx, base, rise, () => {
      big(ctx, prep, d.total, 20, 282 + 16 * (1 - rise), { px: 150, color: COLORS.green })
    })
    faded(ctx, base, seg(t, 0.8, 1.2), () => {
      if (p && p.course) paint(ctx, p.course.text, X0, 314, { px: p.course.px, family: f, weight: 700, color: COLORS.ink })
      paint(ctx, d.line, X0, 336, { px: 15, family: f, color: COLORS.ink2 })
    })
    drawCard(ctx, prep, base, t, d.card, SCORECARD, { gridAt: 1.2, printAt: (i) => 1.5 + 0.12 * i })
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default bestBall
