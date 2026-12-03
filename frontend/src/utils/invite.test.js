import {
  PENDING_INVITE_KEY,
  PENDING_INVITE_MAX_AGE_MS,
  INVITE_CHANNELS,
  SHORT_CHANNEL_CODES,
  isValidInviteUsername,
  cleanInviteChannel,
  channelFromShortCode,
  buildInviteUrl,
  printedInviteLink,
  buildShortInviteUrl,
  buildRoundShareUrl,
  printedRoundLink,
  storePendingInvite,
  readPendingInvite,
  clearPendingInvite,
} from './invite'
import { shareOrigin } from './siteUrl'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 10, 21, 12, 0, 0)

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('isValidInviteUsername', () => {
  test('accepts the usernames the app gives out', () => {
    for (const ok of ['abc', 'alex_fairway', 'golfer99', '___', 'a'.repeat(20), 'Alex_F']) {
      expect(isValidInviteUsername(ok)).toBe(true)
    }
  })

  test('rejects anything else', () => {
    for (const bad of [
      '', 'ab', 'a'.repeat(21), 'alex fairway', 'alex.fairway', 'alex-f', 'alex/f',
      '<script>', '"><img src=x>', '../etc', 'émile', ' alex', 'alex\n',
      undefined, null, 42, {}, ['alex_fairway'],
    ]) {
      expect(isValidInviteUsername(bad)).toBe(false)
    }
  })
})

describe('channels', () => {
  test('the allowed list (the same one the database checks)', () => {
    expect(INVITE_CHANNELS).toEqual([
      'welcome', 'profile', 'search', 'feed', 'card', 'recap',
      'partner', 'share', 'postround', 'crew', 'newsletter',
    ])
    for (const channel of INVITE_CHANNELS) expect(cleanInviteChannel(channel)).toBe(channel)
  })

  test('"claim" is never a link channel: only a real claim records it (in the database)', () => {
    expect(INVITE_CHANNELS).not.toContain('claim')
    expect(cleanInviteChannel('claim')).toBeNull()
  })

  test('anything else is dropped', () => {
    for (const bad of ['', 'Recap', ' recap', 'recap?', '<script>', 'tiktok', 'r', null, undefined, 42, ['recap'], {}]) {
      expect(cleanInviteChannel(bad)).toBeNull()
    }
  })

  test('short codes: r is recap, c is card, nothing else', () => {
    expect(SHORT_CHANNEL_CODES).toEqual({ r: 'recap', c: 'card' })
    expect(channelFromShortCode('r')).toBe('recap')
    expect(channelFromShortCode('c')).toBe('card')
    for (const bad of ['x', 'recap', '', 'constructor', 'toString', '__proto__', null, undefined]) {
      expect(channelFromShortCode(bad)).toBeNull()
    }
  })
})

describe('buildInviteUrl', () => {
  test('is this site plus /join/<username>', () => {
    expect(buildInviteUrl('alex_fairway')).toBe(`${window.location.origin}/join/alex_fairway`)
  })

  test('adds the channel as ?ch=', () => {
    expect(buildInviteUrl('alex_fairway', 'profile')).toBe(`${window.location.origin}/join/alex_fairway?ch=profile`)
    expect(buildInviteUrl('alex_fairway', 'recap')).toBe(`${window.location.origin}/join/alex_fairway?ch=recap`)
    expect(buildInviteUrl('alex_fairway', 'postround')).toBe(`${window.location.origin}/join/alex_fairway?ch=postround`)
  })

  test('a channel that is not allowed is left out', () => {
    expect(buildInviteUrl('alex_fairway', 'tiktok')).toBe(`${window.location.origin}/join/alex_fairway`)
    expect(buildInviteUrl('alex_fairway', '"><b>')).toBe(`${window.location.origin}/join/alex_fairway`)
  })

  test('gives no link for a username the app would never have', () => {
    expect(buildInviteUrl('')).toBeNull()
    expect(buildInviteUrl(undefined)).toBeNull()
    expect(buildInviteUrl('<script>', 'feed')).toBeNull()
  })

  test('uses this site off dogleg.io (localhost here)', () => {
    expect(shareOrigin()).toBe(window.location.origin)
  })
})

describe('the printed (short) invite link', () => {
  test('recap and card print the short /j/ path on www.dogleg.io', () => {
    expect(printedInviteLink('alex_fairway', 'recap')).toBe('www.dogleg.io/j/alex_fairway/r')
    expect(printedInviteLink('alex_fairway', 'card')).toBe('www.dogleg.io/j/alex_fairway/c')
  })

  test('other channels print the plain invite path', () => {
    expect(printedInviteLink('alex_fairway', 'profile')).toBe('www.dogleg.io/join/alex_fairway')
    expect(printedInviteLink('alex_fairway')).toBe('www.dogleg.io/join/alex_fairway')
  })

  test('nothing for a bad username', () => {
    expect(printedInviteLink('<script>', 'recap')).toBeNull()
  })
})

describe('the short invite link to share (buildShortInviteUrl)', () => {
  test('this site plus the printed /j/ path', () => {
    expect(buildShortInviteUrl('alex_fairway', 'recap')).toBe(`${window.location.origin}/j/alex_fairway/r`)
    expect(buildShortInviteUrl('alex_fairway', 'card')).toBe(`${window.location.origin}/j/alex_fairway/c`)
  })

  test('on dogleg.io it is always www.dogleg.io', () => {
    const before = window.location
    delete window.location
    window.location = { origin: 'https://dogleg.io', hostname: 'dogleg.io' }
    try {
      expect(buildShortInviteUrl('alex_fairway', 'recap')).toBe('https://www.dogleg.io/j/alex_fairway/r')
    } finally {
      window.location = before
    }
  })

  test('nothing for a bad username or a channel without a short code', () => {
    expect(buildShortInviteUrl('<script>', 'recap')).toBeNull()
    expect(buildShortInviteUrl('', 'recap')).toBeNull()
    expect(buildShortInviteUrl(null, 'recap')).toBeNull()
    expect(buildShortInviteUrl('alex_fairway', 'profile')).toBeNull()
    expect(buildShortInviteUrl('alex_fairway', 'claim')).toBeNull()
    expect(buildShortInviteUrl('alex_fairway')).toBeNull()
  })
})

describe('round share links', () => {
  test('name the sharer and the channel', () => {
    expect(buildRoundShareUrl({ id: 'r1', short_code: 'ABC123' }, { via: 'mike', channel: 'share' }))
      .toBe(`${window.location.origin}/rounds/ABC123?via=mike&ch=share`)
    expect(buildRoundShareUrl({ id: 'r1', short_code: 'ABC123' }, { via: 'mike', channel: 'partner' }))
      .toBe(`${window.location.origin}/rounds/ABC123?via=mike&ch=partner`)
  })

  test('without a (valid) sharer: the plain round link', () => {
    expect(buildRoundShareUrl({ id: 'r1', short_code: 'ABC123' })).toBe(`${window.location.origin}/rounds/ABC123`)
    expect(buildRoundShareUrl({ id: 'r1', short_code: 'ABC123' }, { via: '<b>', channel: 'share' }))
      .toBe(`${window.location.origin}/rounds/ABC123`)
    expect(buildRoundShareUrl({ id: 'r1', short_code: 'ABC123' }, { via: 'mike', channel: 'bogus' }))
      .toBe(`${window.location.origin}/rounds/ABC123?via=mike`)
  })

  test('falls back to the round id, and gives nothing without one', () => {
    const id = '0b7c6a52-4a0e-4bb4-9d8a-1f6f2d3c4b5a'
    expect(buildRoundShareUrl({ id })).toBe(`${window.location.origin}/rounds/${id}`)
    expect(buildRoundShareUrl({})).toBeNull()
    expect(buildRoundShareUrl(null)).toBeNull()
  })

  test('the printed round link is the short code on www.dogleg.io', () => {
    expect(printedRoundLink({ short_code: 'UM6QVL' })).toBe('www.dogleg.io/rounds/UM6QVL')
    expect(printedRoundLink({ id: '0b7c6a52-4a0e-4bb4-9d8a-1f6f2d3c4b5a' })).toBe('www.dogleg.io')
    expect(printedRoundLink({ short_code: 'x y' })).toBe('www.dogleg.io')
  })
})

describe('the pending invite', () => {
  test('is saved as { username, channel, savedAt } and read back', () => {
    expect(storePendingInvite('alex_fairway', NOW)).toBe(true)
    expect(JSON.parse(localStorage.getItem(PENDING_INVITE_KEY))).toEqual({ username: 'alex_fairway', channel: null, savedAt: NOW })
    expect(readPendingInvite(NOW + DAY)).toEqual({ username: 'alex_fairway', channel: null, savedAt: NOW })
  })

  test('keeps the channel it came from', () => {
    expect(storePendingInvite('alex_fairway', { channel: 'recap', now: NOW })).toBe(true)
    expect(JSON.parse(localStorage.getItem(PENDING_INVITE_KEY))).toEqual({ username: 'alex_fairway', channel: 'recap', savedAt: NOW })
    expect(readPendingInvite(NOW + DAY)).toEqual({ username: 'alex_fairway', channel: 'recap', savedAt: NOW })
  })

  test('a channel that is not allowed is never saved, but the invite is', () => {
    expect(storePendingInvite('alex_fairway', { channel: '<script>', now: NOW })).toBe(true)
    expect(JSON.parse(localStorage.getItem(PENDING_INVITE_KEY)).channel).toBeNull()
    // ...and one written by hand reads as no channel
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ username: 'alex_fairway', channel: 'tiktok', savedAt: NOW }))
    expect(readPendingInvite(NOW)).toEqual({ username: 'alex_fairway', channel: null, savedAt: NOW })
  })

  test('one saved from a friend\'s shared round says so', () => {
    expect(storePendingInvite('sam_golf', { channel: 'share', now: NOW, fromRound: true })).toBe(true)
    expect(JSON.parse(localStorage.getItem(PENDING_INVITE_KEY))).toEqual({ username: 'sam_golf', channel: 'share', savedAt: NOW, from: 'round' })
    expect(readPendingInvite(NOW)).toEqual({ username: 'sam_golf', channel: 'share', savedAt: NOW, fromRound: true })
    // anything else in that field is an ordinary invite
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ username: 'sam_golf', channel: 'share', savedAt: NOW, from: 'x' }))
    expect(readPendingInvite(NOW)).toEqual({ username: 'sam_golf', channel: 'share', savedAt: NOW })
  })

  test('an invite saved before channels existed still works', () => {
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ username: 'alex_fairway', savedAt: NOW }))
    expect(readPendingInvite(NOW)).toEqual({ username: 'alex_fairway', channel: null, savedAt: NOW })
  })

  test('a newer invite replaces the older one', () => {
    storePendingInvite('alex_fairway', { channel: 'feed', now: NOW })
    storePendingInvite('pal', NOW + 1000)
    expect(readPendingInvite(NOW + 2000)).toEqual({ username: 'pal', channel: null, savedAt: NOW + 1000 })
  })

  test('an invalid username is never saved', () => {
    expect(storePendingInvite('<script>', NOW)).toBe(false)
    expect(storePendingInvite(undefined, NOW)).toBe(false)
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBeNull()
  })

  test('is still there after 30 days and forgotten after that', () => {
    storePendingInvite('alex_fairway', NOW)
    expect(readPendingInvite(NOW + PENDING_INVITE_MAX_AGE_MS)).not.toBeNull()
    expect(readPendingInvite(NOW + PENDING_INVITE_MAX_AGE_MS + 1)).toBeNull()
    // and deleted, so it doesn't come back
    expect(localStorage.getItem(PENDING_INVITE_KEY)).toBeNull()
  })

  test('a slightly wrong clock is fine, a time far in the future is junk', () => {
    storePendingInvite('alex_fairway', NOW + 60 * 60 * 1000)
    expect(readPendingInvite(NOW)).not.toBeNull()
    storePendingInvite('alex_fairway', NOW + 2 * DAY)
    expect(readPendingInvite(NOW)).toBeNull()
  })

  test('junk in storage reads as no invite and is cleaned up', () => {
    const junk = [
      'not json',
      'null',
      '"alex_fairway"',
      JSON.stringify({ username: '<script>', savedAt: NOW }),
      JSON.stringify({ username: 'alex_fairway' }),
      JSON.stringify({ username: 'alex_fairway', savedAt: 'yesterday' }),
      JSON.stringify({ username: 'alex_fairway', savedAt: null }),
      JSON.stringify([{ username: 'alex_fairway', savedAt: NOW }]),
    ]
    for (const value of junk) {
      localStorage.setItem(PENDING_INVITE_KEY, value)
      expect(readPendingInvite(NOW)).toBeNull()
      expect(localStorage.getItem(PENDING_INVITE_KEY)).toBeNull()
    }
  })

  test('only the username, channel and time come back, nothing else that was stored', () => {
    localStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ username: 'alex_fairway', channel: 'card', savedAt: NOW, extra: '<b>' }))
    expect(readPendingInvite(NOW)).toEqual({ username: 'alex_fairway', channel: 'card', savedAt: NOW })
  })

  test('clearPendingInvite forgets it', () => {
    storePendingInvite('alex_fairway', NOW)
    clearPendingInvite()
    expect(readPendingInvite(NOW)).toBeNull()
  })

  test('uses the current time by default', () => {
    expect(storePendingInvite('alex_fairway')).toBe(true)
    expect(readPendingInvite()).toEqual({ username: 'alex_fairway', channel: null, savedAt: expect.any(Number) })
  })
})

describe('when storage is unavailable (private browsing, storage blocked)', () => {
  const blockStorage = () => {
    const blocked = () => { throw new Error('SecurityError') }
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
  }

  test('nothing throws: saving fails quietly and there is no invite', () => {
    blockStorage()
    expect(storePendingInvite('alex_fairway', NOW)).toBe(false)
    expect(readPendingInvite(NOW)).toBeNull()
    expect(() => clearPendingInvite()).not.toThrow()
  })

  test('junk that cannot be deleted still reads as no invite', () => {
    localStorage.setItem(PENDING_INVITE_KEY, 'not json')
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('SecurityError') })
    expect(readPendingInvite(NOW)).toBeNull()
  })
})
