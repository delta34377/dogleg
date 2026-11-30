import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import WeeklyCupCard, {
  cupEndsLabel, ordinal, cupBoard, lastWeekLine, standingLine, collapsedSummary, cupCollapsedKey, cupFeedLine, cupFeedParts,
} from './WeeklyCupCard'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { trackEvent } from '../utils/track'

// The Feed's weekly Dogleg Cup card. The service is a fake (its own tests
// are in services/leaderboardService.test.js); each test hands the card a
// board and checks what a golfer would see.
jest.mock('../services/leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'America/Los_Angeles',
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

let mockUser = { id: 'me' }
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}))

const row = (rank, extra = {}) => ({
  rank,
  user_id: `u${rank}`,
  username: `golfer${rank}`,
  full_name: `Golfer ${rank}`,
  avatar_url: null,
  best_score: Math.round((9.5 - rank * 0.4) * 10) / 10,
  rounds: 1,
  round_id: `round-${rank}`,
  short_code: `C${rank}`,
  course_name: 'Torrey Pines South',
  club_name: 'Torrey Pines',
  total_score: 80 + rank,
  holes_played: 18,
  is_me: false,
  ...extra,
})

// A board of `players` golfers, with "me" at myRank (or not on it)
function cup({ players = 7, myRank = 2, fieldSize = 9, lastWeek = null } = {}) {
  const all = Array.from({ length: players }, (_, i) => row(i + 1, i + 1 === myRank ? { is_me: true, user_id: 'me', username: 'me_golf' } : {}))
  const leaders = all.filter((r) => r.rank <= 10 || r.is_me)
  return {
    week_start: '2026-11-23',
    week_end: '2026-11-29',
    ends_at: '2026-11-30T08:00:00.000Z',
    tz: 'America/Los_Angeles',
    leaders,
    me: all.find((r) => r.is_me) || null,
    field_size: fieldSize,
    players,
    last_week: lastWeek,
  }
}

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

function renderCard(props = {}) {
  const tree = (p) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="*" element={<><WeeklyCupCard {...p} /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ...utils, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const board = () => screen.getByRole('list', { name: "This week's leaders" })
const cupHeading = () => screen.queryByRole('heading', { name: /Dogleg Cup/ })
// Let a pending reply land
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const boardRows = () => within(board()).getAllByRole('link')

beforeEach(() => {
  // (the shared copy of the board lives for the whole page: start each test afresh)
  resetWeeklyStores()
  mockUser = { id: 'me' }
  localStorage.clear()
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: cup(), error: null })
})

test('shows the top 5 with rank, name, best score and rounds, and highlights you', async () => {
  renderCard()

  expect(await screen.findByRole('heading', { name: /This week's Dogleg Cup/ })).toBeInTheDocument()
  expect(screen.getByText('Best Dogleg Score wins, so every handicap has a shot.')).toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledWith({ timeZone: 'America/Los_Angeles' })

  const rows = boardRows()
  expect(rows).toHaveLength(5)
  expect(rows[0]).toHaveTextContent('1')
  expect(rows[0]).toHaveTextContent('Golfer 1')
  expect(rows[0]).toHaveTextContent('9.1/10')
  expect(rows[0]).toHaveTextContent('1 round · Torrey Pines South')
  // 6th and 7th aren't shown
  expect(screen.queryByText('Golfer 6')).not.toBeInTheDocument()

  // You: second, shown as "You" and highlighted
  expect(rows[1]).toHaveTextContent('You')
  expect(rows[1]).toHaveAccessibleName(/^2nd: you, best 8\.7\/10, 1 round/)
  expect(rows[1].className).toContain('bg-green-50')
  expect(rows[0].className).not.toContain('bg-green-50')

  expect(screen.getByText("You're 2nd, 0.4 off the lead. One good round could do it.")).toBeInTheDocument()
})

test('each row opens that round', async () => {
  renderCard()

  const rows = await screen.findAllByRole('link', { name: /Open the round/ })
  expect(rows[2]).toHaveAttribute('href', '/rounds/C3')
  fireEvent.click(rows[2])

  expect(screen.getByTestId('location')).toHaveTextContent('/rounds/C3')
  expect(trackEvent).toHaveBeenCalledWith('weekly_cup_open_round', { rank: 3, is_me: false })
})

test("your own row is added at the bottom when you're outside the top 5", async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: cup({ players: 14, myRank: 12 }), error: null })
  renderCard()

  await screen.findByRole('list', { name: "This week's leaders" })
  const rows = boardRows()
  expect(rows).toHaveLength(6)
  expect(rows.slice(0, 5).map((r) => r.textContent.trim()[0])).toEqual(['1', '2', '3', '4', '5'])
  expect(rows[5]).toHaveTextContent('12')
  expect(rows[5]).toHaveTextContent('You')
  expect(rows[5]).toHaveAccessibleName(/^12th: you,/)
  expect(rows[5].className).toContain('bg-green-50')
  expect(screen.queryByText('Golfer 6')).not.toBeInTheDocument()
  expect(screen.getByText(/You're 12th, 4\.4 off the lead/)).toBeInTheDocument()
})

test("not on the board yet: everyone else's top 5 and a nudge to post", async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: cup({ players: 3, myRank: null }), error: null })
  renderCard()

  await screen.findByRole('list', { name: "This week's leaders" })
  expect(boardRows()).toHaveLength(3)
  expect(screen.queryByText('You')).not.toBeInTheDocument()
  expect(screen.getByText('Post a round this week to get on the board.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Add Round' })).toHaveAttribute('href', '/add')
})

test("last week's winner", async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({
    data: cup({ lastWeek: row(1, { username: 'sam', best_score: 8.4, short_code: 'LW1' }) }),
    error: null,
  })
  renderCard()

  const line = await screen.findByRole('link', { name: 'Last week: @sam won with 8.4 🏆' })
  expect(line).toHaveAttribute('href', '/rounds/LW1')
})

test('an empty week: post one and take the lead', async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: cup({ players: 0 }), error: null })
  renderCard()

  expect(await screen.findByText('No rounds yet this week. Post one and take the lead.')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: "This week's leaders" })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('link', { name: 'Add Round' }))
  expect(screen.getByTestId('location')).toHaveTextContent('/add')
  expect(trackEvent).toHaveBeenCalledWith('weekly_cup_cta', { action: 'add_round', from: 'empty' })
})

test('following nobody: a line to find golfers instead of a board', async () => {
  // (they posted a round, but a Cup of one isn't a contest)
  leaderboardService.getWeeklyCup.mockResolvedValue({
    data: cup({ players: 1, myRank: 1, fieldSize: 0, lastWeek: row(1, { is_me: true }) }),
    error: null,
  })
  renderCard()

  expect(await screen.findByText(/Follow a few to get a game going/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Find golfers' })).toHaveAttribute('href', '/search-users')
  expect(screen.queryByRole('list', { name: "This week's leaders" })).not.toBeInTheDocument()
  expect(screen.queryByText(/Last week/)).not.toBeInTheDocument()
})

test('renders nothing while the database has no get_weekly_cup, and stops asking', async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: null, error: { missing: true, message: 'missing' } })
  const { rerenderWith } = renderCard({ refreshKey: 0 })

  await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1))
  await flush()
  expect(cupHeading()).not.toBeInTheDocument()

  rerenderWith({ refreshKey: 1 })
  await flush()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)
  expect(cupHeading()).not.toBeInTheDocument()
})

test('renders nothing when the first read fails', async () => {
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
  renderCard()

  await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalled())
  await flush()
  expect(cupHeading()).not.toBeInTheDocument()
})

test('a Feed refresh re-reads the board; a failed refresh keeps the one on screen', async () => {
  const { rerenderWith } = renderCard({ refreshKey: 0 })
  expect(await screen.findByText('Golfer 1')).toBeInTheDocument()

  // Golfer 1 is overtaken
  leaderboardService.getWeeklyCup.mockResolvedValueOnce({
    data: cup({ players: 7, myRank: 1 }),
    error: null,
  })
  rerenderWith({ refreshKey: 1 })
  expect(await screen.findByText("You're leading the Cup. Hold on to it.")).toBeInTheDocument()
  expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2)

  leaderboardService.getWeeklyCup.mockResolvedValueOnce({ data: null, error: { missing: false, message: 'offline' } })
  rerenderWith({ refreshKey: 2 })
  await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(3))
  await flush()
  expect(screen.getByText("You're leading the Cup. Hold on to it.")).toBeInTheDocument()
})

test('collapses, and remembers that for this golfer', async () => {
  const { unmount } = renderCard()
  await screen.findByRole('list', { name: "This week's leaders" })

  fireEvent.click(screen.getByRole('button', { name: "Hide this week's Dogleg Cup" }))
  expect(screen.queryByRole('list', { name: "This week's leaders" })).not.toBeInTheDocument()
  expect(screen.getByText("You're 2nd of 7")).toBeInTheDocument()
  expect(localStorage.getItem(cupCollapsedKey('me'))).toBe('1')
  expect(trackEvent).toHaveBeenCalledWith('weekly_cup_toggle', { collapsed: true })
  unmount()

  // Next visit: still collapsed
  renderCard()
  const toggle = await screen.findByRole('button', { name: "Show this week's Dogleg Cup" })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('list', { name: "This week's leaders" })).not.toBeInTheDocument()

  fireEvent.click(toggle)
  expect(screen.getByRole('list', { name: "This week's leaders" })).toBeInTheDocument()
  expect(localStorage.getItem(cupCollapsedKey('me'))).toBeNull()
})

test('another golfer on the same browser starts with their own card', async () => {
  localStorage.setItem(cupCollapsedKey('me'), '1')
  mockUser = { id: 'someone-else' }
  renderCard()

  expect(await screen.findByRole('list', { name: "This week's leaders" })).toBeInTheDocument()
})

test('still works when localStorage is blocked', async () => {
  const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  try {
    renderCard()
    fireEvent.click(await screen.findByRole('button', { name: "Hide this week's Dogleg Cup" }))
    expect(screen.queryByRole('list', { name: "This week's leaders" })).not.toBeInTheDocument()
  } finally {
    getItem.mockRestore()
    setItem.mockRestore()
  }
})

describe('in the "This week" sheet (mode="sheet")', () => {
  test('always open, with no collapse button, even when the feed card was left collapsed', async () => {
    localStorage.setItem(cupCollapsedKey('me'), '1')
    renderCard({ mode: 'sheet' })
    expect(await screen.findByRole('list', { name: "This week's leaders" })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /This week's Dogleg Cup/, level: 3 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /this week's Dogleg Cup/ })).not.toBeInTheDocument()
    expect(screen.getByText('Best Dogleg Score wins, so every handicap has a shot.')).toBeInTheDocument()
    expect(screen.getByText("You're 2nd, 0.4 off the lead. One good round could do it.")).toBeInTheDocument()
  })

  test('reads a fresh board each time it opens, showing the one already there meanwhile', async () => {
    const { unmount } = renderCard({ mode: 'sheet' })
    expect(await screen.findByText('Golfer 1')).toBeInTheDocument()
    unmount()

    let finish
    leaderboardService.getWeeklyCup.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    renderCard({ mode: 'sheet' })
    // (the board from the last opening while the new one is on its way)
    expect(screen.getByText('Golfer 1')).toBeInTheDocument()
    await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2))
    await act(async () => finish({ data: cup({ players: 7, myRank: 1 }), error: null }))
    expect(screen.getByText("You're leading the Cup. Hold on to it.")).toBeInTheDocument()
  })

  test('its rows still open the round, and are counted', async () => {
    renderCard({ mode: 'sheet' })
    const rows = await screen.findAllByRole('link', { name: /Open the round/ })
    fireEvent.click(rows[0])
    expect(screen.getByTestId('location')).toHaveTextContent('/rounds/C1')
    expect(trackEvent).toHaveBeenCalledWith('weekly_cup_open_round', { rank: 1, is_me: false })
  })
})

describe('the small helpers', () => {
  test('cupFeedLine: the Cup in one line for the Feed\'s "This week" card', () => {
    expect(cupFeedLine(cup({ players: 7, myRank: 3 }))).toBe("you're 3rd · @golfer1 leads")
    expect(cupFeedLine(cup({ players: 7, myRank: 1 }))).toBe("you're leading · 7 playing")
    expect(cupFeedLine(cup({ players: 1, myRank: 1 }))).toBe("you're the only one on the board")
    expect(cupFeedLine(cup({ players: 3, myRank: null }))).toBe('@golfer1 leads with 9.1/10')
    // The Cup's own empty-state lines
    expect(cupFeedLine(cup({ players: 0 }))).toBe('no rounds yet this week')
    expect(cupFeedLine(cup({ fieldSize: 0 }))).toBe('follow a few golfers to play')
    // A leader with no username goes by their name
    const noName = cup({ players: 4, myRank: 2 })
    noName.leaders[0] = { ...noName.leaders[0], username: null }
    expect(cupFeedLine(noName)).toBe("you're 2nd · Golfer 1 leads")
    expect(cupFeedLine(null)).toBe('')
  })

  test("cupFeedParts: the leader's name on its own, so it can be cut short while \"leads\" stays", () => {
    expect(cupFeedParts(cup({ players: 7, myRank: 3 }))).toEqual({ before: "you're 3rd · ", name: '@golfer1', after: ' leads' })
    expect(cupFeedParts(cup({ players: 3, myRank: null }))).toEqual({ before: '', name: '@golfer1', after: ' leads with 9.1/10' })
    // No name in the line: all of it is one part
    expect(cupFeedParts(cup({ players: 0 }))).toEqual({ before: 'no rounds yet this week', name: null, after: '' })
    expect(cupFeedParts(cup({ players: 7, myRank: 1 }))).toEqual({ before: "you're leading · 7 playing", name: null, after: '' })
    expect(cupFeedParts(null)).toEqual({ before: '', name: null, after: '' })
  })

  // Next Monday 00:00 local time: the week ends late on Sunday Dec 6, 2026
  const endsAt = new Date(2026, 11, 7, 0, 0, 0).toISOString()

  test('cupEndsLabel counts down to Sunday night in local time', () => {
    expect(cupEndsLabel(endsAt, new Date(2026, 11, 2, 9))).toBe('ends Sunday')      // Wednesday
    expect(cupEndsLabel(endsAt, new Date(2026, 11, 5, 22))).toBe('ends tomorrow')   // Saturday night
    expect(cupEndsLabel(endsAt, new Date(2026, 11, 6, 7))).toBe('ends tonight')     // Sunday morning
    expect(cupEndsLabel(endsAt, new Date(2026, 11, 7, 1))).toBe('final results')    // Monday: refresh pending
    expect(cupEndsLabel(null)).toBe('ends Sunday')
  })

  test('ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']
    )
  })

  test('cupBoard: top 5, then you if further down', () => {
    expect(cupBoard(cup({ players: 4, myRank: 3 })).mine).toBeNull()
    const { rows, mine } = cupBoard(cup({ players: 9, myRank: 8 }))
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5])
    expect(mine).toEqual(expect.objectContaining({ rank: 8, is_me: true }))
  })

  test('lastWeekLine', () => {
    expect(lastWeekLine(null)).toBeNull()
    expect(lastWeekLine(row(1, { username: 'x', best_score: 8.4 }))).toBe('Last week: @x won with 8.4 🏆')
    expect(lastWeekLine(row(1, { is_me: true, best_score: 7 }))).toBe('Last week: you won with 7.0 🏆')
  })

  test('a first round (no Dogleg Score yet) is explained, not "post a round"', () => {
    const notOnBoard = cup({ players: 3, myRank: null })
    expect(standingLine({ ...notOnBoard, my_unscored: 1 })).toBe('Your first round sets your baseline. Your next one counts for the Cup.')
    expect(standingLine({ ...notOnBoard, my_unscored: 0 })).toBe('Post a round this week to get on the board.')
  })

  test('standingLine and collapsedSummary', () => {
    expect(standingLine(cup({ players: 0 }))).toBeNull()
    expect(standingLine(cup({ players: 1, myRank: 1 }))).toBe("You're the only one on the board so far.")
    // Same score as the leader, behind on the tiebreak
    const tied = cup({ players: 3, myRank: 2 })
    tied.me.best_score = tied.leaders[0].best_score
    expect(standingLine(tied)).toBe("You're 2nd, level with the leader on score.")

    expect(collapsedSummary(cup({ fieldSize: 0 }))).toBe('Follow a few golfers to get a game going')
    expect(collapsedSummary(cup({ players: 0 }))).toBe('No rounds yet this week')
    expect(collapsedSummary(cup({ players: 3, myRank: null }))).toBe('Golfer 1 leads with 9.1/10')
  })
})
