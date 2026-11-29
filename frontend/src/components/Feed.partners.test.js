import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { partnersService } from '../services/partnersService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'

// Each Feed page loads its rounds' playing partners in the same batch as the
// stats fields (formatFeedPage), so cards show "👥 with @mike and Jake".

const R1 = '11111111-1111-4111-8111-111111111111'
const R2 = '22222222-2222-4222-8222-222222222222'

// The Cup card reads its own data; these tests are about the Feed itself
jest.mock('./WeeklyCupCard', () => () => null)
// The weekly card strip and its avatar rings have their own tests
// (Feed.weeklyCard.test.js): here they stay out of the way
jest.mock('./WeeklyCardStrip', () => () => null)
jest.mock('../services/cardService', () => ({
  cardService: {
    getCardFlair: () => Promise.resolve({ data: {}, error: null }),
    checkProgress: () => Promise.resolve(null),
  },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: {
    getFeedWithDiscovery: jest.fn(),
    getReactions: jest.fn(),
    getComments: jest.fn(),
    getUserReactions: jest.fn(),
  },
}))
jest.mock('../services/statsService', () => ({
  statsService: { getRoundStatsFields: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowStatuses: jest.fn() },
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn() },
}))
jest.mock('../services/feedSettingsService', () => ({
  getFeedSettings: jest.fn(),
  subscribeToFeedSettings: jest.fn(),
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}))

const round = (id, course) => ({
  id, user_id: 'friend', total_score: 84, course_name: course, played_at: '2026-07-04', profiles: { username: 'friend' },
})

beforeEach(() => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [round(R1, 'Course One'), round(R2, 'Course Two')] }, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 2 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  window.scrollTo = jest.fn()
})

afterEach(() => {
  console.error.mockRestore()
})

const renderFeed = () => render(
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Feed />
  </MemoryRouter>
)

const cardFor = (courseName) => screen.getAllByRole('article').find((card) => within(card).queryByText(courseName))

test('a page of the feed asks once for its rounds\' partners and shows them on the cards', async () => {
  partnersService.getRoundPartners.mockResolvedValue({
    data: {
      [R1]: [
        { partner_id: 'mike-id', username: 'mike', partner_name: null, partner_round_id: null, partner_score: null },
        { partner_id: null, username: null, partner_name: 'Jake', partner_round_id: null, partner_score: null },
      ],
      [R2]: [],
    },
    error: null,
  })
  renderFeed()
  expect(await screen.findByText('Course One')).toBeInTheDocument()
  expect(partnersService.getRoundPartners).toHaveBeenCalledWith([R1, R2])
  expect(within(cardFor('Course One')).getByRole('link', { name: '@mike' })).toBeInTheDocument()
  expect(within(cardFor('Course One')).getByText('Jake')).toBeInTheDocument()
  expect(within(cardFor('Course Two')).queryByText(/👥/)).not.toBeInTheDocument()
})

test('the feed loads as before when the database has no partners yet', async () => {
  partnersService.getRoundPartners.mockResolvedValue({ data: {}, error: { missing: true } })
  renderFeed()
  expect(await screen.findByText('Course One')).toBeInTheDocument()
  expect(screen.getByText('Course Two')).toBeInTheDocument()
  expect(screen.queryByText(/👥/)).not.toBeInTheDocument()
})
