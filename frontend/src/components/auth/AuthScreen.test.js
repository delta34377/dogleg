import { newYorkDay, recapYearFor } from '../../services/recapService'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AuthScreen from './AuthScreen'
import { storePendingInvite } from '../../utils/invite'
import { CARRY_KEY } from '../../utils/handicapRounds'

const mockAuth = {}
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="path">{location.pathname}</p>
}

// AuthScreen at /login, opened with router state (mode, from) like the app does
function renderLogin(state) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state }]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/login" element={<AuthScreen />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
}

// The headline paragraph (its two lines are separate spans)
const headline = () => screen.getByText((_, element) =>
  element.tagName === 'P' && element.textContent.startsWith('Strava for golf.'))
const isSignUpForm = () => !!screen.queryByRole('button', { name: 'Create Account' })
const isSignInForm = () => !!screen.queryByRole('button', { name: 'Sign In' })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  // (the screen starts at the top when it opens; the test browser has no scrolling)
  window.scrollTo = jest.fn()
  Object.assign(mockAuth, {
    user: null,
    loading: false,
    signUp: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signIn: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithPhone: jest.fn(),
    verifyPhoneOTP: jest.fn(),
    signInWithGoogle: jest.fn().mockResolvedValue({ error: null }),
    resetPassword: jest.fn(),
  })
})

describe('wording', () => {
  test('matches the landing page: headline and three feature points', () => {
    renderLogin({ mode: 'signup' })
    expect(headline()).toHaveTextContent('Strava for golf. Track every round. Watch your handicap drop.')
    expect(screen.getByText('📈 A real handicap, automatically')).toBeInTheDocument()
    expect(screen.getByText('🐶 A Dogleg Score for every round')).toBeInTheDocument()
    expect(screen.getByText("👥 Your friends' rounds in one feed")).toBeInTheDocument()
    expect(screen.queryByText(/Your Golf Life, Socialized/)).not.toBeInTheDocument()
  })

  test('the sign-in form says the same', () => {
    renderLogin()
    expect(isSignInForm()).toBe(true)
    expect(headline()).toHaveTextContent('Strava for golf. Track every round. Watch your handicap drop.')
  })

  test('the sign-up form keeps all its fields', () => {
    renderLogin({ mode: 'signup' })
    expect(screen.getByPlaceholderText('johndoe')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('John Doe')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toBeInTheDocument()
    expect(screen.getAllByPlaceholderText('••••••••')).toHaveLength(2)
    expect(screen.getByLabelText(/I am at least 13 years old/)).toBeInTheDocument()
    expect(screen.getByLabelText(/newsletter/)).toBeInTheDocument()
  })

  test('a visitor from a shared round still gets the round line', () => {
    renderLogin({ mode: 'signup', from: '/rounds/UM6QVL' })
    expect(screen.getByText('Create a free account to react and comment on this round.')).toBeInTheDocument()
  })
})

describe('arriving from an invite link', () => {
  test('shows who invited them, and opens on sign-up by default', () => {
    storePendingInvite('alex_fairway')
    renderLogin({ from: '/join/alex_fairway' })
    expect(isSignUpForm()).toBe(true)
    expect(screen.getByText('@alex_fairway invited you — create your free account to follow them.')).toBeInTheDocument()
  })

  test('from a friend\'s year film ("Make my film"): the line says what comes next', () => {
    const year = recapYearFor(newYorkDay(new Date()))
    storePendingInvite('alex_fairway', { channel: 'recap' })
    const { unmount } = renderLogin({ mode: 'signup', from: '/recent-rounds?from=recap' })
    expect(screen.getByText(`Make your ${year} film: create your free account, then add a few rounds you remember. You'll follow @alex_fairway.`)).toBeInTheDocument()
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.getByText(`Sign in to make your ${year} film. You'll follow @alex_fairway.`)).toBeInTheDocument()
    unmount()
    // /recent-rounds without ?from=recap (the calculator's rounds): the usual line
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(screen.getByText('@alex_fairway invited you — create your free account to follow them.')).toBeInTheDocument()
  })

  test('from a friend\'s year film: the sign-up success says where the email link leads', async () => {
    storePendingInvite('alex_fairway', { channel: 'recap' })
    renderLogin({ mode: 'signup', from: '/recent-rounds?from=recap' })
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'new_golfer' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Golfer' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    for (const box of screen.getAllByPlaceholderText('••••••••')) {
      fireEvent.change(box, { target: { value: 'secret123' } })
    }
    fireEvent.click(screen.getByRole('checkbox', { name: /Terms/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByText('Check your email to confirm your account! The link takes you to add your rounds and make your film.')).toBeInTheDocument()
    expect(mockAuth.signUp.mock.calls[0][3]).toBe('/recent-rounds?from=recap')
  })

  test('Log in from the invite page opens sign-in, with a matching line', () => {
    storePendingInvite('alex_fairway')
    renderLogin({ mode: 'signin', from: '/join/alex_fairway' })
    expect(isSignInForm()).toBe(true)
    expect(screen.getByText('Sign in to follow @alex_fairway.')).toBeInTheDocument()

    // Switching to sign-up switches the line too
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }))
    expect(screen.getByText('@alex_fairway invited you — create your free account to follow them.')).toBeInTheDocument()
  })

  test('the short /j/ link from a share image counts as the same invite', async () => {
    storePendingInvite('alex_fairway', { channel: 'recap' })
    renderLogin({ mode: 'signin', from: '/j/alex_fairway/r' })
    expect(screen.getByText('Sign in to follow @alex_fairway.')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'pal@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    // the Feed, where the invite is applied (not back to /j/..., which
    // would forget it for a signed-in user)
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/))
  })

  test('no remembered invite (expired, storage blocked): no invite line', () => {
    renderLogin({ mode: 'signup', from: '/join/alex_fairway' })
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument()
  })

  test('a junk invite in storage is never shown', () => {
    localStorage.setItem('dogleg_pending_invite', JSON.stringify({ username: '<img src=x>', savedAt: Date.now() }))
    renderLogin({ mode: 'signup' })
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument()
  })

  test('the line shows on the landing-page sign-up too, while the invite is remembered', () => {
    storePendingInvite('alex_fairway')
    renderLogin({ mode: 'signup' })
    expect(screen.getByText('@alex_fairway invited you — create your free account to follow them.')).toBeInTheDocument()
  })

  test('after signing in they go to the Feed, where the invite is applied', async () => {
    storePendingInvite('alex_fairway')
    renderLogin({ mode: 'signin', from: '/join/alex_fairway' })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'pal@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/))
    expect(mockAuth.signIn).toHaveBeenCalledWith('pal@example.com', 'secret123')
  })

  test("the sign-up confirmation email opens the Feed, not the invite page", async () => {
    storePendingInvite('alex_fairway')
    renderLogin({ from: '/join/alex_fairway' })
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'newbie' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Bie' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    const [password, confirm] = screen.getAllByPlaceholderText('••••••••')
    fireEvent.change(password, { target: { value: 'secret123' } })
    fireEvent.change(confirm, { target: { value: 'secret123' } })
    fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() => expect(mockAuth.signUp).toHaveBeenCalled())
    expect(mockAuth.signUp.mock.calls[0][3]).toBe('/')
    expect(await screen.findByText('Check your email to confirm your account!')).toBeInTheDocument()
  })

  test('Google sign-in does not save the invite page as the place to come back to', async () => {
    storePendingInvite('alex_fairway')
    sessionStorage.setItem('redirectAfterLogin', '/rounds/OLD')
    renderLogin({ from: '/join/alex_fairway' })
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }))

    await waitFor(() => expect(mockAuth.signInWithGoogle).toHaveBeenCalled())
    expect(sessionStorage.getItem('redirectAfterLogin')).toBeNull()
  })

  test('an already signed-in visitor goes to the Feed', () => {
    storePendingInvite('alex_fairway')
    mockAuth.user = { id: 'me' }
    renderLogin({ from: '/join/alex_fairway' })
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/)
  })
})

// Without a remembered invite nobody is followed automatically, so the
// Feed would be a dead end: they go back to the invite link, which (signed
// in) opens the inviter's profile with its Follow button.
// The film's end screen tells golfers to post it to Instagram with the Link
// sticker, so its sign-up is often opened in Instagram's own browser, where
// Google refuses to sign in. The Google button is hidden there whichever
// page the golfer came from. These tests cover a friend's film and an
// invite link, which have a link to go back to. Claim links are in
// AuthScreen.claim.test.js, every other way in is in
// AuthScreen.fixes.test.js.
describe('in-app browsers, from a friend\'s year film or an invite link', () => {
  const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75'
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const HINT = 'Signed up with Google? Go back to the link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
  // (on the sign-up form, to someone with no account yet; final pass round 2)
  const SIGNUP_HINT = 'Want to use Google? Go back to the link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
  afterEach(() => jest.restoreAllMocks())

  test('Make my film inside Instagram: no Google button; the film line and the email form stay', () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    const year = recapYearFor(newYorkDay(new Date()))
    storePendingInvite('alex_fairway', { channel: 'recap' })
    renderLogin({ mode: 'signup', from: '/recent-rounds?from=recap' })
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Or continue with email')).not.toBeInTheDocument()
    expect(screen.getByText(`Make your ${year} film: create your free account, then add a few rounds you remember. You'll follow @alex_fairway.`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toBeInTheDocument()
    expect(screen.getByText(SIGNUP_HINT)).toBeInTheDocument()
    expect(screen.queryByText(/Signed up with Google\?/)).not.toBeInTheDocument()
    // signing in instead: no Google either, and the line for an account
    // made with Google
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.getByText(HINT)).toBeInTheDocument()
  })

  test('an invite link (or the landing\'s Log in) inside Instagram: no Google button', () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    storePendingInvite('alex_fairway', { channel: 'recap' })
    for (const [state, hint] of [[{ from: '/join/alex_fairway' }, SIGNUP_HINT], [{ mode: 'signin', from: '/j/alex_fairway/r' }, HINT]]) {
      const { unmount } = renderLogin(state)
      expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
      expect(screen.getByText(hint)).toBeInTheDocument()
      unmount()
    }
  })

  test('Safari or Chrome keeps Google, with no hint', () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(SAFARI)
    storePendingInvite('alex_fairway', { channel: 'recap' })
    for (const state of [{ mode: 'signup', from: '/recent-rounds?from=recap' }, { from: '/join/alex_fairway' }]) {
      const { unmount } = renderLogin(state)
      expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
      expect(screen.queryByText(/(Signed up with|Want to use) Google\?/)).not.toBeInTheDocument()
      unmount()
    }
  })
})

describe('arriving from an invite link the browser could not remember', () => {
  const blockStorage = () => {
    const blocked = () => { throw new Error('SecurityError') }
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
  }

  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('after signing in they go back to the invite link', async () => {
    blockStorage()
    renderLogin({ mode: 'signin', from: '/join/alex_fairway' })
    expect(screen.queryByText(/follow @alex_fairway/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'pal@example.com' } })
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/join/alex_fairway'))
  })

  test("the sign-up confirmation email opens the invite link (the inviter's profile)", async () => {
    renderLogin({ from: '/join/alex_fairway' }) // nothing remembered
    expect(isSignUpForm()).toBe(true)
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'newbie' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Bie' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    const [password, confirm] = screen.getAllByPlaceholderText('••••••••')
    fireEvent.change(password, { target: { value: 'secret123' } })
    fireEvent.change(confirm, { target: { value: 'secret123' } })
    fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() => expect(mockAuth.signUp).toHaveBeenCalled())
    expect(mockAuth.signUp.mock.calls[0][3]).toBe('/join/alex_fairway')
  })

  test("a remembered invite from someone else doesn't count", () => {
    storePendingInvite('someone_else')
    mockAuth.user = { id: 'me' }
    renderLogin({ from: '/join/alex_fairway' })
    expect(screen.getByTestId('path')).toHaveTextContent('/join/alex_fairway')
  })
})


describe('arriving from the handicap calculator ("Save these and keep it automatic")', () => {
  const carry = (n) => localStorage.setItem(CARRY_KEY, JSON.stringify({
    savedAt: Date.now(),
    rounds: Array.from({ length: n }, (_, i) => ({ c: 'c1', t: 'w', d: `2026-10-0${i + 1}`, s: 88 + i, h: 18 })),
  }))

  test('says the rounds will be waiting, saved only when the golfer taps Save', () => {
    carry(3)
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(isSignUpForm()).toBe(true)
    expect(screen.getByText('Create your free account and your 3 rounds will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
  })

  test('the email sign-up comes back to "Add your recent rounds"', async () => {
    carry(1)
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(screen.getByText(/your 1 round will be waiting/)).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'newbie' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'New Bie' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'new@example.com' } })
    screen.getAllByPlaceholderText('••••••••').forEach((box) => fireEvent.change(box, { target: { value: 'secret1' } }))
    const terms = screen.queryByRole('checkbox', { name: /terms/i })
    if (terms) fireEvent.click(terms)
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(mockAuth.signUp).toHaveBeenCalled())
    expect(mockAuth.signUp.mock.calls[0][3]).toBe('/recent-rounds')
  })

  test('no rounds waiting, or another page: no line', () => {
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(screen.queryByText(/will be waiting/)).not.toBeInTheDocument()
  })
})
