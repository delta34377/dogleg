// Tests for the claim link previews (claimPreview.js) and api/og/claim.js.
// Plain Node, no packages needed. Run from the frontend folder with:
//   node --test api/_lib/claimPreview.test.js
// (The app's own `npm test` only looks inside src/, so it doesn't run these.)

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  isValidClaimToken,
  formatClaimDay,
  teesText,
  describeClaim,
  buildClaimPreviewHtml,
  buildUnavailableClaimHtml,
  fetchPublicClaim,
} = require('./claimPreview')
const { renderPage, DEFAULT_DESCRIPTION } = require('./roundPreview')
const handler = require('../og/claim')

const TOKEN = 'k7fx9mqa2bcd'

// What get_public_claim answers for a group link (database/claim_links.sql)
const groupPayload = () => ({
  status: 'ok',
  kind: 'group',
  mutual_follow: true,
  round: {
    code: 'UM6QVL', place: 'Rancho Park Golf Course', played_on: '2026-12-06', tee_name: 'Blue',
    holes: 18, score_min: 18, score_max: 200,
  },
  poster: { username: 'mike', name: 'mike', avatar_url: null, score: 84 },
  slots: [{ row_id: '11111111-1111-4111-8111-111111111111', name: 'Jake' }, { row_id: '22222222-2222-4222-8222-222222222222', name: 'Dave' }],
  claimed: ['sam_g'],
  viewer: null,
})

const namePayload = () => ({
  ...groupPayload(),
  kind: 'name',
  slots: [{ row_id: '11111111-1111-4111-8111-111111111111', name: 'Jake' }],
  claimed: [],
})

// Pulls the content="" of one <meta property|name="..."> tag
const metaContent = (html, key) => {
  const match = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html)
  return match ? match[1] : null
}

test('isValidClaimToken: 12 characters from the claim alphabet only', () => {
  assert.ok(isValidClaimToken(TOKEN))
  assert.ok(isValidClaimToken(TOKEN.toUpperCase()))
  for (const bad of ['', 'k7fx9mqa2bc', 'k7fx9mqa2bcde', 'k7fx9mqa2bc1', 'k7fx9mqa2bco', 'k7fx9mqa2bcl', 'k7fx9mqa2bci',
    'k7fx9mqa2bc0', '<script>abcd', 'k7fx9mqa2bc ', null, undefined, 42, {}]) {
    assert.ok(!isValidClaimToken(bad), `${bad} is not a token`)
  }
})

test('formatClaimDay uses the date as written', () => {
  assert.equal(formatClaimDay('2026-12-06'), 'Sunday, Dec 6')
  assert.equal(formatClaimDay('2026-12-05'), 'Saturday, Dec 5')
  assert.equal(formatClaimDay('2026-12-06T23:30:00-08:00'), 'Sunday, Dec 6')
  assert.equal(formatClaimDay('2026-02-30'), '')
  assert.equal(formatClaimDay('yesterday'), '')
  assert.equal(formatClaimDay(null), '')
})

test('teesText adds "tees" unless the name already says it', () => {
  assert.equal(teesText('Blue'), 'Blue tees')
  assert.equal(teesText('Blue tees'), 'Blue tees')
  assert.equal(teesText('Championship Tee'), 'Championship Tee')
  assert.equal(teesText('  '), '')
  assert.equal(teesText(null), '')
})

test('describeClaim: a group link names the poster and the place, never a name or a score', () => {
  const { title, description } = describeClaim(groupPayload())
  assert.equal(title, 'mike logged your round at Rancho Park Golf Course')
  assert.equal(description, 'Sunday, Dec 6 · Blue tees · Tap your name to claim your round')
  for (const text of [title, description]) {
    assert.ok(!/Jake|Dave|sam_g|84/.test(text), text)
  }
})

test('describeClaim: a one-name link names that person (and only them)', () => {
  const { title, description } = describeClaim(namePayload())
  assert.equal(title, 'Jake, mike logged your round at Rancho Park Golf Course')
  assert.equal(description, 'Sunday, Dec 6 · Blue tees · Tap to claim your round')
  assert.ok(!/84/.test(title + description))
})

test('describeClaim: an already claimed one-name link has the group title and no call to claim', () => {
  const payload = { ...namePayload(), slots: [], claimed: ['jake_g'] }
  const { title, description } = describeClaim(payload)
  assert.equal(title, 'mike logged your round at Rancho Park Golf Course')
  // The page says the round has been claimed, so the preview doesn't ask anyone to tap
  assert.equal(description, 'Sunday, Dec 6 · Blue tees')
  assert.ok(!/jake_g|Tap/.test(title + description))
})

test('describeClaim: a group link with every name claimed asks nobody to tap', () => {
  const payload = { ...groupPayload(), slots: [], claimed: ['jake_g', 'sam_g'] }
  assert.equal(describeClaim(payload).description, 'Sunday, Dec 6 · Blue tees')
  // ...and with no day or tees either, it still says something
  payload.round = { holes: 18 }
  assert.equal(describeClaim(payload).description, DEFAULT_DESCRIPTION)
})

test('describeClaim copes with missing pieces (no place, no tees, no day)', () => {
  const payload = groupPayload()
  payload.round = { holes: 18 }
  const { title, description } = describeClaim(payload)
  assert.equal(title, 'mike logged your round')
  assert.equal(description, 'Tap your name to claim your round')
  // The poster's name setting (first names) is used when the database sends it
  const firstName = groupPayload()
  firstName.poster.name = 'Mike'
  assert.equal(describeClaim(firstName).title, 'Mike logged your round at Rancho Park Golf Course')
  assert.equal(describeClaim(null).title, 'A friend logged your round')
})

test('buildClaimPreviewHtml: stock image, noindex, the claim link and its own link text', () => {
  const html = buildClaimPreviewHtml({ payload: groupPayload(), host: 'dogleg.io', token: TOKEN })
  assert.equal(metaContent(html, 'og:title'), 'mike logged your round at Rancho Park Golf Course')
  assert.equal(metaContent(html, 'og:description'), 'Sunday, Dec 6 · Blue tees · Tap your name to claim your round')
  assert.equal(metaContent(html, 'og:site_name'), 'Dogleg')
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-image.png')
  assert.equal(metaContent(html, 'og:image:width'), '1200')
  assert.equal(metaContent(html, 'og:image:height'), '630')
  assert.equal(metaContent(html, 'og:url'), `https://www.dogleg.io/c/${TOKEN}`)
  assert.equal(metaContent(html, 'robots'), 'noindex')
  assert.ok(html.includes(`<link rel="canonical" href="https://www.dogleg.io/c/${TOKEN}">`))
  assert.ok(html.includes('>Claim your round on Dogleg</a>'))
  assert.ok(!html.includes('See this round on Dogleg'))
})

test('buildClaimPreviewHtml escapes everything that came from golfers', () => {
  const payload = namePayload()
  payload.slots[0].name = '<img src=x onerror=alert(1)>'
  payload.poster.name = '"><script>alert(1)</script>'
  payload.round.place = "O'Hare & <Sons>"
  payload.round.tee_name = '`Blue`'
  const html = buildClaimPreviewHtml({ payload, host: 'evil.com"><script>', token: TOKEN })
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img src=x'))
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(html.includes('O&#39;Hare &amp; &lt;Sons&gt;'))
  assert.ok(html.includes('&#96;Blue&#96; tees'))
  // A junk host falls back to www.dogleg.io
  assert.equal(metaContent(html, 'og:url'), `https://www.dogleg.io/c/${TOKEN}`)
})

test('buildUnavailableClaimHtml says nothing about the link', () => {
  const html = buildUnavailableClaimHtml({ host: 'www.dogleg.io', token: TOKEN })
  assert.equal(metaContent(html, 'og:title'), 'Dogleg')
  assert.equal(metaContent(html, 'og:description'), DEFAULT_DESCRIPTION)
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-image.png')
  assert.equal(metaContent(html, 'og:url'), `https://www.dogleg.io/c/${TOKEN}`)
  assert.equal(metaContent(html, 'robots'), 'noindex')
  // A token that can't be one never reaches the page
  const bad = buildUnavailableClaimHtml({ host: 'www.dogleg.io', token: '<script>' })
  assert.equal(metaContent(bad, 'og:url'), 'https://www.dogleg.io/')
  assert.ok(!bad.includes('<script>'))
})

test('renderPage keeps the round preview link text by default', () => {
  const html = renderPage({ title: 't', description: 'd', url: 'https://www.dogleg.io/', image: 'https://www.dogleg.io/og-image.png' })
  assert.ok(html.includes('>See this round on Dogleg</a>'))
})

test('fetchPublicClaim sends only the token (never p_count_open) with the anon key', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    return { ok: true, json: async () => groupPayload() }
  }
  const env = { REACT_APP_SUPABASE_URL: 'https://abc.supabase.co/', REACT_APP_SUPABASE_ANON_KEY: 'anon' }
  const data = await fetchPublicClaim(TOKEN.toUpperCase(), { fetchImpl, env })
  assert.equal(data.kind, 'group')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://abc.supabase.co/rest/v1/rpc/get_public_claim')
  assert.equal(calls[0].options.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].options.body), { p_token: TOKEN })
  assert.ok(!calls[0].options.body.includes('p_count_open'))
  assert.equal(calls[0].options.headers.apikey, 'anon')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer anon')
})

test('fetchPublicClaim returns null for unavailable links, errors, bad tokens and missing settings', async () => {
  const env = { REACT_APP_SUPABASE_URL: 'https://abc.supabase.co', REACT_APP_SUPABASE_ANON_KEY: 'anon' }
  const answer = (body, ok = true) => async () => ({ ok, json: async () => body })
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: answer({ status: 'unavailable' }), env }), null)
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: answer(groupPayload(), false), env }), null)
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: answer(null), env }), null)
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: async () => { throw new Error('down') }, env }), null)
  // Every name taken off and nobody claimed: the claim page says unavailable, so the preview does too
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: answer({ ...groupPayload(), slots: [], claimed: [] }), env }), null)
  // A link whose names were all claimed still previews
  assert.deepEqual(await fetchPublicClaim(TOKEN, { fetchImpl: answer({ ...groupPayload(), slots: [] }), env }),
    { ...groupPayload(), slots: [] })
  let called = false
  const spy = async () => { called = true; return { ok: true, json: async () => groupPayload() } }
  assert.equal(await fetchPublicClaim('not-a-token', { fetchImpl: spy, env }), null)
  assert.equal(await fetchPublicClaim(TOKEN, { fetchImpl: spy, env: {} }), null)
  assert.equal(called, false)
})

const fakeResponse = () => ({
  statusCode: null,
  headers: {},
  body: null,
  setHeader(name, value) { this.headers[name.toLowerCase()] = value },
  end(body) { this.body = body },
})

test('handler answers 200 with the claim preview, cached for a minute', async (t) => {
  const originalFetch = global.fetch
  t.after(() => { global.fetch = originalFetch })
  process.env.REACT_APP_SUPABASE_URL = 'https://abc.supabase.co'
  process.env.REACT_APP_SUPABASE_ANON_KEY = 'k'
  let body = null
  global.fetch = async (url, options) => {
    body = options.body
    return { ok: true, json: async () => namePayload() }
  }

  const res = fakeResponse()
  await handler({ query: { token: TOKEN }, headers: { host: 'dogleg.io' }, url: `/api/og/claim?token=${TOKEN}` }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(res.headers['cache-control'], 'public, s-maxage=60')
  assert.equal(metaContent(res.body, 'og:title'), 'Jake, mike logged your round at Rancho Park Golf Course')
  assert.deepEqual(JSON.parse(body), { p_token: TOKEN })
})

test('handler never fails: the plain preview with 200 when the database is down or the token is bad', async (t) => {
  const originalFetch = global.fetch
  t.after(() => { global.fetch = originalFetch })
  process.env.REACT_APP_SUPABASE_URL = 'https://abc.supabase.co'
  process.env.REACT_APP_SUPABASE_ANON_KEY = 'k'
  global.fetch = async () => { throw new Error('boom') }

  const res = fakeResponse()
  // No req.query here: the token is read from the URL instead
  await handler({ headers: { 'x-forwarded-host': 'dogleg.io' }, url: `/api/og/claim?token=${TOKEN}` }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cache-control'], 'public, s-maxage=60')
  assert.equal(metaContent(res.body, 'og:title'), 'Dogleg')
  assert.equal(metaContent(res.body, 'og:url'), `https://www.dogleg.io/c/${TOKEN}`)

  const bad = fakeResponse()
  await handler({ query: { token: '<script>' }, headers: {}, url: '/api/og/claim' }, bad)
  assert.equal(bad.statusCode, 200)
  assert.equal(metaContent(bad.body, 'og:url'), 'https://www.dogleg.io/')
})

test('vercel.json sends preview bots on claim links to the claim preview, and noindexes /c/', () => {
  const config = require('../../vercel.json')
  const roundRule = config.rewrites.find((rule) => rule.source === '/rounds/:code')
  const claimRule = config.rewrites.find((rule) => rule.source === '/c/:token')
  assert.ok(claimRule, 'there is a claim rule')
  assert.equal(claimRule.destination, '/api/og/claim?token=:token')
  assert.deepEqual(claimRule.has, roundRule.has, 'same bot rule as round links')
  const bot = new RegExp(`^${claimRule.has[0].value}$`)
  assert.ok(bot.test('WhatsApp/2.23.20.0 A'))
  assert.ok(!bot.test('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'))

  const robots = config.headers.find((rule) => rule.source === '/c/(.*)')
  assert.ok(robots, 'there is a noindex rule for /c/...')
  assert.equal(robots.has, undefined, 'applies to every visitor, not only bots')
  assert.deepEqual(robots.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }])
})
