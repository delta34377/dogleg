import {
  publicPageKey,
  signupFromKey,
  trackEmailConfirmed,
  trackEmailConfirmedIfNew,
  trackUsernameSet,
  startSignupCodeCheck,
  endSignupCodeCheck,
  resetSignupFunnelForTests,
} from './signupFunnel'
import { trackEvent } from './track'

// The sign-up funnel's helpers (signupFunnel.js): the short words the events
// carry, and the two steps that are sent once per account in this browser
// (email_confirmed and username_set). Never a name, email, username or id.

jest.mock('./track', () => ({ trackEvent: jest.fn() }))

const NOW = Date.parse('2026-12-11T12:00:00Z')
const HOUR = 60 * 60 * 1000
// A new email account, its address just confirmed by the link in the email
const emailUser = (overrides = {}) => ({
  id: 'user-1',
  created_at: new Date(NOW - 2 * HOUR).toISOString(),
  email_confirmed_at: new Date(NOW - 60 * 1000).toISOString(),
  app_metadata: { provider: 'email', providers: ['email'] },
  ...overrides,
})
const googleUser = (overrides = {}) => ({
  id: 'user-2',
  created_at: new Date(NOW - 60 * 1000).toISOString(),
  email_confirmed_at: new Date(NOW - 60 * 1000).toISOString(),
  app_metadata: { provider: 'google', providers: ['google'] },
  ...overrides,
})
const sentNames = () => trackEvent.mock.calls.map(([name]) => name)

beforeEach(() => {
  localStorage.clear()
  resetSignupFunnelForTests()
})

afterEach(() => jest.restoreAllMocks())

describe('publicPageKey: which kind of public page a button was on', () => {
  test('one short word per page, never the address', () => {
    expect(publicPageKey('/')).toBe('home')
    expect(publicPageKey('/handicap')).toBe('handicap')
    expect(publicPageKey('/rounds/AB12CD')).toBe('round')
    expect(publicPageKey('/c/k7fx9mqa2bcd')).toBe('claim')
    expect(publicPageKey('/join/alex_fairway')).toBe('invite')
    expect(publicPageKey('/j/alex_fairway/c')).toBe('invite')
    expect(publicPageKey('/somewhere/else')).toBe('other')
    expect(publicPageKey(undefined)).toBe('other')
  })

  test("the year film's landing is 'recap'", () => {
    expect(publicPageKey('/j/alex_fairway/r', true)).toBe('recap')
    expect(publicPageKey('/j/alex_fairway/r', false)).toBe('invite')
  })
})

describe('signupFromKey: where a visitor on the sign-in screen came from', () => {
  test('each place on its own', () => {
    expect(signupFromKey({ claim: true })).toBe('claim')
    expect(signupFromKey({ film: true })).toBe('recap')
    expect(signupFromKey({ round: true })).toBe('round')
    expect(signupFromKey({ invite: true })).toBe('invite')
    expect(signupFromKey({ handicap: true })).toBe('handicap')
    expect(signupFromKey({ rememberedInvite: true })).toBe('invite')
    expect(signupFromKey({})).toBe('direct')
    expect(signupFromKey()).toBe('direct')
  })

  test('the page they were heading for wins over an invite remembered from before', () => {
    expect(signupFromKey({ claim: true, rememberedInvite: true })).toBe('claim')
    expect(signupFromKey({ film: true, rememberedInvite: true })).toBe('recap')
    expect(signupFromKey({ round: true, rememberedInvite: true })).toBe('round')
    expect(signupFromKey({ handicap: true, rememberedInvite: true })).toBe('handicap')
  })
})

describe('email_confirmed', () => {
  test('the code on the panel: sent once per account in this browser', () => {
    expect(trackEmailConfirmed('user-1', 'code')).toBe(true)
    expect(trackEvent).toHaveBeenCalledWith('email_confirmed', { method: 'code' })
    expect(trackEmailConfirmed('user-1', 'code')).toBe(false)
    expect(trackEvent).toHaveBeenCalledTimes(1)
    // the id stays in this browser: only the key, never in the event
    expect(localStorage.getItem('dogleg_email_confirmed_sent:user-1')).toBe('1')
    expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('user-1')
  })

  test('the link: a new email account signing in with its address confirmed', () => {
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(true)
    expect(trackEvent.mock.calls).toEqual([['email_confirmed', { method: 'link' }]])
    // again on this browser (another tab, a reload): not sent again
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(false)
    expect(trackEvent).toHaveBeenCalledTimes(1)
  })

  test('an email confirmed hours later still counts, within a day of the sign-up (as the Sign-up conversion)', () => {
    const user = emailUser({ created_at: new Date(NOW - 23 * HOUR).toISOString() })
    expect(trackEmailConfirmedIfNew(user, NOW)).toBe(true)
  })

  test('not for an account more than a day old, a Google or phone account, or an unconfirmed address', () => {
    expect(trackEmailConfirmedIfNew(emailUser({ created_at: new Date(NOW - 25 * HOUR).toISOString() }), NOW)).toBe(false)
    expect(trackEmailConfirmedIfNew(googleUser(), NOW)).toBe(false)
    expect(trackEmailConfirmedIfNew(emailUser({ app_metadata: { provider: 'phone' } }), NOW)).toBe(false)
    expect(trackEmailConfirmedIfNew(emailUser({ email_confirmed_at: null }), NOW)).toBe(false)
    expect(trackEmailConfirmedIfNew(emailUser({ created_at: 'not a date' }), NOW)).toBe(false)
    expect(trackEmailConfirmedIfNew(null, NOW)).toBe(false)
    expect(trackEvent).not.toHaveBeenCalled()
  })

  test("Supabase's older confirmed_at is read too", () => {
    expect(trackEmailConfirmedIfNew(emailUser({ email_confirmed_at: undefined, confirmed_at: new Date(NOW).toISOString() }), NOW)).toBe(true)
  })

  test("the sign-in a panel code causes is the code's: no 'link' while the code is being checked, and the code's one after", () => {
    startSignupCodeCheck()
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(false)
    expect(trackEmailConfirmed('user-1', 'code')).toBe(true)
    endSignupCodeCheck()
    // the app hears of the sign-in later: already counted
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(false)
    expect(trackEvent.mock.calls).toEqual([['email_confirmed', { method: 'code' }]])
  })

  test('a code that failed leaves the link to count it later', () => {
    startSignupCodeCheck()
    endSignupCodeCheck()
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(true)
    expect(trackEvent.mock.calls).toEqual([['email_confirmed', { method: 'link' }]])
  })

  test('storage blocked: once per page load, and nothing breaks', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(trackEmailConfirmed('user-1', 'code')).toBe(true)
    expect(trackEmailConfirmedIfNew(emailUser(), NOW)).toBe(false)
    expect(trackEvent).toHaveBeenCalledTimes(1)
  })

  test('never throws when sending fails', () => {
    trackEvent.mockImplementation(() => { throw new Error('boom') })
    expect(() => trackEmailConfirmedIfNew(emailUser(), NOW)).not.toThrow()
  })
})

describe('username_set', () => {
  test('a Google account: once, with the method only', () => {
    expect(trackUsernameSet(googleUser())).toBe(true)
    expect(trackEvent.mock.calls).toEqual([['username_set', { method: 'google' }]])
    expect(trackUsernameSet(googleUser())).toBe(false)
    expect(trackEvent).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('dogleg_username_set_sent:user-2')).toBe('1')
  })

  test('never for an email account (its username is typed in the sign-up form)', () => {
    expect(trackUsernameSet(emailUser())).toBe(false)
    expect(trackUsernameSet({ id: 'user-3' })).toBe(false)
    expect(trackUsernameSet(null)).toBe(false)
    expect(sentNames()).toEqual([])
  })
})
