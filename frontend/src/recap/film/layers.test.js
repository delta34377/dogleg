import { createLayerCache } from './layers'

function fakeCanvas(w, h) {
  return { width: w, height: h, getContext: () => ({ setTransform: jest.fn() }) }
}

describe('layer cache', () => {
  test('never more than 3 canvases across two preps at two scales; the oldest goes and is released', () => {
    const made = []
    const cache = createLayerCache(3, (w, h) => {
      const c = fakeCanvas(w, h)
      made.push(c)
      return c
    })
    const paint = jest.fn()
    // two preps (app, share) x two scales (screen, poster)
    const a1 = cache.get('map:app', 2, 360, 640, paint)
    cache.get('map:share', 2, 360, 640, paint)
    cache.get('map:app', 3, 360, 640, paint)
    expect(cache.size()).toBe(3)
    cache.get('map:share', 3, 360, 640, paint)
    expect(cache.size()).toBe(3)
    expect(a1.width).toBe(0)
    expect(a1.height).toBe(0)
    expect(made).toHaveLength(4)
    expect(made[3].width).toBe(1080)
  })

  test('a hit is reused (and becomes the newest)', () => {
    const cache = createLayerCache(2, fakeCanvas)
    const paint = jest.fn()
    const a = cache.get('a', 1, 10, 10, paint)
    cache.get('b', 1, 10, 10, paint)
    expect(cache.get('a', 1, 10, 10, paint)).toBe(a)
    expect(paint).toHaveBeenCalledTimes(2)
    cache.get('c', 1, 10, 10, paint)
    expect(cache.has('a', 1)).toBe(true)
    expect(cache.has('b', 1)).toBe(false)
  })

  test('no canvas or no 2D context: null, so the beat draws straight to the frame', () => {
    expect(createLayerCache(3, () => null).get('x', 1, 1, 1, jest.fn())).toBeNull()
    const noCtx = { width: 1, height: 1, getContext: () => null }
    expect(createLayerCache(3, () => noCtx).get('x', 1, 1, 1, jest.fn())).toBeNull()
    expect(noCtx.width).toBe(0)
  })

  test('clear releases everything', () => {
    const cache = createLayerCache(3, fakeCanvas)
    const c = cache.get('x', 1, 4, 4, jest.fn())
    cache.clear()
    expect(cache.size()).toBe(0)
    expect(c.width).toBe(0)
  })
})
