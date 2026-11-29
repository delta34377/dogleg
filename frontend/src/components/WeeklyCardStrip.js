import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { cardService } from '../services/cardService'
import { cupEndsLabel } from './WeeklyCupCard'
import { GETTING_STARTED_EVENT, isNewAccount, readGettingStartedState } from './GettingStartedCard'
import InviteButton from './InviteButton'
import HoleMark from './HoleMark'
import CardHowItWorks from './CardHowItWorks'
import { buildInviteUrl, markInviteShared } from '../utils/invite'
import { trackEvent } from '../utils/track'
import {
  CARD_UPDATED_EVENT, MARK_LABELS, collapsedSummary, holeByKey, holeStepText, introLine, markIntroSeen, readCardOpen,
  readIntroSeen, readRevealSeen, revealLines, shareText, shouldShowReveal, writeCardOpen, writeRevealSeen,
} from '../utils/weeklyCard'

// "⛳ Your weekly card": one slim strip at the top of the Feed, just above
// the Dogleg Cup (docs/weekly_card.md). Every Monday each golfer gets a
// blank six-hole social scorecard: post a round, cheer friends' rounds, get
// answered, welcome a new golfer, play with a Dogleg friend, bring a friend
// in. Scored like golf with no bogeys, so a skipped hole just stays blank.
//
//   Collapsed (the default): the title, a line on where the card stands and
//   what's left (up to two lines, so the "what's left" part is never cut
//   off on a phone), and the six holes as small marks.
//   Expanded: a row per hole with what's done, what's next and at most one
//   button, then "How the card works" and, once the golfer has a signed
//   card, "Your Card Book →".
//   Monday reveal (Monday to Wednesday, after a signed week): last week's
//   result, with Share card and ×, in place of the strip.
//   Intro (once ever): the first time it shows, it opens expanded with one
//   line saying what it is.
//
// Data: cardService.getWeeklyCard (get_weekly_card in
// database/weekly_card.sql), read when the strip first shows and on every
// Feed refresh (refreshKey), like the Cup. A failed refresh keeps the card
// already on screen. A comment the golfer posts re-reads the card
// (cardService.checkProgress), which announces 'dogleg:card-updated'.
// It renders nothing while the database doesn't have the function yet, while
// the feature is switched off, if the first read fails, or while the
// Getting started checklist is showing (a new golfer sees one card at the
// top; their weekly card is still scored). Hiding or finishing the
// checklist shows the strip straight away ('dogleg:getting-started').
//
// Remembered in this browser only (utils/weeklyCard.js):
//   dogleg_weekly_card_open:<userId>    '1' while it's expanded
//   dogleg_weekly_card_reveal:<userId>  the last-week reveal dismissed
//   dogleg_weekly_card_intro:<userId>   '1' once the intro has shown

const COPIED_MS = 2000

const PILL = 'flex-shrink-0 inline-flex items-center min-h-[28px] px-2.5 text-xs font-medium text-green-700 bg-green-50 rounded-full hover:bg-green-100'
// The shared InviteButton made pill-sized for a row (its own classes are
// for a full-width button; these child selectors win over them)
const INVITE_PILL = 'flex-shrink-0 [&_button]:w-auto [&_button]:px-2.5 [&_button]:py-1 [&_button]:gap-1 [&_button]:text-xs [&_button]:rounded-full [&_svg]:w-3.5 [&_svg]:h-3.5'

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

function HoleMarks({ holes, label }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {holes.map((hole) => <HoleMark key={hole.key} number={hole.number} name={hole.name} mark={hole.mark} />)}
    </div>
  )
}

function HoleRow({ hole, card, onCta, onInviteShared }) {
  const { text, sub, cta } = holeStepText(hole, card)
  let action = null
  if (cta?.kind === 'invite') {
    action = <InviteButton variant="secondary" label={cta.label} className={INVITE_PILL} onShared={onInviteShared} />
  } else if (cta?.to) {
    action = (
      <Link to={cta.to} onClick={() => onCta(hole.key)} className={PILL}>
        {cta.label}
      </Link>
    )
  }

  return (
    <li className="flex items-center gap-3 py-1.5 min-h-[44px]">
      <span aria-hidden="true" className="flex-shrink-0">
        <HoleMark number={hole.number} name={hole.name} mark={hole.mark} size="md" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">
          {hole.number} · {hole.name}
          <span className="font-normal text-gray-400"> · {MARK_LABELS[hole.mark] || '—'}</span>
        </p>
        <p className="text-xs text-gray-600">{text}</p>
        {sub && <p className="text-[11px] text-gray-400">{sub}</p>}
      </div>
      {action}
    </li>
  )
}

function Reveal({ card, canShare, copied, onShare, onDismiss }) {
  const { headline, news, friends } = revealLines(card)
  return (
    <section className="mb-2 bg-green-50 rounded-xl shadow-sm border border-green-100 p-3" aria-label="Last week's card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-gray-900">{headline}</h2>
          {news && <p className="mt-0.5 text-xs text-gray-700">{news}</p>}
          {friends && (
            <p className="mt-0.5 text-xs text-gray-600">
              Also in the red:{' '}
              {friends.people.map((person, i) => (
                <span key={person.username}>
                  {i > 0 && ', '}
                  <Link
                    to={`/profile/${encodeURIComponent(person.username)}`}
                    className="font-medium text-gray-800 hover:text-green-700 hover:underline"
                  >
                    @{person.username}
                  </Link>
                  {` ${person.score}`}
                </span>
              ))}
              {friends.more > 0 && ` +${friends.more} more`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss last week's card"
          className="-mr-1 -mt-1 p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-green-100 text-lg leading-none flex-shrink-0"
        >
          ×
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <HoleMarks holes={card.last_week.holes.map((h) => ({ ...holeByKey(h.key), mark: h.mark }))} label="Last week's holes" />
        {canShare && (
          <button
            type="button"
            onClick={onShare}
            className="flex-shrink-0 inline-flex items-center min-h-[28px] px-3 text-xs font-medium text-green-800 bg-white border border-green-200 rounded-full hover:bg-green-100"
          >
            <span aria-live="polite">{copied ? 'Copied' : 'Share card'}</span>
          </button>
        )}
      </div>
    </section>
  )
}

// active: false while the app shell keeps the Feed mounted but hidden (the
// golfer is on another page; see Feed.js)
function WeeklyCardStrip({ refreshKey = 0, active = true }) {
  const { user, profile } = useAuth()
  const userId = user?.id || null
  // { userId, data }: the card and whose it is, so a different account
  // signing in on this browser never sees the last one's card
  const [card, setCard] = useState(null)
  const [open, setOpen] = useState(() => readCardOpen(userId))
  const [howto, setHowto] = useState(false)
  const [revealSeen, setRevealSeen] = useState(() => readRevealSeen(userId))
  const [copied, setCopied] = useState(false)
  // The one-time intro: 'unknown' until the strip first shows, then
  // 'showing' (the first time ever) or 'done'
  const [introState, setIntroState] = useState('unknown')
  // The database doesn't have get_weekly_card yet: stop asking until a reload
  const missingRef = useRef(false)
  const loadIdRef = useRef(0)
  const mountedRef = useRef(true)
  const copiedTimerRef = useRef(null)
  const shownRevealRef = useRef(null)
  const shareBusyRef = useRef(false)
  const titleId = useId()
  const bodyId = useId()

  // The Getting started checklist is showing: it's the one card at the top.
  // (Read from this browser on every render. The checklist also announces
  // its × and its "all done": that re-renders the strip so it shows at once,
  // and still counts when this browser blocks storage.)
  const [checklist, setChecklist] = useState(null)
  const checklistState = readGettingStartedState(userId) || (checklist?.userId === userId ? checklist.state : null)
  const gated = !!userId && isNewAccount(user) && !checklistState

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(copiedTimerRef.current)
    }
  }, [])

  // A different account signed in on this browser: start from its own state
  const userIdRef = useRef(userId)
  useEffect(() => {
    if (userIdRef.current === userId) return
    userIdRef.current = userId
    loadIdRef.current += 1
    cardService.forgetCard?.()
    setCard(null)
    setOpen(readCardOpen(userId))
    setRevealSeen(readRevealSeen(userId))
    setIntroState('unknown')
    setHowto(false)
  }, [userId])

  // Leaving the Feed: close the "How your weekly card works" sheet. It's a
  // portal into <body>, so hiding the Feed would leave it over the next page
  // with scrolling locked (e.g. the sheet, then the phone's Back button).
  // The Feed's own closeOverlays can't reach it: it only rebuilds the round
  // cards, and the strip sits above them.
  useEffect(() => {
    if (!active) setHowto(false)
  }, [active])

  // First read, and again on every Feed refresh. A failed refresh keeps the
  // card already on screen; only a newer read may replace it.
  useEffect(() => {
    if (!userId || gated || missingRef.current) return undefined
    let cancelled = false
    const loadId = ++loadIdRef.current
    Promise.resolve(cardService.getWeeklyCard({ remember: true })).then((reply) => {
      if (cancelled || loadId !== loadIdRef.current) return
      const { data, error } = reply || {}
      if (error) {
        if (error.missing) {
          missingRef.current = true
          setCard(null)
        }
        return
      }
      // (null: the feature is switched off)
      setCard(data ? { userId, data } : null)
    }, () => {})
    return () => { cancelled = true }
  }, [userId, refreshKey, gated])

  // The Getting started checklist was hidden or finished: look again
  useEffect(() => {
    if (!userId) return undefined
    const onChecklist = (event) => {
      const { userId: whose, state } = event?.detail || {}
      if (whose === userId && (state === 'dismissed' || state === 'done')) setChecklist({ userId, state })
    }
    window.addEventListener(GETTING_STARTED_EVENT, onChecklist)
    return () => window.removeEventListener(GETTING_STARTED_EVENT, onChecklist)
  }, [userId])

  // A comment just re-read the card (cardService.checkProgress)
  useEffect(() => {
    if (!userId) return undefined
    const onUpdated = (event) => {
      // (newer than any read still on its way)
      loadIdRef.current += 1
      const next = event?.detail
      setCard(next && typeof next === 'object' ? { userId, data: next } : null)
    }
    window.addEventListener(CARD_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(CARD_UPDATED_EVENT, onUpdated)
  }, [userId])

  const data = card && card.userId === userId ? card.data : null
  const visible = !!data && !gated && Array.isArray(data.holes)
  const reveal = visible && shouldShowReveal(data, revealSeen, new Date())
  const revealWeek = reveal ? data.last_week.week_start : null
  const revealTier = reveal ? data.last_week.tier : null

  // The intro is decided the first time the strip itself shows (not while
  // the reveal is up), and drawn expanded straight away, with no flash
  const introPending = introState === 'unknown' && visible && !reveal && !readIntroSeen(userId)
  const showIntro = introState === 'showing' || introPending
  useEffect(() => {
    if (introState !== 'unknown' || !visible || reveal) return
    const first = !readIntroSeen(userId)
    if (first) markIntroSeen(userId)
    setIntroState(first ? 'showing' : 'done')
  }, [introState, visible, reveal, userId])

  useEffect(() => {
    if (!revealWeek || shownRevealRef.current === revealWeek) return
    shownRevealRef.current = revealWeek
    trackEvent('card_reveal_shown', { tier: revealTier })
  }, [revealWeek, revealTier])

  const closeHowto = useCallback(() => setHowto(false), [])

  if (!visible) return null

  if (reveal) {
    const canShare = typeof navigator !== 'undefined'
      && (typeof navigator.share === 'function' || typeof navigator.clipboard?.writeText === 'function')

    const showCopied = () => {
      if (!mountedRef.current) return
      setCopied(true)
      clearTimeout(copiedTimerRef.current)
      copiedTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setCopied(false)
      }, COPIED_MS)
    }

    // Sharing doesn't dismiss the reveal. (A second tap while the share
    // sheet is still open is ignored, like InviteButton.)
    const share = async () => {
      if (shareBusyRef.current) return
      shareBusyRef.current = true
      const text = shareText({ lastWeek: data.last_week, inviteUrl: buildInviteUrl(profile?.username) })
      try {
        if (typeof navigator.share === 'function') {
          try {
            await navigator.share({ text })
            trackEvent('card_reveal_share', { tier: revealTier })
            return
          } catch (error) {
            // Closing the share sheet: they changed their mind
            if (error?.name === 'AbortError') return
            // Any other failure: copy instead
          }
        }
        try {
          await navigator.clipboard.writeText(text)
          trackEvent('card_reveal_share', { tier: revealTier })
          showCopied()
        } catch {
          // Copying is blocked too: nothing more to try
        }
      } finally {
        shareBusyRef.current = false
      }
    }

    const dismiss = () => {
      writeRevealSeen(userId, revealWeek)
      setRevealSeen(revealWeek)
      trackEvent('card_reveal_dismiss')
    }

    return <Reveal card={data} canShare={canShare} copied={copied} onShare={share} onDismiss={dismiss} />
  }

  const isOpen = open || showIntro

  // "Your Card Book →" only once there is a Card Book to land on: the
  // profile doesn't draw it until the golfer has a signed card (CardBook,
  // bookHasContent), and a link to nothing looks broken. A signed card this
  // season, or a signed last week, means the book is there (any signed card
  // gives it a card PR). A golfer whose only cards are from an earlier
  // season gets the link back with their next signed card.
  const hasBook = (data.season?.signed || 0) > 0 || !!data.last_week

  const toggle = () => {
    const next = !isOpen
    setOpen(next)
    writeCardOpen(userId, next)
    if (showIntro) setIntroState('done')
    trackEvent('card_strip_toggle', { open: next })
  }

  const onCta = (hole) => trackEvent('card_hole_cta', { hole })

  const onInviteShared = () => {
    markInviteShared(userId)
    trackEvent('card_hole_cta', { hole: 'friend' })
    trackEvent('invite_share', { from: 'weekly_card' })
  }

  const openHowto = () => {
    setHowto(true)
    trackEvent('card_howto_open')
  }

  return (
    <section className="mb-2 bg-white rounded-xl shadow-sm border border-gray-100 p-3" aria-labelledby={titleId}>
      {/* The title and the chevron on top, the summary and the six marks
          under them. (Marks beside both lines left a 375px phone about
          150px for each line, which cut "ends Sunday" and most of the
          summary; this way the title fits and the summary gets ~200px.) */}
      <div className="flex items-center gap-2">
        <h2 id={titleId} className={`min-w-0 flex-1 text-sm font-semibold text-gray-900 ${isOpen ? '' : 'truncate'}`}>
          <span aria-hidden="true">⛳ </span>Your weekly card
          <span className="font-normal text-gray-500"> · {cupEndsLabel(data.ends_at)}</span>
        </h2>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={isOpen ? bodyId : undefined}
          aria-label={isOpen ? 'Hide your weekly card' : 'Show your weekly card'}
          className="-mr-1.5 -my-1.5 p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 flex-shrink-0"
        >
          <Chevron open={isOpen} />
        </button>
      </div>
      {/* The summary wraps to a second line rather than being cut: its end
          is the nudge ("2 more under for a red ring"), and a 375px phone
          has only about 200px beside the marks */}
      <div className="mt-1 flex items-center gap-2">
        <p className={`min-w-0 flex-1 text-xs text-gray-500 ${isOpen ? '' : 'line-clamp-2'}`}>{collapsedSummary(data)}</p>
        <HoleMarks holes={data.holes} label="This week's holes" />
      </div>

      {isOpen && (
        <div id={bodyId}>
          {showIntro && <p className="mt-2 text-xs text-green-700">{introLine(data)}</p>}
          <ul className="mt-1.5 divide-y divide-gray-50" aria-label="Your six holes">
            {data.holes.map((hole) => (
              <HoleRow key={hole.key} hole={hole} card={data} onCta={onCta} onInviteShared={onInviteShared} />
            ))}
          </ul>
          <div className="mt-1 pt-2 border-t border-gray-100 flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={openHowto}
              className="min-h-[32px] font-medium text-gray-600 hover:text-green-700 hover:underline"
            >
              How the card works
            </button>
            {hasBook && (
              <Link to="/profile#card-book" className="min-h-[32px] inline-flex items-center font-medium text-green-700 hover:underline">
                Your Card Book<span aria-hidden="true">&nbsp;→</span>
              </Link>
            )}
          </div>
        </div>
      )}

      {howto && <CardHowItWorks card={data} onClose={closeHowto} />}
    </section>
  )
}

export default WeeklyCardStrip
