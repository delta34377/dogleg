// Tests for api/geo.js and its helper. Plain Node, no packages needed:
//   cd frontend && node --test api/_lib/geo.test.js

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { isLimitedCountry, LIMITED_COUNTRIES } = require('./geo')
const handler = require('../geo')

function fakeResponse() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(body) { this.body = body },
  }
}

const call = (headers) => {
  const res = fakeResponse()
  handler({ headers }, res)
  return res
}

test('the EEA, the UK and Switzerland are limited', () => {
  for (const country of ['DE', 'FR', 'IE', 'NO', 'IS', 'LI', 'GB', 'CH', 'de']) {
    assert.equal(isLimitedCountry(country), true, country)
  }
  // EU 27 + Iceland, Liechtenstein, Norway + UK + Switzerland, plus 7 EU
  // places with their own country codes
  assert.equal(LIMITED_COUNTRIES.length, 39)
  assert.equal(new Set(LIMITED_COUNTRIES).size, LIMITED_COUNTRIES.length)
})

test('parts of the EU with country codes of their own are limited too', () => {
  // French Guiana, Guadeloupe, Martinique, Reunion, Mayotte, Saint-Martin, Aland
  for (const country of ['GF', 'GP', 'MQ', 'RE', 'YT', 'MF', 'AX']) {
    assert.equal(isLimitedCountry(country), true, country)
  }
})

test('the same list as the Consent Mode region in public/index.html', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8')
  const region = html.match(/region:\s*\[([^\]]*)\]/)
  assert.ok(region, 'index.html has a Consent Mode region list')
  const codes = region[1].match(/'([A-Z]{2})'/g).map((code) => code.slice(1, 3))
  assert.deepEqual([...codes].sort(), [...LIMITED_COUNTRIES].sort())
})

test('other countries are not', () => {
  for (const country of ['US', 'CA', 'AU', 'MX', 'JP', 'us']) {
    assert.equal(isLimitedCountry(country), false, country)
  }
})

test('no country, or something that is not a country code, counts as limited', () => {
  for (const value of [undefined, null, '', 'XXX', 'U', '12', 'US,DE', ' ', '<script>']) {
    assert.equal(isLimitedCountry(value), true, String(value))
  }
  assert.equal(isLimitedCountry(['US']), false, 'the first of a repeated header')
})

test('the function answers only { eea } and is never cached', () => {
  const us = call({ 'x-vercel-ip-country': 'US', 'x-forwarded-for': '203.0.113.7' })
  assert.equal(us.statusCode, 200)
  assert.deepEqual(JSON.parse(us.body), { eea: false })
  assert.equal(us.headers['cache-control'], 'private, no-store')
  assert.match(us.headers['content-type'], /^application\/json/)
  assert.doesNotMatch(us.body, /203\.0\.113\.7/)

  assert.deepEqual(JSON.parse(call({ 'x-vercel-ip-country': 'FR' }).body), { eea: true })
  assert.deepEqual(JSON.parse(call({}).body), { eea: true }, 'no header: limited')
})

test('a broken request still gets the privacy-safe answer', () => {
  const res = fakeResponse()
  handler(undefined, res)
  assert.deepEqual(JSON.parse(res.body), { eea: true })
})
