import {
  cardService, resetCardService, normalizeWeeklyCard, normalizeCardBook, normalizeFlair,
} from './cardService'
import { supabase } from './supabase'
import { CARD_PROGRESS_EVENT, CARD_UPDATED_EVENT, HOLE_KEYS } from '../utils/weeklyCard'

// The weekly card's calls (get_weekly_card, get_card_book, get_card_flair in
// database/weekly_card.sql). Supabase is a fake; each test hands it an
// answer and checks what the app gets back.
jest.mock('./supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('./leaderboardService', () => ({ browserTimeZone: () => 'America/Chicago' }))

const MISSING = { code: 'PGRST202', message: 'Could not find the function public.get_weekly_card' }
const id = (n) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`

// get_weekly_card's answer in the spec's shape
function rawCard(extra = {}) {
  return {
    enabled: true,
    week_start: '2026-11-30',
    ends_at: '2026-12-07T06:00:00+00:00',
    tz: 'America/Chicago',
    winter: true,
    rules: { sign_needed: 2, red_at: -4, lights_out_at: -6 },
    holes: [
      { key: 'tee', mark: 'par', n: 1, days: 1, photo: false, who: [], next: { mark: 'birdie', need: 1 } },
      { key: 'gallery', mark: null, n: 0, who: [], next: { mark: 'par', need: 1 } },
      { key: 'answers', mark: 'par', n: 1, who: ['mike'], next: { mark: 'birdie', need: 1 } },
      { key: 'welcome', mark: null, n: 0, who: [], next: { mark: 'par', need: 1 } },
      { key: 'partners', mark: null, n: 0, who: [], next: { mark: 'par', need: 1 } },
      { key: 'friend', mark: null, n: 0, who: [], next: { mark: 'par', need: 1 } },
    ],
    thru: 2,
    to_par: 0,
    signed: true,
    tier: 'signed',
    last_week: null,
    friends_in_red: [],
    friends_in_red_count: 0,
    season: { year: 2026, signed: 2, red: 0, lights_out: 0, best: null, title: null, next_title: { key: 'regular', at: 3, to_go: 3 }, tags: [] },
    hints: { follows: 4, friend_round: null, new_golfer_rounds: [] },
    ...extra,
  }
}

// What the fake database answers next, per function
let replies
beforeEach(() => {
  resetCardService()
  replies = {}
  // (CRA resets mock implementations before every test)
  supabase.rpc.mockImplementation((name) => Promise.resolve(replies[name] || { data: null, error: null }))
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
})

describe('normalizeWeeklyCard', () => {
  test('keeps the spec shape, six holes in order', () => {
    const card = normalizeWeeklyCard(rawCard())
    expect(card.holes.map((h) => h.key)).toEqual(HOLE_KEYS)
    expect(card.holes.map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6])
    expect(card.holes[0]).toMatchObject({ key: 'tee', name: 'Tee It Up', mark: 'par', n: 1, days: 1, photo: false, next: { mark: 'birdie', need: 1 } })
    expect(card.holes[2]).toMatchObject({ key: 'answers', together: true, who: ['mike'] })
    expect(card).toMatchObject({
      enabled: true, week_start: '2026-11-30', tz: 'America/Chicago', winter: true,
      thru: 2, to_par: 0, signed: true, tier: 'signed',
      rules: { sign_needed: 2, red_at: -4, lights_out_at: -6 },
      season: { year: 2026, signed: 2, next_title: { key: 'regular', at: 3, to_go: 3 } },
      hints: { follows: 4, friend_round: null, new_golfer_rounds: [] },
    })
  })

  test('fills in missing or odd holes, marks and numbers', () => {
    const card = normalizeWeeklyCard({
      week_start: '2026-11-23T00:00:00',
      holes: [
        { key: 'friend', mark: 'ace', n: '2', who: ['jake', 42, '', 'sam', 'kai', 'lee'] },
        { key: 'tee', mark: 'bogey', n: -3 },
        { key: 'mystery', mark: 'par' },
      ],
      to_par: 'x',
      tier: 'gold',
    })
    expect(card.week_start).toBe('2026-11-23')
    expect(card.holes.map((h) => h.key)).toEqual(HOLE_KEYS)
    expect(card.holes[0]).toMatchObject({ mark: null, n: 0 })
    expect(card.holes[1]).toMatchObject({ key: 'gallery', mark: null, n: 0, who: [], next: null })
    // (at most three names, strings only)
    expect(card.holes[5]).toMatchObject({ mark: 'ace', n: 2, who: ['jake', 'sam', 'kai'] })
    // Worked out from the holes when the answer leaves them out
    expect(card.thru).toBe(1)
    expect(card.to_par).toBe(-2)
    // Nov 26 is a Thursday in November: not winter, so 3 holes sign it
    expect(card.winter).toBe(false)
    expect(card.rules).toEqual({
      sign_needed: 3, red_at: -4, lights_out_at: -6,
      gallery_birdie: 3, answers_birdie: 2, answers_eagle: 3, welcome_birdie: 2, partners_birdie: 2, partners_eagle: 3,
      posted_within_days: 8,
    })
    expect(card.signed).toBe(false)
    expect(card.tier).toBeNull()
    expect(card.last_week).toBeNull()
    expect(card.season).toBeNull()
    expect(card.friends_in_red).toEqual([])
    expect(card.hints).toEqual({ follows: null, friend_round: null, new_golfer_rounds: [] })
  })

  test('rules default to winter or not', () => {
    expect(normalizeWeeklyCard({ winter: true }).rules.sign_needed).toBe(2)
    expect(normalizeWeeklyCard({ winter: false }).rules.sign_needed).toBe(3)
  })

  test("tuned rules come through, the per-hole bars too when they're sent", () => {
    const rules = normalizeWeeklyCard(rawCard({
      rules: { sign_needed: 2, red_at: -5, lights_out_at: -7, gallery_birdie: 2, answers_eagle: '4', partners_birdie: 0, welcome_birdie: 'x' },
    })).rules
    expect(rules).toMatchObject({ sign_needed: 2, red_at: -5, lights_out_at: -7, gallery_birdie: 2, answers_eagle: 4 })
    // (0 or nonsense: the default)
    expect(rules).toMatchObject({ partners_birdie: 2, welcome_birdie: 2, answers_birdie: 2, partners_eagle: 3 })
  })

  test('a tuned posting window comes through (0 or nonsense: 8)', () => {
    expect(normalizeWeeklyCard(rawCard({ rules: { posted_within_days: '14' } })).rules.posted_within_days).toBe(14)
    expect(normalizeWeeklyCard(rawCard({ rules: { posted_within_days: 0 } })).rules.posted_within_days).toBe(8)
    expect(normalizeWeeklyCard(rawCard({ rules: { posted_within_days: 'x' } })).rules.posted_within_days).toBe(8)
  })

  test("the winter number comes through only when it's sent (no default)", () => {
    expect(normalizeWeeklyCard(rawCard({ rules: { sign_needed: 3, sign_needed_winter: '3' } })).rules.sign_needed_winter).toBe(3)
    expect(normalizeWeeklyCard(rawCard()).rules).not.toHaveProperty('sign_needed_winter')
    expect(normalizeWeeklyCard(rawCard({ rules: { sign_needed: 3, sign_needed_winter: 0 } })).rules).not.toHaveProperty('sign_needed_winter')
  })

  test('a signed card with no tier gets one from its score', () => {
    expect(normalizeWeeklyCard(rawCard({ to_par: -4, tier: undefined })).tier).toBe('red')
    expect(normalizeWeeklyCard(rawCard({ to_par: -6, tier: null })).tier).toBe('lights_out')
    expect(normalizeWeeklyCard(rawCard({ signed: false, tier: 'red' })).tier).toBeNull()
  })

  test('last week, friends in the red and hints are checked field by field', () => {
    const card = normalizeWeeklyCard(rawCard({
      last_week: {
        week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
        holes: [{ key: 'tee', mark: 'birdie' }, { key: 'answers', mark: 'eagle' }],
        news: { card_pr: true, new_tag: '11', new_title: 'regular' },
      },
      friends_in_red: [
        { user_id: 'u1', username: 'mike', avatar_url: '', to_par: -6, tier: 'lights_out' },
        { user_id: 'u2', username: null, to_par: -4, tier: 'red' },
        { user_id: 'u3', username: 'jen', to_par: -2, tier: 'signed' },
      ],
      friends_in_red_count: 4,
      hints: {
        follows: '0',
        friend_round: { round_id: 'r1', short_code: 'AB12', username: 'mike' },
        new_golfer_rounds: [
          { round_id: 'r2', short_code: 'N1', user_id: 'u9', username: 'sam', commenters: 1 },
          { round_id: 'r3', username: null },
          { round_id: 'r4', short_code: 'N2', username: 'ana' },
          { round_id: 'r5', short_code: 'N3', username: 'bo' },
          { round_id: 'r6', short_code: 'N4', username: 'cy' },
        ],
      },
    }))
    expect(card.last_week).toEqual({
      week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
      holes: [
        { key: 'tee', mark: 'birdie' }, { key: 'gallery', mark: null }, { key: 'answers', mark: 'eagle' },
        { key: 'welcome', mark: null }, { key: 'partners', mark: null }, { key: 'friend', mark: null },
      ],
      news: { card_pr: true, new_tag: 11, new_title: 'regular' },
    })
    expect(card.friends_in_red).toEqual([{ user_id: 'u1', username: 'mike', avatar_url: null, to_par: -6, tier: 'lights_out' }])
    expect(card.friends_in_red_count).toBe(4)
    expect(card.hints.follows).toBe(0)
    expect(card.hints.friend_round).toEqual({ round_id: 'r1', short_code: 'AB12', username: 'mike' })
    expect(card.hints.new_golfer_rounds.map((r) => r.username)).toEqual(['sam', 'ana', 'bo'])
    expect(card.hints.new_golfer_rounds[0]).toEqual({ round_id: 'r2', short_code: 'N1', user_id: 'u9', username: 'sam', avatar_url: null, commenters: 1 })
  })

  test('an unsigned last week is no result', () => {
    expect(normalizeWeeklyCard(rawCard({ last_week: { week_start: '2026-11-23', tier: null } })).last_week).toBeNull()
  })

  test('switched off or not a card: null', () => {
    expect(normalizeWeeklyCard({ enabled: false })).toBeNull()
    expect(normalizeWeeklyCard(null)).toBeNull()
    expect(normalizeWeeklyCard([rawCard()])).toBeNull()
  })
})

describe('normalizeCardBook', () => {
  test('the spec shape, tags in month order with the best tier', () => {
    const book = normalizeCardBook({
      enabled: true, is_me: true, season: 2026, signed: 9, red: 5, lights_out: 1,
      best: { to_par: -7, week_start: '2026-12-07' }, title: 'regular',
      past_titles: [{ season: 2024, title: 'regular' }, { season: 2025, title: 'club_captain' }, { season: 2023, title: null }, { season: 2026, title: 'regular' }],
      tags: [{ month: 12, tier: 'red', winter: true }, { month: 3, tier: 'signed' }, { month: 12, tier: 'lights_out' }, { month: 13, tier: 'red' }],
      full_bag: false,
      card_pr: { to_par: -9, week_start: '2026-08-10' },
      aces: 2, welcomes: '31', foursomes: 1, lights_out_total: 3,
      last_week: { to_par: -4, tier: 'red' },
      ace_names: ['jake', { username: 'sam' }, null],
      next_title: { key: 'club_captain', at: 10, to_go: 5 },
      this_week: { thru: 3, to_par: -2, tier: 'signed' },
    })
    expect(book).toMatchObject({
      enabled: true, is_me: true, season: 2026, signed: 9, red: 5, lights_out: 1,
      best: { to_par: -7, week_start: '2026-12-07' }, title: 'regular',
      full_bag: false, card_pr: { to_par: -9, week_start: '2026-08-10' },
      aces: 2, welcomes: 31, foursomes: 1, lights_out_total: 3,
      last_week: { tier: 'red', to_par: -4 },
      ace_names: ['jake', 'sam'],
      next_title: { key: 'club_captain', at: 10, to_go: 5 },
      this_week: { thru: 3, to_par: -2, tier: 'signed' },
    })
    expect(book.tags).toEqual([{ month: 3, tier: 'signed', winter: false }, { month: 12, tier: 'lights_out', winter: true }])
    // Past seasons only, newest first
    expect(book.past_titles).toEqual([{ season: 2025, title: 'club_captain' }, { season: 2024, title: 'regular' }])
  })

  test("someone else's book, a signed-only last week, and a nested season", () => {
    const book = normalizeCardBook({
      is_me: false, season: { year: 2026, signed: 2, red: 0, tags: [{ month: 11, tier: 'signed' }] },
      last_week: { to_par: -2, tier: 'signed' },
    })
    expect(book).toMatchObject({
      is_me: false, season: 2026, signed: 2, red: 0, title: null, last_week: null,
      ace_names: [], next_title: null, this_week: null, card_pr: null, aces: 0,
    })
    expect(book.tags).toEqual([{ month: 11, tier: 'signed', winter: false }])
  })

  test('twelve tags make a full bag', () => {
    const tags = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, tier: 'signed' }))
    expect(normalizeCardBook({ season: 2026, tags }).full_bag).toBe(true)
  })

  test('switched off: null', () => {
    expect(normalizeCardBook({ enabled: false })).toBeNull()
    expect(normalizeCardBook('nope')).toBeNull()
  })
})

describe('normalizeFlair', () => {
  test('real user ids and real rings only', () => {
    expect(normalizeFlair({
      [id(1)]: { tier: 'red', to_par: -4 },
      [id(2)]: { tier: 'lights_out', to_par: '-7' },
      [id(3)]: { tier: 'signed', to_par: -2 },
      'not-a-uuid': { tier: 'red', to_par: -4 },
      [id(4)]: null,
    })).toEqual({ [id(1)]: { tier: 'red', to_par: -4 }, [id(2)]: { tier: 'lights_out', to_par: -7 } })
    expect(normalizeFlair([{ user_id: id(5), tier: 'red', to_par: -5 }])).toEqual({ [id(5)]: { tier: 'red', to_par: -5 } })
    expect(normalizeFlair(null)).toEqual({})
  })
})

describe('getWeeklyCard', () => {
  test("sends the browser's zone and returns the card", async () => {
    replies.get_weekly_card = { data: rawCard(), error: null }
    const { data, error } = await cardService.getWeeklyCard()
    expect(error).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledWith('get_weekly_card', { p_tz: 'America/Chicago' })
    expect(data.holes).toHaveLength(6)
    expect(data.tier).toBe('signed')
  })

  test('a given zone, or none', async () => {
    replies.get_weekly_card = { data: rawCard(), error: null }
    await cardService.getWeeklyCard({ timeZone: 'Europe/London' })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_weekly_card', { p_tz: 'Europe/London' })
    await cardService.getWeeklyCard({ timeZone: null })
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_weekly_card', {})
  })

  test('switched off: no card, no error', async () => {
    replies.get_weekly_card = { data: { enabled: false }, error: null }
    expect(await cardService.getWeeklyCard()).toEqual({ data: null, error: null })
  })

  test('a database without the function: missing, remembered, and never asked again', async () => {
    replies.get_weekly_card = { data: null, error: MISSING }
    const first = await cardService.getWeeklyCard()
    expect(first.data).toBeNull()
    expect(first.error.missing).toBe(true)
    expect(console.error).not.toHaveBeenCalled()

    const second = await cardService.getWeeklyCard()
    expect(second).toEqual({ data: null, error: expect.objectContaining({ missing: true }) })
    expect((await cardService.getCardBook()).error.missing).toBe(true)
    expect(await cardService.getCardFlair([id(1)])).toEqual({ data: {}, error: expect.objectContaining({ missing: true }) })
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test('any other failure is reported and not remembered', async () => {
    replies.get_weekly_card = { data: null, error: { code: '42501', message: 'Sign in first' } }
    const { data, error } = await cardService.getWeeklyCard()
    expect(data).toBeNull()
    expect(error).toMatchObject({ missing: false, code: '42501', message: 'Sign in first' })
    expect(console.error).toHaveBeenCalled()

    replies.get_weekly_card = { data: rawCard(), error: null }
    expect((await cardService.getWeeklyCard()).data).not.toBeNull()
  })

  test('never throws', async () => {
    supabase.rpc.mockImplementation(() => { throw new Error('offline') })
    const { data, error } = await cardService.getWeeklyCard()
    expect(data).toBeNull()
    expect(error).toMatchObject({ missing: false, message: 'offline' })
  })
})

describe('getCardBook', () => {
  test('your own book: no arguments', async () => {
    replies.get_card_book = { data: { enabled: true, is_me: true, season: 2026, signed: 3 }, error: null }
    const { data } = await cardService.getCardBook()
    expect(supabase.rpc).toHaveBeenCalledWith('get_card_book', {})
    expect(data).toMatchObject({ is_me: true, season: 2026, signed: 3 })
  })

  test("someone else's book: their id", async () => {
    replies.get_card_book = { data: { enabled: true, is_me: false, season: 2026, signed: 1 }, error: null }
    await cardService.getCardBook(id(7))
    expect(supabase.rpc).toHaveBeenCalledWith('get_card_book', { p_user_id: id(7) })
  })

  test('switched off: null', async () => {
    replies.get_card_book = { data: { enabled: false }, error: null }
    expect(await cardService.getCardBook()).toEqual({ data: null, error: null })
  })
})

describe('getCardFlair', () => {
  test('dedupes, keeps real ids, and asks in chunks of 100 at once', async () => {
    const ids = Array.from({ length: 205 }, (_, i) => id(i + 1))
    supabase.rpc.mockImplementation((name, { p_user_ids: chunk }) => Promise.resolve({
      data: Object.fromEntries(chunk.filter((_, i) => i % 50 === 0).map((u) => [u, { tier: 'red', to_par: -4 }])),
      error: null,
    }))
    const { data, error } = await cardService.getCardFlair([...ids, ids[0], 'nope', null])
    expect(error).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledTimes(3)
    expect(supabase.rpc.mock.calls.map(([, args]) => args.p_user_ids.length)).toEqual([100, 100, 5])
    expect(supabase.rpc.mock.calls[0][0]).toBe('get_card_flair')
    expect(Object.keys(data)).toHaveLength(5)
    expect(data[id(1)]).toEqual({ tier: 'red', to_par: -4 })
  })

  test('no real ids: no request', async () => {
    expect(await cardService.getCardFlair(['nope', undefined])).toEqual({ data: {}, error: null })
    expect(await cardService.getCardFlair(null)).toEqual({ data: {}, error: null })
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  test('{} on any error', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => id(i + 1))
    let call = 0
    supabase.rpc.mockImplementation(() => {
      call += 1
      return Promise.resolve(call === 1
        ? { data: { [id(1)]: { tier: 'red', to_par: -4 } }, error: null }
        : { data: null, error: { code: '57014', message: 'timeout' } })
    })
    const { data, error } = await cardService.getCardFlair(ids)
    expect(data).toEqual({})
    expect(error).toMatchObject({ code: '57014', missing: false })
  })

  test('{} when the function is missing', async () => {
    replies.get_card_flair = { data: null, error: { code: '42883', message: 'function get_card_flair(uuid[]) does not exist' } }
    expect(await cardService.getCardFlair([id(1)])).toEqual({ data: {}, error: expect.objectContaining({ missing: true }) })
  })
})

describe('checkProgress', () => {
  let updated
  let progress
  const onUpdated = (event) => updated.push(event.detail)
  const onProgress = (event) => progress.push(event.detail)

  beforeEach(() => {
    updated = []
    progress = []
    window.addEventListener(CARD_UPDATED_EVENT, onUpdated)
    window.addEventListener(CARD_PROGRESS_EVENT, onProgress)
  })

  afterEach(() => {
    window.removeEventListener(CARD_UPDATED_EVENT, onUpdated)
    window.removeEventListener(CARD_PROGRESS_EVENT, onProgress)
  })

  const withGallery = (mark, extra = {}) => rawCard({
    holes: rawCard().holes.map((h) => (h.key === 'gallery' ? { ...h, mark, n: mark ? 1 : 0 } : h)),
    ...extra,
  })

  test('does nothing until the strip has remembered a card', async () => {
    replies.get_weekly_card = { data: withGallery('par'), error: null }
    // (read, but not remembered: e.g. the post-round screen)
    await cardService.getWeeklyCard()
    expect(await cardService.checkProgress()).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(updated).toEqual([])
  })

  test('a hole that improved: card-updated, then card-progress', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })

    replies.get_weekly_card = { data: withGallery('par', { thru: 3, to_par: 0 }), error: null }
    const delta = await cardService.checkProgress()
    expect(delta).toMatchObject({ hole: 'gallery', mark: 'par', from: null, thru: 3 })
    expect(updated).toHaveLength(1)
    expect(updated[0].holes[1].mark).toBe('par')
    expect(progress).toEqual([delta])
    expect(cardService.getRememberedCard().holes[1].mark).toBe('par')
  })

  test('nothing improved: the strip still hears about it, no toast', async () => {
    replies.get_weekly_card = { data: withGallery('par'), error: null }
    await cardService.getWeeklyCard({ remember: true })
    expect(await cardService.checkProgress()).toBeNull()
    expect(updated).toHaveLength(1)
    expect(progress).toEqual([])
  })

  test('at most one check every 3 seconds', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    await cardService.checkProgress()
    expect(supabase.rpc).toHaveBeenCalledTimes(2)

    now.mockReturnValue(1_002_000)
    await cardService.checkProgress()
    expect(supabase.rpc).toHaveBeenCalledTimes(2)

    now.mockReturnValue(1_003_500)
    await cardService.checkProgress()
    expect(supabase.rpc).toHaveBeenCalledTimes(3)
    now.mockRestore()
  })

  test('a one-off read after the strip read moves the baseline (no second Tee It Up toast)', async () => {
    const withTee = (mark) => rawCard({
      holes: rawCard().holes.map((h) => (h.key === 'tee' ? { ...h, mark, photo: mark === 'birdie' } : h)),
    })
    // The Feed strip reads the card: Tee It Up par, Gallery blank
    replies.get_weekly_card = { data: withTee('par'), error: null }
    await cardService.getWeeklyCard({ remember: true })

    // The golfer posts a round with a photo; the post-round screen reads the
    // card (not remembered) and already says "Tee It Up: birdie"
    replies.get_weekly_card = { data: withTee('birdie'), error: null }
    await cardService.getWeeklyCard()
    expect(cardService.getRememberedCard().holes[0].mark).toBe('birdie')

    // Then a comment that earns Gallery par: the toast is about Gallery,
    // not the round's birdie again
    const after = withTee('birdie')
    after.holes = after.holes.map((h) => (h.key === 'gallery' ? { ...h, mark: 'par', n: 1 } : h))
    replies.get_weekly_card = { data: after, error: null }
    const delta = await cardService.checkProgress()
    expect(delta).toMatchObject({ hole: 'gallery', mark: 'par', from: null })
    expect(progress).toEqual([delta])
  })

  test('a one-off read that is kept tells the app (the top-bar chip shows the round just posted)', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    // (the remembered read itself says nothing: its reader already has it)
    expect(updated).toEqual([])

    replies.get_weekly_card = { data: withGallery('par'), error: null }
    await cardService.getWeeklyCard()
    expect(updated).toHaveLength(1)
    expect(updated[0].holes[1].mark).toBe('par')
  })

  test('after a one-off read, a comment that changed nothing: no toast', async () => {
    const withTee = (mark) => rawCard({
      holes: rawCard().holes.map((h) => (h.key === 'tee' ? { ...h, mark } : h)),
    })
    replies.get_weekly_card = { data: withTee('par'), error: null }
    await cardService.getWeeklyCard({ remember: true })
    replies.get_weekly_card = { data: withTee('birdie'), error: null }
    await cardService.getWeeklyCard()
    expect(await cardService.checkProgress()).toBeNull()
    expect(progress).toEqual([])
  })

  test('a slow older read never replaces a newer card', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })

    // The strip re-reads (slow); meanwhile a newer read comes back first
    let finish
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const slow = cardService.getWeeklyCard({ remember: true })
    replies.get_weekly_card = { data: withGallery('par'), error: null }
    await cardService.getWeeklyCard()
    expect(cardService.getRememberedCard().holes[1].mark).toBe('par')

    finish({ data: withGallery(null), error: null })
    await slow
    expect(cardService.getRememberedCard().holes[1].mark).toBe('par')
  })

  test('two overlapping checks, the older one landing last: no older card on the strip, no second toast', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const withMarks = (marks) => rawCard({
      holes: rawCard().holes.map((h) => (h.key in marks ? { ...h, mark: marks[h.key], n: marks[h.key] ? 1 : 0 } : h)),
    })
    replies.get_weekly_card = { data: withMarks({}), error: null }
    await cardService.getWeeklyCard({ remember: true })

    // Comment 1 earns Gallery par; its check is slow (a weak signal)
    let finish
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const first = cardService.checkProgress()

    // 3.5 s later comment 2 says hi to a new golfer: its check comes back
    // first, with Gallery and Welcome par
    now.mockReturnValue(1_003_500)
    replies.get_weekly_card = { data: withMarks({ gallery: 'par', welcome: 'par' }), error: null }
    const second = await cardService.checkProgress()
    expect(second).toMatchObject({ hole: 'gallery', mark: 'par' })

    // Then the slow check lands, with the card from before comment 2
    finish({ data: withMarks({ gallery: 'par' }), error: null })
    expect(await first).toBeNull()

    // The strip only ever heard about the newer card, and there was one toast
    expect(updated.map((c) => c.holes[3].mark)).toEqual(['par'])
    expect(progress).toEqual([second])
    expect(cardService.getRememberedCard().holes[3].mark).toBe('par')
    now.mockRestore()
  })

  test("a check that comes back after the strip's newer re-read: the strip keeps the newer card, the toast still shows", async () => {
    const withMarks = (marks) => rawCard({
      holes: rawCard().holes.map((h) => (h.key in marks ? { ...h, mark: marks[h.key], n: marks[h.key] ? 1 : 0 } : h)),
    })
    replies.get_weekly_card = { data: withMarks({}), error: null }
    await cardService.getWeeklyCard({ remember: true })

    // The comment's check is slow; the Feed's refresh re-reads the strip
    // and that read comes back first (with an answer from someone else too)
    let finish
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const check = cardService.checkProgress()
    replies.get_weekly_card = { data: withMarks({ gallery: 'par', welcome: 'par' }), error: null }
    await cardService.getWeeklyCard({ remember: true })

    finish({ data: withMarks({ gallery: 'par' }), error: null })
    const delta = await check
    // The toast is the comment's (Gallery, from the card before it)...
    expect(delta).toMatchObject({ hole: 'gallery', mark: 'par', from: null })
    expect(progress).toEqual([delta])
    // ...and the strip is told about the newest card, not this older answer
    expect(updated.map((c) => c.holes[3].mark)).toEqual(['par'])
  })

  test("a one-off read still on its way when the golfer signed out never comes back", async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })

    // The post-round screen's read is slow; the golfer signs out before it
    // comes back, and the next golfer's strip hasn't read yet
    let finish
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const slow = cardService.getWeeklyCard()
    cardService.forgetCard()
    finish({ data: withGallery('par'), error: null })
    expect((await slow).data.holes[1].mark).toBe('par')
    expect(cardService.getRememberedCard()).toBeNull()
    expect(await cardService.checkProgress()).toBeNull()
  })

  test("a one-off read from before a sign-out never replaces the next golfer's card", async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    let finish
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const slow = cardService.getWeeklyCard()
    cardService.forgetCard()

    // The next golfer's strip reads their own card first
    replies.get_weekly_card = { data: withGallery('birdie'), error: null }
    await cardService.getWeeklyCard({ remember: true })
    finish({ data: withGallery('par'), error: null })
    await slow
    expect(cardService.getRememberedCard().holes[1].mark).toBe('birdie')
  })

  test("the last golfer's shared read landing late is never kept: it can't become the next golfer's \"before\" card", async () => {
    // A's first read is slow; A signs out and B signs in (the shared copy
    // forgets the card before B's read starts); B's read fails
    let finishA
    supabase.rpc.mockImplementationOnce(() => new Promise((resolve) => { finishA = resolve }))
    const slowA = cardService.getWeeklyCard({ remember: true })
    cardService.forgetCard()
    replies.get_weekly_card = { data: null, error: { code: '57014', message: 'timeout' } }
    await cardService.getWeeklyCard({ remember: true })

    // A's card lands now: not remembered, so B's comments start no checks
    finishA({ data: withGallery('par'), error: null })
    await slowA
    expect(cardService.getRememberedCard()).toBeNull()
    replies.get_weekly_card = { data: withGallery('par'), error: null }
    expect(await cardService.checkProgress()).toBeNull()
    expect(progress).toEqual([])
  })

  test('a failed re-read keeps the remembered card and says nothing', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    replies.get_weekly_card = { data: null, error: { code: '500', message: 'boom' } }
    expect(await cardService.checkProgress()).toBeNull()
    expect(updated).toEqual([])
    expect(cardService.getRememberedCard().holes[1].mark).toBeNull()
  })

  test('forgetCard (another golfer signed in) stops the checks', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    cardService.forgetCard()
    expect(await cardService.checkProgress()).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test('switched off since: the strip is told to hide', async () => {
    replies.get_weekly_card = { data: withGallery(null), error: null }
    await cardService.getWeeklyCard({ remember: true })
    replies.get_weekly_card = { data: { enabled: false }, error: null }
    expect(await cardService.checkProgress()).toBeNull()
    expect(updated).toEqual([null])
    expect(progress).toEqual([])
  })
})
