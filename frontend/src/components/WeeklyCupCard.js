import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { loadWeeklyCup, useWeeklyCup } from '../services/weeklyStore'
import { getDoglegTier } from './DoglegScoreChip'
import { getInitials } from '../utils/avatarUtils'
import { getDisplayName } from '../utils/courseNameUtils'
import { trackEvent } from '../utils/track'

// "🏆 This week's Dogleg Cup": a small weekly leaderboard of you and the
// golfers you follow. The best Dogleg Score of the week wins, and the Dogleg
// Score measures a round against your own usual golf, so a 20-handicap's
// good day beats a scratch golfer's ordinary one. That gives everyone a
// reason to post this week's rounds, and a reason to look at (and comment
// on) the round that's leading.
//
// Shows the top 5 (you highlighted, and your own row added at the bottom if
// you're further down), last week's winner, and one line on where you stand.
// Following nobody: a nudge to find golfers instead. Nobody has played yet:
// "Post one and take the lead".
//
// Where it shows: in full inside the "This week" sheet (mode="sheet",
// components/WeeklySheet.js: always open, no collapse), under the weekly
// card. The Feed itself only has a one-line summary of it, on its "This
// week" card (ThisWeekCard.js, using cupFeedParts below). mode="feed" (the
// default) is the card that used to sit at the top of the Feed: nothing
// draws it there any more, but it still works, collapsible as before (its
// weekly_cup_toggle event can't fire now). In the sheet every link and
// button is at least 32px tall (a phone's bottom sheet).
//
// Data: the shared copy of this week's board (services/weeklyStore.js,
// leaderboardService.getWeeklyCup, get_weekly_cup in
// database/social_growth.sql). The sheet reads it again each time it opens;
// the "This week" card reads it when it first shows and whenever the Feed
// refreshes (a re-tap of the Feed tab, coming back from another page, e.g.
// after posting a round), and so does the feed mode here (refreshKey). The
// card renders nothing while the database doesn't have the function yet, or
// if the first read fails. A failed refresh keeps the board already there.
//
// Collapsing it (feed mode only) is remembered in this browser only
// (localStorage, per user):
//   dogleg_weekly_cup_collapsed:<userId>  '1' while it's collapsed

export const TOP_ROWS = 5
export const FAIRNESS_LINE = 'Best Dogleg Score wins, so every handicap has a shot.'
const DAY_MS = 24 * 60 * 60 * 1000

export const cupCollapsedKey = (userId) => `dogleg_weekly_cup_collapsed:${userId}`

export function readCupCollapsed(userId) {
  if (!userId) return false
  try {
    return localStorage.getItem(cupCollapsedKey(userId)) === '1'
  } catch {
    return false
  }
}

function writeCupCollapsed(userId, collapsed) {
  if (!userId) return
  try {
    if (collapsed) localStorage.setItem(cupCollapsedKey(userId), '1')
    else localStorage.removeItem(cupCollapsedKey(userId))
  } catch {
    // Storage blocked (private mode): it just opens again after a reload
  }
}

// "ends tonight" / "ends tomorrow" / "ends Sunday", in the browser's own time
// zone. endsAt is when the next week starts (Monday 00:00), so the week's
// last moment is just before it.
export function cupEndsLabel(endsAt, now = new Date()) {
  const end = new Date(endsAt || NaN).getTime()
  if (!Number.isFinite(end)) return 'ends Sunday'
  if (end <= now.getTime()) return 'final results'
  const last = new Date(end - 1)
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  // (rounded: a day with a clock change is 23 or 25 hours long)
  const days = Math.round((startOfDay(last) - startOfDay(now)) / DAY_MS)
  if (days <= 0) return 'ends tonight'
  if (days === 1) return 'ends tomorrow'
  return `ends ${last.toLocaleDateString('en-US', { weekday: 'long' })}`
}

// 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st
export function ordinal(n) {
  const v = Math.abs(Math.trunc(Number(n) || 0))
  const lastTwo = v % 100
  if (lastTwo >= 11 && lastTwo <= 13) return `${v}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[v % 10] || 'th'
  return `${v}${suffix}`
}

export const formatCupScore = (score) => `${Number(score).toFixed(1)}/10`

// How a golfer shows on the board: "You", their name, or @username
export function cupName(row) {
  if (!row) return 'Golfer'
  if (row.is_me) return 'You'
  return row.full_name?.trim() || (row.username ? `@${row.username}` : 'Golfer')
}

// The rows to show: the top 5, then your own row when you're further down
// (with a gap before it). { rows, mine } where mine is null or your row.
export function cupBoard(cup, top = TOP_ROWS) {
  const leaders = Array.isArray(cup?.leaders) ? cup.leaders : []
  const rows = leaders.slice(0, top)
  const me = cup?.me || leaders.find((row) => row.is_me) || null
  const mine = me && !rows.some((row) => row.user_id === me.user_id) ? { ...me, is_me: true } : null
  return { rows, mine }
}

// "Last week: @sam won with 8.4 🏆" (or "you won"), or null
export function lastWeekLine(row) {
  if (!row) return null
  const who = row.is_me ? 'you' : (row.username ? `@${row.username}` : cupName(row))
  return `Last week: ${who} won with ${Number(row.best_score).toFixed(1)} 🏆`
}

// A golfer's first rounds set their baseline (no Dogleg Score yet), so they
// can't place on the board: say so instead of "post a round"
export const FIRST_ROUND_LINE = 'Your first round sets your baseline. Your next one counts for the Cup.'

// One line on where you stand this week, or null
export function standingLine(cup) {
  if (!cup || cup.players === 0) return null
  const leader = cup.leaders?.[0]
  const me = cup.me
  if (!me) return cup.my_unscored > 0 ? FIRST_ROUND_LINE : 'Post a round this week to get on the board.'
  if (me.rank === 1) {
    return cup.players > 1 ? "You're leading the Cup. Hold on to it." : "You're the only one on the board so far."
  }
  const gap = leader ? Math.round((leader.best_score - me.best_score) * 10) / 10 : 0
  return gap > 0
    ? `You're ${ordinal(me.rank)}, ${gap.toFixed(1)} off the lead. One good round could do it.`
    : `You're ${ordinal(me.rank)}, level with the leader on score.`
}

// The one line under the title while the card is collapsed
export function collapsedSummary(cup) {
  if (!cup) return ''
  if (cup.field_size === 0) return 'Follow a few golfers to get a game going'
  if (cup.players === 0) return 'No rounds yet this week'
  if (cup.me) return `You're ${ordinal(cup.me.rank)} of ${cup.players}`
  const leader = cup.leaders?.[0]
  return leader ? `${cupName(leader)} leads with ${formatCupScore(leader.best_score)}` : ''
}

// The Cup in one line, after "🏆 Dogleg Cup: " on the Feed's "This week"
// card, in three parts so the leader's name can be cut short on its own
// (a username can be 20 letters) while "leads" always shows:
//   { before: "you're 3rd · ", name: '@mike', after: ' leads' }
//   { before: '', name: '@sam', after: ' leads with 8.4/10' }
//   { before: 'no rounds yet this week', name: null, after: '' }
// (the empty-state lines are short enough for one line on a 360px phone)
export function cupFeedParts(cup) {
  const plain = (before) => ({ before, name: null, after: '' })
  if (!cup) return plain('')
  if (cup.field_size === 0) return plain('follow a few golfers to play')
  if (cup.players === 0) {
    const line = collapsedSummary(cup)
    return plain(line.charAt(0).toLowerCase() + line.slice(1))
  }
  const leader = cup.leaders?.[0]
  const leaderName = leader ? (leader.username ? `@${leader.username}` : cupName(leader)) : null
  if (cup.me) {
    if (cup.me.rank === 1) return plain(cup.players > 1 ? `you're leading · ${cup.players} playing` : "you're the only one on the board")
    return leaderName
      ? { before: `you're ${ordinal(cup.me.rank)} · `, name: leaderName, after: ' leads' }
      : plain(`you're ${ordinal(cup.me.rank)} of ${cup.players}`)
  }
  return leader ? { before: '', name: leaderName, after: ` leads with ${formatCupScore(leader.best_score)}` } : plain('')
}

// The same line as one string: "you're 3rd · @mike leads"
export function cupFeedLine(cup) {
  const { before, name, after } = cupFeedParts(cup)
  return `${before}${name || ''}${after}`
}

export const roundPath = (row) => {
  const id = row?.short_code || row?.round_id
  return id ? `/rounds/${encodeURIComponent(id)}` : null
}

function Avatar({ row }) {
  if (row.avatar_url) {
    return <img src={row.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover flex-shrink-0" />
  }
  return (
    <span className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0" aria-hidden="true">
      <span className="text-green-700 font-semibold text-xs">{getInitials(row)}</span>
    </span>
  )
}

function CupRow({ row, onOpen }) {
  const path = roundPath(row)
  const name = cupName(row)
  const tier = getDoglegTier(row.best_score)
  const place = row.course_name || row.club_name
    ? getDisplayName({ course_name: row.course_name, club_name: row.club_name })
    : null
  const roundsText = `${row.rounds} ${row.rounds === 1 ? 'round' : 'rounds'}`
  const detail = place && place !== 'Unknown Course' ? `${roundsText} · ${place}` : roundsText

  const body = (
    <>
      <span
        className={`w-5 text-center text-sm font-bold tabular-nums flex-shrink-0 ${row.rank <= 3 ? 'text-amber-600' : 'text-gray-400'}`}
      >
        {row.rank}
      </span>
      <Avatar row={row} />
      <span className="flex-1 min-w-0">
        <span className={`block text-sm truncate ${row.is_me ? 'font-semibold text-gray-900' : 'font-medium text-gray-900'}`}>
          {name}
        </span>
        <span className="block text-xs text-gray-500 truncate">{detail}</span>
      </span>
      <span className={`flex-shrink-0 text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${tier.chip}`}>
        {formatCupScore(row.best_score)}
      </span>
    </>
  )

  const rowClass = `flex items-center gap-3 px-2 py-2 rounded-lg ${row.is_me ? 'bg-green-50' : ''}`
  const label = `${ordinal(row.rank)}: ${row.is_me ? 'you' : name}, best ${formatCupScore(row.best_score)}, ${roundsText}. Open the round`

  return (
    <li>
      {path ? (
        <Link
          to={path}
          onClick={() => onOpen(row)}
          aria-label={label}
          className={`${rowClass} ${row.is_me ? 'hover:bg-green-100' : 'hover:bg-gray-50'}`}
        >
          {body}
        </Link>
      ) : (
        <div className={rowClass}>{body}</div>
      )}
    </li>
  )
}

const Chevron = ({ open }) => (
  <svg
    className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
  </svg>
)

const ctaClass = 'inline-block px-4 py-2 text-sm font-medium text-white bg-green-600 rounded-lg hover:bg-green-700'

// mode: 'feed' (collapsible, re-reads on refreshKey) or 'sheet' (inside the
// "This week" sheet: always open, reads the board again when it opens)
function WeeklyCupCard({ mode = 'feed', refreshKey = 0 }) {
  const sheet = mode === 'sheet'
  const { user } = useAuth()
  const userId = user?.id || null
  const { status, cup: data } = useWeeklyCup(userId)
  const [collapsedChoice, setCollapsed] = useState(() => readCupCollapsed(userId))
  const collapsed = !sheet && collapsedChoice
  const titleId = useId()
  const bodyId = useId()
  const Heading = sheet ? 'h3' : 'h2'

  // A different account signed in on this browser: its own collapsed choice
  const userIdRef = useRef(userId)
  useEffect(() => {
    if (userIdRef.current === userId) return
    userIdRef.current = userId
    setCollapsed(readCupCollapsed(userId))
  }, [userId])

  // Feed mode: the first read, and again on every Feed refresh. The sheet:
  // a fresh board each time it opens (the one already there shows meanwhile).
  useEffect(() => {
    if (!userId) return
    loadWeeklyCup(userId, sheet ? { force: true } : { key: refreshKey })
  }, [userId, refreshKey, sheet])

  if (status !== 'ready' || !data) return null

  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    writeCupCollapsed(userId, next)
    trackEvent('weekly_cup_toggle', { collapsed: next })
  }

  const openRound = (row) => trackEvent('weekly_cup_open_round', { rank: row.rank, is_me: !!row.is_me })

  const noField = data.field_size === 0
  const noRounds = !noField && data.players === 0
  const { rows, mine } = cupBoard(data)
  const standing = standingLine(data)
  const lastWeek = noField ? null : data.last_week
  const lastWeekPath = roundPath(lastWeek)

  return (
    <section
      className={sheet
        ? 'px-4 pt-3 pb-4 border-t border-gray-100'
        : 'mb-3 sm:mb-4 bg-white rounded-xl shadow-sm border border-gray-100 p-3 sm:p-4'}
      aria-labelledby={titleId}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading id={titleId} className="text-sm font-semibold text-gray-900">
            <span aria-hidden="true">🏆 </span>This week's Dogleg Cup
            <span className="font-normal text-gray-500"> · {cupEndsLabel(data.ends_at)}</span>
          </Heading>
          {/* (the fairness line may wrap on a small phone; it's the point) */}
          <p className={`text-xs text-gray-500 mt-0.5 ${collapsed ? 'truncate' : ''}`}>
            {collapsed ? collapsedSummary(data) : FAIRNESS_LINE}
          </p>
        </div>
        {!sheet && (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            aria-controls={collapsed ? undefined : bodyId}
            aria-label={collapsed ? "Show this week's Dogleg Cup" : "Hide this week's Dogleg Cup"}
            className="-mr-1 -mt-1 p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 flex-shrink-0"
          >
            <Chevron open={!collapsed} />
          </button>
        )}
      </div>

      {!collapsed && (
        <div id={bodyId}>
          {noField && (
            // A Cup of one is easy to win and no fun: point them at golfers
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-700">
                It's you against the golfers you follow. Follow a few to get a game going.
              </p>
              <Link
                to="/search-users"
                onClick={() => trackEvent('weekly_cup_cta', { action: 'find_golfers' })}
                className={`${ctaClass} flex-shrink-0`}
              >
                Find golfers
              </Link>
            </div>
          )}

          {noRounds && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-700">
                {data.my_unscored > 0 ? FIRST_ROUND_LINE : 'No rounds yet this week. Post one and take the lead.'}
              </p>
              <Link
                to="/add"
                onClick={() => trackEvent('weekly_cup_cta', { action: 'add_round', from: 'empty' })}
                className={`${ctaClass} flex-shrink-0`}
              >
                Add Round
              </Link>
            </div>
          )}

          {!noField && !noRounds && (
            <>
              <ol className="mt-2 -mx-1" aria-label="This week's leaders">
                {rows.map((row) => <CupRow key={row.user_id} row={row} onOpen={openRound} />)}
                {mine && (
                  <>
                    <li aria-hidden="true" className="px-2 text-center text-gray-300 text-sm leading-3 select-none">···</li>
                    <CupRow row={mine} onOpen={openRound} />
                  </>
                )}
              </ol>
              {standing && (
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-xs text-gray-600">{standing}</p>
                  {!data.me && (
                    <Link
                      to="/add"
                      onClick={() => trackEvent('weekly_cup_cta', { action: 'add_round', from: 'board' })}
                      className="flex-shrink-0 inline-flex items-center min-h-[32px] px-3 py-1.5 text-xs font-medium text-green-700 bg-green-50 rounded-lg hover:bg-green-100"
                    >
                      Add Round
                    </Link>
                  )}
                </div>
              )}
            </>
          )}

          {lastWeek && (
            <p className={`mt-2 border-t border-gray-100 text-xs text-gray-500 ${lastWeekPath ? 'pt-0.5' : 'pt-2'}`}>
              {lastWeekPath ? (
                <Link
                  to={lastWeekPath}
                  onClick={() => trackEvent('weekly_cup_open_round', { rank: 1, is_me: !!lastWeek.is_me, last_week: true })}
                  className="inline-flex items-center min-h-[32px] hover:text-green-700 hover:underline"
                >
                  {lastWeekLine(lastWeek)}
                </Link>
              ) : lastWeekLine(lastWeek)}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

export default WeeklyCupCard
