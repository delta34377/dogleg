import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { followService, announceFollowChange } from '../services/followService'
import { growthService } from '../services/growthService'
import { isRecapSeason, newYorkDay, recapYearFor } from '../services/recapService'
import { getInitials } from '../utils/avatarUtils'
import { trackEvent } from '../utils/track'
import {
  isValidInviteUsername,
  cleanInviteChannel,
  channelFromShortCode,
  storePendingInvite,
  readPendingInvite,
  clearPendingInvite,
  CLOCK_GRACE_MS,
} from '../utils/invite'

// /join/:username?ch=<channel> — the page a shared invite link opens (see
// utils/invite.js). /j/:username/:code is the same page: the short link
// printed in share images, where the code stands for the channel.
//
//  - Signed out: "<name> invited you to Dogleg" with Join free / Log in. The
//    invite (and its channel, when it is an allowed one) is remembered in
//    this browser, and once the visitor has an account and a username the
//    app shell follows the inviter for them (usePendingInviteFollow below).
//  - Signed out on the year film's link (/j/<username>/r, the link a golfer
//    shares with their film) in the recap season, 1 December to 15 January
//    in New York (the preview's calendar):
//    "@alex_fairway's 2026 in golf" and "Make yours", in the film's colours.
//    Make my film opens sign-up, then "Add rounds you played in 2026"
//    (/recent-rounds?from=recap), whose done screen opens their own film;
//    the public frame's "Sign up free" (PublicShell.js) goes the same way
//    here. The invite is remembered the same way. No film data is shown: only the
//    inviter's name and photo, as on any invite. (The link preview says the
//    same: api/_lib/invitePreview.js.)
//  - Signed in: straight to the inviter's profile, where a friend who is
//    already on Dogleg can follow them. Any remembered invite is forgotten.
//  - A username the app would never have: the home page.

// The year film's short code (SHORT_CHANNEL_CODES in utils/invite.js)
const RECAP_CODE = 'r'
// Where Make my film goes after sign-up (ProtectedRoute keeps the welcome
// screen for later while they are there and through the film it opens)
export const RECAP_SIGNUP_FROM = '/recent-rounds?from=recap'

// The film landing's year for an invite link, or null when the link opens
// any other invite page: code r (any case), a username the app could have,
// signed out, and `day` (newYorkDay) in the recap season. The landing below
// and the public frame's "Sign up free" (PublicShell.js) both go by this
// rule.
export function filmLandingYear({ username, code, signedIn, day }) {
  if (signedIn || !isValidInviteUsername(username)) return null
  if (String(code).toLowerCase() !== RECAP_CODE || !isRecapSeason(day)) return null
  return recapYearFor(day)
}

// Make my film, and the public frame's "Sign up free" on the film landing:
// sign-up, then "Add rounds you played in {year}", then their own film.
// The invite (channel recap) is already remembered by the landing.
export function startFilmSignUp(navigate, year) {
  trackEvent('recap_landing_start', { year })
  navigate('/login', { state: { mode: 'signup', from: RECAP_SIGNUP_FROM } })
}

// Same line as the link preview's (api/_lib/invitePreview.js); keep the two
// in step
export const RECAP_LANDING_LINE = 'Make yours: add a few rounds you remember and get your own film and a handicap estimate.'

// The inviter's public profile: { data, error }. data is null when no
// golfer has that username.
export async function fetchInviterProfile(username) {
  if (!isValidInviteUsername(username)) return { data: null, error: null }
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .eq('username', username)
      .maybeSingle()
    if (error) return { data: null, error }
    return { data: data && typeof data === 'object' ? data : null, error: null }
  } catch (error) {
    return { data: null, error }
  }
}

// "This account's sign-up details invite has been dealt with" (in this
// browser), so the claim isn't asked again on every visit
export const signupInviteClaimedKey = (userId) => `dogleg_signup_invite_claimed:${userId}`

function signupInviteClaimed(userId) {
  try {
    return localStorage.getItem(signupInviteClaimedKey(userId)) === '1'
  } catch {
    return false
  }
}

function markSignupInviteClaimed(userId) {
  try {
    localStorage.setItem(signupInviteClaimedKey(userId), '1')
  } catch {
    // storage blocked: the database still acts only once
  }
}

// One claim at a time per golfer (the app shell and the welcome screen can
// both ask at once)
const claimsInFlight = new Map()

// No invite saved in this browser, but the account's sign-up details carry
// one (an email sign-up confirmed in another browser, e.g. the Gmail app):
// the database applies it with accept_invite's rules, at most once
// (claim_signup_invite in database/growth_tracking.sql). Until that file is
// in, nothing happens, exactly as before. signupDetails is the signed-in
// user's user_metadata, which the golfer can edit: only a real username's
// shape is sent anywhere, and the database checks it again.
async function claimSignupDetailsInvite({ userId, username, signupDetails }) {
  const invitedBy = signupDetails && typeof signupDetails === 'object' ? signupDetails.invited_by : null
  if (!isValidInviteUsername(invitedBy)) return { status: 'none' }
  if (invitedBy.toLowerCase() === String(username).toLowerCase()) return { status: 'self', username: invitedBy }
  if (signupInviteClaimed(userId)) return { status: 'none' }
  if (claimsInFlight.has(userId)) return claimsInFlight.get(userId)

  const run = (async () => {
    try {
      const { data, error } = await growthService.claimSignupInvite()
      if (error) {
        // Not installed yet, or the request failed: ask again next time.
        // A refusal from the database itself (a code like 42501) is final.
        if (!error.missing && /^[0-9A-Z]{5}$/.test(String(error.code || ''))) markSignupInviteClaimed(userId)
        return error.missing ? { status: 'none' } : { status: 'error', username: invitedBy }
      }
      markSignupInviteClaimed(userId)
      const status = data?.status
      const shownName = isValidInviteUsername(data?.inviter?.username) ? data.inviter.username : invitedBy
      if (status === 'followed' || status === 'too_old') {
        if (data?.inviter?.id) announceFollowChange(data.inviter.id, true)
        return { status: 'followed', username: shownName }
      }
      if (status === 'already_recorded') return { status: 'already_following', username: shownName }
      if (status === 'self') return { status: 'self', username: invitedBy }
      if (status === 'not_found') return { status: 'not_found', username: invitedBy }
      return { status: 'none' }
    } catch (error) {
      console.error('Could not claim the sign-up invite:', error)
      return { status: 'error', username: invitedBy }
    }
  })()
  claimsInFlight.set(userId, run)
  run.finally(() => claimsInFlight.delete(userId))
  return run
}

// Was this account made before the invite was saved in this browser? (Then
// it isn't a sign-up from that invite.) false when either time is unknown.
function accountPredates(createdAt, savedAt) {
  const created = new Date(createdAt || NaN).getTime()
  return Number.isFinite(created) && typeof savedAt === 'number' && created < savedAt - CLOCK_GRACE_MS
}

// Follows the golfer whose invite link this browser opened, once the
// signed-in user has a username. The invite is forgotten as soon as it is
// picked up, whatever happens next (inviter not found, already followed, a
// database error), so it is never tried twice. With no invite in this
// browser, the one saved in the account's sign-up details is claimed
// instead (signupDetails: the user's user_metadata). An invite from a
// round a friend shared (?via=, SingleRound.js) only counts for an account
// made after it was saved (createdAt: the user's created_at): an existing
// golfer who just logged in there doesn't follow the sharer. Resolves to {
// status, username }; status is 'followed' only when a new follow was made.
export async function applyPendingInvite({ userId, username, signupDetails = null, createdAt = null }) {
  // Not ready yet (no username until UsernameSetup is done): keep the invite
  if (!userId || !username) return { status: 'waiting' }

  const invite = readPendingInvite()
  if (!invite) return claimSignupDetailsInvite({ userId, username, signupDetails })
  clearPendingInvite()
  if (invite.fromRound && accountPredates(createdAt, invite.savedAt)) return { status: 'none' }

  const inviterUsername = invite.username
  if (inviterUsername.toLowerCase() === String(username).toLowerCase()) {
    return { status: 'self', username: inviterUsername }
  }

  // The database records the invite and makes the two of you follow each
  // other (database/social_growth.sql). If it can't (that SQL not run yet,
  // or the call failed), follow the inviter the old way below.
  try {
    const { data: accepted, error: acceptError } = await growthService.acceptInvite(inviterUsername, invite.channel)
    const status = !acceptError && accepted ? accepted.status : null
    const shownName = isValidInviteUsername(accepted?.inviter?.username) ? accepted.inviter.username : inviterUsername
    if (status === 'followed' || status === 'too_old') {
      if (accepted?.inviter?.id) announceFollowChange(accepted.inviter.id, true)
      return { status: 'followed', username: shownName }
    }
    if (status === 'already_recorded') return { status: 'already_following', username: shownName }
    if (status === 'self') return { status: 'self', username: inviterUsername }
    if (status === 'not_found') return { status: 'not_found', username: inviterUsername }
  } catch (error) {
    console.error('Could not record the invite:', error)
  }

  try {
    const { data: inviter, error } = await fetchInviterProfile(inviterUsername)
    if (error) {
      console.error('Could not look up the inviter:', error)
      return { status: 'error', username: inviterUsername }
    }
    if (!inviter?.id) return { status: 'not_found', username: inviterUsername }
    if (inviter.id === userId) return { status: 'self', username: inviterUsername }

    const shownUsername = isValidInviteUsername(inviter.username) ? inviter.username : inviterUsername
    if (await followService.isFollowing(inviter.id)) {
      return { status: 'already_following', username: shownUsername }
    }

    // Also tells the Feed to refresh; the inviter's "started following you"
    // notification comes from the database
    const { error: followError } = await followService.followUser(inviter.id)
    if (followError) {
      console.error('Could not follow the inviter:', followError)
      return { status: 'error', username: inviterUsername }
    }
    return { status: 'followed', username: shownUsername }
  } catch (error) {
    console.error('Could not apply the invite:', error)
    return { status: 'error', username: inviterUsername }
  }
}

// For the app shell: applies a remembered invite once per signed-in user,
// in the background. signupDetails: the user's user_metadata (for an invite
// saved at sign-up); createdAt: the user's created_at. Returns [username
// just followed or null, dismiss] (dismiss keeps the same identity across
// renders).
// Safe under StrictMode's doubled effects: the ref keeps the second run from
// starting again, and the result is kept as long as the shell is mounted.
export function usePendingInviteFollow(userId, username, signupDetails = null, createdAt = null) {
  const [followed, setFollowed] = useState(null)
  const startedForRef = useRef(null)
  const mountedRef = useRef(false)
  // Read when the invite is applied, not a reason to apply it again
  const signupDetailsRef = useRef(signupDetails)
  signupDetailsRef.current = signupDetails
  const createdAtRef = useRef(createdAt)
  createdAtRef.current = createdAt

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!userId || !username) return
    if (startedForRef.current === userId) return
    startedForRef.current = userId

    applyPendingInvite({ userId, username, signupDetails: signupDetailsRef.current, createdAt: createdAtRef.current }).then(
      (result) => {
        if (mountedRef.current && result.status === 'followed') setFollowed(result.username)
      },
      (error) => console.error('Could not apply the invite:', error)
    )
  }, [userId, username])

  const dismiss = useCallback(() => setFollowed(null), [])
  return [followed, dismiss]
}

function InvitePage() {
  const { username: rawUsername, code } = useParams()
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const username = isValidInviteUsername(rawUsername) ? rawUsername : null
  // /j/<username>/<code>: the code is the channel. /join/<username>?ch=...
  // otherwise. Anything not on the list is dropped.
  const channel = code !== undefined
    ? channelFromShortCode(String(code).toLowerCase())
    : cleanInviteChannel(searchParams.get('ch'))
  const [inviter, setInviter] = useState(null)
  // The year film's link in the recap season, signed out: the film landing
  // (see the top). The season on New York's calendar, as the link's preview
  // judges it, so the page always matches the preview the friend just saw.
  const [now] = useState(() => newYorkDay(new Date()))
  const recapYear = filmLandingYear({ username, code, signedIn: !!user, day: now })
  const landingViewSentRef = useRef(false)

  // Signed out: remember the invite for after sign-up. Signed in: this user
  // is already on Dogleg, so no invite is applied for them.
  useEffect(() => {
    if (!username) return
    if (user) {
      clearPendingInvite()
    } else {
      storePendingInvite(username, { channel })
    }
  }, [user, username, channel])

  // Their name and photo if we can get them; "@username" otherwise
  useEffect(() => {
    if (!username || user) return
    let cancelled = false
    fetchInviterProfile(username).then(({ data }) => {
      if (!cancelled && data) setInviter(data)
    })
    return () => { cancelled = true }
  }, [user, username])

  // Once per visit to the film landing (the year only: no names or ids)
  useEffect(() => {
    if (recapYear === null || landingViewSentRef.current) return
    landingViewSentRef.current = true
    trackEvent('recap_landing_view', { year: recapYear })
  }, [recapYear])

  if (!username) return <Navigate to="/" replace />
  if (user) return <Navigate to={`/profile/${username}`} replace />

  // AuthScreen opens on the right form and, for a /join page, continues to
  // the Feed after sign-in, where the invite is applied. The short /j/...
  // path goes as /join/<username> too, the one invite path it knows.
  // `page` and `cta` say which button it was, for the sign-up funnel's
  // landing_cta (utils/signupFunnel.js): never the inviter's name.
  // (Make my film keeps its own recap_landing_start instead.)
  const goToLogin = (mode, page, cta) => {
    trackEvent('landing_cta', { page, cta })
    navigate('/login', { state: { mode, from: `/join/${username}` } })
  }

  const fullName = typeof inviter?.full_name === 'string' ? inviter.full_name.trim() : ''
  const displayName = fullName || `@${username}`
  const avatarUrl = typeof inviter?.avatar_url === 'string' && inviter.avatar_url ? inviter.avatar_url : null

  const avatar = (
    <div className="flex justify-center mb-4">
      {avatarUrl ? (
        <img src={avatarUrl} alt="" className="w-20 h-20 rounded-full object-cover" />
      ) : (
        <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center" aria-hidden="true">
          <span className="text-green-700 font-semibold text-2xl">
            {getInitials(inviter || { username })}
          </span>
        </div>
      )}
    </div>
  )

  if (recapYear !== null) {
    // Straight to sign-up, then "Add rounds you played in {year}", then
    // their own film
    const makeMyFilm = () => startFilmSignUp(navigate, recapYear)
    return (
      <div className="max-w-md mx-auto p-2 sm:p-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 sm:p-8 text-center">
          {/* The film's look (the link preview's picture, RECAP_IMAGE in
              api/_lib/invitePreview.js), so the page a friend opens matches
              what was shared; its box is held before it loads. Only on
              screens at least 640 px tall: on shorter ones (375x553) it
              would push Make my film below the fold. Lazy, so a short
              screen, where it is display: none, never downloads its 42 KB */}
          <img
            src="/og-recap-v2.png"
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            width={1200}
            height={630}
            className="hidden [@media(min-height:640px)]:block w-full h-auto max-h-36 object-cover rounded-lg mb-4 ring-1 ring-gray-200"
            data-testid="recap-landing-art"
          />
          {avatar}
          <h1 className="text-2xl font-bold text-gray-900 break-words text-balance">{`@${username}'s ${recapYear} in golf`}</h1>
          {fullName && <p className="mt-1 text-gray-600 break-words">{fullName}</p>}
          <p className="mt-3 text-gray-600">{RECAP_LANDING_LINE}</p>
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={makeMyFilm}
              className="w-full py-3 bg-green-700 text-white rounded-lg font-semibold hover:bg-green-800"
            >
              Make my film
            </button>
            <button
              type="button"
              onClick={() => goToLogin('signin', 'recap', 'film_signin')}
              className="w-full py-3 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
            >
              Log in
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-md mx-auto p-2 sm:p-4">
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 sm:p-8 text-center">
        {avatar}

        <h1 className="text-2xl font-bold text-gray-900 break-words">
          {displayName} invited you to Dogleg
        </h1>
        {fullName && <p className="text-gray-600 mt-1 break-words">@{username}</p>}

        <p className="mt-3 text-gray-600">
          Strava for golf. Track every round. Watch your handicap drop.
        </p>

        <div className="mt-4 flex flex-col gap-1 text-sm text-gray-600">
          <p>📈 A real handicap, automatically</p>
          <p>🐶 A Dogleg Score for every round</p>
          <p>👥 See {fullName || `@${username}`}'s rounds in your feed</p>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => goToLogin('signup', 'invite', 'invite_signup')}
            className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700"
          >
            Join free
          </button>
          <button
            type="button"
            onClick={() => goToLogin('signin', 'invite', 'invite_signin')}
            className="w-full py-3 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50"
          >
            Log in
          </button>
        </div>
      </div>
    </div>
  )
}

export default InvitePage
