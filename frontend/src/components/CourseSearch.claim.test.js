import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import CourseSearch, { readClaimScore } from './CourseSearch'
import { partnersService } from '../services/partnersService'
import { roundsService, createRoundId } from '../services/roundsService'
import { trackEvent } from '../utils/track'

// After claiming a spot from a friend's claim link, Add Round opens as
// /add?with=<their round>&claim=1, the score in the history state (or an
// older address's &score=91) (usePendingClaim.js): the score
// form filled in from their round WITH your score, its own banner, and the
// usual link once saved (CourseSearch.js).

const R1 = '11111111-1111-4111-8111-111111111111'
const NEW_ROUND = '99999999-9999-4999-8999-999999999999'

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { username: 'jake_g' } }),
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  // (the score form's "Who'd you play with?" reads the recent partners;
  // CourseSearch.picks.test.js covers saving picks)
  partnersService: { loadTaggedRound: jest.fn(), linkPartnerRound: jest.fn(), getRecentPartners: jest.fn(), addRoundPartners: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { saveRound: jest.fn() },
  createRoundId: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// The payoff screen is tested on its own; here: is it told the round came from a claim?
jest.mock('./PostRoundModal', () => ({ round, fromClaim }) => (
  <div data-testid="post-round">posted {round.id}, from claim: {String(fromClaim)}</div>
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

const mikesRound = {
  id: R1, user_id: 'mike-id', short_code: 'K7FX9M', course_id: 'c1', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course',
  city: 'Los Angeles', state: 'CA', tee_id: 't-blue', played_at: '2026-06-14T00:00:00', total_score: 84,
  profiles: { username: 'mike' },
}

// loadTaggedRound, as partnersService builds it (the score comes in through options.score)
const taggedWithScore = (score) => ({
  data: {
    round: mikesRound,
    tagger: { username: 'mike' },
    place: 'Rancho Park Golf Course',
    prefill: {
      course: { course_id: 'c1', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course', city: 'Los Angeles', state: 'CA' },
      teeId: 't-blue', date: '2026-06-14', holes: 18, nineSide: 'front', score,
    },
  },
  reason: null,
})

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.search}</p>
}

const renderAt = async (path, state = undefined) => {
  const view = render(
    <MemoryRouter initialEntries={[state === undefined ? path : { pathname: path.split('?')[0], search: `?${path.split('?')[1] || ''}`, state }]}>
      <Routes>
        <Route path="/add" element={<><CourseSearch /><Where /></>} />
        <Route path="/rounds/:code" element={<Where />} />
      </Routes>
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return view
}

beforeEach(() => {
  partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
  createRoundId.mockReturnValue(NEW_ROUND)
  roundsService.saveRound.mockImplementation(async (round) => ({ data: { id: round.id, total_score: 91 }, error: null }))
  partnersService.loadTaggedRound.mockImplementation(async (id, userId, { score }) => taggedWithScore(score))
  partnersService.linkPartnerRound.mockResolvedValue({ data: { status: 'linked', taggedBack: true, partners: {} }, error: null })
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('readClaimScore: a whole number from 1 to 200 in the address, else nothing', () => {
  expect(readClaimScore('91')).toBe(91)
  expect(readClaimScore('200')).toBe(200)
  for (const bad of ['0', '201', '9.5', '-3', 'abc', '', null, '1000']) expect(readClaimScore(bad)).toBeNull()
})

test('a claim opens the form filled in with your score and its own banner; saving links and says so', async () => {
  await renderAt(`/add?with=${R1}&claim=1&score=91`)
  expect(partnersService.loadTaggedRound).toHaveBeenCalledWith(R1, 'me', { score: 91 })

  expect(screen.getByText("Your round from @mike's scorecard. Check it and tap Save Round.")).toBeInTheDocument()
  expect(screen.queryByText(/Logging your score from/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('Date Played')).toHaveValue('2026-06-14')
  expect(screen.getByLabelText('Total')).toHaveValue(91)

  fireEvent.click(screen.getByRole('button', { name: 'Save Round' }))
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(1))
  expect(roundsService.saveRound.mock.calls[0][0]).toMatchObject({ id: NEW_ROUND, course_id: 'c1', tee_id: 't-blue' })
  // The existing link (link_partner_round tells mike, once)
  await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, NEW_ROUND))
  expect(trackEvent).toHaveBeenCalledWith('claim_post_done')
  expect(screen.getByTestId('post-round')).toHaveTextContent('from claim: true')
  // ?with=, ?claim= and ?score= are gone from the address
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
})

test('the score in the history state (how a claim opens it now) fills in the form', async () => {
  await renderAt(`/add?with=${R1}&claim=1`, { claimScore: 91 })
  expect(partnersService.loadTaggedRound).toHaveBeenCalledWith(R1, 'me', { score: 91 })
  expect(screen.getByLabelText('Total')).toHaveValue(91)
  expect(screen.getByText("Your round from @mike's scorecard. Check it and tap Save Round.")).toBeInTheDocument()
})

test('readClaimScore takes a number from the history state too', () => {
  expect(readClaimScore(91)).toBe(91)
  for (const bad of [0, 201, 9.5, -3, NaN]) expect(readClaimScore(bad)).toBeNull()
})

test('a score that is not one is left out (the form still opens, filled in)', async () => {
  await renderAt(`/add?with=${R1}&claim=1&score=999`)
  expect(partnersService.loadTaggedRound).toHaveBeenCalledWith(R1, 'me', { score: null })
  expect(screen.getByText("Your round from @mike's scorecard. Check it and tap Save Round.")).toBeInTheDocument()
})

test('a score without claim=1 is ignored, and a plain tag is not a claim', async () => {
  await renderAt(`/add?with=${R1}&score=91`)
  expect(partnersService.loadTaggedRound).toHaveBeenCalledWith(R1, 'me', { score: null })
  expect(screen.getByText(/Logging your score from @mike's round/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Total'), { target: { value: '90' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Round' }))
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(screen.getByTestId('post-round')).toHaveTextContent('from claim: false'))
  expect(trackEvent).not.toHaveBeenCalledWith('claim_post_done')
})

test('Cancel drops ?with=, ?claim= and ?score=', async () => {
  await renderAt(`/add?with=${R1}&claim=1&score=91`)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
})

test('a claimer who already posted that game links it instead: counted as their post too', async () => {
  const OWN_ROUND = '22222222-2222-4222-8222-222222222222'
  partnersService.loadTaggedRound.mockImplementation(async () => {
    const { data } = taggedWithScore(91)
    return { data: { ...data, candidates: [{ id: OWN_ROUND, total_score: 91, date: '2026-06-14' }] }, reason: 'has_own_round' }
  })
  await renderAt(`/add?with=${R1}&claim=1&score=91`)
  fireEvent.click(screen.getByRole('button', { name: /^Link my 91/ }))
  await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, OWN_ROUND))
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/rounds/K7FX9M'))
  expect(trackEvent).toHaveBeenCalledWith('claim_post_done', { existing: true })
  expect(roundsService.saveRound).not.toHaveBeenCalled()
})
