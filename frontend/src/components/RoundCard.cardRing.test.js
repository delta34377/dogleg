import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard from './RoundCard'

// The weekly card's avatar ring on a round card (docs/weekly_card.md): a
// thin red ring around the author's avatar after a week in the red, gold
// after Lights out, from round.card_flair (which only the Feed sets).
// Nothing on comments or comment authors, and nothing at all without it.

const round = (extra = {}) => ({
  id: 'r1', user_id: 'mike-id', course_name: 'Pebble Beach Golf Links', club_name: 'Pebble Beach',
  total: 84, par: 72, date: '2026-11-28', holes: [], coursePars: null,
  reactions: {}, userReacted: [], achievements: [],
  comments: [{
    id: 'c1', text: 'What a day', author: 'sam', author_username: 'sam', user_id: 'sam-id',
    date: '2026-11-28T10:00:00Z',
  }],
  ...extra,
})

const mike = { username: 'mike', avatar_url: null }

const renderCard = (extra, props = {}) => render(
  <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <RoundCard
      round={round(extra)}
      author={mike}
      showAuthor
      currentUserId="me"
      onToggleReaction={jest.fn()}
      onAddComment={jest.fn()}
      {...props}
    />
  </MemoryRouter>
)

const RED = "Under par on last week's Dogleg card (−4)"
const GOLD = "Lights out on last week's Dogleg card (−7)"

test('in the red last week: a red ring around the author avatar, with words for screen readers', () => {
  renderCard({ card_flair: { tier: 'red', to_par: -4 } })
  const ring = screen.getByTitle(RED)
  expect(ring).toHaveClass('ring-2', 'ring-offset-2', 'ring-red-600', 'rounded-full')
  // The avatar (initials here) is inside the ring
  expect(ring).toHaveTextContent('M')
  // The same words are read out (the ring itself is just a colour)
  expect(screen.getByText(RED)).toHaveClass('sr-only')
  // It's part of the author button, so the golfer's profile is still one tap
  expect(screen.getByRole('button', { name: (name) => name.includes(RED) && name.includes('mike') })).toBeInTheDocument()
})

test('Lights out last week: a gold ring', () => {
  renderCard({ card_flair: { tier: 'lights_out', to_par: -7 } })
  expect(screen.getByTitle(GOLD)).toHaveClass('ring-amber-400')
  expect(screen.queryByTitle(RED)).not.toBeInTheDocument()
})

test('only one ring on the card: none on comments or comment authors', () => {
  renderCard({ card_flair: { tier: 'red', to_par: -4 } })
  expect(screen.getAllByTitle(RED)).toHaveLength(1)
  expect(screen.getByText('What a day')).toBeInTheDocument()
})

test('no flair, a signed-only week or junk: the avatar exactly as before, no ring', () => {
  const { unmount } = renderCard({})
  expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
  unmount()

  renderCard({ card_flair: { tier: 'signed', to_par: -2 } })
  expect(screen.queryByTitle(/Dogleg card/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Dogleg card/)).not.toBeInTheDocument()
})

test('a card without the author row (a profile list) never shows a ring', () => {
  renderCard({ card_flair: { tier: 'red', to_par: -4 } }, { showAuthor: false })
  expect(screen.queryByTitle(RED)).not.toBeInTheDocument()
})
