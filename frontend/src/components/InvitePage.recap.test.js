import { StrictMode } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import App from '../App'
import InvitePage, { RECAP_LANDING_LINE, RECAP_SIGNUP_FROM } from './InvitePage'
import { readPendingInvite } from '../utils/invite'
import { trackEvent } from '../utils/track'

// The year film's link, /j/<username>/r, opened by a friend who isn't
// signed in, from 1 December to 15 January (the recap season): the film
// landing, "@alex_fairway's 2026 in golf" / "Make yours". Make my film goes
// straight to sign-up and then to "Add rounds you played in 2026"
// (/recent-rounds?from=recap), whose done screen opens their own film; the
// public frame's "Sign up free" goes the same way there (PublicShell.js).
// Outside the season, on any other code, on /join/... and signed in: the
// page is exactly as before (InvitePage.test.js). The last tests walk the
// whole trip through the real app.

const mockDb = {}
// Which tables and functions were asked for (CRA resets jest.fn()s before
// each test, so the stand-in below uses plain functions)
const mockSupabaseCalls = { from: [], rpc: [] }
const mockAuthStore = {
  state: {},
  listeners: new Set(),
  set(patch) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  },
}

const ALEX = { id: 'alex-id', username: 'alex_fairway', full_name: 'Alex Fairway', avatar_url: null }
// A brand-new account (made "today" in these tests), so the welcome screen
// is due
const NEW_USER = { id: 'new-id', email: 'new@example.com', created_at: '2026-12-14T16:00:00Z', user_metadata: {} }

// A tiny in-memory database behind supabase.from(...) (the same stand-in as
// App.inviteFlow.test.js)
jest.mock('../services/supabase', () => {
  const makeQuery = (table) => {
    const q = { action: 'select', filters: [], rows: null, updates: null }
    const matches = (row) => q.filters.every((check) => check(row))
    const run = async (mode) => {
      const rows = mockDb[table] || []
      if (q.action === 'insert') {
        const inserted = q.rows.map((row, i) => ({ id: `${table}-${rows.length + i}`, ...row }))
        mockDb[table] = [...rows, ...inserted]
        return { data: mode === 'single' ? inserted[0] : inserted, error: null }
      }
      if (q.action === 'update') {
        mockDb[table] = rows.map((row) => (matches(row) ? { ...row, ...q.updates } : row))
        const updated = mockDb[table].filter(matches)
        return { data: mode === 'single' ? updated[0] : updated, error: null }
      }
      const found = rows.filter(matches)
      if (mode === 'single') {
        return found.length === 1 ? { data: found[0], error: null } : { data: null, error: { code: 'PGRST116' } }
      }
      if (mode === 'maybeSingle') return { data: found[0] || null, error: null }
      return { data: found, error: null }
    }
    const builder = {
      select: () => builder,
      insert: (rows) => { q.action = 'insert'; q.rows = rows; return builder },
      update: (updates) => { q.action = 'update'; q.updates = updates; return builder },
      eq: (column, value) => { q.filters.push((row) => row[column] === value); return builder },
      in: (column, values) => { q.filters.push((row) => values.includes(row[column])); return builder },
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      single: () => run('single'),
      maybeSingle: () => run('maybeSingle'),
      then: (resolve, reject) => run('many').then(resolve, reject),
    }
    return builder
  }
  return {
    supabase: {
      from: (table) => {
        mockSupabaseCalls.from.push(table)
        return makeQuery(table)
      },
      // (the weekly card, which the top bar reads, is simply switched off here)
      rpc: (name) => {
        mockSupabaseCalls.rpc.push(name)
        return Promise.resolve(name === 'get_weekly_card'
          ? { data: { enabled: false }, error: null }
          : { data: null, error: { message: 'not used in these tests' } })
      },
      auth: { getUser: () => Promise.resolve({ data: { user: mockAuthStore.state.user } }) },
    },
  }
})

jest.mock('../context/AuthContext', () => {
  const { useSyncExternalStore: useStore } = jest.requireActual('react')
  const subscribe = (listener) => {
    mockAuthStore.listeners.add(listener)
    return () => mockAuthStore.listeners.delete(listener)
  }
  return {
    AuthProvider: ({ children }) => children,
    useAuth: () => useStore(subscribe, () => mockAuthStore.state),
  }
})

jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

// Parts of the app the trip test doesn't look at
jest.mock('./Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() { return <p>The Feed</p> })
})
jest.mock('./NotificationDropdown', () => () => null)
jest.mock('./IOSInstallPrompt', () => () => null)
// The welcome screen, with two of its finish buttons wired as WelcomeFlow.js
// wires them: onDone, then navigate(destination) when there is one
jest.mock('./WelcomeFlow', () => {
  const { useNavigate: mockUseNavigate } = jest.requireActual('react-router-dom')
  return function MockWelcomeFlow({ onDone }) {
    const navigate = mockUseNavigate()
    return (
      <div>
        <p>welcome screen</p>
        <button type="button" onClick={() => { onDone?.() }}>Take me to my feed</button>
        <button type="button" onClick={() => { onDone?.(); navigate('/recent-rounds') }}>Add your recent rounds</button>
      </div>
    )
  }
})
// "Add your recent rounds" (its year-film form is tested in
// RecentRounds.test.js): here it only shows where it was opened, and its
// done screen's "Watch my film" button
jest.mock('./RecentRounds', () => {
  const { useLocation: mockUseLocation, useNavigate: mockUseNavigate } = jest.requireActual('react-router-dom')
  return function MockRecentRounds() {
    const location = mockUseLocation()
    const navigate = mockUseNavigate()
    return (
      <div>
        <h1>{`Add rounds page ${location.search}`}</h1>
        <button type="button" onClick={() => navigate('/recap')}>Watch my film</button>
      </div>
    )
  }
})
// The film: only its close buttons. "Done" is YearRecap's own close (back
// in history when it was opened in the app, else the Feed); "Close the
// film" goes to the Feed
jest.mock('./YearRecap', () => {
  const { useNavigate: mockUseNavigate } = jest.requireActual('react-router-dom')
  return function MockYearRecap() {
    const navigate = mockUseNavigate()
    const done = () => {
      if (global.history.state?.idx > 0) navigate(-1)
      else navigate('/', { replace: true })
    }
    return (
      <div>
        <h1>The film</h1>
        <button type="button" onClick={() => navigate('/', { replace: true })}>Close the film</button>
        <button type="button" onClick={done}>Done</button>
      </div>
    )
  }
})
// (virtual: this Jest can't resolve the package's "exports" map)
jest.mock('@vercel/analytics/react', () => ({ Analytics: () => null }), { virtual: true })

// Fakes only the date (timers stay real): new Date() and Date.now() give
// `when`, on the phone's own clock (TZ=America/Los_Angeles in these runs)
const RealDate = Date
function setToday(when) {
  const fixed = new RealDate(when).getTime()
  global.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed)
      else super(...args)
    }

    static now() { return fixed }
  }
}

// Shows where the router ended up, and the state it was given
function WhereAmI() {
  const location = useLocation()
  return (
    <div>
      <p data-testid="path">{location.pathname}</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
    </div>
  )
}

function renderAt(path, { strict = false } = {}) {
  const tree = (
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/join/:username" element={<InvitePage />} />
        <Route path="/j/:username/:code" element={<InvitePage />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}

const recapHeading = (name = "@alex_fairway's 2026 in golf") => screen.findByRole('heading', { name })
const trackedNames = () => trackEvent.mock.calls.map(([name]) => name)

beforeEach(() => {
  Object.assign(mockDb, {
    profiles: [ALEX, { id: NEW_USER.id, username: 'new_golfer', full_name: 'New Golfer', created_at: NEW_USER.created_at }],
    follows: [],
  })
  mockAuthStore.listeners.clear()
  mockAuthStore.state = {
    user: null,
    profile: null,
    loading: false,
    rechecking: false,
    signIn: jest.fn(async () => ({ data: {}, error: null })),
    signUp: jest.fn(async () => ({ data: {}, error: null })),
    signInWithGoogle: jest.fn(async () => ({ data: {}, error: null })),
    signOut: jest.fn(async () => ({ error: null })),
    updateProfile: jest.fn(async () => ({ data: null, error: null })),
    loadProfile: jest.fn(async () => {}),
  }
  localStorage.clear()
  sessionStorage.clear()
  mockSupabaseCalls.from = []
  mockSupabaseCalls.rpc = []
  window.scrollTo = jest.fn()
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  // A December day in the season
  setToday('2026-12-14T09:00:00')
})

afterEach(() => {
  global.Date = RealDate
  jest.restoreAllMocks()
})

describe('in the recap season, signed out, on /j/<username>/r', () => {
  test("leads with the golfer's year and Make yours, and remembers the invite as a recap one", async () => {
    renderAt('/j/alex_fairway/r')

    expect(await recapHeading()).toBeInTheDocument()
    // Their full name under the heading, once their profile is read
    expect(await screen.findByText('Alex Fairway')).toBeInTheDocument()
    expect(RECAP_LANDING_LINE).toBe('Make yours: add a few rounds you remember and get your own film and a handicap estimate.')
    expect(screen.getByText(RECAP_LANDING_LINE)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make my film' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()

    // Not the plain invite page
    expect(screen.queryByText(/invited you to Dogleg/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join free' })).not.toBeInTheDocument()

    // The invite is still remembered, with the recap channel
    expect(readPendingInvite()).toEqual({ username: 'alex_fairway', channel: 'recap', savedAt: expect.any(Number) })

    // The film's look above the heading (the link preview's picture), its
    // box held before it loads (verify round 2)
    const art = screen.getByTestId('recap-landing-art')
    expect(art).toHaveAttribute('src', '/og-recap-v2.png')
    expect(art).toHaveAttribute('width', '1200')
    expect(art).toHaveAttribute('height', '630')
    expect(art.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Only on screens 640 px tall or more, so Make my film stays above the
    // fold at 375x553 (fixer round 2)
    expect(art).toHaveClass('hidden', '[@media(min-height:640px)]:block')
    // lazy: a short screen, where it is hidden, never downloads it (verify round 3)
    expect(art).toHaveAttribute('loading', 'lazy')
  })

  test('Make my film opens sign-up, which goes on to adding rounds for their own film', async () => {
    renderAt('/j/alex_fairway/r')
    fireEvent.click(await screen.findByRole('button', { name: 'Make my film' }))

    expect(screen.getByTestId('path')).toHaveTextContent('/login')
    expect(RECAP_SIGNUP_FROM).toBe('/recent-rounds?from=recap')
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signup', from: '/recent-rounds?from=recap' })
    expect(trackEvent).toHaveBeenCalledWith('recap_landing_start', { year: 2026 })
  })

  test('Log in opens sign-in, as on any invite', async () => {
    renderAt('/j/alex_fairway/r')
    fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))

    expect(screen.getByTestId('path')).toHaveTextContent('/login')
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signin', from: '/join/alex_fairway' })
    expect(trackedNames()).not.toContain('recap_landing_start')
    // the sign-up funnel's landing_cta (utils/signupFunnel.js): which button
    expect(trackEvent).toHaveBeenCalledWith('landing_cta', { page: 'recap', cta: 'film_signin' })
  })

  test('recap_landing_view is sent once per visit, even in StrictMode, with the year only', async () => {
    renderAt('/j/alex_fairway/r', { strict: true })
    await recapHeading()
    await screen.findByText('Alex Fairway')

    expect(trackEvent).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith('recap_landing_view', { year: 2026 })

    fireEvent.click(screen.getByRole('button', { name: 'Make my film' }))
    // (Make my film's own recap_landing_start, and no landing_cta)
    expect(trackEvent).toHaveBeenCalledTimes(2)
    // Never a name, username or id
    expect(JSON.stringify(trackEvent.mock.calls)).not.toMatch(/alex|Alex|alex-id/)
  })

  test('typed in capitals, R works the same', async () => {
    renderAt('/j/alex_fairway/R')
    expect(await recapHeading()).toBeInTheDocument()
    expect(readPendingInvite()?.channel).toBe('recap')
  })

  test("in January it is last year's film", async () => {
    setToday('2027-01-10T09:00:00')
    renderAt('/j/alex_fairway/r')
    expect(await recapHeading("@alex_fairway's 2026 in golf")).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_landing_view', { year: 2026 })
  })

  test('without a profile to read: @username only, initials, no name line', async () => {
    mockDb.profiles = []
    renderAt('/j/nobody_here/r')
    expect(await recapHeading("@nobody_here's 2026 in golf")).toBeInTheDocument()
    await waitFor(() => expect(mockSupabaseCalls.from).toContain('profiles'))
    expect(screen.getByText('N')).toBeInTheDocument() // initials
    expect(screen.queryByText('Alex Fairway')).not.toBeInTheDocument()
  })

  test("shows the golfer's photo when they have one", async () => {
    mockDb.profiles = [{ ...ALEX, avatar_url: 'https://cdn.example.com/alex.jpg' }]
    renderAt('/j/alex_fairway/r')
    await screen.findByText('Alex Fairway')
    // (alt="": the name is right under it)
    expect(screen.getByRole('presentation')).toHaveAttribute('src', 'https://cdn.example.com/alex.jpg')
  })

  test('reads only the public profile: no film data, no other call', async () => {
    renderAt('/j/alex_fairway/r')
    await screen.findByText('Alex Fairway')
    expect(mockSupabaseCalls.from).toContain('profiles')
    expect(mockSupabaseCalls.from.every((table) => table === 'profiles')).toBe(true)
    expect(mockSupabaseCalls.rpc).toEqual([])
  })

  test('a username the app would never have still goes home, and nothing is sent', () => {
    renderAt('/j/%3Cscript%3E/r')
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/)
    expect(trackEvent).not.toHaveBeenCalled()
    expect(readPendingInvite()).toBeNull()
  })
})

describe('everything else is the invite page as before', () => {
  const expectInvitePage = async () => {
    expect(await screen.findByRole('heading', { name: 'Alex Fairway invited you to Dogleg' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Join free' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make my film' })).not.toBeInTheDocument()
    expect(screen.queryByText(/in golf/)).not.toBeInTheDocument()
    expect(trackEvent).not.toHaveBeenCalled()
  }

  // (on New York's calendar, as the link preview: these runs are in Los
  // Angeles, 3 hours behind)
  test('outside the season: 16 January and 30 November in New York (to the minute)', async () => {
    for (const day of ['2027-01-15T21:00:00', '2026-11-30T20:59:59', '2026-07-04T12:00:00']) {
      setToday(day)
      const { unmount } = renderAt('/j/alex_fairway/r')
      await expectInvitePage()
      expect(readPendingInvite()?.channel).toBe('recap')
      unmount()
    }
  })

  test('the first and last days of the season (New York) are in it', async () => {
    for (const [day, year] of [['2026-11-30T21:00:00', 2026], ['2026-12-31T23:00:00', 2026], ['2027-01-15T20:59:59', 2026]]) {
      setToday(day)
      const { unmount } = renderAt('/j/alex_fairway/r')
      expect(await recapHeading(`@alex_fairway's ${year} in golf`)).toBeInTheDocument()
      unmount()
    }
  })

  test('another short code in the season (c, the Weekly Card; an unknown one)', async () => {
    const { unmount } = renderAt('/j/alex_fairway/c')
    await expectInvitePage()
    expect(readPendingInvite()?.channel).toBe('card')
    unmount()

    localStorage.clear()
    renderAt('/j/alex_fairway/zz')
    await expectInvitePage()
    expect(readPendingInvite()?.channel).toBeNull()
  })

  test('/join/<username> in the season, even with ?ch=recap', async () => {
    const { unmount } = renderAt('/join/alex_fairway')
    await expectInvitePage()
    unmount()

    renderAt('/join/alex_fairway?ch=recap')
    await expectInvitePage()
    expect(readPendingInvite()?.channel).toBe('recap')
    // Join free still goes the invite way
    fireEvent.click(screen.getByRole('button', { name: 'Join free' }))
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signup', from: '/join/alex_fairway' })
  })

  test("Join free and Log in send the sign-up funnel's landing_cta, never the inviter", async () => {
    const { unmount } = renderAt('/j/alex_fairway/c')
    await expectInvitePage()
    fireEvent.click(screen.getByRole('button', { name: 'Join free' }))
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signup', from: '/join/alex_fairway' })
    const joinCalls = [...trackEvent.mock.calls]
    unmount()

    trackEvent.mockClear()
    renderAt('/join/alex_fairway')
    await expectInvitePage()
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signin', from: '/join/alex_fairway' })

    expect(joinCalls).toEqual([['landing_cta', { page: 'invite', cta: 'invite_signup' }]])
    expect(trackEvent.mock.calls).toEqual([['landing_cta', { page: 'invite', cta: 'invite_signin' }]])
    expect(JSON.stringify([...joinCalls, ...trackEvent.mock.calls])).not.toMatch(/alex|Alex/)
  })

  test("signed in, in the season: straight to the golfer's profile", () => {
    mockAuthStore.state = { ...mockAuthStore.state, user: { id: 'me' }, profile: { id: 'me', username: 'me_golfer' } }
    renderAt('/j/alex_fairway/r')
    expect(screen.getByTestId('path')).toHaveTextContent('/profile/alex_fairway')
    expect(trackEvent).not.toHaveBeenCalled()
  })
})

describe('the whole trip through the real app', () => {
  const renderApp = (path) => {
    window.history.replaceState(null, '', path)
    return render(<StrictMode><App /></StrictMode>)
  }

  test('film landing -> sign up -> add rounds for their film -> their film (welcome waits) -> the welcome on the next page', async () => {
    const { unmount } = renderApp('/j/alex_fairway/r')
    expect(await recapHeading()).toBeInTheDocument()
    // Inside the public frame, like any invite
    expect(screen.getByRole('button', { name: 'Sign up free' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Make my film' }))
    expect(await screen.findByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    // The sign-up form says what comes next, and who they'll follow (verify
    // round 3: it said only "invited you", not a word about the film)
    expect(screen.getByText("Make your 2026 film: create your free account, then add a few rounds you remember. You'll follow @alex_fairway.")).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'new_golfer' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Golfer' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    for (const box of screen.getAllByPlaceholderText('••••••••')) {
      fireEvent.change(box, { target: { value: 'secret123' } })
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Terms/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    // The confirmation email's link opens "Add rounds you played in 2026"
    await waitFor(() => expect(mockAuthStore.state.signUp).toHaveBeenCalledTimes(1))
    expect(mockAuthStore.state.signUp.mock.calls[0][3]).toBe('/recent-rounds?from=recap')
    expect(mockAuthStore.state.signUp.mock.calls[0][2]).toMatchObject({ username: 'new_golfer', full_name: 'New Golfer' })

    // They tap the link: a fresh page load, signed in as a brand-new account
    unmount()
    const profile = mockDb.profiles.find((p) => p.id === NEW_USER.id)
    mockAuthStore.set({ user: NEW_USER, profile })
    renderApp('/recent-rounds?from=recap')

    // The page they came for, not the welcome screen
    expect(await screen.findByRole('heading', { name: 'Add rounds page ?from=recap' })).toBeInTheDocument()
    expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()
    // ...and they follow the golfer whose film they saw, once
    expect(await screen.findByText("You're now following @alex_fairway")).toBeInTheDocument()
    expect(mockDb.follows.filter((f) => f.follower_id === NEW_USER.id)).toEqual([expect.objectContaining({ following_id: 'alex-id' })])
    expect(readPendingInvite()).toBeNull()

    // Their own film, still before the welcome screen
    fireEvent.click(screen.getByRole('button', { name: 'Watch my film' }))
    expect(await screen.findByRole('heading', { name: 'The film' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/recap')
    expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()

    // The next page they open after the film shows the welcome screen
    fireEvent.click(screen.getByRole('button', { name: 'Close the film' }))
    expect(await screen.findByText('welcome screen')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(screen.queryByRole('heading', { name: 'The film' })).not.toBeInTheDocument()
  })

  // Final pass round 1: the film's Done (and its x, and Back) go back in
  // history, to "Add rounds", where the welcome screen showed; its "Take me
  // to my feed" closed it over a fresh, empty add-rounds form
  test("after the film, the welcome screen's Take me to my feed goes to the Feed, not back to an empty add-rounds form", async () => {
    const profile = mockDb.profiles.find((p) => p.id === NEW_USER.id)
    mockAuthStore.set({ user: NEW_USER, profile })
    renderApp('/recent-rounds?from=recap')
    expect(await screen.findByRole('heading', { name: 'Add rounds page ?from=recap' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Watch my film' }))
    expect(await screen.findByRole('heading', { name: 'The film' })).toBeInTheDocument()

    // Done: back to "Add rounds", under the welcome screen
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('welcome screen')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/recent-rounds?from=recap')

    fireEvent.click(screen.getByRole('button', { name: 'Take me to my feed' }))
    expect(await screen.findByText('The Feed')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')
    expect(screen.queryByRole('heading', { name: /Add rounds page/ })).not.toBeInTheDocument()
    expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()
  })

  test('after the film, the welcome screen\'s other buttons still go where they say', async () => {
    const profile = mockDb.profiles.find((p) => p.id === NEW_USER.id)
    mockAuthStore.set({ user: NEW_USER, profile })
    renderApp('/recent-rounds?from=recap')
    fireEvent.click(await screen.findByRole('button', { name: 'Watch my film' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    expect(await screen.findByText('welcome screen')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Add your recent rounds' }))
    expect(await screen.findByRole('heading', { name: 'Add rounds page' })).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/recent-rounds')
    expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()
  })

  test("the public frame's own Sign up free on the landing goes the way of Make my film", async () => {
    renderApp('/j/alex_fairway/r')
    expect(await recapHeading()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign up free' }))

    expect(await screen.findByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    // The film line, not "invited you", and the same start as Make my film
    expect(screen.getByText("Make your 2026 film: create your free account, then add a few rounds you remember. You'll follow @alex_fairway.")).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_landing_start', { year: 2026 })
    // The invite is still the recap one
    expect(readPendingInvite()).toEqual({ username: 'alex_fairway', channel: 'recap', savedAt: expect.any(Number) })

    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'new_golfer' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Golfer' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    for (const box of screen.getAllByPlaceholderText('••••••••')) {
      fireEvent.change(box, { target: { value: 'secret123' } })
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Terms/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    // The confirmation email's link opens "Add rounds you played in 2026",
    // not the Feed
    await waitFor(() => expect(mockAuthStore.state.signUp).toHaveBeenCalledTimes(1))
    expect(mockAuthStore.state.signUp.mock.calls[0][3]).toBe('/recent-rounds?from=recap')
  })

  test('outside the season the same link is the invite page in the public frame', async () => {
    setToday('2026-11-20T12:00:00')
    renderApp('/j/alex_fairway/r')
    expect(await screen.findByRole('heading', { name: 'Alex Fairway invited you to Dogleg' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make my film' })).not.toBeInTheDocument()

    // ...and the frame's Sign up free is the plain invite sign-up
    fireEvent.click(screen.getByRole('button', { name: 'Sign up free' }))
    expect(await screen.findByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByText('@alex_fairway invited you — create your free account to follow them.')).toBeInTheDocument()
    expect(trackedNames()).not.toContain('recap_landing_start')
  })
})
