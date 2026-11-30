import { createRef } from 'react'
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { WeeklySheetProvider } from './WeeklySheet'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { cardService } from '../services/cardService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { cardIntroKey } from '../utils/weeklyCard'

// The Weekly Card in the Feed (docs/weekly_card.md): the Feed starts with
// rounds (no card or Cup above them), the card is read once and again on
// every Feed refresh (the shared copy behind the top-bar chip, its sheet and
// the "This week" card), one ring call per page of rounds, the rings on the
// round cards, and a progress check after your own comment. The "This week"
// card and the round cards are the real ones; the card service is a fake
// (its own tests are in services/cardService.test.js, the "This week"
// card's place in the list in Feed.thisWeek.test.js).

jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), getCardFlair: jest.fn(), checkProgress: jest.fn(), forgetCard: jest.fn() },
}))
jest.mock('../services/leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'America/New_York',
}))
// A stand-in for the checklist (its helpers stay real: the "This week"
// card uses them)
jest.mock('./GettingStartedCard', () => ({
  ...jest.requireActual('./GettingStartedCard'),
  __esModule: true,
  default: () => <section data-testid="getting-started" />,
  markInviteShared: jest.fn(),
}))
jest.mock('./EmptyFeedSuggestions', () => () => null)
// (tapping it "shares" the invite: the Feed refreshes the checklist)
jest.mock('./InviteButton', () => ({ label = 'Invite friends', onShared }) => (
  <button type="button" onClick={() => onShared?.('copy')}>{label}</button>
))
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

const ME = '11111111-1111-4111-8111-111111111111'
const MIKE = '22222222-2222-4222-8222-222222222222'
const SARA = '33333333-3333-4333-8333-333333333333'

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']

// get_weekly_card's answer: par on Tee It Up, nothing else yet (or `marks`)
const cardReply = (marks = { tee: 'par' }) => ({
  data: normalizeWeeklyCard({
    enabled: true,
    week_start: '2026-11-30',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    tz: 'America/New_York',
    winter: true,
    rules: { sign_needed: 2, red_at: -4, lights_out_at: -6 },
    holes: HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] })),
    thru: Object.keys(marks).length,
    to_par: Object.values(marks).reduce((sum, mark) => sum + ({ par: 0, birdie: -1 }[mark] || 0), 0),
    signed: false,
    tier: null,
    last_week: null,
    friends_in_red: [],
    friends_in_red_count: 0,
    season: { year: 2026, signed: 0, red: 0, lights_out: 0, tags: [] },
    hints: { follows: 4, friend_round: null, new_golfer_rounds: [] },
  }),
  error: null,
})
const missing = { data: null, error: { missing: true, code: 'PGRST202' } }

const PEOPLE = {
  [ME]: { username: 'mark' },
  [MIKE]: { username: 'mike' },
  [SARA]: { username: 'sara' },
}

const makeRound = (n, userId) => ({
  id: `r${n}`,
  user_id: userId,
  total_score: 80 + n,
  course_name: `Course ${n}`,
  played_at: '2026-11-28',
  profiles: PEOPLE[userId],
})
const page = (...rounds) => ({ data: { rounds }, error: null })

const RED_RING = "Under par on last week's Dogleg card (−4)"
const GOLD_RING = "Lights out on last week's Dogleg card (−7)"

// props: e.g. { active: false } (the app shell hiding the Feed on another page)
function renderFeed(props = {}) {
  const ref = createRef()
  const tree = (p) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WeeklySheetProvider>
        <Feed ref={ref} {...p} />
      </WeeklySheetProvider>
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ref, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const thisWeek = () => screen.queryByRole('region', { name: 'This week' })
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

// (Create React App resets every mock before each test, so the fake answers
// are set up here.)
beforeEach(() => {
  resetWeeklyStores()
  mockAuth = { user: { id: ME }, profile: { id: ME, username: 'mark' } }
  localStorage.clear()
  // Past the card's one-time intro
  localStorage.setItem(cardIntroKey(ME), '1')
  roundsService.getFeedWithDiscovery.mockResolvedValue(page(makeRound(1, MIKE), makeRound(2, ME)))
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  roundsService.saveComment.mockImplementation(async (roundId, text) => ({
    data: { id: 'c-new', content: text, user_id: ME, created_at: '2026-11-30T10:00:00Z', profiles: { username: 'mark' } },
    error: null,
  }))
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 2 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  cardService.getWeeklyCard.mockResolvedValue(cardReply())
  cardService.getCardFlair.mockResolvedValue({ data: { [MIKE]: { tier: 'red', to_par: -4 } }, error: null })
  cardService.checkProgress.mockResolvedValue(null)
  leaderboardService.getWeeklyCup.mockResolvedValue(missing)
  window.scrollTo = jest.fn()
})

test('the Feed starts with rounds: no weekly card and no Cup above the first round', async () => {
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  const region = await screen.findByRole('region', { name: 'This week' })

  const rounds = screen.getAllByRole('article')
  expect(follows(screen.getByTestId('getting-started'), rounds[0])).toBe(true)
  // (fewer than 4 rounds: the "This week" card comes after the last one)
  expect(follows(rounds[1], region)).toBe(true)
  expect(within(region).getByRole('button', { name: /Your card: E thru 1/ })).toBeInTheDocument()
  // The old strip and the Cup card are gone from the top of the Feed
  expect(screen.queryByRole('heading', { name: /Your weekly card/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /Dogleg Cup/ })).not.toBeInTheDocument()
  // The card is read once, remembered for the progress check
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  expect(cardService.getWeeklyCard).toHaveBeenCalledWith({ remember: true })
})

test('a Feed refresh re-reads the card once, and the "This week" card shows the new one', async () => {
  const { ref } = renderFeed()
  expect(await screen.findByRole('button', { name: /Your card: E thru 1/ })).toBeInTheDocument()

  cardService.getWeeklyCard.mockResolvedValue(cardReply({ tee: 'par', gallery: 'birdie' }))
  await act(async () => ref.current.refresh())

  expect(await screen.findByRole('button', { name: /Your card: −1 thru 2/ })).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2)
})

test('coming back to the Feed from another page re-reads the card', async () => {
  const { rerenderWith } = renderFeed({ active: true })
  expect(await screen.findByRole('button', { name: /Your card: E thru 1/ })).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)

  rerenderWith({ active: false })
  rerenderWith({ active: true })
  await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2))
})

test('one ring call per page, for every golfer on it (you included), and the rings reach the cards', async () => {
  roundsService.getFeedWithDiscovery
    .mockResolvedValueOnce(page(makeRound(1, MIKE), makeRound(2, ME)))
    .mockResolvedValueOnce(page(makeRound(3, SARA), makeRound(4, MIKE)))
    .mockResolvedValue(page())
  cardService.getCardFlair
    .mockResolvedValueOnce({ data: { [MIKE]: { tier: 'red', to_par: -4 } }, error: null })
    .mockResolvedValueOnce({ data: { [SARA]: { tier: 'lights_out', to_par: -7 } }, error: null })

  renderFeed()
  expect(await screen.findByText('Course 2')).toBeInTheDocument()

  expect(cardService.getCardFlair).toHaveBeenCalledTimes(1)
  expect(cardService.getCardFlair).toHaveBeenCalledWith([MIKE, ME])
  // Mike was in the red last week: a red ring on his card; none on yours
  expect(screen.getAllByTitle(RED_RING)).toHaveLength(1)

  // The next page asks once more, for that page's golfers
  fireEvent.scroll(window)
  expect(await screen.findByText('Course 4')).toBeInTheDocument()
  expect(cardService.getCardFlair).toHaveBeenCalledTimes(2)
  expect(cardService.getCardFlair).toHaveBeenLastCalledWith([SARA, MIKE])
  expect(screen.getAllByTitle(GOLD_RING)).toHaveLength(1)
  // (Mike's round on page 2 had no ring in that page's answer)
  expect(screen.getAllByTitle(RED_RING)).toHaveLength(1)
})

test('the card SQL not installed yet: no card, no rings, and the Feed works as before', async () => {
  cardService.getWeeklyCard.mockResolvedValue(missing)
  cardService.getCardFlair.mockResolvedValue({ data: {}, error: { missing: true } })

  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  await flush()

  // (the Cup isn't installed here either: no "This week" card at all)
  expect(thisWeek()).not.toBeInTheDocument()
  expect(screen.queryByTitle(RED_RING)).not.toBeInTheDocument()
  expect(screen.getByText('Course 2')).toBeInTheDocument()
})

test('a ring call that fails outright never breaks the Feed', async () => {
  cardService.getCardFlair.mockRejectedValue(new Error('Failed to fetch'))
  const { ref } = renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  expect(screen.getByText('Course 2')).toBeInTheDocument()
  expect(screen.queryByTitle(RED_RING)).not.toBeInTheDocument()

  // ...nor an answer that isn't one
  cardService.getCardFlair.mockResolvedValue(undefined)
  await act(async () => ref.current.refresh())
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  expect(screen.queryByTitle(RED_RING)).not.toBeInTheDocument()
})

test('an empty Feed has no "This week" card', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue(page())
  renderFeed()
  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  await flush()
  expect(thisWeek()).not.toBeInTheDocument()
})

test("the empty Feed doesn't re-read the card on its own refreshes (only while the list is on screen)", async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue(page())
  renderFeed()
  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)

  // Sharing the invite from the empty Feed refreshes the checklist, not the card
  fireEvent.click(screen.getByRole('button', { name: 'Invite friends' }))
  await flush()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
})

test('a new golfer with the Getting started card up: no "This week" card, but the card is still read (for the top-bar chip)', async () => {
  mockAuth = { user: { id: ME, created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: ME, username: 'mark' } }
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  await flush()

  expect(screen.getByTestId('getting-started')).toBeInTheDocument()
  expect(thisWeek()).not.toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
})

test('your own comment asks the card whether a hole improved; a failed one does not', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue(page(makeRound(1, MIKE)))
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()

  fireEvent.change(screen.getByRole('textbox', { name: 'Add a comment' }), { target: { value: 'Great round mate' } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  await waitFor(() => expect(roundsService.saveComment).toHaveBeenCalledWith('r1', 'Great round mate'))
  await waitFor(() => expect(cardService.checkProgress).toHaveBeenCalledTimes(1))

  roundsService.saveComment.mockResolvedValue({ data: null, error: { message: 'offline' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Add a comment' }), { target: { value: 'Another one' } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  await waitFor(() => expect(roundsService.saveComment).toHaveBeenCalledTimes(2))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(cardService.checkProgress).toHaveBeenCalledTimes(1)
})
