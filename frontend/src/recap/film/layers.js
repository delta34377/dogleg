// The shared layer cache (SPEC 5.5 "Performance"): static pictures painted
// once into offscreen canvases and reused frame after frame. At most `max`
// (3) canvases are alive in total, across every film made in a view (a
// switch makes it again) and every scale; the oldest is evicted and released (width = height = 0, which frees
// its memory at once on iOS). Text is never painted into a layer, so every
// string still goes through the frame's own ctx.

function defaultCanvas(w, h) {
  try {
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      return c
    }
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
  } catch {
    // no canvas here
  }
  return null
}

export function releaseCanvas(c) {
  if (!c) return
  try {
    c.width = 0
    c.height = 0
  } catch {
    // already gone
  }
}

export function createLayerCache(max = 3, makeCanvas = defaultCanvas) {
  const entries = new Map()
  const evict = () => {
    while (entries.size > max) {
      const [id, canvas] = entries.entries().next().value
      entries.delete(id)
      releaseCanvas(canvas)
    }
  }
  return {
    // (key, scale, widthU, heightU, paint) -> canvas, or null when no canvas
    // can be made (the caller then draws straight to the frame)
    get(key, scale, widthU, heightU, paint) {
      const id = `${key}@${scale}`
      if (entries.has(id)) {
        const hit = entries.get(id)
        entries.delete(id)
        entries.set(id, hit)
        return hit
      }
      const canvas = makeCanvas(Math.max(1, Math.ceil(widthU * scale)), Math.max(1, Math.ceil(heightU * scale)))
      if (!canvas) return null
      let ctx = null
      try {
        ctx = canvas.getContext ? canvas.getContext('2d') : null
      } catch {
        ctx = null
      }
      if (!ctx) {
        releaseCanvas(canvas)
        return null
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      paint(ctx)
      entries.set(id, canvas)
      evict()
      return canvas
    },
    has: (key, scale) => entries.has(`${key}@${scale}`),
    size: () => entries.size,
    clear() {
      for (const c of entries.values()) releaseCanvas(c)
      entries.clear()
    },
  }
}

export const sharedLayers = createLayerCache(3)
