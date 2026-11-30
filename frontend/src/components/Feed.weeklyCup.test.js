import { createRef } from 'react'
import { render, screen, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { WeeklySheetProvider } from './WeeklySheet'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'

// Where the Feed puts this week's Dogleg Cup, and when the board is read
// again. The Feed starts with rounds: the Cup is one line on the "This
// week" card after them (the whole board is in the sheet; WeeklyCupCard's
// own tests are in WeeklyCupCard.test.js and WeeklySheet.test.js).
jest.mock('../services/leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'America/Los_Angeles',
}))
jest.mock('./GettingStartedCard', () => ({
  ...jest.requireActual('./GettingStartedCard'),
  __esModule: true,
  default: () => <section data-testid="getting-started" />,
  markInviteShared: jest.fn(),
}))
// The weekly card and its avatar rings have their own tests
// (Feed.weeklyCard.test.js): here the card is switched off
jest.mock('../services/cardService', () => ({
  cardService: {
    getWeeklyCard: () => Promise.resolve({ data: null, error: null }),
    getCardFlair: () => Promise.resolve({ data: {}, error: null }),
    checkProgress: () => Promise.resolve(null),
  },
}))
jest.mock('./EmptyFeedSuggestions', () => () => null)
jest.mock('./RoundCard', () => ({ round }) => <article><p>{round.course_name}</p></article>)
jest.mock('./InviteButton', () => () => <button type="button">Invite friends</button>)
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../services/roundsService', () => ({
  roundsService: {
    getFeedWithDiscovery: jest.fn(),
    getReactions: jest.fn(),
    getComments: jest.fn(),
    getUserReactions: jest.fn(),
    saveReaction: jest.fn(),
    saveComment: jest.fn(),
  },
}))
jest.mock('../services/statsService', () => ({
  statsService: { getRoundStatsFields: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowStatuses: jest.fn(), followUser: jest.fn(), unfollowUser: jest.fn() },
}))
jest.mock('../services/feedSettingsService', () => ({
  getFeedSettings: jest.fn(),
  subscribeToFeedSettings: jest.fn(),
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}))

const round = (n) => ({
  id: `r${n}`,
  user_id: 'friend',
  total_score: 80 + n,
  course_name: `Course ${n}`,
  played_at: '2026-07-04',
  profiles: { username: 'friend' },
})

const row = (rank, extra = {}) => ({ rank, user_id: `u${rank}`, username: `golfer${rank}`, best_score: 9 - rank * 0.5, rounds: 1, ...extra })
// A board where you're 3rd and @golfer1 leads
const cup = (extra = {}) => ({
  week_start: '2026-11-30',
  ends_at: new Date(Date.now() + 3 * 864e5).toISOString(),
  leaders: [row(1), row(2), row(3, { user_id: 'me', is_me: true })],
  me: row(3, { user_id: 'me', is_me: true }),
  field_size: 6,
  players: 3,
  last_week: null,
  ...extra,
})

function renderFeed(active = true) {
  const ref = createRef()
  const tree = (isActive) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WeeklySheetProvider>
        <Feed ref={ref} active={isActive} />
      </WeeklySheetProvider>
    </MemoryRouter>
  )
  const utils = render(tree(active))
  return { ref, show: (isActive) => utils.rerender(tree(isActive)) }
}

const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  resetWeeklyStores()
  localStorage.clear()
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [round(1), round(2)] }, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 10 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: cup(), error: null })
  window.scrollTo = jest.fn()
})

test('the Cup is no longer above the rounds: its line is on the "This week" card after them', async () => {
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  const region = await screen.findByRole('region', { name: 'This week' })

  const rounds = screen.getAllByRole('article')
  expect(follows(screen.getByTestId('getting-started'), rounds[0])).toBe(true)
  expect(follows(rounds[1], region)).toBe(true)
  expect(region).toHaveTextContent(/you're 3rd · @golfer1 leads/)
  expect(screen.queryByRole('heading', { name: /Dogleg Cup/ })).not.toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledWith({ timeZone: 'America/Los_Angeles' })
})

test('a Feed refresh re-reads the board once', async () => {
  const { ref } = renderFeed()
  expect(await screen.findByText(/you're 3rd/)).toBeInTheDocument()

  leaderboardService.getWeeklyCup.mockResolvedValue({
    data: cup({ leaders: [row(1, { user_id: 'me', is_me: true })], me: row(1, { user_id: 'me', is_me: true }) }),
    error: null,
  })
  await act(async () => ref.current.refresh())

  expect(await screen.findByText(/you're leading · 3 playing/)).toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2)
})

test('coming back to the Feed from another page re-reads the board (e.g. after posting a round)', async () => {
  const { show } = renderFeed()
  expect(await screen.findByText(/you're 3rd/)).toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)

  show(false)
  await act(async () => show(true))

  await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2))
})

test('an empty Feed has no Cup, and never reads it', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [] }, error: null })
  renderFeed()

  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'This week' })).not.toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).not.toHaveBeenCalled()
})
