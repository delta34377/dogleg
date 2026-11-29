import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import AppShell from './AppShell'
import { supabase } from '../services/supabase'
import { cardService, resetCardService } from '../services/cardService'
import { trackEvent } from '../utils/track'
import { CARD_PROGRESS_EVENT, MINUS } from '../utils/weeklyCard'

// The weekly card's progress toast in the app shell (docs/weekly_card.md):
// right after your own comment improves a hole, cardService.checkProgress
// announces 'dogleg:card-progress' and the shell shows "⛳ Birdie on Gallery
// · Your card: −2 thru 3". It's the lowest-priority note: never on top of
// the invite or saved-tap notes.

// Who is signed in (the sign-out tests switch golfers)
let mockUser
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, profile: { id: mockUser.id, username: mockUser.username }, signOut: jest.fn() }),
}))
// The real card service runs on a fake database
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
// A stand-in for the Feed. mockOnFeedMount plays its weekly card strip's
// first read (null: the strip is hidden, e.g. behind Getting started).
let mockOnFeedMount
jest.mock('./Feed', () => {
  const { forwardRef: mockForwardRef, useEffect: mockUseEffect } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() {
    mockUseEffect(() => { mockOnFeedMount?.() }, [])
    return <p>The Feed</p>
  })
})
jest.mock('./NotificationDropdown', () => () => null)
jest.mock('./IOSInstallPrompt', () => () => null)
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

// The invite note ("You're now following @x"), switched on by the tests
let mockShowInvite
jest.mock('./InvitePage', () => {
  const { useState } = jest.requireActual('react')
  return {
    usePendingInviteFollow: () => {
      const [name, setName] = useState(null)
      mockShowInvite = setName
      return [name, () => setName(null)]
    },
  }
})
jest.mock('./SingleRound', () => ({
  usePendingRoundAction: () => [null, () => {}, { send: () => {}, discard: () => {} }],
}))

const M = MINUS

beforeEach(() => {
  // (jsdom has no scrolling; the shell scrolls every page but the Feed to the top)
  window.scrollTo = jest.fn()
  mockUser = { id: 'me', username: 'mark' }
  mockOnFeedMount = null
  resetCardService()
})

const shellTree = (path) => (
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route element={<AppShell />}>
        <Route path="*" element={<p>Stats page</p>} />
      </Route>
    </Routes>
  </MemoryRouter>
)

// ('/' also mounts the Feed, as the shell does)
function renderShell(path = '/stats') {
  return render(shellTree(path))
}

const progress = (detail) => act(() => {
  window.dispatchEvent(new CustomEvent(CARD_PROGRESS_EVENT, { detail }))
})

const galleryBirdie = {
  hole: 'gallery', name: 'Gallery', mark: 'birdie', from: 'par', tierChange: null,
  to_par: -2, thru: 3, tier: 'signed', week_start: '2026-11-30',
}

test('a hole that improved: "⛳ Birdie on Gallery · Your card: −2 thru 3", tracked without personal data', () => {
  renderShell()
  progress(galleryBirdie)

  expect(screen.getByRole('status')).toHaveTextContent(`⛳ Birdie on Gallery · Your card: ${M}2 thru 3`)
  expect(trackEvent).toHaveBeenCalledWith('card_progress_toast', { hole: 'gallery', mark: 'birdie' })
})

test('a tier change replaces the text', () => {
  renderShell()
  progress({ ...galleryBirdie, hole: 'answers', name: 'Back and Forth', mark: 'birdie', tierChange: 'red', to_par: -4, thru: 5, tier: 'red' })
  expect(screen.getByRole('status')).toHaveTextContent(`🔴 You're in the red: ${M}4 thru 5`)
})

test('× closes it, and it closes by itself after a few seconds', () => {
  jest.useFakeTimers()
  try {
    renderShell()
    progress(galleryBirdie)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    progress({ ...galleryBirdie, hole: 'welcome', name: 'Welcome Committee', mark: 'par', to_par: 0, thru: 2 })
    expect(screen.getByRole('status')).toHaveTextContent(`⛳ Par on Welcome Committee · Your card: E thru 2`)
    act(() => { jest.advanceTimersByTime(6500) })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

test('never on top of another note: while the invite toast shows, the card note is dropped', () => {
  renderShell()
  act(() => mockShowInvite('mike'))
  expect(screen.getByRole('status')).toHaveTextContent("You're now following @mike")

  progress(galleryBirdie)
  expect(screen.getByRole('status')).toHaveTextContent("You're now following @mike")
  expect(trackEvent).not.toHaveBeenCalledWith('card_progress_toast', expect.anything())

  // ...and it doesn't pop up late once that one is closed
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('a card note already up gives way to the invite note, and does not come back after it', () => {
  renderShell()
  progress(galleryBirdie)
  expect(screen.getByRole('status')).toHaveTextContent('Birdie on Gallery')

  act(() => mockShowInvite('sara'))
  expect(screen.getByRole('status')).toHaveTextContent("You're now following @sara")
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('nothing for an empty or unknown event', () => {
  renderShell()
  progress(null)
  progress({ hole: 'nope', mark: 'bogey' })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(trackEvent).not.toHaveBeenCalled()
})

describe('a different golfer on the same browser', () => {
  // get_weekly_card's answer this week, with these marks ({ tee: 'par' })
  const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']
  const rawCard = (marks = {}) => {
    const holes = HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] }))
    return {
      enabled: true,
      week_start: '2026-11-30',
      ends_at: '2026-12-07T05:00:00Z',
      tz: 'America/New_York',
      winter: true,
      rules: { sign_needed: 2, red_at: -4, lights_out_at: -6 },
      holes,
      thru: holes.filter((h) => h.mark).length,
      to_par: 0,
      signed: false,
      tier: null,
      last_week: null,
      friends_in_red: [],
      friends_in_red_count: 0,
      season: { year: 2026, signed: 0, red: 0, lights_out: 0, tags: [] },
      hints: { follows: 3, friend_round: null, new_golfer_rounds: [] },
    }
  }
  // What the fake database answers, whoever asks
  let dbCard
  const stripReads = () => cardService.getWeeklyCard({ remember: true })
  const galleryOf = (card) => card?.holes.find((h) => h.key === 'gallery')?.mark ?? null

  beforeEach(() => {
    dbCard = rawCard()
    supabase.rpc.mockImplementation(async (name) => (
      name === 'get_weekly_card' ? { data: dbCard, error: null } : { data: null, error: null }
    ))
  })

  // Golfer A on the Feed: the strip reads (and remembers) A's card. Then A
  // signs out, which swaps the whole shell for the landing page.
  async function golferAThenSignOut() {
    mockOnFeedMount = stripReads
    const { unmount } = renderShell('/')
    await waitFor(() => expect(cardService.getRememberedCard()).not.toBeNull())
    unmount()
  }

  test("signing out and in as someone else (no reload): their comments are never measured against the last golfer's card", async () => {
    await golferAThenSignOut()

    // Golfer B signs in by email in the same tab. Their strip is hidden
    // (Getting started), so it never reads B's card this session.
    mockUser = { id: 'b', username: 'bea' }
    mockOnFeedMount = null
    renderShell('/')
    expect(cardService.getRememberedCard()).toBeNull()

    // B's card already has par on Tee It Up, and B posts a comment
    dbCard = rawCard({ tee: 'par' })
    const heard = jest.fn()
    window.addEventListener(CARD_PROGRESS_EVENT, heard)
    try {
      await act(async () => { await cardService.checkProgress() })
    } finally {
      window.removeEventListener(CARD_PROGRESS_EVENT, heard)
    }

    // No "⛳ Par on Tee It Up" for a card B can't see anywhere
    expect(heard).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    // (Only A's read ever reached the database)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test("the new golfer's own first read is the one remembered, so their own progress still shows", async () => {
    dbCard = rawCard({ gallery: 'par' })
    await golferAThenSignOut()

    // B lands on the Feed: B's strip reads B's blank card as the shell shows
    mockUser = { id: 'b', username: 'bea' }
    dbCard = rawCard()
    renderShell('/')
    await waitFor(() => expect(cardService.getRememberedCard()).not.toBeNull())
    expect(galleryOf(cardService.getRememberedCard())).toBeNull()

    // B's comment earns par on Gallery: measured against B's card, it toasts
    dbCard = rawCard({ gallery: 'par' })
    await act(async () => { await cardService.checkProgress() })
    expect(screen.getByRole('status')).toHaveTextContent('⛳ Par on Gallery · Your card: E thru 1')
  })

  test('a different golfer while the shell stays up: the last card is forgotten too', async () => {
    mockOnFeedMount = stripReads
    const { rerender } = renderShell('/')
    await waitFor(() => expect(cardService.getRememberedCard()).not.toBeNull())

    mockUser = { id: 'b', username: 'bea' }
    mockOnFeedMount = null
    rerender(shellTree('/'))
    expect(cardService.getRememberedCard()).toBeNull()
  })
})
