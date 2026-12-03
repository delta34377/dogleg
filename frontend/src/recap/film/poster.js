// renderPoster(sharePlan, prep) -> Promise<Blob>: the poster PNG, which is
// the share film's last frame (total - 0.001, fully opaque) at x3,
// 1080 x 1920. Share plans only: an app plan (which may show private
// details) is refused with NotSharePlan. The canvas is released after.

import { POSTER } from '../contracts'
import { drawFilm } from './drawFilm'
import { releaseCanvas } from './layers'

export function namedError(name, message, extra = {}) {
  const e = new Error(message)
  e.name = name
  Object.assign(e, extra)
  return e
}

export async function renderPoster(sharePlan, prep) {
  if (!sharePlan || sharePlan.audience !== 'share') throw namedError('NotSharePlan', 'The poster is made from the share film only')
  if (typeof document === 'undefined') throw new Error('renderPoster: no document')
  const canvas = document.createElement('canvas')
  canvas.width = POSTER.width
  canvas.height = POSTER.height
  try {
    const ctx = canvas.getContext ? canvas.getContext('2d') : null
    if (!ctx) throw new Error('renderPoster: no 2D canvas')
    let failure = null
    drawFilm(ctx, sharePlan.total - 0.001, { ...prep, plan: sharePlan }, POSTER.scale, (beatId, error) => {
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
