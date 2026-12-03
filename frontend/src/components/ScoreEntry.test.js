import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react'
import ScoreEntry, { postedTooLateToNotify } from './ScoreEntry'
import { roundsService, createRoundId } from '../services/roundsService'
import { prepareRoundPhoto } from '../utils/roundPhoto'
import { trackFirstRoundIfFirst } from '../utils/adsConversion'
import { partnersService } from '../services/partnersService'
import { followService } from '../services/followService'

jest.mock('../services/roundsService', () => ({
  roundsService: { saveRound: jest.fn() },
  createRoundId: jest.fn(),
}))
jest.mock('../utils/roundPhoto', () => ({ prepareRoundPhoto: jest.fn() }))
// The Google Ads "first round" conversion (utils/adsConversion.js has its own tests)
jest.mock('../utils/adsConversion', () => ({ trackFirstRoundIfFirst: jest.fn() }))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' } }),
}))
// "Who'd you play with?" in the form reads the recent partners (and the
// followers on a search) and nothing else: the picks are saved after the
// round (CourseSearch.js)
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRecentPartners: jest.fn(), getRoundPartners: jest.fn(), setRoundPartners: jest.fn(), addRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowers: jest.fn(), getFollowing: jest.fn() },
}))

// Course data for the "courses" query; tees and last-tee lookups return nothing
let mockCourseRow = null
jest.mock('../services/supabase', () => {
  const makeQuery = (table) => {
    const query = {}
    ;['select', 'eq', 'not', 'order', 'limit'].forEach((name) => { query[name] = () => query })
    const reply = () => Promise.resolve(table === 'courses'
      ? { data: mockCourseRow, error: mockCourseRow ? null : { code: 'PGRST116' } }
      : { data: table === 'tees' ? [] : null, error: null })
    query.single = reply
    query.maybeSingle = reply
    query.then = (resolve, reject) => reply().then(resolve, reject)
    return query
  }
  return { supabase: { from: makeQuery } }
})

const COURSE = {
  course_id: 'c1',
  course_name: 'Pine Valley',
  club_name: 'Pine Valley Golf Club',
  city: 'Pine Valley',
  state: 'NJ',
  num_holes: 18,
  total_par: 70,
}

const renderEntry = async (course = COURSE, onComplete = jest.fn()) => {
  const view = render(<ScoreEntry course={course} onComplete={onComplete} onCancel={jest.fn()} />)
  // let the tees / course queries settle
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return { ...view, onComplete }
}

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => fireEvent.click(screen.getByRole('button', { name: /Save Round|Processing photo/ }))
// The file input sits inside its "Add a photo from today" label
const pickPhoto = (file) => fireEvent.change(screen.getByLabelText(/Add a photo/), { target: { files: [file] } })
const savedPayload = () => roundsService.saveRound.mock.calls[roundsService.saveRound.mock.calls.length - 1][0]

beforeEach(() => {
  mockCourseRow = null
  // (CRA resets mock implementations before every test, so set it here)
  createRoundId.mockReturnValue('session-round-id')
  roundsService.saveRound.mockReset()
  roundsService.saveRound.mockResolvedValue({ data: { id: 'session-round-id', total_score: 88 }, error: null })
  prepareRoundPhoto.mockReset()
  partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
  followService.getFollowers.mockResolvedValue({ data: [], error: null })
  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

it('saves an 18-hole total with holes_declared 18, the session id and no fake pars', async () => {
  const { onComplete } = await renderEntry()
  type('Total', '88')
  save()

  // (nobody picked in "Who'd you play with?")
  await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ id: 'session-round-id', total_score: 88 }, { partners: [] }))
  expect(savedPayload()).toMatchObject({
    id: 'session-round-id',
    userId: 'me',
    total: 88,
    front9: null,
    back9: null,
    holesDeclared: 18,
    holes: [],
    coursePars: null, // the course has no par data
  })
})

it('a saved round is handed to the first-round conversion (it decides whether it is the first)', async () => {
  const firstRound = { id: 'session-round-id', total_score: 88, achievements: [{ type: 'first_round' }] }
  roundsService.saveRound.mockResolvedValue({ data: firstRound, error: null })
  const { onComplete } = await renderEntry()
  type('Total', '88')
  save()
  await waitFor(() => expect(onComplete).toHaveBeenCalledWith(firstRound, { partners: [] }))
  expect(trackFirstRoundIfFirst).toHaveBeenCalledTimes(1)
  expect(trackFirstRoundIfFirst).toHaveBeenCalledWith(firstRound, 'me')
})

it('a refused save is not counted as a round', async () => {
  roundsService.saveRound.mockResolvedValue({ data: null, error: { code: '23514', message: 'Score too high' } })
  await renderEntry()
  type('Total', '88')
  save()
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(trackFirstRoundIfFirst).not.toHaveBeenCalled()
})

it('saves a back-nine Quick Score as total + back9 with holes_declared 9', async () => {
  await renderEntry()
  fireEvent.click(screen.getByRole('radio', { name: '9 holes' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Back nine' }))
  type('Score (9 holes)', '44')
  save()

  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  expect(savedPayload()).toMatchObject({ total: 44, front9: null, back9: 44, holesDeclared: 9 })
})

it('defaults to 9 holes on a nine-hole course and sends it as the front nine', async () => {
  await renderEntry({ ...COURSE, num_holes: 9, total_par: 36 })
  expect(screen.getByRole('radio', { name: '9 holes' })).toHaveAttribute('aria-checked', 'true')
  // a nine-hole course has only one nine to pick
  expect(screen.queryByRole('radio', { name: 'Back nine' })).not.toBeInTheDocument()

  type('Score (9 holes)', '41')
  save()
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  expect(savedPayload()).toMatchObject({ total: 41, front9: 41, back9: null, holesDeclared: 9 })
})

it('keeps a typed Total when Front 9 is typed after it (ENTRY-1)', async () => {
  await renderEntry()
  type('Total', '85')
  type('Front 9', '40')

  expect(screen.getByLabelText('Total')).toHaveValue(85)
  expect(screen.getByLabelText('Back 9')).toHaveValue(45)

  save()
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  expect(savedPayload()).toMatchObject({ total: 85, front9: 40, back9: 45, holesDeclared: 18 })
})

it('blocks impossible scores with an inline message (hard limit)', async () => {
  await renderEntry()
  type('Total', '201')
  save()

  expect(screen.getByRole('alert')).toHaveTextContent('between 9 and 200')
  expect(roundsService.saveRound).not.toHaveBeenCalled()
})

it('asks "Are you sure?" for an unusual score, and stops if the golfer says no', async () => {
  window.confirm.mockReturnValue(false)
  await renderEntry()
  type('Total', '47')
  save()

  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/47 for 18 holes[\s\S]*Are you sure\?/))
  expect(roundsService.saveRound).not.toHaveBeenCalled()
})

it('shows the database message for a refused score (23514)', async () => {
  roundsService.saveRound.mockResolvedValue({
    data: null,
    error: { code: '23514', message: 'Hole scores must be between 1 and 20' },
    stage: 'round',
  })
  await renderEntry()
  type('Total', '88')
  save()

  expect(await screen.findByRole('alert')).toHaveTextContent('Hole scores must be between 1 and 20')
})

it('keeps Save disabled while the photo is processing (ENTRY-6), then sends the clean photo', async () => {
  let finish
  prepareRoundPhoto.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  const clean = new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' })
  await renderEntry()
  type('Total', '88')

  pickPhoto(new File(['raw'], 'IMG_1234.HEIC', { type: 'image/heic' }))

  const button = screen.getByRole('button', { name: 'Processing photo...' })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(roundsService.saveRound).not.toHaveBeenCalled()

  await act(async () => { finish(clean) })
  expect(screen.getByText(/IMG_1234\.HEIC/)).toBeInTheDocument()
  save()
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  expect(savedPayload().photo).toBe(clean)
})

it('offers "Try again" / "Post without photo" when the upload fails (ENTRY-7), reusing the id', async () => {
  const clean = new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' })
  prepareRoundPhoto.mockResolvedValue(clean)
  roundsService.saveRound
    .mockResolvedValueOnce({ data: null, error: { message: 'upload failed' }, stage: 'photo' })
    .mockResolvedValueOnce({ data: { id: 'session-round-id' }, error: null })

  const { onComplete } = await renderEntry()
  type('Total', '88')
  pickPhoto(new File(['raw'], 'a.jpg', { type: 'image/jpeg' }))
  expect(await screen.findByText(/a\.jpg/)).toBeInTheDocument() // processed
  save()

  expect(await screen.findByText("Your photo didn't upload.")).toBeInTheDocument()
  expect(onComplete).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Post without photo' }))
  await waitFor(() => expect(onComplete).toHaveBeenCalled())

  const [first, second] = roundsService.saveRound.mock.calls.map(([payload]) => payload)
  expect(first.photo).toBe(clean)
  expect(second.photo).toBeNull()
  expect(first.id).toBe('session-round-id')
  expect(second.id).toBe(first.id)
  expect(createRoundId).toHaveBeenCalledTimes(1) // one id per entry session
})

it('uses real course pars when the course has them', async () => {
  mockCourseRow = { ...COURSE, pars: ['4', '4', '3', '5', '4', '4', '3', '5', '4', '4', '4', '3', '5', '4', '4', '3', '4', '5'] }
  await renderEntry()
  type('Total', '88')
  save()
  await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalled())
  expect(savedPayload().coursePars).toEqual([4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5])
})

it('limits the date picker to the local date', async () => {
  await renderEntry()
  const now = new Date()
  const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  expect(screen.getByLabelText('Date Played')).toHaveAttribute('max', local)
})

describe("Who'd you play with? (tag your group before posting)", () => {
  const MIKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const JEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  const SAM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  const golfer = (id, username, full_name = null) => ({ id, username, full_name, avatar_url: null })
  const heading = () => screen.queryByRole('heading', { name: /Who'd you play with\?/ })
  const chip = (name) => within(screen.getByRole('group', { name: 'Playing partners' })).getByRole('button', { name })
  const HINT = "Played a week or more ago, so tagging won't notify anyone."
  // The database counts the 7 days from the UTC date the round is posted on
  const utcDaysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  beforeEach(() => {
    partnersService.getRecentPartners.mockResolvedValue({ data: [golfer(MIKE, 'mike'), golfer(JEN, 'jen')], error: null })
  })

  it('sits between the note and Save Round', async () => {
    await renderEntry()
    const note = screen.getByLabelText('Add a note (optional):')
    const save = screen.getByRole('button', { name: 'Save Round' })
    expect(heading()).toBeInTheDocument()
    expect(note.compareDocumentPosition(heading()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(heading().compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('Tag your group. Friends on Dogleg can add their score from your round.')).toBeInTheDocument()
  })

  it('hands the picks to onComplete with the saved round, and never saves them itself', async () => {
    followService.getFollowers.mockResolvedValue({ data: [golfer(SAM, 'sam', 'Sam Snead')], error: null })
    const { onComplete } = await renderEntry()
    fireEvent.click(chip('@mike'))
    expect(chip('@mike')).toHaveAttribute('aria-pressed', 'true')
    // A follower from the search, and a friend by name
    const search = screen.getByRole('searchbox', { name: 'Search golfers who follow you' })
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'sam' } })
    fireEvent.click(await screen.findByRole('button', { name: /@sam/ }))
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '  Jake ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    const [row, { partners }] = onComplete.mock.calls[0]
    expect(row).toEqual({ id: 'session-round-id', total_score: 88 })
    expect(partners.map((p) => p.partner_id || p.partner_name)).toEqual([MIKE, SAM, 'Jake'])
    // The round's own save is untouched by the picks
    expect(savedPayload()).not.toHaveProperty('partners')
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
    expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
  })

  it('keeps the picks through a failed photo upload and "Post without photo"', async () => {
    const clean = new File(['clean'], 'round-photo.jpg', { type: 'image/jpeg' })
    prepareRoundPhoto.mockResolvedValue(clean)
    roundsService.saveRound
      .mockResolvedValueOnce({ data: null, error: { message: 'upload failed' }, stage: 'photo' })
      .mockResolvedValueOnce({ data: { id: 'session-round-id' }, error: null })
    const { onComplete } = await renderEntry()
    fireEvent.click(chip('@jen'))
    type('Total', '88')
    pickPhoto(new File(['raw'], 'a.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByText(/a\.jpg/)).toBeInTheDocument()
    save()
    expect(await screen.findByText("Your photo didn't upload.")).toBeInTheDocument()
    expect(chip('@jen')).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Post without photo' }))
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_id)).toEqual([JEN])
  })

  it('is switched off while the round saves', async () => {
    let finish
    roundsService.saveRound.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await renderEntry()
    type('Total', '88')
    save()
    expect(chip('@mike')).toBeDisabled()
    expect(screen.getByRole('searchbox', { name: 'Search golfers who follow you' })).toBeDisabled()
    expect(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" })).toBeDisabled()
    await act(async () => finish({ data: { id: 'session-round-id' }, error: null }))
  })

  it('a date more than a week back says tagging will not notify anyone', async () => {
    await renderEntry()
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Date Played'), { target: { value: utcDaysAgo(7) } })
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Date Played'), { target: { value: utcDaysAgo(8) } })
    expect(screen.getByText(HINT)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Date Played'), { target: { value: utcDaysAgo(1) } })
    expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  })

  it("the hint follows the database's calendar (the UTC date of posting), not the golfer's own date", () => {
    // dogleg_round_backdated: played_on < (posted_at AT TIME ZONE 'UTC')::date - 7
    // Los Angeles, Dec 2 at 6 pm (Dec 3 in UTC): Nov 25 is already too old
    expect(postedTooLateToNotify('2026-11-25', Date.parse('2026-12-03T02:00:00Z'))).toBe(true)
    expect(postedTooLateToNotify('2026-11-26', Date.parse('2026-12-03T02:00:00Z'))).toBe(false)
    // Auckland, Dec 3 at 8:30 am (Dec 2 in UTC): Nov 25 still notifies
    expect(postedTooLateToNotify('2026-11-25', Date.parse('2026-12-02T19:30:00Z'))).toBe(false)
    expect(postedTooLateToNotify('2026-11-24', Date.parse('2026-12-02T19:30:00Z'))).toBe(true)
    // No date, or not a date: no hint
    expect(postedTooLateToNotify('', Date.parse('2026-12-02T19:30:00Z'))).toBe(false)
    expect(postedTooLateToNotify(null)).toBe(false)
  })

  it('a friend\'s name typed but not added with "Add" still goes with the round when Save Round is tapped', async () => {
    const { onComplete } = await renderEntry()
    fireEvent.click(chip('@mike'))
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '  Dave ' } })
    // Straight to Save Round, without "Add"
    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    const [row, { partners }] = onComplete.mock.calls[0]
    expect(row).toEqual({ id: 'session-round-id', total_score: 88 })
    expect(partners).toEqual([
      expect.objectContaining({ partner_id: MIKE, partner_name: null }),
      { partner_id: null, username: null, full_name: null, avatar_url: null, partner_name: 'Dave', partner_round_id: null, partner_score: null },
    ])
    // Nothing is saved by the form itself
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    expect(partnersService.addRoundPartners).not.toHaveBeenCalled()
  })

  it('an email address or phone number in the name box stops Save Round: nothing posts, and the picker says why', async () => {
    const { onComplete } = await renderEntry()
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    const box = screen.getByRole('textbox', { name: "Friend's name" })
    fireEvent.change(box, { target: { value: 'dave@gmail.com' } })
    type('Total', '88')
    save()
    expect(await screen.findByText('Just their name, please (no email or phone number).')).toBeInTheDocument()
    expect(roundsService.saveRound).not.toHaveBeenCalled()
    expect(onComplete).not.toHaveBeenCalled()
    expect(box).toHaveFocus()
    expect(box.className).toContain('border-red-500')

    // Just the name: it posts, with Dave
    fireEvent.change(box, { target: { value: 'Dave' } })
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_name)).toEqual(['Dave'])
  })

  it('"Just their name, please" is brought into view once the keyboard is up (it sits under the box)', async () => {
    const scrollIntoView = jest.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      await renderEntry()
      fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
      fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'dave at gmail dot com' } })
      type('Total', '88')
      save()
      const message = await screen.findByText('Just their name, please (no email or phone number).')
      await waitFor(() => expect(scrollIntoView.mock.instances).toContain(message))
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(roundsService.saveRound).not.toHaveBeenCalled()
    } finally {
      delete Element.prototype.scrollIntoView
    }
  })

  it('a typed name shows on the list if the save fails, and goes once (not twice) on the retry', async () => {
    roundsService.saveRound
      .mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } })
      .mockResolvedValueOnce({ data: { id: 'session-round-id', total_score: 88 }, error: null })
    const { onComplete } = await renderEntry()
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Dave' } })
    type('Total', '88')
    save()
    await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(1))
    // Now a chip, and the name box is closed
    expect(await screen.findByRole('button', { name: 'Remove Dave' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: "Friend's name" })).not.toBeInTheDocument()
    expect(onComplete).not.toHaveBeenCalled()

    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_name)).toEqual(['Dave'])
  })

  it('a typed name already on the list goes once', async () => {
    const { onComplete } = await renderEntry()
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Dave' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'dave' } })
    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_name)).toEqual(['Dave'])
  })

  it('a typed name is left out when the group filled up after it was typed (7, counting the locked golfer)', async () => {
    const tagger = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', username: 'mike_t', avatar_url: null }
    const onComplete = jest.fn()
    render(<ScoreEntry course={COURSE} onComplete={onComplete} onCancel={jest.fn()} lockedPartner={tagger} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    for (const name of ['A1', 'B2', 'C3', 'D4', 'E5']) {
      fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
      fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: name } })
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    }
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Zed' } })
    // @jen makes 7 (with @mike_t): the name box goes
    fireEvent.click(chip('@jen'))
    expect(screen.getByText(/7 is the most for one round/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: "Friend's name" })).not.toBeInTheDocument()
    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_id || p.partner_name))
      .toEqual(['A1', 'B2', 'C3', 'D4', 'E5', JEN])
  })

  it('shows nothing (and sends no picks) when the database has no playing partners yet', async () => {
    partnersService.getRecentPartners.mockResolvedValue({ data: [], error: { missing: true, code: 'PGRST202' } })
    const { onComplete } = await renderEntry()
    expect(heading()).not.toBeInTheDocument()
    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith({ id: 'session-round-id', total_score: 88 }, { partners: [] }))
  })

  it('a round from a friend\'s tag shows them first, fixed, and they count toward the 7', async () => {
    const tagger = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', username: 'mike_t', avatar_url: null }
    partnersService.getRecentPartners.mockResolvedValue({ data: [golfer(tagger.id, 'mike_t'), golfer(JEN, 'jen')], error: null })
    const onComplete = jest.fn()
    render(<ScoreEntry course={COURSE} onComplete={onComplete} onCancel={jest.fn()} lockedPartner={tagger} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

    const locked = chip('@mike_t, added from their round')
    expect(locked).toBeDisabled()
    expect(locked).toHaveAttribute('aria-pressed', 'true')
    expect(locked).toHaveTextContent(/@mike_t\s*✓/)
    // Not offered again as a recent chip
    const group = screen.getByRole('group', { name: 'Playing partners' })
    expect(within(group).getAllByRole('button')).toHaveLength(2)
    expect(within(group).queryByRole('button', { name: '@mike_t' })).not.toBeInTheDocument()
    expect(within(group).getByRole('button', { name: '@jen' })).toBeEnabled()

    // Six more fill the group (7 with them)
    for (const name of ['A1', 'B2', 'C3', 'D4', 'E5', 'F6']) {
      fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
      fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: name } })
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    }
    expect(screen.getByText(/7 is the most for one round/)).toBeInTheDocument()
    expect(chip('@jen')).toBeDisabled()

    type('Total', '88')
    save()
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    // They're never in the picks: linking the two rounds tags them back
    expect(onComplete.mock.calls[0][1].partners.map((p) => p.partner_name)).toEqual(['A1', 'B2', 'C3', 'D4', 'E5', 'F6'])
  })
})
