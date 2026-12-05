// The photos part's loader: a film-sized copy of each round photo from
// storage's image service, all at once; the full-size original (two at a
// time) when that copy fails or is late; small decoded copies, the big
// print's first, a photo with neither in time left out, everything let go
// on close.

import { FILM_PX, FILM_SIZED_TIMEOUT_MS, PHOTOS_BUDGET_MS, PHOTO_TIMEOUT_MS, filmSizedUrl, loadPhotos, photoWaitMs, releasePhotos } from './photoLoader'
import { installCanvasMock } from '../__fixtures__/recordingCtx'
import { photoUrl } from '../__fixtures__/photos'
import { photoBase } from '../normalizeWrap'

let mock
const RealImage = global.Image
// requests open now and the most at once: film-sized copies and originals
let live
let most
let started = []
// 'start <src>' when a request starts, 'shrink <src>' when its picture is
// drawn into its small canvas
let events = []
// How a request answers: 'ok' (after 5 ms), 'bad' (an error after 5 ms) or
// 'never'. By default: '/bad' fails, '/never' never answers
let answer
const isFilmSized = (src) => src.includes('/storage/v1/render/image/public/')
const SIZE = `width=${FILM_PX}&height=${FILM_PX}&resize=contain&quality=80`
const ROOT = photoBase().replace(/\/storage\/v1\/object\/public\/round-photos\/$/, '')

beforeAll(() => { mock = installCanvasMock() })
afterAll(() => {
  mock.restore()
  global.Image = RealImage
})
beforeEach(() => {
  live = { small: 0, full: 0 }
  most = { small: 0, full: 0 }
  started = []
  events = []
  answer = (src) => (/never/.test(src) ? 'never' : /bad/.test(src) ? 'bad' : 'ok')
  releasePhotos()
  // A film-sized copy is 720 x 540 (540 x 720 for '/tall'); an original is
  // a camera photo, 4000 x 3000 (or 3000 x 4000)
  global.Image = class {
    set src(value) {
      this._src = value
      if (!value) {
        this.stop()
        return
      }
      started.push(value)
      events.push(`start ${value}`)
      this._kind = isFilmSized(value) ? 'small' : 'full'
      this._open = true
      // (this test's counters, even if it ends after the test)
      this._live = live
      live[this._kind] += 1
      most[this._kind] = Math.max(most[this._kind], live[this._kind])
      const how = answer(value)
      if (how === 'never') return
      setTimeout(() => {
        if (!this._open) return
        this.stop()
        if (how === 'bad') {
          this.onerror && this.onerror(new Error('404'))
          return
        }
        const [long, short] = this._kind === 'small' ? [720, 540] : [4000, 3000]
        const tall = /tall/.test(value)
        this._w = tall ? short : long
        this._h = tall ? long : short
        this.onload && this.onload()
      }, 5)
    }

    get src() { return this._src }

    get naturalWidth() {
      if (this._w) events.push(`shrink ${this._src}`)
      return this._w || 0
    }

    get naturalHeight() { return this._h || 0 }

    stop() {
      if (!this._open) return
      this._open = false
      this._live[this._kind] -= 1
    }

    decode() { return Promise.resolve() }
  }
})

describe('filmSizedUrl: the film-sized copy from storage\'s image service', () => {
  test('a round photo: the same object under /render/image/, inside 720 x 720 (both sides, or the service crops)', () => {
    expect(photoUrl('p1')).toBe(`${ROOT}/storage/v1/object/public/round-photos/u-test/p1.jpg`)
    expect(filmSizedUrl(photoUrl('p1'))).toBe(`${ROOT}/storage/v1/render/image/public/round-photos/u-test/p1.jpg?${SIZE}`)
  })

  test('a query the photo\'s URL already has is kept; its own size settings give way to the film\'s', () => {
    const at = `${ROOT}/storage/v1/render/image/public/round-photos/u-test/p1.jpg`
    expect(filmSizedUrl(`${photoUrl('p1')}?t=123`)).toBe(`${at}?t=123&${SIZE}`)
    expect(filmSizedUrl(`${photoUrl('p1')}?v=2&t=5`)).toBe(`${at}?v=2&t=5&${SIZE}`)
    expect(filmSizedUrl(`${photoUrl('p1')}?width=100&t=5&Quality=10&resize=cover&height=9`)).toBe(`${at}?t=5&${SIZE}`)
    expect(filmSizedUrl(`${photoUrl('p1')}?`)).toBe(`${at}?${SIZE}`)
    expect(filmSizedUrl(`${photoUrl('p1')}?a=1&&b=2`)).toBe(`${at}?a=1&b=2&${SIZE}`)
  })

  test('never for anything but the project\'s own round photos', () => {
    const elsewhere = [
      'https://elsewhere.example/storage/v1/object/public/round-photos/u-test/p1.jpg',
      `${ROOT}/storage/v1/object/public/avatars/u-test/p1.jpg`,
      `${ROOT}/storage/v1/object/public/round-photos/../avatars/p1.jpg`,
      `${ROOT}/storage/v1/object/public/round-photos/u-test/%2e%2e/p1.jpg`,
      `${ROOT}/storage/v1/object/sign/round-photos/u-test/p1.jpg?token=x`,
      `${ROOT}/storage/v1/render/image/public/round-photos/u-test/p1.jpg?${SIZE}`,
      `${ROOT}.elsewhere.example/storage/v1/object/public/round-photos/u-test/p1.jpg`,
      `${photoUrl('p1')}#frag`,
      `/storage/v1/object/public/round-photos/u-test/p1.jpg`,
      '/a',
      '',
      null,
      undefined,
      42,
    ]
    for (const url of elsewhere) expect(filmSizedUrl(url)).toBeNull()
  })
})

test('round photos: their film-sized copies, all at once (no original), each decoded once at its print\'s size, the big one first', async () => {
  const names = ['p0', 'p1', 'p2/tall', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']
  const items = names.map((n, i) => ({ url: photoUrl(n), best: i === 4 }))
  const got = await loadPhotos(items, { budgetMs: 2000 })
  expect(started).toHaveLength(9)
  expect(started.every(isFilmSized)).toBe(true)
  expect(new Set(started)).toEqual(new Set(items.map((it) => filmSizedUrl(it.url))))
  expect(started[0]).toBe(filmSizedUrl(photoUrl('p4')))
  expect(most).toEqual({ small: 9, full: 0 })
  // (the big print at 720, the others at 480: from the same 720 copy)
  expect(got.map((p) => p && [p.w, p.h])).toEqual([[480, 360], [480, 360], [360, 480], [480, 360], [720, 540], [480, 360], [480, 360], [480, 360], [480, 360]])
  // the same photos again: no new download
  await loadPhotos(items, { budgetMs: 2000 })
  expect(started).toHaveLength(9)
})

test('a film-sized copy that fails: the original instead, two originals at a time at most', async () => {
  answer = (src) => (isFilmSized(src) ? 'bad' : 'ok')
  const items = ['p0', 'p1', 'p2/tall', 'p3', 'p4'].map((n, i) => ({ url: photoUrl(n), best: i === 2 }))
  const got = await loadPhotos(items, { budgetMs: 2000 })
  expect(started.filter(isFilmSized)).toHaveLength(5)
  expect(started.filter((s) => !isFilmSized(s)).sort()).toEqual(items.map((it) => it.url).sort())
  expect(most.small).toBe(5)
  expect(most.full).toBeLessThanOrEqual(2)
  expect(got.map((p) => p && [p.w, p.h])).toEqual([[480, 360], [480, 360], [540, 720], [480, 360], [480, 360]])
})

test('a film-sized copy that is late: the original after its time limit, still within the wait', async () => {
  answer = (src) => (isFilmSized(src) && /p1/.test(src) ? 'never' : 'ok')
  const items = ['p0', 'p1', 'p2'].map((n) => ({ url: photoUrl(n) }))
  const t0 = Date.now()
  const got = await loadPhotos(items, { budgetMs: 2000, timeoutMs: 100 })
  expect(Date.now() - t0).toBeLessThan(2000)
  expect(got.every(Boolean)).toBe(true)
  expect(started).toEqual(expect.arrayContaining([filmSizedUrl(photoUrl('p1')), photoUrl('p1')]))
  // (the late copy's download was stopped)
  expect(live).toEqual({ small: 0, full: 0 })
})

// Review of the faster start: with the original asked for only after the
// copy's 4 s, a stalled image service gave the originals about 1 s of the
// 5 s budget. The copy has a shorter limit of its own, so the originals
// are asked for early enough to load within the budget
test('the image service stalls (every film-sized copy never answers): the originals are asked for by 2.5 s and load within the 5 s budget', async () => {
  jest.useFakeTimers()
  try {
    answer = (src) => (isFilmSized(src) ? 'never' : 'ok')
    const items = ['p0', 'p1', 'p2', 'p3'].map((n) => ({ url: photoUrl(n) }))
    let got = null
    loadPhotos(items).then((v) => { got = v })
    const originalsAt = () => started.filter((s) => !isFilmSized(s)).length
    // (the fake clock, 5 ms at a time, letting the loader's promises run)
    const advance = async (ms) => {
      for (let t = 0; t < ms; t += 5) {
        jest.advanceTimersByTime(5)
        for (let i = 0; i < 10; i++) await Promise.resolve()
      }
    }
    await advance(FILM_SIZED_TIMEOUT_MS - 10)
    expect(originalsAt()).toBe(0)
    await advance(20)
    expect(originalsAt()).toBeGreaterThanOrEqual(2)
    // (two at a time)
    expect(most.full).toBeLessThanOrEqual(2)
    // well inside the budget, every photo is in
    await advance(200)
    expect(got).not.toBeNull()
    expect(got.every(Boolean)).toBe(true)
    expect(FILM_SIZED_TIMEOUT_MS + 200).toBeLessThan(PHOTOS_BUDGET_MS)
    expect(FILM_SIZED_TIMEOUT_MS).toBeLessThan(PHOTO_TIMEOUT_MS)
  } finally {
    jest.useRealTimers()
  }
})

test('a copy and an original that are both late: left out when the wait is over, never later', async () => {
  answer = (src) => (/p1/.test(src) ? 'never' : 'ok')
  const items = ['p0', 'p1', 'p2', 'p3'].map((n) => ({ url: photoUrl(n) }))
  const t0 = Date.now()
  const got = await loadPhotos(items, { budgetMs: 400, timeoutMs: 300 })
  const took = Date.now() - t0
  expect(took).toBeGreaterThanOrEqual(390)
  expect(took).toBeLessThan(1500)
  expect(got.map(Boolean)).toEqual([true, false, true, true])
  // (its original was asked for once the copy's time ran out)
  expect(started).toContain(photoUrl('p1'))
})

test('an original\'s slot is free once it has decoded: the next original downloads while it is shrunk', async () => {
  const items = ['/a', '/b', '/c'].map((url) => ({ url }))
  await loadPhotos(items, { budgetMs: 2000 })
  expect(most.full).toBe(2)
  const first = events.findIndex((e) => e.startsWith('shrink '))
  expect(first).toBeGreaterThan(-1)
  expect(events.indexOf('start /c')).toBeGreaterThan(-1)
  expect(events.indexOf('start /c')).toBeLessThan(first)
})

test('any other URL loads as it is (never through the image service), two at a time, the big one first', async () => {
  const items = [{ url: '/a' }, { url: '/b/tall' }, { url: '/c', best: true }, { url: '/d' }, { url: '/e' }]
  const got = await loadPhotos(items, { budgetMs: 2000 })
  expect(started[0]).toBe('/c')
  expect(started.some(isFilmSized)).toBe(false)
  expect(most.full).toBeLessThanOrEqual(2)
  expect(got.map((p) => p && [p.w, p.h])).toEqual([[480, 360], [360, 480], [720, 540], [480, 360], [480, 360]])
  // the same photos again: no new download
  const n = started.length
  await loadPhotos(items, { budgetMs: 2000 })
  expect(started.length).toBe(n)
})

test('a photo that fails, or doesn\'t come within the budget, is left out', async () => {
  const items = [{ url: '/ok' }, { url: '/bad' }, { url: '/never' }, { url: photoUrl('bad') }]
  const t0 = Date.now()
  const got = await loadPhotos(items, { budgetMs: 300, timeoutMs: 4000 })
  expect(Date.now() - t0).toBeLessThan(2000)
  expect(got.map((p) => !!p)).toEqual([true, false, false, false])
})

test('closing the film lets every photo go', async () => {
  const [p] = await loadPhotos([{ url: photoUrl('x') }], { budgetMs: 2000 })
  expect(p.canvas.width).toBeGreaterThan(0)
  releasePhotos()
  expect(p.canvas.width).toBe(0)
  // and loads it again next time
  const n = started.length
  await loadPhotos([{ url: photoUrl('x') }], { budgetMs: 2000 })
  expect(started.length).toBe(n + 1)
})

test('closed while the film-sized copies load: every download stops, and no original is fetched after', async () => {
  answer = () => 'never'
  const items = ['p0', 'p1', 'p2', 'p3'].map((n) => ({ url: photoUrl(n) }))
  const waiting = loadPhotos(items, { budgetMs: 300, timeoutMs: 100 })
  expect(live.small).toBe(4)
  releasePhotos()
  expect(live.small).toBe(0)
  expect(await waiting).toEqual([null, null, null, null])
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(started.every(isFilmSized)).toBe(true)
})

test('closed while originals load and wait their turn: they stop, the queue empties, and the next film gets both slots at once', async () => {
  answer = () => 'never'
  const waiting = loadPhotos(['/a', '/b', '/c', '/d'].map((url) => ({ url })), { budgetMs: 100, timeoutMs: 60000 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(live.full).toBe(2)
  releasePhotos()
  expect(live.full).toBe(0)
  await waiting
  await new Promise((resolve) => setTimeout(resolve, 20))
  // (the two that waited their turn never started)
  expect(started).toHaveLength(2)
  answer = () => 'ok'
  const got = await loadPhotos(['/e', '/f'].map((url) => ({ url })), { budgetMs: 2000 })
  expect(got.every(Boolean)).toBe(true)
  expect(most.full).toBe(2)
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
