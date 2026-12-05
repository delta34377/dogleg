// The film's display face and assets (SPEC 3.2, "Daylight" look).
//
// Outfit ExtraBold 800 (latin, OFL-1.1, from @fontsource/outfit 5.3.0
// files/outfit-latin-800-normal.woff2, 14 KB; licence in fonts/OFL.txt) is
// imported from src, so CRA hashes it into /static/media and the service
// worker precaches it. It is registered as "Dogleg Display" at weight 800.
// loadFilmFonts never gates on document.fonts.check() (true before the face
// is even registered): it waits for the face itself, at most 3 s, and falls
// back to the system sans (drawn at the same weight).
//
// The dog (art/dogleg-dog.png: public/icon-512.png cut out of its white
// square, 400 px, 25 KB) is imported from src the same way. It is the
// film's `logo`: the cover and the end card draw it; null on failure.
//
// loadFilmAssets is started by the page as it opens (YearRecap, through
// FilmView warmFilmAssets), while the year's data loads, and FilmView's own
// call gets the same promise: one load, kept once it has both the face and
// the dog. One that fell back (the face or the dog failed or was late) is
// not kept: the next call tries again, as each film did before.

import displayFontUrl from './fonts/Outfit-ExtraBold.woff2'
import dogUrl from './art/dogleg-dog.png'
import { DISPLAY_FALLBACK, DISPLAY_FAMILY, DISPLAY_STACK, DISPLAY_WEIGHT, SANS_STACK } from './theme'

export const ASSET_TIMEOUT_MS = 3000
export const DOG_URL = dogUrl
const FALLBACK = Object.freeze({ display: DISPLAY_FALLBACK, sans: SANS_STACK })

function race(promise, ms) {
  let timer = null
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), ms) })
  return Promise.race([Promise.resolve(promise).then(() => 'ok', () => 'error'), timeout])
    .finally(() => clearTimeout(timer))
}

let face = null

export async function loadFilmFonts({ timeoutMs = ASSET_TIMEOUT_MS } = {}) {
  try {
    if (typeof FontFace !== 'function' || typeof document === 'undefined' || !document.fonts) return { ...FALLBACK }
    if (!face || face.status === 'error') {
      face = new FontFace(DISPLAY_FAMILY, `url(${displayFontUrl}) format("woff2")`, { weight: String(DISPLAY_WEIGHT), style: 'normal' })
      document.fonts.add(face)
    }
    if (face.status !== 'loaded') {
      const loaded = await race(face.load(), timeoutMs)
      if (loaded !== 'ok') return { ...FALLBACK }
    }
    const ready = await race(document.fonts.load(`${DISPLAY_WEIGHT} 64px "${DISPLAY_FAMILY}"`), timeoutMs)
    if (ready !== 'ok') return { ...FALLBACK }
    return { display: DISPLAY_STACK, sans: SANS_STACK }
  } catch {
    return { ...FALLBACK }
  }
}

// An image for the canvas; null on failure
export function loadImage(src, { timeoutMs = ASSET_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    try {
      if (typeof Image !== 'function') { resolve(null); return }
      const img = new Image()
      let done = false
      const finish = (value) => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => finish(null), timeoutMs)
      img.onload = () => finish(img)
      img.onerror = () => finish(null)
      img.src = src
    } catch {
      resolve(null)
    }
  })
}

// The promise of { fonts, logo }: while it loads, and once it has both
let assets = null

// The film's fonts and the dog, { fonts, logo }; never rejects. Every call
// while one is loading, or after one got both, shares it (timeoutMs is the
// first call's)
export function loadFilmAssets({ timeoutMs = ASSET_TIMEOUT_MS } = {}) {
  if (assets) return assets
  const loading = Promise.all([
    loadFilmFonts({ timeoutMs }),
    loadImage(dogUrl, { timeoutMs }),
  ]).then(([fonts, logo]) => {
    // (a fallback is not kept: the next film tries again)
    if ((fonts.display !== DISPLAY_STACK || !logo) && assets === loading) assets = null
    return { fonts, logo }
  }, () => {
    if (assets === loading) assets = null
    return { fonts: { ...FALLBACK }, logo: null }
  })
  assets = loading
  return loading
}
