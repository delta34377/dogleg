import { loadFilmAssets, loadFilmFonts } from './fonts'
import { filmSupport } from './support'
import { DISPLAY_FALLBACK, DISPLAY_STACK, SANS_STACK } from './theme'

describe('loadFilmFonts', () => {
  const realFontFace = global.FontFace
  afterEach(() => {
    global.FontFace = realFontFace
    delete document.fonts
    jest.useRealTimers()
  })

  test('falls back to the system sans without FontFace', async () => {
    delete global.FontFace
    await expect(loadFilmFonts()).resolves.toEqual({ display: DISPLAY_FALLBACK, sans: SANS_STACK })
  })

  test('registers Outfit ExtraBold as "Dogleg Display" at 800 and waits for it (never fonts.check)', async () => {
    const added = []
    const check = jest.fn(() => true)
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add: (f) => added.push(f), load: jest.fn(() => Promise.resolve([])), check } })
    global.FontFace = class {
      constructor(family, source, descriptors) {
        this.family = family
        this.source = source
        this.descriptors = descriptors
        this.status = 'unloaded'
      }

      load() {
        this.status = 'loaded'
        return Promise.resolve(this)
      }
    }
    await expect(loadFilmFonts()).resolves.toEqual({ display: DISPLAY_STACK, sans: SANS_STACK })
    expect(added[0].family).toBe('Dogleg Display')
    expect(added[0].source).toMatch(/Outfit-ExtraBold\.woff2/)
    expect(added[0].descriptors).toEqual(expect.objectContaining({ weight: '800' }))
    expect(document.fonts.load).toHaveBeenCalledWith('800 64px "Dogleg Display"')
    expect(check).not.toHaveBeenCalled()
  })

  test('a font that never arrives: the system sans after 3 s', async () => {
    jest.useFakeTimers()
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add() {}, load: () => new Promise(() => {}) } })
    global.FontFace = class {
      constructor() { this.status = 'unloaded' }

      load() { return new Promise(() => {}) }
    }
    const p = loadFilmFonts({ timeoutMs: 3000 })
    jest.advanceTimersByTime(3001)
    await expect(p).resolves.toEqual({ display: DISPLAY_FALLBACK, sans: SANS_STACK })
  })

  test('assets: fonts plus the dog (null when it fails)', async () => {
    delete global.FontFace
    const RealImage = global.Image
    global.Image = class {
      set src(v) {
        this._src = v
        setTimeout(() => this.onerror && this.onerror(), 0)
      }
    }
    const assets = await loadFilmAssets({ timeoutMs: 100 })
    expect(assets).toEqual({ fonts: { display: DISPLAY_FALLBACK, sans: SANS_STACK }, logo: null })
    global.Image = RealImage
  })
})

describe('filmSupport', () => {
  test('false in jsdom (no Path2D, no FontFace)', () => {
    expect(filmSupport()).toBe(false)
  })

  test('true when canvas, Path2D, FontFace, document.fonts and rAF are all there', () => {
    const real = { Path2D: global.Path2D, FontFace: global.FontFace, getContext: HTMLCanvasElement.prototype.getContext }
    global.Path2D = function Path2D() {}
    global.FontFace = function FontFace() {}
    Object.defineProperty(document, 'fonts', { configurable: true, value: {} })
    HTMLCanvasElement.prototype.getContext = () => ({})
    expect(filmSupport()).toBe(true)
    HTMLCanvasElement.prototype.getContext = () => null
    expect(filmSupport()).toBe(false)
    global.Path2D = real.Path2D
    global.FontFace = real.FontFace
    HTMLCanvasElement.prototype.getContext = real.getContext
    delete document.fonts
  })
})
