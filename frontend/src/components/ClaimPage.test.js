import { StrictMode } from 'react'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import ClaimPage, { resetClaimPageViewsForTests } from './ClaimPage'
import { claimService } from '../services/claimService'
import { trackEvent } from '../utils/track'
import {
  readPendingClaim, storePendingClaim, peekPendingClaimArmed, PENDING_CLAIM_DONE_EVENT, resetPendingClaimSettled,
} from '../utils/pendingClaim'
import { storePendingInvite, readPendingInvite } from '../utils/invite'
import { resetPendingClaimForTests } from './usePendingClaim'

// /c/:token, "Claim your round" (ClaimPage.js): every state of the page.

jest.mock('../services/claimService', () => ({
  ...jest.requireActual('../services/claimService'),
  claimService: { getPublicClaim: jest.fn(), claimSpot: jest.fn(), removeName: jest.fn() },
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))

let mockAuth = { user: null, signInWithGoogle: jest.fn() }
jest.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))

const TOKEN = 'k7fx9mqa2bcd'
const JAKE = '11111111-1111-4111-8111-111111111111'
const DAVE = '22222222-2222-4222-8222-222222222222'
const MIKES_ROUND = '33333333-3333-4333-8333-333333333333'

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

const groupClaim = (extra = {}) => ({
  status: 'ok',
  kind: 'group',
  mutual_follow: true,
  round: { code: 'UM6QVL', place: 'Rancho Park Golf Course', played_on: '2026-12-06', tee_name: 'Blue', holes: 18, score_min: 18, score_max: 200 },
  poster: { username: 'mike', name: 'mike', avatar_url: null, score: 84 },
  slots: [{ row_id: JAKE, name: 'Jake' }, { row_id: DAVE, name: 'Dave' }],
  claimed: ['sam_g'],
  viewer: null,
  ...extra,
})
const nameClaim = (extra = {}) => groupClaim({ kind: 'name', slots: [{ row_id: JAKE, name: 'Jake' }], claimed: [], ...extra })

// Where the router ended up, and the state it was given
function WhereAmI() {
  const location = useLocation()
  return (
    <div>
      <p data-testid="path">{location.pathname}{location.search}</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
    </div>
  )
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function renderPage(path = `/c/${TOKEN}`, { strict = false } = {}) {
  const tree = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/c/:token" element={<ClaimPage />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  await settle()
  return view
}

const typeScore = (value) => fireEvent.change(screen.getByLabelText('What did you shoot?'), { target: { value } })
const claimButton = () => screen.getByRole('button', { name: 'Claim my round' })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  resetClaimPageViewsForTests()
  resetPendingClaimForTests()
  resetPendingClaimSettled()
  mockAuth = { user: null, signInWithGoogle: jest.fn().mockResolvedValue({ error: null }) }
  claimService.getPublicClaim.mockResolvedValue({ data: groupClaim(), error: null })
  claimService.claimSpot.mockResolvedValue({ data: { status: 'claimed', round_id: MIKES_ROUND, new_account: true }, error: null })
  claimService.removeName.mockResolvedValue({ data: { status: 'removed' }, error: null })
  jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(SAFARI)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
  delete navigator.share
  delete navigator.clipboard
})

describe('loading and unavailable', () => {
  test('a spinner while the link is read, then the page; the open is counted once (even in StrictMode)', async () => {
    let finish
    claimService.getPublicClaim.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await renderPage(`/c/${TOKEN}`, { strict: true })
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    await act(async () => finish({ data: groupClaim(), error: null }))
    expect(screen.getByText('mike tagged you in this round. Which one are you?')).toBeInTheDocument()
    expect(claimService.getPublicClaim).toHaveBeenCalledTimes(1)
    expect(claimService.getPublicClaim).toHaveBeenCalledWith(TOKEN, { countOpen: true })
    expect(trackEvent).toHaveBeenCalledWith('claim_page_view', { kind: 'group' })
    expect(trackEvent.mock.calls.filter(([name]) => name === 'claim_page_view')).toHaveLength(1)
  })

  test('opened again in the same visit (signing in swaps the page\'s shell): not counted or noted twice', async () => {
    const { unmount } = await renderPage()
    unmount()
    mockAuth = { ...mockAuth, user: { id: 'me', created_at: '2026-01-01T00:00:00Z', user_metadata: {} } }
    await renderPage()
    expect(claimService.getPublicClaim.mock.calls).toEqual([[TOKEN, { countOpen: true }], [TOKEN, { countOpen: false }]])
    expect(trackEvent.mock.calls.filter(([name]) => name === 'claim_page_view')).toHaveLength(1)
  })

  test('a token that cannot be one: unavailable at once, without asking', async () => {
    await renderPage('/c/not-a-token')
    expect(screen.getByText("This link has expired or the round isn't available any more.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Dogleg' })).toHaveAttribute('href', '/')
    expect(claimService.getPublicClaim).not.toHaveBeenCalled()
  })

  test('an upper-case token works (links are lower case)', async () => {
    await renderPage(`/c/${TOKEN.toUpperCase()}`)
    expect(claimService.getPublicClaim).toHaveBeenCalledWith(TOKEN, { countOpen: true })
  })

  test.each([
    ['the database says unavailable', { data: { status: 'unavailable' }, error: null }],
    ['the SQL is not installed (PGRST202)', { data: null, error: { code: 'PGRST202', missing: true } }],
    ['a failed request', { data: null, error: { code: null, message: 'offline', missing: false } }],
    ['nobody left on the link', { data: groupClaim({ slots: [], claimed: [] }), error: null }],
  ])('unavailable when %s', async (_name, reply) => {
    claimService.getPublicClaim.mockResolvedValue(reply)
    await renderPage()
    expect(screen.getByText("This link has expired or the round isn't available any more.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Claim my round' })).not.toBeInTheDocument()
  })

  test('an unavailable page view is counted as such', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: { status: 'unavailable' }, error: null })
    await renderPage()
    expect(trackEvent).toHaveBeenCalledWith('claim_page_view', { kind: 'unavailable' })
  })
})

describe('signed out, group link', () => {
  test('the header, the poster row and the names to pick from', async () => {
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Sunday, Dec 6 · Rancho Park Golf Course' })).toBeInTheDocument()
    expect(screen.getByText('@mike · 84')).toBeInTheDocument()
    // A friend's invite like Mike's other links ("partner"), never "claim":
    // that channel means a real claim, and a sign-up from the round page
    // without claiming must not count as one on the claims scoreboard
    expect(screen.getByRole('link', { name: 'See the round' })).toHaveAttribute('href', '/rounds/UM6QVL?via=mike&ch=partner')
    expect(screen.getByText('mike tagged you in this round. Which one are you?')).toBeInTheDocument()
    const names = screen.getByRole('group', { name: 'Names on this round' })
    expect(within(names).getAllByRole('button').map((b) => b.textContent)).toEqual(['Jake', 'Dave'])
    expect(screen.getByText('@sam_g · Claimed')).toBeInTheDocument()
    // No score step until a name is picked
    expect(screen.queryByLabelText('What did you shoot?')).not.toBeInTheDocument()
  })

  test('no place and no score: those parts are left out', async () => {
    claimService.getPublicClaim.mockResolvedValue({
      data: groupClaim({ round: { ...groupClaim().round, place: null, tee_name: null }, poster: { username: 'mike', name: 'mike', avatar_url: null, score: null } }),
      error: null,
    })
    await renderPage()
    expect(screen.getByRole('heading', { name: 'Sunday, Dec 6' })).toBeInTheDocument()
    expect(screen.getByText('@mike')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    expect(screen.getByText("18 holes, from mike's round")).toBeInTheDocument()
  })

  test('picking a name opens the score step (names stay; picking another switches)', async () => {
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    expect(trackEvent).toHaveBeenCalledWith('claim_name_pick')
    expect(screen.getByRole('button', { name: 'Jake' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('What did you shoot?')).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByText("18 holes · Blue tees, from mike's round")).toBeInTheDocument()
    expect(screen.getByText('Free. You and mike will follow each other. Nothing posts until you tap Save Round.')).toBeInTheDocument()
    expect(screen.getByText(/mike typed your first name when tagging this round. That's all Dogleg has about you. Not you, or don't want to be on it\?/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Dave' }))
    expect(screen.getByRole('button', { name: 'Dave' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Jake' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('without mutual follow the line says so', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ mutual_follow: false }), error: null })
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    expect(screen.getByText("Free. You'll follow mike. Nothing posts until you tap Save Round.")).toBeInTheDocument()
  })

  test('a score out of range, or not a whole number, is refused', async () => {
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    for (const bad of ['', '17', '201', '0']) {
      typeScore(bad)
      fireEvent.click(claimButton())
      expect(screen.getByRole('alert')).toHaveTextContent('Enter a score between 18 and 200.')
    }
    // Letters never get into the box
    typeScore('9a1')
    expect(screen.getByLabelText('What did you shoot?')).toHaveValue('91')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(readPendingClaim()).toBeNull()
  })

  test('9 holes: 9 to 120', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ round: { ...groupClaim().round, holes: 9, score_min: 9, score_max: 120 } }), error: null })
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    expect(screen.getByText("9 holes · Blue tees, from mike's round")).toBeInTheDocument()
    typeScore('121')
    fireEvent.click(claimButton())
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a score between 9 and 120.')
  })
})

describe('the sign-up sheet', () => {
  const openSheet = async () => {
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    typeScore('91')
    fireEvent.click(claimButton())
    return screen.getByRole('dialog', { name: 'Save your round' })
  }

  test('saves the claim in this browser and offers Sign in first, then Google, then email', async () => {
    const sheet = await openSheet()
    expect(readPendingClaim()).toMatchObject({ token: TOKEN, rowId: JAKE, score: 91, poster: 'mike' })
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Already on Dogleg? Sign in', 'Continue with Google', 'Sign up with email', 'Not now',
    ])
    expect(claimService.claimSpot).not.toHaveBeenCalled()
  })

  test("keeps a pending invite, the golfer's own too (the claim holds it back only when it is applied)", async () => {
    storePendingInvite('Mike', { channel: 'partner', fromRound: true })
    await openSheet()
    expect(readPendingInvite()?.username).toBe('Mike')

    localStorage.clear()
    storePendingInvite('jen', { channel: 'profile' })
    fireEvent.click(screen.getByRole('button', { name: 'Sign up with email' }))
    // (the page moved on; the other invite is untouched)
    expect(readPendingInvite()?.username).toBe('jen')
  })

  test.each([
    ['Instagram', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75'],
    ['Facebook', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.40.97]'],
    ['Messenger', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MessengerForiOS'],
    ['TikTok', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 musical_ly_37.0.0'],
    ['WhatsApp', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 WhatsApp/24.20.71'],
  ])("no Google inside %s's browser", async (_app, ua) => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua)
    const sheet = await openSheet()
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Already on Dogleg? Sign in', 'Sign up with email', 'Not now',
    ])
    // A golfer whose account uses Google is told where it went
    expect(within(sheet).getByText('Signed up with Google? Open this page in Safari or Chrome (in most apps: tap ••• and choose Open in browser).')).toBeInTheDocument()
  })

  test('in a normal browser there is no such line', async () => {
    const sheet = await openSheet()
    expect(within(sheet).queryByText(/Signed up with Google\?/)).not.toBeInTheDocument()
  })

  // This sheet's Google button goes straight to Google and never passes the
  // sign-in screen. So the line that email sign-ups tick a box for (the
  // Terms, the Privacy Policy, "at least 13 years old") is shown here too.
  const GOOGLE_LINE = 'By continuing with Google, you confirm you are at least 13 years old and agree to the Terms of Service and Privacy Policy.'
  const googleLine = (sheet) => within(sheet).queryByText((_, element) => element.tagName === 'P' && element.textContent === GOOGLE_LINE)
  // a comes before b on the page
  const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  test('with the Google button comes the Terms, Privacy and age line: under the buttons, above "Not now", with both links', async () => {
    const sheet = await openSheet()
    const line = googleLine(sheet)
    expect(line).toBeInTheDocument()
    expect(follows(within(sheet).getByRole('button', { name: 'Sign up with email' }), line)).toBe(true)
    expect(follows(line, within(sheet).getByRole('button', { name: 'Not now' }))).toBe(true)
    expect(within(line).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms')
    expect(within(line).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy')
    // a plain line: nothing to tick
    expect(within(sheet).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  test('inside Instagram there is no Google button, so no Google line', async () => {
    jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.75')
    const sheet = await openSheet()
    expect(googleLine(sheet)).not.toBeInTheDocument()
  })

  test('Sign in goes to the sign-in form and comes back here', async () => {
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Already on Dogleg? Sign in' }))
    expect(trackEvent).toHaveBeenCalledWith('claim_signup_start', { method: 'signin' })
    expect(screen.getByTestId('path')).toHaveTextContent('/login')
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signin', from: `/c/${TOKEN}` })
    // Still saved for after signing in
    expect(readPendingClaim()).not.toBeNull()
  })

  test('Sign up with email goes to the sign-up form and comes back here', async () => {
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Sign up with email' }))
    expect(trackEvent).toHaveBeenCalledWith('claim_signup_start', { method: 'email' })
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ mode: 'signup', from: `/c/${TOKEN}` })
  })

  test('Google: marks this sign-in as the claim\'s and comes back to this page', async () => {
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await settle()
    expect(trackEvent).toHaveBeenCalledWith('claim_signup_start', { method: 'google' })
    expect(mockAuth.signInWithGoogle).toHaveBeenCalledTimes(1)
    expect(peekPendingClaimArmed()).toBe(readPendingClaim().savedAt)
    expect(sessionStorage.getItem('redirectAfterLogin')).toBe(`/c/${TOKEN}`)
  })

  // The sign-up funnel (utils/signupFunnel.js): this Google button never
  // opens the sign-in screen, so the sheet sends signup_submit itself, as
  // "Continue with Google" on the sign-up form does. The other two buttons
  // go to /login, which counts them there.
  test("Google sends the sign-up funnel's signup_submit (from claim), once, after claim_signup_start, never a name or token", async () => {
    await openSheet()
    trackEvent.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await settle()
    expect(trackEvent.mock.calls).toEqual([
      ['claim_signup_start', { method: 'google' }],
      ['signup_submit', { method: 'google', from: 'claim' }],
    ])
    expect(JSON.stringify(trackEvent.mock.calls)).not.toMatch(new RegExp(`Jake|mike|${TOKEN}`, 'i'))
  })

  test.each(['Already on Dogleg? Sign in', 'Sign up with email'])('%s sends no signup_submit here (the sign-in screen counts it)', async (name) => {
    await openSheet()
    fireEvent.click(screen.getByRole('button', { name }))
    expect(screen.getByTestId('path')).toHaveTextContent('/login')
    expect(trackEvent).not.toHaveBeenCalledWith('signup_submit', expect.anything())
  })

  test('Google failing: says why and unmarks the sign-in', async () => {
    mockAuth.signInWithGoogle.mockResolvedValue({ error: { message: 'Popup blocked' } })
    const sheet = await openSheet()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue with Google' }))
    await settle()
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Popup blocked')
    expect(peekPendingClaimArmed()).toBeNull()
  })

  test('closing the sheet forgets the saved claim (it is not kept for whoever signs in next)', async () => {
    await openSheet()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(readPendingClaim()).toBeNull()
  })

  test('"Not now" closes it the same way; the score stays in the box', async () => {
    const sheet = await openSheet()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(readPendingClaim()).toBeNull()
    expect(screen.getByLabelText('What did you shoot?')).toHaveValue('91')
  })

  test('storage that throws (private browsing): the sheet still opens', async () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    const sheet = await openSheet()
    expect(within(sheet).getByRole('button', { name: 'Already on Dogleg? Sign in' })).toBeInTheDocument()
  })
})

describe('signed out, one-name link', () => {
  beforeEach(() => {
    claimService.getPublicClaim.mockResolvedValue({ data: nameClaim(), error: null })
  })

  test('says hello by name and goes straight to the score', async () => {
    await renderPage()
    expect(trackEvent).toHaveBeenCalledWith('claim_page_view', { kind: 'name' })
    expect(screen.getByText('Jake, mike tagged you in this round.')).toBeInTheDocument()
    expect(screen.getByLabelText('What did you shoot?')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Names on this round' })).not.toBeInTheDocument()
  })

  test('already claimed: says by whom', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: nameClaim({ slots: [], claimed: ['jake_g'] }), error: null })
    await renderPage()
    expect(screen.getByText("@jake_g's round has been claimed.")).toBeInTheDocument()
    expect(screen.queryByLabelText('What did you shoot?')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove my name' })).not.toBeInTheDocument()
  })
})

describe('Remove my name', () => {
  beforeEach(() => {
    claimService.getPublicClaim.mockResolvedValue({ data: nameClaim(), error: null })
  })

  test('asks first; Cancel keeps it', async () => {
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Remove my name' }))
    const dialog = screen.getByRole('dialog', { name: 'Take “Jake” off mike\'s round?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(claimService.removeName).not.toHaveBeenCalled()
  })

  test('removes the name (no account needed) and forgets a claim saved for it', async () => {
    storePendingClaim({ token: TOKEN, rowId: JAKE, score: 91, poster: 'mike' })
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Remove my name' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove my name' }))
    await settle()
    expect(claimService.removeName).toHaveBeenCalledWith(TOKEN, JAKE)
    expect(screen.getByRole('status')).toHaveTextContent('Done. Your name is off this round.')
    expect(trackEvent).toHaveBeenCalledWith('claim_name_removed')
    expect(readPendingClaim()).toBeNull()
  })

  test('a link that cannot be used any more: unavailable', async () => {
    claimService.removeName.mockResolvedValue({ data: { status: 'unavailable' }, error: null })
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Remove my name' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove my name' }))
    await settle()
    expect(screen.getByText("This link has expired or the round isn't available any more.")).toBeInTheDocument()
  })
})

describe('signed in', () => {
  const ME = { id: 'u-jake', created_at: '2026-01-01T00:00:00Z' }

  beforeEach(() => {
    mockAuth = { user: ME, signInWithGoogle: jest.fn() }
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: false, on_round: false } }), error: null })
  })

  const claimAs = async (score = '91') => {
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    typeScore(score)
    fireEvent.click(claimButton())
    await settle()
  }

  test('claims at once and opens Add Round filled in with the score', async () => {
    await renderPage()
    await claimAs('91')
    expect(claimService.claimSpot).toHaveBeenCalledWith(TOKEN, JAKE)
    expect(trackEvent).toHaveBeenCalledWith('claim_done', { new_account: true })
    expect(screen.getByTestId('path').textContent).toBe(`/add?with=${MIKES_ROUND}&claim=1`)
    // The score travels in the page's history state, never the address
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({ claimScore: 91 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('"Saving…" while the claim is being saved', async () => {
    let finish
    claimService.claimSpot.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Jake' }))
    typeScore('91')
    fireEvent.click(claimButton())
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await act(async () => finish({ data: { status: 'daily_cap' }, error: null }))
  })

  test('daily cap', async () => {
    claimService.claimSpot.mockResolvedValue({ data: { status: 'daily_cap' }, error: null })
    await renderPage()
    await claimAs()
    expect(screen.getByText("You've claimed 5 rounds today. Try again tomorrow.")).toBeInTheDocument()
  })

  test('on the round already (found while claiming)', async () => {
    claimService.claimSpot.mockResolvedValue({ data: { status: 'on_round' }, error: null })
    await renderPage()
    await claimAs()
    expect(screen.getByText("You're already on this round.")).toBeInTheDocument()
  })

  test('already claimed meanwhile: the link is read again (not counted as another open)', async () => {
    claimService.claimSpot.mockResolvedValue({ data: { status: 'already_claimed', claimed_username: 'jake_g' }, error: null })
    await renderPage()
    claimService.getPublicClaim.mockResolvedValue({
      data: groupClaim({ slots: [{ row_id: DAVE, name: 'Dave' }], claimed: ['sam_g', 'jake_g'], viewer: { is_poster: false, on_round: false } }),
      error: null,
    })
    await claimAs()
    await settle()
    expect(claimService.getPublicClaim).toHaveBeenLastCalledWith(TOKEN, { countOpen: false })
    expect(screen.getByText('@jake_g · Claimed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Jake' })).not.toBeInTheDocument()
  })

  test('the poster (42501): the link is read again', async () => {
    claimService.claimSpot.mockResolvedValue({ data: null, error: { code: '42501', message: 'This is your own round', missing: false } })
    await renderPage()
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: true, on_round: false } }), error: null })
    await claimAs()
    await settle()
    expect(screen.getByText('This is the claim link for Jake and Dave. Send it to your group chat.')).toBeInTheDocument()
  })

  test('a banned account (42501, "can\'t claim"): says so instead of doing nothing', async () => {
    claimService.claimSpot.mockResolvedValue({ data: null, error: { code: '42501', message: "This account can't claim rounds", missing: false } })
    await renderPage()
    await claimAs()
    expect(screen.getByRole('alert')).toHaveTextContent("This account can't claim rounds")
    expect(claimService.getPublicClaim).toHaveBeenCalledTimes(1)
  })

  test('expired meanwhile (P0002): unavailable', async () => {
    claimService.claimSpot.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'x', missing: false } })
    await renderPage()
    await claimAs()
    expect(screen.getByText("This link has expired or the round isn't available any more.")).toBeInTheDocument()
  })

  test('a failed request: says so, and the button works again', async () => {
    claimService.claimSpot.mockResolvedValue({ data: null, error: { code: null, message: 'Failed to fetch', missing: false } })
    await renderPage()
    await claimAs()
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save your round. Check your connection and try again.")
    expect(claimButton()).toBeEnabled()
  })

  test('already on this round', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: false, on_round: true } }), error: null })
    await renderPage()
    expect(screen.getByText("You're already on this round.")).toBeInTheDocument()
    // ...and where to go next
    expect(screen.getByText('To log your score from it, tap See the round.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See the round' })).toBeInTheDocument()
    expect(screen.queryByLabelText('What did you shoot?')).not.toBeInTheDocument()
  })

  test('every name claimed (group link): just the claimed rows', async () => {
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ slots: [], claimed: ['jake_g', 'dave_9'], viewer: { is_poster: false, on_round: false } }), error: null })
    await renderPage()
    expect(screen.getByText('@jake_g · Claimed')).toBeInTheDocument()
    expect(screen.getByText('@dave_9 · Claimed')).toBeInTheDocument()
    expect(screen.queryByText(/Which one are you/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('What did you shoot?')).not.toBeInTheDocument()
  })

  describe('as the poster', () => {
    test('says who the link is for, and shares the link alone', async () => {
      claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: true, on_round: false } }), error: null })
      navigator.share = jest.fn().mockResolvedValue(undefined)
      await renderPage()
      expect(screen.getByText('This is the claim link for Jake and Dave. Send it to your group chat.')).toBeInTheDocument()
      expect(screen.queryByLabelText('What did you shoot?')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Remove my name' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    await settle()
      expect(navigator.share).toHaveBeenCalledTimes(1)
      expect(navigator.share.mock.calls[0][0]).toStrictEqual({ url: `${window.location.origin}/c/${TOKEN}` })
      expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'group', method: 'share' })
    })

    test("a name's own link is for that friend, not the group chat", async () => {
      claimService.getPublicClaim.mockResolvedValue({ data: nameClaim({ viewer: { is_poster: true, on_round: false } }), error: null })
      navigator.share = jest.fn().mockResolvedValue(undefined)
      await renderPage()
      expect(screen.getByText("This is Jake's own link. Send it to Jake.")).toBeInTheDocument()
      expect(screen.queryByText(/group chat/)).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Send Jake this link' }))
      await settle()
      expect(navigator.share.mock.calls[0][0]).toStrictEqual({ url: `${window.location.origin}/c/${TOKEN}` })
      expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'name', method: 'share' })
    })

    test('three names, and none left', async () => {
      claimService.getPublicClaim.mockResolvedValue({
        data: groupClaim({ slots: [{ row_id: JAKE, name: 'Jake' }, { row_id: DAVE, name: 'Dave' }, { row_id: MIKES_ROUND, name: 'Sam' }], viewer: { is_poster: true, on_round: false } }),
        error: null,
      })
      const { unmount } = await renderPage()
      expect(screen.getByText('This is the claim link for Jake, Dave and Sam. Send it to your group chat.')).toBeInTheDocument()
      unmount()
      claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ slots: [], viewer: { is_poster: true, on_round: false } }), error: null })
      await renderPage()
      // Nothing left to claim: who claimed, and no button to send it again
      expect(screen.getByText('Nothing left to claim on this link.')).toBeInTheDocument()
      expect(screen.getByText('@sam_g · Claimed')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Send to the group chat' })).not.toBeInTheDocument()
      expect(screen.queryByText(/Send it to your group chat/)).not.toBeInTheDocument()
    })

    test('no share sheet: the link is copied ("Link copied")', async () => {
      claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: true, on_round: false } }), error: null })
      const writeText = jest.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      await renderPage()
      fireEvent.click(screen.getByRole('button', { name: 'Send to the group chat' }))
    await settle()
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/c/${TOKEN}`)
      expect(screen.getByRole('status')).toHaveTextContent('Link copied')
      expect(trackEvent).toHaveBeenCalledWith('claim_link_share', { kind: 'group', method: 'copy' })
    })
  })

  test('a claim the app shell is saving for this link: "Saving your round…" until it is done', async () => {
    const newUser = { id: 'u-new', created_at: new Date(Date.now() + 60 * 1000).toISOString() }
    mockAuth = { user: newUser, signInWithGoogle: jest.fn() }
    storePendingClaim({ token: TOKEN, rowId: JAKE, score: 91, poster: 'mike' })
    await renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Saving your round…')
    expect(screen.queryByRole('button', { name: 'Claim my round' })).not.toBeInTheDocument()

    // Done (it didn't go through): the link is read again and shown
    claimService.getPublicClaim.mockResolvedValue({ data: groupClaim({ viewer: { is_poster: false, on_round: true } }), error: null })
    await act(async () => {
      window.dispatchEvent(new CustomEvent(PENDING_CLAIM_DONE_EVENT, { detail: { token: TOKEN, status: 'on_round' } }))
    })
    await settle()
    expect(claimService.getPublicClaim).toHaveBeenLastCalledWith(TOKEN, { countOpen: false })
    expect(screen.getByText("You're already on this round.")).toBeInTheDocument()
  })

  test('a done event for another link changes nothing', async () => {
    const newUser = { id: 'u-new', created_at: new Date(Date.now() + 60 * 1000).toISOString() }
    mockAuth = { user: newUser, signInWithGoogle: jest.fn() }
    storePendingClaim({ token: TOKEN, rowId: JAKE, score: 91, poster: 'mike' })
    await renderPage()
    await act(async () => {
      window.dispatchEvent(new CustomEvent(PENDING_CLAIM_DONE_EVENT, { detail: { token: 'abcdefghjkmn', status: 'claimed' } }))
    })
    expect(screen.getByRole('status')).toHaveTextContent('Saving your round…')
  })
})

test('signed in, the page reads the link again for the new golfer (the viewer changes)', async () => {
  const view = await renderPage()
  expect(claimService.getPublicClaim).toHaveBeenCalledTimes(1)
  mockAuth = { user: { id: 'u1' }, signInWithGoogle: jest.fn() }
  view.rerender(
    <MemoryRouter initialEntries={[`/c/${TOKEN}`]}>
      <Routes>
        <Route path="/c/:token" element={<ClaimPage />} />
      </Routes>
    </MemoryRouter>
  )
  await waitFor(() => expect(claimService.getPublicClaim).toHaveBeenCalledTimes(2))
})
