import { getInitials } from '../utils/avatarUtils'
import { getDisplayName } from '../utils/courseNameUtils'

// The rows of the welcome screen's "people to follow" (and the empty Feed's).
// Each golfer from growthService.getStarterFollows shows their photo, name,
// why they are suggested and their latest round.
//
// mode="select": a tick box per row (the welcome screen follows the ticked
//   ones together). selected is a Set of ids; onToggle(id) flips one.
// mode="follow": renders `renderAction(golfer)` on the right instead
//   (e.g. a FollowButton).

const REASON_STYLES = {
  circle: 'bg-sky-50 text-sky-800',
  featured: 'bg-amber-50 text-amber-800',
  near: 'bg-green-50 text-green-800',
  popular: 'bg-rose-50 text-rose-700',
  active: 'bg-gray-100 text-gray-700',
}
const REASON_ICONS = { circle: '🤝', featured: '⭐', near: '📍', popular: '🔥', active: '⛳' }

// "84 at Torrey Pines · 7.2/10" for a golfer's latest round, or null
export function lastRoundLine(lastRound) {
  if (!lastRound || typeof lastRound !== 'object') return null
  const score = Number(lastRound.total_score)
  if (!Number.isFinite(score) || score <= 0) return null
  const place = getDisplayName({ course_name: lastRound.course_name, club_name: lastRound.club_name })
  const dogleg = Number(lastRound.dogleg_score)
  const parts = [`Shot ${score}${place && place !== 'Unknown Course' ? ` at ${place}` : ''}`]
  if (lastRound.dogleg_score !== null && lastRound.dogleg_score !== undefined && Number.isFinite(dogleg)) {
    parts.push(`${dogleg.toFixed(1)}/10`)
  }
  return parts.join(' · ')
}

function Avatar({ golfer }) {
  if (golfer.avatar_url) {
    return <img src={golfer.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover flex-shrink-0" />
  }
  return (
    <div className="w-11 h-11 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0" aria-hidden="true">
      <span className="text-green-700 font-semibold">{getInitials(golfer)}</span>
    </div>
  )
}

function StarterFollowList({ golfers, mode = 'select', selected, onToggle, renderAction }) {
  const list = Array.isArray(golfers) ? golfers : []
  if (list.length === 0) return null

  return (
    <ul className="divide-y divide-gray-100">
      {list.map((golfer) => {
        const name = (typeof golfer.full_name === 'string' && golfer.full_name.trim()) || `@${golfer.username}`
        const line = lastRoundLine(golfer.last_round)
        const reasonStyle = REASON_STYLES[golfer.reason_type] || REASON_STYLES.active
        const icon = REASON_ICONS[golfer.reason_type] || REASON_ICONS.active
        const checked = mode === 'select' && selected?.has(golfer.id)
        const inputId = `starter-${golfer.id}`

        const body = (
          <>
            <Avatar golfer={golfer} />
            <div className="flex-1 min-w-0 text-left">
              <p className="font-semibold text-gray-900 truncate">{name}</p>
              <p className="text-xs text-gray-500 truncate">@{golfer.username}</p>
              {golfer.reason && (
                <span className={`inline-block mt-1 text-[11px] px-2 py-0.5 rounded-full ${reasonStyle}`}>
                  {icon} {golfer.reason}
                </span>
              )}
              {line && <p className="text-xs text-gray-600 mt-1 truncate">{line}</p>}
            </div>
          </>
        )

        if (mode === 'select') {
          return (
            <li key={golfer.id}>
              <label htmlFor={inputId} className="flex items-center gap-3 py-3 cursor-pointer">
                {body}
                <input
                  id={inputId}
                  type="checkbox"
                  checked={!!checked}
                  onChange={() => onToggle?.(golfer.id)}
                  className="h-6 w-6 flex-shrink-0 rounded border-gray-300 text-green-600 focus:ring-green-500"
                  aria-label={`Follow ${name}`}
                />
              </label>
            </li>
          )
        }

        return (
          <li key={golfer.id} className="flex items-center gap-3 py-3">
            {body}
            <div className="flex-shrink-0">{renderAction?.(golfer)}</div>
          </li>
        )
      })}
    </ul>
  )
}

export default StarterFollowList
