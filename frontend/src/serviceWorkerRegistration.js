// Registers Dogleg's service worker (src/service-worker.js) in the installed
// iPhone app only.
//
// navigator.standalone is true only in an iPhone/iPad home-screen app, whose
// storage iOS keeps apart from Safari's. So Safari visitors (everyone who
// arrives from an ad included), Android and desktop never get the worker.
//
// Kill switch: with REACT_APP_SW_OFF=1 at build time nothing is registered,
// and every visitor's page removes any registered worker and its stored copy
// on load (the worker built with the flag removes itself too). Steps:
// docs/ai_context.md. Never delete src/service-worker.js instead.
import { isAppCodeCache } from './sw/swRules'

const SW_URL = '/service-worker.js'
const START_DELAY_MS = 3000 // after the page's 'load': never competes with the app's own start
const UPDATE_CHECK_GAP_MS = 30 * 60 * 1000

// Reading these can throw (for example `caches` in a sandboxed iframe), so
// they are only ever read inside a try
const defaultCaches = () => {
  try { return typeof caches !== 'undefined' ? caches : null } catch { return null }
}
const defaultNavigator = () => {
  try { return typeof navigator !== 'undefined' ? navigator : undefined } catch { return undefined }
}

export function shouldRegister({ env = process.env, nav = defaultNavigator() } = {}) {
  return env.NODE_ENV === 'production' &&
    env.REACT_APP_SW_OFF !== '1' &&
    !!nav && 'serviceWorker' in nav &&
    nav.standalone === true
}

// Unregisters Dogleg's worker (only /service-worker.js) and deletes its
// stored copy of the app (only the workbox-precache caches). Never throws.
export function removeServiceWorker(options = {}) {
  const done = []
  try {
    const { nav = defaultNavigator(), cacheStorage = defaultCaches() } = options || {}
    if (nav && 'serviceWorker' in nav) {
      done.push(nav.serviceWorker.getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => {
          const script = (reg.active || reg.waiting || reg.installing || {}).scriptURL || ''
          return script.endsWith(SW_URL) ? reg.unregister() : null
        })))
        .catch(() => {}))
    }
    if (cacheStorage) {
      done.push(cacheStorage.keys()
        .then((names) => Promise.all(names.filter(isAppCodeCache).map((name) => cacheStorage.delete(name))))
        .catch(() => {}))
    }
  } catch { /* never break the app over this */ }
  return Promise.all(done).then(() => undefined)
}

// Never throws: everything, the defaults included, runs inside the try
export function setupServiceWorker(options = {}) {
  try {
    const {
      env = process.env,
      nav = defaultNavigator(),
      win = typeof window !== 'undefined' ? window : undefined,
      doc = typeof document !== 'undefined' ? document : undefined,
      cacheStorage = defaultCaches(),
    } = options || {}
    if (env.REACT_APP_SW_OFF === '1') {
      removeServiceWorker({ nav, cacheStorage })
      return
    }
    if (!shouldRegister({ env, nav })) return
    const register = () => {
      try {
        nav.serviceWorker.register(SW_URL, { scope: '/', updateViaCache: 'none' })
          .then((reg) => {
            // The phone also checks for a new worker on every page load.
            // While the app stays open, check when it comes back to the
            // front, at most every 30 minutes.
            let lastCheck = Date.now()
            doc.addEventListener('visibilitychange', () => {
              if (doc.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_GAP_MS) return
              lastCheck = Date.now()
              try { reg.update().catch(() => {}) } catch { /* ignore */ }
            })
          })
          .catch(() => {})
      } catch { /* never break the app over this */ }
    }
    const start = () => win.setTimeout(register, START_DELAY_MS)
    if (doc.readyState === 'complete') start()
    else win.addEventListener('load', start, { once: true })
  } catch { /* never break the app over this */ }
}
