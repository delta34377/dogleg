import { notificationsService } from './notificationsService'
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
