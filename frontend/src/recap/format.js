// Words and numbers for the year film (recap/**). Pure: no clock, no DOM.
//
// Every string the film draws is built from these helpers (and copy.js), so
// a date, an index or a course's short name always reads the same way in
// every beat, every caption and the poster.

import { normalizeState } from './states'

export const MONTHS_LONG = Object.freeze([
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
])
export const MONTHS_SHORT = Object.freeze(MONTHS_LONG.map((m) => m.slice(0, 3)))

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

// 1234 -> "1,234" (en-US separators; never the phone's own locale, so the
// film and the poster read the same everywhere)
export function formatCount(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '0'
  const whole = Math.round(v)
  const sign = whole < 0 ? '-' : ''
  return sign + String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

// A handicap index: plus handicaps are stored negative and shown as "+1.2"
export function formatIndex(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return ''
  const tenths = Math.round(Math.abs(n) * 10) / 10
  if (n < 0 && tenths > 0) return `+${tenths.toFixed(1)}`
  return tenths.toFixed(1)
}

// 1..12 -> "Jan" / "January" (null for anything else)
export function monthShort(m) {
  return Number.isInteger(m) && m >= 1 && m <= 12 ? MONTHS_SHORT[m - 1] : null
}
export function monthLong(m) {
  return Number.isInteger(m) && m >= 1 && m <= 12 ? MONTHS_LONG[m - 1] : null
}

// 'YYYY-MM-DD' -> { y, m, d } or null
export function parseDay(s) {
  if (typeof s !== 'string') return null
  const match = DATE_RE.exec(s)
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  return { y, m, d }
}

export const isDay = (s) => parseDay(s) !== null

// 'YYYY-MM-DD' -> 1..12, or null
export function monthOf(s) {
  const p = parseDay(s)
  return p ? p.m : null
}

// '2026-09-29' -> 'Sep 29'
export function dayLabel(s) {
  const p = parseDay(s)
  return p ? `${MONTHS_SHORT[p.m - 1]} ${p.d}` : null
}

// '2026-09-29' -> 'September 29' (captions)
export function dayLong(s) {
  const p = parseDay(s)
  return p ? `${MONTHS_LONG[p.m - 1]} ${p.d}` : null
}

// 1 -> '1st', 2 -> '2nd', 11 -> '11th', 22 -> '22nd'
export function ordinal(n) {
  const v = Math.abs(Math.trunc(Number(n)))
  const mod100 = v % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th'
  return `${n}${suffix}`
}

// plural(3, 'round') -> '3 rounds'; plural(1, 'round') -> '1 round'
export function plural(n, one, many = `${one}s`) {
  return `${formatCount(n)} ${Number(n) === 1 ? one : many}`
}

// A Date -> 'YYYY-MM-DD' on the phone's own clock (local time)
export function localDateString(date) {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date(0)
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// The same proper casing getDisplayName uses (utils/courseNameUtils): an
// ALL CAPS name becomes "Title Case", keeping "of", "at" and "the" small.
export function properCase(str) {
  if (typeof str !== 'string' || !str) return str
  if (str === str.toUpperCase() && str.length > 2 && /[A-Z]/.test(str)) {
    return str
      .toLowerCase()
      .split(' ')
      .map((word, i) => (i > 0 && ['of', 'at', 'the'].includes(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
      .join(' ')
  }
  return str
}

// Longest first, so " Golf & Country Club" wins over " Country Club"
const CLUB_SUFFIXES = [
  ' golf & country club', ' golf and country club', ' country club', ' golf club', ' golf course',
  ' golf resort', ' golf links', ' golf center', ' golf complex', ' g.c.', ' gc', ' c.c.', ' cc',
]

// Places a club can be named after (beside the US states), which a short
// name must not be left as on its own
const PLACE_NAMES = new Set([
  'america', 'united states', 'usa', 'canada', 'mexico', 'scotland', 'england', 'ireland', 'wales', 'britain',
  'bahamas', 'bermuda', 'jamaica', 'barbados', 'puerto rico', 'spain', 'portugal', 'france', 'italy',
  'germany', 'japan', 'australia', 'new zealand',
])

// The one short name for a club or course, used by B4 cells, B5 rows and
// the map: "Papago Golf Club" -> "Papago". null for no name. A name that
// would be left as a place ("Colorado Golf Club" -> "Colorado", read as the
// state right under "Across 3 states") keeps a short suffix: "Colorado GC"
// ("CC" for a country club).
export function shortName(name) {
  if (typeof name !== 'string') return null
  const original = name.trim()
  if (!original) return null
  let s = original
  const lower = s.toLowerCase()
  const suffix = CLUB_SUFFIXES.find((x) => lower.endsWith(x))
  if (suffix) s = s.slice(0, s.length - suffix.length).trim()
  if (s.length < 3) return properCase(original)
  if (suffix && isPlaceName(s)) return `${properCase(s)} ${/country|c\.?c\./.test(suffix) || suffix === ' cc' ? 'CC' : 'GC'}`
  return properCase(s)
}

const isPlaceName = (s) => {
  const lower = s.toLowerCase().replace(/\s+/g, ' ').trim()
  return normalizeState(lower) !== null || PLACE_NAMES.has(lower)
}

// Cut a string to at most `max` characters, with an ellipsis
export function truncate(s, max) {
  if (typeof s !== 'string') return s
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}
