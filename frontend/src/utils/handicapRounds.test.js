import {
  CARRY_KEY,
  CARRY_MAX_AGE_MS,
  MAX_ROUNDS,
  addDays,
  carryOverSignupData,
  checkRows,
  cleanCarryRounds,
  clearCarryOver,
  earliestRoundDate,
  emptyRow,
  holesFor,
  isBlankRow,
  isRecentRoundsSeason,
  isRecentlyPlayed,
  latestRecentRoundDate,
  pendingCarryRounds,
  readCarryOver,
  RECENT_ROUNDS_MONTHS,
  removeFromBrowserCarry,
  rowError,
  saveCarryOver,
  sortForSaving,
  staleCarryMetadata,
  startRows,
  toCarryRounds,
  toEstimateRounds,
  withoutCarryRounds,
} from './handicapRounds'

const COURSE = { course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines', num_holes: 18, total_par: 72 }
const NINE = { course_id: 'c9', course_name: 'Short', club_name: 'Nine Club', num_holes: 9, total_par: 36 }
const row = (extra = {}) => ({ ...emptyRow(), course: COURSE, teeId: 't1', date: '2026-10-01', score: '88', ...extra })
const TODAY = '2026-11-30'

beforeEach(() => localStorage.clear())

describe('dates', () => {
  test('addDays works across months and years', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2026-11-30', 8)).toBe('2026-12-08')
  })

  test('rounds from the last 12 months', () => {
    expect(earliestRoundDate(TODAY)).toBe('2025-11-30')
  })

  test('"Add your recent rounds" takes rounds played 9 or more days ago, by the earlier of the local and UTC date', () => {
    // A US evening: the UTC date is already tomorrow, so the local date
    // counts (and in a zone ahead of UTC, the UTC date would)
    const evening = new Date('2026-12-01T03:00:00Z')
    const earlier = [localDate(evening), '2026-12-01'].sort()[0]
    expect(latestRecentRoundDate(evening)).toBe(addDays(earlier, -9))
    expect(latestRecentRoundDate(new Date('2026-11-30T12:00:00Z'))).toBe('2026-11-21')
  })
})

function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('checking a row', () => {
  test('each problem gets its own words', () => {
    expect(rowError(row({ course: null }), { today: TODAY })).toBe('Pick the course.')
    expect(rowError(row({ teeId: '' }), { today: TODAY })).toBe('Pick the tees you played.')
    expect(rowError(row({ date: '' }), { today: TODAY })).toBe('Pick the date you played.')
    expect(rowError(row({ date: '2026-12-01' }), { today: TODAY })).toBe("The date can't be in the future.")
    expect(rowError(row({ date: '2025-11-29' }), { today: TODAY })).toBe('Only rounds from the last 12 months count here.')
    expect(rowError(row({ score: '' }), { today: TODAY })).toBe('Enter your score.')
    expect(rowError(row({ score: '44' }), { today: TODAY })).toBe('An 18-hole score from 45 to 160 counts toward a handicap.')
    expect(rowError(row({ score: '161' }), { today: TODAY })).toBe('An 18-hole score from 45 to 160 counts toward a handicap.')
    expect(rowError(row({ score: '8.5' }), { today: TODAY })).toBe('An 18-hole score from 45 to 160 counts toward a handicap.')
    expect(rowError(row({ course: NINE, score: '95' }), { today: TODAY })).toBe('A 9-hole score from 25 to 90 counts toward a handicap.')
    expect(rowError(row(), { today: TODAY })).toBeNull()
    expect(rowError(row({ course: NINE, score: '44' }), { today: TODAY })).toBeNull()
  })

  test('the calculator takes any date this year; "recent rounds" only ones from before this past week', () => {
    const lastWeek = row({ date: '2026-11-22' })
    expect(rowError(lastWeek, { mode: 'estimate', today: TODAY })).toBeNull()
    expect(rowError(lastWeek, { mode: 'recent', today: TODAY, latest: '2026-11-21' }))
      .toBe('Played in the last 8 days? Post it with Add Round instead.')
    expect(rowError(row({ date: '2026-11-21' }), { mode: 'recent', today: TODAY, latest: '2026-11-21' })).toBeNull()
  })

  test('blank rows are skipped, the rest checked', () => {
    const rows = [row(), emptyRow(), row({ score: '' })]
    expect(isBlankRow(rows[1])).toBe(true)
    const { errors, filled } = checkRows(rows, { today: TODAY })
    expect(filled).toHaveLength(2)
    expect(errors).toEqual({ [rows[2].key]: 'Enter your score.' })
  })

  test('a nine-hole course is 9 holes', () => {
    expect(holesFor(NINE)).toBe(9)
    expect(holesFor(COURSE)).toBe(18)
    expect(holesFor(null)).toBe(18)
  })

  test('a fresh form has 3 rows', () => {
    expect(startRows()).toHaveLength(3)
    expect(new Set(startRows().map((r) => r.key)).size).toBe(3)
  })
})

test('the list the estimate takes', () => {
  expect(toEstimateRounds([row(), row({ course: NINE, teeId: 't9', score: '44' })])).toEqual([
    { tee_id: 't1', date: '2026-10-01', score: 88, holes: 18 },
    { tee_id: 't9', date: '2026-10-01', score: 44, holes: 9 },
  ])
})

test('saved oldest first, same-day rounds in form order (the order the estimate scores them in)', () => {
  const a = row({ date: '2026-10-05', score: '90' })
  const b = row({ date: '2026-09-01', score: '91' })
  const c = row({ date: '2026-10-05', score: '92' })
  const d = row({ date: '2026-08-01', score: '93' })
  expect(sortForSaving([a, b, c, d]).map((r) => r.score)).toEqual(['93', '91', '90', '92'])
})

describe('the month rule', () => {
  test('December, January and February', () => {
    expect(RECENT_ROUNDS_MONTHS).toEqual([12, 1, 2])
    expect(isRecentRoundsSeason(new Date(2026, 11, 1))).toBe(true)
    expect(isRecentRoundsSeason(new Date(2027, 0, 15))).toBe(true)
    expect(isRecentRoundsSeason(new Date(2027, 1, 28))).toBe(true)
    expect(isRecentRoundsSeason(new Date(2027, 2, 1))).toBe(false)
    expect(isRecentRoundsSeason(new Date(2026, 10, 30))).toBe(false)
    expect(isRecentRoundsSeason(new Date(2026, 6, 4))).toBe(false)
  })
})

describe('carrying rounds over to sign-up', () => {
  test('the short form, only rows with a course and tee, at most 20', () => {
    expect(toCarryRounds([row(), row({ course: NINE, teeId: 't9', score: '44' }), row({ teeId: '' })])).toEqual([
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 },
      { c: 'c9', t: 't9', d: '2026-10-01', s: 44, h: 9 },
    ])
    expect(toCarryRounds(Array.from({ length: 25 }, () => row()))).toHaveLength(MAX_ROUNDS)
  })

  test('untrusted copies are cleaned: anything odd is dropped', () => {
    expect(cleanCarryRounds('nope')).toEqual([])
    expect(cleanCarryRounds([
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 9 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 'x' },
      { c: '<script>', t: 't1', d: '2026-10-01', s: 88 },
      { c: 'c1', t: 't1', d: 'October', s: 88 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88.5 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 999 },
      { c: 'c1', t: { evil: true }, d: '2026-10-01', s: 88 },
      null,
      'string',
    ])).toEqual([
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 9 },
      { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 },
    ])
    expect(cleanCarryRounds(Array.from({ length: 30 }, () => ({ c: 'c1', t: 't1', d: '2026-10-01', s: 88 })))).toHaveLength(MAX_ROUNDS)
  })

  test('kept in the browser for 30 days, and in the sign-up details', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    expect(saveCarryOver([row()], now)).toBe(true)
    expect(JSON.parse(localStorage.getItem(CARRY_KEY))).toEqual({ savedAt: now, rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }] })
    expect(readCarryOver(now + 1000)).toHaveLength(1)
    expect(carryOverSignupData(now)).toEqual({ handicap_rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }] })
    expect(readCarryOver(now + CARRY_MAX_AGE_MS + 1)).toEqual([])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull() // forgotten
    expect(carryOverSignupData(now)).toEqual({})
  })

  test('nothing to carry: nothing saved', () => {
    expect(saveCarryOver([emptyRow()])).toBe(false)
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  })

  test('clearCarryOver forgets them; junk in storage reads as nothing', () => {
    saveCarryOver([row()])
    clearCarryOver()
    expect(readCarryOver()).toEqual([])
    localStorage.setItem(CARRY_KEY, '{not json')
    expect(readCarryOver()).toEqual([])
  })

  test('after sign-in: the account\'s own copy first, else this browser\'s', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    const fromAccount = [{ c: 'c2', t: 't2', d: '2026-09-01', s: 90, h: 18 }]
    const user = { created_at: '2026-11-29T00:00:00Z', user_metadata: { handicap_rounds: fromAccount } }
    // the browser copy from before the account was made (what went into the sign-up details)
    saveCarryOver([row()], Date.parse('2026-11-28T23:00:00Z'))
    expect(pendingCarryRounds(user, now)).toEqual({ rounds: fromAccount, from: 'account' })
    expect(pendingCarryRounds({ ...user, user_metadata: {} }, now)).toEqual({
      rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }], from: 'browser',
    })
    // an account over 30 days old: its copy is too old to use
    expect(pendingCarryRounds({ ...user, created_at: '2026-09-01T00:00:00Z' }, now).from).toBe('browser')
    clearCarryOver()
    expect(pendingCarryRounds({ created_at: '2026-11-29T00:00:00Z', user_metadata: {} }, now)).toEqual({ rounds: [], from: null })
    expect(pendingCarryRounds(null, now)).toEqual({ rounds: [], from: null })
  })

  test('the newer copy wins: calculator rounds saved in this browser after the account was made', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    const setA = [{ c: 'c2', t: 't2', d: '2026-09-01', s: 90, h: 18 }]
    const user = { created_at: '2026-11-20T00:00:00Z', user_metadata: { handicap_rounds: setA } }
    saveCarryOver([row()], now) // the calculator again, signed in
    expect(pendingCarryRounds(user, now)).toEqual({ rounds: [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }], from: 'browser' })
  })

  test('one round at a time out of the browser copy (each named once), the copy gone when empty', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    const a = { c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }
    const b = { c: 'c1', t: 't1', d: '2026-10-08', s: 91, h: 18 }
    expect(withoutCarryRounds([a, a, b], [a])).toEqual([a, b])
    expect(withoutCarryRounds([a, b], [{ ...a, s: 89 }])).toEqual([a, b])
    saveCarryOver([row(), row(), row({ date: '2026-10-08', score: '91' })], now)
    removeFromBrowserCarry([a], now)
    expect(JSON.parse(localStorage.getItem(CARRY_KEY))).toEqual({ savedAt: now, rounds: [a, b] })
    removeFromBrowserCarry([a, b], now)
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    saveCarryOver([row()], now)
    removeFromBrowserCarry('all', now)
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  })

  test('the sign-up details\' copy is stale once the account is over 30 days old', () => {
    const now = Date.parse('2026-11-30T12:00:00Z')
    const rounds = [{ c: 'c1', t: 't1', d: '2026-10-01', s: 88, h: 18 }]
    expect(staleCarryMetadata({ created_at: '2026-10-30T00:00:00Z', user_metadata: { handicap_rounds: rounds } }, now)).toBe(true)
    expect(staleCarryMetadata({ created_at: '2026-11-20T00:00:00Z', user_metadata: { handicap_rounds: rounds } }, now)).toBe(false)
    expect(staleCarryMetadata({ created_at: '2026-10-30T00:00:00Z', user_metadata: { handicap_rounds: null } }, now)).toBe(false)
    expect(staleCarryMetadata({ created_at: '2026-10-30T00:00:00Z', user_metadata: {} }, now)).toBe(false)
  })
})

test('played in the last 8 days: after the latest date "Add your recent rounds" takes', () => {
  expect(isRecentlyPlayed('2026-11-22', '2026-11-21')).toBe(true)
  expect(isRecentlyPlayed('2026-11-21', '2026-11-21')).toBe(false)
  expect(isRecentlyPlayed('soon', '2026-11-21')).toBe(false)
})

test('a course filled in from the round above is still a blank row until a date or score goes in', () => {
  expect(isBlankRow({ ...emptyRow(), course: COURSE, teeId: 't1', autoCourse: true })).toBe(true)
  expect(isBlankRow({ ...emptyRow(), course: COURSE, teeId: 't1', autoCourse: true, score: '90' })).toBe(false)
  expect(isBlankRow({ ...emptyRow(), course: COURSE, teeId: 't1' })).toBe(false) // picked by the golfer
})
