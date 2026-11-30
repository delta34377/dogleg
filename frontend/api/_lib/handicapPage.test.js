// The handicap calculator page (/handicap) is an ads landing page that
// search engines should list: vercel.json must never send it a noindex
// header or send its visitors (or bots) anywhere but the app. Plain Node,
// no packages needed. Run from the frontend folder with:
//   node --test api/_lib/handicapPage.test.js

const test = require('node:test')
const assert = require('node:assert/strict')
const config = require('../../vercel.json')

// vercel.json's sources: "(.*)" is any rest of the path, ":name" one segment
const toRegExp = (source) =>
  new RegExp(`^${source.replace(/:[A-Za-z]+/g, '[^/]+')}$`)

test('vercel.json sends no noindex (or any other header rule) to /handicap', () => {
  for (const rule of config.headers || []) {
    assert.ok(!toRegExp(rule.source).test('/handicap'), `the header rule for ${rule.source} doesn't match /handicap`)
  }
})

test('vercel.json serves /handicap as the app itself, to people and to search bots', () => {
  const matching = (config.rewrites || []).filter((rule) => toRegExp(rule.source).test('/handicap'))
  assert.deepEqual(matching.map((rule) => rule.destination), ['/index.html'], 'only the app catch-all applies')
  assert.equal(matching[0].has, undefined)
  assert.equal((config.redirects || []).some((rule) => toRegExp(rule.source).test('/handicap')), false, 'no redirect')
})
