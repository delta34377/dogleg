import { supabase } from './supabase'
import { isMissingFunction } from './growthService'

// "Your 2026 on Dogleg": the year-in-review story at /recap
// (components/YearRecap.js) and the Feed banner that points to it.
//
// The numbers come from get_year_recap in database/social_growth.sql (part
// 8). It only ever reads the signed-in golfer's own year, so there is no
// user id to pass. That SQL is pasted into Supabase by hand, so for a while
// the live database may not have it: getYearRecap never throws, and
// error.missing is true when the function isn't there yet, so the page can
// say "almost ready" instead of "something broke".
//
// The year film (v2) loads get_year_wrap through recap/wrapService.js, in
// the lazy /recap chunk, and falls back to getYearRecap below. This file is
// in the main bundle (Feed and Profile import it): keep it small. The Feed
// banner's checkRecapReady stays on get_year_recap.

// The story is promoted from 1 December to 15 January
const SEASON_LAST_JANUARY_DAY = 15

// Which year's story to show on this date: last year's during January
// (people are still sharing it), otherwise this year's
export function recapYearFor(date = new Date()) {
  const year = date.getFullYear()
  return date.getMonth() === 0 ? year - 1 : year
}

// Is the Feed banner on? 1 December to 15 January, on the phone's own clock
export function isRecapSeason(date = new Date()) {
  const month = date.getMonth()
  return month === 11 || (month === 0 && date.getDate() <= SEASON_LAST_JANUARY_DAY)
}

// Today on New York's calendar, as a local date at noon: the clock the
// link preview of /j/<username>/r goes by (api/_lib/invitePreview.js), so
// the film landing and the preview a friend saw agree on the season, on any
// phone. The phone's own date when Intl can't say. (The Feed banner keeps
// the phone's clock: it is the golfer's own day.)
export function newYorkDay(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric',
    }).formatToParts(now)
    const get = (type) => Number(parts.find((p) => p.type === type)?.value)
    const [y, m, d] = [get('year'), get('month'), get('day')]
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d)) return new Date(y, m - 1, d, 12)
  } catch {
    // no time zone data: the phone's date
  }
  return now
}

// A year someone typed into /recap?year=..., or null if it isn't one we can
// show (the database answers for 2000 up to this year)
export function parseRecapYear(value, now = new Date()) {
  if (value === null || value === undefined || !/^\d{4}$/.test(String(value))) return null
  const year = Number(value)
  return year >= 2000 && year <= now.getFullYear() ? year : null
}

// ---- The banner's "hide" choice --------------------------------------
// Remembered in this browser only, per year, so next December's banner
// shows again. Storage can be missing or throw (private browsing), which
// just means the banner shows.

export const RECAP_BANNER_KEY = 'dogleg_recap_banner_hidden'

export function isRecapBannerHidden(year) {
  try {
    return localStorage.getItem(RECAP_BANNER_KEY) === String(year)
  } catch {
    return false
  }
}

export function hideRecapBanner(year) {
  try {
    localStorage.setItem(RECAP_BANNER_KEY, String(year))
  } catch {
    // storage unavailable: it hides until the Feed reloads
  }
}

// ---- The data ---------------------------------------------------------

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
const toCount = (value) => toNumber(value) ?? 0
const toObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : null)
const toText = (value) => (typeof value === 'string' && value.trim() ? value : null)

// The database's answer in a shape the page can trust: counts are numbers
// (0 when missing), highlights are an object or null, lists are lists.
// Golfers without a username can't be shown, so they become null.
export function normalizeRecap(raw, fallbackYear = null) {
  const r = toObject(raw) || {}
  const handicap = toObject(r.handicap) || {}
  const months = Array.isArray(r.rounds_by_month) ? r.rounds_by_month.map(toCount) : []
  const fan = toObject(r.biggest_fan)
  const partner = toObject(r.top_partner)

  return {
    year: toNumber(r.year) ?? fallbackYear,
    through: toText(r.through),
    complete: r.complete === true,
    rounds: toCount(r.rounds),
    rounds_18: toCount(r.rounds_18),
    rounds_9: toCount(r.rounds_9),
    holes: toCount(r.holes),
    strokes: toCount(r.strokes),
    courses: toCount(r.courses),
    avg_score_18: toNumber(r.avg_score_18),
    avg_dogleg_score: toNumber(r.avg_dogleg_score),
    most_played_course: toObject(r.most_played_course),
    best_round: toObject(r.best_round) && toNumber(r.best_round.total_score) !== null ? r.best_round : null,
    best_dogleg_round: toObject(r.best_dogleg_round) && toNumber(r.best_dogleg_round.dogleg_score) !== null
      ? r.best_dogleg_round : null,
    handicap: {
      start: toNumber(handicap.start),
      end: toNumber(handicap.end),
      change: toNumber(handicap.change),
    },
    birdies: toCount(r.birdies),
    eagles: toCount(r.eagles),
    aces: toCount(r.aces),
    pars: toCount(r.pars),
    holes_with_scores: toCount(r.holes_with_scores),
    most_birdies_in_a_round: toNumber(r.most_birdies_in_a_round),
    achievements: Array.isArray(r.achievements)
      ? r.achievements.filter((a) => a && toText(a.label)).map((a) => ({ ...a, count: toCount(a.count) || 1 }))
      : [],
    achievements_count: toCount(r.achievements_count),
    reactions_received: toCount(r.reactions_received),
    comments_received: toCount(r.comments_received),
    fans: toCount(r.fans),
    biggest_fan: fan && toText(fan.username) ? fan : null,
    top_partner: partner && (toText(partner.username) || toText(partner.name)) ? partner : null,
    reactions_given: toCount(r.reactions_given),
    comments_given: toCount(r.comments_given),
    golfers_invited: toCount(r.golfers_invited),
    rounds_by_month: months.length === 12 ? months : Array(12).fill(0),
    busiest_month: toNumber(r.busiest_month),
    longest_streak_weeks: toCount(r.longest_streak_weeks),
    first_round_on: toText(r.first_round_on),
    last_round_on: toText(r.last_round_on),
  }
}

// A plain copy of a Supabase error (its message may not be enumerable)
function describeError(error, missing) {
  return {
    message: String(error?.message || error || 'Unknown error'),
    code: error?.code ?? null,
    status: error?.status ?? null,
    missing,
  }
}

export const recapService = {
  // The signed-in golfer's year: { data: normalizeRecap(...) } or
  // { data: null, error: { message, code, missing } }
  async getYearRecap(year) {
    const args = Number.isInteger(year) ? { p_year: year } : {}
    try {
      const { data, error } = await supabase.rpc('get_year_recap', args)
      if (error) {
        const missing = isMissingFunction(error)
        if (!missing) console.error('get_year_recap failed:', error)
        return { data: null, error: describeError(error, missing) }
      }
      if (!toObject(data)) {
        return { data: null, error: describeError(new Error('The year in review came back empty'), false) }
      }
      return { data: normalizeRecap(data, Number.isInteger(year) ? year : null), error: null }
    } catch (error) {
      console.error('get_year_recap failed:', error)
      return { data: null, error: describeError(error, false) }
    }
  },
}

// ---- Is the story ready? (for the Feed banner) -------------------------
// The banner says "Your 2026 on Dogleg is ready", so it only shows once the
// database really has get_year_recap (the app ships before that SQL is
// pasted) and the year has at least one round in it. The answer is kept for
// the rest of the page load: the Feed mounts the banner more than once, and
// this is a whole-year query. A failed request isn't kept, so the next
// mount asks again; nor is "no rounds in the year yet": a new golfer who
// opened the Feed before saving their first rounds (from a friend's film)
// then got no banner until the app was loaded again (final pass round 3).

const readyChecks = new Map()

export function checkRecapReady(userId, year) {
  const key = `${userId || ''}:${year}`
  if (!readyChecks.has(key)) {
    const check = recapService.getYearRecap(year).then(({ data, error }) => {
      const ready = !!data && data.rounds > 0
      if (error ? !error.missing : !ready) readyChecks.delete(key)
      return ready
    })
    readyChecks.set(key, check)
  }
  return readyChecks.get(key)
}

// For the tests: forget the answers
export function resetRecapReadyChecks() {
  readyChecks.clear()
}

// ---- Words --------------------------------------------------------------

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// 1234 -> "1,234"
export const formatCount = (n) => Number(n || 0).toLocaleString('en-US')
