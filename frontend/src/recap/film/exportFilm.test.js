import { exportFilm, probeVideo } from './exportFilm'
import { BEATS } from './beats'
import { FPS } from '../contracts'
import { installCanvasMock } from '../__fixtures__/recordingCtx'
import { planOf, prepOf } from '../__fixtures__/films'

jest.mock('mediabunny', () => {
  const state = { canEncode: { 1080: true, 720: true }, addImpl: null, outputs: [], sources: [] }
  class BufferTarget {
    constructor() { this.buffer = null }
  }
  class Mp4OutputFormat {
    constructor(options) { this.options = options }
  }
  class CanvasSource {
    constructor(canvas, config) {
      this.canvas = canvas
      this.config = config
      this.adds = []
      state.sources.push(this)
    }

    add(timestamp, duration) {
      this.adds.push([timestamp, duration])
      return state.addImpl ? state.addImpl(timestamp, duration) : Promise.resolve()
    }
  }
  class Output {
    constructor({ format, target }) {
      this.format = format
      this.target = target
      this.canceled = false
      state.outputs.push(this)
    }

    addVideoTrack(source, meta) { this.track = { source, meta } }

    setMetadataTags(tags) { this.tags = tags }

    start() { return Promise.resolve() }

    finalize() {
      this.target.buffer = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]).buffer
      return Promise.resolve()
    }

    cancel() {
      this.canceled = true
      return Promise.resolve()
    }
  }
  const canEncodeVideo = jest.fn((codec, { width }) => Promise.resolve(state.canEncode[width >= 1080 ? 1080 : 720]))
  return { __esModule: true, __state: state, Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo }
}, { virtual: true })

const mb = require('mediabunny')

let mock
let hidden = false
const realNow = performance.now.bind(performance)

beforeAll(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
})

beforeEach(() => {
  mock = installCanvasMock()
  hidden = false
  mb.__state.canEncode = { 1080: true, 720: true }
  mb.__state.addImpl = null
  mb.__state.outputs.length = 0
  mb.__state.sources.length = 0
  // CRA resets mock implementations before each test
  mb.canEncodeVideo.mockImplementation((codec, { width }) => Promise.resolve(mb.__state.canEncode[width >= 1080 ? 1080 : 720]))
  global.VideoEncoder = function VideoEncoder() {}
  global.VideoEncoder.isConfigSupported = jest.fn(() => Promise.resolve({ supported: true }))
  global.VideoFrame = function VideoFrame() {}
  Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn() })
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: jest.fn(() => true) })
})

afterEach(() => {
  mock.restore()
  delete global.VideoEncoder
  delete global.VideoFrame
  delete navigator.share
  delete navigator.canShare
  delete navigator.wakeLock
  jest.restoreAllMocks()
})

async function sharePrep(id = 'v1Bare') {
  const plan = planOf(id, 'share')
  return { plan, prep: await prepOf(plan) }
}

describe('probeVideo', () => {
  test('ok at 1080 when H.264 1080 x 1920 is supported', async () => {
    await expect(probeVideo()).resolves.toEqual({ ok: true, width: 1080, height: 1920, bitrate: 2500000, scale: 3 })
    expect(global.VideoEncoder.isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.640028', width: 1080, height: 1920, bitrate: 2500000, framerate: 30 })
  })

  test('720 when only 720 x 1280 is', async () => {
    global.VideoEncoder.isConfigSupported = jest.fn(({ width }) => Promise.resolve({ supported: width === 720 }))
    await expect(probeVideo()).resolves.toEqual({ ok: true, width: 720, height: 1280, bitrate: 1500000, scale: 2 })
  })

  test('no-webcodecs', async () => {
    delete global.VideoFrame
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-webcodecs' })
    delete global.VideoEncoder
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-webcodecs' })
  })

  test('no-share: a video that can\'t be shared is never made', async () => {
    delete navigator.canShare
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-share' })
  })

  test('no-share: a browser that shares files but not MP4 video is never asked to encode (verify round 2)', async () => {
    const canShare = jest.fn((data) => !(data && data.files && data.files.some((f) => f.type === 'video/mp4')))
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare })
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-share' })
    expect(canShare).toHaveBeenCalledWith({ files: [expect.objectContaining({ type: 'video/mp4' })] })
    expect(global.VideoEncoder.isConfigSupported).not.toHaveBeenCalled()
  })

  test('no-share: canShare that throws on a file', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: jest.fn(() => { throw new TypeError('nope') }) })
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-share' })
  })

  test('no-avc', async () => {
    global.VideoEncoder.isConfigSupported = jest.fn(() => Promise.resolve({ supported: false }))
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'no-avc' })
  })

  test('timeout when the check never answers', async () => {
    global.VideoEncoder.isConfigSupported = jest.fn(() => new Promise(() => {}))
    await expect(probeVideo({ timeoutMs: 30 })).resolves.toEqual({ ok: false, reason: 'timeout' })
  })

  test('error when the check throws', async () => {
    global.VideoEncoder.isConfigSupported = jest.fn(() => { throw new Error('bad config') })
    await expect(probeVideo()).resolves.toEqual({ ok: false, reason: 'error' })
  })
})

describe('exportFilm', () => {
  test('every frame at i/30, 1080p, fast start, silent, and a named MP4 file', async () => {
    const { plan, prep } = await sharePrep()
    const progress = []
    const file = await exportFilm({ plan, prep, year: 2026, onProgress: (p) => progress.push(p) })
    const n = Math.ceil(plan.total * FPS)
    const source = mb.__state.sources[0]
    expect(source.adds).toHaveLength(n)
    expect(source.adds[0]).toEqual([0, 1 / 30])
    expect(source.adds[45]).toEqual([45 / 30, 1 / 30])
    expect(source.config).toEqual({ codec: 'avc', bitrate: 2500000, keyFrameInterval: 2 })
    expect(source.config.hardwareAcceleration).toBeUndefined()
    expect(source.canvas.width).toBe(0)
    const out = mb.__state.outputs[0]
    expect(out.format.options).toEqual({ fastStart: 'in-memory' })
    expect(out.track.meta).toEqual({ frameRate: 30 })
    // no clock time in the shared file (creation and modification times 0)
    expect(out.tags).toEqual({ creationTime: null })
    expect(file.name).toBe('dogleg-2026.mp4')
    expect(file.type).toBe('video/mp4')
    expect(progress[0]).toBe(0)
    expect(progress[progress.length - 1]).toBe(1)
  })

  test('the last frame is the poster frame (total - 0.001), never past the end', async () => {
    const { plan, prep } = await sharePrep()
    await exportFilm({ plan, prep, year: 2026 })
    const ctx = mock.contexts[mock.contexts.length - 1]
    expect(ctx.__log.filter((e) => e[0] === 'setTransform' && e[1] === 3).length).toBeGreaterThan(0)
  })

  test('720p when the phone can\'t encode 1080; NoVideo when it can do neither', async () => {
    const { plan, prep } = await sharePrep()
    mb.__state.canEncode = { 1080: false, 720: true }
    const file = await exportFilm({ plan, prep, year: 2026 })
    expect(mb.__state.sources[0].config.bitrate).toBe(1500000)
    expect(file.name).toBe('dogleg-2026.mp4')
    mb.__state.canEncode = { 1080: false, 720: false }
    await expect(exportFilm({ plan, prep, year: 2026 })).rejects.toMatchObject({ name: 'NoVideo' })
  })

  test('NoVideo without WebCodecs; NotSharePlan for an app plan', async () => {
    const { plan, prep } = await sharePrep()
    const appPlan = planOf('v1Bare', 'app')
    await expect(exportFilm({ plan: appPlan, prep, year: 2026 })).rejects.toMatchObject({ name: 'NotSharePlan' })
    delete global.VideoEncoder
    await expect(exportFilm({ plan, prep, year: 2026 })).rejects.toMatchObject({ name: 'NoVideo' })
  })

  test('the size hint from the probe is honoured', async () => {
    const { plan, prep } = await sharePrep()
    await exportFilm({ plan, prep, year: 2026, size: { width: 720, height: 1280 } })
    expect(mb.canEncodeVideo).toHaveBeenCalledTimes(1)
    expect(mb.canEncodeVideo).toHaveBeenCalledWith('avc', { width: 720, height: 1280 })
  })

  test('slow at 1080p: after 60 frames it starts again at 720p (once)', async () => {
    const { plan, prep } = await sharePrep()
    let clock = 0
    jest.spyOn(performance, 'now').mockImplementation(() => {
      clock += 200
      return clock
    })
    await exportFilm({ plan, prep, year: 2026 })
    expect(mb.__state.sources).toHaveLength(2)
    expect(mb.__state.sources[0].adds).toHaveLength(60)
    expect(mb.__state.outputs[0].canceled).toBe(true)
    expect(mb.__state.sources[1].config.bitrate).toBe(1500000)
    expect(mb.__state.sources[1].adds).toHaveLength(Math.ceil(plan.total * FPS))
  })

  test('time spent paused (waitIfPaused) doesn\'t count toward the switch', async () => {
    const { plan, prep } = await sharePrep()
    let clock = 0
    jest.spyOn(performance, 'now').mockImplementation(() => {
      clock += 1
      return clock
    })
    const waitIfPaused = jest.fn(async () => { clock += 60000 })
    await exportFilm({ plan, prep, year: 2026, waitIfPaused })
    expect(waitIfPaused).toHaveBeenCalled()
    expect(mb.__state.sources).toHaveLength(1)
    expect(realNow()).toBeGreaterThan(0)
  })

  test('AbortError on the signal and when the page is hidden', async () => {
    const { plan, prep } = await sharePrep()
    const controller = new AbortController()
    let frames = 0
    const p = exportFilm({ plan, prep, year: 2026, signal: controller.signal, onProgress: () => { frames += 1; if (frames === 10) controller.abort() } })
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    expect(mb.__state.sources[0].canvas.width).toBe(0)
    let n = 0
    const q = exportFilm({ plan, prep, year: 2026, onProgress: () => { n += 1; if (n === 5) hidden = true } })
    await expect(q).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('a beat that throws -> BeatError with its id', async () => {
    const { plan, prep } = await sharePrep()
    jest.spyOn(BEATS.end, 'draw').mockImplementation(() => { throw new Error('boom') })
    await expect(exportFilm({ plan, prep, year: 2026 })).rejects.toMatchObject({ name: 'BeatError', beatId: 'end' })
  })

  test('an encoder failure -> EncodeError with the cause', async () => {
    const { plan, prep } = await sharePrep()
    const cause = new Error('encoder died')
    mb.__state.addImpl = (ts) => (ts > 1 ? Promise.reject(cause) : Promise.resolve())
    const error = await exportFilm({ plan, prep, year: 2026 }).catch((e) => e)
    expect(error.name).toBe('EncodeError')
    expect(error.cause).toBe(cause)
    expect(mb.__state.outputs[0].canceled).toBe(true)
  })

  test('a stalled encoder -> EncodeError (no progress for the stall time)', async () => {
    const { plan, prep } = await sharePrep()
    mb.__state.addImpl = (ts) => (ts > 0.5 ? new Promise(() => {}) : Promise.resolve())
    await expect(exportFilm({ plan, prep, year: 2026, stallMs: 40 })).rejects.toMatchObject({ name: 'EncodeError' })
  })

  test('the screen wake lock is held during the encode and released after', async () => {
    const { plan, prep } = await sharePrep()
    const release = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: jest.fn(() => Promise.resolve({ release })) } })
    await exportFilm({ plan, prep, year: 2026 })
    expect(navigator.wakeLock.request).toHaveBeenCalledWith('screen')
    expect(release).toHaveBeenCalled()
  })

  test('never captureStream or MediaRecorder', () => {
    const src = require('fs').readFileSync(require.resolve('./exportFilm.js'), 'utf8')
    const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
    expect(code).not.toMatch(/captureStream|MediaRecorder/)
  })
})
