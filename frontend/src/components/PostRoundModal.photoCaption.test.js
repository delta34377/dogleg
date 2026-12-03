import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PostRoundModal from './PostRoundModal'
import { roundsService } from '../services/roundsService'
import { prepareRoundPhoto } from '../utils/roundPhoto'

// Right after posting: the "Add a photo" tile and the caption box with
// ideas built from the result (PostRoundModal.js). Share / View round /
// Done are covered in PostRoundModal.test.js; here they must still work,
// and wait for (or save) what the golfer just added.

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me' },
    profile: { username: 'tiger', handicap_index: null, handicap: null },
    loadProfile: () => Promise.resolve(),
  }),
}))

// The "catch up with the database" queries: nothing new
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
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))

// The weekly card's lines have their own tests
// (PostRoundModal.weeklyCard.test.js): here the card isn't installed
jest.mock('../services/cardService', () => ({
  cardService: { getWeeklyCard: () => Promise.resolve({ data: null, error: { missing: true } }) },
}))
// The real share card draws on a canvas, which jsdom can't do
jest.mock('./ShareModal', () => ({ round, onClose }) => (
  <div role="dialog">
    Share card with photo {String(round.photo)}
    <button onClick={onClose}>Close share</button>
  </div>
))

const PHOTO_URL = 'https://example.supabase.co/storage/v1/object/public/round-photos/me/round-1-abc.jpg'

const savedRow = (extra = {}) => ({
  id: 'round-1',
  user_id: 'me',
  short_code: 'K7FX9M',
  course_name: 'Pebble Beach Golf Links',
  club_name: 'Pebble Beach',
  played_at: '2026-11-20T00:00:00',
  total_score: 88,
  front9: 47,
  back9: 41,
  scores_by_hole: null,
  course_pars: null,
  par: 72,
  holes_played: 18,
  differential: 14.4,
  dogleg_score: 6.4,
  strokes_vs_usual: 1.1,
  achievements: [{ type: 'broke_90', label: '💯 First time breaking 90' }],
  caption: '',
  photo_url: null,
  ...extra,
})

const renderModal = async (round = savedRow()) => {
  const view = render(
    <MemoryRouter initialEntries={['/add']}>
      <Routes>
        <Route path="/add" element={<PostRoundModal round={round} onClose={jest.fn()} />} />
        <Route path="/my-rounds" element={<p>My Rounds page</p>} />
        <Route path="/rounds/:code" element={<p>Round page</p>} />
      </Routes>
    </MemoryRouter>
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return view
}

const photoTile = () => screen.queryByRole('button', { name: /📸 Add a photo/ })
const captionBox = () => screen.queryByRole('textbox', { name: 'Caption' })
const ideas = () => screen.getByRole('group', { name: 'Caption ideas' })
const pick = () => fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
  target: { files: [new File(['raw'], 'IMG_7.jpg', { type: 'image/jpeg' })] },
})
const clean = new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' })

beforeEach(() => {
  // CRA resets mocks between tests, so the implementations are set here
  prepareRoundPhoto.mockResolvedValue(clean)
  roundsService.setRoundPhoto.mockResolvedValue({ data: { photo_url: PHOTO_URL }, error: null })
  roundsService.updateRoundCaption.mockImplementation(async (id, text) => ({ data: { caption: text.trim() }, error: null }))
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

it('offers a photo tile and a caption box with 3-4 ideas built from the result', async () => {
  await renderModal()

  expect(photoTile()).toBeInTheDocument()
  expect(captionBox()).toBeInTheDocument()
  const chips = within(ideas()).getAllByRole('button').map(b => b.textContent)
  expect(chips.length).toBeGreaterThanOrEqual(3)
  expect(chips.length).toBeLessThanOrEqual(4)
  expect(chips).toEqual(expect.arrayContaining(['Broke 90!', 'Back nine saved me']))
})

it('offers neither when the round was posted with a photo and a caption', async () => {
  await renderModal(savedRow({ photo_url: PHOTO_URL, caption: 'Windy one' }))
  expect(photoTile()).not.toBeInTheDocument()
  expect(captionBox()).not.toBeInTheDocument()
  // The rest of the payoff is still there
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
})

it('adds a photo: re-encoded, saved on the round, and on the share card', async () => {
  await renderModal()
  // jsdom can't draw the round's picture, so the tile doesn't promise the
  // photo goes on it (with a picture it does: PostRoundModal.share.test.js)
  expect(photoTile()).toHaveTextContent('Show your friends the course')
  pick()

  expect(await screen.findByText('✓ Photo added')).toBeInTheDocument()
  expect(prepareRoundPhoto).toHaveBeenCalled()
  expect(roundsService.setRoundPhoto).toHaveBeenCalledWith('round-1', clean)
  expect(photoTile()).not.toBeInTheDocument()
  // (shown on the round's picture: PostRoundModal.share.test.js. Here jsdom
  // can't draw it, so today's Share button stands in, as on such a phone)
  fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
  expect(screen.getByText(`Share card with photo ${PHOTO_URL}`)).toBeInTheDocument()
})

it('a caption idea fills the box; Save writes the caption', async () => {
  await renderModal()
  fireEvent.click(within(ideas()).getByRole('button', { name: 'Broke 90!' }))
  expect(captionBox()).toHaveValue('Broke 90!')
  expect(roundsService.updateRoundCaption).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Save caption' }))

  expect(await screen.findByText('💬 Broke 90!')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).toHaveBeenCalledWith('round-1', 'Broke 90!')
  expect(captionBox()).not.toBeInTheDocument()

  // Edit brings the box back with the saved words
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(captionBox()).toHaveValue('Broke 90!')
})

it('Save is off until there is something to save', async () => {
  await renderModal()
  expect(screen.getByRole('button', { name: 'Save caption' })).toBeDisabled()
  fireEvent.change(captionBox(), { target: { value: 'Great day with the crew' } })
  expect(screen.getByRole('button', { name: 'Save caption' })).toBeEnabled()
})

it('Done saves a caption that was typed but not saved, then goes to My Rounds', async () => {
  await renderModal()
  fireEvent.change(captionBox(), { target: { value: 'Windy one' } })
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))

  expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).toHaveBeenCalledWith('round-1', 'Windy one')
})

it('if that save fails, Done stays to show why; a second tap leaves anyway', async () => {
  roundsService.updateRoundCaption.mockResolvedValue({ data: null, error: new Error('offline') })
  await renderModal()
  fireEvent.change(captionBox(), { target: { value: 'Windy one' } })
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))

  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save your caption")
  expect(captionBox()).toHaveValue('Windy one')
  expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByText('My Rounds page')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).toHaveBeenCalledTimes(1)
})

it('View round waits for a photo that is still uploading', async () => {
  let finish
  roundsService.setRoundPhoto.mockReturnValue(new Promise(resolve => { finish = resolve }))
  await renderModal()
  pick()
  expect(await screen.findByText('Adding your photo…')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'View round' }))
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  expect(screen.queryByText('Round page')).not.toBeInTheDocument()

  await act(async () => finish({ data: { photo_url: PHOTO_URL }, error: null }))
  expect(screen.getByText('Round page')).toBeInTheDocument()
})

it('Done with nothing added leaves straight away, without saving anything', async () => {
  await renderModal()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByText('My Rounds page')).toBeInTheDocument()
  expect(roundsService.updateRoundCaption).not.toHaveBeenCalled()
  expect(roundsService.setRoundPhoto).not.toHaveBeenCalled()
})

it('a failed photo upload says so and keeps the tile', async () => {
  roundsService.setRoundPhoto.mockResolvedValue({ data: null, error: { message: 'offline' }, stage: 'photo' })
  await renderModal()
  pick()

  expect(await screen.findByRole('alert')).toHaveTextContent("Your photo didn't upload")
  expect(photoTile()).toBeInTheDocument()
})
