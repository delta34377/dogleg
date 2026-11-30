// A few rounds typed in at once: the signed-out handicap calculator
// (/handicap, pages/HandicapPage.js) and "Add your recent rounds" for
// golfers (/recent-rounds, components/RecentRounds.js). Plain functions,
// no React and no network (tests: handicapRounds.test.js).
//
// Each row of those forms is { key, course, teeId, tees, date, score }:
//   course  { course_id, course_name, club_name, city, state, num_holes,
//             total_par } from the course search, or null (autoCourse:
//             true when it was filled in from the round above)
//   teeId   the tee picked ('' = none yet); tees is that course's list
//   date    'YYYY-MM-DD' from the date box; score the text in the score box
//
// "Save these and keep it automatic" on the calculator carries the rounds
// over to sign-up: kept in this browser (localStorage, CARRY_KEY) AND in the
// account's sign-up details (carryOverSignupData, put there by
// AuthContext.signUp like the invite), so they survive confirming the email
// in another browser. After sign-in, "Add your recent rounds" opens with
// them filled in; nothing is saved until the golfer taps Save, and every
// value is checked again then (the browser and the sign-up details are both
// untrusted). A carried round played in the last 8 days isn't one of those:
// it is handed to Add Round, filled in, to post like any new round. Each
// round leaves both copies once it is saved, handed to Add Round or found
// already in the account; Clear removes them all, and so does the 30-day
// limit (the sign-up details' copy the next time the golfer opens Dogleg,
// staleCarryMetadata).

import { localDateString, parseScore } from './scoreValidation'

// ---- The forms -------------------------------------------------------------

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const START_ROWS = 3       // rows on a fresh form
export const MAX_ROUNDS = 20      // the most rows (and what the database accepts)
export const ROUNDS_FOR_INDEX = 3 // the World Handicap System minimum

// The scores the handicap rates (stats_layer.sql): an 18-hole total from 45
// to 160, a nine from 25 to 90. Anything else wouldn't count, so the forms
// ask for a score in this range.
export const RATED_SCORE = Object.freeze({
  18: Object.freeze({ min: 45, max: 160 }),
  9: Object.freeze({ min: 25, max: 90 }),
})

// Rounds from the last 12 months (the database allows a few days more)
export const DAYS_BACK = 365

// "Add your recent rounds" takes only rounds played at least 9 days before
// they're posted. Then every one is "entered after the fact" by the
// database's rule (social_growth.sql dogleg_round_backdated: played more
// than 7 days before the UTC date it was posted), so it notifies nobody and
// never takes a new golfer's Welcome Committee place, and it is also older
// than anything the Weekly Card scores at all (a round counts there only if
// posted within 8 days of play, posted_within_days in weekly_card.sql), so
// these rounds never earn card points. A round from the last 8 days is
// posted with Add Round instead.
export const RECENT_MIN_DAYS_AGO = 9

// 'YYYY-MM-DD' plus n days (n may be negative), by the calendar
export function addDays(ymd, n) {
  const [y, m, d] = String(ymd).split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + n))
  return date.toISOString().slice(0, 10)
}

export function earliestRoundDate(today = localDateString()) {
  return addDays(today, -DAYS_BACK)
}

// The latest date "Add your recent rounds" accepts. Counted from the earlier
// of the golfer's own date and the UTC date (the database's), so a round
// posted in the evening in Asia is still "entered after the fact" there.
export function latestRecentRoundDate(now = new Date()) {
  const local = localDateString(now)
  const utc = now.toISOString().slice(0, 10)
  return addDays(local < utc ? local : utc, -RECENT_MIN_DAYS_AGO)
}

// A round "Add your recent rounds" doesn't take: played in the last 8 days
// (after latestRecentRoundDate). The calculator takes it; once the golfer
// signs up it is posted with Add Round, like any new round.
export function isRecentlyPlayed(date, latest = latestRecentRoundDate()) {
  return typeof date === 'string' && DATE_PATTERN.test(date) && date > latest
}

// 9 on a nine-hole course, else 18
export const holesFor = (course) => (Number(course?.num_holes) === 9 ? 9 : 18)

let nextKey = 0
export function emptyRow() {
  nextKey += 1
  return { key: `row-${nextKey}`, course: null, teeId: '', tees: [], date: '', score: '' }
}

export function startRows(count = START_ROWS) {
  return Array.from({ length: count }, () => emptyRow())
}

// A row nobody has touched (skipped, not an error). A course filled in for
// the golfer from the round above (autoCourse, components/handicap/
// RoundRows.js) doesn't count as touched until a date or score goes in.
export function isBlankRow(row) {
  return (!row?.course || !!row?.autoCourse) && String(row?.score ?? '').trim() === '' && !row?.date
}

// What's wrong with one row, or null. mode 'recent' also refuses rounds
// from the last 8 days (see RECENT_MIN_DAYS_AGO).
export function rowError(row, { mode = 'estimate', today = localDateString(), latest = null } = {}) {
  if (!row?.course) return 'Pick the course.'
  if (!row.teeId) return 'Pick the tees you played.'
  const date = row.date
  if (!date || !DATE_PATTERN.test(date)) return 'Pick the date you played.'
  if (date > today) return "The date can't be in the future."
  if (date < earliestRoundDate(today)) return 'Only rounds from the last 12 months count here.'
  if (mode === 'recent' && date > (latest || latestRecentRoundDate())) {
    return 'Played in the last 8 days? Post it with Add Round instead.'
  }
  const score = parseScore(row.score)
  if (score === null) return 'Enter your score.'
  const holes = holesFor(row.course)
  const { min, max } = RATED_SCORE[holes]
  if (!Number.isInteger(score) || score < min || score > max) {
    return `${holes === 18 ? 'An' : 'A'} ${holes}-hole score from ${min} to ${max} counts toward a handicap.`
  }
  return null
}

// { errors: { [key]: message }, filled: rows to use } for a whole form.
// Blank rows are skipped.
export function checkRows(rows, options = {}) {
  const errors = {}
  const filled = []
  for (const row of rows || []) {
    if (isBlankRow(row)) continue
    const error = rowError(row, options)
    if (error) errors[row.key] = error
    filled.push(row)
  }
  return { errors, filled }
}

// The list get_handicap_estimate takes (handicap_page.sql)
export function toEstimateRounds(rows) {
  return rows.map((row) => ({
    tee_id: row.teeId,
    date: row.date,
    score: parseScore(row.score),
    holes: holesFor(row.course),
  }))
}

// The order "Add your recent rounds" saves rows in, and the estimate scores
// them in: oldest first, same-day rounds in form order
export function sortForSaving(rows) {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : a.i - b.i))
    .map(({ row }) => row)
}

// ---- Month rule -----------------------------------------------------------

// The welcome screen offers "Add your recent rounds" from December through
// February (northern winter: few golfers have a round to post this week),
// and always to a golfer who brings rounds from the calculator.
export const RECENT_ROUNDS_MONTHS = Object.freeze([12, 1, 2])

export function isRecentRoundsSeason(date = new Date()) {
  return RECENT_ROUNDS_MONTHS.includes(date.getMonth() + 1)
}

// ---- Carrying rounds over to sign-up --------------------------------------

export const CARRY_KEY = 'dogleg_handicap_rounds'
// The key in the account's sign-up details (user_metadata)
export const CARRY_METADATA_KEY = 'handicap_rounds'
// Rounds not saved within 30 days are forgotten
export const CARRY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000

// Course and tee ids are short text ids from the course import
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/

// The short form kept in the browser and the sign-up details:
// { c: course id, t: tee id, d: 'YYYY-MM-DD', s: score, h: 9 | 18 }
export function toCarryRounds(rows) {
  return (rows || [])
    .filter((row) => row?.course?.course_id && row.teeId)
    .slice(0, MAX_ROUNDS)
    .map((row) => ({
      c: String(row.course.course_id),
      t: String(row.teeId),
      d: row.date,
      s: parseScore(row.score),
      h: holesFor(row.course),
    }))
}

// Untrusted (localStorage or the sign-up details): keep only well-formed
// rounds, at most MAX_ROUNDS. The form checks them again before saving.
export function cleanCarryRounds(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const item of list.slice(0, MAX_ROUNDS)) {
    if (!item || typeof item !== 'object') continue
    const { c, t, d, s, h } = item
    if (typeof c !== 'string' || !ID_PATTERN.test(c)) continue
    if (typeof t !== 'string' || !ID_PATTERN.test(t)) continue
    if (typeof d !== 'string' || !DATE_PATTERN.test(d)) continue
    if (!Number.isInteger(s) || s < 1 || s > 200) continue
    out.push({ c, t, d, s, h: h === 9 ? 9 : 18 })
  }
  return out
}

export function saveCarryOver(rows, now = Date.now()) {
  const rounds = toCarryRounds(rows)
  if (rounds.length === 0) return false
  try {
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: now, rounds }))
    return true
  } catch {
    return false // storage blocked: the sign-up details still carry them
  }
}

export function clearCarryOver() {
  try {
    localStorage.removeItem(CARRY_KEY)
  } catch {
    // nothing saved
  }
}

// This browser's copy, cleaned: { savedAt, rounds }, or null
function readCarryEntry(now = Date.now()) {
  try {
    const raw = localStorage.getItem(CARRY_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw)
    const savedAt = Number(saved?.savedAt)
    if (!Number.isFinite(savedAt) || now - savedAt > CARRY_MAX_AGE_MS || savedAt - now > MAX_CLOCK_SKEW_MS) {
      clearCarryOver()
      return null
    }
    const rounds = cleanCarryRounds(saved.rounds)
    return rounds.length > 0 ? { savedAt, rounds } : null
  } catch {
    return null
  }
}

// This browser's carried rounds (cleaned), or []
export function readCarryOver(now = Date.now()) {
  return readCarryEntry(now)?.rounds || []
}

// For AuthContext.signUp: { handicap_rounds: [...] } when this browser
// carries rounds, else {}
export function carryOverSignupData(now = Date.now()) {
  const rounds = readCarryOver(now)
  return rounds.length > 0 ? { [CARRY_METADATA_KEY]: rounds } : {}
}

function accountIsFresh(user, now) {
  const created = new Date(user?.created_at || NaN).getTime()
  return Number.isFinite(created) && now - created <= CARRY_MAX_AGE_MS
}

// The rounds waiting for this golfer, from one of the two copies: the
// sign-up details' (used only while the account is under 30 days old) or
// this browser's, whichever is newer. The sign-up details' copy dates from
// sign-up; a browser copy saved after the account was made (the calculator
// used again while signed in) is newer.
export function pendingCarryRounds(user, now = Date.now()) {
  const fromAccount = user && accountIsFresh(user, now) ? cleanCarryRounds(user.user_metadata?.[CARRY_METADATA_KEY]) : []
  const browser = readCarryEntry(now)
  const created = new Date(user?.created_at || NaN).getTime()
  const browserNewer = browser && (!Number.isFinite(created) || browser.savedAt > created)
  if (fromAccount.length > 0 && !browserNewer) return { rounds: fromAccount, from: 'account' }
  if (browser) return { rounds: browser.rounds, from: 'browser' }
  return { rounds: [], from: null }
}

// The same carried round (course, tees, date, score, holes)
export const sameCarryRound = (a, b) =>
  !!a && !!b && a.c === b.c && a.t === b.t && a.d === b.d && a.s === b.s && a.h === b.h

// list without these rounds (each one removes one copy, so a round typed
// in twice is removed once per time it is named)
export function withoutCarryRounds(list, remove) {
  const rest = [...(list || [])]
  for (const item of remove || []) {
    const at = rest.findIndex((r) => sameCarryRound(r, item))
    if (at >= 0) rest.splice(at, 1)
  }
  return rest
}

// Take these rounds out of this browser's copy (keeping when it was saved;
// the whole copy goes once it is empty). remove 'all' empties it.
export function removeFromBrowserCarry(remove, now = Date.now()) {
  const entry = readCarryEntry(now)
  if (!entry) return
  const rest = remove === 'all' ? [] : withoutCarryRounds(entry.rounds, remove)
  if (rest.length === entry.rounds.length) return
  if (rest.length === 0) {
    clearCarryOver()
    return
  }
  try {
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: entry.savedAt, rounds: rest }))
  } catch {
    // storage blocked
  }
}

// What the sign-up details' copy becomes without these rounds, for
// supabase.auth.updateUser({ data: { handicap_rounds: ... } }): the rest,
// or null when none are left; undefined when there is nothing to change.
// remove 'all' empties it.
export function accountCarryWithout(user, remove) {
  const raw = user?.user_metadata?.[CARRY_METADATA_KEY]
  if (raw === undefined || raw === null) return undefined
  const kept = cleanCarryRounds(raw)
  const rest = remove === 'all' ? [] : withoutCarryRounds(kept, remove)
  if (Array.isArray(raw) && rest.length === raw.length && rest.length === kept.length) return undefined
  return rest.length > 0 ? rest : null
}

// The sign-up details' copy is past the 30 days (the account is older than
// that), so nothing reads it any more: AuthContext removes it
export function staleCarryMetadata(user, now = Date.now()) {
  const raw = user?.user_metadata?.[CARRY_METADATA_KEY]
  return raw !== undefined && raw !== null && !accountIsFresh(user, now)
}
