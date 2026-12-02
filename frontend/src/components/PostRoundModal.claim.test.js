import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PostRoundModal from './PostRoundModal'
import { isHandicapPageReady } from '../services/handicapService'
import { roundsService } from '../services/roundsService'

// A round logged from a friend's claim link (PostRoundModal's fromClaim):
// under the picker, "Played earlier this year? Add your recent rounds →",
// once that page's database side is in. It leaves like View round and Done
// (a typed caption is saved first).

jest.mock('../services/handicapService', () => ({ isHandicapPageReady: jest.fn() }))
jest.mock('../services/cardService', () => ({
  cardService: { getWeeklyCard: () => Promise.resolve({ data: null, error: { missing: true } }) },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me' },
    profile: { username: 'jake_g', handicap_index: null, handicap: null },
    loadProfile: () => Promise.resolve(),
  }),
}))
jest.mock('../services/supabase', () => {
  const reply = { data: null, count: 0, error: null }
  const query = {}
  ;['select', 'eq', 'not', 'or'].forEach((name) => { query[name] = () => query })
  query.maybeSingle = () => Promise.resolve(reply)
  query.then = (resolve, reject) => Promise.resolve(reply).then(resolve, reject)
  return { supabase: { from: () => query } }
})
jest.mock('../services/roundsService', () => ({
  roundsService: { setRoundPhoto: jest.fn(), updateRoundCaption: jest.fn() },
}))
// The picker has its own tests
jest.mock('./PartnerPicker', () => {
  const { forwardRef } = jest.requireActual('react')
  return forwardRef(function MockPartnerPicker() { return <div data-testid="picker" /> })
})
jest.mock('./ShareModal', () => () => <div role="dialog">Share card</div>)

const savedRow = {
  id: '11111111-1111-4111-8111-111111111111', user_id: 'me', short_code: 'K7FX9M', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course',
  played_at: '2026-12-06T00:00:00', total_score: 91, front9: null, back9: null, scores_by_hole: null,
  course_pars: null, par: 72, holes_played: 18, differential: 18.2, dogleg_score: 5.4, strokes_vs_usual: null,
  achievements: [], caption: '', photo_url: 'https://example.com/p.jpg',
}

const LINK = 'Played earlier this year? Add your recent rounds →'

const renderModal = async (props = {}) => {
  const view = render(
    <MemoryRouter initialEntries={['/add']}>
      <Routes>
        <Route path="/add" element={<PostRoundModal round={savedRow} onClose={jest.fn()} {...props} />} />
        <Route path="/recent-rounds" element={<p>Recent rounds page</p>} />
      </Routes>
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return view
}

beforeEach(() => {
  isHandicapPageReady.mockResolvedValue(true)
  roundsService.updateRoundCaption.mockResolvedValue({ data: { caption: 'Fun one' }, error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('a round from a claim link offers "Add your recent rounds" under the picker', async () => {
  await renderModal({ fromClaim: true })
  expect(screen.getByRole('button', { name: LINK })).toBeInTheDocument()
  // (after the picker)
  expect(screen.getByTestId('picker').compareDocumentPosition(screen.getByRole('button', { name: LINK })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('it opens "Add your recent rounds", saving a typed caption first', async () => {
  await renderModal({ fromClaim: true })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Fun one' } })
  fireEvent.click(screen.getByRole('button', { name: LINK }))
  expect(await screen.findByText('Recent rounds page')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).toHaveBeenCalledWith(savedRow.id, 'Fun one')
})

test('not until that page is ready in the database', async () => {
  isHandicapPageReady.mockResolvedValue(false)
  await renderModal({ fromClaim: true })
  expect(screen.queryByRole('button', { name: LINK })).not.toBeInTheDocument()
})

test('a round posted any other way: as before (not even asked)', async () => {
  await renderModal()
  expect(screen.queryByRole('button', { name: LINK })).not.toBeInTheDocument()
  expect(isHandicapPageReady).not.toHaveBeenCalled()
})
