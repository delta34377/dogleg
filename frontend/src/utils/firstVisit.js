// How a golfer found Dogleg: the "first-visit record".
//
// On the first visit to the app in this browser (nothing saved yet),
// captureFirstVisit() (called once from src/index.js, before anything can
// change the address) saves a small record in localStorage:
//   utm_source, utm_medium, utm_campaign, utm_term, utm_content
//                   the link's campaign tags (trimmed, at most 100 characters)
//   ad_click        true when the link had a Google ad click id (gclid,
//                   gbraid or wbraid). Only yes/no: the id itself is never kept.
//   referrer_host   the website that linked here, its name only (no path or
//                   query; our own sites don't count)
//   landing_path    the page opened, without the part after "?" (a claim
//                   link, /c/<token>, is kept as just "/c": the token
//                   never goes into the record)
//   inviter, channel, via_round_code
//                   the friend tags: from an invite link (/join/<username>?ch=,
//                   /j/<username>/<code>) the inviter and channel; from a
//                   shared round (/rounds/<code>?via=<username>&ch=) the
//                   round's code and the friend who shared it
//   source          round | invite | ad | campaign | website | direct
//                   (unknown when limited and no friend tags); the database
//                   works it out again itself
//   eu_limited      true when only the friend tags were kept (below)
//
// Consent: for a visitor who turned analytics off on the Privacy page, or
// who is in the EEA, the UK or Switzerland, ONLY the friend tags are kept
// (they are needed to credit the friend who brought them). Where the
// visitor is comes from our tiny /api/geo function (api/geo.js: yes/no,
// nothing else); until it answers, and whenever it fails (or there is no
// such function, as on localhost), the visitor is treated as being in the
// EEA. So the record is first saved limited, and only filled in once
// /api/geo says the visitor is elsewhere.
//
// The record goes with sign-up: an email sign-up puts it in the account's
// sign-up details (signupTrackingMetadata, also the invite, so it survives
// confirming the email in another browser); a Google sign-up happens in
// this same browser, where it is already saved. Once the golfer is signed
// in, sendSignupAttribution() stores it once with the database's
// record_signup_attribution (database/growth_tracking.sql) and then forgets
// it here (only a "sent" mark stays, so it isn't captured again) and in the
// sign-up details. Until that SQL exists the call quietly fails and the
// record waits.
//
// Only a record saved BEFORE the account was made says how that golfer
// found Dogleg. A browser that captures one later (a golfer who signed up
// before this shipped opening the app, or one opening it on a second
// device) has its record dropped, never sent.
//
// localStorage can be missing or throw (private browsing, storage turned
// off): every access is in try/catch and a failure just means "no record".

import { getAnalyticsOptOut } from './analyticsConsent'
import { isOurHost } from './siteUrl'
import {
  isValidInviteUsername,
  cleanInviteChannel,
  channelFromShortCode,
  readPendingInvite,
  CLOCK_GRACE_MS,
} from './invite'
import { pendingClaimForSignup, readPendingClaim } from './pendingClaim'
import { readPendingAction } from './pendingAction'
import { claimsKnownInstalled } from './claimsInstalled'

export const FIRST_VISIT_KEY = 'dogleg_first_visit'

export const UTM_KEYS = Object.freeze(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'])
const AD_CLICK_KEYS = ['gclid', 'gbraid', 'wbraid']

const MAX_TEXT = 100
const MAX_PATH = 200
const MAX_HOST = 253
// Same shapes the database checks (growth_tracking.sql)
const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/
const PATH_PATTERN = /^\/[A-Za-z0-9/_.~%@:+-]*$/
// Short codes ("UM6QVL") or round ids, like api/_lib/roundPreview.js
const ROUND_CODE_PATTERN = /^[A-Za-z0-9-]{1,64}$/

// Accounts older than this are never sent (the database refuses them too)
export const ATTRIBUTION_MAX_ACCOUNT_AGE_MS = 14 * 24 * 60 * 60 * 1000

// A browser's record counts for an account only if it was saved before the
// account was made. savedAt comes from the phone's clock and created_at
// from the server's, so a record up to this much "later" still counts.
export const SIGNUP_CLOCK_GRACE_MS = CLOCK_GRACE_MS

// "This golfer's record has been dealt with" (stored, refused for good, or
// never to be sent), per golfer in this browser
export const firstVisitSentKey = (userId) => `dogleg_first_visit_sent:${userId}`

// ---- Small checks ---------------------------------------------------------

// Text from a link: control characters removed, trimmed, at most max
// characters. null when nothing is left.
function cleanText(value, max = MAX_TEXT) {
  if (typeof value !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max).trim()
  return text || null
}

function cleanHost(value) {
  if (typeof value !== 'string') return null
  const host = value.toLowerCase()
  return host.length <= MAX_HOST && HOST_PATTERN.test(host) && !isOurHost(host) ? host : null
}

// A claim link (/c/<token>) is a private link to one round: only "/c" is
// kept, never the token
const CLAIM_PATH_PATTERN = /^\/c\//i

function cleanPath(value) {
  if (typeof value !== 'string') return null
  if (CLAIM_PATH_PATTERN.test(value)) return '/c'
  const path = value.slice(0, MAX_PATH)
  return PATH_PATTERN.test(path) ? path : null
}

function cleanRoundCode(value) {
  return typeof value === 'string' && ROUND_CODE_PATTERN.test(value) ? value : null
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

// The Supabase project's own host: a page opened from its sign-in emails
// says it came from there, which isn't "another website"
function supabaseHost() {
  try {
    return new URL(process.env.REACT_APP_SUPABASE_URL || '').hostname.toLowerCase() || null
  } catch {
    return null
  }
}

// The website that linked here, its name only, or null
export function referrerHostOf(referrer, currentHost = null) {
  if (typeof referrer !== 'string' || !referrer) return null
  let host
  try {
    host = new URL(referrer).hostname.toLowerCase()
  } catch {
    return null
  }
  if (!host || host === String(currentHost || '').toLowerCase() || host === supabaseHost()) return null
  return cleanHost(host)
}

// round | invite | ad | campaign | website | direct | unknown, in that order
// (the same rules as record_signup_attribution in growth_tracking.sql)
export function sourceOf(record) {
  if (!record) return 'direct'
  if (record.via_round_code) return 'round'
  if (record.inviter) return 'invite'
  if (record.eu_limited) return 'unknown'
  if (record.ad_click) return 'ad'
  if (UTM_KEYS.some((key) => record[key])) return 'campaign'
  if (record.referrer_host) return 'website'
  return 'direct'
}

// ---- Building the record -------------------------------------------------

// The friend tags in an address: { inviter, channel, via_round_code }
export function friendTagsOf(pathname, searchParams) {
  const tags = { inviter: null, channel: null, via_round_code: null }
  const parts = String(pathname || '').split('/').filter(Boolean).map(decodeSegment)

  if (parts[0] === 'join' && parts.length === 2 && isValidInviteUsername(parts[1])) {
    tags.inviter = parts[1]
    tags.channel = cleanInviteChannel(searchParams.get('ch'))
  } else if (parts[0] === 'j' && parts.length === 3 && isValidInviteUsername(parts[1])) {
    tags.inviter = parts[1]
    tags.channel = channelFromShortCode(String(parts[2] || '').toLowerCase())
  } else if (parts[0] === 'rounds' && parts.length === 2 && cleanRoundCode(parts[1])) {
    tags.via_round_code = parts[1]
    const via = searchParams.get('via')
    if (isValidInviteUsername(via)) {
      tags.inviter = via
      // A shared round's link says ch=share (or partner); without one it's
      // still a round someone shared
      tags.channel = cleanInviteChannel(searchParams.get('ch')) || 'share'
    }
  }
  return tags
}

// The full record for an address (no consent rules applied yet: see
// limitFirstVisitRecord). location: { href } or a URL string.
export function buildFirstVisitRecord({ href, referrer = '' } = {}) {
  let url
  try {
    url = new URL(href)
  } catch {
    return null
  }
  const params = url.searchParams
  const record = {}
  for (const key of UTM_KEYS) record[key] = cleanText(params.get(key))
  record.ad_click = AD_CLICK_KEYS.some((key) => !!params.get(key))
  record.referrer_host = referrerHostOf(referrer, url.hostname)
  record.landing_path = cleanPath(url.pathname)
  Object.assign(record, friendTagsOf(url.pathname, params))
  record.eu_limited = false
  record.source = sourceOf(record)
  return record
}

// Only the friend tags (EEA/UK/CH visitors, and analytics turned off)
export function limitFirstVisitRecord(record) {
  const limited = { inviter: null, channel: null, via_round_code: null, eu_limited: true }
  if (record && typeof record === 'object') {
    limited.inviter = isValidInviteUsername(record.inviter) ? record.inviter : null
    limited.channel = cleanInviteChannel(record.channel)
    limited.via_round_code = cleanRoundCode(record.via_round_code)
  }
  limited.source = sourceOf(limited)
  return limited
}

// A record read back from storage or sign-up details, checked again field
// by field (anyone can edit those). null for anything that isn't a record.
export function cleanFirstVisitRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.eu_limited === true) return limitFirstVisitRecord(raw)
  const record = {}
  for (const key of UTM_KEYS) record[key] = cleanText(raw[key])
  record.ad_click = raw.ad_click === true
  record.referrer_host = cleanHost(raw.referrer_host)
  record.landing_path = cleanPath(raw.landing_path)
  record.inviter = isValidInviteUsername(raw.inviter) ? raw.inviter : null
  record.channel = cleanInviteChannel(raw.channel)
  record.via_round_code = cleanRoundCode(raw.via_round_code)
  record.eu_limited = false
  record.source = sourceOf(record)
  return record
}

// ---- Storage ---------------------------------------------------------------

// What is saved: { savedAt, record } or, once sent, { savedAt, sent: true }
function readStored() {
  let raw
  try {
    raw = localStorage.getItem(FIRST_VISIT_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const saved = JSON.parse(raw)
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : { junk: true }
  } catch {
    return { junk: true }
  }
}

function writeStored(value) {
  try {
    localStorage.setItem(FIRST_VISIT_KEY, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

// The saved record (checked), or null: none, already sent, or junk
export function readFirstVisit() {
  const saved = readStored()
  if (!saved || saved.sent) return null
  return cleanFirstVisitRecord(saved.record)
}

// The record as it may be sent now: limited if the visitor has turned
// analytics off since it was saved
export function firstVisitForSignup() {
  const record = readFirstVisit()
  if (!record) return null
  return getAnalyticsOptOut() ? limitFirstVisitRecord(record) : record
}

// Sent (or never to be sent): forget what it said, keep a mark so this
// browser doesn't capture another one
export function markFirstVisitSent(now = Date.now()) {
  const saved = readStored()
  writeStored({ savedAt: typeof saved?.savedAt === 'number' ? saved.savedAt : now, sent: true })
}

// Analytics just turned off (the Privacy page): keep only the friend tags
export function limitSavedFirstVisit() {
  const saved = readStored()
  if (!saved || saved.sent || saved.junk) return
  const record = cleanFirstVisitRecord(saved.record)
  if (!record || record.eu_limited) return
  writeStored({ ...saved, record: limitFirstVisitRecord(record) })
}

// ---- Capturing it on the first visit -------------------------------------

// Is the visitor in the EEA, the UK or Switzerland? Asks api/geo.js, which
// answers { "eea": true | false } from Vercel's country header (no IP, no
// logging). Anything else (no answer within 3 seconds, an error, no such
// function on localhost) counts as yes: the privacy-safe answer.
export async function fetchIsLimitedRegion({ timeoutMs = 3000 } = {}) {
  let timer = null
  try {
    if (typeof fetch !== 'function') return true
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    if (controller) timer = setTimeout(() => controller.abort(), timeoutMs)
    const response = await fetch('/api/geo', {
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    })
    if (!response || !response.ok) return true
    const body = await response.json()
    return !(body && body.eea === false)
  } catch {
    return true
  } finally {
    clearTimeout(timer)
  }
}

// A page opened from a sign-in email or Google sign-in carries the sign-in
// in its address: that's not how anyone found Dogleg, so it isn't captured
function isSignInReturn(url) {
  return url.searchParams.has('code')
    || /(^|[#&])(access_token|error_description)=/.test(url.hash || '')
}

// Call once per page load, as early as possible. Saves the record if this
// browser has none yet (never replaces one). Resolves to the record now
// saved (or null). Never throws.
export async function captureFirstVisit({
  href = typeof window !== 'undefined' ? window.location.href : '',
  referrer = typeof document !== 'undefined' ? document.referrer : '',
  now = Date.now(),
  isLimitedRegion = fetchIsLimitedRegion,
} = {}) {
  try {
    if (readStored()) return readFirstVisit()
    let url
    try {
      url = new URL(href)
    } catch {
      return null
    }
    if (isSignInReturn(url)) return null

    const full = buildFirstVisitRecord({ href, referrer })
    if (!full) return null
    const limited = limitFirstVisitRecord(full)
    // Saved limited first: that is all that is ever kept until we know
    if (!writeStored({ savedAt: now, record: limited })) return null
    if (getAnalyticsOptOut()) return limited

    const inLimitedRegion = await isLimitedRegion()
    if (inLimitedRegion !== false || getAnalyticsOptOut()) return readFirstVisit()
    // Only fill in the record this page saved, if it is still waiting
    // (not sent meanwhile, not replaced)
    const saved = readStored()
    if (!saved || saved.sent || saved.savedAt !== now) return readFirstVisit()
    writeStored({ savedAt: now, record: full })
    return full
  } catch {
    return null
  }
}

// ---- Sign-up ---------------------------------------------------------------

// Extra sign-up details for an email sign-up (AuthContext.signUp), so the
// invite and how they found Dogleg survive confirming the email in another
// browser: { invited_by, invite_channel, first_visit, pending_claim,
// pending_action } (each only when there is one).
//  - pending_claim: the round being claimed from a friend's claim link
//    ({ token, row_id, score }, utils/pendingClaim.js), only when it was
//    saved in the last day. An invite from that same friend is left out:
//    the claim credits them, once.
//  - pending_action: a reaction or comment tapped on a shared round
//    (utils/pendingAction.js). The app asks before sending it. Only once
//    the live database has claim links (claim_links.sql): it goes live
//    with that release, so until the founder pastes it (and approves the
//    privacy text that describes it) sign-ups send exactly what they did.
// Each is removed from the sign-up details once it has been dealt with. The
// database treats all of it as untrusted.
export function signupTrackingMetadata() {
  const data = {}
  const claim = readPendingClaim()
  // (only a claim saved in the last day goes with a sign-up; see
  // pendingClaimForSignup)
  const claimForSignup = pendingClaimForSignup()
  const invite = readPendingInvite()
  const inviteIsClaimPoster = !!invite && !!claimForSignup && !!claim?.poster
    && invite.username.toLowerCase() === claim.poster.toLowerCase()
  if (invite && !inviteIsClaimPoster) {
    data.invited_by = invite.username
    if (invite.channel) data.invite_channel = invite.channel
  }
  const visit = firstVisitForSignup()
  if (visit) data.first_visit = visit
  if (claimForSignup) data.pending_claim = claimForSignup
  const action = readPendingAction()
  if (action && claimsKnownInstalled() === true) data.pending_action = action
  return data
}

// ---- After sign-in: store it once ----------------------------------------

function attributionDoneFor(userId) {
  try {
    return localStorage.getItem(firstVisitSentKey(userId)) === '1'
  } catch {
    return false
  }
}

function markAttributionDone(userId) {
  try {
    localStorage.setItem(firstVisitSentKey(userId), '1')
  } catch {
    // storage blocked: the database still keeps only one row per golfer
  }
}

const inFlight = new Map()

// Stores how this signed-in golfer found Dogleg, once. Prefers the record
// in their sign-up details (it was saved in the browser they signed up in)
// over this browser's, and uses this browser's only if it was saved before
// the account was made (SIGNUP_CLOCK_GRACE_MS); a later one is dropped.
// record(): growthService.recordSignupAttribution. forgetSignupCopy()
// (optional): removes the copy in the sign-up details, called once it is
// stored or will never be sent; best effort.
// Resolves to 'sent' (now or on an earlier visit), 'old' (account over 14
// days: nothing to send), 'none' (no record), or 'later' (try again on a
// later visit: the database doesn't have the function yet, or the call
// failed).
export function sendSignupAttribution(user, record, now = Date.now(), { forgetSignupCopy = null } = {}) {
  if (!user?.id || typeof record !== 'function') return Promise.resolve('none')
  if (inFlight.has(user.id)) return inFlight.get(user.id)

  const run = (async () => {
    // Already dealt with for this golfer in this browser
    if (attributionDoneFor(user.id)) return 'sent'

    const details = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {}
    const hasSignupCopy = details.first_visit !== undefined && details.first_visit !== null
    const finish = () => {
      markFirstVisitSent(now)
      markAttributionDone(user.id)
      if (hasSignupCopy && typeof forgetSignupCopy === 'function') {
        try {
          Promise.resolve(forgetSignupCopy()).catch(() => {})
        } catch {
          // best effort: the database already has what it needs
        }
      }
    }

    const createdAt = new Date(user.created_at || 0).getTime()
    if (!Number.isFinite(createdAt) || now - createdAt > ATTRIBUTION_MAX_ACCOUNT_AGE_MS) {
      // Signed up before this record could matter: never sent, and not kept
      finish()
      return 'old'
    }

    // This browser's record, if it was saved after the account was made,
    // is a later visit, not how this golfer found Dogleg: dropped
    const saved = readStored()
    if (saved && !saved.sent && !saved.junk
      && !(typeof saved.savedAt === 'number' && saved.savedAt <= createdAt + SIGNUP_CLOCK_GRACE_MS)) {
      markFirstVisitSent(now)
    }

    const fromSignup = cleanFirstVisitRecord(details.first_visit)
    const visit = fromSignup || firstVisitForSignup()
    if (!visit) return 'none'
    // (the analytics choice made since applies to the sign-up copy too)
    const toSend = getAnalyticsOptOut() ? limitFirstVisitRecord(visit) : visit

    try {
      const { data, error } = await record(toSend)
      if (error) return 'later'
      const status = data?.status
      if (status === 'recorded' || status === 'already_recorded' || status === 'too_old' || status === 'invalid') {
        finish()
        return 'sent'
      }
      return 'later'
    } catch {
      return 'later'
    }
  })()

  inFlight.set(user.id, run)
  run.finally(() => inFlight.delete(user.id))
  return run
}

// For tests: forget calls still in flight
export function resetFirstVisitForTests() {
  inFlight.clear()
}
