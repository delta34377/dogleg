// Test helpers for the photos part ("My year in photos"): persona years
// with round photos, and photos that "load" without a network.

import { PERSONAS, YEAR } from './personas'
import { normalizeRecap } from '../../services/recapService'
import { normalizeWrap, photoBase } from '../normalizeWrap'
import { buildFilmData } from '../derive'

// A round photo URL in the project's own bucket (normalizeWrap keeps no other)
export const photoUrl = (name) => `${photoBase()}u-test/${name}.jpg`

// A persona's raw get_year_wrap JSON with a photo on its rounds: every
// round's (default), or those `pick(round, i)` says; `mutate(raw)` runs
// last (make rounds private, move their days)
export function rawWithPhotos(id, { pick = () => true, mutate = null } = {}) {
  const p = PERSONAS[id]
  const raw = JSON.parse(JSON.stringify(p.raw))
  if (raw.wrap) {
    raw.wrap.rounds.forEach((r, i) => {
      if (pick(r, i)) r.photo = photoUrl(`p${String(i).padStart(3, '0')}`)
    })
  }
  if (mutate) mutate(raw)
  return raw
}

// The same raw without any photo (the film as it was before the part)
export function withoutPhotos(raw) {
  const x = JSON.parse(JSON.stringify(raw))
  if (x.wrap) x.wrap.rounds.forEach((r) => { delete r.photo })
  return x
}

export function filmFromRaw(raw, id = 'typical') {
  const p = PERSONAS[id]
  const copy = JSON.parse(JSON.stringify(raw))
  return buildFilmData({ recap: normalizeRecap(copy, YEAR), wrap: copy.wrap ? normalizeWrap(copy.wrap) : null, username: p.username, today: p.today })
}

// A loaded photo as photoLoader gives it ({ canvas, w, h }): a stand-in
// canvas the recording ctx draws like any other image
export const fakePhoto = (w = 480, h = 360) => ({ canvas: { width: w, height: h, fake: true }, w, h })
