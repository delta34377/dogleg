import {
  drawRoundShareImage, makeRoundShareImage, shareImageFileName, imageFile, canShareImageFile,
  isAppleTouchDevice, shareImageWithLink, saveImage, copyText,
} from './roundShareImage'

// The round's share picture (utils/roundShareImage.js), drawn on a canvas.
// jsdom has no canvas, so these tests swap in one that records the text
// drawn on it (as ShareModal.test.js does).

let drawnText
let drawnImages
let originalImage
let imageBehaviour // 'fail' | 'load' | 'never'

function recordingContext() {
  const state = {}
  return new Proxy(state, {
    get(target, prop) {
      if (prop === 'fillText') return (text) => drawnText.push(String(text))
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      if (prop === 'drawImage') return (img) => drawnImages.push(img.src)
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} })
      if (prop in target) return target[prop]
      return () => {}
    },
  })
}

const round = {
  id: 'round-1',
  short_code: 'ABC123',
  user_id: 'user-1',
  course_name: 'Little Links',
  date: '2026-07-04',
  front9: 42,
  back9: 44,
  total: 86,
  par: 72,
  holes_played: 18,
  holes: [],
  coursePars: null,
  dogleg_score: 7.4,
  achievements: [{ label: '💯 First time breaking 90' }],
  // Who they played with: never on the picture
  partners: [
    { partner_id: 'p1', username: 'mike_secret', partner_name: null },
    { partner_id: null, username: null, partner_name: 'Jake Hidden' },
  ],
}

beforeEach(() => {
  drawnText = []
  drawnImages = []
  imageBehaviour = 'fail'
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => recordingContext())
  jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'], { type: 'image/png' })))
  originalImage = global.Image
  global.Image = class {
    set src(value) {
      this._src = value
      if (imageBehaviour === 'never') return
      setTimeout(() => {
        if (imageBehaviour === 'load') this.onload && this.onload()
        else this.onerror && this.onerror(new Error('no images in tests'))
      }, 0)
    }
    get src() { return this._src }
  }
  URL.createObjectURL = jest.fn(() => 'blob:picture')
  URL.revokeObjectURL = jest.fn()
})

afterEach(() => {
  global.Image = originalImage
  jest.useRealTimers()
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.canShare
  delete navigator.clipboard
  delete URL.createObjectURL
  delete URL.revokeObjectURL
})

const setUserAgent = (ua, { platform = 'iPhone', maxTouchPoints = 5 } = {}) => {
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  jest.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
  Object.defineProperty(navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
}

describe('drawRoundShareImage', () => {
  it('draws the golfer, the printed link, the course, the score and the Dogleg Score', async () => {
    const canvas = await drawRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io/rounds/ABC123', scale: 2 })
    expect(canvas.width).toBe(720)
    expect(canvas.height).toBe(900)
    expect(drawnText).toContain('tiger posted a score')
    // (the logo doesn't load here, so the text header)
    expect(drawnText).toContain('🏌️ www.dogleg.io/rounds/ABC123')
    expect(drawnText).toContain('Little Links')
    expect(drawnText).toContain('86')
    expect(drawnText).toContain('(+14)')
    expect(drawnText).toContain('🐶 7.4/10')
    expect(drawnText).toContain('💯 First time breaking 90')
  })

  it('never draws the people they played with', async () => {
    await drawRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io' })
    const all = drawnText.join(' | ')
    expect(all).not.toMatch(/mike_secret|Jake Hidden/)
  })

  it('throws when the browser has no 2D canvas', async () => {
    HTMLCanvasElement.prototype.getContext.mockImplementation(() => null)
    await expect(drawRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io' })).rejects.toThrow('Canvas unavailable')
  })

  it('a photo that never loads falls back to the green background after the time limit', async () => {
    jest.useFakeTimers()
    imageBehaviour = 'never'
    let done = false
    const drawing = drawRoundShareImage({ ...round, photo: 'https://example.com/p.jpg' }, {
      username: 'tiger', printedLink: 'www.dogleg.io', photoTimeoutMs: 4000, logoTimeoutMs: 2000,
    }).then((canvas) => { done = true; return canvas })
    const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve() }
    jest.advanceTimersByTime(3900)
    await settle()
    expect(done).toBe(false)
    jest.advanceTimersByTime(200)
    await settle()
    await drawing
    expect(done).toBe(true)
    // No photo was drawn, and the text header stands in for the logo
    expect(drawnImages).toEqual([])
    expect(drawnText).toContain('🏌️ www.dogleg.io')
  })

  it('reports whether the round\'s photo made it onto the picture', async () => {
    imageBehaviour = 'load'
    const drawn = {}
    await drawRoundShareImage({ ...round, photo: 'https://example.com/p.jpg' }, { username: 'tiger', printedLink: 'www.dogleg.io', report: drawn })
    expect(drawn.photo).toBe('drawn')
    const none = {}
    await drawRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io', report: none })
    expect(none.photo).toBe('none')
    imageBehaviour = 'fail'
    const missing = {}
    await drawRoundShareImage({ ...round, photo: 'https://example.com/p.jpg' }, { username: 'tiger', printedLink: 'www.dogleg.io', report: missing })
    expect(missing.photo).toBe('missing')
  })

  it('a photo and logo that load are drawn (the photo asks for CORS)', async () => {
    imageBehaviour = 'load'
    const created = []
    const Loading = global.Image
    global.Image = class extends Loading {
      constructor() {
        super()
        created.push(this)
      }
    }
    await drawRoundShareImage({ ...round, photo_url: 'https://example.com/p.jpg' }, { username: 'tiger', printedLink: 'www.dogleg.io' })
    expect(drawnImages).toEqual(['https://example.com/p.jpg', '/logo-share.png'])
    expect(created.find((img) => img.src === 'https://example.com/p.jpg').crossOrigin).toBe('anonymous')
    expect(drawnText).toContain('www.dogleg.io')
  })
})

describe('makeRoundShareImage and the file', () => {
  it('a PNG blob and an object URL for it (and whether the photo is on it)', async () => {
    const { blob, url, photo } = await makeRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io' })
    expect(blob).toBeInstanceOf(Blob)
    expect(url).toBe('blob:picture')
    expect(photo).toBe('none')
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
  })

  it('no blob: rejects', async () => {
    HTMLCanvasElement.prototype.toBlob.mockImplementation((done) => done(null))
    await expect(makeRoundShareImage(round, { username: 'tiger', printedLink: 'www.dogleg.io' })).rejects.toThrow()
  })

  it('names the file after the round', () => {
    expect(shareImageFileName(round)).toBe('dogleg-round-ABC123.png')
    expect(shareImageFileName({ id: 'round-9' })).toBe('dogleg-round-round-9.png')
    const file = imageFile(new Blob(['png']), round)
    expect(file.name).toBe('dogleg-round-ABC123.png')
    expect(file.type).toBe('image/png')
  })
})

describe('sharing', () => {
  const file = new File(['png'], 'dogleg-round-ABC123.png', { type: 'image/png' })

  it('canShareImageFile needs share and canShare to say yes', () => {
    expect(canShareImageFile(file)).toBe(false)
    navigator.share = jest.fn()
    expect(canShareImageFile(file)).toBe(false)
    navigator.canShare = jest.fn(() => true)
    expect(canShareImageFile(file)).toBe(true)
    expect(navigator.canShare).toHaveBeenCalledWith({ files: [file] })
    navigator.canShare = jest.fn(() => { throw new Error('nope') })
    expect(canShareImageFile(file)).toBe(false)
  })

  it('shareImageWithLink sends the picture and the link, and nothing else', async () => {
    navigator.share = jest.fn(() => Promise.resolve())
    expect(await shareImageWithLink({ file, url: 'https://www.dogleg.io/rounds/ABC123?via=tiger&ch=share' })).toBe('shared')
    expect(navigator.share).toHaveBeenCalledWith({ files: [file], text: 'https://www.dogleg.io/rounds/ABC123?via=tiger&ch=share' })
    expect(Object.keys(navigator.share.mock.calls[0][0]).sort()).toEqual(['files', 'text'])

    navigator.share = jest.fn(() => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' })))
    expect(await shareImageWithLink({ file, url: 'x' })).toBe('cancelled')
    jest.spyOn(console, 'error').mockImplementation(() => {})
    navigator.share = jest.fn(() => Promise.reject(new Error('NotAllowedError')))
    expect(await shareImageWithLink({ file, url: 'x' })).toBe('failed')
  })

  it('isAppleTouchDevice: iPhone, iPad (as MacIntel with touch), not a Mac or Android', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')
    expect(isAppleTouchDevice()).toBe(true)
    setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 5 })
    expect(isAppleTouchDevice()).toBe(true)
    setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { platform: 'MacIntel', maxTouchPoints: 0 })
    expect(isAppleTouchDevice()).toBe(false)
    setUserAgent('Mozilla/5.0 (Linux; Android 14)', { platform: 'Linux armv8l', maxTouchPoints: 5 })
    expect(isAppleTouchDevice()).toBe(false)
  })

  it('saveImage on an iPhone: the share sheet with just the picture (its Save Image)', async () => {
    navigator.share = jest.fn(() => Promise.resolve())
    navigator.canShare = jest.fn(() => true)
    expect(await saveImage({ file, blob: file, apple: true })).toBe('saved')
    expect(navigator.share).toHaveBeenCalledWith({ files: [file] })
    navigator.share = jest.fn(() => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' })))
    expect(await saveImage({ file, blob: file, apple: true })).toBe('cancelled')
  })

  it('saveImage elsewhere: a download of the file', async () => {
    jest.useFakeTimers()
    const clicked = []
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      clicked.push({ href: this.href, download: this.download })
    })
    navigator.share = jest.fn()
    navigator.canShare = jest.fn(() => true)
    expect(await saveImage({ file, blob: file, apple: false })).toBe('saved')
    expect(navigator.share).not.toHaveBeenCalled()
    expect(clicked).toEqual([{ href: 'blob:picture', download: 'dogleg-round-ABC123.png' }])
    jest.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
  })

  it('copyText: copied, else manual', async () => {
    expect(await copyText('https://x')).toBe('manual')
    const writeText = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    expect(await copyText('https://x')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith('https://x')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true })
    expect(await copyText('https://x')).toBe('manual')
  })
})
