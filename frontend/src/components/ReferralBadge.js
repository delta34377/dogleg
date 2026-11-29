import { useEffect, useState } from 'react'
import { growthService } from '../services/growthService'

// "You've brought 3 golfers to Dogleg 🎉" (your own profile) or
// "Brought 3 golfers to Dogleg" (someone else's). Counts friends who joined
// from an invite link (database/social_growth.sql). Nothing for 0, or while
// the database doesn't track invites yet.
function ReferralBadge({ userId = null, own = false, className = '' }) {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    growthService.getReferralStats(own ? null : userId).then(({ data }) => {
      if (!cancelled) setCount(data?.count || 0)
    })
    return () => { cancelled = true }
  }, [userId, own])

  if (!count) return null
  const golfers = `${count} golfer${count === 1 ? '' : 's'}`
  return (
    <p className={`text-sm text-green-800 ${className}`}>
      {own ? `🎉 You've brought ${golfers} to Dogleg` : `🤝 Brought ${golfers} to Dogleg`}
    </p>
  )
}

export default ReferralBadge
