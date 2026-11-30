// Is a visitor in the European Economic Area, the UK or Switzerland?
//
// Used only by api/geo.js, which the app asks once, on a visitor's first
// visit, to decide how much of "how you found Dogleg" it may keep
// (src/utils/firstVisit.js): visitors there keep only the friend tags.
// Vercel works the country out from the connection and passes it in the
// x-vercel-ip-country header. Nothing here sees or keeps the IP address.
//
// When the header is missing or isn't a country code (local development,
// a request that didn't come through Vercel), the answer is "yes": the
// privacy-safe default.
//
// This folder starts with "_" so Vercel doesn't make it an endpoint of its
// own. Plain Node (CommonJS), no dependencies:
//   cd frontend && node --test api/_lib/geo.test.js

// EEA (the EU plus Iceland, Liechtenstein and Norway), the UK and
// Switzerland: the same list as the Consent Mode region in
// public/index.html (geo.test.js checks the two match). The header uses
// country codes, so the parts of the EU that have codes of their own are
// listed too: French Guiana, Guadeloupe, Martinique, Reunion, Mayotte and
// Saint-Martin (France) and the Aland Islands (Finland).
const LIMITED_COUNTRIES = Object.freeze([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR',
  'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL',
  'PT', 'RO', 'SE', 'SI', 'SK', 'IS', 'LI', 'NO', 'GB', 'CH',
  'GF', 'GP', 'MQ', 'RE', 'YT', 'MF', 'AX',
])

function isLimitedCountry(rawHeader) {
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  const country = String(value || '').trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) return true
  return LIMITED_COUNTRIES.includes(country)
}

module.exports = { LIMITED_COUNTRIES, isLimitedCountry }
