import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { loadWeeklyCup, useWeeklyCard, useWeeklyCup } from '../services/weeklyStore'
import { GETTING_STARTED_EVENT, isNewAccount, readGettingStartedState } from './GettingStartedCard'
import { cupFeedParts } from './WeeklyCupCard'
import { useWeeklySheet } from './WeeklySheet'
import { trackEvent } from '../utils/track'
import {
  CARD_LINE_LABEL, THIS_WEEK_INTRO, firstRevealShow, readIntroSeen, readRevealSeen, readThisWeekHidden,
  revealFeedLine, shouldShowReveal, thisWeekCardLine, thisWeekHiddenUntil, thruText, writeThisWeekHidden,
} from '../utils/weeklyCard'

// "This week": one compact card inside the Feed, after the 4th round (after
// the last one when there are fewer), so the Feed starts with rounds
// (Feed.js puts it there once, however many pages load). About two lines
// on a phone:
//   ⛳ Your card: −1 thru 2 · 1 more signs it
//      (the very first time, before the golfer has ever opened the card:
//      "⛳ New: a weekly card · how it works";
//      Monday to Wednesday after a signed week, last week's result instead:
//      "🔴 Last week: −4 thru 5, in the red")
//   🏆 Dogleg Cup: you're 3rd · @mike leads
//      (or the Cup's own short line: "no rounds yet this week")
// Narrower than 360px, "Your card:" moves off screen (screen readers still
// hear it) so the next step fits, and a long leader's name is cut short on
// its own so "leads" always shows. A small › at the end of the last line
// (from 360px wide, where there's room; a bigger one beside both lines from
// the sm breakpoint) says it opens.
// Tapping it opens the "This week" sheet (WeeklySheet.js), the same one as
// the top-bar chip. The × hides it until the week ends; focus stays where
// the card was ("Hidden until next week" for screen readers), so the next
// Tab goes on down the Feed.
//
// It shows nothing while the Getting started checklist is showing (the same
// rule the old Feed strip had: one card for a new golfer; hiding or
// finishing the checklist shows it at once, 'dogleg:getting-started'), and
// nothing when neither the card nor the Cup can be shown.
//
// Data: the shared copies of this week's card and Cup
// (services/weeklyStore.js), so it always says what the chip and the sheet
// say. It reads the Cup when it first shows and on every Feed refresh
// (refreshKey); the card is read for the whole app (the chip, and the Feed's
// own refreshes).
//
// Analytics: card_sheet_open { from: 'feed' } (WeeklySheet.js),
// card_this_week_hide, and card_reveal_shown for its "Last week" line (once
// per page load, shared with the sheet's reveal).
//
// Remembered in this browser only (utils/weeklyCard.js; for this page load
// only when storage is blocked):
//   dogleg_this_week_hidden:<userId>  when a card hidden with × shows again
//                                     (the end of that card week)

// The small "it opens" cue on phones, at the end of the last line (not
// under 360px wide: the words need the room)
function OpenCue() {
  return (
    <svg className="hidden min-[360px]:block sm:hidden ml-1 w-3.5 h-3.5 flex-shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
    </svg>
  )
}

function ThisWeekCard({ refreshKey = 0 }) {
  const { user } = useAuth()
  const userId = user?.id || null
  const { openSheet } = useWeeklySheet()
  const { status: cardStatus, card } = useWeeklyCard(userId)
  const { status: cupStatus, cup } = useWeeklyCup(userId)
  // { userId, until }: hidden with × until that time (ms)
  const [hidden, setHidden] = useState(() => ({ userId, until: readThisWeekHidden(userId) }))
  const hiddenUntil = hidden.userId === userId ? hidden.until : readThisWeekHidden(userId)
  const hiddenNow = hiddenUntil > Date.now()
  // Just hidden with ×: focus moves to a note for screen readers in its place
  const [justHidden, setJustHidden] = useState(false)
  const noteRef = useRef(null)

  // The Getting started checklist is showing (the old strip's rule, read
  // the same way: this browser on every render, plus its announcement)
  const [checklist, setChecklist] = useState(null)
  const checklistState = readGettingStartedState(userId) || (checklist?.userId === userId ? checklist.state : null)
  const gated = !!userId && isNewAccount(user) && !checklistState
  const showing = !!userId && !gated && !hiddenNow

  useEffect(() => {
    if (!userId) return undefined
    const onChecklist = (event) => {
      const { userId: whose, state } = event?.detail || {}
      if (whose === userId && (state === 'dismissed' || state === 'done')) setChecklist({ userId, state })
    }
    window.addEventListener(GETTING_STARTED_EVENT, onChecklist)
    return () => window.removeEventListener(GETTING_STARTED_EVENT, onChecklist)
  }, [userId])

  // The Cup's board: when this card first shows, and on every Feed refresh
  // (never for a card that is hidden or waiting behind the checklist)
  useEffect(() => {
    if (!showing) return
    loadWeeklyCup(userId, { key: refreshKey })
  }, [userId, refreshKey, showing])

  const hasCard = cardStatus === 'ready' && !!card && Array.isArray(card.holes)
  const hasCup = cupStatus === 'ready' && !!cup
  const now = new Date()
  const reveal = showing && hasCard && shouldShowReveal(card, readRevealSeen(userId), now) ? revealFeedLine(card) : null
  const revealWeek = reveal ? card.last_week.week_start : null
  const revealTier = reveal ? card.last_week.tier : null

  // Last week's result on show counts as the reveal shown (once per page
  // load, whichever shows it first: this line or the sheet)
  useEffect(() => {
    if (revealWeek && firstRevealShow(userId, revealWeek)) trackEvent('card_reveal_shown', { tier: revealTier })
  }, [userId, revealWeek, revealTier])

  useEffect(() => {
    if (justHidden) noteRef.current?.focus({ preventScroll: true })
  }, [justHidden])

  if (!userId || gated) return null
  if (hiddenNow) {
    return justHidden
      ? <p ref={noteRef} tabIndex={-1} role="status" className="sr-only">Hidden until next week</p>
      : null
  }
  if (!hasCard && !hasCup) return null

  // Never opened the card yet: say what it is, and that a tap explains it
  const intro = hasCard && !reveal && !readIntroSeen(userId)
  const cardLine = hasCard && !reveal ? (intro ? THIS_WEEK_INTRO : thisWeekCardLine(card)) : null
  // ("Your card:" goes off screen below 360px wide, once there's a score)
  const narrowScore = cardLine && !intro && card.thru > 0 ? thruText(card) : null
  const cupParts = hasCup ? cupFeedParts(cup) : null
  const hasCupLine = !!cupParts && !!(cupParts.before || cupParts.name)
  if (!reveal && !cardLine && !hasCupLine) return null

  const open = (event) => openSheet({ from: 'feed', opener: event.currentTarget })

  const hide = () => {
    const until = thisWeekHiddenUntil({ card: hasCard ? card : null, cup: hasCup ? cup : null, now })
    writeThisWeekHidden(userId, until)
    setHidden({ userId, until })
    setJustHidden(true)
    trackEvent('card_this_week_hide')
  }

  const cupLabel = (
    <>
      <span aria-hidden="true">🏆 </span>
      <span className="font-medium text-gray-800">Dogleg Cup:</span>{' '}
    </>
  )

  return (
    <section aria-label="This week" className="bg-white rounded-xl shadow-sm border border-gray-100 flex items-stretch">
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        className="flex-1 min-w-0 flex items-center gap-2 pl-3 sm:pl-4 pr-1 py-2.5 text-left rounded-l-xl hover:bg-gray-50"
      >
        <span className="flex-1 min-w-0">
          {reveal && (
            <span className="flex items-center min-w-0 text-sm text-gray-900">
              <span className="min-w-0 truncate">
                <span aria-hidden="true">{reveal.emoji} </span>
                <span className="font-semibold">{reveal.head}</span>
              </span>
              {!hasCupLine && <OpenCue />}
            </span>
          )}
          {cardLine && (
            <span className="flex items-center min-w-0 text-sm text-gray-900">
              <span className="min-w-0 truncate">
                <span aria-hidden="true">⛳ </span>
                <span className="font-semibold">
                  {narrowScore ? (
                    <>
                      <span className="max-[359px]:sr-only">{CARD_LINE_LABEL} </span>
                      {narrowScore}
                    </>
                  ) : cardLine.head}
                </span>
                <span className="text-gray-500"> · {cardLine.step}</span>
              </span>
              {!hasCupLine && <OpenCue />}
            </span>
          )}
          {hasCupLine && (
            <span className={`flex items-center min-w-0 text-xs text-gray-600 ${reveal || cardLine ? 'mt-0.5' : ''}`}>
              {cupParts.name ? (
                <>
                  <span className="flex-shrink-0 whitespace-pre">{cupLabel}{cupParts.before}</span>
                  <span className="min-w-0 truncate">{cupParts.name}</span>
                  <span className="flex-shrink-0 whitespace-pre">{cupParts.after}</span>
                </>
              ) : (
                <span className="min-w-0 truncate">{cupLabel}{cupParts.before}</span>
              )}
              <OpenCue />
            </span>
          )}
        </span>
        {/* (from the sm breakpoint, a bigger hint that it opens) */}
        <svg className="hidden sm:block w-4 h-4 flex-shrink-0 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </button>
      <button
        type="button"
        onClick={hide}
        aria-label="Hide this week's card until next week"
        className="flex-shrink-0 w-9 flex items-center justify-center rounded-r-xl text-lg leading-none text-gray-400 hover:text-gray-600 hover:bg-gray-50"
      >
        ×
      </button>
    </section>
  )
}

export default ThisWeekCard
