import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import InviteButton from './InviteButton'
import { recapYearFor, parseRecapYear } from '../services/recapService'
import { getYearWrap } from '../recap/wrapService'
import { buildFilmData } from '../recap/derive'
import { localDateString } from '../recap/format'
import { shareSafeRecap } from '../recap/shareSafe'
import { filmSupport } from '../recap/film/support'
import { lockBodyScroll } from '../utils/scrollLock'
import { trackEvent } from '../utils/track'
import StoryFallback from './recap/StoryFallback'
import FilmView, { warmFilmAssets, warmFilmPhotos } from './recap/FilmView'
import { planFilm } from '../recap/plan'
import { releasePhotos } from '../recap/film/photoLoader'

// "Your 2026 film" (/recap): the golfer's year as a short silent film,
// drawn on a canvas, that ends on a poster they can share as a video or a
// picture with their invite link. This file is the route shell; the film is
// components/recap/FilmView.js (player, end screen, sharing) on top of the
// engine in src/recap/ (data, plan, drawing, export).
//
// What renders (SPEC 5.4):
//   loading                       a spinner, "Adding up your year…"
//   the data is there, rounds > 0 the film (FilmView) when this browser can
//                                 play it (recap/film/support.js), else the
//                                 v1 story (StoryFallback)
//   no rounds that year           one card pointing at Add Round
//   get_year_wrap and get_year_recap both missing   "almost ready"
//   signed out, or both calls fail                  "Couldn't load", Retry
// get_year_wrap failing for any other reason is not an error here:
// recap/wrapService.js answers from get_year_recap instead (the lite film).
//
// The whole page is lazy (App.js lazyPage), so all of this, the film
// engine included, stays out of the main bundle. Mediabunny (the MP4
// encoder) is a further lazy chunk, loaded only when a video is made.
//
// What starts when (the film starts sooner, review of the slow start):
//   first render      get_year_wrap (for this golfer, year and Retry), and,
//                     when this browser can play the film, its font, the
//                     dog and the map's outlines (FilmView warmFilmAssets;
//                     the film's own calls wait for the same loads)
//   the data is in    the photos part's photos (warmYearPhotos), before
//                     the film is built and before a late profile

// Kept for YearRecap.test.js and anyone else who imported them from here
export { buildStoryCards, recapShareTiles, drawRecapImage } from './recap/StoryFallback'

function Spinner({ label }) {
  return (
    <div className="text-center" role="status">
      <div className="inline-block animate-spin rounded-full h-10 w-10 border-b-2 border-green-600" aria-hidden="true" />
      <p className="mt-4 text-gray-600">{label}</p>
    </div>
  )
}

// The frame for everything that isn't the film or the story: the film's
// look (white, Dogleg green, gray text), the brand and a Close button
function RecapFrame({ year, onClose, children }) {
  const frameRef = useRef(null)
  useEffect(() => {
    frameRef.current?.focus()
  }, [])
  useEffect(() => {
    const onKeyDown = (event) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '')) return
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    // A page drawn over the app shell, not a pop-up: no aria-modal, which
    // the hidden Feed would take for one of its own pop-ups and close
    <section
      ref={frameRef}
      tabIndex={-1}
      aria-label={`Your ${year} on Dogleg`}
      className="fixed inset-0 z-[70] flex flex-col bg-white text-gray-900 outline-none"
    >
      <div className="px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-green-700">dogleg.io</span>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-2xl leading-none text-gray-700 hover:text-gray-900"
            aria-label="Close"
          >
            ×
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </section>
  )
}

// The simpler version's picture, on a phone that can't play the film: only
// what shareSafeRecap allows (recap/shareSafe.js: nothing a private round's
// day or course could change, the handicap excepted). With the year's
// rounds (get_year_wrap) it shows the best round (its to-par when it isn't
// private), the birdies and eagles, and the courses with public rounds;
// without them (the lite reply, or the film data can't be built), none of
// those: v1's best round, hole counts and course count each move with a
// private round's course
export function simplerPicture(recap, wrap, username) {
  let film = null
  try {
    film = wrap ? buildFilmData({ recap, wrap, username, today: localDateString(new Date()) }) : null
  } catch {
    film = null
  }
  return shareSafeRecap(recap, { film })
}

// How long the film waits for the golfer's profile (their @username and
// personal link go into the cover, the end card, the poster and the video)
const PROFILE_WAIT_MS = 4000

// The photos the golfer's own film's photos part will load (FilmView
// prepares it the same way); never throws
function warmYearPhotos(recap, wrap) {
  try {
    const film = buildFilmData({ recap, wrap, username: null, today: localDateString(new Date()) })
    warmFilmPhotos(() => planFilm(film, { audience: 'app' }))
  } catch {
    // the film itself reports it
  }
}

function YearRecap() {
  const { user, profile, profileLoading } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const yearParam = searchParams.get('year')
  const year = useMemo(() => parseRecapYear(yearParam) ?? recapYearFor(new Date()), [yearParam])

  // status: loading | ready | missing (the database doesn't have it yet) | error
  const [load, setLoad] = useState({ status: 'loading', recap: null, wrap: null })
  const [attempt, setAttempt] = useState(0)
  // Checked once: can this browser play the canvas film? If it can, the
  // film's fixed assets start loading now, while the year's data does
  const [canPlayFilm] = useState(() => {
    const can = filmSupport()
    if (can) warmFilmAssets()
    return can
  })

  // The year's data, asked for during this render, not after it (React
  // holds a lazy page's first paint for up to 300 ms, and the effect only
  // runs after that). One request per signed-in golfer, year and Retry
  // (`key`), kept by this page alone: another golfer signing in, signing
  // out or Retry makes a new one, and the effect below never uses an old
  // one's answer
  const requestKey = `${user?.id || ''}|${year}|${attempt}`
  const wrapRequest = useMemo(() => ({ key: requestKey, answer: getYearWrap(year) }), [requestKey, year])

  const username = profile?.username || null
  const recap = load.recap
  // (only on a phone that can't play the film)
  const picture = useMemo(
    () => (!canPlayFilm && load.status === 'ready' && recap ? simplerPicture(recap, load.wrap, username) : null),
    [canPlayFilm, load.status, load.wrap, recap, username],
  )

  // The film is built once, with the username it has then: on a cold load
  // straight onto /recap the profile can come after the year's data, so
  // wait for it (a few seconds at most). FilmView is also keyed on the
  // username, so one that arrives later still rebuilds the film with it.
  const [profileWaitOver, setProfileWaitOver] = useState(false)
  // recap_film_play once per page view, even when a late username mounts
  // the film again (FilmView's key)
  const filmPlayedRef = useRef(false)
  const waitingForProfile = !profile && profileLoading === true && !profileWaitOver
  useEffect(() => {
    if (!waitingForProfile) return undefined
    const timer = setTimeout(() => setProfileWaitOver(true), PROFILE_WAIT_MS)
    return () => clearTimeout(timer)
  }, [waitingForProfile])

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading', recap: null, wrap: null })
    wrapRequest.answer.then(({ data, error }) => {
      if (cancelled) return
      if (error || !data) {
        setLoad({ status: error?.missing ? 'missing' : 'error', recap: null, wrap: null })
        return
      }
      setLoad({ status: 'ready', recap: data.recap, wrap: data.wrap })
      const hasRounds = data.recap.rounds > 0
      // The photos part's photos start loading now, before the film is
      // built (and before a late profile is waited for), so they are
      // usually there before its 8 s preparing limit starts
      if (hasRounds && canPlayFilm && data.wrap) warmYearPhotos(data.recap, data.wrap)
      trackEvent('recap_view', {
        year,
        has_rounds: hasRounds,
        source: data.source,
        film: hasRounds && canPlayFilm,
        ...(data.fallback ? { fallback: data.fallback } : {}),
      })
    })
    return () => { cancelled = true }
  }, [wrapRequest, year, canPlayFilm])

  // The page sits over the app: the page under it must not scroll
  useEffect(() => lockBodyScroll(), [])

  // Leaving the page frees the photos it started loading (warmYearPhotos),
  // also when no film was ever shown: closed while it waited for the
  // profile, or a year whose film never opened. FilmView frees them when
  // the film closes too; a second free does nothing
  useEffect(() => () => releasePhotos(), [])

  const close = useCallback(() => {
    // Back to wherever they came from (the Feed banner), or the Feed when
    // this page was opened straight from a link
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/', { replace: true })
  }, [navigate])

  if (load.status === 'ready' && recap?.rounds > 0 && !waitingForProfile) {
    return canPlayFilm
      ? <FilmView key={username || 'no-username'} recap={recap} wrap={load.wrap} year={year} username={username} onClose={close} playOnceRef={filmPlayedRef} />
      : <StoryFallback recap={recap} year={year} username={username} onClose={close} share={picture} />
  }

  let body
  if (load.status === 'loading' || (load.status === 'ready' && recap?.rounds > 0)) {
    body = <Spinner label="Adding up your year…" />
  } else if (load.status === 'missing') {
    body = (
      <div className="w-full max-w-sm mx-auto text-center animate-fade-up">
        <h2 className="text-2xl font-bold">Your year in review is almost ready</h2>
        <p className="mt-3 text-gray-600">We're still adding it up. Check back in a day or two.</p>
        <button type="button" onClick={close} className="mt-8 w-full py-3 rounded-xl bg-green-700 text-white font-semibold hover:bg-green-800">
          Back to the feed
        </button>
      </div>
    )
  } else if (load.status === 'error') {
    body = (
      <div className="w-full max-w-sm mx-auto text-center animate-fade-up" role="alert">
        <h2 className="text-2xl font-bold">Couldn't load your year</h2>
        <p className="mt-3 text-gray-600">Check your connection and try again.</p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-8 w-full py-3 rounded-xl bg-green-700 text-white font-semibold hover:bg-green-800">
          Retry
        </button>
      </div>
    )
  } else {
    body = (
      <div className="w-full max-w-sm mx-auto text-center animate-fade-up">
        <p className="text-xs font-semibold uppercase tracking-widest text-green-700">Your {year} on Dogleg</p>
        <h2 className="mt-3 text-3xl font-bold">No rounds in {year}{recap?.complete ? '' : ' yet'}</h2>
        {/* While the year is still going, a round posted now counts towards
            this year's film, not next year's */}
        <p className="mt-3 text-lg text-gray-600">
          {recap?.complete ? `Post a round and your ${year + 1} story starts now.` : 'Post a round and it shows up here.'}
        </p>
        <Link to="/add" className="mt-8 block w-full py-3 rounded-xl bg-green-700 text-white font-semibold hover:bg-green-800">
          Post a round
        </Link>
        {/* Rounds already played this year go in through the add-rounds
            form, which leads back here (final pass round 2: a golfer who
            reached this from the film's path had no way back to it) */}
        {!recap?.complete && (
          <Link to="/recent-rounds?from=recap" className="mt-3 block w-full py-3 rounded-xl border border-gray-300 text-gray-900 font-semibold hover:bg-gray-50">
            {`Add rounds you played in ${year}`}
          </Link>
        )}
        <InviteButton variant="secondary" className="mt-3" label="Invite your golf buddies" channel="recap" />
      </div>
    )
  }

  return <RecapFrame year={year} onClose={close}>{body}</RecapFrame>
}

export default YearRecap
