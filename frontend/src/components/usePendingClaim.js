import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { claimService } from '../services/claimService'
import { clearPendingInvite, readPendingInvite, storePendingInvite } from '../utils/invite'
import { applyPendingInvite } from './InvitePage'
import {
  readPendingClaim,
  clearPendingClaim,
  takePendingClaimArmed,
  accountMadeAfter,
  readSignupClaim,
  isSignupClaimDone,
  markSignupClaimDone,
  markPendingClaimSettled,
  PENDING_CLAIM_DONE_EVENT,
} from '../utils/pendingClaim'
import { trackEvent } from '../utils/track'

// "Claim your round", after signing in (utils/pendingClaim.js).
//
// Jake picked his name on Mike's claim link and typed his score, then
// signed in or up. Once he has an account and a username, the app shell
// (AppShell.js) claims the spot for him with this hook, then opens Add Round
// filled in from Mike's round, with his score:
//   /add?with=<Mike's round id>&claim=1 (the score, 91, in the history state)
// Nothing is posted until he taps Save Round there.
//
// Kept apart from ClaimPage.js so the app shell doesn't download that page.
// Until database/claim_links.sql is in, nothing happens (the database
// answers "missing").

// The note the app shell shows when a claim couldn't be made
const NOTICES = {
  already_claimed: 'That round has already been claimed.',
  on_round: "You're already on this round.",
  daily_cap: "You've claimed 5 rounds today. Try again tomorrow.",
  banned: "This account can't claim rounds.",
  unavailable: "This link has expired or the round isn't available any more.",
  expired: "This link has expired or the round isn't available any more.",
  error: "Couldn't save your round. Open the link again to try again.",
}

export function pendingClaimNoticeText(status) {
  return NOTICES[status] || ''
}

// The token of the claim being saved right now (claim pages for that link
// say "Saving your round…" instead of offering it again)
let applyingToken = null

export function isApplyingClaim(token) {
  return !!token && applyingToken === token
}

// One sign-up claim at a time per golfer
const signupClaimsInFlight = new Map()

// For the tests
export function resetPendingClaimForTests() {
  applyingToken = null
  signupClaimsInFlight.clear()
}

function announceDone(token, status) {
  try {
    window.dispatchEvent(new CustomEvent(PENDING_CLAIM_DONE_EVENT, { detail: { token: token || null, status } }))
  } catch {
    // no CustomEvent (a very old browser): the page shows it on its next load
  }
}

// The sign-up details claim has been dealt with: never asked again here,
// and removed from the account's details (best effort)
function finishSignupClaim(userId) {
  markSignupClaimDone(userId)
  try {
    Promise.resolve(claimService.forgetSignupClaim()).catch(() => {})
  } catch {
    // best effort
  }
}

// A claim reply -> what the app shell does with it
function outcomeOf(data, { token, score }) {
  const status = data?.status
  if (status === 'claimed') {
    if (!data.round_id) return { status: 'unavailable', token }
    return {
      status: 'claimed',
      roundId: data.round_id,
      score: Number.isInteger(score) ? score : null,
      newAccount: data.new_account === true,
      token,
    }
  }
  if (['already_claimed', 'on_round', 'daily_cap', 'expired', 'none'].includes(status)) return { status, token }
  return { status: 'unavailable', token }
}

// A database refusal (P0002: the link can't be used; 42501: it's your own
// round, or this account can't claim) reads as "unavailable"; anything else
// is a failed request
function errorOutcome(error, token) {
  if (error?.missing) return { status: 'none', token }
  const code = String(error?.code || '')
  if (code === '42501') {
    const message = String(error?.message || '')
    // Your own round (you opened your own link signed out): the claim page
    // already shows the round's golfer's view, so no note
    if (/own round/i.test(message)) return { status: 'none', token }
    // A banned account: the database's own sentence
    if (/can.t claim/i.test(message)) return { status: 'banned', token }
    return { status: 'unavailable', token }
  }
  if (code === 'P0002' || code === '22023') return { status: 'unavailable', token }
  return { status: 'error', token }
}

// An invite from the claim's own poster, held back while the claim is tried
// (the claim credits them, once). When the claim doesn't go through, it is
// put back exactly as it was saved, so the invite still counts.
function holdInvite(poster) {
  const invite = readPendingInvite()
  if (!invite || !poster || invite.username.toLowerCase() !== poster.toLowerCase()) return null
  clearPendingInvite()
  return invite
}

function putInviteBack(invite) {
  return storePendingInvite(invite.username, {
    channel: invite.channel, now: invite.savedAt, fromRound: invite.fromRound === true,
  })
}

// Claims a spot saved before signing in, once the signed-in user has a
// username. Resolves to { status, roundId?, score?, newAccount?, token?,
// inviteBack? }:
//  - 'waiting': no username yet (UsernameSetup comes first); kept for later
//  - 'none': nothing to claim (or the SQL isn't installed yet)
//  - 'claimed': open Add Round from roundId, with score
//  - 'already_claimed', 'on_round', 'daily_cap', 'banned', 'unavailable',
//    'expired', 'error': for the shell's note
// inviteBack: true when an invite from the same golfer was held back for
// the claim and, the claim not having gone through, was put back (the
// shell then applies it)
// signupDetails: the user's user_metadata (the claim an email sign-up kept
// there); createdAt: the user's created_at.
export async function applyPendingClaim({ userId, username, signupDetails = null, createdAt = null }) {
  if (!userId || !username) return { status: 'waiting' }

  // (read for every sign-in, so a mark never carries over to a later one)
  const armedAt = takePendingClaimArmed()
  const local = readPendingClaim()
  const fromSignup = readSignupClaim(signupDetails)

  if (local && (armedAt === local.savedAt || accountMadeAfter(createdAt, local.savedAt))) {
    // Forgotten at once, whatever happens next, so it is never tried twice.
    // An invite from the same golfer is held back too (before the app
    // shell's invite step reads it): the claim credits them (once), and they
    // never also get "joined from your invite". If the claim doesn't go
    // through, the invite is put back below.
    clearPendingClaim()
    const heldInvite = holdInvite(local.poster)

    applyingToken = local.token
    let outcome
    try {
      const { data, error } = await claimService.claimSpot(local.token, local.rowId)
      outcome = error ? errorOutcome(error, local.token) : outcomeOf(data, { token: local.token, score: local.score })
    } catch (error) {
      console.error('Could not claim the round:', error)
      outcome = { status: 'error', token: local.token }
    } finally {
      if (applyingToken === local.token) applyingToken = null
    }
    // The same claim in the sign-up details has been dealt with here
    if (fromSignup && outcome.status !== 'none') finishSignupClaim(userId)
    if (heldInvite && outcome.status !== 'claimed' && putInviteBack(heldInvite)) outcome.inviteBack = true
    announceDone(local.token, outcome.status)
    return outcome
  }

  // Nothing (usable) in this browser: the claim in the sign-up details, if
  // any (an email confirmed in another browser, e.g. the Gmail app)
  if (!fromSignup || isSignupClaimDone(userId)) return { status: 'none' }
  if (signupClaimsInFlight.has(userId)) return signupClaimsInFlight.get(userId)

  const run = (async () => {
    applyingToken = fromSignup.token
    try {
      const { data, error } = await claimService.claimSignupClaim()
      if (error) {
        // Not installed yet: ask again next time. A refusal from the
        // database itself (a code like 42501) is final; a failed request
        // is tried again on the next visit.
        if (error.missing) {
          announceDone(fromSignup.token, 'none')
          return { status: 'none' }
        }
        const fromDatabase = /^[0-9A-Z]{5}$/.test(String(error.code || ''))
        if (fromDatabase) finishSignupClaim(userId)
        const outcome = fromDatabase ? { status: 'unavailable', token: fromSignup.token } : { status: 'error', token: fromSignup.token }
        announceDone(fromSignup.token, outcome.status)
        return outcome
      }
      finishSignupClaim(userId)
      const score = Number.isInteger(data?.score) ? data.score : fromSignup.score
      const outcome = outcomeOf(data, { token: fromSignup.token, score })
      announceDone(fromSignup.token, outcome.status)
      return outcome
    } catch (error) {
      console.error('Could not claim the round from the sign-up details:', error)
      announceDone(fromSignup.token, 'error')
      return { status: 'error', token: fromSignup.token }
    } finally {
      if (applyingToken === fromSignup.token) applyingToken = null
    }
  })()
  signupClaimsInFlight.set(userId, run)
  run.finally(() => signupClaimsInFlight.delete(userId))
  return run
}

// The Add Round address a claim opens, filled in from the poster's round.
// The claimer's own score goes in the page's history state (claimAddState),
// never in the address, so page views (Google Analytics, Vercel) don't
// carry it.
export function claimAddPath(roundId) {
  return `/add?with=${encodeURIComponent(roundId)}&claim=1`
}

export function claimAddState(score) {
  return Number.isInteger(score) && score >= 1 && score <= 200 ? { claimScore: score } : null
}

// For the app shell: applies a saved claim once per signed-in user, in the
// background. Returns [note text or null, dismiss]. A claim that worked
// opens Add Round (no note). Safe under StrictMode's doubled effects, like
// usePendingInviteFollow in InvitePage.js: the ref keeps the second run from
// starting again.
export function usePendingClaim(userId, username, signupDetails = null, createdAt = null) {
  const navigate = useNavigate()
  const [notice, setNotice] = useState(null)
  const startedForRef = useRef(null)
  const mountedRef = useRef(false)
  // Read when the claim is applied, not a reason to apply it again
  const signupDetailsRef = useRef(signupDetails)
  signupDetailsRef.current = signupDetails
  const createdAtRef = useRef(createdAt)
  createdAtRef.current = createdAt
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!userId || !username) return
    if (startedForRef.current === userId) return
    startedForRef.current = userId

    applyPendingClaim({
      userId, username, signupDetails: signupDetailsRef.current, createdAt: createdAtRef.current,
    }).then(
      (result) => {
        if (result.status !== 'waiting') markPendingClaimSettled(userId)
        // The claim didn't go through and an invite from the same golfer was
        // put back: apply it now (the shell's invite step has already run)
        if (result.inviteBack) {
          applyPendingInvite({
            userId, username, signupDetails: signupDetailsRef.current, createdAt: createdAtRef.current,
          }).catch((error) => console.error('Could not apply the invite:', error))
        }
        if (result.status === 'claimed') {
          trackEvent('claim_done', { new_account: result.newAccount === true })
          if (mountedRef.current) navigateRef.current(claimAddPath(result.roundId), { replace: true, state: claimAddState(result.score) })
          return
        }
        const text = pendingClaimNoticeText(result.status)
        if (text && mountedRef.current) setNotice(text)
      },
      (error) => {
        markPendingClaimSettled(userId)
        console.error('Could not apply the claim:', error)
      }
    )
  }, [userId, username])

  const dismiss = useCallback(() => setNotice(null), [])
  return [notice, dismiss]
}
