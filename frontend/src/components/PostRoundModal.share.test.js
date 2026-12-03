import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import PostRoundModal, { CLOSE_WAIT_MS } from './PostRoundModal'
import { makeRoundShareImage } from '../utils/roundShareImage'
import { partnersService } from '../services/partnersService'
import { roundsService } from '../services/roundsService'
import { prepareRoundPhoto } from '../utils/roundPhoto'
import { claimService } from '../services/claimService'

// The post-round screen with the round's picture as the hero
// (PostRoundModal.js + RoundShareHero.js): the picture straight away under
// the score, Share / Save image / Copy link, the rest of the screen below;
// and the score form's "Who'd you play with?" picks (saved by CourseSearch)
// shown here as saving, saved or failed.

const R1 = '11111111-1111-4111-8111-111111111111'
const JEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const PHOTO_URL = 'https://example.supabase.co/storage/v1/object/public/round-photos/me/r1.jpg'

jest.mock('../utils/roundShareImage', () => ({
  ...jest.requireActual('../utils/roundShareImage'),
  makeRoundShareImage: jest.fn(),
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'me' },
    profile: { username: 'tiger', handicap_index: null, handicap: null },
    loadProfile: () => Promise.resolve(),
  }),
}))
// The "catch up with the database" read: mockRefresh (null: never answers)
let mockRefresh = { data: null, count: 0, error: null }
jest.mock('../services/supabase', () => {
  const query = {}
  ;['select', 'eq', 'not', 'or'].forEach((name) => { query[name] = () => query })
  const answer = () => (mockRefresh === null ? new Promise(() => {}) : Promise.resolve(mockRefresh))
  query.maybeSingle = () => answer()
  query.then = (resolve, reject) => Promise.resolve({ data: null, count: 0, error: null }).then(resolve, reject)
  return { supabase: { from: () => query, rpc: jest.fn() } }
})
jest.mock('../services/cardService', () => ({
  cardService: { getWeeklyCard: () => Promise.resolve({ data: null, error: { missing: true } }) },
}))
jest.mock('../services/roundsService', () => ({
  roundsService: { setRoundPhoto: jest.fn(), updateRoundCaption: jest.fn() },
}))
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn(), getRecentPartners: jest.fn(), setRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowing: jest.fn(), getFollowers: jest.fn() },
}))
// Before database/claim_links.sql: a saved name gets "Send Jake this round"
jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { getMyClaimLinks: jest.fn(), claimsInstalled: jest.fn() },
}))
jest.mock('./ShareModal', () => ({ round, onClose }) => (
  <div role="dialog">
    Share card for {round.total}
    <button onClick={onClose}>Close share</button>
  </div>
))

const savedRow = (extra = {}) => ({
  id: R1, user_id: 'me', short_code: 'K7FX9M', course_name: 'Rancho Park', club_name: 'Rancho Park Golf Course',
  city: 'Los Angeles', state: 'CA', played_at: '2026-11-28T00:00:00', total_score: 88, front9: null, back9: null,
  scores_by_hole: null, course_pars: null, par: 72, holes_played: 18, differential: 14.4, dogleg_score: 6.4,
  strokes_vs_usual: 1.1, achievements: [{ type: 'broke_90', label: '💯 First time breaking 90' }],
  caption: '', photo_url: null, is_private: false,
  ...extra,
})

let draws

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const renderModal = async (round = savedRow(), props = {}) => {
  const view = render(
    <MemoryRouter initialEntries={['/add']}>
      <Routes>
        <Route path="/add" element={<PostRoundModal round={round} onClose={jest.fn()} {...props} />} />
        <Route path="/my-rounds" element={<p>My Rounds page</p>} />
        <Route path="/rounds/:code" element={<p>Round page</p>} />
      </Routes>
    </MemoryRouter>
  )
  await flush()
  await flush()
  return view
}

const finishDraw = async (n = draws.length - 1) => act(async () => draws[n].finish())
const picture = () => screen.queryByRole('img', { name: 'Your round as a picture to share' })
const shareButton = () => screen.getByRole('button', { name: 'Share the picture and link' })
const pickerHeading = () => screen.queryByRole('heading', { name: /Who'd you play with\?/ })
const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  draws = []
  mockRefresh = { data: null, count: 0, error: null }
  makeRoundShareImage.mockImplementation((round) => new Promise((resolve, reject) => {
    const url = `blob:picture-${draws.length + 1}`
    draws.push({ round, finish: () => resolve({ blob: new Blob(['png'], { type: 'image/png' }), url }), fail: () => reject(new Error('Canvas unavailable')) })
  }))
  partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: [] }, error: null })
  partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
  claimService.claimsInstalled.mockResolvedValue(false)
  claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
  prepareRoundPhoto.mockResolvedValue(new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' }))
  roundsService.setRoundPhoto.mockResolvedValue({ data: { photo_url: PHOTO_URL }, error: null })
  navigator.share = jest.fn(() => Promise.resolve())
  navigator.canShare = jest.fn(() => true)
  URL.createObjectURL = jest.fn(() => 'blob:download')
  URL.revokeObjectURL = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.canShare
  delete URL.createObjectURL
  delete URL.revokeObjectURL
})

describe('the picture is the hero', () => {
  it('is drawn straight away (no tap) and sits under the score, above the rest of the screen', async () => {
    await renderModal()
    expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
    // The round in the shape the Share card uses, with the golfer's name
    expect(draws[0].round).toMatchObject({ id: R1, total: 88, dogleg_score: 6.4, short_code: 'K7FX9M' })
    expect(makeRoundShareImage.mock.calls[0][1]).toEqual({ username: 'tiger', printedLink: 'www.dogleg.io/rounds/K7FX9M', photoTimeoutMs: 1500 })
    expect(screen.getByText('Making your picture…')).toBeInTheDocument()
    await finishDraw()

    const heading = screen.getByRole('heading', { name: /You shot 88/ })
    const img = picture()
    expect(img).toHaveAttribute('src', 'blob:picture-1')
    expect(follows(heading, img)).toBe(true)
    expect(follows(img, shareButton())).toBe(true)
    expect(follows(shareButton(), screen.getByRole('button', { name: /📸 Add a photo/ }))).toBe(true)
    expect(follows(screen.getByRole('button', { name: /📸 Add a photo/ }), screen.getByText('Counts toward your handicap.'))).toBe(true)
    expect(follows(screen.getByText('Counts toward your handicap.'), pickerHeading())).toBe(true)
    expect(follows(pickerHeading(), screen.getByRole('textbox', { name: 'Caption' }))).toBe(true)
    expect(follows(screen.getByRole('textbox', { name: 'Caption' }), screen.getByRole('button', { name: 'Done' }))).toBe(true)
    // The Dogleg Score payoff is still there
    expect(screen.getByText(/strokes vs your usual/)).toBeInTheDocument()
    expect(screen.getByText('💯 First time breaking 90')).toBeInTheDocument()
  })

  it('the old Share button at the bottom is gone: Share, Save image and Copy link go with the picture', async () => {
    await renderModal()
    await finishDraw()
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save image' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
  })

  it('Share sends the picture and the round link (via you, ch=share), no words', async () => {
    await renderModal()
    await finishDraw()
    fireEvent.click(shareButton())
    await flush()
    const payload = navigator.share.mock.calls[0][0]
    expect(Object.keys(payload).sort()).toEqual(['files', 'text'])
    expect(payload.text).toBe(`${window.location.origin}/rounds/K7FX9M?via=tiger&ch=share`)
    expect(payload.files[0].name).toBe('dogleg-round-K7FX9M.png')
  })

  it('waits for the Dogleg Score, so it is usually in the first picture', async () => {
    mockRefresh = { data: { differential: 14.2, dogleg_score: 8.3, strokes_vs_usual: 4.4, short_code: 'K7FX9M' }, error: null }
    await renderModal(savedRow({ dogleg_score: null, strokes_vs_usual: null, differential: null }))
    expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
    expect(draws[0].round.dogleg_score).toBe(8.3)
  })

  it('a slow Dogleg Score: drawn anyway after 2 seconds, with "Working out your Dogleg Score…" up top', async () => {
    jest.useFakeTimers()
    mockRefresh = null
    render(
      <MemoryRouter initialEntries={['/add']}>
        <Routes><Route path="/add" element={<PostRoundModal round={savedRow({ dogleg_score: null })} onClose={jest.fn()} />} /></Routes>
      </MemoryRouter>
    )
    await act(async () => { jest.advanceTimersByTime(1500) })
    expect(makeRoundShareImage).not.toHaveBeenCalled()
    expect(screen.getByText('Working out your Dogleg Score…')).toBeInTheDocument()
    expect(screen.getByText('Making your picture…')).toBeInTheDocument()
    await act(async () => { jest.advanceTimersByTime(600) })
    // (drawn just after the screen paints)
    await act(async () => { jest.advanceTimersByTime(1) })
    expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
  })

  it('a photo added below goes on the picture (drawn again with it)', async () => {
    await renderModal()
    await finishDraw()
    expect(screen.getByRole('button', { name: /📸 Add a photo/ })).toHaveTextContent('It goes on your picture too')
    fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
      target: { files: [new File(['raw'], 'IMG_7.jpg', { type: 'image/jpeg' })] },
    })
    expect(await screen.findByText('✓ Photo added')).toBeInTheDocument()
    await waitFor(() => expect(makeRoundShareImage).toHaveBeenCalledTimes(2))
    expect(draws[1].round).toMatchObject({ photo: PHOTO_URL })
    // The old picture stays until the new one is ready
    expect(picture()).toHaveAttribute('src', 'blob:picture-1')
    await finishDraw(1)
    expect(picture()).toHaveAttribute('src', 'blob:picture-2')
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeInTheDocument()
  })

  it("can't be drawn: today's Share button in its place opens the Share card", async () => {
    await renderModal()
    await act(async () => draws[0].fail())
    expect(picture()).not.toBeInTheDocument()
    // No picture, so the photo tile doesn't promise one
    expect(screen.getByRole('button', { name: /📸 Add a photo/ })).toHaveTextContent('Show your friends the course')
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(screen.getByText('Share card for 88')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close share' }))
    expect(screen.getByRole('heading', { name: /You shot 88/ })).toBeInTheDocument()
    // Back on the screen: still the Share button, not drawn (or counted) again
    await flush()
    expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Making your picture…')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
    expect(console.error.mock.calls.filter(([text]) => String(text).includes('Could not make the round picture'))).toHaveLength(1)
  })

  it("can't be drawn: a photo added is shown by itself (there's no picture to show it on)", async () => {
    await renderModal()
    await act(async () => draws[0].fail())
    expect(screen.queryByRole('img', { name: 'From this round' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
      target: { files: [new File(['raw'], 'IMG_1.jpg', { type: 'image/jpeg' })] },
    })
    expect(await screen.findByText('✓ Photo added')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'From this round' })).toHaveAttribute('src', PHOTO_URL)
  })

  it('with the picture drawn, the photo shows on the picture only (no second copy)', async () => {
    await renderModal()
    await finishDraw()
    fireEvent.change(screen.getByLabelText('Choose a photo from this round'), {
      target: { files: [new File(['raw'], 'IMG_1.jpg', { type: 'image/jpeg' })] },
    })
    expect(await screen.findByText('✓ Photo added')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'From this round' })).not.toBeInTheDocument()
  })

  it('a private round: drawn as the Share card draws any round, and never with anyone else on it', async () => {
    await renderModal(savedRow({ is_private: true, partners: [{ partner_id: JEN, username: 'jen' }] }))
    expect(makeRoundShareImage).toHaveBeenCalledTimes(1)
    await finishDraw()
    expect(picture()).toBeInTheDocument()
    // The picture's drawing never reads partners (utils/roundShareImage.test.js)
    expect(screen.getByText('This round is private, so add your group by name.')).toBeInTheDocument()
  })
})

describe("the score form's picks (saved by CourseSearch)", () => {
  const jenRow = { partner_id: JEN, username: 'jen', full_name: null, avatar_url: null, partner_name: null, partner_round_id: null, partner_score: null }
  const jakeRow = { partner_id: null, username: null, full_name: null, avatar_url: null, partner_name: 'Jake', partner_round_id: null, partner_score: null }
  const pendingOf = (status, extra = {}) => ({ roundId: R1, status, picks: [jenRow, jakeRow], error: null, done: Promise.resolve(status !== 'failed'), ...extra })

  it('"Saving who you played with…" while they save; the picker waits', async () => {
    await renderModal(savedRow(), { partnersReady: false, pendingPartners: pendingOf('saving', { done: new Promise(() => {}) }) })
    expect(screen.getByText('Saving who you played with…')).toHaveAttribute('role', 'status')
    expect(pickerHeading()).not.toBeInTheDocument()
    expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
  })

  it('Done waits for them to save, then leaves', async () => {
    let saved
    const done = new Promise((resolve) => { saved = resolve })
    await renderModal(savedRow(), { partnersReady: false, pendingPartners: pendingOf('saving', { done }) })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
    await act(async () => saved(true))
    expect(screen.getByText('My Rounds page')).toBeInTheDocument()
  })

  it('saved: "✓ Saved." and the names get their links straight away', async () => {
    partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: [jenRow, jakeRow] }, error: null })
    await renderModal(savedRow(), { pendingPartners: pendingOf('saved') })
    expect(await screen.findByText('✓ Saved. Tagged golfers can add their score from your round.')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Send Jake this round/ })).toBeInTheDocument()
    expect(screen.queryByText('Saving who you played with…')).not.toBeInTheDocument()
  })

  it('failed: the picks on the list, not saved, with "Try again"; Done tries once more', async () => {
    partnersService.setRoundPartners.mockResolvedValue({ data: [jenRow, jakeRow], error: null })
    await renderModal(savedRow(), { pendingPartners: pendingOf('failed', { error: { code: '08006', message: 'offline' } }) })
    const group = screen.getByRole('group', { name: 'Playing partners' })
    expect(within(group).getByText('@jen')).toBeInTheDocument()
    expect(within(group).getByText('Jake')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save who you played with. Try again.")
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
    expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [JEN], names: ['Jake'] })
  })

  it('a running save that fails keeps the screen, so the picks can be tried again', async () => {
    let failed
    const done = new Promise((resolve) => { failed = resolve })
    const { rerender } = await renderModal(savedRow(), { partnersReady: false, pendingPartners: pendingOf('saving', { done }) })
    fireEvent.click(screen.getByRole('button', { name: 'View round' }))
    await act(async () => failed(false))
    expect(screen.queryByText('Round page')).not.toBeInTheDocument()
    // CourseSearch then says it failed
    rerender(
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={jest.fn()} pendingPartners={pendingOf('failed', { error: { code: '08006' } })} />} />
        </Routes>
      </MemoryRouter>
    )
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    // View round stays (the picker read the round quickly, so no "Tap View
    // round again" note) and is back to its own name
    expect(screen.getByRole('button', { name: 'View round' })).toBeEnabled()
    expect(screen.queryByText(/Tap View round again/)).not.toBeInTheDocument()
    expect(screen.queryByText('Round page')).not.toBeInTheDocument()
  })

  it("failed before the link to the friend's round answered: says so until the picker can show them", async () => {
    const failedEarly = pendingOf('failed', { error: { code: 'timeout', message: 'No answer in time' } })
    const view = (partnersReady) => (
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={jest.fn()} partnersReady={partnersReady} pendingPartners={failedEarly} />} />
        </Routes>
      </MemoryRouter>
    )
    const { rerender } = render(view(false))
    await flush()
    expect(screen.getByText("Who you played with isn't saved yet. Waiting for a connection…")).toHaveAttribute('role', 'status')
    expect(screen.queryByText('Saving who you played with…')).not.toBeInTheDocument()
    expect(pickerHeading()).not.toBeInTheDocument()
    expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
    // The link answered: the picker reads the round, with the picks and "Try again"
    rerender(view(true))
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Playing partners' })).getByText('Jake')).toBeInTheDocument()
    expect(screen.queryByText(/isn't saved yet/)).not.toBeInTheDocument()
  })

  it('Done, then Escape while Done waits: the screen closes and takes the golfer nowhere when the save lands', async () => {
    let saved
    const done = new Promise((resolve) => { saved = resolve })
    const onClose = jest.fn()
    render(
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={onClose} partnersReady={false} pendingPartners={pendingOf('saving', { done })} />} />
          <Route path="/my-rounds" element={<p>My Rounds page</p>} />
        </Routes>
      </MemoryRouter>
    )
    await flush()
    await flush()
    jest.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS) })
    expect(onClose).toHaveBeenCalledTimes(1)
    // (the golfer is typing their next round on Add Round by now)
    await act(async () => saved(true))
    expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Done, then Back while Done waits: a late save takes the golfer nowhere', async () => {
    let saved
    const done = new Promise((resolve) => { saved = resolve })
    const BackButton = () => {
      const navigate = useNavigate()
      return <button type="button" onClick={() => navigate(-1)}>Browser back</button>
    }
    render(
      <MemoryRouter initialEntries={['/feed', '/add']} initialIndex={1}>
        <BackButton />
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={jest.fn()} partnersReady={false} pendingPartners={pendingOf('saving', { done })} />} />
          <Route path="/feed" element={<p>Feed page</p>} />
          <Route path="/my-rounds" element={<p>My Rounds page</p>} />
        </Routes>
      </MemoryRouter>
    )
    await flush()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browser back' }))
    expect(screen.getByText('Feed page')).toBeInTheDocument()
    await act(async () => saved(true))
    await flush()
    expect(screen.getByText('Feed page')).toBeInTheDocument()
    expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
  })

  // Closing (Escape, a tap outside) while the picks are still saving
  const renderClosable = async (pendingPartners, round = savedRow()) => {
    const onClose = jest.fn()
    const view = render(
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={round} onClose={onClose} partnersReady={false} pendingPartners={pendingPartners} />} />
        </Routes>
      </MemoryRouter>
    )
    await flush()
    await flush()
    return { ...view, onClose }
  }

  it('Escape while they save: closes once they are saved', async () => {
    let saved
    const done = new Promise((resolve) => { saved = resolve })
    const { onClose } = await renderClosable(pendingOf('saving', { done }))
    await finishDraw()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    // Waiting: said under the picture (where the golfer is looking), Done
    // reads "Saving…", Done and View round are off, and a second Escape
    // does nothing more
    expect(screen.getAllByText('Saving who you played with…')).toHaveLength(1)
    const status = screen.getByText('Saving who you played with…')
    expect(status).toHaveAttribute('role', 'status')
    expect(follows(shareButton(), status)).toBe(true)
    expect(follows(status, screen.getByText(/Counts toward your handicap/))).toBe(true)
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'View round' })).toBeDisabled()
    // ...but the picture can still be shared, saved and its link copied
    expect(shareButton()).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save image' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled()
    fireEvent.keyDown(document, { key: 'Escape' })
    await act(async () => saved(true))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Escape while a save never answers: closes after 5 seconds anyway, and Share works meanwhile', async () => {
    const { onClose } = await renderClosable(pendingOf('saving', { done: new Promise(() => {}) }))
    await finishDraw()
    jest.useFakeTimers()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(shareButton()).toBeEnabled()
    fireEvent.click(shareButton())
    await act(async () => { await Promise.resolve() })
    expect(navigator.share).toHaveBeenCalledTimes(1)
    // A tap outside meanwhile doesn't start the wait again
    act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS - 1000) })
    fireEvent.keyDown(document, { key: 'Escape' })
    act(() => { jest.advanceTimersByTime(999) })
    expect(onClose).not.toHaveBeenCalled()
    act(() => { jest.advanceTimersByTime(1) })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(CLOSE_WAIT_MS).toBe(5000)
  })

  it('a save that answers after the screen closed does not close it twice', async () => {
    let saved
    const done = new Promise((resolve) => { saved = resolve })
    const { onClose } = await renderClosable(pendingOf('saving', { done }))
    jest.useFakeTimers()
    fireEvent.keyDown(document, { key: 'Escape' })
    act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS) })
    expect(onClose).toHaveBeenCalledTimes(1)
    await act(async () => saved(true))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Escape while they save, and the save fails: the screen stays so the picks can be tried again', async () => {
    let failed
    const done = new Promise((resolve) => { failed = resolve })
    const { onClose, rerender } = await renderClosable(pendingOf('saving', { done }))
    fireEvent.keyDown(document, { key: 'Escape' })
    await act(async () => failed(false))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled()
    // CourseSearch then says it failed: the picks with "Try again"
    rerender(
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={onClose} pendingPartners={pendingOf('failed', { error: { code: '08006' } })} />} />
        </Routes>
      </MemoryRouter>
    )
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Playing partners' })).getByText('Jake')).toBeInTheDocument()
  })

  it('Escape leaves a half-typed name out (closing is how golfers cancel)', async () => {
    partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: [jakeRow] }, error: null })
    partnersService.setRoundPartners.mockResolvedValue({ data: [], error: null })
    const onClose = jest.fn()
    render(
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={onClose} />} />
        </Routes>
      </MemoryRouter>
    )
    await flush()
    await flush()
    fireEvent.click(await screen.findByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Dav' } })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  })

  // The save failed, and the picker hasn't read the round yet (a slow read,
  // or the link to the friend's round hasn't answered), so the picks are on
  // no list: one tap on Done or View round mustn't lose them without a word
  describe('failed, before the picker has read the round', () => {
    const failedPicks = () => pendingOf('failed', { error: { code: 'timeout', message: 'No answer in time' } })
    const WAITING = "Who you played with isn't saved yet. Waiting for a connection…"
    const viewWith = (props = {}) => (
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<PostRoundModal round={savedRow()} onClose={jest.fn()} pendingPartners={failedPicks()} {...props} />} />
          <Route path="/my-rounds" element={<p>My Rounds page</p>} />
          <Route path="/rounds/:code" element={<p>Round page</p>} />
        </Routes>
      </MemoryRouter>
    )
    // Lets promises settle under fake timers
    const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve() })

    it('a slow read: says they are not saved yet, and Done waits for it, then saves them', async () => {
      let read
      partnersService.getRoundPartners.mockReturnValue(new Promise((resolve) => { read = resolve }))
      partnersService.setRoundPartners.mockResolvedValue({ data: [jenRow, jakeRow], error: null })
      await renderModal(savedRow(), { pendingPartners: failedPicks() })
      expect(partnersService.getRoundPartners).toHaveBeenCalled()
      expect(screen.getByText(WAITING)).toHaveAttribute('role', 'status')
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      await flush()
      expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
      await act(async () => read({ data: { [R1]: [] }, error: null }))
      expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
      expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)
      expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [JEN], names: ['Jake'] })
    })

    it("the link to the friend's round answers while View round waits: the picks are saved, then the round opens", async () => {
      partnersService.setRoundPartners.mockResolvedValue({ data: [jenRow, jakeRow], error: null })
      const { rerender } = render(viewWith({ partnersReady: false }))
      await flush()
      expect(screen.getByText(WAITING)).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'View round' }))
      await flush()
      expect(screen.queryByText('Round page')).not.toBeInTheDocument()
      expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
      rerender(viewWith({ partnersReady: true }))
      expect(await screen.findByText('Round page')).toBeInTheDocument()
      expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [JEN], names: ['Jake'] })
    })

    it('the link never answers: one tap on Done or View round stays (after 5 seconds) and says so; the second leaves', async () => {
      for (const [name, page] of [['Done', 'My Rounds page'], ['View round', 'Round page']]) {
        const { unmount } = render(viewWith({ partnersReady: false }))
        await flush()
        jest.useFakeTimers()
        fireEvent.click(screen.getByRole('button', { name }))
        act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS - 1) })
        await settle()
        expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
        act(() => { jest.advanceTimersByTime(1) })
        await settle()
        expect(screen.queryByText(page)).not.toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent(`Tap ${name} again to leave without saving who you played with.`)
        expect(screen.getByText(WAITING)).toBeInTheDocument()
        expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name }))
        await settle()
        expect(screen.getByText(page)).toBeInTheDocument()
        jest.useRealTimers()
        unmount()
      }
    })

    it('the link answers after that: the note goes, the picks show with "Try again", and Done saves them', async () => {
      partnersService.setRoundPartners.mockResolvedValue({ data: [jenRow, jakeRow], error: null })
      const { rerender } = render(viewWith({ partnersReady: false }))
      await flush()
      jest.useFakeTimers()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS) })
      await settle()
      expect(screen.getByRole('alert')).toHaveTextContent('Tap Done again')
      jest.useRealTimers()
      rerender(viewWith({ partnersReady: true }))
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
      expect(screen.queryByText(/Tap Done again/)).not.toBeInTheDocument()
      expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
      expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [JEN], names: ['Jake'] })
    })

    it('Done while they save, and the save fails before the picker can read the round: waits 5 seconds more, then stays with the note; the next tap leaves', async () => {
      let failed
      const done = new Promise((resolve) => { failed = resolve })
      const { rerender } = render(viewWith({ partnersReady: false, pendingPartners: pendingOf('saving', { done }) }))
      await flush()
      jest.useFakeTimers()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      // CourseSearch says it failed while the link is still out
      await act(async () => failed(false))
      rerender(viewWith({ partnersReady: false }))
      await settle()
      expect(screen.getByText(WAITING)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
      act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS) })
      await settle()
      expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('Tap Done again to leave without saving who you played with.')
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      await settle()
      expect(screen.getByText('My Rounds page')).toBeInTheDocument()
      expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    })

    it("the picker can't read the round: says they couldn't be saved; Done stays once, then leaves", async () => {
      let read
      partnersService.getRoundPartners.mockReturnValue(new Promise((resolve) => { read = resolve }))
      await renderModal(savedRow(), { pendingPartners: failedPicks() })
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      await act(async () => read({ data: null, error: { code: '08006', message: 'offline' } }))
      await flush()
      expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save who you played with.")
      expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
      expect(pickerHeading()).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      expect(await screen.findByText('My Rounds page')).toBeInTheDocument()
      expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    })

    it('Escape while Done waits for the read: the screen closes and Done takes the golfer nowhere', async () => {
      const onClose = jest.fn()
      render(viewWith({ partnersReady: false, onClose }))
      await flush()
      jest.useFakeTimers()
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
      act(() => { jest.advanceTimersByTime(CLOSE_WAIT_MS) })
      await settle()
      expect(screen.queryByText('My Rounds page')).not.toBeInTheDocument()
    })
  })

  describe('"Jake isn\'t on Dogleg yet: send their link" under the picture', () => {
    const today = () => {
      const d = new Date()
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}T00:00:00`
    }
    const davRow = { ...jakeRow, partner_name: 'Dave' }
    const TOKENS = ['abcdefghjkmn', 'pqrstuvwxyz2', '23456789abcd', 'bcdefghjkmnp', 'cdefghjkmnpq']
    // get_my_claim_links with a link for each name (claim_links.sql is in)
    const claimLinksFor = (rows) => {
      claimService.claimsInstalled.mockResolvedValue(true)
      claimService.getMyClaimLinks.mockResolvedValue({
        data: {
          eligible: true,
          reason: null,
          group_token: 'k7fx9mqa2bcd',
          group_opened: false,
          rows: rows.map((row, i) => ({ row_id: null, token: TOKENS[i], opened: false, claimed_username: null, removed: false, ...row })),
        },
        error: null,
      })
    }
    // The round as saved: the picks (the names among them)
    const savedAs = (picks) => partnersService.getRoundPartners.mockResolvedValue({ data: { [R1]: picks }, error: null })
    const line = () => screen.queryByRole('button', { name: /on Dogleg yet/ })

    it('shows for names from the form once their links are there, and scrolls down to them', async () => {
      savedAs([jenRow, jakeRow])
      claimLinksFor([{ name: 'Jake' }])
      const scrollIntoView = jest.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      try {
        await renderModal(savedRow({ played_at: today() }), { pendingPartners: pendingOf('saved') })
        await finishDraw()
        const button = await screen.findByRole('button', { name: /Jake isn't on Dogleg yet: send their link/ })
        // Right under the picture's buttons, above the score details
        expect(follows(shareButton(), button)).toBe(true)
        expect(follows(button, screen.getByText(/Counts toward your handicap/))).toBe(true)
        fireEvent.click(button)
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
        const target = scrollIntoView.mock.instances[scrollIntoView.mock.instances.length - 1]
        expect(target).toHaveAttribute('data-claim-links')
        expect(within(target).getByRole('button', { name: "Jake's link" })).toBeInTheDocument()
        expect(within(target).getByRole('button', { name: 'Send to the group chat' })).toBeInTheDocument()
      } finally {
        delete Element.prototype.scrollIntoView
      }
    })

    it('two or three names, then a count; nothing for golfers only, a private round, or an old round', async () => {
      const lineFor = async (round, picks = [jenRow, jakeRow]) => {
        savedAs(picks)
        claimLinksFor(picks.filter((p) => !p.partner_id).map((p) => ({ name: p.partner_name })))
        const { unmount } = await renderModal(round, { pendingPartners: pendingOf('saved', { picks }) })
        await flush()
        const text = line() ? line().textContent : null
        unmount()
        return text
      }
      expect(await lineFor(savedRow({ played_at: today() }), [jenRow, jakeRow, davRow]))
        .toBe("Jake and Dave aren't on Dogleg yet: send their links ↓")
      const many = ['A1', 'B2', 'C3', 'D4'].map((name) => ({ ...jakeRow, partner_name: name }))
      expect(await lineFor(savedRow({ played_at: today() }), many)).toBe("4 friends aren't on Dogleg yet: send their links ↓")
      expect(await lineFor(savedRow({ played_at: today() }), [jenRow])).toBeNull()
      // A private round and an old one have no claim links
      expect(await lineFor(savedRow({ played_at: today(), is_private: true }))).toBeNull()
      expect(await lineFor(savedRow({ played_at: '2026-01-02T00:00:00' }))).toBeNull()
    })

    it('claims switched off (or unavailable): no line, since there is no link to send', async () => {
      for (const reason of ['off', 'unavailable']) {
        savedAs([jenRow, jakeRow])
        claimService.claimsInstalled.mockResolvedValue(true)
        claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason, group_token: null, group_opened: false, rows: [] }, error: null })
        const { unmount } = await renderModal(savedRow({ played_at: today() }), { pendingPartners: pendingOf('saved') })
        await finishDraw()
        await flush()
        expect(screen.getByText('✓ Saved. Tagged golfers can add their score from your round.')).toBeInTheDocument()
        expect(claimService.getMyClaimLinks).toHaveBeenCalled()
        expect(line()).not.toBeInTheDocument()
        unmount()
      }
    })

    it("before claim_links.sql is in: no line (the old \"Send Jake this round\" shares written words)", async () => {
      savedAs([jenRow, jakeRow])
      await renderModal(savedRow({ played_at: today() }), { pendingPartners: pendingOf('saved') })
      expect(await screen.findByRole('button', { name: /Send Jake this round/ })).toBeInTheDocument()
      expect(line()).not.toBeInTheDocument()
    })

    it('a failed save, or a name taken off since: no line', async () => {
      claimLinksFor([{ name: 'Jake' }])
      savedAs([])
      const { unmount } = await renderModal(savedRow({ played_at: today() }), {
        pendingPartners: pendingOf('failed', { error: { code: '08006' } }),
      })
      await flush()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
      expect(line()).not.toBeInTheDocument()
      unmount()

      savedAs([jenRow, jakeRow])
      claimLinksFor([{ name: 'Jake', removed: true }])
      await renderModal(savedRow({ played_at: today() }), { pendingPartners: pendingOf('saved') })
      await flush()
      expect(line()).not.toBeInTheDocument()
    })

    it('a failed save tried again from the picker: the line comes once the links are there', async () => {
      savedAs([])
      claimLinksFor([{ name: 'Jake' }])
      partnersService.setRoundPartners.mockResolvedValue({ data: [jenRow, jakeRow], error: null })
      await renderModal(savedRow({ played_at: today() }), {
        pendingPartners: pendingOf('failed', { error: { code: '08006' } }),
      })
      await flush()
      expect(line()).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      // (3 s: the save, then the links, then the line; the default 1 s ran
      // out once under a loaded machine)
      expect(await screen.findByRole('button', { name: /Jake isn't on Dogleg yet: send their link/ }, { timeout: 3000 })).toBeInTheDocument()
      expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [JEN], names: ['Jake'] })
    })
  })
})
