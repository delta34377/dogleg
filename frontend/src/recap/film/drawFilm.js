// drawFilm(ctx, t, prep, scale, onBeatError?, view?): one frame of the film.
// The same function draws the player (t = elapsed seconds), the poster
// (t = total - 0.001, at x3) and the video (t = i / 30).
//
// `view` is the part of the frame a viewer can see, { top, bottom } in u:
// the player passes the band its two bars leave (FilmPlayer frameLayout),
// so the cover and the end card can keep their decorative holes and the
// header card clear of the bars on a short phone. The poster and the video
// have no bars: FULL_VIEW, the whole frame, and their layout never moves.
//
// It sets the scale transform, fills the background, then draws every beat
// visible at t (outgoing first) inside save / try / catch / finally
// restore: a beat that throws calls onBeatError(beatId, error) and draws
// nothing more that frame. drawFilm itself never throws.

import { FRAME } from '../contracts'
import { COLORS } from './theme'
import { beatsAt } from './timeline'
import { BEATS } from './beats'

export const FULL_VIEW = Object.freeze({ top: 0, bottom: FRAME.H })

export function drawFilm(ctx, t, prep, scale = 1, onBeatError, view = FULL_VIEW) {
  if (!ctx || !prep || !prep.plan) return
  try {
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.globalAlpha = 1
    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, FRAME.W, FRAME.H)
  } catch {
    return
  }
  let visible = []
  try {
    visible = beatsAt(prep.plan, t)
  } catch {
    return
  }
  for (const { beat, localT, alpha } of visible) {
    const mod = BEATS[beat.id]
    if (!mod) continue
    let saved = false
    try {
      ctx.save()
      saved = true
      ctx.globalAlpha = alpha
      mod.draw(ctx, localT, beat, prep, view || FULL_VIEW)
    } catch (error) {
      if (typeof onBeatError === 'function') {
        try {
          onBeatError(beat.id, error)
        } catch {
          // the caller's handler must not break the frame
        }
      }
    } finally {
      if (saved) {
        try {
          ctx.restore()
        } catch {
          // nothing to restore
        }
      }
    }
  }
}

export default drawFilm
