import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MyRounds from './MyRounds'
import { roundsService } from '../services/roundsService'
import { followService } from '../services/followService'
import { partnersService } from '../services/partnersService'

// My Rounds loads the playing partners of the rounds it shows in one batch,
// after the cards are up ("👥 with @mike and Jake"), and shows the cards as
// before when that fails or the database doesn't have partners yet.

const R1 = '11111111-1111-4111-8111-111111111111'
const R2 = '22222222-2222-4222-8222-222222222222'

jest.mock('../services/supabase', () => {
  const query = { select: () => query, eq: () => query, or: () => Promise.resolve({ count: 2, error: null }) }
  return { supabase: { from: () => query } }
})
jest.mock('../services/roundsService', () => ({
  roundsService: { getMyRoundsWithEverything: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowCounts: jest.fn() },
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn() },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { id: 'me', username: 'me_golfer' } }),
}))
jest.mock('./AvatarUpload', () => () => null)

const renderMyRounds = () => render(
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <MyRounds />
  </MemoryRouter>
)

beforeEach(() => {
  roundsService.getMyRoundsWithEverything.mockResolvedValue({
    data: {
      rounds: [
        { id: R1, course_name: 'Home Course', total_score: 80, played_at: '2026-07-04' },
        { id: R2, course_name: 'Away Course', total_score: 85, played_at: '2026-07-01' },
      ],
      reactions: [], userReactions: [], comments: [],
    },
    error: null,
  })
  followService.getFollowCounts.mockResolvedValue({ followers: 0, following: 0 })
  window.scrollTo = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
})

test('one request for the partners of every round shown, merged into the cards', async () => {
  partnersService.getRoundPartners.mockResolvedValue({
    data: {
      [R1]: [
        { partner_id: 'mike-id', username: 'mike', partner_name: null, partner_round_id: 'mikes-round', partner_score: 88 },
        { partner_id: null, username: null, partner_name: 'Jake', partner_round_id: null, partner_score: null },
      ],
      [R2]: [],
    },
    error: null,
  })
  renderMyRounds()
  expect(await screen.findByRole('link', { name: '@mike' })).toHaveAttribute('href', '/profile/mike')
  expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(1)
  expect(partnersService.getRoundPartners).toHaveBeenCalledWith([R1, R2])
  expect(screen.getByText('Jake')).toBeInTheDocument()
  // Only the round with partners gets a line
  expect(screen.getAllByText(/^with/)).toHaveLength(1)
})

test('no partners line (and the cards as before) when the database has none yet', async () => {
  partnersService.getRoundPartners.mockResolvedValue({ data: {}, error: { missing: true } })
  renderMyRounds()
  expect(await screen.findByText('Home Course')).toBeInTheDocument()
  expect(screen.getByText('Away Course')).toBeInTheDocument()
  expect(screen.queryByText(/👥/)).not.toBeInTheDocument()
})
