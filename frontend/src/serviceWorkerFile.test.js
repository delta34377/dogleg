// src/service-worker.js is built by Create React App (Workbox InjectManifest)
// and runs only in the browser, so Jest checks its source text. Its rules
// are tested in src/sw/swRules.test.js.
import fs from 'fs'
import path from 'path'

const source = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8')
const pkg = require('../package.json')
const [killBranch, normalBranch] = source.split(/\}\s*else\s*\{/)

test('exists, with the place the build fills in its list of files (exactly once)', () => {
  expect(source.split('self.__WB_MANIFEST').length - 1).toBe(1)
})

test('warns, at the top, never to delete it to switch it off', () => {
  expect(source.slice(0, 600)).toMatch(/NEVER DELETE THIS FILE/)
  expect(source.slice(0, 600)).toMatch(/REACT_APP_SW_OFF = 1/)
})

test('kill switch: removes its stored copy and unregisters, with no fetch handler', () => {
  expect(killBranch).toMatch(/if \(process\.env\.REACT_APP_SW_OFF === '1'\)/)
  expect(killBranch).toMatch(/caches\.delete/)
  expect(killBranch).toMatch(/self\.registration\.unregister\(\)/)
  expect(killBranch).not.toMatch(/addEventListener\('fetch'/)
  expect(killBranch).not.toMatch(/respondWith/)
})

test('normal: page loads go to the server first; only this version\'s files are stored', () => {
  expect(normalBranch).toMatch(/addEventListener\('fetch'/)
  // The decisions are the tested rules in src/sw/swRules.js
  expect(normalBranch).toMatch(/routeFor\(\{/)
  expect(normalBranch).toMatch(/route === 'page'[\s\S]*respondWith\(pageLoadResponse\(/)
  expect(normalBranch).toMatch(/route === 'static'[\s\S]*respondWith\(staticFileResponse\(/)
  expect(normalBranch).toMatch(/rangeHeader: request\.headers\.has\('range'\)/)
  expect(normalBranch).toMatch(/isUnsafeToPrecache\(/)
  expect(normalBranch).toMatch(/precache\(MANIFEST\)/)
  // A new version takes over at once (see the comments in the file)
  expect(normalBranch).toMatch(/self\.skipWaiting\(\)/)
  expect(normalBranch).toMatch(/clientsClaim\(\)/)
  expect(normalBranch).toMatch(/cleanupOutdatedCaches\(\)/)
  // No cache-first page shell, no runtime caching, no navigation preload
  expect(source).not.toMatch(/precacheAndRoute|NavigationRoute|createHandlerBoundToURL|registerRoute|navigationPreload/)
  expect(source).not.toMatch(/cache\.put|caches\.open/)
})

test('package.json pins the Workbox packages the worker imports, at the versions react-scripts uses', () => {
  for (const name of ['workbox-core', 'workbox-precaching']) {
    expect(source).toContain(`from '${name}'`)
    expect(pkg.dependencies[name]).toBe(require(`${name}/package.json`).version)
  }
})
