import { render, screen, within, act, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Profile from './Profile'
import { cardService } from '../services/cardService'
import { MINUS } from '../utils/weeklyCard'
import { trackEvent } from '../utils/track'

// The weekly card on your own profile (docs/weekly_card.md): the ring around
// your avatar, "−4 last week" and the season title under @username, and the
// Card Book inside the header, right after the year-in-review link. The
// card service is a fake; the book itself is tested in CardBook.test.js.

jest.mock('../services/supabase', () => {
  const query = {}
  ;['select', 'eq', 'or', 'not', 'in'].forEach((name) => { query[name] = () => query })
  query.then = (resolve, reject) => Promise.resolve({ count: 12, data: [], error: null }).then(resolve, reject)
  return { supabase: { from: () => query, rpc: jest.fn() } }
})
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getCardBook: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowCounts: jest.fn() },
}))
jest.mock('./AvatarUpload', () => () => <div data-testid="avatar">avatar</div>)
// (a tap on the stand-in reports the link as copied)
jest.mock('./InviteButton', () => ({ channel, onShared }) => (
  <button type="button" data-channel={channel} onClick={() => onShared?.('copy')}>Invite friends</button>
))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('./NewsletterToggle', () => () => null)
jest.mock('./ReferralBadge', () => () => null)

// One auth object for the whole file: the page reads its counts again
// whenever `user` changes, like the real AuthContext's stable user
jest.mock('../context/AuthContext', () => {
  const ME = '11111111-1111-4111-8111-111111111111'
  const auth = {
    user: { id: ME, email: 'mark@example.com' },
    profile: { id: ME, username: 'mark', full_name: 'Mark Lee', created_at: '2025-03-01T00:00:00Z' },
    profileLoading: false,
    loadProfile: () => {},
    updateProfile: () => Promise.resolve({ error: null }),
    signOut: () => Promise.resolve({ error: null }),
  }
  return { useAuth: () => auth }
})

const { normalizeCardBook } = jest.requireActual('../services/cardService')
const { followService } = jest.requireMock('../services/followService')
const M = MINUS

const ownBook = (extra = {}) => ({
  data: normalizeCardBook({
    enabled: true, is_me: true, season: 2026, signed: 9, red: 5, lights_out: 1,
    best: { to_par: -7, week_start: '2026-12-07' }, title: 'regular', past_titles: [],
    tags: [{ month: 11, tier: 'signed' }, { month: 12, tier: 'red' }], full_bag: false,
    card_pr: { to_par: -7, week_start: '2026-12-07' }, aces: 2, welcomes: 3, foursomes: 0, lights_out_total: 1,
    last_week: { to_par: -4, tier: 'red' },
    ace_names: ['jake', 'sam'], next_title: { key: 'club_captain', at: 10, to_go: 5 },
    this_week: { thru: 3, to_par: -2, tier: 'signed' },
    ...extra,
  }),
  error: null,
})

const RED = `Under par on last week's Dogleg card (${M}4)`

async function renderProfile() {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Profile />
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}

const cardBookSection = () => screen.queryByRole('region', { name: /Card Book/ })
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  followService.getFollowCounts.mockResolvedValue({ followers: 4, following: 6 })
  cardService.getCardBook.mockResolvedValue(ownBook())
})

test("your profile's invite button sends invite_share (from 'profile', and how it went out)", async () => {
  await renderProfile()
  expect(trackEvent).not.toHaveBeenCalledWith('invite_share', expect.anything())
  fireEvent.click(screen.getByRole('button', { name: 'Invite friends' }))
  expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'profile', method: 'copy' })
})

test('reads your own book (no id), and shows the ring, the chip, the title and the book', async () => {
  await renderProfile()
  expect(cardService.getCardBook).toHaveBeenCalledTimes(1)
  expect(cardService.getCardBook).toHaveBeenCalledWith()
  // Your own profile's invite link says it came from there: ?ch=profile
  expect(screen.getByRole('button', { name: 'Invite friends' })).toHaveAttribute('data-channel', 'profile')

  // The ring goes around the avatar, named for screen readers. It has no
  // hover tooltip here (the "change photo" pop-up renders inside it), so
  // only the chip carries the title.
  const ring = '.ring-red-600:not([title])'
  expect(screen.getByText('avatar', { selector: `${ring} > [data-testid="avatar"]` })).toBeInTheDocument()
  expect(screen.getByText(RED, { selector: `${ring} > .sr-only` })).toBeInTheDocument()
  expect(screen.getAllByTitle(RED)).toHaveLength(1)
  // Under @username: "−4 last week" and "Regular · 2026"
  const username = screen.getAllByText('@mark')[0]
  const chip = screen.getByText(`${M}4 last week`)
  expect(follows(username, chip)).toBe(true)
  expect(screen.getByText('Regular · 2026')).toBeInTheDocument()

  // The book, right after the year-in-review link, with your own extras
  const book = cardBookSection()
  expect(book).toBeInTheDocument()
  expect(follows(screen.getByRole('link', { name: /on Dogleg/ }), book)).toBe(true)
  expect(book).toHaveAttribute('id', 'card-book')
  expect(within(book).getByRole('link', { name: `This week: ${M}2 thru 3` })).toHaveAttribute('href', '/')
  expect(within(book).getByText('Club Captain at 10 in the red: 5 to go')).toBeInTheDocument()
  expect(within(book).getByText('Hole-in-ones: @jake, @sam')).toBeInTheDocument()
})

test('no red or gold week and no title: no ring and no chips, the book still shows', async () => {
  cardService.getCardBook.mockResolvedValue(ownBook({ last_week: null, title: null, red: 1 }))
  await renderProfile()
  expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
  expect(screen.queryByText(/last week/)).not.toBeInTheDocument()
  expect(screen.queryByText('Regular · 2026')).not.toBeInTheDocument()
  expect(cardBookSection()).toBeInTheDocument()
})

test('the card SQL not installed, switched off or a failed read: the profile exactly as before', async () => {
  for (const reply of [
    { data: null, error: { missing: true, code: 'PGRST202' } },
    { data: null, error: null },
    { data: null, error: { message: 'offline' } },
  ]) {
    cardService.getCardBook.mockResolvedValue(reply)
    const { unmount } = render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Profile />
      </MemoryRouter>
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(screen.getByTestId('avatar')).toBeInTheDocument()
    expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
    expect(cardBookSection()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Profile' })).toBeInTheDocument()
    unmount()
  }
})

test('an empty book (no signed cards, titles or PR) draws nothing at all', async () => {
  cardService.getCardBook.mockResolvedValue(ownBook({
    signed: 0, red: 0, lights_out: 0, best: null, title: null, tags: [], card_pr: null, aces: 0,
    welcomes: 0, lights_out_total: 0, last_week: null, ace_names: [],
  }))
  await renderProfile()
  expect(cardBookSection()).not.toBeInTheDocument()
  expect(screen.queryByText(/0 cards/)).not.toBeInTheDocument()
})
