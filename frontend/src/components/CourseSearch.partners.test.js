import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import CourseSearch from './CourseSearch'
import { partnersService } from '../services/partnersService'
import { roundsService, createRoundId } from '../services/roundsService'
import { formatDate } from '../utils/dateFormat'

// Logging your score from a round you were tagged on: /add?with=<round id>
// opens the score form filled in from it (course, tees, date, 9 or 18), with
// a banner, and links the two rounds once yours is saved (CourseSearch.js,
// ScoreEntry.js's prefill).

const R1 = '11111111-1111-4111-8111-111111111111'
const NEW_ROUND = '99999999-9999-4999-8999-999999999999'

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { username: 'tiger' } }),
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
// The payoff screen is tested on its own; here: does it wait for the link?
jest.mock('./PostRoundModal', () => ({ round, partnersReady }) => (
  <div data-testid="post-round">posted {round.id}, partners ready: {String(partnersReady)}</div>
))

// Tees for the course, and the tee the golfer last played there (the
// prefilled tee must win over it)
jest.mock('../services/supabase', () => {
  const makeQuery = (table) => {
    const query = {}
    ;['select', 'eq', 'not', 'order', 'limit', 'ilike', 'or'].forEach((name) => { query[name] = () => query })
    const reply = () => Promise.resolve(
      table === 'tees' ? { data: [{ tee_id: 't-white', tee_name: 'White' }, { tee_id: 't-blue', tee_name: 'Blue' }], error: null }
        : table === 'rounds' ? { data: { tee_id: 't-white' }, error: null }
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
  id: R1, user_id: 'mike-id', short_code: 'K7FX9M', course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines',
  city: 'La Jolla', state: 'CA', tee_id: 't-blue', played_at: '2026-06-14T00:00:00', total_score: 88,
  profiles: { username: 'mike' },
}

const tagged = () => ({
  data: {
    round: mikesRound,
    tagger: { username: 'mike' },
    place: 'Torrey Pines',
    prefill: {
      course: { course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA' },
      teeId: 't-blue', date: '2026-06-14', holes: 9, nineSide: 'back',
    },
  },
  reason: null,
})

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.search}</p>
}

const renderAt = async (path) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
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

let resolveLink

beforeEach(() => {
  partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
  createRoundId.mockReturnValue(NEW_ROUND)
  roundsService.saveRound.mockImplementation(async (round) => ({ data: { id: round.id, total_score: 45 }, error: null }))
  partnersService.loadTaggedRound.mockResolvedValue(tagged())
  partnersService.linkPartnerRound.mockImplementation(() => new Promise((resolve) => {
    resolveLink = () => resolve({ data: { status: 'linked', taggedBack: true, partners: {} }, error: null })
  }))
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

it("opens the score form filled in from the friend's round, then links the two once saved", async () => {
  await renderAt(`/add?with=${R1}`)
  // (no score: only a claim link brings one)
  expect(partnersService.loadTaggedRound).toHaveBeenCalledWith(R1, 'me', { score: null })

  // The banner, and the course, tees, date and nine from mike's round
  expect(screen.getByText("Logging your score from @mike's round at Torrey Pines")).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Enter Score' })).toBeInTheDocument()
  expect(screen.getByLabelText('Date Played')).toHaveValue('2026-06-14')
  expect(screen.getByLabelText('Tees (optional)')).toHaveValue('t-blue')
  expect(screen.getByRole('radio', { name: '9 holes' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('radio', { name: 'Back nine' })).toHaveAttribute('aria-checked', 'true')

  fireEvent.change(screen.getByLabelText('Score (9 holes)'), { target: { value: '45' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Round' }))

  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(1))
  expect(roundsService.saveRound.mock.calls[0][0]).toMatchObject({
    id: NEW_ROUND, course_id: 'c1', club_name: 'Torrey Pines', tee_id: 't-blue', date: '2026-06-14T00:00:00', holesDeclared: 9,
  })

  // Linked: their round and the new one. The payoff's partner picker waits
  // for that (it tags mike back), and ?with= is gone
  await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, NEW_ROUND))
  expect(screen.getByTestId('post-round')).toHaveTextContent('partners ready: false')
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
  await act(async () => resolveLink())
  expect(screen.getByTestId('post-round')).toHaveTextContent('partners ready: true')
})

it('Cancel drops ?with= and goes back to the normal search', async () => {
  await renderAt(`/add?with=${R1}`)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('heading', { name: 'Enter Score' })).not.toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
  expect(partnersService.loadTaggedRound).toHaveBeenCalledTimes(1)
})

it('already logged your score from it, or no longer tagged: shows the round instead', async () => {
  partnersService.loadTaggedRound.mockResolvedValue({ data: { round: mikesRound, myRoundId: NEW_ROUND }, reason: 'already_linked' })
  const { unmount } = await renderAt(`/add?with=${R1}`)
  expect(screen.getByTestId('where')).toHaveTextContent('/rounds/K7FX9M')
  unmount()

  partnersService.loadTaggedRound.mockResolvedValue({ data: { round: mikesRound }, reason: 'not_tagged' })
  await renderAt(`/add?with=${R1}`)
  expect(screen.getByTestId('where')).toHaveTextContent('/rounds/K7FX9M')
})

it("a round that can't be used: a short note and the normal search", async () => {
  partnersService.loadTaggedRound.mockResolvedValue({ data: null, reason: 'unavailable' })
  await renderAt(`/add?with=${R1}`)
  expect(screen.getByText(/We couldn't fill this in from that round/)).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Enter Score' })).not.toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
})

it('a database without playing partners yet: just the normal page', async () => {
  partnersService.loadTaggedRound.mockResolvedValue({ data: null, reason: 'missing' })
  await renderAt(`/add?with=${R1}`)
  expect(screen.queryByText(/We couldn't fill this in/)).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Enter Score' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /Add a Round/ })).toBeInTheDocument()
})

it('no ?with=: nothing is looked up', async () => {
  await renderAt('/add')
  expect(partnersService.loadTaggedRound).not.toHaveBeenCalled()
})

describe('tagged on a game you had already posted yourself', () => {
  const OWN_ROUND = '22222222-2222-4222-8222-222222222222'
  const hasOwnRound = () => {
    const { data } = tagged()
    return { data: { ...data, candidates: [{ id: OWN_ROUND, total_score: 91, date: '2026-06-14' }] }, reason: 'has_own_round' }
  }
  const choice = () => screen.getByRole('region', { name: 'Already posted this round?' })

  beforeEach(() => {
    partnersService.loadTaggedRound.mockResolvedValue(hasOwnRound())
    partnersService.linkPartnerRound.mockResolvedValue({ data: { status: 'linked', taggedBack: true, partners: {} }, error: null })
  })

  it('offers to link that round instead of opening a second score form, and links it', async () => {
    await renderAt(`/add?with=${R1}`)
    // No score form yet: logging it again would count the same holes twice
    expect(screen.queryByRole('heading', { name: 'Enter Score' })).not.toBeInTheDocument()
    expect(choice()).toHaveTextContent('You already posted a round at Torrey Pines around then')
    expect(choice()).toHaveTextContent("If it's the one you played with @mike")

    fireEvent.click(screen.getByRole('button', { name: `Link my 91 (${formatDate('2026-06-14')})` }))
    await waitFor(() => expect(partnersService.linkPartnerRound).toHaveBeenCalledWith(R1, OWN_ROUND))
    // mike's round, now with both scores, and nothing new saved
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/rounds/K7FX9M'))
    expect(roundsService.saveRound).not.toHaveBeenCalled()
  })

  it("\"It's a different round\" opens the prefilled form as before", async () => {
    await renderAt(`/add?with=${R1}`)
    fireEvent.click(screen.getByRole('button', { name: "It's a different round: log my score" }))
    expect(screen.getByRole('heading', { name: 'Enter Score' })).toBeInTheDocument()
    expect(screen.getByText("Logging your score from @mike's round at Torrey Pines")).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Already posted this round?' })).not.toBeInTheDocument()
    expect(partnersService.linkPartnerRound).not.toHaveBeenCalled()
  })

  it("a round that can't be linked (private) says why and stays on the choice", async () => {
    partnersService.linkPartnerRound.mockResolvedValue({
      data: null,
      error: { code: '22023', message: "This round is private, so it can't be linked to your playing partners' rounds", missing: false },
    })
    await renderAt(`/add?with=${R1}`)
    fireEvent.click(screen.getByRole('button', { name: `Link my 91 (${formatDate('2026-06-14')})` }))
    expect(await screen.findByRole('alert')).toHaveTextContent("This round is private, so it can't be linked")
    expect(screen.getByTestId('where')).toHaveTextContent(`/add?with=${R1}`)
    expect(choice()).toBeInTheDocument()
  })
})
