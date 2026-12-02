import { supabase } from './supabase'
import { isMissingFunction } from './growthService'
import { shareOrigin } from '../utils/siteUrl'
import { isValidInviteUsername } from '../utils/invite'
import { CLAIM_TOKEN_PATTERN, cleanClaimToken } from '../utils/claimToken'
import { claimsKnownInstalled, setClaimsInstalled } from '../utils/claimsInstalled'

// "Claim your round": claim links for the friends a golfer tagged by name.
// The database side is database/claim_links.sql (get_public_claim,
// get_my_claim_links, claim_partner_spot, claim_signup_claim,
// remove_partner_name).
//
// Mike posts a round and types "Jake" in "Who'd you play with?". The picker
// gets a link for the group (and one per name) and Mike sends it to his
// group chat. Jake opens www.dogleg.io/c/<token> (components/ClaimPage.js),
// picks his name, types his score and claims his spot. He then posts his
// own round from Mike's, filled in.
//
// That SQL is pasted into Supabase by hand, so for a while the live database
// may not have these functions. Every call here resolves to { data, error }
// and never throws; error.missing is true when the functions don't exist
// yet, and every screen then hides the feature or falls back to what the app
// did before. The first "missing" answer is remembered until the page
// reloads.

// A claim link's token (utils/claimToken.js)
export { CLAIM_TOKEN_PATTERN, cleanClaimToken }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROUND_CODE_PATTERN = /^[A-Za-z0-9-]{1,64}$/
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export const isClaimRowId = (value) => typeof value === 'string' && UUID_PATTERN.test(value)

// The link to share: https://www.dogleg.io/c/<token> (this site's own
// address on a test site). null for a token that can't be one.
export function claimUrl(token) {
  const clean = cleanClaimToken(token)
  return clean ? `${shareOrigin()}/c/${clean}` : null
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// '2026-12-06' -> 'Sunday, Dec 6'. Only the date part is used (worked out
// in UTC), so the day never shifts with the phone's time zone. '' for
// anything that isn't a real date.
export function formatClaimDay(playedOn) {
  const match = DATE_PATTERN.exec(String(playedOn || '').slice(0, 10))
  if (!match) return ''
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  return `${DAYS[date.getUTCDay()]}, ${MONTHS[month - 1]} ${day}`
}

// "Jake", "Jake and Dave", "Jake, Dave and Sam"
export function joinNames(names) {
  const list = (Array.isArray(names) ? names : []).filter((n) => typeof n === 'string' && n)
  if (list.length <= 1) return list[0] || ''
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

// "Blue" -> "Blue tees"; a tee name that already says "tee" or "tees" is
// used as it is. '' when there is no tee name.
export function teesText(teeName) {
  const name = typeof teeName === 'string' ? teeName.trim() : ''
  if (!name) return ''
  return /\btees?$/i.test(name) ? name : `${name} tees`
}

// Shares a link and nothing else: no title, no message. Founder rule: a
// share sends the URL only, so nobody's words are ever written for them.
// The share sheet, else the clipboard. Resolves to 'share', 'copy',
// 'manual' (copy it yourself) or 'cancelled'.
export async function shareLinkOnly(url) {
  if (typeof url !== 'string' || !url) return 'manual'
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ url })
      return 'share'
    } catch (error) {
      // Closed the share sheet without picking an app: they changed their mind
      if (error?.name === 'AbortError') return 'cancelled'
      // Any other failure (e.g. sharing not allowed here): copy instead
    }
  }
  try {
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
      throw new Error('Clipboard unavailable')
    }
    await navigator.clipboard.writeText(url)
    return 'copy'
  } catch {
    return 'manual'
  }
}

// ---- Calls -------------------------------------------------------------

// Set once a call finds the functions missing (see the top)
let featureMissing = false
// claimsInstalled(): one shared check per page load
let installedCheck = null

// For the tests: forget what earlier calls found out
export function resetClaimServiceForTests() {
  featureMissing = false
  installedCheck = null
  setClaimsInstalled(null)
}

// What this page load already knows, without asking: true (a claim call
// worked), false (the functions are missing), null (not known yet). Screens
// that must look exactly as before the claim SQL until they know use it.
// (utils/claimsInstalled.js)
export { claimsKnownInstalled }

const missingReply = () => ({
  message: 'Claim links are not set up in the database yet',
  code: 'PGRST202', details: null, hint: null, status: null, missing: true,
})

// The function (or a table it reads) doesn't exist yet
function isMissing(error) {
  if (!error) return false
  const code = String(error.code || '')
  return isMissingFunction(error) || code === '42P01' || code === 'PGRST205'
}

// A plain copy of a Supabase error (its message may not be enumerable)
function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    status: error?.status ?? null,
    missing,
  }
}

async function callRpc(name, args) {
  if (featureMissing) return { data: null, error: missingReply() }
  try {
    const { data, error } = await supabase.rpc(name, args)
    if (error) {
      const missing = isMissing(error)
      if (missing) {
        featureMissing = true
        setClaimsInstalled(false)
      } else {
        console.error(`${name} failed:`, error)
      }
      return { data: null, error: describeError(error, missing) }
    }
    setClaimsInstalled(true)
    return { data: data ?? null, error: null }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { data: null, error: describeError(error, false) }
  }
}

// The database's own sentence is shown only for these codes (they are
// written for golfers); anything else gets the screen's own words
export function claimErrorText(error, fallback) {
  const code = String(error?.code || '')
  const message = typeof error?.message === 'string' ? error.message.trim() : ''
  return ['P0002', '42501', '22023'].includes(code) && message ? message : fallback
}

// ---- Checking what the database sends ---------------------------------

const textOrNull = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const usernameOrNull = (value) => (isValidInviteUsername(value) ? value : null)
const wholeNumberOrNull = (value) => (Number.isInteger(value) ? value : null)
const safeAvatar = (value) => (typeof value === 'string' && /^https:\/\//i.test(value) ? value : null)

export const UNAVAILABLE_CLAIM = Object.freeze({ status: 'unavailable' })

// A get_public_claim reply, checked and tidied. Anything that isn't a
// complete "ok" reply reads as unavailable.
export function normalizePublicClaim(payload) {
  if (!payload || typeof payload !== 'object' || payload.status !== 'ok') return UNAVAILABLE_CLAIM
  const kind = payload.kind === 'group' || payload.kind === 'name' ? payload.kind : null
  const round = payload.round && typeof payload.round === 'object' ? payload.round : null
  const poster = payload.poster && typeof payload.poster === 'object' ? payload.poster : null
  const username = usernameOrNull(poster?.username)
  if (!kind || !round || !username) return UNAVAILABLE_CLAIM

  const holes = Number(round.holes) === 9 ? 9 : 18
  const fallbackMin = holes === 9 ? 9 : 18
  const fallbackMax = holes === 9 ? 120 : 200
  const min = wholeNumberOrNull(round.score_min)
  const max = wholeNumberOrNull(round.score_max)
  const limitsOk = min !== null && max !== null && min >= 1 && max <= 200 && min <= max
  const code = typeof round.code === 'string' && ROUND_CODE_PATTERN.test(round.code) ? round.code : null
  const playedOn = typeof round.played_on === 'string' && DATE_PATTERN.test(round.played_on.slice(0, 10))
    ? round.played_on.slice(0, 10)
    : null

  const slots = (Array.isArray(payload.slots) ? payload.slots : [])
    .filter((slot) => slot && isClaimRowId(slot.row_id) && textOrNull(slot.name))
    .map((slot) => ({ row_id: slot.row_id, name: textOrNull(slot.name) }))
  const claimed = (Array.isArray(payload.claimed) ? payload.claimed : []).filter(isValidInviteUsername)

  const viewer = payload.viewer && typeof payload.viewer === 'object'
    ? { is_poster: payload.viewer.is_poster === true, on_round: payload.viewer.on_round === true }
    : null

  return {
    status: 'ok',
    kind,
    mutual_follow: payload.mutual_follow !== false,
    round: {
      code,
      place: textOrNull(round.place),
      played_on: playedOn,
      tee_name: textOrNull(round.tee_name),
      holes,
      score_min: limitsOk ? min : fallbackMin,
      score_max: limitsOk ? max : fallbackMax,
    },
    poster: {
      username,
      name: textOrNull(poster.name) || username,
      avatar_url: safeAvatar(poster.avatar_url),
      score: wholeNumberOrNull(poster.score),
    },
    slots,
    claimed,
    viewer,
  }
}

const LINK_REASONS = ['off', 'private', 'old', 'unavailable']

// A get_my_claim_links reply, checked and tidied
export function normalizeClaimLinks(payload) {
  const data = payload && typeof payload === 'object' ? payload : {}
  const eligible = data.eligible === true
  const rows = eligible && Array.isArray(data.rows) ? data.rows : []
  return {
    eligible,
    reason: LINK_REASONS.includes(data.reason) ? data.reason : (eligible ? null : 'unavailable'),
    group_token: eligible ? cleanClaimToken(data.group_token) : null,
    group_opened: eligible && data.group_opened === true,
    rows: rows
      .filter((row) => row && typeof row === 'object')
      .map((row) => ({
        row_id: isClaimRowId(row.row_id) ? row.row_id : null,
        name: textOrNull(row.name),
        token: cleanClaimToken(row.token),
        opened: row.opened === true,
        claimed_username: usernameOrNull(row.claimed_username),
        removed: row.removed === true,
      }))
      .filter((row) => row.name || row.claimed_username),
  }
}

const CLAIM_STATUSES = ['claimed', 'already_claimed', 'on_round', 'daily_cap', 'none', 'expired', 'unavailable']

// A claim_partner_spot / claim_signup_claim reply, checked and tidied
export function normalizeClaimResult(payload) {
  const data = payload && typeof payload === 'object' ? payload : {}
  const status = CLAIM_STATUSES.includes(data.status) ? data.status : 'unavailable'
  const score = wholeNumberOrNull(data.score)
  return {
    status,
    already: data.already === true,
    round_id: isClaimRowId(data.round_id) ? data.round_id : null,
    code: typeof data.code === 'string' && ROUND_CODE_PATTERN.test(data.code) ? data.code : null,
    poster: data.poster && typeof data.poster === 'object'
      ? { username: usernameOrNull(data.poster.username), name: textOrNull(data.poster.name) }
      : null,
    new_account: data.new_account === true,
    referral: data.referral === true,
    claimed_username: usernameOrNull(data.claimed_username),
    score: score !== null && score >= 1 && score <= 200 ? score : null,
  }
}

export const claimService = {
  // What a claim link shows (anyone can ask, signed in or not). countOpen:
  // this is a person opening the link (the app), so the database notes
  // that it was opened; previews never pass it.
  // data: normalizePublicClaim's shape ({ status: 'unavailable' } for any
  // link that can't be used).
  async getPublicClaim(token, { countOpen = false } = {}) {
    const clean = cleanClaimToken(token)
    if (!clean) return { data: UNAVAILABLE_CLAIM, error: null }
    const { data, error } = await callRpc('get_public_claim', { p_token: clean, p_count_open: countOpen === true })
    if (error) return { data: null, error }
    return { data: normalizePublicClaim(data), error: null }
  },

  // The claim links for your own round, made the first time they're asked
  // for: { eligible, reason, group_token, group_opened, rows }
  async getMyClaimLinks(roundId) {
    if (!isClaimRowId(roundId)) return { data: null, error: describeError({ message: 'Not a round id', code: '22023' }, false) }
    const { data, error } = await callRpc('get_my_claim_links', { p_round_id: roundId })
    if (error) return { data: null, error }
    return { data: normalizeClaimLinks(data), error: null }
  },

  // Claim the name on that row as yours (signed in, with a username)
  async claimSpot(token, rowId) {
    const clean = cleanClaimToken(token)
    if (!clean || !isClaimRowId(rowId)) {
      return { data: null, error: describeError({ message: 'This link has expired or the round isn\'t available any more.', code: 'P0002' }, false) }
    }
    const { data, error } = await callRpc('claim_partner_spot', { p_token: clean, p_row_id: rowId })
    if (error) return { data: null, error }
    return { data: normalizeClaimResult(data), error: null }
  },

  // The claim saved in this account's sign-up details (an email sign-up
  // confirmed in another browser), applied once by the database
  async claimSignupClaim() {
    const { data, error } = await callRpc('claim_signup_claim')
    if (error) return { data: null, error }
    return { data: normalizeClaimResult(data), error: null }
  },

  // "Remove my name": take that typed name off the round (no account needed)
  async removeName(token, rowId) {
    const clean = cleanClaimToken(token)
    if (!clean || !isClaimRowId(rowId)) return { data: { status: 'unavailable' }, error: null }
    const { data, error } = await callRpc('remove_partner_name', { p_token: clean, p_row_id: rowId })
    if (error) return { data: null, error }
    return { data: { status: data?.status === 'removed' ? 'removed' : 'unavailable' }, error: null }
  },

  // The claim an email sign-up kept in the account's sign-up details:
  // removed once it has been dealt with. Supabase deletes a key set to null
  // and keeps the others. Best effort: resolves to { error } and never
  // throws.
  async forgetSignupClaim() {
    try {
      const { error } = await supabase.auth.updateUser({ data: { pending_claim: null } })
      if (error) console.error('Could not tidy the sign-up details:', error)
      return { error: error || null }
    } catch (error) {
      console.error('Could not tidy the sign-up details:', error)
      return { error }
    }
  },

  // Is the claim SQL installed? Asked once per page load (shared by every
  // card's menu). A failed request isn't remembered, so it is asked again.
  claimsInstalled() {
    if (featureMissing) return Promise.resolve(false)
    if (!installedCheck) {
      installedCheck = callRpc('get_public_claim', { p_token: '' }).then(({ error }) => {
        if (error && !error.missing) installedCheck = null
        return !error
      })
    }
    return installedCheck
  },
}

export default claimService
