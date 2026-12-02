// Link previews for "Claim your round" links (www.dogleg.io/c/<token>).
//
// A golfer sends a claim link to their group chat. The chat app's preview
// bot can't run the app, so vercel.json sends bots (and only them) to
// api/og/claim.js, which uses the helpers in this file to build a tiny HTML
// page with Open Graph tags:
//   group link:     "mike logged your round at Rancho Park"
//                   "Sunday, Dec 6 · Blue tees · Tap your name to claim your round"
//   one-name link:  "Jake, mike logged your round at Rancho Park"
//                   "Sunday, Dec 6 · Blue tees · Tap to claim your round"
//   nothing left to claim (every name claimed): the group title, and just
//                   "Sunday, Dec 6 · Blue tees" (no "tap to claim")
// with the stock Dogleg image. A preview never shows a score, and never any
// name but the one-name link's own.
//
// It asks the database with get_public_claim WITHOUT p_count_open, so a
// preview never counts as the link being opened (database/claim_links.sql).
//
// This file lives in a folder starting with "_" so Vercel does NOT turn it
// into its own web endpoint. Plain Node (CommonJS), no dependencies. The
// pure functions are unit-tested in claimPreview.test.js:
//   cd frontend && node --test api/_lib/claimPreview.test.js

const { DEFAULT_DESCRIPTION, renderPage, safeHost } = require('./roundPreview')

// Keep in step with src/utils/claimToken.js (the app's copy of the rule)
const CLAIM_TOKEN_PATTERN = /^[abcdefghjkmnpqrstuvwxyz23456789]{12}$/

const LINK_TEXT = 'Claim your round on Dogleg'

function isValidClaimToken(token) {
  return typeof token === 'string' && CLAIM_TOKEN_PATTERN.test(token.toLowerCase())
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// '2026-12-06' -> 'Sunday, Dec 6' (the same as the app's formatClaimDay in
// src/services/claimService.js). Only the date part is used, worked out in
// UTC, so the day never shifts with the server's time zone. '' if bad.
function formatClaimDay(playedOn) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(playedOn || '').slice(0, 10))
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  return `${DAYS[date.getUTCDay()]}, ${MONTHS[month - 1]} ${day}`
}

// Text from the database on one line, trimmed, or ''
function cleanText(value, max = 120) {
  if (typeof value !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
}

// "Blue" -> "Blue tees"; "Blue tees" stays as it is; '' when there is none
function teesText(teeName) {
  const name = cleanText(teeName, 40)
  if (!name) return ''
  return /\btees?$/i.test(name) ? name : `${name} tees`
}

// The text for one claim link: { title, description }
function describeClaim(payload) {
  const data = payload && typeof payload === 'object' ? payload : {}
  const round = data.round && typeof data.round === 'object' ? data.round : {}
  const poster = data.poster && typeof data.poster === 'object' ? data.poster : {}
  const posterName = cleanText(poster.name, 40) || cleanText(poster.username, 40) || 'A friend'
  const place = cleanText(round.place)
  const logged = `${posterName} logged your round${place ? ` at ${place}` : ''}`

  // A one-name link whose name is still waiting: that name (and only it)
  const slots = Array.isArray(data.slots) ? data.slots : []
  const slotName = data.kind === 'name' && slots[0] ? cleanText(slots[0].name, 40) : ''
  const title = slotName ? `${slotName}, ${logged}` : logged

  const parts = []
  const day = formatClaimDay(round.played_on)
  if (day) parts.push(day)
  const tees = teesText(round.tee_name)
  if (tees) parts.push(tees)
  // Ask people to tap only when a name is still waiting on this link
  if (slotName) parts.push('Tap to claim your round')
  else if (slots.length > 0) parts.push('Tap your name to claim your round')

  return { title, description: parts.join(' · ') || DEFAULT_DESCRIPTION }
}

// Preview page for a claim link get_public_claim answered "ok" for
function buildClaimPreviewHtml({ payload, host, token }) {
  const siteHost = safeHost(host)
  const { title, description } = describeClaim(payload)
  return renderPage({
    title,
    description,
    url: `https://${siteHost}/c/${String(token).toLowerCase()}`,
    image: `https://${siteHost}/og-image.png`,
    imageIsDefault: true,
    noindex: true,
    linkText: LINK_TEXT,
  })
}

// The plain Dogleg preview: a bad token, a link that can't be used, or any
// failure. It says nothing about whether the link ever existed.
function buildUnavailableClaimHtml({ host, token } = {}) {
  const siteHost = safeHost(host)
  return renderPage({
    title: 'Dogleg',
    description: DEFAULT_DESCRIPTION,
    url: isValidClaimToken(token) ? `https://${siteHost}/c/${token.toLowerCase()}` : `https://${siteHost}/`,
    image: `https://${siteHost}/og-image.png`,
    imageIsDefault: true,
    noindex: true,
    linkText: LINK_TEXT,
  })
}

// A reply with no name left to claim and nobody who claimed one (every name
// was taken off) reads as unavailable, the same as on the claim page
const hasAnyone = (data) => (Array.isArray(data.slots) && data.slots.length > 0)
  || (Array.isArray(data.claimed) && data.claimed.length > 0)

// Asks Supabase what a claim link shows (get_public_claim). Only p_token is
// sent, never p_count_open: a preview bot is not a person opening the link.
// Resolves to the reply when it is "ok" with at least one name on it, else
// null (and on any failure).
async function fetchPublicClaim(token, {
  fetchImpl = typeof fetch === 'function' ? fetch : null, // built into Node 18+
  env = process.env,
  timeoutMs = 2000,
} = {}) {
  const supabaseUrl = env.REACT_APP_SUPABASE_URL
  const anonKey = env.REACT_APP_SUPABASE_ANON_KEY
  if (!isValidClaimToken(token) || !supabaseUrl || !anonKey || typeof fetchImpl !== 'function') return null

  try {
    const response = await fetchImpl(`${String(supabaseUrl).replace(/\/+$/, '')}/rest/v1/rpc/get_public_claim`, {
      method: 'POST',
      // The public anon key, the same one the website ships to every browser
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ p_token: token.toLowerCase() }),
      // Bots give up on slow pages, so don't wait long for the database
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return null
    const data = await response.json()
    return data && typeof data === 'object' && data.status === 'ok' && hasAnyone(data) ? data : null
  } catch {
    return null
  }
}

module.exports = {
  isValidClaimToken,
  formatClaimDay,
  teesText,
  describeClaim,
  buildClaimPreviewHtml,
  buildUnavailableClaimHtml,
  fetchPublicClaim,
}
