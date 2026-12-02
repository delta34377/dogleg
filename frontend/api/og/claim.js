// Vercel serverless function: GET /api/og/claim?token=k7fx9mqa2bcd
//
// Link-preview bots (iMessage, WhatsApp, Slack, ...) opening a "Claim your
// round" link (/c/<token>) are sent here instead of the normal app page by
// a rewrite in frontend/vercel.json. People never see this page: their
// browsers get the normal app (components/ClaimPage.js).
//
// It always answers 200 with HTML. If anything goes wrong (bad token, a link
// that can't be used, database slow or down) the bot gets the plain Dogleg
// preview instead of an error. Both are cached for only a minute: names are
// claimed and removed, and switching claims off should reach previews
// quickly.
//
// Needs the REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_ANON_KEY environment
// variables, which the Vercel project already has for the website build.

const {
  isValidClaimToken,
  buildClaimPreviewHtml,
  buildUnavailableClaimHtml,
  fetchPublicClaim,
} = require('../_lib/claimPreview')

// The token from ?token=..., or '' if missing
function readToken(req) {
  const fromQuery = req.query && req.query.token
  if (typeof fromQuery === 'string') return fromQuery
  try {
    return new URL(req.url || '', 'https://www.dogleg.io').searchParams.get('token') || ''
  } catch {
    return ''
  }
}

module.exports = async (req, res) => {
  const host = req.headers['x-forwarded-host'] || req.headers.host
  let token = ''
  let html

  try {
    token = readToken(req)
    const payload = isValidClaimToken(token) ? await fetchPublicClaim(token) : null
    html = payload
      ? buildClaimPreviewHtml({ payload, host, token })
      : buildUnavailableClaimHtml({ host, token })
  } catch (error) {
    console.error('Claim preview failed:', error)
    html = buildUnavailableClaimHtml({ host, token: isValidClaimToken(token) ? token : '' })
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'public, s-maxage=60')
  res.end(html)
}
