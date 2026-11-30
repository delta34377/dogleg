import { useEffect, useReducer, useRef } from 'react'
import { cardService } from './cardService'
import { leaderboardService, browserTimeZone } from './leaderboardService'
import { CARD_UPDATED_EVENT, forgetCardMemory } from '../utils/weeklyCard'

// One copy of this week's card and this week's Dogleg Cup for the whole app,
// so every place that shows them shows the same thing:
//   - the weekly card: the top-bar chip ("⛳ −2", components/WeeklyCardChip.js),
//     its sheet (components/WeeklySheet.js) and the Feed's "This week" card
//     (components/ThisWeekCard.js)
//   - the Cup: the "This week" card's second line and the sheet's Cup
//
// Each copy belongs to one golfer. A different golfer asking starts from
// nothing, and the card's copy tells cardService to forget the last
// golfer's card before the new golfer's first read starts (so a read of the
// last golfer's that lands late is never kept, not even as the "before"
// card for the progress toast). A sign-out and sign-in as someone else
// never shows the last golfer's card or board. AppShell forgets both copies
// (and cardService's card) when it closes (a sign-out), so the next sign-in
// always reads afresh, even as the same golfer.
//
// When it reads (docs/weekly_card.md, "Where it shows"):
//   - the card: once when the top bar first shows (the chip), and again on
//     every Feed refresh (Feed.js passes its refresh number as `key`).
//     After the golfer's own comment, cardService.checkProgress re-reads it
//     and announces 'dogleg:card-updated'; the copy takes that card too, and
//     so does the post-round screen's one-off read.
//   - the Cup: when the "This week" card first shows and on every Feed
//     refresh, and when the sheet opens (`force`).
// A read is never repeated for the same refresh number, so a card that is
// drawn again (e.g. the Feed rebuilding its list) costs nothing. The one
// exception: when the first read failed (on another page, say), the next
// ask with a refresh number tries once more (the Feed's list showing, the
// "This week" card first showing), as the old Feed strip did when it first
// appeared.
//
// Every read resolves to { data, error } and never throws (the services'
// rule). status: 'idle' (nothing read yet), 'loading', 'ready' (data is the
// card or board, or null when the feature is switched off), 'failed' (the
// first read failed) or 'missing' (the database doesn't have the function
// yet: nothing more is asked until the page reloads). A failed refresh keeps
// what was already there.

const EMPTY = Object.freeze({ status: 'idle', data: null })

function createSharedRead({ read, onNewGolfer = () => {}, newest = (reply) => reply.data }) {
  let userId = null
  let snapshot = EMPTY
  let loadId = 0
  let lastKey = 0
  // The refresh number a failed first read was last tried again for
  let retriedKey = null
  let missing = false
  const listeners = new Set()

  const set = (status, data) => {
    snapshot = Object.freeze({ status, data })
    listeners.forEach((listener) => listener())
  }

  // Start from nothing: a different golfer, or the shell closing
  const clear = (nextUser) => {
    userId = nextUser
    loadId += 1
    lastKey = 0
    retriedKey = null
    snapshot = EMPTY
  }

  return {
    get: (who) => (who && who === userId ? snapshot : EMPTY),

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    // key: the Feed's refresh number (reads again when it's higher than the
    // last one); force: read now; neither: read only if nothing was asked yet
    load(who, { key = null, force = false } = {}) {
      if (!who) return
      if (who !== userId) {
        clear(who)
        onNewGolfer()
        listeners.forEach((listener) => listener())
      }
      if (missing) {
        if (snapshot.status !== 'missing') set('missing', null)
        return
      }
      const fresh = key !== null && key > lastKey
      if (fresh) lastKey = key
      // The first read failed: try once more for this refresh number
      const retry = !fresh && key !== null && snapshot.status === 'failed' && retriedKey !== key
      if (retry) retriedKey = key
      if (!force && !fresh && !retry && snapshot.status !== 'idle') return

      const id = ++loadId
      if (snapshot.status === 'idle' || snapshot.status === 'failed') set('loading', snapshot.data)
      Promise.resolve()
        .then(read)
        .then((reply) => {
          if (id !== loadId) return // a newer read, or another golfer
          const { error } = reply || {}
          if (error) {
            if (error.missing) {
              missing = true
              set('missing', null)
            } else if (snapshot.status !== 'ready') {
              set('failed', null)
            }
            return
          }
          set('ready', newest(reply || {}) ?? null)
        })
        .catch(() => {
          if (id === loadId && snapshot.status !== 'ready') set('failed', null)
        })
    },

    // A newer answer from somewhere else (the card's 'dogleg:card-updated')
    replace(data) {
      if (!userId || missing) return
      set('ready', data && typeof data === 'object' ? data : null)
    },

    forget() {
      clear(null)
      onNewGolfer()
      listeners.forEach((listener) => listener())
    },

    reset() {
      missing = false
      clear(null)
      listeners.forEach((listener) => listener())
    },
  }
}

const cardStore = createSharedRead({
  // (remember: true keeps it for cardService.checkProgress's toast)
  read: () => cardService.getWeeklyCard({ remember: true }),
  onNewGolfer: () => cardService.forgetCard?.(),
  // The newest card read so far: when a comment's check or the post-round
  // screen came back after this read started, theirs is newer
  newest: (reply) => (typeof cardService.getRememberedCard === 'function'
    ? cardService.getRememberedCard() ?? reply.data
    : reply.data),
})

const cupStore = createSharedRead({
  read: () => leaderboardService.getWeeklyCup({ timeZone: browserTimeZone() }),
})

// cardService.checkProgress (after a comment) and the post-round screen's
// read announce the newest card
if (typeof window !== 'undefined') {
  window.addEventListener(CARD_UPDATED_EVENT, (event) => cardStore.replace(event?.detail))
}

export const loadWeeklyCard = (userId, options) => cardStore.load(userId, options)
export const loadWeeklyCup = (userId, options) => cupStore.load(userId, options)

// This golfer's copy, read fresh on every render (so it's never another
// golfer's), and drawn again whenever it changes. (An ordinary state update,
// like the cards' own reads used to make: useSyncExternalStore would redraw
// synchronously in the middle of the Feed's first load.)
function useShared(store, userId) {
  const snapshot = store.get(userId)
  const [, redraw] = useReducer((n) => n + 1, 0)
  const drawnRef = useRef(snapshot)
  drawnRef.current = snapshot
  useEffect(() => {
    const check = () => {
      if (store.get(userId) !== drawnRef.current) redraw()
    }
    check()
    return store.subscribe(check)
  }, [store, userId])
  return snapshot
}

// { status, card } for this golfer
export function useWeeklyCard(userId) {
  const { status, data } = useShared(cardStore, userId)
  return { status, card: data }
}

// { status, cup } for this golfer
export function useWeeklyCup(userId) {
  const { status, data } = useShared(cupStore, userId)
  return { status, cup: data }
}

// The shell closed (a sign-out): the next golfer starts from nothing, and
// cardService forgets this golfer's card (a read still on its way is
// dropped)
export function forgetWeeklyStores() {
  cardStore.forget()
  cupStore.forget()
}

// For the tests: forget everything, "missing" included (and what
// utils/weeklyCard.js kept in memory while storage was blocked)
export function resetWeeklyStores() {
  cardStore.reset()
  cupStore.reset()
  forgetCardMemory()
}
