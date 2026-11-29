import { needsWelcome, markWelcomeDoneLocally, isWelcomeDoneLocally, welcomeDoneKey, WELCOME_WINDOW_DAYS } from './welcome'

const NOW = Date.parse('2026-11-29T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const profile = { id: 'u1', username: 'alex' }
const userCreated = (msAgo, extra = {}) => ({ id: 'u1', created_at: new Date(NOW - msAgo).toISOString(), user_metadata: {}, ...extra })

beforeEach(() => localStorage.clear())

test('a brand-new account with a username sees it', () => {
  expect(needsWelcome(userCreated(60 * 1000), profile, NOW)).toBe(true)
})

test('not before a username exists (UsernameSetup comes first)', () => {
  expect(needsWelcome(userCreated(60 * 1000), { id: 'u1', username: null }, NOW)).toBe(false)
  expect(needsWelcome(userCreated(60 * 1000), null, NOW)).toBe(false)
})

test(`only within ${WELCOME_WINDOW_DAYS} days of signing up`, () => {
  expect(needsWelcome(userCreated((WELCOME_WINDOW_DAYS - 1) * DAY), profile, NOW)).toBe(true)
  expect(needsWelcome(userCreated((WELCOME_WINDOW_DAYS + 1) * DAY), profile, NOW)).toBe(false)
})

test('done on the account or in this browser: never again', () => {
  expect(needsWelcome(userCreated(1000, { user_metadata: { welcome_completed_at: '2026-11-29' } }), profile, NOW)).toBe(false)
  markWelcomeDoneLocally('u1')
  expect(localStorage.getItem(welcomeDoneKey('u1'))).toBe('1')
  expect(isWelcomeDoneLocally('u1')).toBe(true)
  expect(needsWelcome(userCreated(1000), profile, NOW)).toBe(false)
  expect(isWelcomeDoneLocally('someone-else')).toBe(false)
})

test('no creation date, or one far in the future: not shown', () => {
  expect(needsWelcome({ id: 'u1', user_metadata: {} }, profile, NOW)).toBe(false)
  expect(needsWelcome(userCreated(-3 * DAY), profile, NOW)).toBe(false)
})

test('storage that throws is treated as "not done"', () => {
  const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  expect(needsWelcome(userCreated(1000), profile, NOW)).toBe(true)
  spy.mockRestore()
})
