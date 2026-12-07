import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AuthScreen from './AuthScreen'
import { storePendingClaim, readPendingClaim, peekPendingClaimArmed, armPendingClaim } from '../../utils/pendingClaim'
import { storePendingAction } from '../../utils/pendingAction'
import { storePendingInvite } from '../../utils/invite'
import { claimService } from '../../services/claimService'

// The sign-in screen opened from a friend's claim link (/c/<token>,
// ClaimPage.js): its own lines, the claim marked as this sign-in's (so the
// app shell saves it straight away), Google hidden inside in-app browsers
// (as it is from every other page, with the claim link's own line about
// it), and the confirmation email coming back to the round.

const mockAuth = {}
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))
jest.mock('../../services/claimService', () => ({
  claimService: { claimsInstalled: jest.fn() },
}))

const TOKEN = 'k7fx9mqa2bcd'
const ROW = '11111111-1111-4111-8111-111111111111'
const FROM = `/c/${TOKEN}`
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75'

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

const saveClaim = (poster = 'mike') => storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster })

const fillSignIn = () => {
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'sam@example.com' } })
  fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret123' } })
}

const fillSignUp = () => {
  fireEvent.change(screen.getByPlaceholderText('johndoe'), { target: { value: 'jake_g' } })
  fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Jake G' } })
  fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'jake@example.com' } })
  const [password, confirm] = screen.getAllByPlaceholderText('••••••••')
  fireEvent.change(password, { target: { value: 'secret123' } })
  fireEvent.change(confirm, { target: { value: 'secret123' } })
  fireEvent.click(screen.getByLabelText(/I am at least 13 years old/))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  // (the screen starts at the top when it opens; the test browser has no scrolling)
  window.scrollTo = jest.fn()
  jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(SAFARI)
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

afterEach(() => jest.restoreAllMocks())

describe('the lines under the headline', () => {
  test('sign up, with the round being claimed', () => {
    saveClaim()
    renderLogin({ mode: 'signup', from: FROM })
    expect(screen.getByText("Create your free account to save your round from @mike's scorecard. Nothing posts until you tap Save Round.")).toBeInTheDocument()
  })

  test('sign in, with the round being claimed', () => {
    saveClaim()
    renderLogin({ mode: 'signin', from: FROM })
    expect(screen.getByText("Sign in to save your round from @mike's scorecard. Nothing posts until you tap Save Round.")).toBeInTheDocument()
  })

  test('a claim saved without a poster', () => {
    saveClaim(null)
    renderLogin({ mode: 'signin', from: FROM })
    expect(screen.getByText('Sign in to save your round. Nothing posts until you tap Save Round.')).toBeInTheDocument()
  })

  test('from a claim link with nothing saved (the header buttons, or storage blocked)', () => {
    renderLogin({ mode: 'signup', from: FROM })
    expect(screen.getByText('Create a free account to claim your round.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.getByText('Sign in to claim your round.')).toBeInTheDocument()
  })

  test("a claim saved for another link isn't this one", () => {
    storePendingClaim({ token: 'abcdefghjkmn', rowId: ROW, score: 91, poster: 'mike' })
    renderLogin({ mode: 'signin', from: FROM })
    expect(screen.getByText('Sign in to claim your round.')).toBeInTheDocument()
  })

  test('not from a claim link: no claim line', () => {
    saveClaim()
    renderLogin({ mode: 'signin' })
    expect(screen.queryByText(/claim your round|save your round/)).not.toBeInTheDocument()
  })
})

describe('marking the sign-in as the claim\'s', () => {
  test('email sign-in marks it and comes back to the claim page', async () => {
    saveClaim()
    renderLogin({ mode: 'signin', from: FROM })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(FROM))
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
  })

  test('a failed sign-in unmarks it', async () => {
    saveClaim()
    mockAuth.signIn.mockResolvedValue({ data: null, error: { message: 'Invalid login' } })
    renderLogin({ mode: 'signin', from: FROM })
    fillSignIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    expect(peekPendingClaimArmed()).toBeNull()
  })

  test('a mark left from an earlier, abandoned sign-in is forgotten when the screen opens', () => {
    saveClaim()
    armPendingClaim(readPendingClaim())
    renderLogin({ mode: 'signin', from: FROM })
    expect(peekPendingClaimArmed()).toBeNull()
  })

  test("email sign-up: the confirmation link brings them back to their round", async () => {
    saveClaim()
    renderLogin({ mode: 'signup', from: FROM })
    fillSignUp()
    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))
    await waitFor(() => expect(mockAuth.signUp).toHaveBeenCalled())
    expect(mockAuth.signUp.mock.calls[0][3]).toBe(FROM)
    expect(await screen.findByText('Check your email to confirm your account! The link will bring you back to your round.')).toBeInTheDocument()
  })

  test('Google marks it and saves the claim page as the place to come back to', async () => {
    saveClaim()
    renderLogin({ mode: 'signup', from: FROM })
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }))
    await waitFor(() => expect(mockAuth.signInWithGoogle).toHaveBeenCalled())
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    expect(sessionStorage.getItem('redirectAfterLogin')).toBe(FROM)
  })
})

describe('an invite from the same golfer', () => {
  test('tapped "See the round" before claiming: only the claim line, not "@mike invited you" too', () => {
    storePendingInvite('Mike', { channel: 'partner' })
    saveClaim('mike')
    renderLogin({ mode: 'signup', from: FROM })
    expect(screen.getByText(/to save your round from @mike's scorecard/)).toBeInTheDocument()
    expect(screen.queryByText(/invited you/)).not.toBeInTheDocument()
  })

  test('an invite from someone else is still shown', () => {
    storePendingInvite('jen', { channel: 'profile' })
    saveClaim('mike')
    renderLogin({ mode: 'signin', from: FROM })
    expect(screen.getByText('Sign in to follow @jen.')).toBeInTheDocument()
  })
})

describe('in-app browsers', () => {
  test('inside Instagram (from a claim link): no Google button and no "or" divider', () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    saveClaim()
    renderLogin({ mode: 'signup', from: FROM })
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Or continue with email')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    // Sam's account uses Google only: he is told how to get it back
    expect(screen.getByText('Signed up with Google? Go back to the claim link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).')).toBeInTheDocument()
  })

  test('signing in inside Instagram from a claim link says the same', () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    saveClaim()
    renderLogin({ mode: 'signin', from: FROM })
    expect(screen.getByText('Signed up with Google? Go back to the claim link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).')).toBeInTheDocument()
  })

  test('inside Instagram from anywhere else (the home page): no Google button either', () => {
    // Google refuses there whichever page they came from. Away from a
    // friend's link there is no link to go back to: the sign-up form just
    // offers email, and the sign-in form says to open this page. (More ways
    // in: AuthScreen.fixes.test.js)
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(INSTAGRAM)
    renderLogin({ mode: 'signup' })
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Account' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).not.toBeInTheDocument()
    expect(screen.getByText('Signed up with Google? Open this page in Safari or Chrome (in most apps: tap ••• and choose Open in browser).')).toBeInTheDocument()
  })

  test('a normal browser from a claim link keeps Google', () => {
    renderLogin({ mode: 'signup', from: FROM })
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeInTheDocument()
    expect(screen.queryByText(/Signed up with Google\?/)).not.toBeInTheDocument()
  })
})

describe('a saved reaction or comment', () => {
  test('asks once whether the database has claim links (the sign-up details carry it only then)', () => {
    storePendingAction({ kind: 'reaction', roundId: '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11', reaction: 'fire', author: 'mike' })
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    expect(claimService.claimsInstalled).toHaveBeenCalledTimes(1)
  })

  test('nothing saved: nothing asked (the sign-in screen as before)', () => {
    renderLogin({ mode: 'signup', from: '/rounds/ABC123' })
    expect(claimService.claimsInstalled).not.toHaveBeenCalled()
  })
})
