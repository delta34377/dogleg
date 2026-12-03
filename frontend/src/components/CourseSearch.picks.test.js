import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import CourseSearch, { PICKS_ATTEMPT_MS } from './CourseSearch'
import { partnersService } from '../services/partnersService'
import { roundsService, createRoundId } from '../services/roundsService'
import { trackEvent } from '../utils/track'

// "Who'd you play with?" inside the score form: the picks are held by the
// form and saved here right after the round (CourseSearch.js savePicks), via
// partnersService.addRoundPartners (which keeps whoever is already on the
// round). In a round logged from a tag or a claim link, only after the two
// rounds are linked (that tags the friend back). The post-round screen
// waits meanwhile (partnersReady) and is told how it went
// (pendingPartners).

const R1 = '11111111-1111-4111-8111-111111111111'
const NEW_ROUND = '99999999-9999-4999-8999-999999999999'
const MIKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const JEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { username: 'tiger' } }),
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { loadTaggedRound: jest.fn(), linkPartnerRound: jest.fn(), getRecentPartners: jest.fn(), addRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowers: jest.fn(), getFollowing: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { saveRound: jest.fn() },
  createRoundId: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// The payoff screen has its own tests: here, what it's told
jest.mock('./PostRoundModal', () => ({ round, partnersReady, pendingPartners }) => (
  <div data-testid="post-round">
    posted {round.id}, partners ready: {String(partnersReady)}, picks: {pendingPartners ? pendingPartners.status : 'none'}
    {pendingPartners?.error ? `, error ${pendingPartners.error.code}` : ''}
  </div>
))
jest.mock('../services/supabase', () => {
  const makeQuery = (table) => {
    const query = {}
    ;['select', 'eq', 'not', 'order', 'limit', 'ilike', 'or'].forEach((name) => { query[name] = () => query })
    const reply = () => Promise.resolve(
      table === 'tees' ? { data: [{ tee_id: 't-blue', tee_name: 'Blue' }], error: null }
        : table === 'rounds' ? { data: null, error: null }
          : { data: { course_id: 'c1', num_holes: 18, total_par: 72, pars: null }, error: null }
    )
    query.single = reply
    query.maybeSingle = reply
    query.then = (resolve, reject) => reply().then(resolve, reject)
    return query
  }
  return { supabase: { from: makeQuery, rpc: jest.fn() } }
})

const golfer = (id, username) => ({ id, username, full_name: null, avatar_url: null })
// addRoundPartners' third argument: { stopped }, asked between its read and
// its write
const STOP = { stopped: expect.any(Function) }

const mikesRound = {
  id: R1, user_id: MIKE, short_code: 'K7FX9M', course_id: 'c1', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course',
  city: 'Los Angeles', state: 'CA', tee_id: 't-blue', played_at: '2026-06-14T00:00:00', total_score: 84,
  profiles: { username: 'mike', avatar_url: null },
}
const tagged = (score = null) => ({
  data: {
    round: mikesRound,
    tagger: { username: 'mike', avatar_url: null },
    place: 'Rancho Park Golf Course',
    prefill: {
      course: { course_id: 'c1', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course', city: 'Los Angeles', state: 'CA' },
      teeId: 't-blue', date: '2026-06-14', holes: 18, nineSide: 'front', score,
    },
  },
  reason: null,
})
const lastWeekend = {
  course: { course_id: 'c1', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course', city: 'Los Angeles', state: 'CA', num_holes: 18 },
  teeId: 't-blue', date: '2026-11-28', holes: 18, score: 86,
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
// The same with fake timers: let the promises in flight settle
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve() })

const renderAt = async (path, state = undefined) => {
  const [pathname, search = ''] = path.split('?')
  const view = render(
    <MemoryRouter initialEntries={[{ pathname, search: search ? `?${search}` : '', state }]}>
      <Routes>
        <Route path="/add" element={<CourseSearch />} />
      </Routes>
    </MemoryRouter>
  )
  await flush()
  await flush()
  return view
}

const chip = (name) => within(screen.getByRole('group', { name: 'Playing partners' })).getByRole('button', { name })
const addName = (name) => {
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
}
const saveRound = () => fireEvent.click(screen.getByRole('button', { name: 'Save Round' }))
const payoff = () => screen.getByTestId('post-round')

let resolveLink
let finishSave

beforeEach(() => {
  createRoundId.mockReturnValue(NEW_ROUND)
  roundsService.saveRound.mockImplementation(async (round) => ({ data: { id: round.id, total_score: 86 }, error: null }))
  partnersService.getRecentPartners.mockResolvedValue({ data: [golfer(MIKE, 'mike'), golfer(JEN, 'jen')], error: null })
  partnersService.loadTaggedRound.mockImplementation(async (id, userId, { score }) => tagged(score))
  partnersService.linkPartnerRound.mockImplementation(() => new Promise((resolve) => {
    resolveLink = (reply = { data: { status: 'linked', taggedBack: true, partners: {} }, error: null }) => resolve(reply)
  }))
  partnersService.addRoundPartners.mockImplementation(() => new Promise((resolve) => {
    finishSave = (reply = { data: [], error: null }) => resolve(reply)
  }))
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('nobody picked: nothing is saved and the payoff picker is ready at once', async () => {
  await renderAt('/add', { recentRound: lastWeekend })
  saveRound()
  await waitFor(() => expect(payoff()).toHaveTextContent('partners ready: true, picks: none'))
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  expect(trackEvent).not.toHaveBeenCalledWith('partners_saved', expect.anything())
})

test('picks from the form are saved right after the round, and the payoff waits for them', async () => {
  await renderAt('/add', { recentRound: lastWeekend })
  fireEvent.click(chip('@jen'))
  addName('Jake')
  saveRound()

  await waitFor(() => expect(partnersService.addRoundPartners).toHaveBeenCalledWith(NEW_ROUND, { partnerIds: [JEN], names: ['Jake'] }, STOP))
  expect(payoff()).toHaveTextContent('partners ready: false, picks: saving')

  await act(async () => finishSave())
  expect(payoff()).toHaveTextContent('partners ready: true, picks: saved')
  // Counts only, never who
  expect(trackEvent).toHaveBeenCalledWith('partners_saved', { source: 'score_entry', golfers: 1, names: 1 })
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
})

test('a tag: the picks wait for the link (which tags mike back), and the form shows mike fixed first', async () => {
  await renderAt(`/add?with=${R1}`)
  expect(screen.getByRole('button', { name: '@mike, added from their round' })).toBeDisabled()
  fireEvent.click(chip('@jen'))
  fireEvent.change(screen.getByLabelText('Total'), { target: { value: '90' } })
  saveRound()

  await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, NEW_ROUND))
  await flush()
  // Not before the link has answered
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  expect(payoff()).toHaveTextContent('partners ready: false, picks: saving')

  await act(async () => resolveLink())
  await waitFor(() => expect(partnersService.addRoundPartners).toHaveBeenCalledWith(NEW_ROUND, { partnerIds: [JEN], names: [] }, STOP))
  expect(trackEvent).toHaveBeenCalledWith('partner_round_linked', { status: 'linked' })
  expect(payoff()).toHaveTextContent('partners ready: false, picks: saving')
  await act(async () => finishSave())
  expect(payoff()).toHaveTextContent('partners ready: true, picks: saved')
})

test('a claim: the same after the link, even when the link failed; claim_post_done as before', async () => {
  await renderAt(`/add?with=${R1}&claim=1`, { claimScore: 91 })
  expect(screen.getByLabelText('Total')).toHaveValue(91)
  addName('Dave')
  saveRound()
  await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, NEW_ROUND))
  expect(trackEvent).toHaveBeenCalledWith('claim_post_done')

  await act(async () => resolveLink({ data: null, error: { code: '08006', message: 'offline' } }))
  expect(trackEvent).toHaveBeenCalledWith('partner_round_linked', { status: 'failed' })
  await waitFor(() => expect(partnersService.addRoundPartners).toHaveBeenCalledWith(NEW_ROUND, { partnerIds: [], names: ['Dave'] }, STOP))
  await act(async () => finishSave())
  expect(payoff()).toHaveTextContent('picks: saved')
})

test('a network failure is tried once more after 2 seconds; a second failure is reported to the payoff', async () => {
  jest.useFakeTimers()
  partnersService.addRoundPartners.mockResolvedValue({ data: null, error: { code: '08006', message: 'offline', missing: false } })
  render(
    <MemoryRouter initialEntries={[{ pathname: '/add', state: { recentRound: lastWeekend } }]}>
      <Routes><Route path="/add" element={<CourseSearch />} /></Routes>
    </MemoryRouter>
  )
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  await settle()
  fireEvent.click(chip('@jen'))
  saveRound()
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
  expect(payoff()).toHaveTextContent('picks: saving')

  await act(async () => { jest.advanceTimersByTime(1900) })
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
  await act(async () => { jest.advanceTimersByTime(200) })
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(2)
  expect(payoff()).toHaveTextContent('partners ready: true, picks: failed, error 08006')
  expect(trackEvent).toHaveBeenCalledWith('partners_save_failed', { source: 'score_entry' })
  expect(trackEvent).not.toHaveBeenCalledWith('partners_saved', expect.anything())
})

test('a save that never answers gives up after 10 seconds a try, so the payoff always hears how it went', async () => {
  jest.useFakeTimers()
  // Both tries hang (supabase-js has no time limit of its own)
  partnersService.addRoundPartners.mockImplementation(() => new Promise(() => {}))
  render(
    <MemoryRouter initialEntries={[{ pathname: '/add', state: { recentRound: lastWeekend } }]}>
      <Routes><Route path="/add" element={<CourseSearch />} /></Routes>
    </MemoryRouter>
  )
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  await settle()
  addName('Dave')
  saveRound()
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
  expect(payoff()).toHaveTextContent('picks: saving')

  // The first try runs out of time, then the second one starts 2 s later
  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS) })
  await settle()
  expect(payoff()).toHaveTextContent('picks: saving')
  await act(async () => { jest.advanceTimersByTime(2000) })
  await settle()
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(2)
  expect(payoff()).toHaveTextContent('picks: saving')
  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS) })
  await settle()
  expect(payoff()).toHaveTextContent('partners ready: true, picks: failed, error timeout')
  expect(trackEvent).toHaveBeenCalledWith('partners_save_failed', { source: 'score_entry' })
})

// The link tags mike back. addRoundPartners reads the round's list and
// saves it whole (set_round_partners replaces it), so a list read before the
// link has landed would take mike (and his note) off again: when the link
// hasn't answered in time, nothing is saved from here. The post-round picker
// reads the round once the link answers and offers the picks with "Try
// again".
const openTaggedFormWithFakeTimers = async () => {
  jest.useFakeTimers()
  render(
    <MemoryRouter initialEntries={[{ pathname: '/add', search: `?with=${R1}` }]}>
      <Routes><Route path="/add" element={<CourseSearch />} /></Routes>
    </MemoryRouter>
  )
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  await settle()
  fireEvent.click(chip('@jen'))
  addName('Dave')
  fireEvent.change(screen.getByLabelText('Total'), { target: { value: '90' } })
  saveRound()
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, NEW_ROUND)
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
}

test("a link to the friend's round that hasn't answered in 10 seconds: the picks are never saved without mike", async () => {
  partnersService.addRoundPartners.mockResolvedValue({ data: [], error: null })
  await openTaggedFormWithFakeTimers()

  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS) })
  await settle()
  // Given up: reported as a failure the picker can try again, and nothing
  // was read or written (still linking, so the picker waits)
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  expect(payoff()).toHaveTextContent('partners ready: false, picks: failed, error timeout')
  expect(trackEvent).toHaveBeenCalledWith('partners_save_failed', { source: 'score_entry' })

  // The link lands much later (a stalled connection recovering): still
  // nothing from here, and the picker can now read the round with mike on it
  await act(async () => resolveLink())
  await settle()
  await act(async () => { jest.advanceTimersByTime(60000) })
  await settle()
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  expect(payoff()).toHaveTextContent('partners ready: true, picks: failed, error timeout')
  expect(trackEvent).not.toHaveBeenCalledWith('partners_saved', expect.anything())
})

test('a link that answers in time (even after 9 seconds) is followed by the save', async () => {
  partnersService.addRoundPartners.mockResolvedValue({ data: [], error: null })
  await openTaggedFormWithFakeTimers()
  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS - 1000) })
  expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  await act(async () => resolveLink())
  await settle()
  expect(partnersService.addRoundPartners).toHaveBeenCalledWith(NEW_ROUND, { partnerIds: [JEN], names: ['Dave'] }, STOP)
  expect(payoff()).toHaveTextContent('partners ready: true, picks: saved')
})

test('a try that ran out of time is told to stop, so its late answer never writes', async () => {
  jest.useFakeTimers()
  const stops = []
  partnersService.addRoundPartners.mockImplementation((roundId, picks, { stopped }) => {
    stops.push(stopped)
    return new Promise(() => {})
  })
  render(
    <MemoryRouter initialEntries={[{ pathname: '/add', state: { recentRound: lastWeekend } }]}>
      <Routes><Route path="/add" element={<CourseSearch />} /></Routes>
    </MemoryRouter>
  )
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  await settle()
  addName('Dave')
  saveRound()
  await settle()
  await act(async () => { jest.advanceTimersByTime(10) })
  expect(stops).toHaveLength(1)
  expect(stops[0]()).toBe(false)

  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS) })
  await settle()
  // The first try gave up: it stops; the second hasn't started yet
  expect(stops[0]()).toBe(true)
  await act(async () => { jest.advanceTimersByTime(2000) })
  await settle()
  expect(stops).toHaveLength(2)
  expect(stops[1]()).toBe(false)
  await act(async () => { jest.advanceTimersByTime(PICKS_ATTEMPT_MS) })
  await settle()
  expect(stops[1]()).toBe(true)
  expect(payoff()).toHaveTextContent('picks: failed, error timeout')
})

test.each(['22023', '42501', 'P0002'])('a %s answer is not tried again', async (code) => {
  partnersService.addRoundPartners.mockResolvedValue({ data: null, error: { code, message: 'no', missing: false } })
  await renderAt('/add', { recentRound: lastWeekend })
  fireEvent.click(chip('@jen'))
  saveRound()
  await waitFor(() => expect(payoff()).toHaveTextContent(`picks: failed, error ${code}`))
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
})

test('a database without playing partners: not tried again, nothing to show', async () => {
  partnersService.addRoundPartners.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
  await renderAt('/add', { recentRound: lastWeekend })
  fireEvent.click(chip('@jen'))
  saveRound()
  await waitFor(() => expect(payoff()).toHaveTextContent('partners ready: true, picks: missing'))
  expect(partnersService.addRoundPartners).toHaveBeenCalledTimes(1)
  expect(trackEvent).not.toHaveBeenCalledWith('partners_save_failed', expect.anything())
})
