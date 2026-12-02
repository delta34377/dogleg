import {
  CACHE_LOOKUP_AFTER_FAILURE_MS,
  CACHE_LOOKUP_TIMEOUT_MS,
  NAVIGATION_TIMEOUT_MS,
  handlesNavigation,
  isAppCodeCache,
  isUnsafeToPrecache,
  pageLoadResponse,
  routeFor,
  staticFileResponse,
  withTimeout,
} from './swRules'

const SELF = 'https://www.dogleg.io'
const nav = (href) => handlesNavigation(new URL(href, SELF), SELF)

describe('handlesNavigation: which page loads the worker may answer', () => {
  test.each([
    '/',
    '/admin',
    '/handicap?gclid=x',
    '/handicap?gclid=TEST123&utm_source=google&utm_campaign=hc',
    '/?gclid=abc',
    '/?code=4f1c2e',                     // Google sign-in coming back (PKCE)
    '/#access_token=a.b.c&token_type=bearer', // Google sign-in coming back (implicit)
    '/rounds/abc123',
    '/join/sam',
    '/j/sam/abc123',
    '/profile/sam',
    '/stats',
  ])('%s: yes', (href) => {
    expect(nav(href)).toBe(true)
  })

  test.each([
    '/api/geo',
    '/api/og/round?code=x',
    '/_vercel/insights/script.js',
    '/_vercel/speed-insights/vitals',
    '/static/js/main.abc12345.js',
    '/static/',
    '/robots.txt',
    '/og-image.png',
    '/manifest.json',
    '/service-worker.js',
    '/.well-known/apple-app-site-association',
  ])('%s: no', (href) => {
    expect(nav(href)).toBe(false)
  })

  test('other sites: no', () => {
    expect(handlesNavigation(new URL('https://example.supabase.co/auth/v1/authorize'), SELF)).toBe(false)
    expect(handlesNavigation(new URL('https://accounts.google.com/o/oauth2/auth'), SELF)).toBe(false)
    expect(handlesNavigation(new URL('http://www.dogleg.io/admin'), SELF)).toBe(false)
    expect(handlesNavigation(new URL('https://dogleg.io/admin'), SELF)).toBe(false)
  })
})

describe('isUnsafeToPrecache: what must never be stored as part of the app', () => {
  const response = ({ status = 200, type = 'basic', contentType = '' } = {}) => ({
    status, type, headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
  })

  test('a web page where code or styles were expected (the old catch-all)', () => {
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ contentType: 'text/html; charset=utf-8' }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/css/main.abc12345.css`, response({ contentType: 'text/html' }))).toBe(true)
  })

  test('anything but a plain 200 from our own site', () => {
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ status: 404, contentType: 'text/html' }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ status: 500 }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ status: 206, contentType: 'application/javascript' }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ status: 0, type: 'opaque' }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ type: 'cors', contentType: 'application/javascript' }))).toBe(true)
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, null)).toBe(true)
  })

  test('the real thing is fine', () => {
    expect(isUnsafeToPrecache(`${SELF}/static/js/main.abc12345.js`, response({ contentType: 'application/javascript; charset=utf-8' }))).toBe(false)
    expect(isUnsafeToPrecache(`${SELF}/static/css/main.abc12345.css`, response({ contentType: 'text/css' }))).toBe(false)
    expect(isUnsafeToPrecache(`${SELF}/static/media/logo.abc12345.png`, response({ contentType: 'image/png' }))).toBe(false)
    // index.html is a web page, of course
    expect(isUnsafeToPrecache(`${SELF}/index.html?__WB_REVISION__=abc`, response({ contentType: 'text/html; charset=utf-8' }))).toBe(false)
  })
})

describe('withTimeout', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  test('gives the fallback once the time is up', async () => {
    const result = withTimeout(new Promise(() => {}), NAVIGATION_TIMEOUT_MS, { slow: true })
    jest.advanceTimersByTime(NAVIGATION_TIMEOUT_MS - 1)
    let settled = false
    result.then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    jest.advanceTimersByTime(1)
    await expect(result).resolves.toEqual({ slow: true })
  })

  test('gives the value when it comes first, and leaves no timer behind', async () => {
    await expect(withTimeout(Promise.resolve('answer'), CACHE_LOOKUP_TIMEOUT_MS, 'fallback')).resolves.toBe('answer')
    expect(jest.getTimerCount()).toBe(0)
  })

  test('the time limits stay well below what iOS tolerates (it kills a worker after ~70 s)', () => {
    expect(NAVIGATION_TIMEOUT_MS).toBe(3000)
    expect(CACHE_LOOKUP_TIMEOUT_MS).toBe(2000)
    // After a failed page load the stored copy is the only way in: wait longer
    expect(CACHE_LOOKUP_AFTER_FAILURE_MS).toBe(8000)
  })
})

test('isAppCodeCache: only the worker\'s own copy of the app', () => {
  expect(isAppCodeCache('workbox-precache-v2-https://www.dogleg.io/')).toBe(true)
  expect(isAppCodeCache('sb-auth')).toBe(false)
  expect(isAppCodeCache('my-workbox-precache')).toBe(false)
})

describe('routeFor: which requests the worker answers', () => {
  const STATIC = new Set(['/static/js/main.abc12345.js', '/static/css/main.abc12345.css'])
  const route = (href, { method = 'GET', mode = 'no-cors', range = false } = {}) =>
    routeFor({ method, mode, url: new URL(href, SELF), rangeHeader: range, selfOrigin: SELF, staticFiles: STATIC })

  test('page loads of Dogleg\'s own pages', () => {
    expect(route('/admin', { mode: 'navigate' })).toBe('page')
    expect(route('/handicap?gclid=x&utm_source=google', { mode: 'navigate' })).toBe('page')
    expect(route('/?code=abc', { mode: 'navigate' })).toBe('page')
  })
  test('page loads it leaves alone: /api, files, other sites', () => {
    expect(route('/api/geo', { mode: 'navigate' })).toBeNull()
    expect(route('/robots.txt', { mode: 'navigate' })).toBeNull()
    expect(route('https://accounts.google.com/o/oauth2', { mode: 'navigate' })).toBeNull()
  })
  test('only this build\'s /static files, never a Range request', () => {
    expect(route('/static/js/main.abc12345.js')).toBe('static')
    expect(route('/static/css/main.abc12345.css')).toBe('static')
    expect(route('/static/js/main.abc12345.js', { range: true })).toBeNull()
    expect(route('/static/js/main.00000000.js')).toBeNull() // another build's file
    expect(route('/icon-192.png')).toBeNull()
  })
  test('never anything but GET, never another site', () => {
    expect(route('/admin', { method: 'POST', mode: 'navigate' })).toBeNull()
    expect(route('/static/js/main.abc12345.js', { method: 'HEAD' })).toBeNull()
    expect(route('https://example.supabase.co/rest/v1/rounds')).toBeNull()
    expect(route('https://example.supabase.co/storage/v1/object/x', { method: 'POST' })).toBeNull()
  })
})

describe('pageLoadResponse: the server first, the stored copy only when it has to', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  const page = (status = 200) => ({ status, label: `server ${status}` })
  const STORED = { status: 200, label: 'stored copy' }
  // A server that answers (or fails) after `ms`
  const server = (ms, outcome) => new Promise((resolve, reject) => setTimeout(() => (
    outcome instanceof Error ? reject(outcome) : resolve(outcome)), ms))
  // The phone's copy: found after `ms` (never, if 'never'), or not there at all
  const copy = ({ ms = 0, found = true } = {}) => jest.fn((limit) => new Promise((resolve) => {
    if (ms === 'never') return setTimeout(() => resolve(undefined), limit)
    setTimeout(() => resolve(ms <= limit && found ? STORED : undefined), Math.min(ms, limit))
  }))
  async function run(network, lookUpIndex, totalMs = 30000) {
    const out = pageLoadResponse({ network, lookUpIndex }).then((r) => ({ r }), (e) => ({ e }))
    for (let t = 0; t < totalMs; t += 250) { jest.advanceTimersByTime(250); await Promise.resolve(); await Promise.resolve() }
    return out
  }

  test('a fast answer is the server\'s, unchanged (redirects and 404s included); the copy is not touched', async () => {
    for (const status of [200, 301, 302, 404]) {
      const lookUpIndex = copy()
      const { r } = await run(server(500, page(status)), lookUpIndex)
      expect(r.label).toBe(`server ${status}`)
      expect(lookUpIndex).not.toHaveBeenCalled()
    }
  })

  test('the server fails: the stored copy, looked up for up to 8 s', async () => {
    const lookUpIndex = copy({ ms: 5000 })
    const { r } = await run(server(100, new Error('offline')), lookUpIndex)
    expect(r).toBe(STORED)
    expect(lookUpIndex).toHaveBeenCalledWith(CACHE_LOOKUP_AFTER_FAILURE_MS)
  })

  test('a 5xx: the stored copy; with no copy, the server\'s 5xx page', async () => {
    expect((await run(server(100, page(503)), copy())).r).toBe(STORED)
    expect((await run(server(100, page(500)), copy({ found: false }))).r.label).toBe('server 500')
  })

  test('the server fails and there is no copy: the failure, exactly as without a worker', async () => {
    const failure = new Error('offline')
    const { e } = await run(server(100, failure), copy({ found: false }))
    expect(e).toBe(failure)
  })

  test('slow (over 3 s): the stored copy, looked up for at most 2 s', async () => {
    const lookUpIndex = copy({ ms: 1500 })
    const { r } = await run(server(12000, page(200)), lookUpIndex)
    expect(r).toBe(STORED)
    expect(lookUpIndex).toHaveBeenCalledWith(CACHE_LOOKUP_TIMEOUT_MS)
    expect(lookUpIndex).toHaveBeenCalledTimes(1)
  })

  test('slow, and the copy slow to find: the server\'s answer when it comes', async () => {
    const { r } = await run(server(9000, page(200)), copy({ ms: 2600 }))
    expect(r.label).toBe('server 200')
  })

  test('slow, the copy slow to find, then the server fails or sends a 5xx: the copy after all', async () => {
    const lookUpIndex = copy({ ms: 2600 })
    expect((await run(server(6000, new Error('reset')), lookUpIndex)).r).toBe(STORED)
    expect(lookUpIndex).toHaveBeenLastCalledWith(CACHE_LOOKUP_AFTER_FAILURE_MS)
    expect((await run(server(4000, page(500)), copy({ ms: 2600 }))).r).toBe(STORED)
  })

  test('slow, no copy at all: whatever the server finally does', async () => {
    const failure = new Error('reset')
    expect((await run(server(6000, failure), copy({ found: false }))).e).toBe(failure)
    expect((await run(server(6000, page(500)), copy({ found: false }))).r.label).toBe('server 500')
    expect((await run(server(6000, page(200)), copy({ ms: 'never' }))).r.label).toBe('server 200')
  })
})

test('staticFileResponse: the stored file, else the network', async () => {
  const fetchNetwork = jest.fn(() => Promise.resolve('network'))
  await expect(staticFileResponse({ lookUp: () => Promise.resolve('stored'), fetchNetwork })).resolves.toBe('stored')
  expect(fetchNetwork).not.toHaveBeenCalled()
  await expect(staticFileResponse({ lookUp: () => Promise.resolve(undefined), fetchNetwork })).resolves.toBe('network')
})
