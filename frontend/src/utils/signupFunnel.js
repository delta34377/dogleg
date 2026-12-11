import { matchPath } from 'react-router-dom'
import { trackEvent } from './track'
import { NEW_ACCOUNT_WINDOW_MS } from './adsConversion'

// The sign-up funnel in Google Analytics: one event for each step a visitor
// takes on the way to an account, so the reports show where they stop
// (docs/google_ads.md, Tracking). Observe only: nothing a visitor sees
// changes, and no address, gclid, the gtag tag or the Sign-up and First
// round conversions (utils/adsConversion.js) are touched.
//  1. landing_cta { page, cta }: a signed-out visitor taps a button on a
//     public page that opens sign-up or sign-in (the home page, the public
//     frame's header, an invite, a shared round, the handicap calculator's
//     "coming soon" box). Buttons that already send their own start event
//     keep it instead: the calculator's Save (handicap_save_click), the
//     film landing's Make my film and the public header's "Sign up free"
//     on that landing, which goes the same way (both recap_landing_start),
//     and the claim page's buttons (claim_signup_start). So each tap sends
//     one start event, never two.
//  2. auth_view { form, from }: the sign-in screen (/login) shows a form,
//     once when it opens and again each time the visitor switches form.
//  3. signup_submit { method, from }: an email sign-up that passed the
//     form's own checks is sent, or "Continue with Google" is tapped on the
//     sign-up form. The claim page's sign-up sheet (ClaimPage.js) is a
//     sign-up form too: its own "Continue with Google" goes straight to
//     Google without opening /login, so it sends signup_submit (from
//     'claim') itself, with no auth_view before it.
//  4. email_confirmed { method }: an email sign-up's address is confirmed,
//     by the code typed on the check-your-email panel ('code') or by the
//     link in the email ('link'). Google accounts never send it.
//  5. username_set { method }: a new Google account picks its username
//     (UsernameSetup.js). Email sign-ups type theirs in the sign-up form,
//     so they never send it.
// These five and sign_up are not one chain in that order. Google
// Analytics' own sign_up (trackSignUpIfNew in utils/adsConversion.js,
// untouched) is sent when the new account first signs in: after
// signup_submit, at about the same moment as email_confirmed for an email
// sign-up (just before it, or just after it), and before username_set for
// a Google one (the "choose a username" step only shows to an account that
// is signed in). So read the funnel as landing_cta, auth_view,
// signup_submit, sign_up, with email_confirmed and username_set as
// separate checks on the email path and the Google path.
// Never a name, email, username or id. The account's id is only used as
// part of a key in this browser's own storage, so a step is sent once.

// Which public page a sign-up or sign-in button was tapped on: a short
// word, never the address (which can hold a username or a claim token).
// filmLanding: the year film's landing (/j/<username>/r in the recap
// season, InvitePage.js), which counts as 'recap'.
export function publicPageKey(pathname, filmLanding = false) {
  const path = String(pathname || '')
  if (filmLanding) return 'recap'
  if (path === '/') return 'home'
  if (matchPath('/handicap', path)) return 'handicap'
  if (matchPath('/rounds/:roundId', path)) return 'round'
  if (matchPath('/c/:token', path)) return 'claim'
  if (matchPath('/join/:username', path) || matchPath('/j/:username/:code', path)) return 'invite'
  return 'other'
}

// Where a visitor on the sign-in screen came from, for auth_view and
// signup_submit. The page they were heading for comes first (a claim
// link, a friend's year film, a shared round, an invite link, the handicap
// calculator), then an invite this browser remembered from an earlier
// visit. Anything else (the home page, a bookmark) is 'direct'.
export function signupFromKey({ claim, film, round, invite, handicap, rememberedInvite } = {}) {
  if (claim) return 'claim'
  if (film) return 'recap'
  if (round) return 'round'
  if (invite) return 'invite'
  if (handicap) return 'handicap'
  if (rememberedInvite) return 'invite'
  return 'direct'
}

const emailConfirmedKey = (userId) => `dogleg_email_confirmed_sent:${userId}`
const usernameSetKey = (userId) => `dogleg_username_set_sent:${userId}`

// Keys already sent on this page load, for browsers whose storage is
// blocked (some private-browsing modes): once per page load there
const sentThisLoad = new Set()

// True the first time a step is asked for with this key in this browser,
// and it is marked as sent
function firstTime(key) {
  if (sentThisLoad.has(key)) return false
  sentThisLoad.add(key)
  try {
    if (window.localStorage.getItem(key)) return false
    window.localStorage.setItem(key, '1')
  } catch {
    // Storage blocked: once per page load instead
  }
  return true
}

// While the check-your-email panel's code is being checked. Supabase signs
// the account in before it answers, so the app hears about the sign-in
// (AuthContext.js) while the panel is still waiting. That sign-in is the
// code's, not a tap on the email's link: the panel sends email_confirmed
// with method 'code' itself, once it has the answer.
let codeChecks = 0
export function startSignupCodeCheck() {
  codeChecks += 1
}
export function endSignupCodeCheck() {
  codeChecks = Math.max(0, codeChecks - 1)
}

// email_confirmed, at most once per account in this browser. With no id
// (not expected) it is sent, as there is nothing to check against.
// Returns true when it was sent.
export function trackEmailConfirmed(userId, method) {
  try {
    if (userId && !firstTime(emailConfirmedKey(userId))) return false
    trackEvent('email_confirmed', { method })
    return true
  } catch {
    // Measurement must never break signing in
    return false
  }
}

// The link in the "Confirm signup" email: it confirms the address and signs
// the account in, often in another tab or browser. So the app counts it
// when an email account signs in with its address confirmed, within a day
// of being created: the same "new account" test as the Sign-up conversion
// (trackSignUpIfNew in utils/adsConversion.js), and once per account per
// browser like it. Google and phone accounts never send it, and neither
// does the sign-in a code on the panel causes (that one is 'code', above).
export function trackEmailConfirmedIfNew(user, now = Date.now()) {
  try {
    if (!user?.id || user.app_metadata?.provider !== 'email') return false
    if (!user.email_confirmed_at && !user.confirmed_at) return false
    const createdAt = new Date(user.created_at).getTime()
    if (!Number.isFinite(createdAt) || now - createdAt > NEW_ACCOUNT_WINDOW_MS) return false
    if (codeChecks > 0) return false
    return trackEmailConfirmed(user.id, 'link')
  } catch {
    return false
  }
}

// username_set, once per account in this browser, when the "choose a
// username" step (UsernameSetup.js) saves one. That step is for accounts
// without a username: in practice new Google accounts ('google'). An email
// sign-up types its username in the sign-up form, so an email account
// never sends it, even if it lands on that step (say its name was taken).
// Returns true when it was sent.
export function trackUsernameSet(user) {
  try {
    const method = user?.app_metadata?.provider
    if (!user?.id || typeof method !== 'string' || !method || method === 'email') return false
    if (!firstTime(usernameSetKey(user.id))) return false
    trackEvent('username_set', { method })
    return true
  } catch {
    return false
  }
}

// Tests start each case afresh
export function resetSignupFunnelForTests() {
  sentThisLoad.clear()
  codeChecks = 0
}
