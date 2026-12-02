import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import AppShell from './AppShell'
import { supabase } from '../services/supabase'
import { resetCardService } from '../services/cardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { CARD_PROGRESS_EVENT } from '../utils/weeklyCard'

// The app shell and "Claim your round" (AppShell.js, usePendingClaim.js):
// the claim hook runs before the invite hook, gets the sign-up details and
// the account's age, shows its note with the shell's toast (after a saved
// tap's, before the invite's, above the weekly card's), and the claim page
// gets a back arrow.

let mockUser
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, profile: { id: mockUser.id, username: mockUser.username }, signOut: jest.fn() }),
}))
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('./Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() {
    return <p>The Feed</p>
  })
})
jest.mock('./NotificationDropdown', () => () => null)
jest.mock('./IOSInstallPrompt', () => () => null)
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

// The order the hooks are called in, and what they are given
let mockCalls
let mockShowInvite
let mockShowClaim
jest.mock('./usePendingClaim', () => {
  const { useState } = jest.requireActual('react')
  return {
    usePendingClaim: (...args) => {
      mockCalls.push(['claim', ...args])
      const [notice, setNotice] = useState(null)
      mockShowClaim = setNotice
      return [notice, () => setNotice(null)]
    },
  }
})
jest.mock('./InvitePage', () => {
  const { useState } = jest.requireActual('react')
  return {
    usePendingInviteFollow: (...args) => {
      mockCalls.push(['invite', ...args])
      const [name, setName] = useState(null)
      mockShowInvite = setName
      return [name, () => setName(null)]
    },
  }
})
jest.mock('./SingleRound', () => ({
  usePendingRoundAction: (...args) => {
    mockCalls.push(['roundAction', ...args])
    return [null, () => {}, { send: () => {}, discard: () => {} }]
  },
}))

const META = { pending_claim: { token: 'k7fx9mqa2bcd', row_id: '11111111-1111-4111-8111-111111111111', score: 91 } }

beforeEach(() => {
  window.scrollTo = jest.fn()
  mockCalls = []
  mockUser = { id: 'me', username: 'jake_g', user_metadata: META, created_at: '2026-12-06T10:00:00Z' }
  resetCardService()
  resetWeeklyStores()
  supabase.rpc.mockImplementation(() => new Promise(() => {}))
})

const renderShell = (path = '/stats') => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route element={<AppShell />}>
        <Route path="*" element={<p>A page</p>} />
      </Route>
    </Routes>
  </MemoryRouter>
)

test('the claim hook runs first, with the sign-up details and the account age; the saved-tap hook gets the details too', () => {
  renderShell()
  const names = mockCalls.map(([name]) => name)
  expect(names.indexOf('claim')).toBeLessThan(names.indexOf('invite'))
  expect(mockCalls.find(([name]) => name === 'claim')).toEqual(['claim', 'me', 'jake_g', META, '2026-12-06T10:00:00Z'])
  expect(mockCalls.find(([name]) => name === 'roundAction')).toEqual(['roundAction', 'me', 'jake_g', META])
})

test("a claim that couldn't be made shows its note, which can be dismissed", () => {
  renderShell()
  act(() => mockShowClaim('That round has already been claimed.'))
  expect(screen.getByRole('status')).toHaveTextContent('That round has already been claimed.')
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('one note at a time: the claim note before the invite note', () => {
  renderShell()
  act(() => {
    mockShowInvite('mike')
    mockShowClaim("You're already on this round.")
  })
  expect(screen.getByRole('status')).toHaveTextContent("You're already on this round.")
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.getByRole('status')).toHaveTextContent("You're now following @mike")
})

test("the weekly card's note never covers the claim note", () => {
  renderShell()
  act(() => mockShowClaim("You've claimed 5 rounds today. Try again tomorrow."))
  act(() => {
    window.dispatchEvent(new CustomEvent(CARD_PROGRESS_EVENT, {
      detail: { hole: 'gallery', name: 'Gallery', mark: 'birdie', from: 'par', tierChange: null, to_par: -2, thru: 3, tier: 'signed', week_start: '2026-11-30' },
    }))
  })
  expect(screen.getByRole('status')).toHaveTextContent("You've claimed 5 rounds today.")
  expect(screen.getAllByRole('status')).toHaveLength(1)
})

test('the claim page gets a back arrow (it belongs to no tab)', () => {
  renderShell('/c/k7fx9mqa2bcd')
  expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument()
})
