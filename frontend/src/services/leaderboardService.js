import { supabase } from './supabase'
import { isMissingFunction } from './growthService'

// The weekly "Dogleg Cup": this week's board of you and the golfers you
// follow, ranked by best Dogleg Score (so a 25-handicap's career day beats a
// scratch golfer's ordinary round). The database side is get_weekly_cup in
// database/social_growth.sql (PART 7).
//
// That SQL is pasted into Supabase by hand, so the live database may not have
// the function yet. getWeeklyCup resolves to { data, error } and never
// throws; error.missing is true when the function doesn't exist yet, and the
// Feed's Cup card then simply doesn't show.

// The browser's own time zone name (e.g. "America/Chicago"), so "this week"
// runs Monday to Sunday where the golfer lives. null when the browser can't
// say; the database then uses New York.
export function browserTimeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof zone === 'string' && zone.length > 0 && zone.length <= 64 ? zone : null
  } catch {
    return null
  }
}

const text = (value) => (typeof value === 'string' && value.trim() ? value : null)

const numberOr = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

// One board row, cleaned up; null when it has no golfer, rank or score
export function normalizeCupRow(row) {
  if (!row || typeof row !== 'object' || !row.user_id) return null
  const rank = numberOr(row.rank, null)
  const bestScore = numberOr(row.best_score, null)
  if (rank === null || bestScore === null) return null
  return {
    rank,
    user_id: row.user_id,
    username: text(row.username),
    full_name: text(row.full_name),
    avatar_url: text(row.avatar_url),
    best_score: bestScore,
    rounds: Math.max(1, numberOr(row.rounds, 1)),
    round_id: row.round_id || null,
    short_code: text(row.short_code),
    course_name: text(row.course_name),
    club_name: text(row.club_name),
    total_score: numberOr(row.total_score, null),
    holes_played: numberOr(row.holes_played, null),
    is_me: row.is_me === true,
  }
}

// The RPC's reply in the same shape, with every field checked: leaders
// sorted by rank, numbers as numbers, and missing rows as null
export function normalizeWeeklyCup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const leaders = (Array.isArray(data.leaders) ? data.leaders : [])
    .map(normalizeCupRow)
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank)
  // "me" should always come with is_me set; make sure, so the card can
  // highlight it however the row arrived
  const me = normalizeCupRow(data.me)
  return {
    week_start: text(data.week_start),
    week_end: text(data.week_end),
    ends_at: text(data.ends_at),
    tz: text(data.tz),
    leaders,
    me: me ? { ...me, is_me: true } : null,
    field_size: Math.max(0, numberOr(data.field_size, 0)),
    players: Math.max(0, numberOr(data.players, leaders.length)),
    last_week: normalizeCupRow(data.last_week),
    // Your rounds this week with no Dogleg Score yet (a golfer's first
    // round only sets their baseline); 0 on an older database
    my_unscored: Math.max(0, numberOr(data.my_unscored, 0)),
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

export const leaderboardService = {
  // This week's Cup. timeZone defaults to the browser's own.
  // data: { week_start, week_end, ends_at, tz, leaders: [row], me: row | null,
  //         field_size, players, last_week: row | null } or null
  async getWeeklyCup({ timeZone = browserTimeZone() } = {}) {
    const args = timeZone ? { p_tz: timeZone } : {}
    try {
      const { data, error } = await supabase.rpc('get_weekly_cup', args)
      if (error) {
        const missing = isMissingFunction(error)
        if (!missing) console.error('get_weekly_cup failed:', error)
        return { data: null, error: describeError(error, missing) }
      }
      return { data: normalizeWeeklyCup(data), error: null }
    } catch (error) {
      console.error('get_weekly_cup failed:', error)
      return { data: null, error: describeError(error, false) }
    }
  },
}
