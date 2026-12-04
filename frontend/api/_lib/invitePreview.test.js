// Tests for the invite link previews and the api/og/invite.js function.
// Plain Node, no packages needed. Run from the frontend folder with:
//   node --test api/_lib/invitePreview.test.js

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {
  isValidInviteUsername,
  isRecapCode,
  recapSeasonYear,
  previewCacheSeconds,
  buildInvitePreviewHtml,
  INVITE_DESCRIPTION,
  RECAP_DESCRIPTION,
} = require('./invitePreview')
const handler = require('../og/invite')

// Dates for the recap season (1 December to 15 January, New York time)
const IN_SEASON = new Date('2026-12-14T17:00:00Z')
const IN_JANUARY = new Date('2027-01-10T17:00:00Z')
const BEFORE_SEASON = new Date('2026-11-30T17:00:00Z')
const AFTER_SEASON = new Date('2027-01-16T17:00:00Z')

// Pulls the content="" of one <meta property|name="..."> tag
const metaContent = (html, key) => {
  const match = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`).exec(html)
  return match ? match[1] : null
}

// A minimal stand-in for Node's response object
function fakeResponse() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(body) { this.body = body },
  }
}

test('isValidInviteUsername accepts usernames only', () => {
  for (const ok of ['alex_fairway', 'abc', 'a'.repeat(20), 'Golfer_99']) {
    assert.equal(isValidInviteUsername(ok), true, ok)
  }
  for (const bad of ['', 'ab', 'a'.repeat(21), 'alex fairway', 'alex.fairway', 'alex-f', '<script>', '"><img', '../etc', 'émile', undefined, null, 42, ['alex_fairway']]) {
    assert.equal(isValidInviteUsername(bad), false, String(bad))
  }
})

test('buildInvitePreviewHtml names the inviter in the preview tags', () => {
  const html = buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway' })
  assert.equal(metaContent(html, 'og:title'), 'Join @alex_fairway on Dogleg')
  assert.equal(metaContent(html, 'twitter:title'), 'Join @alex_fairway on Dogleg')
  assert.equal(metaContent(html, 'og:description'), INVITE_DESCRIPTION.replace(/'/g, '&#39;'))
  assert.equal(metaContent(html, 'og:url'), 'https://www.dogleg.io/join/alex_fairway')
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-image.png')
  assert.equal(metaContent(html, 'og:image:width'), '1200')
  assert.equal(metaContent(html, 'og:image:height'), '630')
  assert.equal(metaContent(html, 'twitter:card'), 'summary_large_image')
  assert.equal(metaContent(html, 'robots'), 'noindex')
  assert.match(html, /<title>Join @alex_fairway on Dogleg<\/title>/)
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.dogleg\.io\/join\/alex_fairway">/)
})

test('the description matches the landing page pitch', () => {
  assert.match(INVITE_DESCRIPTION, /Strava for golf/)
  assert.match(INVITE_DESCRIPTION, /handicap/)
  assert.match(INVITE_DESCRIPTION, /Dogleg Score/)
})

test('a bad username gets the generic Dogleg preview and never reaches the page', () => {
  for (const username of ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'ab', '', undefined, 'a b']) {
    const html = buildInvitePreviewHtml({ host: 'www.dogleg.io', username })
    assert.equal(metaContent(html, 'og:title'), 'Dogleg.io - The Strava for Golf')
    assert.equal(metaContent(html, 'og:url'), 'https://www.dogleg.io/')
    assert.equal(metaContent(html, 'robots'), 'noindex')
    assert.ok(!html.includes('<script'), 'no script tag')
    assert.ok(!html.includes('<img'), 'no img tag')
    assert.ok(!html.includes('onerror'), 'nothing from the username')
  }
})

test('a junk host falls back to www.dogleg.io', () => {
  const html = buildInvitePreviewHtml({ host: 'evil.com/"><script>', username: 'alex_fairway' })
  assert.equal(metaContent(html, 'og:url'), 'https://www.dogleg.io/join/alex_fairway')
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-image.png')
  assert.ok(!html.includes('<script'))
})

test('handler answers 200 with the invite preview', () => {
  const res = fakeResponse()
  handler({ query: { username: 'alex_fairway' }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(res.headers['cache-control'], 'public, s-maxage=86400')
  assert.equal(metaContent(res.body, 'og:title'), 'Join @alex_fairway on Dogleg')
  assert.equal(metaContent(res.body, 'og:url'), 'https://www.dogleg.io/join/alex_fairway')
  assert.equal(metaContent(res.body, 'robots'), 'noindex')
})

test('handler reads the username from the URL and prefers the forwarded host', () => {
  const res = fakeResponse()
  // No req.query here: the username is read from the URL instead
  handler({ headers: { 'x-forwarded-host': 'www.dogleg.io', host: 'internal' }, url: '/api/og/invite?username=pal_99' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(metaContent(res.body, 'og:title'), 'Join @pal_99 on Dogleg')
  assert.equal(metaContent(res.body, 'og:url'), 'https://www.dogleg.io/join/pal_99')
})

test('handler never fails: a bad or missing username gets the generic preview with 200', () => {
  const bad = fakeResponse()
  handler({ query: { username: '<script>' }, headers: {}, url: '/api/og/invite' }, bad)
  assert.equal(bad.statusCode, 200)
  assert.equal(metaContent(bad.body, 'og:title'), 'Dogleg.io - The Strava for Golf')
  assert.equal(metaContent(bad.body, 'og:url'), 'https://www.dogleg.io/')
  assert.ok(!bad.body.includes('<script>'))

  // ?username=a&username=b arrives as an array
  const twice = fakeResponse()
  handler({ query: { username: ['alex_fairway', 'pal'] }, headers: {}, url: '/api/og/invite?username=alex_fairway&username=pal' }, twice)
  assert.equal(twice.statusCode, 200)
  assert.equal(metaContent(twice.body, 'og:title'), 'Join @alex_fairway on Dogleg')

  const missing = fakeResponse()
  handler({ headers: undefined, url: undefined }, missing)
  assert.equal(missing.statusCode, 200)
  assert.equal(metaContent(missing.body, 'og:title'), 'Dogleg.io - The Strava for Golf')
})

// vercel.json: preview bots opening /join/... go to the function, with the
// exact same bot rule as round links; everyone else gets the app.
test('vercel.json sends preview bots on invite links to the invite preview', () => {
  const config = require('../../vercel.json')
  const roundRule = config.rewrites.find((rule) => rule.source === '/rounds/:code')
  const inviteRule = config.rewrites.find((rule) => rule.source === '/join/:username')
  assert.ok(inviteRule, 'there is an invite rule')
  assert.equal(inviteRule.destination, '/api/og/invite?username=:username')
  assert.deepEqual(inviteRule.has, roundRule.has, 'same bot rule as round links')

  // The short path printed in share images (/j/<username>/<code>) gets the
  // same preview as /join/<username>
  // (with its code, so /j/<username>/r can get the year film's preview)
  const shortRule = config.rewrites.find((rule) => rule.source === '/j/:username/:code')
  assert.ok(shortRule, 'there is a rule for the short path')
  assert.equal(shortRule.destination, '/api/og/invite?username=:username&code=:code')
  assert.deepEqual(shortRule.has, roundRule.has, 'same bot rule for the short path')

  // Order: round rule, invite rules, the claim link rule (claimPreview.test.js),
  // then the app for everything else (except /static/: a missing code file
  // gets a 404, see vercelConfig.test.js)
  assert.deepEqual(config.rewrites.map((rule) => rule.source), ['/rounds/:code', '/join/:username', '/j/:username/:code', '/c/:token', '/((?!static/).*)'])
  assert.deepEqual(config.rewrites[config.rewrites.length - 1], { source: '/((?!static/).*)', destination: '/index.html' })

  const bot = new RegExp(`^${inviteRule.has[0].value}$`)
  assert.ok(bot.test('WhatsApp/2.23.20.0 A'))
  assert.ok(bot.test('Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'))
  assert.ok(!bot.test('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'))
})

test('vercel.json sends X-Robots-Tag: noindex on invite pages (both paths), and only on round, invite and claim pages', () => {
  const config = require('../../vercel.json')
  const robotsRules = config.headers.filter((rule) =>
    rule.headers.some((h) => h.key.toLowerCase() === 'x-robots-tag'))
  const inviteRule = robotsRules.find((rule) => rule.source === '/join/(.*)')
  assert.ok(inviteRule, 'there is a rule for /join/...')
  assert.equal(inviteRule.has, undefined, 'applies to every visitor, not only bots')
  assert.deepEqual(inviteRule.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }])

  const shortRule = robotsRules.find((rule) => rule.source === '/j/(.*)')
  assert.ok(shortRule, 'there is a rule for /j/...')
  assert.equal(shortRule.has, undefined, 'applies to every visitor, not only bots')
  assert.deepEqual(shortRule.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }])

  const noindexed = (path) => robotsRules.some((rule) => new RegExp(`^${rule.source}$`).test(path))
  for (const path of ['/join/alex_fairway', '/j/alex_fairway/r', '/rounds/UM6QVL', '/c/k7fx9mqa2bcd']) {
    assert.ok(noindexed(path), `noindex on ${path}`)
  }
  for (const path of ['/', '/feed', '/profile/alex_fairway', '/privacy', '/join', '/rounds', '/j', '/c']) {
    assert.ok(!noindexed(path), `no noindex on ${path}`)
  }
})

// ---- The year film's link: /j/<username>/r in the recap season ----------

// Today's invite preview for alex_fairway, byte for byte (what the page
// answered before the recap preview existed)
const TODAYS_INVITE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Join @alex_fairway on Dogleg</title>
<meta name="description" content="The Strava for golf: an automatic handicap, a 0-10 Dogleg Score for every round, and a feed of your friends&#39; golf. Post a round in 30 seconds.">
<meta name="robots" content="noindex">
<link rel="canonical" href="https://www.dogleg.io/join/alex_fairway">
<meta property="og:site_name" content="Dogleg">
<meta property="og:type" content="website">
<meta property="og:title" content="Join @alex_fairway on Dogleg">
<meta property="og:description" content="The Strava for golf: an automatic handicap, a 0-10 Dogleg Score for every round, and a feed of your friends&#39; golf. Post a round in 30 seconds.">
<meta property="og:url" content="https://www.dogleg.io/join/alex_fairway">
<meta property="og:image" content="https://www.dogleg.io/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Join @alex_fairway on Dogleg">
<meta name="twitter:description" content="The Strava for golf: an automatic handicap, a 0-10 Dogleg Score for every round, and a feed of your friends&#39; golf. Post a round in 30 seconds.">
<meta name="twitter:image" content="https://www.dogleg.io/og-image.png">
</head>
<body>
<h1>Join @alex_fairway on Dogleg</h1>
<p>The Strava for golf: an automatic handicap, a 0-10 Dogleg Score for every round, and a feed of your friends&#39; golf. Post a round in 30 seconds.</p>
<p><a href="https://www.dogleg.io/join/alex_fairway">Join @alex_fairway on Dogleg</a></p>
</body>
</html>
`

test('the invite preview without a code is exactly what it was', () => {
  for (const now of [IN_SEASON, BEFORE_SEASON, AFTER_SEASON]) {
    assert.equal(buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', now }), TODAYS_INVITE_HTML)
  }
  assert.equal(buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway' }), TODAYS_INVITE_HTML)
})

test('isRecapCode: r in any case, nothing else', () => {
  assert.equal(isRecapCode('r'), true)
  assert.equal(isRecapCode('R'), true)
  for (const other of ['c', 'C', '', 'rr', ' r', 'r ', 'recap', ['r'], null, undefined, 1]) {
    assert.equal(isRecapCode(other), false, String(other))
  }
})

test('recapSeasonYear: 1 December to 15 January on New York time, else null', () => {
  const cases = [
    // [moment, year or null]
    ['2026-11-30T12:00:00Z', null],
    ['2026-12-01T04:59:59Z', null], // 23:59:59 on 30 Nov in New York
    ['2026-12-01T05:00:00Z', 2026], // midnight, 1 Dec in New York
    ['2026-12-14T17:00:00Z', 2026],
    ['2026-12-31T23:59:59Z', 2026],
    ['2027-01-01T03:00:00Z', 2026], // still 31 Dec in New York
    ['2027-01-01T12:00:00Z', 2026], // January: last year's film
    ['2027-01-15T12:00:00Z', 2026],
    ['2027-01-16T04:59:59Z', 2026], // 23:59:59 on 15 Jan in New York
    ['2027-01-16T05:00:00Z', null],
    ['2027-02-01T12:00:00Z', null],
    ['2026-06-15T12:00:00Z', null],
    ['2025-12-24T12:00:00Z', 2025],
  ]
  for (const [moment, year] of cases) {
    assert.equal(recapSeasonYear(new Date(moment)), year, moment)
  }
  // A time as a number works too; a date that isn't one is out of season
  assert.equal(recapSeasonYear(Date.parse('2026-12-14T17:00:00Z')), 2026)
  assert.equal(recapSeasonYear(new Date('nope')), null)
  assert.equal(recapSeasonYear(NaN), null)
})

test('/j/<username>/r in the season: the year film preview', () => {
  const html = buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', code: 'r', now: IN_SEASON })
  const title = '@alex_fairway&#39;s 2026 in golf'
  assert.equal(metaContent(html, 'og:title'), title)
  assert.equal(metaContent(html, 'twitter:title'), title)
  assert.match(html, /<title>@alex_fairway&#39;s 2026 in golf<\/title>/)
  assert.match(html, /<h1>@alex_fairway&#39;s 2026 in golf<\/h1>/)
  assert.equal(RECAP_DESCRIPTION, 'Make yours: add a few rounds you remember and get your own film and a handicap estimate.')
  assert.equal(metaContent(html, 'description'), RECAP_DESCRIPTION)
  assert.equal(metaContent(html, 'og:description'), RECAP_DESCRIPTION)
  assert.equal(metaContent(html, 'twitter:description'), RECAP_DESCRIPTION)
  assert.equal(metaContent(html, 'og:url'), 'https://www.dogleg.io/j/alex_fairway/r')
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.dogleg\.io\/j\/alex_fairway\/r">/)
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-recap-v2.png')
  assert.equal(metaContent(html, 'twitter:image'), 'https://www.dogleg.io/og-recap-v2.png')
  assert.equal(metaContent(html, 'og:image:width'), '1200')
  assert.equal(metaContent(html, 'og:image:height'), '630')
  assert.equal(metaContent(html, 'twitter:card'), 'summary_large_image')
  // Still kept out of search results
  assert.equal(metaContent(html, 'robots'), 'noindex')
  assert.match(html, /<a href="https:\/\/www\.dogleg\.io\/j\/alex_fairway\/r">Make your own film on Dogleg<\/a>/)
  // Only the username from the link: no name, no numbers from the film
  assert.ok(!/Join @alex_fairway/.test(html))
  assert.ok(!html.includes('og-image.png'))
})

test('the recap preview never uses words the ads rules keep out of ads copy', () => {
  const html = buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', code: 'r', now: IN_SEASON })
  for (const word of [/official/i, /USGA/, /GHIN/, /Handicap Index/]) {
    assert.ok(!word.test(html), String(word))
  }
})

test('in January the preview is about last year, and R works like r', () => {
  const january = buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', code: 'r', now: IN_JANUARY })
  assert.equal(metaContent(january, 'og:title'), '@alex_fairway&#39;s 2026 in golf')

  const upper = buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'Golfer_99', code: 'R', now: IN_SEASON })
  assert.equal(metaContent(upper, 'og:title'), '@Golfer_99&#39;s 2026 in golf')
  // The link it points to always uses the lower-case code
  assert.equal(metaContent(upper, 'og:url'), 'https://www.dogleg.io/j/Golfer_99/r')
})

test('outside the season /j/<username>/r gets today\'s invite preview, byte for byte', () => {
  for (const now of [BEFORE_SEASON, AFTER_SEASON, new Date('2026-07-04T12:00:00Z')]) {
    for (const code of ['r', 'R']) {
      assert.equal(buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', code, now }), TODAYS_INVITE_HTML, `${code} ${now.toISOString()}`)
    }
  }
})

test('any other code, or none, gets today\'s invite preview in the season too', () => {
  for (const code of ['c', 'C', 'zz', '', 'rr', undefined, null, ['r'], 7]) {
    assert.equal(buildInvitePreviewHtml({ host: 'www.dogleg.io', username: 'alex_fairway', code, now: IN_SEASON }), TODAYS_INVITE_HTML, String(code))
  }
})

test('a bad username with code r gets the generic preview, in season or not', () => {
  for (const now of [IN_SEASON, BEFORE_SEASON]) {
    for (const username of ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'ab', '', undefined, "o'brien"]) {
      const html = buildInvitePreviewHtml({ host: 'www.dogleg.io', username, code: 'r', now })
      assert.equal(html, buildInvitePreviewHtml({ host: 'www.dogleg.io', username }))
      assert.equal(metaContent(html, 'og:title'), 'Dogleg.io - The Strava for Golf')
      assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-image.png')
      assert.ok(!html.includes('<script'))
      assert.ok(!html.includes('onerror'))
      assert.ok(!html.includes('in golf'))
    }
  }
})

test('previewCacheSeconds: an hour only when the season starts or ends within a day (New York time)', () => {
  const at = (iso) => previewCacheSeconds('r', new Date(iso))
  // 30 Nov, New York: the season starts within a day
  assert.equal(at('2026-11-30T05:30:00Z'), 3600)
  assert.equal(at('2026-11-29T04:59:00Z'), 86400)
  // in the season, the year doesn't change at New Year
  assert.equal(at('2026-12-01T05:00:00Z'), 86400)
  assert.equal(at('2026-12-31T23:00:00Z'), 86400)
  // 15 Jan, New York: the season ends within a day
  assert.equal(at('2027-01-15T04:00:00Z'), 86400)
  assert.equal(at('2027-01-15T06:00:00Z'), 3600)
  assert.equal(at('2027-01-16T04:59:00Z'), 3600)
  assert.equal(at('2027-01-16T05:00:00Z'), 86400)
  assert.equal(at('2026-07-04T12:00:00Z'), 86400)
  // other codes and no code: a day, always
  assert.equal(previewCacheSeconds('c', new Date('2026-11-30T17:00:00Z')), 86400)
  assert.equal(previewCacheSeconds('', new Date('2026-11-30T17:00:00Z')), 86400)
  assert.equal(previewCacheSeconds('R', new Date('2026-11-30T17:00:00Z')), 3600)
})

test('a junk host falls back to www.dogleg.io in the recap preview too', () => {
  const html = buildInvitePreviewHtml({ host: 'evil.com/"><script>', username: 'alex_fairway', code: 'r', now: IN_SEASON })
  assert.equal(metaContent(html, 'og:url'), 'https://www.dogleg.io/j/alex_fairway/r')
  assert.equal(metaContent(html, 'og:image'), 'https://www.dogleg.io/og-recap-v2.png')
  assert.ok(!html.includes('<script'))
  assert.ok(!html.includes('evil.com'))

  // A preview deployment keeps its own host
  const preview = buildInvitePreviewHtml({ host: 'dogleg-git-x.vercel.app', username: 'alex_fairway', code: 'r', now: IN_SEASON })
  assert.equal(metaContent(preview, 'og:image'), 'https://dogleg-git-x.vercel.app/og-recap-v2.png')
})

test('handler passes the code: the recap preview in the season, cached for a day away from the season edges', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: IN_SEASON.getTime() })
  const res = fakeResponse()
  handler({ query: { username: 'alex_fairway', code: 'r' }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway&code=r' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(res.headers['cache-control'], 'public, s-maxage=86400')
  assert.equal(metaContent(res.body, 'og:title'), '@alex_fairway&#39;s 2026 in golf')
  assert.equal(metaContent(res.body, 'og:image'), 'https://www.dogleg.io/og-recap-v2.png')
  assert.equal(metaContent(res.body, 'robots'), 'noindex')

  // Read from the URL when there is no req.query, like the username
  const fromUrl = fakeResponse()
  handler({ headers: { 'x-forwarded-host': 'www.dogleg.io' }, url: '/api/og/invite?username=pal_99&code=R' }, fromUrl)
  assert.equal(metaContent(fromUrl.body, 'og:title'), '@pal_99&#39;s 2026 in golf')
  assert.equal(metaContent(fromUrl.body, 'og:url'), 'https://www.dogleg.io/j/pal_99/r')
})

test('handler outside the season, or with another code: today\'s invite preview', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AFTER_SEASON.getTime() })
  const res = fakeResponse()
  handler({ query: { username: 'alex_fairway', code: 'r' }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway&code=r' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body, TODAYS_INVITE_HTML)
  // away from a season edge the r link is cached exactly as before the film
  assert.equal(res.headers['cache-control'], 'public, s-maxage=86400')

  // on the day before an edge, only for an hour (a day-old answer could be
  // on the wrong side of it)
  for (const edge of [BEFORE_SEASON, new Date('2027-01-15T17:00:00Z')]) {
    t.mock.timers.setTime(edge.getTime())
    const near = fakeResponse()
    handler({ query: { username: 'alex_fairway', code: 'r' }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway&code=r' }, near)
    assert.equal(near.headers['cache-control'], 'public, s-maxage=3600')
  }

  t.mock.timers.setTime(IN_SEASON.getTime())
  const card = fakeResponse()
  handler({ query: { username: 'alex_fairway', code: 'c' }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway&code=c' }, card)
  assert.equal(card.body, TODAYS_INVITE_HTML)
  assert.equal(card.headers['cache-control'], 'public, s-maxage=86400')

  // ?code=r&code=c arrives as an array: the first one counts, as for the username
  const twice = fakeResponse()
  handler({ query: { username: 'alex_fairway', code: ['c', 'r'] }, headers: { host: 'www.dogleg.io' }, url: '/api/og/invite?username=alex_fairway&code=c&code=r' }, twice)
  assert.equal(twice.body, TODAYS_INVITE_HTML)

  // A bad username with code r: the generic preview, still 200
  const bad = fakeResponse()
  handler({ query: { username: '<script>', code: 'r' }, headers: {}, url: '/api/og/invite' }, bad)
  assert.equal(bad.statusCode, 200)
  assert.equal(metaContent(bad.body, 'og:title'), 'Dogleg.io - The Strava for Golf')
})

// The picture the recap preview points to, public/og-recap-v2.png, and the
// first look's og-recap.png, kept so previews made with it still load
for (const name of ['og-recap-v2.png', 'og-recap.png']) {
  test(`public/${name} exists, is a 1200 x 630 PNG and is under 300 KB`, () => {
    const file = path.join(__dirname, '..', '..', 'public', name)
    assert.ok(fs.existsSync(file), `public/${name} exists`)
    const bytes = fs.readFileSync(file)
    assert.ok(bytes.length < 300 * 1024, `${bytes.length} bytes`)
    // PNG signature, then the IHDR chunk: width and height as 4-byte numbers
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR')
    assert.equal(bytes.readUInt32BE(16), 1200)
    assert.equal(bytes.readUInt32BE(20), 630)
  })
}

// The pixels of an 8-bit PNG (palette, RGB or RGBA) as [r, g, b] rows
function pngPixels(bytes) {
  const zlib = require('node:zlib')
  let at = 8
  let width = 0
  let height = 0
  let type = 0
  let palette = null
  const idat = []
  while (at < bytes.length) {
    const len = bytes.readUInt32BE(at)
    const kind = bytes.toString('ascii', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + len)
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      assert.equal(data[8], 8, '8 bits a sample')
      type = data[9]
    } else if (kind === 'PLTE') palette = data
    else if (kind === 'IDAT') idat.push(data)
    at += 12 + len
  }
  const bpp = { 3: 1, 2: 3, 6: 4 }[type]
  assert.ok(bpp, `colour type ${type}`)
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const rows = []
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      let add = 0
      if (f === 1) add = a
      else if (f === 2) add = b
      else if (f === 3) add = (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = (line[i] + add) & 0xff
    }
    rows.push(Array.from({ length: width }, (_, x) => (type === 3
      ? [palette[line[x] * 3], palette[line[x] * 3 + 1], palette[line[x] * 3 + 2]]
      : [line[x * bpp], line[x * bpp + 1], line[x * bpp + 2]])))
    prev = line
  }
  return rows
}

// The Daylight art: the hole wholly inside the picture (it used to run off
// its left and bottom edges, as the founder had the film's hole moved in
// from), and everything drawn clear of the top and bottom 70 px, so the
// /j/{username}/r landing's 144 px object-cover crop keeps the ball's path
test('public/og-recap-v2.png: nothing touches an edge, nothing in the top or bottom 70 px', () => {
  const rows = pngPixels(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'og-recap-v2.png')))
  const ink = (p) => p.some((v) => v < 245)
  const inked = rows.map((row) => row.some(ink))
  assert.equal(rows[0].some(ink) || rows[rows.length - 1].some(ink), false, 'top and bottom edges white')
  assert.equal(rows.some((row) => ink(row[0]) || ink(row[row.length - 1])), false, 'left and right edges white')
  assert.equal(inked.slice(0, 70).some(Boolean), false, 'top 70 px white')
  assert.equal(inked.slice(-70).some(Boolean), false, 'bottom 70 px white')
})
