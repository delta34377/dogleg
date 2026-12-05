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

// The page starts the assets as it opens (YearRecap, FilmView
// warmFilmAssets) and the film's own call gets the same load. (Each test
// takes a fresh copy of fonts.js: what one keeps is not the next one's)
describe('loadFilmAssets: one load for the page and the film', () => {
  const realFontFace = global.FontFace
  const RealImage = global.Image
  let faces
  let dogs
  let dogAnswers
  beforeEach(() => {
    faces = 0
    dogs = 0
    dogAnswers = 'load'
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add() {}, load: () => Promise.resolve([]) } })
    global.FontFace = class {
      constructor() {
        faces += 1
        this.status = 'unloaded'
      }

      load() {
        this.status = 'loaded'
        return Promise.resolve(this)
      }
    }
    global.Image = class {
      set src(v) {
        dogs += 1
        setTimeout(() => (dogAnswers === 'load' ? this.onload && this.onload() : this.onerror && this.onerror()), 5)
      }
    }
  })
  afterEach(() => {
    global.FontFace = realFontFace
    global.Image = RealImage
    delete document.fonts
  })
  const freshFonts = () => {
    let mod
    jest.isolateModules(() => { mod = require('./fonts') })
    return mod
  }

  test('a second call while the first loads gets the same promise: one face, one dog', async () => {
    const { loadFilmAssets: load } = freshFonts()
    const early = load()
    const film = load()
    expect(film).toBe(early)
    const assets = await film
    expect(assets.fonts).toEqual({ display: DISPLAY_STACK, sans: SANS_STACK })
    expect(assets.logo).not.toBeNull()
    expect(faces).toBe(1)
    expect(dogs).toBe(1)
  })

  test('once both are in, a later film gets them at once, with nothing loaded again', async () => {
    const { loadFilmAssets: load } = freshFonts()
    const first = await load()
    const again = load()
    expect(await again).toBe(first)
    expect(dogs).toBe(1)
    expect(faces).toBe(1)
  })

  test('a fallback (the dog failed) is not kept: the next call tries again', async () => {
    const { loadFilmAssets: load } = freshFonts()
    dogAnswers = 'fail'
    const first = await load()
    expect(first.logo).toBeNull()
    dogAnswers = 'load'
    const second = await load()
    expect(second.logo).not.toBeNull()
    expect(dogs).toBe(2)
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
