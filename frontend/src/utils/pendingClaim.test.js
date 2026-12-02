import {
  PENDING_CLAIM_KEY, PENDING_CLAIM_ARMED_KEY, PENDING_CLAIM_MAX_AGE_MS,
  storePendingClaim, readPendingClaim, clearPendingClaim,
  armPendingClaim, disarmPendingClaim, peekPendingClaimArmed, takePendingClaimArmed,
  accountMadeAfter, pendingClaimForSignup, readSignupClaim,
  signupClaimDoneKey, isSignupClaimDone, markSignupClaimDone,
  pendingClaimWaiting, markPendingClaimSettled, resetPendingClaimSettled,
} from './pendingClaim'

// A claim saved before signing in (utils/pendingClaim.js): one at a time,
// 30 days, checked on the way in and out, and every storage access survives
// a browser that blocks storage.

const TOKEN = 'k7fx9mqa2bcd'
const ROW = '11111111-1111-4111-8111-111111111111'
const NOW = Date.parse('2026-12-06T18:00:00Z')
const DAY = 24 * 60 * 60 * 1000

const claim = (extra = {}) => ({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike', ...extra })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  resetPendingClaimSettled()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('storing and reading', () => {
  test('stores one claim and reads it back', () => {
    expect(storePendingClaim(claim(), NOW)).toBe(true)
    expect(JSON.parse(localStorage.getItem(PENDING_CLAIM_KEY))).toEqual({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike', savedAt: NOW })
    expect(readPendingClaim(NOW + DAY)).toEqual({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike', savedAt: NOW })
  })

  test('a newer claim replaces the older one', () => {
    storePendingClaim(claim(), NOW)
    storePendingClaim(claim({ token: 'abcdefghjkmn', score: 88 }), NOW + 1)
    expect(readPendingClaim(NOW + 2)).toMatchObject({ token: 'abcdefghjkmn', score: 88 })
  })

  test('refuses anything that is not a claim', () => {
    for (const bad of [
      claim({ token: 'nope' }), claim({ rowId: 'row-1' }), claim({ score: 0 }), claim({ score: 201 }),
      claim({ score: 90.5 }), claim({ score: '91' }), null, undefined,
    ]) {
      expect(storePendingClaim(bad || undefined, NOW)).toBe(false)
    }
    expect(localStorage.getItem(PENDING_CLAIM_KEY)).toBeNull()
  })

  test('a poster that is not a username is kept as null; the token is stored lower-case', () => {
    storePendingClaim(claim({ poster: '<b>mike</b>', token: TOKEN.toUpperCase() }), NOW)
    expect(readPendingClaim(NOW)).toMatchObject({ token: TOKEN, poster: null })
  })

  test('expired after 30 days (and deleted on the way)', () => {
    storePendingClaim(claim(), NOW)
    expect(readPendingClaim(NOW + PENDING_CLAIM_MAX_AGE_MS)).not.toBeNull()
    expect(readPendingClaim(NOW + PENDING_CLAIM_MAX_AGE_MS + 1)).toBeNull()
    expect(localStorage.getItem(PENDING_CLAIM_KEY)).toBeNull()
  })

  test('a clock up to a day ahead still counts; further ahead is junk', () => {
    storePendingClaim(claim(), NOW + DAY)
    expect(readPendingClaim(NOW)).not.toBeNull()
    storePendingClaim(claim(), NOW + DAY + 1)
    expect(readPendingClaim(NOW)).toBeNull()
  })

  test('junk is deleted on read', () => {
    for (const junk of ['not json', '[]', '{"token":"k7fx9mqa2bcd"}', JSON.stringify({ ...claim(), savedAt: NOW, score: 999 }),
      JSON.stringify({ ...claim(), savedAt: NOW, token: 'K7FX9MQA2BCD' }), JSON.stringify({ ...claim(), savedAt: NOW, poster: '!!' })]) {
      localStorage.setItem(PENDING_CLAIM_KEY, junk)
      expect(readPendingClaim(NOW)).toBeNull()
      expect(localStorage.getItem(PENDING_CLAIM_KEY)).toBeNull()
    }
  })

  test('clearPendingClaim forgets it', () => {
    storePendingClaim(claim(), NOW)
    clearPendingClaim()
    expect(readPendingClaim(NOW)).toBeNull()
  })
})

describe('storage that throws (private browsing, storage turned off)', () => {
  test('localStorage throwing: nothing saved, nothing read, nothing breaks', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(storePendingClaim(claim(), NOW)).toBe(false)
    expect(readPendingClaim(NOW)).toBeNull()
    expect(() => clearPendingClaim()).not.toThrow()
    expect(pendingClaimForSignup(NOW)).toBeNull()
    expect(isSignupClaimDone('u1')).toBe(false)
    expect(() => markSignupClaimDone('u1')).not.toThrow()
    // sessionStorage is a Storage too: arming fails quietly
    expect(() => armPendingClaim({ savedAt: NOW })).not.toThrow()
    expect(peekPendingClaimArmed()).toBeNull()
    expect(takePendingClaimArmed()).toBeNull()
    expect(() => disarmPendingClaim()).not.toThrow()
    expect(pendingClaimWaiting({ id: 'u1', created_at: new Date(NOW).toISOString() }, NOW)).toBe(false)
  })

  test('only sessionStorage throwing: the claim is still saved, just never marked', () => {
    const real = window.sessionStorage
    const blocked = () => { throw new Error('blocked') }
    Object.defineProperty(window, 'sessionStorage', {
      value: { getItem: blocked, setItem: blocked, removeItem: blocked }, configurable: true,
    })
    try {
      expect(storePendingClaim(claim(), NOW)).toBe(true)
      expect(() => armPendingClaim(readPendingClaim(NOW))).not.toThrow()
      expect(peekPendingClaimArmed()).toBeNull()
      expect(takePendingClaimArmed()).toBeNull()
      // A new account still gets it (it was made after the claim was saved)
      expect(pendingClaimWaiting({ id: 'u1', created_at: new Date(NOW + 1000).toISOString() }, NOW)).toBe(true)
    } finally {
      Object.defineProperty(window, 'sessionStorage', { value: real, configurable: true })
    }
  })
})

describe('"this sign-in started from that claim"', () => {
  test('arm, peek (keeps it), take (forgets it)', () => {
    storePendingClaim(claim(), NOW)
    armPendingClaim(readPendingClaim(NOW))
    expect(sessionStorage.getItem(PENDING_CLAIM_ARMED_KEY)).toBe(String(NOW))
    expect(peekPendingClaimArmed()).toBe(NOW)
    expect(peekPendingClaimArmed()).toBe(NOW)
    expect(takePendingClaimArmed()).toBe(NOW)
    expect(takePendingClaimArmed()).toBeNull()
  })

  test('nothing to arm without a claim; disarm forgets', () => {
    armPendingClaim(null)
    armPendingClaim({})
    expect(peekPendingClaimArmed()).toBeNull()
    armPendingClaim({ savedAt: NOW })
    disarmPendingClaim()
    expect(peekPendingClaimArmed()).toBeNull()
  })

  test('accountMadeAfter: a new account (with an hour of clock grace), never an older one', () => {
    expect(accountMadeAfter(new Date(NOW + 1000).toISOString(), NOW)).toBe(true)
    expect(accountMadeAfter(new Date(NOW - 30 * 60 * 1000).toISOString(), NOW)).toBe(true)
    expect(accountMadeAfter(new Date(NOW - 2 * 60 * 60 * 1000).toISOString(), NOW)).toBe(false)
    expect(accountMadeAfter(null, NOW)).toBe(false)
    expect(accountMadeAfter(new Date(NOW).toISOString(), undefined)).toBe(false)
  })

  test('accountMadeAfter: only an account made within a day of the claim (a shared computer)', () => {
    // Jake typed his claim, then gave up at the sign-in screen. Days later
    // someone else makes an account on that browser: not theirs.
    expect(accountMadeAfter(new Date(NOW + 23 * 60 * 60 * 1000).toISOString(), NOW)).toBe(true)
    expect(accountMadeAfter(new Date(NOW + 25 * 60 * 60 * 1000).toISOString(), NOW)).toBe(false)
    expect(accountMadeAfter(new Date(NOW + 5 * 24 * 60 * 60 * 1000).toISOString(), NOW)).toBe(false)
  })
})

describe('the copy in the sign-up details', () => {
  test('pendingClaimForSignup: what goes into an email sign-up', () => {
    expect(pendingClaimForSignup(NOW)).toBeNull()
    storePendingClaim(claim(), NOW)
    expect(pendingClaimForSignup(NOW)).toEqual({ token: TOKEN, row_id: ROW, score: 91 })
  })

  test('pendingClaimForSignup: only a claim saved in the last day (an older one was someone else\'s, or given up on)', () => {
    storePendingClaim(claim(), NOW - 23 * 60 * 60 * 1000)
    expect(pendingClaimForSignup(NOW)).toEqual({ token: TOKEN, row_id: ROW, score: 91 })
    storePendingClaim(claim(), NOW - 3 * DAY)
    expect(pendingClaimForSignup(NOW)).toBeNull()
    // (still kept in this browser: the local rules decide about it)
    expect(readPendingClaim(NOW)).toMatchObject({ token: TOKEN, savedAt: NOW - 3 * DAY })
  })

  test('readSignupClaim checks what the account carries (the golfer can edit it)', () => {
    expect(readSignupClaim({ pending_claim: { token: TOKEN.toUpperCase(), row_id: ROW, score: 91 } }))
      .toEqual({ token: TOKEN, row_id: ROW, score: 91 })
    expect(readSignupClaim({ pending_claim: { token: TOKEN, row_id: ROW, score: '91' } })).toEqual({ token: TOKEN, row_id: ROW, score: null })
    for (const bad of [null, {}, { pending_claim: null }, { pending_claim: [] }, { pending_claim: { token: 'x', row_id: ROW } },
      { pending_claim: { token: TOKEN, row_id: 'x' } }]) {
      expect(readSignupClaim(bad)).toBeNull()
    }
  })

  test('the "dealt with" mark is per golfer', () => {
    markSignupClaimDone('u1')
    expect(localStorage.getItem(signupClaimDoneKey('u1'))).toBe('1')
    expect(isSignupClaimDone('u1')).toBe(true)
    expect(isSignupClaimDone('u2')).toBe(false)
    expect(isSignupClaimDone(null)).toBe(false)
  })
})

describe('pendingClaimWaiting (holds the welcome screen back)', () => {
  const NEW_USER = { id: 'u1', created_at: new Date(NOW + 60 * 1000).toISOString() }
  const OLD_USER = { id: 'u1', created_at: '2026-01-01T00:00:00Z' }

  test('a claim saved before this new account was made', () => {
    storePendingClaim(claim(), NOW)
    expect(pendingClaimWaiting(NEW_USER, NOW)).toBe(true)
  })

  test('an older account only when this tab marked the sign-in as the claim\'s', () => {
    storePendingClaim(claim(), NOW)
    expect(pendingClaimWaiting(OLD_USER, NOW)).toBe(false)
    armPendingClaim(readPendingClaim(NOW))
    expect(pendingClaimWaiting(OLD_USER, NOW)).toBe(true)
  })

  test('a claim in the sign-up details, until it is dealt with', () => {
    const user = { ...OLD_USER, user_metadata: { pending_claim: { token: TOKEN, row_id: ROW, score: 91 } } }
    expect(pendingClaimWaiting(user, NOW)).toBe(true)
    markSignupClaimDone('u1')
    expect(pendingClaimWaiting(user, NOW)).toBe(false)
  })

  test('nothing waits once the app shell has dealt with this golfer\'s claims', () => {
    storePendingClaim(claim(), NOW)
    markPendingClaimSettled('u1')
    expect(pendingClaimWaiting(NEW_USER, NOW)).toBe(false)
    expect(pendingClaimWaiting({ id: 'u2', created_at: NEW_USER.created_at }, NOW)).toBe(true)
  })

  test('no user, no claim: nothing waits', () => {
    expect(pendingClaimWaiting(null, NOW)).toBe(false)
    expect(pendingClaimWaiting(NEW_USER, NOW)).toBe(false)
  })
})
