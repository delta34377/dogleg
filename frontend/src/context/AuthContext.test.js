import { render, screen, waitFor, act } from '@testing-library/react'
import { AuthProvider, useAuth } from './AuthContext'
import { supabase } from '../services/supabase'
import { storePendingAction, armPendingAction, readPendingAction, takePendingActionArmed } from '../utils/pendingAction'
import { storePendingInvite } from '../utils/invite'
import { FIRST_VISIT_KEY, resetFirstVisitForTests } from '../utils/firstVisit'
import { CARRY_KEY } from '../utils/handicapRounds'
import { storePendingClaim, readPendingClaim, armPendingClaim, peekPendingClaimArmed } from '../utils/pendingClaim'
import { setClaimsInstalled } from '../utils/claimsInstalled'
import {
  resetSignupFunnelForTests,
  startSignupCodeCheck,
  endSignupCodeCheck,
  trackEmailConfirmed,
} from '../utils/signupFunnel'

// The real Supabase client needs environment settings. This stand-in covers
// what AuthProvider calls when a new user signs in for the first time: the
// session, the profile lookup (no row yet), and creating the profile row.
jest.mock('../services/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: jest.fn(),
      getSession: jest.fn(),
      getUser: jest.fn(),
      signOut: jest.fn(),
      signUp: jest.fn(),
      updateUser: jest.fn(),
      verifyOtp: jest.fn(),
      resend: jest.fn(),
    },
    from: jest.fn(),
    rpc: jest.fn(),
  },
}))

const authUser = {
  id: 'user-1',
  email: null,
  phone: '+15551234567',
  user_metadata: { username: 'alex_fairway', full_name: 'Alex', wants_newsletter: true },
}

let inserted

function mockProfilesTable() {
  inserted = []
  supabase.from.mockImplementation(() => ({
    // loadProfile: select('*').eq('id', ...).single() finds no row yet
    select: () => ({
      eq: () => ({
        single: async () => ({ data: null, error: { code: 'PGRST116' } }),
      }),
    }),
    // createProfile: insert([row]).select().single()
    insert: (rows) => {
      inserted.push(...rows)
      return { select: () => ({ single: async () => ({ data: { ...rows[0] }, error: null }) }) }
    },
  }))
}

function ShowProfile() {
  const { profile } = useAuth()
  return <p>{profile ? `profile for ${profile.username}` : 'no profile'}</p>
}

beforeEach(() => {
  localStorage.clear()
  resetFirstVisitForTests()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockProfilesTable()
  supabase.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: jest.fn() } } })
  supabase.auth.getSession.mockResolvedValue({ data: { session: { user: authUser, expires_at: null } } })
  supabase.auth.getUser.mockResolvedValue({ data: { user: authUser } })
  supabase.auth.updateUser.mockReset()
  supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null })
})

it('creates the profile without copying the phone number into it (DEPLOY-1)', async () => {
  render(<AuthProvider><ShowProfile /></AuthProvider>)

  expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()
  await waitFor(() => expect(inserted).toHaveLength(1))

  const row = inserted[0]
  // Other signed-in users can read profile rows; the number stays in the
  // sign-in record (auth.users), where Profile.js reads it for the owner
  expect(row).not.toHaveProperty('phone')
  expect(JSON.stringify(row)).not.toContain('5551234567')
  expect(row).toMatchObject({
    id: 'user-1',
    username: 'alex_fairway',
    full_name: 'Alex',
    wants_newsletter: true,
  })
})

it('signing out forgets a tap saved on a shared round, so it never goes out from the next sign-in', async () => {
  supabase.auth.signOut.mockResolvedValue({ error: null })
  let auth
  function Grab() {
    auth = useAuth()
    return null
  }
  render(<AuthProvider><Grab /><ShowProfile /></AuthProvider>)
  expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()

  storePendingAction({ kind: 'comment', roundId: '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11', text: 'lol', author: 'mike' })
  armPendingAction(readPendingAction())
  await act(() => auth.signOut())

  expect(readPendingAction()).toBeNull()
  expect(takePendingActionArmed()).toBeNull()
})

it('signing out forgets a round being claimed from a claim link (not for whoever signs in next)', async () => {
  supabase.auth.signOut.mockResolvedValue({ error: null })
  let auth
  function Grab() {
    auth = useAuth()
    return null
  }
  render(<AuthProvider><Grab /></AuthProvider>)
  await waitFor(() => expect(auth).toBeTruthy())
  storePendingClaim({ token: 'k7fx9mqa2bcd', rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
  armPendingClaim(readPendingClaim())
  await act(() => auth.signOut())
  expect(readPendingClaim()).toBeNull()
  expect(peekPendingClaimArmed()).toBeNull()
})

it('signing out forgets rounds waiting from the handicap calculator', async () => {
  supabase.auth.signOut.mockResolvedValue({ error: null })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }] }))
  let auth
  function Grab() {
    auth = useAuth()
    return null
  }
  render(<AuthProvider><Grab /></AuthProvider>)
  await waitFor(() => expect(auth).toBeTruthy())
  await act(() => auth.signOut())
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
})

describe('calculator rounds left in the sign-up details', () => {
  const carried = [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }]

  it('are removed once the account is over 30 days old (nothing reads them after that)', async () => {
    const old = { ...authUser, created_at: new Date(Date.now() - 31 * 86400000).toISOString(),
                  user_metadata: { ...authUser.user_metadata, handicap_rounds: carried } }
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: old, expires_at: null } } })
    render(<AuthProvider><ShowProfile /></AuthProvider>)
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } }))
  })

  it('are kept while the account is newer (the golfer can still save them)', async () => {
    const fresh = { ...authUser, created_at: new Date(Date.now() - 5 * 86400000).toISOString(),
                    user_metadata: { ...authUser.user_metadata, handicap_rounds: carried } }
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: fresh, expires_at: null } } })
    render(<AuthProvider><ShowProfile /></AuthProvider>)
    expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()
    expect(supabase.auth.updateUser).not.toHaveBeenCalledWith({ data: { handicap_rounds: null } })
  })
})

// ---- Growth tracking (utils/firstVisit.js, database/growth_tracking.sql) ----

// A first-visit record as captureFirstVisit saves it
const saveFirstVisit = (record) => localStorage.setItem(FIRST_VISIT_KEY, JSON.stringify({ savedAt: Date.now(), record }))

describe('email sign-up carries the invite and how they found Dogleg', () => {
  function grabAuth() {
    let auth
    function Grab() {
      auth = useAuth()
      return null
    }
    render(<AuthProvider><Grab /></AuthProvider>)
    return () => auth
  }

  it('puts the saved invite, its channel and the first-visit record in the sign-up details', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    storePendingInvite('mike', { channel: 'recap' })
    saveFirstVisit({ utm_source: 'newsletter', ad_click: false, landing_path: '/j/mike/r', inviter: 'mike', channel: 'recap', eu_limited: false })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())

    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'newbie', full_name: 'New Bie', wants_newsletter: false }))

    const { options } = supabase.auth.signUp.mock.calls[0][0]
    expect(options.data).toEqual({
      username: 'newbie',
      full_name: 'New Bie',
      wants_newsletter: false,
      invited_by: 'mike',
      invite_channel: 'recap',
      first_visit: expect.objectContaining({ utm_source: 'newsletter', inviter: 'mike', channel: 'recap', landing_path: '/j/mike/r', source: 'invite' }),
    })
  })

  it('the form\'s own fields always win', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'newbie', invited_by: 'from_the_form' }))
    expect(supabase.auth.signUp.mock.calls[0][0].options.data).toEqual({ username: 'newbie', invited_by: 'from_the_form' })
  })

  it('rounds saved from the handicap calculator go in the sign-up details too (handicap_rounds)', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    localStorage.setItem(CARRY_KEY, JSON.stringify({
      savedAt: Date.now(),
      rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }, { c: 'c1', t: 't1', d: 'bad', s: 90, h: 18 }],
    }))
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'newbie' }))
    expect(supabase.auth.signUp.mock.calls[0][0].options.data).toEqual({
      username: 'newbie',
      handicap_rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }],
    })
  })

  it('a round being claimed and a saved tap go in the sign-up details, and the confirm link opens the claim page', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    // (the saved tap rides along only once the database has claim links)
    setClaimsInstalled(true)
    storePendingClaim({ token: 'k7fx9mqa2bcd', rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    // An invite from the claim's own poster is left out (credited once, by the claim)
    storePendingInvite('mike', { channel: 'partner', fromRound: true })
    storePendingAction({ kind: 'reaction', roundId: '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11', reaction: 'fire', author: 'mike' })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'jake_g' }, '/c/k7fx9mqa2bcd'))
    const { options } = supabase.auth.signUp.mock.calls[0][0]
    expect(options.data).toEqual({
      username: 'jake_g',
      pending_claim: { token: 'k7fx9mqa2bcd', row_id: '11111111-1111-4111-8111-111111111111', score: 91 },
      pending_action: expect.objectContaining({ kind: 'reaction', reaction: 'fire', author: 'mike' }),
    })
    expect(options.emailRedirectTo).toBe(`${window.location.origin}/c/k7fx9mqa2bcd`)
    setClaimsInstalled(null)
  })

  it('before claim_links.sql is in, a saved tap is not added to the sign-up details (exactly as before)', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    storePendingAction({ kind: 'reaction', roundId: '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11', reaction: 'fire', author: 'mike' })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'jen' }, '/rounds/ABC123'))
    expect(supabase.auth.signUp.mock.calls[0][0].options.data).toEqual({ username: 'jen' })
  })

  it('nothing saved: just the form\'s fields, as before', async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: null })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(() => auth().signUp('new@example.com', 'secret1', { username: 'newbie' }))
    expect(supabase.auth.signUp.mock.calls[0][0].options.data).toEqual({ username: 'newbie' })
  })
})

describe('after sign-in, how a new golfer found Dogleg is stored once', () => {
  const newUser = { ...authUser, created_at: new Date().toISOString() }

  it('sends the record with record_signup_attribution and then forgets it', async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: newUser, expires_at: null } } })
    supabase.rpc.mockImplementation((name) => Promise.resolve(name === 'record_signup_attribution'
      ? { data: { status: 'recorded', source: 'campaign' }, error: null }
      : { data: null, error: null }))
    saveFirstVisit({ utm_source: 'reddit', ad_click: false, landing_path: '/', eu_limited: false })

    render(<AuthProvider><ShowProfile /></AuthProvider>)
    expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()

    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('record_signup_attribution', {
      p_record: expect.objectContaining({ utm_source: 'reddit', source: 'campaign' }),
    }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(FIRST_VISIT_KEY))).toEqual({ savedAt: expect.any(Number), sent: true }))
    expect(supabase.rpc.mock.calls.filter(([name]) => name === 'record_signup_attribution')).toHaveLength(1)
  })

  it('an email sign-up\'s copy in the sign-up details is sent, then removed from there', async () => {
    const emailUser = { ...newUser, user_metadata: { ...newUser.user_metadata, first_visit: { utm_source: 'newsletter', eu_limited: false } } }
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: emailUser, expires_at: null } } })
    supabase.rpc.mockImplementation((name) => Promise.resolve(name === 'record_signup_attribution'
      ? { data: { status: 'recorded', source: 'campaign' }, error: null }
      : { data: null, error: null }))

    render(<AuthProvider><ShowProfile /></AuthProvider>)
    expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { first_visit: null } }))
    expect(supabase.rpc).toHaveBeenCalledWith('record_signup_attribution', {
      p_record: expect.objectContaining({ utm_source: 'newsletter' }),
    })
    // only that key: the invite and the form's fields stay as they are
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1)
  })

  it('until the SQL is in: the call fails quietly and the record waits', async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: newUser, expires_at: null } } })
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    saveFirstVisit({ utm_source: 'reddit', ad_click: false, landing_path: '/', eu_limited: false })

    render(<AuthProvider><ShowProfile /></AuthProvider>)
    expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('record_signup_attribution', expect.anything()))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(JSON.parse(localStorage.getItem(FIRST_VISIT_KEY)).record.utm_source).toBe('reddit')
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('record_signup_attribution'), expect.anything())
    expect(supabase.auth.updateUser).not.toHaveBeenCalled()
  })

  it('an account from before (over 14 days old) sends nothing', async () => {
    const oldUser = { ...authUser, created_at: '2026-01-01T00:00:00Z' }
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user: oldUser, expires_at: null } } })
    supabase.rpc.mockResolvedValue({ data: null, error: null })
    saveFirstVisit({ utm_source: 'reddit', ad_click: false, landing_path: '/', eu_limited: false })

    render(<AuthProvider><ShowProfile /></AuthProvider>)
    expect(await screen.findByText('profile for alex_fairway')).toBeInTheDocument()
    await waitFor(() => expect(JSON.parse(localStorage.getItem(FIRST_VISIT_KEY)).sent).toBe(true))
    expect(supabase.rpc).not.toHaveBeenCalledWith('record_signup_attribution', expect.anything())
  })
})

// ---- The 6-digit code from the "Confirm signup" email (AuthScreen's panel) ----
describe('verifySignupCode', () => {
  function grabAuth() {
    let auth
    function Grab() {
      auth = useAuth()
      return null
    }
    render(<AuthProvider><Grab /></AuthProvider>)
    return () => auth
  }

  beforeEach(() => {
    supabase.auth.verifyOtp.mockReset()
    // Signed out until the code works
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } })
  })

  it('asks Supabase to confirm the sign-up with the email and the digits only', async () => {
    const session = { user: authUser, access_token: 't' }
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user: authUser, session }, error: null })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())

    let reply
    await act(async () => { reply = await auth().verifySignupCode('  jake@example.com ', '123 456') })

    expect(supabase.auth.verifyOtp).toHaveBeenCalledTimes(1)
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: 'jake@example.com', token: '123456', type: 'signup' })
    expect(reply).toEqual({ data: { user: authUser, session }, error: null })
  })

  it("passes Supabase's error back as it is", async () => {
    const error = { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' }
    supabase.auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    let reply
    await act(async () => { reply = await auth().verifySignupCode('jake@example.com', '000000') })
    expect(reply.error).toBe(error)
  })

  it('never throws (offline, or nothing typed)', async () => {
    const offline = new TypeError('Failed to fetch')
    supabase.auth.verifyOtp.mockRejectedValue(offline)
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    let reply
    await act(async () => { reply = await auth().verifySignupCode(undefined, null) })
    expect(reply).toEqual({ data: null, error: offline })
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: '', token: '', type: 'signup' })
  })

  it('the sign-in it causes is an ordinary one: the new account is counted once and a claim armed in this tab stays armed', async () => {
    const newUser = { ...authUser, created_at: new Date().toISOString() }
    let listener
    supabase.auth.onAuthStateChange.mockImplementation((callback) => {
      listener = callback
      return { data: { subscription: { unsubscribe: jest.fn() } } }
    })
    // What Supabase does: the SIGNED_IN event is sent before verifyOtp answers
    supabase.auth.verifyOtp.mockImplementation(async () => {
      const session = { user: newUser, access_token: 't', expires_at: null }
      await listener('SIGNED_IN', session)
      return { data: { user: newUser, session }, error: null }
    })
    window.gtag = jest.fn()
    storePendingClaim({ token: 'k7fx9mqa2bcd', rowId: '11111111-1111-4111-8111-111111111111', score: 91, poster: 'mike' })
    armPendingClaim(readPendingClaim())
    try {
      const auth = grabAuth()
      await waitFor(() => expect(auth()).toBeTruthy())
      expect(auth().user).toBeNull()

      await act(async () => { await auth().verifySignupCode('jake@example.com', '123456') })

      await waitFor(() => expect(auth().user).toEqual(newUser))
      expect(window.gtag.mock.calls.filter(([, name]) => name === 'sign_up')).toHaveLength(1)
      expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    } finally {
      delete window.gtag
      sessionStorage.clear()
    }
  })
})

// ---- "Didn't get it? Send it again" on the sign-in screen's check-your-email panel ----
describe('resendSignupEmail', () => {
  function grabAuth() {
    let auth
    function Grab() {
      auth = useAuth()
      return null
    }
    render(<AuthProvider><Grab /></AuthProvider>)
    return () => auth
  }

  beforeEach(() => {
    supabase.auth.resend.mockReset()
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } })
  })

  it('asks Supabase for a new "Confirm signup" email whose link opens the page it is given', async () => {
    supabase.auth.resend.mockResolvedValue({ data: { user: null, session: null }, error: null })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())

    let reply
    await act(async () => { reply = await auth().resendSignupEmail('  jake@example.com ', '/recent-rounds') })

    expect(supabase.auth.resend).toHaveBeenCalledTimes(1)
    expect(supabase.auth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'jake@example.com',
      options: { emailRedirectTo: `${window.location.origin}/recent-rounds` },
    })
    expect(reply).toEqual({ data: { user: null, session: null }, error: null })
    // No new sign-up is sent
    expect(supabase.auth.signUp).not.toHaveBeenCalled()
  })

  it('the home page, or an address on another site: the link opens the home page (as signUp does)', async () => {
    supabase.auth.resend.mockResolvedValue({ data: {}, error: null })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    await act(async () => { await auth().resendSignupEmail('jake@example.com') })
    await act(async () => { await auth().resendSignupEmail('jake@example.com', 'https://evil.example/x') })
    expect(supabase.auth.resend.mock.calls.map(([args]) => args.options.emailRedirectTo)).toEqual([window.location.origin, window.location.origin])
  })

  it("passes Supabase's error back as it is, and never throws", async () => {
    const tooSoon = { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 47 seconds.' }
    supabase.auth.resend.mockResolvedValueOnce({ data: { user: null, session: null }, error: tooSoon })
    const offline = new TypeError('Failed to fetch')
    supabase.auth.resend.mockRejectedValueOnce(offline)
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())
    let first
    let second
    await act(async () => { first = await auth().resendSignupEmail('jake@example.com', '/') })
    await act(async () => { second = await auth().resendSignupEmail(undefined) })
    expect(first.error).toBe(tooSoon)
    expect(second).toEqual({ data: null, error: offline })
  })
})

// ---- The sign-up funnel's email_confirmed for the link in the email (utils/signupFunnel.js) ----
// Observe only: the Sign-up conversion (trackSignUpIfNew) is sent exactly as
// before, once per new account.
describe("the sign-up funnel's email_confirmed", () => {
  function grabAuth() {
    let auth
    function Grab() {
      auth = useAuth()
      return null
    }
    render(<AuthProvider><Grab /></AuthProvider>)
    return () => auth
  }
  const confirmedEvents = () => window.gtag.mock.calls
    .filter(([kind, name]) => kind === 'event' && name === 'email_confirmed')
    .map(([, , params]) => params)
  const signUpEvents = () => window.gtag.mock.calls.filter(([, name]) => name === 'sign_up')
  const newAccount = (provider, overrides = {}) => ({
    ...authUser,
    id: `${provider}-user`,
    email: 'jake@example.com',
    created_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider, providers: [provider] },
    ...overrides,
  })
  const signedInAs = (user) => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: { user, expires_at: null } } })
  }

  beforeEach(() => {
    resetSignupFunnelForTests()
    window.gtag = jest.fn()
  })

  afterEach(() => {
    delete window.gtag
  })

  it("a new email account opened by the email's link: sent once, as 'link', with nothing else", async () => {
    signedInAs(newAccount('email'))
    const auth = grabAuth()
    await waitFor(() => expect(confirmedEvents()).toEqual([{ method: 'link' }]))
    expect(auth().user.id).toBe('email-user')
    // the Sign-up conversion as before: once
    expect(signUpEvents()).toHaveLength(1)
    // the id is kept in this browser only, never sent
    expect(localStorage.getItem('dogleg_email_confirmed_sent:email-user')).toBe('1')
    expect(JSON.stringify(confirmedEvents())).not.toMatch(/email-user|jake/)
  })

  it('a reload, or another tab, on this browser: not sent again', async () => {
    signedInAs(newAccount('email'))
    const { unmount } = render(<AuthProvider><ShowProfile /></AuthProvider>)
    await waitFor(() => expect(confirmedEvents()).toHaveLength(1))
    unmount()
    resetSignupFunnelForTests() // a new page load
    render(<AuthProvider><ShowProfile /></AuthProvider>)
    await screen.findByText('profile for alex_fairway')
    expect(confirmedEvents()).toHaveLength(1)
  })

  it('never for a Google account, or an email account more than a day old', async () => {
    signedInAs(newAccount('google'))
    const { unmount } = render(<AuthProvider><ShowProfile /></AuthProvider>)
    await screen.findByText('profile for alex_fairway')
    // (the Google account is a new sign-up: the conversion still goes)
    expect(signUpEvents()).toHaveLength(1)
    unmount()

    signedInAs(newAccount('email', { created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() }))
    render(<AuthProvider><ShowProfile /></AuthProvider>)
    await screen.findByText('profile for alex_fairway')
    expect(confirmedEvents()).toEqual([])
  })

  it("the sign-in a code on the check-your-email panel causes is the code's, not the link's", async () => {
    const user = newAccount('email')
    let listener
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } })
    supabase.auth.onAuthStateChange.mockImplementation((callback) => {
      listener = callback
      return { data: { subscription: { unsubscribe: jest.fn() } } }
    })
    // What Supabase does: the SIGNED_IN event is sent before verifyOtp answers
    supabase.auth.verifyOtp.mockImplementation(async () => {
      const session = { user, access_token: 't', expires_at: null }
      await listener('SIGNED_IN', session)
      return { data: { user, session }, error: null }
    })
    const auth = grabAuth()
    await waitFor(() => expect(auth()).toBeTruthy())

    // What the panel does (AuthScreen.js, handleSignupCode)
    startSignupCodeCheck()
    let reply
    await act(async () => { reply = await auth().verifySignupCode('jake@example.com', '123456') })
    await waitFor(() => expect(auth().user).toEqual(user))
    // the app heard of the sign-in while the panel was still waiting
    expect(confirmedEvents()).toEqual([])
    trackEmailConfirmed(reply.data.user.id, 'code')
    endSignupCodeCheck()

    expect(confirmedEvents()).toEqual([{ method: 'code' }])
    expect(signUpEvents()).toHaveLength(1)
  })
})
