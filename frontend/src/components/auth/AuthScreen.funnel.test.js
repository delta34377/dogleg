import { StrictMode } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AuthScreen from './AuthScreen'
import { storePendingInvite } from '../../utils/invite'
import { trackEvent } from '../../utils/track'
import { resetSignupFunnelForTests } from '../../utils/signupFunnel'

// The sign-up funnel's steps on the sign-in screen (AuthScreen.js, and
// utils/signupFunnel.js): auth_view when a form shows, signup_submit when a
// sign-up is sent, and email_confirmed when the code from the email works.
// Observe only: what the golfer sees and where they go is tested in the
// other AuthScreen tests and is unchanged. Never a name, email, username,
// code or id in the events.

const mockAuth = {}
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))
jest.mock('../../services/claimService', () => ({
  claimService: { claimsInstalled: jest.fn() },
}))
jest.mock('../../utils/track', () => ({ trackEvent: jest.fn() }))

const LABEL = 'Got a 6-digit code in the email? Type it here.'
const SIGNED_IN = { data: { user: { id: 'new-user' }, session: { access_token: 't' } }, error: null }

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="path">{location.pathname}</p>
}

const loginScreen = (state) => (
  <MemoryRouter initialEntries={[{ pathname: '/login', state }]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/login" element={<AuthScreen />} />
      <Route path="*" element={<WhereAmI />} />
    </Routes>
  </MemoryRouter>
)
const renderLogin = (state) => render(loginScreen(state))

const fillSignUp = ({ password = 'secret123', confirm = 'secret123' } = {}) => {
  fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'jake_g' } })
  fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Jake G' } })
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
  const [first, second] = screen.getAllByPlaceholderText('••••••••')
  fireEvent.change(first, { target: { value: password } })
  fireEvent.change(second, { target: { value: confirm } })
  fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
}

// The events by name, with their params
const sent = (name) => trackEvent.mock.calls.filter(([n]) => n === name).map(([, params]) => params)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  resetSignupFunnelForTests()
  window.scrollTo = jest.fn()
  Object.assign(mockAuth, {
    user: null,
    loading: false,
    signUp: jest.fn().mockResolvedValue({ data: { user: { id: 'new-user' }, session: null }, error: null }),
    signIn: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithPhone: jest.fn(),
    verifyPhoneOTP: jest.fn(),
    verifySignupCode: jest.fn().mockResolvedValue(SIGNED_IN),
    resendSignupEmail: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithGoogle: jest.fn().mockResolvedValue({ error: null }),
    resetPassword: jest.fn().mockResolvedValue({ data: {}, error: null }),
  })
})

afterEach(() => jest.restoreAllMocks())

describe('auth_view', () => {
  test('sent once when the screen opens: the form it opens on, and where the visitor came from', () => {
    renderLogin(undefined)
    expect(sent('auth_view')).toEqual([{ form: 'signin', from: 'direct' }])
  })

  test("the home page's sign-up buttons open the sign-up form ('direct')", () => {
    renderLogin({ mode: 'signup' })
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'direct' }])
  })

  test('where they came from, one word for each place', () => {
    const cases = [
      [{ mode: 'signup', from: '/recent-rounds' }, { form: 'signup', from: 'handicap' }],
      [{ mode: 'signin', from: '/handicap' }, { form: 'signin', from: 'handicap' }],
      [{ mode: 'signup', from: '/recent-rounds?from=recap' }, { form: 'signup', from: 'recap' }],
      [{ mode: 'signup', from: '/rounds/ABC123' }, { form: 'signup', from: 'round' }],
      [{ from: '/join/alex_fairway' }, { form: 'signup', from: 'invite' }],
      [{ mode: 'signin', from: '/j/alex_fairway/c' }, { form: 'signin', from: 'invite' }],
      [{ mode: 'signup', from: '/c/k7fx9mqa2bcd' }, { form: 'signup', from: 'claim' }],
      [{ mode: 'signin', from: '/profile' }, { form: 'signin', from: 'direct' }],
    ]
    for (const [state, expected] of cases) {
      trackEvent.mockClear()
      const { unmount } = renderLogin(state)
      expect(sent('auth_view')).toEqual([expected])
      unmount()
    }
  })

  test("an invite this browser remembered counts as 'invite', unless they came for something else", () => {
    storePendingInvite('alex_fairway', { channel: 'share' })
    const { unmount } = renderLogin({ mode: 'signup' })
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'invite' }])
    unmount()

    trackEvent.mockClear()
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'round' }])
  })

  test('sent again each time they switch form, never while they type', () => {
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'jake_g' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Jake G' } })

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to Sign In' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }))

    expect(sent('auth_view')).toEqual([
      { form: 'signup', from: 'handicap' },
      { form: 'signin', from: 'handicap' },
      { form: 'reset', from: 'handicap' },
      { form: 'signin', from: 'handicap' },
      { form: 'signup', from: 'handicap' },
    ])
  })

  test("once in development's StrictMode too (its effects run twice)", () => {
    render(<StrictMode>{loginScreen({ mode: 'signup' })}</StrictMode>)
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'direct' }])
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'direct' }, { form: 'signin', from: 'direct' }])
  })

  test('not while the session is being checked: once the form shows', () => {
    mockAuth.loading = true
    const { rerender } = renderLogin({ mode: 'signup' })
    expect(sent('auth_view')).toEqual([])
    mockAuth.loading = false
    rerender(loginScreen({ mode: 'signup' }))
    expect(sent('auth_view')).toEqual([{ form: 'signup', from: 'direct' }])
  })

  test('not for a signed-in visitor, who is sent straight on', () => {
    mockAuth.user = { id: 'me' }
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    expect(screen.getByTestId('path')).toHaveTextContent('/rounds/ABC123')
    expect(trackEvent).not.toHaveBeenCalled()
  })
})

describe('signup_submit', () => {
  test('an email sign-up that passed the form\'s checks, as it is sent', async () => {
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })

    expect(mockAuth.signUp).toHaveBeenCalledTimes(1)
    expect(sent('signup_submit')).toEqual([{ method: 'email', from: 'handicap' }])
    expect(trackEvent.mock.calls.map(([name]) => name)).toEqual(['auth_view', 'signup_submit'])
  })

  test("not when the form's own checks stop it (passwords that don't match, too short)", async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match')

    fillSignUp({ password: '12345', confirm: '12345' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Password must be at least 6 characters')

    expect(mockAuth.signUp).not.toHaveBeenCalled()
    expect(sent('signup_submit')).toEqual([])
  })

  test('sent when the sign-up is sent, even if the service then refuses it', async () => {
    mockAuth.signUp.mockResolvedValue({ data: null, error: { message: 'User already registered' } })
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('User already registered')
    expect(sent('signup_submit')).toEqual([{ method: 'email', from: 'round' }])
  })

  test('"Continue with Google" on the sign-up form', async () => {
    renderLogin({ mode: 'signup', from: '/c/k7fx9mqa2bcd' })
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }))
    await waitFor(() => expect(mockAuth.signInWithGoogle).toHaveBeenCalledTimes(1))
    expect(sent('signup_submit')).toEqual([{ method: 'google', from: 'claim' }])
  })

  test('not for "Continue with Google" on the sign-in form (a sign-in)', async () => {
    renderLogin({ mode: 'signin' })
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }))
    await waitFor(() => expect(mockAuth.signInWithGoogle).toHaveBeenCalledTimes(1))
    expect(sent('signup_submit')).toEqual([])
  })
})

describe('email_confirmed (the code from the email)', () => {
  const signUpAndWait = async (state = { mode: 'signup', from: '/rounds/ABC123' }) => {
    renderLogin(state)
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    return screen.findByRole('textbox', { name: LABEL })
  }
  const confirm = (code) => {
    fireEvent.change(screen.getByRole('textbox', { name: LABEL }), { target: { value: code } })
    fireEvent.click(screen.getByRole('button', { name: /^(Confirm|Confirming…)$/ }))
  }

  test("the code worked: email_confirmed ('code'), and signup_code_verify as before", async () => {
    await signUpAndWait()
    confirm('123456')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/rounds/ABC123'))
    expect(sent('email_confirmed')).toEqual([{ method: 'code' }])
    expect(sent('signup_code_verify')).toEqual([{ status: 'ok' }])
  })

  test("a code that didn't work: not confirmed, so nothing; the right one after it counts once", async () => {
    mockAuth.verifySignupCode
      .mockResolvedValueOnce({ data: null, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } })
      .mockResolvedValueOnce(SIGNED_IN)
    await signUpAndWait()
    confirm('000000')
    await screen.findByRole('alert')
    expect(sent('email_confirmed')).toEqual([])

    confirm('123456')
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/rounds/ABC123'))
    expect(sent('email_confirmed')).toEqual([{ method: 'code' }])
    expect(sent('signup_code_verify')).toEqual([{ status: 'invalid' }, { status: 'ok' }])
  })

  test('confirmed but not signed in (not expected): still counted, and the sign-in form opens', async () => {
    mockAuth.verifySignupCode.mockResolvedValue({ data: { user: { id: 'new-user' }, session: null }, error: null })
    await signUpAndWait()
    confirm('123456')
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument()
    expect(sent('email_confirmed')).toEqual([{ method: 'code' }])
  })

  test('the whole trip sends no name, email, username, code, address or id', async () => {
    storePendingInvite('alex_fairway', { channel: 'share' })
    await signUpAndWait({ mode: 'signup', from: '/c/k7fx9mqa2bcd' })
    confirm('123456')
    await waitFor(() => expect(sent('email_confirmed')).toHaveLength(1))
    const all = JSON.stringify(trackEvent.mock.calls)
    expect(all).not.toMatch(/jake|Jake|example\.com|alex|123456|k7fx9mqa2bcd|new-user|secret/)
  })
})
