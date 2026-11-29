import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import App from './App'

// The year in review (/recap) through the real router and AppLayout: a
// signed-in golfer gets the story (its page code is loaded lazily), a
// signed-out visitor is sent to log in first. (YearRecap.test.js covers the
// story itself.)

const mockAuth = { current: null }

jest.mock('./services/supabase', () => {
  const query = () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      then: (resolve, reject) => Promise.resolve({ data: [], error: null }).then(resolve, reject),
    }
    return builder
  }
  return {
    supabase: {
      from: () => query(),
      rpc: (name) => Promise.resolve(name === 'get_year_recap'
        ? { data: { year: 2026, complete: true, rounds: 12, holes: 216, strokes: 1044, courses: 3 }, error: null }
        : { data: null, error: { message: 'not used in these tests' } }),
      auth: { getUser: () => Promise.resolve({ data: { user: mockAuth.current?.user || null } }) },
    },
  }
})
jest.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => mockAuth.current,
}))
jest.mock('./components/Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() { return <p>The Feed</p> })
})
jest.mock('./components/NotificationDropdown', () => () => null)
jest.mock('./components/IOSInstallPrompt', () => () => null)
// (virtual: this Jest can't resolve the package's "exports" map)
jest.mock('@vercel/analytics/react', () => ({ Analytics: () => null }), { virtual: true })

const signedOut = {
  user: null,
  profile: null,
  loading: false,
  rechecking: false,
  signUp: async () => ({ error: null }),
  signIn: async () => ({ error: null }),
  signInWithGoogle: async () => ({ error: null }),
}

// An account older than the welcome screen's window, with a username
const signedIn = {
  ...signedOut,
  user: { id: 'me', created_at: '2025-03-01T00:00:00Z', user_metadata: {} },
  profile: { id: 'me', username: 'alex_fairway', created_at: '2025-03-01T00:00:00Z' },
  signOut: async () => ({ error: null }),
}

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = jest.fn()
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  // jsdom has no canvas: the share image just isn't drawn here
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('a signed-in golfer opens the story over the app, and Close goes to the Feed', async () => {
  mockAuth.current = signedIn
  window.history.replaceState(null, '', '/recap')
  render(<App />)

  expect(await screen.findByRole('region', { name: /on Dogleg$/ })).toBeInTheDocument()
  expect(await screen.findByText('rounds posted')).toBeInTheDocument()
  expect(screen.getByText('12')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(await screen.findByText('The Feed')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/')
})

test('a signed-out visitor is sent to log in first', async () => {
  mockAuth.current = signedOut
  window.history.replaceState(null, '', '/recap')
  render(<App />)

  await waitFor(() => expect(window.location.pathname).toBe('/login'))
  expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
})
