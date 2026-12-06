import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { growthService } from '../services/growthService'
import { searchService } from '../services/searchService'
import { followService } from '../services/followService'
import { usePendingInviteFollow } from './InvitePage'
import StarterFollowList from './StarterFollowList'
import FollowButton from './FollowButton'
import InviteButton from './InviteButton'
import { markWelcomeDoneLocally, PRESELECT_COUNT } from '../utils/welcome'
import { trackEvent } from '../utils/track'
import { formatHandicap } from '../utils/handicap'
import { isRecentRoundsSeason, pendingCarryRounds } from '../utils/handicapRounds'
import { isHandicapPageReady } from '../services/handicapService'

// The welcome screen a new account sees once, right after picking a
// username (ProtectedRoute shows it; utils/welcome.js decides when).
//   1. Build your feed: golfers to follow, the best ones already ticked
//      (your "Dogleg picks", golfers near you, popular and active ones).
//   2. Invite your golf buddies.
//   3. Post your first round, or (December to February, when few golfers
//      have a round to post this week) "Add your recent rounds": a few
//      rounds from earlier in the year for a handicap straight away. A
//      golfer who brings rounds from the handicap calculator (/handicap) is
//      always offered it, first. It shows only once database/handicap_page.sql
//      is in (services/handicapService.js).
// A friend's invite link is applied here (not later in the app shell), so
// the new golfer sees "You're following @alex" straight away.

const STEPS = ['follow', 'invite', 'start']
const SEARCH_DEBOUNCE_MS = 300

// The Find Golfers suggestions, in the welcome screen's shape: used when the
// database doesn't have get_starter_follows yet
async function fallbackSuggestions(userId) {
  const { data } = await searchService.getSuggestedUsers(userId, 12)
  return (Array.isArray(data) ? data : []).map((u) => ({
    ...u,
    reason_type: 'active',
    last_round: null,
  }))
}

function StepDots({ step }) {
  return (
    <div className="flex justify-center gap-2 mb-5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
      {STEPS.map((name, i) => (
        <span
          key={name}
          className={`h-2 rounded-full transition-all ${i === step ? 'w-6 bg-green-600' : i < step ? 'w-2 bg-green-400' : 'w-2 bg-gray-200'}`}
        />
      ))}
    </div>
  )
}

function FollowStep({ invitedBy, onFollowed, onSkip }) {
  const { user } = useAuth()
  const [golfers, setGolfers] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [locating, setLocating] = useState(false)
  const [locationNote, setLocationNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [followedInSearch, setFollowedInSearch] = useState(() => new Set())
  const mountedRef = useRef(true)
  const searchTimerRef = useRef(null)
  const searchSeqRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(searchTimerRef.current)
    }
  }, [])

  const load = useCallback(async (coords) => {
    const { data, error } = await growthService.getStarterFollows({ ...(coords || {}), limit: 20 })
    let list = data
    if (error?.missing || (error && list.length === 0)) list = await fallbackSuggestions(user?.id)
    return list
  }, [user?.id])

  // Loads again once a friend's invite has been applied (it runs at the same
  // time): then the inviter is followed and their golf circle ("Friends
  // with @alex") comes first, ticked.
  useEffect(() => {
    let cancelled = false
    load(null).then((list) => {
      if (cancelled || !mountedRef.current) return
      setGolfers(list)
      setSelected(new Set(list.slice(0, PRESELECT_COUNT).map((g) => g.id)))
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [load, invitedBy])

  const findNearMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
      setLocationNote("This browser can't share your location.")
      return
    }
    setLocating(true)
    setLocationNote('')
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const coords = { lat: position.coords.latitude, lng: position.coords.longitude }
        const list = await load(coords)
        if (!mountedRef.current) return
        const near = list.filter((g) => g.reason_type === 'near')
        setGolfers(list)
        // Keep what was ticked; tick the local golfers too
        setSelected((prev) => {
          const next = new Set([...prev].filter((id) => list.some((g) => g.id === id)))
          near.slice(0, PRESELECT_COUNT).forEach((g) => next.add(g.id))
          return next
        })
        setLocationNote(near.length > 0
          ? `Found ${near.length} golfer${near.length === 1 ? '' : 's'} who play near you.`
          : "No one near you has posted yet. Invite your golf buddies on the next step!")
        setLocating(false)
        trackEvent('welcome_location', { found: near.length })
      },
      () => {
        if (!mountedRef.current) return
        setLocating(false)
        setLocationNote('Location is off, so here are golfers from everywhere.')
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 }
    )
  }

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = golfers.length > 0 && golfers.every((g) => selected.has(g.id))
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(golfers.map((g) => g.id)))

  const onSearchChange = (value) => {
    setSearchTerm(value)
    clearTimeout(searchTimerRef.current)
    const seq = ++searchSeqRef.current
    if (value.trim().length < 2) {
      setSearchResults([])
      return
    }
    searchTimerRef.current = setTimeout(async () => {
      const { data } = await searchService.searchUsers(value, 8)
      if (!mountedRef.current || seq !== searchSeqRef.current) return
      setSearchResults((Array.isArray(data) ? data : []).filter((u) => u.id !== user?.id && u.username))
    }, SEARCH_DEBOUNCE_MS)
  }

  const followSelected = async () => {
    const ids = golfers.filter((g) => selected.has(g.id)).map((g) => g.id)
    if (ids.length === 0) {
      onFollowed(followedInSearch.size)
      return
    }
    setSaving(true)
    const results = await Promise.allSettled(ids.map((id) => followService.followUser(id)))
    if (!mountedRef.current) return
    const ok = results.filter((r) => r.status === 'fulfilled' && !r.value?.error).length
    trackEvent('welcome_follow', { followed: ok, offered: golfers.length })
    setSaving(false)
    onFollowed(ok + followedInSearch.size)
  }

  const count = selected.size

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 text-center">Build your feed</h1>
      <p className="text-gray-600 text-center mt-1">
        Follow a few golfers so your feed is full of rounds to react to. You can unfollow anytime.
      </p>

      {invitedBy && (
        <div className="mt-4 p-3 rounded-lg bg-green-50 text-green-800 text-sm text-center" role="status">
          You're following @{invitedBy}, who invited you. 🤝
        </div>
      )}

      <button
        type="button"
        onClick={findNearMe}
        disabled={locating || loading}
        className="mt-4 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg border border-green-600 text-green-700 font-medium hover:bg-green-50 disabled:opacity-60"
      >
        📍 {locating ? 'Finding golfers near you...' : 'Show golfers near me'}
      </button>
      {locationNote && <p className="text-xs text-gray-500 mt-1 text-center">{locationNote}</p>}

      <div className="mt-4">
        {loading ? (
          <div className="py-10 text-center text-gray-500" role="status">Finding golfers for you...</div>
        ) : golfers.length === 0 ? (
          <div className="py-6 text-center text-gray-600 text-sm">
            You're early! Search for friends below, or invite your golf buddies on the next step.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-gray-700">Suggested for you</span>
              <button type="button" onClick={toggleAll} className="text-green-700 font-medium hover:underline">
                {allSelected ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="max-h-[42vh] overflow-y-auto -mx-1 px-1">
              <StarterFollowList golfers={golfers} mode="select" selected={selected} onToggle={toggle} />
            </div>
          </>
        )}
      </div>

      <div className="mt-3">
        <label htmlFor="welcome-search" className="block text-sm font-medium text-gray-700 mb-1">
          Know someone on Dogleg?
        </label>
        <input
          id="welcome-search"
          type="search"
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search by name or username"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
          autoComplete="off"
        />
        {searchResults.length > 0 && (
          <div className="max-h-48 overflow-y-auto">
            <StarterFollowList
              golfers={searchResults}
              mode="follow"
              renderAction={(golfer) => (
                <FollowButton
                  targetUserId={golfer.id}
                  targetUsername={golfer.username}
                  initialFollowing={followedInSearch.has(golfer.id)}
                  onFollowChange={(now) => setFollowedInSearch((prev) => {
                    const next = new Set(prev)
                    if (now) next.add(golfer.id)
                    else next.delete(golfer.id)
                    return next
                  })}
                  size="small"
                />
              )}
            />
          </div>
        )}
      </div>

      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          onClick={followSelected}
          disabled={saving || loading}
          className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
        >
          {saving ? 'Following...' : count > 0 ? `Follow ${count} golfer${count === 1 ? '' : 's'}` : 'Continue'}
        </button>
        <button type="button" onClick={onSkip} disabled={saving} className="w-full py-2 text-sm text-gray-500 hover:text-gray-700">
          Skip for now
        </button>
      </div>
    </div>
  )
}

function InviteStep({ onNext }) {
  return (
    <div className="text-center">
      <div className="text-5xl mb-3" aria-hidden="true">🏌️‍♂️🏌️‍♀️</div>
      <h1 className="text-2xl font-bold text-gray-900">Golf's better with your group</h1>
      <p className="text-gray-600 mt-2">
        Send your invite link to the people you play with. When they join, they follow you
        straight away, and you'll get a note to follow them back. Then you'll see each other's
        rounds, scores and handicaps.
      </p>
      <ul className="mt-4 text-sm text-gray-600 space-y-1">
        <li>💬 Trash-talk each other's rounds</li>
        <li>🏆 See who's really playing to their handicap</li>
        <li>🔥 React when your buddy finally breaks 90</li>
      </ul>
      <div className="mt-6 flex flex-col gap-2">
        <InviteButton
          channel="welcome"
          onShared={() => trackEvent('invite_share', { from: 'welcome' })}
        />
        <button
          type="button"
          onClick={onNext}
          className="w-full py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
        >
          Next
        </button>
      </div>
    </div>
  )
}

function StartStep({ followedCount, hasAvatar, onFinish, offerRecent = false, carriedCount = 0 }) {
  const { profile } = useAuth()
  const firstName = (profile?.full_name || '').trim().split(/\s+/)[0]
  const recentFirst = offerRecent && carriedCount > 0
  // A golfer who already has a handicap index (they saved their calculator
  // rounds on "Add your recent rounds" before this screen) is shown it here.
  // They are not told to post their last round to start a handicap: that
  // round is already saved, and posting it again would save it twice.
  const index = profile?.handicap_index
  const hasIndex = index !== null && index !== undefined && index !== ''
  const recentButton = offerRecent && (
    <button
      type="button"
      onClick={() => onFinish('/recent-rounds', 'recent_rounds')}
      className={recentFirst
        ? 'w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700'
        : 'w-full py-2.5 rounded-lg border border-green-600 text-green-700 font-medium hover:bg-green-50'}
    >
      Add your recent rounds
    </button>
  )
  return (
    <div className="text-center">
      <div className="text-5xl mb-3" aria-hidden="true">⛳</div>
      <h1 className="text-2xl font-bold text-gray-900">You're all set{firstName ? `, ${firstName}` : ''}!</h1>
      <p className="text-gray-600 mt-2">
        {followedCount > 0
          ? `You're following ${followedCount} golfer${followedCount === 1 ? '' : 's'}. `
          : ''}
        {hasIndex
          ? `Your handicap index is ${formatHandicap(index)}, and every round you post updates it. Your followers will see your rounds in their feed.`
          : 'Post your last round and Dogleg starts your handicap and gives it a Dogleg Score. Your followers will see it in their feed.'}
      </p>
      {recentFirst ? (
        <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">
          Your {carriedCount} {carriedCount === 1 ? 'round' : 'rounds'} from the handicap calculator{' '}
          {carriedCount === 1 ? 'is' : 'are'} ready to save.
        </p>
      ) : offerRecent && !hasIndex && (
        <p className="mt-3 text-sm text-gray-600">
          No round this week? Add a few from earlier this year and get your handicap now.
        </p>
      )}
      <div className="mt-6 flex flex-col gap-2">
        {recentFirst && recentButton}
        <button
          type="button"
          onClick={() => onFinish('/add', 'first_round')}
          className={recentFirst
            ? 'w-full py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50'
            : 'w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700'}
        >
          {hasIndex ? 'Post a round' : 'Post my first round'}
        </button>
        {!recentFirst && recentButton}
        {!hasAvatar && (
          <button
            type="button"
            onClick={() => onFinish('/profile', 'photo')}
            className="w-full py-2.5 rounded-lg border border-gray-300 text-gray-700 font-medium hover:bg-gray-50"
          >
            Add a profile photo
          </button>
        )}
        <button
          type="button"
          onClick={() => onFinish(null, 'feed')}
          className="w-full py-2 text-sm text-gray-500 hover:text-gray-700"
        >
          Take me to my feed
        </button>
      </div>
    </div>
  )
}

// today: only tests pass it (the month rule)
function WelcomeFlow({ onDone, today = null }) {
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [followedCount, setFollowedCount] = useState(0)
  const [invitedBy] = usePendingInviteFollow(user?.id, profile?.username, user?.user_metadata, user?.created_at)
  // "Add your recent rounds": its SQL must be in, and it's winter or the
  // golfer brought rounds from the calculator
  const [carriedCount] = useState(() => pendingCarryRounds(user).rounds.length)
  const [recentReady, setRecentReady] = useState(false)
  const offerRecent = recentReady && (carriedCount > 0 || isRecentRoundsSeason(today || new Date()))

  useEffect(() => {
    trackEvent('welcome_start')
  }, [])

  useEffect(() => {
    let cancelled = false
    isHandicapPageReady().then((ok) => { if (!cancelled) setRecentReady(ok) })
    return () => { cancelled = true }
  }, [])

  const finish = useCallback((destination, choice) => {
    markWelcomeDoneLocally(user?.id)
    trackEvent('welcome_done', { choice })
    // Also on the account, so other devices skip the screen. Best effort.
    try {
      Promise.resolve(supabase.auth.updateUser({ data: { welcome_completed_at: new Date().toISOString() } }))
        .catch((error) => console.error('Could not save the welcome step:', error))
    } catch (error) {
      console.error('Could not save the welcome step:', error)
    }
    onDone?.()
    if (destination) navigate(destination)
  }, [user?.id, onDone, navigate])

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-green-100 flex items-start sm:items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 sm:p-8 my-4">
        <div className="flex justify-center mb-4">
          <img src="/logo-full.png" alt="Dogleg.io" className="h-10 object-contain" />
        </div>
        <StepDots step={step} />

        {STEPS[step] === 'follow' && (
          <FollowStep
            invitedBy={invitedBy}
            onFollowed={(n) => { setFollowedCount(n + (invitedBy ? 1 : 0)); setStep(1) }}
            onSkip={() => { setFollowedCount(invitedBy ? 1 : 0); setStep(1) }}
          />
        )}
        {STEPS[step] === 'invite' && <InviteStep onNext={() => setStep(2)} />}
        {STEPS[step] === 'start' && (
          <StartStep
            followedCount={followedCount}
            hasAvatar={!!profile?.avatar_url}
            onFinish={finish}
            offerRecent={offerRecent}
            carriedCount={carriedCount}
          />
        )}
      </div>
    </div>
  )
}

export default WelcomeFlow
