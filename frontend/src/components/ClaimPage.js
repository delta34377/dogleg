import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import ModalShell from './ModalShell'
import { PageSpinner } from './FullPageSpinner'
import {
  claimService, cleanClaimToken, formatClaimDay, joinNames, teesText,
} from '../services/claimService'
import {
  storePendingClaim, readPendingClaim, clearPendingClaim, armPendingClaim, disarmPendingClaim,
  pendingClaimWaiting, PENDING_CLAIM_DONE_EVENT,
} from '../utils/pendingClaim'
import { saveRedirectAfterLogin } from '../utils/safeRedirect'
import { isInAppBrowser } from '../utils/inAppBrowser'
import { getInitials } from '../utils/avatarUtils'
import { trackEvent } from '../utils/track'
import { claimAddPath, claimAddState, isApplyingClaim } from './usePendingClaim'
import { ClaimShareButton } from './ClaimLinks'
import GoogleTermsNote from './auth/GoogleTermsNote'

// /c/:token — "Claim your round" (see services/claimService.js).
//
// Mike posted a round and typed "Jake" and "Dave" as his playing partners.
// He sent this page's link to the group chat (one link for the group, or
// one per name). Jake opens it, picks his name, types what he shot and taps
// "Claim my round":
//  - signed in: his spot is claimed at once (he and Mike follow each other)
//    and Add Round opens filled in from Mike's round, with his score.
//    Nothing is posted until he taps Save Round there.
//  - signed out: a sheet asks him to sign in or join. The claim waits in
//    this browser (utils/pendingClaim.js) and the app shell finishes it
//    once he is in (usePendingClaim.js).
// Dave isn't keen: "Remove my name" takes his name off Mike's round, no
// account needed.
//
// The page never shows anyone's score but the poster's own. Every link that
// can't be used (expired, private, hidden, switched off, unknown) gets the
// same "unavailable" message, so the page never says which. Until
// database/claim_links.sql is in, every link reads as unavailable (nobody
// has one yet anyway).

const UNAVAILABLE_TEXT = "This link has expired or the round isn't available any more."
const CLAIM_ERROR = "Couldn't save your round. Check your connection and try again."

const CARD = 'bg-white rounded-xl shadow-sm border border-gray-100'

function Unavailable() {
  return (
    <div className="max-w-md mx-auto px-4 sm:px-0">
      <div className={`${CARD} p-6 text-center`}>
        <div className="text-5xl leading-none mb-3" aria-hidden="true">⛳</div>
        <p className="text-gray-800 font-medium">{UNAVAILABLE_TEXT}</p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-green-600 text-white font-semibold hover:bg-green-700"
        >
          Go to Dogleg
        </Link>
      </div>
    </div>
  )
}

function PosterAvatar({ poster }) {
  if (poster.avatar_url) {
    return <img src={poster.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
  }
  return (
    <span className="w-10 h-10 rounded-full bg-green-100 text-green-700 font-semibold flex items-center justify-center shrink-0" aria-hidden="true">
      {getInitials({ username: poster.username })}
    </span>
  )
}

function ClaimedRows({ usernames }) {
  if (!usernames.length) return null
  return (
    <ul className="mt-3 space-y-1.5" aria-label="Already claimed">
      {usernames.map((username) => (
        <li key={username} className="text-sm text-gray-600 break-words">
          @{username} · Claimed
        </li>
      ))}
    </ul>
  )
}

// "Save your round": the choices for a visitor who isn't signed in. Sign in
// comes first and full size (golfers already on Dogleg shouldn't make a
// second account); Google is left out inside Instagram, Facebook, TikTok and
// WhatsApp, whose built-in browsers Google refuses. Where the Google button
// shows, the line about the Terms, the Privacy Policy and "at least 13 years
// old" sits under the buttons (auth/GoogleTermsNote.js, the same line as on
// the sign-in screen).
function SignUpSheet({ onSignIn, onGoogle, onEmail, onClose, googleError }) {
  const titleId = useId()
  const showGoogle = !isInAppBrowser()
  const button = 'w-full min-h-[48px] rounded-lg font-semibold'
  return (
    <ModalShell onClose={onClose} labelledBy={titleId} focusOnOpen>
      <div className="p-6">
        <h2 id={titleId} className="text-xl font-bold text-gray-900 text-center">Save your round</h2>
        {googleError && <p role="alert" className="mt-3 text-sm text-red-600 text-center">{googleError}</p>}
        <div className="mt-5 flex flex-col gap-2.5">
          <button type="button" onClick={onSignIn} className={`${button} bg-green-600 text-white hover:bg-green-700`}>
            Already on Dogleg? Sign in
          </button>
          {showGoogle && (
            <button type="button" onClick={onGoogle} className={`${button} border-2 border-gray-300 text-gray-800 hover:bg-gray-50`}>
              Continue with Google
            </button>
          )}
          <button type="button" onClick={onEmail} className={`${button} border-2 border-gray-300 text-gray-800 hover:bg-gray-50`}>
            Sign up with email
          </button>
        </div>
        {/* This Google button goes straight to Google and never passes the
            sign-in screen, so the golfer reads the same line here. Nothing
            to tick. */}
        {showGoogle && <GoogleTermsNote className="mt-4" />}
        {!showGoogle && (
          <p className="mt-4 text-sm text-gray-600 text-center">
            Signed up with Google? Open this page in Safari or Chrome (in most apps: tap ••• and choose Open in browser).
          </p>
        )}
        {/* A visible way out (tapping outside closes it too). Closing forgets
            the saved claim; the score stays in the box. */}
        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full min-h-[44px] rounded-lg text-gray-600 font-medium hover:bg-gray-50"
        >
          Not now
        </button>
      </div>
    </ModalShell>
  )
}

function RemoveDialog({ name, poster, removing, onRemove, onCancel }) {
  const titleId = useId()
  return (
    <ModalShell onClose={onCancel} labelledBy={titleId} focusOnOpen>
      <div className="p-6 text-center">
        <h2 id={titleId} className="text-lg font-bold text-gray-900 break-words">
          Take “{name}” off {poster}'s round?
        </h2>
        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onRemove}
            disabled={removing}
            className="w-full min-h-[48px] rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-60"
          >
            Remove my name
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={removing}
            className="w-full min-h-[44px] rounded-lg text-gray-700 font-medium hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

// Links already counted in this page load. Signing in from the page swaps
// the signed-out shell for the app's, which shows this page again; that is
// still the same visit, so it isn't counted (or noted as opened) twice.
const viewedTokens = new Set()

// For the tests
export function resetClaimPageViewsForTests() {
  viewedTokens.clear()
}

// A whole number between min and max, else null
function readScore(text, min, max) {
  const trimmed = String(text || '').trim()
  if (!/^\d{1,3}$/.test(trimmed)) return null
  const score = Number(trimmed)
  return score >= min && score <= max ? score : null
}

function ClaimPage() {
  const { token: rawToken } = useParams()
  const token = cleanClaimToken(rawToken)
  const { user, signInWithGoogle } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id || null
  const scoreId = useId()
  const scoreHelpId = useId()

  // null while loading, then the reply (normalizePublicClaim's shape)
  const [claim, setClaim] = useState(null)
  // Bumped to read the link again (after a claim that didn't go through)
  const [reloadKey, setReloadKey] = useState(0)
  const requestRef = useRef({ key: null, promise: null })

  const [pickedRowId, setPickedRowId] = useState(null)
  const [scoreText, setScoreText] = useState('')
  const [scoreError, setScoreError] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const claimingRef = useRef(false)
  const [claimError, setClaimError] = useState('')
  const [dailyCap, setDailyCap] = useState(false)
  const [onRoundNow, setOnRoundNow] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [googleError, setGoogleError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removed, setRemoved] = useState(false)
  // Signed in with this link's claim being saved by the app shell
  const [waitingForShell, setWaitingForShell] = useState(
    () => !!userId && !!token && (isApplyingClaim(token) || (readPendingClaim()?.token === token && pendingClaimWaiting(user)))
  )
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Read the link: once per link and golfer (StrictMode's second run waits
  // for the same request), and again when asked. Only the first read in
  // this page load counts as the link being opened (and as a page view).
  useEffect(() => {
    if (!token) return undefined
    const key = `${token}:${userId || ''}:${reloadKey}`
    if (requestRef.current.key !== key) {
      const first = reloadKey === 0 && !viewedTokens.has(token)
      if (first) viewedTokens.add(token)
      const promise = claimService.getPublicClaim(token, { countOpen: first })
      if (first) {
        promise.then(({ data }) => trackEvent('claim_page_view', { kind: data?.kind || 'unavailable' }))
      }
      requestRef.current = { key, promise }
    }
    let cancelled = false
    requestRef.current.promise.then(({ data, error }) => {
      if (cancelled) return
      setClaim(error || !data ? { status: 'unavailable' } : data)
    })
    return () => { cancelled = true }
  }, [token, userId, reloadKey])

  const reload = useCallback(() => setReloadKey((n) => n + 1), [])

  // The app shell finished saving this link's claim: read the link again
  // (when it worked, the shell has already opened Add Round)
  useEffect(() => {
    if (!token) return undefined
    const onDone = (event) => {
      if (event?.detail?.token !== token) return
      setWaitingForShell(false)
      reload()
    }
    window.addEventListener(PENDING_CLAIM_DONE_EVENT, onDone)
    return () => window.removeEventListener(PENDING_CLAIM_DONE_EVENT, onDone)
  }, [token, reload])

  if (!token) return <Unavailable />
  if (!claim) return <PageSpinner />
  if (claim.status !== 'ok') return <Unavailable />
  if (removed) {
    return (
      <div className="max-w-md mx-auto px-4 sm:px-0">
        <div className={`${CARD} p-6 text-center`}>
          <p role="status" className="text-gray-800 font-medium">Done. Your name is off this round.</p>
        </div>
      </div>
    )
  }

  const { kind, round, poster, slots, claimed, viewer } = claim
  if (slots.length === 0 && claimed.length === 0) return <Unavailable />

  const posterName = poster.name
  const day = formatClaimDay(round.played_on)
  const header = [day, round.place].filter(Boolean).join(' · ')
  // "See the round": the round page, as a friend's invite (channel
  // "partner", like Mike's other links to friends who aren't on Dogleg).
  // Never "claim": that channel means someone really claimed their name,
  // and only the database writes it.
  const roundPath = round.code
    ? `/rounds/${encodeURIComponent(round.code)}?via=${encodeURIComponent(poster.username)}&ch=partner`
    : null

  const isPoster = viewer?.is_poster === true
  const onRound = viewer?.on_round === true || onRoundNow
  // The slot whose score is being entered: the one name of a per-name link,
  // or the name picked on a group link
  const slot = kind === 'name' ? (slots[0] || null) : (slots.find((s) => s.row_id === pickedRowId) || null)

  const pick = (rowId) => {
    if (claiming) return
    trackEvent('claim_name_pick')
    setPickedRowId(rowId)
    setScoreError(false)
    setClaimError('')
  }

  const claimNow = async (event) => {
    event.preventDefault()
    if (!slot || claimingRef.current) return
    const score = readScore(scoreText, round.score_min, round.score_max)
    if (score === null) {
      setScoreError(true)
      return
    }
    setScoreError(false)
    setClaimError('')

    if (!user) {
      // Remember it for after signing in (if this browser can), then ask.
      // A pending invite from Mike stays: the claim holds it back when it
      // is applied (Mike is credited once, by the claim), and puts it back
      // if the claim doesn't go through (usePendingClaim.js). An email
      // sign-up leaves it out of the sign-up details (utils/firstVisit.js).
      storePendingClaim({ token, rowId: slot.row_id, score, poster: poster.username })
      setGoogleError('')
      setSheetOpen(true)
      return
    }

    claimingRef.current = true
    setClaiming(true)
    const { data, error } = await claimService.claimSpot(token, slot.row_id)
    claimingRef.current = false
    if (!mountedRef.current) return
    setClaiming(false)

    if (error) {
      const code = String(error.code || '')
      if (error.missing || code === 'P0002') setClaim({ status: 'unavailable' })
      // A banned account: the database's own sentence ("This account can't
      // claim rounds"). Any other 42501 is the poster's own round: read the
      // link again, which shows the poster's view.
      else if (code === '42501' && /can.t claim/i.test(String(error.message || ''))) setClaimError(error.message)
      else if (code === '42501') reload()
      else setClaimError(CLAIM_ERROR)
      return
    }
    if (data.status === 'claimed' && data.round_id) {
      trackEvent('claim_done', { new_account: data.new_account === true })
      navigate(claimAddPath(data.round_id), { replace: true, state: claimAddState(score) })
      return
    }
    if (data.status === 'daily_cap') {
      setDailyCap(true)
      return
    }
    if (data.status === 'on_round') {
      setOnRoundNow(true)
      return
    }
    if (data.status === 'already_claimed') {
      setPickedRowId(null)
      reload()
      return
    }
    setClaim({ status: 'unavailable' })
  }

  // ---- The sign-up sheet ----
  const loginFrom = `/c/${token}`
  const closeSheet = () => {
    // Closed without signing in: the saved claim isn't kept for whoever
    // signs in on this browser later
    clearPendingClaim()
    setSheetOpen(false)
  }
  const goSignIn = () => {
    trackEvent('claim_signup_start', { method: 'signin' })
    navigate('/login', { state: { mode: 'signin', from: loginFrom } })
  }
  const goEmail = () => {
    trackEvent('claim_signup_start', { method: 'email' })
    navigate('/login', { state: { mode: 'signup', from: loginFrom } })
  }
  const goGoogle = async () => {
    trackEvent('claim_signup_start', { method: 'google' })
    // The sign-up funnel's signup_submit (utils/signupFunnel.js): this
    // sheet is a sign-up form and its Google button goes straight to
    // Google, never through the sign-in screen, so it is counted here, the
    // same as "Continue with Google" on the sign-in screen's sign-up form
    // (AuthScreen.js). (No auth_view for it: /login never opens.) Sign up
    // with email goes through /login, which counts it itself.
    trackEvent('signup_submit', { method: 'google', from: 'claim' })
    setGoogleError('')
    const saved = readPendingClaim()
    if (saved?.token === token) armPendingClaim(saved)
    // Google always comes back to the home page: come back here after
    saveRedirectAfterLogin(loginFrom)
    const { error } = await signInWithGoogle()
    if (error) {
      disarmPendingClaim()
      if (mountedRef.current) setGoogleError(error.message || "Couldn't open Google sign-in. Try again.")
    }
  }

  // ---- Remove my name ----
  const removeName = async () => {
    if (!slot || removing) return
    setRemoving(true)
    const { data, error } = await claimService.removeName(token, slot.row_id)
    if (!mountedRef.current) return
    setRemoving(false)
    setConfirmRemove(false)
    if (!error && data?.status === 'removed') {
      trackEvent('claim_name_removed')
      const saved = readPendingClaim()
      if (saved && saved.token === token && saved.rowId === slot.row_id) clearPendingClaim()
      setRemoved(true)
      return
    }
    if (!error || error.missing || ['P0002', '42501', '22023'].includes(String(error.code || ''))) {
      setClaim({ status: 'unavailable' })
      return
    }
    setClaimError("Couldn't remove your name. Check your connection and try again.")
  }

  // ---- What the page says ----
  let body
  if (waitingForShell && user) {
    body = (
      <p role="status" className="mt-4 text-center text-gray-700 font-medium animate-pulse">Saving your round…</p>
    )
  } else if (isPoster) {
    const names = joinNames(slots.map((s) => s.name))
    // A name's own link is for that friend only: sending it to the whole
    // group would let anyone there claim or remove that name
    const own = kind === 'name' && slots[0] ? slots[0].name : null
    body = own ? (
      <>
        <p className="mt-4 text-gray-800 break-words">
          {`This is ${own}'s own link. Send it to ${own}.`}
        </p>
        <ClaimShareButton token={token} kind={kind} label={`Send ${own} this link`} primary className="mt-4" />
      </>
    ) : names ? (
      <>
        <p className="mt-4 text-gray-800 break-words">
          {`This is the claim link for ${names}. Send it to your group chat.`}
        </p>
        <ClaimShareButton token={token} kind={kind} label="Send to the group chat" primary className="mt-4" />
      </>
    ) : (
      // Nothing left to claim on this link: no point sending it again
      <>
        <p className="mt-4 text-gray-800 break-words">Nothing left to claim on this link.</p>
        <ClaimedRows usernames={claimed} />
      </>
    )
  } else if (onRound) {
    body = (
      <>
        <p className="mt-4 text-gray-800 font-medium">You're already on this round.</p>
        {roundPath && <p className="mt-1 text-sm text-gray-600">To log your score from it, tap See the round.</p>}
      </>
    )
  } else if (dailyCap) {
    body = <p role="alert" className="mt-4 text-gray-800 font-medium">You've claimed 5 rounds today. Try again tomorrow.</p>
  } else if (kind === 'name' && !slot) {
    body = (
      <p className="mt-4 text-gray-800 font-medium break-words">
        {claimed[0] ? `@${claimed[0]}'s round has been claimed.` : UNAVAILABLE_TEXT}
      </p>
    )
  } else {
    const tees = teesText(round.tee_name)
    const helper = `${round.holes} holes${tees ? ` · ${tees}` : ''}, from ${posterName}'s round`
    const followLine = claim.mutual_follow
      ? `Free. You and ${posterName} will follow each other. Nothing posts until you tap Save Round.`
      : `Free. You'll follow ${posterName}. Nothing posts until you tap Save Round.`

    body = (
      <>
        {kind === 'group' ? (
          slots.length > 0 && (
            <>
              <p className="mt-4 text-gray-900 font-semibold break-words">
                {posterName} tagged you in this round. Which one are you?
              </p>
              <div role="group" aria-label="Names on this round" className="mt-3 flex flex-wrap gap-2">
                {slots.map((s) => {
                  const on = s.row_id === pickedRowId
                  return (
                    <button
                      key={s.row_id}
                      type="button"
                      onClick={() => pick(s.row_id)}
                      aria-pressed={on}
                      disabled={claiming}
                      className={`min-h-[44px] px-4 rounded-full border text-sm font-semibold break-all ${
                        on ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-gray-300 text-gray-800 hover:border-green-400'
                      }`}
                    >
                      {s.name}
                    </button>
                  )
                })}
              </div>
            </>
          )
        ) : (
          slot && (
            <p className="mt-4 text-gray-900 font-semibold break-words">
              {slot.name}, {posterName} tagged you in this round.
            </p>
          )
        )}
        {kind === 'group' && <ClaimedRows usernames={claimed} />}

        {slot && (
          <form onSubmit={claimNow} noValidate className="mt-5">
            <label htmlFor={scoreId} className="block text-sm font-semibold text-gray-800">What did you shoot?</label>
            <input
              id={scoreId}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={3}
              value={scoreText}
              onChange={(e) => {
                setScoreText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))
                setScoreError(false)
              }}
              aria-describedby={scoreHelpId}
              aria-invalid={scoreError}
              disabled={claiming}
              className="mt-1.5 w-full px-3 py-3 text-2xl font-bold text-center border-2 border-gray-300 rounded-lg focus:border-green-500 focus:outline-none"
            />
            <p id={scoreHelpId} className="mt-1.5 text-xs text-gray-500 break-words">{helper}</p>
            {scoreError && (
              <p role="alert" className="mt-1.5 text-sm text-red-600">
                Enter a score between {round.score_min} and {round.score_max}.
              </p>
            )}
            {claimError && <p role="alert" className="mt-1.5 text-sm text-red-600">{claimError}</p>}
            <button
              type="submit"
              disabled={claiming}
              className="mt-4 w-full min-h-[48px] rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-60"
            >
              {claiming ? 'Saving…' : 'Claim my round'}
            </button>
            <p className="mt-2 text-xs text-gray-500 text-center break-words">{followLine}</p>
          </form>
        )}

        {slot && (
          <div className="mt-6 pt-4 border-t border-gray-100 text-xs text-gray-500 break-words">
            {posterName} typed your first name when tagging this round. That's all Dogleg has about you. Not you, or don't want to be on it?{' '}
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={claiming}
              className="inline font-medium text-gray-700 underline hover:text-gray-900 py-1"
            >
              Remove my name
            </button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className="max-w-md mx-auto px-4 sm:px-0">
      <div className={`${CARD} p-5 sm:p-6`}>
        {header && <h1 className="text-sm font-semibold text-gray-500 break-words">{header}</h1>}
        <div className="mt-3 flex items-center gap-3">
          <PosterAvatar poster={poster} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900 break-words">
              @{poster.username}{poster.score !== null ? ` · ${poster.score}` : ''}
            </p>
            {roundPath && (
              <Link to={roundPath} className="text-sm font-medium text-green-700 hover:underline">
                See the round
              </Link>
            )}
          </div>
        </div>
        {body}
      </div>

      {sheetOpen && (
        <SignUpSheet
          onSignIn={goSignIn}
          onGoogle={goGoogle}
          onEmail={goEmail}
          onClose={closeSheet}
          googleError={googleError}
        />
      )}
      {confirmRemove && slot && (
        <RemoveDialog
          name={slot.name}
          poster={posterName}
          removing={removing}
          onRemove={removeName}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  )
}

export default ClaimPage
