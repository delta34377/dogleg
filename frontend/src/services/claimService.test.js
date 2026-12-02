import {
  claimService, CLAIM_TOKEN_PATTERN, cleanClaimToken, claimUrl, formatClaimDay, joinNames, teesText,
  shareLinkOnly, normalizePublicClaim, normalizeClaimLinks, normalizeClaimResult, claimErrorText,
  resetClaimServiceForTests, UNAVAILABLE_CLAIM, claimsKnownInstalled,
} from './claimService'
import { supabase } from './supabase'

// The claim links' calls and helpers (database/claim_links.sql). Every call
// resolves { data, error } and never throws; "missing" (the SQL isn't in
// yet) is remembered until the page reloads.

jest.mock('./supabase', () => ({
  supabase: { rpc: jest.fn(), auth: { updateUser: jest.fn() } },
}))

const TOKEN = 'k7fx9mqa2bcd'
const ROW = '11111111-1111-4111-8111-111111111111'
const ROUND = '22222222-2222-4222-8222-222222222222'
const MISSING = { code: 'PGRST202', message: 'Could not find the function public.get_public_claim' }

const okClaim = () => ({
  status: 'ok',
  kind: 'group',
  mutual_follow: true,
  round: { code: 'UM6QVL', place: 'Rancho Park', played_on: '2026-12-06', tee_name: ' Blue ', holes: 18, score_min: 18, score_max: 200 },
  poster: { username: 'mike', name: 'mike', avatar_url: 'https://x.supabase.co/a.jpg', score: 84 },
  slots: [{ row_id: ROW, name: 'Jake' }],
  claimed: ['sam_g'],
  viewer: null,
})

beforeEach(() => {
  resetClaimServiceForTests()
  supabase.rpc.mockReset()
  supabase.auth.updateUser.mockReset()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.clipboard
})

describe('helpers', () => {
  test('cleanClaimToken: 12 characters from the claim alphabet, trimmed and lower-cased', () => {
    expect(cleanClaimToken(TOKEN)).toBe(TOKEN)
    expect(cleanClaimToken(` ${TOKEN.toUpperCase()} `)).toBe(TOKEN)
    for (const bad of ['', 'k7fx9mqa2bc', 'k7fx9mqa2bcd1', 'k7fx9mqa2bc0', 'k7fx9mqa2bcl', 'k7fx9mqa2bco', 'k7fx9mqa2bci', 'k7fx9mqa2bc1', null, undefined, '../../etc']) {
      expect(cleanClaimToken(bad)).toBeNull()
    }
    expect(CLAIM_TOKEN_PATTERN.test(TOKEN)).toBe(true)
  })

  test("claimUrl: this site's /c/ link, or null for a bad token", () => {
    expect(claimUrl(TOKEN)).toBe(`${window.location.origin}/c/${TOKEN}`)
    expect(claimUrl('nope')).toBeNull()
  })

  test('formatClaimDay: the date part only, never shifted by the time zone', () => {
    expect(formatClaimDay('2026-12-06')).toBe('Sunday, Dec 6')
    expect(formatClaimDay('2026-12-06T23:59:00Z')).toBe('Sunday, Dec 6')
    expect(formatClaimDay('2026-01-01')).toBe('Thursday, Jan 1')
    expect(formatClaimDay('2026-02-31')).toBe('')
    expect(formatClaimDay('')).toBe('')
    expect(formatClaimDay(null)).toBe('')
  })

  test('joinNames and teesText', () => {
    expect(joinNames([])).toBe('')
    expect(joinNames(['Jake'])).toBe('Jake')
    expect(joinNames(['Jake', 'Dave'])).toBe('Jake and Dave')
    expect(joinNames(['Jake', 'Dave', 'Sam'])).toBe('Jake, Dave and Sam')
    expect(teesText('Blue')).toBe('Blue tees')
    expect(teesText('Blue Tees')).toBe('Blue Tees')
    expect(teesText('')).toBe('')
  })

  test("claimErrorText: the database's words only for its golfer-facing codes", () => {
    expect(claimErrorText({ code: 'P0002', message: 'Expired.' }, 'fallback')).toBe('Expired.')
    expect(claimErrorText({ code: '42501', message: 'Own round.' }, 'fallback')).toBe('Own round.')
    expect(claimErrorText({ code: '22023', message: 'Pick a username first' }, 'fallback')).toBe('Pick a username first')
    expect(claimErrorText({ code: '57014', message: 'canceling statement' }, 'fallback')).toBe('fallback')
    expect(claimErrorText(null, 'fallback')).toBe('fallback')
  })
})

describe('shareLinkOnly: the link and nothing else', () => {
  const URL_TO_SHARE = `https://www.dogleg.io/c/${TOKEN}`

  test('the share sheet gets exactly { url } (no title, no message)', async () => {
    navigator.share = jest.fn().mockResolvedValue(undefined)
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('share')
    expect(navigator.share).toHaveBeenCalledTimes(1)
    expect(navigator.share.mock.calls[0][0]).toStrictEqual({ url: URL_TO_SHARE })
  })

  test('closing the share sheet is "cancelled" (nothing copied)', async () => {
    navigator.share = jest.fn().mockRejectedValue(Object.assign(new Error('closed'), { name: 'AbortError' }))
    const writeText = jest.fn()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('cancelled')
    expect(writeText).not.toHaveBeenCalled()
  })

  test('no share sheet (or it fails): the link alone is copied', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('copy')
    expect(writeText).toHaveBeenCalledWith(URL_TO_SHARE)

    navigator.share = jest.fn().mockRejectedValue(new Error('NotAllowedError'))
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('copy')
    expect(writeText).toHaveBeenLastCalledWith(URL_TO_SHARE)
  })

  test('no clipboard either: "manual" (shown to copy by hand)', async () => {
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('manual')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) }, configurable: true })
    await expect(shareLinkOnly(URL_TO_SHARE)).resolves.toBe('manual')
    await expect(shareLinkOnly(null)).resolves.toBe('manual')
  })
})

describe('normalizing what the database sends', () => {
  test('an ok reply is checked and tidied', () => {
    const data = normalizePublicClaim(okClaim())
    expect(data).toEqual({
      status: 'ok',
      kind: 'group',
      mutual_follow: true,
      round: { code: 'UM6QVL', place: 'Rancho Park', played_on: '2026-12-06', tee_name: 'Blue', holes: 18, score_min: 18, score_max: 200 },
      poster: { username: 'mike', name: 'mike', avatar_url: 'https://x.supabase.co/a.jpg', score: 84 },
      slots: [{ row_id: ROW, name: 'Jake' }],
      claimed: ['sam_g'],
      viewer: null,
    })
  })

  test('anything that is not a complete ok reply reads as unavailable', () => {
    for (const reply of [null, 'ok', { status: 'unavailable' }, { status: 'ok' }, { ...okClaim(), kind: 'x' },
      { ...okClaim(), poster: { username: '<script>' } }, { ...okClaim(), round: null }]) {
      expect(normalizePublicClaim(reply)).toBe(UNAVAILABLE_CLAIM)
    }
  })

  test('odd pieces are dropped, and score limits fall back to the hole count', () => {
    const reply = okClaim()
    reply.round = { holes: 9, score_min: 'x', played_on: 'soon', code: 'a b' }
    reply.poster.avatar_url = 'http://insecure.example/a.jpg'
    reply.poster.score = 'eighty'
    reply.slots = [{ row_id: 'nope', name: 'X' }, { row_id: ROW, name: '  ' }, null]
    reply.claimed = ['ok_name', '<b>', 42]
    reply.viewer = { is_poster: 'yes', on_round: true }
    reply.mutual_follow = false
    const data = normalizePublicClaim(reply)
    expect(data.round).toEqual({ code: null, place: null, played_on: null, tee_name: null, holes: 9, score_min: 9, score_max: 120 })
    expect(data.poster.avatar_url).toBeNull()
    expect(data.poster.score).toBeNull()
    expect(data.slots).toEqual([])
    expect(data.claimed).toEqual(['ok_name'])
    expect(data.viewer).toEqual({ is_poster: false, on_round: true })
    expect(data.mutual_follow).toBe(false)
  })

  test('claim links: rows checked; nothing when not eligible', () => {
    expect(normalizeClaimLinks({
      eligible: true, reason: null, group_token: TOKEN, group_opened: true,
      rows: [
        { row_id: ROW, name: 'Jake', token: 'abcdefghjkmn', opened: false, claimed_username: null, removed: false },
        { row_id: ROW, name: null, token: 'pqrstuvwxyz2', opened: true, claimed_username: 'jake_g', removed: false },
        { row_id: null, name: 'dave', token: null, opened: true, claimed_username: null, removed: true },
        { row_id: ROW, name: null, token: null, claimed_username: null },
      ],
    })).toEqual({
      eligible: true, reason: null, group_token: TOKEN, group_opened: true,
      rows: [
        { row_id: ROW, name: 'Jake', token: 'abcdefghjkmn', opened: false, claimed_username: null, removed: false },
        { row_id: ROW, name: null, token: 'pqrstuvwxyz2', opened: true, claimed_username: 'jake_g', removed: false },
        { row_id: null, name: 'dave', token: null, opened: true, claimed_username: null, removed: true },
      ],
    })
    expect(normalizeClaimLinks({ eligible: false, reason: 'private', group_token: TOKEN, rows: [{ name: 'Jake' }] }))
      .toEqual({ eligible: false, reason: 'private', group_token: null, group_opened: false, rows: [] })
    expect(normalizeClaimLinks(null).reason).toBe('unavailable')
  })

  test('claim results', () => {
    expect(normalizeClaimResult({ status: 'claimed', already: false, round_id: ROUND, code: 'UM6QVL', poster: { username: 'mike', name: 'mike' }, new_account: true, referral: true }))
      .toMatchObject({ status: 'claimed', round_id: ROUND, new_account: true, score: null })
    expect(normalizeClaimResult({ status: 'surprise' }).status).toBe('unavailable')
    expect(normalizeClaimResult({ status: 'claimed', score: 91 }).score).toBe(91)
    expect(normalizeClaimResult({ status: 'claimed', score: 500 }).score).toBeNull()
    expect(normalizeClaimResult({ status: 'already_claimed', claimed_username: 'jake_g' }).claimed_username).toBe('jake_g')
  })
})

describe('calls', () => {
  test('getPublicClaim sends the token and whether this counts as an open', async () => {
    supabase.rpc.mockResolvedValue({ data: okClaim(), error: null })
    const { data, error } = await claimService.getPublicClaim(TOKEN.toUpperCase(), { countOpen: true })
    expect(error).toBeNull()
    expect(data.kind).toBe('group')
    expect(supabase.rpc).toHaveBeenCalledWith('get_public_claim', { p_token: TOKEN, p_count_open: true })

    await claimService.getPublicClaim(TOKEN)
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_public_claim', { p_token: TOKEN, p_count_open: false })
  })

  test('a token that cannot be one is unavailable without asking the database', async () => {
    const { data, error } = await claimService.getPublicClaim('<script>')
    expect(data).toEqual({ status: 'unavailable' })
    expect(error).toBeNull()
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  test('missing functions are remembered until the page reloads', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: MISSING })
    const first = await claimService.getPublicClaim(TOKEN)
    expect(first.error.missing).toBe(true)
    const second = await claimService.getMyClaimLinks(ROUND)
    expect(second.error.missing).toBe(true)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    await expect(claimService.claimsInstalled()).resolves.toBe(false)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test('a missing table (42P01, PGRST205) or a 404 counts as missing too', async () => {
    for (const error of [{ code: '42P01', message: 'relation does not exist' }, { code: 'PGRST205', message: 'x' }, { status: 404, message: 'Not found' }, { code: '42883', message: 'x' }]) {
      resetClaimServiceForTests()
      supabase.rpc.mockResolvedValueOnce({ data: null, error })
      const { error: described } = await claimService.getMyClaimLinks(ROUND)
      expect(described.missing).toBe(true)
    }
  })

  test('a failed request is not "missing", and a throw is caught', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    const { error } = await claimService.claimSpot(TOKEN, ROW)
    expect(error).toMatchObject({ code: '57014', missing: false })
    supabase.rpc.mockRejectedValueOnce(new Error('offline'))
    const thrown = await claimService.claimSpot(TOKEN, ROW)
    expect(thrown.error.missing).toBe(false)
    expect(thrown.data).toBeNull()
  })

  test('the other calls send the right arguments', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'claimed', round_id: ROUND }, error: null })
    await claimService.claimSpot(TOKEN, ROW)
    expect(supabase.rpc).toHaveBeenLastCalledWith('claim_partner_spot', { p_token: TOKEN, p_row_id: ROW })
    await claimService.claimSignupClaim()
    expect(supabase.rpc).toHaveBeenLastCalledWith('claim_signup_claim', undefined)
    supabase.rpc.mockResolvedValue({ data: { status: 'removed' }, error: null })
    await expect(claimService.removeName(TOKEN, ROW)).resolves.toEqual({ data: { status: 'removed' }, error: null })
    expect(supabase.rpc).toHaveBeenLastCalledWith('remove_partner_name', { p_token: TOKEN, p_row_id: ROW })
    supabase.rpc.mockResolvedValue({ data: { eligible: false, reason: 'old' }, error: null })
    await claimService.getMyClaimLinks(ROUND)
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_my_claim_links', { p_round_id: ROUND })
  })

  test('bad arguments never reach the database', async () => {
    const claim = await claimService.claimSpot('bad', ROW)
    expect(claim.error.code).toBe('P0002')
    await expect(claimService.removeName(TOKEN, 'nope')).resolves.toEqual({ data: { status: 'unavailable' }, error: null })
    const links = await claimService.getMyClaimLinks('nope')
    expect(links.error.code).toBe('22023')
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  test('claimsInstalled asks once per page load, and asks again after a failed request', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    await expect(claimService.claimsInstalled()).resolves.toBe(false)
    supabase.rpc.mockResolvedValue({ data: { status: 'unavailable' }, error: null })
    await expect(claimService.claimsInstalled()).resolves.toBe(true)
    await expect(claimService.claimsInstalled()).resolves.toBe(true)
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_public_claim', { p_token: '' })
  })

  test('claimsKnownInstalled: what this page load knows, without asking (null, then true or false)', async () => {
    expect(claimsKnownInstalled()).toBeNull()
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    await claimService.getMyClaimLinks(ROUND)
    expect(claimsKnownInstalled()).toBeNull()
    supabase.rpc.mockResolvedValueOnce({ data: { eligible: false, reason: 'old' }, error: null })
    await claimService.getMyClaimLinks(ROUND)
    expect(claimsKnownInstalled()).toBe(true)

    resetClaimServiceForTests()
    expect(claimsKnownInstalled()).toBeNull()
    supabase.rpc.mockResolvedValueOnce({ data: null, error: MISSING })
    await claimService.claimsInstalled()
    expect(claimsKnownInstalled()).toBe(false)
  })

  test('forgetSignupClaim removes pending_claim from the sign-up details and never throws', async () => {
    supabase.auth.updateUser.mockResolvedValue({ error: null })
    await expect(claimService.forgetSignupClaim()).resolves.toEqual({ error: null })
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { pending_claim: null } })
    supabase.auth.updateUser.mockRejectedValue(new Error('offline'))
    await expect(claimService.forgetSignupClaim()).resolves.toEqual({ error: expect.any(Error) })
  })
})
