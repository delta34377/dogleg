import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { roundsService, createRoundId } from '../services/roundsService'
import { handicapService, isHandicapPageReady } from '../services/handicapService'
import RoundRows from './handicap/RoundRows'
import { trackFirstRoundIfFirst } from '../utils/adsConversion'
import { trackEvent } from '../utils/track'
import { formatHandicap } from '../utils/handicap'
import { parseLocalDate } from '../utils/dateFormat'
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
// Score), oldest first, and only when the golfer taps Save. After saving,
// the handicap index the stats engine worked out is shown, in the same
// words as the screen after posting a round.
//
// The date rule. A round typed here must be 9 or more days old. The
// database counts such a round as "entered after the fact"
// (social_growth.sql dogleg_round_backdated), so it notifies nobody, never
// takes a new golfer's Welcome Committee place and scores nothing on the
// Weekly Card (utils/handicapRounds.js RECENT_MIN_DAYS_AGO). The page tells
// the golfer to post a newer round with Add Round.
//
// A visit that opens with rounds from the calculator is different. It
// takes any date up to today. Every carried round is a row in the form,
// whatever its date, and one Save takes them all. A round played in the
// last 7 days is then a fresh round to the database, like one posted with
// Add Round: followers can be told, it can take a Welcome Committee place,
// it counts on the Weekly Card, and for a new golfer it is their "first
// round" for the first-round welcome. The grey note on the page tells the
// golfer about the notification before the tap. The database counts these
// days from its own UTC date on the day of the Save. By that count a round
// played exactly 8 days ago tells nobody, but still counts on the Weekly
// Card. The page says "the last 8 days", and that must stay 8, not 7: for
// a golfer whose date is ahead of UTC, a round 8 days old on their calendar
// is 7 days old to the database and does notify. Clear brings the 9-day
// rule back.
//
// Rounds carried over from the calculator (utils/handicapRounds.js) come
// from the browser or the sign-up details, so they are checked like
// anything typed, and the course and tees are looked up again. A carried
// round the golfer already has in their account (same course, date and
// score) is left out, so nothing is saved twice. The page asks the account
// for these when it opens. It asks again on every Save tap that still has
// a calculator round to send, because the same page left open in a second
// tab still shows rounds the other tab has saved. That holds after a Save
// that stopped part-way here too. Each round leaves both copies once it is
// saved or found already saved; Clear removes them all.
//
// After a full Save the handicap is read first. Then the sign-up details'
// copy is emptied, and the done card waits for that, 3 seconds at most.
// The order matters; the comment in save() says why.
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

// The longest the done card waits for the sign-up details to be emptied
const TIDY_WAIT_MS = 3000

// Wait for a request, but never longer than ms. No request (null): no wait.
// A request that fails ends the wait too.
function atMost(promise, ms) {
  if (!promise) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    const finish = () => { clearTimeout(timer); resolve() }
    Promise.resolve(promise).then(finish, finish)
  })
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
// from another browser, another tab or an earlier visit). Asked when the
// page opens, and again at Save (see save()). ownIds: the ids of the rounds
// this page sent itself. They are left out of the comparison, so a retry
// after a lost reply still goes through saveRound, which knows its own id,
// and a row that reads the same as a round this page saved is not taken
// for it. A row whose own round (ownId) is in the account is not matched to
// any other round. Best effort: [] if the check fails.
async function alreadySaved(userId, carried, ownIds = null) {
  if (carried.length === 0) return []
  const courseIds = [...new Set(carried.map((r) => r.c))]
  const earliest = carried.reduce((min, r) => (r.d < min ? r.d : min), carried[0].d)
  try {
    const { data, error } = await supabase
      .from('rounds')
      .select('id, course_id, played_at, total_score')
      .eq('user_id', userId)
      .in('course_id', courseIds)
      .gte('played_at', earliest)
      .or('is_deleted.is.null,is_deleted.eq.false')
    if (error || !Array.isArray(data)) return []
    const idsThere = new Set(data.map((x) => x.id))
    const unmatched = data.filter((x) => !ownIds || !ownIds.has(x.id))
    return carried.filter((r) => {
      // The round this page sent for this row went in and only the reply was
      // lost. The retry goes through saveRound. Another round that reads the
      // same (the other tab's) is left for another row.
      if (r.ownId && idsThere.has(r.ownId)) return false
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
// count can't be read). A fresh head count, never the Feed banner's
// checkRecapReady, which answers from get_year_recap and is asked again only
// when the banner mounts.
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
  // True from the first time the form is drawn when calculator rounds are
  // waiting, so the grey note is the right one from the start and the form
  // never shows blank rows that can be typed in first
  const [loadingCarry, setLoadingCarry] = useState(() => !!user?.id && pendingCarryRounds(user).rounds.length > 0)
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
  // The carried rounds this page opened with (each row's carry)
  const loadedCarryRef = useRef([])
  // The carried rounds left out when the page opened, because they were
  // already in the account. Kept for the check at Save, so one saved round
  // is never matched to two carried ones.
  const leftOutRef = useRef([])
  // Rows found already in the account at Save (saved somewhere else since
  // this page opened). They count as saved, but this page didn't send them.
  const elsewhereRef = useRef(new Set())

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
  // The latest date the form takes. Rounds typed here are 9 or more days
  // old. On a visit that opened with rounds from the calculator: any date
  // up to today, so one Save takes them all. (carried goes back to 0 on
  // Clear, and the 9-day rule with it.)
  const latest = carried > 0 ? today : latestRecentRoundDate()

  // Take carried rounds out of the sign-up details' copy (best effort; the
  // browser copy is handled by removeFromBrowserCarry). remove: a list, or
  // 'all'. Returns the request, for a caller that wants to wait for it, or
  // null when there was nothing to send.
  const tidyAccountCarry = (remove) => {
    const current = accountCarryRef.current
    if (current === undefined) return null
    const rest = remove === 'all' ? [] : withoutCarryRounds(current, remove)
    if (remove !== 'all' && rest.length === current.length) return null
    accountCarryRef.current = rest.length > 0 ? rest : undefined
    try {
      return Promise.resolve(supabase.auth.updateUser({ data: { [CARRY_METADATA_KEY]: rest.length > 0 ? rest : null } }))
        .catch((error) => console.error('Could not tidy the sign-up details:', error))
    } catch (error) {
      console.error('Could not tidy the sign-up details:', error)
      return null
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
    if (rounds.length === 0) {
      setLoadingCarry(false)
      return
    }
    let cancelled = false
    setLoadingCarry(true)
    Promise.all([rowsFromCarry(rounds), alreadySaved(userId, rounds)]).then(([filled, saved]) => {
      if (cancelled || !mountedRef.current) return
      // Already in the account: left out, and out of both copies
      if (saved.length > 0) tidyCarry(saved)
      leftOutRef.current = saved
      let unmatched = [...saved]
      const fresh = filled.filter((row) => {
        const at = unmatched.findIndex((r) => sameCarryRound(r, row.carry))
        if (at < 0) return true
        unmatched = [...unmatched.slice(0, at), ...unmatched.slice(at + 1)]
        return false
      })
      loadedCarryRef.current = fresh.map((row) => row.carry)
      // Every one of them is a row in the form, whatever its date
      setRows(fresh.length > 0 ? fresh : startRows())
      setCarried(fresh.length)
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
    setRows(startRows())
    setErrors({})
    setFormError('')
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
    // The same page left open in a second tab still shows the calculator
    // rounds after the other tab has saved them. (The sign-up tab moves here
    // by itself when the email link is opened in a new tab.) So on every
    // Save tap that still has a calculator round to send, the page asks the
    // account again which calculator rounds are already there. Such a row
    // counts as saved and is not sent again. Rows are compared as they read
    // now (course, date, score). Best effort, like the check when the page
    // opens: if it can't be read, the rounds still to send are sent.
    // - It asks after this page has saved rounds itself too: a Save that
    //   stopped part-way here may have been finished in the other tab.
    // - Rounds this page sent itself are left out of the comparison by
    //   their id (see alreadySaved). So a retry after a lost reply still
    //   goes through saveRound, and a row that reads the same as a round
    //   this page saved is not taken for it.
    // - The order of the list: the rounds left out when the page opened,
    //   then the rows found already saved on an earlier tap, then the rows
    //   still to send. So one saved round is never matched to two rows.
    //   The rows this page saved itself are not in the list: their rounds
    //   are the ones left out by id.
    // - A row this page sent before, whose round went in though the reply
    //   was lost (ownId, the row's id, is in the account), is not matched
    //   to another round that reads the same. Its retry goes through
    //   saveRound, and the other round is left for the other row.
    // - Rows typed by hand are not checked, and cause no request.
    const asked = filled.filter((row) => row.carry).map((row) => ({
      c: String(row.course.course_id), d: row.date, s: parseScore(row.score), row,
      ownId: roundIdsRef.current.get(row.key),
    }))
    const counted = asked.filter((r) => elsewhereRef.current.has(r.row.key)) // on an earlier tap
    const rest = asked.filter((r) => !nowSaved.has(r.row.key))
    if (rest.length > 0) {
      const there = await alreadySaved(user.id, [...leftOutRef.current, ...counted, ...rest],
        new Set(roundIdsRef.current.values()))
      if (!mountedRef.current) return
      for (const hit of there) {
        // (left out when the page opened, or counted on an earlier tap)
        if (!hit.row || nowSaved.has(hit.row.key)) continue
        nowSaved.add(hit.row.key)
        elsewhereRef.current.add(hit.row.key)
        removeFromBrowserCarry([hit.row.carry])
        savedCarry.push(hit.row.carry)
      }
    }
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
    // (the rounds this page sent, not the ones found already saved)
    const sent = nowSaved.size - elsewhereRef.current.size
    if (sent > 0) trackEvent('recent_rounds_saved', { count: sent })
    // All saved: every calculator round this page opened with is done with,
    // and leaves this browser's copy
    const finished = loadedCarryRef.current
    removeFromBrowserCarry(finished)
    loadedCarryRef.current = []
    // The new handicap index (the stats engine works it out as each round
    // is saved), and how many rounds count
    const [ratedRounds] = await Promise.all([
      countRatedRounds(user.id),
      Promise.resolve(loadProfile?.(user.id)).catch(() => {}),
    ])
    // Only now the sign-up details' copy is emptied. (A copy that the newer
    // browser copy replaced goes too.) The done card waits for it, 3 seconds
    // at most (TIDY_WAIT_MS), so the welcome screens that come next don't
    // read the old copy and say the rounds are "ready to save".
    // THE ORDER MATTERS: start this update only after the two reads above
    // have answered. supabase-js runs updateUser under its sign-in lock, and
    // every table read waits for that lock first. Started before the reads,
    // a slow update would hold them back for as long as it takes, and the
    // 3 seconds would mean nothing.
    // It is started before the check below on purpose: it still goes out if
    // the golfer has left the page.
    const tidied = tidyAccountCarry(carryFromRef.current === 'browser' ? 'all' : finished)
    if (!mountedRef.current) return
    await atMost(tidied, TIDY_WAIT_MS)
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
    // On a visit with calculator rounds, when the account has more rated
    // rounds than this page saved: the handicap counts those too, so the
    // card says so (the number can differ from the calculator's estimate).
    // Without calculator rounds the card is as it always was.
    let otherRounds = false
    if (index !== null && index !== undefined && index !== '') {
      indexLine = `Your handicap index: ${formatHandicap(index)}`
      otherRounds = carried > 0 && done.ratedRounds !== null && done.ratedRounds > done.count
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
          {otherRounds && (
            <p className="text-sm text-gray-600 mt-1">Worked out from all your rounds on Dogleg, not only these.</p>
          )}
          <p className="text-sm text-gray-600 mt-3">
            From here it's automatic: every round you post updates your handicap.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            {fromRecap && (
              <button
                type="button"
                onClick={watchFilm}
                className="w-full min-h-[44px] bg-green-700 text-white rounded-lg font-semibold hover:bg-green-800"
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
        {/* With rounds from the calculator on the page, a round from the
            last 8 days is saved here too, so the note says what that means */}
        {loadingCarry || carried > 0 ? (
          <p className="text-sm text-gray-500 mt-2">
            Rounds are saved by the date you played them. For a round from the last 8 days, golfers
            who follow you can get a notification, like any new round.
          </p>
        ) : (
          <p className="text-sm text-gray-500 mt-2">
            These are rounds from more than a week ago, saved by the date you played them, so nobody
            gets a notification. Played in the last 8 days? Post it with Add Round, like any new round.
          </p>
        )}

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
            {/* (not while saving: the rounds would be saved all the same) */}
            <button type="button" onClick={clearForm} disabled={saving} className="font-medium underline min-h-[40px]">Clear</button>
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
      </div>
    </div>
  )
}

export default RecentRounds
