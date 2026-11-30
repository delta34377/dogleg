import { SITE_ORIGIN, PRINTED_SITE, isOurHost, shareOrigin } from './siteUrl'
import { buildInviteUrl, buildRoundShareUrl } from './invite'

// window.location can't be changed in jsdom, so these swap it for a plain
// object and put the real one back afterwards
const realLocation = window.location
const pretendToBeOn = (href) => {
  const url = new URL(href)
  delete window.location
  window.location = { href: url.href, origin: url.origin, hostname: url.hostname }
}

afterEach(() => {
  window.location = realLocation
})

test('the one address', () => {
  expect(SITE_ORIGIN).toBe('https://www.dogleg.io')
  expect(PRINTED_SITE).toBe('www.dogleg.io')
})

test('our own hosts', () => {
  expect(isOurHost('dogleg.io')).toBe(true)
  expect(isOurHost('WWW.dogleg.io')).toBe(true)
  expect(isOurHost('dogleg.io.evil.com')).toBe(false)
  expect(isOurHost('localhost')).toBe(false)
  expect(isOurHost(undefined)).toBe(false)
})

test('on dogleg.io or www.dogleg.io, shared links use https://www.dogleg.io', () => {
  for (const href of ['https://dogleg.io/profile', 'https://www.dogleg.io/', 'http://dogleg.io/x']) {
    pretendToBeOn(href)
    expect(shareOrigin()).toBe('https://www.dogleg.io')
    expect(buildInviteUrl('alex_fairway', 'profile')).toBe('https://www.dogleg.io/join/alex_fairway?ch=profile')
    expect(buildRoundShareUrl({ short_code: 'UM6QVL' }, { via: 'mike', channel: 'share' }))
      .toBe('https://www.dogleg.io/rounds/UM6QVL?via=mike&ch=share')
  }
})

test('anywhere else (localhost, a preview), links stay on that site', () => {
  pretendToBeOn('https://dogleg-git-branch.vercel.app/feed')
  expect(shareOrigin()).toBe('https://dogleg-git-branch.vercel.app')
  pretendToBeOn('http://localhost:3000/feed')
  expect(buildInviteUrl('alex_fairway')).toBe('http://localhost:3000/join/alex_fairway')
})
