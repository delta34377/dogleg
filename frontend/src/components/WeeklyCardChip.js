import { useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { loadWeeklyCard, useWeeklyCard } from '../services/weeklyStore'
import { useWeeklySheet } from './WeeklySheet'
import { chipHasNews, chipLabel, formatToPar, readRevealSeen } from '../utils/weeklyCard'

// "⛳ −2": this week's card score, as a small chip in the top bar on every
// page (AppShell, right side, before the search icon; docs/weekly_card.md).
// Tapping it opens the "This week" sheet (WeeklySheet.js): the whole weekly
// card and the Dogleg Cup.
//
//   Plain while the card isn't in the red; red once it is (−4 or better on
//   a signed card), gold for Lights out: the same colours as the avatar
//   rings (ringClass in utils/weeklyCard.js).
//   A small dot when there's something new: last week's result is waiting
//   (the Monday reveal, Monday to Wednesday), or the card got better (a
//   better mark, a signed card, a new tier) since the sheet last showed it
//   this week. Opening the sheet clears it.
//   Screen readers hear the score in words: "Your weekly card: 2 under par
//   thru 3 holes", with ", new" while the dot shows.
//
// Data: the shared copy of this week's card (services/weeklyStore.js). The
// chip asks for the first read of the session; the Feed's refreshes and the
// golfer's own comments read it again. It renders nothing while the
// database doesn't have get_weekly_card yet, while the card is switched
// off, or if the read fails. Unlike the old Feed strip it shows during
// Getting started too: it takes no room on the Feed.

// The tier's colours (written out in full so Tailwind keeps them)
const TONES = {
  plain: 'bg-white border-gray-200 text-gray-800 hover:bg-gray-50',
  red: 'bg-red-50 border-red-600 text-red-700 hover:bg-red-100',
  lights_out: 'bg-amber-50 border-amber-400 text-amber-800 hover:bg-amber-100',
}

export const chipTone = (card) => (card?.signed && TONES[card.tier]) || TONES.plain

function WeeklyCardChip() {
  const { user } = useAuth()
  const userId = user?.id || null
  const { status, card } = useWeeklyCard(userId)
  const { openSheet, isOpen, seen } = useWeeklySheet()

  // The session's first read (shared with the sheet and the Feed)
  useEffect(() => {
    if (userId) loadWeeklyCard(userId)
  }, [userId])

  if (!userId || status !== 'ready' || !card || !Array.isArray(card.holes)) return null

  const news = !isOpen && chipHasNews(card, { seen, revealSeen: readRevealSeen(userId), now: new Date() })
  const label = chipLabel(card, news)

  return (
    <button
      type="button"
      onClick={(event) => openSheet({ from: 'chip', opener: event.currentTarget, news })}
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      className={`relative flex-shrink-0 inline-flex items-center gap-1 min-h-[32px] min-w-[32px] px-2 rounded-full border text-sm font-semibold tabular-nums whitespace-nowrap transition-colors ${chipTone(card)}`}
    >
      <span aria-hidden="true">⛳</span>
      <span aria-hidden="true">{formatToPar(card.to_par)}</span>
      {news && (
        <span
          data-testid="card-chip-dot"
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white"
        />
      )}
    </button>
  )
}

export default WeeklyCardChip
