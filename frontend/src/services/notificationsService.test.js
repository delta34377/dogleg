import { notificationsService, NOTIFICATION_PREF_TYPES } from './notificationsService'
import { supabase } from './supabase'
import { roundsService } from './roundsService'

jest.mock('./supabase', () => ({
  supabase: { from: jest.fn(), auth: { getUser: jest.fn() }, rpc: jest.fn() },
}))
jest.mock('./roundsService', () => ({
  roundsService: { getUserReactions: jest.fn() },
}))

// A fake query: records every call and resolves to `result`
let queries
function fakeQuery(table, result) {
  const calls = []
  const query = {
    table,
    calls,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  }
  for (const name of ['select', 'eq', 'gte', 'gt', 'in', 'not', 'order', 'limit', 'single']) {
    query[name] = (...args) => {
      calls.push([name, ...args])
      return query
    }
  }
  queries.push(query)
  return query
}

let roundsReply
beforeEach(() => {
  queries = []
  roundsReply = { data: [], error: null }
  supabase.from.mockImplementation((table) => fakeQuery(table, roundsReply))
  supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'me' } } })
  roundsService.getUserReactions.mockResolvedValue({ data: [], error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => console.error.mockRestore())

const round = (id, userId) => ({ id, user_id: userId, short_code: id.toUpperCase(), total_score: 80 })

describe('getLatestRoundsToReactTo', () => {
  test("one query for everyone; each golfer's newest round they haven't reacted to", async () => {
    // Newest first, as the query asks for
    roundsReply = { data: [round('a2', 'a'), round('b2', 'b'), round('a1', 'a'), round('c1', 'c')], error: null }
    roundsService.getUserReactions.mockResolvedValue({ data: [{ round_id: 'b2', reaction_type: 'fire' }], error: null })

    const { data } = await notificationsService.getLatestRoundsToReactTo(['a', 'b', 'c', 'a'])

    expect(queries).toHaveLength(1)
    const q = queries[0]
    expect(q.table).toBe('rounds')
    expect(q.calls).toContainEqual(['in', 'user_id', ['a', 'b', 'c']])
    // Hidden and private rounds never come back
    expect(q.calls).toContainEqual(['not', 'is_deleted', 'is', true])
    expect(q.calls).toContainEqual(['not', 'is_private', 'is', true])
    expect(roundsService.getUserReactions).toHaveBeenCalledWith(['a2', 'b2', 'c1'])

    // b's newest was already reacted to: b is left out (no older round dug up)
    expect(data).toEqual({ a: round('a2', 'a'), c: round('c1', 'c') })
  })

  test('at most five golfers', async () => {
    await notificationsService.getLatestRoundsToReactTo(['1', '2', '3', '4', '5', '6', '7'])
    expect(queries[0].calls).toContainEqual(['in', 'user_id', ['1', '2', '3', '4', '5']])
  })

  test('nobody to ask about: no query', async () => {
    expect(await notificationsService.getLatestRoundsToReactTo([])).toEqual({ data: {}, error: null })
    expect(queries).toHaveLength(0)
  })

  test('a failed lookup offers nothing', async () => {
    roundsReply = { data: null, error: { message: 'offline' } }
    expect((await notificationsService.getLatestRoundsToReactTo(['a'])).data).toEqual({})

    roundsReply = { data: [round('a1', 'a')], error: null }
    roundsService.getUserReactions.mockResolvedValue({ data: [], error: { message: 'offline' } })
    expect((await notificationsService.getLatestRoundsToReactTo(['a'])).data).toEqual({})
  })
})

describe('getNotifications', () => {
  test("reads the signed-in user's last 30 days", async () => {
    roundsReply = { data: [{ id: 'n1' }], error: null }
    const { data } = await notificationsService.getNotifications()
    expect(data).toEqual([{ id: 'n1' }])
    expect(queries[0].table).toBe('notifications')
    expect(queries[0].calls).toContainEqual(['eq', 'user_id', 'me'])
  })

  test('signed out: nothing, and no query', async () => {
    supabase.auth.getUser.mockResolvedValue({ data: { user: null } })
    expect(await notificationsService.getNotifications()).toEqual({ data: [], error: null })
    expect(queries).toHaveLength(0)
  })
})

// Profile -> Notifications (database/claim_links.sql, notification_prefs)
describe('notification switches', () => {
  test('getNotificationPrefs: the kinds this golfer switched off, sorted (own rows only)', async () => {
    roundsReply = { data: [{ type: 'reaction', off: true }, { type: 'all', off: true }, { type: 'comment', off: false }, { type: 'junk', off: true }], error: null }
    const { data, error } = await notificationsService.getNotificationPrefs('me')
    expect(error).toBeNull()
    expect(data).toEqual({ off: ['all', 'reaction'] })
    expect(queries[0].table).toBe('notification_prefs')
    expect(queries[0].calls).toEqual([['select', 'type, off'], ['eq', 'user_id', 'me']])
  })

  test('the first-round note switch (invite_first_round) is kept by the read and by the save', async () => {
    roundsReply = { data: [{ type: 'invite_first_round', off: true }, { type: 'friend_round', off: true }], error: null }
    expect((await notificationsService.getNotificationPrefs('me')).data).toEqual({ off: ['friend_round', 'invite_first_round'] })

    supabase.rpc.mockResolvedValue({ data: { off: ['invite_first_round'] }, error: null })
    expect((await notificationsService.setNotificationPref('invite_first_round', false)).data).toEqual({ off: ['invite_first_round'] })
    expect(supabase.rpc).toHaveBeenCalledWith('set_notification_pref', { p_type: 'invite_first_round', p_on: false })
  })

  test("a database that doesn't know a kind yet (22023) is a plain error, not \"missing\"", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'Unknown notification type' } })
    const { data, error } = await notificationsService.setNotificationPref('invite_first_round', false)
    expect(data).toBeNull()
    expect(error).toMatchObject({ code: '22023', missing: false })
  })

  test('the list of kinds matches the database (claim_links.sql)', () => {
    expect(NOTIFICATION_PREF_TYPES).toEqual(['reaction', 'comment', 'follow', 'invite_joined', 'welcome', 'friend_round',
      'milestone', 'mention', 'reply', 'partner_tag', 'leaderboard', 'invite_first_round', 'all'])
  })

  test.each([
    ['42P01', { code: '42P01', message: 'relation "public.notification_prefs" does not exist' }],
    ['PGRST205', { code: 'PGRST205', message: "Could not find the table 'public.notification_prefs'" }],
    ['PGRST202', { code: 'PGRST202', message: 'x' }],
    ['404', { status: 404, message: 'Not Found' }],
  ])('a database without the table (%s) is "missing"', async (_name, error) => {
    roundsReply = { data: null, error }
    const reply = await notificationsService.getNotificationPrefs('me')
    expect(reply.data).toBeNull()
    expect(reply.error.missing).toBe(true)
  })

  test('a failed read is not "missing", and nothing throws', async () => {
    roundsReply = { data: null, error: { code: '57014', message: 'timeout' } }
    expect((await notificationsService.getNotificationPrefs('me')).error.missing).toBe(false)
    supabase.from.mockImplementation(() => { throw new Error('offline') })
    expect((await notificationsService.getNotificationPrefs('me')).error.missing).toBe(false)
    await expect(notificationsService.getNotificationPrefs(null)).resolves.toEqual({ data: null, error: null })
  })

  test('setNotificationPref calls the database function and returns what is now off', async () => {
    supabase.rpc.mockResolvedValue({ data: { off: ['reaction', 'comment', 'nope'] }, error: null })
    const { data, error } = await notificationsService.setNotificationPref('reaction', false)
    expect(error).toBeNull()
    expect(data).toEqual({ off: ['comment', 'reaction'] })
    expect(supabase.rpc).toHaveBeenCalledWith('set_notification_pref', { p_type: 'reaction', p_on: false })

    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect((await notificationsService.setNotificationPref('reaction', true)).error.missing).toBe(true)
    supabase.rpc.mockRejectedValue(new Error('offline'))
    expect((await notificationsService.setNotificationPref('reaction', true)).error.missing).toBe(false)
  })
})
