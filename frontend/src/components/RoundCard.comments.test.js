import { useState } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard from './RoundCard'

// The comment box on a round card: the "be the first" placeholder, Reply,
// and @mention links (CommentsSection in RoundCard.js). There are no
// pre-written one-tap comments: every comment is typed by the golfer.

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

// The old one-tap comment chips ("Heater 🔥", "Nice round 👏", "What was the
// highlight?"...) are gone; these find them if they ever come back
const quickComments = () => screen.queryByRole('group', { name: 'Quick comments' })
const OLD_CHIP_TEXT = /Heater 🔥|Who signed your card|Sandbagger alert|Nice round 👏|What was the highlight\?|How was the course\?|Great pic 📸|Career day 🐐|We've all been there|Solid round 💪/
const expectNoChips = () => {
  expect(quickComments()).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: OLD_CHIP_TEXT })).not.toBeInTheDocument()
}
const commentBox = () => screen.getByRole('textbox', { name: 'Add a comment' })

let onAddComment

beforeEach(() => {
  // CRA resets mocks between tests, so the implementation is set here
  onAddComment = jest.fn().mockResolvedValue(undefined)
})

describe('no pre-written comments', () => {
  test('a friend\'s heater with a photo and nobody commenting yet: just the empty box', () => {
    renderCard({ round: { photo_url: 'https://x/y.jpg', achievements: [{ type: 'personal_best', label: 'PB' }] } })
    expectNoChips()
    expect(commentBox()).toHaveValue('')
  })

  test('none while the box is focused, after it loses focus, or on a rough day', () => {
    renderCard({ round: { comments: [comment()], dogleg_score: 2.1, strokes_vs_usual: -8 } })
    fireEvent.focus(commentBox())
    expectNoChips()
    fireEvent.blur(commentBox())
    expectNoChips()
  })

  test('none on your own round', () => {
    renderCard({ round: { user_id: 'me' } })
    fireEvent.focus(commentBox())
    expectNoChips()
    expect(commentBox()).toHaveAttribute('placeholder', 'Add a comment...')
  })

  test('focusing the box posts nothing and sends no analytics', () => {
    window.gtag = jest.fn()
    try {
      renderCard()
      fireEvent.focus(commentBox())
      expect(onAddComment).not.toHaveBeenCalled()
      expect(window.gtag).not.toHaveBeenCalledWith('event', 'comment_starter', expect.anything())
    } finally {
      delete window.gtag
    }
  })

  test('a typed comment is sent once, exactly as written', async () => {
    const save = jest.fn().mockResolvedValue(true)
    render(<StatefulCard initialRound={baseRound} save={save} />)
    fireEvent.change(commentBox(), { target: { value: 'What happened on 18?' } })
    fireEvent.submit(commentBox())
    expect(await screen.findByText('What happened on 18?')).toBeInTheDocument()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('r1', 'What happened on 18?')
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
    expectNoChips()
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
