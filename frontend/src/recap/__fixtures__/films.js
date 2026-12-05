// Test helpers: a persona's film, plans and prep in one call.

import { PERSONAS, YEAR, loadPersona } from './personas'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'
import { buildFilmData } from '../derive'
import { planFilm } from '../plan'
import { prepareFilm } from '../film/prepare'
import { createLayerCache } from '../film/layers'
import { DEFAULT_TOGGLES } from '../contracts'
import { createRecordingCtx, textsWithFonts } from './recordingCtx'
import { drawFilm } from '../film/drawFilm'

export const TEST_FONTS = Object.freeze({ display: 'TestSerif', sans: 'TestSans' })

export const filmOf = (id) => buildFilmData(loadPersona(id))

// The persona's one film, with these switches (all on by default)
export function planOf(id, toggles = DEFAULT_TOGGLES, opts = {}) {
  return planFilm(filmOf(id), { toggles, ...opts })
}

export async function prepOf(plan, extra = {}) {
  return prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: createLayerCache(3), ...extra })
}

// Every combination of the four switches (16)
export const ALL_TOGGLES = [true, false].flatMap((courseNames) => [true, false].flatMap((map) => [true, false]
  .flatMap((handicap) => [true, false].map((photos) => ({ courseNames, map, handicap, photos })))))

// Draw a prep's plan every `step` seconds on one recording ctx; returns
// every fillText (with its font and time) and every beat error
export function drawAll(prep, { step = 0.25, scale = 1 } = {}) {
  const ctx = createRecordingCtx()
  const texts = []
  const errors = []
  const calls = new Set()
  const total = prep.plan.total
  for (let i = 0; i * step <= total + 1e-9; i++) {
    const t = Math.min(i * step, total)
    ctx.__log.length = 0
    drawFilm(ctx, t, prep, scale, (id, e) => errors.push({ id, t, message: e && e.message }))
    for (const x of textsWithFonts(ctx)) texts.push({ ...x, t })
    for (const e of ctx.__log) calls.add(e[0])
  }
  return { texts, errors, calls }
}

// A persona with some rounds made private (mutate(raw) flips round.private
// on the raw get_year_wrap JSON); the clubs' and courses' public_rounds and
// private_only are recomputed so the aggregates match the rounds. Returns
// the film data.
export function privateVariant(id, mutate) {
  const p = PERSONAS[id]
  const raw = JSON.parse(JSON.stringify(p.raw))
  mutate(raw)
  const w = raw.wrap
  for (const list of [w.clubs, w.courses]) {
    const key = list === w.clubs ? 'club_key' : 'course_key'
    for (const c of list) {
      const rs = w.rounds.filter((r) => r[key] === c[key])
      c.public_rounds = rs.filter((r) => !r.private).length
      c.private_only = rs.length > 0 && c.public_rounds === 0
    }
  }
  return buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
}
