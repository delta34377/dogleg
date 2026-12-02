/* eslint-disable no-restricted-globals */
// Dogleg's service worker.
//
// !!! NEVER DELETE THIS FILE, AND NEVER REVERT THE PULL REQUEST THAT ADDED IT,
// !!! TO SWITCH THE WORKER OFF. Phones keep an installed worker until they
// !!! download one that removes itself. To switch it off, use the kill switch:
// !!!   Vercel > Settings > Environment Variables: REACT_APP_SW_OFF = 1
// !!!   (Production), then redeploy. Steps: docs/ai_context.md.
//
// What it does: it keeps a copy of THIS version of the app on the phone (its
// index.html and its /static code, styles and images; nothing else, no
// personal data), so the installed iPhone app still opens when the network
// is slow or gone, for example when the phone has just woken up. Built by
// Create React App (Workbox InjectManifest), registered only in the
// installed iPhone app by src/serviceWorkerRegistration.js.
//
// - Page loads: the server first, exactly as without a worker. Only if it
//   hasn't answered within 3 s, fails, or answers with a 5xx, the stored
//   index.html is used. Page responses are never stored, so addresses (with
//   gclid/utm) never land on the phone. A phone whose connection answers
//   within 3 s gets the newest deploy; right after a deploy, a slower launch
//   opens the PREVIOUS version from the stored copy, and the new worker
//   takes over a few seconds later (importWithRecovery then reloads once
//   into the new version when an old page file is missing).
// - /static files of this version: from the stored copy.
// - Everything else (/api, /_vercel, Supabase, Google, other files, older
//   versions' files): not touched at all.
// The rules are in src/sw/swRules.js (tested in src/sw/swRules.test.js).
import { clientsClaim } from 'workbox-core'
import { addPlugins, cleanupOutdatedCaches, matchPrecache, precache } from 'workbox-precaching'
import {
  CACHE_LOOKUP_TIMEOUT_MS,
  isAppCodeCache,
  isUnsafeToPrecache,
  pageLoadResponse,
  routeFor,
  staticFileResponse,
  withTimeout,
} from './sw/swRules'

// This build's files, filled in by the build (Workbox needs this exact text)
const MANIFEST = self.__WB_MANIFEST

if (process.env.REACT_APP_SW_OFF === '1') {
  // KILL SWITCH: take over at once, delete the stored copy, unregister.
  // No fetch handler, so every request goes to the network as before.
  self.addEventListener('install', () => self.skipWaiting())
  self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
      try {
        const names = await caches.keys()
        await Promise.all(names.filter(isAppCodeCache).map((name) => caches.delete(name)))
      } finally {
        await self.registration.unregister()
      }
    })())
  })
} else {
  const STATIC_FILES = new Set(
    MANIFEST.map((entry) => new URL(entry.url, self.location.href).pathname)
      .filter((path) => path.startsWith('/static/'))
  )

  // A new version takes over as soon as it is installed. A page still open
  // on the old version that then needs an old file gets the network's 404,
  // and importWithRecovery (src/App.js) reloads it into the new version.
  self.addEventListener('install', () => self.skipWaiting())
  clientsClaim()
  cleanupOutdatedCaches()
  // Never store a bad response (see isUnsafeToPrecache): the install fails
  // instead, and the version already on the phone stays
  addPlugins([{
    cacheWillUpdate: async ({ request, response }) =>
      (isUnsafeToPrecache(request.url, response) ? null : response),
  }])
  precache(MANIFEST)

  const lookUp = (url, ms = CACHE_LOOKUP_TIMEOUT_MS) =>
    withTimeout(matchPrecache(url).catch(() => undefined), ms, undefined)

  // Page loads and static files: the rules (and their tests) are in
  // src/sw/swRules.js
  self.addEventListener('fetch', (event) => {
    const { request } = event
    let url
    try { url = new URL(request.url) } catch { return }
    const route = routeFor({
      method: request.method,
      mode: request.mode,
      url,
      rangeHeader: request.headers.has('range'),
      selfOrigin: self.location.origin,
      staticFiles: STATIC_FILES,
    })
    if (route === 'page') {
      event.respondWith(pageLoadResponse({
        network: fetch(request),
        lookUpIndex: (ms) => lookUp('/index.html', ms),
      }))
    } else if (route === 'static') {
      event.respondWith(staticFileResponse({
        lookUp: () => lookUp(request.url),
        fetchNetwork: () => fetch(request),
      }))
    }
  })
}
