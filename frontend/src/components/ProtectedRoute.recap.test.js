import { StrictMode } from 'react'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import ProtectedRoute from './ProtectedRoute'
import { CARRY_METADATA_KEY } from '../utils/handicapRounds'

// A new golfer who signed up from a friend's year film (Make my film on
// /j/<username>/r, InvitePage.js) lands on "Add rounds you played in
// {year}" (/recent-rounds?from=recap). The welcome screen waits while they
// are there, as for rounds carried over from the handicap calculator, and
// through the first film it opens (/recap, from the done screen's "Watch
// my {year} film"), and shows on the next page they open after that
// (ProtectedRoute.js). It never waits again in that visit to the app.

// (its "Take me to my feed" is finish(null) in WelcomeFlow.js: onDone only)
jest.mock('./WelcomeFlow', () => ({ onDone }) => (
  <div>
    <p>welcome screen</p>
    <button type="button" onClick={() => onDone?.()}>Take me to my feed</button>
  </div>
))
jest.mock('./UsernameSetup', () => () => <p>pick a username</p>)

let mockAuth
jest.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))

let goTo
function Navigator() {
  goTo = useNavigate()
  return null
}

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="where">{`${location.pathname}${location.search} ${JSON.stringify(location.state)}`}</p>
}

function Here() {
  const location = useLocation()
  return <p data-testid="here">{`${location.pathname}${location.search}`}</p>
}

const renderAt = (path, { strict = false } = {}) => {
  const tree = (
    <MemoryRouter initialEntries={[path]}>
      <Navigator />
      <Routes>
        <Route path="/login" element={<WhereAmI />} />
        <Route path="*" element={<ProtectedRoute><p>the app</p><Here /></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>
  )
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}
const go = (path) => act(() => { goTo(path) })
const back = () => act(() => { goTo(-1) })
const seesPage = () => {
  expect(screen.getByText('the app')).toBeInTheDocument()
  expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()
}
const seesWelcome = () => {
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
  expect(screen.queryByText('the app')).not.toBeInTheDocument()
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {}) // React Router's v7 notices
  localStorage.clear()
  sessionStorage.clear()
  // A brand-new account: the welcome screen is due
  mockAuth = {
    user: { id: 'u1', created_at: new Date().toISOString(), user_metadata: {} },
    profile: { id: 'u1', username: 'jake_g' },
    loading: false,
    rechecking: false,
  }
})

afterEach(() => jest.restoreAllMocks())

test('on /recent-rounds?from=recap a brand-new golfer sees the page, not the welcome screen', () => {
  renderAt('/recent-rounds?from=recap')
  expect(screen.getByText('the app')).toBeInTheDocument()
  expect(screen.queryByText('welcome screen')).not.toBeInTheDocument()
})

test('other query parameters alongside it (e.g. the confirmation link\'s) still count', () => {
  renderAt('/recent-rounds?from=recap&code=abc123')
  expect(screen.getByText('the app')).toBeInTheDocument()
})

test('/recent-rounds without it (and no calculator rounds) gets the welcome screen as before', () => {
  for (const path of ['/recent-rounds', '/recent-rounds?from=feed', '/recent-rounds?from=RECAP', '/recent-rounds?recap=1']) {
    const { unmount } = renderAt(path)
    expect(screen.getByText('welcome screen')).toBeInTheDocument()
    unmount()
  }
})

test('from=recap on another page does not hold the welcome screen', () => {
  for (const path of ['/recap?from=recap', '/add?from=recap', '/?from=recap']) {
    const { unmount } = renderAt(path)
    expect(screen.getByText('welcome screen')).toBeInTheDocument()
    unmount()
  }
})

test('it keeps waiting while they stay on the page (even if the query is dropped) and through their first film, and shows on the next page', () => {
  renderAt('/recent-rounds?from=recap')
  seesPage()
  go('/recent-rounds')
  seesPage()
  // The done screen's "Watch my {year} film" opens /recap: the film, not
  // the welcome screen
  go('/recap')
  seesPage()
  // (the film's own address changes keep it: ?year=)
  go('/recap?year=2026')
  seesPage()
  // Closing the film (to the Feed): the welcome screen
  go('/')
  seesWelcome()
})

test('after the film, the very next page shows the welcome screen, whichever it is', () => {
  // Back to "Add rounds" (the film's "Add past rounds", or Back)
  renderAt('/recent-rounds?from=recap')
  go('/recap')
  seesPage()
  go('/recent-rounds?from=recap')
  seesWelcome()
  // ...and it never waits again (not on a second film either)
  go('/recap')
  seesWelcome()
})

test('the browser Back button from the film counts as the next page too', () => {
  renderAt('/recent-rounds?from=recap')
  go('/recap')
  seesPage()
  back()
  seesWelcome()
})

// Final pass round 1: back from the film on "Add rounds" (whose form was
// unmounted under the welcome screen), "Take me to my feed" goes to the Feed
test('back from the film on Add rounds, closing the welcome screen goes to the Feed', () => {
  renderAt('/recent-rounds?from=recap')
  go('/recap')
  back()
  seesWelcome()
  act(() => { screen.getByRole('button', { name: 'Take me to my feed' }).click() })
  seesPage()
  expect(screen.getByTestId('here')).toHaveTextContent(/^\/$/)
  // (it replaced "Add rounds" in history: Back doesn't open the empty form)
  back()
  expect(screen.queryByTestId('here')?.textContent).not.toBe('/recent-rounds?from=recap')
})

// Final pass round 2: the film's own "Add past rounds" (router state
// fromFilm) is the page after the film, so the welcome screen shows there;
// closing it went to the Feed, away from the page they had asked for
test("over the film's own Add past rounds, closing the welcome screen stays on that page", () => {
  renderAt('/recent-rounds?from=recap')
  go('/recap')
  act(() => { goTo('/recent-rounds?from=recap', { state: { fromFilm: true, filmRounds: [] } }) })
  seesWelcome()
  act(() => { screen.getByRole('button', { name: 'Take me to my feed' }).click() })
  seesPage()
  expect(screen.getByTestId('here')).toHaveTextContent('/recent-rounds?from=recap')
})

test('anywhere else, closing the welcome screen stays on the page, as before', () => {
  for (const [path, steps] of [['/stats', []], ['/recent-rounds', []], ['/recent-rounds?from=recap', ['/recap', '/stats']]]) {
    const { unmount } = renderAt(path)
    steps.forEach((step) => go(step))
    seesWelcome()
    act(() => { screen.getByRole('button', { name: 'Take me to my feed' }).click() })
    seesPage()
    expect(screen.getByTestId('here')).toHaveTextContent(steps.length ? steps[steps.length - 1] : path)
    unmount()
  }
})

test('a golfer who never opens their film gets the welcome screen on the first other page, and from=recap never holds it again', () => {
  renderAt('/recent-rounds?from=recap')
  seesPage()
  go('/stats')
  seesWelcome()
  go('/recent-rounds?from=recap')
  seesWelcome()
  // /recap after a detour is not the film the trip opened
  go('/recap')
  seesWelcome()
})

test('/recap opened any other way shows the welcome screen first, as before', () => {
  for (const path of ['/recap', '/recap?year=2026']) {
    const { unmount } = renderAt(path)
    seesWelcome()
    unmount()
  }
  // Through another page first
  renderAt('/')
  seesWelcome()
  go('/recap')
  seesWelcome()
})

test('calculator rounds hold it on /recent-rounds only, as before: /recap after them shows the welcome screen', () => {
  mockAuth.user.user_metadata = { [CARRY_METADATA_KEY]: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }] }
  renderAt('/recent-rounds')
  seesPage()
  go('/recap')
  seesWelcome()
})

test('the same trip under StrictMode (rendering twice changes nothing)', () => {
  renderAt('/recent-rounds?from=recap', { strict: true })
  seesPage()
  go('/recap')
  seesPage()
  go('/')
  seesWelcome()
})

test("another golfer signing in on this phone doesn't inherit the trip", () => {
  renderAt('/recent-rounds?from=recap')
  seesPage()
  mockAuth = {
    ...mockAuth,
    user: { id: 'u2', created_at: new Date().toISOString(), user_metadata: {} },
    profile: { id: 'u2', username: 'sam_g' },
  }
  go('/recap')
  seesWelcome()
})

test('after leaving, coming back to plain /recent-rounds shows the welcome screen', () => {
  renderAt('/recent-rounds?from=recap')
  go('/stats')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
  go('/recent-rounds')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('calculator rounds still hold it as before, without from=recap', () => {
  // Rounds carried over from the handicap calculator, in the sign-up details
  mockAuth.user.user_metadata = { [CARRY_METADATA_KEY]: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }] }
  renderAt('/recent-rounds')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/')
  expect(screen.getByText('welcome screen')).toBeInTheDocument()
})

test('an account that is not new never sees the welcome screen there or anywhere', () => {
  mockAuth.user.created_at = '2025-01-01T00:00:00Z'
  renderAt('/recent-rounds?from=recap')
  expect(screen.getByText('the app')).toBeInTheDocument()
  go('/recap')
  expect(screen.getByText('the app')).toBeInTheDocument()
})

test('a username still comes first', () => {
  mockAuth.profile = { id: 'u1', username: null }
  renderAt('/recent-rounds?from=recap')
  expect(screen.getByText('pick a username')).toBeInTheDocument()
})

test('signed out: to /login, coming back to the same address, query included', () => {
  mockAuth = { user: null, profile: null, loading: false, rechecking: false }
  renderAt('/recent-rounds?from=recap')
  expect(screen.getByTestId('where')).toHaveTextContent('/login {"from":"/recent-rounds?from=recap"}')
})
