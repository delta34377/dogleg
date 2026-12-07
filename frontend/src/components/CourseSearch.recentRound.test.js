import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import CourseSearch, { readRecentRound } from './CourseSearch'
import { roundsService, createRoundId } from '../services/roundsService'
import { partnersService } from '../services/partnersService'

// Add Round opened with a round in the router state (recentRound): the
// score form opens filled in (course, tees, date, 9 or 18 holes and the
// score), and the golfer posts it like any new round with Save Round
// (CourseSearch.js readRecentRound, ScoreEntry.js prefill.score).
// "Add your recent rounds" used to send a calculator round from the last 8
// days this way. Since the one-Save change it no longer sends rounds here:
// it saves them itself. The state is still read, for a golfer who was
// mid-way when that change went live, so these tests stay. Removing the
// reader is a later tidy-up.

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
jest.mock('./PostRoundModal', () => ({ round }) => <div data-testid="post-round">posted {round.id}</div>)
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

const lastWeekend = {
  course: { course_id: 'c1', course_name: 'South', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA', num_holes: 18 },
  teeId: 't-blue', date: '2026-11-25', holes: 18, score: 86,
}

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.state ? ' (with state)' : ''}</p>
}

async function renderWith(state) {
  const view = render(
    <MemoryRouter initialEntries={[{ pathname: '/add', state }]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/add" element={<><CourseSearch /><Where /></>} />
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
  roundsService.saveRound.mockImplementation(async (round) => ({ data: { id: round.id, total_score: 86 }, error: null }))
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

it('opens the score form filled in with the round, and posts it only on Save Round', async () => {
  await renderWith({ recentRound: lastWeekend })
  expect(screen.getByRole('heading', { name: 'Enter Score' })).toBeInTheDocument()
  expect(screen.getByLabelText('Date Played')).toHaveValue('2026-11-25')
  await waitFor(() => expect(screen.getByLabelText('Tees (optional)')).toHaveValue('t-blue'))
  expect(screen.getByLabelText('Total')).toHaveValue(86)
  // the round is no longer in the history entry (Back or a reload won't reopen it)
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/add$/)
  expect(roundsService.saveRound).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Save Round' }))
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(1))
  expect(roundsService.saveRound.mock.calls[0][0]).toMatchObject({
    id: NEW_ROUND, course_id: 'c1', tee_id: 't-blue', date: '2026-11-25T00:00:00', total: 86, holesDeclared: 18,
  })
  expect(await screen.findByTestId('post-round')).toHaveTextContent(`posted ${NEW_ROUND}`)
})

it('a nine: the score goes in the 9-hole box', async () => {
  await renderWith({ recentRound: { ...lastWeekend, holes: 9, score: 44 } })
  expect(screen.getByRole('radio', { name: '9 holes' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByLabelText('Score (9 holes)')).toHaveValue(44)
})

it('Cancel goes back to the normal search', async () => {
  await renderWith({ recentRound: lastWeekend })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('heading', { name: 'Enter Score' })).not.toBeInTheDocument()
})

it('readRecentRound keeps only the expected shapes', () => {
  expect(readRecentRound(null)).toBeNull()
  expect(readRecentRound({ recentRound: { course: { course_id: 42 } } })).toBeNull()
  expect(readRecentRound({ recentRound: { course: { course_id: 'c1', course_name: { evil: 1 } }, score: 'x' } })).toEqual({
    course: { course_id: 'c1', course_name: '', club_name: '', city: '', state: '' },
    prefill: { teeId: undefined, date: undefined, holes: undefined, score: 'x' }, // ScoreEntry ignores what's odd
  })
})
