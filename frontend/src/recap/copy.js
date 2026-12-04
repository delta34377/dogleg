// Every word the year film draws or reads out, as functions, plus the copy
// lint (BANNED_WORDS, lintText).
//
// Voice: the film is the golfer's own post, so it speaks in the first person
// ("My season in golf", "my Dogleg handicap", "That's my 2026"). The
// app's DOM chrome around it (FilmPlayer, EndScreen) is second person and
// lives in components/recap.
//
// Founder rules this file keeps: no shaming (a rising handicap is stated
// neutrally, "From 12.0 in January", never "up", "worse" or "lost"; no
// averages; no near-miss "Broke" tags), no "home" / "most played" / "go-to",
// no weekday or time of day, never another golfer's name. copy.lint.test.js
// runs lintText over every caption and every string drawn for every persona.

import {
  formatCount, formatIndex, monthLong, monthShort, ordinal, plural,
} from './format'
import { stateName } from './states'

// ---- The lint ---------------------------------------------------------------

// No canvas string and no caption may contain these, as whole words, in any
// case. Course and club names in the fixtures never contain one, so a hit
// always comes from a template here.
export const BANNED_WORDS = Object.freeze([
  'only', 'just', 'worst', 'missed', 'bad', 'slump', 'lost', 'fewer', 'failed', 'behind',
  'short of', 'home', 'most played', 'go-to', 'up', 'worse', 'average',
])

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const BANNED_RES = BANNED_WORDS.map((w) => [
  w,
  new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(w).replace(/ /g, '\\s+')}(?=$|[^A-Za-z0-9_])`, 'i'),
])

// The banned words found in s (an empty list when it is clean)
export function lintText(s) {
  if (typeof s !== 'string' || !s) return []
  return BANNED_RES.filter(([, re]) => re.test(s)).map(([w]) => w)
}

// ---- Shared -----------------------------------------------------------------

export const BRAND = 'dogleg.io'
export const SITE = 'www.dogleg.io'

export const handle = (username) => (username ? `@${username}` : null)

// The watermark on beats B2-B6: '@alex · 2026' left, 'dogleg.io' right
export const watermarkLeft = (username, year) => (username ? `@${username} · ${year}` : null)

export const roundLabel = (n) => `ROUND ${n}`

// ---- B1 Cover -----------------------------------------------------------------

// (A hole-by-hole year used to say "My season, hole by hole": a one-word
// change from another golf app's opening line, so every year that isn't a
// first season now says the same plain line)
export function coverSubtitle({ firstSeason, lite }) {
  if (!lite && firstSeason) return 'My first season on Dogleg'
  return 'My season in golf'
}

export const captionCover = (year, subtitle, username) => (username
  ? `${year}. ${subtitle}, by @${username}.`
  : `${year}. ${subtitle}.`)

// ---- B2 Every shot ------------------------------------------------------------

export const SHOTS_UNIT = 'shots'
// (a count on its way up says "1 shot", never "1 shots")
export const SHOT_UNIT = 'shot'
// Under the towers: '11 rounds in 9 months', or for a one-month year
// '4 rounds in March'
export const shotsFooter = (rounds, months, monthName = null) => (monthName
  ? `${plural(rounds, 'round')} in ${monthName}`
  : `${plural(rounds, 'round')} in ${plural(months, 'month')}`)
export const monthRowLabel = (m) => (monthShort(m) || '').toUpperCase()
export const captionShots = (shots, rounds, holes) => `${formatCount(shots)} shots: ${plural(rounds, 'round')}, ${plural(holes, 'hole')}.`

// ---- B3 Best round --------------------------------------------------------------

export const EYEBROW_BEST = 'Best round'
export const EYEBROW_NINE = 'Best nine'
export const EYEBROW_MINE = 'My round'

// '+8', 'E', '-2'
export function toParText(diff) {
  if (!Number.isFinite(diff)) return null
  if (diff === 0) return 'E'
  return diff > 0 ? `+${diff}` : `${diff}`
}

export const tagFirstUnder = (n) => `First time under ${n}`
export const TAG_PERSONAL_BEST = 'Personal best'
export const tagBroke = (n) => `Broke ${n}`
export const TAG_COURSE_BEST = 'Course best'

export function dogChip(dog) {
  const v = Number(dog)
  if (!Number.isFinite(v) || v < 6.5) return null
  const text = `Dogleg Score ${v.toFixed(1)}`
  if (v >= 9.0) return `${text} · Career Day`
  if (v >= 8.0) return `${text} · Heater`
  return text
}

export const OUT = 'OUT'
export const IN = 'IN'

export function captionBest({ eyebrow, score, toPar, tag, course, dateLong }) {
  let s = `${eyebrow}: ${score}`
  if (toPar) s += `, ${toPar} to par`
  if (tag) s += ` (${tag})`
  if (course) s += ` at ${course}`
  if (dateLong) s += ` on ${dateLong}`
  return `${s}.`
}

// ---- B4 Birdies / Pars ------------------------------------------------------------

// The unit next to the count
export function underParUnit({ birdies, eagles, aces }) {
  const n = birdies + eagles + aces
  if (aces > 0 && birdies === 0 && eagles === 0) return n === 1 ? 'hole in one' : 'holes in one'
  if (eagles > 0 && birdies === 0 && aces === 0) return n === 1 ? 'eagle' : 'eagles'
  if (birdies > 0 && eagles === 0 && aces === 0) return n === 1 ? 'birdie' : 'birdies'
  return 'birdies & eagles'
}

// The end card's under-par cell names the same unit as B4 ("14 birdies &
// eagles"): BIRDIES only when every hole under par was a birdie, so the
// poster never calls an eagle or a hole in one a birdie (verify round 3)
export const underParCell = (counts) => underParUnit(counts).toUpperCase()
export const UNDER_PAR_CELLS = Object.freeze(['BIRDIE', 'BIRDIES', 'EAGLE', 'EAGLES', 'HOLE IN ONE', 'HOLES IN ONE', 'BIRDIES & EAGLES'])

// 'including 1 hole in one', when there are aces and other kinds too
export function includingAces({ birdies, eagles, aces }) {
  if (aces < 1 || birdies + eagles < 1) return null
  return `including ${aces} ${aces === 1 ? 'hole in one' : 'holes in one'}`
}

// The hole of the year (the first that applies)
export function holeOfYearLine(h) {
  if (!h) return null
  const atClub = h.clubShort ? ` at ${h.clubShort}` : ''
  if (h.kind === 'ace') return 'Hole in one'
  if (h.kind === 'eagle' && h.par - h.score >= 3) return `Albatross on a par ${h.par}`
  if (h.kind === 'eagle') return `Eagle on a par ${h.par}`
  if (h.si === 1) return h.clubShort ? `Birdie on the hardest hole${atClub}` : 'Birdie on the hardest hole on the course'
  if (Number.isInteger(h.si) && h.si >= 2 && h.si <= 6) {
    return h.clubShort
      ? `Birdie on the ${ordinal(h.si)}-hardest hole${atClub}`
      : `Birdie on the ${ordinal(h.si)}-hardest hole on the course`
  }
  if (Number.isFinite(h.yards)) return `Birdie on a ${h.yards}-yard par ${h.par}`
  return `Birdie on a par ${h.par}`
}

// A private hole of the year in the shared film: what it was, never its par
// (Privacy 3.6: a private round's birdies show by hole number only)
export function privateHoleLine(h) {
  if (!h) return null
  if (h.kind === 'ace') return 'Hole in one'
  if (h.kind === 'eagle') return h.albatross ? 'Albatross' : 'Eagle'
  return 'Birdie'
}

// 'HOLE 6 · PAPAGO' (or 'HOLE 6')
export const holeCapsLabel = (hole, clubShort) => (clubShort ? `HOLE ${hole} · ${clubShort.toUpperCase()}` : `HOLE ${hole}`)
export const parYardsLine = (par, yards) => `Par ${par}${Number.isFinite(yards) ? ` · ${yards} yards` : ''}`
export const moreCell = (n) => `+${n} more`
export const PARS_UNIT = 'pars'
export const PAR_UNIT = 'par'
export const mostParsLine = (k) => `Most in a round: ${k}`

export function captionBirdies({ n, unit, line }) {
  return `${formatCount(n)} ${unit}.${line ? ` ${line}.` : ''}`
}
export const captionPars = (p) => `${plural(p, 'par')}.`
export const captionBirdiesLite = (n) => `${plural(n, 'birdie')}.`

// ---- B5 Courses -------------------------------------------------------------------

export const coursesTitle = (n) => plural(n, 'course')

// 'In Arizona' / 'Across 3 states', plus ' · 1 abroad'
export function statesLine(states) {
  if (!states) return null
  let s = null
  if (states.count === 1 && states.onlyCode) s = `In ${stateName(states.onlyCode)}`
  else if (states.count >= 2) s = `Across ${states.count} states`
  if (s && states.abroad > 0) s = `${s} · ${states.abroad} abroad`
  return s
}

export const tileCount = (k) => plural(k, 'round')
export const oneHolesLine = (h, yards) => (Number.isFinite(yards) && yards > 0
  ? `${h} holes · ${formatCount(yards)} yards`
  : `${h} holes`)
export const oneCountLine = (k) => (k >= 2 ? `${formatCount(k)} rounds here` : null)

function statesPart(states) {
  if (!states) return ''
  if (states.count === 1 && states.onlyCode) return ` in ${stateName(states.onlyCode)}`
  if (states.count >= 2) return ` across ${states.count} states`
  return ''
}

export function captionCoursesTiles({ n, states, named }) {
  const list = (named || []).slice(0, 3).map((t) => `${t.name} (${t.k})`)
  return `${coursesTitle(n)}${statesPart(states)}${list.length ? `: ${list.join(', ')}` : ''}.`
}
export function captionCoursesOne({ title, stateCode, titleIsState, h, yards }) {
  const inState = stateCode && !titleIsState ? ` in ${stateName(stateCode)}` : ''
  if (!h) return `${title}${inState}.`
  const y = Number.isFinite(yards) && yards > 0 ? `, ${formatCount(yards)} yards` : ''
  return `${title}${inState}: ${h} holes${y}.`
}
export const captionCoursesLite = (n) => `${coursesTitle(n)}.`

// ---- Map --------------------------------------------------------------------------

export const replayCaption = (dayText, short) => `${dayText} · ${short}`
export const farthestLine = (from, to, miles) => `Farthest from ${from}: ${to}, ${formatCount(miles)} miles`
// The shared film's line: no club is the centre ("Farthest from X" reads as home)
export const farthestApartLine = (a, b, miles) => `Farthest apart: ${a} and ${b}, ${formatCount(miles)} miles`
export const within25Line = (k, of) => `${k} of them within 25 miles of ${of}`

// The map's end line, whole and in two parts (the map wraps it after the
// colon when it doesn't fit one line, so the miles are never cut off)
export function farthestParts(f) {
  if (f.apart) return [`Farthest apart:`, `${f.fromShort} and ${f.toShort}, ${formatCount(f.miles)} miles`]
  return [`Farthest from ${f.fromShort}:`, `${f.toShort}, ${formatCount(f.miles)} miles`]
}
export const farthestText = (f) => (f.apart ? farthestApartLine(f.fromShort, f.toShort, f.miles) : farthestLine(f.fromShort, f.toShort, f.miles))

export function captionMap({ states, farthest, within25 }) {
  let s = `A map of my courses${statesPart(states)}.`
  if (farthest) s += ` ${farthestText(farthest)}.`
  if (within25) s += ` ${within25Line(within25.k, within25.ofShort)}.`
  return s
}

// ---- B6 Handicap --------------------------------------------------------------------

export const UNIT_INDEX = 'handicap index'
// A first index that came this year. Not "my first Dogleg handicap": the big
// number is the index at the end of the year, and "my first Dogleg
// handicap: 19.0" read as the first one being 19.0 when it started at 26.0
// (final pass round 5)
export const UNIT_FIRST = 'my Dogleg handicap'

// The line under the big number. A rising index is stated neutrally.
export function handicapLine(h) {
  if (!h || !h.kind) return null
  if (h.kind === 'down') return `Down ${h.delta.toFixed(1)} since ${monthLong(h.sinceMonth)}`
  if (h.kind === 'up') return `From ${formatIndex(h.start)} in ${monthLong(h.sinceMonth)}`
  if (h.kind === 'first') return Number.isInteger(h.firstRounds) ? `Built from ${h.firstRounds} rounds` : null
  return 'Steady all season'
}
export const lowLabel = (low) => `Low ${formatIndex(low)}`
export const chartMonthLabel = (m) => (monthShort(m) || '').toUpperCase()

export function captionHandicap(h) {
  const end = formatIndex(h.end)
  if (h.kind === 'down') return `Handicap index ${end}, down ${h.delta.toFixed(1)} since ${monthLong(h.sinceMonth)}.`
  if (h.kind === 'up') return `Handicap index ${end}, from ${formatIndex(h.start)} in ${monthLong(h.sinceMonth)}.`
  if (h.kind === 'first') return `My Dogleg handicap: ${end}.`
  return `Handicap index ${end}, steady all season.`
}

// ---- B7 End card ----------------------------------------------------------------------

export const soFarLine = (year) => `So far in ${year}`
export const CTA_LINE = 'Make your own year in golf'
export const CELL = Object.freeze({
  BEST_ROUND: 'BEST ROUND',
  BEST_NINE: 'BEST NINE',
  MY_ROUND: 'MY ROUND',
  HOLES: 'HOLES',
  BIRDIES: 'BIRDIES',
  BIRDIE: 'BIRDIE',
  PARS: 'PARS',
  COURSES: 'COURSES',
  // (every kind, a first index too: "FIRST HANDICAP 19.0" read as the first
  // one being 19.0; final pass round 5)
  HANDICAP: 'HANDICAP',
  SHOTS: 'SHOTS',
  ROUNDS: 'ROUNDS',
  DOGLEG_SCORE: 'DOGLEG SCORE',
})
export const downArrow = (delta) => `↓${delta.toFixed(1)}`

// A counted cell's label while its number reads 1 on the way up ("1 HOLE",
// never "1 HOLES"); null for a label that has no singular (BIRDIES &
// EAGLES names two kinds, so that number fades in whole)
const CELL_ONE = Object.freeze({
  HOLES: 'HOLE', BIRDIES: 'BIRDIE', EAGLES: 'EAGLE', 'HOLES IN ONE': 'HOLE IN ONE', PARS: 'PAR', COURSES: 'COURSE', SHOTS: 'SHOT', ROUNDS: 'ROUND',
})
export const cellLabelOne = (label) => CELL_ONE[label] || null

// ---- My year in photos ----------------------------------------------------------

export const PHOTOS_TITLE = 'My year in photos'
// "My year in photos: 6 photos from my rounds, March to October. Best
// round: 81 on June 12." (the best round's line only when its photo is the
// big print; a one-month year names its month once)
export function captionPhotos(n, firstMonth, lastMonth, best = null) {
  const span = firstMonth && lastMonth
    ? (firstMonth === lastMonth ? `, in ${firstMonth}` : `, ${firstMonth} to ${lastMonth}`)
    : ''
  let s = `${PHOTOS_TITLE}: ${plural(n, 'photo')} from my rounds${span}.`
  if (best) s += ` ${best.label}: ${best.score}${best.dateLong ? ` on ${best.dateLong}` : ''}.`
  return s
}

export const captionEnd = (year, link) => `That's my ${year}. Make your own year in golf at ${link || SITE}.`
