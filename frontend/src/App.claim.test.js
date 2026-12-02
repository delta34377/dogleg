import { render, screen } from '@testing-library/react'
import App from './App'
import { resetClaimServiceForTests } from './services/claimService'

// A friend's claim link (/c/:token) for a signed-out visitor, through the
// real router and AppLayout: public (no login wall, no redirect to the
// landing page), inside the public frame, lazy-loaded, and the address left
// exactly as it arrived. Before database/claim_links.sql is in, every link
// reads as unavailable.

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

const TOKEN = 'k7fx9mqa2bcd'

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = jest.fn()
  mockRpc.mockReset()
  resetClaimServiceForTests()
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('a signed-out visitor gets the claim page in the public frame; the address is untouched', async () => {
  mockRpc.mockResolvedValue({
    data: {
      status: 'ok', kind: 'group', mutual_follow: true,
      round: { code: 'UM6QVL', place: 'Rancho Park', played_on: '2026-12-06', tee_name: 'Blue', holes: 18, score_min: 18, score_max: 200 },
      poster: { username: 'mike', name: 'mike', avatar_url: null, score: 84 },
      slots: [{ row_id: '11111111-1111-4111-8111-111111111111', name: 'Jake' }],
      claimed: [],
      viewer: null,
    },
    error: null,
  })
  const landing = `/c/${TOKEN}?utm_source=whatsapp`
  window.history.replaceState(null, '', landing)
  render(<App />)

  expect(await screen.findByText('mike tagged you in this round. Which one are you?')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sign up free' })).toBeInTheDocument() // PublicShell's header
  expect(window.location.pathname + window.location.search).toBe(landing)
  // A person opening the link counts as an open
  expect(mockRpc).toHaveBeenCalledWith('get_public_claim', { p_token: TOKEN, p_count_open: true })
})

test('before claim_links.sql is pasted: the link reads as unavailable (no error, no login wall)', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_public_claim' } })
  window.history.replaceState(null, '', `/c/${TOKEN}`)
  render(<App />)
  expect(await screen.findByText("This link has expired or the round isn't available any more.")).toBeInTheDocument()
  expect(window.location.pathname).toBe(`/c/${TOKEN}`)
})

test('/c without a token is not a page: the landing page, as for any unknown address', async () => {
  window.history.replaceState(null, '', '/c')
  render(<App />)
  await screen.findAllByText(/Strava for golf/i)
  expect(window.location.pathname).toBe('/')
})
