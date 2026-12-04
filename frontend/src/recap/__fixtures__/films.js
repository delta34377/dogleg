// Test helpers: a persona's film, plans and prep in one call.

import { PERSONAS, YEAR, loadPersona } from './personas'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap } from '../normalizeWrap'
import { buildFilmData } from '../derive'
import { forAudience } from '../audience'
import { planFilm } from '../plan'
import { prepareFilm } from '../film/prepare'
import { createLayerCache } from '../film/layers'
import { DEFAULT_TOGGLES } from '../contracts'
import { createRecordingCtx, textsWithFonts } from './recordingCtx'
import { drawFilm } from '../film/drawFilm'

export const TEST_FONTS = Object.freeze({ display: 'TestSerif', sans: 'TestSans' })

export const filmOf = (id) => buildFilmData(loadPersona(id))

export function audienceFilm(id, audience = 'app', toggles = DEFAULT_TOGGLES) {
  return forAudience(filmOf(id), audience, toggles)
}

export function planOf(id, audience = 'app', toggles = DEFAULT_TOGGLES, opts = {}) {
  return planFilm(audienceFilm(id, audience, toggles), { audience, ...opts })
}

export async function prepOf(plan, extra = {}) {
  return prepareFilm(plan, { fonts: TEST_FONTS, logo: null, layers: createLayerCache(3), ...extra })
}

// Every combination of the three share switches
export const ALL_TOGGLES = [true, false].flatMap((courseNames) => [true, false].flatMap((map) => [true, false].map((handicap) => ({ courseNames, map, handicap }))))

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
// the app film.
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

// Read a frame's narrow bars back into strokes. B2 used to draw a
// hole-by-hole round as one bar per hole (`strokes * p - min(0.35p, 0.6)`
// wide), and the end card had a season print; neither does now (B2 draws
// one block per round, its total), but the privacy test still reads back
// every narrow bar on B2's still and the poster, in case one returns.
// Returns the decoded stroke run as 'a,b,c,...' (what a viewer could
// measure off a video frame or the poster).
export function decodeBars(widths) {
  const ws = widths.filter((w) => w > 0.3)
  const distinct = [...new Set(ws.map((w) => w.toFixed(2)))].map(Number).sort((a, b) => a - b)
  const diffs = []
  for (let i = 1; i < distinct.length; i++) diffs.push(distinct[i] - distinct[i - 1])
  const steps = diffs.filter((d) => d > 0.05)
  if (!steps.length) return ''
  const p = Math.min(...steps)
  const c = Math.min(0.35 * p, 0.6)
  return ws.map((w) => Math.round((w + c) / p)).join(',')
}
