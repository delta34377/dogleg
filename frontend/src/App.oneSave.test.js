import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import App from './App'
import { roundsService } from './services/roundsService'
import { handicapService, isHandicapPageReady } from './services/handicapService'
import { CARRY_KEY, addDays } from './utils/handicapRounds'
import { localDateString } from './utils/scoreValidation'

// One Save after sign-up, walked through the real app. A visitor worked out
// a handicap estimate on /handicap with three rounds (one played 3 days
// ago), tapped "Save these and keep it automatic", signed up, and lands on
// "Add your recent rounds" (/recent-rounds). One tap on Save saves all three
// rounds, and the same screen shows the handicap. The welcome screens wait
// for the next page, and their last screen shows the handicap too.
//
// The real code here: the router, ProtectedRoute (it holds the welcome
// screens back), the app shell, RecentRounds (the Save screen) and
// WelcomeFlow. Stand-ins: sign-in (a small store in place of AuthContext,
// so the account's details can change half way, the way Supabase reports
// it), the database, the course lookup, the save of one round, the Feed,
// the bell, the install bar and the invite button.
// (RecentRounds.test.js and WelcomeFlow.test.js cover each screen on its
// own. This is the only test that puts the Save and the welcome together.)

const mockStore = {
  state: {},
  listeners: new Set(),
  set(patch) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  },
}
// The account's details (supabase.auth.updateUser). calls: every update
// asked for. hold: true makes the answers wait in `waiting` until the test
// lets them through, like a slow connection.
const mockAccount = { calls: [], hold: false, waiting: [] }
let mockIds = 0

jest.mock('./services/supabase', () => {
  // Every table read answers "nothing there", and a count of 3 rated rounds
  const query = () => {
    const builder = {}
    ;['select', 'eq', 'neq', 'in', 'not', 'gte', 'lt', 'or', 'order', 'limit', 'range', 'ilike', 'is', 'insert', 'update'].forEach((name) => {
      builder[name] = () => builder
    })
    builder.single = async () => ({ data: null, error: null })
    builder.maybeSingle = async () => ({ data: null, error: null })
    builder.then = (resolve, reject) => Promise.resolve({ data: [], count: 3, error: null }).then(resolve, reject)
    return builder
  }
  return {
    supabase: {
      from: () => query(),
      // (the weekly card, which the top bar reads, is simply switched off here)
      rpc: (name) => Promise.resolve(name === 'get_weekly_card'
        ? { data: { enabled: false }, error: null }
        : { data: null, error: { message: 'not used in these tests' } }),
      auth: {
        getUser: () => Promise.resolve({ data: { user: mockStore.state.user } }),
        // As Supabase does: the account's details change, and the app is
        // handed a new user object before the call returns
        updateUser: (change) => {
          mockAccount.calls.push(change)
          const answer = () => {
            const user = mockStore.state.user
            const details = { ...user.user_metadata }
            Object.entries(change.data || {}).forEach(([key, value]) => {
              if (value === null) delete details[key]
              else details[key] = value
            })
            mockStore.set({ user: { ...user, user_metadata: details } })
            return { data: {}, error: null }
          }
          if (!mockAccount.hold) return Promise.resolve().then(answer)
          return new Promise((resolve) => { mockAccount.waiting.push(() => resolve(answer())) })
        },
      },
    },
  }
})

jest.mock('./context/AuthContext', () => {
  const { useSyncExternalStore: useStore } = jest.requireActual('react')
  const subscribe = (listener) => {
    mockStore.listeners.add(listener)
    return () => mockStore.listeners.delete(listener)
  }
  return {
    AuthProvider: ({ children }) => children,
    useAuth: () => useStore(subscribe, () => mockStore.state),
  }
})

jest.mock('./services/handicapService', () => ({
  handicapService: { searchCourses: jest.fn(), getCourseTees: jest.fn(), getEstimate: jest.fn() },
  isHandicapPageReady: jest.fn(),
}))
jest.mock('./services/roundsService', () => ({
  roundsService: { saveRound: jest.fn() },
  createRoundId: () => `round-${++mockIds}`,
}))

// Parts of the app these tests don't look at
jest.mock('./components/Feed', () => {
  const { forwardRef: mockForwardRef } = jest.requireActual('react')
  return mockForwardRef(function MockFeed() { return <p>The Feed</p> })
})
jest.mock('./components/NotificationDropdown', () => () => null)
jest.mock('./components/IOSInstallPrompt', () => () => null)
jest.mock('./components/InviteButton', () => () => <button type="button">Invite friends</button>)
// (virtual: this Jest can't resolve the package's "exports" map)
jest.mock('@vercel/analytics/react', () => ({ Analytics: () => null }), { virtual: true })

const TORREY = { course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA', num_holes: 18, total_par: 72 }
const TEES = [{ tee_id: 'w', tee_name: 'White', tee_color: 'White', rating: 71.5, slope: 130, par: 72, holes: 18 }]

const today = localDateString()
const THREE_DAYS_AGO = addDays(today, -3)
const FORTY_DAYS_AGO = addDays(today, -40)
const SEVENTY_DAYS_AGO = addDays(today, -70)
// The three rounds, in the order typed on the calculator
const calculatorRounds = () => [
  { c: 'c1', t: 'w', d: FORTY_DAYS_AGO, s: 92, h: 18 },
  { c: 'c1', t: 'w', d: SEVENTY_DAYS_AGO, s: 88, h: 18 },
  { c: 'c1', t: 'w', d: THREE_DAYS_AGO, s: 95, h: 18 },
]

const HANDICAP_SENTENCE = 'Your handicap index is 14.2, and every round you post updates it. Your followers will see your rounds in their feed.'

const browserCopy = () => localStorage.getItem(CARRY_KEY)
const accountCopy = () => mockStore.state.user.user_metadata.handicap_rounds

// A brand-new golfer arrives on "Add your recent rounds" straight after
// sign-up. Their rounds are in this browser (saved by "Save these" a minute
// before the account was made). An email sign-up also carries them in its
// sign-up details; a Google sign-up does not.
function arriveAfterSignUp(signUp) {
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: calculatorRounds() }))
  mockStore.state = {
    user: {
      id: 'me',
      email: 'new@example.com',
      created_at: new Date().toISOString(),
      user_metadata: signUp === 'email' ? { username: 'nina', handicap_rounds: calculatorRounds() } : {},
    },
    profile: { id: 'me', username: 'nina', full_name: 'Nina Newbie', avatar_url: null, handicap_index: null },
    loading: false,
    rechecking: false,
    // reading the profile again after the Save brings the new handicap
    loadProfile: jest.fn(async () => {
      mockStore.set({ profile: { ...mockStore.state.profile, handicap_index: 14.2 } })
    }),
    signOut: jest.fn(async () => ({ error: null })),
  }
  window.history.replaceState(null, '', '/recent-rounds')
  return render(<App />)
}

// The Save screen as it opens: every calculator round is a row in the form
async function expectAllThreeRoundsInTheForm() {
  expect(await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)).toBeInTheDocument()
  expect(screen.getAllByRole('group', { name: /^Round \d/ })).toHaveLength(3)
  // the round from 3 days ago is one of them, not set apart for Add Round
  expect(within(screen.getByRole('group', { name: /^Round 3/ })).getByLabelText('Date played')).toHaveValue(THREE_DAYS_AGO)
  expect(screen.queryByRole('button', { name: 'Post with Add Round' })).not.toBeInTheDocument()
  expect(roundsService.saveRound).not.toHaveBeenCalled()
}

// The done card, on the same address, with no welcome screen over it
function expectTheHandicapOnTheSameScreen() {
  expect(screen.getByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  expect(screen.getByText('Your handicap index: 14.2')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Build your feed' })).not.toBeInTheDocument()
  expect(window.location.pathname).toBe('/recent-rounds')
  // all three went in, oldest first, the one from 3 days ago last
  expect(roundsService.saveRound.mock.calls.map(([r]) => r.date.slice(0, 10)))
    .toEqual([SEVENTY_DAYS_AGO, FORTY_DAYS_AGO, THREE_DAYS_AGO])
}

// "See my stats" is the next page, so the welcome screens open now. Walk to
// the last one.
async function openTheLastWelcomeScreen() {
  fireEvent.click(screen.getByRole('button', { name: 'See my stats' }))
  expect(await screen.findByRole('heading', { name: 'Build your feed' })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByText('Finding golfers for you...')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
  expect(await screen.findByRole('heading', { name: "Golf's better with your group" })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(await screen.findByRole('heading', { name: "You're all set, Nina!" })).toBeInTheDocument()
  // (a moment for the welcome's own check that "Add your recent rounds" is
  // switched on: only then could it say rounds are "ready to save")
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

// The last welcome screen for a golfer who was just shown a handicap
function expectTheHandicapOnTheLastWelcomeScreen() {
  expect(screen.getByText(HANDICAP_SENTENCE)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Post a round' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Post my first round' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Post your last round/)).not.toBeInTheDocument()
  // the rounds are saved: nothing is "ready to save" any more
  expect(screen.queryByText(/ready to save/)).not.toBeInTheDocument()
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  mockStore.listeners.clear()
  mockAccount.calls = []
  mockAccount.hold = false
  mockAccount.waiting = []
  mockIds = 0
  window.scrollTo = jest.fn()
  isHandicapPageReady.mockResolvedValue(true)
  handicapService.getCourseTees.mockResolvedValue({ data: { course: TORREY, tees: TEES }, error: null })
  roundsService.saveRound.mockImplementation(async (r) => ({ data: { id: r.id, achievements: [] }, error: null }))
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('an email sign-up with 3 calculator rounds, one from the last 8 days: one tap on Save saves them all and shows the handicap, and the welcome comes on the next page', async () => {
  arriveAfterSignUp('email')
  await expectAllThreeRoundsInTheForm()

  fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
  expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  expectTheHandicapOnTheSameScreen()
  // both copies of the calculator rounds are empty
  expect(browserCopy()).toBeNull()
  expect(accountCopy()).toBeUndefined()
  expect(mockAccount.calls).toEqual([{ data: { handicap_rounds: null } }])

  await openTheLastWelcomeScreen()
  expectTheHandicapOnTheLastWelcomeScreen()
})

test('a Google sign-up (the rounds are only in the browser): the same one tap, the same handicap, the same welcome', async () => {
  arriveAfterSignUp('google')
  await expectAllThreeRoundsInTheForm()

  fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
  expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  expectTheHandicapOnTheSameScreen()
  expect(browserCopy()).toBeNull()
  // there was no copy in the sign-up details, so nothing was sent to empty one
  expect(accountCopy()).toBeUndefined()
  expect(mockAccount.calls).toEqual([])

  await openTheLastWelcomeScreen()
  expectTheHandicapOnTheLastWelcomeScreen()
})

test('the account update is slow to answer: the button reads "Saving..." until it does, and the welcome then does not say the rounds are "ready to save"', async () => {
  mockAccount.hold = true
  arriveAfterSignUp('email')
  await expectAllThreeRoundsInTheForm()

  fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
  // the three rounds are in, the handicap has been read, and the update that
  // empties the sign-up details has been sent but not answered
  await waitFor(() => expect(mockAccount.waiting).toHaveLength(1))
  expect(roundsService.saveRound).toHaveBeenCalledTimes(3)
  expect(mockAccount.calls).toEqual([{ data: { handicap_rounds: null } }])
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)) })
  expect(screen.queryByRole('heading', { name: '3 rounds saved' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
  expect(accountCopy()).toHaveLength(3)

  // it answers: the done card shows, and the sign-up details are empty
  mockAccount.hold = false
  await act(async () => { mockAccount.waiting.shift()() })
  expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  expectTheHandicapOnTheSameScreen()
  expect(browserCopy()).toBeNull()
  expect(accountCopy()).toBeUndefined()

  await openTheLastWelcomeScreen()
  expectTheHandicapOnTheLastWelcomeScreen()
})
