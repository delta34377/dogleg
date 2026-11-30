import {
  trackSignUp,
  trackSignUpIfNew,
  SIGNUP_CONVERSION,
  FIRST_ROUND_CONVERSION,
  isFirstRound,
  trackFirstRoundIfFirst,
} from './adsConversion'

afterEach(() => {
  delete window.gtag
})

it('sends the Analytics sign_up event and the Google Ads conversion', () => {
  window.gtag = jest.fn()
  trackSignUp('google')
  expect(window.gtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'google' })
  expect(window.gtag).toHaveBeenCalledWith('event', 'conversion', {
    send_to: SIGNUP_CONVERSION,
    value: 1.0,
    currency: 'USD',
  })
})

it('defaults the method to email', () => {
  window.gtag = jest.fn()
  trackSignUp()
  expect(window.gtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'email' })
})

it('does nothing when gtag is missing (blocked by an ad blocker)', () => {
  expect(() => trackSignUp('email')).not.toThrow()
})

it('never throws when gtag itself fails', () => {
  window.gtag = jest.fn(() => { throw new Error('boom') })
  expect(() => trackSignUp('email')).not.toThrow()
})

describe('trackSignUpIfNew', () => {
  const NOW = Date.parse('2026-11-24T12:00:00Z')
  const newUser = { id: 'u1', created_at: '2026-11-24T11:50:00Z', app_metadata: { provider: 'google' } }

  beforeEach(() => {
    window.localStorage.clear()
    window.gtag = jest.fn()
  })

  it('counts a sign-in by a brand-new account once', () => {
    expect(trackSignUpIfNew(newUser, NOW)).toBe(true)
    expect(window.gtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'google' })
    expect(window.gtag).toHaveBeenCalledWith('event', 'conversion', expect.objectContaining({ send_to: SIGNUP_CONVERSION }))
    window.gtag.mockClear()
    expect(trackSignUpIfNew(newUser, NOW)).toBe(false)
    expect(window.gtag).not.toHaveBeenCalled()
  })

  it('counts an email sign-up confirmed hours later', () => {
    const user = { id: 'u2', created_at: '2026-11-24T01:00:00Z' }
    expect(trackSignUpIfNew(user, NOW)).toBe(true)
    expect(window.gtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'email' })
  })

  it('ignores accounts older than a day', () => {
    const user = { id: 'u3', created_at: '2026-11-20T12:00:00Z' }
    expect(trackSignUpIfNew(user, NOW)).toBe(false)
    expect(window.gtag).not.toHaveBeenCalled()
  })

  it('ignores a missing user or creation time', () => {
    expect(trackSignUpIfNew(null, NOW)).toBe(false)
    expect(trackSignUpIfNew({ id: 'u4' }, NOW)).toBe(false)
    expect(window.gtag).not.toHaveBeenCalled()
  })
})

describe('the first-round conversion', () => {
  const firstRound = { id: 'r1', achievements: [{ type: 'first_round', label: '🎉 First round on Dogleg' }] }
  const laterRound = { id: 'r2', achievements: [{ type: 'broke_90', label: '💯 First time breaking 90' }] }
  const LABEL = 'AW-17893516910/test-first-round'

  beforeEach(() => {
    localStorage.clear()
    window.gtag = jest.fn()
  })

  it('uses the live "First round" conversion action by default', () => {
    expect(FIRST_ROUND_CONVERSION).toBe('AW-17893516910/dRU9CIrOhcIdEO7MpdRC')
    expect(trackFirstRoundIfFirst(firstRound, 'u1')).toBe(true)
    expect(window.gtag).toHaveBeenCalledWith('event', 'conversion', {
      send_to: 'AW-17893516910/dRU9CIrOhcIdEO7MpdRC', value: 1.0, currency: 'USD',
    })
  })

  it('switched off (an empty label): does nothing at all', () => {
    expect(trackFirstRoundIfFirst(firstRound, 'u1', '')).toBe(false)
    expect(window.gtag).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
  })

  it('a first round is the one with the first_round badge', () => {
    expect(isFirstRound(firstRound)).toBe(true)
    expect(isFirstRound(laterRound)).toBe(false)
    expect(isFirstRound({ achievements: null })).toBe(false)
    expect(isFirstRound(null)).toBe(false)
  })

  it('with a label: sent once per golfer for their first round, never for later ones', () => {
    expect(trackFirstRoundIfFirst(laterRound, 'u1', LABEL)).toBe(false)
    expect(trackFirstRoundIfFirst(firstRound, 'u1', LABEL)).toBe(true)
    expect(window.gtag).toHaveBeenCalledTimes(1)
    expect(window.gtag).toHaveBeenCalledWith('event', 'conversion', { send_to: LABEL, value: 1.0, currency: 'USD' })
    // posted again (deleted and re-posted): not counted twice in this browser
    expect(trackFirstRoundIfFirst(firstRound, 'u1', LABEL)).toBe(false)
    expect(window.gtag).toHaveBeenCalledTimes(1)
  })

  it('never throws (no gtag, gtag failing, no user)', () => {
    delete window.gtag
    expect(() => trackFirstRoundIfFirst(firstRound, 'u2', LABEL)).not.toThrow()
    window.gtag = jest.fn(() => { throw new Error('boom') })
    expect(trackFirstRoundIfFirst(firstRound, 'u3', LABEL)).toBe(false)
    expect(trackFirstRoundIfFirst(firstRound, null, LABEL)).toBe(false)
  })
})
