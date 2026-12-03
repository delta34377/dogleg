// Vercel serverless function: GET /api/og/invite?username=alex_fairway
// (and ?username=alex_fairway&code=r for the short /j/<username>/<code> link)
//
// Link-preview bots (iMessage, WhatsApp, Slack, ...) opening an invite link
// (/join/<username> or /j/<username>/<code>) are sent here instead of the
// normal app page by a rewrite in frontend/vercel.json. People never see
// this page: their browsers get the normal app.
//
// It always answers 200 with HTML and never reads the database: the preview
// only repeats the (checked and escaped) username from the link. A bad
// username gets the generic Dogleg preview. The year film's code (r) gets
// the recap preview in the recap season (api/_lib/invitePreview.js).

const { buildInvitePreviewHtml, previewCacheSeconds } = require('../_lib/invitePreview')

// The value of ?<name>=..., or '' if missing (a repeated parameter: the
// first one)
function readParam(req, name) {
  const fromQuery = req.query && req.query[name]
  if (typeof fromQuery === 'string') return fromQuery
  try {
    return new URL(req.url || '', 'https://www.dogleg.io').searchParams.get(name) || ''
  } catch {
    return ''
  }
}

module.exports = (req, res) => {
  const headers = (req && req.headers) || {}
  const host = headers['x-forwarded-host'] || headers.host
  const code = readParam(req || {}, 'code')
  let html
  try {
    html = buildInvitePreviewHtml({ host, username: readParam(req || {}, 'username'), code })
  } catch (error) {
    console.error('Invite preview failed:', error)
    html = buildInvitePreviewHtml({ host })
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  // The page depends only on the link, so it can be cached for a day. The
  // year film's link (r) also depends on the date (the recap season starts
  // on 1 December and ends after 15 January), so on the days next to those
  // edges only for an hour (previewCacheSeconds).
  res.setHeader('Cache-Control', `public, s-maxage=${previewCacheSeconds(code, new Date())}`)
  res.end(html)
}
