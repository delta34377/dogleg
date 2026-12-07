// "Intent first" for shared round links (/rounds/:id, components/SingleRound.js).
//
// A signed-out visitor who taps 🔥 or types a comment on a friend's round
// isn't sent into a dead end. What they wanted to do is remembered in this
// browser, a sheet asks them to join ("Join Dogleg to send your 🔥 to
// @mike"), and once they have an account, a username and have seen the
// welcome screen, the app shell does it for them: the reaction or comment
// lands on that round, they follow the golfer who posted it, and a toast says
// "Sent your 🔥 to @mike" (applyPendingAction in SingleRound.js).
//
// Rules:
//  - one intent at a time: a newer tap replaces the older one
//  - forgotten after 2 days
//  - forgotten when the visitor closes the sheet with "Not now"
//  - sent without asking only when the sign-in started from that round in
//    this tab (the sign-in screen marks it: armPendingAction). Any other
//    sign-in on this browser (the landing page, an email link opened in a
//    new tab, someone else on a shared computer) is asked first: "Send 🔥
//    to @mike?", Send or Discard. Signing out forgets it.
//  - forgotten the moment it is picked up, whatever happens next, so it is
//    never applied twice
//
// It lives in localStorage, which can be missing or throw (private browsing,
// storage turned off), so every access is wrapped in try/catch and a failure
// just means "nothing to do". Same pattern as utils/invite.js.

import { reactionEmojis } from './constants'
import { COMMENT_MAX_LENGTH, isValidUsername } from './commentStarters'

export const PENDING_ACTION_KEY = 'dogleg_pending_action'

const DAY_MS = 24 * 60 * 60 * 1000

// An intent that hasn't been used within 2 days is forgotten. Long enough to
// confirm an email address; short enough that a 🔥 never turns up days late.
// (On a shared computer, the next person who signs in there is asked before
// anything is sent: see armPendingAction below.)
export const PENDING_ACTION_MAX_AGE_MS = 2 * DAY_MS

// A saved time this far in the future (a phone clock that was wrong) still
// counts; anything later is junk
const MAX_CLOCK_SKEW_MS = DAY_MS

// The app shell fires this on window after applying an intent, so a round
// page that is already open for that round can reload and show it.
// detail: { roundId, shortCode }
export const PENDING_ACTION_APPLIED_EVENT = 'dogleg:pending-action-applied'

// Round ids are UUIDs (roundsService.createRoundId). The public round page
// always has the real id, even when the link used the short code.
const ROUND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidRoundId(id) {
  return typeof id === 'string' && ROUND_ID_PATTERN.test(id)
}

// The eight reaction types the app draws (utils/constants.js)
export function isValidReaction(type) {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(reactionEmojis, type)
}

// The comment exactly as it will be posted: trimmed, never longer than the
// database allows. null when there's nothing to post.
function cleanCommentText(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim().slice(0, COMMENT_MAX_LENGTH).trim()
  return trimmed ? trimmed : null
}

// The author's username is only for the words on screen ("to @mike"). A
// missing or odd one is stored as null; the follow itself uses the round's
// real author, looked up again after sign-in.
const cleanAuthor = (author) => (isValidUsername(author) ? author : null)

// ---- "This sign-in started from that round" ----
// Set by the sign-in screen (components/auth/AuthScreen.js) when the visitor
// signs in or up from the round their tap was saved on; read once by
// applyPendingAction. sessionStorage belongs to this tab and survives the
// Google sign-in round trip, but not a new tab or another person's later
// visit, who are asked before anything is posted in their name.
export const PENDING_ACTION_ARMED_KEY = 'dogleg_pending_action_armed'

export function armPendingAction(action) {
  if (!action || typeof action.savedAt !== 'number') return
  try {
    sessionStorage.setItem(PENDING_ACTION_ARMED_KEY, String(action.savedAt))
  } catch {
    // storage unavailable: they'll simply be asked first
  }
}

export function disarmPendingAction() {
  try {
    sessionStorage.removeItem(PENDING_ACTION_ARMED_KEY)
  } catch {
    // nothing to forget
  }
}

// The savedAt of the tap this sign-in was for (or null), forgotten on the
// way: it only counts for one sign-in
export function takePendingActionArmed() {
  let saved = null
  try {
    saved = sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)
  } catch {
    return null
  }
  disarmPendingAction()
  const savedAt = Number(saved)
  return saved && Number.isFinite(savedAt) ? savedAt : null
}

// Forget the saved intent
export function clearPendingAction() {
  try {
    localStorage.removeItem(PENDING_ACTION_KEY)
  } catch {
    // storage unavailable: nothing was saved anyway
  }
}

// Remember what a signed-out visitor wanted to do:
//   { kind: 'reaction', roundId, reaction: 'fire', author: 'mike' }
//   { kind: 'comment', roundId, text: 'Heater 🔥', author: 'mike' }
// Replaces any earlier one. Returns true if it was saved.
export function storePendingAction(action, now = Date.now()) {
  if (!action || typeof action !== 'object' || !isValidRoundId(action.roundId)) return false

  const base = { roundId: action.roundId, author: cleanAuthor(action.author), savedAt: now }
  let entry = null
  if (action.kind === 'reaction' && isValidReaction(action.reaction)) {
    entry = { kind: 'reaction', ...base, reaction: action.reaction }
  } else if (action.kind === 'comment') {
    const text = cleanCommentText(action.text)
    if (text) entry = { kind: 'comment', ...base, text }
  }
  if (!entry) return false

  try {
    localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(entry))
    return true
  } catch {
    return false
  }
}

// The saved intent, or null when there is none, it is older than 2 days, or
// what is saved isn't one (an old format, a hand-edited value). Expired and
// junk entries are deleted on the way.
export function readPendingAction(now = Date.now()) {
  let raw
  try {
    raw = localStorage.getItem(PENDING_ACTION_KEY)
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

  const action = parseSaved(saved, now)
  if (!action) {
    clearPendingAction()
    return null
  }
  return action
}

// An email sign-up also carries the saved tap in the account's sign-up
// details (pending_action, added by utils/firstVisit.js), so it survives
// confirming the email in another browser (the Gmail app). There, with
// nothing saved in this browser, it is put back here with its own savedAt,
// so the usual rules apply (2 days, one at a time). It is never marked as
// "this sign-in started from that round", so the app shell always asks
// first ("Send 🔥 to @mike?"). Returns true when it was put back.
export function restorePendingActionFromSignup(details, now = Date.now()) {
  const fromSignup = details && typeof details === 'object' ? details.pending_action : null
  if (!fromSignup) return false
  if (readPendingAction(now)) return false
  const action = parseSaved(fromSignup, now)
  if (!action) return false
  try {
    localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify(action))
    return true
  } catch {
    return false
  }
}

function parseSaved(saved, now) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null

  const { savedAt } = saved
  const fresh = typeof savedAt === 'number'
    && Number.isFinite(savedAt)
    && now - savedAt <= PENDING_ACTION_MAX_AGE_MS
    && savedAt - now <= MAX_CLOCK_SKEW_MS
  if (!fresh || !isValidRoundId(saved.roundId)) return null

  // An author that is there must look like a username
  if (saved.author !== null && saved.author !== undefined && !isValidUsername(saved.author)) return null
  const base = { roundId: saved.roundId, author: saved.author ?? null, savedAt }

  if (saved.kind === 'reaction') {
    return isValidReaction(saved.reaction) ? { kind: 'reaction', ...base, reaction: saved.reaction } : null
  }
  if (saved.kind === 'comment') {
    // Exactly what storePendingAction would have written, or it's junk
    const text = cleanCommentText(saved.text)
    return text && text === saved.text ? { kind: 'comment', ...base, text } : null
  }
  return null
}

// ---- Words on screen ----

// 🔥 for a reaction, 💬 for a comment
export function pendingActionEmoji(action) {
  if (action?.kind === 'reaction' && isValidReaction(action.reaction)) return reactionEmojis[action.reaction]
  return '💬'
}

// "your 🔥" / "your comment"
function yourThing(action) {
  return action?.kind === 'reaction' ? `your ${pendingActionEmoji(action)}` : 'your comment'
}

const toAuthor = (action) => (isValidUsername(action?.author) ? ` to @${action.author}` : '')

// The sheet's headline: "Join Dogleg to send your 🔥 to @mike"
export function joinSheetTitle(action) {
  return `Join Dogleg to send ${yourThing(action)}${toAuthor(action)}`
}

// For the sign-in screen (components/auth/AuthScreen.js), when the visitor
// came from a shared round with a saved tap: "Create a free account to send
// your 🔥 to @mike." / "Sign in to send your 🔥 to @mike." / on the
// check-your-email panel, "Confirm your email to send your 🔥 to @mike."
export function pendingActionAuthLine(action, mode) {
  const what = `send ${yourThing(action)}${toAuthor(action)}`
  if (mode === 'confirm') return `Confirm your email to ${what}.`
  return mode === 'signup' ? `Create a free account to ${what}.` : `Sign in to ${what}.`
}

// The app shell's question when the sign-in didn't start from that round
// in this tab (result from applyPendingAction with status 'confirm'):
// "Send 🔥 to @mike?" / "Post this comment on @mike's round?"
export function pendingActionConfirmText(result) {
  if (!result) return ''
  const author = isValidUsername(result.author) ? result.author : null
  if (result.kind === 'reaction') {
    const emoji = pendingActionEmoji(result)
    if (result.isOwn) return `Add ${emoji} to your round?`
    return author ? `Send ${emoji} to @${author}?` : `Send ${emoji} to this round?`
  }
  if (result.isOwn) return 'Post this comment on your round?'
  return author ? `Post this comment on @${author}'s round?` : 'Post this comment on the round?'
}

// The toast once the shell has applied it (result from applyPendingAction):
// "Sent your 🔥 to @mike", or "Couldn't send your 🔥 to @mike" when the save
// failed. Your own round (you were signed out looking at it): "Added your 🔥".
export function pendingActionToastText(result) {
  if (!result) return ''
  const thing = yourThing(result)
  if (result.status === 'error') {
    return `Couldn't send ${thing}${toAuthor(result)}. Give it another go on the round.`
  }
  if (result.isOwn) return result.kind === 'reaction' ? `Added ${thing}` : 'Posted your comment'
  return `Sent ${thing}${toAuthor(result)}`
}
