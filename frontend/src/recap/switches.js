// withSwitches(film, toggles) -> FilmData
// listSwitches(film) -> { courseNames, map, handicap, photos }
//
// ONE FILM (founder, 2026-12-05: "No one's video should be different from
// what they see"). What the golfer watches in the app is exactly what the
// video and the poster show: one plan, made from the film's data and the
// golfer's four end-screen switches. planFilm (plan.js) applies the
// switches itself, so no plan is ever made without them; the player plays
// that plan, renderPoster draws its last frame and exportFilm encodes it.
// Private rounds are in it like any other round.
//
// What each switch takes off, everywhere in the film:
// - Course names off: every course and club name and short name is null
//   (the rounds, the best round, the clubs, the birdie cells, the pars rows,
//   the map's pins and stops); a birdie cell also loses its month (SPEC
//   2.5: every cell shows its hole number only); the map keeps its pins and
//   replay but has no labels, no dated captions and no end line.
// - Map off: no map.
// - Your handicap off: no handicap part and no HANDICAP cell (kind null).
// - Photos off: no round has a photo, so there is no photos part.
//
// Never in any film, whatever the switches: other golfers (FilmData never
// copies them, derive.js), rounds a moderator hid or that were deleted (the
// SQL never returns them), and the to-par past +9 on an 18 or +5 on a nine
// (derive.js toParFor).

import { DEFAULT_TOGGLES } from './contracts'
import { photoPool } from './photos'

// The four switches, each on unless it is false
export const cleanToggles = (t) => ({
  courseNames: t?.courseNames !== false,
  map: t?.map !== false,
  handicap: t?.handicap !== false,
  photos: t?.photos !== false,
})

const NO_NAMES = Object.freeze({ courseName: null, clubName: null, displayName: null, clubShort: null })

// The film as the switches leave it. Pure; with the same switches again it
// gives the same film (withSwitches(withSwitches(f, t), t) equals
// withSwitches(f, t)), and with every switch on it is the film's own data
// (plus `toggles`).
export function withSwitches(film, toggles = DEFAULT_TOGGLES) {
  if (!film) return film
  const t = cleanToggles(toggles)
  const names = t.courseNames
  const round = (r) => ({ ...r, ...(names ? null : NO_NAMES), ...(t.photos ? null : { photo: null }) })
  const rounds = (film.rounds || []).map(round)
  const byId = new Map(rounds.map((r) => [r.id, r]))
  // (the lite film's best round is v1's, not one of its rounds)
  const best = film.best && film.best.hero
    ? { ...film.best, hero: byId.get(film.best.hero.id) || round(film.best.hero) }
    : film.best
  const holes = names ? film.holes : {
    ...film.holes,
    underPar: film.holes.underPar.map((h) => ({ ...h, clubShort: null, month: null })),
    parsRows: film.holes.parsRows.map((p) => ({ ...p, label: null })),
  }
  const clubs = names ? film.clubs : film.clubs.map((c) => ({ ...c, name: null, short: null }))
  let map = t.map ? film.map : null
  if (map && !names) {
    map = {
      ...map,
      pins: map.pins.map((p) => ({ ...p, short: null })),
      stops: map.stops.map((s) => ({ ...s, short: null })),
      captions: false,
      labels: false,
      farthest: null,
      within25: null,
    }
  }
  const handicap = t.handicap ? film.handicap : { ...film.handicap, kind: null, chart: false, showLow: false }
  return { ...film, rounds, best, holes, clubs, map, handicap, toggles: t }
}

// Which switches the end screen lists: the ones that would change the film,
// read with every switch on (switching one off never hides it). "Course
// names" only when the film has a name to take off, and never on the lite
// film: it makes no video, and its poster (the end card) has no names, so
// the switch would change nothing that can be sent. "Photos" only when the
// film has the photos part's PHOTOS.min photos (a photo that then fails to
// load can still leave the part out: FilmView unlists it then).
export function listSwitches(film) {
  if (!film) return { courseNames: false, map: false, handicap: false, photos: false }
  const hasName = (film.rounds || []).some((r) => r.courseName || r.clubName)
    || (film.clubs || []).some((c) => c.name)
    || !!(film.best?.hero && (film.best.hero.courseName || film.best.hero.clubName))
    || (film.holes?.underPar || []).some((h) => h.clubShort)
    || !!film.map?.pins?.some((p) => p.short)
  return {
    courseNames: !film.lite && hasName,
    map: film.map != null,
    handicap: film.handicap?.kind != null,
    photos: !film.lite && photoPool(film) !== null,
  }
}

export default withSwitches
