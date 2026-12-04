// B1 Cover (2.8 s). Frame 0 is a finished composition (it is the thumbnail
// iMessage, X and Facebook show): the dog and the brand, the year in big
// green type, the subtitle, the handle, and a dogleg hole drawn from above.
// Only the ball's way down the fairway and the bar under the subtitle move.
// On a short phone, where the player's bottom bar would cover the hole's
// tee (FilmPlayer frameLayout's `view`), the hole is drawn smaller towards
// its green so it ends above the bar; the poster and the video never change.

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { paint } from '../text'
import { HOLE_GREEN, X0, big, drawDog, drawHole, fillRound, fitArt, holeBox, sans, withFit } from '../kit'

export const COVER = Object.freeze({ dog: { x: 18, y: 96, size: 116 }, brandY: 168, yearY: 352, yearPx: 124, subY: 390, barY: 402, handleY: 432 })

// How the cover's hole is drawn in `view`: scaled about its green's x and
// its own top (the text above it never moves)
export const coverHoleFit = (view) => fitArt(holeBox(), view, { ax: HOLE_GREEN.x })

const cover = {
  id: 'cover',
  draw(ctx, t, beat, prep, view) {
    const d = beat.data
    const L = COVER
    withFit(ctx, coverHoleFit(view), () => drawHole(ctx, { k: out(seg(t, 0.2, 2.2)) }))
    const hasDog = drawDog(ctx, prep, L.dog.x, L.dog.y, L.dog.size)
    big(ctx, prep, d.brand, hasDog ? L.dog.x + L.dog.size + 8 : X0, L.brandY, { px: 30, color: COLORS.green })
    big(ctx, prep, d.year, X0 - 3, L.yearY, { px: L.yearPx, color: COLORS.green })
    paint(ctx, d.subtitle, X0, L.subY, { px: 19, family: sans(prep), weight: 700, color: COLORS.ink })
    fillRound(ctx, X0, L.barY, 56 * out(seg(t, 0.4, 1.2)), 6, 3, COLORS.green)
    if (d.handle) paint(ctx, d.handle, X0, L.handleY, { px: 15, family: sans(prep), weight: 600, color: COLORS.ink2 })
  },
}

export default cover
