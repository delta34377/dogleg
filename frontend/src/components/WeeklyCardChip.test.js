import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import WeeklyCardChip from './WeeklyCardChip'
import { WeeklySheetProvider } from './WeeklySheet'
import { cardService } from '../services/cardService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { trackEvent } from '../utils/track'
import { CARD_UPDATED_EVENT, MINUS, cardIntroKey, cardRevealKey, cardSeenKey } from '../utils/weeklyCard'

// The weekly card's chip in the top bar ("⛳ −2"). The card service is a
// fake; each test hands it a card, checked by the real normalizeWeeklyCard,
// and looks at what a golfer would see and hear. The sheet it opens has its
// own tests (WeeklySheet.test.js).
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), forgetCard: jest.fn() },
}))
jest.mock('../services/leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'America/Los_Angeles',
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('./InviteButton', () => ({ label }) => <button type="button">{label}</button>)

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const M = MINUS
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']
const STROKES = { par: 0, birdie: -1, eagle: -2, ace: -2 }

// A local y-m-d `days` from today (the reveal runs on the browser's clock)
function ymd(days = 0) {
  const d = new Date(Date.now() + days * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// get_weekly_card's answer. marks: { tee: 'par', ... }
function rawCard({ marks = {}, ...extra } = {}) {
  const holes = HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] }))
  return {
    enabled: true,
    week_start: '2026-11-30',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    winter: false,
    rules: { sign_needed: 3, red_at: -4, lights_out_at: -6 },
    holes,
    thru: holes.filter((h) => h.mark).length,
    to_par: holes.reduce((sum, h) => sum + (STROKES[h.mark] || 0), 0),
    last_week: null,
    season: { year: 2026, signed: 0, red: 0, lights_out: 0, tags: [] },
    hints: { follows: 6, friend_round: null, new_golfer_rounds: [] },
    ...extra,
  }
}
const reply = (raw) => ({ data: normalizeWeeklyCard(raw), error: null })

const SIGNED = { tee: 'birdie', gallery: 'par', answers: 'birdie' }
const RED = { tee: 'birdie', gallery: 'birdie', answers: 'eagle', welcome: 'par', partners: 'par' }
const LIGHTS_OUT = { tee: 'birdie', gallery: 'birdie', answers: 'eagle', welcome: 'birdie', partners: 'birdie', friend: 'ace' }

const lastWeek = {
  week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
  holes: HOLE_KEYS.map((key) => ({ key, mark: key === 'welcome' ? null : 'par' })),
  news: { card_pr: false, new_tag: null, new_title: null },
}

function renderChip() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WeeklySheetProvider>
        <WeeklyCardChip />
      </WeeklySheetProvider>
    </MemoryRouter>
  )
}

const chip = () => screen.queryByRole('button', { name: /^Your weekly card/ })
const findChip = () => screen.findByRole('button', { name: /^Your weekly card/ })
const dot = () => screen.queryByTestId('card-chip-dot')
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  resetWeeklyStores()
  mockAuth = { user: { id: 'me' }, profile: { id: 'me', username: 'mark' } }
  localStorage.clear()
  localStorage.setItem(cardIntroKey('me'), '1')
  cardService.getWeeklyCard.mockResolvedValue(reply(rawCard()))
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: null, error: { missing: true } })
})

describe('what it shows', () => {
  test('"⛳" and the score; a new card is E, with no dot', async () => {
    renderChip()
    const button = await findChip()
    expect(button).toHaveTextContent('⛳E')
    expect(button).toHaveAccessibleName('Your weekly card: new this week, no holes yet')
    expect(dot()).not.toBeInTheDocument()
    // The session's one read, remembered for the progress toast
    expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
    expect(cardService.getWeeklyCard).toHaveBeenCalledWith({ remember: true })
  })

  test('plain while the card is not in the red', async () => {
    localStorage.setItem(cardSeenKey('me'), JSON.stringify({ week: '2026-11-30', marks: SIGNED, signed: true, tier: 'signed' }))
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: SIGNED })))
    renderChip()
    const button = await findChip()
    expect(button).toHaveTextContent(`⛳${M}2`)
    expect(button).toHaveAccessibleName('Your weekly card: 2 under par thru 3 holes, card signed')
    expect(button).toHaveClass('border-gray-200', 'text-gray-800')
    expect(button).not.toHaveClass('border-red-600')
  })

  test('red once the card is in the red (the red ring\'s colour)', async () => {
    localStorage.setItem(cardSeenKey('me'), JSON.stringify({ week: '2026-11-30', marks: RED, signed: true, tier: 'red' }))
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: RED })))
    renderChip()
    const button = await findChip()
    expect(button).toHaveTextContent(`⛳${M}4`)
    expect(button).toHaveAccessibleName('Your weekly card: 4 under par thru 5 holes, in the red')
    expect(button).toHaveClass('border-red-600', 'bg-red-50', 'text-red-700')
  })

  test('gold for Lights out (the gold ring\'s colour)', async () => {
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: LIGHTS_OUT })))
    renderChip()
    const button = await findChip()
    expect(button).toHaveTextContent(`⛳${M}8`)
    expect(button).toHaveAccessibleName(/^Your weekly card: 8 under par thru 6 holes, Lights out/)
    expect(button).toHaveClass('border-amber-400', 'bg-amber-50', 'text-amber-800')
  })

  test('a tap target at least 32px tall', async () => {
    renderChip()
    expect(await findChip()).toHaveClass('min-h-[32px]')
  })

  test('shown during Getting started too: it takes no room on the Feed', async () => {
    mockAuth = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }
    renderChip()
    expect(await findChip()).toBeInTheDocument()
  })
})

describe('when it shows nothing', () => {
  test.each([
    ['the database has no get_weekly_card', { data: null, error: { missing: true } }],
    ['the card is switched off', { data: null, error: null }],
    ['the read fails', { data: null, error: { missing: false, message: 'offline' } }],
  ])('%s', async (_, answer) => {
    cardService.getWeeklyCard.mockResolvedValue(answer)
    renderChip()
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalled())
    await flush()
    expect(chip()).not.toBeInTheDocument()
  })

  test('signed out: nothing, and nothing read', async () => {
    mockAuth = { user: null, profile: null }
    renderChip()
    await flush()
    expect(chip()).not.toBeInTheDocument()
    expect(cardService.getWeeklyCard).not.toHaveBeenCalled()
  })
})

describe('the dot', () => {
  test('a mark the sheet has not shown yet; opening the sheet clears it, for good', async () => {
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: { tee: 'par' } })))
    const { unmount } = renderChip()
    const button = await findChip()
    expect(dot()).toBeInTheDocument()
    expect(button).toHaveAccessibleName('Your weekly card: even par thru 1 hole, new')

    fireEvent.click(button)
    expect(screen.getByRole('dialog', { name: 'This week' })).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('card_sheet_open', { from: 'chip', news: true })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(dot()).not.toBeInTheDocument()
    expect(chip()).toHaveAccessibleName('Your weekly card: even par thru 1 hole')

    // Still gone after a reload
    unmount()
    renderChip()
    expect(await findChip()).toHaveAccessibleName('Your weekly card: even par thru 1 hole')
    expect(dot()).not.toBeInTheDocument()
  })

  test('back when the card gets better (a comment earned a mark)', async () => {
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: { tee: 'par' } })))
    renderChip()
    fireEvent.click(await findChip())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(dot()).not.toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, { detail: normalizeWeeklyCard(rawCard({ marks: { tee: 'par', gallery: 'par' } })) }))
    })
    expect(dot()).toBeInTheDocument()
    expect(chip()).toHaveAccessibleName('Your weekly card: even par thru 2 holes, new')
  })

  test('a card signed or a new tier is news even with the same marks', async () => {
    // Seen as an unsigned card; the database now says it's signed and in the red
    localStorage.setItem(cardSeenKey('me'), JSON.stringify({ week: '2026-11-30', marks: RED, signed: false, tier: null }))
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: RED })))
    renderChip()
    await findChip()
    expect(dot()).toBeInTheDocument()
  })

  test('a new week starts from nothing seen', async () => {
    localStorage.setItem(cardSeenKey('me'), JSON.stringify({ week: '2026-11-23', marks: { tee: 'par' }, signed: false, tier: null }))
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: { tee: 'par' } })))
    renderChip()
    await findChip()
    expect(dot()).toBeInTheDocument()
  })

  test("last week's result is waiting (the Monday reveal) until the sheet has shown it", async () => {
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ week_start: ymd(1), last_week: lastWeek })))
    renderChip()
    const button = await findChip()
    expect(dot()).toBeInTheDocument()
    expect(button).toHaveAccessibleName('Your weekly card: new this week, no holes yet, new')

    fireEvent.click(button)
    // (the sheet shows the reveal)
    expect(screen.getByRole('region', { name: "Last week's card" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(dot()).not.toBeInTheDocument()
  })

  test('a reveal already dismissed, or past Wednesday, is not news', async () => {
    localStorage.setItem(cardRevealKey('me'), '2026-11-23')
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ week_start: ymd(1), last_week: lastWeek })))
    const { unmount } = renderChip()
    await findChip()
    expect(dot()).not.toBeInTheDocument()
    unmount()

    localStorage.clear()
    resetWeeklyStores()
    cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ week_start: ymd(-14), last_week: lastWeek })))
    renderChip()
    await findChip()
    expect(dot()).not.toBeInTheDocument()
  })

  test('opening the sheet clears it even when this browser blocks storage', async () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      cardService.getWeeklyCard.mockResolvedValue(reply(rawCard({ marks: { tee: 'par' } })))
      renderChip()
      fireEvent.click(await findChip())
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(dot()).not.toBeInTheDocument()
    } finally {
      setItem.mockRestore()
    }
  })
})
