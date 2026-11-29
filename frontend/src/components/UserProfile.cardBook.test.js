import { render, screen, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import UserProfile from './UserProfile'
import { cardService } from '../services/cardService'
import { MINUS } from '../utils/weeklyCard'

// The weekly card on someone else's profile (docs/weekly_card.md): the ring
// around their header avatar, "−4 last week" and the season title on one
// row under their name, and their Card Book between the header and the
// stats.
// Only positive totals, and never your-own-book extras on someone else's.

const MIKE = '22222222-2222-4222-8222-222222222222'

jest.mock('../services/supabase', () => {
  const profile = {
    id: '22222222-2222-4222-8222-222222222222', username: 'mike', full_name: 'Mike Jones',
    avatar_url: null, handicap_index: 12.4,
  }
  const from = (table) => {
    const q = {}
    ;['select', 'eq', 'or', 'not', 'in', 'order', 'range', 'limit'].forEach((name) => { q[name] = () => q })
    q.single = () => Promise.resolve(table === 'profiles' ? { data: profile, error: null } : { data: null, error: null })
    q.then = (resolve, reject) => Promise.resolve({ count: 7, data: [], error: null }).then(resolve, reject)
    return q
  }
  return { supabase: { from, rpc: jest.fn() } }
})
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getCardBook: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { getUserRounds: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowStatuses: jest.fn(), getFollowCounts: jest.fn() },
}))
jest.mock('./ProfileStatsCard', () => () => <section data-testid="profile-stats" />)
jest.mock('./FollowButton', () => () => <button type="button">Follow</button>)
// One auth object for the whole file, like the real AuthContext's stable user
jest.mock('../context/AuthContext', () => {
  const auth = { user: { id: '11111111-1111-4111-8111-111111111111' } }
  return { useAuth: () => auth }
})

const { normalizeCardBook } = jest.requireActual('../services/cardService')
const { roundsService } = jest.requireMock('../services/roundsService')
const { followService } = jest.requireMock('../services/followService')
const M = MINUS

// get_card_book for someone else: no ace_names, next_title or this_week
const theirBook = (extra = {}) => ({
  data: normalizeCardBook({
    enabled: true, is_me: false, season: 2026, signed: 4, red: 3, lights_out: 1,
    best: { to_par: -7, week_start: '2026-11-23' }, title: 'regular', past_titles: [],
    tags: [{ month: 11, tier: 'lights_out' }], full_bag: false,
    card_pr: { to_par: -7, week_start: '2026-11-23' }, aces: 1, welcomes: 2, foursomes: 0, lights_out_total: 1,
    last_week: { to_par: -7, tier: 'lights_out' },
    ...extra,
  }),
  error: null,
})

const GOLD = `Lights out on last week's Dogleg card (${M}7)`

async function renderProfile() {
  render(
    <MemoryRouter initialEntries={['/profile/mike']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/profile/:username" element={<UserProfile />} />
      </Routes>
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

const cardBookSection = () => screen.queryByRole('region', { name: /Card Book/ })
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  roundsService.getUserRounds.mockResolvedValue({ data: [], error: null })
  followService.getFollowStatuses.mockResolvedValue({})
  followService.getFollowCounts.mockResolvedValue({ followers: 3, following: 5 })
  cardService.getCardBook.mockResolvedValue(theirBook())
})

test('reads their book by id, with a gold ring, and the chip and the title under the name', async () => {
  await renderProfile()
  expect(await screen.findByRole('heading', { name: 'mike' })).toBeInTheDocument()
  expect(cardService.getCardBook).toHaveBeenCalledWith(MIKE)

  // The ring goes around the header avatar (the chip carries the same title)
  const titled = screen.getAllByTitle(GOLD)
  expect(titled).toHaveLength(2)
  expect(titled.filter((el) => within(el).queryByText('MJ'))).toHaveLength(1)
  expect(screen.getByText(`★ ${M}7 last week`)).toBeInTheDocument()
  // The chip and the title come after the full name, on their own row
  // under it, not beside the name: there (next to the Follow button) the
  // chip squeezed "mike_johnson" to "mike…" on a phone
  const chip = screen.getByText(`★ ${M}7 last week`)
  const title = screen.getByText('Regular · 2026')
  expect(follows(screen.getByText('Mike Jones'), chip)).toBe(true)
  expect(follows(chip, title)).toBe(true)
  expect(screen.getByRole('heading', { name: 'mike' })).toHaveTextContent(/^mike$/)
})

test('their Card Book sits between the header and the stats, without your-own-book extras', async () => {
  await renderProfile()
  const book = await screen.findByRole('region', { name: /Card Book/ })
  expect(follows(screen.getByRole('heading', { name: 'mike' }), book)).toBe(true)
  expect(follows(book, screen.getByTestId('profile-stats'))).toBe(true)
  expect(within(book).getByText(/4 cards signed/)).toBeInTheDocument()
  // Someone else's book: no "This week" link, no next-title progress, only
  // the hole-in-one count (never who)
  expect(within(book).queryByRole('link', { name: /This week/ })).not.toBeInTheDocument()
  expect(within(book).queryByText(/to go/)).not.toBeInTheDocument()
  expect(within(book).queryByText(/Hole-in-ones:/)).not.toBeInTheDocument()
  expect(within(book).getByText(/Hole-in-one ×1/)).toBeInTheDocument()
})

test('the card SQL not installed, or nothing earned yet: the profile exactly as before', async () => {
  cardService.getCardBook.mockResolvedValue({ data: null, error: { missing: true, code: 'PGRST202' } })
  await renderProfile()
  expect(await screen.findByRole('heading', { name: 'mike' })).toBeInTheDocument()
  expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
  expect(screen.queryByText(/last week/)).not.toBeInTheDocument()
  expect(cardBookSection()).not.toBeInTheDocument()
  expect(screen.getByTestId('profile-stats')).toBeInTheDocument()
})

test('a book with nothing in it draws nothing (never "0 cards")', async () => {
  cardService.getCardBook.mockResolvedValue(theirBook({
    signed: 0, red: 0, lights_out: 0, best: null, title: null, tags: [], card_pr: null, aces: 0,
    welcomes: 0, lights_out_total: 0, last_week: null,
  }))
  await renderProfile()
  expect(await screen.findByRole('heading', { name: 'mike' })).toBeInTheDocument()
  expect(cardBookSection()).not.toBeInTheDocument()
  expect(screen.queryByText(/0 cards/)).not.toBeInTheDocument()
  expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
})
