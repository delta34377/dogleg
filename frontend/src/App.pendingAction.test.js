import { StrictMode } from 'react'
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react'
import App from './App'
import { roundsService } from './services/roundsService'
import { PENDING_ACTION_KEY, readPendingAction, armPendingAction } from './utils/pendingAction'

// "Intent first" through the real app, in StrictMode like src/index.js: a
// visitor opens a shared round signed out, taps 🔥 (or writes a comment),
// joins or logs in, and lands back on the round with it sent, following the
// golfer, and a toast saying so. Sign-in state lives in a small store
// standing in for AuthContext; the database is a tiny in-memory stand-in.
// SingleRound, RoundCard, AuthScreen, UsernameSetup, the app shell and the
// services are the real code. (SingleRound.guest.test.js and
// SingleRound.pendingAction.test.js cover the two halves on their own.)

const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'
const ALEX = { id: 'alex-id', username: 'alex_fairway', full_name: 'Alex Fairway', avatar_url: null }
const NEW_USER = { id: 'new-id', email: 'new@example.com' }

const mockDb = {}
const mockAuthStore = {
  state: {},
  listeners: new Set(),
  set(patch) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  },
}

jest.mock('./services/supabase', () => {
  // Columns the database fills in itself
  const defaults = { comments: { is_deleted: false } }
  const makeQuery = (table) => {
    const q = { action: 'select', filters: [], rows: null, updates: null }
    const matches = (row) => q.filters.every((check) => check(row))
    const run = async (mode) => {
      const rows = mockDb[table] || []
      if (q.action === 'insert') {
        const inserted = q.rows.map((row, i) => ({ id: `${table}-${rows.length + i}`, ...defaults[table], ...row }))
        mockDb[table] = [...rows, ...inserted]
        return { data: mode === 'single' ? inserted[0] : inserted, error: null }
      }
      if (q.action === 'update') {
        mockDb[table] = rows.map((row) => (matches(row) ? { ...row, ...q.updates } : row))
        const updated = mockDb[table].filter(matches)
        return { data: mode === 'single' ? updated[0] : updated, error: null }
      }
      if (q.action === 'delete') {
        mockDb[table] = rows.filter((row) => !matches(row))
        return { data: null, error: null }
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
      delete: () => { q.action = 'delete'; return builder },
      eq: (column, value) => { q.filters.push((row) => row[column] === value); return builder },
      in: (column, values) => { q.filters.push((row) => values.includes(row[column])); return builder },
      // (only the "not hidden" filter uses it)
      or: () => { q.filters.push((row) => !row.is_deleted); return builder },
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      single: () => run('single'),
      maybeSingle: () => run('maybeSingle'),
      then: (resolve, reject) => run('many').then(resolve, reject),
    }
    return builder
  }

  // get_public_round: the round, its author, reaction counts and comments
  const publicRound = (code) => {
    const round = (mockDb.rounds || []).find((r) => (r.short_code === code || r.id === code) && !r.is_private && !r.is_deleted)
    if (!round) return null
    const reactions = {}
    for (const r of mockDb.reactions || []) {
      if (r.round_id === round.id) reactions[r.reaction_type] = (reactions[r.reaction_type] || 0) + 1
    }
    const author = mockDb.profiles.find((p) => p.id === round.user_id)
    return { round, author, reactions, comment_count: 0, comments: [] }
  }

  return {
    supabase: {
      from: (table) => makeQuery(table),
      rpc: (name, args) => Promise.resolve(name === 'get_public_round'
        ? { data: publicRound(args.p_code), error: null }
        // Every other database function: "not installed yet", which the app
        // already copes with quietly (playing partners, invites, ...)
        : { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
      auth: { getUser: () => Promise.resolve({ data: { user: mockAuthStore.state.user } }) },
    },
  }
})

jest.mock('./context/AuthContext', () => {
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

// Parts of the app these tests don't look at
jest.mock('./components/Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() { return <p>The Feed</p> })
})
jest.mock('./components/NotificationDropdown', () => () => null)
jest.mock('./components/IOSInstallPrompt', () => () => null)
// (virtual: this Jest can't resolve the package's "exports" map)
jest.mock('@vercel/analytics/react', () => ({ Analytics: () => null }), { virtual: true })

function signInAs(user) {
  const profile = mockDb.profiles.find((p) => p.id === user.id) || null
  mockAuthStore.set({ user, profile })
}

beforeEach(() => {
  Object.assign(mockDb, {
    profiles: [ALEX, { id: NEW_USER.id, username: 'new_golfer', full_name: 'New Golfer' }],
    rounds: [{
      id: ROUND_ID,
      short_code: 'ABC123',
      user_id: ALEX.id,
      course_name: 'Pebble Creek',
      total_score: 84,
      played_at: '2026-07-04',
      is_private: false,
      is_deleted: false,
      // what the profiles join in roundsService.getRound brings back
      profiles: { username: ALEX.username, full_name: ALEX.full_name, avatar_url: null },
    }],
    reactions: [],
    comments: [],
    follows: [],
  })
  mockAuthStore.listeners.clear()
  mockAuthStore.state = {
    user: null,
    profile: null,
    loading: false,
    rechecking: false,
    signIn: jest.fn(async () => {
      signInAs(NEW_USER)
      return { data: {}, error: null }
    }),
    signUp: jest.fn(async () => ({ data: {}, error: null })),
    signInWithGoogle: jest.fn(async () => ({ data: {}, error: null })),
    signOut: jest.fn(async () => ({ error: null })),
    updateProfile: jest.fn(async (updates) => {
      const me = mockAuthStore.state.user
      mockDb.profiles = mockDb.profiles.map((p) => (p.id === me.id ? { ...p, ...updates } : p))
      const profile = mockDb.profiles.find((p) => p.id === me.id)
      mockAuthStore.set({ profile })
      return { data: profile, error: null }
    }),
    loadProfile: jest.fn(async () => {}),
  }
  localStorage.clear()
  sessionStorage.clear()
  window.scrollTo = jest.fn()
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
})

afterEach(() => {
  jest.restoreAllMocks()
})

const renderApp = (path) => {
  window.history.replaceState(null, '', path)
  return render(<StrictMode><App /></StrictMode>)
}

const signInWithEmail = () => {
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
  fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
}

const mine = (table) => mockDb[table].filter((row) => (row.user_id || row.follower_id) === NEW_USER.id)

test('shared round -> 🔥 -> Log in -> back on the round with the 🔥 sent once and the golfer followed', async () => {
  const saveReaction = jest.spyOn(roundsService, 'saveReaction')
  renderApp('/rounds/ABC123')
  await screen.findByText('Pebble Creek')

  fireEvent.click(screen.getByTitle('fire'))
  const sheet = screen.getByRole('dialog')
  expect(within(sheet).getByRole('heading', { name: 'Join Dogleg to send your 🔥 to @alex_fairway' })).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Log in' }))

  expect(await screen.findByText('Sign in to send your 🔥 to @alex_fairway.')).toBeInTheDocument()
  signInWithEmail()

  expect(await screen.findByText('Sent your 🔥 to @alex_fairway')).toBeInTheDocument()
  expect(screen.getByText("You're now following @alex_fairway")).toBeInTheDocument()
  // Already on the round, so no "View" link
  expect(screen.queryByRole('link', { name: 'View' })).not.toBeInTheDocument()
  expect(window.location.pathname).toBe('/rounds/ABC123')

  expect(mine('reactions')).toEqual([expect.objectContaining({ round_id: ROUND_ID, reaction_type: 'fire' })])
  expect(mine('follows')).toEqual([expect.objectContaining({ following_id: ALEX.id })])
  expect(saveReaction).toHaveBeenCalledTimes(1) // StrictMode runs effects twice
  expect(readPendingAction()).toBeNull()

  // The round page reloads to show it as theirs
  await waitFor(() => expect(screen.getByTitle('fire')).toHaveTextContent('1'))
  expect(screen.getByTitle('fire').className).toContain('bg-green-50')
})

test('a comment waits for the username of a brand-new account, then posts once', async () => {
  const { unmount } = renderApp('/rounds/ABC123')
  await screen.findByText('Pebble Creek')

  fireEvent.change(screen.getByRole('textbox', { name: 'Add a comment' }), { target: { value: 'What happened on 18?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Join free' }))
  expect(await screen.findByRole('button', { name: 'Create Account' })).toBeInTheDocument()
  // They join with Google, which brings them back to this tab
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
  await waitFor(() => expect(mockAuthStore.state.signInWithGoogle).toHaveBeenCalled())

  // The new account comes back without a username yet: nothing is posted
  // until they pick one
  unmount()
  mockDb.profiles = mockDb.profiles.map((p) => (p.id === NEW_USER.id ? { ...p, username: null } : p))
  signInAs(NEW_USER)
  renderApp('/rounds/ABC123')

  const usernameBox = await screen.findByRole('textbox')
  expect(screen.getByText(/choose a username/)).toBeInTheDocument()
  expect(mine('comments')).toEqual([])
  expect(readPendingAction()?.text).toBe('What happened on 18?')

  fireEvent.change(usernameBox, { target: { value: 'new_golfer' } })
  fireEvent.click(screen.getByRole('button', { name: /Let's Go/ }))

  expect(await screen.findByText('Sent your comment to @alex_fairway')).toBeInTheDocument()
  expect(mine('comments')).toEqual([expect.objectContaining({ round_id: ROUND_ID, content: 'What happened on 18?' })])
  expect(mine('follows')).toHaveLength(1)
  expect(readPendingAction()).toBeNull()
  // ...and it shows on the round
  expect(await screen.findByText('What happened on 18?')).toBeInTheDocument()
})

const saveTap = (tap) => localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify({
  roundId: ROUND_ID, author: 'alex_fairway', savedAt: Date.now(), ...tap,
}))

test('landing somewhere else: the toast links to the round', async () => {
  saveTap({ kind: 'reaction', reaction: 'clap' })
  // (signed in from that round in this tab, which the sign-in screen marks)
  armPendingAction(readPendingAction())
  signInAs(NEW_USER)
  renderApp('/')

  expect(await screen.findByText('Sent your 👏 to @alex_fairway')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/rounds/ABC123')
})

describe('signed in some other way: asked first', () => {
  // The landing page, an email link opened in a new tab, or someone else on
  // a shared computer: what was typed here signed out is not posted in this
  // account's name without asking
  const question = () => screen.findByRole('region', { name: 'Saved before signing in' })

  test('nothing is posted until they tap Send', async () => {
    saveTap({ kind: 'reaction', reaction: 'fire' })
    signInAs(NEW_USER)
    renderApp('/')

    const asked = await question()
    expect(asked).toHaveTextContent('Send 🔥 to @alex_fairway?')
    expect(asked).toHaveTextContent("Tapped on this device before signing in. You'll also follow @alex_fairway.")
    expect(mine('reactions')).toEqual([])
    expect(mine('follows')).toEqual([])

    fireEvent.click(within(asked).getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Sent your 🔥 to @alex_fairway')).toBeInTheDocument()
    expect(mine('reactions')).toEqual([expect.objectContaining({ round_id: ROUND_ID, reaction_type: 'fire' })])
    expect(mine('follows')).toHaveLength(1)
    expect(readPendingAction()).toBeNull()
  })

  test('Discard: nothing posted, nobody followed, and forgotten', async () => {
    saveTap({ kind: 'comment', text: 'lol what a choke on 18' })
    signInAs(NEW_USER)
    renderApp('/')

    const asked = await question()
    expect(asked).toHaveTextContent("Post this comment on @alex_fairway's round?")
    expect(asked).toHaveTextContent('“lol what a choke on 18”')
    fireEvent.click(within(asked).getByRole('button', { name: 'Discard' }))

    expect(screen.queryByRole('region', { name: 'Saved before signing in' })).not.toBeInTheDocument()
    expect(readPendingAction()).toBeNull()
    expect(mine('comments')).toEqual([])
    expect(mine('follows')).toEqual([])
  })
})

test('"Not now" on a shared round, then someone signs in from the landing page: nothing goes out', async () => {
  const { unmount } = renderApp('/rounds/ABC123')
  await screen.findByText('Pebble Creek')
  fireEvent.change(screen.getByRole('textbox', { name: 'Add a comment' }), { target: { value: 'lol what a choke on 18' } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Not now' }))
  unmount()

  signInAs(NEW_USER)
  renderApp('/')
  expect(await screen.findByText('The Feed')).toBeInTheDocument()
  // (give the shell's look for a saved tap time to finish)
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(readPendingAction()).toBeNull()
  expect(screen.queryByRole('region', { name: 'Saved before signing in' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Sent your/)).not.toBeInTheDocument()
  expect(mine('comments')).toEqual([])
  expect(mine('follows')).toEqual([])
})

test('a tap saved more than a week ago is ignored after sign-in', async () => {
  localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify({
    kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'alex_fairway', savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
  }))
  signInAs(NEW_USER)
  renderApp('/')

  expect(await screen.findByText('The Feed')).toBeInTheDocument()
  await waitFor(() => expect(localStorage.getItem(PENDING_ACTION_KEY)).toBeNull())
  expect(mine('reactions')).toEqual([])
  expect(mine('follows')).toEqual([])
  expect(screen.queryByText(/Sent your/)).not.toBeInTheDocument()
})

test('a round that went private meanwhile gets nothing, and no follow', async () => {
  localStorage.setItem(PENDING_ACTION_KEY, JSON.stringify({
    kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'alex_fairway', savedAt: Date.now(),
  }))
  // (the in-memory database has no Row Level Security, so the round comes
  // back with is_private set; the app must still leave it alone)
  mockDb.rounds = mockDb.rounds.map((r) => ({ ...r, is_private: true }))
  signInAs(NEW_USER)
  renderApp('/')

  expect(await screen.findByText('The Feed')).toBeInTheDocument()
  await waitFor(() => expect(localStorage.getItem(PENDING_ACTION_KEY)).toBeNull())
  expect(mine('reactions')).toEqual([])
  expect(mine('follows')).toEqual([])
})
