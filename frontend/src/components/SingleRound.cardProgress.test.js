import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import SingleRound from './SingleRound'
import { roundsService } from '../services/roundsService'
import { followService } from '../services/followService'
import { cardService } from '../services/cardService'

// A signed-in golfer commenting on a single round page: a saved comment asks
// the weekly card whether a hole improved (cardService.checkProgress, which
// AppShell turns into a toast; docs/weekly_card.md). A failed one doesn't.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  cardService: { checkProgress: jest.fn() },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: {
    getRound: jest.fn(),
    getRoundByShortCode: jest.fn(),
    getReactions: jest.fn(),
    getComments: jest.fn(),
    getUserReactions: jest.fn(),
    saveReaction: jest.fn(),
    saveComment: jest.fn(),
  },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowStatuses: jest.fn() },
}))
jest.mock('../context/AuthContext', () => {
  const auth = { user: { id: 'me' } }
  return { useAuth: () => auth }
})

const ROUND = {
  id: 'round-1',
  short_code: 'ABC123',
  user_id: 'friend',
  course_name: 'Pebble Creek',
  total_score: 84,
  played_at: '2026-11-28',
  profiles: { username: 'friend' },
}

function renderRound() {
  return render(
    <MemoryRouter initialEntries={['/rounds/ABC123']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/rounds/:roundId" element={<SingleRound />} />
      </Routes>
    </MemoryRouter>
  )
}

const post = (text) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Add a comment' }), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Post' }))
}

beforeEach(() => {
  roundsService.getRoundByShortCode.mockResolvedValue({ data: ROUND, error: null })
  roundsService.getReactions.mockResolvedValue({ data: [] })
  roundsService.getComments.mockResolvedValue({ data: [] })
  roundsService.getUserReactions.mockResolvedValue({ data: [] })
  roundsService.saveComment.mockImplementation(async (roundId, text) => ({
    data: { id: 'c1', content: text, user_id: 'me', created_at: '2026-11-30T10:00:00Z', profiles: { username: 'mark' } },
    error: null,
  }))
  followService.getFollowStatuses.mockResolvedValue({})
  cardService.checkProgress.mockResolvedValue(null)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.error.mockRestore()
})

test('a saved comment asks the weekly card about progress, once', async () => {
  renderRound()
  expect(await screen.findByText('Pebble Creek')).toBeInTheDocument()

  post('What a round that was')
  expect(await screen.findByText('What a round that was')).toBeInTheDocument()
  expect(roundsService.saveComment).toHaveBeenCalledWith('round-1', 'What a round that was')
  expect(cardService.checkProgress).toHaveBeenCalledTimes(1)
})

test('a comment that fails to save does not', async () => {
  roundsService.saveComment.mockResolvedValue({ data: null, error: { message: 'offline' } })
  renderRound()
  expect(await screen.findByText('Pebble Creek')).toBeInTheDocument()

  post('What a round that was')
  await waitFor(() => expect(roundsService.saveComment).toHaveBeenCalledTimes(1))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(cardService.checkProgress).not.toHaveBeenCalled()
})
