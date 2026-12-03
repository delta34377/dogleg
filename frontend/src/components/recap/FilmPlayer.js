import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { drawFilm } from '../../recap/film/drawFilm'
import { COLORS } from '../../recap/film/theme'
import { releaseCanvas } from '../../recap/film/layers'
import { entryTime, indexAt, stillTime } from '../../recap/film/timeline'
import TextView from './TextView'

// The film on screen (SPEC 5.5): a full-bleed <canvas> that drawFilm paints
// every animation frame, with the controls floating over it in two 44 px
// bars, like a story.
//
//   tap the right 70% / Next / ArrowRight   the next part
//   tap the left 30% / Back / ArrowLeft     restart this part (more than 1 s
//                                           in), else the one before
//   press and hold (250 ms)                 pause while held; letting go (or
//                                           a system gesture cancelling the
//                                           touch) resumes, and is never a tap
//   Space / the Pause button                pause or play
//   Escape / ×                              close
//
// The clock is time-based (performance.now), so a slow phone drops frames
// but never slows the film. It pauses when the page is hidden, while "Show
// as text" is open, and at the end (t >= total), where the last frame (the
// poster) stays and onEnd opens the end screen.
//
// Reduced motion: step mode. Each part is shown complete (its still time)
// and parts change by a cut, on a tap or after max(6 s, the part's length).
//
// Screen readers get the current part's caption in a polite live region and
// every caption in a hidden list; the canvas itself is aria-hidden.
// "Not in your video" (mode 'app') marks parts the shared video leaves out,
// "Different in your video" parts it shows differently (`inVideo`: the share
// plan's beat ids); "What friends see" marks the share preview.
//
// A part whose drawing throws is reported once (onBeatError) and skipped:
// the film moves on to the next part, never freezing on a broken frame.

const BAR_PX = 44
const CONTENT_U = 465 // the frame's content zone, y 80-545
const CONTENT_TOP_U = 80
const WATERMARK_TOP_U = 560 // the top of the watermark's letters (baseline 572)
// The bars over the film: white at 88% (the Daylight look), solid on a short screen
const BAR_BG = 'rgba(255, 255, 255, 0.88)'
const BAR_BG_SOLID = COLORS.bg
const MAX_SCALE = 4 / 3
const HOLD_MS = 250
const FALLBACK_STAGE = { width: 390, height: 763 }
const NO_BEATS = new Set()

const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())
const raf = (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(() => cb(now()), 16))
const caf = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id))

// SPEC 3.4: the canvas keeps 9:16 and the content zone always fits between
// the two bars
export function frameLayout(stageWidth, stageHeight) {
  const w = stageWidth > 0 ? stageWidth : FALLBACK_STAGE.width
  const h = stageHeight > 0 ? stageHeight : FALLBACK_STAGE.height
  const s = Math.max(0.1, Math.min(w / 360, (h - 2 * BAR_PX) / CONTENT_U, MAX_SCALE))
  const width = 360 * s
  const height = 640 * s
  const top = BAR_PX + ((h - 2 * BAR_PX) - CONTENT_U * s) / 2 - CONTENT_TOP_U * s
  const u = (px) => Math.max(0, Math.min(640, (px - top) / s))
  return {
    s,
    width,
    height,
    left: (w - width) / 2,
    top,
    // The band of the frame (in u) between the two bars: always holds the
    // content zone; the cover and the end card fit their decorative holes
    // (and the end card its header card) into it (drawFilm's `view`)
    view: { top: u(BAR_PX), bottom: u(h - BAR_PX) },
    // On a short screen the watermark falls under the bottom bar: the bar is
    // then solid, so its letters never show through Back and Next (the
    // video and poster still carry the watermark; nothing covers it there)
    solidBottomBar: top + WATERMARK_TOP_U * s > h - BAR_PX,
  }
}

// Reduced motion: how long a part stays before the cut
const stepHold = (beat) => Math.max(6, beat?.dur || 6)

// The part after i that still draws (the end card always counts)
function nextPlayable(list, i, broken) {
  const last = list.length - 1
  let j = i + 1
  while (j < last && broken.has(list[j].id)) j += 1
  return Math.min(j, Math.max(0, last))
}

const isTyping = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '') || el?.isContentEditable === true
const isControl = (el) => /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(el?.tagName || '')

function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <rect x="4" y="3" width="3.5" height="12" rx="1" fill="currentColor" />
      <rect x="10.5" y="3" width="3.5" height="12" rx="1" fill="currentColor" />
    </svg>
  )
}

function PlayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path d="M5 3.2v11.6a.8.8 0 0 0 1.2.7l9.3-5.8a.8.8 0 0 0 0-1.4L6.2 2.5A.8.8 0 0 0 5 3.2z" fill="currentColor" />
    </svg>
  )
}

export default function FilmPlayer({
  plan,
  prep,
  year,
  mode = 'app',
  notInVideo = NO_BEATS,
  inVideo = NO_BEATS,
  reducedMotion = false,
  startAt = 0,
  onEnd,
  onClose,
  onBeatError,
  onPlayingChange,
  onFirstPlay,
  onTextView,
}) {
  const beats = useMemo(() => plan?.beats || [], [plan])
  const total = plan?.total || 0
  const lastIndex = Math.max(0, beats.length - 1)
  const start = Math.max(0, Math.min(Number(startAt) || 0, Math.max(0, total - 0.001)))

  const sectionRef = useRef(null)
  const stageRef = useRef(null)
  const canvasRef = useRef(null)
  const segRefs = useRef([])
  const layoutRef = useRef({ drawScale: 1, view: undefined })
  // The clock: t = offset + (now - t0) / 1000 while running. In step mode
  // (reduced motion) it measures the time on the current part.
  const clockRef = useRef({ offset: reducedMotion ? 0 : start, t0: 0, running: false })
  const stepRef = useRef(reducedMotion ? indexAt(plan || { beats: [] }, start) : 0)
  const endedRef = useRef(false)
  const brokenRef = useRef(new Set())
  const holdTimerRef = useRef(null)
  const heldRef = useRef(false)
  const swallowClickRef = useRef(false)
  const firstPlayRef = useRef(false)

  const [index, setIndex] = useState(() => (reducedMotion ? stepRef.current : indexAt(plan || { beats: [] }, start)))
  const [userPaused, setUserPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const [textOpen, setTextOpen] = useState(false)
  const [ended, setEnded] = useState(false)
  const [layout, setLayout] = useState(() => frameLayout(0, 0))

  const playing = !userPaused && !held && !textOpen && !ended && beats.length > 0

  // The latest props for the animation loop (it outlives renders)
  const live = useRef({})
  live.current = { plan, prep, onEnd, onBeatError, reducedMotion, mode }

  const currentT = useCallback(() => {
    const c = clockRef.current
    return c.running ? c.offset + (now() - c.t0) / 1000 : c.offset
  }, [])

  // ---- Drawing ----

  const handleBeatError = useCallback((beatId, error) => {
    if (brokenRef.current.has(beatId)) return
    brokenRef.current.add(beatId)
    try {
      live.current.onBeatError?.(beatId, error)
    } catch {
      // the handler must not break the frame
    }
  }, [])

  const paint = useCallback((t) => {
    const canvas = canvasRef.current
    const { prep: p } = live.current
    if (!canvas || !p) return
    let ctx = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx) return
    drawFilm(ctx, t, p, layoutRef.current.drawScale, handleBeatError, layoutRef.current.view)
  }, [handleBeatError])

  // Progress segments, straight on the DOM (no React render per frame)
  const paintProgress = useCallback((i, fraction) => {
    segRefs.current.forEach((el, j) => {
      if (!el) return
      const f = j < i ? 1 : j > i ? 0 : Math.max(0, Math.min(1, fraction))
      el.style.transform = `scaleX(${f})`
    })
  }, [])

  // Draw what the clock says, and keep the index, progress and end in step
  const render = useCallback(() => {
    const { plan: p, reducedMotion: rm } = live.current
    const list = p?.beats || []
    if (!list.length) return
    if (rm) {
      const i = Math.min(stepRef.current, list.length - 1)
      const beat = list[i]
      const elapsed = currentT()
      const isLast = i === list.length - 1
      paint(isLast ? p.total - 0.001 : stillTime(beat))
      paintProgress(i, elapsed / stepHold(beat))
      setIndex(i)
      return
    }
    const t = Math.min(currentT(), p.total)
    paint(Math.min(t, p.total - 0.001))
    const i = indexAt(p, t)
    const beat = list[i]
    paintProgress(i, (t - beat.start) / beat.dur)
    setIndex(i)
  }, [currentT, paint, paintProgress])

  // ---- The clock ----

  const runClock = useCallback((run) => {
    const c = clockRef.current
    if (run && !c.running) {
      c.t0 = now()
      c.running = true
    } else if (!run && c.running) {
      c.offset = currentT()
      c.running = false
    }
  }, [currentT])

  const finish = useCallback(() => {
    if (endedRef.current) return
    endedRef.current = true
    const c = clockRef.current
    c.running = false
    const p = live.current.plan
    if (live.current.reducedMotion) {
      stepRef.current = Math.max(0, (p?.beats?.length || 1) - 1)
      c.offset = 0
    } else {
      c.offset = p?.total || 0
    }
    paint((p?.total || 0) - 0.001)
    paintProgress(p?.beats?.length || 0, 1)
    setIndex(Math.max(0, (p?.beats?.length || 1) - 1))
    setEnded(true)
    live.current.onEnd?.()
  }, [paint, paintProgress])

  const seek = useCallback((t) => {
    const p = live.current.plan
    const c = clockRef.current
    c.offset = Math.max(0, Math.min(t, p?.total || 0))
    if (c.running) c.t0 = now()
    if (endedRef.current && c.offset < (p?.total || 0)) {
      endedRef.current = false
      setEnded(false)
    }
    render()
  }, [render])

  const goStep = useCallback((i) => {
    const c = clockRef.current
    stepRef.current = Math.max(0, Math.min(i, lastIndex))
    c.offset = 0
    if (c.running) c.t0 = now()
    if (endedRef.current) {
      endedRef.current = false
      setEnded(false)
    }
    render()
  }, [lastIndex, render])

  const next = useCallback(() => {
    if (reducedMotion) {
      const i = stepRef.current
      if (i >= lastIndex || endedRef.current) finish()
      else goStep(nextPlayable(beats, i, brokenRef.current))
      return
    }
    const i = indexAt(plan, currentT())
    if (i >= lastIndex || endedRef.current) finish()
    else seek(entryTime(plan, nextPlayable(beats, i, brokenRef.current)))
  }, [reducedMotion, plan, beats, lastIndex, currentT, finish, goStep, seek])

  const back = useCallback(() => {
    if (reducedMotion) {
      const i = stepRef.current
      if (currentT() > 1 || i === 0) goStep(i)
      else goStep(i - 1)
      return
    }
    const t = currentT()
    const i = indexAt(plan, Math.min(t, total))
    const beat = beats[i]
    if (beat && t - beat.start > 1) seek(entryTime(plan, i))
    else if (i > 0) seek(entryTime(plan, i - 1))
    else seek(0)
  }, [reducedMotion, plan, total, beats, currentT, goStep, seek])

  // Start, stop and run the clock with `playing`
  useEffect(() => {
    runClock(playing)
    onPlayingChange?.(playing)
    if (playing && !firstPlayRef.current) {
      firstPlayRef.current = true
      onFirstPlay?.()
    }
    if (!playing) {
      render()
      return undefined
    }
    let id = null
    const tick = () => {
      id = null
      const { plan: p, reducedMotion: rm } = live.current
      const list = p?.beats || []
      if (rm) {
        const i = Math.min(stepRef.current, list.length - 1)
        if (currentT() >= stepHold(list[i])) {
          if (i >= list.length - 1) {
            finish()
            return
          }
          stepRef.current = nextPlayable(list, i, brokenRef.current)
          const c = clockRef.current
          c.offset = 0
          c.t0 = now()
        }
      } else {
        if (currentT() >= p.total) {
          finish()
          return
        }
        // A part that can't draw is skipped, never left on screen
        const i = indexAt(p, currentT())
        if (i < list.length - 1 && brokenRef.current.has(list[i].id)) {
          const c = clockRef.current
          c.offset = entryTime(p, nextPlayable(list, i, brokenRef.current))
          c.t0 = now()
        }
      }
      render()
      if (clockRef.current.running && !endedRef.current) id = raf(tick)
    }
    id = raf(tick)
    return () => {
      if (id !== null) caf(id)
    }
    // (onPlayingChange and onFirstPlay are read when playing changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  // ---- Size: the canvas fills the stage, 9:16, sharp on the screen ----

  const measure = useCallback(() => {
    const stage = stageRef.current
    const next = frameLayout(stage?.clientWidth || 0, stage?.clientHeight || 0)
    const canvas = canvasRef.current
    if (canvas) {
      const dpr = Math.min(typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1, 2)
      const bw = Math.max(1, Math.min(Math.round(next.width * dpr), 1080))
      const bh = Math.max(1, Math.min(Math.round(next.height * dpr), 1920))
      if (canvas.width !== bw) canvas.width = bw
      if (canvas.height !== bh) canvas.height = bh
      layoutRef.current.drawScale = bw / 360
    }
    layoutRef.current.view = next.view
    setLayout((prev) => (prev.width === next.width && prev.height === next.height && prev.left === next.left && prev.top === next.top && prev.solidBottomBar === next.solidBottomBar ? prev : next))
    render()
  }, [render])

  useLayoutEffect(() => {
    measure()
    const stage = stageRef.current
    let observer = null
    if (typeof ResizeObserver === 'function' && stage) {
      observer = new ResizeObserver(() => measure())
      observer.observe(stage)
    }
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure])

  // Unmount: give the canvas's memory back at once. iOS Safari has a total
  // canvas budget, the frame can be 1080 x 1920, and a player is mounted
  // again for every replay and "Preview what friends see" (verify round 3)
  useEffect(() => {
    const canvas = canvasRef.current
    return () => releaseCanvas(canvas)
  }, [])

  // A new plan or prep (a part was dropped): draw it at once
  useEffect(() => {
    render()
  }, [plan, prep, render])

  // ---- Page hidden, keys ----

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setUserPaused(true)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (textOpen) return
      const target = event.target
      if (event.key === 'Escape') {
        if (isTyping(target)) return
        onClose?.()
      } else if (event.key === ' ' || event.key === 'Spacebar') {
        if (isControl(target) || isTyping(target)) return
        event.preventDefault()
        setUserPaused((paused) => !paused)
      } else if (event.key === 'ArrowRight') {
        if (isTyping(target)) return
        next()
      } else if (event.key === 'ArrowLeft') {
        if (isTyping(target)) return
        back()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [textOpen, onClose, next, back])

  useEffect(() => () => clearTimeout(holdTimerRef.current), [])

  // Keyboard and screen reader users start on the film
  useEffect(() => {
    sectionRef.current?.focus()
  }, [])

  // ---- Touch: taps and holds ----

  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return
    // A mouse held and let go over the bars still ends the hold (touch
    // captures by itself)
    try {
      event.currentTarget?.setPointerCapture?.(event.pointerId)
    } catch {
      // not a live pointer
    }
    swallowClickRef.current = false
    clearTimeout(holdTimerRef.current)
    holdTimerRef.current = setTimeout(() => {
      heldRef.current = true
      setHeld(true)
    }, HOLD_MS)
  }

  const endHold = () => {
    clearTimeout(holdTimerRef.current)
    holdTimerRef.current = null
    if (heldRef.current) {
      heldRef.current = false
      setHeld(false)
      // the click that follows a hold is not a tap
      swallowClickRef.current = true
    }
  }

  const onPointerUp = () => endHold()

  // A system gesture took the touch (an edge swipe, a notification): resume,
  // and never treat it as a tap
  const onPointerCancel = () => {
    endHold()
    swallowClickRef.current = true
  }

  const onTap = (event) => {
    if (swallowClickRef.current) {
      swallowClickRef.current = false
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width > 0 && event.clientX - rect.left < rect.width * 0.3) back()
    else next()
  }

  // ---- What's on screen ----

  const openText = () => {
    setTextOpen(true)
    onTextView?.()
  }

  const beat = beats[Math.min(index, lastIndex)] || null
  // (a part the video still has, shown differently: the map with fewer
  // pins, a private hero with its score only; verify round 3)
  const chip = mode === 'preview'
    ? 'What friends see'
    : (beat && notInVideo?.has?.(beat.id) ? (inVideo?.has?.(beat.id) ? 'Different in your video' : 'Not in your video') : null)
  const caption = beat?.caption || ''
  const barStyle = { backgroundColor: BAR_BG, height: BAR_PX }
  const bottomBarStyle = { backgroundColor: layout.solidBottomBar ? BAR_BG_SOLID : BAR_BG, height: BAR_PX }

  return (
    // A page drawn over the app shell, not a pop-up: no aria-modal, which
    // the hidden Feed would take for one of its own pop-ups and close
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label={`Your ${year} on Dogleg`}
      className="fixed inset-0 z-[70] bg-white text-gray-900 outline-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      <div
        ref={stageRef}
        className="relative w-full h-full overflow-hidden"
        data-testid="film-stage"
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          data-testid="film-canvas"
          className="absolute block"
          style={{ left: layout.left, top: layout.top, width: layout.width, height: layout.height }}
        />

        {/* Taps and holds on the film */}
        <div
          className="absolute inset-0 cursor-pointer"
          data-testid="film-tap"
          onClick={onTap}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onContextMenu={(event) => event.preventDefault()}
          style={{
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
            userSelect: 'none',
            touchAction: 'manipulation',
          }}
        />

        {/* Top bar: progress, brand, Show as text, Pause, Close */}
        <div className="absolute top-0 inset-x-0 z-10" style={barStyle}>
          <div className="absolute top-0 inset-x-2 flex gap-1" aria-hidden="true">
            {beats.map((b, i) => (
              <span key={`${b.id}-${i}`} className="relative h-[3px] flex-1 overflow-hidden rounded-full bg-gray-900/10">
                <span
                  ref={(el) => { segRefs.current[i] = el }}
                  className="absolute inset-0 origin-left bg-green-600"
                  style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
                />
              </span>
            ))}
          </div>
          <div className="flex h-full items-center justify-between pl-3 pr-1 pt-[2px]">
            <span className="text-sm font-bold text-green-700">
              dogleg.io
              <span className="sr-only">{` Part ${Math.min(index, lastIndex) + 1} of ${beats.length}`}</span>
            </span>
            <div className="flex items-center">
              <button
                type="button"
                onClick={openText}
                className="px-2 min-h-[42px] text-[13px] font-semibold text-gray-700 hover:text-gray-900"
              >
                Show as text
              </button>
              <button
                type="button"
                onClick={() => setUserPaused((paused) => !paused)}
                aria-label={playing ? 'Pause film' : 'Play film'}
                className="w-11 min-h-[42px] flex items-center justify-center text-gray-700 hover:text-gray-900"
              >
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-11 min-h-[42px] flex items-center justify-center text-2xl leading-none text-gray-700 hover:text-gray-900"
              >
                ×
              </button>
            </div>
          </div>
        </div>

        {/* Bottom bar: Back, the chip, Next */}
        <div className="absolute bottom-0 inset-x-0 z-10 flex items-center justify-between px-1" style={bottomBarStyle} data-testid="film-bottom-bar">
          <button
            type="button"
            onClick={back}
            className="px-3 min-w-[44px] min-h-[44px] text-sm font-medium text-gray-700 hover:text-gray-900"
          >
            ‹ Back
          </button>
          {chip && (
            <span className="px-2.5 py-1 rounded-full bg-green-50 border border-green-200 text-[13px] font-semibold text-green-800 whitespace-nowrap">
              {chip}
            </span>
          )}
          <button
            type="button"
            onClick={next}
            className="px-3 min-w-[44px] min-h-[44px] text-sm font-bold text-green-700 hover:text-green-800"
          >
            Next ›
          </button>
        </div>

        {textOpen && <TextView captions={plan?.captions || beats.map((b) => b.caption)} onClose={() => setTextOpen(false)} />}
      </div>

      {/* For screen readers: the part on screen, and the whole film */}
      <p className="sr-only" aria-live="polite" data-testid="film-caption">{caption}</p>
      <ol className="sr-only" aria-label="The film, part by part">
        {(plan?.captions || beats.map((b) => b.caption)).map((c, i) => <li key={i}>{c}</li>)}
      </ol>
    </section>
  )
}
