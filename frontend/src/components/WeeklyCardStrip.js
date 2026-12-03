import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { loadWeeklyCard, useWeeklyCard } from '../services/weeklyStore'
import { cupEndsLabel } from './WeeklyCupCard'
import { GETTING_STARTED_EVENT, isNewAccount, readGettingStartedState } from './GettingStartedCard'
import InviteButton from './InviteButton'
import HoleMark from './HoleMark'
import CardHowItWorks from './CardHowItWorks'
import { buildInviteUrl, markInviteShared } from '../utils/invite'
import { trackEvent } from '../utils/track'
import {
  MARK_LABELS, collapsedSummary, firstRevealShow, holeByKey, holeStepText, introLine, markIntroSeen, readCardOpen,
  readIntroSeen, readRevealSeen, revealLines, shouldShowReveal, writeCardOpen, writeRevealSeen,
} from '../utils/weeklyCard'

// "⛳ Your weekly card" (docs/weekly_card.md). Every Monday each golfer gets
// a blank six-hole social scorecard: post a round, cheer friends' rounds,
// get answered, welcome a new golfer, play with a Dogleg friend, bring a
// friend in. Scored like golf with no bogeys, so a skipped hole just stays
// blank.
//
// Where it shows: inside the "This week" sheet (components/WeeklySheet.js),
// which opens from the top-bar chip ("⛳ −2", WeeklyCardChip.js) and from the
// Feed's "This week" card (ThisWeekCard.js). That is mode="sheet":
//   - always open: no chevron, nothing remembered about open or closed;
//   - the Monday reveal (Monday to Wednesday, after a signed week): last
//     week's result, with Share card and ×, above this week's card (its ×
//     moves focus to "Your weekly card", so it never drops out of the
//     sheet);
//   - the intro (once ever): one line above the rows saying what it is;
//   - a row per hole with what's done, what's next and at most one button
//     (every button at least 32px tall: it's a phone's bottom sheet),
//     then "How the card works" (a pop-up on top of the sheet, marked as
//     the sheet's own) and, once the golfer has a signed card,
//     "Your Card Book →";
//   - never hidden by the Getting started checklist (the golfer asked for it).
//
// mode="feed" (the default) is the slim strip that used to sit at the top
// of the Feed. Nothing draws it there any more (the Feed starts with
// rounds), but it still works: collapsed by default, its open/closed state
// remembered, the reveal in place of the strip, and hidden while the Getting
// started checklist is showing ('dogleg:getting-started' shows it again).
//
// Data: the shared copy of this week's card (services/weeklyStore.js), the
// same one the chip and the "This week" card show. It's read when the top
// bar first shows and on every Feed refresh; a comment the golfer posts
// re-reads it (cardService.checkProgress). In the feed mode the strip also
// asks for a read on its own refreshKey, like the Cup. A failed refresh
// keeps the card already there. It renders nothing while the database
// doesn't have get_weekly_card yet, while the feature is switched off, or if
// the first read fails.
//
// Analytics: card_reveal_shown counts each reveal once per page load (the
// sheet is drawn afresh every time it opens; the Feed's "This week" card
// counts its reveal line the same way), card_reveal_share,
// card_reveal_dismiss, card_hole_cta, card_howto_open, and in the feed mode
// card_strip_toggle.
//
// Remembered in this browser only (utils/weeklyCard.js):
//   dogleg_weekly_card_open:<userId>    '1' while it's expanded (feed mode)
//   dogleg_weekly_card_reveal:<userId>  the last-week reveal dismissed
//   dogleg_weekly_card_intro:<userId>   '1' once the intro has shown

const COPIED_MS = 2000

const PILL = 'flex-shrink-0 inline-flex items-center min-h-[32px] px-2.5 text-xs font-medium text-green-700 bg-green-50 rounded-full hover:bg-green-100'
// The shared InviteButton made pill-sized for a row (its own classes are
// for a full-width button; these child selectors win over them)
const INVITE_PILL = 'flex-shrink-0 [&_button]:w-auto [&_button]:min-h-[32px] [&_button]:px-2.5 [&_button]:py-1 [&_button]:gap-1 [&_button]:text-xs [&_button]:rounded-full [&_svg]:w-3.5 [&_svg]:h-3.5'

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
    action = <InviteButton variant="secondary" label={cta.label} className={INVITE_PILL} channel="card" onShared={onInviteShared} />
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

function Reveal({ card, canShare, copied, onShare, onDismiss, Heading = 'h2' }) {
  const { headline, news, friends } = revealLines(card)
  return (
    <section className="mb-2 bg-green-50 rounded-xl shadow-sm border border-green-100 p-3" aria-label="Last week's card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <Heading className="text-sm font-semibold text-gray-900">{headline}</Heading>
          {news && <p className="mt-0.5 text-xs text-gray-700">{news}</p>}
          {friends && (
            <p className="mt-0.5 text-xs text-gray-600">
              Also in the red:{' '}
              {/* (each name keeps its score on its line; the links are
                  32px tall tap targets) */}
              {friends.people.map((person, i) => (
                <Fragment key={person.username}>
                  {i > 0 && ', '}
                  <span className="whitespace-nowrap">
                    <Link
                      to={`/profile/${encodeURIComponent(person.username)}`}
                      className="inline-flex items-center min-h-[32px] font-medium text-gray-800 hover:text-green-700 hover:underline"
                    >
                      @{person.username}
                    </Link>
                    {` ${person.score}`}
                  </span>
                </Fragment>
              ))}
              {friends.more > 0 && <> <span className="whitespace-nowrap">{`+${friends.more} more`}</span></>}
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
            className="flex-shrink-0 inline-flex items-center min-h-[32px] px-3 text-xs font-medium text-green-800 bg-white border border-green-200 rounded-full hover:bg-green-100"
          >
            <span aria-live="polite">{copied ? 'Link copied' : 'Share my link'}</span>
          </button>
        )}
      </div>
    </section>
  )
}

// mode: 'feed' (the slim strip, collapsed by default) or 'sheet' (inside
// the "This week" sheet: always open, never gated).
// refreshKey and active are the feed mode's: the Feed's refresh number, and
// false while the app shell keeps the Feed mounted but hidden (see Feed.js).
function WeeklyCardStrip({ mode = 'feed', refreshKey = 0, active = true }) {
  const sheet = mode === 'sheet'
  const { user, profile } = useAuth()
  const userId = user?.id || null
  const { status, card: data } = useWeeklyCard(userId)
  const [open, setOpen] = useState(() => readCardOpen(userId))
  const [howto, setHowto] = useState(false)
  const [revealSeen, setRevealSeen] = useState(() => readRevealSeen(userId))
  const [copied, setCopied] = useState(false)
  // The one-time intro: 'unknown' until the strip first shows, then
  // 'showing' (the first time ever) or 'done'
  const [introState, setIntroState] = useState('unknown')
  const mountedRef = useRef(true)
  const copiedTimerRef = useRef(null)
  const shownRevealRef = useRef(null)
  const shareBusyRef = useRef(false)
  // Dismissing the reveal moves focus to the card's title (the × that had
  // it is gone)
  const titleRef = useRef(null)
  const focusTitleRef = useRef(false)
  const titleId = useId()
  const bodyId = useId()
  const Heading = sheet ? 'h3' : 'h2'

  // The Getting started checklist is showing: it's the one card at the top
  // of the Feed. (Read from this browser on every render. The checklist also
  // announces its × and its "all done": that re-renders the strip so it
  // shows at once, and still counts when this browser blocks storage.) Never
  // in the sheet: the golfer opened it.
  const [checklist, setChecklist] = useState(null)
  const checklistState = readGettingStartedState(userId) || (checklist?.userId === userId ? checklist.state : null)
  const gated = !sheet && !!userId && isNewAccount(user) && !checklistState

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(copiedTimerRef.current)
    }
  }, [])

  // A different account signed in on this browser: start from its own state
  // (the shared copy starts it from its own card)
  const userIdRef = useRef(userId)
  useEffect(() => {
    if (userIdRef.current === userId) return
    userIdRef.current = userId
    setOpen(readCardOpen(userId))
    setRevealSeen(readRevealSeen(userId))
    setIntroState('unknown')
    setHowto(false)
  }, [userId])

  // Leaving the Feed: close the "How your weekly card works" sheet. It's a
  // portal into <body>, so hiding the Feed would leave it over the next page
  // with scrolling locked (e.g. the sheet, then the phone's Back button).
  // (In the "This week" sheet, moving page closes the whole sheet.)
  useEffect(() => {
    if (!active) setHowto(false)
  }, [active])

  // Feed mode: read on first show and on every Feed refresh. The sheet
  // shows the copy the top bar already read (asking only if nothing was).
  useEffect(() => {
    if (!userId || gated) return
    loadWeeklyCard(userId, sheet ? undefined : { key: refreshKey })
  }, [userId, refreshKey, gated, sheet])

  // The Getting started checklist was hidden or finished: look again
  useEffect(() => {
    if (!userId || sheet) return undefined
    const onChecklist = (event) => {
      const { userId: whose, state } = event?.detail || {}
      if (whose === userId && (state === 'dismissed' || state === 'done')) setChecklist({ userId, state })
    }
    window.addEventListener(GETTING_STARTED_EVENT, onChecklist)
    return () => window.removeEventListener(GETTING_STARTED_EVENT, onChecklist)
  }, [userId, sheet])

  const visible = status === 'ready' && !!data && !gated && Array.isArray(data.holes)
  const reveal = visible && shouldShowReveal(data, revealSeen, new Date())
  const revealWeek = reveal ? data.last_week.week_start : null
  const revealTier = reveal ? data.last_week.tier : null

  // The intro is decided the first time the card itself shows (in the
  // feed mode not while the reveal stands in for it), and drawn open
  // straight away, with no flash
  const cardShown = visible && (sheet || !reveal)
  const introPending = introState === 'unknown' && cardShown && !readIntroSeen(userId)
  const showIntro = introState === 'showing' || introPending
  useEffect(() => {
    if (introState !== 'unknown' || !cardShown) return
    const first = !readIntroSeen(userId)
    if (first) markIntroSeen(userId)
    setIntroState(first ? 'showing' : 'done')
  }, [introState, cardShown, userId])

  // (once per golfer and week on each page load, however often the sheet
  // opens: firstRevealShow)
  useEffect(() => {
    if (!revealWeek || shownRevealRef.current === revealWeek) return
    shownRevealRef.current = revealWeek
    if (firstRevealShow(userId, revealWeek)) trackEvent('card_reveal_shown', { tier: revealTier })
  }, [revealWeek, revealTier, userId])

  useEffect(() => {
    if (!focusTitleRef.current || reveal) return
    focusTitleRef.current = false
    titleRef.current?.focus({ preventScroll: true })
  }, [reveal])

  const closeHowto = useCallback(() => setHowto(false), [])

  if (!visible) return null

  let revealBox = null
  if (reveal) {
    // The link alone, no words written for the golfer (the founder's
    // link-only rule, Dec 2026): their invite link with the card's channel.
    const inviteUrl = buildInviteUrl(profile?.username, 'card')
    const canShare = Boolean(inviteUrl) && typeof navigator !== 'undefined'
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
      try {
        if (typeof navigator.share === 'function') {
          try {
            await navigator.share({ url: inviteUrl })
            trackEvent('card_reveal_share', { tier: revealTier })
            return
          } catch (error) {
            // Closing the share sheet: they changed their mind
            if (error?.name === 'AbortError') return
            // Any other failure: copy instead
          }
        }
        try {
          await navigator.clipboard.writeText(inviteUrl)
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
      focusTitleRef.current = true
      trackEvent('card_reveal_dismiss')
    }

    revealBox = (
      <Reveal
        card={data}
        canShare={canShare}
        copied={copied}
        onShare={share}
        onDismiss={dismiss}
        Heading={Heading}
      />
    )
    // The feed strip shows the reveal in its place, until it's dismissed
    if (!sheet) return revealBox
  }

  const isOpen = sheet || open || showIntro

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

  const strip = (
    <section
      className={sheet ? 'px-4 pt-3 pb-2' : 'mb-2 bg-white rounded-xl shadow-sm border border-gray-100 p-3'}
      aria-labelledby={titleId}
    >
      {/* The title (and in the feed mode the chevron) on top, the summary
          and the six marks under them. (Marks beside both lines left a
          375px phone about 150px for each line, which cut "ends Sunday" and
          most of the summary; this way the title fits and the summary gets
          ~200px.) */}
      <div className="flex items-center gap-2">
        <Heading
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className={`min-w-0 flex-1 text-sm font-semibold text-gray-900 outline-none ${isOpen ? '' : 'truncate'}`}
        >
          <span aria-hidden="true">⛳ </span>Your weekly card
          <span className="font-normal text-gray-500"> · {cupEndsLabel(data.ends_at)}</span>
        </Heading>
        {!sheet && (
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
        )}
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

      {howto && <CardHowItWorks card={data} onClose={closeHowto} inSheet={sheet} />}
    </section>
  )

  if (!sheet) return strip
  return (
    <>
      {revealBox && <div className="px-4 pt-3">{revealBox}</div>}
      {strip}
    </>
  )
}

export default WeeklyCardStrip
