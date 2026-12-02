import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PostRoundModal from './PostRoundModal'
import { partnersService } from '../services/partnersService'

// "Who'd you play with?" on the payoff screen (PostRoundModal.js with the
// real PartnerPicker): picked partners are saved on the way out, like the
// caption, and the picker waits while CourseSearch is still linking.

const R1 = '11111111-1111-4111-8111-111111111111'
const MIKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

// The weekly card's lines have their own tests
// (PostRoundModal.weeklyCard.test.js): here the card isn't installed
jest.mock('../services/cardService', () => ({
  cardService: { getWeeklyCard: () => Promise.resolve({ data: null, error: { missing: true } }) },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me' },
    profile: { username: 'tiger', handicap_index: null, handicap: null },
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
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn(), getRecentPartners: jest.fn(), setRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowing: jest.fn(), getFollowers: jest.fn() },
}))
jest.mock('./ShareModal', () => () => <div role="dialog">Share card</div>)

const savedRow = {
  id: R1, user_id: 'me', short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines',
  played_at: '2026-11-20T00:00:00', total_score: 88, front9: null, back9: null, scores_by_hole: null,
  course_pars: null, par: 72, holes_played: 18, differential: 14.4, dogleg_score: 6.4, strokes_vs_usual: 1.1,
  achievements: [], caption: 'Windy one', photo_url: 'https://example.com/p.jpg',
}

const renderModal = async (props = {}) => {
  const view = render(
    <MemoryRouter initialEntries={['/add']}>
      <Routes>
        <Route path="/add" element={<PostRoundModal round={savedRow} onClose={jest.fn()} {...props} />} />
        <Route path="/my-rounds" element={<p>My Rounds page</p>} />
      </Routes>
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return view
}

const mikeChip = () => within(screen.getByRole('group', { name: 'Playing partners' })).getByRole('button', { name: '@mike' })

beforeEach(() => {
  partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: [] }, error: null })
  partnersService.getRecentPartners.mockResolvedValue({ data: [{ id: MIKE, username: 'mike', full_name: null, avatar_url: null }], error: null })
  partnersService.setRoundPartners.mockResolvedValue({
    data: [{ partner_id: MIKE, username: 'mike', full_name: null, avatar_url: null, partner_name: null, partner_round_id: null, partner_score: null }],
    error: null,
  })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

it('asks who you played with, and Done saves a picked partner before leaving', async () => {
  await renderModal()
  expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()

  fireEvent.click(mikeChip())
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [MIKE], names: [] })
})

it('a tag that fails to save says so at once, and Done then leaves without trying it again', async () => {
  partnersService.setRoundPartners.mockResolvedValue({ data: null, error: { code: '08006', message: 'offline' } })
  await renderModal()
  // The tap saves at once, and the failure shows right there
  fireEvent.click(mikeChip())
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save who you played with")

  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
  expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)
})

it('taking a partner off waits for Save changes, and Done saves it on the way out', async () => {
  partnersService.getRoundPartners.mockResolvedValue({
    data: { [R1]: [{ partner_id: MIKE, username: 'mike', full_name: null, avatar_url: null, partner_name: null, partner_round_id: null, partner_score: null }] },
    error: null,
  })
  partnersService.setRoundPartners.mockResolvedValue({ data: [], error: null })
  await renderModal()
  fireEvent.click(mikeChip())
  expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
  expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)
})

it('Share saves picked partners first (the share card replaces the picker)', async () => {
  await renderModal()
  fireEvent.click(mikeChip())
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  expect(await screen.findByText('Share card')).toBeInTheDocument()
  expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)
})

it('waits while the round is still being linked, and shows nothing without the database functions', async () => {
  const { unmount } = await renderModal({ partnersReady: false })
  expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
  expect(screen.queryByRole('heading', { name: /Who'd you play with\?/ })).not.toBeInTheDocument()
  unmount()

  partnersService.getRoundPartners.mockResolvedValue({ data: {}, error: { missing: true } })
  await renderModal()
  expect(screen.queryByRole('heading', { name: /Who'd you play with\?/ })).not.toBeInTheDocument()
  // The rest of the payoff is all there
  await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled())
})
