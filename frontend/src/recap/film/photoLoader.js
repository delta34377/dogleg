// Round photos for the photos part ("My year in photos", beats/photos.js).
//
// A round's photo is a public URL in the project's round-photos bucket
// (normalizeWrap keeps no other), often a phone camera JPEG of 3000-6000 px
// and about 4 MB. The film asks storage's image service for a film-sized
// copy instead (filmSizedUrl: the same object under
// /storage/v1/render/image/public/, at most FILM_PX on its long side, about
// 30-90 KB instead of 4 MB; its EXIF orientation applied and its metadata
// stripped). One size for every print, so the same photo is never resized
// twice. These are small, so they all load at once. One that fails or is
// late falls back to the original full-size photo; those load two at a
// time (a 24 MP photo is about 96 MB while it decodes; nine at once would
// be near a gigabyte on a phone), and a full-size download's slot is free
// as soon as it has decoded, so the next one starts while it is shrunk.
// Every photo, film-sized or not, is then drawn into a small canvas of its
// own (its long side at most `maxPx`: 720 for the big print, 480 for the
// small ones, enough at the video's x3) and the picture itself is let go
// at once. Each request has its own time limit; a photo whose film-sized
// copy and original both fail or are late is left out (the part then has
// fewer photos, or none under 3). The film-sized copy's limit is the
// shorter (FILM_SIZED_TIMEOUT_MS): it is about 50 KB and comes in well
// under a second, so one that hasn't come by then is stuck (the image
// service stalling), and its original still has time to load within the
// photos' 5 s budget (review of the faster start: with the original asked
// for only after 4 s, a stalled service started the film later than
// before film-sized copies, and lost its photos part on a phone).
//
// Upright photos: the image service turns the film-sized copy upright. An
// original (the fallback) is drawn with its EXIF orientation applied in
// every browser the film runs on (CSS image-orientation: from-image is the
// default since Safari 13.1 and Chrome 81, and drawImage follows it).
// (createImageBitmap's imageOrientation default changed across versions:
// not used.)
//
// As utils/roundShareImage.js loadImage: crossOrigin 'anonymous' (storage
// and its image service send CORS headers, so the canvas stays exportable),
// a timer, onload / onerror, never throws.
//
// The page starts the downloads as soon as the year's data is there
// (warmPhotos, from YearRecap and FilmView), so they are usually ready
// before the film's 8 s preparing limit starts; prepare (loadPhotos) waits
// at most PHOTOS_BUDGET_MS for them, and never past the `deadline` FilmView
// gives it (the time left in that limit, less what the rest of preparing
// needs: slow fonts plus slow photos must never send the golfer to the v1
// story; review of the photos part, round 1). FilmView frees them all when
// the film closes, and YearRecap when the page closes, even if no film was
// shown (releasePhotos).

import { photoBase, photoUrlOf } from '../normalizeWrap'

export const PHOTO_TIMEOUT_MS = 4000
export const FILM_SIZED_TIMEOUT_MS = 2500
export const PHOTOS_BUDGET_MS = 5000
export const BIG_PX = 720
export const SMALL_PX = 480
// The film-sized copy: one size for every print (the big one's)
export const FILM_PX = BIG_PX
const FILM_QUALITY = 80
// Full-size originals (the fallback) decoding at once
const FULL_SIZE_AT_ONCE = 2

const OBJECT_PATH = '/storage/v1/object/public/'
const RENDER_PATH = '/storage/v1/render/image/public/'
// (the film's parameters for the image service: any of the same name
// already in the object URL's query give way to them)
const SIZE_PARAMS = ['width', 'height', 'resize', 'quality']

// url -> { maxPx, promise, value }: value is the shrunk photo once loaded
// (undefined while loading), shared by every prepare of the film (a switch
// or a dropped part makes it again)
const cache = new Map()
// the full-size downloads waiting for a slot
const queue = []
let running = 0
let generation = 0
// how to stop each download under way (releasePhotos)
const open = new Set()

const paramName = (part) => {
  const name = part.split('=')[0]
  try {
    return decodeURIComponent(name).toLowerCase()
  } catch {
    return name.toLowerCase()
  }
}

// The film-sized copy of a round photo: the same object from storage's
// image service, inside FILM_PX x FILM_PX (both sides, or the service
// crops), any query the object URL has kept. Only for the project's own
// round photos (normalizeWrap photoUrlOf): null for any other URL, which
// then loads as it is
export function filmSizedUrl(url) {
  const base = photoBase()
  if (typeof url !== 'string' || !base || photoUrlOf(url) !== url) return null
  const at = url.indexOf('?')
  const path = at < 0 ? url : url.slice(0, at)
  const query = at < 0 ? '' : url.slice(at + 1)
  // (photoBase is the bare origin, then OBJECT_PATH: the first match is it)
  const renderBase = base.replace(OBJECT_PATH, RENDER_PATH)
  if (renderBase === base || !path.startsWith(base)) return null
  const kept = query.split('&').filter((part) => part && !SIZE_PARAMS.includes(paramName(part)))
  const size = [`width=${FILM_PX}`, `height=${FILM_PX}`, 'resize=contain', `quality=${FILM_QUALITY}`]
  return `${renderBase}${path.slice(base.length)}?${[...kept, ...size].join('&')}`
}

function loadImg(src, timeoutMs) {
  return new Promise((resolve) => {
    let timer = null
    let cancel = null
    try {
      if (typeof Image !== 'function') {
        resolve(null)
        return
      }
      const img = new Image()
      let done = false
      const finish = (value) => {
        if (done) return
        done = true
        clearTimeout(timer)
        open.delete(stop)
        img.onload = null
        img.onerror = null
        resolve(value)
      }
      // late, or the film closed: stop the download and leave it out
      const stop = () => {
        letGo(img)
        finish(null)
      }
      cancel = stop
      open.add(stop)
      timer = setTimeout(stop, timeoutMs)
      img.crossOrigin = 'anonymous'
      img.decoding = 'async'
      img.onload = () => {
        const ready = typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve()
        ready.then(() => finish(img))
      }
      img.onerror = () => finish(null)
      img.src = src
    } catch {
      clearTimeout(timer)
      open.delete(cancel)
      resolve(null)
    }
  })
}

function letGo(img) {
  try { img.src = '' } catch { /* gone */ }
}

// The photo, its long side at most maxPx, on a canvas of its own (two steps
// for a big photo: to twice the size, then to size, so it stays smooth)
export function shrink(img, maxPx) {
  const w0 = img.naturalWidth || img.width
  const h0 = img.naturalHeight || img.height
  if (!(w0 > 0 && h0 > 0) || typeof document === 'undefined') return null
  const draw = (src, w, h) => {
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w))
    c.height = Math.max(1, Math.round(h))
    const cx = c.getContext('2d')
    if (!cx) throw new Error('no 2D canvas')
    cx.imageSmoothingEnabled = true
    cx.imageSmoothingQuality = 'high'
    cx.drawImage(src, 0, 0, c.width, c.height)
    return c
  }
  const long = Math.max(w0, h0)
  const k = Math.min(1, maxPx / long)
  let mid = null
  try {
    if (long > maxPx * 2) mid = draw(img, (w0 * 2 * maxPx) / long, (h0 * 2 * maxPx) / long)
    const out = draw(mid || img, w0 * k, h0 * k)
    return { canvas: out, w: out.width, h: out.height }
  } finally {
    if (mid) {
      mid.width = 0
      mid.height = 0
    }
  }
}

function pump() {
  while (running < FULL_SIZE_AT_ONCE && queue.length) {
    const job = queue.shift()
    running += 1
    job()
  }
}

// A full-size original, downloaded and decoded in one of the
// FULL_SIZE_AT_ONCE slots. The slot is given back as soon as the picture
// has decoded (or failed), before anyone shrinks it, so the next download
// is already under way while it is shrunk. (A film closed while this
// waited its turn: no download at all)
function loadFullSize(url, timeoutMs, gen) {
  return new Promise((resolve) => {
    queue.push(() => {
      const load = gen !== generation ? Promise.resolve(null) : loadImg(url, timeoutMs)
      load.then((img) => img, () => null).then((img) => {
        running -= 1
        pump()
        resolve(img)
      })
    })
    pump()
  })
}

// One photo, decoded once and shrunk: a promise of { canvas, w, h } or null
// (failed or late). The film-sized copy first (no queue; its time limit at
// most FILM_SIZED_TIMEOUT_MS), then the original (two at a time). A failure
// is not remembered: the next film tries again
export function loadPhoto(url, { maxPx = SMALL_PX, timeoutMs = PHOTO_TIMEOUT_MS, sizedTimeoutMs = FILM_SIZED_TIMEOUT_MS } = {}) {
  if (typeof url !== 'string' || !url) return Promise.resolve(null)
  const had = cache.get(url)
  if (had && had.maxPx >= maxPx) return had.promise
  const gen = generation
  const entry = { maxPx, value: undefined, promise: null }
  const small = filmSizedUrl(url)
  entry.promise = (small ? loadImg(small, Math.min(timeoutMs, sizedTimeoutMs)) : Promise.resolve(null))
    .then((img) => {
      if (img || gen !== generation) return img
      // no film-sized copy (any other URL), or it failed or was late
      return loadFullSize(url, timeoutMs, gen)
    })
    .then((img) => {
      if (!img) return null
      try {
        return gen !== generation ? null : shrink(img, maxPx)
      } catch {
        return null
      } finally {
        // let the downloaded picture go
        letGo(img)
      }
    })
    .then((value) => {
      entry.value = value
      if (!value && cache.get(url) === entry) cache.delete(url)
      return value
    })
  cache.set(url, entry)
  return entry.promise
}

// The order and sizes the part's photos load in: the big print's first (the
// best round's, else the middle one: so a slow line doesn't lose the one
// that carries the score), then the others oldest first. items: the photos
// part's data.items ({ url, best })
export function photoRequests(items) {
  const list = Array.isArray(items) ? items.filter((it) => it && it.url) : []
  if (!list.length) return []
  let big = list.findIndex((it) => it.best)
  if (big < 0) big = Math.floor((list.length - 1) / 2)
  return [list[big], ...list.filter((_, i) => i !== big)].map((it, i) => ({ url: it.url, maxPx: i === 0 ? BIG_PX : SMALL_PX }))
}

// Start loading (nothing waits for them)
export function warmPhotos(items) {
  for (const r of photoRequests(items)) loadPhoto(r.url, { maxPx: r.maxPx }).catch(() => {})
}

// How long prepare may still wait for photos: budgetMs, and never past
// `deadline` (a Date.now() time; none: no limit but budgetMs)
export function photoWaitMs(budgetMs = PHOTOS_BUDGET_MS, deadline = null) {
  const budget = Math.max(0, Number.isFinite(budgetMs) ? budgetMs : PHOTOS_BUDGET_MS)
  return Number.isFinite(deadline) ? Math.max(0, Math.min(budget, deadline - Date.now())) : budget
}

// The part's photos, each { canvas, w, h } or null, in the order of
// `items`: whatever has loaded within photoWaitMs(budgetMs, deadline) (the
// film's whole prepare is capped at 8 s, FilmView PREPARE_CAP_MS, and a
// late photo must never send the golfer to the v1 story: FilmView's
// deadline leaves the rest of preparing its time). A film-sized copy that
// is late and an original after it still count only if they come within
// that wait
export async function loadPhotos(items, { budgetMs = PHOTOS_BUDGET_MS, timeoutMs = PHOTO_TIMEOUT_MS, deadline = null } = {}) {
  const wait = photoWaitMs(budgetMs, deadline)
  const reqs = photoRequests(items)
  const got = new Map()
  const all = reqs.map((r) => loadPhoto(r.url, { maxPx: r.maxPx, timeoutMs }).then((v) => {
    got.set(r.url, v || null)
  }))
  let timer = null
  await Promise.race([
    Promise.all(all),
    new Promise((resolve) => { timer = setTimeout(resolve, wait) }),
  ])
  clearTimeout(timer)
  // (one still loading is left out here; it goes on loading, for a later
  // prepare of the film)
  return (items || []).map((it) => (it && got.get(it.url)) || null)
}

// Free every photo (FilmView, when the film closes; YearRecap, when the
// page closes): their canvases are emptied, every download under way is
// stopped (its slot free at once) and a full-size load waiting its turn
// never starts
export function releasePhotos() {
  generation += 1
  ;[...open].forEach((stop) => stop())
  cache.forEach((entry) => {
    const v = entry.value
    if (v && v.canvas) {
      v.canvas.width = 0
      v.canvas.height = 0
    }
  })
  cache.clear()
}
