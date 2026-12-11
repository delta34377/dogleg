import { createRef } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { markInviteShared } from './GettingStartedCard'
import { trackEvent } from '../utils/track'

// Where the Feed puts the Getting started card, and when it tells the card
// to re-read its progress. The card itself is a stand-in here (its own
// tests are in GettingStartedCard.test.js).
// The "This week" card (the weekly card and the Cup) reads its own data, and
// the avatar rings have their own tests (Feed.thisWeek.test.js,
// Feed.weeklyCard.test.js): these tests are about the Feed itself
jest.mock('./ThisWeekCard', () => () => null)
jest.mock('../services/cardService', () => ({
  cardService: {
    getCardFlair: () => Promise.resolve({ data: {}, error: null }),
    checkProgress: () => Promise.resolve(null),
  },
}))
jest.mock('./GettingStartedCard', () => ({
  __esModule: true,
  default: ({ refreshKey }) => <section data-testid="getting-started">refresh {refreshKey}</section>,
  markInviteShared: jest.fn(),
}))
jest.mock('./EmptyFeedSuggestions', () => () => null)
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// (RoundCard has its own tests; this stand-in just offers a comment)
jest.mock('./RoundCard', () => ({ round, onAddComment }) => (
  <article>
    <p>{round.course_name}</p>
    <button type="button" onClick={() => onAddComment(round.id, 'Nice round')}>Comment on {round.course_name}</button>
  </article>
))
jest.mock('./InviteButton', () => ({ onShared, channel }) => (
  <button type="button" data-channel={channel} onClick={() => onShared?.('copy')}>Invite friends</button>
))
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

function mountFeed() {
  const ref = createRef()
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Feed ref={ref} />
    </MemoryRouter>
  )
  return ref
}

const card = () => screen.getByTestId('getting-started')

beforeEach(() => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [round(1), round(2)] }, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  roundsService.saveComment.mockResolvedValue({
    data: { id: 'c1', content: 'Nice round', user_id: 'me', created_at: new Date().toISOString(), profiles: { username: 'me' } },
    error: null,
  })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 10 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  window.scrollTo = jest.fn()
})

test('the card sits above the rounds, and a refresh tells it to re-read', async () => {
  const ref = mountFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  // First in the Feed, before any round card
  const firstRound = screen.getAllByRole('article')[0]
  expect(card().compareDocumentPosition(firstRound) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(card()).toHaveTextContent('refresh 0')

  await act(async () => ref.current.refresh())
  expect(card()).toHaveTextContent('refresh 1')
})

test('an empty Feed shows the card too, and sharing the invite there counts', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue({ data: { rounds: [] }, error: null })
  mountFeed()
  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  expect(card()).toHaveTextContent('refresh 0')
  // (its invite link says it came from the Feed: ?ch=feed)
  expect(screen.getByRole('button', { name: 'Invite friends' })).toHaveAttribute('data-channel', 'feed')

  fireEvent.click(screen.getByRole('button', { name: 'Invite friends' }))
  expect(markInviteShared).toHaveBeenCalledWith('me')
  expect(card()).toHaveTextContent('refresh 1')
  // ...and Google Analytics hears of it, like the other Invite buttons
  // (the stand-in button reports a copied link)
  expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'feed_empty', method: 'copy' })
})

test('posting a comment tells the card to re-read', async () => {
  mountFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  const before = card().textContent

  fireEvent.click(screen.getByRole('button', { name: 'Comment on Course 1' }))

  expect(roundsService.saveComment).toHaveBeenCalledWith('r1', 'Nice round')
  await waitFor(() => expect(card().textContent).not.toBe(before))
})
