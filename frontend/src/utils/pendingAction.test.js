import {
  PENDING_ACTION_KEY,
  PENDING_ACTION_MAX_AGE_MS,
  storePendingAction,
  readPendingAction,
  clearPendingAction,
  isValidRoundId,
  joinSheetTitle,
  pendingActionEmoji,
  pendingActionToastText,
  pendingActionAuthLine,
  pendingActionConfirmText,
  armPendingAction,
  disarmPendingAction,
  takePendingActionArmed,
  PENDING_ACTION_ARMED_KEY,
  restorePendingActionFromSignup,
} from './pendingAction'

const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'
const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60 * 1000

const saveRaw = (value) => localStorage.setItem(PENDING_ACTION_KEY, typeof value === 'string' ? value : JSON.stringify(value))
const savedRaw = () => localStorage.getItem(PENDING_ACTION_KEY)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('storing and reading', () => {
  test('a reaction round-trips', () => {
    expect(storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' }, NOW)).toBe(true)
    expect(readPendingAction(NOW + 1000)).toEqual({
      kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike', savedAt: NOW,
    })
  })

  test('a comment round-trips, trimmed', () => {
    expect(storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: '  What happened on 7?  ', author: 'mike' }, NOW)).toBe(true)
    expect(readPendingAction(NOW)).toEqual({
      kind: 'comment', roundId: ROUND_ID, text: 'What happened on 7?', author: 'mike', savedAt: NOW,
    })
  })

  test('a comment is never longer than 280 characters', () => {
    storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: 'a'.repeat(400) }, NOW)
    expect(readPendingAction(NOW).text).toHaveLength(280)
  })

  test('one at a time: a newer tap replaces the older one', () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike' }, NOW)
    storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: 'Heater', author: 'mike' }, NOW + 5)
    expect(readPendingAction(NOW + 10)).toMatchObject({ kind: 'comment', text: 'Heater' })
  })

  test('an author who is not a real username is kept as no author', () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'clap', author: '<b>x</b>' }, NOW)
    expect(readPendingAction(NOW).author).toBeNull()
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'clap' }, NOW)
    expect(readPendingAction(NOW).author).toBeNull()
  })

  test('refuses what could never be applied', () => {
    expect(storePendingAction(null, NOW)).toBe(false)
    expect(storePendingAction({ kind: 'reaction', roundId: 'ABC123', reaction: 'fire' }, NOW)).toBe(false) // a short code, not the id
    expect(storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'heart' }, NOW)).toBe(false)
    expect(storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'toString' }, NOW)).toBe(false)
    expect(storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: '   ' }, NOW)).toBe(false)
    expect(storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: 42 }, NOW)).toBe(false)
    expect(storePendingAction({ kind: 'follow', roundId: ROUND_ID }, NOW)).toBe(false)
    expect(savedRaw()).toBeNull()
  })

  test('clearPendingAction forgets it', () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }, NOW)
    clearPendingAction()
    expect(readPendingAction(NOW)).toBeNull()
  })
})

describe('expiry and junk', () => {
  test('kept for 2 days, then forgotten', () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }, NOW)
    expect(readPendingAction(NOW + PENDING_ACTION_MAX_AGE_MS)).not.toBeNull()
    expect(readPendingAction(NOW + PENDING_ACTION_MAX_AGE_MS + 1)).toBeNull()
    expect(savedRaw()).toBeNull() // deleted on the way
  })

  test('a time a little in the future counts (a phone clock that was off), far in the future does not', () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }, NOW + DAY)
    expect(readPendingAction(NOW)).not.toBeNull()
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }, NOW + 2 * DAY)
    expect(readPendingAction(NOW)).toBeNull()
  })

  test.each([
    ['not JSON', '{oops'],
    ['an array', [1, 2]],
    ['a number', 7],
    ['no time', { kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }],
    ['a time as text', { kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', savedAt: String(NOW) }],
    ['a bad round id', { kind: 'reaction', roundId: '1 OR 1=1', reaction: 'fire', savedAt: NOW }],
    ['an unknown reaction', { kind: 'reaction', roundId: ROUND_ID, reaction: 'heart', savedAt: NOW }],
    ['an unknown kind', { kind: 'follow', roundId: ROUND_ID, savedAt: NOW }],
    ['an empty comment', { kind: 'comment', roundId: ROUND_ID, text: '  ', savedAt: NOW }],
    ['an over-long comment', { kind: 'comment', roundId: ROUND_ID, text: 'a'.repeat(281), savedAt: NOW }],
    ['a comment that is not text', { kind: 'comment', roundId: ROUND_ID, text: { a: 1 }, savedAt: NOW }],
    ['an odd author', { kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'x y', savedAt: NOW }],
  ])('%s is junk, and is deleted', (_label, value) => {
    saveRaw(value)
    expect(readPendingAction(NOW)).toBeNull()
    expect(savedRaw()).toBeNull()
  })

  test('storage that throws just means "nothing saved"', () => {
    const blocked = () => { throw new Error('SecurityError') }
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)

    expect(storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire' }, NOW)).toBe(false)
    expect(readPendingAction(NOW)).toBeNull()
    expect(() => clearPendingAction()).not.toThrow()
  })
})

describe('"this sign-in started from that round" (this tab only)', () => {
  test('marked with the tap it was for, read once', () => {
    armPendingAction({ savedAt: NOW })
    expect(sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)).toBe(String(NOW))
    // never in localStorage, which every tab and every later visitor shares
    expect(localStorage.getItem(PENDING_ACTION_ARMED_KEY)).toBeNull()
    expect(takePendingActionArmed()).toBe(NOW)
    expect(takePendingActionArmed()).toBeNull()
  })

  test('disarm forgets it; junk and blocked storage read as "not marked"', () => {
    armPendingAction({ savedAt: NOW })
    disarmPendingAction()
    expect(takePendingActionArmed()).toBeNull()
    armPendingAction(null)
    armPendingAction({ savedAt: 'soon' })
    expect(takePendingActionArmed()).toBeNull()
    sessionStorage.setItem(PENDING_ACTION_ARMED_KEY, 'junk')
    expect(takePendingActionArmed()).toBeNull()
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(takePendingActionArmed()).toBeNull()
  })
})

test('isValidRoundId accepts round ids only', () => {
  expect(isValidRoundId(ROUND_ID)).toBe(true)
  expect(isValidRoundId(ROUND_ID.toUpperCase())).toBe(true)
  expect(isValidRoundId('ABC123')).toBe(false)
  expect(isValidRoundId(`${ROUND_ID} `)).toBe(false)
  expect(isValidRoundId(null)).toBe(false)
})

describe('words on screen', () => {
  const fire = { kind: 'reaction', reaction: 'fire', author: 'mike' }
  const comment = { kind: 'comment', text: 'Heater', author: 'mike' }

  test('the sheet headline', () => {
    expect(joinSheetTitle(fire)).toBe('Join Dogleg to send your 🔥 to @mike')
    expect(joinSheetTitle({ ...fire, reaction: 'goat' })).toBe('Join Dogleg to send your 🐐 to @mike')
    expect(joinSheetTitle(comment)).toBe('Join Dogleg to send your comment to @mike')
    expect(joinSheetTitle({ ...fire, author: null })).toBe('Join Dogleg to send your 🔥')
  })

  test('the line on the sign-in screen', () => {
    expect(pendingActionAuthLine(fire, 'signup')).toBe('Create a free account to send your 🔥 to @mike.')
    expect(pendingActionAuthLine(comment, 'signin')).toBe('Sign in to send your comment to @mike.')
    // the check-your-email panel
    expect(pendingActionAuthLine(fire, 'confirm')).toBe('Confirm your email to send your 🔥 to @mike.')
  })

  test('the emoji', () => {
    expect(pendingActionEmoji(fire)).toBe('🔥')
    expect(pendingActionEmoji(comment)).toBe('💬')
  })

  test('the question when the sign-in started somewhere else', () => {
    expect(pendingActionConfirmText({ status: 'confirm', ...fire })).toBe('Send 🔥 to @mike?')
    expect(pendingActionConfirmText({ status: 'confirm', ...comment })).toBe("Post this comment on @mike's round?")
    expect(pendingActionConfirmText({ status: 'confirm', ...fire, isOwn: true })).toBe('Add 🔥 to your round?')
    expect(pendingActionConfirmText({ status: 'confirm', ...comment, isOwn: true })).toBe('Post this comment on your round?')
    expect(pendingActionConfirmText({ status: 'confirm', ...fire, author: null })).toBe('Send 🔥 to this round?')
    expect(pendingActionConfirmText(null)).toBe('')
  })

  test('the toast after sign-up', () => {
    expect(pendingActionToastText({ status: 'sent', ...fire })).toBe('Sent your 🔥 to @mike')
    expect(pendingActionToastText({ status: 'sent', ...comment })).toBe('Sent your comment to @mike')
    expect(pendingActionToastText({ status: 'sent', ...fire, author: null })).toBe('Sent your 🔥')
    expect(pendingActionToastText({ status: 'sent', ...fire, isOwn: true })).toBe('Added your 🔥')
    expect(pendingActionToastText({ status: 'sent', ...comment, isOwn: true })).toBe('Posted your comment')
    expect(pendingActionToastText({ status: 'error', ...fire })).toBe("Couldn't send your 🔥 to @mike. Give it another go on the round.")
    expect(pendingActionToastText(null)).toBe('')
  })
})

// An email sign-up confirmed in another browser carries the tap in the
// sign-up details (pending_action, utils/firstVisit.js)
describe('restorePendingActionFromSignup', () => {
  const fromSignup = (extra = {}) => ({ kind: 'reaction', roundId: ROUND_ID, reaction: 'fire', author: 'mike', savedAt: NOW, ...extra })

  test('puts it back in this browser with its own time, never marked as started from that round', () => {
    expect(restorePendingActionFromSignup({ pending_action: fromSignup() }, NOW + DAY)).toBe(true)
    expect(readPendingAction(NOW + DAY)).toEqual(fromSignup())
    expect(sessionStorage.getItem(PENDING_ACTION_ARMED_KEY)).toBeNull()
    // ...so the usual 2 days still count from when it was tapped
    expect(readPendingAction(NOW + PENDING_ACTION_MAX_AGE_MS + 1)).toBeNull()
  })

  test('a comment too, exactly as it was saved', () => {
    expect(restorePendingActionFromSignup({ pending_action: fromSignup({ kind: 'comment', reaction: undefined, text: 'Heater' }) }, NOW)).toBe(true)
    expect(readPendingAction(NOW)).toMatchObject({ kind: 'comment', text: 'Heater' })
  })

  test("never replaces a tap already saved in this browser", () => {
    storePendingAction({ kind: 'reaction', roundId: ROUND_ID, reaction: 'clap', author: 'jen' }, NOW)
    expect(restorePendingActionFromSignup({ pending_action: fromSignup() }, NOW)).toBe(false)
    expect(readPendingAction(NOW).reaction).toBe('clap')
  })

  test.each([
    ['nothing', {}],
    ['no details', null],
    ['expired', { pending_action: fromSignup({ savedAt: NOW - PENDING_ACTION_MAX_AGE_MS - 1 }) }],
    ['an unknown reaction', { pending_action: fromSignup({ reaction: 'bomb' }) }],
    ['a bad round id', { pending_action: fromSignup({ roundId: 'x' }) }],
    ['a comment that was edited', { pending_action: fromSignup({ kind: 'comment', text: '  padded  ' }) }],
    ['junk', { pending_action: 'fire' }],
  ])('%s: nothing put back', (_name, details) => {
    expect(restorePendingActionFromSignup(details, NOW)).toBe(false)
    expect(savedRaw()).toBeNull()
  })

  test('storage that throws: nothing put back, nothing breaks', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(restorePendingActionFromSignup({ pending_action: fromSignup() }, NOW)).toBe(false)
  })
})
