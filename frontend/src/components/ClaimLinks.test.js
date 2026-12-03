import { createRef } from 'react'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import ClaimLinks from './ClaimLinks'
import PartnerPicker from './PartnerPicker'
import { claimService, claimsKnownInstalled } from '../services/claimService'
import { partnersService } from '../services/partnersService'
import { trackEvent } from '../utils/track'

// The claim links under "Who'd you play with?" (ClaimLinks.js) on their own,
// and inside the picker (PartnerPicker.js): every state, link-only shares,
// and reading them again after a save and when the golfer comes back.

jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { getMyClaimLinks: jest.fn(), claimsInstalled: jest.fn(async () => true) },
  claimsKnownInstalled: jest.fn(() => null),
}))
jest.mock('../services/partnersService', () => ({
  ...jest.requireActual('../services/partnersService'),
  partnersService: { getRoundPartners: jest.fn(), getRecentPartners: jest.fn(), setRoundPartners: jest.fn() },
}))
jest.mock('../services/followService', () => ({
  followService: { getFollowers: jest.fn(async () => ({ data: [] })) },
}))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { username: 'mike' } }),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

const R1 = '11111111-1111-4111-8111-111111111111'
const ROW_JAKE = '22222222-2222-4222-8222-222222222222'
const ROW_DAVE = '33333333-3333-4333-8333-333333333333'
const ROW_SAM = '44444444-4444-4444-8444-444444444444'
const SAM_ID = '55555555-5555-4555-8555-555555555555'
const GROUP = 'k7fx9mqa2bcd'
const JAKE_TOKEN = 'abcdefghjkmn'
const DAVE_TOKEN = 'pqrstuvwxyz2'
const SAM_TOKEN = '23456789abcd'

const ROUND = { id: R1, short_code: 'K7FX9M', course_name: 'South', club_name: 'Torrey Pines', is_private: false }
const nameRow = (name) => ({
  partner_id: null, username: null, full_name: null, avatar_url: null,
  partner_name: name, partner_round_id: null, partner_score: null,
})
const golferRow = (id, username) => ({
  partner_id: id, username, full_name: null, avatar_url: null, partner_name: null, partner_round_id: null, partner_score: null,
})

const links = (extra = {}) => ({
  eligible: true,
  reason: null,
  group_token: GROUP,
  group_opened: false,
  rows: [
    { row_id: ROW_JAKE, name: 'Jake', token: JAKE_TOKEN, opened: false, claimed_username: null, removed: false },
    { row_id: ROW_DAVE, name: 'Dave', token: DAVE_TOKEN, opened: true, claimed_username: null, removed: false },
  ],
  ...extra,
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const LEGACY = <p>legacy send buttons</p>

const renderLinks = async (props = {}) => {
  const view = render(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake'), nameRow('Dave')]} legacy={LEGACY} {...props} />)
  await settle()
  return view
}

const setVisibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  claimService.getMyClaimLinks.mockResolvedValue({ data: links(), error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.clipboard
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
})

describe('ClaimLinks states', () => {
  test("not known yet whether the SQL is in: today's buttons while loading (exactly as before)", async () => {
    claimService.getMyClaimLinks.mockReturnValue(new Promise(() => {}))
    render(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake')]} legacy={LEGACY} />)
    expect(screen.getByText('legacy send buttons')).toBeInTheDocument()
  })

  test('known to be in (a claim call already worked): nothing while loading', async () => {
    claimsKnownInstalled.mockReturnValue(true)
    claimService.getMyClaimLinks.mockReturnValue(new Promise(() => {}))
    const { container } = render(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake')]} legacy={LEGACY} />)
    expect(container).toBeEmptyDOMElement()
  })

  test('known to be missing: today\'s buttons straight away', async () => {
    claimsKnownInstalled.mockReturnValue(false)
    claimService.getMyClaimLinks.mockReturnValue(new Promise(() => {}))
    render(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake')]} legacy={LEGACY} />)
    expect(screen.getByText('legacy send buttons')).toBeInTheDocument()
  })

  test("before the SQL is in: today's buttons (the legacy element), unchanged", async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
    await renderLinks()
    expect(screen.getByText('legacy send buttons')).toBeInTheDocument()
    expect(screen.queryByText(/Send to the group chat/)).not.toBeInTheDocument()
  })

  test("a failed first read (offline, timeout) before anything worked: today's buttons, as before the SQL", async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: '57014', missing: false } })
    await renderLinks()
    expect(screen.getByText('legacy send buttons')).toBeInTheDocument()
  })

  test('a failed read once claim links are known to be in: nothing (tried again later)', async () => {
    claimsKnownInstalled.mockReturnValue(true)
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: '57014', missing: false } })
    const { container } = await renderLinks()
    expect(container).toBeEmptyDOMElement()
  })

  test('a failed read after links were shown keeps them', async () => {
    const view = await renderLinks()
    expect(screen.getByRole('button', { name: 'Send to the group chat' })).toBeInTheDocument()
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: '57014', missing: false } })
    view.rerender(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake'), nameRow('Dave')]} legacy={LEGACY} refreshKey={1} />)
    await settle()
    expect(screen.getByRole('button', { name: 'Send to the group chat' })).toBeInTheDocument()
    expect(screen.queryByText('legacy send buttons')).not.toBeInTheDocument()
  })

  test.each(['off', 'unavailable'])('claims %s: nothing', async (reason) => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason, group_token: null, group_opened: false, rows: [] }, error: null })
    const { container } = await renderLinks()
    expect(container).toBeEmptyDOMElement()
  })

  test('a private round', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason: 'private', group_token: null, group_opened: false, rows: [] }, error: null })
    await renderLinks()
    expect(screen.getByText("Private rounds can't be claimed. Names stay on your card.")).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  test('an old round', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason: 'old', group_token: null, group_opened: false, rows: [] }, error: null })
    await renderLinks()
    expect(screen.getByText('Claim links only work for rounds posted within a week of playing them, and they stop 30 days after the round.')).toBeInTheDocument()
  })

  test('private or old with no names on the round: nothing', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason: 'old', group_token: null, group_opened: false, rows: [] }, error: null })
    const { container } = await renderLinks({ savedNames: [] })
    expect(container).toBeEmptyDOMElement()
  })

  test('names to claim: the hint, the group button, a link per name, and their chips', async () => {
    await renderLinks()
    expect(screen.getByText("Jake and Dave aren't on Dogleg yet. Send them this round and they can claim their own score.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send to the group chat' })).toBeInTheDocument()
    expect(screen.getByText('Or send one person their own link')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Jake's link" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Dave's link" })).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Claim links' })
    const items = within(list).getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['JakeNot opened', 'DaveOpened'])
    expect(screen.queryByText('Group link opened')).not.toBeInTheDocument()
  })

  test('the group link opened: said once, and no name is marked opened (or not) because of it', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: links({ group_opened: true }), error: null })
    await renderLinks()
    expect(screen.getByText('Group link opened')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Claim links' })
    // Dave opened his own link; nobody can tell whether Jake saw the group one
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Jake', 'DaveOpened'])
    expect(screen.queryByText('Not opened')).not.toBeInTheDocument()
  })

  test('one name: "isn\'t"', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: links({ rows: [links().rows[0]] }), error: null })
    await renderLinks({ savedNames: [nameRow('Jake')] })
    expect(screen.getByText("Jake isn't on Dogleg yet. Send them this round and they can claim their own score.")).toBeInTheDocument()
  })

  test('three names', async () => {
    const rows = [...links().rows, { row_id: ROW_SAM, name: 'Sam', token: SAM_TOKEN, opened: false, claimed_username: null, removed: false }]
    claimService.getMyClaimLinks.mockResolvedValue({ data: links({ rows }), error: null })
    await renderLinks()
    expect(screen.getByText(/^Jake, Dave and Sam aren't on Dogleg yet\./)).toBeInTheDocument()
  })

  test('claimed and removed rows show their chips; nothing left to claim means no buttons', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({
      data: links({
        rows: [
          { row_id: ROW_JAKE, name: null, token: JAKE_TOKEN, opened: true, claimed_username: 'jake_g', removed: false },
          { row_id: null, name: 'dave', token: null, opened: true, claimed_username: null, removed: true },
        ],
      }),
      error: null,
    })
    await renderLinks({ savedNames: [] })
    expect(screen.getByText('Claimed by @jake_g')).toBeInTheDocument()
    // Anyone with the group link can take a name off: it never blames Dave
    expect(screen.getByText("Dave's name was removed from this round")).toBeInTheDocument()
    expect(screen.queryByText(/took their name off/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/aren't on Dogleg yet|isn't on Dogleg yet/)).not.toBeInTheDocument()
  })

  test('nothing at all on an eligible round: nothing', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: links({ rows: [] }), error: null })
    const { container } = await renderLinks({ savedNames: [] })
    expect(container).toBeEmptyDOMElement()
  })
})

describe('sharing: the link and nothing else', () => {
  test('the group button shares exactly { url } of the group link', async () => {
    navigator.share = jest.fn().mockResolvedValue(undefined)
    await renderLinks()
    fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    await settle()
    expect(navigator.share).toHaveBeenCalledTimes(1)
    expect(navigator.share.mock.calls[0][0]).toStrictEqual({ url: `${window.location.origin}/c/${GROUP}` })
    expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'group', method: 'share' })
  })

  test("a name's button shares that name's own link", async () => {
    navigator.share = jest.fn().mockResolvedValue(undefined)
    await renderLinks()
    fireEvent.click(screen.getByRole('button', { name: "Dave's link" }))
    await settle()
    expect(navigator.share.mock.calls[0][0]).toStrictEqual({ url: `${window.location.origin}/c/${DAVE_TOKEN}` })
    expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'name', method: 'share' })
  })

  test('no share sheet: the link is copied and "Link copied" shows for 2 seconds', async () => {
    jest.useFakeTimers()
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<ClaimLinks round={ROUND} savedNames={[nameRow('Jake'), nameRow('Dave')]} legacy={LEGACY} />)
    await act(async () => { await Promise.resolve() })
    fireEvent.click(screen.getByRole('button', { name: "Jake's link" }))
    await act(async () => { await Promise.resolve() })
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/c/${JAKE_TOKEN}`)
    expect(screen.getByRole('status')).toHaveTextContent('Link copied')
    expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'name', method: 'copy' })
    act(() => { jest.advanceTimersByTime(2000) })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  test('no clipboard either: the link is shown to copy by hand', async () => {
    await renderLinks()
    fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    await settle()
    expect(screen.getByLabelText('Copy this link')).toHaveValue(`${window.location.origin}/c/${GROUP}`)
    expect(trackEvent).not.toHaveBeenCalledWith('claim_link_share', expect.anything())
  })

  test('closing the share sheet does nothing; a second tap while it is open is ignored', async () => {
    let close
    navigator.share = jest.fn(() => new Promise((resolve, reject) => { close = () => reject(Object.assign(new Error('x'), { name: 'AbortError' })) }))
    await renderLinks()
    fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    expect(navigator.share).toHaveBeenCalledTimes(1)
    close()
    await settle()
    expect(trackEvent).not.toHaveBeenCalledWith('claim_link_share', expect.anything())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('inside the picker', () => {
  let mockCurrent
  const renderPicker = async () => {
    const ref = createRef()
    const view = render(<PartnerPicker ref={ref} round={ROUND} />)
    await settle()
    return { ...view, ref }
  }

  beforeEach(() => {
    mockCurrent = [nameRow('Jake'), nameRow('Dave')]
    partnersService.getRoundPartners.mockImplementation(async () => ({ data: { [R1]: mockCurrent }, error: null }))
    partnersService.getRecentPartners.mockResolvedValue({ data: [], error: null })
    partnersService.setRoundPartners.mockImplementation(async (roundId, { partnerIds, names }) => ({
      data: [...partnerIds.map((id) => golferRow(id, 'sam')), ...names.map(nameRow)],
      error: null,
    }))
  })

  test('saved names get claim links instead of "Send Jake this round" (and no canned message anywhere)', async () => {
    await renderPicker()
    expect(claimService.getMyClaimLinks).toHaveBeenCalledWith(R1)
    expect(screen.getByRole('button', { name: 'Send to the group chat' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Send Jake this round/ })).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/I logged our round/)
  })

  test('before the SQL is in: "Send Jake this round" exactly as before', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
    await renderPicker()
    expect(screen.getByRole('button', { name: /Send Jake this round/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Send Dave this round/ })).toBeInTheDocument()
  })

  test('no partners on the round: the links are not even asked for', async () => {
    mockCurrent = []
    await renderPicker()
    expect(claimService.getMyClaimLinks).not.toHaveBeenCalled()
  })

  test('the links are read again after a save', async () => {
    await renderPicker()
    expect(claimService.getMyClaimLinks).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByLabelText("Friend's name"), { target: { value: 'Sam' } })
    // Add saves at once (no second button)
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await settle()
    expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: ['Jake', 'Dave', 'Sam'] })
    expect(claimService.getMyClaimLinks).toHaveBeenCalledTimes(2)
  })

  test('back from the group chat: links and partners are read again (a claimed name becomes that golfer)', async () => {
    await renderPicker()
    expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(1)
    mockCurrent = [golferRow(SAM_ID, 'jake_g'), nameRow('Dave')]
    claimService.getMyClaimLinks.mockResolvedValue({
      data: links({ rows: [{ row_id: ROW_JAKE, name: null, token: JAKE_TOKEN, opened: true, claimed_username: 'jake_g', removed: false }, links().rows[1]] }),
      error: null,
    })
    setVisibility('hidden')
    setVisibility('visible')
    await settle()
    expect(claimService.getMyClaimLinks).toHaveBeenCalledTimes(2)
    expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Claimed by @jake_g')).toBeInTheDocument()
    // The claimed golfer is now a chip, so a later save keeps them
    expect(screen.getByRole('button', { name: 'Remove @jake_g' })).toBeInTheDocument()
  })

  test('after that re-read, the next save keeps the claimer (their id is sent, not the old name)', async () => {
    await renderPicker()
    mockCurrent = [golferRow(SAM_ID, 'jake_g'), nameRow('Dave')]
    setVisibility('visible')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByLabelText("Friend's name"), { target: { value: 'Tom' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await settle()
    expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [SAM_ID], names: ['Dave', 'Tom'] })
  })

  test('"that wasn\'t Jake": taking a claimer off and typing the name again says who was taken off', async () => {
    mockCurrent = [golferRow(SAM_ID, 'eve'), nameRow('Dave')]
    await renderPicker()
    fireEvent.click(screen.getByRole('button', { name: 'Remove @eve' }))
    fireEvent.click(screen.getByRole('button', { name: "+ Add a friend who's not on Dogleg" }))
    fireEvent.change(screen.getByLabelText("Friend's name"), { target: { value: 'Jake' } })
    // Taking eve off waited; adding Jake saves both in one go
    expect(partnersService.setRoundPartners).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await settle()
    expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: ['Dave', 'Jake'], droppedIds: [SAM_ID] })
  })

  test('once the database is known to have no claim links, nobody taken off is sent (as before)', async () => {
    claimsKnownInstalled.mockReturnValue(false)
    try {
      mockCurrent = [golferRow(SAM_ID, 'sam'), nameRow('Dave')]
      await renderPicker()
      fireEvent.click(screen.getByRole('button', { name: 'Remove @sam' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await settle()
      expect(partnersService.setRoundPartners).toHaveBeenCalledWith(R1, { partnerIds: [], names: ['Dave'] })
    } finally {
      claimsKnownInstalled.mockReturnValue(null)
    }
  })

  test('coming back while a save is on its way: no re-read (the save answers with the list)', async () => {
    let finishSave
    partnersService.setRoundPartners.mockImplementation(() => new Promise((resolve) => { finishSave = resolve }))
    const { ref } = await renderPicker()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dave' }))
    let saving
    act(() => { saving = ref.current.save() })
    setVisibility('visible')
    await settle()
    expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(1)
    await act(async () => {
      finishSave({ data: [nameRow('Jake')], error: null })
      await saving
    })
  })

  test('a change waiting to be saved is never overwritten by that re-read', async () => {
    await renderPicker()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dave' }))
    setVisibility('visible')
    await settle()
    expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Remove Dave' })).not.toBeInTheDocument()
  })

  test('before the SQL is in, coming back reads nothing again', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
    await renderPicker()
    setVisibility('visible')
    await settle()
    expect(claimService.getMyClaimLinks).toHaveBeenCalledTimes(1)
    expect(partnersService.getRoundPartners).toHaveBeenCalledTimes(1)
  })
})

// What the claim section tells the screen (onClaimState): the post-round
// screen's "Dave isn't on Dogleg yet: send their link ↓" only shows for
// 'links', so it never points at nothing
describe('onClaimState', () => {
  const lastState = (fn) => fn.mock.calls[fn.mock.calls.length - 1]

  test('links for the names still open (not claimed, not removed)', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({
      data: links({
        rows: [
          { row_id: ROW_JAKE, name: 'Jake', token: JAKE_TOKEN, opened: false, claimed_username: null, removed: false },
          { row_id: ROW_DAVE, name: 'Dave', token: DAVE_TOKEN, opened: false, claimed_username: null, removed: true },
          { row_id: ROW_SAM, name: 'Sam', token: SAM_TOKEN, opened: false, claimed_username: 'sam_g', removed: false },
        ],
      }),
      error: null,
    })
    const onClaimState = jest.fn()
    await renderLinks({ onClaimState })
    expect(lastState(onClaimState)).toEqual(['links', ['Jake']])
  })

  test.each(['off', 'unavailable', 'private', 'old'])('claims %s: none', async (reason) => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: { eligible: false, reason, group_token: null, group_opened: false, rows: [] }, error: null })
    const onClaimState = jest.fn()
    await renderLinks({ onClaimState })
    expect(lastState(onClaimState)).toEqual(['none', []])
    expect(onClaimState).not.toHaveBeenCalledWith('links', expect.anything())
  })

  test("before the SQL is in: legacy (today's buttons)", async () => {
    claimService.getMyClaimLinks.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
    const onClaimState = jest.fn()
    await renderLinks({ onClaimState })
    expect(lastState(onClaimState)).toEqual(['legacy', []])
  })

  test('nobody left to claim: none; and none when the section goes away', async () => {
    claimService.getMyClaimLinks.mockResolvedValue({
      data: links({ rows: [{ row_id: ROW_JAKE, name: 'Jake', token: JAKE_TOKEN, opened: true, claimed_username: 'jake_k', removed: false }] }),
      error: null,
    })
    const onClaimState = jest.fn()
    const { unmount } = await renderLinks({ onClaimState })
    expect(lastState(onClaimState)).toEqual(['none', []])
    claimService.getMyClaimLinks.mockResolvedValue({ data: links(), error: null })
    const second = jest.fn()
    unmount()
    const view = await renderLinks({ onClaimState: second })
    expect(lastState(second)).toEqual(['links', ['Jake', 'Dave']])
    view.unmount()
    expect(lastState(second)).toEqual(['none', []])
  })
})
