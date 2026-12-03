// The film as an MP4, made on the phone (SPEC 5.7, build plan 3.8).
//
// probeVideo(): a fast check (no Mediabunny download) that this phone can
//   encode H.264 with WebCodecs AND share an MP4 file. Not ok -> the shell offers
//   the poster instead and never starts an encode.
// exportFilm(): draws the share film frame by frame (t = i / 30) onto a
//   canvas and encodes it with Mediabunny 1.66.0 (film/encoder.js, its own
//   lazy chunk):
//   H.264, 30 fps, silent, fast start (moov first), 1080 x 1920 at 2.5 Mbps,
//   or 720 x 1280 at 1.5 Mbps when the phone can't do 1080 or is too slow;
//   no creation time in the file (zero, not the moment it was made).
//   Never captureStream or MediaRecorder. Share plans only.
//
// Failure contract (the shell falls back to the poster on any of these):
//   NotSharePlan  an app plan was passed (it may show private details)
//   NoVideo       no WebCodecs, or no H.264 at either size
//   AbortError    signal aborted, or the page was hidden (auto-lock, app switch)
//   BeatError     a beat threw while drawing (.beatId): re-plan without it
//   EncodeError   anything else (.cause), including a stall: no progress for
//                 8 s of un-paused time

/* global VideoEncoder, VideoFrame */

import { FPS, VIDEO_SIZES } from '../contracts'
import { drawFilm } from './drawFilm'
import { releaseCanvas } from './layers'
import { namedError } from './poster'

export const STALL_MS = 8000
const SWITCH_AFTER_FRAMES = 60
const SLOW_LIMIT_MS = 30000

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())

function abortError() {
  return namedError('AbortError', 'The video was stopped')
}

function encodeError(cause, message = 'The video could not be made') {
  if (cause && ['AbortError', 'BeatError', 'NoVideo', 'NotSharePlan', 'EncodeError'].includes(cause.name)) return cause
  return namedError('EncodeError', message, { cause })
}

// Resolve with the promise's value, or with `onTimeout` after ms
function race(promise, ms, onTimeout) {
  let timer = null
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(onTimeout), ms) })
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer))
}

const STALLED = Symbol('stalled')

// Await a step of the encoder; a step that takes longer than STALL_MS is a stall
async function step(promise, stallMs) {
  const result = await race(promise, stallMs, STALLED)
  if (result === STALLED) throw namedError('EncodeError', 'The video encoder stopped making progress')
  return result
}

const PROBE_TIMEOUT = Symbol('timeout')

function canShareMp4(nav) {
  try {
    if (typeof File !== 'function') return false
    return nav.canShare({ files: [new File([], 'dogleg.mp4', { type: 'video/mp4' })] }) === true
  } catch {
    return false
  }
}

export async function probeVideo({ timeoutMs = 1500 } = {}) {
  try {
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return { ok: false, reason: 'no-webcodecs' }
    const nav = typeof navigator !== 'undefined' ? navigator : null
    if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return { ok: false, reason: 'no-share' }
    // ...and it must take an MP4 file: a browser that shares only links or
    // pictures would encode for seconds and then send the poster anyway
    if (!canShareMp4(nav)) return { ok: false, reason: 'no-share' }
    if (typeof VideoEncoder.isConfigSupported !== 'function') return { ok: false, reason: 'no-avc' }
    const deadline = now() + timeoutMs
    for (const size of VIDEO_SIZES) {
      const left = deadline - now()
      if (left <= 0) return { ok: false, reason: 'timeout' }
      const res = await race(
        VideoEncoder.isConfigSupported({ codec: size.codec, width: size.width, height: size.height, bitrate: size.bitrate, framerate: FPS }),
        left,
        PROBE_TIMEOUT,
      )
      if (res === PROBE_TIMEOUT) return { ok: false, reason: 'timeout' }
      if (res && res.supported === true) {
        return { ok: true, width: size.width, height: size.height, bitrate: size.bitrate, scale: size.scale }
      }
    }
    return { ok: false, reason: 'no-avc' }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

// VIDEO_SIZES from the probe's pick (or the best) down
function sizesFrom(size) {
  const i = size && size.width ? VIDEO_SIZES.findIndex((s) => s.width === size.width && s.height === size.height) : 0
  return VIDEO_SIZES.slice(Math.max(0, i))
}

const SWITCH = Symbol('switch to 720p')

async function encodeAt(mb, size, { plan, prep, onProgress, isAborted, waitIfPaused, allowSwitch, stallMs }) {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  let output = null
  let finished = false
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw namedError('EncodeError', 'No 2D canvas for the video')
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
    const source = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: size.bitrate, keyFrameInterval: 2 })
    output.addVideoTrack(source, { frameRate: FPS })
    // No clock time in the shared file: the MP4's creation and modification
    // times (mvhd, tkhd, mdhd) are written as zero instead of the moment it
    // was made (Privacy 3.6: no times of day; verify round 2)
    if (typeof output.setMetadataTags === 'function') output.setMetadataTags({ creationTime: null })
    await step(output.start(), stallMs)
    // The encoder is up: a fresh start for the caller's stall watchdog
    if (typeof onProgress === 'function') onProgress(0)
    const framePrep = { ...prep, plan }
    const n = Math.max(1, Math.ceil(plan.total * FPS))
    let active = 0
    for (let i = 0; i < n; i++) {
      if (typeof waitIfPaused === 'function') await waitIfPaused()
      if (isAborted()) throw abortError()
      const started = now()
      let failed = null
      drawFilm(ctx, Math.min(i / FPS, plan.total - 0.001), framePrep, size.scale, (beatId, error) => {
        if (!failed) failed = { beatId, error }
      })
      if (failed) throw namedError('BeatError', `The ${failed.beatId} beat failed to draw`, { beatId: failed.beatId, cause: failed.error })
      await step(source.add(i / FPS, 1 / FPS), stallMs)
      active += now() - started
      if (typeof onProgress === 'function') onProgress(i / n)
      if (isAborted()) throw abortError()
      if (allowSwitch && i + 1 === SWITCH_AFTER_FRAMES && (active / SWITCH_AFTER_FRAMES) * n > SLOW_LIMIT_MS) return SWITCH
    }
    await step(output.finalize(), stallMs)
    finished = true
    const buffer = output.target && output.target.buffer
    if (!buffer) throw namedError('EncodeError', 'The video came out empty')
    return buffer
  } finally {
    if (output && !finished) {
      try {
        const c = output.cancel && output.cancel()
        if (c && typeof c.catch === 'function') c.catch(() => {})
      } catch {
        // already stopped
      }
    }
    releaseCanvas(canvas)
  }
}

// Start fetching the encoder chunk early (once a phone has passed
// probeVideo), so the encode itself doesn't wait on the network. Never throws.
export function preloadEncoder() {
  try {
    return import('./encoder').then(() => true, () => false)
  } catch {
    return Promise.resolve(false)
  }
}

export async function exportFilm({ plan, prep, year, onProgress, signal, waitIfPaused, size, stallMs = STALL_MS } = {}) {
  if (!plan || plan.audience !== 'share') throw namedError('NotSharePlan', 'The video is made from the share film only')
  if (typeof VideoEncoder !== 'function') throw namedError('NoVideo', 'This browser has no video encoder')
  const isAborted = () => !!(signal && signal.aborted) || (typeof document !== 'undefined' && document.hidden === true)
  if (isAborted()) throw abortError()

  let wake = null
  try {
    if (typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
      wake = await navigator.wakeLock.request('screen')
    }
  } catch {
    wake = null
  }

  try {
    let mb
    try {
      mb = await import('./encoder')
    } catch (error) {
      throw encodeError(error, 'The video encoder could not be loaded')
    }
    if (isAborted()) throw abortError()
    // Loaded (on a slow network that alone can take a while): the caller's
    // stall watchdog counts from here
    if (typeof onProgress === 'function') onProgress(0)

    let switched = false
    for (const candidate of sizesFrom(size)) {
      if (switched && candidate.width === VIDEO_SIZES[0].width) continue
      let supported = false
      try {
        supported = await step(mb.canEncodeVideo('avc', { width: candidate.width, height: candidate.height }), stallMs)
      } catch (error) {
        throw encodeError(error)
      }
      if (!supported) continue
      let result
      try {
        result = await encodeAt(mb, candidate, {
          plan,
          prep,
          onProgress,
          isAborted,
          waitIfPaused,
          allowSwitch: !switched && candidate.width === VIDEO_SIZES[0].width && VIDEO_SIZES.length > 1,
          stallMs,
        })
      } catch (error) {
        throw encodeError(error)
      }
      if (result === SWITCH) {
        switched = true
        continue
      }
      if (typeof onProgress === 'function') onProgress(1)
      const file = new File([result], `dogleg-${year}.mp4`, { type: 'video/mp4' })
      try {
        Object.defineProperty(file, 'res', { value: candidate.height === 1920 ? 1080 : 720, enumerable: false })
      } catch {
        // read-only File in this browser: the shell knows the size from the probe
      }
      return file
    }
    throw namedError('NoVideo', 'This phone cannot encode H.264 at 1080 or 720')
  } finally {
    if (wake && typeof wake.release === 'function') {
      try {
        const r = wake.release()
        if (r && typeof r.catch === 'function') r.catch(() => {})
      } catch {
        // already released
      }
    }
  }
}

export default exportFilm
