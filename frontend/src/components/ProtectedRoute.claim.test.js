import { render, screen, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import ProtectedRoute from './ProtectedRoute'
import { storePendingClaim, markPendingClaimSettled, resetPendingClaimSettled, markSignupClaimDone } from '../utils/pendingClaim'

// A new golfer who signed up to claim their round from a friend's claim
// link: the welcome screen waits while the claim is saved and Add Round is
// open, and shows on the next page they open (ProtectedRoute.js).

jest.mock('./WelcomeFlow', () => () => <p>welcome screen</p>)
jest.mock('./UsernameSetup', () => () => <p>pick a username</p>)

let mockAuth
jest.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))

const TOKEN = 'k7fx9mqa2bcd'
const ROW = '11111111-1111-4111-8111-111111111111'

let goTo
function Navigator() {
  goTo = useNavigate()
  return null
}

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Navigator />
    <Routes>
      <Route path="*" element={<ProtectedRoute><p>the app</p></ProtectedRoute>} />
    </Routes>
  </MemoryRouter>
)
const go = (path) => act(() => { goTo(path) })

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  localStorage.clear()
  sessionStorage.clear()
  resetPendingClaimSettled()
  // A brand-new account: the welcome screen is due
  mockAuth = {
    user: { id: 'u1', created_at: new Date().toISOString(), user_metadata: {} },
    profile: { id: 'u1', username: 'jake_g' },
    loading: false,
    rechecking: false,
  }
})

afterEach(() => jest.restoreAllMocks())

test('without a claim, a new golfer gets the welcome screen as before', () => {
  renderAt('/')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('on the claim page: no welcome screen', () => {
  renderAt(`/c/${TOKEN}`)
  expect(screen.getByText('the app')).toBeInTheDocument()
})

test('on Add Round opened by the claim, even after ?claim=1 is dropped; the welcome shows on the next page', () => {
  renderAt('/add?with=x&claim=1')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/add')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/my-rounds')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('"Add your recent rounds" after posting the claimed round: still no welcome screen', () => {
  renderAt('/add?with=x&claim=1')
  go('/add')
  go('/recent-rounds')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/add')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('/recent-rounds without a claim gets the welcome screen as before', () => {
  renderAt('/recent-rounds')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('plain /add (not from a claim) gets the welcome screen', () => {
  renderAt('/add')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('a claim the app shell is about to save (e.g. back from Google on "/"): no welcome screen yet', () => {
  storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike' }, Date.now() - 60 * 1000)
  renderAt('/')
  expect(screen.getByText('the app')).toBeInTheDocument()
})

test('once the shell has dealt with it, the next page shows the welcome screen', () => {
  storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike' }, Date.now() - 60 * 1000)
  renderAt('/')
  markPendingClaimSettled('u1')
  go('/stats')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('a claim in the sign-up details waits too, until it is dealt with', () => {
  mockAuth.user.user_metadata = { pending_claim: { token: TOKEN, row_id: ROW, score: 91 } }
  const { unmount } = renderAt('/')
  expect(screen.getByText('the app')).toBeInTheDocument()
  unmount()
  markSignupClaimDone('u1')
  renderAt('/')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('a username still comes first', () => {
  mockAuth.profile = { id: 'u1', username: null }
  renderAt(`/c/${TOKEN}`)
  expect(screen.getByText('pick a username')).toBeInTheDocument()
})
