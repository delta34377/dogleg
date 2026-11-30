import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useWeeklyCard, useWeeklyCup } from '../services/weeklyStore'
import WeeklyCardStrip from './WeeklyCardStrip'
import WeeklyCupCard from './WeeklyCupCard'
import { lockBodyScroll } from '../utils/scrollLock'
import { trackEvent } from '../utils/track'
import { cardSeenFrom, readCardSeen, readRevealSeen, shouldShowReveal, writeCardSeen } from '../utils/weeklyCard'

// "This week": the sheet behind the top-bar chip ("⛳ −2") and the Feed's
// "This week" card. It holds the whole weekly card (WeeklyCardStrip in its
// sheet mode: always open, with the Monday reveal, every hole and its one
// button, "How the card works" and "Your Card Book") and, under it, the
// whole Dogleg Cup (WeeklyCupCard in its sheet mode). The golfer asked for
// it, so the Getting started checklist never hides anything in here.
//
// On a phone it slides up from the bottom (rounded top, at most 85% of the
// screen, scrolling inside, over the tab bar); from the md breakpoint it's a
// centred pop-up. Escape, a tap outside it and the × close it; so does
// moving to another page. Focus goes into it when it opens and back to what
// opened it when it closes, Tab stays inside it (inside "How the card
// works" while that's open on top of it), and the page behind it doesn't
// scroll (the shared lock in utils/scrollLock.js, so closing the sheet and
// "How the card works" together always lets the page scroll again).
//
// Data: the card comes from the shared copy (services/weeklyStore.js), the
// same one the chip and the "This week" card show; the Cup reads its board
// again each time the sheet opens.
//
// WeeklySheetProvider (around the whole signed-in app, in AppShell) owns
// whether the sheet is open and remembers what it last showed, for the
// chip's dot (dogleg_weekly_card_seen:<userId>, utils/weeklyCard.js). Opening
// it counts as seeing the card, and so does a change to the card while it's
// open. Anything inside the app opens it with useWeeklySheet().openSheet.

const WeeklySheetContext = createContext(null)

// Outside a provider (a test of one card on its own): a sheet that never opens
const NO_SHEET = { openSheet: () => {}, isOpen: false, seen: null }

export const useWeeklySheet = () => useContext(WeeklySheetContext) || NO_SHEET

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Keep Tab and Shift+Tab inside the top pop-up (the sheet, or "How the
// card works" on top of it)
function keepFocusInside(event, panel) {
  const items = [...panel.querySelectorAll(FOCUSABLE)]
  if (items.length === 0) {
    event.preventDefault()
    panel.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

function WeeklySheet({ onClose }) {
  const { user } = useAuth()
  const userId = user?.id || null
  const { status: cardStatus, card } = useWeeklyCard(userId)
  const { status: cupStatus, cup } = useWeeklyCup(userId)
  const titleId = useId()
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Focus into the sheet, lock the page behind it, and listen for Escape
  // and Tab. While "How the card works" is open on top of it, Escape is
  // that pop-up's own (it closes just that), and Tab stays inside it.
  useEffect(() => {
    const panel = panelRef.current
    panel?.focus({ preventScroll: true })
    const unlock = lockBodyScroll()

    const onKeyDown = (event) => {
      if (!panel) return
      const dialogs = document.querySelectorAll('[aria-modal="true"]')
      const top = dialogs[dialogs.length - 1] || panel
      if (event.key === 'Tab') {
        keepFocusInside(event, top)
      } else if (event.key === 'Escape' && top === panel) {
        event.stopPropagation()
        onCloseRef.current()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      unlock()
    }
  }, [])

  // (Opened from the "This week" card, the sheet may have only the Cup)
  const hasCard = cardStatus === 'ready' && !!card && Array.isArray(card.holes)
  const hasCup = cupStatus === 'ready' && !!cup
  const cupPending = cupStatus === 'idle' || cupStatus === 'loading'

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 md:p-4 animate-fade-in"
      onClick={() => onCloseRef.current()}
      data-testid="weekly-sheet-backdrop"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-weekly-sheet=""
        onClick={(event) => event.stopPropagation()}
        className="w-full md:max-w-lg max-h-[85vh] flex flex-col bg-white rounded-t-2xl md:rounded-2xl shadow-xl text-left outline-none animate-fade-up md:animate-modal-pop"
      >
        <div className="flex-shrink-0 flex items-center justify-between gap-3 pl-4 pr-2 py-1.5 border-b border-gray-100">
          <h2 id={titleId} className="text-base font-bold text-gray-900">This week</h2>
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close"
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-xl leading-none text-gray-400 hover:text-gray-600 hover:bg-gray-100"
          >
            ×
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          <WeeklyCardStrip mode="sheet" />
          <WeeklyCupCard mode="sheet" />
          {!hasCard && !hasCup && !cupPending && (
            <p className="px-4 py-6 text-sm text-gray-500 text-center">Nothing to show this week yet.</p>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

export function WeeklySheetProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id || null
  const location = useLocation()
  const { card } = useWeeklyCard(userId)
  // null while closed, else where it was opened from ('chip' or 'feed')
  const [openFrom, setOpenFrom] = useState(null)
  const openerRef = useRef(null)
  const restoreFocusRef = useRef(false)
  // What the sheet last showed, kept here too so the chip's dot still
  // clears when this browser blocks storage. { userId, value }
  const [seen, setSeen] = useState(() => ({ userId, value: readCardSeen(userId) }))
  const seenValue = seen.userId === userId ? seen.value : readCardSeen(userId)

  const openSheet = useCallback(({ from = 'chip', opener = null, news } = {}) => {
    openerRef.current = opener || (typeof document !== 'undefined' ? document.activeElement : null)
    setOpenFrom(from)
    trackEvent('card_sheet_open', news === undefined ? { from } : { from, news: !!news })
  }, [])

  // Escape, the backdrop and the ×: focus goes back to what opened it
  const closeSheet = useCallback(() => {
    restoreFocusRef.current = true
    setOpenFrom(null)
  }, [])

  useEffect(() => {
    if (openFrom || !restoreFocusRef.current) return
    restoreFocusRef.current = false
    const opener = openerRef.current
    openerRef.current = null
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
  }, [openFrom])

  // Moving to another page (a button in the sheet, the Back button, a tab),
  // or another golfer signing in, closes it
  const placeRef = useRef({ key: location.key, userId })
  useEffect(() => {
    const before = placeRef.current
    if (before.key === location.key && before.userId === userId) return
    placeRef.current = { key: location.key, userId }
    restoreFocusRef.current = false
    openerRef.current = null
    setOpenFrom(null)
  }, [location.key, userId])

  // Opening the sheet, and any change to the card while it's open, counts
  // as seeing it: the chip's dot goes
  useEffect(() => {
    if (!openFrom || !userId || !card || !Array.isArray(card.holes)) return
    const prev = readCardSeen(userId) || (seen.userId === userId ? seen.value : null)
    const revealWeek = shouldShowReveal(card, readRevealSeen(userId), new Date()) ? card.last_week.week_start : null
    const next = cardSeenFrom(card, prev, revealWeek)
    writeCardSeen(userId, next)
    setSeen({ userId, value: next })
    // (seen is read, not watched: this runs when the sheet opens or the
    // card changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFrom, card, userId])

  const value = useMemo(
    () => ({ openSheet, isOpen: !!openFrom, seen: seenValue }),
    [openSheet, openFrom, seenValue]
  )

  return (
    <WeeklySheetContext.Provider value={value}>
      {children}
      {openFrom && <WeeklySheet onClose={closeSheet} />}
    </WeeklySheetContext.Provider>
  )
}

export default WeeklySheet
