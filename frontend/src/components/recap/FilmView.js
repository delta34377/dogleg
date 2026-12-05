import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildFilmData } from '../../recap/derive'
import { listSwitches, withSwitches } from '../../recap/switches'
import { planFilm } from '../../recap/plan'
import { formatIndex, localDateString, monthShort } from '../../recap/format'
import { loadFilmAssets } from '../../recap/film/fonts'
import { loadBasemap, prepareFilm } from '../../recap/film/prepare'
import { sharedLayers } from '../../recap/film/layers'
import { releasePhotos, warmPhotos } from '../../recap/film/photoLoader'
import { validatePlan } from '../../recap/film/validate'
import { renderPoster } from '../../recap/film/poster'
import { probeVideo, exportFilm, preloadEncoder } from '../../recap/film/exportFilm'
import { entryTime } from '../../recap/film/timeline'
import { BEAT_ORDER, CANNOT_EXCLUDE, DEFAULT_TOGGLES } from '../../recap/contracts'
import { CELL, EYEBROW_BEST, EYEBROW_NINE, UNDER_PAR_CELLS } from '../../recap/copy'
import { buildShortInviteUrl } from '../../utils/invite'
import { SITE_ORIGIN } from '../../utils/siteUrl'
import { reportError } from '../../utils/monitoring'
import { trackEvent } from '../../utils/track'
import FilmPlayer from './FilmPlayer'
import EndScreen from './EndScreen'
import StoryFallback, { drawRecapImage, canvasToBlob, storyPicture } from './StoryFallback'

// The year film's conductor (SPEC 5.2-5.8, build plan 3.8 and 3.9).
//
// ONE FILM (founder, 2026-12-05): what the golfer watches here is exactly
// what the video and the poster show. The film data is built once
// (recap/derive.js), and one plan is made from it with the golfer's four
// switches (Course names, Map, Your handicap, Photos; recap/switches.js),
// then prepared once (fonts, the logo, measured text, the photos) and
// validated. That one { plan, prep } is what the player plays, what the
// poster is drawn from (its last frame, recap/film/poster.js) and what the
// MP4 encodes (recap/film/exportFilm.js). Private rounds are in it like any
// other round.
//
// A switch on the end screen makes the film again (rebuild): a new plan,
// prepared again, a new poster, and the video made again; "Watch again"
// plays that new film (and waits for it while it is being made, saying so
// on the button; the photos part waits only REBUILD_PHOTOS_MS for its
// photos then, since the film has played and they are loaded). A part
// that can't draw (in the player, the poster or the video) is dropped from
// the one film, and the film made again without it; if the cover or the end
// card can't draw, or anything else in the engine fails (or takes more than
// 8 s), the golfer gets the v1 story instead (StoryFallback), and Sentry
// gets the error. Nothing here ever leaves a spinner or a frozen frame.
//
// The poster is drawn in an idle moment after the film starts (or, when the
// end screen opens first, before the video), and again after every
// rebuild. The MP4 is made only once the end screen is open,
// only when the video switch is on (wrap.settings.video), never for the
// lite film, and only after a quick check that this phone can encode H.264
// and share a file (probeVideo). The poster and the video are never drawn
// at the same time (one job queue). Any failure falls back to the poster on
// its own: an unsupported phone, an encoder error, a stall (no progress for
// 8 s), a part that can't draw (dropped, then made again), or the phone
// locking while it works (made again when it comes back, up to twice).
// While "Watch again" plays, the encode waits.

const PREPARE_CAP_MS = 8000
// The photos part's prepare waits for its photos no longer than this before
// PREPARE_CAP_MS runs out: what is left is for the rest of preparing, and
// for preparing again without the part when too few of them came (review
// of the photos part, round 1: slow fonts plus slow photos went past 8 s
// and the golfer got the v1 story)
export const PHOTOS_MARGIN_MS = 2000
// The film made again after a switch (or a part dropped from the poster or
// the video) waits this long for the photos part's photos. Every photo the
// film already had is kept loaded (photoLoader's cache), so the film made
// again has at least those at once; one that failed is asked for again,
// and waiting the whole budget for it only held "Watch again", the poster
// and the video for seconds (review of the one film: 5 s per switch with
// one slow photo). One that comes later is in the next film made
export const REBUILD_PHOTOS_MS = 300
const ENCODE_DEBOUNCE_MS = 600
const STALL_MS = 8000
const WATCHDOG_TICK_MS = 1000
const MAX_HIDE_RESTARTS = 2
const MAX_FILM_ROUNDS = 150

const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

function named(name, message, extra = {}) {
  const error = new Error(message)
  error.name = name
  return Object.assign(error, extra)
}

function withTimeout(promise, ms, message) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(named('TimeoutError', message, { stage: 'prepare' })), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function objectUrl(blob) {
  try {
    return blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null
  } catch {
    return null
  }
}

function revokeUrl(url) {
  try {
    if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
  } catch {
    // already gone
  }
}

// The poster fallback (v1's share image) follows the film: no HANDICAP tile
// when "Your handicap" is off, and the film's own reading of it when on
// (v1 alone would call an index that started in May "first one")
export function fallbackHandicapTile(handicap, on) {
  const h = handicap
  if (!on || !h || h.kind == null || h.end == null) return false
  let sub = 'steady all year'
  if (h.kind === 'down' && Number.isFinite(h.delta)) sub = `down ${h.delta.toFixed(1)} since ${monthShort(h.sinceMonth) || 'Jan'}`
  else if (h.kind === 'up' && h.start != null) sub = `from ${formatIndex(h.start)}`
  // (a first index: "first one" under the year's end index read as the
  // first one being that number; final pass round 5)
  // (no 1 January index: the index is new this year, as the simpler
  // version's picture says; review of the share-safe rule, round 0)
  else if (h.kind === 'first') sub = Number.isInteger(h.firstRounds) ? `built from ${h.firstRounds} rounds` : 'new this year'
  return { label: 'HANDICAP', value: formatIndex(h.end), sub }
}

// The picture that stands in for the film's poster when its last frame
// can't be drawn (v1's share card, StoryFallback drawRecapImage). It says
// what the film's end card says (endCells, plan.js), never more: `plan` is
// the film's plan and `film` its data with the same switches
// (withSwitches(data, plan.toggles)).
//   year, rounds, holes, strokes   the film's totals;
//   courses   the film's course count, when the end card has COURSES;
//   best      the best round part's score and its to-par as the film shows
//             it, labelled as the end card labels it (BEST ROUND, BEST
//             NINE, MY ROUND); none without the part;
//   handicap  the film's reading (fallbackHandicapTile), only when the film
//             has its handicap part ("Your handicap" on);
//   under     the end card's under-par cell as it is (its label and number,
//             e.g. BIRDIES & EAGLES 15; the lite film: BIRDIES and v1's
//             count), with the birdies part's "including N holes in one"
//             when the film says it (review of the one film: the picture
//             split it into BIRDIES 13 "+ 1 eagle, 1 hole in one", a 13 the
//             film never shows);
//   pars      the end card's PARS cell (a year with no birdie or better);
//   Dogleg Score   only when the end card has its DOGLEG SCORE cell.
// Never a name, a date, reactions, badges or weeks in a row (the film never
// shows them).
export function filmPicture(plan, film) {
  const beats = plan?.beats || []
  const best = beats.find((b) => b.id === 'best')
  const end = beats.find((b) => b.id === 'end')
  const cells = end?.data?.cells || []
  const has = (label) => cells.some((c) => c.label === label)
  const totals = film?.totals || {}
  const c = film?.holes?.counts || {}
  const underCell = cells.find((x) => UNDER_PAR_CELLS.includes(x.label)) || null
  const including = beats.find((b) => b.id === 'birdies')?.data?.including || null
  const n = (v) => (Number.isInteger(v) && v > 0 ? v : 0)
  const eyebrow = best?.data?.eyebrow
  const dog = cells.find((x) => x.label === CELL.DOGLEG_SCORE)
  return Object.freeze({
    picture: true,
    year: film?.year ?? plan?.year,
    rounds: n(totals.rounds),
    holes: n(totals.holes),
    strokes: n(totals.shots),
    courses: has(CELL.COURSES) ? n(film?.clubsTotal) : 0,
    best: best ? Object.freeze({
      score: best.data.score,
      toPar: best.data.toPar || null,
      label: eyebrow === EYEBROW_BEST ? CELL.BEST_ROUND : eyebrow === EYEBROW_NINE ? CELL.BEST_NINE : CELL.MY_ROUND,
    }) : null,
    handicap: null,
    handicapTile: beats.some((b) => b.id === 'handicap') ? fallbackHandicapTile(film?.handicap, true) : false,
    under: underCell ? Object.freeze({ label: underCell.label, value: underCell.value, sub: including }) : null,
    birdies: 0,
    eagles: 0,
    aces: 0,
    pars: has(CELL.PARS) ? n(c.pars) : 0,
    dogleg: dog ? Object.freeze({ label: CELL.DOGLEG_SCORE, value: dog.value }) : null,
    reactions: 0,
    badges: 0,
    streak: 0,
  })
}

// The photos part's caption, said again from the photos that loaded
// (beats/photos.js prepare `said`): a photo that failed or came late is not
// in the screen reader's caption or "Show as text" (review of the photos
// part, round 1). Otherwise the plan and its prep as they are
export function withLoadedCaptions(plan, prep) {
  const said = prep?.byBeat?.photos?.said
  const at = plan.beats.findIndex((b) => b.id === 'photos')
  if (at < 0 || typeof said !== 'string' || !said || plan.beats[at].caption === said) return { plan, prep }
  const beats = plan.beats.map((b, i) => (i === at ? { ...b, caption: said } : b))
  const next = { ...plan, beats, captions: beats.map((b) => b.caption) }
  return { plan: next, prep: { ...prep, plan: next } }
}

// Start loading the film's fixed assets: its font, the dog and the map's
// state outlines. The page calls it as it opens (YearRecap), while the
// year's data loads; the film's own calls (the start effect's
// loadFilmAssets, prepareFilm's loadBasemap) get the same promises. Never
// throws
export function warmFilmAssets() {
  try {
    loadFilmAssets()
    loadBasemap()
  } catch {
    // the film itself loads them again
  }
}

// Start loading the photos part's photos (the film's, as planned with
// every switch on); never throws
export function warmFilmPhotos(makePlan) {
  try {
    const photos = makePlan().beats.find((b) => b.id === 'photos')
    if (photos) warmPhotos(photos.data.items)
  } catch {
    // the film itself reports any planning failure
  }
}

const prefersReducedMotion = () => {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)')?.matches === true
  } catch {
    return false
  }
}

// ---- The local error boundary (the app's ErrorBoundary has no fallback) ----

class FilmBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    reportError(error, info?.componentStack)
    trackEvent('recap_film_error', { year: this.props.year, stage: 'play' })
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function Preparing({ year, onClose }) {
  return (
    <section
      aria-label={`Your ${year} on Dogleg`}
      className="fixed inset-0 z-[70] flex flex-col bg-white text-gray-900"
    >
      <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between">
        <span className="text-sm font-bold text-green-700">dogleg.io</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-2xl leading-none text-gray-700"
        >
          ×
        </button>
      </div>
      <div className="flex-1 flex items-center justify-center" role="status">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-b-2 border-green-600" aria-hidden="true" />
          <p className="mt-4 text-gray-600">Adding up your year…</p>
        </div>
      </div>
    </section>
  )
}

// The part that now follows a dropped one, in a plan made without it
function following(plan, beatId) {
  const order = BEAT_ORDER.indexOf(beatId)
  const at = plan.beats.findIndex((b) => BEAT_ORDER.indexOf(b.id) > order)
  return Math.max(0, at)
}

// The switches a dropped part takes away (the switch would change nothing)
const SWITCH_OF = Object.freeze({ map: 'map', handicap: 'handicap', photos: 'photos' })

function FilmViewInner({ recap, wrap, year, username, onClose, onFallback, playOnceRef = null, storyShareRef = null }) {
  const reducedMotion = useMemo(prefersReducedMotion, [])
  const link = useMemo(() => buildShortInviteUrl(username, 'recap') || SITE_ORIGIN, [username])

  // phase: loading | film (the player) | end (the end screen)
  const [phase, setPhase] = useState('loading')
  const [ready, setReady] = useState(null) // the one film as it stands: { plan, prep, gen }, null while it is made again
  const [planned, setPlanned] = useState(null) // the last plan made (prep pending): the poster's words meanwhile
  const [toggles, setToggles] = useState(() => ({ ...DEFAULT_TOGGLES }))
  const [listed, setListed] = useState({ courseNames: false, map: false, handicap: false, photos: false })
  const [poster, setPoster] = useState({ status: 'pending', blob: null, url: null })
  const [video, setVideo] = useState({ status: 'off', progress: 0, file: null, res: null })
  const [player, setPlayer] = useState(null) // { plan, prep, startAt, key }
  const [replayWaiting, setReplayWaiting] = useState(false)

  const mountedRef = useRef(true)
  const filmRef = useRef(null)
  const assetsRef = useRef(null)
  const excludeRef = useRef(new Set())
  const reportedRef = useRef(new Set())
  const togglesRef = useRef({ ...DEFAULT_TOGGLES })
  const readyRef = useRef(null) // { plan, prep, gen }
  const genRef = useRef(0)
  const queueRef = useRef(Promise.resolve())
  const encodeRef = useRef(null) // { controller, gen, reason }
  const videoRef = useRef(video)
  const probeRef = useRef(null) // the promise, once started
  const probeResultRef = useRef(null)
  const hideAbortsRef = useRef(0)
  const restartsRef = useRef(0)
  const endOpenRef = useRef(false)
  const waitersRef = useRef([])
  const debounceRef = useRef(null)
  const posterUrlRef = useRef(null)
  const posterGenRef = useRef(0) // the film whose poster is drawn (or being drawn)
  const idleRef = useRef(false) // the first poster's idle moment, asked for once
  const finishedRef = useRef(false)
  const fellBackRef = useRef(false)
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  const film = filmRef.current
  const videoAllowed = wrap?.settings?.video === true && !!film && film.lite !== true

  const updateVideo = useCallback((next) => {
    const value = typeof next === 'function' ? next(videoRef.current) : next
    videoRef.current = value
    if (mountedRef.current) setVideo(value)
  }, [])

  // ---- Falling back and reporting ----

  const fallBack = useCallback((stage, error) => {
    if (fellBackRef.current || !mountedRef.current) return
    fellBackRef.current = true
    if (error) reportError(error)
    trackEvent('recap_film_error', { year, stage })
    encodeRef.current?.controller.abort()
    onFallback()
  }, [year, onFallback])

  const reportBeats = useCallback((ids, stage) => {
    for (const id of ids) {
      if (reportedRef.current.has(`${stage}:${id}`)) continue
      reportedRef.current.add(`${stage}:${id}`)
      reportError(new Error(`year film: the ${id} part failed (${stage})`))
      trackEvent('recap_film_error', { year, stage, beat: id })
    }
  }, [year])

  // ---- The one film ----

  // The plan as the switches stand, without the parts that can't draw
  const makePlan = useCallback(() => planFilm(filmRef.current, {
    toggles: togglesRef.current,
    exclude: [...excludeRef.current],
  }), [])

  // Plan, prepare and validate; a part that can't draw is dropped and the
  // plan made once more. Throws (with .stage) when the film can't be made.
  // `startedAt` (Date.now()): when the PREPARE_CAP_MS limit around this
  // started; the photos part waits for its photos until PHOTOS_MARGIN_MS
  // before it runs out, at most.
  // `photosMs`: how long the photos part may wait for its photos, at most
  // (photoLoader's own budget when none)
  const preparePlan = useCallback(async (startedAt = Date.now(), photosMs = null) => {
    const assets = assetsRef.current || {}
    const photoOptions = {
      deadline: startedAt + PREPARE_CAP_MS - PHOTOS_MARGIN_MS,
      ...(Number.isFinite(photosMs) ? { budgetMs: photosMs } : {}),
    }
    let plan
    try {
      plan = makePlan()
    } catch (error) {
      throw Object.assign(error, { stage: 'derive' })
    }
    let prep = await prepareFilm(plan, { fonts: assets.fonts, logo: assets.logo, photoOptions })
    const bad = validatePlan(plan, prep)
    if (bad.length === 0) return withLoadedCaptions(plan, prep)
    // (a part dropped for an expected reason, the photos part's photos not
    // there in time, is no fault: not reported)
    reportBeats(bad.filter((id) => !(prep.quiet || []).includes(id)), 'validate')
    if (bad.some((id) => CANNOT_EXCLUDE.includes(id))) {
      throw named('ValidateError', `year film: ${bad.join(', ')} can't be drawn`, { stage: 'validate' })
    }
    bad.forEach((id) => excludeRef.current.add(id))
    try {
      plan = makePlan()
    } catch (error) {
      throw Object.assign(error, { stage: 'derive' })
    }
    prep = await prepareFilm(plan, { fonts: assets.fonts, logo: assets.logo, photoOptions })
    const still = validatePlan(plan, prep)
    if (still.length) {
      reportBeats(still, 'validate')
      throw named('ValidateError', `year film: ${still.join(', ')} can't be drawn`, { stage: 'validate' })
    }
    return withLoadedCaptions(plan, prep)
  }, [makePlan, reportBeats])

  // The film as it now stands. A part dropped from it (it couldn't draw, or
  // the photos part's photos weren't there in time) stays out, so its
  // switch would change nothing and is no longer offered (review of the
  // photos part, round 1)
  const adopt = useCallback((next, gen) => {
    const value = { ...next, gen }
    readyRef.current = value
    setReady(value)
    setPlanned(next.plan)
    const gone = Object.keys(SWITCH_OF).filter((id) => excludeRef.current.has(id)).map((id) => SWITCH_OF[id])
    if (gone.length) {
      setListed((prev) => (gone.some((k) => prev[k]) ? { ...prev, ...Object.fromEntries(gone.map((k) => [k, false])) } : prev))
    }
  }, [])

  // ---- The job queue: the poster and the encode never run together ----

  const enqueue = useCallback((job) => {
    const run = queueRef.current.then(() => (mountedRef.current ? job() : undefined))
    queueRef.current = run.catch(() => {})
    return run
  }, [])

  // While a film plays over the end screen, the encode waits between frames
  const waitIfPaused = useCallback(() => {
    if (endOpenRef.current || !mountedRef.current) return Promise.resolve()
    return new Promise((resolve) => waitersRef.current.push(resolve))
  }, [])

  const releaseWaiters = () => {
    const waiters = waitersRef.current
    waitersRef.current = []
    waiters.forEach((resolve) => resolve())
  }

  const abortEncode = useCallback((reason) => {
    const job = encodeRef.current
    if (job && !job.controller.signal.aborted) {
      job.reason = reason
      job.controller.abort()
    }
  }, [])

  // ---- The poster ----

  const setPosterBlob = useCallback((blob, status) => {
    const url = objectUrl(blob)
    revokeUrl(posterUrlRef.current)
    posterUrlRef.current = url
    setPoster({ status, blob: blob || null, url })
  }, [])

  // The film's last frame, from the very plan and prep the player plays (a
  // queue job: never while the video is drawn). A part that can't draw
  // there is dropped from the film; anything else gives the stand-in
  // picture (filmPicture: what the end card says)
  const drawPoster = useCallback(async (current, gen) => {
    if (!current || gen !== genRef.current || !mountedRef.current) return
    posterGenRef.current = gen
    let blob = null
    let status = 'ready'
    try {
      blob = await renderPoster(current.plan, current.prep)
    } catch (error) {
      if (error?.name === 'BeatError' && error.beatId) {
        beatErrorRef.current?.(error.beatId, 'poster', error)
        return
      }
      // The film's poster can't be drawn: v1's share card instead, no note
      status = 'fallback'
      reportError(error)
      trackEvent('recap_film_error', { year, stage: 'poster' })
      try {
        const canvas = await drawRecapImage({
          picture: filmPicture(current.plan, withSwitches(filmRef.current, current.plan.toggles)),
          username,
          inviteUrl: buildShortInviteUrl(username, 'recap'),
          scale: 3,
        })
        blob = await canvasToBlob(canvas)
        canvas.width = 0
        canvas.height = 0
      } catch {
        blob = null
      }
    }
    if (gen !== genRef.current || !mountedRef.current) return
    setPosterBlob(blob, status)
  }, [setPosterBlob, username, year])

  // ---- The video ----

  const startEncode = useCallback(() => {
    clearTimeout(debounceRef.current)
    const current = readyRef.current
    const v = videoRef.current
    if (!current || !endOpenRef.current || encodeRef.current || fellBackRef.current) return
    if (!(wrap?.settings?.video === true) || filmRef.current?.lite) return
    const probe = probeResultRef.current
    if (!probe?.ok) return
    if (v.status === 'ready' || v.status === 'failed' || v.status === 'stopped' || v.status === 'unsupported') return
    const gen = current.gen
    // The poster first: an end screen reached before its idle moment would
    // otherwise wait for the whole video
    if (posterGenRef.current !== gen) {
      posterGenRef.current = gen
      enqueue(() => drawPoster(current, gen))
    }
    const controller = new AbortController()
    const job = { controller, gen, reason: null }
    encodeRef.current = job
    updateVideo({ status: 'encoding', progress: 0, file: null, res: null })

    enqueue(async () => {
      if (encodeRef.current !== job || controller.signal.aborted || gen !== genRef.current) {
        if (encodeRef.current === job) encodeRef.current = null
        return
      }
      const started = nowMs()
      let lastPercent = -1
      // The stall watchdog: no progress for 8 s while the end screen shows
      let quiet = 0
      let lastTick = nowMs()
      const watchdog = setInterval(() => {
        const t = nowMs()
        const dt = t - lastTick
        lastTick = t
        if (!endOpenRef.current || (typeof document !== 'undefined' && document.hidden)) return
        quiet += dt
        if (quiet >= STALL_MS) abortEncode('stall')
      }, WATCHDOG_TICK_MS)
      const aborted = new Promise((resolve) => {
        if (controller.signal.aborted) resolve('aborted')
        else controller.signal.addEventListener('abort', () => resolve('aborted'), { once: true })
      })
      const params = (extra) => ({ year, res: null, ms: Math.round(nowMs() - started), restarts: restartsRef.current, ...extra })
      try {
        const encoding = Promise.resolve().then(() => exportFilm({
          plan: current.plan,
          prep: current.prep,
          year,
          size: probe,
          signal: controller.signal,
          waitIfPaused,
          onProgress: (p) => {
            quiet = 0
            const percent = Math.floor((Number(p) || 0) * 100)
            if (percent !== lastPercent && encodeRef.current === job) {
              lastPercent = percent
              updateVideo((prev) => ({ ...prev, status: 'encoding', progress: Math.max(0, Math.min(1, Number(p) || 0)) }))
            }
          },
        }))
        encoding.catch(() => {}) // (when the abort wins the race below)
        const file = await Promise.race([encoding, aborted])
        if (file === 'aborted' || controller.signal.aborted) {
          const reason = job.reason
          if (reason === 'stall') throw named('EncodeError', 'The video stopped making progress')
          return // replaced by a film made again, or the screen closed
        }
        if (!mountedRef.current || gen !== genRef.current) return
        const res = file?.res || (probe.height === 1920 ? 1080 : 720)
        updateVideo({ status: 'ready', progress: 1, file, res })
        trackEvent('recap_video', params({ ok: true, res }))
      } catch (error) {
        if (!mountedRef.current || gen !== genRef.current) return
        if (job.reason && job.reason !== 'stall') return
        if (error?.name === 'AbortError') {
          // The phone locked or the app was switched away: again when it's back
          hideAbortsRef.current += 1
          trackEvent('recap_video', params({ ok: false, stage: 'aborted' }))
          if (hideAbortsRef.current > MAX_HIDE_RESTARTS) {
            updateVideo({ status: 'stopped', progress: 0, file: null, res: null })
          } else {
            updateVideo({ status: 'encoding', progress: 0, file: null, res: null })
          }
          return
        }
        if (error?.name === 'BeatError' && error.beatId) {
          trackEvent('recap_video', params({ ok: false, stage: 'beat' }))
          // the film is made again without it (its jobs queue after this one)
          beatErrorRef.current?.(error.beatId, 'poster', error)
          return
        }
        console.error('Making the year film video failed:', error)
        trackEvent('recap_video', params({ ok: false, stage: 'encode' }))
        updateVideo({ status: 'failed', progress: 0, file: null, res: null })
      } finally {
        clearInterval(watchdog)
        if (encodeRef.current === job) encodeRef.current = null
      }
    }).then(() => {
      // A restart waiting for the page to come back, or an encode that was
      // replaced while it queued
      if (mountedRef.current && endOpenRef.current && !document.hidden
          && videoRef.current.status === 'encoding' && !encodeRef.current) {
        startEncodeRef.current?.()
      }
    })
  }, [wrap, year, enqueue, drawPoster, updateVideo, waitIfPaused, abortEncode])

  const startEncodeRef = useRef(startEncode)
  startEncodeRef.current = startEncode

  // The first time the end screen opens: is a video possible here at all?
  const ensureProbe = useCallback(() => {
    if (!(wrap?.settings?.video === true) || filmRef.current?.lite) return
    if (probeRef.current) {
      if (probeResultRef.current?.ok) startEncodeRef.current()
      return
    }
    updateVideo({ status: 'probing', progress: 0, file: null, res: null })
    probeRef.current = Promise.resolve()
      .then(() => probeVideo())
      .catch(() => ({ ok: false, reason: 'error' }))
      .then((result) => {
        probeResultRef.current = result || { ok: false, reason: 'error' }
        if (!mountedRef.current) return
        if (!probeResultRef.current.ok) {
          updateVideo({ status: 'unsupported', progress: 0, file: null, res: null })
          trackEvent('recap_video', { year, ok: false, res: null, ms: 0, stage: 'unsupported', restarts: 0 })
          return
        }
        updateVideo({ status: 'encoding', progress: 0, file: null, res: null })
        // The encoder chunk starts downloading now, not when the encode does
        preloadEncoder()
        startEncodeRef.current()
      })
  }, [wrap, year, updateVideo])

  // ---- Making the film again: after a switch, or a part that can't draw ----

  // restart: 'debounce' after a switch, 'now' after a dropped part.
  // keepPlaceAfter: the part the player couldn't draw; the player then goes
  // on with the film made without it, from the part that now follows it
  const rebuild = useCallback((restart, keepPlaceAfter = null) => {
    const gen = genRef.current + 1
    genRef.current = gen
    posterGenRef.current = gen
    // (a paused encode never holds the queue: the export is raced against
    // this abort)
    abortEncode('replan')
    readyRef.current = null
    setReady(null)
    clearTimeout(debounceRef.current)
    // The file made from the old film is thrown away
    const v = videoRef.current
    if (v.status === 'ready' || v.status === 'encoding') {
      updateVideo({ status: 'encoding', progress: 0, file: null, res: null })
    }
    try {
      setPlanned(makePlan())
    } catch (error) {
      fallBack('derive', error)
      return
    }
    revokeUrl(posterUrlRef.current)
    posterUrlRef.current = null
    setPoster({ status: 'pending', blob: null, url: null })

    enqueue(async () => {
      if (gen !== genRef.current) return
      let next
      try {
        // (a part dropped while the film plays: its photos may still be on
        // their way, so they get their whole wait, as before)
        const photosMs = keepPlaceAfter ? null : REBUILD_PHOTOS_MS
        next = await withTimeout(preparePlan(Date.now(), photosMs), PREPARE_CAP_MS, 'year film: preparing took too long')
      } catch (error) {
        if (gen === genRef.current) fallBack(error?.stage || 'prepare', error)
        return
      }
      if (gen !== genRef.current || !mountedRef.current) return
      adopt(next, gen)
      if (keepPlaceAfter) {
        // Keep the golfer's place: the part that now follows the dropped one
        setPlayer((prev) => (phaseRef.current === 'film' && prev
          ? { plan: next.plan, prep: next.prep, startAt: entryTime(next.plan, following(next.plan, keepPlaceAfter)), key: prev.key + 1 }
          : prev))
      }
      await drawPoster(readyRef.current, gen)
    }).then(() => {
      if (gen !== genRef.current || !mountedRef.current) return
      if (restart === 'debounce') {
        clearTimeout(debounceRef.current)
        debounceRef.current = setTimeout(() => startEncodeRef.current(), ENCODE_DEBOUNCE_MS)
      } else {
        startEncodeRef.current()
      }
    })
  }, [abortEncode, adopt, drawPoster, enqueue, fallBack, makePlan, preparePlan, updateVideo])

  // A part of the film can't draw: in the player ('play'), the poster or
  // the video ('poster'). It is left out of the one film, which is made
  // again; the player already skips it. Only a part the player couldn't
  // draw moves the player on to the film made without it (the golfer is
  // there); after the poster or the video, "Watch again" plays it
  const onBeatError = useCallback((beatId, stage, error) => {
    if (!mountedRef.current || fellBackRef.current) return
    reportBeats([beatId], stage)
    if (CANNOT_EXCLUDE.includes(beatId)) {
      fallBack(stage, error)
      return
    }
    if (excludeRef.current.has(beatId)) return
    excludeRef.current.add(beatId)
    rebuild('now', stage === 'play' ? beatId : null)
  }, [fallBack, rebuild, reportBeats])

  const beatErrorRef = useRef(onBeatError)
  beatErrorRef.current = onBeatError

  // ---- Start: data, the plan, assets, the film ----

  useEffect(() => {
    mountedRef.current = true
    let cancelled = false
    ;(async () => {
      try {
        filmRef.current = buildFilmData({ recap, wrap, username, today: localDateString(new Date()) })
        // From here on, a failure's v1 picture says what its cards say
        rememberStoryShare()
        setListed(listSwitches(filmRef.current))
        setPlanned(makePlan())
      } catch (error) {
        fallBack('derive', error)
        return
      }
      // The photos part's photos start loading now (YearRecap may have
      // started them already), alongside the fonts: its prepare waits for
      // them (at most photoLoader's 5 s budget, and never past
      // PHOTOS_MARGIN_MS before the 8 s limit). The fonts, the dog and the
      // map's outlines are usually loaded already (YearRecap started them
      // as the page opened: warmFilmAssets); this waits for the same loads
      warmFilmPhotos(makePlan)
      const gen = genRef.current + 1
      genRef.current = gen
      let first
      const startedAt = Date.now()
      try {
        first = await withTimeout((async () => {
          assetsRef.current = await loadFilmAssets()
          return preparePlan(startedAt)
        })(), PREPARE_CAP_MS, 'year film: preparing took too long')
      } catch (error) {
        if (!cancelled) fallBack(error?.stage || 'prepare', error)
        return
      }
      if (cancelled || !mountedRef.current) return
      adopt(first, gen)
      setPlayer({ plan: first.plan, prep: first.prep, startAt: 0, key: 1 })
      setPhase('film')
    })()
    return () => {
      cancelled = true
    }
    // (the data never changes while this screen is open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // After the first frame, in an idle moment: the poster, from the film the
  // golfer is watching (a film made again in the meantime draws its own)
  useEffect(() => {
    if (phase === 'loading' || idleRef.current) return
    idleRef.current = true
    const run = () => {
      const current = readyRef.current
      if (!mountedRef.current || !current || posterGenRef.current === current.gen) return
      const gen = current.gen
      posterGenRef.current = gen
      enqueue(() => drawPoster(current, gen)).then(() => {
        if (gen === genRef.current && mountedRef.current) startEncodeRef.current()
      })
    }
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 })
    } else {
      setTimeout(run, 500)
    }
  }, [phase, drawPoster, enqueue])

  // What the v1 story's share picture shows if the engine fails from here
  // on: what its own cards say (storyPicture), with the golfer's "Your
  // handicap" switch kept. Set once the film's data is built, and again at
  // the end screen and after each switch (final pass round 1: after a
  // switch, a failure showed the v1 story's picture with the HANDICAP tile
  // back)
  const rememberStoryShare = useCallback(() => {
    if (!storyShareRef) return
    storyShareRef.current = storyPicture(recap, { handicap: togglesRef.current.handicap !== false })
  }, [storyShareRef, recap])

  // The end screen opens and closes
  useEffect(() => {
    endOpenRef.current = phase === 'end'
    if (phase === 'end') {
      rememberStoryShare()
      releaseWaiters()
      ensureProbe()
      startEncodeRef.current()
    }
  }, [phase, ensureProbe, rememberStoryShare])

  // Back from a locked phone or another app: make the video again
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden || !endOpenRef.current) return
      if (videoRef.current.status === 'encoding' && !encodeRef.current) {
        restartsRef.current += 1
        startEncodeRef.current()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // Leaving: stop everything, free the poster, the map's offscreen layers
  // (up to about 18 MB at DPR 3 that would otherwise live until a reload;
  // the next film draws them again on its first map frame) and the photos
  // part's photos (about 1 MB each)
  useEffect(() => () => {
    mountedRef.current = false
    clearTimeout(debounceRef.current)
    abortEncode('closed')
    releaseWaiters()
    revokeUrl(posterUrlRef.current)
    posterUrlRef.current = null
    sharedLayers.clear()
    // and every round photo the photos part decoded
    releasePhotos()
  }, [abortEncode])

  // "Watch again" tapped while the film was being made again (after a
  // switch): it plays as soon as it is ready, never the film before it
  useEffect(() => {
    if (!replayWaiting || !ready) return
    setReplayWaiting(false)
    setPlayer((prev) => ({ plan: ready.plan, prep: ready.prep, startAt: 0, key: (prev?.key || 0) + 1 }))
    setPhase('film')
  }, [replayWaiting, ready])

  // ---- The player's events ----

  const onPlayerBeatError = useCallback((beatId, error) => onBeatError(beatId, 'play', error), [onBeatError])

  const onEnd = useCallback(() => {
    if (!finishedRef.current) {
      finishedRef.current = true
      trackEvent('recap_finish', { year })
    }
    setPhase('end')
  }, [year])

  const onFirstPlay = useCallback(() => {
    if (player?.key !== 1) return
    // Once per page view: YearRecap mounts the film again when a late
    // profile brings the @username (verify round 3: two plays for one view)
    if (playOnceRef) {
      if (playOnceRef.current) return
      playOnceRef.current = true
    }
    const plan = player.plan
    trackEvent('recap_film_play', {
      year,
      beats: plan.beats.length,
      seconds: Math.round(plan.total),
      lite: plan.lite === true,
    })
  }, [player, year, playOnceRef])

  const onTextView = useCallback(() => trackEvent('recap_text_view', { year }), [year])

  // ---- The end screen's events ----

  const onToggle = useCallback((key, on) => {
    const next = { ...togglesRef.current, [key]: on }
    togglesRef.current = next
    rememberStoryShare()
    setToggles(next)
    rebuild('debounce')
  }, [rebuild, rememberStoryShare])

  // The film as it now stands: exactly what the poster and the video are
  // made from
  const watchAgain = useCallback(() => {
    const current = readyRef.current
    if (!current) {
      setReplayWaiting(true)
      return
    }
    setPlayer((prev) => ({ plan: current.plan, prep: current.prep, startAt: 0, key: (prev?.key || 0) + 1 }))
    setPhase('film')
  }, [])

  // × or Escape while a replay after the film's end plays: back to the end
  // screen, the switches as they were
  const backToEnd = useCallback(() => setPhase('end'), [])

  const makeAgain = useCallback(() => {
    hideAbortsRef.current = 0
    restartsRef.current = 0
    updateVideo({ status: 'encoding', progress: 0, file: null, res: null })
    startEncodeRef.current()
  }, [updateVideo])

  // ---- What's on screen ----

  const filmRounds = useMemo(() => (film?.rounds || []).slice(0, MAX_FILM_ROUNDS).map((r) => ({
    on: r.on,
    course: r.displayName || null,
    score: r.score,
  })), [film])

  const endCaption = useMemo(() => {
    const plan = ready?.plan || planned
    const end = plan?.beats?.find((b) => b.id === 'end')
    return end?.caption || ''
  }, [ready, planned])

  if (phase === 'loading' || !player) return <Preparing year={year} onClose={onClose} />

  // The end screen can paint before its effect starts the video check, with
  // the status still 'off': it says "Getting your video ready… 0%" then,
  // never the poster's label on a phone that is about to make the video
  if (phase === 'end') {
    return (
      <EndScreen
        year={year}
        toggles={toggles}
        listed={listed}
        onToggle={onToggle}
        poster={poster}
        video={videoAllowed ? (video.status === 'off' ? { ...video, status: 'probing' } : video) : { status: 'off', progress: 0, file: null, res: null }}
        link={link}
        filmRounds={filmRounds}
        endCaption={endCaption}
        onWatchAgain={watchAgain}
        replayWaiting={replayWaiting}
        videoPossible={videoAllowed}
        onDone={onClose}
        onMakeAgain={makeAgain}
      />
    )
  }

  return (
    <FilmPlayer
      key={player.key}
      plan={player.plan}
      prep={player.prep}
      year={year}
      reducedMotion={reducedMotion}
      startAt={player.startAt}
      onEnd={onEnd}
      onClose={finishedRef.current ? backToEnd : onClose}
      onBeatError={onPlayerBeatError}
      onFirstPlay={onFirstPlay}
      onTextView={onTextView}
    />
  )
}

export default function FilmView(props) {
  const { recap, year, username, onClose } = props
  const [fallback, setFallback] = useState(false)
  const onFallback = useCallback(() => setFallback(true), [])
  // The v1 story here always stands in for the film, and its picture says
  // what its own cards say (storyPicture). FilmViewInner keeps it up to
  // date with the golfer's "Your handicap" switch
  const storyShareRef = useRef(null)
  if (storyShareRef.current === null) storyShareRef.current = storyPicture(recap)
  const story = <StoryFallback recap={recap} year={year} username={username} onClose={onClose} pictureRef={storyShareRef} />
  if (fallback) return story
  return (
    <FilmBoundary year={year} fallback={story}>
      <FilmViewInner {...props} onFallback={onFallback} storyShareRef={storyShareRef} />
    </FilmBoundary>
  )
}
