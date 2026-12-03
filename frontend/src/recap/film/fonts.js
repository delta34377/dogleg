// The film's display face and assets (SPEC 3.2).
//
// Instrument Serif 400 (latin, OFL-1.1, from @fontsource/instrument-serif
// 5.3.0; licence in fonts/OFL.txt) is imported from src, so CRA hashes it
// into /static/media and the service worker precaches it. It is registered
// as "Dogleg Display". loadFilmFonts never gates on document.fonts.check()
// (true before the face is even registered): it waits for the face itself,
// at most 3 s, and falls back to Georgia.

import displayFontUrl from './fonts/InstrumentSerif-Regular.woff2'
import { DISPLAY_FALLBACK, DISPLAY_FAMILY, DISPLAY_STACK, SANS_STACK } from './theme'

export const ASSET_TIMEOUT_MS = 3000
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
      face = new FontFace(DISPLAY_FAMILY, `url(${displayFontUrl}) format("woff2")`, { weight: '400', style: 'normal' })
      document.fonts.add(face)
    }
    if (face.status !== 'loaded') {
      const loaded = await race(face.load(), timeoutMs)
      if (loaded !== 'ok') return { ...FALLBACK }
    }
    const ready = await race(document.fonts.load(`400 64px "${DISPLAY_FAMILY}"`), timeoutMs)
    if (ready !== 'ok') return { ...FALLBACK }
    return { display: DISPLAY_STACK, sans: SANS_STACK }
  } catch {
    return { ...FALLBACK }
  }
}

// The round "d" badge for B1 and B7 (public/logo-share.png); null on failure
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

export async function loadFilmAssets({ timeoutMs = ASSET_TIMEOUT_MS } = {}) {
  const [fonts, logo] = await Promise.all([
    loadFilmFonts({ timeoutMs }),
    loadImage('/logo-share.png', { timeoutMs }),
  ])
  return { fonts, logo }
}
