import { useState, useRef, useEffect, useLayoutEffect } from 'react'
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
import {
  signupFromKey,
  startSignupCodeCheck,
  endSignupCodeCheck,
  trackEmailConfirmed,
} from '../../utils/signupFunnel'
import GoogleTermsNote from './GoogleTermsNote'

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
const CODE_INVALID = "That code didn't work. Check the numbers and try again, or send the email again below."
const CODE_RATE_LIMITED = 'Too many tries. Wait a minute, then try again.'
const CODE_FAILED = "Couldn't check the code. Check your connection and try again."
// Supabase lets a project send 6 to 10 digits; the email says 6
const SIGNUP_CODE_MIN = 6
const SIGNUP_CODE_MAX = 10

// A golfer signs in with the right password before they have confirmed
// their email. They used to read "Invalid email or password". Now the
// check-your-email panel opens with this sentence in its green box. (It
// doesn't promise a code: the email carries one only when its template in
// Supabase has it. The link in an old email may no longer work, so the
// sentence says what to do then.)
const NOT_CONFIRMED_YET = "Your email isn't confirmed yet. Tap the link in the email we sent you. Can't find it, or the link no longer works? Send it again below."

// The panel's "Didn't get it? Send it again" button, and the one line under
// it that says how it went.
const RESEND_LABEL = "Didn't get it? Send it again"
// After a sign-in: the password was right, so the account is waiting for
// its email and a new one really goes out
const RESEND_SENT = 'Sent. Use the newest email: older ones stop working.'
// After a sign-up: Supabase answers the same whether or not it sent an
// email. So this line is worded to be true either way, and it says what to
// do when nothing comes.
const RESEND_ASKED = 'Asked for a new email. Use the newest one: older ones stop working. Still nothing? You may already have an account: sign in below.'
const RESEND_WAIT = 'Too soon to send another email. Wait a minute, then try again.'
const RESEND_LATER = "Can't send another email right now. Try again later."
const RESEND_FAILED = "Couldn't send the email. Check your connection and try again."
// The app takes it that an address can be sent one email a minute (Supabase's
// usual rule). For a minute after this screen's own sign-up or its own last
// send, the button answers "too soon" itself and asks for nothing.
const RESEND_HOLD_MS = 60 * 1000

// Supabase gives this answer only when the password was right, so the screen
// can say plainly that the email isn't confirmed yet
const isEmailNotConfirmed = (error) =>
  String(error?.code ?? '') === 'email_not_confirmed' || /email not confirmed/i.test(String(error?.message ?? ''))

// "Send it again" was refused or failed: which plain line the golfer reads.
// Supabase's own words are never shown. Only its one-a-minute answer says
// how many seconds are left ("...after 47 seconds"), so only that one gets
// "wait a minute". Its other limits don't lift in a minute, so they get a
// line that doesn't promise that. Anything else reads as a lost connection.
export function describeResendError(error) {
  const status = Number(error?.status)
  const code = String(error?.code ?? '')
  if (status === 429 || code.startsWith('over_')) {
    return /after \d+ seconds?/i.test(String(error?.message ?? '')) ? RESEND_WAIT : RESEND_LATER
  }
  return RESEND_FAILED
}

// Put the window at the top of the page. (A browser without window.scrollTo
// is left as it is.)
function scrollToTop() {
  try {
    window.scrollTo(0, 0)
  } catch {
    // nothing to scroll
  }
}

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
  // Where this visitor came from, for the sign-up funnel's auth_view and
  // signup_submit (utils/signupFunnel.js): 'claim', 'recap' (a friend's
  // year film), 'round', 'invite', 'handicap' (the calculator's Save goes
  // on to /recent-rounds, its header buttons back to /handicap), an invite
  // this browser remembered, or 'direct'. One word, never the address.
  const funnelFrom = signupFromKey({
    claim: cameForClaim,
    film: cameForFilm,
    round: cameForRound,
    invite: cameForInvite,
    handicap: requestedPath === '/recent-rounds' || requestedPath === '/handicap',
    rememberedInvite: !!pendingInvite,
  })
  // Google refuses to sign in inside Instagram's, Facebook's, Messenger's,
  // TikTok's and WhatsApp's own browsers (utils/inAppBrowser.js). So there
  // is no "Continue with Google" button there, whichever page the golfer
  // came from, and they sign up with email. Where it helps, a line says how
  // to get Google back (googleHint, further down).
  const [hideGoogle] = useState(() => isInAppBrowser())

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
  // The red message (for example "Passwords do not match"). It sits just
  // above the button of the form that is showing, where the golfer is
  // looking when they tap it. Every time one is set, even the same words
  // again, it is brought into view (the effect further down), so the count
  // goes up each time.
  const [error, setErrorText] = useState('')
  const [errorCount, setErrorCount] = useState(0)
  const errorRef = useRef(null)
  const setError = (message) => {
    setErrorText(message)
    if (message) setErrorCount((n) => n + 1)
  }
  const [success, setSuccess] = useState('')
  // After an email sign-up that needs confirming: the address it went to
  // (React state only, nothing stored), and the code typed from the email.
  // While set, the sign-up form gives way to the "check your email" panel.
  // (The same after a sign-in before the email was confirmed: the sign-in
  // form gives way to the panel.)
  const [confirmEmail, setConfirmEmail] = useState('')
  const [signupCode, setSignupCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const codeBusyRef = useRef(false)
  // "Didn't get it? Send it again" on that panel: the button reads
  // "Sending…" while the new email is asked for, then one line under it
  // says how it went ({ ok, text }: green when ok, red when not)
  const [resendBusy, setResendBusy] = useState(false)
  const resendBusyRef = useRef(false)
  const [resendNote, setResendNote] = useState(null)
  // When this screen last had a confirmation email sent (its own sign-up or
  // its own "send it again"); 0 when it hasn't
  const lastSentAtRef = useRef(0)
  // Which showing of the panel a "send it again" was asked on. The number
  // goes up each time they leave the panel ("Wrong email? Start again" or
  // "Already confirmed? Sign in"). So a slow answer that comes back after
  // they left says nothing on the next panel, and the button there is not
  // left reading "Sending…".
  const panelTurnRef = useRef(0)
  const leavePanel = () => {
    panelTurnRef.current += 1
    resendBusyRef.current = false
    setResendBusy(false)
  }
  // The panel's three text buttons. The line saying how it went appears
  // among them and can push the last one ("Already confirmed? Sign in",
  // which the line points to) off a small screen. So when the line appears,
  // the group is brought back into view.
  const panelButtonsRef = useRef(null)
  useEffect(() => {
    if (resendNote) panelButtonsRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [resendNote])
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
    resendSignupEmail,
    signInWithGoogle,
    resetPassword 
  } = useAuth()

  // The "check your email" panel takes the place of the sign-up form (or of
  // the sign-in form, for an account whose email was never confirmed)
  const checkingEmail = (authMode === 'signup' || authMode === 'signin') && !!confirmEmail
  // The green box (the top of that panel)
  const successRef = useRef(null)

  // The screen opens at the top: logo, headline, "Continue with Google".
  // Moving here from another page keeps that page's scroll position (the
  // browser does that). So a golfer who tapped a button low on a long page,
  // such as the handicap calculator's "Save these and keep it automatic",
  // landed at the bottom of this screen with the headline and the Google
  // button out of sight. The same goes for each swap of form on this screen
  // (Sign Up, Sign In, Forgot password?): the next form starts at the top.
  // The check-your-email panel is the exception. The logo and the lines
  // under it stay above the panel, so the panel's green box is brought near
  // the top of the screen instead. The box, the code box and Confirm are
  // then all in view.
  // This runs only when the form or panel changes, never while they type.
  // It runs before the screen is drawn, so nothing is seen to jump. It only
  // scrolls the window: the address and the Back button are untouched.
  useLayoutEffect(() => {
    try {
      const box = checkingEmail ? successRef.current : null
      window.scrollTo(0, box ? Math.max(0, Math.round(box.getBoundingClientRect().top + window.scrollY) - 16) : 0)
    } catch {
      // nothing to scroll
    }
  }, [authMode, checkingEmail])

  // Leaving after a sign-in: the next page starts at the top too. This
  // screen may have been scrolled (a long form on a small phone), and the
  // signed-in app starts every page at the top except the Feed. Without
  // this, a golfer's first screen after signing in opened part-way down.
  const leave = () => {
    scrollToTop()
    navigate(from, { replace: true })
  }
  // (The same when the app notices the sign-in before this screen does, and
  // the screen sends them on: see the <Navigate> below.)
  const signedIn = !!user
  useLayoutEffect(() => {
    if (signedIn) scrollToTop()
  }, [signedIn])

  // A red message has just been set: bring it to the middle of the screen
  // (it sits just above the button they tapped) and move focus to it.
  // Moving focus off the text box should also put a phone's keyboard away,
  // so the message isn't hidden under it. Focus is asked not to scroll: the
  // one scroll is the one to the middle. This runs only when a message is
  // set, never while they type (typing takes the message away).
  useEffect(() => {
    if (!error) return
    const box = errorRef.current
    try {
      box?.focus?.({ preventScroll: true })
      box?.scrollIntoView?.({ block: 'center' })
    } catch {
      // best effort
    }
  }, [error, errorCount])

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
  // (One exception: when the password was right and only the email is not
  // confirmed yet, the mark stays, as after a sign-up.)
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
    setResendNote(null)
  }, [authMode])

  // The sign-up funnel's auth_view (utils/signupFunnel.js): once when a form
  // first shows (not while the screen waits for the session check, and not
  // for a signed-in visitor it sends straight on), and again each time the
  // visitor switches form (Sign Up, Sign In, Forgot password?). The ref
  // holds the form last counted, so a re-render never sends it again, nor
  // does development's StrictMode running this effect twice.
  const formShown = !authLoading && !user
  const viewSentRef = useRef(null)
  useEffect(() => {
    if (!formShown || viewSentRef.current === authMode) return
    viewSentRef.current = authMode
    trackEvent('auth_view', { form: authMode, from: funnelFrom })
  }, [formShown, authMode, funnelFrom])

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

    // The sign-up funnel: the form passed its own checks and is sent
    trackEvent('signup_submit', { method: 'email', from: funnelFrom })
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
      leave()
    } else {
      // The claim or saved tap armed above stays armed: the code from the
      // email, typed in this tab, signs in here and they're applied
      setConfirmEmail(String(email || '').trim())
      setSignupCode('')
      setCodeError('')
      setResendNote(null)
      lastSentAtRef.current = Date.now()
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
    // (Supabase signs the account in before it answers: that sign-in is the
    // code's, not a tap on the email's link. See utils/signupFunnel.js.)
    startSignupCodeCheck()
    try {
      reply = await verifySignupCode(confirmEmail, signupCode)
    } catch (err) {
      reply = { data: null, error: err }
    }
    // The sign-up funnel's email_confirmed: the code worked, so the address
    // is confirmed. Sent here, before anything else, so it is counted even
    // if the screen has already moved on to the next page.
    if (reply && !reply.error) {
      trackEmailConfirmed(reply.data?.user?.id || reply.data?.session?.user?.id, 'code')
    }
    endSignupCodeCheck()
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
      setCodeBusy(false)
      signInInstead()
      return
    }
    // Signed in: the auth listener would send the screen on too
    leave()
  }

  // "Wrong email? Start again": back to the sign-up form, with the email and
  // the passwords empty. Submitting it arms the claim or saved tap again.
  // (When a sign-in before confirming brought the panel up, this opens the
  // sign-up form too, with whatever they had typed there before.)
  const startSignupAgain = () => {
    leavePanel()
    disarmSaved()
    setConfirmEmail('')
    setSignupCode('')
    setCodeError('')
    setResendNote(null)
    setSuccess('')
    setError('')
    setEmail('')
    if (authMode !== 'signup') switchAuthMode('signup')
  }

  // "Didn't get it? Send it again": asks for a new confirmation email to the
  // same address. Its link opens the page this visit was heading for (after
  // a sign-up, the same page as the first email's). A claim or saved tap
  // stays armed, and nothing is stored or tracked.
  //  - In the first minute after this screen's own sign-up or its own last
  //    send, the golfer reads "Too soon…" and nothing is asked for.
  //  - After a sign-up the line under the button is worded to be true
  //    whether or not an email went out (RESEND_ASKED). After a sign-in one
  //    really did (RESEND_SENT).
  //  - A refusal or a failure gets a plain line (describeResendError).
  // Tapping it also takes away an old "That code didn't work" message.
  const handleResend = async () => {
    if (resendBusyRef.current || !confirmEmail) return
    setCodeError('')
    if (Date.now() - lastSentAtRef.current < RESEND_HOLD_MS) {
      setResendNote({ ok: false, text: RESEND_WAIT })
      return
    }
    const turn = panelTurnRef.current
    resendBusyRef.current = true
    setResendBusy(true)
    setResendNote(null)

    let reply
    try {
      reply = await resendSignupEmail(confirmEmail, from)
    } catch (err) {
      reply = { data: null, error: err }
    }
    // They left the panel while this was on its way: the answer is not for
    // the panel showing now, so it sets no line and starts no minute
    if (turn !== panelTurnRef.current) return
    resendBusyRef.current = false
    if (!mountedRef.current) return

    setResendBusy(false)
    if (reply?.error || !reply) {
      setResendNote({ ok: false, text: describeResendError(reply?.error) })
    } else {
      lastSentAtRef.current = Date.now()
      setResendNote({ ok: true, text: authMode === 'signin' ? RESEND_SENT : RESEND_ASKED })
    }
  }

  // "Already confirmed? Sign in" (e.g. they tapped the link on another
  // device): the sign-in form, with the email they just used already in
  const signInInstead = () => {
    const confirmed = confirmEmail
    leavePanel()
    switchAuthMode('signin')
    // The panel is closed here, not left to the change of form: when a
    // sign-in before confirming brought it up, the form doesn't change
    setConfirmEmail('')
    setSignupCode('')
    setCodeError('')
    setResendNote(null)
    setSuccess('')
    setEmail(confirmed)
  }

  const handleEmailSignIn = async (e) => {
    e.preventDefault()
    safeSetState(setError)('')
    safeSetState(setLoading)(true)
    armSavedTap()

    const { error } = await signIn(email, password)

    if (!mountedRef.current) return

    if (error && isEmailNotConfirmed(error)) {
      // The password was right, but they never confirmed their email. They
      // see the check-your-email panel for that address (the code box and
      // "Didn't get it? Send it again"), not "Invalid email or password".
      // The claim or saved tap armed above stays armed, as after a sign-up:
      // the code typed here signs them in, in this tab.
      setConfirmEmail(String(email || '').trim())
      setSignupCode('')
      setCodeError('')
      setResendNote(null)
      setSuccess(NOT_CONFIRMED_YET)
      setPassword('')
      setLoading(false)
    } else if (error) {
      disarmSaved()
      setError('Invalid email or password')
      setLoading(false)
    } else {
      // Navigate will unmount, so no need to setLoading(false)
      leave()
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
          leave()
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
  // The sign-up funnel: "Continue with Google" tapped on the sign-up form
  // (on the sign-in form it is a sign-in, so it isn't counted)
  if (authMode === 'signup') trackEvent('signup_submit', { method: 'google', from: funnelFrom })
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

  // Inside an app's own browser there is no Google button (hideGoogle,
  // above). This line tells a golfer whose account uses Google how to get
  // it back.
  //  - From a friend's link (a claim, an invite, a year film, a shared
  //    round) there is a link to go back to. Opening that link in Safari or
  //    Chrome brings the invite, claim or round along.
  //  - From anywhere else (the home page, the handicap calculator) there is
  //    no link to go back to, so the sign-in form says to open this page.
  //    The sign-up form says nothing there: email is the way in, and it
  //    keeps what this browser is holding (rounds typed into the calculator
  //    do not travel to another browser). For the same reason the sign-in
  //    line adds, when calculator rounds are waiting, that they stay here.
  // To someone making an account, "Signed up with Google?" reads oddly, so
  // the sign-up form asks "Want to use Google?".
  const OPEN_IN_BROWSER = 'in Safari or Chrome (in most apps: tap ••• and choose Open in browser).'
  const googleHint = cameForClaim
    ? `Signed up with Google? Go back to the claim link and open it ${OPEN_IN_BROWSER}`
    : cameForInvite || cameForFilm || cameForRound
      ? `${authMode === 'signup' ? 'Want to use Google?' : 'Signed up with Google?'} Go back to the link and open it ${OPEN_IN_BROWSER}`
      : authMode === 'signin'
        ? `Signed up with Google? Open this page ${OPEN_IN_BROWSER}${carriedRounds > 0 ? " Your calculator rounds stay in this browser, so they won't be waiting there." : ''}`
        : null

  // Changing anything in a form takes its red message away. The message was
  // about their last try, and would otherwise sit above the button after
  // the mistake is fixed.
  const clearError = () => {
    if (error) setError('')
  }

  // The red message. Each form draws it just above its own button, where
  // the golfer is looking when they tap it. (It can take focus, so that it
  // can be brought into view: see the effect further up.)
  const errorBox = error && (
    <div
      ref={errorRef}
      tabIndex={-1}
      className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm focus:outline-none"
      role="alert"
    >
      {error}
    </div>
  )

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
            ? pendingActionAuthLine(pendingAction, checkingEmail ? 'confirm' : authMode === 'signup' ? 'signup' : 'signin')
            : checkingEmail
              ? 'Confirm your email to react and comment on this round.'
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
          {`${checkingEmail ? 'Confirm your email' : authMode === 'signup' ? 'Create your free account' : 'Sign in'} and your ${carriedRounds} ${carriedRounds === 1 ? 'round' : 'rounds'} will be waiting. Nothing is saved until you tap Save.`}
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

        {/* The green message. (The red one sits inside each form, just above
            its button: see errorBox.) On the check-your-email panel this
            box is what the window is lined up with. */}
        {success && (
          <div ref={successRef} className="mb-4 p-4 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm" role="status" aria-live="polite">
            {success}
          </div>
        )}

        {/* "Continue with Google" comes first on the sign-in and sign-up
            forms. It is left out inside the apps whose own browsers Google
            refuses (hideGoogle), whichever page the golfer came from. */}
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
              {/* Email sign-ups tick a box for the Terms, the Privacy Policy
                  and "at least 13 years old". A Google sign-up has no box,
                  so the same is said here, before they leave for Google.
                  Nothing to tick: Google still starts with one tap. */}
              <GoogleTermsNote />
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
            needs to know how to get it back (googleHint, above; the sign-up
            form away from a friend's link has no such line) */}
        {(authMode === 'signin' || authMode === 'signup') && hideGoogle && !checkingEmail && googleHint && (
          <p className="mb-4 text-sm text-gray-600 text-center">
            {googleHint}
          </p>
        )}

        {/* Sign In Form (it gives way to the check-your-email panel when
            they sign in before confirming their email) */}
        {authMode === 'signin' && !checkingEmail && (
          <form onSubmit={handleEmailSignIn} onChange={clearError} className="space-y-4">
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

            {errorBox}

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
            <div ref={panelButtonsRef} className="flex flex-col items-center gap-1 pt-1">
              {/* The email never came, or its link no longer works: ask for
                  a new one (it waits while a code is being checked) */}
              <button
                type="button"
                onClick={handleResend}
                disabled={codeBusy || resendBusy}
                className="min-h-[44px] px-4 text-sm font-semibold text-green-600 hover:text-green-700 disabled:text-gray-400"
              >
                {resendBusy ? 'Sending…' : RESEND_LABEL}
              </button>
              {/* One line saying how that went. The paragraph is always on
                  the page, empty until then, so a screen reader hears the
                  words arrive. */}
              <p aria-live="polite" className={`text-sm text-center ${resendNote?.ok ? 'text-green-700' : 'text-red-700'}`}>
                {resendNote?.text}
              </p>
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
          <form onSubmit={handleEmailSignUp} onChange={clearError} className="space-y-4">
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

            {errorBox}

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
          <form onSubmit={handlePhoneSignIn} onChange={clearError} className="space-y-4">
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

            {errorBox}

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
          <form onSubmit={handlePasswordReset} onChange={clearError} className="space-y-4">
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

            {errorBox}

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