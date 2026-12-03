// validatePlan(plan, prep) -> BeatId[]: the beats that can't be drawn.
//
// prep.failed (a prepare that threw) plus every beat whose draw throws at
// localT = 0.5·dur, its still time and dur - 0.01, drawn on one 36 x 64
// canvas at scale 0.1 (all beats in about 20 ms). Data-dependent failures are
// deterministic, so this catches them before the golfer sees a frame; the
// shell re-plans without these ids (B1 / B7 -> StoryFallback).
// Without a real canvas (tests, odd browsers) it draws on a stand-in that
// behaves like one where it matters (a negative radius throws).

import { XF } from '../contracts'
import { BEATS } from './beats'
import { createLayerCache, releaseCanvas } from './layers'

const SCALE = 0.1

export function nullContext() {
  const state = { globalAlpha: 1, font: '10px sans-serif', letterSpacing: '0px' }
  const fns = {
    measureText: (s) => ({ width: String(s).length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1]) || 10) * 0.5 }),
    arc: (x, y, r) => {
      if (r < 0) {
        const e = new Error('The radius provided is negative.')
        e.name = 'IndexSizeError'
        throw e
      }
    },
    getTransform: () => ({ a: SCALE, b: 0, c: 0, d: SCALE, e: 0, f: 0 }),
    createPattern: () => ({ setTransform() {} }),
  }
  return new Proxy(state, {
    get(target, key) {
      if (key in fns) return fns[key]
      if (key in target) return target[key]
      return () => {}
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
    has: () => true,
  })
}

function scratchContext() {
  try {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = 36
    canvas.height = 64
    const ctx = canvas.getContext ? canvas.getContext('2d') : null
    return ctx ? { canvas, ctx } : null
  } catch {
    return null
  }
}

export function validatePlan(plan, prep) {
  const bad = new Set(prep?.failed || [])
  const scratch = scratchContext()
  const ctx = scratch ? scratch.ctx : nullContext()
  // A throwaway layer cache, so a 36 x 64 layer never evicts the real ones
  const layers = createLayerCache(1)
  const local = { ...prep, layers }
  try {
    for (const beat of plan?.beats || []) {
      if (bad.has(beat.id)) continue
      const mod = BEATS[beat.id]
      if (!mod) {
        bad.add(beat.id)
        continue
      }
      const times = [0.5 * beat.dur, beat.dur - XF - 0.01, beat.dur - 0.01]
      for (const lt of times) {
        let saved = false
        try {
          ctx.save()
          saved = true
          ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0)
          ctx.globalAlpha = 1
          mod.draw(ctx, lt, beat, local)
        } catch {
          bad.add(beat.id)
          break
        } finally {
          if (saved) {
            try { ctx.restore() } catch { /* nothing */ }
          }
        }
      }
    }
  } finally {
    layers.clear()
    if (scratch) releaseCanvas(scratch.canvas)
  }
  return (plan?.beats || []).map((b) => b.id).filter((id, i, all) => bad.has(id) && all.indexOf(id) === i)
}

export default validatePlan
