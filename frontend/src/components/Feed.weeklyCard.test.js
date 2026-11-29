import { createRef } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { cardService } from '../services/cardService'
import { cardIntroKey } from '../utils/weeklyCard'

// The Weekly Card in the Feed (docs/weekly_card.md): the strip between the
// Getting started card and the Dogleg Cup, one ring call per page of
// rounds, the rings on the round cards, and a progress check after your own
// comment. The strip and the round cards are the real ones; the card
// service is a fake (its own tests are in services/cardService.test.js, the
// strip's in WeeklyCardStrip.test.js).

jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), getCardFlair: jest.fn(), checkProgress: jest.fn(), forgetCard: jest.fn() },
}))
// Stand-ins for the Cup and the checklist (their helpers stay real: the
// strip uses them)
jest.mock('./WeeklyCupCard', () => ({
  ...jest.requireActual('./WeeklyCupCard'),
  __esModule: true,
  default: ({ refreshKey }) => <section data-testid="weekly-cup">cup {refreshKey}</section>,
}))
jest.mock('./GettingStartedCard', () => ({
  ...jest.requireActual('./GettingStartedCard'),
  __esModule: true,
  default: () => <section data-testid="getting-started" />,
  markInviteShared: jest.fn(),
}))
jest.mock('./EmptyFeedSuggestions', () => () => null)
jest.mock('./InviteButton', () => ({ label = 'Invite friends' }) => <button type="button">{label}</button>)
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

// get_weekly_card's answer: par on Tee It Up, nothing else yet
const cardReply = () => ({
  data: normalizeWeeklyCard({
    enabled: true,
    week_start: '2026-11-30',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    tz: 'America/New_York',
    winter: true,
    rules: { sign_needed: 2, red_at: -4, lights_out_at: -6 },
    holes: HOLE_KEYS.map((key) => ({ key, mark: key === 'tee' ? 'par' : null, n: key === 'tee' ? 1 : 0, who: [] })),
    thru: 1,
    to_par: 0,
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
      <Feed ref={ref} {...p} />
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ref, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const strip = () => screen.queryByRole('heading', { name: /Your weekly card/ })
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

// (Create React App resets every mock before each test, so the fake answers
// are set up here.)
beforeEach(() => {
  mockAuth = { user: { id: ME }, profile: { id: ME, username: 'mark' } }
  localStorage.clear()
  // Past the strip's one-time intro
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
  window.scrollTo = jest.fn()
})

test('the strip sits between the Getting started card and the Cup, above the rounds', async () => {
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()

  const firstRound = screen.getAllByRole('article')[0]
  expect(follows(screen.getByTestId('getting-started'), strip())).toBe(true)
  expect(follows(strip(), screen.getByTestId('weekly-cup'))).toBe(true)
  expect(follows(screen.getByTestId('weekly-cup'), firstRound)).toBe(true)
  // The strip reads the card once, remembered for the progress check
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  expect(cardService.getWeeklyCard).toHaveBeenCalledWith({ remember: true })
})

test('a Feed refresh re-reads the card, without remounting the strip', async () => {
  const { ref } = renderFeed()
  const before = await screen.findByRole('heading', { name: /Your weekly card/ })

  await act(async () => ref.current.refresh())

  await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2))
  expect(strip()).toBe(before)
  expect(screen.getByTestId('weekly-cup')).toHaveTextContent('cup 1')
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

test('the card SQL not installed yet: no strip, no rings, and the Feed works as before', async () => {
  cardService.getWeeklyCard.mockResolvedValue(missing)
  cardService.getCardFlair.mockResolvedValue({ data: {}, error: { missing: true } })

  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

  expect(strip()).not.toBeInTheDocument()
  expect(screen.queryByTitle(RED_RING)).not.toBeInTheDocument()
  expect(screen.getByText('Course 2')).toBeInTheDocument()
  expect(screen.getByTestId('weekly-cup')).toBeInTheDocument()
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

test('an empty Feed has no strip', async () => {
  roundsService.getFeedWithDiscovery.mockResolvedValue(page())
  renderFeed()
  expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
  // (The strip may read the card while the first page is still loading,
  // like the Cup; it is just never drawn in the empty Feed.)
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(strip()).not.toBeInTheDocument()
})

test('a new golfer with the Getting started card up sees only that card at the top', async () => {
  mockAuth = { user: { id: ME, created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: ME, username: 'mark' } }
  renderFeed()
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

  expect(screen.getByTestId('getting-started')).toBeInTheDocument()
  expect(strip()).not.toBeInTheDocument()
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

test("leaving the Feed closes the strip's \"How the card works\" sheet, so it can't cover the next page", async () => {
  const { rerenderWith } = renderFeed({ active: true })
  expect(await screen.findByText('Course 1')).toBeInTheDocument()
  // (The strip starts collapsed: open it to reach the footer)
  fireEvent.click(await screen.findByRole('button', { name: 'Show your weekly card' }))
  fireEvent.click(screen.getByRole('button', { name: 'How the card works' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(document.body.style.overflow).toBe('hidden')

  // The phone's Back button: the app shell keeps the Feed mounted but
  // hidden. The sheet is a portal into <body>, outside the hidden Feed.
  rerenderWith({ active: false })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('')
  // (The strip itself stays, with no new read: back on the Feed it's as it was)
  expect(strip()).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
})
