import { getYearWrap, browserTimeZone, normalizeWrap } from './wrapService'
import { normalizeWrap as engineNormalizeWrap } from './normalizeWrap'
import { PERSONAS } from './__fixtures__/personas'
import { supabase } from '../services/supabase'
import { reportError } from '../utils/monitoring'

// getYearWrap: get_year_wrap first, the v1 get_year_recap when it isn't
// there or fails (the lite film), and never a dead end for a golfer whose
// v1 year works. normalizeWrap's own cases are in normalizeWrap.test.js.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('../utils/monitoring', () => ({ reportError: jest.fn() }))

const V1 = { year: 2026, complete: false, rounds: 3, holes: 54, strokes: 270, courses: 2, handicap: { start: 18, end: 17, change: -1 } }
const MISSING_WRAP = { code: 'PGRST202', message: 'Could not find the function public.get_year_wrap(p_tz, p_year)' }
const MISSING_V1 = { code: 'PGRST202', message: 'Could not find the function public.get_year_recap(p_year)' }

// rpc answers by function name
function answer({ wrap, v1 = { data: V1, error: null } }) {
  supabase.rpc.mockImplementation((name) => {
    const a = name === 'get_year_wrap' ? wrap : v1
    if (a instanceof Error) return Promise.reject(a)
    return Promise.resolve(a)
  })
}

const calledNames = () => supabase.rpc.mock.calls.map(([name]) => name)

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe('the time zone', () => {
  test('is passed as p_tz', async () => {
    answer({ wrap: { data: PERSONAS.typical.raw, error: null } })
    await getYearWrap(2026)
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_wrap', { p_year: 2026, p_tz: 'America/Los_Angeles' })
    expect(browserTimeZone()).toBe('America/Los_Angeles')
  })

  test('is left out when Intl throws', async () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => { throw new Error('no Intl') })
    expect(browserTimeZone()).toBeNull()
    answer({ wrap: { data: PERSONAS.typical.raw, error: null } })
    await getYearWrap(2026)
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_wrap', { p_year: 2026 })
  })
})

describe('a v2 answer', () => {
  test('gives the v1 recap and the normalized wrap', async () => {
    answer({ wrap: { data: PERSONAS.typical.raw, error: null } })
    const { data, error } = await getYearWrap(2026)
    expect(error).toBeNull()
    expect(data.source).toBe('v2')
    expect(data.fallback).toBeUndefined()
    expect(data.recap.year).toBe(2026)
    expect(data.recap.rounds).toBe(PERSONAS.typical.raw.rounds)
    expect(data.wrap).toEqual(engineNormalizeWrap(PERSONAS.typical.raw.wrap))
    expect(data.wrap.rounds.length).toBeGreaterThan(0)
    expect(calledNames()).toEqual(['get_year_wrap'])
    expect(reportError).not.toHaveBeenCalled()
  })

  test('whose wrap is garbage: the lite film (wrap null), reported once', async () => {
    answer({ wrap: { data: { ...V1, wrap: { version: 'two', rounds: 'many' } }, error: null } })
    const { data, error } = await getYearWrap(2026)
    expect(error).toBeNull()
    expect(data).toMatchObject({ wrap: null, source: 'v2', fallback: 'bad_wrap' })
    expect(data.recap.rounds).toBe(3)
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reportError.mock.calls[0][0].message).toBe('year wrap: bad wrap')
    expect(calledNames()).toEqual(['get_year_wrap'])
  })

  test('without a wrap at all: the lite film, reported once', async () => {
    answer({ wrap: { data: V1, error: null } })
    const { data } = await getYearWrap(2026)
    expect(data.wrap).toBeNull()
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  test('whose rounds all dropped while v1 counts rounds: the lite film, reported once', async () => {
    const raw = { ...V1, wrap: { ...PERSONAS.typical.raw.wrap, rounds: [{ id: '', on: 'soon', score: 4 }] } }
    answer({ wrap: { data: raw, error: null } })
    const { data } = await getYearWrap(2026)
    expect(data.wrap).toBeNull()
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  test('a year with no rounds keeps its (empty) wrap', async () => {
    const raw = { year: 2026, rounds: 0, wrap: { ...PERSONAS.typical.raw.wrap, rounds: [], rounds_total: 0 } }
    answer({ wrap: { data: raw, error: null } })
    const { data } = await getYearWrap(2026)
    expect(data.wrap).not.toBeNull()
    expect(data.recap.rounds).toBe(0)
    expect(reportError).not.toHaveBeenCalled()
  })
})

describe('when get_year_wrap is not there or fails', () => {
  test('missing (PGRST202): the v1 recap, the lite film, nothing reported', async () => {
    answer({ wrap: { data: null, error: MISSING_WRAP } })
    const { data, error } = await getYearWrap(2026)
    expect(error).toBeNull()
    expect(data).toMatchObject({ wrap: null, source: 'v1', fallback: 'PGRST202' })
    expect(data.recap.rounds).toBe(3)
    expect(calledNames()).toEqual(['get_year_wrap', 'get_year_recap'])
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_year_recap', { p_year: 2026 })
    expect(reportError).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
  })

  test.each([
    ['42703 (a column drifted)', { code: '42703', message: 'column "x" does not exist' }, '42703'],
    ['22P02', { code: '22P02', message: 'invalid input syntax' }, '22P02'],
    ['a 500', { code: '500', message: 'boom', status: 500 }, '500'],
  ])('%s: the v1 recap (not "Couldn\'t load"), reported once', async (_, err, code) => {
    answer({ wrap: { data: null, error: err } })
    const { data, error } = await getYearWrap(2026)
    expect(error).toBeNull()
    expect(data).toMatchObject({ wrap: null, source: 'v1', fallback: code })
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reportError.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(reportError.mock.calls[0][0].code).toBe(code)
  })

  test('a network error (the request itself throws): the v1 recap, fallback "network", not reported (no Sentry noise from bad networks)', async () => {
    answer({ wrap: new TypeError('Failed to fetch') })
    const { data, error } = await getYearWrap(2026)
    expect(error).toBeNull()
    expect(data).toMatchObject({ wrap: null, source: 'v1', fallback: 'network' })
    expect(reportError).not.toHaveBeenCalled()
  })

  test('an empty answer: the v1 recap, reported once', async () => {
    answer({ wrap: { data: null, error: null } })
    const { data } = await getYearWrap(2026)
    expect(data).toMatchObject({ wrap: null, source: 'v1' })
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['42501', { code: '42501', message: 'permission denied' }],
    ['PGRST301', { code: 'PGRST301', message: 'JWT expired' }],
    ['HTTP 401', { code: null, message: 'Unauthorized', status: 401 }],
  ])('signed out (%s): an error, no fallback, nothing reported', async (_, err) => {
    answer({ wrap: { data: null, error: err } })
    const { data, error } = await getYearWrap(2026)
    expect(data).toBeNull()
    expect(error).toMatchObject({ missing: false, message: err.message })
    expect(calledNames()).toEqual(['get_year_wrap'])
    expect(reportError).not.toHaveBeenCalled()
  })

  test('both missing: missing (the "almost ready" card)', async () => {
    answer({ wrap: { data: null, error: MISSING_WRAP }, v1: { data: null, error: MISSING_V1 } })
    const { data, error } = await getYearWrap(2026)
    expect(data).toBeNull()
    expect(error).toMatchObject({ missing: true, code: 'PGRST202' })
    expect(reportError).not.toHaveBeenCalled()
  })

  test('get_year_wrap failing and get_year_recap missing: an error, not "almost ready"', async () => {
    answer({ wrap: { data: null, error: { code: '42703', message: 'drift' } }, v1: { data: null, error: MISSING_V1 } })
    const { data, error } = await getYearWrap(2026)
    expect(data).toBeNull()
    expect(error.missing).toBe(false)
  })

  test('both failing: the v1 error (Retry)', async () => {
    answer({ wrap: { data: null, error: { code: '500', message: 'boom' } }, v1: { data: null, error: { code: '500', message: 'boom again' } } })
    const { data, error } = await getYearWrap(2026)
    expect(data).toBeNull()
    expect(error).toMatchObject({ missing: false, message: 'boom again' })
  })
})

test('re-exports the engine\'s normalizeWrap', () => {
  expect(normalizeWrap).toBe(engineNormalizeWrap)
  expect(normalizeWrap(null)).toBeNull()
  expect(normalizeWrap({ version: 1 })).toBeNull()
})
