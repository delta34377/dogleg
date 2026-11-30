import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import AppShell from './AppShell'
import { cardService } from '../services/cardService'
import { leaderboardService } from '../services/leaderboardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { MINUS, cardIntroKey } from '../utils/weeklyCard'

// The weekly card's chip in the app shell's top bar (docs/weekly_card.md):
// on every page, right side, before search; it opens the "This week" sheet,
// which closes when the page changes. The chip and the sheet are the real
// ones; the card service is a fake.
let mockUser
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, profile: mockUser.profile, signOut: jest.fn() }),
}))
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), forgetCard: jest.fn() },
}))
jest.mock('../services/leaderboardService', () => ({
  leaderboardService: { getWeeklyCup: jest.fn() },
  browserTimeZone: () => 'America/Los_Angeles',
}))
jest.mock('./Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() {
    return <p>The Feed</p>
  })
})
jest.mock('./NotificationDropdown', () => () => <button type="button">Notifications</button>)
jest.mock('./IOSInstallPrompt', () => () => null)
jest.mock('./InviteButton', () => ({ label }) => <button type="button">{label}</button>)
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('./InvitePage', () => ({ usePendingInviteFollow: () => [null, () => {}] }))
jest.mock('./SingleRound', () => ({
  usePendingRoundAction: () => [null, () => {}, { send: () => {}, discard: () => {} }],
}))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const DAY = 24 * 60 * 60 * 1000
const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']
const RED = { tee: 'birdie', gallery: 'birdie', answers: 'eagle', welcome: 'par', partners: 'par' }

const cardReply = (marks = RED) => ({
  data: normalizeWeeklyCard({
    enabled: true,
    week_start: '2026-11-30',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    rules: { sign_needed: 3, red_at: -4, lights_out_at: -6 },
    holes: HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: marks[key] ? 1 : 0, who: [] })),
    thru: Object.keys(marks).length,
    to_par: -4,
    season: { year: 2026, signed: 1, red: 0, lights_out: 0, tags: [] },
    hints: { follows: 6, friend_round: null, new_golfer_rounds: [] },
  }),
  error: null,
})

function renderShell(path = '/stats') {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={<p>A page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

const chip = () => screen.findByRole('button', { name: /^Your weekly card/ })
const header = () => screen.getByRole('banner')

beforeEach(() => {
  resetWeeklyStores()
  window.scrollTo = jest.fn()
  mockUser = { id: 'me', profile: { id: 'me', username: 'mark', is_admin: true } }
  localStorage.clear()
  localStorage.setItem(cardIntroKey('me'), '1')
  cardService.getWeeklyCard.mockResolvedValue(cardReply())
  leaderboardService.getWeeklyCup.mockResolvedValue({ data: null, error: { missing: true } })
})

test('in the top bar on any page, first on the right, before search', async () => {
  renderShell('/stats')
  const button = await chip()
  expect(within(header()).getByRole('button', { name: /^Your weekly card/ })).toBe(button)
  expect(button).toHaveTextContent(`⛳${MINUS}4`)
  const search = within(header()).getByRole('link', { name: 'Search users' })
  expect(button.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('read once for the whole app: moving between pages reads nothing more', async () => {
  renderShell('/')
  await chip()
  fireEvent.click(screen.getAllByRole('link', { name: /Stats/ })[0])
  fireEvent.click(screen.getAllByRole('link', { name: /My Rounds|Rounds/ })[0])
  expect(await chip()).toBeInTheDocument()
  expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
})

test('it opens the "This week" sheet, and a tab tap (a new page) closes it', async () => {
  renderShell('/stats')
  fireEvent.click(await chip())
  expect(screen.getByRole('dialog', { name: 'This week' })).toBeInTheDocument()

  fireEvent.click(screen.getAllByRole('link', { name: /Feed/, hidden: true })[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(document.body.style.overflow).toBe('')
})

test('shown during Getting started too (it takes no room on the Feed)', async () => {
  mockUser = { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString(), profile: { id: 'me', username: 'mark' } }
  renderShell('/')
  expect(await chip()).toBeInTheDocument()
})

// (jsdom has no layout: these classes are what make the top bar fit a phone;
// the screenshots in the visual check measure it at 320, 360 and 390px)
test('a phone-width top bar: the logo without the wordmark, everything still there', async () => {
  renderShell('/stats')
  await chip()
  expect(within(header()).getByText('Dogleg.io')).toHaveClass('hidden', 'sm:inline')
  expect(within(header()).getByRole('img', { name: 'Dogleg' })).toHaveClass('w-10', 'h-10', 'sm:w-12')
  expect(within(header()).getByRole('link', { name: 'Admin Panel' })).toHaveClass('p-1.5', 'sm:p-2')
  expect(within(header()).getByRole('link', { name: 'Search users' })).toHaveClass('p-1.5', 'sm:p-2')
  // Sign-out is a 32px tap target, its padding spilling into the page margin
  expect(within(header()).getByRole('button', { name: 'Sign out' })).toHaveClass('p-1.5', '-mr-1.5')
})

test('a detail page on a phone: a smaller logo beside the back arrow, and under 350px the arrow stands in for it', async () => {
  renderShell('/rounds/abc')
  await chip()
  expect(within(header()).getByRole('button', { name: 'Go back' })).toBeInTheDocument()
  const logo = within(header()).getByRole('img', { name: 'Dogleg' })
  expect(logo).toHaveClass('w-8', 'h-8', 'sm:w-12')
  expect(within(header()).getByRole('link', { name: /^Dogleg/ })).toHaveClass('max-[349px]:hidden')

  // (not on the tab pages, where there's no back arrow)
  fireEvent.click(screen.getAllByRole('link', { name: /Stats/ })[0])
  expect(within(header()).getByRole('link', { name: /^Dogleg/ })).not.toHaveClass('max-[349px]:hidden')
})
