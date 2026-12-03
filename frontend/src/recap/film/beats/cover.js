// B1 Cover (2.8 s). Frame 0 is a finished composition (it is the thumbnail
// iMessage, X and Facebook show): the year in big serif on mowing stripes,
// the subtitle, the handle. Only the rule under the subtitle draws in.

import { COLORS } from '../theme'
import { out, seg } from '../ease'
import { paint } from '../text'
import { X0, display, drawBadge, drawStripes, hline, sans } from '../kit'

const cover = {
  id: 'cover',
  draw(ctx, t, beat, prep) {
    const d = beat.data
    drawStripes(ctx, t)
    drawBadge(ctx, prep, d.brand)
    paint(ctx, d.year, X0, 330, { px: 132, family: display(prep), color: COLORS.cream })
    paint(ctx, d.subtitle, X0, 364, { px: 17, family: sans(prep), color: COLORS.cream })
    hline(ctx, X0, 374.5, 96 * out(seg(t, 0.6, 1.4)), COLORS.cream64)
    if (d.handle) paint(ctx, d.handle, X0, 390, { px: 15, family: sans(prep), weight: 600, color: COLORS.cream64 })
  },
}

export default cover
