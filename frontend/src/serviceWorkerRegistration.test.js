import { removeServiceWorker, setupServiceWorker, shouldRegister } from './serviceWorkerRegistration'

const PROD = { NODE_ENV: 'production' }
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

// A fake browser: navigator (with or without serviceWorker), window, document
function fakes({ standalone = true, sw = true, registerResult, registrations = [], readyState = 'loading' } = {}) {
  const reg = { update: jest.fn(() => Promise.resolve()) }
  const serviceWorker = {
    register: jest.fn(() => registerResult || Promise.resolve(reg)),
    getRegistrations: jest.fn(() => Promise.resolve(registrations)),
  }
  const nav = { standalone }
  if (sw) nav.serviceWorker = serviceWorker
  const winListeners = {}
  const docListeners = {}
  const win = {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    addEventListener: jest.fn((type, fn) => { winListeners[type] = fn }),
  }
  const doc = {
    readyState,
    visibilityState: 'visible',
    addEventListener: jest.fn((type, fn) => { docListeners[type] = fn }),
  }
  const cacheStorage = {
    keys: jest.fn(() => Promise.resolve(['workbox-precache-v2-https://www.dogleg.io/', 'another-cache'])),
    delete: jest.fn(() => Promise.resolve(true)),
  }
  return { nav, win, doc, reg, serviceWorker, cacheStorage, fireLoad: () => winListeners.load(), fireVisible: () => docListeners.visibilitychange() }
}

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

describe('shouldRegister: the installed iPhone app, in a production build, only', () => {
  test('production + installed iPhone app: yes', () => {
    expect(shouldRegister({ env: PROD, nav: fakes().nav })).toBe(true)
  })
  test('not in development or tests', () => {
    expect(shouldRegister({ env: { NODE_ENV: 'development' }, nav: fakes().nav })).toBe(false)
    expect(shouldRegister({ env: { NODE_ENV: 'test' }, nav: fakes().nav })).toBe(false)
  })
  test('not in Safari, Android, desktop or any browser tab (navigator.standalone is not true)', () => {
    expect(shouldRegister({ env: PROD, nav: fakes({ standalone: false }).nav })).toBe(false)
    expect(shouldRegister({ env: PROD, nav: { serviceWorker: {} } })).toBe(false) // no such property (not an iPhone)
    expect(shouldRegister({ env: PROD, nav: fakes({ standalone: 'true' }).nav })).toBe(false)
  })
  test('not when the kill switch is on', () => {
    expect(shouldRegister({ env: { ...PROD, REACT_APP_SW_OFF: '1' }, nav: fakes().nav })).toBe(false)
  })
  test('not without service worker support', () => {
    expect(shouldRegister({ env: PROD, nav: fakes({ sw: false }).nav })).toBe(false)
    expect(shouldRegister({ env: PROD, nav: undefined })).toBe(false)
  })
})

describe('setupServiceWorker', () => {
  test('registers once, 3 s after the page has loaded, with updateViaCache none', async () => {
    const f = fakes()
    setupServiceWorker({ env: PROD, nav: f.nav, win: f.win, doc: f.doc, cacheStorage: f.cacheStorage })
    jest.advanceTimersByTime(10000)
    expect(f.serviceWorker.register).not.toHaveBeenCalled() // waits for 'load'
    f.fireLoad()
    jest.advanceTimersByTime(2999)
    expect(f.serviceWorker.register).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(f.serviceWorker.register).toHaveBeenCalledTimes(1)
    expect(f.serviceWorker.register).toHaveBeenCalledWith('/service-worker.js', { scope: '/', updateViaCache: 'none' })
    jest.advanceTimersByTime(60000)
    expect(f.serviceWorker.register).toHaveBeenCalledTimes(1)
    expect(f.cacheStorage.delete).not.toHaveBeenCalled()
  })

  test('if the page has already loaded, 3 s from now', () => {
    const f = fakes({ readyState: 'complete' })
    setupServiceWorker({ env: PROD, nav: f.nav, win: f.win, doc: f.doc })
    jest.advanceTimersByTime(3000)
    expect(f.serviceWorker.register).toHaveBeenCalledTimes(1)
  })

  test('checks for a new worker when the app comes back to the front, at most every 30 minutes', async () => {
    const f = fakes({ readyState: 'complete' })
    setupServiceWorker({ env: PROD, nav: f.nav, win: f.win, doc: f.doc })
    jest.advanceTimersByTime(3000)
    await flush()
    f.fireVisible()
    expect(f.reg.update).not.toHaveBeenCalled()
    jest.advanceTimersByTime(30 * 60 * 1000)
    f.fireVisible()
    f.fireVisible()
    expect(f.reg.update).toHaveBeenCalledTimes(1)
    f.doc.visibilityState = 'hidden'
    jest.advanceTimersByTime(31 * 60 * 1000)
    f.fireVisible()
    expect(f.reg.update).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['in development', { NODE_ENV: 'development' }, {}],
    ['in a browser tab', PROD, { standalone: false }],
    ['without service worker support', PROD, { sw: false }],
  ])('never registers %s', (_, env, opts) => {
    const f = fakes({ ...opts, readyState: 'complete' })
    setupServiceWorker({ env, nav: f.nav, win: f.win, doc: f.doc })
    jest.advanceTimersByTime(10000)
    expect(f.serviceWorker.register).not.toHaveBeenCalled()
  })

  test('kill switch: never registers; removes only Dogleg\'s worker and its stored copy, for everyone', async () => {
    const ours = { active: { scriptURL: 'https://www.dogleg.io/service-worker.js' }, unregister: jest.fn(() => Promise.resolve(true)) }
    const waiting = { waiting: { scriptURL: 'https://www.dogleg.io/service-worker.js' }, unregister: jest.fn(() => Promise.resolve(true)) }
    const other = { active: { scriptURL: 'https://www.dogleg.io/push-worker.js' }, unregister: jest.fn(() => Promise.resolve(true)) }
    // A browser tab, not the installed app: the clean-up still runs
    const f = fakes({ standalone: false, registrations: [ours, waiting, other], readyState: 'complete' })
    setupServiceWorker({ env: { ...PROD, REACT_APP_SW_OFF: '1' }, nav: f.nav, win: f.win, doc: f.doc, cacheStorage: f.cacheStorage })
    await flush()
    jest.advanceTimersByTime(10000)
    expect(f.serviceWorker.register).not.toHaveBeenCalled()
    expect(ours.unregister).toHaveBeenCalledTimes(1)
    expect(waiting.unregister).toHaveBeenCalledTimes(1)
    expect(other.unregister).not.toHaveBeenCalled()
    expect(f.cacheStorage.delete).toHaveBeenCalledTimes(1)
    expect(f.cacheStorage.delete).toHaveBeenCalledWith('workbox-precache-v2-https://www.dogleg.io/')
  })

  test('never throws, and leaves no unhandled rejection', async () => {
    const rejected = Promise.reject(new Error('SecurityError'))
    const f = fakes({ readyState: 'complete', registerResult: rejected })
    expect(() => setupServiceWorker({ env: PROD, nav: f.nav, win: f.win, doc: f.doc })).not.toThrow()
    jest.advanceTimersByTime(3000)
    await flush()

    const broken = fakes({ readyState: 'complete' })
    broken.serviceWorker.register = () => { throw new Error('boom') }
    expect(() => setupServiceWorker({ env: PROD, nav: broken.nav, win: broken.win, doc: broken.doc })).not.toThrow()
    expect(() => jest.advanceTimersByTime(3000)).not.toThrow()
    expect(() => setupServiceWorker({ env: PROD, nav: f.nav, win: null, doc: null })).not.toThrow()
    expect(() => setupServiceWorker({ env: { REACT_APP_SW_OFF: '1' }, nav: { serviceWorker: { getRegistrations: () => { throw new Error('x') } } }, cacheStorage: null })).not.toThrow()
  })
})

describe('reading the browser\'s own objects can throw (a sandboxed iframe blocks `caches`)', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'caches')
  beforeEach(() => {
    Object.defineProperty(window, 'caches', {
      configurable: true,
      get() { throw new Error("SecurityError: Cache storage is disabled because the context is sandboxed") },
    })
  })
  afterEach(() => {
    if (original) Object.defineProperty(window, 'caches', original)
    else delete window.caches
  })

  test('setupServiceWorker() with no arguments never throws, kill switch or not', () => {
    expect(() => setupServiceWorker()).not.toThrow()
    expect(() => setupServiceWorker({ env: { ...PROD, REACT_APP_SW_OFF: '1' } })).not.toThrow()
    expect(() => setupServiceWorker({ env: PROD })).not.toThrow()
  })

  test('removeServiceWorker() with no arguments resolves', async () => {
    await expect(removeServiceWorker()).resolves.toBeUndefined()
  })
})

describe('removeServiceWorker', () => {
  test('resolves even when the browser refuses', async () => {
    const nav = { serviceWorker: { getRegistrations: () => Promise.reject(new Error('no')) } }
    const cacheStorage = { keys: () => Promise.reject(new Error('no')) }
    await expect(removeServiceWorker({ nav, cacheStorage })).resolves.toBeUndefined()
    await expect(removeServiceWorker({ nav: {}, cacheStorage: null })).resolves.toBeUndefined()
  })
})
