// A recording 2D context for the film's renderer tests (jsdom has no canvas).
//
// createRecordingCtx() returns a Proxy ctx that logs every call AND every
// property set (globalAlpha, font, fillStyle, ...) as [name, ...args], with
// numbers rounded to 0.01, and remembers the last value of each property.
// - measureText(s) -> { width: s.length x fontPx x 0.5 }
// - createPattern / createLinearGradient / createRadialGradient return stubs; getTransform tracks
//   setTransform / scale
// - roundRect is UNDEFINED (as on iOS 15): calling it fails the test
// - letterSpacing is supported unless { letterSpacing: false }
//
// installCanvasMock() makes document.createElement('canvas').getContext('2d')
// hand out recording contexts (each canvas its own) and gives canvases a
// toBlob; it also installs global Path2D (recording moveTo / lineTo / arc /
// rect / closePath) and FontFace stubs. It returns { contexts, restore }.

const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)

export function fontPx(font) {
  const m = /(\d+(?:\.\d+)?)px/.exec(String(font || ''))
  return m ? Number(m[1]) : 10
}

export function createRecordingCtx({ letterSpacing = true, canvas = null } = {}) {
  const log = []
  const state = {
    globalAlpha: 1,
    font: '10px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    canvas,
  }
  if (letterSpacing) state.letterSpacing = '0px'
  let transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const stack = []
  const record = (name, args) => log.push([name, ...args.map(round)])
  const fns = {
    measureText(s) {
      record('measureText', [String(s)])
      return { width: String(s).length * fontPx(state.font) * 0.5, actualBoundingBoxAscent: fontPx(state.font) * 0.7 }
    },
    save() {
      record('save', [])
      stack.push({ ...state, transform: { ...transform } })
    },
    restore() {
      record('restore', [])
      const s = stack.pop()
      if (s) {
        transform = s.transform
        delete s.transform
        Object.assign(state, s)
      }
    },
    setTransform(a, b, c, d, e, f) {
      record('setTransform', [a, b, c, d, e, f])
      transform = { a, b, c, d, e, f }
    },
    resetTransform() {
      record('resetTransform', [])
      transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
    },
    scale(x, y) {
      record('scale', [x, y])
      transform = { ...transform, a: transform.a * x, d: transform.d * y }
    },
    getTransform() {
      return { ...transform }
    },
    createPattern() {
      record('createPattern', [])
      return { setTransform() {} }
    },
    createLinearGradient() {
      record('createLinearGradient', [])
      return { addColorStop() {} }
    },
    // (the film never draws a gradient; StoryFallback's v1 share card does)
    createRadialGradient() {
      record('createRadialGradient', [])
      return { addColorStop() {} }
    },
    arc(x, y, r, a0, a1, ccw) {
      record('arc', [x, y, r, a0, a1, ccw])
      if (r < 0) {
        const e = new Error('The radius provided is negative.')
        e.name = 'IndexSizeError'
        throw e
      }
    },
  }
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === '__log') return log
      if (key === '__state') return state
      if (key === 'roundRect') return undefined
      if (Object.prototype.hasOwnProperty.call(fns, key)) return fns[key]
      if (Object.prototype.hasOwnProperty.call(target, key)) return target[key]
      if (typeof key === 'symbol') return undefined
      return (...args) => {
        record(key, args)
        return undefined
      }
    },
    set(target, key, value) {
      record(`set:${String(key)}`, [value])
      target[key] = value
      return true
    },
    has(target, key) {
      if (key === 'roundRect') return false
      if (key === 'letterSpacing') return letterSpacing
      return true
    },
  })
  return ctx
}

// The calls of one kind: calls(ctx, 'fillText') -> [[text, x, y], ...]
export const calls = (ctx, name) => ctx.__log.filter((e) => e[0] === name).map((e) => e.slice(1))

export const texts = (ctx) => calls(ctx, 'fillText').map((c) => String(c[0]))

// fillText entries with the font in force when each was drawn
export function textsWithFonts(ctx) {
  const out = []
  let font = null
  for (const e of ctx.__log) {
    if (e[0] === 'set:font') font = e[1]
    if (e[0] === 'fillText') out.push({ text: String(e[1]), font, px: fontPx(font) })
  }
  return out
}

export const clearLog = (ctx) => { ctx.__log.length = 0 }

class RecordingPath2D {
  constructor() {
    this.ops = []
  }

  moveTo(...a) { this.ops.push(['moveTo', ...a]) }

  lineTo(...a) { this.ops.push(['lineTo', ...a]) }

  arc(...a) { this.ops.push(['arc', ...a]) }

  rect(...a) { this.ops.push(['rect', ...a]) }

  closePath() { this.ops.push(['closePath']) }
}

class StubFontFace {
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

export function installCanvasMock({ letterSpacing = true, blob = true } = {}) {
  const contexts = []
  const proto = window.HTMLCanvasElement.prototype
  const before = {
    getContext: proto.getContext,
    toBlob: proto.toBlob,
    Path2D: global.Path2D,
    FontFace: global.FontFace,
    fonts: Object.getOwnPropertyDescriptor(document, 'fonts'),
  }
  proto.getContext = function getContext(kind) {
    if (kind !== '2d') return null
    if (!this.__ctx) {
      this.__ctx = createRecordingCtx({ letterSpacing, canvas: this })
      contexts.push(this.__ctx)
    }
    return this.__ctx
  }
  proto.toBlob = function toBlob(cb, type) {
    if (this.__ctx) this.__ctx.__log.push(['toBlob', type])
    setTimeout(() => cb(blob ? new Blob(['png'], { type: type || 'image/png' }) : null), 0)
  }
  global.Path2D = RecordingPath2D
  global.FontFace = StubFontFace
  if (!document.fonts) {
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { add() {}, load: () => Promise.resolve([]), check: () => true },
    })
  }
  return {
    contexts,
    restore() {
      proto.getContext = before.getContext
      proto.toBlob = before.toBlob
      global.Path2D = before.Path2D
      global.FontFace = before.FontFace
      if (before.fonts) Object.defineProperty(document, 'fonts', before.fonts)
      else delete document.fonts
    },
  }
}

export default createRecordingCtx
