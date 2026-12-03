// prepareFilm(plan, { fonts, logo, layers }) -> Promise<FilmPrep>
//
// Runs once per plan, after loadFilmAssets(): measures text with the chosen
// fonts on a 1x1 canvas and runs each beat's prepare (geometry, fitted text,
// the map's projection). The state basemap (film/usStates.json) is loaded by
// dynamic import only when the plan has a map.
//
// A beat whose prepare throws doesn't sink the film: its id goes in
// prep.failed and validatePlan reports it, so the shell re-plans without it.
// Only a failure outside the beats (no canvas to measure with) rejects.

import { DEFAULT_FONTS } from './theme'
import { sharedLayers, releaseCanvas } from './layers'
import { BEATS } from './beats'

function measuringContext() {
  if (typeof document === 'undefined' || !document.createElement) throw new Error('prepareFilm: no document')
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext ? canvas.getContext('2d') : null
  if (!ctx) throw new Error('prepareFilm: no 2D canvas to measure text')
  return { canvas, ctx }
}

export async function loadBasemap() {
  try {
    const mod = await import('./usStates.json')
    return mod && (mod.default || mod)
  } catch {
    return null
  }
}

export async function prepareFilm(plan, { fonts = DEFAULT_FONTS, logo = null, layers = sharedLayers, basemap } = {}) {
  if (!plan || !Array.isArray(plan.beats)) throw new Error('prepareFilm: no plan')
  const { canvas, ctx } = measuringContext()
  try {
    const hasMap = plan.beats.some((b) => b.id === 'map')
    const base = hasMap ? (basemap !== undefined ? basemap : await loadBasemap()) : null
    const env = { fonts: fonts || DEFAULT_FONTS, logo: logo || null, layers, measure: ctx, basemap: base }
    const byBeat = {}
    const failed = []
    for (const beat of plan.beats) {
      const mod = BEATS[beat.id]
      if (!mod) {
        failed.push(beat.id)
        continue
      }
      try {
        byBeat[beat.id] = mod.prepare ? await mod.prepare(beat, env) : null
      } catch {
        failed.push(beat.id)
      }
    }
    return { plan, fonts: env.fonts, logo: env.logo, layers, byBeat, failed }
  } finally {
    releaseCanvas(canvas)
  }
}

export default prepareFilm
