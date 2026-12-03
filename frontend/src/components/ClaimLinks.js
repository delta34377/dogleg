import { useEffect, useId, useRef, useState } from 'react'
import { claimService, claimsKnownInstalled, claimUrl, joinNames, shareLinkOnly } from '../services/claimService'
import { trackEvent } from '../utils/track'

// The claim links under "Who'd you play with?" (PartnerPicker.js), for the
// friends a golfer saved by name (see services/claimService.js):
//
//   Jake and Dave aren't on Dogleg yet. Send them this round and they can
//   claim their own score.
//   [ Send to the group chat ]   Group link opened
//   Or send one person their own link
//   [ Jake's link ] [ Dave's link ]
//   Jake   Not opened
//   Dave   Opened
//   Claimed by @sam_g
//
// "Opened" on a name is about that name's own link. The group link holds
// every name, so when it was opened the app says "Group link opened" once
// and never claims a particular friend opened it.
//
// Every share sends the link and nothing else (no message is written for
// anyone). The links are read (and made, the first time) with
// get_my_claim_links when this shows, after every save, and when the golfer
// comes back to the app (from the group chat, say).
//
// Until database/claim_links.sql is in, it shows `legacy` instead: today's
// "Send Jake this round" buttons, exactly as before. They also show while
// the first answer is on its way (or if it fails) as long as this page load
// hasn't seen a claim call work, so before the SQL nothing changes at all.
//
// round: the saved round ({ id }). savedNames: the names saved on it.
// refreshKey: bumped by the picker after each save. legacy: what to show
// while the database doesn't have claim links. onComeBack: called when the
// golfer comes back to the page and claim links are installed (the picker
// then reads the round's partners again, in case a name was claimed).
// onClaimState(kind, openNames): what this shows, each time it changes:
// 'links' (claim links for openNames, the names not claimed or removed),
// 'legacy' (the old "Send Jake this round" buttons) or 'none' (nothing to
// send: claims switched off or unavailable, a private or old round, no
// names, or still waiting for the first answer). Called with 'none' when
// this goes away. The post-round screen's "Dave isn't on Dogleg yet: send
// their link ↓" shows only for 'links', so it never points at nothing.

const COPIED_MS = 2000

// One share button: the link only, by the share sheet, else copied
// ("Link copied" for 2 seconds), else shown to copy by hand. A second tap
// while the share sheet is open is ignored.
export function ClaimShareButton({ token, kind, label, primary = false, className = '' }) {
  // 'idle' | 'copied' | 'manual'
  const [status, setStatus] = useState('idle')
  const busyRef = useRef(false)
  const timerRef = useRef(null)
  const mountedRef = useRef(false)
  const boxId = useId()
  const url = claimUrl(token)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(timerRef.current)
    }
  }, [])

  const send = async () => {
    if (busyRef.current || !url) return
    busyRef.current = true
    try {
      const result = await shareLinkOnly(url)
      if (result === 'share' || result === 'copy') trackEvent('claim_link_share', { kind, method: result })
      if (!mountedRef.current) return
      if (result === 'copy') {
        setStatus('copied')
        clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => {
          if (mountedRef.current) setStatus('idle')
        }, COPIED_MS)
      } else if (result === 'manual') {
        setStatus('manual')
      }
    } finally {
      busyRef.current = false
    }
  }

  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={send}
          className={primary
            ? 'flex-1 min-h-[44px] px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold'
            : 'min-h-[36px] px-3 rounded-full border border-green-200 bg-green-50 hover:bg-green-100 text-sm font-medium text-green-800 break-all'}
        >
          {label}
        </button>
        {status === 'copied' && <span role="status" className="text-xs font-medium text-green-700 shrink-0">Link copied</span>}
      </div>
      {status === 'manual' && (
        <div className="mt-1.5">
          <label htmlFor={boxId} className="block text-xs text-gray-500 mb-1">Copy this link</label>
          <input
            id={boxId}
            readOnly
            value={url || ''}
            onFocus={(e) => e.target.select()}
            className="w-full px-3 py-2 text-xs text-gray-700 border border-gray-300 rounded-lg bg-gray-50"
          />
        </div>
      )}
    </div>
  )
}

// "dave" -> "Dave" (a removed name is kept in lower case)
const capitalize = (name) => (name ? name.charAt(0).toUpperCase() + name.slice(1) : '')

function Chip({ children, tone = 'gray' }) {
  const tones = {
    gray: 'bg-gray-100 text-gray-600',
    green: 'bg-green-100 text-green-800',
    blue: 'bg-sky-50 text-sky-800',
  }
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${tones[tone]}`}>{children}</span>
}

// What ClaimLinks shows for a given state (see onClaimState above)
export function claimStateOf(state, { installed, hasLegacy }) {
  if (state.phase === 'missing') return { kind: hasLegacy ? 'legacy' : 'none', names: [] }
  if (state.phase !== 'ready') return { kind: !installed && hasLegacy ? 'legacy' : 'none', names: [] }
  const { links } = state
  if (!links?.eligible || !Array.isArray(links.rows)) return { kind: 'none', names: [] }
  const names = links.rows
    .filter((row) => row.token && row.name && !row.claimed_username && !row.removed)
    .map((row) => row.name)
  return names.length > 0 ? { kind: 'links', names } : { kind: 'none', names: [] }
}

function ClaimLinks({ round, savedNames = [], refreshKey = 0, legacy = null, onComeBack = null, onClaimState = null }) {
  const roundId = round?.id
  // { phase: 'loading' | 'missing' | 'error' | 'ready', links }
  const [state, setState] = useState(() => ({
    phase: claimsKnownInstalled() === false ? 'missing' : 'loading',
    links: null,
  }))
  const [visibleKey, setVisibleKey] = useState(0)
  const installedRef = useRef(false)
  const missingRef = useRef(false)
  const onComeBackRef = useRef(onComeBack)
  onComeBackRef.current = onComeBack

  useEffect(() => {
    if (!roundId) return undefined
    let cancelled = false
    claimService.getMyClaimLinks(roundId).then(({ data, error }) => {
      if (cancelled) return
      if (error) {
        if (error.missing) missingRef.current = true
        setState((prev) => (error.missing
          ? { phase: 'missing', links: null }
          // A failed read keeps what was on screen; tried again later
          : prev.phase === 'ready' ? prev : { phase: 'error', links: null }))
        return
      }
      installedRef.current = true
      setState({ phase: 'ready', links: data })
    })
    return () => { cancelled = true }
  }, [roundId, refreshKey, visibleKey])

  // Back from the group chat: read the links again (and let the picker read
  // the round's partners, in case someone claimed their name meanwhile)
  // Tell the screen what's showing (see onClaimState above)
  const onClaimStateRef = useRef(onClaimState)
  onClaimStateRef.current = onClaimState
  const claimState = claimStateOf(state, {
    installed: installedRef.current || claimsKnownInstalled() === true,
    hasLegacy: !!legacy,
  })
  const claimStateKey = `${claimState.kind}:${JSON.stringify(claimState.names)}`
  useEffect(() => {
    onClaimStateRef.current?.(claimState.kind, claimState.names)
    // claimStateKey stands for claimState
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimStateKey])
  useEffect(() => () => onClaimStateRef.current?.('none', []), [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || missingRef.current) return
      setVisibleKey((n) => n + 1)
      if (installedRef.current) onComeBackRef.current?.()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  if (state.phase === 'missing') return legacy
  if (state.phase !== 'ready') {
    // Waiting for (or failed to get) the first answer: until a claim call
    // has worked in this page load, show exactly what the app showed before
    const installed = installedRef.current || claimsKnownInstalled() === true
    return installed ? null : legacy
  }

  const { links } = state
  const hasNames = savedNames.length > 0
  if (!links.eligible) {
    if (!hasNames) return null
    if (links.reason === 'private') {
      return <p className="mt-3 text-xs text-gray-500">Private rounds can't be claimed. Names stay on your card.</p>
    }
    if (links.reason === 'old') {
      return (
        <p className="mt-3 text-xs text-gray-500">
          Claim links only work for rounds posted within a week of playing them, and they stop 30 days after the round.
        </p>
      )
    }
    return null
  }

  const rows = links.rows
  const open = rows.filter((row) => row.token && row.name && !row.claimed_username && !row.removed)
  if (rows.length === 0) return null
  const names = open.map((row) => row.name)

  return (
    <div className="mt-3 text-left">
      {open.length > 0 && (
        <>
          <p className="text-xs text-gray-600 break-words">
            {open.length === 1
              ? `${names[0]} isn't on Dogleg yet. Send them this round and they can claim their own score.`
              : `${joinNames(names)} aren't on Dogleg yet. Send them this round and they can claim their own score.`}
          </p>
          {links.group_token && (
            <ClaimShareButton token={links.group_token} kind="group" label="Send to the group chat" primary className="mt-2" />
          )}
          {links.group_token && links.group_opened && (
            <p className="mt-1.5 text-xs text-sky-800">Group link opened</p>
          )}
          <p className="mt-3 text-xs text-gray-500">Or send one person their own link</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {open.map((row) => (
              <ClaimShareButton key={row.token} token={row.token} kind="name" label={`${row.name}'s link`} />
            ))}
          </div>
        </>
      )}

      <ul aria-label="Claim links" className="mt-3 space-y-1.5">
        {rows.map((row, index) => {
          const key = row.row_id || `removed-${row.name}-${index}`
          if (row.claimed_username) {
            return (
              <li key={key} className="flex items-center gap-2 text-sm">
                <Chip tone="green">Claimed by @{row.claimed_username}</Chip>
              </li>
            )
          }
          if (row.removed) {
            // Anyone holding the group link can take a name off, so this
            // never says the friend did it
            return (
              <li key={key} className="flex items-center gap-2 text-sm">
                <Chip>{capitalize(row.name)}'s name was removed from this round</Chip>
              </li>
            )
          }
          // Opened = this name's own link. Once the group link was opened we
          // can't tell about each name, so the name shows no chip.
          let chip = null
          if (row.opened) chip = <Chip tone="blue">Opened</Chip>
          else if (!links.group_opened) chip = <Chip>Not opened</Chip>
          return (
            <li key={key} className="flex items-center justify-between gap-2 text-sm">
              <span className="text-gray-800 truncate min-w-0">{row.name}</span>
              {chip}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default ClaimLinks
