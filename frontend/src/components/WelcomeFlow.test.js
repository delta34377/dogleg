import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'
import { MemoryRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import WelcomeFlow from './WelcomeFlow'
import ProtectedRoute from './ProtectedRoute'
import { growthService } from '../services/growthService'
import { searchService } from '../services/searchService'
import { followService } from '../services/followService'
import { supabase } from '../services/supabase'
import { welcomeDoneKey } from '../utils/welcome'
import { isHandicapPageReady } from '../services/handicapService'
import { trackEvent } from '../utils/track'
import { CARRY_KEY } from '../utils/handicapRounds'

jest.mock('../services/supabase', () => ({
  supabase: { auth: { updateUser: jest.fn(() => Promise.resolve({ data: {}, error: null })) } },
}))
jest.mock('../services/growthService', () => ({
  growthService: { getStarterFollows: jest.fn(), acceptInvite: jest.fn() },
}))
jest.mock('../services/searchService', () => ({
  searchService: { getSuggestedUsers: jest.fn(), searchUsers: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { followUser: jest.fn(), unfollowUser: jest.fn(), isFollowing: jest.fn() },
  announceFollowChange: jest.fn(),
}))
jest.mock('./InvitePage', () => ({
  usePendingInviteFollow: () => [mockInvitedBy, () => {}],
}))
jest.mock('./InviteButton', () => ({ channel }) => <button type="button" data-channel={channel}>Invite friends</button>)
jest.mock('../services/handicapService', () => ({ isHandicapPageReady: jest.fn() }))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

let mockInvitedBy = null
const NEW_USER = { id: 'me', created_at: new Date().toISOString(), user_metadata: {} }
let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const golfer = (n, extra = {}) => ({
  id: `g${n}`, username: `golfer${n}`, full_name: `Golfer ${n}`, avatar_url: null,
  reason: 'Popular on Dogleg', reason_type: 'popular',
  last_round: { total_score: 80 + n, course_name: 'Pine Valley', club_name: null, dogleg_score: 7.1 },
  ...extra,
})

function WhereAmI() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

function showFlow(onDone = jest.fn(), today = new Date(2026, 6, 4)) {
  render(
    <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WelcomeFlow onDone={onDone} today={today} />
      <Routes><Route path="*" element={<WhereAmI />} /></Routes>
    </MemoryRouter>
  )
  return onDone
}

beforeEach(() => {
  localStorage.clear()
  mockInvitedBy = null
  mockAuth = { user: NEW_USER, profile: { id: 'me', username: 'newbie', full_name: 'Nina Newbie', avatar_url: null } }
  growthService.getStarterFollows.mockResolvedValue({ data: Array.from({ length: 10 }, (_, i) => golfer(i + 1)), error: null })
  searchService.getSuggestedUsers.mockResolvedValue({ data: [], error: null })
  searchService.searchUsers.mockResolvedValue({ data: [], error: null })
  followService.followUser.mockResolvedValue({ data: {}, error: null })
  isHandicapPageReady.mockResolvedValue(true)
  trackEvent.mockClear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('the best eight start ticked, and one tap follows them all', async () => {
  showFlow()
  expect(await screen.findByText('Golfer 1')).toBeInTheDocument()
  expect(screen.getByText('Shot 81 at Pine Valley · 7.1/10')).toBeInTheDocument()
  expect(screen.getByLabelText('Follow Golfer 8')).toBeChecked()
  expect(screen.getByLabelText('Follow Golfer 9')).not.toBeChecked()

  fireEvent.click(screen.getByLabelText('Follow Golfer 2')) // untick one
  fireEvent.click(screen.getByRole('button', { name: 'Follow 7 golfers' }))

  expect(await screen.findByRole('heading', { name: "Golf's better with your group" })).toBeInTheDocument()
  // (its invite link says it came from the welcome screen: ?ch=welcome)
  expect(screen.getByRole('button', { name: 'Invite friends' })).toHaveAttribute('data-channel', 'welcome')
  expect(followService.followUser).toHaveBeenCalledTimes(7)
  expect(followService.followUser).not.toHaveBeenCalledWith('g2')
})

test('finishing marks it done (browser and account) and can go straight to Add Round', async () => {
  const onDone = showFlow()
  await screen.findByText('Golfer 1')
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByRole('heading', { name: "You're all set, Nina!" })).toBeInTheDocument()
  expect(followService.followUser).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Post my first round' }))
  expect(onDone).toHaveBeenCalled()
  expect(localStorage.getItem(welcomeDoneKey('me'))).toBe('1')
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { welcome_completed_at: expect.any(String) } })
  expect(screen.getByTestId('path')).toHaveTextContent('/add')
})

test('shows who invited them', async () => {
  mockInvitedBy = 'alex_fairway'
  showFlow()
  expect(await screen.findByText("You're following @alex_fairway, who invited you. 🤝")).toBeInTheDocument()
})

test('an older database: the Find Golfers suggestions are used instead', async () => {
  growthService.getStarterFollows.mockResolvedValue({ data: [], error: { missing: true, message: 'no fn' } })
  searchService.getSuggestedUsers.mockResolvedValue({ data: [{ id: 's1', username: 'suggested', full_name: 'Sam Suggest', reason: 'Active this week' }], error: null })
  showFlow()
  expect(await screen.findByText('Sam Suggest')).toBeInTheDocument()
  expect(screen.getByLabelText('Follow Sam Suggest')).toBeChecked()
})

test('nobody to suggest: says so and still lets them continue', async () => {
  growthService.getStarterFollows.mockResolvedValue({ data: [], error: null })
  showFlow()
  expect(await screen.findByText(/You're early!/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(await screen.findByRole('heading', { name: "Golf's better with your group" })).toBeInTheDocument()
})

test('"Show golfers near me" asks for the location and ticks the local golfers', async () => {
  const getCurrentPosition = jest.fn((ok) => ok({ coords: { latitude: 30.2, longitude: -97.7 } }))
  Object.defineProperty(global.navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true })
  showFlow()
  await screen.findByText('Golfer 1')
  growthService.getStarterFollows.mockResolvedValue({
    data: [golfer(20, { reason_type: 'near', reason: 'Plays near you · Lions', full_name: 'Local Lou' }), golfer(1)],
    error: null,
  })
  fireEvent.click(screen.getByRole('button', { name: /Show golfers near me/ }))
  expect(growthService.getStarterFollows).toHaveBeenLastCalledWith({ lat: 30.2, lng: -97.7, limit: 20 })
  expect(await screen.findByText('Local Lou')).toBeInTheDocument()
  expect(screen.getByLabelText('Follow Local Lou')).toBeChecked()
  expect(screen.getByText('Found 1 golfer who play near you.')).toBeInTheDocument()
})

describe('ProtectedRoute', () => {
  function renderGuard(user, profile) {
    mockAuth = { user, profile, loading: false, rechecking: false }
    return render(
      <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProtectedRoute><p>the app</p></ProtectedRoute>
      </MemoryRouter>
    )
  }

  test('a new account gets the welcome screen first', async () => {
    renderGuard(NEW_USER, { id: 'me', username: 'newbie' })
    expect(await screen.findByRole('heading', { name: 'Build your feed' })).toBeInTheDocument()
    expect(screen.queryByText('the app')).not.toBeInTheDocument()
  })

  test('an established account goes straight in', () => {
    renderGuard({ ...NEW_USER, created_at: '2025-01-01T00:00:00Z' }, { id: 'me', username: 'oldtimer' })
    expect(screen.getByText('the app')).toBeInTheDocument()
  })

  test('once finished, the app shows', async () => {
    renderGuard(NEW_USER, { id: 'me', username: 'newbie' })
    await screen.findByText('Golfer 1')
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Take me to my feed' }))
    expect(await screen.findByText('the app')).toBeInTheDocument()
  })
})


describe('"Add your recent rounds" on the last step', () => {
  async function toLastStep(onDone, today) {
    showFlow(onDone, today)
    await screen.findByText('Golfer 1')
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('heading', { name: "You're all set, Nina!" })).toBeInTheDocument()
  }

  test('December to February: offered next to "Post my first round"', async () => {
    for (const today of [new Date(2026, 11, 1), new Date(2027, 0, 20), new Date(2027, 1, 28)]) {
      localStorage.clear()
      await toLastStep(jest.fn(), today)
      expect(await screen.findByRole('button', { name: 'Add your recent rounds' })).toBeInTheDocument()
      const order = screen.getAllByRole('button').map((b) => b.textContent)
      // next to "Post my first round" (after it), not instead of it
      expect(order.indexOf('Add your recent rounds')).toBe(order.indexOf('Post my first round') + 1)
      expect(screen.getByText('No round this week? Add a few from earlier this year and get your handicap now.')).toBeInTheDocument()
      cleanup()
    }
  })

  test('tapping it finishes the welcome and opens /recent-rounds', async () => {
    const onDone = jest.fn()
    await toLastStep(onDone, new Date(2026, 11, 5))
    fireEvent.click(await screen.findByRole('button', { name: 'Add your recent rounds' }))
    expect(onDone).toHaveBeenCalled()
    expect(trackEvent).toHaveBeenCalledWith('welcome_done', { choice: 'recent_rounds' })
    expect(screen.getByTestId('path')).toHaveTextContent('/recent-rounds')
  })

  test('March to November: not offered', async () => {
    for (const today of [new Date(2027, 2, 1), new Date(2026, 10, 30), new Date(2026, 6, 4)]) {
      localStorage.clear()
      await toLastStep(jest.fn(), today)
      // (the readiness check has answered by now)
      await waitFor(() => expect(isHandicapPageReady).toHaveBeenCalled())
      await act(() => Promise.resolve())
      expect(screen.queryByRole('button', { name: 'Add your recent rounds' })).not.toBeInTheDocument()
      cleanup()
    }
  })

  test('always offered, first, to a golfer bringing rounds from the handicap calculator', async () => {
    localStorage.setItem(CARRY_KEY, JSON.stringify({
      savedAt: Date.now(),
      rounds: [{ c: 'c1', t: 'w', d: '2026-05-01', s: 88, h: 18 }, { c: 'c1', t: 'w', d: '2026-05-08', s: 91, h: 18 }],
    }))
    await toLastStep(jest.fn(), new Date(2026, 6, 4))
    expect(await screen.findByText('Your 2 rounds from the handicap calculator are ready to save.')).toBeInTheDocument()
    const order = screen.getAllByRole('button').map((b) => b.textContent)
    expect(order.indexOf('Add your recent rounds')).toBeLessThan(order.indexOf('Post my first round'))
  })

  test('a golfer who already has a handicap index is shown it, and is not told to post a round to start one', async () => {
    // (they saved their calculator rounds on "Add your recent rounds" before the welcome)
    mockAuth = { ...mockAuth, profile: { ...mockAuth.profile, handicap_index: 14.2 } }
    const onDone = jest.fn()
    await toLastStep(onDone, new Date(2026, 11, 6))
    // December: the page is still offered, so the winter line would show if it were kept
    expect(await screen.findByRole('button', { name: 'Add your recent rounds' })).toBeInTheDocument()
    expect(screen.getByText('Your handicap index is 14.2, and every round you post updates it. Your followers will see your rounds in their feed.')).toBeInTheDocument()
    expect(screen.queryByText(/Post your last round/)).not.toBeInTheDocument()
    expect(screen.queryByText(/starts your handicap/)).not.toBeInTheDocument()
    expect(screen.queryByText(/get your handicap now/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Post my first round' })).not.toBeInTheDocument()

    // the same button as before, with new words: it finishes the welcome and opens Add Round
    fireEvent.click(screen.getByRole('button', { name: 'Post a round' }))
    expect(onDone).toHaveBeenCalled()
    expect(trackEvent).toHaveBeenCalledWith('welcome_done', { choice: 'first_round' })
    expect(screen.getByTestId('path')).toHaveTextContent('/add')
  })

  test('a golfer without a handicap index reads the same words as before', async () => {
    await toLastStep(jest.fn(), new Date(2026, 11, 6))
    expect(await screen.findByRole('button', { name: 'Add your recent rounds' })).toBeInTheDocument()
    expect(screen.getByText('Post your last round and Dogleg starts your handicap and gives it a Dogleg Score. Your followers will see it in their feed.')).toBeInTheDocument()
    expect(screen.getByText('No round this week? Add a few from earlier this year and get your handicap now.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Post my first round' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Post a round' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Your handicap index is/)).not.toBeInTheDocument()
  })

  test('until handicap_page.sql is in: never offered, even in winter', async () => {
    isHandicapPageReady.mockResolvedValue(false)
    await toLastStep(jest.fn(), new Date(2026, 11, 5))
    await waitFor(() => expect(isHandicapPageReady).toHaveBeenCalled())
    await act(() => Promise.resolve())
    expect(screen.queryByRole('button', { name: 'Add your recent rounds' })).not.toBeInTheDocument()
  })
})

describe('ProtectedRoute and the calculator\'s rounds', () => {
  test('a new golfer bringing rounds opens "Add your recent rounds" first; the welcome comes on the next page', async () => {
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: [{ c: 'c1', t: 'w', d: '2026-05-01', s: 88, h: 18 }] }))
    mockAuth = { user: NEW_USER, profile: { id: 'me', username: 'newbie' }, loading: false, rechecking: false }
    function Pages() {
      const { pathname } = useLocation()
      return <ProtectedRoute><p>page {pathname}</p><Link to="/">feed</Link></ProtectedRoute>
    }
    render(
      <MemoryRouter initialEntries={['/recent-rounds']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Pages />
      </MemoryRouter>
    )
    expect(screen.getByText('page /recent-rounds')).toBeInTheDocument()
    // saving forgets the rounds: still on the page, the welcome still waits
    localStorage.removeItem(CARRY_KEY)
    fireEvent.click(screen.getByText('feed'))
    expect(await screen.findByRole('heading', { name: 'Build your feed' })).toBeInTheDocument()
  })

  test('without rounds, /recent-rounds gets the welcome screen first, like any page', async () => {
    mockAuth = { user: NEW_USER, profile: { id: 'me', username: 'newbie' }, loading: false, rechecking: false }
    render(
      <MemoryRouter initialEntries={['/recent-rounds']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProtectedRoute><p>the page</p></ProtectedRoute>
      </MemoryRouter>
    )
    expect(await screen.findByRole('heading', { name: 'Build your feed' })).toBeInTheDocument()
  })
})
