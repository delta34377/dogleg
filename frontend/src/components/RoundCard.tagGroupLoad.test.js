import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard from './RoundCard'
import { claimService } from '../services/claimService'

// "Tag your group" is downloaded only when it is opened (RoundCard.js). If
// that download fails (no signal, or an app left open across a new
// version), the sheet just doesn't open: the card and the page keep working.

jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { claimsInstalled: jest.fn() },
}))
// The download fails
jest.mock('./TagGroupSheet', () => {
  throw new Error('Loading chunk 123 failed.')
})

const ROUND = {
  id: 'r1', user_id: 'me', short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines', is_private: false,
  city: 'La Jolla', state: 'CA', total: 88, front9: 47, back9: 41, par: 72, date: '2026-11-01T00:00:00',
  holes: [], coursePars: null, reactions: {}, userReacted: [], comments: [], comment: '', photo: 'https://x/p.jpg',
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

test('a sheet that fails to download closes quietly; the card stays', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  claimService.claimsInstalled.mockResolvedValue(true)
  render(
    <MemoryRouter>
      <RoundCard
        round={ROUND}
        currentUserId="me"
        onToggleReaction={jest.fn()}
        onAddComment={jest.fn()}
        onDelete={jest.fn()}
        onRoundUpdated={jest.fn()}
      />
    </MemoryRouter>
  )
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Round options' }))
  fireEvent.click(screen.getByRole('button', { name: /Tag your group/ }))
  await settle()
  await settle()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Round options' })).toBeInTheDocument()
  console.error.mockRestore()
})
