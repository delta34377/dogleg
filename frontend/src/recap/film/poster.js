// renderPoster(plan, prep) -> Promise<Blob>: the poster PNG, which is the
// film's last frame (total - 0.001, fully opaque: the end card) at x3,
// 1080 x 1920, from the same plan and prep the golfer watches and the video
// encodes (one film: recap/switches.js). The canvas is released after.

import { POSTER } from '../contracts'
import { drawFilm } from './drawFilm'
import { releaseCanvas } from './layers'

export function namedError(name, message, extra = {}) {
  const e = new Error(message)
  e.name = name
  Object.assign(e, extra)
  return e
}

export async function renderPoster(plan, prep) {
  if (!plan || !Array.isArray(plan.beats)) throw new Error('renderPoster: no plan')
  if (typeof document === 'undefined') throw new Error('renderPoster: no document')
  const canvas = document.createElement('canvas')
  canvas.width = POSTER.width
  canvas.height = POSTER.height
  try {
    const ctx = canvas.getContext ? canvas.getContext('2d') : null
    if (!ctx) throw new Error('renderPoster: no 2D canvas')
    let failure = null
    drawFilm(ctx, plan.total - 0.001, { ...prep, plan }, POSTER.scale, (beatId, error) => {
      if (!failure) failure = { beatId, error }
    })
    if (failure) throw namedError('BeatError', `The ${failure.beatId} beat failed to draw`, { beatId: failure.beatId, cause: failure.error })
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('renderPoster: toBlob gave nothing'))), 'image/png')
    })
  } finally {
    releaseCanvas(canvas)
  }
}

export default renderPoster
