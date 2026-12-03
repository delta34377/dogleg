// Invite links: https://www.dogleg.io/join/<username>?ch=<channel>
//
// A golfer shares their link with the "Invite friends" button
// (components/InviteButton.js) and a few other share buttons. The ?ch= part
// (the channel) says where in the app it was shared from, so we can see
// which places bring golfers in; it is one of INVITE_CHANNELS or left out.
// A link printed inside a share IMAGE is typed by hand, which loses
// anything after "?", so images print a short path instead:
// www.dogleg.io/j/<username>/r (r = recap, c = card; SHORT_CHANNEL_CODES).
//
// A friend who opens either link signed out sees components/InvitePage.js,
// which remembers the invite (and its channel) in this browser. Once the
// friend has an account and a username, the app shell follows the inviter
// for them (applyPendingInvite in InvitePage.js) and forgets the invite.
//
// The invite lives in localStorage, which can be missing or throw (private
// browsing, storage turned off), so every access is wrapped in try/catch and
// a failure just means "no invite".

import { PRINTED_SITE, shareOrigin } from './siteUrl'

export const PENDING_INVITE_KEY = 'dogleg_pending_invite'

// An invite that hasn't been used within 30 days is forgotten
export const PENDING_INVITE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

// A saved time this far in the future (a phone clock that was wrong) still
// counts; anything later is junk
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000

// Times saved in the browser come from the phone's clock and an account's
// created_at from the server's. When the two are compared, something saved
// up to this long "after" the account was made still counts as before it.
export const CLOCK_GRACE_MS = 60 * 60 * 1000

// Usernames are 3-20 letters, numbers and underscores (UsernameSetup.js and
// the sign-up form). The app stores them in lower case; upper case letters
// are accepted here too, like the sign-up form's own check, and the name is
// then looked up exactly as written (as /profile/:username does).
// api/_lib/invitePreview.js has a copy of this rule for link previews.
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/

export function isValidInviteUsername(username) {
  return typeof username === 'string' && USERNAME_PATTERN.test(username)
}

// Where in the app an invite link was shared from. The database keeps the
// same list (database/growth_tracking.sql, dogleg_invite_channel and the
// CHECKs on referrals and signup_attribution): change them together.
//   welcome    the welcome screen for new golfers
//   profile    your own profile
//   search     Find golfers
//   feed       the Feed (its empty state and the Getting started card)
//   card       the Weekly Card (its "Bring a Friend" hole and the Monday reveal share)
//   recap      the year in review
//   partner    "Who'd you play with?" (friends who aren't on Dogleg)
//   share      the round share screen
//   postround  the screen after posting a round
//   crew       reserved for later
//   newsletter links in the newsletter
// Not a link channel: "claim". The database records it itself, only when a
// friend joins by claiming their name on a round (database/claim_links.sql),
// so it always means a real claim. A link can never set it (the claim
// page's "See the round" link uses "partner").
export const INVITE_CHANNELS = Object.freeze([
  'welcome', 'profile', 'search', 'feed', 'card', 'recap',
  'partner', 'share', 'postround', 'crew', 'newsletter',
])

// The channel if it is one of INVITE_CHANNELS, else null (anything else in
// a link is dropped, never stored)
export function cleanInviteChannel(channel) {
  return typeof channel === 'string' && INVITE_CHANNELS.includes(channel) ? channel : null
}

// The short path's one-letter codes: /j/<username>/<code>
export const SHORT_CHANNEL_CODES = Object.freeze({ r: 'recap', c: 'card' })

export function channelFromShortCode(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(SHORT_CHANNEL_CODES, code)
    ? SHORT_CHANNEL_CODES[code]
    : null
}

// The link a golfer shares, e.g.
// https://www.dogleg.io/join/alex_fairway?ch=profile. Without a channel
// (or with one that isn't allowed) there is no ?ch= part. null for a
// username the app would never have.
export function buildInviteUrl(username, channel = null) {
  if (!isValidInviteUsername(username)) return null
  const ch = cleanInviteChannel(channel)
  return `${shareOrigin()}/join/${encodeURIComponent(username)}${ch ? `?ch=${ch}` : ''}`
}

// The invite link a share IMAGE prints, e.g. "www.dogleg.io/j/alex/r":
// short enough to type, and the channel survives because it is part of the
// path. Always the real site (it's read off a picture). Channels without a
// short code print the plain "www.dogleg.io/join/alex". null for a bad
// username.
export function printedInviteLink(username, channel = null) {
  if (!isValidInviteUsername(username)) return null
  const code = Object.keys(SHORT_CHANNEL_CODES).find((key) => SHORT_CHANNEL_CODES[key] === channel)
  return code
    ? `${PRINTED_SITE}/j/${username}/${code}`
    : `${PRINTED_SITE}/join/${username}`
}

// The short invite link as a real link to share, e.g.
// https://www.dogleg.io/j/alex_fairway/r: the same path the image prints,
// on this site (shareOrigin()). The year film's share text is this link and
// nothing else. null for a bad username, or for a channel without a short
// code (SHORT_CHANNEL_CODES).
export function buildShortInviteUrl(username, channel) {
  if (!isValidInviteUsername(username)) return null
  const code = Object.keys(SHORT_CHANNEL_CODES).find((key) => SHORT_CHANNEL_CODES[key] === channel)
  return code ? `${shareOrigin()}/j/${username}/${code}` : null
}

// Round codes in links: short codes ("UM6QVL") or round ids
const ROUND_CODE_PATTERN = /^[A-Za-z0-9-]{1,64}$/

// A shared round's link, e.g.
// https://www.dogleg.io/rounds/UM6QVL?via=mike&ch=share. via is the golfer
// sharing it (whoever taps Share, not always the round's owner): a friend
// who signs up from that page follows them, like an invite link
// (SingleRound.js), and the sign-up counts as theirs. No via (signed out,
// or no username yet): the plain round link.
export function buildRoundShareUrl(round, { via = null, channel = null } = {}) {
  const code = round?.short_code || round?.id
  if (!code || !ROUND_CODE_PATTERN.test(String(code))) return null
  const base = `${shareOrigin()}/rounds/${encodeURIComponent(code)}`
  if (!isValidInviteUsername(via)) return base
  const ch = cleanInviteChannel(channel)
  return `${base}?via=${encodeURIComponent(via)}${ch ? `&ch=${ch}` : ''}`
}

// What a round's share IMAGE prints: its own short link, e.g.
// "www.dogleg.io/rounds/UM6QVL" (typed by hand, so no ?via). Just
// "www.dogleg.io" for a round without a short code (a round id is too long
// to type).
export function printedRoundLink(round) {
  const code = round?.short_code
  return typeof code === 'string' && /^[A-Za-z0-9]{1,12}$/.test(code)
    ? `${PRINTED_SITE}/rounds/${code}`
    : PRINTED_SITE
}

// Forget the saved invite
export function clearPendingInvite() {
  try {
    localStorage.removeItem(PENDING_INVITE_KEY)
  } catch {
    // storage unavailable: nothing was saved anyway
  }
}

// Remember who invited this visitor, and where the link was shared from
// (channel: one of INVITE_CHANNELS; anything else is saved as null).
// options: { channel, now, fromRound }; a number is read as now. fromRound:
// it came from a round a friend shared (?via=, SingleRound.js) rather than
// an invite link, so it only counts for a new account (applyPendingInvite).
// Returns true if it was saved.
export function storePendingInvite(username, options = {}) {
  if (!isValidInviteUsername(username)) return false
  const { channel = null, now = Date.now(), fromRound = false } = typeof options === 'number' ? { now: options } : (options || {})
  try {
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({
      username,
      channel: cleanInviteChannel(channel),
      savedAt: now,
      ...(fromRound ? { from: 'round' } : {}),
    }))
    return true
  } catch {
    return false
  }
}

// The saved invite ({ username, channel, savedAt }, plus fromRound: true
// when it came from a shared round), or null when there is none, it is
// older than 30 days, or what is saved isn't a valid invite. Expired and
// junk entries are deleted on the way. A channel that isn't allowed (an
// older save had none) reads as null; the invite still counts.
export function readPendingInvite(now = Date.now()) {
  let raw
  try {
    raw = localStorage.getItem(PENDING_INVITE_KEY)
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
    && isValidInviteUsername(saved.username)
    && typeof savedAt === 'number'
    && Number.isFinite(savedAt)
    && now - savedAt <= PENDING_INVITE_MAX_AGE_MS
    && savedAt - now <= MAX_CLOCK_SKEW_MS

  if (!isValid) {
    clearPendingInvite()
    return null
  }
  return {
    username: saved.username,
    channel: cleanInviteChannel(saved.channel),
    savedAt,
    ...(saved.from === 'round' ? { fromRound: true } : {}),
  }
}

// "This golfer has shared their invite link" (ticks "Invite a friend" on the
// Feed's Getting started card, components/GettingStartedCard.js). Set by
// every InviteButton after a share or copy. Per user, in this browser.
export const inviteSharedKey = (userId) => `dogleg_invite_shared:${userId}`

export function markInviteShared(userId) {
  if (!userId) return
  try {
    localStorage.setItem(inviteSharedKey(userId), '1')
  } catch {
    // storage blocked: a referral still ticks the step
  }
}
