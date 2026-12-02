import { createRef } from 'react'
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
