import { supabase } from './supabase'
import { leaderboardService, normalizeWeeklyCup, normalizeCupRow, browserTimeZone } from './leaderboardService'

// The Dogleg Cup's one call (get_weekly_cup). It must never throw, must tell
// "the function isn't in the database yet" apart from other failures, and
// must hand the card clean numbers.
jest.mock('./supabase', () => ({
  supabase: { rpc: jest.fn() },
}))

const row = (rank, extra = {}) => ({
  rank,
  user_id: `u${rank}`,
  username: `golfer${rank}`,
  full_name: `Golfer ${rank}`,
  avatar_url: null,
  best_score: 9 - rank * 0.5,
  rounds: 1,
  round_id: `round-${rank}`,
  short_code: `C${rank}`,
  course_name: 'Torrey Pines South',
  club_name: 'Torrey Pines',
  total_score: 80 + rank,
  holes_played: 18,
  is_me: false,
  ...extra,
})

const reply = (extra = {}) => ({
  week_start: '2026-11-23',
  week_end: '2026-11-29',
  ends_at: '2026-11-30T08:00:00+00:00',
  tz: 'America/Los_Angeles',
  leaders: [row(2), row(1), row(3, { is_me: true })],
  me: row(3, { is_me: true }),
  field_size: 4,
  players: 3,
  last_week: row(1, { best_score: 8.4 }),
  ...extra,
})

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
  jest.restoreAllMocks()
})

test("asks for this week in the browser's own time zone", async () => {
  supabase.rpc.mockResolvedValue({ data: reply(), error: null })

  await leaderboardService.getWeeklyCup()

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  expect(supabase.rpc).toHaveBeenCalledWith('get_weekly_cup', { p_tz: zone })
})

test('a given time zone wins; no zone at all leaves it to the database', async () => {
  supabase.rpc.mockResolvedValue({ data: reply(), error: null })

  await leaderboardService.getWeeklyCup({ timeZone: 'Europe/London' })
  await leaderboardService.getWeeklyCup({ timeZone: null })

  expect(supabase.rpc.mock.calls).toEqual([
    ['get_weekly_cup', { p_tz: 'Europe/London' }],
    ['get_weekly_cup', {}],
  ])
})

test('browserTimeZone is null when the browser cannot say', () => {
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => { throw new Error('no Intl') })
  expect(browserTimeZone()).toBeNull()
})

test('the reply comes back sorted by rank, with "me" marked as me', async () => {
  supabase.rpc.mockResolvedValue({ data: reply({ me: row(3) }), error: null })

  const { data, error } = await leaderboardService.getWeeklyCup({ timeZone: 'America/Los_Angeles' })

  expect(error).toBeNull()
  expect(data.leaders.map((r) => r.rank)).toEqual([1, 2, 3])
  expect(data.me).toEqual(expect.objectContaining({ user_id: 'u3', is_me: true }))
  expect(data.last_week).toEqual(expect.objectContaining({ username: 'golfer1', best_score: 8.4 }))
  expect(data).toEqual(expect.objectContaining({
    ends_at: '2026-11-30T08:00:00+00:00',
    field_size: 4,
    players: 3,
  }))
})

test('numbers that arrive as text become numbers; broken rows are dropped', () => {
  const cup = normalizeWeeklyCup({
    leaders: [
      { ...row(1), best_score: '8.5', rank: '1', rounds: '2' },
      { ...row(2), best_score: null },     // no score: can't be ranked
      { ...row(3), user_id: null },        // no golfer
      'nonsense',
    ],
    me: null,
    field_size: '3',
    players: '1',
    last_week: null,
  })

  expect(cup.leaders).toHaveLength(1)
  expect(cup.leaders[0]).toEqual(expect.objectContaining({ rank: 1, best_score: 8.5, rounds: 2 }))
  expect(cup.me).toBeNull()
  expect(cup.last_week).toBeNull()
  expect(cup.field_size).toBe(3)
  expect(cup.players).toBe(1)
})

test('an empty or odd reply is handled', () => {
  expect(normalizeWeeklyCup(null)).toBeNull()
  expect(normalizeWeeklyCup([])).toBeNull()
  expect(normalizeWeeklyCup({})).toEqual(expect.objectContaining({
    leaders: [], me: null, last_week: null, field_size: 0, players: 0,
  }))
  expect(normalizeCupRow({ user_id: 'x', rank: 1, best_score: 7, username: '  ' })).toEqual(
    expect.objectContaining({ username: null, rounds: 1, is_me: false })
  )
})

test('a database without get_weekly_cup yet: error.missing, quietly', async () => {
  supabase.rpc.mockResolvedValue({
    data: null,
    error: { code: 'PGRST202', message: 'Could not find the function public.get_weekly_cup(p_tz) in the schema cache' },
  })

  const { data, error } = await leaderboardService.getWeeklyCup({ timeZone: 'America/New_York' })

  expect(data).toBeNull()
  expect(error).toEqual(expect.objectContaining({ missing: true, code: 'PGRST202' }))
  expect(console.error).not.toHaveBeenCalled()
})

test('any other failure is an error that is not "missing", and nothing throws', async () => {
  supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Sign in first' } })
  supabase.rpc.mockRejectedValueOnce(new Error('Failed to fetch'))

  const first = await leaderboardService.getWeeklyCup({ timeZone: null })
  const second = await leaderboardService.getWeeklyCup({ timeZone: null })

  expect(first).toEqual({ data: null, error: expect.objectContaining({ missing: false, code: '42501', message: 'Sign in first' }) })
  expect(second).toEqual({ data: null, error: expect.objectContaining({ missing: false, message: 'Failed to fetch' }) })
})
