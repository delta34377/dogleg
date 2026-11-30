import { checkHandicapPage, isHandicapPageReady, resetHandicapServiceForTests } from './handicapService'
import { supabase } from './supabase'

jest.mock('./supabase', () => ({ supabase: { rpc: jest.fn() } }))

beforeEach(() => {
  resetHandicapServiceForTests()
  supabase.rpc.mockReset()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('in: "ready", asked once per page load with an empty list (which saves nothing)', async () => {
  supabase.rpc.mockResolvedValue({ data: { ok: false, error: 'no_rounds' }, error: null })
  expect(await checkHandicapPage()).toBe('ready')
  expect(await isHandicapPageReady()).toBe(true)
  expect(supabase.rpc).toHaveBeenCalledTimes(1)
  expect(supabase.rpc).toHaveBeenCalledWith('get_handicap_estimate', { p_rounds: [] })
})

test('the database says the function is missing: "missing" (the calculator shows "coming soon")', async () => {
  supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
  expect(await checkHandicapPage()).toBe('missing')
  expect(await isHandicapPageReady()).toBe(false)
  expect(supabase.rpc).toHaveBeenCalledTimes(1)
})

test('offline or a server error: "unreachable", not "missing", and asked again next time', async () => {
  supabase.rpc
    .mockResolvedValueOnce({ data: null, error: { code: '503', message: 'Service Unavailable' } })
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue({ data: { ok: false, error: 'no_rounds' }, error: null })
  expect(await checkHandicapPage()).toBe('unreachable')
  // the entry points to "Add your recent rounds" stay hidden while we can't tell
  expect(await isHandicapPageReady()).toBe(false)
  expect(await checkHandicapPage()).toBe('ready')
  expect(supabase.rpc).toHaveBeenCalledTimes(3)
})
