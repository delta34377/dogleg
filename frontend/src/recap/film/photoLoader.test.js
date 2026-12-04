// The photos part's loader: small decoded copies, two at a time, the big
// print's first, a failed or late photo left out, everything let go on close.

import { PHOTOS_BUDGET_MS, loadPhotos, photoWaitMs, releasePhotos } from './photoLoader'
import { installCanvasMock } from '../__fixtures__/recordingCtx'

let mock
const RealImage = global.Image
let live = 0
let most = 0
let started = []

beforeAll(() => { mock = installCanvasMock() })
afterAll(() => {
  mock.restore()
  global.Image = RealImage
})
beforeEach(() => {
  live = 0
  most = 0
  started = []
  releasePhotos()
  // A camera photo: 4000 x 3000 (or 3000 x 4000 for '/tall'); '/bad' fails,
  // '/never' never answers
  global.Image = class {
    set src(value) {
      this._src = value
      if (!value) return
      started.push(value)
      live += 1
      most = Math.max(most, live)
      if (/never/.test(value)) return
      setTimeout(() => {
        live -= 1
        if (/bad/.test(value)) {
          this.onerror && this.onerror(new Error('404'))
          return
        }
        const tall = /tall/.test(value)
        this.naturalWidth = tall ? 3000 : 4000
        this.naturalHeight = tall ? 4000 : 3000
        this.onload && this.onload()
      }, 5)
    }

    get src() { return this._src }

    decode() { return Promise.resolve() }
  }
})

test('each photo decoded once at a small size (720 px for the big print, 480 for the others), two at a time, the big one first', async () => {
  const items = [{ url: '/a' }, { url: '/b/tall' }, { url: '/c', best: true }, { url: '/d' }, { url: '/e' }]
  const got = await loadPhotos(items, { budgetMs: 2000 })
  expect(started[0]).toBe('/c')
  expect(most).toBeLessThanOrEqual(2)
  expect(got.map((p) => p && [p.w, p.h])).toEqual([[480, 360], [360, 480], [720, 540], [480, 360], [480, 360]])
  // the same photos again: no new download
  const n = started.length
  await loadPhotos(items, { budgetMs: 2000 })
  expect(started.length).toBe(n)
})

test('a photo that fails, or doesn\'t come within the budget, is left out', async () => {
  const items = [{ url: '/ok' }, { url: '/bad' }, { url: '/never' }]
  const t0 = Date.now()
  const got = await loadPhotos(items, { budgetMs: 300, timeoutMs: 4000 })
  expect(Date.now() - t0).toBeLessThan(2000)
  expect(got.map((p) => !!p)).toEqual([true, false, false])
})

test('closing the film lets every photo go', async () => {
  const [p] = await loadPhotos([{ url: '/x' }], { budgetMs: 2000 })
  expect(p.canvas.width).toBeGreaterThan(0)
  releasePhotos()
  expect(p.canvas.width).toBe(0)
  // and loads it again next time
  const n = started.length
  await loadPhotos([{ url: '/x' }], { budgetMs: 2000 })
  expect(started.length).toBe(n + 1)
})

test('the wait: the budget, and never past the deadline FilmView gives (the time left in its 8 s limit)', async () => {
  const now = Date.now()
  expect(photoWaitMs()).toBe(PHOTOS_BUDGET_MS)
  expect(photoWaitMs(5000, null)).toBe(5000)
  expect(photoWaitMs(5000, now + 60000)).toBe(5000)
  const left = photoWaitMs(5000, now + 1200)
  expect(left).toBeGreaterThan(1000)
  expect(left).toBeLessThanOrEqual(1200)
  expect(photoWaitMs(5000, now - 10)).toBe(0)
  // a deadline already passed: whatever is there, at once
  const t0 = Date.now()
  const got = await loadPhotos([{ url: '/never2' }], { budgetMs: 5000, deadline: t0 + 150 })
  expect(Date.now() - t0).toBeLessThan(1000)
  expect(got).toEqual([null])
})
