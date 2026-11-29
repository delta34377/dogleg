import { createRef } from 'react'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'

// Where the Feed puts the weekly Dogleg Cup card, and when it tells the card
// to re-read the board. The cards are stand-ins here (the Cup's own tests
// are in WeeklyCupCard.test.js).
jest.mock('./WeeklyCupCard', () => ({
  __esModule: true,
  default: ({ refreshKey }) => <section data-testid="weekly-cup">cup {refreshKey}</section>,
}))
jest.mock('./GettingStartedCard', () => ({
  __esModule: true,
  default: () => <section data-testid="getting-started" />,
  markInviteShared: jest.fn(),
}))
// The weekly card strip and its avatar rings have their own tests
// (Feed.weeklyCard.test.js): here they stay out of the way
jest.mock('./WeeklyCardStrip', () => () => null)
jest.mock('../services/cardService', () => ({
  cardService: {
    getCardFlair: () => Promise.resolve({ data: {}, error: null }),
    checkProgress: () => Promise.resolve(null),
  },
}))
jest.mock('./EmptyFeedSuggestions', () => () => null)
jest.mock('./RoundCard', () => ({ round }) => <article><p>{round.course_name}</p></article>)
jest.mock('./InviteButton', () => () => <button type="button">Invite friends</button>)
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

function renderFeed(active = true) {
  const ref = createRef()
  const tree = (isActive) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Feed ref={ref} active={isActive} />
    </MemoryRouter>
  )
  const utils = render(tree(active))
  return { ref, show: (isActive) => utils.rerender(tree(isActive)) }
}

const cupCard = () => screen.getByTestId('weekly-cup')

beforeEach(() => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [round(1), round(2)] }, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 10 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  window.scrollTo = jest.fn()
})

test('the Cup sits below the Getting started card and above the rounds', async () => {
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()

  const gettingStarted = screen.getByTestId('getting-started')
  const firstRound = screen.getAllByRole('article')[0]
  expect(gettingStarted.compareDocumentPosition(cupCard()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(cupCard().compareDocumentPosition(firstRound) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('a Feed refresh tells the Cup to re-read, without remounting it', async () => {
  const { ref } = renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  const before = cupCard()
  expect(before).toHaveTextContent('cup 0')

  await act(async () => ref.current.refresh())

  expect(cupCard()).toHaveTextContent('cup 1')
  // Same element: the card kept its board on screen while the list reloaded
  expect(cupCard()).toBe(before)
})

test('coming back to the Feed from another page re-reads the board (e.g. after posting a round)', async () => {
  const { show } = renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  expect(cupCard()).toHaveTextContent('cup 0')

  show(false)
  await act(async () => show(true))

  expect(cupCard()).toHaveTextContent('cup 1')
})

test('an empty Feed has no Cup', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [] }, error: null })
  renderFeed()

  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  expect(screen.queryByTestId('weekly-cup')).not.toBeInTheDocument()
})
