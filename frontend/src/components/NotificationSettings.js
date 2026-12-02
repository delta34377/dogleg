import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { notificationsService } from '../services/notificationsService'
import { trackEvent } from '../utils/track'
import { claimsKnownInstalled } from '../utils/claimsInstalled'

// "Notifications" on the Profile page: a switch for each kind of in-app
// notification, and Mute all. The choice lives in the notification_prefs
// table (database/claim_links.sql), and the database itself drops a
// switched-off notification, whatever would have written it.
// Renders nothing until the golfer's switches have been read: not while
// reading them (so the page doesn't show switches and then drop them), not
// when the database doesn't have that table yet (an older database), and
// not when the first read fails (then we can't tell which it is). Once
// read, a later failed read keeps what is on screen.

// Each switch and the notification types it covers (the database's names)
const SWITCHES = [
  { key: 'reaction', label: 'Reactions', types: ['reaction'] },
  { key: 'comment', label: 'Comments', types: ['comment'] },
  { key: 'reply_mention', label: 'Replies and mentions', types: ['reply', 'mention'] },
  { key: 'follow', label: 'New followers', types: ['follow', 'invite_joined'] },
  { key: 'partner', label: 'Playing partners', types: ['partner_tag'] },
  { key: 'friend_round', label: "Friends' rounds", types: ['friend_round', 'milestone'] },
]
const MUTE_ALL = { key: 'all', label: 'Mute all', types: ['all'] }

const SAVE_ERROR = "Couldn't save that. Check your connection and try again."

function Switch({ label, checked, disabled, onToggle }) {
  const labelId = useId()
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span id={labelId} className="text-sm text-gray-800">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        onClick={onToggle}
        disabled={disabled}
        className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
          checked ? 'bg-green-600' : 'bg-gray-300'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  )
}

function NotificationSettings() {
  const { user } = useAuth()
  const headingId = useId()
  // phase: 'loading' | 'missing' | 'failed' | 'ready'; off: the types
  // switched off
  const [state, setState] = useState({ phase: 'loading', off: [] })
  const [readKey, setReadKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!user?.id) return undefined
    let cancelled = false
    notificationsService.getNotificationPrefs(user.id).then(({ data, error }) => {
      if (cancelled) return
      if (error?.missing) setState({ phase: 'missing', off: [] })
      else if (error || !data) setState((prev) => ({ phase: prev.phase === 'ready' ? 'ready' : 'failed', off: prev.off }))
      else setState({ phase: 'ready', off: data.off })
    })
    return () => { cancelled = true }
  }, [user?.id, readKey])

  // A first read that failed shows "Couldn't load" only when this page load
  // already knows the database has claim links (and so these switches)
  if (!user?.id) return null
  if (state.phase !== 'ready' && !(state.phase === 'failed' && claimsKnownInstalled() === true)) return null

  const off = new Set(state.off)
  const muted = off.has('all')
  const ready = state.phase === 'ready'

  // on: whether that kind of notification is wanted now (for Mute all, on
  // means "muted")
  const toggle = async (item, nextChecked) => {
    if (saving || !ready) return
    setSaving(true)
    setMessage('')
    // A switch on means "show these"; Mute all on means "show nothing"
    const wantOn = item.key === 'all' ? !nextChecked : nextChecked
    let last = null
    let failed = false
    for (const type of item.types) {
      const reply = await notificationsService.setNotificationPref(type, wantOn)
      if (reply.error || !reply.data) {
        failed = true
        break
      }
      last = reply.data
    }
    if (!mountedRef.current) return
    setSaving(false)
    if (failed) {
      setMessage(SAVE_ERROR)
      setReadKey((n) => n + 1)
      return
    }
    if (last) setState({ phase: 'ready', off: last.off })
    trackEvent('notif_pref_change', { type: item.key, on: wantOn })
  }

  const isOn = (item) => item.types.every((type) => !off.has(type))

  return (
    <section aria-labelledby={headingId} className="px-6 py-4 border-t border-gray-200">
      <h3 id={headingId} className="font-medium text-gray-900">Notifications</h3>
      <p className="text-sm text-gray-600">Choose what shows in your bell.</p>
      {state.phase === 'failed' && (
        <p className="text-xs text-red-600 mt-2" role="alert">
          Couldn't load your notification settings.{' '}
          <button type="button" className="underline font-medium" onClick={() => setReadKey((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      <div className="mt-2 divide-y divide-gray-100">
        {/* While Mute all is on, every kind reads as off (nothing shows) */}
        {SWITCHES.map((item) => (
          <Switch
            key={item.key}
            label={item.label}
            checked={!muted && isOn(item)}
            disabled={!ready || saving || muted}
            onToggle={() => toggle(item, !isOn(item))}
          />
        ))}
        <Switch
          label={MUTE_ALL.label}
          checked={muted}
          disabled={!ready || saving}
          onToggle={() => toggle(MUTE_ALL, !muted)}
        />
      </div>
      {muted && <p className="text-xs text-gray-500 mt-2">Mute all is on, so nothing new shows in your bell.</p>}
      {message && <p className="text-xs text-red-600 mt-2" role="alert">{message}</p>}
    </section>
  )
}

export default NotificationSettings
