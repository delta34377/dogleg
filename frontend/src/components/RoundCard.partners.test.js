import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import RoundCard from './RoundCard'
import { partnersService } from '../services/partnersService'

jest.mock('../services/partnersService', () => ({
  partnersService: { removeMeFromRound: jest.fn() },
}))

// The partners line on a round card ("👥 with @mike 88, @jen and Jake") and
// "Log your score from this round" for a golfer tagged on it (RoundCard.js).

const R1 = '11111111-1111-4111-8111-111111111111'

const baseRound = {
  id: R1, user_id: 'sam-id', course_name: 'South', club_name: 'Torrey Pines',
  city: 'La Jolla', state: 'CA', total: 84, front9: 41, back9: 43, par: 72, date: '2026-11-20',
  holes: [], coursePars: null, reactions: {}, userReacted: [], comments: [],
  dogleg_score: 7.2, strokes_vs_usual: 1.5, achievements: [],
}

const golfer = (id, username, extra = {}) => ({
  partner_id: id, username, full_name: null, avatar_url: null,
  partner_name: null, partner_round_id: null, partner_score: null, ...extra,
})
const named = (name) => ({
  partner_id: null, username: null, full_name: null, avatar_url: null,
  partner_name: name, partner_round_id: null, partner_score: null,
})

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.search}</p>
}

const renderCard = ({ round = {}, ...props } = {}) => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes>
      <Route
        path="*"
        element={(
          <>
            <RoundCard
              round={{ ...baseRound, ...round }}
              author={{ username: 'sam' }}
              showAuthor
              currentUserId="me"
              onToggleReaction={jest.fn()}
              onAddComment={jest.fn()}
              {...props}
            />
            <Where />
          </>
        )}
      />
    </Routes>
  </MemoryRouter>
)

const line = () => screen.getByText((_, el) => el?.tagName === 'P' && /^👥 with/.test(el.textContent))

it('shows no line without partners (or before they load)', () => {
  renderCard()
  expect(screen.queryByText(/👥/)).not.toBeInTheDocument()
  renderCard({ round: { partners: [] } })
  expect(screen.queryByText(/👥/)).not.toBeInTheDocument()
})

it('lists golfers as profile links and friends as plain names: "with @mike, @jen and Jake"', () => {
  renderCard({ round: { partners: [golfer('mike-id', 'mike'), golfer('jen-id', 'jen'), named('Jake')] } })
  expect(line()).toHaveTextContent('👥 with @mike, @jen and Jake')
  expect(screen.getByRole('link', { name: '@mike' })).toHaveAttribute('href', '/profile/mike')
  expect(screen.getByRole('link', { name: '@jen' })).toHaveAttribute('href', '/profile/jen')
  expect(screen.queryByRole('link', { name: 'Jake' })).not.toBeInTheDocument()
})

it("shows a partner's score when their round of the game is visible, linked to it", () => {
  renderCard({
    round: {
      partners: [
        golfer('mike-id', 'mike', { partner_round_id: 'mikes-round', partner_score: 88 }),
        // a score without a round it came from is never shown
        golfer('jen-id', 'jen', { partner_score: 90 }),
      ],
    },
  })
  expect(line()).toHaveTextContent('👥 with @mike88 and @jen')
  expect(screen.getByRole('link', { name: "mike's round: 88" })).toHaveAttribute('href', '/rounds/mikes-round')
  expect(screen.queryByText('90')).not.toBeInTheDocument()
})

it('says "you" for the viewer, and offers to log their score when they were tagged', () => {
  renderCard({ round: { partners: [golfer('me', 'tiger'), named('Jake')] } })
  expect(line()).toHaveTextContent('👥 with you and Jake')

  fireEvent.click(screen.getByRole('button', { name: /Log your score from this round/ }))
  expect(screen.getByTestId('where')).toHaveTextContent(`/add?with=${R1}`)
})

it('no "Log your score" once yours is linked, on your own round, or in the public view', () => {
  const { unmount } = renderCard({ round: { partners: [golfer('me', 'tiger', { partner_round_id: 'my-round', partner_score: 91 })] } })
  expect(screen.queryByRole('button', { name: /Log your score/ })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Your round: 91' })).toHaveAttribute('href', '/rounds/my-round')
  unmount()

  const view = renderCard({ round: { user_id: 'me', partners: [golfer('mike-id', 'mike')] } })
  expect(screen.queryByRole('button', { name: /Log your score/ })).not.toBeInTheDocument()
  view.unmount()

  renderCard({
    readOnly: true,
    currentUserId: null,
    round: { partners: [golfer('mike-id', 'mike', { partner_round_id: 'mikes-round', partner_score: 88 }), named('Jake')] },
  })
  expect(line()).toHaveTextContent('👥 with @mike88 and Jake')
  expect(screen.queryByRole('link', { name: /mike/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Log your score/ })).not.toBeInTheDocument()
})

it('"Remove me": a tagged golfer takes themselves off the round', async () => {
  partnersService.removeMeFromRound.mockResolvedValue({ data: { status: 'removed' }, error: null })
  renderCard({ round: { partners: [golfer('me', 'tiger'), golfer('mike-id', 'mike')] } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove me' }))
  await waitFor(() => expect(partnersService.removeMeFromRound).toHaveBeenCalledWith(R1))
  expect(await screen.findByText('@mike')).toBeInTheDocument()
  expect(screen.queryByText('you')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Remove me' })).not.toBeInTheDocument()
})

it('"Remove me" failing says so and keeps you on the line', async () => {
  partnersService.removeMeFromRound.mockResolvedValue({ data: null, error: { message: 'offline' } })
  renderCard({ round: { partners: [golfer('me', 'tiger')] } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove me' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't remove you")
  expect(screen.getByText('you')).toBeInTheDocument()
})

it('no "Remove me" when you are not tagged', () => {
  renderCard({ round: { partners: [golfer('mike-id', 'mike')] } })
  expect(screen.queryByRole('button', { name: 'Remove me' })).not.toBeInTheDocument()
})
