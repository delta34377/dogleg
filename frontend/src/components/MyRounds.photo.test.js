import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MyRounds from './MyRounds'
import { roundsService } from '../services/roundsService'
import { followService } from '../services/followService'
import { prepareRoundPhoto } from '../utils/roundPhoto'

// My Rounds wires the cards' photo and caption editing (onRoundUpdated), so
// a photo or caption added from a card shows up in place.

jest.mock('../services/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    or: () => Promise.resolve({ count: 1, error: null }),
  }
  return { supabase: { from: () => query } }
})
jest.mock('../services/roundsService', () => ({
  roundsService: {
    getMyRoundsWithEverything: jest.fn(),
    saveReaction: jest.fn(),
    setRoundPhoto: jest.fn(),
    updateRoundCaption: jest.fn(),
  },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowCounts: jest.fn() },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { id: 'me', username: 'me_golfer' } }),
}))
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))
jest.mock('./AvatarUpload', () => () => null)

const PHOTO_URL = 'https://example.supabase.co/storage/v1/object/public/round-photos/me/r1-abc.jpg'

// Yesterday, as the database stores played_at
function yesterday() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T00:00:00`
}

beforeEach(() => {
  roundsService.getMyRoundsWithEverything.mockResolvedValue({
    data: {
      rounds: [{ id: 'r1', course_name: 'Home Course', total_score: 80, played_at: yesterday(), caption: '', photo_url: null }],
      reactions: [],
      userReactions: [],
      comments: [],
    },
    error: null,
  })
  roundsService.setRoundPhoto.mockResolvedValue({ data: { photo_url: PHOTO_URL }, error: null })
  roundsService.updateRoundCaption.mockImplementation(async (id, text) => ({ data: { caption: text }, error: null }))
  prepareRoundPhoto.mockResolvedValue(new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' }))
  followService.getFollowCounts.mockResolvedValue({ followers: 0, following: 0 })
  window.scrollTo = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

const renderMyRounds = () => render(
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <MyRounds />
  </MemoryRouter>
)

test('a recent round without a photo asks for one, and the photo lands on the card', async () => {
  renderMyRounds()
  expect(await screen.findByRole('button', { name: /Add a photo from this round/ })).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
    target: { files: [new File(['raw'], 'IMG_2.jpg', { type: 'image/jpeg' })] },
  })

  expect(await screen.findByRole('img', { name: 'From this round' })).toHaveAttribute('src', PHOTO_URL)
  expect(roundsService.setRoundPhoto).toHaveBeenCalledWith('r1', expect.any(File))
})

test('a caption added from the menu shows on the card', async () => {
  renderMyRounds()
  expect(await screen.findByText('Home Course')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Round options' }))
  // Delete is still there next to the new items
  expect(screen.getByRole('button', { name: 'Delete Round' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Add caption/ }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Caption' }), { target: { value: 'Great day with the crew' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))

  expect(await screen.findByText('💬 Great day with the crew')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).toHaveBeenCalledWith('r1', 'Great day with the crew')
})
