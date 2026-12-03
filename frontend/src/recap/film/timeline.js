// The film's clock (SPEC 2.0 "Timeline"). Pure.
//
// Beat i starts at start[i-1] + dur[i-1] - XF; during an overlap the
// outgoing beat fades out ((end - t) / XF) while the incoming one fades in
// (localT / XF), so the two alphas always sum to 1. Two exceptions:
// - B3 (`best`) enters with a wipe (its green card rises): the beat before
//   it stays at alpha 1, frozen on its last frame once it ends, until the
//   wipe completes at B3's localT 0.5, and B3 itself draws at alpha 1 from
//   its first frame;
// - the end card never fades out: alpha 1 from its fade-in to `total`, so the
//   poster frame (total - 0.001) is fully opaque.

import { XF } from '../contracts'

export const WIPE = 0.5

export const startTimes = (plan) => plan.beats.map((b) => b.start)

// A moment when the beat is alone on screen and its motion has finished
export const stillTime = (beat) => beat.start + beat.dur - XF - 0.01

// Where Next/Back land: the beat fully faded in
export const entryTime = (plan, i) => (i <= 0 ? 0 : plan.beats[i].start + XF)

export function indexAt(plan, t) {
  let idx = 0
  plan.beats.forEach((b, i) => {
    if (b.start <= t) idx = i
  })
  return Math.max(0, Math.min(plan.beats.length - 1, idx))
}

export function beatsAt(plan, t) {
  const beats = plan?.beats || []
  if (!beats.length) return []
  const total = plan.total
  const tt = Math.max(0, Math.min(Number.isFinite(t) ? t : 0, total))
  const out = []
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i]
    const end = b.start + b.dur
    const last = i === beats.length - 1
    const next = beats[i + 1]
    const heldForWipe = !!next && next.id === 'best'
    const until = last ? total : heldForWipe ? Math.max(end, next.start + WIPE) : end
    if (tt < b.start) continue
    if (last ? tt > until : tt >= until) continue
    let alpha = 1
    if (i > 0 && b.id !== 'best' && tt < b.start + XF) alpha = Math.min(alpha, (tt - b.start) / XF)
    if (!last && !heldForWipe && next && tt > next.start) alpha = Math.min(alpha, (end - tt) / XF)
    alpha = Math.max(0, Math.min(1, alpha))
    if (alpha <= 0) continue
    const localT = Math.min(tt - b.start, b.dur - 0.001)
    out.push({ beat: b, localT, alpha })
  }
  return out
}
