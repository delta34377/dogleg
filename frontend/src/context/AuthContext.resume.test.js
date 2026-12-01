import { useEffect } from 'react'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import {
  AuthProvider,
  useAuth,
  hasSavedSession,
  SESSION_CHECK_WAIT_MS,
  SAVED_SESSION_CHECK_WAIT_MS,
} from './AuthContext'
import ProtectedRoute from '../components/ProtectedRoute'
import AdminGate from '../components/AdminGate'
import { supabase } from '../services/supabase'

// Coming back to Dogleg after the phone slept (2026-12-01: /admin left open
// for an hour on an iPhone). By then the saved access token has run out, so
// Supabase first gets a new one, which can take a few seconds while the
// phone's network wakes up; and from then on it hands over a fresh copy of
// the same user with every token refresh and every return to the tab.
// The real AuthProvider and route guards, with a stand-in Supabase client.
jest.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      storageKey: 'sb-test-auth-token',
      onAuthStateChange: jest.fn(),
      getSession: jest.fn(),
      getUser: jest.fn(),
      updateUser: jest.fn(),
    },
    from: jest.fn(),
    rpc: jest.fn(),
  },
}))

const DAY = 24 * 60 * 60 * 1000
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }
const STORAGE_KEY = 'sb-test-auth-token'

const founder = {
  id: 'founder-1',
  aud: 'authenticated',
  email: 'founder@example.com',
  created_at: new Date(Date.now() - 400 * DAY).toISOString(),
  updated_at: new Date(Date.now() - 2 * DAY).toISOString(),
  app_metadata: { provider: 'email' },
  user_metadata: { username: 'founder' },
}
const adminProfile = { id: 'founder-1', username: 'founder', is_admin: true }

// A copy of the user as Supabase hands it over with each event
const copyOf = (user) => JSON.parse(JSON.stringify(user))
const session = (user, expiresInSec = 3600) => ({
  access_token: 'new-access-token',
  refresh_token: 'new-refresh-token',
  expires_at: Math.floor(Date.now() / 1000) + expiresInSec,
  user: copyOf(user),
})
// What supabase-js keeps in localStorage: here the access token ran out an
// hour ago, the refresh token is still good
const saveSignIn = (key = STORAGE_KEY) => localStorage.setItem(key, JSON.stringify({
  access_token: 'old-access-token',
  refresh_token: 'old-refresh-token',
  expires_at: Math.floor(Date.now() / 1000) - 600,
  user: founder,
}))

let emit // the onAuthStateChange callback AuthProvider registered
let finishSessionCheck // resolves the pending getSession()

beforeEach(() => {
  localStorage.clear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  supabase.auth.storageKey = STORAGE_KEY
  emit = null
  supabase.auth.onAuthStateChange.mockImplementation((callback) => {
    emit = callback
    return { data: { subscription: { unsubscribe: jest.fn() } } }
  })
  // Renewing the token: getSession() answers only when the test says so
  supabase.auth.getSession.mockImplementation(() => new Promise((resolve) => {
    finishSessionCheck = (s) => resolve({ data: { session: s } })
  }))
  supabase.auth.getUser.mockResolvedValue({ data: { user: founder } })
  supabase.auth.updateUser.mockReset()
  supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null })
  supabase.rpc.mockResolvedValue({ data: null, error: null })
  supabase.from.mockImplementation(() => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: adminProfile, error: null }) }) }),
  }))
})

afterEach(() => {
  jest.useRealTimers()
})

function renderAdmin() {
  return render(
    <MemoryRouter initialEntries={['/admin']} future={ROUTER_FUTURE}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<p>login page</p>} />
          <Route path="/" element={<p>feed page</p>} />
          <Route
            path="/admin"
            element={<ProtectedRoute><AdminGate><p>admin page</p></AdminGate></ProtectedRoute>}
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  )
}

const advance = (ms) => act(async () => { jest.advanceTimersByTime(ms) })

describe('opening /admin while a saved sign-in is still being renewed', () => {
  it('a renewal that takes 4 seconds keeps the spinner up instead of sending the golfer to the login page', async () => {
    jest.useFakeTimers()
    saveSignIn()
    renderAdmin()

    // Past the old 2-second limit: still waiting, not "signed out"
    await advance(2500)
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    expect(screen.getByText('Loading...')).toBeInTheDocument()

    // The new token arrives: straight into the admin page
    await advance(1500)
    await act(async () => { finishSessionCheck(session(founder)) })
    expect(await screen.findByText('admin page')).toBeInTheDocument()
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
  })

  it('also when the token arrives through the auth event first (TOKEN_REFRESHED)', async () => {
    jest.useFakeTimers()
    saveSignIn()
    renderAdmin()
    await advance(3000)
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    await act(async () => { emit('TOKEN_REFRESHED', session(founder)) })
    expect(await screen.findByText('admin page')).toBeInTheDocument()
  })

  it('finds the saved sign-in by its usual name when the client does not say its storage key', async () => {
    jest.useFakeTimers()
    delete supabase.auth.storageKey
    saveSignIn('sb-someproject-auth-token')
    expect(hasSavedSession()).toBe(true)
    renderAdmin()
    await advance(2500)
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    await act(async () => { finishSessionCheck(session(founder)) })
    expect(await screen.findByText('admin page')).toBeInTheDocument()
  })

  it('never hangs: if the renewal never answers, the login page shows after the longer wait', async () => {
    jest.useFakeTimers()
    saveSignIn()
    renderAdmin()
    await advance(SAVED_SESSION_CHECK_WAIT_MS - 100)
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    await advance(200)
    expect(screen.getByText('login page')).toBeInTheDocument()
  })

  it('a renewal the server refuses (signed out elsewhere) goes to the login page at once', async () => {
    jest.useFakeTimers()
    saveSignIn()
    renderAdmin()
    await act(async () => {
      emit('SIGNED_OUT', null)
      finishSessionCheck(null)
    })
    expect(screen.getByText('login page')).toBeInTheDocument()
  })

  it('without a saved sign-in nothing changes: signed out after 2 seconds', async () => {
    jest.useFakeTimers()
    expect(hasSavedSession()).toBe(false)
    renderAdmin()
    await advance(SESSION_CHECK_WAIT_MS - 100)
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    await advance(200)
    expect(screen.getByText('login page')).toBeInTheDocument()
  })

  it('a saved entry without a refresh token, or junk, does not count as a saved sign-in', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ access_token: 'x' }))
    expect(hasSavedSession()).toBe(false)
    localStorage.setItem(STORAGE_KEY, '{not json')
    expect(hasSavedSession()).toBe(false)
  })
})

describe('token refreshes and returns to the tab with the same user', () => {
  function Probe({ log }) {
    const { user } = useAuth()
    useEffect(() => {
      if (user) log.push(user)
    }, [user, log])
    return <p>{user ? `meta ${JSON.stringify(user.user_metadata)}` : 'no user'}</p>
  }

  async function renderSignedIn(log, user = founder) {
    supabase.auth.getSession.mockResolvedValue({ data: { session: session(user) } })
    render(<MemoryRouter future={ROUTER_FUTURE}><AuthProvider><Probe log={log} /></AuthProvider></MemoryRouter>)
    expect(await screen.findByText(/^meta /)).toBeInTheDocument()
    await act(async () => { emit('INITIAL_SESSION', session(user)) })
  }

  it('keep the same user object, so pages are not re-rendered and effects on the user do not run again', async () => {
    const log = []
    await renderSignedIn(log)
    expect(log).toHaveLength(1)

    // An hour later, back in view: Supabase repeats SIGNED_IN and refreshes
    await act(async () => { emit('SIGNED_IN', session(founder)) })
    await act(async () => { emit('TOKEN_REFRESHED', session(founder)) })
    await act(async () => { emit('SIGNED_IN', session(founder)) })

    expect(log).toHaveLength(1)
  })

  it('a real change to the user (new sign-up details) still reaches the page', async () => {
    const log = []
    await renderSignedIn(log)
    const before = log.length
    const changed = { ...founder, updated_at: new Date().toISOString(), user_metadata: { username: 'founder', wants_newsletter: true } }
    await act(async () => { emit('USER_UPDATED', session(changed)) })
    expect(screen.getByText('meta {"username":"founder","wants_newsletter":true}')).toBeInTheDocument()
    expect(log).toHaveLength(before + 1)
  })

  it('the old calculator rounds are still removed once, however many refreshes follow', async () => {
    const withRounds = { ...founder, user_metadata: { username: 'founder', handicap_rounds: [{ c: 'c1', t: 't1', d: '2026-09-01', s: 88, h: 18 }] } }
    const log = []
    await renderSignedIn(log, withRounds)
    const refresh = () => emit('TOKEN_REFRESHED', session(withRounds))
    await act(async () => { refresh() })
    await act(async () => { refresh() })
    await act(async () => { refresh() })
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1)
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
  })
})
