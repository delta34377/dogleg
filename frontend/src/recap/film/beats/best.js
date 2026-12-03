// B3 Best round, on cream paper (7.5 s with its own card; 5.0 s without).
// The paper wipes up over the last frame of the beat before, then the round
// is inked in: eyebrow, the big score, to par (real par, +9 or better), its
// milestone tag, course and date, and its own scorecard with golf notation.
// Every number is full ink; nothing is ever dimmed.

import { COLORS } from '../theme'
import { inout, out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath, wrapText } from '../text'
import { PAPER_CARD, X0, X1, display, drawCard, drawWatermark, faded, sans } from '../kit'

const TAG_PX = 15

// Where things sit. Without a card the round is set lower and bigger, in
// the middle of the paper (it used to leave the lower 60% empty for 5 s;
// verify round 2)
const WITH_CARD = Object.freeze({ eyebrow: 128, scorePx: 150, score: 282, tag: 240, course: 314, date: 336, outIn: 392 })
const NO_CARD = Object.freeze({ eyebrow: 200, scorePx: 160, score: 360, tag: 318, course: 400, date: 422, outIn: 470 })
export const bestLayout = (hasCard) => (hasCard ? WITH_CARD : NO_CARD)

const best = {
  id: 'best',
  prepare(beat, env) {
    const d = beat.data
    const m = env.measure
    const L = bestLayout(!!d.card)
    const bigW = measure(m, d.score, L.scorePx, env.fonts.display)
    const sideX = 20 + bigW + 12
    let tag = null
    if (d.tag) {
      const maxW = X1 - sideX
      const one = fitText(m, d.tag, maxW, { px: TAG_PX, minPx: TAG_PX, family: env.fonts.sans, weight: 600 })
      if (one.text === d.tag) tag = { lines: [d.tag], px: TAG_PX }
      else {
        for (let px = TAG_PX; px >= 13 && !tag; px -= 1) {
          const w = wrapText(m, d.tag, maxW, 2, { px, family: env.fonts.sans, weight: 600 })
          if (w.fits) tag = { lines: w.lines, px }
        }
      }
    }
    const chipW = d.chip ? measure(m, d.chip, 13, env.fonts.sans, 700) + 26 : 0
    // (fitted once here, not on every frame)
    const course = d.course ? fitText(m, d.course, 312, { px: 17, minPx: 15, family: env.fonts.sans }) : null
    return { sideX, tag, chipW, card: !!d.card, L, course }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.best
    const base = ctx.globalAlpha
    const f = sans(prep)

    // The paper wipes up from the bottom edge
    const top = 640 * (1 - inout(seg(t, 0, 0.5)))
    ctx.fillStyle = COLORS.paper
    ctx.fillRect(0, top, 360, 640 - top)
    if (t < 0.5) return

    const L = p.L || bestLayout(!!d.card)
    faded(ctx, base, seg(t, 0.5, 0.9), () => {
      paint(ctx, d.eyebrow, X0, L.eyebrow, { px: 30, family: display(prep), color: COLORS.ink })
    })
    const rise = out(seg(t, 0.6, 1.1))
    faded(ctx, base, rise, () => {
      paint(ctx, d.score, 20, L.score + 16 * (1 - rise), { px: L.scorePx, family: display(prep), color: COLORS.ink })
    })
    if (d.toPar) {
      faded(ctx, base, seg(t, 0.9, 1.3), () => {
        paint(ctx, d.toPar, p.sideX, L.score, { px: 26, family: display(prep), color: COLORS.ink60 })
      })
    }
    if (p.tag) {
      faded(ctx, base, seg(t, 0.98, 1.38), () => {
        p.tag.lines.forEach((line, i) => {
          paint(ctx, line, p.sideX, L.tag + i * 18, { px: p.tag.px, family: f, weight: 600, color: COLORS.inkGreen })
        })
      })
    }
    if (d.course) {
      faded(ctx, base, seg(t, 1.06, 1.46), () => {
        paint(ctx, p.course.text, X0, L.course, { px: p.course.px, family: f, color: COLORS.ink })
      })
    }
    if (d.date) {
      faded(ctx, base, seg(t, 1.14, 1.54), () => {
        paint(ctx, d.date, X0, L.date, { px: 15, family: f, color: COLORS.ink60 })
      })
    }
    if (d.card) {
      drawCard(ctx, prep, base, t, d.card, PAPER_CARD, { printAt: (i) => 1.5 + 0.17 * i })
    } else if (d.outIn) {
      faded(ctx, base, seg(t, 1.3, 1.7), () => {
        paint(ctx, d.outIn.out, X0, L.outIn, { px: 28, family: display(prep), color: COLORS.ink })
        paint(ctx, d.outIn.in, 180, L.outIn, { px: 28, family: display(prep), color: COLORS.ink })
      })
    }
    if (d.chip) {
      const [a, b] = p.card ? [4.7, 5.1] : [1.8, 2.2]
      faded(ctx, base, seg(t, a, b), () => {
        ctx.strokeStyle = COLORS.ink
        ctx.lineWidth = 1.25
        roundRectPath(ctx, X0 + 0.625, 498.625, p.chipW - 1.25, 24.75, 12.4)
        ctx.stroke()
        paint(ctx, d.chip, X0 + 13, 515.5, { px: 13, family: f, weight: 700, color: COLORS.ink })
      })
    }
    drawWatermark(ctx, prep, d.watermark, { paper: true })
  },
}

export default best
