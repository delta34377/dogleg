// B3 Best round, on a Dogleg green card (7.5 s with its own scorecard; 5.0 s
// without).
// The card wipes up over the last frame of the beat before, then the round
// comes in: eyebrow, the big score, to par (real par, +9 or better), its
// milestone tag in a white pill, course and date, and its own scorecard as a
// white card with golf notation. Every number is full strength; nothing is
// ever dimmed.

import { COLORS } from '../theme'
import { inout, out, seg } from '../ease'
import { fitText, measure, paint, roundRectPath, wrapBalanced } from '../text'
import { BLOCK_GAP, CARD_TOP, SCORECARD, X0, X1, big, drawCard, drawWatermark, faded, fillRound, measureBig, sans } from '../kit'

const TAG_PX = 15
const TAG_PAD = 12
// The green card the round sits on (the safe zone, y 96-528, and a margin)
export const BEST_CARD = Object.freeze({ x: 10, y: 84, w: 340, h: 470, r: 28 })
// The scorecard on green: a white card with a pale header band
export const CARD_ON_GREEN = Object.freeze({ ...SCORECARD, head: COLORS.soft, headText: COLORS.deep, parBand: COLORS.white, edge: COLORS.white })

// Where things sit. Without a card the round is set lower and bigger, in
// the middle of the card (it used to leave the lower 60% empty for 5 s;
// verify round 2). `cardTop`: the scorecard's first row
const WITH_CARD = Object.freeze({ eyebrow: 128, scorePx: 150, score: 282, tag: 240, course: 314, date: 336, outIn: 392, cardTop: CARD_TOP })
const NO_CARD = Object.freeze({ eyebrow: 200, scorePx: 160, score: 360, tag: 318, course: 400, date: 422, outIn: 470 })
// (the eyebrow's cap top, 30 u Outfit, over its baseline)
const capTop = (L) => L.eyebrow - 30 * 0.72
// A scorecard block's table ends 62 u under its row's top (kit drawCard)
const cardFoot = (L, blocks) => L.cardTop + (blocks - 1) * BLOCK_GAP + 62
// L moved down so the block from y `top` to y `bottom` sits in the middle
// of the green card (never up)
function centred(L, top, bottom) {
  const dy = Math.max(0, Math.round(BEST_CARD.y + BEST_CARD.h / 2 - (top + bottom) / 2))
  if (!dy) return L
  const moved = {}
  Object.entries(L).forEach(([k, v]) => { moved[k] = k === 'scorePx' ? v : v + dy })
  return Object.freeze(moved)
}
// What the round has decides how low it sits. A Dogleg Score chip keeps
// its place at the card's foot (y 500-525), with everything where it was.
// Without the chip:
// - with a scorecard (a shared one always: a share plan has no chip), the
//   block from the eyebrow's top to the scorecard's foot is centred in the
//   green card: 43 u of green over it and under it, where the shared film
//   had 22 u over the eyebrow and 64 u of bare green under the scorecard,
//   the chip's strip (review of the share-safe rule, round 4);
// - without one, the block from the eyebrow's top to its last line is
//   centred (a private best round in the shared film has no course, date
//   or nines, and its eyebrow and score used to sit in the top half over
//   194 u of empty green).
// Only the beat's own data decides it (the chip, and how many blocks the
// card has: the round's own holes), so a private round's day or course
// can't move it
export function bestLayout(hasCard, d = null) {
  if (hasCard) {
    const blocks = Array.isArray(d?.card) ? d.card.length : 0
    if (!d || d.chip || !blocks) return WITH_CARD
    return centred(WITH_CARD, capTop(WITH_CARD), cardFoot(WITH_CARD, blocks))
  }
  if (!d) return NO_CARD
  const last = d.chip ? null : d.outIn ? NO_CARD.outIn : d.date ? NO_CARD.date : d.course ? NO_CARD.course : NO_CARD.score
  if (last === null) return NO_CARD
  return centred(NO_CARD, capTop(NO_CARD), last)
}

const best = {
  id: 'best',
  prepare(beat, env) {
    const d = beat.data
    const m = env.measure
    const L = bestLayout(!!d.card, d)
    const bigW = measureBig(m, d.score, L.scorePx, env.fonts.display)
    const sideX = 20 + bigW + 12
    let tag = null
    if (d.tag) {
      const maxW = X1 - sideX
      // One line in a pill, at 15 u down to 13 u; else one plain line, or
      // two balanced ones ("First time" / "under 80": a greedy break left
      // the number alone on the second line with a wider system sans)
      const one = fitText(m, d.tag, maxW - 2 * TAG_PAD, { px: TAG_PX, minPx: 13, family: env.fonts.sans, weight: 700 })
      if (one.text === d.tag) tag = { lines: [d.tag], px: one.px, pillW: one.width + 2 * TAG_PAD }
      else {
        for (let px = TAG_PX; px >= 13 && !tag; px -= 1) {
          const w = wrapBalanced(m, d.tag, maxW, { px, family: env.fonts.sans, weight: 700 })
          if (w.fits) tag = { lines: w.lines, px }
        }
      }
    }
    const chipW = d.chip ? measure(m, d.chip, 13, env.fonts.sans, 700) + 26 : 0
    // (fitted once here, not on every frame)
    const course = d.course ? fitText(m, d.course, 312, { px: 17, minPx: 15, family: env.fonts.sans, weight: 700 }) : null
    return { sideX, tag, chipW, card: !!d.card, L, course }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.best
    const base = ctx.globalAlpha
    const f = sans(prep)

    // The green card wipes up from the bottom edge: white all round it
    // (the beat before shows through until the wipe is done)
    const top = 640 * (1 - inout(seg(t, 0, 0.5)))
    ctx.save()
    try {
      ctx.beginPath()
      ctx.rect(0, top, 360, 640 - top)
      ctx.clip()
      if (t >= 0.5) {
        ctx.fillStyle = COLORS.bg
        ctx.fillRect(0, top, 360, 640 - top)
      }
      fillRound(ctx, BEST_CARD.x, BEST_CARD.y, BEST_CARD.w, BEST_CARD.h, BEST_CARD.r, COLORS.panel)
    } finally {
      ctx.restore()
    }
    if (t < 0.5) return

    const L = p.L || bestLayout(!!d.card, d)
    faded(ctx, base, seg(t, 0.5, 0.9), () => {
      big(ctx, prep, d.eyebrow, X0, L.eyebrow, { px: 30, color: COLORS.white })
    })
    const rise = out(seg(t, 0.6, 1.1))
    faded(ctx, base, rise, () => {
      big(ctx, prep, d.score, 20, L.score + 16 * (1 - rise), { px: L.scorePx, color: COLORS.white })
    })
    if (d.toPar) {
      faded(ctx, base, seg(t, 0.9, 1.3), () => {
        big(ctx, prep, d.toPar, p.sideX, L.score, { px: 26, color: COLORS.mint })
      })
    }
    if (p.tag) {
      faded(ctx, base, seg(t, 0.98, 1.38), () => {
        if (p.tag.lines.length === 1 && p.tag.pillW) {
          // one line: a white pill, the milestone in green
          fillRound(ctx, p.sideX, L.tag - 19, p.tag.pillW, 28, 14, COLORS.white)
          paint(ctx, p.tag.lines[0], p.sideX + TAG_PAD, L.tag, { px: p.tag.px, family: f, weight: 700, color: COLORS.greenText })
        } else {
          // (two lines end on the pill's line, so the to-par under them
          // keeps its air: the second line used to run into it)
          const y0 = L.tag - 18 * (p.tag.lines.length - 1)
          p.tag.lines.forEach((line, i) => {
            paint(ctx, line, p.sideX, y0 + i * 18, { px: p.tag.px, family: f, weight: 700, color: COLORS.white })
          })
        }
      })
    }
    if (d.course) {
      faded(ctx, base, seg(t, 1.06, 1.46), () => {
        paint(ctx, p.course.text, X0, L.course, { px: p.course.px, family: f, weight: 700, color: COLORS.white })
      })
    }
    if (d.date) {
      faded(ctx, base, seg(t, 1.14, 1.54), () => {
        paint(ctx, d.date, X0, L.date, { px: 15, family: f, color: COLORS.mint })
      })
    }
    if (d.card) {
      drawCard(ctx, prep, base, t, d.card, CARD_ON_GREEN, { top: L.cardTop, printAt: (i) => 1.5 + 0.17 * i })
    } else if (d.outIn) {
      faded(ctx, base, seg(t, 1.3, 1.7), () => {
        big(ctx, prep, d.outIn.out, X0, L.outIn, { px: 28, color: COLORS.white })
        big(ctx, prep, d.outIn.in, 180, L.outIn, { px: 28, color: COLORS.white })
      })
    }
    if (d.chip) {
      const [a, b] = p.card ? [4.7, 5.1] : [1.8, 2.2]
      faded(ctx, base, seg(t, a, b), () => {
        ctx.strokeStyle = COLORS.white
        ctx.lineWidth = 1.25
        roundRectPath(ctx, X0 + 0.625, 500.625, p.chipW - 1.25, 24.75, 12.4)
        ctx.stroke()
        paint(ctx, d.chip, X0 + 13, 517.5, { px: 13, family: f, weight: 700, color: COLORS.white })
      })
    }
    drawWatermark(ctx, prep, d.watermark)
  },
}

export default best
