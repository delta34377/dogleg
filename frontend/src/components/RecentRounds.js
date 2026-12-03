import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { roundsService, createRoundId } from '../services/roundsService'
import { handicapService, isHandicapPageReady } from '../services/handicapService'
import RoundRows from './handicap/RoundRows'
import { courseLabel } from './handicap/CoursePicker'
import { trackFirstRoundIfFirst } from '../utils/adsConversion'
import { trackEvent } from '../utils/track'
import { formatHandicap } from '../utils/handicap'
import { formatDate, parseLocalDate } from '../utils/dateFormat'
import { recapYearFor } from '../services/recapService'
import { localDateString, parseScore } from '../utils/scoreValidation'
import {
  CARRY_METADATA_KEY,
  ROUNDS_FOR_INDEX,
  checkRows,
  cleanCarryRounds,
  earliestRoundDate,
  emptyRow,
  holesFor,
  isRecentlyPlayed,
  latestRecentRoundDate,
  pendingCarryRounds,
  removeFromBrowserCarry,
  sameCarryRound,
  sortForSaving,
  startRows,
  withoutCarryRounds,
} from '../utils/handicapRounds'

// "Add your recent rounds" (/recent-rounds, signed in): 3 to 5 (up to 20)
// rounds from the last 12 months, each with its course, tees, date played
// and gross score, so a golfer gets a handicap without playing in winter.
// Offered by the welcome screen (December to February, or when the golfer
// brings rounds from the /handicap calculator) and from the Stats tab while
// there is no handicap yet.
//
// They are saved as normal rounds with only a total (Add Round's Quick
// Score), oldest first, and only when the golfer taps Save. Only rounds
// played 9 or more days ago are taken: the database counts those as
// "entered after the fact" (social_growth.sql dogleg_round_backdated), so
// they notify nobody, never take a new golfer's Welcome Committee place and
// score nothing on the Weekly Card (utils/handicapRounds.js
// RECENT_MIN_DAYS_AGO). A round from the last 8 days goes through Add Round.
// After saving, the handicap index the stats engine worked out is shown,
// in the same words as the screen after posting a round.
//
// Rounds carried over from the calculator (utils/handicapRounds.js) are
// filled in here; they come from the browser or the sign-up details, so
// they are checked like anything typed, and the course and tees are looked
// up again. A carried round the golfer already has in their account (same
// course, date and score) is left out, so nothing is saved twice. A carried
// round played in the last 8 days is listed apart, with "Post with Add
// Round": Add Round opens with it filled in, and it is posted like any new
// round (friends see it). Each round leaves both copies once it is saved,
// handed to Add Round or found already saved; Clear removes them all.
//
// Hidden until database/handicap_page.sql is in (it checks for the
// December versions of social_growth.sql and weekly_card.sql, which these
// rounds rely on).
//
// From the year film (/recent-rounds?from=recap: the film's end screen, or
// the /j/<username>/r landing after sign-up): the heading asks for rounds
// played that year, the rounds already in the film are listed (from the end
// screen's router state, newest first, so nothing is typed twice), and the
// done screen's first button goes back to the film. Without from=recap the
// page is unchanged.

// The film's rounds handed over by the end screen (router state), checked
// like anything else that arrives from outside: [{ on, course, score }]
const MAX_FILM_ROUNDS = 150
function cleanFilmRounds(state) {
  const list = Array.isArray(state?.filmRounds) ? state.filmRounds.slice(0, MAX_FILM_ROUNDS) : []
  return list
    .filter((r) => r && typeof r.on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.on) && Number.isFinite(Number(r.score)))
    .map((r) => ({
      on: r.on,
      course: typeof r.course === 'string' && r.course.trim() ? r.course.trim() : null,
      score: Number(r.score),
    }))
}

// "Sep 29"
function monthDay(value) {
  const date = parseLocalDate(value)
  return date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : value
}

const SHOWN_FILM_ROUNDS = 10

// (YYYY-MM-DD strings compare in date order.) From the film, the date box
// keeps to the film's year: a round from another year isn't in it
const laterDate = (a, b) => (a > b ? a : b)
const earlierDate = (a, b) => (a < b ? a : b)

// "Already in your film": the newest 10, newest first, then "and 3 more"
function AlreadyInFilm({ rounds }) {
  if (rounds.length === 0) return null
  const newest = [...rounds].sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0))
  const shown = newest.slice(0, SHOWN_FILM_ROUNDS)
  const more = newest.length - shown.length
  return (
    <section aria-labelledby="in-film-heading" className="mt-4 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
      <h2 id="in-film-heading" className="text-sm font-semibold text-gray-900">Already in your film</h2>
      <ul className="mt-1 text-sm text-gray-700 space-y-0.5">
        {shown.map((r, i) => (
          <li key={`${r.on}-${i}`}>{[monthDay(r.on), r.course, r.score].filter((part) => part !== null && part !== '').join(' · ')}</li>
        ))}
      </ul>
      {more > 0 && <p className="mt-1 text-sm text-gray-500">and {more} more</p>}
    </section>
  )
}

function describeSaveError(error) {
  const code = error?.code
  const message = typeof error?.message === 'string' ? error.message : ''
  if (message === 'User not authenticated' || code === 'PGRST301' || code === 'PGRST303') {
    return 'Your session has expired. Sign in again to save your rounds.'
  }
  if (code === '23514') {
    return message && !message.startsWith('new row for relation') ? message : "That score isn't allowed. Check it and try again."
  }
  return "Couldn't save this round. Check your connection and tap Save again — nothing is saved twice."
}

// The calculator's rounds as form rows, with each course and its tees
// looked up again (a tee no longer on the course is left for the golfer).
// Each row keeps the carried round it came from (carry), to remove it from
// both copies once it is dealt with.
async function rowsFromCarry(carried) {
  const courseIds = [...new Set(carried.map((r) => r.c))]
  const lookups = await Promise.all(courseIds.map((id) => handicapService.getCourseTees(id)))
  const byCourse = new Map(courseIds.map((id, i) => [id, lookups[i]?.data || null]))
  return carried.map((r) => {
    const found = byCourse.get(r.c)
    const tees = Array.isArray(found?.tees) ? found.tees : []
    return {
      ...emptyRow(),
      course: found?.course || null,
      tees,
      teeId: tees.some((t) => t.tee_id === r.t) ? r.t : '',
      date: r.d,
      score: String(r.s),
      carry: r,
    }
  })
}

// The carried rounds this golfer already has in their account: same
// course, date played and score (posted with Add Round since, or saved here
// from another browser or an earlier visit). Best effort: [] if the check
// fails.
async function alreadySaved(userId, carried) {
  if (carried.length === 0) return []
  const courseIds = [...new Set(carried.map((r) => r.c))]
  const earliest = carried.reduce((min, r) => (r.d < min ? r.d : min), carried[0].d)
  try {
    const { data, error } = await supabase
      .from('rounds')
      .select('course_id, played_at, total_score')
      .eq('user_id', userId)
      .in('course_id', courseIds)
      .gte('played_at', earliest)
      .or('is_deleted.is.null,is_deleted.eq.false')
    if (error || !Array.isArray(data)) return []
    const unmatched = [...data]
    return carried.filter((r) => {
      const at = unmatched.findIndex((x) => String(x.course_id) === r.c
        && String(x.played_at || '').slice(0, 10) === r.d && Number(x.total_score) === r.s)
      if (at < 0) return false
      unmatched.splice(at, 1) // one saved round matches one carried round
      return true
    })
  } catch {
    return []
  }
}

// How many of the golfer's rounds count toward the handicap (for "2 more
// rated rounds until your handicap index", as after posting a round)
async function countRatedRounds(userId) {
  try {
    const { count } = await supabase
      .from('rounds')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .not('differential', 'is', null)
      .or('is_deleted.is.null,is_deleted.eq.false')
    return Number.isInteger(count) ? count : null
  } catch {
    return null
  }
}

// How many of the golfer's rounds are in the film's year (null when the
// count can't be read). A head count, never the Feed banner's cached
// checkRecapReady: asked before any round is saved, that would keep saying
// "no film" after they save some.
async function countRoundsInYear(userId, year) {
  try {
    const { count, error } = await supabase
      .from('rounds')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('played_at', `${year}-01-01`)
      .lt('played_at', `${year + 1}-01-01`)
      .or('is_deleted.is.null,is_deleted.eq.false')
    return !error && Number.isInteger(count) ? count : null
  } catch {
    return null
  }
}

// Carried rounds played in the last 8 days: posted with Add Round, filled in
function PostWithAddRound({ rows, onPost, afterSave, onClear = null }) {
  if (rows.length === 0) return null
  const one = rows.length === 1
  return (
    <section aria-labelledby="recent-addround-heading" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
      <h2 id="recent-addround-heading" className="text-sm font-semibold text-amber-900">
        {one ? 'Your round from the last 8 days' : `Your ${rows.length} rounds from the last 8 days`}
      </h2>
      <p className="text-sm text-amber-900 mt-1">
        {one ? 'A round this recent is' : 'Rounds this recent are'} posted with Add Round, like any new round, so
        your friends see {one ? 'it' : 'them'} in their feed. Add Round opens with the course, tees, date and score
        filled in.{afterSave ? '' : ' Save the rounds above first.'}
      </p>
      <ul className="mt-2 space-y-2">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-amber-100 px-3 py-2">
            <span className="text-sm text-gray-800 min-w-0 break-words">
              {row.course ? courseLabel(row.course) : 'Your course'} · {formatDate(row.date)} · {row.score}
            </span>
            <button
              type="button"
              onClick={() => onPost(row)}
              className="min-h-[44px] px-4 bg-green-600 text-white rounded-lg text-sm font-semibold hover:bg-green-700"
            >
              Post with Add Round
            </button>
          </li>
        ))}
      </ul>
      {onClear && (
        <button type="button" onClick={onClear} className="mt-1 min-h-[40px] text-sm font-medium text-amber-900 underline">
          Clear
        </button>
      )}
    </section>
  )
}

function RecentRounds() {
  const { user, profile, loadProfile } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const fromRecap = new URLSearchParams(location.search).get('from') === 'recap'
  const [recapYear] = useState(() => recapYearFor(new Date()))
  const [filmState] = useState(() => (fromRecap ? {
    fromFilm: location.state?.fromFilm === true,
    rounds: cleanFilmRounds(location.state),
  } : null))
  // Back to the film the golfer came from (it loads again, with the new
  // rounds), so closing it returns to where they started and not here: a
  // push would make film -> Add past rounds -> film -> x land on this page
  // (verify round 3). From the landing there is no film behind: open it.
  const watchFilm = () => {
    if (filmState?.fromFilm && location.key !== 'default') navigate(-1)
    else navigate('/recap')
  }
  // The form's own link to the film, only when there is a film to watch:
  // from the film's end screen, or once a round in its year is known to be
  // on Dogleg. A brand-new golfer from a friend's film has none yet; their
  // film comes from the done screen, once they've saved some (final pass
  // round 2: the link opened "No rounds in {year} yet", and closing that
  // ended the film trip under the welcome screen)
  const [roundsInYear, setRoundsInYear] = useState(null) // null until known
  const formFilmLink = !!filmState && (filmState.fromFilm || roundsInYear > 0)
  const [ready, setReady] = useState(null) // null while asking
  const [rows, setRows] = useState(() => startRows())
  const [carried, setCarried] = useState(0)
  // Carried rounds from the last 8 days, for Add Round (see PostWithAddRound)
  const [recentRows, setRecentRows] = useState([])
  const [loadingCarry, setLoadingCarry] = useState(false)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedKeys, setSavedKeys] = useState(() => new Set())
  const [done, setDone] = useState(null) // { count, ratedRounds }
  const savingRef = useRef(false)
  const mountedRef = useRef(true)
  // One round id per row, kept across tries, so tapping Save again after a
  // lost connection can never save a round twice
  const roundIdsRef = useRef(new Map())
  // The carried rounds: which copy they came from ('account' or 'browser')
  // and the sign-up details' copy as this page last left it (undefined: none)
  const carryFromRef = useRef(null)
  const accountCarryRef = useRef(undefined)
  // The carried rounds this page opened with (each row's carry, the ones
  // from the last 8 days included)
  const loadedCarryRef = useRef([])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    let cancelled = false
    isHandicapPageReady().then((ok) => { if (!cancelled) setReady(ok) })
    return () => { cancelled = true }
  }, [])

  // (from=recap without the end screen: is there a film to link to?)
  const askRoundsInYear = !!filmState && !filmState.fromFilm
  const golferId = user?.id
  useEffect(() => {
    if (!askRoundsInYear || !golferId) return undefined
    let cancelled = false
    countRoundsInYear(golferId, recapYear).then((n) => { if (!cancelled) setRoundsInYear(n) })
    return () => { cancelled = true }
  }, [askRoundsInYear, golferId, recapYear])

  const today = localDateString()
  const latest = latestRecentRoundDate()

  // Take carried rounds out of the sign-up details' copy (best effort; the
  // browser copy is handled by removeFromBrowserCarry). remove: a list, or
  // 'all'.
  const tidyAccountCarry = (remove) => {
    const current = accountCarryRef.current
    if (current === undefined) return
    const rest = remove === 'all' ? [] : withoutCarryRounds(current, remove)
    if (remove !== 'all' && rest.length === current.length) return
    accountCarryRef.current = rest.length > 0 ? rest : undefined
    try {
      Promise.resolve(supabase.auth.updateUser({ data: { [CARRY_METADATA_KEY]: rest.length > 0 ? rest : null } }))
        .catch((error) => console.error('Could not tidy the sign-up details:', error))
    } catch (error) {
      console.error('Could not tidy the sign-up details:', error)
    }
  }

  const tidyCarry = (remove) => {
    removeFromBrowserCarry(remove)
    tidyAccountCarry(remove)
  }

  // Fill in the rounds from the calculator, once
  const userId = user?.id
  useEffect(() => {
    if (!ready || !userId) return
    const raw = user?.user_metadata?.[CARRY_METADATA_KEY]
    accountCarryRef.current = raw === undefined || raw === null ? undefined : cleanCarryRounds(raw)
    const { rounds, from } = pendingCarryRounds(user)
    carryFromRef.current = from
    if (rounds.length === 0) return
    let cancelled = false
    setLoadingCarry(true)
    Promise.all([rowsFromCarry(rounds), alreadySaved(userId, rounds)]).then(([filled, saved]) => {
      if (cancelled || !mountedRef.current) return
      // Already in the account: left out, and out of both copies
      if (saved.length > 0) tidyCarry(saved)
      let unmatched = [...saved]
      const fresh = filled.filter((row) => {
        const at = unmatched.findIndex((r) => sameCarryRound(r, row.carry))
        if (at < 0) return true
        unmatched = [...unmatched.slice(0, at), ...unmatched.slice(at + 1)]
        return false
      })
      loadedCarryRef.current = fresh.map((row) => row.carry)
      const recent = fresh.filter((row) => isRecentlyPlayed(row.date, latest))
      const older = fresh.filter((row) => !isRecentlyPlayed(row.date, latest))
      setRows(older.length > 0 ? older : startRows())
      setCarried(older.length)
      setRecentRows(recent)
      setLoadingCarry(false)
    })
    return () => { cancelled = true }
    // (read once, when the page opens)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, userId])

  const clearForm = () => {
    tidyCarry('all')
    loadedCarryRef.current = []
    setCarried(0)
    setRecentRows([])
    setRows(startRows())
    setErrors({})
    setFormError('')
  }

  // A round from the last 8 days: Add Round opens with it filled in (it
  // leaves both copies now; the golfer saves it there)
  const postWithAddRound = (row) => {
    if (row.carry) {
      tidyCarry([row.carry])
      loadedCarryRef.current = withoutCarryRounds(loadedCarryRef.current, [row.carry])
    }
    setRecentRows((prev) => prev.filter((r) => r.key !== row.key))
    if (!row.course) {
      navigate('/add')
      return
    }
    navigate('/add', {
      state: {
        recentRound: {
          course: row.course,
          teeId: row.teeId || null,
          date: row.date,
          holes: holesFor(row.course),
          score: parseScore(row.score),
        },
      },
    })
  }

  const save = async () => {
    if (savingRef.current || !user?.id) return
    const { errors: rowErrors, filled } = checkRows(rows, { mode: 'recent', today, latest })
    setErrors(rowErrors)
    if (filled.length === 0) {
      setFormError('Add at least one round.')
      return
    }
    if (Object.keys(rowErrors).length > 0) {
      setFormError('Fix the rounds marked in red, then tap Save.')
      return
    }
    setFormError('')
    savingRef.current = true
    setSaving(true)

    const nowSaved = new Set(savedKeys)
    let savedThisTime = 0
    const savedCarry = [] // carried rounds saved on this tap
    for (const row of sortForSaving(filled)) {
      if (nowSaved.has(row.key)) continue
      if (!roundIdsRef.current.has(row.key)) roundIdsRef.current.set(row.key, createRoundId())
      const holes = holesFor(row.course)
      const score = parseScore(row.score)
      const tee = row.tees.find((t) => t.tee_id === row.teeId) || null
      // What Add Round's Quick Score sends for a total (a nine as the front nine)
      const result = await roundsService.saveRound({
        id: roundIdsRef.current.get(row.key),
        userId: user.id,
        course_id: row.course.course_id,
        course_name: row.course.course_name,
        club_name: row.course.club_name,
        city: row.course.city,
        state: row.course.state,
        tee: tee && {
          tee_id: tee.tee_id, tee_name: tee.tee_name, tee_color: tee.tee_color,
          slope: tee.slope, course_rating: tee.rating,
        },
        tee_id: row.teeId,
        date: row.date + 'T00:00:00',
        front9: holes === 9 ? score : null,
        back9: null,
        total: score,
        holes: [],
        holesDeclared: holes,
        statsByHole: null,
        totalPutts: null,
        comment: '',
        photo: null,
        par: row.course.total_par || 72,
        coursePars: null,
      })
      if (!mountedRef.current) return
      if (result.error) {
        // The rounds saved so far leave the sign-up details too
        tidyAccountCarry(savedCarry)
        setSavedKeys(new Set(nowSaved))
        setErrors({ [row.key]: describeSaveError(result.error) })
        setFormError(savedThisTime > 0
          ? `${savedThisTime} saved. One didn't go through: tap Save to try the rest again.`
          : "That round didn't save. Tap Save to try again.")
        savingRef.current = false
        setSaving(false)
        return
      }
      nowSaved.add(row.key)
      savedThisTime += 1
      // Saved: out of this browser's copy at once (the sign-up details'
      // copy is updated once, below)
      if (row.carry) {
        removeFromBrowserCarry([row.carry])
        savedCarry.push(row.carry)
      }
      // Google Ads "first round" conversion, as after any post: once per
      // golfer, for the round the database marks as their first
      trackFirstRoundIfFirst(result.data, user.id)
    }

    setSavedKeys(nowSaved)
    trackEvent('recent_rounds_saved', { count: nowSaved.size })
    // All saved: the calculator rounds are done with, except those from the
    // last 8 days still waiting for Add Round. (A sign-up details' copy that
    // the newer browser copy replaced goes too.)
    const waiting = recentRows.map((r) => r.carry).filter(Boolean)
    const finished = withoutCarryRounds(loadedCarryRef.current, waiting)
    removeFromBrowserCarry(finished)
    tidyAccountCarry(carryFromRef.current === 'browser'
      ? withoutCarryRounds(accountCarryRef.current || [], waiting)
      : finished)
    loadedCarryRef.current = waiting
    // The new handicap index (the stats engine works it out as each round
    // is saved), and how many rounds count
    const [ratedRounds] = await Promise.all([
      countRatedRounds(user.id),
      Promise.resolve(loadProfile?.(user.id)).catch(() => {}),
    ])
    if (!mountedRef.current) return
    savingRef.current = false
    setSaving(false)
    setDone({ count: nowSaved.size, ratedRounds })
  }

  if (ready === null) {
    return <div className="max-w-xl mx-auto p-4 text-center text-gray-500" role="status">Loading...</div>
  }

  if (!ready) {
    return (
      <div className="max-w-xl mx-auto p-4">
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center">
          <h1 className="text-xl font-bold text-gray-900">Add your recent rounds</h1>
          <p className="text-gray-600 mt-2">This is coming soon. For now, post a round with Add Round.</p>
          <button
            type="button"
            onClick={() => navigate('/add')}
            className="mt-4 min-h-[44px] px-6 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700"
          >
            Add Round
          </button>
        </div>
      </div>
    )
  }

  if (done) {
    const index = profile?.handicap_index
    let indexLine = null
    if (index !== null && index !== undefined && index !== '') {
      indexLine = `Your handicap index: ${formatHandicap(index)}`
    } else if (done.ratedRounds !== null && done.ratedRounds < ROUNDS_FOR_INDEX) {
      const more = ROUNDS_FOR_INDEX - done.ratedRounds
      indexLine = `${more} more rated ${more === 1 ? 'round' : 'rounds'} until your handicap index.`
    }
    return (
      <div className="max-w-xl mx-auto p-4">
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center" role="status">
          <div className="text-5xl mb-2" aria-hidden="true">⛳</div>
          <h1 className="text-xl font-bold text-gray-900">
            {done.count} {done.count === 1 ? 'round' : 'rounds'} saved
          </h1>
          {indexLine && <p className="text-2xl font-semibold text-green-700 mt-3">{indexLine}</p>}
          <p className="text-sm text-gray-600 mt-3">
            From here it's automatic: every round you post updates your handicap.
          </p>
          <div className="text-left">
            <PostWithAddRound rows={recentRows} onPost={postWithAddRound} afterSave onClear={clearForm} />
          </div>
          <div className="mt-5 flex flex-col gap-2">
            {fromRecap && (
              <button
                type="button"
                onClick={watchFilm}
                className="w-full min-h-[44px] bg-[#10291C] text-[#F3EEDF] rounded-lg font-semibold hover:bg-[#143221]"
              >
                {filmState?.fromFilm ? `Watch my ${recapYear} film again` : `Watch my ${recapYear} film`}
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/stats')}
              className={fromRecap
                ? 'w-full min-h-[44px] rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50'
                : 'w-full min-h-[44px] bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700'}
            >
              See my stats
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full min-h-[44px] rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
            >
              Go to my feed
            </button>
          </div>
        </div>
      </div>
    )
  }

  const filledCount = checkRows(rows, { mode: 'recent', today, latest }).filled.length

  return (
    <div className="max-w-xl mx-auto p-2 sm:p-4">
      <div className="bg-white rounded-xl border border-gray-200 p-4 sm:p-6">
        <h1 className="text-2xl font-bold text-gray-900">
          {fromRecap ? `Add rounds you played in ${recapYear}` : 'Add your recent rounds'}
        </h1>
        {fromRecap ? (
          <p className="text-gray-600 mt-2">
            {`Add the rounds you played in ${recapYear} that aren't on Dogleg yet, and they go in your film. Just the course, tees, date and your score.`}
          </p>
        ) : (
          <p className="text-gray-600 mt-2">
            No round this week? Add 3 to 5 rounds you played in the last 12 months and Dogleg works
            out your handicap now. Just the course, tees, date and your score.
          </p>
        )}
        <p className="text-sm text-gray-500 mt-2">
          These are rounds from more than a week ago, saved by the date you played them, so nobody
          gets a notification. Played in the last 8 days? Post it with Add Round, like any new round.
        </p>

        {filmState && <AlreadyInFilm rounds={filmState.rounds} />}
        {/* A golfer who already has rounds in the film's year (signed in
            from a friend's film) can go straight to their film from here
            too; a golfer with none yet gets no link to an empty film */}
        {formFilmLink && (
          <button
            type="button"
            onClick={watchFilm}
            className="mt-3 min-h-[44px] text-sm font-medium text-green-700 underline hover:text-green-800"
          >
            {filmState?.fromFilm ? `Back to my ${recapYear} film` : `Watch my ${recapYear} film`}
          </button>
        )}

        {loadingCarry && <p className="mt-4 text-sm text-gray-500" role="status">Filling in your rounds...</p>}
        {carried > 0 && !loadingCarry && (
          <div className="mt-4 rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-900" role="status">
            Your {carried} {carried === 1 ? 'round' : 'rounds'} from the handicap calculator {carried === 1 ? 'is' : 'are'} filled
            in. Check {carried === 1 ? 'it' : 'them'} and tap Save.{' '}
            <button type="button" onClick={clearForm} className="font-medium underline min-h-[40px]">Clear</button>
          </div>
        )}

        <div className="mt-4">
          <RoundRows
            rows={rows}
            onChange={(update) => { setRows(update); setFormError('') }}
            errors={errors}
            dateMin={fromRecap ? laterDate(earliestRoundDate(today), `${recapYear}-01-01`) : earliestRoundDate(today)}
            dateMax={fromRecap ? earlierDate(latest, `${recapYear}-12-31`) : latest}
            disabled={saving || loadingCarry}
            savedKeys={savedKeys}
          />
        </div>

        {formError && <p className="mt-3 text-sm text-red-700" role="alert">{formError}</p>}

        <button
          type="button"
          onClick={save}
          disabled={saving || loadingCarry}
          className="mt-4 w-full min-h-[48px] bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
        >
          {saving
            ? 'Saving...'
            : filledCount > 1 ? `Save ${filledCount} rounds` : 'Save'}
        </button>
        <p className="text-xs text-gray-500 mt-2 text-center">3 rounds give you a handicap. Nothing is saved until you tap Save.</p>

        {!loadingCarry && (
          <PostWithAddRound rows={recentRows} onPost={postWithAddRound} afterSave={filledCount === 0}
            onClear={carried === 0 ? clearForm : null} />
        )}
      </div>
    </div>
  )
}

export default RecentRounds
