import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { growthService } from '../services/growthService'

// "Dogleg newsletter" on/off switch for the Profile page. The choice lives
// in the private email_preferences table (database/social_growth.sql).
// Renders nothing until the database has that table (older database).
function NewsletterToggle() {
  const { user } = useAuth()
  // failed: the saved choice couldn't be read (offline, a timeout). The
  // switch then stays off-limits instead of showing "off": a subscribed
  // golfer would think they were already unsubscribed, and a tap would
  // turn the newsletter ON.
  const [state, setState] = useState({ loading: true, available: true, failed: false, on: false })
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const mountedRef = useRef(true)
  const labelId = useId()

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    setState((prev) => ({ ...prev, loading: true, failed: false }))
    growthService.getNewsletterPreference(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error?.missing) setState({ loading: false, available: false, failed: false, on: false })
      else if (error) setState({ loading: false, available: true, failed: true, on: false })
      else setState({ loading: false, available: true, failed: false, on: data?.newsletter === true })
    })
    return () => { cancelled = true }
  }, [user?.id, attempt])

  if (!user?.id || !state.available) return null

  const toggle = async () => {
    if (saving || state.loading || state.failed) return
    const next = !state.on
    setSaving(true)
    setMessage('')
    const { error } = await growthService.setNewsletterOptIn(next, 'settings')
    if (!mountedRef.current) return
    setSaving(false)
    if (error) {
      setMessage("Couldn't save that. Check your connection and try again.")
      return
    }
    setState((prev) => ({ ...prev, on: next }))
    setMessage(next ? "You're on the list. Thanks!" : "You won't get the newsletter.")
  }

  return (
    <div className="px-6 py-4 border-t border-gray-200">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p id={labelId} className="font-medium text-gray-900">Dogleg newsletter</p>
          <p className="text-sm text-gray-600">New features, golf tips and the odd giveaway, by email. Unsubscribe anytime.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={state.on}
          aria-labelledby={labelId}
          onClick={toggle}
          disabled={saving || state.loading || state.failed}
          className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
            state.on ? 'bg-green-600' : 'bg-gray-300'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              state.on ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
      {state.failed && (
        <p className="text-xs text-red-600 mt-2" role="alert">
          Couldn't load your newsletter setting.{' '}
          <button type="button" className="underline font-medium" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      {message && <p className="text-xs text-gray-500 mt-2" role="status">{message}</p>}
    </div>
  )
}

export default NewsletterToggle
