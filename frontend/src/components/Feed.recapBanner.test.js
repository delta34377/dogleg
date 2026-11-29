import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { partnersService } from '../services/partnersService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { isRecapSeason, recapYearFor, RECAP_BANNER_KEY } from '../services/recapService'
import { trackEvent } from '../utils/track'

// The "🎉 Your 2026 on Dogleg is ready" banner at the top of the Feed: on
// from 1 December to 15 January (the dates themselves are tested in
// recapService.test.js; here the calendar is faked), and hidden for the
// year with its ×. The cards around it are stand-ins.
jest.mock('../services/recapService', () => ({
  ...jest.requireActual('../services/recapService'),
  isRecapSeason: jest.fn(),
  recapYearFor: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('./WeeklyCupCard', () => () => null)
jest.mock('./GettingStartedCard', () => ({
  __esModule: true,
  default: () => <section data-testid="getting-started" />,
  markInviteShared: jest.fn(),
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
jest.mock('../services/partnersService', () => ({
  partnersService: { getRoundPartners: jest.fn() },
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

function renderFeed() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<Feed />} />
        <Route path="/recap" element={<p>The year in review</p>} />
      </Routes>
    </MemoryRouter>
  )
}

const banner = () => screen.queryByRole('link', { name: /Your \d{4} on Dogleg is ready/ })

beforeEach(() => {
  localStorage.clear()
  isRecapSeason.mockReturnValue(true)
  recapYearFor.mockReturnValue(2026)
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [round(1), round(2)] }, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  partnersService.getRoundPartners.mockResolvedValue({ data: {} })
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 10 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  window.scrollTo = jest.fn()
})

test('in season: a slim link at the very top of the Feed, to the story', async () => {
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()

  const link = banner()
  expect(link).toHaveAccessibleName('🎉 Your 2026 on Dogleg is ready')
  expect(link).toHaveAttribute('href', '/recap')
  // above the Getting started card and the rounds
  expect(link.compareDocumentPosition(screen.getByTestId('getting-started')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(link.compareDocumentPosition(screen.getAllByRole('article')[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  fireEvent.click(link)
  expect(await screen.findByText('The year in review')).toBeInTheDocument()
  expect(trackEvent).toHaveBeenCalledWith('recap_banner_open', { year: 2026 })
})

test('the empty Feed has it too', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [] }, error: null })
  renderFeed()
  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  expect(banner()).toBeInTheDocument()
})

test('× hides it for the year, and next year it is back', async () => {
  const { unmount } = renderFeed()
  await screen.findByText('Course 1')
  fireEvent.click(screen.getByRole('button', { name: 'Hide the 2026 year in review banner' }))
  expect(banner()).not.toBeInTheDocument()
  expect(localStorage.getItem(RECAP_BANNER_KEY)).toBe('2026')
  unmount()

  renderFeed()
  await screen.findByText('Course 1')
  expect(banner()).not.toBeInTheDocument()
  unmount()

  recapYearFor.mockReturnValue(2027)
  renderFeed()
  await screen.findByText('Course 1')
  expect(banner()).toHaveAccessibleName('🎉 Your 2027 on Dogleg is ready')
})

test('out of season: no banner', async () => {
  isRecapSeason.mockReturnValue(false)
  renderFeed()
  await screen.findByText('Course 1')
  expect(banner()).not.toBeInTheDocument()
})
