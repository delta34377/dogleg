import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom'
import { WeeklySheetProvider, useWeeklySheet } from './WeeklySheet'
import WeeklyCardChip from './WeeklyCardChip'
import { cardService } from '../services/cardService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { trackEvent } from '../utils/track'
import { CARD_UPDATED_EVENT, MINUS, cardIntroKey, cardOpenKey, cardRevealKey } from '../utils/weeklyCard'

// The "This week" sheet behind the top-bar chip and the Feed's "This week"
// card: the whole weekly card (WeeklyCardStrip in its sheet mode) and the
// whole Dogleg Cup (WeeklyCupCard in its sheet mode). The strip and the
// Cup are the real ones; the services are fakes.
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
// A stand-in for the share button: tapping it "shares" the invite link
jest.mock('./InviteButton', () => ({ label, onShared }) => (
  <button type="button" onClick={() => onShared?.('copy')}>{label}</button>
))

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const M = MINUS
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']

function ymd(days = 0) {
  const d = new Date(Date.now() + days * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function rawCard({ marks = {}, ...extra } = {}) {
  const holes = HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] }))
  return {
    enabled: true,
    week_start: '2026-11-23',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    winter: false,
    rules: { sign_needed: 3, red_at: -4, lights_out_at: -6 },
    holes,
    thru: holes.filter((h) => h.mark).length,
    to_par: 0,
    last_week: null,
    friends_in_red: [],
    friends_in_red_count: 0,
    season: { year: 2026, signed: 2, red: 0, lights_out: 0, tags: [] },
    hints: { follows: 6, friend_round: null, new_golfer_rounds: [] },
    ...extra,
  }
}
const cardReply = (raw) => ({ data: normalizeWeeklyCard(raw), error: null })

const lastWeek = {
  week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
  holes: [
    { key: 'tee', mark: 'birdie' }, { key: 'gallery', mark: 'par' }, { key: 'answers', mark: 'eagle' },
    { key: 'welcome', mark: null }, { key: 'partners', mark: 'par' }, { key: 'friend', mark: 'ace' },
  ],
  news: { card_pr: true, new_tag: null, new_title: null },
}

const cupRow = (rank, extra = {}) => ({
  rank, user_id: `u${rank}`, username: `golfer${rank}`, full_name: `Golfer ${rank}`, best_score: 9 - rank * 0.4,
  rounds: 1, round_id: `round-${rank}`, short_code: `C${rank}`, is_me: false, ...extra,
})
const cupReply = () => ({
  data: {
    week_start: '2026-11-30',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    leaders: [cupRow(1), cupRow(2, { user_id: 'me', is_me: true })],
    me: cupRow(2, { user_id: 'me', is_me: true }),
    field_size: 5,
    players: 2,
    last_week: null,
  },
  error: null,
})

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}{location.hash}</p>
}

// Opens the sheet the way the Feed's "This week" card does
function OpenFromFeed() {
  const { openSheet } = useWeeklySheet()
  return <button type="button" onClick={(e) => openSheet({ from: 'feed', opener: e.currentTarget })}>Open this week</button>
}

// The phone's Back button
function BackButton() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>Back</button>
}

// entries: the pages already in this tab's history (the last one showing)
function renderSheetHost({ entries = ['/'] } = {}) {
  const tree = () => (
    <MemoryRouter initialEntries={entries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <WeeklySheetProvider>
        <WeeklyCardChip />
        <OpenFromFeed />
        <Link to="/stats">Stats</Link>
        <BackButton />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </WeeklySheetProvider>
    </MemoryRouter>
  )
  const utils = render(tree())
  return { ...utils, rerenderTree: () => utils.rerender(tree()) }
}

const chip = () => screen.findByRole('button', { name: /^Your weekly card/ })
const sheet = () => screen.queryByRole('dialog', { name: 'This week' })
const howtoDialog = () => screen.queryByRole('dialog', { name: 'How your weekly card works' })
// Let the replies on their way land (the sheet reads the Cup when it opens)
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
async function openSheet() {
  fireEvent.click(await chip())
  await flush()
  return screen.getByRole('dialog', { name: 'This week' })
}
async function openFromFeed() {
  fireEvent.click(screen.getByRole('button', { name: 'Open this week' }))
  await flush()
}

beforeEach(() => {
  resetWeeklyStores()
  mockAuth = { user: { id: 'me' }, profile: { id: 'me', username: 'mark' } }
  localStorage.clear()
  localStorage.setItem(cardIntroKey('me'), '1')
  cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ marks: { tee: 'par' } })))
  leaderboardService.getWeeklyCup.mockResolvedValue(cupReply())
})

afterEach(() => {
  delete window.navigator.share
  delete window.navigator.clipboard
  jest.restoreAllMocks()
  document.body.style.overflow = ''
})

describe('a dialog', () => {
  test('labelled by its title, focus moves into it, and the page behind does not scroll', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('heading', { name: 'This week', level: 2 })).toBeInTheDocument()
    expect(dialog).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')
  })

  test('Escape closes it, and focus goes back to the chip', async () => {
    renderSheetHost()
    await openSheet()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(sheet()).not.toBeInTheDocument()
    expect(await chip()).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })

  test('a tap outside it closes it; a tap inside does not', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('heading', { name: 'This week' }))
    expect(sheet()).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('weekly-sheet-backdrop'))
    expect(sheet()).not.toBeInTheDocument()
    expect(await chip()).toHaveFocus()
  })

  test('the × closes it, and focus goes back to what opened it', async () => {
    renderSheetHost()
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(sheet()).not.toBeInTheDocument()
    expect(await chip()).toHaveFocus()

    // Opened from the Feed's "This week" card: focus goes back there
    await screen.findByRole('button', { name: /^Your weekly card/ })
    await openFromFeed()
    expect(trackEvent).toHaveBeenCalledWith('card_sheet_open', { from: 'feed' })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('button', { name: 'Open this week' })).toHaveFocus()
  })

  test('Tab stays inside it', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    const close = within(dialog).getByRole('button', { name: 'Close' })
    const links = within(dialog).getAllByRole('link')
    const last = links[links.length - 1]
    act(() => last.focus())
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()
  })

  test('moving to another page closes it (a button inside it)', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getAllByRole('link', { name: 'Add Round' })[0])
    expect(screen.getByTestId('location')).toHaveTextContent('/add')
    expect(sheet()).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
    expect(trackEvent).toHaveBeenCalledWith('card_hole_cta', { hole: 'tee' })
  })

  test('moving to another page closes it (from anywhere: a tab, the Back button)', async () => {
    renderSheetHost()
    await openSheet()
    fireEvent.click(screen.getByRole('link', { name: 'Stats', hidden: true }))
    expect(screen.getByTestId('location')).toHaveTextContent('/stats')
    expect(sheet()).not.toBeInTheDocument()
  })

  test('a better card arriving while it is open counts as seen: no dot after closing', async () => {
    renderSheetHost()
    await openSheet()
    // (what a comment's check announces: Gallery earned while the sheet is up)
    act(() => {
      window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, {
        detail: normalizeWeeklyCard(rawCard({ marks: { tee: 'par', gallery: 'par' } })),
      }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(await chip()).toHaveAccessibleName('Your weekly card: even par thru 2 holes')
    expect(screen.queryByTestId('card-chip-dot')).not.toBeInTheDocument()
  })

  test('another golfer signing in closes it', async () => {
    const { rerenderTree } = renderSheetHost()
    await openSheet()
    mockAuth = { user: { id: 'other' }, profile: { id: 'other', username: 'other' } }
    rerenderTree()
    expect(sheet()).not.toBeInTheDocument()
    // (the new golfer's own card arrives)
    expect(await chip()).toBeInTheDocument()
  })
})

describe('the whole weekly card inside it', () => {
  test('always open: every hole with its one button, no chevron, and nothing remembered about open or closed', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    expect(within(dialog).getByRole('heading', { name: /Your weekly card · ends/, level: 3 })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /your weekly card/i })).not.toBeInTheDocument()

    const rows = within(within(dialog).getByRole('list', { name: 'Your six holes' })).getAllByRole('listitem')
    expect(rows).toHaveLength(6)
    expect(rows[0]).toHaveTextContent('1 · Tee It Up · Par')
    expect(within(rows[0]).getByRole('link', { name: 'Add Round' })).toHaveAttribute('href', '/add')
    expect(within(rows[5]).getByRole('button', { name: 'Invite' })).toBeInTheDocument()
    expect(localStorage.getItem(cardOpenKey('me'))).toBeNull()
    expect(trackEvent).not.toHaveBeenCalledWith('card_strip_toggle', expect.anything())
  })

  test('the friend hole shares your invite', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Invite' }))
    expect(localStorage.getItem('dogleg_invite_shared:me')).toBe('1')
    expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'weekly_card' })
  })

  test('"How the card works" opens on top, and Escape closes only that', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'How the card works' }))
    expect(trackEvent).toHaveBeenCalledWith('card_howto_open')
    const howto = screen.getByRole('heading', { name: 'How your weekly card works' })
    expect(howto).toBeInTheDocument()
    expect(screen.getByText('Eagles need company: only the three holes you play with someone else have them.')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('heading', { name: 'How your weekly card works' })).not.toBeInTheDocument()
    expect(sheet()).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(sheet()).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
  })

  test('"How the card works" is a named dialog: focus moves into it, Tab stays inside it, and closing it puts focus back', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    const howtoButton = within(dialog).getByRole('button', { name: 'How the card works' })
    act(() => howtoButton.focus())
    fireEvent.click(howtoButton)
    const howto = howtoDialog()
    expect(howto).toHaveAttribute('aria-modal', 'true')
    expect(howto).toHaveFocus()

    // Tab from anywhere behind it comes back into it, and stays there
    const close = within(howto).getByRole('button', { name: 'Close' })
    act(() => howtoButton.focus())
    fireEvent.keyDown(howtoButton, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(close).toHaveFocus()
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })
    expect(close).toHaveFocus()

    fireEvent.click(close)
    expect(howtoDialog()).not.toBeInTheDocument()
    expect(sheet()).toBeInTheDocument()
    expect(howtoButton).toHaveFocus()
  })

  test('leaving the page with "How the card works" open on top closes both, and the page scrolls again (a tab, the Back button)', async () => {
    renderSheetHost({ entries: ['/', '/rounds/abc'] })
    let dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'How the card works' }))
    expect(howtoDialog()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Stats', hidden: true }))
    expect(screen.getByTestId('location')).toHaveTextContent('/stats')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')

    // The Back button, the same way
    dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'How the card works' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back', hidden: true }))
    expect(screen.getByTestId('location')).toHaveTextContent('/rounds/abc')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')

    // ...and the next pop-up still locks and unlocks as it should
    await openSheet()
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(document.body.style.overflow).toBe('')
  })

  test('"Your Card Book" goes to the profile (and the sheet closes)', async () => {
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('link', { name: 'Your Card Book' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/profile#card-book')
    expect(sheet()).not.toBeInTheDocument()
  })

  test("Monday to Wednesday: last week's result above this week's card; dismissing it leaves the card", async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      week_start: ymd(1),
      last_week: lastWeek,
      friends_in_red: [{ user_id: 'u1', username: 'mike', to_par: -6, tier: 'lights_out' }],
      friends_in_red_count: 1,
    })))
    renderSheetHost()
    const dialog = await openSheet()
    const reveal = within(dialog).getByRole('region', { name: "Last week's card" })
    expect(within(reveal).getByRole('heading', { name: `🔴 Last week: ${M}4 thru 5, in the red. Your red ring is on all week.` })).toBeInTheDocument()
    expect(within(reveal).getByText('New card PR')).toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_shown', { tier: 'red' })

    fireEvent.click(within(reveal).getByRole('button', { name: "Dismiss last week's card" }))
    expect(localStorage.getItem(cardRevealKey('me'))).toBe('2026-11-23')
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_dismiss')
    expect(within(dialog).queryByRole('region', { name: "Last week's card" })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
    // Focus stays in the sheet: on this week's card, not lost to the page
    expect(within(dialog).getByRole('heading', { name: /Your weekly card/ })).toHaveFocus()
  })

  test("last week's result counts as shown once, however often the sheet opens", async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ week_start: ymd(1), last_week: lastWeek })))
    renderSheetHost()
    for (let i = 0; i < 3; i += 1) {
      const dialog = await openSheet()
      expect(within(dialog).getByRole('region', { name: "Last week's card" })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    }
    expect(trackEvent.mock.calls.filter(([name]) => name === 'card_reveal_shown')).toEqual([['card_reveal_shown', { tier: 'red' }]])
  })

  test('this browser blocks storage: a dismissed reveal stays dismissed when the sheet opens again', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ week_start: ymd(1), last_week: lastWeek })))
    renderSheetHost()
    let dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: "Dismiss last week's card" }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    dialog = await openSheet()
    expect(within(dialog).queryByRole('region', { name: "Last week's card" })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
  })

  test("the reveal's Share my link still copies the invite link alone", async () => {
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ week_start: ymd(1), last_week: lastWeek })))
    renderSheetHost()
    const dialog = await openSheet()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Share my link' }))
    expect(await within(dialog).findByRole('button', { name: 'Link copied' })).toBeInTheDocument()
    expect(writeText.mock.calls[0][0]).toBe(`${window.location.origin}/join/mark?ch=card`)
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_share', { tier: 'red' })
  })

  test('the intro line the first time ever, then never again', async () => {
    localStorage.removeItem(cardIntroKey('me'))
    renderSheetHost()
    let dialog = await openSheet()
    expect(within(dialog).getByText(/^New: a weekly card for the social side of golf/)).toBeInTheDocument()
    expect(localStorage.getItem(cardIntroKey('me'))).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    dialog = await openSheet()
    expect(within(dialog).queryByText(/^New: a weekly card/)).not.toBeInTheDocument()
  })

  test('the Getting started checklist hides nothing in here', async () => {
    mockAuth = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }
    renderSheetHost()
    const dialog = await openSheet()
    expect(within(dialog).getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
    expect(await within(dialog).findByRole('heading', { name: /This week's Dogleg Cup/ })).toBeInTheDocument()
  })

  test('the card in the sheet is the same one the chip shows, with no read of its own', async () => {
    renderSheetHost()
    await openSheet()
    expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  })
})

describe('the whole Cup inside it', () => {
  test('always open, with no collapse button, and read again each time the sheet opens', async () => {
    renderSheetHost()
    let dialog = await openSheet()
    expect(await within(dialog).findByRole('heading', { name: /This week's Dogleg Cup/, level: 3 })).toBeInTheDocument()
    expect(within(dialog).getByRole('list', { name: "This week's leaders" })).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /this week's Dogleg Cup/ })).not.toBeInTheDocument()
    expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    dialog = await openSheet()
    await waitFor(() => expect(leaderboardService.getWeeklyCup).toHaveBeenCalledTimes(2))
    expect(within(dialog).getByRole('list', { name: "This week's leaders" })).toBeInTheDocument()
  })

  test('opened from the "This week" card with only the Cup: just the Cup', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: null })
    renderSheetHost()
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalled())
    await flush()
    await openFromFeed()
    const dialog = screen.getByRole('dialog', { name: 'This week' })
    expect(await within(dialog).findByRole('heading', { name: /This week's Dogleg Cup/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('heading', { name: /Your weekly card/ })).not.toBeInTheDocument()
  })

  test('nothing to show at all: one quiet line rather than an empty sheet', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: null })
    leaderboardService.getWeeklyCup.mockResolvedValue({ data: null, error: { missing: true } })
    renderSheetHost()
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalled())
    await flush()
    await openFromFeed()
    expect(await screen.findByText('Nothing to show this week yet.')).toBeInTheDocument()
  })
})
