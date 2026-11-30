import { render, screen, within } from '@testing-library/react'
import App from './App'
import { resetHandicapServiceForTests } from './services/handicapService'

// The handicap calculator (/handicap) for a signed-out visitor, through the
// real router and AppLayout: public (no login wall, no redirect to the
// landing page), inside the public frame, and the ad's address (gclid, utm
// tags) left exactly as it arrived. "Add your recent rounds" needs an
// account.

const mockRpc = jest.fn()
jest.mock('./services/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    rpc: (...args) => mockRpc(...args),
    auth: { getUser: () => Promise.resolve({ data: { user: null } }) },
  },
}))
jest.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    user: null,
    profile: null,
    loading: false,
    rechecking: false,
    signUp: async () => ({ error: null }),
    signIn: async () => ({ error: null }),
    signInWithGoogle: async () => ({ error: null }),
  }),
}))
// (virtual: this Jest can't resolve the package's "exports" map)
jest.mock('@vercel/analytics/react', () => ({ Analytics: () => null }), { virtual: true })

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = jest.fn()
  mockRpc.mockReset()
  resetHandicapServiceForTests()
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('a signed-out visitor from an ad gets the calculator in the public frame; the address is untouched', async () => {
  mockRpc.mockResolvedValue({ data: { ok: false, error: 'no_rounds' }, error: null })
  const landing = '/handicap?gclid=abc123&utm_source=google&utm_campaign=123&utm_term=handicap%20calculator'
  window.history.replaceState(null, '', landing)
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'Calculate your golf handicap' })).toBeInTheDocument()
  expect(await screen.findByRole('group', { name: /^Round 1/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sign up free' })).toBeInTheDocument() // PublicShell's header
  expect(window.location.pathname + window.location.search).toBe(landing)
  // the readiness check: an empty list, which saves nothing
  expect(mockRpc).toHaveBeenCalledWith('get_handicap_estimate', { p_rounds: [] })
})

test('before handicap_page.sql is pasted: "coming soon" instead of an error', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_handicap_estimate' } })
  window.history.replaceState(null, '', '/handicap')
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'The calculator is coming soon' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Create a free account' })).toBeInTheDocument()
})

test('the homepage footer links to the calculator, next to Terms and Privacy', async () => {
  window.history.replaceState(null, '', '/')
  render(<App />)
  const footer = await screen.findByRole('contentinfo')
  expect(within(footer).getByRole('link', { name: 'Handicap calculator' })).toHaveAttribute('href', '/handicap')
  expect(within(footer).getByRole('link', { name: 'Terms' })).toBeInTheDocument()
})

test('"Add your recent rounds" needs an account: signed out, it goes to sign-in', async () => {
  window.history.replaceState(null, '', '/recent-rounds')
  render(<App />)
  expect(await screen.findByRole('button', { name: /continue with google/i })).toBeInTheDocument()
  expect(window.location.pathname).toBe('/login')
})
