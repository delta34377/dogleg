// B7 End card, the poster (5.0 s): the thing people post. A green header
// card with the dog, the brand, the year and the golfer's handle; up to six
// numbers as tiles; the personal invite link as a green button; the
// finishing hole under it. It never fades out: the poster PNG is its last
// frame. (The old "season print" band of every stroke read as TV static and
// is gone; founder feedback round 1. The tiles fill its room.)
//
// Founder feedback round 2: the poster had 88 u of empty white over the
// header card and the hole ran out of the frame at the bottom and left. The
// card, tiles and link now start 40 u from the top, clear of the player's
// top bar on a 375 x 667 phone. Every word stays in the player's content
// zone (y 80-545, which a shorter screen's bars never cover): the year
// leads the card, the brand signs its last line on the right. The link
// still ends by 528 (clear of a story's reply bar), and the hole sits
// wholly inside the frame under it, 14 u off the bottom.
//
// In the player on a short phone the bars cover more than that
// (FilmPlayer frameLayout's `view`: on a 390 x 664 Safari screen the top
// bar ends at 47 u and the bottom one starts at 578 u). There the header
// card and the tiles start lower (headShift; the tiles give up the room,
// the link never moves) and the hole is drawn smaller under the link, or
// left out when it would be tiny (finishFit). The poster and the video
// (the whole frame in view) never change.

import { COLORS } from '../theme'
import { inout, out, seg } from '../ease'
import { fitText, measure, paint } from '../text'
import { formatCount } from '../../format'
import { X0, big, caps, capsEm, countUp, countWidth, drawDog, drawHole, faded, fillRound, fitArt, holeBox, measureBig, sans, unitFor, withFit } from '../kit'

// The header card: the year, the handle and "So far" on the left, the dog
// on the right (clear of the year and above the handle, which may then use
// the card's whole width), the brand under the dog
export const HEAD = Object.freeze({ x: 16, y: 40, w: 328, h: 196, r: 28 })
export const DOG = Object.freeze({ x: 220, y: 50, size: 114 })
export const YEAR_Y = 136
export const YEAR_PX = 72
export const HANDLE_Y = 186
export const SO_FAR_Y = 214
// (the brand on the card's last line, on the right, under the dog)
export const BRAND_Y = SO_FAR_Y
// Stat tiles: two across, 150 u wide with 12 u between them, 7 u between
// rows; how tall they are depends on how many rows fill the room (endTiles)
export const TILES = Object.freeze({ top: 252, w: 150, gapY: 7, x: [24, 186] })
// The link button
export const CTA = Object.freeze({ y: 470, h: 56 })
// The finishing hole under the link (decoration): from its tee on the left,
// along the fairway, bending up to the green and the flag, all of it inside
// the frame (8 u or more from every edge)
export const FINISH = Object.freeze({
  path: [[46, 604], [166, 604], [250, 588]],
  green: { x: 292, y: 584, r: 28 },
  bunkers: [{ x: 214, y: 572, rx: 13, ry: 6, rot: -0.2 }, { x: 330, y: 610, rx: 9, ry: 5, rot: -0.4 }],
  width: 40,
})
const VALUE_PX = 30

// The header card's steps down on a short phone: the least that keeps its
// top 4 u clear of the top bar (24 u on a 390 x 664 screen, 48 u on a
// 375 x 553 one, where the bar ends at the content zone's 80 u)
export const HEAD_SHIFTS = Object.freeze([0, 24, 48])
export function headShift(view) {
  const top = view && Number.isFinite(view.top) ? view.top : 0
  return HEAD_SHIFTS.find((dy) => HEAD.y + dy >= top + 4) ?? HEAD_SHIFTS[HEAD_SHIFTS.length - 1]
}

// The finishing hole in `view`: as it is when it ends above the bottom
// bar; else moved up to 6 u under the link and drawn smaller about its
// middle; left out under half size
export const finishFit = (view) => fitArt(holeBox({ ...FINISH }), view, { top: CTA.y + CTA.h + 6 })

// The year on the card: 72 u, or smaller when the face that loaded is wider
// (the system sans when Outfit doesn't load) so it never runs into the dog
export const YEAR_ROOM = DOG.x - 8 - 33

// Where each cell's tile, number and label go: rows of two (an odd last cell
// takes the whole row) filling the band from TILES.top to just above the
// link, so fewer numbers get bigger tiles, never a gap. The number and its
// caps label sit together, centred in the tile.
export const TILES_BOTTOM = CTA.y - 12
const CAP = 0.72 // the display face's cap height, per px
// (the label clears a comma's tail: "2,241" over SHOTS)
const LABEL_DY = (vpx) => Math.round(Math.max(18, vpx * 0.44))
export function endTiles(cells, top = TILES.top) {
  const rows = Math.max(1, Math.ceil(cells.length / 2))
  const gap = TILES.gapY
  const h = (TILES_BOTTOM - top - (rows - 1) * gap) / rows
  const vpx = h >= 140 ? 88 : h >= 100 ? 56 : h >= 76 ? 44 : h >= 62 ? 40 : VALUE_PX
  const block = vpx * CAP + LABEL_DY(vpx)
  return cells.map((c, i) => {
    const row = Math.floor(i / 2)
    const col = i % 2
    const alone = col === 0 && i === cells.length - 1
    const tx = TILES.x[col]
    const ty = top + row * (h + gap)
    const tw = alone ? 312 : TILES.w
    const pad = vpx >= 88 ? 22 : 14
    const vy = Math.round(ty + (h - block) / 2 + vpx * CAP)
    return { ...c, tx, ty, tw, th: h, vx: tx + pad, vy, vpx, lx: tx + pad, ly: vy + LABEL_DY(vpx) }
  })
}

// A number (with its ↓ change) wider than its tile steps down in size; its
// baseline stays. A count is measured at the widest it gets on its way up
// ('1,000' on the way to '1,117')
function fitTiles(tiles, env, f) {
  return tiles.map((c) => {
    const room = c.tw - 2 * (c.vx - c.tx)
    const extraW = c.extra ? measure(env.measure, c.extra, 15, f, 700) + 6 : 0
    const widthAt = (px) => {
      const w = (s) => measureBig(env.measure, s, px, env.fonts.display)
      return Math.max(w(c.value), Number.isInteger(c.count) ? countWidth(w, c.count) : 0)
    }
    let vpx = c.vpx
    while (vpx > 26 && widthAt(vpx) + extraW > room) vpx -= 2
    // A long label ("BIRDIES & EAGLES") tracks tighter to stay in its tile
    const em = Math.min(capsEm(env.measure, c.label, room, f), c.labelOne ? capsEm(env.measure, c.labelOne, room, f) : 0.12)
    return { ...c, vpx, em, valueW: measureBig(env.measure, c.value, vpx, env.fonts.display) }
  })
}

const endCard = {
  id: 'end',
  prepare(beat, env) {
    const d = beat.data
    const f = env.fonts.sans
    // (the handle has the card's width less its padding; the dog sits above it)
    const name = d.handle ? fitText(env.measure, d.handle, 288, { px: 24, minPx: 15, family: f, weight: 700 }) : null
    let yearPx = YEAR_PX
    while (yearPx > 48 && measureBig(env.measure, d.year, yearPx, env.fonts.display) > YEAR_ROOM) yearPx -= 2
    // The tiles for each step the header card can take (headShift)
    const tilesBy = HEAD_SHIFTS.map((dy) => fitTiles(endTiles(d.cells, TILES.top + dy), env, f))
    const cta1 = fitText(env.measure, d.cta.line1, 288, { px: 13, minPx: 13, family: f, weight: 600 })
    const cta2 = fitText(env.measure, d.cta.line2, 288, { px: 17, minPx: 13, family: f, weight: 800 })
    return { name, yearPx, tiles: tilesBy[0], tilesBy, cta1, cta2 }
  },
  draw(ctx, t, beat, prep, view) {
    const d = beat.data
    const p = prep.byBeat.end
    const base = ctx.globalAlpha
    const f = sans(prep)
    const dy = headShift(view)
    const tiles = (p.tilesBy && p.tilesBy[HEAD_SHIFTS.indexOf(dy)]) || p.tiles

    // Under the link: the cover's hole, finished (the ball drops in the cup)
    withFit(ctx, finishFit(view), () => drawHole(ctx, { ...FINISH, k: out(seg(t, 0.4, 2.2)) }))

    // The header card: green, the dog standing on its right, the brand,
    // the year and the handle in white
    fillRound(ctx, HEAD.x, HEAD.y + dy, HEAD.w, HEAD.h, HEAD.r, COLORS.panel)
    drawDog(ctx, prep, DOG.x, DOG.y + dy, DOG.size)
    paint(ctx, d.brand, HEAD.x + HEAD.w - 20, BRAND_Y + dy, { px: 15, family: f, weight: 800, color: COLORS.mint, align: 'right' })
    big(ctx, prep, d.year, 33, YEAR_Y + dy, { px: p.yearPx || YEAR_PX, color: COLORS.white })
    if (p.name) paint(ctx, p.name.text, 36, HANDLE_Y + dy, { px: p.name.px, family: f, weight: 700, color: COLORS.white })
    if (d.soFar) paint(ctx, d.soFar, 36, SO_FAR_Y + dy, { px: 13, family: f, weight: 600, color: COLORS.mint })

    // Stat tiles: counts (plan.js `count`) run 1, 2, 3 ... to the total
    // together (eased, so thousands start low too), the label singular at 1
    // ("1 HOLE"); scores, indexes and BIRDIES & EAGLES fade in whole
    tiles.forEach((c, i) => {
      const a = 0.4 + 0.08 * i
      faded(ctx, base, seg(t, a - 0.1, a + 0.2), () => fillRound(ctx, c.tx, c.ty, c.tw, c.th, 16, COLORS.mist))
      if (Number.isInteger(c.count)) {
        // From 1 as the tile comes in (never "0 HOLES", which would read as
        // a fact, nor an empty tile while the count is still 0)
        if (t < a - 0.1 || c.count < 1) return
        const shown = t >= a + 1.0 ? c.count : Math.max(1, countUp(c.count, inout(seg(t, a, a + 1.0))))
        faded(ctx, base, seg(t, a - 0.1, a + 0.2), () => {
          big(ctx, prep, shown === c.count ? c.value : formatCount(shown), c.vx, c.vy, { px: c.vpx, color: COLORS.green })
          caps(ctx, prep, unitFor(shown, c.label, c.labelOne), c.lx, c.ly, COLORS.ink2, { em: c.em })
        })
        return
      }
      faded(ctx, base, out(seg(t, a, a + 1.0)), () => {
        big(ctx, prep, c.value, c.vx, c.vy, { px: c.vpx, color: COLORS.green })
        if (c.extra) paint(ctx, c.extra, c.vx + c.valueW + 6, c.vy, { px: 15, family: f, weight: 700, color: COLORS.greenText })
      })
      faded(ctx, base, seg(t, a, a + 0.3), () => caps(ctx, prep, c.label, c.lx, c.ly, COLORS.ink2, { em: c.em }))
    })

    // The link, as a green button
    faded(ctx, base, seg(t, 1.6, 2.0), () => {
      fillRound(ctx, X0, CTA.y, 312, CTA.h, 16, COLORS.panel)
      paint(ctx, p.cta1.text, 40, CTA.y + 22, { px: 13, family: f, weight: 600, color: COLORS.mint })
      paint(ctx, p.cta2.text, 40, CTA.y + 43, { px: p.cta2.px, family: f, weight: 800, color: COLORS.white })
    })
  },
}

export default endCard
