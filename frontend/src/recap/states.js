// US states for the year film: USPS code <-> name (50 states + DC), and
// whether a club is abroad. Pure.

export const STATE_NAMES = Object.freeze({
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida',
  GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana',
  IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
  MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin',
  WY: 'Wyoming',
})

const BY_NAME = Object.freeze(
  Object.fromEntries(Object.entries(STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code])),
)

const squash = (s) => s.trim().replace(/\s+/g, ' ').replace(/\.$/, '')

// 'Arizona', 'arizona', ' AZ ', 'az' -> 'AZ'; anything else -> null
export function normalizeState(text) {
  if (typeof text !== 'string') return null
  const s = squash(text)
  if (!s) return null
  const upper = s.toUpperCase()
  if (upper.length === 2 && Object.prototype.hasOwnProperty.call(STATE_NAMES, upper)) return upper
  const lower = s.toLowerCase()
  if (lower === 'washington dc' || lower === 'washington, dc' || lower === 'washington d.c') return 'DC'
  return Object.prototype.hasOwnProperty.call(BY_NAME, lower) ? BY_NAME[lower] : null
}

// 'AZ' -> 'Arizona' (null for anything that isn't a code)
export function stateName(code) {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(STATE_NAMES, code)
    ? STATE_NAMES[code]
    : null
}

const US_NAMES = ['us', 'usa', 'u.s.', 'u.s.a.', 'united states', 'united states of america']

// True only when a country is given and it isn't the US. A null country is
// never abroad (such a club counts as US when its state is a US state, and
// otherwise has no state at all).
export function isAbroad(country, state) {
  if (typeof country !== 'string') return false
  const c = country.trim().toLowerCase()
  if (!c) return false
  return !US_NAMES.includes(c)
}
