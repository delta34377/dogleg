import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../services/supabase'
import { setMonitoringUser } from '../utils/monitoring'
import { getSafeRedirectPath, clearRedirectAfterLogin } from '../utils/safeRedirect'
import { clearPendingAction, disarmPendingAction } from '../utils/pendingAction'
import { clearPendingClaim, disarmPendingClaim } from '../utils/pendingClaim'
import { trackSignUpIfNew } from '../utils/adsConversion'
import { trackEmailConfirmedIfNew } from '../utils/signupFunnel'
import { growthService } from '../services/growthService'
import { signupTrackingMetadata, sendSignupAttribution } from '../utils/firstVisit'
import { CARRY_METADATA_KEY, carryOverSignupData, clearCarryOver, staleCarryMetadata } from '../utils/handicapRounds'

const AuthContext = createContext({})
export const useAuth = () => useContext(AuthContext)

// How long the app waits for Supabase to say who is signed in before it
// stops waiting and shows the page as signed out (so it never hangs on the
// spinner). A browser that has a saved sign-in waits longer: when a phone
// wakes after an hour, or iOS reloads a tab it closed in the background,
// the saved access token has run out and getting a new one can take a few
// seconds while the network comes back. After 2 seconds a signed-in golfer
// was sent to the login page and then straight back once the new token
// arrived.
export const SESSION_CHECK_WAIT_MS = 2000
export const SAVED_SESSION_CHECK_WAIT_MS = 10000

// Does this browser hold a saved sign-in (one with a refresh token)?
// Supabase keeps it in localStorage under its storage key
// (sb-<project>-auth-token). Never throws.
export function hasSavedSession() {
  try {
    const storageKey = supabase.auth?.storageKey
    const keys = []
    if (typeof storageKey === 'string' && storageKey) {
      keys.push(storageKey)
    } else {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (/^sb-.+-auth-token$/.test(key || '')) keys.push(key)
      }
    }
    return keys.some((key) => {
      const saved = JSON.parse(localStorage.getItem(key) || 'null')
      const session = saved?.currentSession || saved
      return typeof session?.refresh_token === 'string' && session.refresh_token !== ''
    })
  } catch {
    return false
  }
}

// The same signed-in user with the same details. Supabase hands over a new
// copy of the user with every auth event, including the token refresh and
// the "signed in" it repeats each time the tab comes back into view; keeping
// the copy we already have means those don't re-render every page or re-run
// effects that depend on the user.
function sameUser(a, b) {
  if (a === b) return true
  if (!a || !b) return false
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  // True while the signed-in user's profile row is being fetched, so pages
  // can tell "still loading" apart from "failed to load" (profile stays null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [rechecking, setRechecking] = useState(false)

  // Guards to prevent stale updates & duplicate profile loads
  const mountedRef = useRef(false)
  const lastUserIdRef = useRef(null)
  const profileSeqRef = useRef(0)
  const recheckInFlightRef = useRef(false)
  const recheckTimeoutRef = useRef(null)
  const sessionExpRef = useRef(null)  // NEW: Track token expiry
  const userRef = useRef(null)  // NEW: Always-current user for handlers

  useEffect(() => {
    mountedRef.current = true

    // The user object to keep: the one we have when nothing changed
    const keepUser = (next) => (sameUser(userRef.current, next) ? userRef.current : next)

    let resolved = false
    const resolveLoadingOnce = () => {
      if (!resolved && mountedRef.current) {
        resolved = true
        setLoading(false)
      }
    }

    // 1) Subscribe to auth changes (handles SIGNED_IN/OUT and keeps user fresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mountedRef.current) return
      
      // NEW: Store token expiry time
      sessionExpRef.current = session?.expires_at ?? null
      
      // Keep user object fresh for TOKEN_REFRESHED too (a new object only
      // when something about the user changed)
      const nextUser = keepUser(session?.user ?? null)
      setUser(nextUser)
      userRef.current = nextUser  // Keep ref in sync

      const nextUserId = nextUser?.id || null
      if (nextUserId !== lastUserIdRef.current) {
        lastUserIdRef.current = nextUserId
        if (!nextUserId) {
          setProfile(null)
          setProfileLoading(false)
        } else {
          loadProfileLatest(nextUserId)
        }
      }

      // If we were in a refocus hold, end it as soon as auth resolves either way
      if (recheckInFlightRef.current &&
          (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED')) {
        recheckInFlightRef.current = false
        setRechecking(false)
        if (recheckTimeoutRef.current) {
          clearTimeout(recheckTimeoutRef.current)
          recheckTimeoutRef.current = null
        }
      }

      // No matter what the event is, the app can render now
      resolveLoadingOnce()
    })

    // 2) Seed state with current session (and also resolve loading)
    // Fallback so we never hang; longer while a saved sign-in is renewed
    const timeoutId = setTimeout(
      resolveLoadingOnce,
      hasSavedSession() ? SAVED_SESSION_CHECK_WAIT_MS : SESSION_CHECK_WAIT_MS
    )
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        if (!mountedRef.current) return
        
        // NEW: Store token expiry time
        sessionExpRef.current = session?.expires_at ?? null
        
        const nextUser = keepUser(session?.user ?? null)
        setUser(nextUser)
        userRef.current = nextUser  // Keep ref in sync

        const nextUserId = nextUser?.id || null
        if (nextUserId !== lastUserIdRef.current) {
          lastUserIdRef.current = nextUserId
          if (!nextUserId) {
            setProfile(null)
            setProfileLoading(false)
          } else {
            loadProfileLatest(nextUserId)
          }
        }
      })
      .catch(err => {
        console.error('getSession error:', err)
      })
      .finally(() => {
        clearTimeout(timeoutId)
        resolveLoadingOnce()
      })

    // 3) SMART REFOCUS: Only hold UI when token is expiring or no user
    const kickRefocusRecheck = async () => {
      if (!mountedRef.current || recheckInFlightRef.current) return
      
      // Check if we actually need to refresh
      const now = Math.floor(Date.now() / 1000)
      const rawExp = sessionExpRef.current
      // Handle both number (UNIX) and string (ISO) formats
      const expSec = 
        typeof rawExp === 'number' 
          ? rawExp
          : typeof rawExp === 'string'
            ? Math.floor(new Date(rawExp).getTime() / 1000)
            : null
      const hasUser = !!userRef.current  // Use ref to get current value
      const nearExpiry = expSec ? (expSec - now) <= 30 : !hasUser
      
      // If user exists and token isn't expiring, skip the refresh
      if (hasUser && !nearExpiry) return

      recheckInFlightRef.current = true
      // Only hold the UI when a signed-in session is being refreshed.
      // For logged-out visitors the landing page stays put and the session
      // check runs silently — if one is found (signed in elsewhere), setUser
      // flips them into the app anyway.
      if (hasUser) setRechecking(true)
      
      try {
        // Seed from local session quickly (do NOT force user to null here)
        const { data: { session } } = await supabase.auth.getSession()
        sessionExpRef.current = session?.expires_at ?? sessionExpRef.current
        const localUser = session?.user
        if (localUser) {
          setUser(prev => prev || localUser) // don't overwrite a non-null user
          userRef.current = userRef.current || localUser  // Keep ref in sync (same rule)
          const uid = localUser.id
          if (uid && uid !== lastUserIdRef.current) {
            lastUserIdRef.current = uid
            await loadProfileLatest(uid)
          }
        }
      } catch (e) {
        console.warn('refocus getSession error:', e)
      } finally {
        // Fail-safe: if no auth event arrives quickly, end the hold
        recheckTimeoutRef.current = setTimeout(() => {
          recheckInFlightRef.current = false
          setRechecking(false)
          recheckTimeoutRef.current = null
        }, 800)
      }
    }

    // Simplified event handlers (removed focus listener)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') kickRefocusRecheck()
    }
    
    const onPageShow = (e) => {
      // Only trigger on bfcache restore or if no user (read latest via ref)
      if ((e && e.persisted) || !userRef.current) kickRefocusRecheck()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    // NOTE: No focus listener - it fires too often

    // Proper cleanup (no Promise returns)
    return () => {
      mountedRef.current = false
      subscription?.unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
      if (recheckTimeoutRef.current) {
        clearTimeout(recheckTimeoutRef.current)
        recheckTimeoutRef.current = null
      }
    }
  }, [])

  // Error reports (Sentry, when configured) carry only the user's id — never
  // their email or name. Cleared again on sign-out.
  useEffect(() => {
    setMonitoringUser(user?.id ?? null)
  }, [user?.id])

  // Google Ads / Analytics sign-up: counted when a brand-new account signs in.
  // Keyed off the account's creation time, not off this browser making the
  // profiles row, because the live database can make that row itself.
  useEffect(() => {
    if (user) trackSignUpIfNew(user)
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // The sign-up funnel's email_confirmed for the link in the "Confirm
  // signup" email (utils/signupFunnel.js): a new email account (the same
  // one-day test as the Sign-up conversion above) signs in with its address
  // confirmed. Once per account per browser; never for Google accounts, and
  // not for the sign-in the check-your-email panel's code causes (the panel
  // counts that one itself, as 'code'). Observe only: the Sign-up
  // conversion above is untouched.
  useEffect(() => {
    if (user) trackEmailConfirmedIfNew(user)
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // The sign-up form's newsletter box is saved with the account; once the
  // user is signed in with a profile, record it as their newsletter choice
  // (database/social_growth.sql). Once per user per page load, best effort.
  const newsletterClaimedRef = useRef(null)
  useEffect(() => {
    if (!user?.id || !profile?.id || newsletterClaimedRef.current === user.id) return
    newsletterClaimedRef.current = user.id
    growthService.claimSignupNewsletter().catch(() => {})
  }, [user?.id, profile?.id])

  // How a new golfer found Dogleg (utils/firstVisit.js): stored once by the
  // database (database/growth_tracking.sql) once they have a profile. Only
  // accounts from the last 14 days; until that SQL exists it waits quietly.
  // Once stored, the copy an email sign-up put in the sign-up details is
  // removed. Once per user per page load, best effort.
  const attributionSentRef = useRef(null)
  useEffect(() => {
    if (!user?.id || !profile?.id || attributionSentRef.current === user.id) return
    attributionSentRef.current = user.id
    sendSignupAttribution(user, (record) => growthService.recordSignupAttribution(record), Date.now(), {
      forgetSignupCopy: () => growthService.forgetSignupFirstVisit(),
    }).catch(() => {})
  }, [user?.id, profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Rounds from the handicap calculator in the sign-up details
  // (utils/handicapRounds.js) are only read while the account is under 30
  // days old. After that, if they were never saved or cleared, remove them,
  // so they don't stay in the account's details for good. Once per user per
  // page load, best effort.
  const staleCarryCheckedRef = useRef(null)
  useEffect(() => {
    if (!user?.id || staleCarryCheckedRef.current === user.id) return
    staleCarryCheckedRef.current = user.id
    if (!staleCarryMetadata(user)) return
    try {
      Promise.resolve(supabase.auth.updateUser({ data: { [CARRY_METADATA_KEY]: null } })).catch(() => {})
    } catch {
      // never stops anything
    }
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Profile helpers (latest-only) ----
  const loadProfileLatest = async (userId) => {
    const seq = ++profileSeqRef.current
    setProfileLoading(true)
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()

      if (!mountedRef.current || profileSeqRef.current !== seq) return

      if (error?.code === 'PGRST116') {
        const created = await createProfile(userId)
        if (!mountedRef.current || profileSeqRef.current !== seq) return
        setProfile(created)
      } else if (data) {
        setProfile(data)
      } else {
        setProfile(null)
      }
    } catch (e) {
      if (!mountedRef.current || profileSeqRef.current !== seq) return
      console.error('loadProfile error:', e)
      setProfile(null)
    } finally {
      // Only the newest request may end the loading state
      if (mountedRef.current && profileSeqRef.current === seq) {
        setProfileLoading(false)
      }
    }
  }

  const createProfile = async (userId) => {
    try {
      const { data: u } = await supabase.auth.getUser()
      const metadata = u?.user?.user_metadata || {}

      const newProfile = {
        id: userId,
        username: metadata.username || null,
        full_name: metadata.full_name || null,
        avatar_url: metadata.avatar_url || null,
        // No phone number here: other users can read profile rows, and the
        // sign-in record (auth.users) already keeps it for the owner.
        // The newsletter box: the database moves it into the private
        // email_preferences table (database/social_growth.sql).
        wants_newsletter: metadata.wants_newsletter === true,
        created_at: new Date().toISOString()
      }

      const { data, error } = await supabase
        .from('profiles')
        .insert([newProfile])
        .select()
        .single()

      if (error) {
        console.error('Error creating profile:', error)
        return null
      }
      return data
    } catch (err) {
      console.error('createProfile error:', err)
      return null
    }
  }

  // Exposed manual refresh (also latest-only guarded)
  const loadProfile = async (userId) => loadProfileLatest(userId)

  const updateProfile = async (updates) => {
    try {
      if (!user?.id) throw new Error('Not signed in')
      const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', user.id)
        .select()
        .single()
      if (error) throw error
      setProfile(data)
      return { data, error: null }
    } catch (error) {
      return { data: null, error }
    }
  }

  // ---- Auth actions ----
  // redirectPath: the page to open when the user clicks the confirmation
  // link (e.g. the shared round they came from). Supabase only honours it if
  // the URL is allowed under Auth -> URL Configuration -> Redirect URLs;
  // otherwise it falls back to the Site URL (the home page).
  //
  // The sign-up details also carry the invite this browser saved and how
  // the visitor found Dogleg (signupTrackingMetadata: invited_by,
  // invite_channel, first_visit), and a round being claimed from a friend's
  // claim link or a tap on a shared round (pending_claim, pending_action),
  // because the confirmation link may be opened in another browser that
  // never saw them. The same goes for
  // rounds typed into the handicap calculator before "Save these"
  // (handicap_rounds, utils/handicapRounds.js): "Add your recent rounds"
  // fills them in after sign-in, for the golfer to save. The form's own
  // fields (username, full name, newsletter box) always win.
  const signUp = async (email, password, metadata = {}, redirectPath = '/') => {
    const safePath = getSafeRedirectPath(redirectPath)
    const emailRedirectTo = safePath === '/'
      ? window.location.origin // unchanged for the home page
      : `${window.location.origin}${safePath}`
    try {
      let tracking = {}
      try {
        tracking = signupTrackingMetadata()
      } catch {
        // never stops a sign-up
      }
      try {
        tracking = { ...tracking, ...carryOverSignupData() }
      } catch {
        // never stops a sign-up
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { ...tracking, ...metadata }, emailRedirectTo }
      })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const signIn = async (email, password) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const signInWithPhone = async (phone) => {
    try {
      const { data, error } = await supabase.auth.signInWithOtp({ phone })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const verifyPhoneOTP = async (phone, token) => {
    try {
      const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: 'sms' })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  // The code in the "Confirm signup" email ({{ .Token }}), typed in the same
  // tab: confirms the account and signs in, so whatever this browser was
  // holding (a claim, a tapped reaction, an invite) is applied here. The
  // link in the email keeps working; this is a second way in. Only the
  // digits are sent (a pasted "123 456" works). Never throws.
  const verifySignupCode = async (email, code) => {
    try {
      const token = String(code ?? '').replace(/\D/g, '')
      const { data, error } = await supabase.auth.verifyOtp({ email: String(email ?? '').trim(), token, type: 'signup' })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  // "Didn't get it? Send it again" on the sign-in screen's check-your-email
  // panel: asks Supabase for a new "Confirm signup" email to that address.
  // redirectPath is used as in signUp: the new email's link opens that
  // page. Supabase answers the same whether or not it sent an email, which
  // is why the screen words its answer the way it does (AuthScreen.js).
  // Nothing else is sent, stored or counted. Never throws.
  const resendSignupEmail = async (email, redirectPath = '/') => {
    const safePath = getSafeRedirectPath(redirectPath)
    const emailRedirectTo = safePath === '/'
      ? window.location.origin
      : `${window.location.origin}${safePath}`
    try {
      const { data, error } = await supabase.auth.resend({
        type: 'signup',
        email: String(email ?? '').trim(),
        options: { emailRedirectTo }
      })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const signInWithGoogle = async () => {
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } }
      })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (!error) {
        lastUserIdRef.current = null
        setUser(null)
        userRef.current = null  // Keep ref in sync
        setProfile(null)
        setProfileLoading(false)
        // Don't let a page saved for an earlier sign-in hijack the next one
        clearRedirectAfterLogin()
        // ...nor a tap saved on a shared round before it (still waiting to
        // be answered): it isn't for whoever signs in on this browser next
        clearPendingAction()
        disarmPendingAction()
        // ...nor rounds typed into the handicap calculator
        clearCarryOver()
        // ...nor a round saved from a friend's claim link
        clearPendingClaim()
        disarmPendingClaim()
      }
      return { error }
    } catch (error) {
      return { error }
    }
  }

  const resetPassword = async (email) => {
    try {
      const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`
      })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  const updatePassword = async (newPassword) => {
    try {
      const { data, error } = await supabase.auth.updateUser({ password: newPassword })
      return { data, error }
    } catch (error) {
      return { data: null, error }
    }
  }

  // CRITICAL FIX: Include rechecking in dependencies!
  const value = useMemo(() => ({
    user,
    profile,
    profileLoading,
    loading,
    rechecking,
    signUp,
    signIn,
    signInWithPhone,
    verifyPhoneOTP,
    verifySignupCode,
    resendSignupEmail,
    signInWithGoogle,
    signOut,
    resetPassword,
    updatePassword,
    updateProfile,
    loadProfile,
  }), [user, profile, profileLoading, loading, rechecking])  // ← FIX: Added rechecking

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}