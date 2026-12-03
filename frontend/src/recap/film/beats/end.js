// B7 End card, the poster (5.0 s): the thing people post. A green header
// card with the dog, the brand, the year and the golfer's handle; up to six
// numbers as tiles; the personal invite link as a green button. It never
// fades out: the poster PNG is its last frame. (The old "season print" band
// of every stroke read as TV static and is gone; founder feedback round 1.
// The tiles fill its room.)

import { COLORS } from '../theme'
import { inout, out, seg } from '../ease'
import { fitText, measure, paint } from '../text'
import { formatCount } from '../../format'
import { X0, big, caps, countUp, countWidth, drawDog, drawHole, faded, fillRound, measureBig, sans, unitFor } from '../kit'

// The header card
export const HEAD = Object.freeze({ x: 16, y: 88, w: 328, h: 180, r: 26 })
export const DOG = Object.freeze({ x: 224, y: 102, size: 110 })
export const BRAND_Y = 124
export const YEAR_Y = 196
export const YEAR_PX = 72
export const HANDLE_Y = 230
export const SO_FAR_Y = 252
// Stat tiles: two across, 150 u wide with 12 u between them, 7 u between
// rows; how tall they are depends on how many rows fill the room (endTiles)
export const TILES = Object.freeze({ top: 280, w: 150, gapY: 7, x: [24, 186] })
// The link button
export const CTA = Object.freeze({ y: 470, h: 54 })
// The hole across the foot of the card, under the link (decoration, below
// the safe zone): fairway from the left edge, bending up to the green
export const FINISH = Object.freeze({
  path: [[-60, 604], [176, 604], [262, 584]],
  green: { x: 300, y: 580, r: 32 },
  bunkers: [{ x: 238, y: 624, rx: 16, ry: 8, rot: -0.25 }],
  width: 54,
})
const VALUE_PX = 30

// Where each cell's tile, number and label go: rows of two (an odd last cell
// takes the whole row) filling the band from TILES.top to just above the
// link, so fewer numbers get bigger tiles, never a gap. The number and its
// caps label sit together, centred in the tile.
export const TILES_BOTTOM = CTA.y - 12
const CAP = 0.72 // the display face's cap height, per px
const LABEL_DY = (vpx) => Math.round(Math.max(17, vpx * 0.42))
export function endTiles(cells) {
  const rows = Math.max(1, Math.ceil(cells.length / 2))
  const gap = TILES.gapY
  const h = (TILES_BOTTOM - TILES.top - (rows - 1) * gap) / rows
  const vpx = h >= 140 ? 88 : h >= 76 ? 44 : VALUE_PX
  const block = vpx * CAP + LABEL_DY(vpx)
  return cells.map((c, i) => {
    const row = Math.floor(i / 2)
    const col = i % 2
    const alone = col === 0 && i === cells.length - 1
    const tx = TILES.x[col]
    const ty = TILES.top + row * (h + gap)
    const tw = alone ? 312 : TILES.w
    const pad = vpx >= 88 ? 22 : 14
    const vy = Math.round(ty + (h - block) / 2 + vpx * CAP)
    return { ...c, tx, ty, tw, th: h, vx: tx + pad, vy, vpx, lx: tx + pad, ly: vy + LABEL_DY(vpx) }
  })
}

const endCard = {
  id: 'end',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    // (the handle has the card's width less its padding; the dog sits above it)
    const name = d.handle ? fitText(env.measure, d.handle, 288, { px: 22, minPx: 15, family: f, weight: 700 }) : null
    const tiles = endTiles(d.cells).map((c) => {
      // A number (with its ↓ change) wider than its tile steps down in size;
      // its baseline stays. A count is measured at the widest it gets on its
      // way up ('1,000' on the way to '1,117')
      const room = c.tw - 2 * (c.vx - c.tx)
      const extraW = c.extra ? measure(env.measure, c.extra, 15, f, 700) + 6 : 0
      const widthAt = (px) => {
        const w = (s) => measureBig(env.measure, s, px, env.fonts.display)
        return Math.max(w(c.value), Number.isInteger(c.count) ? countWidth(w, c.count) : 0)
      }
      let vpx = c.vpx
      while (vpx > 26 && widthAt(vpx) + extraW > room) vpx -= 2
      return { ...c, vpx, valueW: measureBig(env.measure, c.value, vpx, env.fonts.display) }
    })
    const cta1 = fitText(env.measure, d.cta.line1, 288, { px: 13, minPx: 13, family: f, weight: 600 })
    const cta2 = fitText(env.measure, d.cta.line2, 288, { px: 17, minPx: 13, family: f, weight: 800 })
    return { name, tiles, cta1, cta2 }
  },
  draw(ctx, t, beat, prep) {
    const d = beat.data
    const p = prep.byBeat.end
    const base = ctx.globalAlpha
    const f = sans(prep)

    // Under the link: the cover's hole, finished (the ball drops in the cup)
    drawHole(ctx, { ...FINISH, k: out(seg(t, 0.4, 2.2)) })

    // The header card: green, the dog standing on its right, the brand,
    // the year and the handle in white
    fillRound(ctx, HEAD.x, HEAD.y, HEAD.w, HEAD.h, HEAD.r, COLORS.panel)
    drawDog(ctx, prep, DOG.x, DOG.y, DOG.size)
    paint(ctx, d.brand, 36, BRAND_Y, { px: 15, family: f, weight: 800, color: COLORS.mint })
    big(ctx, prep, d.year, 33, YEAR_Y, { px: YEAR_PX, color: COLORS.white })
    if (p.name) paint(ctx, p.name.text, 36, HANDLE_Y, { px: p.name.px, family: f, weight: 700, color: COLORS.white })
    if (d.soFar) paint(ctx, d.soFar, 36, SO_FAR_Y, { px: 13, family: f, weight: 600, color: COLORS.mint })

    // Stat tiles: counts (plan.js `count`) run 1, 2, 3 ... to the total
    // together (eased, so thousands start low too), the label singular at 1
    // ("1 HOLE"); scores, indexes and BIRDIES & EAGLES fade in whole
    p.tiles.forEach((c, i) => {
      const a = 0.4 + 0.08 * i
      faded(ctx, base, seg(t, a - 0.1, a + 0.2), () => fillRound(ctx, c.tx, c.ty, c.tw, c.th, 16, COLORS.mist))
      if (Number.isInteger(c.count)) {
        const shown = t >= a + 1.0 ? c.count : countUp(c.count, inout(seg(t, a, a + 1.0)))
        // Nothing until the first one counts: "0 HOLES" would read as a fact
        if (shown < 1) return
        faded(ctx, base, seg(t, a, a + 0.2), () => {
          big(ctx, prep, shown === c.count ? c.value : formatCount(shown), c.vx, c.vy, { px: c.vpx, color: COLORS.green })
          caps(ctx, prep, unitFor(shown, c.label, c.labelOne), c.lx, c.ly, COLORS.ink2)
        })
        return
      }
      faded(ctx, base, out(seg(t, a, a + 1.0)), () => {
        big(ctx, prep, c.value, c.vx, c.vy, { px: c.vpx, color: COLORS.green })
        if (c.extra) paint(ctx, c.extra, c.vx + c.valueW + 6, c.vy, { px: 15, family: f, weight: 700, color: COLORS.greenText })
      })
      faded(ctx, base, seg(t, a, a + 0.3), () => caps(ctx, prep, c.label, c.lx, c.ly, COLORS.ink2))
    })

    // The link, as a green button
    faded(ctx, base, seg(t, 1.6, 2.0), () => {
      fillRound(ctx, X0, CTA.y, 312, CTA.h, 16, COLORS.panel)
      paint(ctx, p.cta1.text, 40, CTA.y + 21, { px: 13, family: f, weight: 600, color: COLORS.mint })
      paint(ctx, p.cta2.text, 40, CTA.y + 41, { px: p.cta2.px, family: f, weight: 800, color: COLORS.white })
    })
  },
}

export default endCard
