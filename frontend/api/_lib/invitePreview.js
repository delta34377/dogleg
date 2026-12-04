// Link previews for invite links (www.dogleg.io/join/<username>, and the
// short www.dogleg.io/j/<username>/<code> printed in share images).
//
// Preview bots don't run JavaScript, so vercel.json sends them (and only
// them) to api/og/invite.js, which uses this file to build a tiny HTML page
// with Open Graph tags: "Join @alex_fairway on Dogleg". People's browsers get
// the normal app page.
//
// The year film's link, /j/<username>/r (code r = the recap), gets its own
// preview during the recap season, 1 December to 15 January (New York
// time): "@alex_fairway's 2026 in golf", the static picture RECAP_IMAGE and
// the landing page's "Make yours" line. Every other link, and /j/.../r
// outside the season, gets exactly the invite preview.
//
// Nothing here touches the database: the preview only repeats the username
// from the link, after checking it is a real username's shape and escaping
// it. Like roundPreview.js, this folder starts with "_" so Vercel doesn't
// make it an endpoint of its own. Plain Node (CommonJS), no dependencies:
//   cd frontend && node --test api/_lib/invitePreview.test.js

const { escapeHtml, safeHost } = require('./roundPreview')

const GENERIC_TITLE = 'Dogleg.io - The Strava for Golf'
// Same wording as the site's own description (public/index.html)
const INVITE_DESCRIPTION = "The Strava for golf: an automatic handicap, a 0-10 Dogleg Score for every round, and a feed of your friends' golf. Post a round in 30 seconds."

// The recap preview's words. Same line as the landing page's
// (src/components/InvitePage.js); keep the two in step.
const RECAP_DESCRIPTION = 'Make yours: add a few rounds you remember and get your own film and a handicap estimate.'
const RECAP_LINK_TEXT = 'Make your own film on Dogleg'
// The film's artwork (public/, 1200 x 630, no names, numbers or year). Chat
// apps keep a picture by its address, so a redrawn picture gets a new name;
// the earlier one (og-recap.png, the first look) stays in public/ for
// previews made before it. The landing page shows the same file
// (src/components/InvitePage.js).
const RECAP_IMAGE = 'og-recap-v2.png'
// The short code of the year film's link (SHORT_CHANNEL_CODES in
// src/utils/invite.js: r = recap)
const RECAP_CODE = 'r'
// The season, as on the Feed banner (isRecapSeason in
// src/services/recapService.js), but on New York's calendar: a preview bot
// has no phone clock to go by
const RECAP_TIME_ZONE = 'America/New_York'
const RECAP_LAST_JANUARY_DAY = 15

// Same rule as isValidInviteUsername in src/utils/invite.js (browser code,
// so it can't be loaded here). Keep the two in step.
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/

function isValidInviteUsername(username) {
  return typeof username === 'string' && USERNAME_PATTERN.test(username)
}

// The page skeleton. Every value is escaped here, in one place. Invite pages
// are for the friends a golfer sends the link to, not for search results, so
// search engines are asked not to index them (plus an X-Robots-Tag header on
// /join/... in vercel.json). Chat apps still read the preview tags.
function renderInvitePage({ title, description, url, image, linkText }) {
  const t = escapeHtml(title)
  const d = escapeHtml(description)
  const u = escapeHtml(url)
  const i = escapeHtml(image)
  const l = escapeHtml(linkText)

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="robots" content="noindex">
<link rel="canonical" href="${u}">
<meta property="og:site_name" content="Dogleg">
<meta property="og:type" content="website">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${u}">
<meta property="og:image" content="${i}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${i}">
</head>
<body>
<h1>${t}</h1>
<p>${d}</p>
<p><a href="${u}">${l}</a></p>
</body>
</html>
`
}

// Today's date in New York as { year, month (1-12), day }, or the UTC date
// if this Node has no time zone data. null for a date that isn't one.
function newYorkDate(now) {
  const date = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(date.getTime())) return null
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: RECAP_TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
    }).formatToParts(date)
    const part = (type) => Number((parts.find((p) => p.type === type) || {}).value)
    const ymd = { year: part('year'), month: part('month'), day: part('day') }
    if (Number.isInteger(ymd.year) && Number.isInteger(ymd.month) && Number.isInteger(ymd.day)) return ymd
  } catch {
    // No time zone data: UTC below
  }
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

// The year whose film is being shared on this date, or null outside the
// recap season: December -> that year; 1-15 January -> the year before
// (recapYearFor in src/services/recapService.js)
function recapSeasonYear(now = new Date()) {
  const today = newYorkDate(now)
  if (!today) return null
  if (today.month === 12) return today.year
  if (today.month === 1 && today.day <= RECAP_LAST_JANUARY_DAY) return today.year - 1
  return null
}

// How long a preview may be cached (s-maxage, seconds). It depends only on
// the link, so a day; but the year film's link (r) also depends on the date,
// so on the days next to a season edge (when a day-old answer could be on
// the wrong side of it) only an hour. Outside those days /j/<u>/r is cached
// exactly as before the year film.
const DAY_SECONDS = 86400
const HOUR_SECONDS = 3600
function previewCacheSeconds(code, now = new Date()) {
  if (!isRecapCode(code)) return DAY_SECONDS
  const later = new Date(now.getTime() + DAY_SECONDS * 1000)
  return recapSeasonYear(now) === recapSeasonYear(later) ? DAY_SECONDS : HOUR_SECONDS
}

// Is this the year film's short code (r, typed in any case)?
function isRecapCode(code) {
  return typeof code === 'string' && code.toLowerCase() === RECAP_CODE
}

// The preview for /join/<username> and /j/<username>/<code>. A username
// that isn't a real username's shape gets the generic Dogleg preview,
// pointing at the home page. code r in the recap season: the year film's
// preview (see the top). now: the time to judge the season by.
function buildInvitePreviewHtml({ host, username, code, now = new Date() } = {}) {
  const siteHost = safeHost(host)
  const image = `https://${siteHost}/og-image.png`

  if (!isValidInviteUsername(username)) {
    return renderInvitePage({
      title: GENERIC_TITLE,
      description: INVITE_DESCRIPTION,
      url: `https://${siteHost}/`,
      image,
      linkText: 'Join Dogleg',
    })
  }

  const recapYear = isRecapCode(code) ? recapSeasonYear(now) : null
  if (recapYear !== null) {
    return renderInvitePage({
      title: `@${username}'s ${recapYear} in golf`,
      description: RECAP_DESCRIPTION,
      url: `https://${siteHost}/j/${encodeURIComponent(username)}/${RECAP_CODE}`,
      image: `https://${siteHost}/${RECAP_IMAGE}`,
      linkText: RECAP_LINK_TEXT,
    })
  }

  return renderInvitePage({
    title: `Join @${username} on Dogleg`,
    description: INVITE_DESCRIPTION,
    url: `https://${siteHost}/join/${encodeURIComponent(username)}`,
    image,
    linkText: `Join @${username} on Dogleg`,
  })
}

module.exports = {
  isValidInviteUsername,
  isRecapCode,
  recapSeasonYear,
  previewCacheSeconds,
  buildInvitePreviewHtml,
  INVITE_DESCRIPTION,
  RECAP_DESCRIPTION,
}
