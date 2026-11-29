import { useState } from 'react'
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RoundCard, { isRecentRound, PHOTO_PROMPT_DAYS } from './RoundCard'
import { roundsService } from '../services/roundsService'
import { prepareRoundPhoto } from '../utils/roundPhoto'

// Adding a photo or caption to your own round after posting: the dashed
// "add a photo" tile on recent rounds, and the 3-dot menu's "Add photo" /
// "Change photo" / "Add caption" / "Edit caption" (RoundCard.js).

jest.mock('../services/roundsService', () => ({
  roundsService: { setRoundPhoto: jest.fn(), updateRoundCaption: jest.fn() },
}))
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))

const PHOTO_URL = 'https://example.supabase.co/storage/v1/object/public/round-photos/me/r1-abc.jpg'

// "YYYY-MM-DD" for a day relative to today, in local time
function localDay(daysAgo) {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const baseRound = (extra = {}) => ({
  id: 'r1', user_id: 'me', course_name: 'Pebble Beach Golf Links', club_name: 'Pebble Beach',
  city: 'Pebble Beach', state: 'CA', total: 88, front9: 47, back9: 41, par: 72,
  date: `${localDay(1)}T00:00:00`, holes: [], coursePars: null, reactions: {}, userReacted: [], comments: [],
  dogleg_score: 6.1, strokes_vs_usual: 0.5, achievements: [{ type: 'broke_90', label: 'Broke 90' }],
  comment: '', photo: null,
  ...extra,
})

const renderCard = ({ round = {}, ...props } = {}) => render(
  <MemoryRouter>
    <RoundCard
      round={baseRound(round)}
      currentUserId="me"
      onToggleReaction={jest.fn()}
      onAddComment={jest.fn()}
      onRoundUpdated={jest.fn()}
      {...props}
    />
  </MemoryRouter>
)

// Like MyRounds: the page merges what the card saved into its copy
function StatefulCard({ initialRound, onDelete = null }) {
  const [round, setRound] = useState(initialRound)
  return (
    <MemoryRouter>
      <RoundCard
        round={round}
        currentUserId="me"
        onToggleReaction={jest.fn()}
        onAddComment={jest.fn()}
        onDelete={onDelete}
        onRoundUpdated={(id, patch) => setRound(r => (r.id === id ? { ...r, ...patch } : r))}
      />
    </MemoryRouter>
  )
}

const tile = () => screen.queryByRole('button', { name: /Add a photo from this round/ })
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Round options' }))
const photoInput = () => screen.getByLabelText('Choose a photo from this round')
const pick = (file = new File(['raw'], 'IMG_1.HEIC', { type: 'image/heic' })) =>
  fireEvent.change(photoInput(), { target: { files: [file] } })
const clean = new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' })

beforeEach(() => {
  // CRA resets mocks between tests, so the implementations are set here
  prepareRoundPhoto.mockResolvedValue(clean)
  roundsService.setRoundPhoto.mockResolvedValue({ data: { photo_url: PHOTO_URL }, error: null })
  roundsService.updateRoundCaption.mockImplementation(async (id, text) => ({ data: { caption: text.trim() }, error: null }))
  window.localStorage.clear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('isRecentRound', () => {
  const now = new Date(2026, 10, 29, 15, 30) // Nov 29, 2026, mid-afternoon

  it(`is true from tomorrow back to ${PHOTO_PROMPT_DAYS} days ago`, () => {
    expect(isRecentRound('2026-11-29', now)).toBe(true)
    expect(isRecentRound('2026-11-29T00:00:00', now)).toBe(true)
    expect(isRecentRound('2026-11-30', now)).toBe(true)
    expect(isRecentRound('2026-11-15', now)).toBe(true)
  })

  it('is false for older rounds, far-future dates and junk', () => {
    expect(isRecentRound('2026-11-14', now)).toBe(false)
    expect(isRecentRound('2025-11-29', now)).toBe(false)
    expect(isRecentRound('2026-12-05', now)).toBe(false)
    expect(isRecentRound(null, now)).toBe(false)
    expect(isRecentRound('not a date', now)).toBe(false)
  })
})

describe('the dashed photo tile', () => {
  test('shows on your own recent round without a photo', () => {
    renderCard()
    expect(tile()).toBeInTheDocument()
    expect(screen.getByText('Rounds with a photo get more reactions')).toBeInTheDocument()
  })

  test("never on someone else's round, the signed-out view, an old round, or one with a photo", () => {
    const { unmount } = renderCard({ round: { user_id: 'mike' } })
    expect(tile()).not.toBeInTheDocument()
    unmount()

    // The signed-out view of a shared round
    const view = renderCard({ readOnly: true, currentUserId: null, round: { user_id: undefined } })
    expect(tile()).not.toBeInTheDocument()
    view.unmount()

    // Older than two weeks
    const utils = renderCard({ round: { date: localDay(PHOTO_PROMPT_DAYS + 1) } })
    expect(tile()).not.toBeInTheDocument()
    utils.unmount()

    renderCard({ round: { photo: PHOTO_URL } })
    expect(tile()).not.toBeInTheDocument()
  })

  test('not on pages that do not handle updates (no onRoundUpdated)', () => {
    renderCard({ onRoundUpdated: null })
    expect(tile()).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Round options' })).not.toBeInTheDocument()
  })

  test('picking a photo re-encodes it, saves it, and the card shows it in place', async () => {
    render(<StatefulCard initialRound={baseRound()} />)
    const original = new File(['raw'], 'IMG_1.HEIC', { type: 'image/heic' })
    pick(original)

    expect(await screen.findByRole('img', { name: 'From this round' })).toHaveAttribute('src', PHOTO_URL)
    // Only the clean copy is uploaded, never the original
    expect(prepareRoundPhoto).toHaveBeenCalledWith(original)
    expect(roundsService.setRoundPhoto).toHaveBeenCalledWith('r1', clean)
    expect(tile()).not.toBeInTheDocument()
  })

  test('shows progress while the photo uploads', async () => {
    let finish
    roundsService.setRoundPhoto.mockReturnValue(new Promise(resolve => { finish = resolve }))
    render(<StatefulCard initialRound={baseRound()} />)
    pick()

    expect(await screen.findByText('Adding your photo…')).toBeInTheDocument()
    await act(async () => finish({ data: { photo_url: PHOTO_URL }, error: null }))
    expect(screen.getByRole('img', { name: 'From this round' })).toBeInTheDocument()
  })

  test('a failed upload says so and keeps the tile', async () => {
    roundsService.setRoundPhoto.mockResolvedValue({ data: null, error: { message: 'offline' }, stage: 'photo' })
    render(<StatefulCard initialRound={baseRound()} />)
    pick()

    expect(await screen.findByRole('alert')).toHaveTextContent("Your photo didn't upload")
    expect(tile()).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'From this round' })).not.toBeInTheDocument()
  })

  test("a photo the browser can't read is never uploaded", async () => {
    prepareRoundPhoto.mockRejectedValue(new Error('HEIC not supported'))
    render(<StatefulCard initialRound={baseRound()} />)
    pick()

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't read that photo")
    expect(roundsService.setRoundPhoto).not.toHaveBeenCalled()
  })

  test('"Not now" hides it, and it stays hidden', () => {
    const { unmount } = renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(tile()).not.toBeInTheDocument()
    unmount()

    renderCard()
    expect(tile()).not.toBeInTheDocument()
    // The menu still offers it
    openMenu()
    expect(screen.getByRole('button', { name: /Add photo/ })).toBeInTheDocument()
  })
})

describe('the round menu', () => {
  test('your own round: Add photo, Add caption and Delete Round', () => {
    const onDelete = jest.fn()
    renderCard({ onDelete })
    openMenu()
    expect(screen.getByRole('button', { name: /Add photo/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add caption/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Round' }))
    expect(onDelete).toHaveBeenCalledWith('r1')
  })

  test('says Change photo / Edit caption when the round has them', () => {
    renderCard({ round: { photo: PHOTO_URL, comment: 'Windy one' } })
    openMenu()
    expect(screen.getByRole('button', { name: /Change photo/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Edit caption/ })).toBeInTheDocument()
  })

  test("someone else's round has no menu, and the signed-out view has none either", () => {
    const { unmount } = renderCard({ round: { user_id: 'mike' } })
    expect(screen.queryByRole('button', { name: 'Round options' })).not.toBeInTheDocument()
    unmount()

    renderCard({ readOnly: true, onDelete: jest.fn() })
    expect(screen.queryByRole('button', { name: 'Round options' })).not.toBeInTheDocument()
  })

  test('Delete Round alone still works on pages without photo editing', () => {
    renderCard({ onRoundUpdated: null, onDelete: jest.fn() })
    openMenu()
    expect(screen.getByRole('button', { name: 'Delete Round' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add photo/ })).not.toBeInTheDocument()
  })

  test('Add photo opens the picker; the new photo replaces the card in place', async () => {
    render(<StatefulCard initialRound={baseRound({ date: localDay(60) })} />)
    const clickSpy = jest.spyOn(photoInput(), 'click')
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: /Add photo/ }))
    expect(clickSpy).toHaveBeenCalled()
    // The menu closed, but the picker's input is still there for the reply
    expect(screen.queryByRole('button', { name: /Add photo/ })).not.toBeInTheDocument()

    pick()
    expect(await screen.findByRole('img', { name: 'From this round' })).toHaveAttribute('src', PHOTO_URL)
  })

  test('Change photo keeps the old photo up until the new one is saved', async () => {
    const NEW_URL = PHOTO_URL.replace('abc', 'def')
    let finish
    roundsService.setRoundPhoto.mockReturnValue(new Promise(resolve => { finish = resolve }))
    render(<StatefulCard initialRound={baseRound({ photo: PHOTO_URL })} />)
    pick()

    // First "Getting your photo ready…" (re-encoding), then the upload
    expect(await screen.findByText('Adding your photo…')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Adding your photo…')
    expect(screen.getByRole('img', { name: 'From this round' })).toHaveAttribute('src', PHOTO_URL)
    await act(async () => finish({ data: { photo_url: NEW_URL }, error: null }))
    expect(screen.getByRole('img', { name: 'From this round' })).toHaveAttribute('src', NEW_URL)
  })
})

describe('captions', () => {
  test('Add caption: ideas from the result fill the box, Save writes it and the card shows it', async () => {
    render(<StatefulCard initialRound={baseRound()} />)
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: /Add caption/ }))

    const box = screen.getByRole('textbox', { name: 'Caption' })
    expect(box).toHaveFocus()
    const ideas = screen.getByRole('group', { name: 'Caption ideas' })
    expect(within(ideas).getAllByRole('button').length).toBeGreaterThanOrEqual(3)

    // A tap fills the box (it doesn't save)
    fireEvent.click(within(ideas).getByRole('button', { name: 'Back nine saved me' }))
    expect(box).toHaveValue('Back nine saved me')
    expect(roundsService.updateRoundCaption).not.toHaveBeenCalled()

    fireEvent.change(box, { target: { value: 'Back nine saved me. Again.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))

    expect(await screen.findByText('💬 Back nine saved me. Again.')).toBeInTheDocument()
    expect(roundsService.updateRoundCaption).toHaveBeenCalledWith('r1', 'Back nine saved me. Again.')
    expect(screen.queryByRole('textbox', { name: 'Caption' })).not.toBeInTheDocument()
  })

  test('Edit caption starts from the current one, without ideas, and Save waits for a change', () => {
    renderCard({ round: { comment: 'Windy one' } })
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: /Edit caption/ }))

    expect(screen.getByRole('textbox', { name: 'Caption' })).toHaveValue('Windy one')
    expect(screen.queryByRole('group', { name: 'Caption ideas' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save caption' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('💬 Windy one')).toBeInTheDocument()
  })

  test('a failed save keeps the words in the box and says so', async () => {
    roundsService.updateRoundCaption.mockResolvedValue({ data: null, error: new Error('offline') })
    render(<StatefulCard initialRound={baseRound()} />)
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: /Add caption/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Caption' }), { target: { value: 'Great day with the crew' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save your caption")
    expect(screen.getByRole('textbox', { name: 'Caption' })).toHaveValue('Great day with the crew')
  })

  test('clearing a caption removes it from the card', async () => {
    render(<StatefulCard initialRound={baseRound({ comment: 'Windy one', caption: 'Windy one' })} />)
    openMenu()
    fireEvent.click(screen.getByRole('button', { name: /Edit caption/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Caption' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))

    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Caption' })).not.toBeInTheDocument())
    expect(screen.queryByText(/Windy one/)).not.toBeInTheDocument()
    expect(roundsService.updateRoundCaption).toHaveBeenCalledWith('r1', '')
  })
})
