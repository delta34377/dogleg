// Round photos for the photos part ("My year in photos", beats/photos.js).
//
// A round's photo is a public URL in the project's round-photos bucket
// (normalizeWrap keeps no other), often a phone camera JPEG of 3000-6000 px
// and about 4 MB. The film never keeps one at full size: each is decoded
// once, drawn into a small canvas (its long side at most `maxPx`: 720 for
// the big print, 480 for the small ones, enough at the video's x3) and the
// full-size picture is let go at once. Two load at a time (a 24 MP photo is
// about 96 MB while it decodes; nine at once would be near a gigabyte on a
// phone), each with its own time limit; one that fails or is late is left
// out (the part then has fewer photos, or none under 3).
//
// Upright photos: an <img> draws with its EXIF orientation applied in every
// browser the film runs on (CSS image-orientation: from-image is the default
// since Safari 13.1 and Chrome 81, and drawImage follows it), so a photo
// taken with the phone on its side comes out upright. (createImageBitmap's
// imageOrientation default changed across versions: not used.)
//
// As utils/roundShareImage.js loadImage: crossOrigin 'anonymous' (storage
// sends CORS headers, so the canvas stays exportable), a timer, onload /
// onerror, never throws.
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

export const PHOTO_TIMEOUT_MS = 4000
export const PHOTOS_BUDGET_MS = 5000
export const BIG_PX = 720
export const SMALL_PX = 480
const CONCURRENCY = 2

// url -> { maxPx, promise, value }: value is the shrunk photo once loaded
// (undefined while loading), shared by the app film and the share film
const cache = new Map()
const queue = []
let running = 0
let generation = 0

function loadImg(src, timeoutMs) {
  return new Promise((resolve) => {
    let timer = null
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
        img.onload = null
        img.onerror = null
        resolve(value)
      }
      timer = setTimeout(() => {
        // late: stop the download and leave it out
        try { img.src = '' } catch { /* gone */ }
        finish(null)
      }, timeoutMs)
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
      resolve(null)
    }
  })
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

function jobDone() {
  running -= 1
  pump()
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const job = queue.shift()
    running += 1
    job().finally(jobDone)
  }
}

// One photo, decoded once and shrunk: a promise of { canvas, w, h } or null
// (failed or late). A failure is not remembered: the next film tries again
export function loadPhoto(url, { maxPx = SMALL_PX, timeoutMs = PHOTO_TIMEOUT_MS } = {}) {
  if (typeof url !== 'string' || !url) return Promise.resolve(null)
  const had = cache.get(url)
  if (had && had.maxPx >= maxPx) return had.promise
  const gen = generation
  const entry = { maxPx, value: undefined, promise: null }
  entry.promise = new Promise((resolve) => {
    // (a film closed while this waited its turn: no download at all)
    queue.push(() => (gen !== generation ? Promise.resolve(null) : loadImg(url, timeoutMs)).then((img) => {
      if (!img || gen !== generation) return null
      try {
        return shrink(img, maxPx)
      } catch {
        return null
      } finally {
        // let the full-size picture go
        try { img.src = '' } catch { /* gone */ }
      }
    }).then((value) => {
      entry.value = value
      if (!value && cache.get(url) === entry) cache.delete(url)
      resolve(value)
    }))
    pump()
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
// deadline leaves the rest of preparing its time)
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
  // (one still loading is left out here; it goes on loading, for the
  // share film's prepare a moment later)
  return (items || []).map((it) => (it && got.get(it.url)) || null)
}

// Free every photo (FilmView, when the film closes; YearRecap, when the
// page closes): their canvases are emptied, a load waiting its turn never
// starts and one running is dropped when it finishes
export function releasePhotos() {
  generation += 1
  cache.forEach((entry) => {
    const v = entry.value
    if (v && v.canvas) {
      v.canvas.width = 0
      v.canvas.height = 0
    }
  })
  cache.clear()
}
