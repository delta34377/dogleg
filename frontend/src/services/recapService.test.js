import {
  recapService,
  recapYearFor,
  isRecapSeason,
  parseRecapYear,
  isRecapBannerHidden,
  hideRecapBanner,
  normalizeRecap,
  buildRecapShareText,
  checkRecapReady,
  resetRecapReadyChecks,
  RECAP_BANNER_KEY,
} from './recapService'
import { supabase } from './supabase'

jest.mock('./supabase', () => ({ supabase: { rpc: jest.fn() } }))

const MISSING = { code: 'PGRST202', message: 'Could not find the function public.get_year_recap' }

beforeEach(() => {
  localStorage.clear()
  resetRecapReadyChecks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('which year, and when the banner shows', () => {
  test.each([
    [new Date(2026, 11, 1), 2026],
    [new Date(2026, 11, 31), 2026],
    [new Date(2027, 0, 1), 2026],
    [new Date(2027, 0, 31), 2026],
    [new Date(2027, 1, 1), 2027],
    [new Date(2026, 6, 4), 2026],
  ])('%s -> the %s story', (date, year) => {
    expect(recapYearFor(date)).toBe(year)
  })

  test.each([
    [new Date(2026, 10, 30, 23, 59), false],
    [new Date(2026, 11, 1, 0, 0), true],
    [new Date(2026, 11, 25), true],
    [new Date(2027, 0, 15, 23, 59), true],
    [new Date(2027, 0, 16, 0, 0), false],
    [new Date(2027, 6, 4), false],
  ])('%s -> banner %s', (date, on) => {
    expect(isRecapSeason(date)).toBe(on)
  })

  test('a year typed into the address is used only when the database can answer for it', () => {
    const now = new Date(2026, 11, 3)
    expect(parseRecapYear('2025', now)).toBe(2025)
    expect(parseRecapYear('2026', now)).toBe(2026)
    expect(parseRecapYear('2027', now)).toBeNull()
    expect(parseRecapYear('1999', now)).toBeNull()
    expect(parseRecapYear('20x6', now)).toBeNull()
    expect(parseRecapYear('', now)).toBeNull()
    expect(parseRecapYear(null, now)).toBeNull()
  })
})

describe('hiding the banner', () => {
  test('is remembered per year', () => {
    expect(isRecapBannerHidden(2026)).toBe(false)
    hideRecapBanner(2026)
    expect(localStorage.getItem(RECAP_BANNER_KEY)).toBe('2026')
    expect(isRecapBannerHidden(2026)).toBe(true)
    expect(isRecapBannerHidden(2027)).toBe(false)
  })

  test('blocked storage just means the banner shows', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => hideRecapBanner(2026)).not.toThrow()
    expect(isRecapBannerHidden(2026)).toBe(false)
  })
})

describe('normalizeRecap', () => {
  test('fills in what is missing so the page never has to guess', () => {
    const recap = normalizeRecap({ year: 2026, rounds: '3' }, 2025)
    expect(recap.year).toBe(2026)
    expect(recap.rounds).toBe(3)
    expect(recap.birdies).toBe(0)
    expect(recap.best_round).toBeNull()
    expect(recap.handicap).toEqual({ start: null, end: null, change: null })
    expect(recap.rounds_by_month).toEqual(Array(12).fill(0))
    expect(recap.achievements).toEqual([])
    expect(normalizeRecap(null, 2025).year).toBe(2025)
  })

  test('golfers without a username are left out; badges without a label too', () => {
    const recap = normalizeRecap({
      biggest_fan: { id: 'x', username: null, reactions: 3 },
      top_partner: { id: null, username: null, name: 'Dad', rounds: 2 },
      achievements: [{ type: 'broke_90', label: '💯 First time breaking 90', count: 2 }, { type: 'x' }, null],
      best_round: { total_score: null },
    })
    expect(recap.biggest_fan).toBeNull()
    expect(recap.top_partner).toEqual({ id: null, username: null, name: 'Dad', rounds: 2 })
    expect(recap.achievements).toEqual([{ type: 'broke_90', label: '💯 First time breaking 90', count: 2 }])
    expect(recap.best_round).toBeNull()
  })
})

describe('getYearRecap', () => {
  test('asks for the year and returns the normalized story', async () => {
    supabase.rpc.mockResolvedValue({ data: { year: 2026, rounds: 12, handicap: { start: 18.1, end: 15.0, change: -3.1 } }, error: null })
    const { data, error } = await recapService.getYearRecap(2026)
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_recap', { p_year: 2026 })
    expect(error).toBeNull()
    expect(data.rounds).toBe(12)
    expect(data.handicap.change).toBe(-3.1)
  })

  test('without a year the database picks it', async () => {
    supabase.rpc.mockResolvedValue({ data: { year: 2026, rounds: 0 }, error: null })
    await recapService.getYearRecap()
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_recap', {})
  })

  test('a database without the function yet: missing, and nothing logged', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: MISSING })
    const { data, error } = await recapService.getYearRecap(2026)
    expect(data).toBeNull()
    expect(error.missing).toBe(true)
    expect(console.error).not.toHaveBeenCalled()
  })

  test('other failures are errors, and never throw', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Sign in to see your year on Dogleg' } })
    expect((await recapService.getYearRecap(2026)).error).toMatchObject({ missing: false, code: '42501' })

    supabase.rpc.mockRejectedValue(new Error('offline'))
    expect((await recapService.getYearRecap(2026)).error).toMatchObject({ missing: false, message: 'offline' })

    supabase.rpc.mockResolvedValue({ data: null, error: null })
    expect((await recapService.getYearRecap(2026)).error.missing).toBe(false)
  })
})

describe('checkRecapReady (the Feed banner)', () => {
  test('ready only when the database answers with rounds in the year, and asked once', async () => {
    supabase.rpc.mockResolvedValue({ data: { year: 2026, rounds: 3 }, error: null })
    expect(await checkRecapReady('me', 2026)).toBe(true)
    expect(await checkRecapReady('me', 2026)).toBe(true)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_recap', { p_year: 2026 })
  })

  test('the SQL not pasted yet, or a year with no rounds: not ready', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: MISSING })
    expect(await checkRecapReady('me', 2026)).toBe(false)
    supabase.rpc.mockResolvedValueOnce({ data: { year: 2026, rounds: 0 }, error: null })
    expect(await checkRecapReady('someone-else', 2026)).toBe(false)
  })

  test('a failed request is not remembered: the next Feed asks again', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { code: '500', message: 'boom' } })
      .mockResolvedValueOnce({ data: { year: 2026, rounds: 3 }, error: null })
    expect(await checkRecapReady('me', 2026)).toBe(false)
    expect(await checkRecapReady('me', 2026)).toBe(true)
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
  })
})

describe('buildRecapShareText', () => {
  test('the headline numbers and the invite link', () => {
    const recap = normalizeRecap({
      year: 2026, rounds: 42, birdies: 23,
      best_round: { total_score: 79 }, handicap: { start: 16.2, end: 13.1, change: -3.1 },
    })
    expect(buildRecapShareText({ recap, inviteUrl: 'https://www.dogleg.io/join/alex' })).toBe(
      'My 2026 on Dogleg: 42 rounds, best round 79, 23 birdies, handicap down 3.1. Track your golf with me on Dogleg: https://www.dogleg.io/join/alex')
  })

  test('a handicap that went up is simply left out', () => {
    const recap = normalizeRecap({ year: 2026, rounds: 1, handicap: { start: 16.2, end: 17.0, change: 0.8 } })
    expect(buildRecapShareText({ recap, inviteUrl: null })).toBe(
      'My 2026 on Dogleg: 1 round. Track yours on Dogleg: https://www.dogleg.io')
  })
})
