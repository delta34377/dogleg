import { roundsService } from './roundsService'

// Adding a photo or caption to a round after posting:
// roundsService.setRoundPhoto and roundsService.updateRoundCaption.
//
// The same tiny stand-in for Supabase as roundsService.test.js: every
// database call takes the next reply from mockDb.replies (in order) and
// records what was asked.
const mockDb = { replies: [], calls: [], uploads: [], uploadReplies: [], removes: [] }

jest.mock('./supabase', () => {
  const PUBLIC = 'https://example.supabase.co/storage/v1/object/public/round-photos/'

  const makeQuery = (table) => {
    const call = { table, ops: [] }
    mockDb.calls.push(call)
    const reply = () => Promise.resolve(mockDb.replies.shift() || { data: null, error: null })
    const query = {}
    ;['select', 'insert', 'update', 'delete', 'eq', 'or', 'limit', 'in'].forEach((name) => {
      query[name] = (...args) => {
        call.ops.push([name, ...args])
        return query
      }
    })
    query.single = () => reply()
    query.maybeSingle = () => reply()
    query.then = (resolve, reject) => reply().then(resolve, reject)
    return query
  }

  const bucket = {
    upload: (path, file, options) => {
      mockDb.uploads.push({ path, file, options })
      return Promise.resolve(mockDb.uploadReplies.shift() || { data: { path }, error: null })
    },
    getPublicUrl: (path) => ({ data: { publicUrl: PUBLIC + path } }),
    remove: (paths) => {
      mockDb.removes.push(...paths)
      return Promise.resolve({ data: [], error: null })
    },
  }

  return {
    supabase: {
      from: (table) => makeQuery(table),
      storage: { from: () => bucket },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) },
    },
  }
})

const ROUND_ID = '11111111-2222-4333-8444-555555555555'
const PUBLIC = 'https://example.supabase.co/storage/v1/object/public/round-photos/'
const OLD_URL = `${PUBLIC}user-1/${ROUND_ID}.jpg`
// "{user}/{round}-{tag}.jpg": a fresh name, never the old one
const FRESH_PATH = new RegExp(`^user-1/${ROUND_ID}-[0-9a-z]+\\.jpg$`)

const photo = () => new Blob(['clean jpeg'], { type: 'image/jpeg' })
const updates = () =>
  mockDb.calls.filter((c) => c.ops.some(([op]) => op === 'update'))

beforeEach(() => {
  mockDb.replies = []
  mockDb.calls = []
  mockDb.uploads = []
  mockDb.uploadReplies = []
  mockDb.removes = []
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('setRoundPhoto', () => {
  it('uploads to a fresh file in your folder, points the round at it, and removes the old file', async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: OLD_URL }, error: null }, // the lookup
      { data: [{ id: ROUND_ID }], error: null },                   // the update (one row changed)
    )

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(mockDb.uploads).toHaveLength(1)
    const { path, options } = mockDb.uploads[0]
    expect(path).toMatch(FRESH_PATH)
    expect(options).toMatchObject({ contentType: 'image/jpeg', upsert: false })

    // Only your own round, and only the photo column
    const [lookup, update] = mockDb.calls
    expect(lookup.ops).toEqual(expect.arrayContaining([['eq', 'id', ROUND_ID], ['eq', 'user_id', 'user-1']]))
    expect(update.ops).toContainEqual(['update', { photo_url: PUBLIC + path }])
    expect(update.ops).toEqual(expect.arrayContaining([['eq', 'id', ROUND_ID], ['eq', 'user_id', 'user-1']]))

    expect(result).toEqual({ data: { photo_url: PUBLIC + path }, error: null })
    expect(mockDb.removes).toEqual([`user-1/${ROUND_ID}.jpg`])
  })

  it('adds a first photo without removing anything', async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: null }, error: null },
      { data: [{ id: ROUND_ID, photo_url: `${PUBLIC}user-1/${ROUND_ID}-abc.jpg` }], error: null },
    )

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.error).toBeNull()
    expect(result.data.photo_url).toBe(`${PUBLIC}user-1/${ROUND_ID}-abc.jpg`)
    expect(mockDb.removes).toEqual([])
  })

  it("never removes an old photo outside the user's own folder", async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: OLD_URL.replace('user-1/', 'someone-else/') }, error: null },
      { data: [{ id: ROUND_ID, photo_url: 'x' }], error: null },
    )

    await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(mockDb.removes).toEqual([])
  })

  it('uploads nothing for a round that is not yours (or gone)', async () => {
    mockDb.replies.push({ data: null, error: null })

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.stage).toBe('round')
    expect(result.error).toBeInstanceOf(Error)
    expect(mockDb.uploads).toHaveLength(0)
    expect(updates()).toHaveLength(0)
  })

  it('stops with stage "photo" when the upload fails, leaving the round alone', async () => {
    mockDb.replies.push({ data: { id: ROUND_ID, photo_url: OLD_URL }, error: null })
    mockDb.uploadReplies.push({ data: null, error: { message: 'Network request failed' } })

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.stage).toBe('photo')
    expect(updates()).toHaveLength(0)
    expect(mockDb.removes).toEqual([])
  })

  it('removes the new file and keeps the old one when nothing was updated (no permission)', async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: OLD_URL }, error: null },
      { data: [], error: null }, // RLS filtered the row out: zero rows changed
    )

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.stage).toBe('round')
    expect(result.error).toBeInstanceOf(Error)
    expect(mockDb.removes).toHaveLength(1)
    expect(mockDb.removes[0]).toMatch(FRESH_PATH)
  })

  it('removes the new file when the server refuses the update', async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: null }, error: null },
      { data: null, error: { code: '42501', message: 'permission denied for table rounds' } },
    )

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.error.code).toBe('42501')
    expect(mockDb.removes[0]).toMatch(FRESH_PATH)
  })

  it('keeps the new file after a network error, because the update may have happened', async () => {
    mockDb.replies.push(
      { data: { id: ROUND_ID, photo_url: OLD_URL }, error: null },
      { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } },
    )

    const result = await roundsService.setRoundPhoto(ROUND_ID, photo())

    expect(result.stage).toBe('round')
    expect(mockDb.removes).toEqual([])
  })

  it('refuses anything that is not a re-encoded file', async () => {
    const result = await roundsService.setRoundPhoto(ROUND_ID, 'https://elsewhere.example/pic.jpg')

    expect(result.stage).toBe('photo')
    expect(mockDb.calls).toHaveLength(0)
    expect(mockDb.uploads).toHaveLength(0)
  })
})

describe('updateRoundCaption', () => {
  it('writes the trimmed caption on your own round only', async () => {
    mockDb.replies.push({ data: [{ id: ROUND_ID, caption: 'Broke 90!' }], error: null })

    const result = await roundsService.updateRoundCaption(ROUND_ID, '  Broke 90!  ')

    expect(result).toEqual({ data: { caption: 'Broke 90!' }, error: null })
    const [call] = mockDb.calls
    expect(call.table).toBe('rounds')
    expect(call.ops).toContainEqual(['update', { caption: 'Broke 90!' }])
    expect(call.ops).toEqual(expect.arrayContaining([['eq', 'id', ROUND_ID], ['eq', 'user_id', 'user-1']]))
  })

  it('keeps captions to 280 characters', async () => {
    mockDb.replies.push({ data: [{ id: ROUND_ID }], error: null })

    const result = await roundsService.updateRoundCaption(ROUND_ID, 'a'.repeat(400))

    const [call] = mockDb.calls
    const [, sent] = call.ops.find(([op]) => op === 'update')
    expect(sent.caption).toHaveLength(280)
    expect(result.data.caption).toHaveLength(280)
  })

  it('clears the caption with an empty one', async () => {
    mockDb.replies.push({ data: [{ id: ROUND_ID, caption: '' }], error: null })

    const result = await roundsService.updateRoundCaption(ROUND_ID, '   ')

    expect(mockDb.calls[0].ops).toContainEqual(['update', { caption: '' }])
    expect(result).toEqual({ data: { caption: '' }, error: null })
  })

  it('reports an error when nothing was updated, instead of a caption that vanishes on refresh', async () => {
    mockDb.replies.push({ data: [], error: null })

    const result = await roundsService.updateRoundCaption(ROUND_ID, 'Windy one')

    expect(result.data).toBeNull()
    expect(result.error).toBeInstanceOf(Error)
  })

  it('passes a database error through', async () => {
    const error = { code: '42501', message: 'permission denied for table rounds' }
    mockDb.replies.push({ data: null, error })

    const result = await roundsService.updateRoundCaption(ROUND_ID, 'Windy one')

    expect(result).toEqual({ data: null, error })
  })
})
