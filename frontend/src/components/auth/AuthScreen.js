import { useState, useRef, useEffect } from 'react'
import { useAuth } from '../../context/AuthContext'
import { Navigate, matchPath, useNavigate, useLocation } from 'react-router-dom'
import FullPageSpinner from '../FullPageSpinner'
import {
  getSafeRedirectPath,
  saveRedirectAfterLogin,
  clearRedirectAfterLogin,
} from '../../utils/safeRedirect'
import { readPendingInvite } from '../../utils/invite'
import {
  readPendingAction,
  pendingActionAuthLine,
  armPendingAction,
  disarmPendingAction,
} from '../../utils/pendingAction'
import { NEWSLETTER_LABEL } from '../../utils/constants'
import { readCarryOver } from '../../utils/handicapRounds'
import { readPendingClaim, armPendingClaim, disarmPendingClaim } from '../../utils/pendingClaim'
import { cleanClaimToken } from '../../utils/claimToken'
import { isInAppBrowser } from '../../utils/inAppBrowser'
import { claimService } from '../../services/claimService'
import { claimsKnownInstalled } from '../../utils/claimsInstalled'
import { newYorkDay, recapYearFor } from '../../services/recapService'
import { trackEvent } from '../../utils/track'

// Google's multi-colour "G" (inline so we don't need an icon library)
function GoogleIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

// The "check your email" panel's code box: what to say when the code from
// the "Confirm signup" email doesn't work. Supabase's own words are never
// shown (they're technical and sometimes misleading); status is the
// signup_code_verify analytics value.
export const SIGNUP_CODE_LABEL = 'Got a 6-digit code in the email? Type it here.'
const CODE_INVALID = "That code didn't work. Check the numbers and try again, or tap the link in the email."
const CODE_RATE_LIMITED = 'Too many tries. Wait a minute, then try again.'
const CODE_FAILED = "Couldn't check the code. Check your connection and try again."
// Supabase lets a project send 6 to 10 digits; the email says 6
const SIGNUP_CODE_MIN = 6
const SIGNUP_CODE_MAX = 10

export function describeSignupCodeError(error) {
  const status = Number(error?.status)
  const code = String(error?.code ?? '')
  if (status === 429 || code.startsWith('over_')) {
    return { status: 'rate_limited', message: CODE_RATE_LIMITED }
  }
  if (status === 403 || code === 'otp_expired' || /expired|invalid/i.test(String(error?.message ?? ''))) {
    return { status: 'invalid', message: CODE_INVALID }
  }
  return { status: 'failed', message: CODE_FAILED }
}

function AuthScreen({ onSuccess }) {
  // Add mounted ref to prevent state updates after unmount
  const mountedRef = useRef(true)

  const navigate = useNavigate()
  const location = useLocation()
  // Where to go after login. Router state can come from anywhere, so only a
  // path on this same site is accepted (see utils/safeRedirect.js).
  const requestedFrom = getSafeRedirectPath(location.state?.from)
  const cameForRound = requestedFrom.startsWith('/rounds/')
  // (/j/<username>/<code> is the short invite link printed in share images)
  const requestedPath = requestedFrom.split(/[?#]/)[0]
  const inviteMatch = matchPath('/join/:username', requestedPath) || matchPath('/j/:username/:code', requestedPath)
  const cameForInvite = !!inviteMatch

  // The invite this browser opened, if any (see utils/invite.js)
  const [pendingInvite] = useState(() => readPendingInvite())
  // A reaction or comment a signed-out visitor tapped on that round, waiting
  // to be sent once they're in (see utils/pendingAction.js)
  const [pendingAction] = useState(() => (cameForRound ? readPendingAction() : null))
  // "Save these" on the handicap calculator: the rounds wait in this
  // browser (and go with the sign-up) for "Add your recent rounds"
  const [carriedRounds] = useState(() => (requestedPath === '/recent-rounds' ? readCarryOver().length : 0))
  // From a friend's year film (/j/<username>/r, "Make my film"): sign-up
  // leads to /recent-rounds?from=recap, so the line says what comes next
  // (the season's year on New York's calendar, as the landing judged it)
  const cameForFilm = requestedPath === '/recent-rounds'
    && new URLSearchParams(requestedFrom.split('?')[1]?.split('#')[0] || '').get('from') === 'recap'
  const [filmYear] = useState(() => recapYearFor(newYorkDay(new Date())))
  // From a friend's claim link (/c/<token>): the round being claimed, if
  // this browser saved it (utils/pendingClaim.js). Signing in from here
  // marks it as this sign-in's, so the app shell saves it straight away.
  const claimMatch = matchPath('/c/:token', requestedPath)
  const cameForClaim = !!claimMatch
  const [pendingClaim] = useState(() => {
    if (!claimMatch) return null
    const saved = readPendingClaim()
    return saved && saved.token === cleanClaimToken(claimMatch.params.token) ? saved : null
  })
  // An invite from the claim's own poster (the golfer tapped "See the round"
  // before claiming): the claim line already says why they'll follow, so
  // the invite line isn't shown too
  const inviteIsClaimPoster = !!(cameForClaim && pendingClaim?.poster && pendingInvite?.username
    && pendingInvite.username.toLowerCase() === pendingClaim.poster.toLowerCase())
  // Google refuses to sign in inside Instagram's, Facebook's, TikTok's and
  // WhatsApp's own browsers, where claim links, invite links and friends'
  // year films (posted to Instagram with the Link sticker) are often opened
  const [hideGoogle] = useState(() => (cameForClaim || cameForFilm || cameForInvite) && isInAppBrowser())

  // From an invite link (/join/:username) that this browser remembered:
  // continue to the Feed, where the app shell follows the inviter. (Signed
  // in, /join/... forgets the invite and just opens the inviter's profile.)
  // If it couldn't be remembered (storage blocked), go back to /join/...
  // anyway, so they land on the inviter's profile and can follow from there.
  const from = cameForInvite && pendingInvite?.username === inviteMatch.params.username
    ? '/'
    : requestedFrom

  // Landing page CTAs, shared-round pages and invite pages can open this
  // screen in signup mode; an invite page opens it there by default
  const [authMode, setAuthMode] = useState(() => {
    const requestedMode = location.state?.mode
    if (requestedMode === 'signup') return 'signup'
    if (requestedMode === 'signin') return 'signin'
    return cameForInvite ? 'signup' : 'signin'
  })
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [agreedToTerms, setAgreedToTerms] = useState(false)
  const [wantsNewsletter, setWantsNewsletter] = useState(false)
  const [phone, setPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [showOtpInput, setShowOtpInput] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  // After an email sign-up that needs confirming: the address it went to
  // (React state only, nothing stored), and the code typed from the email.
  // While set, the sign-up form gives way to the "check your email" panel.
  const [confirmEmail, setConfirmEmail] = useState('')
  const [signupCode, setSignupCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const codeBusyRef = useRef(false)
  // The Confirm button: the number keypad has no return key, so on a small
  // phone Confirm is brought into view above the keyboard
  const codeConfirmRef = useRef(null)
  const codeScrollTimerRef = useRef(null)
  useEffect(() => () => clearTimeout(codeScrollTimerRef.current), [])
  // A code that didn't work: once the message is on the page (between the
  // box and Confirm), bring Confirm back into view, so the box, the message
  // and Confirm all show above the keypad (Enter keeps the box focused)
  useEffect(() => {
    if (codeError) codeConfirmRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [codeError])

  const {
    user,
    loading: authLoading,
    signUp, 
    signIn, 
    signInWithPhone, 
    verifyPhoneOTP,
    verifySignupCode,
    signInWithGoogle,
    resetPassword 
  } = useAuth()

  // Cleanup on unmount (and set again on mount: in development React mounts
  // twice, and without this every answer after the first was ignored)
  useEffect(() => {
    mountedRef.current = true
    return () => { 
      mountedRef.current = false 
    }
  }, [])

  // Forget any destination saved by an earlier, abandoned Google sign-in.
  // (It is saved again only when the Google button is pressed.) Same for
  // the "this sign-in is for that round's saved tap" mark.
  useEffect(() => {
    clearRedirectAfterLogin()
    disarmPendingAction()
    disarmPendingClaim()
  }, [])

  // A reaction or comment is waiting to be sent: an email sign-up carries it
  // in the sign-up details only once the database has claim links (that
  // release, utils/firstVisit.js), so find out now, before the form is sent
  useEffect(() => {
    if (readPendingAction() && claimsKnownInstalled() === null) claimService.claimsInstalled()
  }, [])

  // Signing in or up from the round a tap was saved on: the app shell may
  // send it without asking again (utils/pendingAction.js). Marked in this
  // tab only, just before the sign-in starts, and unmarked if it fails, so
  // anyone who signs in on this browser some other way is asked first.
  // The same for a round being claimed from a claim link.
  const armSavedTap = () => {
    if (cameForRound && pendingAction) armPendingAction(pendingAction)
    if (cameForClaim && pendingClaim) armPendingClaim(pendingClaim)
  }
  const disarmSaved = () => {
    disarmPendingAction()
    disarmPendingClaim()
  }

  // Clear sensitive data when switching modes
  useEffect(() => {
    setError('')
    setSuccess('')
    setPassword('')
    setConfirmPassword('')
    setOtpCode('')
    setShowOtpInput(false)
    setLoading(false)
    setConfirmEmail('')
    setSignupCode('')
    setCodeError('')
  }, [authMode])

  // Safe state setter wrapper
  const safeSetState = (setter) => (value) => {
    if (mountedRef.current) {
      setter(value)
    }
  }

  // Format phone number for display
  const formatPhoneNumber = (value) => {
    const phoneNumber = value.replace(/\D/g, '')
    if (phoneNumber.length < 4) return phoneNumber
    if (phoneNumber.length < 7) {
      return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3)}`
    }
    return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3, 6)}-${phoneNumber.slice(6, 10)}`
  }

  // Format phone for API (add country code)
  const formatPhoneForAPI = (phoneNumber) => {
    const digits = phoneNumber.replace(/\D/g, '')
    if (digits.length === 10) {
      return `+1${digits}`
    } else if (digits.length === 11 && digits.startsWith('1')) {
      return `+${digits}`
    }
    throw new Error('Please enter a valid 10-digit US phone number')
  }

  const handleEmailSignUp = async (e) => {
    e.preventDefault()
    safeSetState(setError)('')
    safeSetState(setSuccess)('')

    if (password !== confirmPassword) {
      safeSetState(setError)('Passwords do not match')
      return
    }

    if (password.length < 6) {
      safeSetState(setError)('Password must be at least 6 characters')
      return
    }

    safeSetState(setLoading)(true)
    armSavedTap()

    // Passing `from` makes the confirmation email link open that page
    const { data, error } = await signUp(email, password, {
  username: username.toLowerCase().replace(/\s/g, ''),
  full_name: fullName,
  wants_newsletter: wantsNewsletter
}, from)

    if (!mountedRef.current) return

    if (error) {
      disarmSaved()
      setError(error.message)
      setLoading(false)
    } else if (data?.session) {
      // Email confirmation is switched off in Supabase: already signed in,
      // so carry on as a sign-in does
      navigate(from, { replace: true })
    } else {
      // The claim or saved tap armed above stays armed: the code from the
      // email, typed in this tab, signs in here and they're applied
      setConfirmEmail(String(email || '').trim())
      setSignupCode('')
      setCodeError('')
      setSuccess(cameForRound
        ? 'Check your email to confirm your account! The link will bring you back to this round.'
        : cameForClaim
          ? 'Check your email to confirm your account! The link will bring you back to your round.'
          : cameForFilm
            ? 'Check your email to confirm your account! The link takes you to add your rounds and make your film.'
            : 'Check your email to confirm your account!')
      setEmail('')
      setPassword('')
      setConfirmPassword('')
      setUsername('')
      setFullName('')
      setLoading(false)
    }
  }

  // The code from the "Confirm signup" email, typed on the check-email panel.
  // Signing in here, in the same tab, keeps whatever this browser was
  // holding (an invite, a claim, a tapped reaction): nothing is disarmed,
  // whatever the answer.
  const handleSignupCode = async (e) => {
    e.preventDefault()
    if (codeBusyRef.current || signupCode.length < SIGNUP_CODE_MIN || !confirmEmail) return
    codeBusyRef.current = true
    setCodeBusy(true)
    setCodeError('')

    let reply
    try {
      reply = await verifySignupCode(confirmEmail, signupCode)
    } catch (err) {
      reply = { data: null, error: err }
    }
    codeBusyRef.current = false
    if (!mountedRef.current) return

    if (reply?.error || !reply) {
      const { status, message } = describeSignupCodeError(reply?.error)
      trackEvent('signup_code_verify', { status })
      setCodeError(message)
      setCodeBusy(false)
      return
    }

    trackEvent('signup_code_verify', { status: 'ok' })
    if (!reply.data?.session) {
      // Confirmed, but not signed in (not expected from Supabase): the
      // sign-in form, with their email already in
      const confirmed = confirmEmail
      setCodeBusy(false)
      switchAuthMode('signin')
      setEmail(confirmed)
      return
    }
    // Signed in: the auth listener would send the screen on too
    navigate(from, { replace: true })
  }

  // "Wrong email? Start again": back to an empty sign-up form. Submitting it
  // arms the claim or saved tap again.
  const startSignupAgain = () => {
    disarmSaved()
    setConfirmEmail('')
    setSignupCode('')
    setCodeError('')
    setSuccess('')
    setError('')
  }

  // "Already confirmed? Sign in" (e.g. they tapped the link on another
  // device): the sign-in form, with the email they just used already in
  const signInInstead = () => {
    const confirmed = confirmEmail
    switchAuthMode('signin')
    setEmail(confirmed)
  }

  const handleEmailSignIn = async (e) => {
    e.preventDefault()
    safeSetState(setError)('')
    safeSetState(setLoading)(true)
    armSavedTap()

    const { error } = await signIn(email, password)

    if (!mountedRef.current) return

    if (error) {
      disarmSaved()
      setError('Invalid email or password')
      setLoading(false)
    } else {
      // Navigate will unmount, so no need to setLoading(false)
      navigate(from, { replace: true })
    }
  }

  const handlePhoneSignIn = async (e) => {
    e.preventDefault()
    safeSetState(setError)('')
    safeSetState(setSuccess)('')
    safeSetState(setLoading)(true)

    try {
      const formattedPhone = formatPhoneForAPI(phone)
      
      if (!showOtpInput) {
        // Send OTP
        const { error } = await signInWithPhone(formattedPhone)
        
        if (!mountedRef.current) return

        if (error) {
          setError(error.message)
          setLoading(false)
        } else {
          setShowOtpInput(true)
          setSuccess(`Verification code sent to ${formattedPhone}`)
          setLoading(false)
        }
      } else {
        // Verify OTP
        armSavedTap()
        const { error } = await verifyPhoneOTP(formattedPhone, otpCode)
        
        if (!mountedRef.current) return

        if (error) {
          disarmSaved()
          setError(error.message)
          setLoading(false)
        } else {
          navigate(from, { replace: true })
        }
      }
    } catch (err) {
      disarmSaved()
      if (mountedRef.current) {
        setError(err.message)
        setLoading(false)
      }
    }
  }

  const handleGoogleSignIn = async () => {
  safeSetState(setError)('')
  safeSetState(setLoading)(true)

  // Google always returns to the home page; remember where to continue.
  // The app shell reads this once after sign-in (and sign-out clears it).
  saveRedirectAfterLogin(from)
  armSavedTap()

  const { error } = await signInWithGoogle()

  if (!mountedRef.current) return

  if (error) {
    disarmSaved()
    setError(error.message)
    setLoading(false)
  }
  // Google OAuth handles redirect automatically
  // Loading stays true for redirect flow
}

  const handlePasswordReset = async (e) => {
    e.preventDefault()
    safeSetState(setError)('')
    safeSetState(setSuccess)('')
    safeSetState(setLoading)(true)

    const { error } = await resetPassword(email)

    if (!mountedRef.current) return

    if (error) {
      setError(error.message)
    } else {
      setSuccess('Check your email for password reset instructions!')
      setEmail('')
    }
    setLoading(false)
  }

  // Helper function to switch modes
  const switchAuthMode = (mode) => {
    setAuthMode(mode)
    // useEffect will handle clearing sensitive data
  }

  // Wait for the session check, then send already-signed-in users on their
  // way instead of showing them a login form (e.g. after a slow token refresh
  // bounced them here, or a stale "Log in" bookmark)
  if (authLoading) {
    return <FullPageSpinner />
  }
  if (user) {
    return <Navigate to={from} replace />
  }

  // The "check your email" panel takes the place of the sign-up form
  const checkingEmail = authMode === 'signup' && !!confirmEmail

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-green-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8">
        {/* Logo */}
<div className="text-center mb-8">
  <div className="flex justify-center mb-4">
    <img src="/logo-full.png" alt="Dogleg.io" className="h-16 sm:h-20 object-contain" />
  </div>
  
  {/* Marketing content - remove old h1 "Dogleg.io" since it's in the image now */}
  {(authMode === 'signin' || authMode === 'signup') && (
    <div className="mt-4">
      {/* Same message as the landing page's headline */}
      <p className="text-lg font-semibold text-green-700 mb-3">
        <span className="block text-gray-900">Strava for golf.</span>{' '}
        <span className="block text-balance">Track every round. Watch your handicap drop.</span>
      </p>
      {cameForRound && (
        <p className="text-sm font-medium text-gray-700 mb-3">
          {pendingAction
            ? pendingActionAuthLine(pendingAction, authMode === 'signup' ? 'signup' : 'signin')
            : authMode === 'signup'
              ? 'Create a free account to react and comment on this round.'
              : 'Sign in to react and comment on this round.'}
        </p>
      )}
      {cameForClaim && (
        <p className="text-sm font-medium text-gray-700 mb-3 break-words">
          {pendingClaim
            ? `${checkingEmail ? 'Confirm your email' : authMode === 'signup' ? 'Create your free account' : 'Sign in'} to save your round${pendingClaim.poster ? ` from @${pendingClaim.poster}'s scorecard` : ''}. Nothing posts until you tap Save Round.`
            : authMode === 'signup'
              ? 'Create a free account to claim your round.'
              : 'Sign in to claim your round.'}
        </p>
      )}
      {carriedRounds > 0 && (
        <p className="text-sm font-medium text-gray-700 mb-3">
          {authMode === 'signup'
            ? `Create your free account and your ${carriedRounds} ${carriedRounds === 1 ? 'round' : 'rounds'} will be waiting. Nothing is saved until you tap Save.`
            : `Sign in and your ${carriedRounds} ${carriedRounds === 1 ? 'round' : 'rounds'} will be waiting. Nothing is saved until you tap Save.`}
        </p>
      )}
      {pendingInvite && !inviteIsClaimPoster && (
        <p className="text-sm font-medium text-gray-700 mb-3 break-words">
          {checkingEmail
            ? (cameForFilm
              ? `Confirm your email to make your ${filmYear} film. You'll follow @${pendingInvite.username}.`
              : `@${pendingInvite.username} invited you. Confirm your email to follow them.`)
            : cameForFilm
            ? (authMode === 'signup'
              ? `Make your ${filmYear} film: create your free account, then add a few rounds you remember. You'll follow @${pendingInvite.username}.`
              : `Sign in to make your ${filmYear} film. You'll follow @${pendingInvite.username}.`)
            : authMode === 'signup'
            ? `@${pendingInvite.username} invited you — create your free account to follow them.`
            : `Sign in to follow @${pendingInvite.username}.`}
        </p>
      )}
              <div className="flex flex-col gap-1 text-sm text-gray-600">
                <p>📈 A real handicap, automatically</p>
                <p>🐶 A Dogleg Score for every round</p>
                <p>👥 Your friends' rounds in one feed</p>
              </div>
            </div>
          )}
          
          {/* Simple subtitle for other modes */}
          {authMode === 'phone' && (
            <p className="text-gray-600 mt-2">Sign in with your phone</p>
          )}
          {authMode === 'reset' && (
            <p className="text-gray-600 mt-2">Reset your password</p>
          )}
        </div>

        {/* Error and Success Messages */}
        {error && (
          <div className="mb-4 p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm" role="alert">
            {error}
          </div>
        )}
        
        {success && (
          <div className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm" role="status" aria-live="polite">
            {success}
          </div>
        )}

        {/* Google Sign In - FIRST for signin/signup (not inside the apps
            whose own browsers Google refuses, when opened from a claim
            link, an invite link or a friend's year film) */}
        {(authMode === 'signin' || authMode === 'signup') && !hideGoogle && !checkingEmail && (
          <>
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full flex items-center justify-center gap-3 py-3 border-2 border-gray-300 rounded-lg hover:bg-gray-50 font-medium"
                disabled={loading}
              >
                <GoogleIcon />
                <span>Continue with Google</span>
              </button>
            </div>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-gray-300"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-gray-500">Or continue with email</span>
              </div>
            </div>
          </>
        )}
        {/* Without the Google button, a golfer whose account uses Google
            needs to know where it went */}
        {(authMode === 'signin' || authMode === 'signup') && hideGoogle && !checkingEmail && (
          <p className="mb-4 text-sm text-gray-600 text-center">
            {/* (to someone making an account, "Signed up with Google?"
                reads oddly: final pass round 2) */}
            {cameForClaim
              ? 'Signed up with Google? Go back to the claim link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
              : `${authMode === 'signup' ? 'Want to use Google?' : 'Signed up with Google?'} Go back to the link and open it in Safari or Chrome (in most apps: tap ••• and choose Open in browser).`}
          </p>
        )}

        {/* Sign In Form */}
        {authMode === 'signin' && (
          <form onSubmit={handleEmailSignIn} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="your@email.com"
                autoComplete="email"
                inputMode="email"
                required
                disabled={loading}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="••••••••"
                autoComplete="current-password"
                required
                disabled={loading}
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => switchAuthMode('reset')}
                className="text-sm text-green-600 hover:text-green-700"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        {/* Check your email: the link in the email works, and so does the
            code in it, typed here (same tab, so nothing waiting is lost) */}
        {checkingEmail && (
          <div className="space-y-4">
            <div>
              <p className="text-sm text-gray-700 break-all">We sent it to {confirmEmail}.</p>
              <p className="text-xs text-gray-500 mt-1">Not there? Check your spam or junk folder.</p>
            </div>
            <form onSubmit={handleSignupCode} className="space-y-3" noValidate>
              <div>
                <label htmlFor="signup-code" className="block text-sm font-medium text-gray-700 mb-1">
                  {SIGNUP_CODE_LABEL}
                </label>
                <input
                  id="signup-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label={SIGNUP_CODE_LABEL}
                  aria-invalid={codeError ? true : undefined}
                  aria-describedby={codeError ? 'signup-code-error' : undefined}
                  value={signupCode}
                  onChange={(e) => {
                    // Digits only, so a pasted "123 456" works
                    setSignupCode(e.target.value.replace(/\D/g, '').slice(0, SIGNUP_CODE_MAX))
                    setCodeError('')
                  }}
                  readOnly={codeBusy}
                  onFocus={() => {
                    // After the keyboard has opened (the page has shrunk by then)
                    clearTimeout(codeScrollTimerRef.current)
                    codeScrollTimerRef.current = setTimeout(() => {
                      codeConfirmRef.current?.scrollIntoView?.({ block: 'nearest' })
                    }, 350)
                  }}
                  // Red while the message shows (a red ring while focused)
                  className={`w-full px-4 py-3 border ${codeError ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-300 focus:border-transparent focus:ring-green-500'} rounded-lg focus:ring-2 text-2xl text-center tracking-widest`}
                />
                {/* Right under the digits and above Confirm, so it's in view
                    with the keypad up (Confirm is scrolled to the bottom edge) */}
                {codeError && (
                  <p id="signup-code-error" className="mt-2 text-sm text-red-700" role="alert">
                    {codeError}
                  </p>
                )}
              </div>
              <button
                ref={codeConfirmRef}
                type="submit"
                disabled={codeBusy || signupCode.length < SIGNUP_CODE_MIN}
                className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
              >
                {codeBusy ? 'Confirming…' : 'Confirm'}
              </button>
            </form>
            {/* Text buttons, but each a full 44px tall to tap */}
            <div className="flex flex-col items-center gap-1 pt-1">
              <button
                type="button"
                onClick={startSignupAgain}
                disabled={codeBusy}
                className="min-h-[44px] px-4 text-sm text-gray-600 hover:text-gray-800 disabled:text-gray-400"
              >
                Wrong email? Start again
              </button>
              <button
                type="button"
                onClick={signInInstead}
                disabled={codeBusy}
                className="min-h-[44px] px-4 text-sm font-semibold text-green-600 hover:text-green-700 disabled:text-gray-400"
              >
                Already confirmed? Sign in
              </button>
            </div>
          </div>
        )}

        {/* Sign Up Form */}
        {authMode === 'signup' && !checkingEmail && (
          <form onSubmit={handleEmailSignUp} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="johndoe"
                autoComplete="username"
                required
                disabled={loading}
                pattern="[a-zA-Z0-9_]{3,20}"
                title="3-20 characters (letters, numbers, underscores)"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="John Doe"
                autoComplete="name"
                required
                disabled={loading}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="your@email.com"
                autoComplete="email"
                inputMode="email"
                required
                disabled={loading}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="••••••••"
                autoComplete="new-password"
                required
                disabled={loading}
                minLength={6}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="••••••••"
                autoComplete="new-password"
                required
                disabled={loading}
              />
            </div>

            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                id="terms-checkbox"
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                className="mt-1 h-4 w-4 text-green-600 rounded border-gray-300 focus:ring-green-500"
                required
                disabled={loading}
              />
              <label htmlFor="terms-checkbox" className="text-sm text-gray-600">
                I am at least 13 years old and agree to the{' '}
                <a href="/terms" target="_blank" className="text-green-600 hover:underline">
                  Terms of Service
                </a>
                {' '}and{' '}
                <a href="/privacy" target="_blank" className="text-green-600 hover:underline">
                  Privacy Policy
                </a>
              </label>
            </div>

            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                id="newsletter-checkbox"
                checked={wantsNewsletter}
                onChange={(e) => setWantsNewsletter(e.target.checked)}
                className="mt-1 h-4 w-4 text-green-600 rounded border-gray-300 focus:ring-green-500"
                disabled={loading}
              />
              <label htmlFor="newsletter-checkbox" className="text-sm text-gray-600">
                {NEWSLETTER_LABEL}
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
            >
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          </form>
        )}

        {/* Phone Sign In Form */}
        {authMode === 'phone' && (
          <form onSubmit={handlePhoneSignIn} className="space-y-4">
            {!showOtpInput ? (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(formatPhoneNumber(e.target.value))}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-lg"
                  placeholder="(123) 456-7890"
                  autoComplete="tel"
                  inputMode="tel"
                  required
                  disabled={loading}
                  maxLength={14}
                />
                <p className="text-xs text-gray-500 mt-1">
                  We'll send you a verification code via SMS (US numbers only)
                </p>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Verification Code
                </label>
                <input
                  type="text"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-2xl text-center tracking-widest"
                  placeholder="000000"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  required
                  disabled={loading}
                  maxLength={6}
                  pattern="[0-9]{6}"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Enter the 6-digit code sent to {phone}
                </p>
                
                <button
                  type="button"
                  onClick={() => {
                    setShowOtpInput(false)
                    setOtpCode('')
                  }}
                  className="text-sm text-green-600 hover:text-green-700 mt-2 disabled:text-gray-400"
                  disabled={loading}
                >
                  Use a different number
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (showOtpInput && otpCode.length !== 6)}
              className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
            >
              {loading ? 'Processing...' : showOtpInput ? 'Verify Code' : 'Send Code'}
            </button>
          </form>
        )}

        {/* Password Reset Form */}
        {authMode === 'reset' && (
          <form onSubmit={handlePasswordReset} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                placeholder="your@email.com"
                autoComplete="email"
                inputMode="email"
                required
                disabled={loading}
              />
              <p className="text-xs text-gray-500 mt-1">
                We'll send you instructions to reset your password
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 disabled:bg-gray-400"
            >
              {loading ? 'Sending...' : 'Send Reset Instructions'}
            </button>

            <button
              type="button"
              onClick={() => switchAuthMode('signin')}
              className="w-full text-sm text-gray-600 hover:text-gray-800"
            >
              Back to Sign In
            </button>
          </form>
        )}

        {/* Toggle between Sign In and Sign Up */}
        {authMode !== 'phone' && authMode !== 'reset' && !checkingEmail && (
          <div className="mt-6 text-center">
            <span className="text-sm text-gray-600">
              {authMode === 'signin' ? "Don't have an account? " : "Already have an account? "}
            </span>
            <button
              type="button"
              onClick={() => switchAuthMode(authMode === 'signin' ? 'signup' : 'signin')}
              className="text-sm font-semibold text-green-600 hover:text-green-700"
            >
              {authMode === 'signin' ? 'Sign Up' : 'Sign In'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default AuthScreen