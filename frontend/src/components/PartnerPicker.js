import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { followService } from '../services/followService'
import {
  partnersService, MAX_PARTNERS, PARTNER_NAME_MAX, CONTACT_NOT_NAME, cleanPartnerName, isUuid, looksLikeContact,
  mergePartnerLists, partnerLabel, partnerShareText, roundPlace, roundShareUrl,
} from '../services/partnersService'
import { buildInviteUrl } from '../utils/invite'
import { getInitials } from '../utils/avatarUtils'
import { trackEvent } from '../utils/track'
import ClaimLinks from './ClaimLinks'
import { claimService, claimsKnownInstalled } from '../services/claimService'

// "👥 Who'd you play with?" on the screen you see right after posting a
// round (PostRoundModal). Golf is a group game, so this is where one posted
// round can bring in the rest of the group:
//  - chips for the golfers you played with lately (one tap each)
//  - a search over the golfers who follow you (the database only lets you
//    tag someone who follows you, or who tagged you before, so nobody can
//    be tagged by a stranger; anyone else can be added by name)
//  - "+ Add a friend who's not on Dogleg": just a name
// Adding someone (a chip, a search pick, or a name) saves at once: the list
// goes to set_round_partners, which tells newly tagged golfers "<you>
// played with you at <course>. Log your score from the round", and a name's
// claim link shows straight away. Taking someone off waits for "Save
// changes" (taking off a friend who claimed their name also undoes the
// follow their claim made, so a stray tap on × shouldn't do it alone).
// Friends saved by name who aren't on Dogleg then get claim links
// (ClaimLinks.js): one link for the group chat and one per name, each shared
// as the link alone, with whether each name has opened, claimed or removed
// theirs. Until the database has claim links (database/claim_links.sql),
// each saved name gets "Send Jake this round" instead, exactly as before:
// the share sheet with the round's link and your invite link.
//
// Renders nothing when the database doesn't have playing partners yet, or the
// round's current partners couldn't be read (saving a list without knowing
// what's on it could take someone off).
//
// round: the saved round ({ id, short_code, course_name, club_name,
//   is_private }). ready: false while something else is still changing the
//   round's partners (CourseSearch linking a round logged from a tag); the
//   picker waits, then reads them.
// ref: { needsSave(), save() } so the modal's Done / View round can save a
//   change still waiting (someone taken off, a save that failed, or a name
//   typed in the name box without tapping "Add") on the way out, like the
//   caption. Both take { draft: false } to leave the name box out: closing
//   with Escape or a tap outside is how golfers cancel, so a half-typed name
//   isn't saved then.
// note: an optional extra line under the heading (PostRoundModal passes the
//   weekly card's Playing Partners line). Not shown for a private round.
// retryPicks + retryError: golfers and names picked in the score form whose
//   save failed (CourseSearch saves them right after the round). Taken once,
//   when the picker first reads the round: they show on the list, not saved
//   yet, with the error and "Try again" (and Done / View round try once more
//   on the way out).
// announceSaved: the score form's picks were saved; start with "✓ Saved."
// onClaimState(kind, openNames): passed on to ClaimLinks (what the claim
//   section shows: 'links', 'legacy' or 'none'; see ClaimLinks.js).
// onReadState(state): whether the round has been read: 'loading' (also
//   while `ready` is false, and when the picker goes away), 'ready' or
//   'hidden' (it couldn't be). Called after the render that shows it, so
//   the ref's needsSave() and save() already work then (PostRoundModal's
//   Done waits for it when the score form's picks failed to save).
//
// Pending mode (`pending`, in the score form, ScoreEntry.js): the same chips,
// search and names, but nothing is saved by the picker. The list lives in
// the form (`value` / `onChange`) and is saved right after the round is
// (CourseSearch.js). `locked`: in a round logged from a friend's tag or
// claim link, that friend, shown first as "@mike ✓" (linking the two rounds
// tags them back anyway); never in `value`, and counts toward the 7.
// `disabled`: while the round saves. `notice`: an extra line under the
// controls (the "played a week or more ago" hint). ref: { commitDraft() }:
// Save Round calls it so a name still sitting in the name box (typed, "Add"
// not tapped) is added, with the same rules as "Add", instead of being lost;
// it returns the list to save, or null when the box holds an email address
// or a phone number (the picker says "Just their name, please" and Save
// Round stops, so nothing is saved).
//
// Names only: Dogleg never keeps a non-user's contact details, so a "name"
// that looks like an email address or a phone number (looksLikeContact) is
// refused with that line, in both modes.

export const SHARE_TITLE = 'Our round on Dogleg'
const COPIED_MS = 2000
const MAX_RESULTS = 6

const SAVE_ERROR = "We couldn't save who you played with. Try again."

// A golfer from the recent chips or the search, as a partner entry
const asPartner = (golfer) => ({
  partner_id: golfer.id,
  username: golfer.username,
  full_name: golfer.full_name || null,
  avatar_url: golfer.avatar_url || null,
  partner_name: null,
  partner_round_id: null,
  partner_score: null,
})

const asNamedPartner = (name) => ({
  partner_id: null, username: null, full_name: null, avatar_url: null,
  partner_name: name, partner_round_id: null, partner_score: null,
})

const sameName = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase()

// The list with a typed name added (cleaned, at most PARTNER_NAME_MAX
// characters), the same list when that name is already on it, or null when
// it can't be added (nothing typed, an email address or phone number, or
// the group is full). `extra`: golfers counted toward the 7 but not on the
// list (pending mode's locked golfer).
function withName(list, raw, extra = 0) {
  const name = cleanPartnerName(raw).slice(0, PARTNER_NAME_MAX).trim()
  if (!name || looksLikeContact(name) || list.length + extra >= MAX_PARTNERS) return null
  if (list.some((p) => !p.partner_id && sameName(p.partner_name, name))) return list
  return [...list, asNamedPartner(name)]
}

// What a list would save as: used to tell whether anything changed
const signatureOf = (list) => list
  .map((p) => (p.partner_id ? `u:${p.partner_id}` : `n:${p.partner_name}`))
  .sort()
  .join('|')

// Only the database's own sentences for these codes are written for golfers
function describeSaveError(error) {
  const code = String(error?.code || '')
  const message = typeof error?.message === 'string' ? error.message.trim() : ''
  if ((code === '22023' || code === '42501') && message) return message
  return SAVE_ERROR
}

// The share sheet, else the clipboard (like InviteButton.js). Resolves to
// 'share', 'copy', 'manual' (copy it yourself) or 'cancelled'.
export async function shareOrCopy({ title, text }) {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text })
      return 'share'
    } catch (error) {
      // Closed the share sheet without picking an app: they changed their mind
      if (error?.name === 'AbortError') return 'cancelled'
      // Any other failure (e.g. sharing not allowed here): copy instead
    }
  }
  try {
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
      throw new Error('Clipboard unavailable')
    }
    await navigator.clipboard.writeText(text)
    return 'copy'
  } catch {
    return 'manual'
  }
}

function Avatar({ golfer, size = 'w-5 h-5' }) {
  if (golfer.avatar_url) {
    return <img src={golfer.avatar_url} alt="" className={`${size} rounded-full object-cover shrink-0`} />
  }
  return (
    <span className={`${size} rounded-full bg-green-100 text-green-700 text-[10px] font-semibold flex items-center justify-center shrink-0`} aria-hidden="true">
      {getInitials(golfer)}
    </span>
  )
}

// "Send Jake this round" for one friend who isn't on Dogleg
function SendRoundButton({ name, text }) {
  // 'idle' | 'copied' | 'manual'
  const [status, setStatus] = useState('idle')
  const busyRef = useRef(false)
  const timerRef = useRef(null)
  const mountedRef = useRef(false)
  const boxId = useId()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(timerRef.current)
    }
  }, [])

  const send = async () => {
    // A second tap while the share sheet is still open is ignored
    if (busyRef.current) return
    busyRef.current = true
    try {
      const result = await shareOrCopy({ title: SHARE_TITLE, text })
      if (result === 'share' || result === 'copy') trackEvent('partner_round_share', { method: result })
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
    <div>
      <button
        type="button"
        onClick={send}
        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-green-200 bg-green-50 text-sm font-medium text-green-800 hover:bg-green-100"
      >
        <span aria-hidden="true">📤</span>
        <span aria-live="polite" className="truncate">
          {status === 'copied' ? 'Copied. Paste it to them' : `Send ${name} this round`}
        </span>
      </button>
      {status === 'manual' && (
        <div className="mt-1.5">
          <label htmlFor={boxId} className="block text-xs text-gray-500 mb-1">Copy this and send it to {name}</label>
          <textarea
            id={boxId}
            readOnly
            rows={3}
            value={text}
            onFocus={(e) => e.target.select()}
            className="w-full px-3 py-2 text-xs text-gray-700 border border-gray-300 rounded-lg bg-gray-50"
          />
        </div>
      )}
    </div>
  )
}

// The chips, the follower search and "+ Add a friend who's not on Dogleg",
// shared by both modes. The list and what a tap does come from the mode:
//   selected        the list on screen (partner entries)
//   recent          recent partners for the chips ({ id, username, ... })
//   locked          a golfer shown first, ticked and fixed (pending mode)
//   full            no room for anyone else
//   busy            everything off (saving)
//   isPrivate       names only
//   onToggleGolfer(golfer), onRemove(partner), onAddName(raw) -> true when
//   the name box can close
// ref: { draftName(), clearDraft(), refuseDraft() }: what's typed in the
//   open name box ('' when it's closed or the group is full), empty and
//   close it, and say "Just their name, please" under it (an email address
//   or a phone number). The pickers add a name left there when the golfer
//   moves on (Save Round, Done) without tapping "Add".
const PartnerControls = forwardRef(function PartnerControls({
  selected, recent, locked = null, full, busy, isPrivate = false, onToggleGolfer, onRemove, onAddName,
}, ref) {
  const { user } = useAuth()
  const searchId = useId()
  // People who follow you, read the first time you search
  const [people, setPeople] = useState(null)
  const peopleRequestedRef = useRef(false)
  const [query, setQuery] = useState('')
  const [addingName, setAddingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  // "Just their name, please": the name box held an email or phone number
  const [nameError, setNameError] = useState(null)
  const nameInputRef = useRef(null)
  const nameErrorId = useId()
  const nameErrorRef = useRef(null)
  const resultsRef = useRef(null)

  // "Just their name, please" sits under the name box: once the keyboard has
  // come up (the box is focused when Save Round or Done stops on it), bring
  // the message into view so it isn't left under the keyboard
  useEffect(() => {
    if (!nameError) return undefined
    const timer = setTimeout(() => nameErrorRef.current?.scrollIntoView?.({ block: 'nearest' }), 350)
    return () => clearTimeout(timer)
  }, [nameError])

  const lockedId = locked?.id || null
  const isPicked = (golferId) => golferId === lockedId || selected.some((p) => p.partner_id === golferId)

  const submitName = (event) => {
    event.preventDefault()
    if (looksLikeContact(nameDraft)) {
      setNameError(CONTACT_NOT_NAME)
      return
    }
    if (onAddName(nameDraft)) {
      setNameDraft('')
      setAddingName(false)
    }
  }

  useImperativeHandle(ref, () => ({
    draftName: () => (addingName && !full ? nameDraft : ''),
    clearDraft: () => {
      setNameDraft('')
      setNameError(null)
      setAddingName(false)
    },
    refuseDraft: () => {
      setNameError(CONTACT_NOT_NAME)
      nameInputRef.current?.focus()
    },
  }))

  const loadPeople = async () => {
    if (peopleRequestedRef.current || !user?.id) return
    peopleRequestedRef.current = true
    // Only your followers: tagging someone who doesn't follow you is refused
    // (set_round_partners), so offering them would just end in an error
    const followers = await followService.getFollowers(user.id).catch(() => ({ data: [] }))
    const byId = new Map()
    for (const golfer of followers?.data || []) {
      if (golfer?.id && golfer.username && golfer.id !== user.id && !byId.has(golfer.id)) byId.set(golfer.id, golfer)
    }
    setPeople([...byId.values()].sort((a, b) => a.username.localeCompare(b.username)))
  }

  const term = query.trim().toLowerCase().replace(/^@/, '')
  const showResults = !!term && Array.isArray(people)
  const results = showResults
    ? people.filter((g) => !isPicked(g.id) && (
        g.username.toLowerCase().includes(term) || String(g.full_name || '').toLowerCase().includes(term)
      )).slice(0, MAX_RESULTS)
    : []

  // The search sits low in the score form, and the list opens under it: on
  // a phone with the keyboard up it could be hidden, so it's brought into
  // view when it appears or changes size
  useEffect(() => {
    if (showResults) resultsRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [showResults, results.length])

  const pickFromSearch = (golfer) => {
    onToggleGolfer(golfer)
    setQuery('')
  }

  // Chips: the locked golfer, recent partners (tap to tag or untag), then
  // anyone else on the list (search picks, names, the golfer a linked round
  // tagged back)
  const chips = isPrivate ? [] : recent.filter((g) => g.id !== lockedId)
  const recentIds = new Set(chips.map((g) => g.id))
  const others = selected.filter((p) => (!p.partner_id || !recentIds.has(p.partner_id)) && (!lockedId || p.partner_id !== lockedId))
  const showLocked = !!locked && !isPrivate

  return (
    <>
      {(showLocked || chips.length > 0 || others.length > 0) && (
        <div role="group" aria-label="Playing partners" className="mt-2 flex flex-wrap gap-1.5">
          {showLocked && (
            <button
              type="button"
              disabled
              aria-pressed="true"
              aria-label={`@${locked.username}, added from their round`}
              title={`@${locked.username}, added from their round`}
              className="inline-flex items-center gap-1.5 h-8 pl-1 pr-3 rounded-full text-[13px] border bg-green-600 border-green-600 text-white cursor-default"
            >
              <Avatar golfer={locked} />
              @{locked.username}
              <span aria-hidden="true">✓</span>
            </button>
          )}
          {chips.map((golfer) => {
            const on = isPicked(golfer.id)
            return (
              <button
                key={golfer.id}
                type="button"
                onClick={() => onToggleGolfer(golfer)}
                aria-pressed={on}
                disabled={busy || (!on && full)}
                className={`inline-flex items-center gap-1.5 h-8 pl-1 pr-3 rounded-full text-[13px] border transition-colors disabled:opacity-50 ${
                  on ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-green-300'
                }`}
              >
                <Avatar golfer={golfer} />
                @{golfer.username}
                {on && <span aria-hidden="true">✓</span>}
              </button>
            )
          })}
          {others.map((partner) => (
            <span
              key={partner.partner_id ? `u:${partner.partner_id}` : `n:${partner.partner_name.toLowerCase()}`}
              className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full text-[13px] bg-green-600 text-white"
            >
              {partnerLabel(partner)}
              {partner.partner_score !== null && partner.partner_score !== undefined && (
                <span className="tabular-nums opacity-80">· {partner.partner_score}</span>
              )}
              <button
                type="button"
                onClick={() => onRemove(partner)}
                disabled={busy}
                aria-label={`Remove ${partnerLabel(partner)}`}
                className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-green-700 disabled:opacity-50"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Search the people you know on Dogleg */}
      {!isPrivate && !full && (
        <div className="mt-2">
          <label htmlFor={searchId} className="sr-only">Search golfers who follow you</label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={loadPeople}
            disabled={busy}
            placeholder="Search golfers who follow you"
            autoComplete="off"
            // 16px, so iPhone Safari doesn't zoom the page in on focus
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          {showResults && (
            <ul ref={resultsRef} aria-label="Golfers you know" className="mt-1 border border-gray-100 rounded-lg divide-y divide-gray-100 overflow-hidden">
              {results.map((golfer) => (
                <li key={golfer.id}>
                  <button
                    type="button"
                    onClick={() => pickFromSearch(golfer)}
                    disabled={busy}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50"
                  >
                    <Avatar golfer={golfer} size="w-7 h-7" />
                    <span className="font-medium text-gray-900">@{golfer.username}</span>
                    {golfer.full_name && <span className="text-gray-500 truncate">{golfer.full_name}</span>}
                  </button>
                </li>
              ))}
              {results.length === 0 && (
                <li className="px-3 py-2 text-sm text-gray-500">
                  None of your followers match that.{' '}
                  {looksLikeContact(query) ? (
                    <span className="text-red-600">{CONTACT_NOT_NAME}</span>
                  ) : cleanPartnerName(query) && (
                    <button
                      type="button"
                      onClick={() => { if (onAddName(query)) setQuery('') }}
                      disabled={busy}
                      className="font-medium text-green-700 hover:underline"
                    >
                      Add “{cleanPartnerName(query).slice(0, PARTNER_NAME_MAX)}” by name
                    </button>
                  )}
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {/* A friend who isn't on Dogleg (yet): just their name */}
      {!full && (addingName ? (
        <form onSubmit={submitName} className="mt-2">
          <div className="flex gap-2">
            <input
              ref={nameInputRef}
              type="text"
              value={nameDraft}
              onChange={(e) => {
                setNameDraft(e.target.value)
                setNameError(null)
              }}
              maxLength={PARTNER_NAME_MAX}
              aria-label="Friend's name"
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrorId : undefined}
              placeholder="Their name, e.g. Jake"
              disabled={busy}
              // Opened by a tap on the button above, so the keyboard comes up
              autoFocus
              // 16px, so iPhone Safari doesn't zoom the page in on focus
              className={`flex-1 min-w-0 px-3 py-2 border ${nameError ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-green-500'} rounded-lg text-base focus:outline-none focus:ring-2`}
            />
            <button
              type="submit"
              disabled={busy || !cleanPartnerName(nameDraft)}
              className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-medium disabled:opacity-50"
            >
              Add
            </button>
          </div>
          {nameError && <p id={nameErrorId} ref={nameErrorRef} role="alert" className="mt-1 text-xs text-red-600">{nameError}</p>}
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAddingName(true)}
          disabled={busy}
          className="mt-2 text-sm font-medium text-green-700 hover:text-green-800 py-1"
        >
          + Add a friend who's not on Dogleg
        </button>
      ))}

      {full && (
        <p className="mt-2 text-xs text-gray-500">That's a full group: {MAX_PARTNERS} is the most for one round.</p>
      )}
    </>
  )
})

// Pending mode: "Who'd you play with?" inside the score form. Nothing is
// saved here: the picks are the form's (value / onChange) and are saved
// right after the round (CourseSearch.js). Reads only the recent partners
// (and, on a search, your followers). The heading, search and "+ Add a
// friend" show straight away and the recent chips fill in when they
// arrive, so Save Round doesn't jump down the screen on a slow connection.
// Renders nothing when the database doesn't have playing partners yet (the
// picks then save nothing).
const PendingPartnerPicker = forwardRef(function PendingPartnerPicker({
  value, onChange, locked = null, disabled = false, notice = null, className = '',
}, ref) {
  const { user } = useAuth()
  const headingId = useId()
  const controlsRef = useRef(null)
  // 'loading' | 'ready' | 'hidden'
  const [status, setStatus] = useState('loading')
  const [recent, setRecent] = useState([])
  const list = Array.isArray(value) ? value : []
  const lockedGolfer = locked?.id && locked?.username ? locked : null

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let reply
      try {
        reply = await partnersService.getRecentPartners(8)
      } catch (error) {
        reply = { data: [], error }
      }
      if (cancelled) return
      if (reply?.error?.missing) {
        setStatus('hidden')
        return
      }
      // Any other error: no chips (search and names still work)
      setRecent((reply?.error ? [] : reply?.data || []).filter((g) => g && g.id !== user?.id))
      setStatus('ready')
    })()
    return () => { cancelled = true }
    // Once, when the form opens (user?.id only filters the chips)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The locked golfer counts toward the group's 7
  const lockedCount = lockedGolfer ? 1 : 0

  // Save Round: a name still in the name box ("Dave" typed, "Add" not
  // tapped) is added like "Add" would, so the golfer who meant to tag Dave
  // isn't left without his claim link. Returns the list to save, or null
  // (Save Round stops) when the box holds an email or phone number.
  useImperativeHandle(ref, () => ({
    commitDraft: () => {
      const draft = controlsRef.current?.draftName() || ''
      if (looksLikeContact(draft)) {
        controlsRef.current?.refuseDraft()
        return null
      }
      const next = withName(list, draft, lockedCount)
      if (!next) return list
      controlsRef.current?.clearDraft()
      if (next !== list) onChange(next)
      return next
    },
  }))

  if (status === 'hidden') return null

  const full = list.length + lockedCount >= MAX_PARTNERS

  const toggleGolfer = (golfer) => {
    if (disabled || golfer.id === lockedGolfer?.id) return
    if (list.some((p) => p.partner_id === golfer.id)) {
      onChange(list.filter((p) => p.partner_id !== golfer.id))
    } else if (!full) {
      onChange([...list, asPartner(golfer)])
    }
  }

  const remove = (partner) => {
    if (disabled) return
    onChange(list.filter((p) => (partner.partner_id
      ? p.partner_id !== partner.partner_id
      : p.partner_id || !sameName(p.partner_name, partner.partner_name))))
  }

  const addName = (raw) => {
    if (disabled) return false
    const next = withName(list, raw, lockedCount)
    if (!next) return false
    if (next !== list) onChange(next)
    return true
  }

  return (
    <section aria-labelledby={headingId} className={`text-left ${className}`}>
      <h3 id={headingId} className="text-sm font-semibold text-gray-800">
        <span aria-hidden="true">👥 </span>Who'd you play with?
      </h3>
      <p className="text-xs text-gray-500 mt-0.5">
        Tag your group. Friends on Dogleg can add their score from your round.
      </p>
      <PartnerControls
        ref={controlsRef}
        selected={list}
        recent={recent}
        locked={lockedGolfer}
        full={full}
        busy={disabled}
        onToggleGolfer={toggleGolfer}
        onRemove={remove}
        onAddName={addName}
      />
      {notice && <p className="mt-2 text-xs text-gray-500">{notice}</p>}
    </section>
  )
})

const SavedPartnerPicker = forwardRef(function SavedPartnerPicker({
  round, ready = true, source = 'post_round', onSaved, className = '', note = null,
  retryPicks = null, retryError = null, announceSaved = false, onClaimState = null,
  onReadState = null,
}, ref) {
  const { user, profile } = useAuth()
  const roundId = round?.id
  const isPrivate = round?.is_private === true
  const headingId = useId()
  const controlsRef = useRef(null)
  // The score form's picks (a failed save to show again, or a save to
  // announce), as they are when the round is first read
  const formPicksRef = useRef({ retryPicks, retryError, announceSaved })
  formPicksRef.current = { retryPicks, retryError, announceSaved }
  const formPicksTakenRef = useRef(false)

  // 'loading' | 'ready' | 'hidden'
  const [status, setStatus] = useState('loading')
  const [saved, setSaved] = useState([])        // the list as the database has it
  const [selected, setSelected] = useState([])  // the list on screen
  const [recent, setRecent] = useState([])
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [error, setError] = useState(null)
  // The list whose save just failed: leaving with it doesn't try again
  const failedSignatureRef = useRef(null)
  const [justSaved, setJustSaved] = useState(false)
  // Bumped after each save, so the claim links are read again
  const [claimRefreshKey, setClaimRefreshKey] = useState(0)

  const onReadStateRef = useRef(onReadState)
  onReadStateRef.current = onReadState

  useEffect(() => {
    if (!ready || !isUuid(roundId)) return undefined
    // Find out once per page load whether the database has claim links, so
    // the claim section shows the right thing straight after a save (one
    // shared check; until it answers, the section shows today's buttons)
    if (claimsKnownInstalled() === null) claimService.claimsInstalled()
    let cancelled = false
    ;(async () => {
      const [current, recentReply] = await Promise.all([
        partnersService.getRoundPartners([roundId]),
        // A private round can only have names on it
        isPrivate ? Promise.resolve({ data: [] }) : partnersService.getRecentPartners(8),
      ])
      if (cancelled) return
      if (current.error) {
        setStatus('hidden')
        return
      }
      const list = current.data[roundId] || []
      setSaved(list)
      setSelected(list)
      setRecent((recentReply.data || []).filter((g) => g.id !== user?.id))
      // The score form's picks, once: a failed save shows them on the list
      // (not saved yet) with why and "Try again"; a save says so
      const form = formPicksRef.current
      if (!formPicksTakenRef.current && (Array.isArray(form.retryPicks) || form.announceSaved)) {
        formPicksTakenRef.current = true
        if (Array.isArray(form.retryPicks) && form.retryPicks.length > 0) {
          const merged = mergePartnerLists(list, form.retryPicks).list
          if (signatureOf(merged) !== signatureOf(list)) {
            setSelected(merged)
            setError(describeSaveError(form.retryError))
          }
        } else if (form.announceSaved) {
          setJustSaved(true)
        }
      }
      setStatus('ready')
    })()
    return () => { cancelled = true }
    // user?.id only filters the chips; reading again for it isn't needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, roundId, isPrivate])

  const dirty = status === 'ready' && signatureOf(selected) !== signatureOf(saved)
  const full = selected.length >= MAX_PARTNERS
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  // Back in the app (from the group chat, say) with claim links installed:
  // read the round's partners again, unless a change is waiting to be saved,
  // so a name claimed meanwhile shows as that golfer (and a later save keeps
  // them)
  const rereadPartners = useCallback(async () => {
    if (!isUuid(roundId) || dirtyRef.current || savingRef.current) return
    const current = await partnersService.getRoundPartners([roundId])
    if (current.error || dirtyRef.current || savingRef.current) return
    const list = current.data[roundId] || []
    setSaved(list)
    setSelected(list)
  }, [roundId])

  // Saves the given list (the one on screen, or the one an add just made)
  const saveList = async (list) => {
    if (status !== 'ready' || savingRef.current) return false
    if (signatureOf(list) === signatureOf(saved)) return true
    const signature = signatureOf(list)
    savingRef.current = true
    setSaving(true)
    setError(null)
    const partnerIds = list.filter((p) => p.partner_id).map((p) => p.partner_id)
    const names = list.filter((p) => !p.partner_id).map((p) => p.partner_name)
    // The golfers shown on the saved list and taken off now. The database
    // needs them only once it has claim links (a claimed friend taken off,
    // with their name typed again), so they aren't sent when it's known not
    // to have them.
    const droppedIds = claimsKnownInstalled() === false ? [] : saved
      .filter((p) => p.partner_id && !partnerIds.includes(p.partner_id))
      .map((p) => p.partner_id)
    const { data, error: saveError } = await partnersService.setRoundPartners(
      roundId, droppedIds.length > 0 ? { partnerIds, names, droppedIds } : { partnerIds, names })
    savingRef.current = false
    setSaving(false)
    if (saveError) {
      failedSignatureRef.current = signature
      setError(describeSaveError(saveError))
      return false
    }
    failedSignatureRef.current = null
    // Counts only, never who
    trackEvent('partners_saved', { source, golfers: partnerIds.length, names: names.length })
    setSaved(data)
    setSelected(data)
    setJustSaved(true)
    setClaimRefreshKey((n) => n + 1)
    onSaved?.(data)
    return true
  }

  const change = (next) => {
    setSelected(next)
    setError(null)
    setJustSaved(false)
  }

  // What's typed in the name box ("Add" not tapped)
  const draftText = () => (status === 'ready' ? controlsRef.current?.draftName() || '' : '')
  // The list on screen plus that name, so Done or "Save changes" doesn't
  // drop it
  const withDraft = () => (status === 'ready' && withName(selected, draftText())) || selected
  // An email or phone number left in the name box: refused once (the
  // picker says why and the screen stays); a second tap leaves without it
  const refusedDraftRef = useRef(null)
  const contactDraft = () => {
    const draft = draftText()
    return looksLikeContact(draft) && refusedDraftRef.current !== draft ? draft : null
  }

  const save = ({ draft = true } = {}) => {
    if (savingRef.current) return Promise.resolve(false)
    const contact = draft ? contactDraft() : null
    if (contact) {
      refusedDraftRef.current = contact
      controlsRef.current?.refuseDraft()
      return Promise.resolve(false)
    }
    const list = draft ? withDraft() : selected
    if (list !== selected) {
      controlsRef.current?.clearDraft()
      change(list)
    }
    return saveList(list)
  }

  useImperativeHandle(ref, () => ({
    needsSave: ({ draft = true } = {}) => {
      if (status !== 'ready' || savingRef.current) return false
      if (draft && contactDraft()) return true
      const list = draft ? withDraft() : selected
      return signatureOf(list) !== signatureOf(saved) && failedSignatureRef.current !== signatureOf(list)
    },
    save,
  }))

  // Whether the round has been read (onReadState), in the same commit as
  // the render that shows it and after the ref above is updated, so the
  // screen never shows the list and "isn't saved yet" together, and a
  // caller waiting for it can use needsSave() / save() straight away.
  // 'loading' again when the picker goes away (as it does under the Share
  // card).
  useLayoutEffect(() => { onReadStateRef.current?.(status) }, [status])
  useLayoutEffect(() => () => onReadStateRef.current?.('loading'), [])

  if (status !== 'ready') return null

  const isPicked = (golferId) => selected.some((p) => p.partner_id === golferId)

  // Adding someone saves at once (their claim link, or their tag, is ready
  // straight away). Taking someone off waits for "Save changes": taking off
  // a friend who claimed their name also undoes the follow their claim made,
  // so a stray tap on × shouldn't do that by itself.
  const addAndSave = (next) => {
    change(next)
    saveList(next)
  }

  const toggleGolfer = (golfer) => {
    if (saving) return
    if (isPicked(golfer.id)) {
      change(selected.filter((p) => p.partner_id !== golfer.id))
    } else if (!full) {
      addAndSave([...selected, asPartner(golfer)])
    }
  }

  const remove = (partner) => {
    if (saving) return
    change(selected.filter((p) => (partner.partner_id
      ? p.partner_id !== partner.partner_id
      : p.partner_id || !sameName(p.partner_name, partner.partner_name))))
  }

  const addName = (raw) => {
    if (saving) return false
    const next = withName(selected, raw)
    if (!next) return false
    if (next !== selected) addAndSave(next)
    return true
  }

  const savedNames = saved.filter((p) => !p.partner_id)
  // Both links say they came from here (channel partner), and the round's
  // link names you, so a friend who joins from either one follows you
  const inviteUrl = buildInviteUrl(profile?.username, 'partner')
  const roundUrl = roundShareUrl(round, { via: profile?.username, channel: 'partner' })
  const shareText = partnerShareText({ place: roundPlace(round), roundUrl, inviteUrl })

  return (
    <section aria-labelledby={headingId} className={`text-left ${className}`}>
      <h3 id={headingId} className="text-sm font-semibold text-gray-800">
        <span aria-hidden="true">👥 </span>Who'd you play with?
      </h3>
      <p className="text-xs text-gray-500 mt-0.5">
        {isPrivate
          ? "This round is private, so add your group by name."
          : 'Tag your group. Friends on Dogleg can add their score from your round.'}
      </p>
      {/* An extra line from the screen showing the picker (the weekly card's
          Playing Partners hole). Not for a private round, which can't count. */}
      {note && !isPrivate && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}

      <PartnerControls
        ref={controlsRef}
        selected={selected}
        recent={recent}
        full={full}
        busy={saving}
        isPrivate={isPrivate}
        onToggleGolfer={toggleGolfer}
        onRemove={remove}
        onAddName={addName}
      />

      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}

      {dirty ? (
        <button
          type="button"
          onClick={() => save()}
          disabled={saving}
          className="mt-3 w-full py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold disabled:opacity-60"
        >
          {saving ? 'Saving…' : error ? 'Try again' : 'Save changes'}
        </button>
      ) : justSaved && (
        <p role="status" className="mt-2 text-xs font-medium text-green-700">
          ✓ Saved.{saved.some((p) => p.partner_id) ? ' Tagged golfers can add their score from your round.' : ''}
        </p>
      )}

      {/* Friends who aren't on Dogleg: their claim links (before the
          database has those, "Send Jake this round" as before) */}
      {saved.length > 0 && (
        // data-claim-links: the post-round screen's "Send Dave their link"
        // scrolls here
        <div data-claim-links="">
          <ClaimLinks
            round={round}
            savedNames={savedNames}
            refreshKey={claimRefreshKey}
            onComeBack={rereadPartners}
            onClaimState={onClaimState}
            legacy={savedNames.length > 0 ? (
              <div className="mt-3 space-y-2">
                {savedNames.map((partner) => (
                  <SendRoundButton key={partner.partner_name.toLowerCase()} name={partner.partner_name} text={shareText} />
                ))}
              </div>
            ) : null}
          />
        </div>
      )}
    </section>
  )
})

const PartnerPicker = forwardRef(function PartnerPicker({ pending = false, ...props }, ref) {
  if (pending) return <PendingPartnerPicker ref={ref} {...props} />
  return <SavedPartnerPicker ref={ref} {...props} />
})

export default PartnerPicker
