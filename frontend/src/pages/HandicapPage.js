import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { handicapService, checkHandicapPage } from '../services/handicapService'
import RoundRows from '../components/handicap/RoundRows'
import { trackEvent } from '../utils/track'
import { formatDate } from '../utils/dateFormat'
import { getDisplayName } from '../utils/courseNameUtils'
import { localDateString } from '../utils/scoreValidation'
import { formatHandicap } from '../utils/handicap'
import {
  ROUNDS_FOR_INDEX,
  checkRows,
  earliestRoundDate,
  isRecentlyPlayed,
  saveCarryOver,
  startRows,
  toEstimateRounds,
} from '../utils/handicapRounds'

// The handicap calculator, www.dogleg.io/handicap: the Google Ads landing
// page for "handicap calculator" searches (docs/google_ads.md, "App <-> Ads
// alignment"). No sign-in needed. A visitor types 3 to 5 recent rounds
// (course and tees, date, gross score; up to 20) and gets "Your handicap
// estimate: 14.2", worked out by the database with the stats engine's own
// code (handicap_page.sql get_handicap_estimate), so it is the number the
// app shows once they save the same rounds. Nothing is saved by
// calculating.
//
// "Save these and keep it automatic" keeps the rounds in this browser,
// opens sign-up (AuthContext.signUp also puts them in the sign-up details),
// and after sign-in "Add your recent rounds" opens with them filled in; the
// golfer taps Save there (utils/handicapRounds.js). A round played in the
// last 8 days is handed to Add Round from there, filled in, and posted like
// any new round; the note under the button says so.
//
// Copy rules (docs/google_ads.md): the number is always labelled "WHS-style
// estimate, not an official Handicap Index"; never "official handicap",
// "USGA" or "GHIN" as a claim.
//
// The live "Handicap calculator" ads promise what this page shows
// (docs/google_ads.md, "What the /handicap ads promise"), and each promise
// is on the page before a visitor calculates:
// - "Calculate your golf handicap": the heading.
// - Free, no sign-up to calculate: INTRO_LINE under the heading, and the
//   note under the Calculate button.
// - 3-5 recent rounds: INTRO_LINE, the three rows, and the how-section.
// - Pick the course and tees: the rows, and the how-section.
// - Course rating and slope: the how-section (HOW_HEADING, HOW_TEXT), below
//   the calculator and the result.
// - An estimate: INTRO_LINE, the note under the button, the how-section
//   ("WHS-style estimate"), and the result.
// - "Keep it automatic" with a free account, and a free golf app that
//   tracks every round: APP_LINE (signed-out visitors); after calculating,
//   "Save these and keep it automatic" and its note.
// Change any of these only after the founder has had the ads edited. The
// address is never changed here, so gclid and utm tags stay for Google's
// tag and the first-visit record (utils/firstVisit.js), which notes the
// landing page itself.
//
// The top is short on purpose (the founder, 2026-12-06): most visitors are
// on a phone, and the first round's boxes should start as high on the first
// screen as they can. So the explanation of how a handicap is worked out,
// which used to sit under the heading, is now the last thing on the page.
// It shows in every state (loading, the calculator, "coming soon"), for
// people who searched "how to calculate a golf handicap" and for the ad
// headline "Uses Course Rating and Slope".
//
// Until handicap_page.sql is in, the page says the calculator is coming
// soon and still offers a free account; INTRO_LINE is left out then (it
// asks for rounds there is no form for). (Only when the database says the
// function is missing: on a bad connection the form still shows, and
// "Calculate" says if it couldn't reach us.)

export const PAGE_TITLE = 'Golf Handicap Calculator (Free) | Dogleg'
// The one line under the heading: what to do, what you get, and that it
// costs nothing. Not shown in "coming soon".
export const INTRO_LINE = 'Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.'
// What Dogleg is, for a visitor from an ad (the ads say "Free Golf Handicap
// App" and "Track Every Golf Round", so the page says so too)
export const APP_LINE =
  'Dogleg is a free golf app: track every round, and your handicap updates itself each time you post one.'
// How a handicap is worked out: the section at the bottom of the page, one
// paragraph per entry. The numbers are the database's own
// (dogleg_index_from_diffs in database/stats_layer.sql and dogleg_hcp_table
// in database/handicap_page.sql): change them there first, never only here.
// The order matters: "That is the ... method" points at the two paragraphs
// of sums, so it comes straight after them.
export const HOW_HEADING = 'How a golf handicap is calculated'
export const HOW_TEXT = [
  'Each round gets a score differential: your score minus the course rating, times 113, divided by the slope of the tees you played. That puts rounds on easy and hard courses on the same scale.',
  'Your handicap is the average of your best (lowest) differentials from your recent rounds: the best 8 of your last 20. With fewer rounds, fewer count. With 3 to 5 rounds it is your best one (minus 2.0 with 3 rounds, minus 1.0 with 4).',
  "That is the World Handicap System (WHS) method. Dogleg's number is a WHS-style estimate, not a handicap issued by a golf association.",
  "You don't need to know the course rating or slope. Dogleg looks them up when you pick your course and tees.",
]
export const PAGE_DESCRIPTION =
  'Free golf handicap calculator: enter your recent scores with the course and tees you played and get a WHS-style handicap estimate in seconds. No sign-up needed.'
export const ESTIMATE_LABEL = 'WHS-style estimate, not an official Handicap Index'

// The page's own title and description while it is open (search results
// show them), put back afterwards
function usePageMeta() {
  useEffect(() => {
    const previousTitle = document.title
    document.title = PAGE_TITLE
    let meta = document.querySelector('meta[name="description"]')
    let created = false
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'description')
      document.head.appendChild(meta)
      created = true
    }
    const previousDescription = meta.getAttribute('content')
    meta.setAttribute('content', PAGE_DESCRIPTION)
    return () => {
      document.title = previousTitle
      if (created) meta.remove()
      else if (previousDescription !== null) meta.setAttribute('content', previousDescription)
    }
  }, [])
}

const REASON_TEXT = {
  tee: 'Pick the tees you played.',
  date: 'Pick a date from the last 12 months.',
  score: 'Check this score.',
}

// "Your lowest of 3 differentials, minus 2.0 (the WHS method for 3 rounds)."
export function explainEstimate(result) {
  if (!result || result.index === null || result.index === undefined) return null
  if (result.nine_pairs) return 'Worked out from pairs of your 9-hole rounds, the WHS way to start a handicap from nines.'
  const n = Math.min(result.counting, 20)
  const used = result.used
  const adjustment = Number(result.adjustment) || 0
  const base = used === 1
    ? `Your lowest of ${n} differentials`
    : `The average of your lowest ${used} of ${n} differentials`
  const adjusted = adjustment < 0 ? `, minus ${Math.abs(adjustment).toFixed(1)}` : ''
  return `${base}${adjusted} (the WHS method for ${n} rounds).`
}

// The note under "Save these": what happens next. A round from the last 8
// days isn't saved with the others ("Add your recent rounds" takes only
// rounds from before then): it is posted with Add Round, filled in.
function saveNote(signedIn, recentCount) {
  const first = signedIn
    ? 'These rounds are saved only when you tap Save on the next screen.'
    : 'Free account. Your handicap updates itself every time you post a round. These rounds are saved only when you tap Save after signing in.'
  if (recentCount === 0) return first
  const recent = recentCount === 1
    ? 'Your round from the last 8 days is posted with Add Round instead (filled in for you), like any new round, so friends see it.'
    : `Your ${recentCount} rounds from the last 8 days are posted with Add Round instead (filled in for you), like any new round, so friends see them.`
  return `${first} ${recent}`
}

function ResultCard({ result, rows, onSave, signedIn, sectionRef }) {
  const hasIndex = result.index !== null && result.index !== undefined
  const byPosition = new Map((result.rounds || []).map((r) => [r.i, r]))
  const recentCount = rows.filter((row) => isRecentlyPlayed(row.date)).length
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby="estimate-heading"
      className="mt-6 rounded-xl border-2 border-green-600 bg-white p-4 sm:p-6 scroll-mt-20 focus:outline-none"
    >
      <h2 id="estimate-heading" className="sr-only">Your estimate</h2>
      {hasIndex ? (
        <div>
          {/* The number and its label always together */}
          <div data-testid="estimate">
            <p className="text-lg text-gray-800">
              Your handicap estimate:{' '}
              <span className="text-4xl font-bold text-green-700 tabular-nums align-middle">{formatHandicap(result.index)}</span>
            </p>
            <p className="mt-1 inline-block rounded-lg bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
              {ESTIMATE_LABEL}
            </p>
          </div>
          <p className="mt-2 text-xs text-gray-500">An official index comes from a golf association.</p>
          {explainEstimate(result) && <p className="mt-3 text-sm text-gray-700">{explainEstimate(result)}</p>}
        </div>
      ) : (
        <p className="text-gray-800">
          {result.counting} of your rounds {result.counting === 1 ? 'counts' : 'count'} so far. An estimate needs{' '}
          {ROUNDS_FOR_INDEX} rated rounds (9-hole rounds count once you have a handicap). Add another round.
        </p>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="text-left text-xs text-gray-500 pb-1">
            Each round's score differential{hasIndex ? ' (✓ used in your estimate)' : ''}
          </caption>
          <thead>
            <tr className="text-left text-gray-500 border-b border-gray-200">
              <th scope="col" className="py-1 pr-2 font-medium">Date</th>
              <th scope="col" className="py-1 pr-2 font-medium">Course</th>
              <th scope="col" className="py-1 pr-2 font-medium text-right">Score</th>
              <th scope="col" className="py-1 font-medium text-right">Differential</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const r = byPosition.get(i)
              const differential = r?.differential
              return (
                <tr key={row.key} className="border-b border-gray-100 last:border-0">
                  <td className="py-1.5 pr-2 whitespace-nowrap">{formatDate(row.date)}</td>
                  <td className="py-1.5 pr-2 max-w-[6rem] sm:max-w-[14rem] truncate" title={row.course ? getDisplayName(row.course) : ''}>
                    {row.course ? getDisplayName(row.course) : ''}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{row.score}</td>
                  <td className="py-1.5 text-right tabular-nums whitespace-nowrap">
                    {differential === null || differential === undefined
                      ? <span className="text-gray-400" title="Not rated">—</span>
                      : <>{Number(differential).toFixed(1)}{r.in_index ? <span className="text-green-700" aria-label=" (used)"> ✓</span> : ''}</>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={onSave}
        className="mt-5 w-full min-h-[48px] px-3 bg-green-600 text-white rounded-lg font-semibold text-base sm:text-lg hover:bg-green-700"
      >
        Save these and keep it automatic
      </button>
      <p className="mt-2 text-xs text-gray-500 text-center">{saveNote(signedIn, recentCount)}</p>
    </section>
  )
}

function HandicapPage() {
  usePageMeta()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [ready, setReady] = useState(null) // null while asking
  const [rows, setRows] = useState(() => startRows())
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [calculating, setCalculating] = useState(false)
  const [result, setResult] = useState(null) // { estimate, rows }
  const viewedRef = useRef(false)
  const mountedRef = useRef(true)
  const resultRef = useRef(null)

  // The estimate appears below the button, often off-screen on a phone (the
  // keyboard was up): bring it into view and move focus to it, so screen
  // readers announce it too
  useEffect(() => {
    const section = resultRef.current
    if (!result || !section) return
    if (typeof section.scrollIntoView === 'function') section.scrollIntoView({ behavior: 'smooth', block: 'start' })
    section.focus({ preventScroll: true })
  }, [result])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!viewedRef.current) {
      viewedRef.current = true
      trackEvent('handicap_page_view')
    }
    let cancelled = false
    checkHandicapPage().then((state) => { if (!cancelled) setReady(state !== 'missing') })
    return () => { cancelled = true }
  }, [])

  const today = localDateString()

  const signUp = (from) => navigate('/login', { state: { mode: 'signup', from } })

  const calculate = async () => {
    if (calculating) return
    const { errors: rowErrors, filled } = checkRows(rows, { mode: 'estimate', today })
    setErrors(rowErrors)
    setResult(null)
    if (Object.keys(rowErrors).length > 0) {
      setFormError('Fix the rounds marked in red.')
      return
    }
    if (filled.length < ROUNDS_FOR_INDEX) {
      setFormError(`Enter at least ${ROUNDS_FOR_INDEX} rounds. A handicap needs ${ROUNDS_FOR_INDEX}.`)
      return
    }
    setFormError('')
    setCalculating(true)
    const { data, error } = await handicapService.getEstimate(toEstimateRounds(filled))
    if (!mountedRef.current) return
    setCalculating(false)
    if (error?.missing) {
      setReady(false)
      return
    }
    if (error || !data) {
      setFormError("Couldn't work out your estimate. Check your connection and try again.")
      return
    }
    if (!data.ok) {
      const row = Number.isInteger(data.round) ? filled[data.round] : null
      if (row) setErrors({ [row.key]: REASON_TEXT[data.reason] || 'Check this round.' })
      setFormError(data.error === 'too_many_rounds' ? 'That is more rounds than the calculator takes.' : 'Check the round marked in red.')
      return
    }
    setResult({ estimate: data, rows: filled })
    if (data.index !== null && data.index !== undefined) {
      trackEvent('handicap_estimate_shown', { rounds: filled.length })
    }
  }

  const save = () => {
    const filled = result?.rows || []
    saveCarryOver(filled)
    trackEvent('handicap_save_click', { rounds: filled.length })
    if (user) navigate('/recent-rounds')
    else signUp('/recent-rounds')
  }

  return (
    <div className="max-w-xl mx-auto px-4 pb-10">
      <h1 className="text-3xl font-bold text-gray-900 mt-2">Calculate your golf handicap</h1>
      {/* Short, so the first round starts high on a phone's first screen */}
      {ready !== false && <p className="text-gray-900 mt-2">{INTRO_LINE}</p>}
      {!user && <p className="text-sm text-gray-600 mt-2">{APP_LINE}</p>}

      {/* One screen tall while the page checks the calculator is there: the
          how-section below stays off the first screen, so it doesn't show
          under the heading for a moment and then jump down when the rounds
          appear */}
      {ready === null && <p className="mt-4 min-h-screen text-gray-500" role="status">Loading...</p>}

      {ready === false && (
        <section className="mt-6 rounded-xl border border-green-200 bg-green-50 p-5 text-center">
          <h2 className="text-lg font-semibold text-green-900">The calculator is coming soon</h2>
          <p className="text-sm text-green-900 mt-2">
            In the meantime, create a free account: post your rounds and Dogleg keeps your handicap
            up to date for you, automatically.
          </p>
          {!user && (
            <button
              type="button"
              onClick={() => signUp('/')}
              className="mt-4 min-h-[48px] px-6 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700"
            >
              Create a free account
            </button>
          )}
        </section>
      )}

      {ready && (
        <>
          <div className="mt-4">
            <RoundRows
              rows={rows}
              onChange={(update) => { setRows(update); setFormError(''); setResult(null) }}
              errors={errors}
              dateMin={earliestRoundDate(today)}
              dateMax={today}
              disabled={calculating}
            />
          </div>
          {formError && <p className="mt-3 text-sm text-red-700" role="alert">{formError}</p>}
          <button
            type="button"
            onClick={calculate}
            disabled={calculating}
            className="mt-4 w-full min-h-[48px] bg-gray-900 text-white rounded-lg font-semibold text-lg hover:bg-black disabled:bg-gray-400"
          >
            {calculating ? 'Calculating...' : 'Calculate my handicap'}
          </button>
          <p className="mt-2 text-xs text-gray-500 text-center">
            Free, no sign-up. Your scores are sent to Dogleg only to work out the estimate, and aren't saved.
          </p>
          {result && (
            <ResultCard result={result.estimate} rows={result.rows} onSave={save} signedIn={!!user} sectionRef={resultRef} />
          )}
        </>
      )}

      {/* Always the last thing on the page, in every state */}
      <section aria-labelledby="how-heading" className="mt-8 border-t border-gray-200 pt-6">
        <h2 id="how-heading" className="text-base font-semibold text-gray-900">{HOW_HEADING}</h2>
        {HOW_TEXT.map((paragraph) => (
          <p key={paragraph} className="mt-2 text-sm text-gray-600">{paragraph}</p>
        ))}
      </section>
    </div>
  )
}

export default HandicapPage
