import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Feed from './Feed'
import { WeeklySheetProvider } from './WeeklySheet'
import { GETTING_STARTED_EVENT } from './GettingStartedCard'
import { roundsService } from '../services/roundsService'
import { statsService } from '../services/statsService'
import { followService } from '../services/followService'
import { getFeedSettings, subscribeToFeedSettings } from '../services/feedSettingsService'
import { cardService } from '../services/cardService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { trackEvent } from '../utils/track'
import { MINUS, cardIntroKey, cardRevealKey, thisWeekHiddenKey } from '../utils/weeklyCard'

// The Feed's "This week" card: the weekly card and the Dogleg Cup in about
// two lines, once, after the 4th round (or the last one), opening the same
// "This week" sheet as the top-bar chip. The card itself is the real one;
// the round cards are stand-ins and the services are fakes.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), getCardFlair: jest.fn(), checkProgress: jest.fn(), forgetCard: jest.fn() },
}))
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
// (counting how often a round card is built, for "leaving the Feed doesn't
// rebuild the round cards")
let mockRoundBuilds = 0
jest.mock('./RoundCard', () => {
  const { useEffect: mockUseEffect } = jest.requireActual('react')
  return function MockRoundCard({ round }) {
    mockUseEffect(() => { mockRoundBuilds += 1 }, [])
    return <article><p>{round.course_name}</p></article>
  }
})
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

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const M = MINUS
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']
const ENDS_AT = new Date(Date.now() + 3 * DAY).toISOString()

function ymd(days = 0) {
  const d = new Date(Date.now() + days * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// −2 thru 3, one more hole signs it (unless `extra` says otherwise)
function cardReply(extra = {}) {
  const marks = { tee: 'birdie', gallery: 'par', answers: 'birdie' }
  return {
    data: normalizeWeeklyCard({
      enabled: true,
      week_start: '2026-11-30',
      ends_at: ENDS_AT,
      winter: false,
      rules: { sign_needed: 4, red_at: -4, lights_out_at: -6 },
      holes: HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] })),
      thru: 3,
      to_par: -2,
      signed: false,
      last_week: null,
      season: { year: 2026, signed: 1, red: 0, lights_out: 0, tags: [] },
      hints: { follows: 6, friend_round: null, new_golfer_rounds: [] },
      ...extra,
    }),
    error: null,
  }
}

const cupRow = (rank, extra = {}) => ({ rank, user_id: `u${rank}`, username: `golfer${rank}`, best_score: 9 - rank * 0.4, rounds: 1, ...extra })
const cupReply = () => ({
  data: {
    week_start: '2026-11-30',
    ends_at: ENDS_AT,
    leaders: [cupRow(1, { username: 'mike' }), cupRow(2), cupRow(3, { user_id: 'me', is_me: true })],
    me: cupRow(3, { user_id: 'me', is_me: true }),
    field_size: 6,
    players: 3,
    last_week: null,
  },
  error: null,
})
const missing = { data: null, error: { missing: true } }

const round = (n) => ({ id: `r${n}`, user_id: 'friend', total_score: 80 + n, course_name: `Course ${n}`, played_at: '2026-11-28', profiles: { username: 'friend' } })
const page = (...numbers) => ({ data: { rounds: numbers.map(round) }, error: null })

// props: e.g. { active: false } (the app shell hiding the Feed on another page)
function renderFeed(props = {}) {
  const tree = (p) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WeeklySheetProvider>
        <Feed {...p} />
      </WeeklySheetProvider>
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ...utils, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const thisWeek = () => screen.queryByRole('region', { name: 'This week' })
const findThisWeek = () => screen.findByRole('region', { name: 'This week' })
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  resetWeeklyStores()
  mockRoundBuilds = 0
  mockAuth = { user: { id: 'me' }, profile: { id: 'me', username: 'mark' } }
  localStorage.clear()
  localStorage.setItem(cardIntroKey('me'), '1')
  roundsService.getFeedWithDiscovery.mockResolvedValue(page(1, 2, 3, 4, 5, 6))
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  statsService.getRoundStatsFields.mockResolvedValue({ data: {} })
  followService.getFollowStatuses.mockResolvedValue({})
  getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 10 })
  subscribeToFeedSettings.mockReturnValue(() => {})
  cardService.getWeeklyCard.mockResolvedValue(cardReply())
  cardService.getCardFlair.mockResolvedValue({ data: {}, error: null })
  cardService.checkProgress.mockResolvedValue(null)
  leaderboardService.getWeeklyCup.mockResolvedValue(cupReply())
  window.scrollTo = jest.fn()
})

afterEach(() => {
  jest.restoreAllMocks()
  document.body.style.overflow = ''
})

describe('where it goes', () => {
  test('after the 4th round, so the Feed starts with rounds', async () => {
    renderFeed()
    const region = await findThisWeek()
    const rounds = screen.getAllByRole('article')
    expect(rounds).toHaveLength(6)
    expect(follows(rounds[3], region)).toBe(true)
    expect(follows(region, rounds[4])).toBe(true)
  })

  test('fewer than 4 rounds: after the last one', async () => {
    roundsService.getFeedWithDiscovery.mockResolvedValue(page(1, 2))
    renderFeed()
    const region = await findThisWeek()
    const rounds = screen.getAllByRole('article')
    expect(follows(rounds[1], region)).toBe(true)
  })

  test('once, however many pages load, and it moves down to the 4th round without being rebuilt', async () => {
    getFeedSettings.mockResolvedValue({ mode: 'following', discoveryRatio: 0, feedLimit: 2 })
    roundsService.getFeedWithDiscovery
      .mockResolvedValueOnce(page(1, 2))
      .mockResolvedValueOnce(page(3, 4))
      .mockResolvedValueOnce(page(5, 6))
      .mockResolvedValue(page())
    renderFeed()
    const first = await findThisWeek()
    expect(follows(screen.getAllByRole('article')[1], first)).toBe(true)

    fireEvent.scroll(window)
    expect(await screen.findByText('Course 4')).toBeInTheDocument()
    fireEvent.scroll(window)
    expect(await screen.findByText('Course 6')).toBeInTheDocument()

    expect(screen.getAllByRole('region', { name: 'This week' })).toHaveLength(1)
    const rounds = screen.getAllByRole('article')
    expect(follows(rounds[3], thisWeek())).toBe(true)
    expect(follows(thisWeek(), rounds[4])).toBe(true)
    expect(thisWeek()).toBe(first)
    // (the Cup read once: the card was never drawn again)
    expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)
  })

  test('not in the empty Feed', async () => {
    roundsService.getFeedWithDiscovery.mockResolvedValue(page())
    renderFeed()
    expect(await screen.findByText('No rounds in your feed yet')).toBeInTheDocument()
    await flush()
    expect(thisWeek()).not.toBeInTheDocument()
  })
})

describe('what it says', () => {
  test('two lines: your card with the next step, and the Cup', async () => {
    renderFeed()
    const region = await findThisWeek()
    const open = within(region).getByRole('button', { name: /Your card/ })
    expect(open).toHaveTextContent(`⛳ Your card: ${M}2 thru 3 · 1 more signs it`)
    await waitFor(() => expect(open).toHaveTextContent("🏆 Dogleg Cup: you're 3rd · @mike leads"))
    expect(open).toHaveAttribute('aria-haspopup', 'dialog')
  })

  test("a long leader's name is cut short on its own, so \"leads\" always shows", async () => {
    const reply = cupReply()
    reply.data.leaders[0].username = 'christopherjohnson20'
    leaderboardService.getWeeklyCup.mockResolvedValue(reply)
    renderFeed()
    const region = await findThisWeek()
    const name = await within(region).findByText('@christopherjohnson20')
    // (the name is the part that gives way; "leads" is a part of its own)
    expect(name).toHaveClass('truncate')
    expect(within(region).getByText('leads')).not.toHaveClass('truncate')
    expect(within(region).getByRole('button', { name: /Your card/ })).toHaveTextContent("you're 3rd · @christopherjohnson20 leads")
  })

  test('narrower than 360px, "Your card:" moves off screen (still read out) so the next step fits', async () => {
    renderFeed()
    const region = await findThisWeek()
    expect(within(region).getByText('Your card:')).toHaveClass('max-[359px]:sr-only')
    expect(within(region).getByRole('button', { name: /Your card/ })).toHaveTextContent(`Your card: ${M}2 thru 3`)
  })

  test("a golfer who has never opened the card: what it is, and that a tap explains it; after that, the card's line", async () => {
    localStorage.removeItem(cardIntroKey('me'))
    renderFeed()
    const region = await findThisWeek()
    const open = within(region).getByRole('button', { name: /New: a weekly card/ })
    expect(open).toHaveTextContent('⛳ New: a weekly card · how it works')

    fireEvent.click(open)
    await flush()
    const dialog = screen.getByRole('dialog', { name: 'This week' })
    expect(within(dialog).getByText(/^New: a weekly card for the social side of golf/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(within(region).getByRole('button', { name: /Your card/ })).toHaveTextContent(`⛳ Your card: ${M}2 thru 3 · 1 more signs it`)
  })

  test("Monday to Wednesday after a signed week: last week's result instead, until it's dismissed", async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply({
      week_start: ymd(1),
      last_week: {
        week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
        holes: HOLE_KEYS.map((key) => ({ key, mark: 'par' })),
        news: {},
      },
    }))
    const { unmount } = renderFeed()
    const region = await findThisWeek()
    expect(within(region).getByRole('button', { name: /Last week/ })).toHaveTextContent(`🔴 Last week: ${M}4 thru 5, in the red`)
    expect(within(region).queryByText(/Your card:/)).not.toBeInTheDocument()
    unmount()

    localStorage.setItem(cardRevealKey('me'), '2026-11-23')
    renderFeed()
    expect(within(await findThisWeek()).getByRole('button', { name: /Your card/ })).toHaveTextContent(`Your card: ${M}2 thru 3`)
  })

  test("last week's line counts as the reveal shown, once: opening the sheet doesn't count it again", async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply({
      week_start: ymd(1),
      last_week: { week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red', holes: HOLE_KEYS.map((key) => ({ key, mark: 'par' })), news: {} },
    }))
    renderFeed()
    const region = await findThisWeek()
    const shown = () => trackEvent.mock.calls.filter(([name]) => name === 'card_reveal_shown')
    expect(shown()).toEqual([['card_reveal_shown', { tier: 'red' }]])

    fireEvent.click(within(region).getByRole('button', { name: /Last week/ }))
    await flush()
    expect(within(screen.getByRole('dialog', { name: 'This week' })).getByRole('region', { name: "Last week's card" })).toBeInTheDocument()
    expect(shown()).toHaveLength(1)
  })

  test('the Cup\'s own empty line when nobody has played', async () => {
    leaderboardService.getWeeklyCup.mockResolvedValue({ data: { ...cupReply().data, leaders: [], me: null, players: 0 }, error: null })
    renderFeed()
    expect(await screen.findByText(/no rounds yet this week/)).toBeInTheDocument()
  })

  test('only the Cup when the card is switched off; only the card when the Cup is missing', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: null })
    const { unmount } = renderFeed()
    const region = await findThisWeek()
    expect(await within(region).findByText(/you're 3rd/)).toBeInTheDocument()
    expect(within(region).queryByText(/Your card/)).not.toBeInTheDocument()
    unmount()

    resetWeeklyStores()
    cardService.getWeeklyCard.mockResolvedValue(cardReply())
    leaderboardService.getWeeklyCup.mockResolvedValue(missing)
    renderFeed()
    const again = await findThisWeek()
    expect(within(again).getByText(/Your card/)).toBeInTheDocument()
    await flush()
    expect(within(again).queryByText(/Dogleg Cup/)).not.toBeInTheDocument()
  })

  test('nothing at all when neither the card nor the Cup can be shown', async () => {
    cardService.getWeeklyCard.mockResolvedValue(missing)
    leaderboardService.getWeeklyCup.mockResolvedValue(missing)
    renderFeed()
    expect(await screen.findByText('Course 1')).toBeInTheDocument()
    await flush()
    expect(thisWeek()).not.toBeInTheDocument()
  })

  test('the same card style as the round cards', async () => {
    renderFeed()
    expect(await findThisWeek()).toHaveClass('bg-white', 'rounded-xl', 'shadow-sm', 'border', 'border-gray-100')
  })
})

describe('tapping it, and hiding it', () => {
  test('tapping it opens the same "This week" sheet as the top-bar chip', async () => {
    renderFeed()
    const region = await findThisWeek()
    const open = within(region).getByRole('button', { name: /Your card/ })
    fireEvent.click(open)
    const dialog = screen.getByRole('dialog', { name: 'This week' })
    expect(trackEvent).toHaveBeenCalledWith('card_sheet_open', { from: 'feed' })
    expect(within(dialog).getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
    expect(await within(dialog).findByRole('heading', { name: /This week's Dogleg Cup/ })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(open).toHaveFocus()
  })

  test('× hides it for the rest of the week, and it is back the week after', async () => {
    const { unmount } = renderFeed()
    const region = await findThisWeek()
    fireEvent.click(within(region).getByRole('button', { name: "Hide this week's card until next week" }))
    expect(thisWeek()).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('card_this_week_hide')
    // Until this card week ends
    expect(localStorage.getItem(thisWeekHiddenKey('me'))).toBe(String(new Date(ENDS_AT).getTime()))

    // Still hidden next time, with no Cup read for it
    unmount()
    const cupReads = leaderboardService.getWeeklyCup.mock.calls.length
    const { unmount: unmount2 } = renderFeed()
    expect(await screen.findByText('Course 1')).toBeInTheDocument()
    await flush()
    expect(thisWeek()).not.toBeInTheDocument()
    expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(cupReads)
    unmount2()

    // A new week
    localStorage.setItem(thisWeekHiddenKey('me'), String(Date.now() - 1000))
    renderFeed()
    expect(await findThisWeek()).toBeInTheDocument()
  })

  test('after ×, focus stays where the card was ("Hidden until next week"), not back at the top of the page', async () => {
    renderFeed()
    const region = await findThisWeek()
    const hide = within(region).getByRole('button', { name: "Hide this week's card until next week" })
    act(() => hide.focus())
    fireEvent.click(hide)
    expect(thisWeek()).not.toBeInTheDocument()
    const note = screen.getByRole('status')
    expect(note).toHaveTextContent('Hidden until next week')
    expect(note).toHaveFocus()
    // (in the list, where the card was: the next Tab goes on to round 5)
    const rounds = screen.getAllByRole('article')
    expect(follows(rounds[3], note)).toBe(true)
    expect(follows(note, rounds[4])).toBe(true)
  })

  test('this browser blocks storage: hidden with × stays hidden when the list is built again', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const { unmount } = renderFeed()
    fireEvent.click(within(await findThisWeek()).getByRole('button', { name: "Hide this week's card until next week" }))
    expect(thisWeek()).not.toBeInTheDocument()

    // (a Feed tab re-tap empties the list and builds it again)
    unmount()
    renderFeed()
    expect(await screen.findByText('Course 1')).toBeInTheDocument()
    await flush()
    expect(thisWeek()).not.toBeInTheDocument()
  })

  test('hidden for one golfer only', async () => {
    localStorage.setItem(thisWeekHiddenKey('someone-else'), String(Date.now() + DAY))
    renderFeed()
    expect(await findThisWeek()).toBeInTheDocument()
  })
})

describe('leaving the Feed with the sheet open', () => {
  test('the round cards are not built again (the sheet and "How the card works" belong to the app, not to a round)', async () => {
    const { rerenderWith } = renderFeed({ active: true })
    const region = await findThisWeek()
    const builds = mockRoundBuilds
    fireEvent.click(within(region).getByRole('button', { name: /Your card/ }))
    await flush()
    fireEvent.click(within(screen.getByRole('dialog', { name: 'This week' })).getByRole('button', { name: 'How the card works' }))
    expect(screen.getByRole('dialog', { name: 'How your weekly card works' })).toBeInTheDocument()

    // (what the app shell does when you move to another page)
    rerenderWith({ active: false })
    await flush()
    rerenderWith({ active: true })
    await flush()
    expect(mockRoundBuilds).toBe(builds)
  })
})

describe('while the Getting started checklist is showing', () => {
  const NEW = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }

  test('it waits (one card for a new golfer), with no Cup read; hiding the checklist shows it at once', async () => {
    mockAuth = NEW
    renderFeed()
    expect(await screen.findByText('Course 1')).toBeInTheDocument()
    await flush()
    expect(thisWeek()).not.toBeInTheDocument()
    expect(leaderboardService.getWeeklyCup).not.toHaveBeenCalled()

    // (what GettingStartedCard's × does: store it, then say so)
    act(() => {
      localStorage.setItem('dogleg_getting_started:me', 'dismissed')
      window.dispatchEvent(new CustomEvent(GETTING_STARTED_EVENT, { detail: { userId: 'me', state: 'dismissed' } }))
    })
    expect(await findThisWeek()).toBeInTheDocument()
    await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1))
  })

  test('once the checklist is done, it shows', async () => {
    mockAuth = NEW
    localStorage.setItem('dogleg_getting_started:me', 'done')
    renderFeed()
    expect(await findThisWeek()).toBeInTheDocument()
  })
})
