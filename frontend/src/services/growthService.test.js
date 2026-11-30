import { growthService, isMissingFunction, subscribersToCsv, unsubscribesToCsv } from './growthService'
import { supabase } from './supabase'

jest.mock('./supabase', () => {
  const maybeSingle = jest.fn()
  const eq = jest.fn(() => ({ maybeSingle }))
  const select = jest.fn(() => ({ eq }))
  return {
    supabase: {
      rpc: jest.fn(),
      auth: { updateUser: jest.fn() },
      from: jest.fn(() => ({ select })),
      __query: { select, eq, maybeSingle },
    },
  }
})

const MISSING = { code: 'PGRST202', message: 'Could not find the function public.get_starter_follows' }

beforeEach(() => {
  // (CRA resets mock implementations before every test)
  const q = supabase.__query
  q.eq.mockImplementation(() => ({ maybeSingle: q.maybeSingle }))
  q.select.mockImplementation(() => ({ eq: q.eq }))
  supabase.from.mockImplementation(() => ({ select: q.select }))
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
})

describe('isMissingFunction', () => {
  test.each([
    [{ code: 'PGRST202' }, true],
    [{ code: '42883' }, true],
    [{ status: 404 }, true],
    [{ message: 'function public.x() does not exist' }, true],
    [{ code: '42501', message: 'permission denied' }, false],
    [null, false],
  ])('%j -> %s', (error, expected) => {
    expect(isMissingFunction(error)).toBe(expected)
  })
})

describe('newsletter', () => {
  test('setNewsletterOptIn sends a known source, and only true/false', async () => {
    supabase.rpc.mockResolvedValue({ data: { newsletter: true }, error: null })
    await growthService.setNewsletterOptIn(true, 'onboarding')
    expect(supabase.rpc).toHaveBeenLastCalledWith('set_newsletter_opt_in', { p_opt_in: true, p_source: 'onboarding' })
    await growthService.setNewsletterOptIn('yes', 'made-up')
    expect(supabase.rpc).toHaveBeenLastCalledWith('set_newsletter_opt_in', { p_opt_in: false, p_source: 'settings' })
  })

  test('getNewsletterPreference: a saved choice, no choice, and an older database', async () => {
    supabase.__query.maybeSingle.mockResolvedValueOnce({ data: { newsletter: true, newsletter_opted_in_at: '2026-11-01' }, error: null })
    expect(await growthService.getNewsletterPreference('me')).toEqual({ data: { newsletter: true, opted_in_at: '2026-11-01' }, error: null })
    expect(supabase.from).toHaveBeenCalledWith('email_preferences')
    expect(supabase.__query.eq).toHaveBeenCalledWith('user_id', 'me')

    supabase.__query.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
    expect((await growthService.getNewsletterPreference('me')).data).toBeNull()

    supabase.__query.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: '42P01', message: 'relation does not exist' } })
    const { error } = await growthService.getNewsletterPreference('me')
    expect(error.missing).toBe(true)
    expect(console.error).not.toHaveBeenCalled()
  })

  test('no user, no query', async () => {
    expect(await growthService.getNewsletterPreference(null)).toEqual({ data: null, error: null })
    expect(supabase.from).not.toHaveBeenCalledWith('nothing')
  })
})

describe('getStarterFollows', () => {
  test('sends the location only when it is a real pair of numbers', async () => {
    supabase.rpc.mockResolvedValue({ data: [], error: null })
    await growthService.getStarterFollows({ lat: 30.2, lng: -97.7, limit: 12 })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_starter_follows', { p_limit: 12, p_lat: 30.2, p_lng: -97.7 })
    await growthService.getStarterFollows({ lat: NaN, lng: -97.7 })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_starter_follows', { p_limit: 20 })
  })

  test('drops rows without an id or username', async () => {
    supabase.rpc.mockResolvedValue({ data: [{ id: 'a', username: 'al' }, { id: 'b' }, null], error: null })
    expect((await growthService.getStarterFollows()).data).toEqual([{ id: 'a', username: 'al' }])
  })

  test('an older database: empty list, error.missing, nothing logged', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: MISSING })
    const { data, error } = await growthService.getStarterFollows()
    expect(data).toEqual([])
    expect(error.missing).toBe(true)
    expect(error.message).toMatch(/Could not find/)
    expect(console.error).not.toHaveBeenCalled()
  })

  test('a thrown error never escapes', async () => {
    supabase.rpc.mockRejectedValue(new Error('offline'))
    const { data, error } = await growthService.getStarterFollows()
    expect(data).toEqual([])
    expect(error).toMatchObject({ message: 'offline', missing: false })
  })
})

describe('invites', () => {
  test('acceptInvite passes the username through', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'followed' }, error: null })
    expect(await growthService.acceptInvite('alex')).toEqual({ data: { status: 'followed' }, error: null })
    expect(supabase.rpc).toHaveBeenCalledWith('accept_invite', { p_inviter_username: 'alex' })
  })

  test('acceptInvite with a channel calls the two-part version', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'followed' }, error: null })
    await growthService.acceptInvite('alex', 'recap')
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith('accept_invite', { p_inviter_username: 'alex', p_channel: 'recap' })
  })

  test('acceptInvite: a channel that is not allowed is not sent', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'followed' }, error: null })
    await growthService.acceptInvite('alex', 'tiktok')
    expect(supabase.rpc).toHaveBeenCalledWith('accept_invite', { p_inviter_username: 'alex' })
  })

  test('acceptInvite: before growth_tracking.sql, the old version records the invite (quietly)', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.accept_invite(p_channel, p_inviter_username)' } })
      .mockResolvedValueOnce({ data: { status: 'followed' }, error: null })
    expect(await growthService.acceptInvite('alex', 'share')).toEqual({ data: { status: 'followed' }, error: null })
    expect(supabase.rpc).toHaveBeenNthCalledWith(2, 'accept_invite', { p_inviter_username: 'alex' })
    expect(console.error).not.toHaveBeenCalled()
  })

  test('acceptInvite: a real failure of the two-part version is not retried as the old one', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'This account cannot follow anyone' } })
    const { error } = await growthService.acceptInvite('alex', 'share')
    expect(error).toMatchObject({ code: '42501', missing: false })
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test('claimSignupInvite and recordSignupAttribution call their functions', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'none' }, error: null })
    expect(await growthService.claimSignupInvite()).toEqual({ data: { status: 'none' }, error: null })
    expect(supabase.rpc).toHaveBeenLastCalledWith('claim_signup_invite', undefined)
    const record = { utm_source: 'reddit', eu_limited: false }
    await growthService.recordSignupAttribution(record)
    expect(supabase.rpc).toHaveBeenLastCalledWith('record_signup_attribution', { p_record: record })
  })

  test('claimSignupInvite and recordSignupAttribution: not installed yet means missing, quietly', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: MISSING })
    expect((await growthService.claimSignupInvite()).error.missing).toBe(true)
    expect((await growthService.recordSignupAttribution({})).error.missing).toBe(true)
    expect(console.error).not.toHaveBeenCalled()
  })

  test('forgetSignupFirstVisit removes only first_visit from the sign-up details, and never throws', async () => {
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null })
    expect(await growthService.forgetSignupFirstVisit()).toEqual({ error: null })
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { first_visit: null } })

    supabase.auth.updateUser.mockResolvedValue({ data: null, error: { message: 'offline' } })
    expect((await growthService.forgetSignupFirstVisit()).error).toEqual({ message: 'offline' })
    supabase.auth.updateUser.mockRejectedValue(new Error('network'))
    expect((await growthService.forgetSignupFirstVisit()).error).toBeInstanceOf(Error)
  })

  test('getReferralStats: own (no argument) and someone else', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { count: 2, recent: [{ username: 'x' }] }, error: null })
    expect((await growthService.getReferralStats()).data).toEqual({ count: 2, recent: [{ username: 'x' }] })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_referral_stats', {})
    supabase.rpc.mockResolvedValueOnce({ data: { count: 'junk' }, error: null })
    expect((await growthService.getReferralStats('u1')).data).toEqual({ count: 0, recent: [] })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_referral_stats', { p_user_id: 'u1' })
  })
})

describe('admin', () => {
  test('setFeaturedGolfers cleans up the names', async () => {
    supabase.rpc.mockResolvedValue({ data: { featured: [{ username: 'a' }], not_found: ['zz'] }, error: null })
    const { data } = await growthService.setFeaturedGolfers(['@a', ' ', 'zz', null])
    expect(supabase.rpc).toHaveBeenCalledWith('set_featured_golfers_admin', { p_usernames: ['a', 'zz'] })
    expect(data).toEqual({ featured: [{ username: 'a' }], notFound: ['zz'] })
  })
})

describe('subscribersToCsv', () => {
  test('email first, quoted where needed, formulas defused, and no full names', () => {
    const csv = subscribersToCsv([
      { email: 'a@x.test', username: 'al', full_name: 'Al Ace', subscribed_at: '2026-11-01T00:00:00Z', source: 'sign,up "x"', email_confirmed: true },
      { email: 'b@x.test', username: 'bo', full_name: 'Bo', subscribed_at: null, source: '=HYPERLINK("evil")', email_confirmed: false },
      { username: 'no_email' },
    ])
    expect(csv.split('\r\n')).toEqual([
      'email,username,subscribed_at,source,email_confirmed',
      'a@x.test,al,2026-11-01T00:00:00Z,"sign,up ""x""",true',
      `b@x.test,bo,,"'=HYPERLINK(""evil"")",false`,
      '',
    ])
    // The Privacy Policy says the email service gets emails and usernames
    expect(csv).not.toMatch(/Al Ace|full_name/)
  })
})

describe('newsletter opt-outs (to upload as unsubscribes)', () => {
  test('getNewsletterUnsubscribes: just the email and when they switched it off', async () => {
    supabase.rpc.mockResolvedValue({
      data: [
        { email: 'a@x.test', username: 'al', opted_out_at: '2026-12-01T00:00:00Z' },
        { email: 'b@x.test', newsletter_opted_out_at: '2026-12-02T00:00:00Z' },
        { username: 'no_email' },
      ],
      error: null,
    })
    const { data, error } = await growthService.getNewsletterUnsubscribes()
    expect(supabase.rpc).toHaveBeenCalledWith('get_newsletter_optouts_admin', undefined)
    expect(error).toBeNull()
    expect(data).toEqual([
      { email: 'a@x.test', opted_out_at: '2026-12-01T00:00:00Z' },
      { email: 'b@x.test', opted_out_at: '2026-12-02T00:00:00Z' },
    ])
    expect(unsubscribesToCsv(data).split('\r\n')).toEqual([
      'email,opted_out_at',
      'a@x.test,2026-12-01T00:00:00Z',
      'b@x.test,2026-12-02T00:00:00Z',
      '',
    ])
  })

  test('an older database: an empty list and error.missing', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    const { data, error } = await growthService.getNewsletterUnsubscribes()
    expect(data).toEqual([])
    expect(error.missing).toBe(true)
  })
})
