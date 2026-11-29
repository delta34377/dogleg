import { useState } from 'react'
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard from './RoundCard'

// The comment box on a round card: one-tap starters, the "be the first"
// placeholder, Reply, and @mention links (CommentsSection in RoundCard.js).

const baseRound = {
  id: 'r1', user_id: 'mike-id', course_name: 'Pebble Beach Golf Links', club_name: 'Pebble Beach',
  city: 'Pebble Beach', state: 'CA', total: 84, front9: 41, back9: 43, par: 72, date: '2026-11-20',
  holes: [], coursePars: null, reactions: {}, userReacted: [], comments: [],
  dogleg_score: 8.6, strokes_vs_usual: 6.5, achievements: [],
}

const mike = { username: 'mike', avatar_url: null }

const comment = (overrides = {}) => ({
  id: 'c1', text: 'What a day', author: 'sam', author_username: 'sam', user_id: 'sam-id',
  date: '2026-11-20T10:00:00Z', ...overrides,
})

const renderCard = ({ round = {}, ...props } = {}) => render(
  <MemoryRouter>
    <RoundCard
      round={{ ...baseRound, ...round }}
      author={mike}
      showAuthor
      currentUserId="me"
      onToggleReaction={jest.fn()}
      onAddComment={onAddComment}
      {...props}
    />
  </MemoryRouter>
)

// Like the Feed: saving a comment adds it to the card
function StatefulCard({ initialRound, save }) {
  const [round, setRound] = useState(initialRound)
  const addComment = async (roundId, text) => {
    const ok = await save(roundId, text)
    if (ok) {
      setRound(r => ({ ...r, comments: [...r.comments, comment({ id: `new-${r.comments.length}`, text, author: 'me', author_username: 'me_golfer', user_id: 'me' })] }))
    }
    return ok
  }
  return (
    <MemoryRouter>
      <RoundCard round={round} author={mike} showAuthor currentUserId="me" onToggleReaction={jest.fn()} onAddComment={addComment} />
    </MemoryRouter>
  )
}

const quickComments = () => screen.queryByRole('group', { name: 'Quick comments' })
const commentBox = () => screen.getByRole('textbox', { name: 'Add a comment' })

let onAddComment

beforeEach(() => {
  // CRA resets mocks between tests, so the implementation is set here
  onAddComment = jest.fn().mockResolvedValue(undefined)
})

describe('one-tap starters', () => {
  test('a friend\'s round with no comments shows 3-4 chips picked for the round', () => {
    renderCard()
    const chips = within(quickComments()).getAllByRole('button')
    expect(chips.length).toBeGreaterThanOrEqual(3)
    expect(chips.length).toBeLessThanOrEqual(4)
    // A heater, way better than usual
    expect(within(quickComments()).getByRole('button', { name: 'Heater 🔥' })).toBeInTheDocument()
    expect(within(quickComments()).getByRole('button', { name: '🚨 Sandbagger alert' })).toBeInTheDocument()
  })

  test('tapping a chip posts it straight away, once, and the chips go', async () => {
    renderCard()
    const chip = within(quickComments()).getByRole('button', { name: 'Heater 🔥' })
    fireEvent.click(chip)
    fireEvent.click(chip)
    expect(quickComments()).not.toBeInTheDocument()
    await waitFor(() => expect(onAddComment).toHaveBeenCalledTimes(1))
    expect(onAddComment).toHaveBeenCalledWith('r1', 'Heater 🔥')
  })

  test('a second tap while the first is still saving posts nothing more', async () => {
    let finish
    onAddComment.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    renderCard()
    fireEvent.click(within(quickComments()).getByRole('button', { name: 'Heater 🔥' }))
    expect(quickComments()).not.toBeInTheDocument()
    // Focusing the box again doesn't bring them back for another go
    fireEvent.focus(commentBox())
    expect(quickComments()).not.toBeInTheDocument()
    await act(async () => finish(undefined))
    expect(onAddComment).toHaveBeenCalledTimes(1)
  })

  test('if the parent says the post failed, the chips come back', async () => {
    onAddComment.mockResolvedValue(false)
    renderCard()
    fireEvent.click(within(quickComments()).getByRole('button', { name: 'Heater 🔥' }))
    expect(quickComments()).not.toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Quick comments' })).toBeInTheDocument()
  })

  test('with a parent that adds the comment, the new comment shows and the chips stay gone', async () => {
    const save = jest.fn().mockResolvedValue(true)
    render(<StatefulCard initialRound={baseRound} save={save} />)
    fireEvent.click(within(quickComments()).getByRole('button', { name: 'Heater 🔥' }))
    expect(await screen.findByText('Heater 🔥')).toBeInTheDocument()
    expect(quickComments()).not.toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(1)
  })

  test('on a round that already has comments they wait until the box is focused, and hide while typing', () => {
    renderCard({ round: { comments: [comment()] } })
    expect(quickComments()).not.toBeInTheDocument()

    fireEvent.focus(commentBox())
    expect(quickComments()).toBeInTheDocument()
    // Still there after the box loses focus, so a tap on a chip isn't lost
    fireEvent.blur(commentBox())
    expect(quickComments()).toBeInTheDocument()

    fireEvent.change(commentBox(), { target: { value: 'my own words' } })
    expect(quickComments()).not.toBeInTheDocument()
    fireEvent.change(commentBox(), { target: { value: '' } })
    expect(quickComments()).toBeInTheDocument()
  })

  test('your own round never gets chips, even with the box focused', () => {
    renderCard({ round: { user_id: 'me' } })
    expect(quickComments()).not.toBeInTheDocument()
    fireEvent.focus(commentBox())
    expect(quickComments()).not.toBeInTheDocument()
    expect(commentBox()).toHaveAttribute('placeholder', 'Add a comment...')
  })

  test('a rough round gets sympathy, not jokes', () => {
    renderCard({ round: { dogleg_score: 2.1, strokes_vs_usual: -8 } })
    const group = quickComments()
    expect(within(group).getByRole('button', { name: "We've all been there 💀" })).toBeInTheDocument()
    expect(within(group).queryByRole('button', { name: '🚨 Sandbagger alert' })).not.toBeInTheDocument()
    expect(within(group).queryByRole('button', { name: 'Nice round 👏' })).not.toBeInTheDocument()
  })
})

describe('placeholder', () => {
  test('asks for the first comment by name and score', () => {
    renderCard()
    expect(commentBox()).toHaveAttribute('placeholder', 'Be the first to tell @mike how that 84 went')
  })

  test('falls back to the round\'s own profile when no author is passed (profile pages)', () => {
    renderCard({ author: null, showAuthor: false, round: { profiles: { username: 'mike' } } })
    expect(commentBox()).toHaveAttribute('placeholder', 'Be the first to tell @mike how that 84 went')
  })

  test('once there are comments it is the plain prompt', () => {
    renderCard({ round: { comments: [comment()] } })
    expect(commentBox()).toHaveAttribute('placeholder', 'Add a comment...')
  })
})

describe('typed comments', () => {
  test('Post sends the text and clears the box', async () => {
    renderCard({ round: { comments: [comment()] } })
    fireEvent.change(commentBox(), { target: { value: 'Great round' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post' }))
    expect(commentBox()).toHaveValue('')
    await waitFor(() => expect(onAddComment).toHaveBeenCalledWith('r1', 'Great round'))
  })

  test('a failed post (the parent returns false) puts the words back', async () => {
    onAddComment.mockResolvedValue(false)
    renderCard({ round: { comments: [comment()] } })
    fireEvent.change(commentBox(), { target: { value: 'Great round' } })
    fireEvent.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(commentBox()).toHaveValue('Great round'))
  })
})

describe('Reply', () => {
  test('puts "@name " in the box and focuses it', () => {
    renderCard({ round: { comments: [comment()] } })
    fireEvent.click(screen.getByRole('button', { name: 'Reply to sam' }))
    const box = commentBox()
    expect(box).toHaveValue('@sam ')
    expect(box).toHaveFocus()
    expect(box.selectionStart).toBe('@sam '.length)
    // The chips step aside for the reply
    expect(quickComments()).not.toBeInTheDocument()
  })

  test('keeps a draft and never adds the same name twice', () => {
    renderCard({ round: { comments: [comment()] } })
    fireEvent.change(commentBox(), { target: { value: 'nice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reply to sam' }))
    expect(commentBox()).toHaveValue('@sam nice')
    fireEvent.click(screen.getByRole('button', { name: 'Reply to sam' }))
    expect(commentBox()).toHaveValue('@sam nice')
  })

  test('only on other people\'s comments that have a username', () => {
    renderCard({
      round: {
        comments: [
          comment({ id: 'mine', author: 'me_golfer', author_username: 'me_golfer', user_id: 'me' }),
          comment({ id: 'anon', author: 'Anonymous', author_username: null, user_id: 'x' }),
        ],
      },
    })
    expect(screen.queryByRole('button', { name: /^Reply to/ })).not.toBeInTheDocument()
  })
})

describe('@mentions', () => {
  test('valid @names link to the profile; emails and junk stay text', async () => {
    renderCard({
      round: { comments: [comment({ text: 'Told @Mike and @jo, mail bob@example.com <b>hi</b>' })] },
    })
    const link = screen.getByRole('link', { name: '@Mike' })
    expect(link).toHaveAttribute('href', '/profile/mike')
    expect(screen.queryByRole('link', { name: '@jo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /example/ })).not.toBeInTheDocument()
    // Markup in a comment is shown as its literal characters, never rendered
    expect(screen.getByText(/<b>hi<\/b>/)).toBeInTheDocument()
  })
})

describe('the public read-only card is unchanged', () => {
  test('comments show as plain text, with no box, chips, Reply or links', () => {
    renderCard({
      readOnly: true,
      currentUserId: null,
      round: { comments: [comment({ text: 'Nice one @mike' })] },
    })
    expect(screen.getByText('Nice one @mike')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(quickComments()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Reply to/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  test('no comments: no comment box or chips at all', () => {
    renderCard({ readOnly: true, currentUserId: null })
    expect(quickComments()).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})

test('the starters are counted (no personal details sent)', async () => {
  window.gtag = jest.fn()
  try {
    renderCard()
    fireEvent.click(within(quickComments()).getByRole('button', { name: 'Heater 🔥' }))
    await waitFor(() => expect(window.gtag).toHaveBeenCalledWith('event', 'comment_starter', { starter: 'Heater 🔥' }))
  } finally {
    delete window.gtag
  }
})
