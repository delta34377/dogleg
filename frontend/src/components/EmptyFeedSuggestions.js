import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { growthService } from '../services/growthService'
import { searchService } from '../services/searchService'
import StarterFollowList from './StarterFollowList'
import FollowButton from './FollowButton'

// Golfers to follow, right inside the empty Feed, each with a Follow button.
// Following one refreshes the Feed (followService announces it), which then
// shows their rounds instead of this. Falls back to the Find Golfers
// suggestions while the database lacks get_starter_follows.
function EmptyFeedSuggestions({ limit = 6 }) {
  const { user } = useAuth()
  const [golfers, setGolfers] = useState([])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let { data, error } = await growthService.getStarterFollows({ limit })
      if (error?.missing || (error && data.length === 0)) {
        const fallback = await searchService.getSuggestedUsers(user?.id, limit)
        data = (fallback.data || []).map((u) => ({ ...u, reason_type: 'active', last_round: null }))
      }
      if (!cancelled) setGolfers(data.slice(0, limit))
    })()
    return () => { cancelled = true }
  }, [user?.id, limit])

  if (golfers.length === 0) return null

  return (
    <div className="mt-8 text-left">
      <h3 className="text-sm font-semibold text-gray-700 mb-1">Golfers to follow</h3>
      <StarterFollowList
        golfers={golfers}
        mode="follow"
        renderAction={(golfer) => (
          <FollowButton targetUserId={golfer.id} targetUsername={golfer.username} size="small" />
        )}
      />
    </div>
  )
}

export default EmptyFeedSuggestions
