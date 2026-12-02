import {
  FIRST_VISIT_KEY,
  ATTRIBUTION_MAX_ACCOUNT_AGE_MS,
  buildFirstVisitRecord,
  limitFirstVisitRecord,
  cleanFirstVisitRecord,
  referrerHostOf,
  sourceOf,
  captureFirstVisit,
  readFirstVisit,
  firstVisitForSignup,
  markFirstVisitSent,
  limitSavedFirstVisit,
  fetchIsLimitedRegion,
  signupTrackingMetadata,
  sendSignupAttribution,
  resetFirstVisitForTests,
  firstVisitSentKey,
  SIGNUP_CLOCK_GRACE_MS,
} from './firstVisit'
import { ANALYTICS_OPTOUT_KEY } from './analyticsConsent'
import { storePendingInvite } from './invite'
import { storePendingClaim } from './pendingClaim'
import { storePendingAction } from './pendingAction'
import { setClaimsInstalled } from './claimsInstalled'

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0)
const DAY = 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000
const SITE = 'https://www.dogleg.io'

// What the browser would hold after a capture
const stored = () => JSON.parse(localStorage.getItem(FIRST_VISIT_KEY))

// Capture as if outside the EEA (or inside it: isLimitedRegion true)
const capture = (href, { referrer = '', limited = false, now = NOW } = {}) =>
  captureFirstVisit({ href, referrer, now, isLimitedRegion: () => Promise.resolve(limited) })

const FRIEND_ONLY_KEYS = ['channel', 'eu_limited', 'inviter', 'source', 'via_round_code']

beforeEach(() => {
  localStorage.clear()
  resetFirstVisitForTests()
})

afterEach(() => {
  jest.restoreAllMocks()
  delete global.fetch
})

describe('the record built from the first address', () => {
  test('campaign tags, trimmed and cut to 100 characters', () => {
    const record = buildFirstVisitRecord({
      href: `${SITE}/?utm_source=%20newsletter%20&utm_medium=email&utm_campaign=${'x'.repeat(300)}&utm_term=golf+app&utm_content=b%0A`,
    })
    expect(record).toMatchObject({
      utm_source: 'newsletter',
      utm_medium: 'email',
      utm_term: 'golf app',
      utm_content: 'b',
      source: 'campaign',
      eu_limited: false,
    })
    expect(record.utm_campaign).toHaveLength(100)
  })

  test('a Google ad click is only yes or no: the id is never kept', () => {
    for (const key of ['gclid', 'gbraid', 'wbraid']) {
      const record = buildFirstVisitRecord({ href: `${SITE}/?${key}=Cj0KCQiA-secret-click-id&utm_source=google` })
      expect(record.ad_click).toBe(true)
      expect(record.source).toBe('ad')
      expect(JSON.stringify(record)).not.toMatch(/Cj0KCQiA|secret-click-id|gclid|gbraid|wbraid/)
    }
    expect(buildFirstVisitRecord({ href: `${SITE}/?gclid=` }).ad_click).toBe(false)
    expect(buildFirstVisitRecord({ href: `${SITE}/` }).ad_click).toBe(false)
  })

  test('the handicap calculator\'s ads: the landing page is recorded as /handicap (no query), with the ad click', () => {
    const record = buildFirstVisitRecord({
      href: `${SITE}/handicap?gclid=Cj0KCQiA-secret&utm_source=google&utm_medium=cpc&utm_term=handicap+calculator`,
    })
    expect(record).toMatchObject({ landing_path: '/handicap', ad_click: true, utm_term: 'handicap calculator', source: 'ad' })
    expect(JSON.stringify(record)).not.toMatch(/secret/)
  })

  test('the referring website: its name only, never the page or query', () => {
    const record = buildFirstVisitRecord({
      href: `${SITE}/`,
      referrer: 'https://www.reddit.com/r/golf/comments/abc/my_handicap?utm=1#top',
    })
    expect(record.referrer_host).toBe('www.reddit.com')
    expect(record.source).toBe('website')
    expect(JSON.stringify(record)).not.toMatch(/r\/golf|comments|my_handicap/)
  })

  test('our own sites, the page itself and the sign-in service are not "another website"', () => {
    expect(referrerHostOf('https://www.dogleg.io/feed', 'localhost')).toBeNull()
    expect(referrerHostOf('https://dogleg.io/', 'localhost')).toBeNull()
    expect(referrerHostOf('https://preview-abc.vercel.app/x', 'preview-abc.vercel.app')).toBeNull()
    // (the Supabase project's own address; .env.test points it at localhost)
    expect(referrerHostOf(`${process.env.REACT_APP_SUPABASE_URL}/auth/v1/verify?token=x`, 'www.dogleg.io')).toBeNull()
    expect(referrerHostOf('not a url', 'www.dogleg.io')).toBeNull()
    expect(referrerHostOf('', 'www.dogleg.io')).toBeNull()
    expect(referrerHostOf('https://L.Instagram.com/?u=x', 'www.dogleg.io')).toBe('l.instagram.com')
  })

  test('the landing page: the path only, never the query string', () => {
    const record = buildFirstVisitRecord({ href: `${SITE}/courses/abc-123?utm_source=x&email=me%40example.com#frag` })
    expect(record.landing_path).toBe('/courses/abc-123')
    expect(JSON.stringify(record)).not.toMatch(/example\.com|frag/)
  })

  test('nothing at all: direct', () => {
    const record = buildFirstVisitRecord({ href: `${SITE}/` })
    expect(record).toEqual({
      utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null,
      ad_click: false, referrer_host: null, landing_path: '/',
      inviter: null, channel: null, via_round_code: null,
      eu_limited: false, source: 'direct',
    })
  })

  test('friend tags from an invite link (/join and the short /j path)', () => {
    expect(buildFirstVisitRecord({ href: `${SITE}/join/alex_fairway?ch=recap` }))
      .toMatchObject({ inviter: 'alex_fairway', channel: 'recap', via_round_code: null, source: 'invite' })
    expect(buildFirstVisitRecord({ href: `${SITE}/join/alex_fairway?ch=tiktok` }))
      .toMatchObject({ inviter: 'alex_fairway', channel: null })
    expect(buildFirstVisitRecord({ href: `${SITE}/j/alex_fairway/r` }))
      .toMatchObject({ inviter: 'alex_fairway', channel: 'recap', source: 'invite' })
    expect(buildFirstVisitRecord({ href: `${SITE}/j/alex_fairway/c` }))
      .toMatchObject({ inviter: 'alex_fairway', channel: 'card' })
    expect(buildFirstVisitRecord({ href: `${SITE}/join/%3Cscript%3E?ch=recap` }))
      .toMatchObject({ inviter: null, channel: null, source: 'direct' })
  })

  test('friend tags from a shared round: its code, the sharer and the channel', () => {
    expect(buildFirstVisitRecord({ href: `${SITE}/rounds/UM6QVL?via=mike&ch=share` }))
      .toMatchObject({ via_round_code: 'UM6QVL', inviter: 'mike', channel: 'share', source: 'round' })
    expect(buildFirstVisitRecord({ href: `${SITE}/rounds/UM6QVL?via=mike` }))
      .toMatchObject({ via_round_code: 'UM6QVL', inviter: 'mike', channel: 'share' })
    expect(buildFirstVisitRecord({ href: `${SITE}/rounds/UM6QVL?via=mike&ch=partner` }))
      .toMatchObject({ channel: 'partner' })
    expect(buildFirstVisitRecord({ href: `${SITE}/rounds/UM6QVL` }))
      .toMatchObject({ via_round_code: 'UM6QVL', inviter: null, channel: null, source: 'round' })
    expect(buildFirstVisitRecord({ href: `${SITE}/rounds/UM6QVL?via=%3Cb%3E&ch=share` }))
      .toMatchObject({ via_round_code: 'UM6QVL', inviter: null, channel: null })
  })

  test('limited: only the friend tags', () => {
    const full = buildFirstVisitRecord({
      href: `${SITE}/rounds/UM6QVL?via=mike&ch=share&utm_source=x&gclid=abc`,
      referrer: 'https://www.google.com/',
    })
    const limited = limitFirstVisitRecord(full)
    expect(Object.keys(limited).sort()).toEqual(FRIEND_ONLY_KEYS)
    expect(limited).toEqual({ inviter: 'mike', channel: 'share', via_round_code: 'UM6QVL', eu_limited: true, source: 'round' })
    expect(limitFirstVisitRecord(buildFirstVisitRecord({ href: `${SITE}/?utm_source=x` })).source).toBe('unknown')
  })

  test('sourceOf: round, invite, unknown, ad, campaign, website, direct', () => {
    expect(sourceOf({ via_round_code: 'K7', inviter: 'mike', ad_click: true })).toBe('round')
    expect(sourceOf({ inviter: 'mike', utm_source: 'x' })).toBe('invite')
    expect(sourceOf({ eu_limited: true, ad_click: true })).toBe('unknown')
    expect(sourceOf({ ad_click: true, utm_source: 'google' })).toBe('ad')
    expect(sourceOf({ utm_campaign: 'launch', referrer_host: 'a.com' })).toBe('campaign')
    expect(sourceOf({ referrer_host: 'a.com' })).toBe('website')
    expect(sourceOf({})).toBe('direct')
  })
})

describe('captureFirstVisit', () => {
  test('outside the EEA: the full record is saved', async () => {
    const record = await capture(`${SITE}/?utm_source=reddit&utm_medium=social`, { referrer: 'https://old.reddit.com/r/golf' })
    expect(record).toMatchObject({ utm_source: 'reddit', utm_medium: 'social', referrer_host: 'old.reddit.com', source: 'campaign' })
    expect(stored()).toEqual({ savedAt: NOW, record })
    expect(readFirstVisit()).toEqual(record)
  })

  test('in the EEA, the UK or Switzerland: only the friend tags', async () => {
    const record = await capture(`${SITE}/join/alex_fairway?ch=profile&utm_source=reddit&gclid=x`, {
      referrer: 'https://www.reddit.com/', limited: true,
    })
    expect(record).toEqual({ inviter: 'alex_fairway', channel: 'profile', via_round_code: null, eu_limited: true, source: 'invite' })
    expect(JSON.stringify(stored())).not.toMatch(/reddit|gclid|landing|utm/)
  })

  test('no answer from /api/geo (or no such function, as on localhost): treated as the EEA', async () => {
    const record = await captureFirstVisit({
      href: `${SITE}/?utm_source=reddit`, now: NOW, isLimitedRegion: () => Promise.resolve(undefined),
    })
    expect(record.eu_limited).toBe(true)
    expect(stored().record.utm_source).toBeUndefined()
  })

  test('analytics turned off: only the friend tags, and /api/geo is never asked', async () => {
    localStorage.setItem(ANALYTICS_OPTOUT_KEY, '1')
    const isLimitedRegion = jest.fn(() => Promise.resolve(false))
    const record = await captureFirstVisit({
      href: `${SITE}/rounds/K7?via=mike&ch=share&utm_source=x`, referrer: 'https://a.com/', now: NOW, isLimitedRegion,
    })
    expect(record).toEqual({ inviter: 'mike', channel: 'share', via_round_code: 'K7', eu_limited: true, source: 'round' })
    expect(isLimitedRegion).not.toHaveBeenCalled()
  })

  test('nothing but the limited record is written until /api/geo says otherwise', async () => {
    let answer
    const pending = captureFirstVisit({
      href: `${SITE}/?utm_source=reddit`, now: NOW,
      isLimitedRegion: () => new Promise((resolve) => { answer = resolve }),
    })
    expect(stored().record).toEqual({ inviter: null, channel: null, via_round_code: null, eu_limited: true, source: 'unknown' })
    answer(false)
    await pending
    expect(stored().record.utm_source).toBe('reddit')
  })

  test('only on the first visit: a saved record is never replaced', async () => {
    await capture(`${SITE}/?utm_source=first`)
    await capture(`${SITE}/join/pal_99?ch=feed&utm_source=second`, { now: NOW + DAY })
    expect(readFirstVisit()).toMatchObject({ utm_source: 'first', inviter: null })
    expect(stored().savedAt).toBe(NOW)
  })

  test('once sent, this browser never captures another one', async () => {
    markFirstVisitSent(NOW)
    expect(await capture(`${SITE}/?utm_source=later`)).toBeNull()
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
  })

  test('a page opened by a sign-in (email link or Google) is not a first visit', async () => {
    expect(await capture(`${SITE}/?code=abc123`)).toBeNull()
    expect(await capture(`${SITE}/#access_token=x&refresh_token=y&type=signup`)).toBeNull()
    expect(await capture(`${SITE}/#error_description=expired`)).toBeNull()
    expect(localStorage.getItem(FIRST_VISIT_KEY)).toBeNull()
  })

  test('marked sent while /api/geo was answering: the full record is not written back', async () => {
    let answer
    const pending = captureFirstVisit({
      href: `${SITE}/?utm_source=reddit`, now: NOW,
      isLimitedRegion: () => new Promise((resolve) => { answer = resolve }),
    })
    markFirstVisitSent(NOW)
    answer(false)
    await pending
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
  })

  test('storage blocked: nothing saved, nothing thrown', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError') })
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('SecurityError') })
    await expect(capture(`${SITE}/?utm_source=x`)).resolves.toBeNull()
    expect(readFirstVisit()).toBeNull()
  })

  test('junk in storage reads as no record (and is not replaced)', async () => {
    localStorage.setItem(FIRST_VISIT_KEY, 'not json')
    expect(readFirstVisit()).toBeNull()
    expect(await capture(`${SITE}/?utm_source=x`)).toBeNull()
  })
})

describe('reading it back', () => {
  test('a record edited by hand is checked again, field by field', () => {
    localStorage.setItem(FIRST_VISIT_KEY, JSON.stringify({
      savedAt: NOW,
      record: {
        utm_source: '<b>' + 'x'.repeat(200), ad_click: 'yes', referrer_host: 'https://evil.com/path',
        landing_path: '/join/x?ch=recap', inviter: '<script>', channel: 'tiktok', via_round_code: 'a b',
        gclid: 'Cj0-should-not-survive', source: 'ad',
      },
    }))
    const record = readFirstVisit()
    expect(record.utm_source).toHaveLength(100)
    expect(record).toMatchObject({
      ad_click: false, referrer_host: null, landing_path: null, inviter: null, channel: null, via_round_code: null,
      source: 'campaign',
    })
    expect(JSON.stringify(record)).not.toMatch(/gclid|Cj0/)
  })

  test('a limited record stays limited', () => {
    expect(cleanFirstVisitRecord({ eu_limited: true, utm_source: 'x', inviter: 'mike', channel: 'share' }))
      .toEqual({ inviter: 'mike', channel: 'share', via_round_code: null, eu_limited: true, source: 'invite' })
  })

  test('analytics turned off after the visit: only the friend tags go with sign-up', async () => {
    await capture(`${SITE}/join/alex_fairway?ch=recap&utm_source=reddit`)
    expect(firstVisitForSignup().utm_source).toBe('reddit')
    localStorage.setItem(ANALYTICS_OPTOUT_KEY, '1')
    expect(firstVisitForSignup()).toEqual({ inviter: 'alex_fairway', channel: 'recap', via_round_code: null, eu_limited: true, source: 'invite' })
  })

  test('turning analytics off on the Privacy page trims what is saved', async () => {
    await capture(`${SITE}/?utm_source=reddit`, { referrer: 'https://www.reddit.com/' })
    limitSavedFirstVisit()
    expect(stored().record).toEqual({ inviter: null, channel: null, via_round_code: null, eu_limited: true, source: 'unknown' })
  })
})

describe('fetchIsLimitedRegion (api/geo.js)', () => {
  const reply = (body, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) })

  test('only a clear { eea: false } means outside the EEA', async () => {
    global.fetch = jest.fn(() => reply({ eea: false }))
    expect(await fetchIsLimitedRegion()).toBe(false)
    expect(global.fetch).toHaveBeenCalledWith('/api/geo', expect.objectContaining({ cache: 'no-store', credentials: 'omit' }))

    global.fetch = jest.fn(() => reply({ eea: true }))
    expect(await fetchIsLimitedRegion()).toBe(true)
  })

  test('anything else counts as the EEA', async () => {
    for (const answer of [reply({}), reply({ eea: 'false' }), reply(null), reply({ eea: false }, false),
      Promise.reject(new Error('offline')),
      Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('index.html is not JSON')) })]) {
      global.fetch = jest.fn(() => answer)
      expect(await fetchIsLimitedRegion()).toBe(true)
    }
    delete global.fetch
    expect(await fetchIsLimitedRegion()).toBe(true)
  })
})

describe('signupTrackingMetadata (email sign-up)', () => {
  test('the saved invite and the first-visit record', async () => {
    storePendingInvite('alex_fairway', { channel: 'recap' })
    await capture(`${SITE}/j/alex_fairway/r`)
    expect(signupTrackingMetadata()).toEqual({
      invited_by: 'alex_fairway',
      invite_channel: 'recap',
      first_visit: expect.objectContaining({ inviter: 'alex_fairway', channel: 'recap', landing_path: '/j/alex_fairway/r' }),
    })
  })

  test('an invite without a channel, and nothing at all', () => {
    expect(signupTrackingMetadata()).toEqual({})
    storePendingInvite('pal_99')
    expect(signupTrackingMetadata()).toEqual({ invited_by: 'pal_99' })
  })

  // "Claim your round" (utils/pendingClaim.js) and a tap on a shared round
  // (utils/pendingAction.js) survive confirming the email in another browser
  const TOKEN = 'k7fx9mqa2bcd'
  const ROW = '11111111-1111-4111-8111-111111111111'
  const ROUND_ID = '6f1c1a52-6a0e-4c43-9d4e-2b4f8f0a9c11'

  test('carries the round being claimed: token, row and score only', () => {
    storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike' })
    expect(signupTrackingMetadata()).toEqual({ pending_claim: { token: TOKEN, row_id: ROW, score: 91 } })
  })

  test('carries a saved reaction or comment, as saved, once the database has claim links', () => {
    storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: 'Nice one', author: 'mike' })
    setClaimsInstalled(true)
    try {
      const { pending_action: action } = signupTrackingMetadata()
      expect(action).toEqual({ kind: 'comment', roundId: ROUND_ID, text: 'Nice one', author: 'mike', savedAt: expect.any(Number) })
    } finally {
      setClaimsInstalled(null)
    }
  })

  test('before claim_links.sql is in (or while not known), a sign-up sends exactly what it did before', () => {
    storePendingAction({ kind: 'comment', roundId: ROUND_ID, text: 'Nice one', author: 'mike' })
    expect(signupTrackingMetadata()).toEqual({})
    setClaimsInstalled(false)
    try {
      expect(signupTrackingMetadata()).toEqual({})
    } finally {
      setClaimsInstalled(null)
    }
  })

  test('never carries a claim saved more than a day ago (a shared computer): its poster\'s invite goes instead', () => {
    const threeDaysAgo = Date.now() - 3 * 24 * 60 * 60 * 1000
    storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike' }, threeDaysAgo)
    expect(signupTrackingMetadata()).toEqual({})
    storePendingInvite('mike', { channel: 'partner' })
    expect(signupTrackingMetadata()).toEqual({ invited_by: 'mike', invite_channel: 'partner' })
  })

  test("leaves out an invite from the claim's own poster (credited once, by the claim), keeps anyone else's", () => {
    storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike' })
    storePendingInvite('Mike', { channel: 'partner', fromRound: true })
    const data = signupTrackingMetadata()
    expect(data.invited_by).toBeUndefined()
    expect(data.invite_channel).toBeUndefined()
    expect(data.pending_claim).toEqual({ token: TOKEN, row_id: ROW, score: 91 })

    storePendingInvite('jen', { channel: 'profile' })
    expect(signupTrackingMetadata()).toMatchObject({ invited_by: 'jen', invite_channel: 'profile' })
  })

  test('a claim without a poster leaves the invite alone', () => {
    storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: null })
    storePendingInvite('mike')
    expect(signupTrackingMetadata()).toMatchObject({ invited_by: 'mike' })
  })
})

describe('claim links never put their token in the record', () => {
  test('a first visit to /c/<token> is recorded as just /c', () => {
    const record = buildFirstVisitRecord({ href: `${SITE}/c/k7fx9mqa2bcd?utm_source=whatsapp` })
    expect(record.landing_path).toBe('/c')
    expect(JSON.stringify(record)).not.toMatch(/k7fx9mqa2bcd/)
    // An upper-case link too
    expect(buildFirstVisitRecord({ href: `${SITE}/C/K7FX9MQA2BCD` }).landing_path).toBe('/c')
  })

  test('a record read back (storage or sign-up details) is cleaned the same way', () => {
    expect(cleanFirstVisitRecord({ landing_path: '/c/k7fx9mqa2bcd', eu_limited: false }).landing_path).toBe('/c')
    // Other paths are unchanged
    expect(cleanFirstVisitRecord({ landing_path: '/courses/abc', eu_limited: false }).landing_path).toBe('/courses/abc')
    expect(buildFirstVisitRecord({ href: `${SITE}/club/x` }).landing_path).toBe('/club/x')
  })
})

describe('sendSignupAttribution (after sign-in)', () => {
  // The first visit is captured at NOW; the account is made a few minutes
  // later and the golfer is signed in a little after that (LATER)
  const SIGNED_UP = NOW + 5 * MINUTE
  const LATER = NOW + 10 * MINUTE
  const newUser = (extra = {}) => ({ id: 'u1', created_at: new Date(SIGNED_UP).toISOString(), user_metadata: {}, ...extra })
  const recorded = () => Promise.resolve({ data: { status: 'recorded', source: 'campaign' }, error: null })

  test('sends this browser\'s record once, then forgets it', async () => {
    await capture(`${SITE}/?utm_source=reddit`)
    const record = jest.fn(recorded)
    expect(await sendSignupAttribution(newUser(), record, LATER)).toBe('sent')
    expect(record).toHaveBeenCalledTimes(1)
    expect(record.mock.calls[0][0]).toMatchObject({ utm_source: 'reddit', source: 'campaign' })
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
    expect(localStorage.getItem(firstVisitSentKey('u1'))).toBe('1')

    expect(await sendSignupAttribution(newUser(), record, LATER)).toBe('sent')
    expect(record).toHaveBeenCalledTimes(1)
  })

  test('a visit saved after the account was made is not how they found Dogleg: dropped, never sent', async () => {
    // e.g. a golfer who signed up 5 days before this shipped opens the app
    await capture(`${SITE}/feed`)
    const record = jest.fn(recorded)
    const earlier = newUser({ created_at: new Date(NOW - 5 * DAY).toISOString() })
    expect(await sendSignupAttribution(earlier, record, NOW + MINUTE)).toBe('none')
    expect(record).not.toHaveBeenCalled()
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
    // and a later page load doesn't send anything either
    expect(await sendSignupAttribution(earlier, record, NOW + DAY)).toBe('none')
    expect(record).not.toHaveBeenCalled()
  })

  test('on a second device, a visit after sign-up is dropped and the sign-up copy is sent', async () => {
    await capture(`${SITE}/`)
    const record = jest.fn(recorded)
    const user = newUser({
      created_at: new Date(NOW - 2 * DAY).toISOString(),
      user_metadata: { first_visit: { utm_source: 'newsletter', landing_path: '/', eu_limited: false } },
    })
    expect(await sendSignupAttribution(user, record, NOW + MINUTE)).toBe('sent')
    expect(record).toHaveBeenCalledTimes(1)
    expect(record.mock.calls[0][0]).toMatchObject({ utm_source: 'newsletter', source: 'campaign' })
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
  })

  test('the phone\'s clock may be a little ahead of the server\'s', async () => {
    await capture(`${SITE}/?utm_source=x`)
    const record = jest.fn(recorded)
    const justBefore = newUser({ created_at: new Date(NOW - SIGNUP_CLOCK_GRACE_MS + MINUTE).toISOString() })
    expect(await sendSignupAttribution(justBefore, record, LATER)).toBe('sent')
    expect(record).toHaveBeenCalledTimes(1)

    localStorage.clear()
    resetFirstVisitForTests()
    await capture(`${SITE}/?utm_source=x`)
    const tooEarly = newUser({ id: 'u2', created_at: new Date(NOW - SIGNUP_CLOCK_GRACE_MS - MINUTE).toISOString() })
    expect(await sendSignupAttribution(tooEarly, record, LATER)).toBe('none')
    expect(record).toHaveBeenCalledTimes(1)
  })

  test('a browser that already sent someone else\'s record still sends a new golfer\'s sign-up copy', async () => {
    markFirstVisitSent(NOW)
    const record = jest.fn(recorded)
    const other = newUser({ id: 'u2', user_metadata: { first_visit: { utm_source: 'newsletter', eu_limited: false } } })
    expect(await sendSignupAttribution(other, record, LATER)).toBe('sent')
    expect(record).toHaveBeenCalledTimes(1)
    expect(record.mock.calls[0][0]).toMatchObject({ utm_source: 'newsletter' })
    // with nothing in the sign-up details there is nothing to send
    expect(await sendSignupAttribution(newUser({ id: 'u3' }), record, LATER)).toBe('none')
    expect(record).toHaveBeenCalledTimes(1)
  })

  test('the copy in the sign-up details is removed once it is stored (or will never be)', async () => {
    const forgetSignupCopy = jest.fn(() => Promise.resolve({ error: null }))
    const withCopy = (extra = {}) => newUser({ user_metadata: { first_visit: { utm_source: 'newsletter' } }, ...extra })

    // the SQL isn't in yet: kept
    const missing = () => Promise.resolve({ data: null, error: { code: 'PGRST202', missing: true } })
    expect(await sendSignupAttribution(withCopy(), missing, LATER, { forgetSignupCopy })).toBe('later')
    expect(forgetSignupCopy).not.toHaveBeenCalled()

    expect(await sendSignupAttribution(withCopy(), recorded, LATER, { forgetSignupCopy })).toBe('sent')
    expect(forgetSignupCopy).toHaveBeenCalledTimes(1)

    // too old to send: removed too
    const old = withCopy({ id: 'u2', created_at: new Date(NOW - ATTRIBUTION_MAX_ACCOUNT_AGE_MS - DAY).toISOString() })
    expect(await sendSignupAttribution(old, recorded, NOW, { forgetSignupCopy })).toBe('old')
    expect(forgetSignupCopy).toHaveBeenCalledTimes(2)

    // nothing in the sign-up details: nothing to remove
    localStorage.removeItem(FIRST_VISIT_KEY)
    await capture(`${SITE}/?utm_source=x`)
    expect(await sendSignupAttribution(newUser({ id: 'u3' }), recorded, LATER, { forgetSignupCopy })).toBe('sent')
    expect(forgetSignupCopy).toHaveBeenCalledTimes(2)

    // and a failure there never matters
    const broken = jest.fn(() => { throw new Error('offline') })
    expect(await sendSignupAttribution(withCopy({ id: 'u4' }), recorded, LATER, { forgetSignupCopy: broken })).toBe('sent')
    expect(broken).toHaveBeenCalledTimes(1)
  })

  test('prefers the record saved with the sign-up (it came from the browser they signed up in)', async () => {
    await capture(`${SITE}/?utm_source=confirm_link_browser`)
    const record = jest.fn(recorded)
    const fromSignup = { utm_source: 'newsletter', landing_path: '/', eu_limited: false }
    await sendSignupAttribution(newUser({ user_metadata: { first_visit: fromSignup } }), record, LATER)
    expect(record.mock.calls[0][0]).toMatchObject({ utm_source: 'newsletter' })
  })

  test('the database answers already recorded, too old or invalid: forgotten all the same', async () => {
    for (const status of ['already_recorded', 'too_old', 'invalid']) {
      localStorage.clear()
      await capture(`${SITE}/?utm_source=x`)
      await sendSignupAttribution(newUser(), () => Promise.resolve({ data: { status }, error: null }), LATER)
      expect(stored().sent).toBe(true)
    }
  })

  test('the SQL is not installed yet (or the call fails): kept for a later visit, quietly', async () => {
    await capture(`${SITE}/?utm_source=x`)
    const missing = () => Promise.resolve({ data: null, error: { code: 'PGRST202', missing: true } })
    expect(await sendSignupAttribution(newUser(), missing, LATER)).toBe('later')
    expect(readFirstVisit()).toMatchObject({ utm_source: 'x' })
    expect(await sendSignupAttribution(newUser(), () => Promise.reject(new Error('offline')), LATER)).toBe('later')
    expect(readFirstVisit()).toMatchObject({ utm_source: 'x' })
  })

  test('an account older than 14 days: never sent, and the record is dropped', async () => {
    await capture(`${SITE}/?utm_source=x`)
    const record = jest.fn(recorded)
    const old = newUser({ created_at: new Date(NOW - ATTRIBUTION_MAX_ACCOUNT_AGE_MS - 1000).toISOString() })
    expect(await sendSignupAttribution(old, record, LATER)).toBe('old')
    expect(record).not.toHaveBeenCalled()
    expect(stored()).toEqual({ savedAt: NOW, sent: true })
  })

  test('no record anywhere: nothing is sent', async () => {
    const record = jest.fn(recorded)
    expect(await sendSignupAttribution(newUser(), record, LATER)).toBe('none')
    expect(record).not.toHaveBeenCalled()
  })

  test('analytics turned off since: only the friend tags are sent', async () => {
    await capture(`${SITE}/rounds/K7?via=mike&ch=share&utm_source=x`)
    localStorage.setItem(ANALYTICS_OPTOUT_KEY, '1')
    const record = jest.fn(recorded)
    await sendSignupAttribution(newUser({ user_metadata: { first_visit: { utm_source: 'y', inviter: 'mike' } } }), record, LATER)
    expect(record.mock.calls[0][0]).toEqual({ inviter: 'mike', channel: null, via_round_code: null, eu_limited: true, source: 'invite' })
  })

  test('two calls at once send once', async () => {
    await capture(`${SITE}/?utm_source=x`)
    const record = jest.fn(recorded)
    await Promise.all([sendSignupAttribution(newUser(), record, LATER), sendSignupAttribution(newUser(), record, LATER)])
    expect(record).toHaveBeenCalledTimes(1)
  })
})
