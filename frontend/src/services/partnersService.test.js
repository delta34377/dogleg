import {
  partnersService, resetPartnersAvailability, normalizePartner, withPartners, cleanPartnerName, looksLikeContact,
  partnerShareText, roundShareUrl, prefillFromRound, partnerLabel, roundPlace, mergePartnerLists,
} from './partnersService'
import { supabase } from './supabase'
import { roundsService } from './roundsService'

jest.mock('./supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('./roundsService', () => ({ roundsService: { getRound: jest.fn() } }))

const R1 = '11111111-1111-4111-8111-111111111111'
const R2 = '22222222-2222-4222-8222-222222222222'
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const MIKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const MISSING = { code: 'PGRST202', message: 'Could not find the function public.get_round_partners' }

const mikeRow = (extra = {}) => ({
  partner_id: MIKE, username: 'mike', full_name: 'Mike Lee', avatar_url: null,
  partner_name: null, partner_round_id: null, partner_score: null, ...extra,
})
const jakeRow = { partner_id: null, username: null, full_name: null, avatar_url: null, partner_name: 'Jake', partner_round_id: null, partner_score: null }

// Your own rounds (loadTaggedRound looks for one of the same game): the
// rows the next look-up finds, and the filters it used
let ownRounds
let ownRoundsQuery

beforeEach(() => {
  resetPartnersAvailability()
  ownRounds = { data: [], error: null }
  ownRoundsQuery = []
  // (CRA resets mock implementations before every test)
  supabase.from.mockImplementation((table) => {
    const builder = {}
    ;['select', 'eq', 'gte', 'lt', 'or', 'order', 'limit'].forEach((name) => {
      builder[name] = (...args) => {
        ownRoundsQuery.push([name, ...args])
        return builder
      }
    })
    builder.then = (resolve, reject) => Promise.resolve(table === 'rounds' ? ownRounds : { data: [], error: null }).then(resolve, reject)
    return builder
  })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
})

describe('getRoundPartners', () => {
  test('asks once for the real round ids and tidies the answer', async () => {
    supabase.rpc.mockResolvedValue({
      data: { [R1]: [mikeRow({ partner_round_id: R2, partner_score: '88' }), jakeRow, { partner_id: MIKE }], [R2]: [] },
      error: null,
    })
    const { data, error } = await partnersService.getRoundPartners([R1, R1, 'round-1', null, R2])
    expect(error).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith('get_round_partners', { p_round_ids: [R1, R2] })
    // (the golfer without a username is dropped; the score becomes a number)
    expect(data[R1]).toEqual([mikeRow({ partner_round_id: R2, partner_score: 88 }), jakeRow])
    expect(data[R2]).toEqual([])
  })

  test('no real ids: no request', async () => {
    expect(await partnersService.getRoundPartners(['round-1', undefined])).toEqual({ data: {}, error: null })
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  test('a database without the functions: {} and missing, then no more requests', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: MISSING })
    const first = await partnersService.getRoundPartners([R1])
    expect(first.data).toEqual({})
    expect(first.error.missing).toBe(true)
    expect(console.error).not.toHaveBeenCalled()

    const second = await partnersService.getRoundPartners([R2])
    expect(second.error.missing).toBe(true)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
  })

  test('a failed request or a thrown error never throws', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    const failed = await partnersService.getRoundPartners([R1])
    expect(failed).toEqual({ data: {}, error: expect.objectContaining({ code: '57014', missing: false }) })

    supabase.rpc.mockRejectedValueOnce(new Error('Failed to fetch'))
    const thrown = await partnersService.getRoundPartners([R1])
    expect(thrown.data).toEqual({})
    expect(thrown.error.message).toBe('Failed to fetch')
  })

  test('more than 100 rounds go in batches', async () => {
    supabase.rpc.mockResolvedValue({ data: {}, error: null })
    const ids = Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    await partnersService.getRoundPartners(ids)
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    expect(supabase.rpc.mock.calls[0][1].p_round_ids).toHaveLength(100)
    expect(supabase.rpc.mock.calls[1][1].p_round_ids).toHaveLength(50)
  })
})

describe('setRoundPartners', () => {
  test('sends golfer ids and tidied names, and returns this round\'s list', async () => {
    supabase.rpc.mockResolvedValue({ data: { [R1]: [mikeRow(), jakeRow] }, error: null })
    const { data, error } = await partnersService.setRoundPartners(R1, {
      partnerIds: [MIKE, MIKE, 'nope'],
      names: ['  Jake  ', '', 'Big\n  Al'],
    })
    expect(error).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledWith('set_round_partners', {
      p_round_id: R1, p_partner_ids: [MIKE], p_names: ['Jake', 'Big Al'],
    })
    expect(data).toEqual([mikeRow(), jakeRow])
  })

  test('golfers taken off in this edit go along as p_dropped (never one still on the list)', async () => {
    supabase.rpc.mockResolvedValue({ data: { [R1]: [jakeRow] }, error: null })
    const { data, error } = await partnersService.setRoundPartners(R1, {
      partnerIds: [], names: ['Jake'], droppedIds: [MIKE, MIKE, 'nope'],
    })
    expect(error).toBeNull()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith('set_round_partners', {
      p_round_id: R1, p_partner_ids: [], p_names: ['Jake'], p_dropped: [MIKE],
    })
    expect(data).toEqual([jakeRow])

    supabase.rpc.mockClear()
    await partnersService.setRoundPartners(R1, { partnerIds: [MIKE], names: [], droppedIds: [MIKE] })
    expect(supabase.rpc).toHaveBeenCalledWith('set_round_partners', { p_round_id: R1, p_partner_ids: [MIKE], p_names: [] })
  })

  test('a database from before p_dropped: saved again without it, and partners stay available', async () => {
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.set_round_partners(p_dropped, p_names, p_partner_ids, p_round_id)' } })
      .mockResolvedValueOnce({ data: { [R1]: [jakeRow] }, error: null })
    const { data, error } = await partnersService.setRoundPartners(R1, { names: ['Jake'], droppedIds: [MIKE] })
    expect(error).toBeNull()
    expect(data).toEqual([jakeRow])
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    expect(supabase.rpc.mock.calls[1]).toEqual(['set_round_partners', { p_round_id: R1, p_partner_ids: [], p_names: ['Jake'] }])
    // (that "missing" was only about p_dropped: the next call still goes out)
    supabase.rpc.mockResolvedValueOnce({ data: { [R1]: [] }, error: null })
    expect((await partnersService.getRoundPartners([R1])).error).toBeNull()
  })

  test('passes the database\'s reason along', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'You can tag golfers you follow or who follow you. Follow sam to tag them.' } })
    const { data, error } = await partnersService.setRoundPartners(R1, { partnerIds: [MIKE] })
    expect(data).toBeNull()
    expect(error).toMatchObject({ code: '22023', message: expect.stringContaining('Follow sam') })
  })
})

describe('linkPartnerRound and getRecentPartners', () => {
  test('link: the status, whether they were tagged back, and both rounds\' partners', async () => {
    supabase.rpc.mockResolvedValue({ data: { status: 'linked', tagged_back: true, partners: { [R2]: [mikeRow({ partner_round_id: R1, partner_score: 91 })] } }, error: null })
    const { data } = await partnersService.linkPartnerRound(R1, R2)
    expect(supabase.rpc).toHaveBeenCalledWith('link_partner_round', { p_tagged_round_id: R1, p_my_round_id: R2 })
    expect(data.status).toBe('linked')
    expect(data.taggedBack).toBe(true)
    expect(data.partners[R2][0].partner_score).toBe(91)
  })

  test('link: not a round id, no request', async () => {
    const { error } = await partnersService.linkPartnerRound('x', R2)
    expect(error).toBeTruthy()
    expect(supabase.rpc).not.toHaveBeenCalled()
  })

  test('recent partners: only golfers with an id and a username', async () => {
    supabase.rpc.mockResolvedValue({ data: [{ id: MIKE, username: 'mike', full_name: '', avatar_url: null }, { id: 'x', username: 'bad' }, { id: R1 }], error: null })
    const { data } = await partnersService.getRecentPartners(5)
    expect(supabase.rpc).toHaveBeenCalledWith('get_recent_partners', { p_limit: 5 })
    expect(data).toEqual([{ id: MIKE, username: 'mike', full_name: null, avatar_url: null }])
  })
})

describe('loadTaggedRound (/add?with=...)', () => {
  const mikesRound = {
    id: R1, user_id: MIKE, short_code: 'K7FX9M', course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines',
    city: 'La Jolla', state: 'CA', tee_id: 't-blue', played_at: '2026-11-27T00:00:00', holes_played: 18,
    front9: 44, back9: 44, total_score: 88, profiles: { username: 'mike', full_name: 'Mike Lee', avatar_url: null },
  }

  test('tagged and not logged yet: the round, who tagged you and what to fill in', async () => {
    roundsService.getRound.mockResolvedValue({ data: mikesRound, error: null })
    supabase.rpc.mockResolvedValue({ data: { [R1]: [{ ...mikeRow(), partner_id: ME, username: 'tiger' }] }, error: null })
    const { data, reason } = await partnersService.loadTaggedRound(R1, ME)
    expect(reason).toBeNull()
    expect(data.tagger.username).toBe('mike')
    expect(data.place).toMatch(/Torrey Pines/)
    expect(data.prefill).toEqual({
      course: { course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA' },
      teeId: 't-blue', date: '2026-11-27', holes: 18, nineSide: 'front', score: null,
    })
  })

  test("a claim link's score is filled in too", async () => {
    roundsService.getRound.mockResolvedValue({ data: mikesRound, error: null })
    supabase.rpc.mockResolvedValue({ data: { [R1]: [{ ...mikeRow(), partner_id: ME, username: 'tiger' }] }, error: null })
    const { data } = await partnersService.loadTaggedRound(R1, ME, { score: 91 })
    expect(data.prefill.score).toBe(91)
  })

  test('you already posted that game yourself (before being tagged): offered to link it, not to log it twice', async () => {
    roundsService.getRound.mockResolvedValue({ data: mikesRound, error: null })
    supabase.rpc.mockResolvedValue({ data: { [R1]: [{ ...mikeRow(), partner_id: ME, username: 'tiger' }] }, error: null })
    ownRounds = { data: [{ id: R2, total_score: 91, played_at: '2026-11-27T00:00:00+00:00' }, { id: 'junk' }], error: null }

    const { data, reason } = await partnersService.loadTaggedRound(R1, ME)
    expect(reason).toBe('has_own_round')
    expect(data.candidates).toEqual([{ id: R2, total_score: 91, date: '2026-11-27' }])
    // still everything needed for "it's a different round"
    expect(data.prefill.date).toBe('2026-11-27')
    expect(data.tagger.username).toBe('mike')

    // Only your own rounds, at that course, a day either side, not hidden
    expect(supabase.from).toHaveBeenCalledWith('rounds')
    expect(ownRoundsQuery).toEqual(expect.arrayContaining([
      ['eq', 'user_id', ME],
      ['eq', 'course_id', 'c1'],
      ['gte', 'played_at', '2026-11-26'],
      ['lt', 'played_at', '2026-11-29'],
      ['or', 'is_deleted.is.null,is_deleted.eq.false'],
    ]))
  })

  test('the look-up for your own round failing just opens the score form as before', async () => {
    roundsService.getRound.mockResolvedValue({ data: mikesRound, error: null })
    supabase.rpc.mockResolvedValue({ data: { [R1]: [{ ...mikeRow(), partner_id: ME, username: 'tiger' }] }, error: null })
    ownRounds = { data: null, error: { code: '500', message: 'boom' } }
    expect((await partnersService.loadTaggedRound(R1, ME)).reason).toBeNull()
  })

  test('already logged, not tagged, your own round, gone, or not set up', async () => {
    roundsService.getRound.mockResolvedValue({ data: mikesRound, error: null })
    supabase.rpc.mockResolvedValueOnce({ data: { [R1]: [{ ...mikeRow(), partner_id: ME, username: 'tiger', partner_round_id: R2 }] }, error: null })
    expect(await partnersService.loadTaggedRound(R1, ME)).toEqual({ data: { round: mikesRound, myRoundId: R2 }, reason: 'already_linked' })

    supabase.rpc.mockResolvedValueOnce({ data: { [R1]: [jakeRow] }, error: null })
    expect(await partnersService.loadTaggedRound(R1, ME)).toEqual({ data: { round: mikesRound }, reason: 'not_tagged' })

    supabase.rpc.mockResolvedValueOnce({ data: { [R1]: [] }, error: null })
    expect((await partnersService.loadTaggedRound(R1, MIKE)).reason).toBe('own')

    roundsService.getRound.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    supabase.rpc.mockResolvedValueOnce({ data: {}, error: null })
    expect((await partnersService.loadTaggedRound(R1, ME)).reason).toBe('unavailable')

    expect((await partnersService.loadTaggedRound('not-a-round', ME)).reason).toBe('invalid')

    supabase.rpc.mockResolvedValueOnce({ data: null, error: MISSING })
    expect((await partnersService.loadTaggedRound(R1, ME)).reason).toBe('missing')
  })
})

describe('helpers', () => {
  test('normalizePartner keeps golfers with a username and names, and only scores with a round', () => {
    expect(normalizePartner(mikeRow({ partner_score: 88 }))).toMatchObject({ partner_score: null })
    expect(normalizePartner({ partner_id: MIKE })).toBeNull()
    expect(normalizePartner({ partner_name: '  ' })).toBeNull()
    expect(normalizePartner(null)).toBeNull()
    expect(partnerLabel(normalizePartner(mikeRow()))).toBe('@mike')
    expect(partnerLabel(normalizePartner(jakeRow))).toBe('Jake')
  })

  test('withPartners adds lists by round id and keeps the same array when nothing matches', () => {
    const rounds = [{ id: R1 }, { id: R2 }]
    const next = withPartners(rounds, { [R1]: [jakeRow] })
    expect(next[0].partners).toEqual([jakeRow])
    expect(next[1]).toBe(rounds[1])
    expect(withPartners(rounds, {})).toBe(rounds)
  })

  test('cleanPartnerName puts a name on one tidy line', () => {
    expect(cleanPartnerName('  Big \t\n Al ')).toBe('Big Al')
    expect(cleanPartnerName(null)).toBe('')
  })

  test('looksLikeContact: an email address or a phone number is not a name', () => {
    for (const contact of ['dave@gmail.com', 'dave@work', 'Dave (dave@x.co)', '5551234567', '(555) 123-4567',
      '+44 7700 900123', 'Dave 555 1234 567',
      // Spaced out or spelled out
      'dave @ gmail.com', 'dave @gmail.com', 'Dave @ mail.example.co', 'dave at gmail dot com',
      'Dave AT yahoo DOT com', 'dave at gmail.com', 'Dave at work.co.uk',
      // Bracketed, or with a full-width @
      'dave (at) gmail (dot) com', 'dave [at] gmail [dot] com', 'dave(at)gmail.com', 'Dave [AT] yahoo.com',
      'dave\uff20gmail.com', 'dave \uff20 gmail.com']) {
      expect([contact, looksLikeContact(contact)]).toEqual([contact, true])
    }
    for (const name of ['Dave', 'Big Al', '@dave', 'Dave @ work', 'Dave 2', 'Jake Smith Jr.', "O'Neil", '', null, 'Room 101',
      'Dave @ St. Andrews', 'Jim at Pebble', 'Pat at the club', 'Dot', 'Jim at Pebble. Beach', 'Al at St. Andrews', 'Dottie at Riviera',
      'Dave (at the club)', 'Pat (Dot)', 'Jean-Luc', 'Zo\u00eb', 'Jos\u00e9 Mar\u00eda', '\uae40\ubbfc\uc218']) {
      expect([name, looksLikeContact(name)]).toEqual([name, false])
    }
  })

  test('share text with and without an invite link', () => {
    expect(partnerShareText({ place: 'Torrey Pines', roundUrl: 'https://x/rounds/K7', inviteUrl: 'https://x/join/tiger' }))
      .toBe('I logged our round at Torrey Pines on Dogleg. See the card and log your score: https://x/rounds/K7 Join me: https://x/join/tiger')
    expect(partnerShareText({ place: null, roundUrl: 'https://x/rounds/K7', inviteUrl: null }))
      .toBe('I logged our round on Dogleg. See the card and log your score: https://x/rounds/K7')
    expect(roundShareUrl({ id: R1, short_code: 'K7FX9M' })).toMatch(/\/rounds\/K7FX9M$/)
    expect(roundShareUrl({ id: R1 })).toMatch(new RegExp(`/rounds/${R1}$`))
  })

  test('prefillFromRound: your own score from a claim link, only a whole number from 1 to 200', () => {
    const round = { course_id: 'c1', holes_declared: 18, played_at: '2026-11-01' }
    expect(prefillFromRound(round).score).toBeNull()
    expect(prefillFromRound(round, { score: 91 }).score).toBe(91)
    for (const bad of [0, 201, 90.5, '91', null]) expect(prefillFromRound(round, { score: bad }).score).toBeNull()
  })

  test('prefillFromRound: a back nine, no tee, and no course', () => {
    expect(prefillFromRound({ course_id: 'c1', holes_declared: 9, front9: null, back9: 41, played_at: '2026-11-01' }))
      .toMatchObject({ holes: 9, nineSide: 'back', teeId: null, date: '2026-11-01' })
    expect(prefillFromRound({ course_id: null })).toBeNull()
  })
})

describe('roundPlace', () => {
  test('the club name first (like the notifications), else the course, tidied', () => {
    expect(roundPlace({ course_name: 'South', club_name: 'Torrey Pines' })).toBe('Torrey Pines')
    expect(roundPlace({ course_name: 'BETHPAGE BLACK', club_name: '' })).toBe('Bethpage Black')
    expect(roundPlace({ course_name: 'Unknown Course', club_name: null })).toBeNull()
    expect(roundPlace(null)).toBeNull()
  })
})

// "Who'd you play with?" picks from the score form, saved right after the
// round: set_round_partners replaces the list, so the picks are added to
// whoever is already on the round (the friend a tag or claim link tagged
// back, say)
describe('addRoundPartners and mergePartnerLists', () => {
  const JEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  const jenRow = { ...mikeRow(), partner_id: JEN, username: 'jen', full_name: null }
  // get_round_partners answers with `current`, set_round_partners with what it was sent
  const answer = (current, { setError = null, readError = null } = {}) => {
    supabase.rpc.mockImplementation(async (name, args) => {
      if (name === 'get_round_partners') return readError ? { data: null, error: readError } : { data: { [R1]: current }, error: null }
      if (name === 'set_round_partners') {
        if (setError) return { data: null, error: setError }
        const rows = [
          ...args.p_partner_ids.map((id) => (id === MIKE ? mikeRow() : { ...jenRow, partner_id: id })),
          ...args.p_names.map((n) => ({ ...jakeRow, partner_name: n })),
        ]
        return { data: { [R1]: rows }, error: null }
      }
      return { data: null, error: { message: 'unexpected' } }
    })
  }
  const setCalls = () => supabase.rpc.mock.calls.filter(([name]) => name === 'set_round_partners')

  test('keeps whoever is on the round first, then the picks', async () => {
    answer([mikeRow()])
    const { data, error } = await partnersService.addRoundPartners(R1, { partnerIds: [JEN], names: ['Jake'] })
    expect(error).toBeNull()
    expect(setCalls()).toEqual([['set_round_partners', { p_round_id: R1, p_partner_ids: [MIKE, JEN], p_names: ['Jake'] }]])
    expect(data.map(partnerLabel)).toEqual(['@mike', '@jen', 'Jake'])
  })

  test('golfers by id and names in any case count once; nothing new, nothing written', async () => {
    answer([mikeRow(), jakeRow])
    const { data, error } = await partnersService.addRoundPartners(R1, { partnerIds: [MIKE, MIKE], names: ['  JAKE ', 'jake'] })
    expect(error).toBeNull()
    expect(setCalls()).toHaveLength(0)
    expect(data.map(partnerLabel)).toEqual(['@mike', 'Jake'])
  })

  test('over 7: the newest picks are left off, never anyone already on the round', async () => {
    const six = ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'].map((n) => ({ ...jakeRow, partner_name: n }))
    answer(six)
    await partnersService.addRoundPartners(R1, { partnerIds: [JEN], names: ['Jake', 'Dave'] })
    expect(setCalls()[0][1]).toEqual({ p_round_id: R1, p_partner_ids: [JEN], p_names: ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'] })
  })

  test('passes errors on (reading or saving) and never throws', async () => {
    answer([], { readError: { code: '08006', message: 'offline' } })
    let reply = await partnersService.addRoundPartners(R1, { partnerIds: [JEN] })
    expect(reply.data).toBeNull()
    expect(reply.error).toMatchObject({ code: '08006', missing: false })
    expect(setCalls()).toHaveLength(0)

    answer([], { setError: { code: '22023', message: 'Follow jen to tag them.' } })
    reply = await partnersService.addRoundPartners(R1, { partnerIds: [JEN] })
    expect(reply).toEqual({ data: null, error: expect.objectContaining({ code: '22023', message: 'Follow jen to tag them.' }) })

    supabase.rpc.mockRejectedValue(new Error('network down'))
    reply = await partnersService.addRoundPartners(R1, { names: ['Jake'] })
    expect(reply.error).toMatchObject({ message: 'network down' })
  })

  test('stopped: asked once the list is read; when it says stop, nothing is written', async () => {
    answer([mikeRow()])
    const stopped = jest.fn(() => true)
    const reply = await partnersService.addRoundPartners(R1, { partnerIds: [JEN], names: ['Jake'] }, { stopped })
    expect(stopped).toHaveBeenCalledTimes(1)
    expect(reply).toEqual({ data: null, error: expect.objectContaining({ code: 'stopped', missing: false }) })
    expect(setCalls()).toHaveLength(0)

    stopped.mockReturnValue(false)
    const saved = await partnersService.addRoundPartners(R1, { partnerIds: [JEN] }, { stopped })
    expect(saved.error).toBeNull()
    expect(setCalls()).toHaveLength(1)
  })

  test('a database without playing partners: missing, nothing written', async () => {
    answer([], { readError: MISSING })
    const reply = await partnersService.addRoundPartners(R1, { names: ['Jake'] })
    expect(reply.error.missing).toBe(true)
    expect(setCalls()).toHaveLength(0)
  })

  test('mergePartnerLists on its own', () => {
    const current = [mikeRow()]
    const { list, added } = mergePartnerLists(current, [
      { partner_id: MIKE }, { partner_id: JEN }, { partner_id: null, partner_name: '  Jake  ' }, { partner_id: null, partner_name: 'JAKE' }, null,
      { partner_id: null, partner_name: '   ' },
    ])
    expect(added).toBe(2)
    expect(list.map((p) => p.partner_id || p.partner_name)).toEqual([MIKE, JEN, 'Jake'])
    // The list it was given is left alone
    expect(current).toHaveLength(1)
    expect(mergePartnerLists(null, null)).toEqual({ list: [], added: 0 })
  })
})
