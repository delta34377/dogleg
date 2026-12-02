// "Claim your round" before having an account (components/ClaimPage.js).
//
// Jake opens Mike's claim link signed out, picks his name and types his
// score, then signs in or up. What he was claiming is remembered in this
// browser:
//   { token, rowId, score, poster, savedAt }
// (poster: Mike's username, so a pending invite from Mike can be dropped and
// Mike is credited once, by the claim). Once Jake has an account and a
// username, the app shell claims it for him (usePendingClaim.js) and opens
// Add Round filled in with his score. Nothing is posted until he taps Save
// Round there.
//
// How it travels:
//  - Google sign-in: localStorage survives the trip to Google and back.
//  - Email sign-up, confirmed in the same browser: localStorage again.
//  - Email sign-up, confirmed in another browser (the Gmail app): the
//    sign-up details carry { token, row_id, score } as pending_claim
//    (pendingClaimForSignup, added by utils/firstVisit.js), and the
//    database applies it (claim_signup_claim).
//
// Rules:
//  - one claim at a time: a newer one replaces the older one
//  - forgotten after 30 days, and when signing out
//  - forgotten the moment it is picked up, whatever happens next, so it is
//    never tried twice
//  - applied only when the sign-in started from that claim in this tab (the
//    claim page or the sign-in screen marks it: armPendingClaim), or the
//    account was made within a day after it was saved (a new sign-up from
//    that claim; confirming the email in a new tab isn't "this tab").
//    Anyone else who signs in on this browser later (a shared computer)
//    never gets it, and nor does an account made there days later.
//
// localStorage and sessionStorage can be missing or throw (private
// browsing, storage turned off), so every access is wrapped in try/catch and
// a failure just means "nothing saved". Same pattern as utils/invite.js.

import { cleanClaimToken } from './claimToken'
import { isValidInviteUsername, CLOCK_GRACE_MS } from './invite'

export const PENDING_CLAIM_KEY = 'dogleg_pending_claim'

const DAY_MS = 24 * 60 * 60 * 1000

// A claim that hasn't been used within 30 days is forgotten (the link
// stops working 30 days after the round anyway)
export const PENDING_CLAIM_MAX_AGE_MS = 30 * DAY_MS

// A saved time this far in the future (a phone clock that was wrong) still
// counts; anything later is junk
const MAX_CLOCK_SKEW_MS = DAY_MS

// The app shell fires this on window when it has dealt with a claim, so a
// claim page open on that link can stop saying "Saving your round…".
// detail: { token, status }
export const PENDING_CLAIM_DONE_EVENT = 'dogleg:pending-claim-done'

const ROW_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const cleanToken = (token) => (typeof token === 'string' ? cleanClaimToken(token) : null)
const isRowId = (id) => typeof id === 'string' && ROW_ID_PATTERN.test(id)
// A score is a whole number from 1 to 200 (the database's own limits)
export const isClaimScore = (score) => Number.isInteger(score) && score >= 1 && score <= 200

// Forget the saved claim
export function clearPendingClaim() {
  try {
    localStorage.removeItem(PENDING_CLAIM_KEY)
  } catch {
    // storage unavailable: nothing was saved anyway
  }
}

// Remember a claim. Replaces any earlier one. Returns true if it was saved.
export function storePendingClaim({ token, rowId, score, poster = null } = {}, now = Date.now()) {
  const clean = cleanToken(token)
  if (!clean || !isRowId(rowId) || !isClaimScore(score)) return false
  try {
    localStorage.setItem(PENDING_CLAIM_KEY, JSON.stringify({
      token: clean,
      rowId,
      score,
      poster: isValidInviteUsername(poster) ? poster : null,
      savedAt: now,
    }))
    return true
  } catch {
    return false
  }
}

// The saved claim ({ token, rowId, score, poster, savedAt }), or null when
// there is none, it is older than 30 days, or what is saved isn't one.
// Expired and junk entries are deleted on the way.
export function readPendingClaim(now = Date.now()) {
  let raw
  try {
    raw = localStorage.getItem(PENDING_CLAIM_KEY)
  } catch {
    return null
  }
  if (!raw) return null

  let saved = null
  try {
    saved = JSON.parse(raw)
  } catch {
    // not JSON: treated as junk below
  }

  const savedAt = saved && typeof saved === 'object' ? saved.savedAt : undefined
  const isValid = saved
    && typeof saved === 'object'
    && !Array.isArray(saved)
    && cleanToken(saved.token) === saved.token
    && isRowId(saved.rowId)
    && isClaimScore(saved.score)
    && (saved.poster === null || saved.poster === undefined || isValidInviteUsername(saved.poster))
    && typeof savedAt === 'number'
    && Number.isFinite(savedAt)
    && now - savedAt <= PENDING_CLAIM_MAX_AGE_MS
    && savedAt - now <= MAX_CLOCK_SKEW_MS

  if (!isValid) {
    clearPendingClaim()
    return null
  }
  return { token: saved.token, rowId: saved.rowId, score: saved.score, poster: saved.poster ?? null, savedAt }
}

// ---- "This sign-in started from that claim" ----
// Set just before signing in from the claim page or the sign-in screen it
// opened; read by the app shell. sessionStorage belongs to this tab and
// survives the Google sign-in round trip, but not a new tab or another
// person's later visit.
export const PENDING_CLAIM_ARMED_KEY = 'dogleg_pending_claim_armed'

export function armPendingClaim(claim) {
  if (!claim || typeof claim.savedAt !== 'number') return
  try {
    sessionStorage.setItem(PENDING_CLAIM_ARMED_KEY, String(claim.savedAt))
  } catch {
    // storage unavailable: a new account still gets it (see the top)
  }
}

export function disarmPendingClaim() {
  try {
    sessionStorage.removeItem(PENDING_CLAIM_ARMED_KEY)
  } catch {
    // nothing to forget
  }
}

function readArmed() {
  let saved = null
  try {
    saved = sessionStorage.getItem(PENDING_CLAIM_ARMED_KEY)
  } catch {
    return null
  }
  const savedAt = Number(saved)
  return saved && Number.isFinite(savedAt) ? savedAt : null
}

// The savedAt of the claim this tab's sign-in was for (or null), without
// forgetting it
export function peekPendingClaimArmed() {
  return readArmed()
}

// The same, forgotten on the way: it only counts for one sign-in
export function takePendingClaimArmed() {
  const savedAt = readArmed()
  disarmPendingClaim()
  return savedAt
}

// How long after a claim is saved a brand-new account still counts as made
// from it. A sign-up from the claim takes minutes (the account exists from
// the moment the form is sent, before the email is confirmed). Someone else
// making an account on the same browser days later doesn't get it.
export const PENDING_CLAIM_NEW_ACCOUNT_MS = DAY_MS

// Was this account made just after the claim was saved in this browser (a
// sign-up from that claim)? false when either time is unknown.
export function accountMadeAfter(createdAt, savedAt) {
  const created = new Date(createdAt || NaN).getTime()
  return Number.isFinite(created)
    && typeof savedAt === 'number'
    && created >= savedAt - CLOCK_GRACE_MS
    && created <= savedAt + PENDING_CLAIM_NEW_ACCOUNT_MS
}

// ---- The copy in the sign-up details ----

// What goes into an email sign-up's details (AuthContext.signUp, through
// signupTrackingMetadata): { token, row_id, score }, or null. Only a claim
// saved in the last day: the claim page saves it moments before its
// sign-up, while an older one was someone else's (a shared computer) or a
// claim given up on. Same day as accountMadeAfter, so the sign-up details
// never carry a claim this browser wouldn't apply itself.
export function pendingClaimForSignup(now = Date.now()) {
  const claim = readPendingClaim(now)
  if (!claim || now - claim.savedAt > PENDING_CLAIM_NEW_ACCOUNT_MS) return null
  return { token: claim.token, row_id: claim.rowId, score: claim.score }
}

// The claim in the signed-in user's sign-up details (user_metadata), which
// the golfer can edit: checked again, or null. { token, row_id, score }
// (score null when it isn't a whole number from 1 to 200).
export function readSignupClaim(userMetadata) {
  const raw = userMetadata && typeof userMetadata === 'object' ? userMetadata.pending_claim : null
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const token = cleanToken(raw.token)
  if (!token || !isRowId(raw.row_id)) return null
  return { token, row_id: raw.row_id, score: isClaimScore(raw.score) ? raw.score : null }
}

// "This account's sign-up claim has been dealt with" (in this browser), so
// it isn't asked again on every visit
export const signupClaimDoneKey = (userId) => `dogleg_signup_claim_done:${userId}`

export function isSignupClaimDone(userId) {
  if (!userId) return false
  try {
    return localStorage.getItem(signupClaimDoneKey(userId)) === '1'
  } catch {
    return false
  }
}

export function markSignupClaimDone(userId) {
  if (!userId) return
  try {
    localStorage.setItem(signupClaimDoneKey(userId), '1')
  } catch {
    // storage blocked: the database still acts only once
  }
}

// Golfers whose claims the app shell has already dealt with in this page
// load (whatever the outcome), so nothing waits for them any more
const settledFor = new Set()

export function markPendingClaimSettled(userId) {
  if (userId) settledFor.add(userId)
}

// For the tests
export function resetPendingClaimSettled() {
  settledFor.clear()
}

// Would the app shell apply a claim for this signed-in user now? (Used to
// keep the welcome screen back while it does: components/ProtectedRoute.js.)
export function pendingClaimWaiting(user, now = Date.now()) {
  if (!user?.id || settledFor.has(user.id)) return false
  const claim = readPendingClaim(now)
  if (claim && (peekPendingClaimArmed() === claim.savedAt || accountMadeAfter(user.created_at, claim.savedAt))) {
    return true
  }
  return !!readSignupClaim(user.user_metadata) && !isSignupClaimDone(user.id)
}
