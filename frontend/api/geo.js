// Vercel serverless function: GET /api/geo
//
// Answers { "eea": true } or { "eea": false }: whether this visitor is in
// the EEA, the UK or Switzerland, from the country Vercel puts in the
// x-vercel-ip-country header (see _lib/geo.js). That yes/no is all it
// returns. It never reads, returns or logs the IP address or anything else
// about the request, and it touches no database.
//
// The app asks once, on a visitor's first visit (src/utils/firstVisit.js).
// Anything other than a clear "false" (an error, no answer, running locally
// without Vercel) is treated as "true" there, so visitors are only ever
// treated as outside the EEA when Vercel said so.

const { isLimitedCountry } = require('./_lib/geo')

module.exports = (req, res) => {
  let eea = true
  try {
    const headers = (req && req.headers) || {}
    eea = isLimitedCountry(headers['x-vercel-ip-country'])
  } catch {
    eea = true
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  // The answer depends on where the visitor is: never cache it anywhere
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Robots-Tag', 'noindex')
  res.end(JSON.stringify({ eea }))
}
