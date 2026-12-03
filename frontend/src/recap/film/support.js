// filmSupport(): can this browser play the canvas film? (SPEC 5.4) When not,
// /recap shows StoryFallback, the v1 story. ctx.roundRect and
// ctx.letterSpacing are never required (text.js covers both).

export function filmSupport() {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false
    if (typeof Path2D !== 'function') return false
    if (typeof FontFace !== 'function') return false
    if (!document.fonts) return false
    if (typeof requestAnimationFrame !== 'function') return false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext ? canvas.getContext('2d') : null
    return !!ctx
  } catch {
    return false
  }
}

export default filmSupport
