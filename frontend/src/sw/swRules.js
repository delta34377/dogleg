// Rules for Dogleg's service worker (src/service-worker.js), kept apart in
// plain functions so Jest can test them without a browser.

// A page load waits this long for the server before the phone's own copy of
// the app (index.html) is used instead
export const NAVIGATION_TIMEOUT_MS = 3000
// Looking something up in the phone's copy never takes longer than this
export const CACHE_LOOKUP_TIMEOUT_MS = 2000
// ...except when a page load has already failed (offline, DNS error, 5xx):
// then the stored copy is the only way to open, so it may take longer (iOS
// storage can be slow just after waking)
export const CACHE_LOOKUP_AFTER_FAILURE_MS = 8000

// The page loads (navigations) the worker helps with: Dogleg's own pages
// only. Never another site, /api, Vercel's own paths (/_vercel), /static,
// /.well-known, or a file (anything with a dot in its last part, such as
// /robots.txt or /og-image.png).
// IF A PAGE REDIRECT IS EVER ADDED (vercel.json "redirects", or any
// same-site address that answers with a redirect), exclude its path here:
// when the server takes more than 3 s, the stored app would open at the OLD
// address instead of following the redirect. There are none today.
export function handlesNavigation(url, selfOrigin) {
  if (url.origin !== selfOrigin) return false
  const p = url.pathname
  if (/^\/(api|_vercel|static|\.well-known)(\/|$)/.test(p)) return false
  const last = p.slice(p.lastIndexOf('/') + 1)
  return !last.includes('.')
}

// A response that must never be stored as part of the app: anything but a
// plain 200 from our own site, and a web page where code (.js) or styles
// (.css) were expected (Vercel's catch-all used to answer a missing file
// with index.html). One such file makes the whole install fail, so the
// phone keeps the version it had.
export function isUnsafeToPrecache(url, response) {
  if (!response || response.status !== 200) return true
  if (response.type && response.type !== 'basic' && response.type !== 'default') return true
  const type = (response.headers && response.headers.get && response.headers.get('content-type')) || ''
  let path = ''
  try { path = new URL(url).pathname } catch { return true }
  if (/\.(js|css)$/.test(path) && /text\/html/i.test(type)) return true
  return false
}

// The promise's value, or `fallback` once `ms` have passed. The promise
// should not reject (callers catch first).
export function withTimeout(promise, ms, fallback) {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms) }),
  ])
}

// The names of the caches the worker fills (Workbox's precache), which the
// kill switch and Try again delete. Nothing else in Cache Storage is touched.
export const isAppCodeCache = (name) => /^workbox-precache/.test(name)

// Which requests the worker answers: 'page' (a page load of Dogleg's own
// pages), 'static' (one of this build's /static files) or null (left alone:
// the browser does exactly what it would without a worker).
export function routeFor({ method, mode, url, rangeHeader, selfOrigin, staticFiles }) {
  if (method !== 'GET') return null
  if (!url || url.origin !== selfOrigin) return null
  if (mode === 'navigate') return handlesNavigation(url, selfOrigin) ? 'page' : null
  if (staticFiles.has(url.pathname) && !rangeHeader) return 'static'
  return null
}

// A page load: the server first, exactly as without a worker. The stored
// index.html (lookUpIndex(ms), which gives undefined when there is none or
// it took longer than ms) only when the server hasn't answered within
// NAVIGATION_TIMEOUT_MS, failed, or answered with a 5xx.
// `network` is the page's fetch() promise, started by the caller.
export async function pageLoadResponse({ network, lookUpIndex, navigationTimeoutMs = NAVIGATION_TIMEOUT_MS }) {
  const first = await withTimeout(
    network.then((response) => ({ response }), () => ({ failed: true })),
    navigationTimeoutMs,
    { slow: true }
  )
  // The server's answer, unchanged (redirects included)
  if (first.response && first.response.status < 500) return first.response
  if (!first.slow) {
    // Failed, or a 5xx: the stored copy is the only way in, so it may take
    // longer to find. Without one: exactly what the browser would do anyway.
    return (await lookUpIndex(CACHE_LOOKUP_AFTER_FAILURE_MS)) || network
  }
  // Slow: the server may still answer, so don't wait long for the copy
  const stored = await lookUpIndex(CACHE_LOOKUP_TIMEOUT_MS)
  if (stored) return stored
  // The stored copy was slow to find too (storage can be slow just after the
  // phone wakes): wait for the server, and if it then fails or answers with
  // a 5xx, look for the stored copy once more
  return network.then(
    (response) => (response.status < 500
      ? response
      : lookUpIndex(CACHE_LOOKUP_AFTER_FAILURE_MS).then((again) => again || response)),
    (error) => lookUpIndex(CACHE_LOOKUP_AFTER_FAILURE_MS).then((again) => again || Promise.reject(error))
  )
}

// One of this build's /static files: from the stored copy, else the network
export async function staticFileResponse({ lookUp, fetchNetwork }) {
  return (await lookUp()) || fetchNetwork()
}
