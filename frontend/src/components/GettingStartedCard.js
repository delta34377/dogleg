import { useCallback, useEffect, useRef, useState } from 'react'
import { inviteSharedKey, markInviteShared } from '../utils/invite'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { growthService } from '../services/growthService'
import InviteButton from './InviteButton'
import { trackEvent } from '../utils/track'

// "Getting started · 2 of 6": a checklist at the top of the Feed for new
// accounts (under 30 days old), until it's done or they hide it.
//   Pick a username (already ticked: a head start makes people finish),
//   add a profile photo, follow 5 golfers, post a first round, invite a
//   friend, comment on a friend's round.
// Each of those is what turns a new sign-up into someone who comes back:
// a feed with friends in it, and a friend who sees them.
//
// The progress comes from a few cheap count queries, read when the card
// first shows and again whenever the Feed refreshes (Feed passes a new
// refreshKey) or a follow changes ('feedRefresh' event). Everything else is
// remembered in this browser only (localStorage, per user):
//   dogleg_getting_started:<userId>  'dismissed' (the ×) or 'done'
//   dogleg_invite_shared:<userId>    '1' once they've shared their invite link
// When every step is done it says "You're all set 🎉" once, then hides for
// good (on the next Feed refresh, or the ×).

export const GETTING_STARTED_WINDOW_DAYS = 30
export const FOLLOW_GOAL = 5
const DAY_MS = 24 * 60 * 60 * 1000
// Follows often come in a burst (following several golfers in a row): one
// re-read after the burst, not one per tap
const REFRESH_DEBOUNCE_MS = 500
// Enough of their recent comments to find one on someone else's round
const COMMENTS_TO_CHECK = 50

export const gettingStartedKey = (userId) => `dogleg_getting_started:${userId}`

// Announced (on window, detail: { userId, state }) when the card stores
// 'dismissed' or 'done', so the Feed's "This week" card, which stays hidden
// while this checklist is up, shows straight away rather than at the next
// Feed re-render. (Writing localStorage in this tab fires no event of its
// own.)
export const GETTING_STARTED_EVENT = 'dogleg:getting-started'

function readStorage(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage blocked (private mode): the card just forgets after a reload
  }
}

// null (show it), 'dismissed' or 'done'
export function readGettingStartedState(userId) {
  if (!userId) return null
  const value = readStorage(gettingStartedKey(userId))
  return value === 'dismissed' || value === 'done' ? value : null
}

// Store 'dismissed' or 'done', and tell the rest of the Feed
function storeGettingStartedState(userId, state) {
  writeStorage(gettingStartedKey(userId), state)
  try {
    window.dispatchEvent(new CustomEvent(GETTING_STARTED_EVENT, { detail: { userId, state } }))
  } catch {
    // no window (never in the browser)
  }
}

// Every InviteButton calls markInviteShared after a share (utils/invite.js);
// re-exported here for the callers and tests that import it from this card
export { inviteSharedKey, markInviteShared }

export function hasSharedInvite(userId) {
  return !!userId && readStorage(inviteSharedKey(userId)) === '1'
}

// Is this account young enough to see the card?
export function isNewAccount(user, now = Date.now()) {
  const created = new Date(user?.created_at || NaN).getTime()
  if (!user?.id || !Number.isFinite(created)) return false
  // A clock a little ahead of the server still counts as new
  return now - created <= GETTING_STARTED_WINDOW_DAYS * DAY_MS && created - now <= DAY_MS
}

// ---- Reading the progress ----------------------------------------------
// Each count is a number, or null when it couldn't be read (that step then
// just shows as not done yet). None of these ever throw.

async function headCount(query) {
  try {
    const { count, error } = await query
    if (error) return null
    return Number.isFinite(count) ? count : 0
  } catch {
    return null
  }
}

const countFollows = (userId) => headCount(
  supabase.from('follows')
    .select('follower_id', { count: 'exact', head: true })
    .eq('follower_id', userId)
)

const countRounds = (userId) => headCount(
  supabase.from('rounds')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .not('is_deleted', 'is', true)
)

// Comments they wrote on someone else's round: their recent comments' rounds,
// then how many of those belong to someone else. (Other people's private
// rounds can't be read, so they don't count; that's fine.)
async function countFriendComments(userId) {
  try {
    const { data, error } = await supabase.from('comments')
      .select('round_id')
      .eq('user_id', userId)
      .not('is_deleted', 'is', true)
      .order('created_at', { ascending: false })
      .limit(COMMENTS_TO_CHECK)
    if (error) return null
    const roundIds = [...new Set((data || []).map((c) => c.round_id).filter(Boolean))]
    if (roundIds.length === 0) return 0
    return headCount(
      supabase.from('rounds')
        .select('id', { count: 'exact', head: true })
        .in('id', roundIds)
        .neq('user_id', userId)
    )
  } catch {
    return null
  }
}

async function countReferrals() {
  const { data, error } = await growthService.getReferralStats()
  if (error || !data) return null
  return data.count
}

// { follows, rounds, friendComments, referrals }
export async function loadGettingStartedCounts(userId) {
  const [follows, rounds, friendComments, referrals] = await Promise.all([
    countFollows(userId),
    countRounds(userId),
    countFriendComments(userId),
    countReferrals(),
  ])
  return { follows, rounds, friendComments, referrals }
}

// The checklist, in order
export function buildSteps({ profile, counts, inviteShared }) {
  const follows = counts?.follows || 0
  return [
    { key: 'username', label: 'Pick a username', done: true },
    { key: 'photo', label: 'Add a profile photo', to: '/profile', done: !!profile?.avatar_url },
    {
      key: 'follow',
      label: `Follow ${FOLLOW_GOAL} golfers`,
      to: '/search-users',
      done: follows >= FOLLOW_GOAL,
      progress: follows > 0 && follows < FOLLOW_GOAL ? `${follows}/${FOLLOW_GOAL}` : null,
    },
    { key: 'round', label: 'Post your first round', to: '/add', done: (counts?.rounds || 0) > 0 },
    { key: 'invite', label: 'Invite a friend', done: (counts?.referrals || 0) > 0 || !!inviteShared },
    { key: 'comment', label: "Comment on a friend's round", to: '/', done: (counts?.friendComments || 0) > 0 },
  ]
}

function StepMark({ done }) {
  if (done) {
    return (
      <span className="flex-shrink-0 w-5 h-5 rounded-full bg-green-600 text-white flex items-center justify-center" aria-hidden="true">
        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
        </svg>
      </span>
    )
  }
  return <span className="flex-shrink-0 w-5 h-5 rounded-full border-2 border-gray-300" aria-hidden="true" />
}

const Chevron = () => (
  <svg className="w-4 h-4 text-gray-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
  </svg>
)

const CloseButton = ({ onClick, label }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className="-mr-1 -mt-1 p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
  >
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  </button>
)

function GettingStartedCard({ refreshKey = 0 }) {
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id || null
  const [stored, setStored] = useState(() => readGettingStartedState(userId))
  const [inviteShared, setInviteShared] = useState(() => hasSharedInvite(userId))
  const [counts, setCounts] = useState(null)
  const [celebrating, setCelebrating] = useState(false)

  const active = !!userId && isNewAccount(user) && !stored
  const activeRef = useRef(active)
  activeRef.current = active
  const celebratingRef = useRef(celebrating)
  celebratingRef.current = celebrating
  const loadIdRef = useRef(0)
  const timerRef = useRef(null)
  const mountedRef = useRef(true)
  const cardRef = useRef(null)
  // Has "You're all set" actually been on screen? The Feed stays mounted but
  // hidden while you're on other pages, so the last step can be finished
  // (e.g. a follow on the search page) while nobody can see the card.
  const celebrationSeenRef = useRef(false)
  const isOnScreen = () => !!cardRef.current && !cardRef.current.closest('[hidden]')

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(timerRef.current)
    }
  }, [])

  // A different account signed in on this browser: start from its own state
  const userIdRef = useRef(userId)
  useEffect(() => {
    if (userIdRef.current === userId) return
    userIdRef.current = userId
    loadIdRef.current += 1
    celebrationSeenRef.current = false
    setStored(readGettingStartedState(userId))
    setInviteShared(hasSharedInvite(userId))
    setCounts(null)
    setCelebrating(false)
  }, [userId])

  const load = useCallback(async () => {
    if (!userId) return
    const loadId = ++loadIdRef.current
    const next = await loadGettingStartedCounts(userId)
    if (!mountedRef.current || loadId !== loadIdRef.current) return
    setInviteShared(hasSharedInvite(userId))
    setCounts(next)
  }, [userId])

  const scheduleLoad = useCallback(() => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      if (activeRef.current) load()
    }, REFRESH_DEBOUNCE_MS)
  }, [load])

  // First read, as soon as the card applies
  useEffect(() => {
    if (active) load()
  }, [active, load])

  // The Feed refreshed (back from posting a round, a re-tap, a new comment)
  const firstRefreshRef = useRef(true)
  useEffect(() => {
    if (firstRefreshRef.current) {
      firstRefreshRef.current = false
      return
    }
    // "You're all set" was seen: that was its one time. Not seen yet (it
    // appeared while the Feed was hidden): this refresh is the Feed coming
    // back into view, so it counts as seen from now on.
    if (celebratingRef.current) {
      if (celebrationSeenRef.current) setCelebrating(false)
      else if (isOnScreen()) celebrationSeenRef.current = true
      return
    }
    scheduleLoad()
  }, [refreshKey, scheduleLoad])

  // A follow or unfollow anywhere in the app (followService announces it)
  useEffect(() => {
    if (!active) return undefined
    window.addEventListener('feedRefresh', scheduleLoad)
    return () => window.removeEventListener('feedRefresh', scheduleLoad)
  }, [active, scheduleLoad])

  const steps = counts ? buildSteps({ profile, counts, inviteShared }) : null
  const doneCount = steps ? steps.filter((s) => s.done).length : 0
  const allDone = !!steps && doneCount === steps.length

  // Everything ticked: celebrate once, and never show the checklist again
  useEffect(() => {
    if (!active || !allDone) return
    storeGettingStartedState(userId, 'done')
    setStored('done')
    setCelebrating(true)
    trackEvent('getting_started_complete')
  }, [active, allDone, userId])

  useEffect(() => {
    if (celebrating && isOnScreen()) celebrationSeenRef.current = true
  }, [celebrating])

  if (celebrating) {
    return (
      <section ref={cardRef} className="mb-3 sm:mb-4 bg-white rounded-xl shadow-sm border border-green-100 p-4" role="status">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900">You're all set 🎉</h2>
            <p className="text-sm text-gray-600 mt-0.5">
              Your feed's ready. Keep posting rounds and watch your handicap drop.
            </p>
          </div>
          <CloseButton onClick={() => setCelebrating(false)} label="Close" />
        </div>
      </section>
    )
  }

  if (!active || !steps) return null

  const dismiss = () => {
    storeGettingStartedState(userId, 'dismissed')
    setStored('dismissed')
    trackEvent('getting_started_dismiss', { done: doneCount })
  }

  const onInviteShared = () => {
    markInviteShared(userId)
    setInviteShared(true)
    trackEvent('invite_share', { from: 'getting_started' })
  }

  // On the Feed already: take them to the first round card, where the
  // comment box is. Nothing to comment on yet: go find golfers.
  const goComment = (event) => {
    event.preventDefault()
    trackEvent('getting_started_click', { step: 'comment' })
    // (Round cards are <article>s; look only in the Feed this card sits in)
    const firstCard = cardRef.current?.parentElement?.querySelector('article') || null
    if (firstCard) {
      firstCard.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      navigate('/search-users')
    }
  }

  const nextKey = steps.find((s) => !s.done)?.key
  const percent = Math.round((doneCount / steps.length) * 100)

  return (
    <section
      ref={cardRef}
      className="mb-3 sm:mb-4 bg-white rounded-xl shadow-sm border border-gray-100 p-3 sm:p-4"
      aria-labelledby="getting-started-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="getting-started-title" className="text-sm font-semibold text-gray-900">
            Getting started · {doneCount} of {steps.length}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">A few quick steps to a feed full of golf</p>
        </div>
        <CloseButton onClick={dismiss} label="Hide getting started" />
      </div>

      <div
        className="mt-2.5 h-1.5 rounded-full bg-gray-100 overflow-hidden"
        role="progressbar"
        aria-label="Getting started progress"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
      >
        <div className="h-full rounded-full bg-green-600 transition-all duration-500" style={{ width: `${percent}%` }} />
      </div>

      <ul className="mt-2 -mx-1">
        {steps.map((step) => {
          const isNext = step.key === nextKey
          const rowClass = `flex items-center gap-3 px-2 py-2 rounded-lg ${isNext ? 'bg-green-50' : ''}`
          const labelClass = `flex-1 min-w-0 text-sm ${isNext ? 'font-semibold text-gray-900' : 'text-gray-800'}`

          if (step.done) {
            return (
              <li key={step.key} className={rowClass}>
                <StepMark done />
                <span className="flex-1 min-w-0 text-sm text-gray-400 line-through">{step.label}</span>
                <span className="sr-only">Done</span>
              </li>
            )
          }

          if (step.key === 'invite') {
            return (
              <li key={step.key} className={rowClass}>
                <StepMark />
                <span className={labelClass}>{step.label}</span>
                <InviteButton variant="secondary" label="Invite" className="flex-shrink-0" channel="feed" onShared={onInviteShared} />
              </li>
            )
          }

          return (
            <li key={step.key}>
              <Link
                to={step.to}
                onClick={step.key === 'comment' ? goComment : () => trackEvent('getting_started_click', { step: step.key })}
                className={`${rowClass} ${isNext ? 'hover:bg-green-100' : 'hover:bg-gray-50'}`}
              >
                <StepMark />
                <span className={labelClass}>{step.label}</span>
                {step.progress && (
                  <span className="text-xs text-gray-500 tabular-nums">{step.progress}</span>
                )}
                <Chevron />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default GettingStartedCard
