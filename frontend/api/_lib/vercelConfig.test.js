// vercel.json's last rewrite sends every page address to the app
// (index.html), but NOT addresses under /static/. A /static file that doesn't
// exist (an old main.js after a deploy) must get a clean 404: answered with
// index.html, the phone ran a web page as code ("Unexpected token '<'") and
// could even store it under the .js address, which left the installed iPhone
// app on a blank white screen. Real files are always served first: Vercel
// only applies rewrites when no file matches. Plain Node, no packages needed.
// Run from the frontend folder with:
//   node --test api/_lib/vercelConfig.test.js

const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../../vercel.json')

const BOTS = '.*(?:facebookexternalhit|Facebot|Twitterbot|Slackbot|WhatsApp|TelegramBot|Discordbot|LinkedInBot|Pinterestbot|Pinterest/0\\.|redditbot|Applebot|Googlebot|bingbot|Embedly|Iframely|SkypeUriPreview|vkShare).*'

const rewrites = config.rewrites || []
const catchAll = rewrites[rewrites.length - 1]
// A vercel.json source like "/((?!static/).*)" as a JavaScript RegExp
const toRegExp = (source) => new RegExp(`^${source.replace(/:[A-Za-z]+/g, '[^/]+')}$`)

test('the link-preview rewrites for bots are unchanged, and come before the catch-all', () => {
  assert.deepEqual(rewrites.slice(0, -1), [
    { source: '/rounds/:code', has: [{ type: 'header', key: 'user-agent', value: BOTS }], destination: '/api/og/round?code=:code' },
    { source: '/join/:username', has: [{ type: 'header', key: 'user-agent', value: BOTS }], destination: '/api/og/invite?username=:username' },
    { source: '/j/:username/:code', has: [{ type: 'header', key: 'user-agent', value: BOTS }], destination: '/api/og/invite?username=:username' },
  ])
})

test('the catch-all sends every page to the app', () => {
  assert.equal(catchAll.destination, '/index.html')
  assert.equal(catchAll.has, undefined)
  const re = toRegExp(catchAll.source)
  for (const page of ['/', '/admin', '/handicap', '/stats', '/statistics', '/rounds/abc', '/join/sam', '/j/sam/abc',
    '/login', '/privacy', '/feed', '/profile/sam', '/staticpage', '/statics', '/u/static/x']) {
    assert.ok(re.test(page), `${page} gets index.html`)
  }
})

test('a missing /static file is NOT answered with index.html (it gets a 404)', () => {
  const re = toRegExp(catchAll.source)
  for (const file of ['/static/js/main.00000000.js', '/static/css/main.00000000.css', '/static/js/123.abcdef12.chunk.js', '/static/media/logo.abc.png']) {
    assert.ok(!re.test(file), `${file} is not rewritten`)
  }
  // ...and no other rule picks it up
  for (const rule of rewrites) {
    assert.ok(!toRegExp(rule.source).test('/static/js/main.00000000.js'), rule.source)
  }
})

test('no redirects, and the only header rules are the noindex ones for shared links', () => {
  assert.equal(config.redirects, undefined)
  assert.deepEqual((config.headers || []).map((rule) => rule.source), ['/rounds/(.*)', '/join/(.*)', '/j/(.*)'])
})
