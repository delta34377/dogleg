import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AuthScreen, { describeSignupCodeError } from './AuthScreen'
import { storePendingClaim, readPendingClaim, peekPendingClaimArmed } from '../../utils/pendingClaim'
import { storePendingAction, readPendingAction, PENDING_ACTION_ARMED_KEY } from '../../utils/pendingAction'
import { storePendingInvite, readPendingInvite } from '../../utils/invite'
import { trackEvent } from '../../utils/track'
import { newYorkDay, recapYearFor } from '../../services/recapService'

// The "check your email" panel after an email sign-up (AuthScreen.js): the
// link in the email still works, and the 6-digit code from the same email
// can be typed here instead. Typing it in this tab signs in here, so a
// claim, a tapped reaction or an invite this browser is holding still
// applies.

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
const ROUND_FROM = '/rounds/ABC123'
const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'
const LABEL = 'Got a 6-digit code in the email? Type it here.'
const DIDNT_WORK = "That code didn't work. Check the numbers and try again, or send the email again below."
const TOO_MANY = 'Too many tries. Wait a minute, then try again.'
const NO_CONNECTION = "Couldn't check the code. Check your connection and try again."
const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75'
const SIGNED_IN = { data: { user: { id: 'new-user' }, session: { access_token: 't' } }, error: null }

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

const fillSignUp = (email = 'jake@example.com') => {
  fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'jake_g' } })
  fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Jake G' } })
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: email } })
  const [password, confirm] = screen.getAllByPlaceholderText('••••••••')
  fireEvent.change(password, { target: { value: 'secret123' } })
  fireEvent.change(confirm, { target: { value: 'secret123' } })
  fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
}

// Sign up and wait for the check-email panel
async function signUpAndWait(email) {
  fillSignUp(email)
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
  return screen.findByRole('textbox', { name: LABEL })
}

const typeCode = (value) => fireEvent.change(screen.getByRole('textbox', { name: LABEL }), { target: { value } })
// Enter in the code box (the submit event bubbles up to its form)
const pressEnter = () => fireEvent.submit(screen.getByRole('textbox', { name: LABEL }))
const confirmButton = () => screen.getByRole('button', { name: /^(Confirm|Confirming…)$/ })
const codeEvents = () => trackEvent.mock.calls.filter(([name]) => name === 'signup_code_verify').map(([, params]) => params)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  // (the screen starts at the top when it opens; the test browser has no scrolling)
  window.scrollTo = jest.fn()
  trackEvent.mockClear()
  Object.assign(mockAuth, {
    user: null,
    loading: false,
    signUp: jest.fn().mockResolvedValue({ data: { user: { id: 'new-user' }, session: null }, error: null }),
    signIn: jest.fn().mockResolvedValue({ data: {}, error: null }),
    signInWithPhone: jest.fn(),
    verifyPhoneOTP: jest.fn(),
    verifySignupCode: jest.fn().mockResolvedValue(SIGNED_IN),
    signInWithGoogle: jest.fn().mockResolvedValue({ error: null }),
    resetPassword: jest.fn(),
  })
})

afterEach(() => jest.restoreAllMocks())

describe('the check-email panel', () => {
  test('replaces the sign-up form: the kept success line, where it went, and the code box', async () => {
    renderLogin({ mode: 'signup' })
    const box = await signUpAndWait('  jake@example.com ')

    expect(screen.getByRole('status')).toHaveTextContent(/^Check your email to confirm your account!$/)
    expect(screen.getByText('We sent it to jake@example.com.')).toBeInTheDocument()
    expect(screen.getByText('Not there? Check your spam or junk folder.')).toBeInTheDocument()
    expect(box).toHaveAttribute('type', 'text')
    expect(box).toHaveAttribute('inputMode', 'numeric')
    expect(box).toHaveAttribute('autoComplete', 'one-time-code')
    // No sample digits in the box (they could be read as the code)
    expect(box).not.toHaveAttribute('placeholder')
    expect(box).toHaveValue('')
    expect(confirmButton()).toHaveTextContent('Confirm')

    // The form, Google, the "or" divider and the bottom toggle are gone
    expect(screen.queryByRole('button', { name: 'Create Account' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('johndoe')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Or continue with email')).not.toBeInTheDocument()
    expect(screen.queryByText(/Already have an account\?/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Wrong email? Start again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Already confirmed? Sign in' })).toBeInTheDocument()

    // Nothing is checked until they type a code and tap Confirm, and
    // nothing about the code is stored in the browser
    expect(mockAuth.verifySignupCode).not.toHaveBeenCalled()
    expect(JSON.stringify({ ...localStorage })).not.toContain('jake@example.com')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('jake@example.com')
  })

  test('the link in the email keeps working: the sign-up is sent exactly as before', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    await signUpAndWait()
    expect(mockAuth.signUp).toHaveBeenCalledTimes(1)
    expect(mockAuth.signUp).toHaveBeenCalledWith('jake@example.com', 'secret123',
      { username: 'jake_g', full_name: 'Jake G', wants_newsletter: false }, CLAIM_FROM)
    expect(screen.getByRole('status')).toHaveTextContent('Check your email to confirm your account! The link will bring you back to your round.')
  })

  test('the round line stays in the green box for a shared round', async () => {
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    await signUpAndWait()
    expect(screen.getByRole('status')).toHaveTextContent('Check your email to confirm your account! The link will bring you back to this round.')
  })

  test('a sign-up that is already signed in (confirmation switched off): no panel, on to the page', async () => {
    mockAuth.signUp.mockResolvedValue({ data: { user: { id: 'new-user' }, session: { access_token: 't' } }, error: null })
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(ROUND_FROM))
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
  })

  test('a sign-up that fails shows its error and no panel (as before)', async () => {
    mockAuth.signUp.mockResolvedValue({ data: null, error: { message: 'User already registered' } })
    renderLogin({ mode: 'signup' })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('User already registered')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
  })

  test('the claim and invite lines stay above the panel, now asking for the email to be confirmed', async () => {
    storePendingInvite('jen', { channel: 'profile' })
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    expect(screen.getByText("Create your free account to save your round from @mike's scorecard. Nothing posts until you tap Save Round.")).toBeInTheDocument()
    expect(screen.getByText('@jen invited you — create your free account to follow them.')).toBeInTheDocument()
    await signUpAndWait()
    expect(screen.getByText("Confirm your email to save your round from @mike's scorecard. Nothing posts until you tap Save Round.")).toBeInTheDocument()
    expect(screen.getByText('@jen invited you. Confirm your email to follow them.')).toBeInTheDocument()
    expect(screen.queryByText(/create your free account/i)).not.toBeInTheDocument()
  })

  test("from a friend's year film: the film line stays above the panel, now asking for the email to be confirmed", async () => {
    const year = recapYearFor(newYorkDay(new Date()))
    storePendingInvite('jen', { channel: 'recap' })
    renderLogin({ mode: 'signup', from: '/recent-rounds?from=recap' })
    expect(screen.getByText(`Make your ${year} film: create your free account, then add a few rounds you remember. You'll follow @jen.`)).toBeInTheDocument()
    await signUpAndWait()
    expect(screen.getByText(`Confirm your email to make your ${year} film. You'll follow @jen.`)).toBeInTheDocument()
    expect(screen.queryByText(/create your free account/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument()
  })

  test("inside Instagram from a claim link: no Google line in the panel either", async () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    expect(screen.getByText(/Signed up with Google\?/)).toBeInTheDocument()
    await signUpAndWait()
    expect(screen.queryByText(/Signed up with Google\?/)).not.toBeInTheDocument()
  })
})

describe('typing the code', () => {
  test('digits only: a pasted "123 456" becomes 123456; Confirm needs 6 or more', async () => {
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    const box = screen.getByRole('textbox', { name: LABEL })

    expect(confirmButton()).toBeDisabled()
    typeCode('12345')
    expect(confirmButton()).toBeDisabled()
    typeCode('123 456')
    expect(box).toHaveValue('123456')
    expect(confirmButton()).toBeEnabled()
    typeCode('12a-34b56')
    expect(box).toHaveValue('123456')
    // Supabase can send up to 10 digits; never more than that
    typeCode('1234567890123')
    expect(box).toHaveValue('1234567890')
  })

  test('on a phone the number keypad has no return key: focusing the box brings Confirm into view', async () => {
    const scrollIntoView = jest.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      renderLogin({ mode: 'signup' })
      const box = await signUpAndWait()
      jest.useFakeTimers()
      fireEvent.focus(box)
      // After the keyboard has opened
      expect(scrollIntoView).not.toHaveBeenCalled()
      act(() => { jest.advanceTimersByTime(400) })
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scrollIntoView.mock.instances[0]).toBe(confirmButton())
    } finally {
      jest.useRealTimers()
      delete Element.prototype.scrollIntoView
    }
  })

  test('the two ways out are full-size tap targets (44px tall)', async () => {
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    expect(screen.getByRole('button', { name: 'Wrong email? Start again' })).toHaveClass('min-h-[44px]')
    expect(screen.getByRole('button', { name: 'Already confirmed? Sign in' })).toHaveClass('min-h-[44px]')
  })

  test('under 6 digits, Enter does nothing', async () => {
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    typeCode('123')
    pressEnter()
    await act(() => Promise.resolve())
    expect(mockAuth.verifySignupCode).not.toHaveBeenCalled()
  })
})

describe('a code that works', () => {
  test('signs in right here and opens the claim, with the claim and the saved tap still armed', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    storePendingInvite('mike', { channel: 'partner' })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    await signUpAndWait()
    const armedClaim = readPendingClaim().savedAt
    expect(peekPendingClaimArmed()).toBe(armedClaim)

    typeCode('123456')
    // Enter submits
    pressEnter()

    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(CLAIM_FROM))
    expect(mockAuth.verifySignupCode).toHaveBeenCalledTimes(1)
    expect(mockAuth.verifySignupCode).toHaveBeenCalledWith('jake@example.com', '123456')
    // Still waiting for the app shell, in this tab
    expect(peekPendingClaimArmed()).toBe(armedClaim)
    expect(readPendingClaim()).not.toBeNull()
    expect(readPendingInvite()?.username).toBe('mike')
    expect(codeEvents()).toEqual([{ status: 'ok' }])
  })

  test('from a shared round: the tapped reaction stays armed and the round opens', async () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' })
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    await signUpAndWait()
    const armed = sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)
    expect(armed).toBe(String(readPendingAction().savedAt))

    typeCode('654321')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(ROUND_FROM))
    expect(sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)).toBe(armed)
    expect(readPendingAction()).not.toBeNull()
  })

  test('from an invite link: on to the Feed, where the invite is applied', async () => {
    storePendingInvite('alex_fairway')
    renderLogin({ from: '/join/alex_fairway' })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/))
    expect(readPendingInvite()?.username).toBe('alex_fairway')
  })

  test('"Confirming…" while it is checked, and a second tap is ignored', async () => {
    let answer
    mockAuth.verifySignupCode.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())
    expect(await screen.findByRole('button', { name: 'Confirming…' })).toBeDisabled()
    pressEnter()
    expect(mockAuth.verifySignupCode).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Wrong email? Start again' })).toBeDisabled()
    await act(async () => { answer(SIGNED_IN) })
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(ROUND_FROM))
  })

  test('confirmed but not signed in (not expected): the sign-in form with their email in', async () => {
    mockAuth.verifySignupCode.mockResolvedValue({ data: { user: { id: 'new-user' }, session: null }, error: null })
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())
    expect(await screen.findByRole('button', { name: 'Sign In' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('jake@example.com')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
  })
})

describe("a code that doesn't work", () => {
  test.each([
    ['wrong or expired (403)', { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' }, DIDNT_WORK, 'invalid'],
    ['otp_expired without a status', { code: 'otp_expired', message: 'Token gone' }, DIDNT_WORK, 'invalid'],
    ['"invalid" in the message', { status: 400, message: 'Invalid token' }, DIDNT_WORK, 'invalid'],
    ['too many tries (429)', { status: 429, message: 'For security purposes, you can only request this after 47 seconds.' }, TOO_MANY, 'rate_limited'],
    ['an over_ limit', { status: 400, code: 'over_request_rate_limit', message: 'Request rate limit reached' }, TOO_MANY, 'rate_limited'],
    ['offline', { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, NO_CONNECTION, 'failed'],
  ])('%s: plain words, the code kept, everything still armed', async (_name, error, copy, status) => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    mockAuth.verifySignupCode.mockResolvedValue({ data: { user: null, session: null }, error })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())

    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    // Supabase's own words never show
    expect(screen.queryByText(new RegExp(error.message))).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: LABEL })).toHaveValue('123456')
    expect(confirmButton()).toBeEnabled()
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    expect(screen.getByRole('status')).toHaveTextContent('Check your email to confirm your account!')
    expect(screen.queryByTestId('path')).not.toBeInTheDocument()
    expect(codeEvents()).toEqual([{ status }])
  })

  test('the message sits between the digits and Confirm, the box turns red, and Confirm is brought back into view', async () => {
    // With the keypad up, Confirm is at the bottom edge of what shows: a
    // message under it would be hidden (Enter keeps the box focused)
    const scrollIntoView = jest.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      mockAuth.verifySignupCode.mockResolvedValue({ data: { user: null, session: null }, error: { status: 403, code: 'otp_expired', message: 'x' } })
      renderLogin({ mode: 'signup' })
      const box = await signUpAndWait()
      expect(box.className).toContain('border-gray-300')
      typeCode('111111')
      pressEnter()
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(DIDNT_WORK)
      const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
      expect(follows(box, alert)).toBe(true)
      expect(follows(alert, confirmButton())).toBe(true)
      expect(box).toHaveAttribute('aria-invalid', 'true')
      expect(box).toHaveAttribute('aria-describedby', alert.id)
      expect(box.className).toContain('border-red-500')
      expect(box.className).not.toContain('border-gray-300')
      // Still red while the box has focus (the keyboard is up)
      expect(box.className).toContain('focus:border-red-500')
      expect(box.className).not.toContain('focus:border-transparent')
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scrollIntoView.mock.instances[scrollIntoView.mock.instances.length - 1]).toBe(confirmButton())
      // Editing the code: the message goes and the box is grey again
      typeCode('12345')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(box.className).toContain('border-gray-300')
    } finally {
      delete Element.prototype.scrollIntoView
    }
  })

  test('a call that throws: the connection line', async () => {
    mockAuth.verifySignupCode.mockRejectedValue(new Error('boom'))
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_CONNECTION)
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument()
    expect(codeEvents()).toEqual([{ status: 'failed' }])
  })

  test('editing the code clears the error; a second try that works goes on', async () => {
    mockAuth.verifySignupCode
      .mockResolvedValueOnce({ data: { user: null, session: null }, error: { status: 403, code: 'otp_expired', message: 'x' } })
      .mockResolvedValueOnce(SIGNED_IN)
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    await signUpAndWait()
    typeCode('111111')
    fireEvent.click(confirmButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(DIDNT_WORK)
    typeCode('123456')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(confirmButton())
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(ROUND_FROM))
    expect(codeEvents()).toEqual([{ status: 'invalid' }, { status: 'ok' }])
  })

  test('the analytics carry the outcome only (never the email or the code)', async () => {
    mockAuth.verifySignupCode.mockResolvedValue({ data: null, error: { status: 403, message: 'x' } })
    renderLogin({ mode: 'signup' })
    await signUpAndWait()
    typeCode('123456')
    fireEvent.click(confirmButton())
    await screen.findByRole('alert')
    const sent = JSON.stringify(trackEvent.mock.calls)
    expect(sent).not.toContain('jake')
    expect(sent).not.toContain('123456')
  })
})

describe('the two ways out of the panel', () => {
  test('"Wrong email? Start again": the empty sign-up form, and nothing armed until it is sent again', async () => {
    storePendingClaim({ token: TOKEN, rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' })
    renderLogin({ mode: 'signup', from: CLAIM_FROM })
    await signUpAndWait()
    typeCode('123')
    expect(peekPendingClaimArmed()).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Wrong email? Start again' }))

    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('')
    expect(screen.getByPlaceholderText('johndoe')).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
    expect(peekPendingClaimArmed()).toBeNull()
    // The claim itself is still saved: sending the form arms it again
    expect(readPendingClaim()).not.toBeNull()

    await signUpAndWait('jake.g@example.com')
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    expect(screen.getByText('We sent it to jake.g@example.com.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: LABEL })).toHaveValue('')
  })

  test('"Already confirmed? Sign in": the sign-in form with the email in', async () => {
    renderLogin({ mode: 'signup', from: ROUND_FROM })
    await signUpAndWait()
    fireEvent.click(screen.getByRole('button', { name: 'Already confirmed? Sign in' }))

    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('your@email.com')).toHaveValue('jake@example.com')
    expect(screen.getByPlaceholderText('••••••••')).toHaveValue('')
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('Sign in to react and comment on this round.')).toBeInTheDocument()

    // Back to sign-up from there: the form, not the old panel
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }))
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: LABEL })).not.toBeInTheDocument()
  })
})

describe('describeSignupCodeError', () => {
  test('maps Supabase answers to plain words', () => {
    expect(describeSignupCodeError({ status: 403 })).toEqual({ status: 'invalid', message: DIDNT_WORK })
    expect(describeSignupCodeError({ status: 429, code: 'otp_expired' })).toEqual({ status: 'rate_limited', message: TOO_MANY })
    expect(describeSignupCodeError({ code: 'over_email_send_rate_limit' })).toEqual({ status: 'rate_limited', message: TOO_MANY })
    expect(describeSignupCodeError({ message: 'Token has EXPIRED' }).status).toBe('invalid')
    expect(describeSignupCodeError(new TypeError('Failed to fetch'))).toEqual({ status: 'failed', message: NO_CONNECTION })
    expect(describeSignupCodeError(null).status).toBe('failed')
    expect(describeSignupCodeError(undefined).status).toBe('failed')
  })
})
