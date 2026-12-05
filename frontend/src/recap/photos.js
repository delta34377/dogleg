// The photos part, "My year in photos": which of the year's round photos it
// shows, and its clock. Pure (plan.js plans the part from these; the
// scrapbook page itself is film/beats/photos.js).
//
// The film it is planned from decides which photos may show at all: the
// golfer's own film has every round's photo; the share film (audience.js)
// has only photos of rounds that aren't private, and none with the Photos
// switch off (a photo can show the course and the day: the share-safe rule).
// Nothing here reads a private round of the share film, so a private
// round's day or course can't change the shared part.

import { PHOTOS, XF } from './contracts'
import { captionPhotos } from './copy'

const r2 = (v) => Math.round(v * 1000) / 1000

// A round whose photo may show: a photo URL and a day (every shared round
// with a photo has one: only private rounds lose their day there)
const usable = (r) => !!r && typeof r.photo === 'string' && r.photo !== '' && typeof r.on === 'string'

const dayNo = (on) => Math.round(Date.parse(`${on}T00:00:00Z`) / 86400000)
const byDate = (a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)

// How good a round was, to pick a month's photo: to par when its par is
// known, else strokes per 18 holes over 72 (so a nine and an 18 compare)
const rankOf = (r) => {
  if (Number.isInteger(r.par) && r.par > 0) return r.score - r.par
  if (Number.isInteger(r.holes) && r.holes > 0) return (r.score * 18) / r.holes - 72
  return r.score - 72
}

// The film's photos: { rounds (usable, oldest first), bestId (the best
// round's, when it has a photo) }, or null under PHOTOS.min (no part)
export function photoPool(film) {
  if (!film || film.lite) return null
  const rounds = (film.rounds || []).filter(usable).sort(byDate)
  if (rounds.length < PHOTOS.min) return null
  const hero = film.best?.hero || null
  const bestId = hero && usable(hero) && rounds.some((r) => r.id === hero.id) ? hero.id : null
  return { rounds, bestId }
}

// The photos the part shows, oldest first, at most `max`:
// 1. the best round's photo, when it has one;
// 2. one photo per month, the months spread over the year: each next month
//    the farthest from the months already in (on a tie the one with the
//    bigger room on both sides, then the earlier), each month's photo its
//    best round (on a tie the later);
// 3. with room left, more photos from the longest stretches between them
//    (each next one the farthest in days from the photos in, on a tie the
//    earlier).
// null under PHOTOS.min.
export function pickPhotos(pool, { max = PHOTOS.max } = {}) {
  if (!pool || pool.rounds.length < PHOTOS.min) return null
  const limit = Math.max(PHOTOS.min, Math.min(PHOTOS.max, max))
  const best = pool.bestId ? pool.rounds.find((r) => r.id === pool.bestId) || null : null
  const chosen = best ? [best] : []
  const months = new Map()
  pool.rounds
    .filter((r) => r !== best)
    .sort((a, b) => (rankOf(a) - rankOf(b)) || -byDate(a, b))
    .forEach((r) => {
      if (!months.has(r.month)) months.set(r.month, [])
      months.get(r.month).push(r)
    })
  const used = new Set(chosen.map((r) => r.month))
  while (chosen.length < limit) {
    const open = [...months.keys()].filter((m) => !used.has(m) && months.get(m).length).sort((a, b) => a - b)
    if (!open.length) break
    let pick = open[0]
    if (used.size) {
      const marks = [...used].sort((a, b) => a - b)
      let far = -1
      let room = -1
      for (const m of open) {
        const near = Math.min(...marks.map((u) => Math.abs(m - u)))
        const left = marks.filter((u) => u < m)
        const right = marks.filter((u) => u > m)
        const span = (left.length ? m - left[left.length - 1] : 12) + (right.length ? right[0] - m : 12)
        if (near > far || (near === far && span > room)) {
          far = near
          room = span
          pick = m
        }
      }
    }
    chosen.push(months.get(pick).shift())
    used.add(pick)
  }
  while (chosen.length < limit) {
    const rest = [...months.values()].flat().sort(byDate)
    if (!rest.length) break
    let pick = rest[0]
    let far = -1
    for (const r of rest) {
      const d = Math.min(...chosen.map((c) => Math.abs(dayNo(r.on) - dayNo(c.on))))
      if (d > far) {
        far = d
        pick = r
      }
    }
    chosen.push(pick)
    const list = months.get(pick.month)
    list.splice(list.indexOf(pick), 1)
  }
  return chosen.length >= PHOTOS.min ? chosen.sort(byDate) : null
}

// The part's caption, from the photos it shows (items: the plan's
// data.items, or the ones that loaded, each with its `monthName`) and the
// best round's line when its photo is the big print (data.best, or null)
export function photosCaption(items, best) {
  const list = Array.isArray(items) ? items : []
  return captionPhotos(list.length, list[0]?.monthName || null, list[list.length - 1]?.monthName || null,
    best ? { label: best.label, score: best.score, dateLong: best.dateLong || null } : null)
}

// The part's clock (founder's judges, 2026-12-04: the prints land about
// 0.2 s apart so each one registers, the middle of the page stays empty for
// a moment before the big print drops on; review of the photos part, round
// 1: nothing moves until the cross-fade into the part is over, as in every
// other part, and the finished page holds still 2.3 s, the longest of the
// film's middle parts' finished screens after the birdies). Founder,
// 2026-12-04 ("Why only 5 photos?"): with the best-ball card gone every
// film has room for this whole page, up to 9 photos (plan.js fitPhotos);
// the shorter, quicker page for a full film is gone with the need for it.
//   start    the first small print starts coming in (XF: the part before
//            has faded out; the title comes in with it)
//   step     the next one starts this much later
//   fly      each small print's flight
//   pause    from the last small print landing to the big one starting
//   heroFly  the big print's drop
//   finish   the score and the flag sticker after it lands (best round only)
//   hold     the finished page, still, before the cross-fade
export const PHOTO_PACE = Object.freeze({ start: XF, step: 0.22, fly: 0.36, pause: 0.2, heroFly: 0.38, finish: 0.34, hold: 2.3 })
export const NO_SCORE_FINISH = 0.1

// The clock of n prints (the big one in the middle last, the others one
// after another before it). `scored`: the big print is the best round's
// (its score and the flag sticker come after it lands)
export function photosTiming(n, scored = true) {
  const p = PHOTO_PACE
  const small = Math.max(0, n - 1)
  const lastLand = small > 0 ? p.start + p.step * (small - 1) + p.fly : p.start
  const heroAt = lastLand + (small > 0 ? p.pause : 0)
  const heroLand = heroAt + p.heroFly
  const settle = heroLand + (scored ? p.finish : NO_SCORE_FINISH)
  const dur = Math.ceil((settle + p.hold + XF) * 20 - 1e-6) / 20
  return {
    start: p.start, step: p.step, fly: p.fly, pause: p.pause, heroFly: p.heroFly, finish: p.finish,
    heroAt: r2(heroAt), heroLand: r2(heroLand), settle: r2(settle), hold: p.hold, dur: r2(dur),
  }
}
