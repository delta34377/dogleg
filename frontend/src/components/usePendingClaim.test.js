import { StrictMode } from 'react'
import { render, screen, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import {
  applyPendingClaim, usePendingClaim, claimAddPath, claimAddState, pendingClaimNoticeText, isApplyingClaim, resetPendingClaimForTests,
} from './usePendingClaim'
import { claimService } from '../services/claimService'
import { trackEvent } from '../utils/track'
import {
  storePendingClaim, readPendingClaim, armPendingClaim, peekPendingClaimArmed, isSignupClaimDone,
  pendingClaimWaiting, resetPendingClaimSettled, PENDING_CLAIM_DONE_EVENT,
} from '../utils/pendingClaim'
import { storePendingInvite, readPendingInvite } from '../utils/invite'
import { applyPendingInvite } from './InvitePage'

// Claiming a spot saved before signing in, once the golfer has a username
// (usePendingClaim.js), then opening Add Round filled in.

jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { claimSpot: jest.fn(), claimSignupClaim: jest.fn(), forgetSignupClaim: jest.fn() },
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('./InvitePage', () => ({ applyPendingInvite: jest.fn() }))

const TOKEN = 'k7fx9mqa2bcd'
const ROW = '11111111-1111-4111-8111-111111111111'
const MIKES_ROUND = '22222222-2222-4222-8222-222222222222'
const NOW = Date.now()
const NEW_ACCOUNT = new Date(NOW + 60 * 1000).toISOString()
const OLD_ACCOUNT = '2026-01-01T00:00:00Z'

const claimed = (extra = {}) => ({
  data: { status: 'claimed', already: false, round_id: MIKES_ROUND, code: 'UM6QVL', poster: { username: 'mike', name: 'mike' }, new_account: true, referral: true, score: null, ...extra },
  error: null,
})

const saveClaim = (extra = {}) => storePendingClaim({ token: TOKEN, rowId: ROW, score: 91, poster: 'mike', ...extra }, NOW)

let doneEvents = []
const onDone = (event) => doneEvents.push(event.detail)

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  resetPendingClaimForTests()
  resetPendingClaimSettled()
  doneEvents = []
  window.addEventListener(PENDING_CLAIM_DONE_EVENT, onDone)
  claimService.claimSpot.mockResolvedValue(claimed())
  claimService.claimSignupClaim.mockResolvedValue({ data: { status: 'none', score: null }, error: null })
  claimService.forgetSignupClaim.mockResolvedValue({ error: null })
  applyPendingInvite.mockResolvedValue({ status: 'followed', username: 'Mike' })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  window.removeEventListener(PENDING_CLAIM_DONE_EVENT, onDone)
  jest.restoreAllMocks()
})

describe('applyPendingClaim', () => {
  test('waits (keeping everything) until there is a username', async () => {
    saveClaim()
    await expect(applyPendingClaim({ userId: 'u1', username: null, createdAt: NEW_ACCOUNT })).resolves.toEqual({ status: 'waiting' })
    expect(readPendingClaim()).not.toBeNull()
    expect(claimService.claimSpot).not.toHaveBeenCalled()
  })

  test('a new account made after the claim was saved: claimed, forgotten, announced', async () => {
    saveClaim()
    const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    expect(claimService.claimSpot).toHaveBeenCalledWith(TOKEN, ROW)
    expect(result).toEqual({ status: 'claimed', roundId: MIKES_ROUND, score: 91, newAccount: true, token: TOKEN })
    expect(readPendingClaim()).toBeNull()
    expect(doneEvents).toEqual([{ token: TOKEN, status: 'claimed' }])
  })

  test('an older account only when this tab marked the sign-in as the claim\'s', async () => {
    saveClaim()
    armPendingClaim(readPendingClaim())
    const result = await applyPendingClaim({ userId: 'u1', username: 'sam', createdAt: OLD_ACCOUNT })
    expect(result.status).toBe('claimed')
    expect(peekPendingClaimArmed()).toBeNull()
  })

  test('an older account that did not start from the claim (a shared computer): left alone', async () => {
    saveClaim()
    const result = await applyPendingClaim({ userId: 'u1', username: 'someone_else', createdAt: OLD_ACCOUNT })
    expect(result).toEqual({ status: 'none' })
    expect(claimService.claimSpot).not.toHaveBeenCalled()
    expect(readPendingClaim()).not.toBeNull()
  })

  test('an account someone else makes on that browser days later (Jake gave up at sign-in): left alone', async () => {
    saveClaim()
    const fiveDaysLater = new Date(NOW + 5 * 24 * 60 * 60 * 1000).toISOString()
    const result = await applyPendingClaim({ userId: 'u2', username: 'next_person', createdAt: fiveDaysLater })
    expect(result).toEqual({ status: 'none' })
    expect(claimService.claimSpot).not.toHaveBeenCalled()
    expect(pendingClaimWaiting({ id: 'u2', created_at: fiveDaysLater })).toBe(false)
  })

  test('an invite from the same golfer is dropped before anything waits (credited once, by the claim)', async () => {
    saveClaim()
    storePendingInvite('Mike', { channel: 'partner', fromRound: true })
    let finish
    claimService.claimSpot.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const running = applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    // Synchronously, before the claim call answers
    expect(readPendingInvite()).toBeNull()
    expect(readPendingClaim()).toBeNull()
    expect(isApplyingClaim(TOKEN)).toBe(true)
    finish(claimed())
    await running
    expect(isApplyingClaim(TOKEN)).toBe(false)
  })

  test.each([
    ['already_claimed', { data: { status: 'already_claimed' }, error: null }],
    ['unavailable', { data: null, error: { code: 'P0002', message: 'x', missing: false } }],
    ['a failed request', { data: null, error: { code: null, message: 'Failed to fetch', missing: false } }],
    ['the SQL not installed', { data: null, error: { code: 'PGRST202', message: 'x', missing: true } }],
  ])("a claim that doesn't go through (%s) puts the golfer's invite back, as it was saved", async (_name, reply) => {
    saveClaim()
    storePendingInvite('Mike', { channel: 'partner', now: NOW - 1000, fromRound: true })
    const before = readPendingInvite()
    claimService.claimSpot.mockResolvedValue(reply)
    const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    expect(result.inviteBack).toBe(true)
    expect(readPendingInvite()).toEqual(before)
  })

  test('a claim that goes through keeps the invite dropped (no "joined from your invite" too)', async () => {
    saveClaim()
    storePendingInvite('Mike', { channel: 'partner', fromRound: true })
    const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    expect(result.status).toBe('claimed')
    expect(result.inviteBack).toBeUndefined()
    expect(readPendingInvite()).toBeNull()
  })

  test('an invite from someone else is kept', async () => {
    saveClaim()
    storePendingInvite('jen', { channel: 'profile' })
    await applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    expect(readPendingInvite()?.username).toBe('jen')
  })

  test.each([
    ['already_claimed', { data: { status: 'already_claimed' }, error: null }, 'already_claimed'],
    ['on_round', { data: { status: 'on_round' }, error: null }, 'on_round'],
    ['daily_cap', { data: { status: 'daily_cap' }, error: null }, 'daily_cap'],
    ['P0002 (expired)', { data: null, error: { code: 'P0002', message: 'x', missing: false } }, 'unavailable'],
    ['42501 (own round: no note, the page shows the poster view)',
      { data: null, error: { code: '42501', message: 'This is your own round', missing: false } }, 'none'],
    ['42501 (a banned account)',
      { data: null, error: { code: '42501', message: "This account can't claim rounds", missing: false } }, 'banned'],
    ['42501 (signed out)', { data: null, error: { code: '42501', message: 'Sign in first', missing: false } }, 'unavailable'],
    ['a failed request', { data: null, error: { code: null, message: 'Failed to fetch', missing: false } }, 'error'],
    ['the SQL not installed', { data: null, error: { code: 'PGRST202', message: 'x', missing: true } }, 'none'],
  ])('%s', async (_name, reply, status) => {
    saveClaim()
    claimService.claimSpot.mockResolvedValue(reply)
    const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })
    expect(result.status).toBe(status)
    // Forgotten whatever happened, so it is never tried twice
    expect(readPendingClaim()).toBeNull()
    expect(doneEvents).toEqual([{ token: TOKEN, status }])
  })

  test('a claim that throws is an error, not a crash', async () => {
    saveClaim()
    claimService.claimSpot.mockRejectedValue(new Error('boom'))
    await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', createdAt: NEW_ACCOUNT })).resolves.toMatchObject({ status: 'error' })
  })

  test('the same claim in the sign-up details is marked dealt with and removed from them', async () => {
    saveClaim()
    const signupDetails = { pending_claim: { token: TOKEN, row_id: ROW, score: 91 } }
    await applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails, createdAt: NEW_ACCOUNT })
    expect(isSignupClaimDone('u1')).toBe(true)
    expect(claimService.forgetSignupClaim).toHaveBeenCalledTimes(1)
    expect(claimService.claimSignupClaim).not.toHaveBeenCalled()
  })

  describe('from the sign-up details (email confirmed in another browser)', () => {
    const signupDetails = { pending_claim: { token: TOKEN, row_id: ROW, score: 91 } }

    test('claimed by the database, with the score it kept', async () => {
      claimService.claimSignupClaim.mockResolvedValue(claimed({ score: 88 }))
      const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails, createdAt: OLD_ACCOUNT })
      expect(result).toEqual({ status: 'claimed', roundId: MIKES_ROUND, score: 88, newAccount: true, token: TOKEN })
      expect(isSignupClaimDone('u1')).toBe(true)
      expect(claimService.forgetSignupClaim).toHaveBeenCalledTimes(1)
      expect(doneEvents).toEqual([{ token: TOKEN, status: 'claimed' }])
    })

    test("the details' score when the database sends none", async () => {
      claimService.claimSignupClaim.mockResolvedValue(claimed({ score: null }))
      const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })
      expect(result.score).toBe(91)
    })

    test.each([
      ['none', 'none'], ['expired', 'expired'], ['unavailable', 'unavailable'],
      ['already_claimed', 'already_claimed'], ['on_round', 'on_round'], ['daily_cap', 'daily_cap'],
    ])('%s', async (status, expected) => {
      claimService.claimSignupClaim.mockResolvedValue({ data: { status, score: 91 }, error: null })
      const result = await applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })
      expect(result.status).toBe(expected)
      expect(isSignupClaimDone('u1')).toBe(true)
    })

    test('not installed yet: asked again next time (nothing marked)', async () => {
      claimService.claimSignupClaim.mockResolvedValue({ data: null, error: { code: 'PGRST202', missing: true } })
      await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })).resolves.toEqual({ status: 'none' })
      expect(isSignupClaimDone('u1')).toBe(false)
      expect(claimService.forgetSignupClaim).not.toHaveBeenCalled()
    })

    test('a refusal from the database is final; a failed request is tried again', async () => {
      claimService.claimSignupClaim.mockResolvedValueOnce({ data: null, error: { code: null, message: 'offline', missing: false } })
      await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })).resolves.toMatchObject({ status: 'error' })
      expect(isSignupClaimDone('u1')).toBe(false)
      claimService.claimSignupClaim.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'no', missing: false } })
      await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })).resolves.toMatchObject({ status: 'unavailable' })
      expect(isSignupClaimDone('u1')).toBe(true)
      await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })).resolves.toEqual({ status: 'none' })
      expect(claimService.claimSignupClaim).toHaveBeenCalledTimes(2)
    })

    test('one call at a time per golfer', async () => {
      let finish
      claimService.claimSignupClaim.mockReturnValue(new Promise((resolve) => { finish = resolve }))
      const a = applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })
      const b = applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails })
      finish(claimed())
      await Promise.all([a, b])
      expect(claimService.claimSignupClaim).toHaveBeenCalledTimes(1)
    })
  })

  test('nothing anywhere: none, and no call', async () => {
    await expect(applyPendingClaim({ userId: 'u1', username: 'jake_g', signupDetails: {} })).resolves.toEqual({ status: 'none' })
    expect(claimService.claimSpot).not.toHaveBeenCalled()
    expect(claimService.claimSignupClaim).not.toHaveBeenCalled()
  })
})

test('claimAddPath and the notices', () => {
  // The score never goes in the address (page views would carry it)
  expect(claimAddPath(MIKES_ROUND)).toBe(`/add?with=${MIKES_ROUND}&claim=1`)
  expect(claimAddState(91)).toEqual({ claimScore: 91 })
  expect(claimAddState(null)).toBeNull()
  expect(claimAddState(500)).toBeNull()
  expect(pendingClaimNoticeText('banned')).toBe("This account can't claim rounds.")
  expect(pendingClaimNoticeText('already_claimed')).toBe('That round has already been claimed.')
  expect(pendingClaimNoticeText('on_round')).toBe("You're already on this round.")
  expect(pendingClaimNoticeText('daily_cap')).toBe("You've claimed 5 rounds today. Try again tomorrow.")
  expect(pendingClaimNoticeText('unavailable')).toBe("This link has expired or the round isn't available any more.")
  expect(pendingClaimNoticeText('expired')).toBe("This link has expired or the round isn't available any more.")
  expect(pendingClaimNoticeText('error')).toBe("Couldn't save your round. Open the link again to try again.")
  expect(pendingClaimNoticeText('none')).toBe('')
})

describe('usePendingClaim (the app shell)', () => {
  function Shell({ user }) {
    const [notice, dismiss] = usePendingClaim(user.id, user.username, user.user_metadata, user.created_at)
    const location = useLocation()
    return (
      <div>
        <p data-testid="where">{location.pathname}{location.search}</p>
        <p data-testid="state">{JSON.stringify(location.state)}</p>
        {notice && <button type="button" onClick={dismiss}>{notice}</button>}
      </div>
    )
  }

  const renderShell = async (user, path = '/') => {
    const view = render(
      <StrictMode>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="*" element={<Shell user={user} />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    return view
  }

  test('claimed: opens Add Round filled in with the score (once, even in StrictMode)', async () => {
    saveClaim()
    const user = { id: 'u1', username: 'jake_g', created_at: NEW_ACCOUNT }
    await renderShell(user, `/c/${TOKEN}`)
    expect(screen.getByTestId('where').textContent).toBe(`/add?with=${MIKES_ROUND}&claim=1`)
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ claimScore: 91 })
    expect(claimService.claimSpot).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith('claim_done', { new_account: true })
    // Nothing waits for this golfer any more
    expect(pendingClaimWaiting({ id: 'u1', created_at: NEW_ACCOUNT })).toBe(false)
  })

  test("a claim that couldn't be made shows the note (and can be dismissed)", async () => {
    saveClaim()
    claimService.claimSpot.mockResolvedValue({ data: { status: 'daily_cap' }, error: null })
    const user = { id: 'u1', username: 'jake_g', created_at: NEW_ACCOUNT }
    await renderShell(user)
    const note = screen.getByRole('button', { name: "You've claimed 5 rounds today. Try again tomorrow." })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    act(() => note.click())
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  test("a claim that couldn't be made, with the golfer's invite held back: the invite is applied after all", async () => {
    saveClaim()
    storePendingInvite('Mike', { channel: 'partner' })
    claimService.claimSpot.mockResolvedValue({ data: { status: 'already_claimed' }, error: null })
    const user = { id: 'u1', username: 'jake_g', created_at: NEW_ACCOUNT, user_metadata: { a: 1 } }
    await renderShell(user)
    expect(screen.getByRole('button', { name: 'That round has already been claimed.' })).toBeInTheDocument()
    expect(applyPendingInvite).toHaveBeenCalledTimes(1)
    expect(applyPendingInvite).toHaveBeenCalledWith({ userId: 'u1', username: 'jake_g', signupDetails: { a: 1 }, createdAt: NEW_ACCOUNT })
  })

  test('a claim made: the held-back invite is never applied', async () => {
    saveClaim()
    storePendingInvite('Mike', { channel: 'partner' })
    await renderShell({ id: 'u1', username: 'jake_g', created_at: NEW_ACCOUNT })
    expect(applyPendingInvite).not.toHaveBeenCalled()
  })

  test('nothing saved: no note, no navigation', async () => {
    await renderShell({ id: 'u1', username: 'jake_g', created_at: NEW_ACCOUNT })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
