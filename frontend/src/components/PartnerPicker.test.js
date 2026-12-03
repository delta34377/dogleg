import { createRef, forwardRef, useState } from 'react'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import PartnerPicker from './PartnerPicker'
import { partnersService } from '../services/partnersService'
import { followService } from '../services/followService'
import { trackEvent } from '../utils/track'
import { claimService } from '../services/claimService'

// "Who'd you play with?" (PartnerPicker.js): recent partners as chips, a
// search over the people you know, names for friends who aren't on Dogleg,
// Save, and "Send Jake this round".

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { username: 'tiger' } }),
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: {
    getRoundPartners: jest.fn(),
    getRecentPartners: jest.fn(),
    setRoundPartners: jest.fn(),
  },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowing: jest.fn(), getFollowers: jest.fn() },
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// These tests are the picker as it is before database/claim_links.sql is in
// (the claim links answer "missing"); ClaimLinks.test.js ("inside the
// picker") has it with claim links: reading the partners again on coming
// back, keeping the claimer on the next save, the links read after a save
jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { getMyClaimLinks: jest.fn(), claimsInstalled: jest.fn(async () => false) },
}))

const R1 = '11111111-1111-4111-8111-111111111111'
const MIKE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const JEN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SAM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const ROUND = { id: R1, short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines', is_private: false }

const golfer = (id, username, full_name = null) => ({ id, username, full_name, avatar_url: null })
const asRow = (g, extra = {}) => ({
  partner_id: g.id, username: g.username, full_name: g.full_name, avatar_url: null,
  partner_name: null, partner_round_id: null, partner_score: null, ...extra,
})
const nameRow = (name) => ({
  partner_id: null, username: null, full_name: null, avatar_url: null,
  partner_name: name, partner_round_id: null, partner_score: null,
})

let mockCurrent = []

const renderPicker = async (props = {}) => {
  const ref = createRef()
  const view = render(<PartnerPicker ref={ref} round={ROUND} {...props} />)
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return { ...view, ref }
}

// A chip in the "Playing partners" row
const chip = (name) => within(screen.getByRole('group', { name: 'Playing partners' })).getByRole('button', { name })

beforeEach(() => {
  mockCurrent = []
  claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
  partnersService.getRoundPartners.mockImplementation(async () => ({ data: { [R1]: mockCurrent }, error: null }))
  partnersService.getRecentPartners.mockResolvedValue({
    data: [golfer(MIKE, 'mike', 'Mike Lee'), golfer(JEN, 'jen')],
    error: null,
  })
  // The database answers with the list it saved
  partnersService.setRoundPartners.mockImplementation(async (roundId, { partnerIds, names }) => ({
    data: [
      ...partnerIds.map((id) => asRow([golfer(MIKE, 'mike'), golfer(JEN, 'jen'), golfer(SAM, 'sam', 'Sam Snead')].find((g) => g.id === id))),
      ...names.map(nameRow),
    ],
    error: null,
  }))
  followService.getFollowing.mockResolvedValue({ data: [golfer(SAM, 'sam', 'Sam Snead'), golfer(MIKE, 'mike')], error: null })
  followService.getFollowers.mockResolvedValue({ data: [golfer('me', 'tiger'), golfer(SAM, 'sam', 'Sam Snead')], error: null })
})

afterEach(() => {
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.clipboard
})

it('shows nothing when the database has no playing partners yet', async () => {
  partnersService.getRoundPartners.mockResolvedValue({ data: {}, error: { missing: true } })
  const { container } = await renderPicker()
  expect(container).toBeEmptyDOMElement()
})

it('shows nothing for a round without a real id', async () => {
  const { container } = await renderPicker({ round: { ...ROUND, id: 'round-1' } })
  expect(container).toBeEmptyDOMElement()
  expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
})

it('waits until ready, then starts from the partners already on the round', async () => {
  mockCurrent = [asRow(golfer(MIKE, 'mike'), { partner_round_id: 'their-round', partner_score: 88 })]
  const { rerender, ref } = await renderPicker({ ready: false })
  expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
  expect(screen.queryByText(/Who'd you play with/)).not.toBeInTheDocument()

  rerender(<PartnerPicker ref={ref} round={ROUND} ready />)
  await screen.findByText(/Who'd you play with/)
  expect(partnersService.getRoundPartners).toHaveBeenCalledWith([R1])
  // A recent partner who's on the round already is ticked, and nothing needs saving
  expect(chip('@mike')).toHaveAttribute('aria-pressed', 'true')
  expect(ref.current.needsSave()).toBe(false)
})

it('recent chips tag golfers with one tap, saved at once; taking one off waits for Save changes', async () => {
  const { ref } = await renderPicker()
  expect(chip('@mike')).toHaveAttribute('aria-pressed', 'false')

  // One tap tags and saves: no second button to press
  fireEvent.click(chip('@mike'))
  expect(chip('@mike')).toHaveAttribute('aria-pressed', 'true')
  await screen.findByText(/✓ Saved/)
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [MIKE], names: [] })
  expect(screen.getByText(/Tagged golfers can add their score/)).toBeInTheDocument()
  expect(ref.current.needsSave()).toBe(false)
  expect(screen.queryByRole('button', { name: /^Tag / })).not.toBeInTheDocument()
  // Counts only, never who
  expect(trackEvent).toHaveBeenCalledWith('partners_saved', { source: 'post_round', golfers: 1, names: 0 })

  // Tapping again takes them off, but only once Save changes is tapped
  fireEvent.click(chip('@mike'))
  expect(chip('@mike')).toHaveAttribute('aria-pressed', 'false')
  expect(ref.current.needsSave()).toBe(true)
  expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(partnersService.setRoundPartners).toHaveBeenLastCalledWith(R1, expect.objectContaining({ partnerIds: [], names: [] })))
  await screen.findByText(/✓ Saved/)
})

it('searches the golfers who follow you (never yourself, never people who only you follow)', async () => {
  await renderPicker()
  const search = screen.getByRole('searchbox', { name: 'Search golfers who follow you' })
  fireEvent.focus(search)
  await waitFor(() => expect(followService.getFollowers).toHaveBeenCalledWith('me'))
  // Tagging someone who doesn't follow you is refused, so they aren't offered
  expect(followService.getFollowing).not.toHaveBeenCalled()

  fireEvent.change(search, { target: { value: 'snead' } })
  const results = await screen.findByRole('list', { name: 'Golfers you know' })
  expect(within(results).getAllByRole('button')).toHaveLength(1)
  fireEvent.click(within(results).getByRole('button', { name: /@sam/ }))

  // Picked: a removable chip, the search cleared, and saved at once
  expect(search).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Remove @sam' })).toBeInTheDocument()
  await screen.findByText(/✓ Saved/)
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [SAM], names: [] })

  fireEvent.change(search, { target: { value: 'tig' } })
  expect(await screen.findByText(/None of your followers match that/)).toBeInTheDocument()
})

it('adds friends who are not on Dogleg by name, then offers "Send Jake this round"', async () => {
  navigator.share = jest.fn().mockResolvedValue(undefined)
  await renderPicker()

  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  const box = screen.getByRole('textbox', { name: "Friend's name" })
  expect(box).toHaveAttribute('maxLength', '40')
  fireEvent.change(box, { target: { value: '  Jake  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(screen.getByRole('button', { name: 'Remove Jake' })).toBeInTheDocument()
  // Add saves at once, so Jake's share button is there straight away
  expect(await screen.findByRole('button', { name: /Send Jake this round/ })).toBeInTheDocument()
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: ['Jake'] })
  expect(screen.queryByRole('button', { name: /^Tag / })).not.toBeInTheDocument()

  // The same name twice is one partner (and nothing new to save)
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'jake' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(screen.getAllByRole('button', { name: /Remove/ })).toHaveLength(1)
  expect(partnersService.setRoundPartners).toHaveBeenCalledTimes(1)

  fireEvent.click(screen.getByRole('button', { name: /Send Jake this round/ }))
  await waitFor(() => expect(navigator.share).toHaveBeenCalledTimes(1))
  const { text } = navigator.share.mock.calls[0][0]
  // Both links name the sharer and say they came from here (channel partner)
  expect(text).toMatch(/^I logged our round at Torrey Pines on Dogleg\. See the card and log your score: http.*\/rounds\/K7FX9M\?via=tiger&ch=partner Join me: http.*\/join\/tiger\?ch=partner$/)
  await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('partner_round_share', { method: 'share' }))
})

it('a name typed but not added with "Add" is saved on the way out (Done / View round), not lost', async () => {
  const { ref } = await renderPicker()
  expect(ref.current.needsSave()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '  Dave ' } })
  // Nothing saved yet: "Add" wasn't tapped
  expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  expect(ref.current.needsSave()).toBe(true)

  let saved
  await act(async () => { saved = await ref.current.save() })
  expect(saved).toBe(true)
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: ['Dave'] })
  expect(trackEvent).toHaveBeenCalledWith('partners_saved', { source: 'post_round', golfers: 0, names: 1 })
  // The box is emptied and closed, and Dave is on the list
  expect(screen.queryByRole('textbox', { name: "Friend's name" })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remove Dave' })).toBeInTheDocument()
  expect(ref.current.needsSave()).toBe(false)
})

it('a typed name already on the round, or blank, needs no save on the way out', async () => {
  mockCurrent = [nameRow('Dave')]
  const { ref } = await renderPicker()
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'dave' } })
  expect(ref.current.needsSave()).toBe(false)
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '   ' } })
  expect(ref.current.needsSave()).toBe(false)
})

it('closing (Escape, a tap outside) leaves a half-typed name out: needsSave / save with { draft: false }', async () => {
  const { ref } = await renderPicker()
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Dav' } })
  // Done would add it; closing wouldn't
  expect(ref.current.needsSave()).toBe(true)
  expect(ref.current.needsSave({ draft: false })).toBe(false)
  let saved
  await act(async () => { saved = await ref.current.save({ draft: false }) })
  expect(saved).toBe(true)
  expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: "Friend's name" })).toHaveValue('Dav')
})

it('closing still saves a change to the list itself (someone taken off)', async () => {
  mockCurrent = [nameRow('Jake')]
  const { ref } = await renderPicker()
  fireEvent.click(screen.getByRole('button', { name: 'Remove Jake' }))
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'Dav' } })
  expect(ref.current.needsSave({ draft: false })).toBe(true)
  await act(async () => { await ref.current.save({ draft: false }) })
  expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: [] })
})

it('names only: an email address or phone number is refused with "Just their name, please"', async () => {
  const { ref } = await renderPicker()
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  const box = screen.getByRole('textbox', { name: "Friend's name" })
  fireEvent.change(box, { target: { value: 'dave@gmail.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Just their name, please (no email or phone number).')
  expect(box).toHaveAttribute('aria-invalid', 'true')
  expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  // Typing again clears the line
  fireEvent.change(box, { target: { value: '(555) 123-4567' } })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  // Done with it still in the box: refused once (the screen stays and says
  // why), and the next tap leaves without it
  expect(ref.current.needsSave()).toBe(true)
  let saved
  await act(async () => { saved = await ref.current.save() })
  expect(saved).toBe(false)
  expect(screen.getByRole('alert')).toHaveTextContent('Just their name, please')
  expect(ref.current.needsSave()).toBe(false)
  await act(async () => { saved = await ref.current.save() })
  expect(saved).toBe(true)
  expect(partnersService.setRoundPartners).not.toHaveBeenCalled()

  // "@dave" and "Dave 2" are names
  fireEvent.change(box, { target: { value: '@dave' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText(/✓ Saved/)
  expect(partnersService.setRoundPartners).toHaveBeenLastCalledWith(R1, { partnerIds: [], names: ['@dave'] })
})

it('the search offers no "Add … by name" for an email address', async () => {
  await renderPicker()
  const search = screen.getByRole('searchbox', { name: 'Search golfers who follow you' })
  fireEvent.focus(search)
  fireEvent.change(search, { target: { value: 'dave@gmail.com' } })
  expect(await screen.findByText('Just their name, please (no email or phone number).')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /by name/ })).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'Dave' } })
  expect(await screen.findByRole('button', { name: 'Add “Dave” by name' })).toBeInTheDocument()
})

it('brings the search results into view when they open (they open under the box)', async () => {
  const scrollIntoView = jest.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  try {
    await renderPicker()
    const search = screen.getByRole('searchbox', { name: 'Search golfers who follow you' })
    fireEvent.focus(search)
    await waitFor(() => expect(followService.getFollowers).toHaveBeenCalled())
    fireEvent.change(search, { target: { value: 'sa' } })
    await screen.findByRole('list', { name: 'Golfers you know' })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    // (called on the list itself)
    const calledOn = scrollIntoView.mock.instances[scrollIntoView.mock.instances.length - 1]
    expect(calledOn).toBe(screen.getByRole('list', { name: 'Golfers you know' }))
  } finally {
    delete Element.prototype.scrollIntoView
  }
})

it('the search and name boxes are 16px (iPhone Safari zooms into smaller ones)', async () => {
  await renderPicker()
  expect(screen.getByRole('searchbox', { name: 'Search golfers who follow you' })).toHaveClass('text-base')
  fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
  expect(screen.getByRole('textbox', { name: "Friend's name" })).toHaveClass('text-base')
})

it('copies the message when there is no share sheet', async () => {
  mockCurrent = [nameRow('Jake')]
  const writeText = jest.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await renderPicker()

  fireEvent.click(screen.getByRole('button', { name: /Send Jake this round/ }))
  expect(await screen.findByText('Copied. Paste it to them')).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/rounds/K7FX9M'))
})

it('shows the database\'s reason when a save is refused, and leaving doesn\'t retry it', async () => {
  partnersService.setRoundPartners.mockResolvedValue({
    data: null,
    error: { code: '22023', message: 'You can tag golfers you follow or who follow you. Follow jen to tag them.' },
  })
  const { ref } = await renderPicker()
  // The tap saves at once, and the database says no
  fireEvent.click(chip('@jen'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Follow jen to tag them.')
  // Leaving doesn't try the same list again
  expect(ref.current.needsSave()).toBe(false)
  let saved
  await act(async () => { saved = await ref.current.save() })
  expect(saved).toBe(false)

  // Any other failure gets the friendly line, and the button retries
  partnersService.setRoundPartners.mockResolvedValue({ data: null, error: { code: '08006', message: 'connection lost' } })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save who you played with. Try again.")
})

it('a private round takes names only', async () => {
  await renderPicker({ round: { ...ROUND, is_private: true } })
  expect(screen.getByText(/This round is private/)).toBeInTheDocument()
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /@mike/ })).not.toBeInTheDocument()
  expect(partnersService.getRecentPartners).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" })).toBeInTheDocument()
})

it('stops adding at a full group of 7', async () => {
  mockCurrent = ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7'].map(nameRow)
  await renderPicker()
  expect(screen.getByText(/7 is the most for one round/)).toBeInTheDocument()
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Add a friend/ })).not.toBeInTheDocument()
  expect(chip('@mike')).toBeDisabled()
})

describe('pending mode (inside the score form: nothing is saved by the picker)', () => {
  const TAGGER = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', username: 'mike_t', avatar_url: null }

  // The form holds the list (value / onChange), like ScoreEntry does
  const Form = forwardRef(function Form({ initial = [], onList = () => {}, ...props }, ref) {
    const [value, setValue] = useState(initial)
    return (
      <PartnerPicker
        ref={ref}
        pending
        value={value}
        onChange={(next) => { setValue(next); onList(next) }}
        {...props}
      />
    )
  })

  const renderPending = async (props = {}) => {
    const onList = jest.fn()
    const view = render(<Form onList={onList} {...props} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    return { ...view, onList }
  }
  const lastList = (onList) => onList.mock.calls[onList.mock.calls.length - 1][0]
  const ids = (list) => list.map((p) => p.partner_id || p.partner_name)

  it('chips toggle the list; nothing touches the round', async () => {
    const { onList } = await renderPending()
    expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()
    fireEvent.click(chip('@mike'))
    expect(chip('@mike')).toHaveAttribute('aria-pressed', 'true')
    expect(ids(lastList(onList))).toEqual([MIKE])
    fireEvent.click(chip('@jen'))
    expect(ids(lastList(onList))).toEqual([MIKE, JEN])
    fireEvent.click(chip('@mike'))
    expect(ids(lastList(onList))).toEqual([JEN])

    // No save button, no "Saved", no claim links, no events
    expect(screen.queryByRole('button', { name: /Save changes|Try again/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/✓ Saved/)).not.toBeInTheDocument()
    expect(partnersService.getRoundPartners).not.toHaveBeenCalled()
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('partners_saved', expect.anything())
    expect(partnersService.getRecentPartners).toHaveBeenCalledWith(8)
  })

  it('search offers your followers only (never yourself or the locked friend), names are cleaned and counted once, × removes', async () => {
    followService.getFollowers.mockResolvedValue({
      data: [golfer('me', 'tiger'), golfer(SAM, 'sam', 'Sam Snead'), golfer(TAGGER.id, 'mike_t')],
      error: null,
    })
    const { onList } = await renderPending({ locked: TAGGER })
    const search = screen.getByRole('searchbox', { name: 'Search golfers who follow you' })
    fireEvent.focus(search)
    await waitFor(() => expect(followService.getFollowers).toHaveBeenCalledWith('me'))
    expect(followService.getFollowing).not.toHaveBeenCalled()

    fireEvent.change(search, { target: { value: 'mike_t' } })
    expect(await screen.findByText(/None of your followers match that/)).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'tig' } })
    expect(await screen.findByText(/None of your followers match that/)).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'snead' } })
    fireEvent.click(await screen.findByRole('button', { name: /@sam/ }))
    expect(search).toHaveValue('')
    expect(ids(lastList(onList))).toEqual([SAM])

    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '  Jake   Smith ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(ids(lastList(onList))).toEqual([SAM, 'Jake Smith'])
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: 'jake smith' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Jake Smith' }))
    expect(ids(lastList(onList))).toEqual([SAM])
    fireEvent.click(screen.getByRole('button', { name: 'Remove @sam' }))
    expect(lastList(onList)).toEqual([])
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  })

  it('the locked friend comes first, ticked and fixed, never in the list, and counts toward the 7', async () => {
    partnersService.getRecentPartners.mockResolvedValue({ data: [golfer(TAGGER.id, 'mike_t'), golfer(MIKE, 'mike')], error: null })
    const { onList } = await renderPending({
      locked: TAGGER,
      initial: ['A1', 'B2', 'C3', 'D4', 'E5'].map(nameRow),
    })
    const buttons = within(screen.getByRole('group', { name: 'Playing partners' })).getAllByRole('button')
    expect(buttons[0]).toHaveAccessibleName('@mike_t, added from their round')
    expect(buttons[0]).toHaveAttribute('title', '@mike_t, added from their round')
    expect(buttons[0]).toBeDisabled()
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
    // Only once (not again as a recent chip)
    expect(screen.queryByRole('button', { name: '@mike_t' })).not.toBeInTheDocument()

    // 5 names + the locked friend = 6: one more fills the group
    fireEvent.click(chip('@mike'))
    expect(ids(lastList(onList))).toEqual(['A1', 'B2', 'C3', 'D4', 'E5', MIKE])
    expect(screen.getByText(/7 is the most for one round/)).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add a friend/ })).not.toBeInTheDocument()
  })

  it('commitDraft (Save Round): a name left in the box is added like "Add" would, and the list is returned', async () => {
    const ref = createRef()
    const onList = jest.fn()
    render(<Form ref={ref} onList={onList} initial={[nameRow('Jake')]} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    // Nothing typed: the list as it is, no change
    let list
    act(() => { list = ref.current.commitDraft() })
    expect(ids(list)).toEqual(['Jake'])
    expect(onList).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByRole('textbox', { name: "Friend's name" }), { target: { value: '  Dave   Lee ' } })
    act(() => { list = ref.current.commitDraft() })
    expect(ids(list)).toEqual(['Jake', 'Dave Lee'])
    expect(ids(lastList(onList))).toEqual(['Jake', 'Dave Lee'])
    expect(screen.queryByRole('textbox', { name: "Friend's name" })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Dave Lee' })).toBeInTheDocument()
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
  })

  it('commitDraft: an email address or phone number in the box stops Save Round (null) and says why', async () => {
    const ref = createRef()
    const onList = jest.fn()
    render(<Form ref={ref} onList={onList} initial={[nameRow('Jake')]} />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    const box = screen.getByRole('textbox', { name: "Friend's name" })
    fireEvent.change(box, { target: { value: 'Dave 555 123 4567' } })
    let list
    act(() => { list = ref.current.commitDraft() })
    expect(list).toBeNull()
    expect(onList).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Just their name, please')
    expect(box).toHaveValue('Dave 555 123 4567')
    expect(box).toHaveFocus()
    // "Add" refuses it too
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onList).not.toHaveBeenCalled()
    // Fixed: the name goes
    fireEvent.change(box, { target: { value: 'Dave' } })
    act(() => { list = ref.current.commitDraft() })
    expect(ids(list)).toEqual(['Jake', 'Dave'])
  })

  it('shows the heading, search and "+ Add a friend" straight away; the recent chips fill in when they arrive', async () => {
    let answer
    partnersService.getRecentPartners.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    await renderPending()
    // Nothing jumps when the chips arrive late: the rest is there already
    expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search golfers who follow you' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Playing partners' })).not.toBeInTheDocument()
    await act(async () => { answer({ data: [golfer(MIKE, 'mike')], error: null }) })
    expect(chip('@mike')).toHaveAttribute('aria-pressed', 'false')
  })

  it('renders nothing when the database has no playing partners yet, and no chips after another error', async () => {
    partnersService.getRecentPartners.mockResolvedValue({ data: [], error: { missing: true, code: 'PGRST202' } })
    const { container, unmount } = await renderPending()
    expect(container).toBeEmptyDOMElement()
    unmount()

    partnersService.getRecentPartners.mockResolvedValue({ data: [], error: { code: '08006', message: 'offline' } })
    await renderPending()
    expect(screen.getByRole('heading', { name: /Who'd you play with\?/ })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Playing partners' })).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search golfers who follow you' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" })).toBeInTheDocument()
  })

  it('disabled: every control is off; notice: the extra line', async () => {
    await renderPending({ disabled: true, notice: "Played a week or more ago, so tagging won't notify anyone." })
    expect(chip('@mike')).toBeDisabled()
    expect(screen.getByRole('searchbox', { name: 'Search golfers who follow you' })).toBeDisabled()
    expect(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" })).toBeDisabled()
    expect(screen.getByText("Played a week or more ago, so tagging won't notify anyone.")).toBeInTheDocument()
  })
})

describe('the score form\'s picks on the post-round screen', () => {
  it('a failed save shows them on the list, not saved, with why and "Try again"; leaving tries once more', async () => {
    mockCurrent = [asRow(golfer(MIKE, 'mike'))]
    const picks = [asRow(golfer(JEN, 'jen')), nameRow('Jake')]
    const { ref } = await renderPicker({ retryPicks: picks, retryError: { code: '08006', message: 'offline' } })
    // mike (already on the round) first, then the picks
    expect(chip('@mike')).toHaveAttribute('aria-pressed', 'true')
    expect(chip('@jen')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Remove Jake' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't save who you played with. Try again.")
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    // Done / View round try once more on the way out
    expect(ref.current.needsSave()).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText(/✓ Saved/)
    expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [MIKE, JEN], names: ['Jake'] })
    expect(ref.current.needsSave()).toBe(false)
  })

  it('the database\'s own reason shows for a refused save', async () => {
    await renderPicker({
      retryPicks: [asRow(golfer(JEN, 'jen'))],
      retryError: { code: '22023', message: 'You can tag golfers you follow or who follow you. Follow jen to tag them.' },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Follow jen to tag them.')
  })

  it('picks already on the round (saved after all) need nothing', async () => {
    mockCurrent = [asRow(golfer(JEN, 'jen'))]
    const { ref } = await renderPicker({ retryPicks: [asRow(golfer(JEN, 'jen'))], retryError: { code: '08006' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(ref.current.needsSave()).toBe(false)
  })

  it('a save that worked says so straight away', async () => {
    mockCurrent = [asRow(golfer(MIKE, 'mike')), nameRow('Jake')]
    await renderPicker({ announceSaved: true })
    expect(screen.getByRole('status')).toHaveTextContent('✓ Saved. Tagged golfers can add their score from your round.')
    // Jake's link is there at once (here, before claim links: "Send Jake this round")
    expect(await screen.findByRole('button', { name: /Send Jake this round/ })).toBeInTheDocument()
  })

  it('takes them when it first reads the round (after waiting for the save)', async () => {
    mockCurrent = [asRow(golfer(MIKE, 'mike'))]
    const { rerender, ref } = await renderPicker({ ready: false })
    rerender(<PartnerPicker ref={ref} round={ROUND} ready announceSaved />)
    expect(await screen.findByText(/✓ Saved/)).toBeInTheDocument()
  })
})
