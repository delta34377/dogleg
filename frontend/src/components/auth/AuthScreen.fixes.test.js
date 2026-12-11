import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AuthScreen, { describeResendError } from './AuthScreen'
import { storePendingClaim, readPendingClaim, peekPendingClaimArmed } from '../../utils/pendingClaim'
import { storePendingInvite } from '../../utils/invite'
import { storePendingAction, PENDING_ACTION_ARMED_KEY } from '../../utils/pendingAction'
import { trackEvent } from '../../utils/track'
import { CARRY_KEY } from '../../utils/handicapRounds'

// The sign-in / sign-up screen (AuthScreen.js): five things a golfer sees
// there, fixed in December 2026.
//  1. The screen opens at the top, whichever page they came from. The page
//     after a sign-in opens at its top too.
//  2. A red message such as "Passwords do not match" shows just above the
//     button they tapped, in view, and goes when they change the form.
//  3. Signing in before the email is confirmed says so, on the
//     check-your-email panel. That panel can send the email again.
//  4. Under "Continue with Google" there is one line about the Terms, the
//     Privacy Policy and "at least 13 years old".
//  5. Inside Instagram, Facebook, TikTok or WhatsApp there is no Google
//     button, whichever page they came from.
// The tests are grouped the same way. Some guard what must stay as it was:
// typing never moves the screen, Google still starts with one tap, a wrong
// password still reads "Invalid email or password".

const mockAuth = {}
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))
jest.mock('../../services/claimService', () => ({
  claimService: { claimsInstalled: jest.fn() },
}))
jest.mock('../../utils/track', () => ({ trackEvent: jest.fn() }))

const TOKEN = 'k7fx9mqa2bcd'
const CLAIM_FROM = `/c/${TOKEN}`
const LABEL = 'Got a 6-digit code in the email? Type it here.'
const NOT_CONFIRMED = "Your email isn't confirmed yet. Tap the link in the email we sent you. Can't find it, or the link no longer works? Send it again below."
// after a sign-in before confirming (an email really goes out)
const SENT = 'Sent. Use the newest email: older ones stop working.'
// after a sign-up (true whether or not an email went out)
const ASKED = 'Asked for a new email. Use the newest one: older ones stop working. Still nothing? You may already have an account: sign in below.'
const WAIT = 'Too soon to send another email. Wait a minute, then try again.'
const LATER = "Can't send another email right now. Try again later."
const COULD_NOT_SEND = "Couldn't send the email. Check your connection and try again."
const DIDNT_WORK = "That code didn't work. Check the numbers and try again, or send the email again below."
const ROUNDS_STAY = "Your calculator rounds stay in this browser, so they won't be waiting there."
const GOOGLE_LINE = 'By continuing with Google, you confirm you are at least 13 years old and agree to the Terms of Service and Privacy Policy.'
const OPEN_THIS_PAGE = 'Open this page in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
const GO_BACK = 'Go back to the link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const IN_APP = {
  Instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75',
  Facebook: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.30.106;FBBV/1;FBDV/iPhone15,2]',
  TikTok: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.0.0 JsSdk/2.0',
  WhatsApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.20.71',
}
const NOT_CONFIRMED_ERROR = { name: 'AuthApiError', status: 400, code: 'email_not_confirmed', message: 'Email not confirmed' }

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="path">{location.pathname}</p>
}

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

const fillSignUp = ({ password = 'secret123', confirm = 'secret123' } = {}) => {
  fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'jake_g' } })
  fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Jake G' } })
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
  const [first, second] = screen.getAllByPlaceholderText('••••••••')
  fireEvent.change(first, { target: { value: password } })
  fireEvent.change(second, { target: { value: confirm } })
  fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
}

const fillSignIn = (email = 'jake@example.com') => {
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: email } })
  fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
}

// a comes before b on the page
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const googleButton = () => screen.queryByRole('button', { name: /Continue with Google/ })
const useBrowser = (userAgent) => jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent)
// Moves the clock on. (The send-again button answers "Too soon…" by itself
// for a minute after this screen's own sign-up or its own last send.)
const later = (ms) => {
  const now = Date.now()
  jest.spyOn(Date, 'now').mockReturnValue(now + ms)
}
const A_MINUTE = 61 * 1000
const carryRounds = (count = 1) => localStorage.setItem(CARRY_KEY, JSON.stringify({
  savedAt: Date.now(),
  rounds: Array.from({ length: count }, (_, i) => ({ c: `c${i}`, t: 'w', d: '2026-10-01', s: 88 + i, h: 18 })),
}))

let scrollIntoView

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.scrollTo = jest.fn()
  scrollIntoView = jest.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  useBrowser(SAFARI)
  Object.assign(mockAuth, {
    user: null,
    loading: false,
    signUp: jest.fn().mockResolvedValue({ data: { user: { id: 'new-user' }, session: null }, error: null }),
    signIn: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithPhone: jest.fn(),
    verifyPhoneOTP: jest.fn(),
    verifySignupCode: jest.fn().mockResolvedValue({ data: { user: { id: 'new-user' }, session: { access_token: 't' } }, error: null }),
    resendSignupEmail: jest.fn().mockResolvedValue({ data: { user: null, session: null }, error: null }),
    signInWithGoogle: jest.fn().mockResolvedValue({ error: null }),
    resetPassword: jest.fn().mockResolvedValue({ data: {}, error: null }),
  })
})

afterEach(() => {
  delete Element.prototype.scrollIntoView
  jest.restoreAllMocks()
})

describe('the screen opens at the top', () => {
  test('arriving from the calculator\'s Save button: the screen opens at the top', () => {
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: [{ c: 'c1', t: 'w', d: '2026-10-01', s: 88, h: 18 }] }))
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    // ...and nothing else about the arrival changed: still the sign-up form,
    // with the calculator's line
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByText(/your 1 round will be waiting/)).toBeInTheDocument()
  })

  test('Sign In, Forgot password?, Back to Sign In, Sign Up: each form starts at the top', () => {
    renderLogin({ mode: 'signup' })
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Sign In' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }))
    expect(window.scrollTo).toHaveBeenCalledTimes(2)
  })

  test('typing in the form never moves the screen', () => {
    renderLogin({ mode: 'signup' })
    window.scrollTo.mockClear()
    fillSignUp()
    expect(window.scrollTo).not.toHaveBeenCalled()
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  test('a browser that cannot scroll this way: the screen still opens', () => {
    window.scrollTo = undefined
    renderLogin({ mode: 'signup' })
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
  })

  // The page after a sign-in opens at its top too. (The signed-in app does
  // that itself for every page except the Feed.)
  test('after signing in, the next page opens at its top', async () => {
    renderLogin({ mode: 'signin' })
    fillSignIn()
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/'))
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })

  test('after typing the code from the email, the next page opens at its top', async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    const box = await screen.findByRole('textbox', { name: LABEL })
    window.scrollTo.mockClear()
    fireEvent.change(box, { target: { value: '123456' } })
    // (typing the code moves nothing)
    expect(window.scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/'))
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })

  test('a sign-up that signs in at once (no email to confirm): the next page opens at its top', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { user: { id: 'u' }, session: { access_token: 't' } }, error: null })
    renderLogin({ mode: 'signup' })
    fillSignUp()
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByTestId('path')).toHaveTextContent('/')
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })

  test('when the app notices the sign-in before the screen does, the next page still opens at its top', () => {
    const { rerender } = renderLogin({ mode: 'signin', from: '/stats' })
    window.scrollTo.mockClear()
    mockAuth.user = { id: 'u1' }
    rerender(
      <MemoryRouter initialEntries={[{ pathname: '/login', state: { mode: 'signin', from: '/stats' } }]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/login" element={<AuthScreen />} />
          <Route path="*" element={<WhereAmI />} />
        </Routes>
      </MemoryRouter>
    )
    expect(screen.getByTestId('path')).toHaveTextContent('/stats')
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })
})

describe('a red message shows just above the button they tapped, in view', () => {
  test('"Passwords do not match" shows just above Create Account, in view and with focus', () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    const focus = jest.spyOn(HTMLElement.prototype, 'focus')
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(/^Passwords do not match$/)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    const [, confirm] = screen.getAllByPlaceholderText('••••••••')
    expect(follows(confirm, alert)).toBe(true)
    expect(follows(screen.getByLabelText(/newsletter/), alert)).toBe(true)
    expect(follows(alert, screen.getByRole('button', { name: 'Create Account' }))).toBe(true)
    // brought to the middle of the screen, with focus on it (moving focus
    // off the text box should put a phone's keyboard away)
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect(scrollIntoView.mock.instances[0]).toBe(alert)
    expect(alert).toHaveFocus()
    // (focus itself must not scroll: the one scroll is the one to the middle)
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(mockAuth.signUp).not.toHaveBeenCalled()
  })

  test('the same mistake a second time: the message is brought into view again', () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  test('fixing the passwords and sending again: the message goes', async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fireEvent.change(screen.getAllByPlaceholderText('••••••••')[1], { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('a refused sign-up: the message shows just above Create Account', async () => {
    mockAuth.signUp.mockResolvedValue({ data: null, error: { status: 429, message: 'email rate limit exceeded' } })
    renderLogin({ mode: 'signup' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('email rate limit exceeded')
    expect(follows(screen.getByLabelText(/newsletter/), alert)).toBe(true)
    expect(follows(alert, screen.getByRole('button', { name: 'Create Account' }))).toBe(true)
    expect(scrollIntoView.mock.instances[scrollIntoView.mock.instances.length - 1]).toBe(alert)
  })

  test('"Invalid email or password" shows just above Sign In', async () => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/^Invalid email or password$/)
    expect(follows(screen.getByPlaceholderText('••••••••'), alert)).toBe(true)
    expect(follows(alert, screen.getByRole('button', { name: 'Sign In' }))).toBe(true)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  })

  test('a reset email that could not be sent: the message shows just above Send Reset Instructions', async () => {
    mockAuth.resetPassword.mockResolvedValue({ data: null, error: { message: 'email rate limit exceeded' } })
    renderLogin({ mode: 'signin' })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Instructions' }))
    const alert = await screen.findByRole('alert')
    expect(follows(screen.getByPlaceholderText('your@email.com'), alert)).toBe(true)
    expect(follows(alert, screen.getByRole('button', { name: 'Send Reset Instructions' }))).toBe(true)
  })

  test('moving to another form takes the message away', () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // The message was about their last try. Once they start fixing it, it
  // would only sit there, right above the button, saying something that is
  // no longer true.
  test('changing the form takes the message away, before anything is sent', async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp({ confirm: 'secret124' })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match')
    window.scrollTo.mockClear()
    scrollIntoView.mockClear()
    fireEvent.change(screen.getAllByPlaceholderText('••••••••')[1], { target: { value: 'secret123' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockAuth.signUp).not.toHaveBeenCalled()
    // ...and the screen stays where it is while they type
    expect(window.scrollTo).not.toHaveBeenCalled()
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  test('on the sign-in form, typing takes "Invalid email or password" away', async () => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret124' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('on the reset form, typing takes the message away', async () => {
    mockAuth.resetPassword.mockResolvedValue({ data: null, error: { message: 'email rate limit exceeded' } })
    renderLogin({ mode: 'signin' })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Instructions' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake2@example.com' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('signing in before the email is confirmed', () => {
  const signInUnconfirmed = async (state = { mode: 'signin' }) => {
    mockAuth.signIn.mockResolvedValue({ data: { user: null, session: null }, error: NOT_CONFIRMED_ERROR })
    renderLogin(state)
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    return screen.findByRole('textbox', { name: LABEL })
  }

  test('the right password before confirming: the check-your-email panel says why, not "Invalid email or password"', async () => {
    await signInUnconfirmed()
    expect(screen.getByRole('status')).toHaveTextContent(NOT_CONFIRMED)
    // (the whole sentence and nothing more)
    expect(screen.getByText(NOT_CONFIRMED)).toBeInTheDocument()
    expect(screen.getByText('We sent it to jake@example.com.')).toBeInTheDocument()
    expect(screen.getByText('Not there? Check your spam or junk folder.')).toBeInTheDocument()
    expect(screen.queryByText('Invalid email or password')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/Email not confirmed/)).not.toBeInTheDocument()
    // the sign-in form, Google and the bottom toggle make way, as after a sign-up
    expect(screen.queryByRole('button', { name: 'Sign In' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('••••••••')).not.toBeInTheDocument()
    expect(googleButton()).not.toBeInTheDocument()
    expect(screen.queryByText(/Don't have an account\?/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Didn't get it? Send it again" })).toBeInTheDocument()
    // nothing sent or checked until they ask, and nothing stored
    expect(mockAuth.resendSignupEmail).not.toHaveBeenCalled()
    expect(mockAuth.verifySignupCode).not.toHaveBeenCalled()
    expect(JSON.stringify({ ...localStorage })).not.toContain('jake@example.com')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('jake@example.com')
  })

  test('the same when the sign-in service only says "Email not confirmed" in words', async () => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: { status: 400, message: 'Email not confirmed' } })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_CONFIRMED)
  })

  test('the same when only the answer\'s code says so, whatever its words', async () => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: { status: 400, code: 'email_not_confirmed', message: 'Please verify your address' } })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_CONFIRMED)
  })

  test.each([
    ['a wrong password or no account', { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' }],
    ['no connection', { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }],
    ['too many tries', { status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' }],
  ])('%s: still "Invalid email or password", no panel', async (_name, error) => {
    mockAuth.signIn.mockResolvedValue({ data: null, error })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Invalid email or password$/)
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Didn't get it? Send it again" })).not.toBeInTheDocument()
  })

  test('the code typed on that panel signs them in and goes on to the claim page, the round still waiting', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    await signInUnconfirmed({ mode: 'signin', from: CLAIM_FROM })
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    expect(screen.getByText("Confirm your email to save your round from @mike's scorecard. Nothing posts until you tap Save Round.")).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: LABEL }), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(CLAIM_FROM))
    expect(mockAuth.verifySignupCode).toHaveBeenCalledWith('jake@example.com', '123456')
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
  })

  test('"Already confirmed? Sign in": back to the sign-in form with the email in, password empty', async () => {
    await signInUnconfirmed()
    fireEvent.click(screen.getByRole('button', { name: 'Already confirmed? Sign in' }))
    // (the button is ready again: not left reading "Signing in...")
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeEnabled()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('jake@example.com')
    expect(screen.getByPlaceholderText('••••••••')).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(googleButton()).toBeInTheDocument()
  })

  test('"Wrong email? Start again": an empty sign-up form, and the round is no longer marked for this sign-in', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    await signInUnconfirmed({ mode: 'signin', from: CLAIM_FROM })
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(peekPendingClaimArmed()).toBeNull()
    expect(readPendingClaim()).not.toBeNull()
  })

  test('from the calculator or a shared round: the line above the panel says "Confirm your email…"', async () => {
    carryRounds(3)
    const { unmount } = renderLogin({ mode: 'signin', from: '/recent-rounds' })
    expect(screen.getByText('Sign in and your 3 rounds will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
    mockAuth.signIn.mockResolvedValue({ data: null, error: NOT_CONFIRMED_ERROR })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('Confirm your email and your 3 rounds will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
    expect(screen.queryByText(/^Sign in and your/)).not.toBeInTheDocument()
    unmount()

    renderLogin({ mode: 'signin', from: '/rounds/ABC123' })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('Confirm your email to react and comment on this round.')).toBeInTheDocument()
    expect(screen.queryByText('Sign in to react and comment on this round.')).not.toBeInTheDocument()
  })

  test('after a sign-up, the calculator line and the saved-reaction line say "Confirm your email…" too', async () => {
    carryRounds(1)
    const { unmount } = renderLogin({ mode: 'signup', from: '/recent-rounds' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('Confirm your email and your 1 round will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
    expect(screen.queryByText(/^Create your free account and your/)).not.toBeInTheDocument()
    // "Wrong email? Start again": the form's own line again
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    expect(screen.getByText('Create your free account and your 1 round will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
    unmount()

    // a tapped reaction waiting on that round
    storePendingAction({ kind: 'reaction', reaction: 'fire', roundId: '11111111-1111-4111-8111-111111111111', code: 'ABC123', author: 'mike' })
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    expect(screen.getByText('Create a free account to send your 🔥 to @mike.')).toBeInTheDocument()
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('Confirm your email to send your 🔥 to @mike.')).toBeInTheDocument()
  })

  test('a code that confirms without signing in: the sign-in form opens with their email in', async () => {
    mockAuth.verifySignupCode.mockResolvedValue({ data: { user: { id: 'u' }, session: null }, error: null })
    await signInUnconfirmed()
    fireEvent.change(screen.getByRole('textbox', { name: LABEL }), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('jake@example.com')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
  })
})

describe('"Didn\'t get it? Send it again" on the check-your-email panel', () => {
  const signUpAndWait = async (state = { mode: 'signup' }) => {
    renderLogin(state)
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    return screen.findByRole('textbox', { name: LABEL })
  }
  // ...and a minute has gone by, so the button asks for a new email
  const signUpAndWaitAMinute = async (state) => {
    const box = await signUpAndWait(state)
    later(A_MINUTE)
    return box
  }
  const signInUnconfirmed = async (state = { mode: 'signin' }) => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: NOT_CONFIRMED_ERROR })
    renderLogin(state)
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    return screen.findByRole('textbox', { name: LABEL })
  }
  const resendButton = () => screen.getByRole('button', { name: /^(Didn't get it\? Send it again|Sending…)$/ })

  test('a minute after a sign-up: one new email is asked for, and the line says "Asked for a new email…"', async () => {
    await signUpAndWaitAMinute({ mode: 'signup', from: '/recent-rounds' })
    // below Confirm, above the two ways out, a full-size tap target
    expect(follows(screen.getByRole('button', { name: 'Confirm' }), resendButton())).toBe(true)
    expect(follows(resendButton(), screen.getByRole('button', { name: 'Wrong email? Start again' }))).toBe(true)
    expect(resendButton()).toHaveClass('min-h-[44px]')
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    // (the sign-up itself sent the sign-up funnel's auth_view and signup_submit)
    const trackedBefore = trackEvent.mock.calls.length

    fireEvent.click(resendButton())
    // the line that is true whether or not an email went out (the sign-in
    // service answers the same either way)
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
    expect(screen.queryByText(SENT)).not.toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledWith('jake@example.com', '/recent-rounds')
    // the panel stays as it was: one green line, no red one, the code box
    expect(screen.getByRole('status')).toHaveTextContent(/^Check your email to confirm your account!$/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: LABEL })).toBeInTheDocument()
    expect(resendButton()).toBeEnabled()
    // no new tracking, and the email is never stored
    expect(trackEvent.mock.calls.slice(trackedBefore)).toEqual([])
    expect(JSON.stringify({ ...localStorage })).not.toContain('jake@example.com')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('jake@example.com')
  })

  // For a minute after the sign-up the button answers by itself: the same
  // line for every golfer, and no request leaves the page.
  test('in the first minute after the sign-up: "Too soon…", and nothing is asked for', async () => {
    await signUpAndWait()
    fireEvent.click(resendButton())
    expect(screen.getByText(WAIT)).toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).not.toHaveBeenCalled()
    expect(resendButton()).toBeEnabled()
    // a minute on, the same button sends
    later(A_MINUTE)
    fireEvent.click(resendButton())
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
    expect(screen.queryByText(WAIT)).not.toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
  })

  // (the hold is a whole minute, not a moment)
  test('59 seconds after the sign-up is still too soon', async () => {
    await signUpAndWait()
    later(59 * 1000)
    fireEvent.click(resendButton())
    expect(screen.getByText(WAIT)).toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).not.toHaveBeenCalled()
  })

  test('in the first minute after sending again: "Too soon…" once more, and nothing more is asked for', async () => {
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    await screen.findByText(ASKED)
    fireEvent.click(resendButton())
    expect(screen.getByText(WAIT)).toBeInTheDocument()
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
  })

  // The line saying how it went appears among the panel's text buttons and
  // can push the last one off a small screen, so the group is kept in view
  test('the line saying how it went and the buttons under it are kept in view', async () => {
    await signUpAndWaitAMinute()
    expect(scrollIntoView).not.toHaveBeenCalled()
    fireEvent.click(resendButton())
    await screen.findByText(ASKED)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    const group = scrollIntoView.mock.instances[scrollIntoView.mock.instances.length - 1]
    expect(within(group).getByText(ASKED)).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'Already confirmed? Sign in' })).toBeInTheDocument()
    expect(within(group).queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  test('a send that failed does not start the minute again: the next tap asks straight away', async () => {
    mockAuth.resendSignupEmail.mockResolvedValueOnce({ data: null, error: { status: 503, message: '{}' } })
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    await screen.findByText(COULD_NOT_SEND)
    fireEvent.click(resendButton())
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(2)
  })

  test('"Sending…" while it is asked for, and a second tap is ignored', async () => {
    let answer
    mockAuth.resendSignupEmail.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled()
    fireEvent.click(resendButton())
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
    answer({ data: {}, error: null })
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
  })

  test('while a code is being checked the button waits', async () => {
    let answer
    mockAuth.verifySignupCode.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const box = await signUpAndWaitAMinute()
    fireEvent.change(box, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('button', { name: 'Confirming…' })).toBeDisabled()
    expect(resendButton()).toBeDisabled()
    fireEvent.click(resendButton())
    expect(mockAuth.resendSignupEmail).not.toHaveBeenCalled()
    answer({ data: null, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(DIDNT_WORK)
    expect(resendButton()).toBeEnabled()
  })

  // Only the answer that says how many seconds are left lifts in a minute,
  // so only that one reads "Wait a minute". Other limits come with the same
  // status and the same kind of code and don't lift in a minute, so they get
  // a line that doesn't promise that.
  test.each([
    ['told to wait some seconds (with the limit\'s code)', { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 47 seconds.' }, WAIT],
    ['told to wait some seconds (no code)', { status: 429, message: 'For security purposes, you can only request this after 1 second.' }, WAIT],
    ['another email limit is reached', { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }, LATER],
    ['too many requests (a status only)', { status: 429, message: 'Too Many Requests' }, LATER],
    ['too many requests (a code only)', { code: 'over_request_rate_limit', message: 'Request rate limit reached' }, LATER],
    ['no connection', { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, COULD_NOT_SEND],
    ['the sign-in service is down', { status: 503, message: '{}' }, COULD_NOT_SEND],
  ])('%s: the golfer reads plain words, never the sign-in service\'s own', async (_name, error, copy) => {
    expect(describeResendError(error)).toBe(copy)
    mockAuth.resendSignupEmail.mockResolvedValue({ data: null, error })
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    expect(await screen.findByText(copy)).toBeInTheDocument()
    expect(screen.queryByText(error.message)).not.toBeInTheDocument()
    expect(resendButton()).toBeEnabled()
    // a second try that works replaces the line
    mockAuth.resendSignupEmail.mockResolvedValue({ data: {}, error: null })
    fireEvent.click(resendButton())
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
    expect(screen.queryByText(copy)).not.toBeInTheDocument()
  })

  test('a failure with nothing to read still gives the plain could-not-send line', () => {
    expect(describeResendError(undefined)).toBe(COULD_NOT_SEND)
    expect(describeResendError(new TypeError('Failed to fetch'))).toBe(COULD_NOT_SEND)
  })

  test('the request itself breaks: the could-not-send line, and the panel stays up', async () => {
    mockAuth.resendSignupEmail = undefined
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    expect(await screen.findByText(COULD_NOT_SEND)).toBeInTheDocument()
  })

  test('after a sign-in before confirming: no wait, the line says "Sent.", and the new link opens the page they were heading for', async () => {
    await signInUnconfirmed({ mode: 'signin', from: '/rounds/ABC123' })
    // (this screen sent nothing itself, so there is no minute to hold)
    fireEvent.click(resendButton())
    expect(await screen.findByText(SENT)).toBeInTheDocument()
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledWith('jake@example.com', '/rounds/ABC123')
    // ...and from then on the minute holds here too
    fireEvent.click(resendButton())
    expect(screen.getByText(WAIT)).toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
  })

  test('after a sign-in before confirming, a "wait some seconds" answer shows "Too soon…"', async () => {
    mockAuth.resendSignupEmail.mockResolvedValue({ data: null, error: { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 30 seconds.' } })
    await signInUnconfirmed()
    fireEvent.click(resendButton())
    expect(await screen.findByText(WAIT)).toBeInTheDocument()
  })

  test('from an invite link: the new email\'s link opens the Feed, as the first one\'s did', async () => {
    storePendingInvite('alex_fairway')
    await signUpAndWaitAMinute({ from: '/join/alex_fairway' })
    fireEvent.click(resendButton())
    await screen.findByText(ASKED)
    expect(mockAuth.signUp.mock.calls[0][3]).toBe('/')
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledWith('jake@example.com', '/')
  })

  // Sending again never drops what is waiting for this sign-in
  test('from a claim link: sending again leaves the round marked for this sign-in, and the code still goes on to it', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    const box = await signUpAndWaitAMinute({ mode: 'signup', from: CLAIM_FROM })
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    fireEvent.click(resendButton())
    await screen.findByText(ASKED)
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    fireEvent.change(box, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(CLAIM_FROM))
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
  })

  test('from a shared round with a tapped reaction: a sign-in before confirming, then sending again, keeps it marked for this sign-in', async () => {
    storePendingAction({ kind: 'reaction', reaction: 'fire', roundId: '11111111-1111-4111-8111-111111111111', code: 'ABC123', author: 'mike' })
    await signInUnconfirmed({ mode: 'signin', from: '/rounds/ABC123' })
    expect(screen.getByText('Confirm your email to send your 🔥 to @mike.')).toBeInTheDocument()
    expect(sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)).not.toBeNull()
    fireEvent.click(resendButton())
    await screen.findByText(SENT)
    expect(sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)).not.toBeNull()
  })

  // A slow answer to "send it again" belongs to the panel it was asked on.
  // If they have left that panel by the time it comes back, it says nothing
  // on the next one.
  test('they start again with another address while a send-again is on its way: the new panel has a ready button, and the old answer shows no line', async () => {
    let answer
    mockAuth.resendSignupEmail.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    // (the Terms box is still ticked from the first time)
    expect(screen.getByRole('checkbox', { name: /Terms/ })).toBeChecked()
    fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'other_g' } })
    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Other G' } })
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'other@example.com' } })
    const [first, second] = screen.getAllByPlaceholderText('••••••••')
    fireEvent.change(first, { target: { value: 'secret123' } })
    fireEvent.change(second, { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('We sent it to other@example.com.')).toBeInTheDocument()
    // not left reading "Sending…", though the old request has not answered
    expect(screen.getByRole('button', { name: "Didn't get it? Send it again" })).toBeEnabled()
    await act(async () => { answer({ data: {}, error: null }) })
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Didn't get it? Send it again" })).toBeEnabled()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(1)
  })

  test('they tap "Already confirmed? Sign in" while a send-again is on its way, then sign in before confirming: the old answer shows no line and starts no minute', async () => {
    let answer
    mockAuth.resendSignupEmail.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    mockAuth.signIn.mockResolvedValue({ data: null, error: NOT_CONFIRMED_ERROR })
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Already confirmed? Sign in' }))
    fillSignIn('other@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByText('We sent it to other@example.com.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Didn't get it? Send it again" })).toBeEnabled()
    await act(async () => { answer({ data: {}, error: null }) })
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    expect(screen.queryByText(SENT)).not.toBeInTheDocument()
    // the next tap asks for this address straight away
    mockAuth.resendSignupEmail.mockResolvedValue({ data: {}, error: null })
    fireEvent.click(resendButton())
    expect(await screen.findByText(SENT)).toBeInTheDocument()
    expect(mockAuth.resendSignupEmail).toHaveBeenCalledTimes(2)
    expect(mockAuth.resendSignupEmail).toHaveBeenLastCalledWith('other@example.com', '/')
  })

  test('"Wrong email? Start again" forgets the line', async () => {
    await signUpAndWaitAMinute()
    fireEvent.click(resendButton())
    await screen.findByText(ASKED)
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.queryByText(ASKED)).not.toBeInTheDocument()
  })
})

describe('under "Continue with Google": the Terms, Privacy and age line', () => {
  const googleLine = () => screen.queryByText((_, element) => element.tagName === 'P' && element.textContent === GOOGLE_LINE)

  test.each([['sign-up', { mode: 'signup' }], ['sign-in', { mode: 'signin' }]])('on the %s form the line sits under "Continue with Google", with both links', (_name, state) => {
    renderLogin(state)
    const line = googleLine()
    expect(line).toBeInTheDocument()
    expect(follows(googleButton(), line)).toBe(true)
    expect(follows(line, screen.getByText('Or continue with email'))).toBe(true)
    expect(within(line).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms')
    expect(within(line).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy')
    // (a new tab, as the tick box's links: the form they are filling stays open)
    expect(within(line).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('target', '_blank')
    expect(within(line).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('target', '_blank')
    // a plain line, not a second box to tick
    expect(within(line).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  test('Google still starts with one tap (nothing to tick first)', async () => {
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    fireEvent.click(googleButton())
    await waitFor(() => expect(mockAuth.signInWithGoogle).toHaveBeenCalledTimes(1))
    // started exactly as before: nothing extra is passed along, and the page
    // to come back to is remembered
    expect(mockAuth.signInWithGoogle).toHaveBeenCalledWith()
    expect(sessionStorage.getItem('redirectAfterLogin')).toBe('/recent-rounds')
  })

  test('the email form keeps its own tick box, unchanged', () => {
    renderLogin({ mode: 'signup' })
    expect(screen.getByRole('checkbox', { name: /Terms/ })).toBeRequired()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  test('where there is no Google button there is no Google line: the reset form, the check-your-email panel, inside Instagram', async () => {
    // the reset form
    const { unmount: closeReset } = renderLogin({ mode: 'signin' })
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(googleButton()).not.toBeInTheDocument()
    expect(googleLine()).not.toBeInTheDocument()
    closeReset()

    // the check-your-email panel
    const { unmount: closePanel } = renderLogin({ mode: 'signup' })
    expect(googleLine()).toBeInTheDocument()
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(googleButton()).not.toBeInTheDocument()
    expect(googleLine()).not.toBeInTheDocument()
    closePanel()

    // inside Instagram
    useBrowser(IN_APP.Instagram)
    renderLogin({ mode: 'signup' })
    expect(googleButton()).not.toBeInTheDocument()
    expect(googleLine()).not.toBeInTheDocument()
  })
})

describe('inside Instagram, Facebook, TikTok or WhatsApp: no Google button, from any page', () => {
  const googleHint = () => screen.queryByText(/(Signed up with|Want to use) Google\?/)

  test.each(Object.entries(IN_APP))('inside %s from the home page: no Google button, the email form, and the sign-in form says how to get Google back', (_app, userAgent) => {
    useBrowser(userAgent)
    renderLogin({ mode: 'signup' })
    expect(googleButton()).not.toBeInTheDocument()
    expect(screen.queryByText('Or continue with email')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toBeInTheDocument()
    // making an account away from a friend's link: email is the way in, so
    // no line sending them to another browser
    expect(googleHint()).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(googleButton()).not.toBeInTheDocument()
    expect(screen.getByText(`Signed up with Google? ${OPEN_THIS_PAGE}`)).toBeInTheDocument()
  })

  // (two tables rather than one with an "if": the lint rules don't allow a check inside a condition)
  test.each([
    ['the calculator\'s Save button (the typed rounds stay in this browser)', { mode: 'signup', from: '/recent-rounds' }],
    ['the calculator\'s header', { mode: 'signup', from: '/handicap?gclid=abc' }],
  ])('inside Instagram from %s: no Google button and no line about it', (_name, state) => {
    useBrowser(IN_APP.Instagram)
    renderLogin(state)
    expect(googleButton()).not.toBeInTheDocument()
    expect(googleHint()).not.toBeInTheDocument()
  })

  test.each([
    ['a bare /login', undefined, `Signed up with Google? ${OPEN_THIS_PAGE}`],
    ['a signed-in-only page', { from: '/stats' }, `Signed up with Google? ${OPEN_THIS_PAGE}`],
    ['a shared round (there is a link to go back to)', { mode: 'signup', from: '/rounds/ABC123' }, `Want to use Google? ${GO_BACK}`],
    ['a shared round, signing in', { mode: 'signin', from: '/rounds/ABC123' }, `Signed up with Google? ${GO_BACK}`],
  ])('inside Instagram from %s: no Google button, and the line that fits', (_name, state, hint) => {
    useBrowser(IN_APP.Instagram)
    renderLogin(state)
    expect(googleButton()).not.toBeInTheDocument()
    expect(screen.getByText(hint)).toBeInTheDocument()
  })

  // Opening the page in Safari or Chrome leaves the calculator's rounds
  // behind, while the line above says they "will be waiting": say so
  test('inside Instagram from the calculator, signing in: the line adds that the rounds stay in this browser', () => {
    carryRounds(3)
    useBrowser(IN_APP.Instagram)
    renderLogin({ mode: 'signup', from: '/recent-rounds' })
    expect(googleHint()).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.getByText('Sign in and your 3 rounds will be waiting. Nothing is saved until you tap Save.')).toBeInTheDocument()
    expect(screen.getByText(`Signed up with Google? ${OPEN_THIS_PAGE} ${ROUNDS_STAY}`)).toBeInTheDocument()
  })

  test('inside Instagram from the calculator with no rounds waiting: the line says nothing about rounds', () => {
    useBrowser(IN_APP.Instagram)
    renderLogin({ mode: 'signin', from: '/recent-rounds' })
    expect(screen.getByText(`Signed up with Google? ${OPEN_THIS_PAGE}`)).toBeInTheDocument()
    expect(screen.queryByText(new RegExp(ROUNDS_STAY))).not.toBeInTheDocument()
  })

  test.each([
    ['the home page', { mode: 'signup' }],
    ['the calculator', { mode: 'signup', from: '/recent-rounds' }],
    ['a shared round', { mode: 'signin', from: '/rounds/ABC123' }],
  ])('Safari from %s keeps the Google button, with no line about another browser', (_name, state) => {
    renderLogin(state)
    expect(googleButton()).toBeInTheDocument()
    expect(googleHint()).not.toBeInTheDocument()
  })
})

// ---- Where the check-your-email panel is placed, and its ways out ----
describe('the check-your-email panel is placed by its green box, and every way out of it starts at the top', () => {
  // As if the golfer were 900px down the page, the green box landing 380px
  // above the top of the screen (the test browser has no layout of its own)
  const pretendLayout = () => {
    Object.defineProperty(window, 'scrollY', { value: 900, configurable: true })
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      const top = this.getAttribute('role') === 'status' ? -380 : 0
      return { top, bottom: top + 54, left: 0, right: 0, width: 0, height: 54, x: 0, y: top }
    })
  }
  // (put back as the test browser has it, so a later test does not read "undefined")
  afterEach(() => {
    Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true, enumerable: true })
  })

  test('after Create Account: the green box is brought near the top of the screen', async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp()
    pretendLayout()
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    // 900 - 380 = 520 down the page, less the margin
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 504)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  test('"Wrong email? Start again" after a sign-up: the empty form starts at the top', async () => {
    renderLogin({ mode: 'signup' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await screen.findByRole('textbox', { name: LABEL })
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
  })

  test('a sign-in before confirming: the panel is placed the same way, and both ways out start at the top', async () => {
    mockAuth.signIn.mockResolvedValue({ data: null, error: NOT_CONFIRMED_ERROR })
    renderLogin({ mode: 'signin' })
    fillSignIn()
    pretendLayout()
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await screen.findByRole('textbox', { name: LABEL })
    expect(screen.getByRole('status')).toHaveTextContent(NOT_CONFIRMED)
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 504)

    // "Already confirmed? Sign in": the same form (it never changed), at the top
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Already confirmed? Sign in' }))
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('jake@example.com')
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)

    // ...then "Wrong email? Start again": the empty sign-up form, at the top
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await screen.findByRole('textbox', { name: LABEL })
    window.scrollTo.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('')
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
  })

  test('asking for a new email takes away an old "That code didn\'t work"', async () => {
    mockAuth.verifySignupCode.mockResolvedValue({ data: null, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } })
    renderLogin({ mode: 'signup' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    const box = await screen.findByRole('textbox', { name: LABEL })
    fireEvent.change(box, { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(DIDNT_WORK)
    later(A_MINUTE)
    fireEvent.click(screen.getByRole('button', { name: "Didn't get it? Send it again" }))
    expect(await screen.findByText(ASKED)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
