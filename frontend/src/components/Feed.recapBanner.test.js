import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { partnersService } from '../services/partnersService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { isRecapSeason, recapYearFor, checkRecapReady, RECAP_BANNER_KEY } from '../services/recapService'
import { trackEvent } from '../utils/track'

// The "Your 2026 film is ready" banner at the top of the Feed: on
// from 1 December to 15 January (the dates themselves are tested in
// recapService.test.js; here the calendar is faked), only once the story
// can really be built (checkRecapReady, tested in recapService.test.js),
// and hidden for the year with its ×. The cards around it are stand-ins.
jest.mock('../services/recapService', () => ({
  ...jest.requireActual('../services/recapService'),
  isRecapSeason: jest.fn(),
  recapYearFor: jest.fn(),
  checkRecapReady: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// The "This week" card and the avatar rings have their own tests
// (Feed.thisWeek.test.js, Feed.weeklyCard.test.js): here they stay out of the way
jest.mock('./ThisWeekCard', () => () => null)
jest.mock('../services/cardService', () => ({
  cardService: {
    getCardFlair: () => Promise.resolve({ data: {}, error: null }),
    checkProgress: () => Promise.resolve(null),
  },
}))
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

const banner = () => screen.queryByRole('link', { name: /Your \d{4} film is ready/ })
const findBanner = () => screen.findByRole('link', { name: /Your \d{4} film is ready/ })

beforeEach(() => {
  localStorage.clear()
  isRecapSeason.mockReturnValue(true)
  recapYearFor.mockReturnValue(2026)
  checkRecapReady.mockResolvedValue(true)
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

  const link = await findBanner()
  expect(checkRecapReady).toHaveBeenCalledWith('me', 2026)
  expect(link).toHaveAccessibleName('Your 2026 film is ready')
  // no emoji (the film's own look)
  expect(link.textContent).toBe('Your 2026 film is ready →')
  expect(link.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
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
  expect(await findBanner()).toBeInTheDocument()
})

test('× hides it for the year, and next year it is back', async () => {
  const { unmount } = renderFeed()
  await screen.findByText('Course 1')
  await findBanner()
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
  expect(await findBanner()).toHaveAccessibleName('Your 2027 film is ready')
})

test('out of season: no banner, and nothing asked', async () => {
  isRecapSeason.mockReturnValue(false)
  renderFeed()
  await screen.findByText('Course 1')
  expect(banner()).not.toBeInTheDocument()
  expect(checkRecapReady).not.toHaveBeenCalled()
})

test('in season, but the story can\'t be built yet (SQL not pasted, or no rounds): no "is ready" banner', async () => {
  checkRecapReady.mockResolvedValue(false)
  renderFeed()
  await screen.findByText('Course 1')
  await waitFor(() => expect(checkRecapReady).toHaveBeenCalledWith('me', 2026))
  // (give the answer a moment to land)
  await act(() => Promise.resolve())
  expect(banner()).not.toBeInTheDocument()
})
