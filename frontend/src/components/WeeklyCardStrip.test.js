import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import WeeklyCardStrip from './WeeklyCardStrip'
import { GETTING_STARTED_EVENT } from './GettingStartedCard'
import { cardService } from '../services/cardService'
import { resetWeeklyStores } from '../services/weeklyStore'
import { trackEvent } from '../utils/track'
import { CARD_UPDATED_EVENT, MINUS, cardIntroKey, cardOpenKey, cardRevealKey } from '../utils/weeklyCard'

// The weekly card strip in its feed mode (collapsible, gated by Getting
// started; nothing draws it on the Feed now, but it still works). Its sheet
// mode, inside the "This week" sheet, is tested in WeeklySheet.test.js. The
// service is a fake (its own tests are in services/cardService.test.js);
// each test hands the strip a card, checked by the real
// normalizeWeeklyCard, and looks at what a golfer would see.
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }))
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), forgetCard: jest.fn() },
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// A stand-in for the share button: tapping it "shares" the invite link
jest.mock('./InviteButton', () => ({ label, onShared, channel }) => (
  <button type="button" data-channel={channel} onClick={() => onShared?.('copy')}>{label}</button>
))

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { normalizeWeeklyCard } = jest.requireActual('../services/cardService')
const M = MINUS
const DAY = 24 * 60 * 60 * 1000

// A local y-m-d `days` from today (the reveal runs on the browser's clock)
function ymd(days = 0) {
  const d = new Date(Date.now() + days * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const HOLE_KEYS = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']

// get_weekly_card's answer. marks: { tee: 'par', ... }
function rawCard({ marks = {}, n = {}, who = {}, winter = false, ...extra } = {}) {
  const holes = HOLE_KEYS.map((key) => ({ key, mark: marks[key] || null, n: n[key] ?? (marks[key] ? 1 : 0), who: who[key] || [] }))
  return {
    enabled: true,
    week_start: '2026-11-23',
    ends_at: new Date(Date.now() + 3 * DAY).toISOString(),
    tz: 'America/Los_Angeles',
    winter,
    rules: { sign_needed: winter ? 2 : 3, red_at: -4, lights_out_at: -6 },
    holes,
    thru: holes.filter((h) => h.mark).length,
    to_par: 0,
    signed: false,
    tier: null,
    last_week: null,
    friends_in_red: [],
    friends_in_red_count: 0,
    season: { year: 2026, signed: 0, red: 0, lights_out: 0, tags: [] },
    hints: { follows: 6, friend_round: null, new_golfer_rounds: [] },
    ...extra,
  }
}

const cardReply = (raw) => ({ data: normalizeWeeklyCard(raw), error: null })

// A red last week; the reveal shows until this card week's Thursday
function lastWeekRaw(weekStart, extra = {}) {
  return rawCard({
    week_start: weekStart,
    last_week: {
      week_start: '2026-11-23', thru: 5, to_par: -4, tier: 'red',
      holes: [
        { key: 'tee', mark: 'birdie' }, { key: 'gallery', mark: 'par' }, { key: 'answers', mark: 'eagle' },
        { key: 'welcome', mark: null }, { key: 'partners', mark: 'par' }, { key: 'friend', mark: 'ace' },
      ],
      news: { card_pr: true, new_tag: null, new_title: null },
    },
    friends_in_red: [{ user_id: 'u1', username: 'mike', to_par: -6, tier: 'lights_out' }],
    friends_in_red_count: 1,
    ...extra,
  })
}

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}{location.hash}</p>
}

function renderStrip(props = {}) {
  const tree = (p) => (
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="*" element={<><WeeklyCardStrip {...p} /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ...utils, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const stripHeading = () => screen.queryByRole('heading', { name: /Your weekly card/ })
const showButton = () => screen.getByRole('button', { name: 'Show your weekly card' })
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

function setNavigator(name, value) {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true })
}

beforeEach(() => {
  // (the shared copy of the card lives for the whole page: start each test afresh)
  resetWeeklyStores()
  mockAuth = { user: { id: 'me' }, profile: { id: 'me', username: 'mark' } }
  localStorage.clear()
  // Most tests are past the one-time intro
  localStorage.setItem(cardIntroKey('me'), '1')
  cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard()))
})

afterEach(() => {
  delete window.navigator.share
  delete window.navigator.clipboard
})

describe('when it renders nothing', () => {
  test('the database has no get_weekly_card: nothing, and it stops asking', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: true, message: 'missing' } })
    const { rerenderWith } = renderStrip({ refreshKey: 0 })
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1))
    await flush()
    expect(stripHeading()).not.toBeInTheDocument()

    rerenderWith({ refreshKey: 1 })
    await flush()
    expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
    expect(stripHeading()).not.toBeInTheDocument()
  })

  test('the feature is switched off', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: null })
    renderStrip()
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalled())
    await flush()
    expect(stripHeading()).not.toBeInTheDocument()
  })

  test('the first read fails', async () => {
    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'boom' } })
    renderStrip()
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalled())
    await flush()
    expect(stripHeading()).not.toBeInTheDocument()
  })

  test('the Getting started checklist is showing: one card at the top, and no read', async () => {
    mockAuth = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }
    renderStrip()
    await flush()
    expect(stripHeading()).not.toBeInTheDocument()
    expect(cardService.getWeeklyCard).not.toHaveBeenCalled()
  })

  test('the checklist hidden while the strip is on screen: it reads and shows at once', async () => {
    mockAuth = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }
    renderStrip()
    await flush()
    expect(cardService.getWeeklyCard).not.toHaveBeenCalled()

    // (what GettingStartedCard's × does: store it, then say so)
    act(() => {
      localStorage.setItem('dogleg_getting_started:me', 'dismissed')
      window.dispatchEvent(new CustomEvent(GETTING_STARTED_EVENT, { detail: { userId: 'me', state: 'dismissed' } }))
    })
    expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
    expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  })

  test('once the checklist is done, the strip shows', async () => {
    mockAuth = { user: { id: 'me', created_at: new Date(Date.now() - 2 * DAY).toISOString() }, profile: { id: 'me', username: 'mark' } }
    localStorage.setItem('dogleg_getting_started:me', 'done')
    renderStrip()
    expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
  })
})

describe('collapsed', () => {
  test('a new card: the title, the ending, the summary and six blank holes', async () => {
    renderStrip()
    const heading = await screen.findByRole('heading', { name: /Your weekly card/ })
    expect(heading).toHaveTextContent('⛳ Your weekly card · ends')
    expect(screen.getByText('New card · 6 holes, no bogeys')).toBeInTheDocument()
    expect(cardService.getWeeklyCard).toHaveBeenCalledWith({ remember: true })

    const marks = within(screen.getByRole('group', { name: "This week's holes" })).getAllByRole('img')
    expect(marks).toHaveLength(6)
    expect(marks[0]).toHaveAccessibleName('Hole 1, Tee It Up: blank')
    expect(marks[5]).toHaveAccessibleName('Hole 6, Bring a Friend: blank')
    // Collapsed by default: no rows
    expect(screen.queryByRole('list', { name: 'Your six holes' })).not.toBeInTheDocument()
    expect(showButton()).toHaveAttribute('aria-expanded', 'false')
  })

  test('the marks and each summary', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      marks: { tee: 'birdie', gallery: 'par', answers: 'birdie', welcome: 'par' },
      to_par: -2, signed: true, tier: 'signed',
    })))
    renderStrip()
    expect(await screen.findByText(`Signed · ${M}2 thru 4 · 2 more under for a red ring`)).toBeInTheDocument()
    const tee = screen.getByRole('img', { name: 'Hole 1, Tee It Up: birdie' })
    expect(tee).toHaveClass('text-red-600', 'border-red-500')
    expect(screen.getByRole('img', { name: 'Hole 2, Gallery: par' })).toHaveClass('text-gray-800', 'font-semibold')
    expect(screen.getByRole('img', { name: 'Hole 5, Playing Partners: blank' })).toHaveClass('text-gray-300')
  })

  test('the summary wraps to a second line instead of being cut off', async () => {
    // At 375px the summary has about 200px beside the six marks, and its
    // end is the nudge ("2 more under for a red ring"): it may take two
    // lines, never an ellipsis halfway through
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      marks: { tee: 'birdie', gallery: 'par', answers: 'birdie', welcome: 'par' },
      to_par: -2, signed: true, tier: 'signed',
    })))
    renderStrip()
    const summary = await screen.findByText(`Signed · ${M}2 thru 4 · 2 more under for a red ring`)
    expect(summary).toHaveClass('line-clamp-2')
    expect(summary).not.toHaveClass('truncate')
  })

  test.each([
    [{ marks: { tee: 'par', gallery: 'birdie' }, to_par: -1 }, `${M}1 thru 2 · 1 more hole signs it`],
    [{ marks: { tee: 'par' } }, 'E thru 1 · 2 more holes sign it'],
    [{ thru: 5, to_par: -4, signed: true, tier: 'red', marks: { tee: 'birdie', gallery: 'birdie', answers: 'eagle', partners: 'par', welcome: 'par' } },
      `In the red · ${M}4 thru 5 · 2 more for Lights out`],
    [{ thru: 6, to_par: -7, signed: true, tier: 'lights_out', marks: { tee: 'birdie', gallery: 'birdie', answers: 'eagle', welcome: 'birdie', partners: 'birdie', friend: 'ace' } },
      `Lights out ★ · ${M}7 thru 6`],
  ])('summary %#', async (raw, line) => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard(raw)))
    renderStrip()
    expect(await screen.findByText(line)).toBeInTheDocument()
  })

  test('an eagle and an ace are double circles, the ace in amber', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ marks: { answers: 'eagle', friend: 'ace' }, to_par: -4 })))
    renderStrip()
    expect(await screen.findByRole('img', { name: 'Hole 3, Back and Forth: eagle' })).toHaveClass('text-red-600', 'ring-1', 'ring-offset-1')
    expect(screen.getByRole('img', { name: 'Hole 6, Bring a Friend: hole-in-one' })).toHaveClass('text-amber-600', 'ring-amber-600')
  })

  test('the winter line', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ winter: true })))
    renderStrip()
    expect(await screen.findByText('❄️ Winter rules · 2 holes sign your card')).toBeInTheDocument()
  })
})

describe('expanded', () => {
  test('opening and closing is remembered for this golfer', async () => {
    const { unmount } = renderStrip()
    fireEvent.click(await screen.findByRole('button', { name: 'Show your weekly card' }))

    expect(screen.getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
    expect(localStorage.getItem(cardOpenKey('me'))).toBe('1')
    expect(trackEvent).toHaveBeenCalledWith('card_strip_toggle', { open: true })
    expect(screen.getByRole('button', { name: 'Hide your weekly card' })).toHaveAttribute('aria-expanded', 'true')

    // Back after a reload: still open
    unmount()
    renderStrip()
    expect(await screen.findByRole('list', { name: 'Your six holes' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hide your weekly card' }))
    expect(screen.queryByRole('list', { name: 'Your six holes' })).not.toBeInTheDocument()
    expect(localStorage.getItem(cardOpenKey('me'))).toBeNull()
    expect(trackEvent).toHaveBeenCalledWith('card_strip_toggle', { open: false })
  })

  test('six rows with the mark, the step and at most one button', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      marks: { tee: 'par', answers: 'par' },
      who: { answers: ['mike'] },
    })))
    renderStrip()
    const list = await screen.findByRole('list', { name: 'Your six holes' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(6)
    expect(rows[0]).toHaveTextContent('1 · Tee It Up · Par')
    expect(rows[0]).toHaveTextContent('Posted. A photo, or a round on another day, makes it a birdie.')
    expect(within(rows[0]).getByRole('link', { name: 'Add Round' })).toHaveAttribute('href', '/add')
    expect(rows[1]).toHaveTextContent('2 · Gallery · —')
    expect(rows[2]).toHaveTextContent('@mike answered you. 1 more golfer for a birdie.')
    expect(rows[2]).toHaveTextContent('Your answers score on their card.')
    expect(within(rows[2]).queryByRole('link')).not.toBeInTheDocument()
    // Partners are tagged when you post a round, so this goes to Add Round
    // (My Rounds has no way to tag anyone)
    expect(rows[4]).toHaveTextContent('Tag who you played with when you post a round.')
    expect(within(rows[4]).getByRole('link', { name: 'Add Round' })).toHaveAttribute('href', '/add')
    expect(within(rows[5]).getByRole('button', { name: 'Invite' })).toBeInTheDocument()
  })

  test('a button takes you there and is counted', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    renderStrip()
    const [teeButton, partnersButton] = await screen.findAllByRole('link', { name: 'Add Round' })
    fireEvent.click(teeButton)
    expect(screen.getByTestId('location')).toHaveTextContent('/add')
    expect(trackEvent).toHaveBeenCalledWith('card_hole_cta', { hole: 'tee' })
    fireEvent.click(partnersButton)
    expect(trackEvent).toHaveBeenCalledWith('card_hole_cta', { hole: 'partners' })
  })

  test('following nobody: Find golfers', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ hints: { follows: 0, friend_round: null, new_golfer_rounds: [] } })))
    renderStrip()
    expect(await screen.findByText('Follow a few golfers to play this hole.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Find golfers' })).toHaveAttribute('href', '/search-users')
  })

  test('the friend hole shares your invite', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    renderStrip()
    // (its invite link says it came from the card: ?ch=card)
    expect(await screen.findByRole('button', { name: 'Invite' })).toHaveAttribute('data-channel', 'card')
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
    expect(localStorage.getItem('dogleg_invite_shared:me')).toBe('1')
    expect(trackEvent).toHaveBeenCalledWith('card_hole_cta', { hole: 'friend' })
    expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'weekly_card' })
  })

  test('the footer: how it works, and the Card Book', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ season: { year: 2026, signed: 2, red: 0, tags: [] } })))
    renderStrip()
    fireEvent.click(await screen.findByRole('button', { name: 'How the card works' }))
    expect(trackEvent).toHaveBeenCalledWith('card_howto_open')
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByRole('heading', { name: 'How your weekly card works' })).toBeInTheDocument()
    expect(within(sheet).getByText('Eagles need company: only the three holes you play with someone else have them.')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Your Card Book' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/profile#card-book')
  })

  test('no signed card yet: no "Your Card Book" link (the profile has no Card Book to land on)', async () => {
    // The profile only draws the Card Book once there's a signed card
    // (CardBook, bookHasContent), so the link would land on nothing
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ marks: { tee: 'par' } })))
    renderStrip()
    expect(await screen.findByRole('button', { name: 'How the card works' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Your Card Book' })).not.toBeInTheDocument()
    expect(screen.queryByText(/0 cards/)).not.toBeInTheDocument()
  })

  test('a signed last week (e.g. from last season) is a Card Book too: the link shows', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    // (seen, so the strip shows rather than the Monday reveal)
    localStorage.setItem(cardRevealKey('me'), '2026-12-28')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      week_start: '2027-01-04',
      season: { year: 2027, signed: 0, red: 0, tags: [] },
      last_week: {
        week_start: '2026-12-28', thru: 3, to_par: -1, tier: 'signed',
        holes: HOLE_KEYS.map((key) => ({ key, mark: ['tee', 'gallery', 'answers'].includes(key) ? 'par' : null })),
        news: { card_pr: false, new_tag: null, new_title: null },
      },
    })))
    renderStrip()
    expect(await screen.findByRole('link', { name: 'Your Card Book' })).toHaveAttribute('href', '/profile#card-book')
  })

  test("the sheet's numbers are this week's rules, and it says comments need a few words", async () => {
    // The founder can tune red_at and the hole bars in dogleg_card_rules();
    // the sheet must then agree with the strip's summary
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({
      rules: { sign_needed: 3, sign_needed_winter: 2, red_at: -5, lights_out_at: -7, gallery_birdie: 2 },
    })))
    renderStrip()
    fireEvent.click(await screen.findByRole('button', { name: 'How the card works' }))
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByText(`Finish ${M}5 or better and you're in the red: a red ring on your avatar all next week. ${M}7 or better is Lights out, a gold ring.`)).toBeInTheDocument()
    expect(within(sheet).getByText("Play 3 holes to sign this week's card (fewer under winter rules, Dec–Feb).")).toBeInTheDocument()
    expect(within(sheet).getByText("comment on 1 friend's round (par), 2 friends (birdie).")).toBeInTheDocument()
    expect(within(sheet).getByText('Comments need a few words to count: "Nice shot" counts, "Nice!" on its own doesn\'t.')).toBeInTheDocument()
    expect(within(sheet).queryByText(/−4 or better/)).not.toBeInTheDocument()
  })

  test("the sheet in a winter week: this week's two holes", async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ winter: true })))
    renderStrip()
    fireEvent.click(await screen.findByRole('button', { name: 'How the card works' }))
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByText("Play 2 holes to sign this week's card (winter rules, Dec–Feb).")).toBeInTheDocument()
    expect(within(sheet).getByText(`Finish ${M}4 or better and you're in the red: a red ring on your avatar all next week. ${M}6 or better is Lights out, a gold ring.`)).toBeInTheDocument()
    expect(within(sheet).getByText("comment on 1 friend's round (par), 3 friends (birdie).")).toBeInTheDocument()
  })

  test('leaving the Feed (active goes false) closes the sheet and unlocks scrolling', async () => {
    localStorage.setItem(cardOpenKey('me'), '1')
    const { rerenderWith } = renderStrip({ active: true })
    fireEvent.click(await screen.findByRole('button', { name: 'How the card works' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')

    // (The app shell keeps the Feed mounted, just hidden, on other pages;
    // the sheet is a portal into <body>, so it would stay over them)
    rerenderWith({ active: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')

    // Back on the Feed: the strip is as it was, and the sheet opens again
    rerenderWith({ active: true })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'How the card works' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
  })
})

describe('the one-time intro', () => {
  test('the first time ever, it opens expanded with the intro line, then never again', async () => {
    localStorage.removeItem(cardIntroKey('me'))
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ season: { year: 2026, signed: 2, red: 0, tags: [] } })))
    const { unmount } = renderStrip()

    expect(await screen.findByText(
      'New: a weekly card for the social side of golf. Six holes, no bogeys. We scored your last few weeks: 2 cards signed.',
    )).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Your six holes' })).toBeInTheDocument()
    expect(localStorage.getItem(cardIntroKey('me'))).toBe('1')
    // (opening it for the intro isn't the golfer's choice, so it isn't saved)
    expect(localStorage.getItem(cardOpenKey('me'))).toBeNull()

    unmount()
    renderStrip()
    expect(await screen.findByText('New card · 6 holes, no bogeys')).toBeInTheDocument()
    expect(screen.queryByText(/New: a weekly card/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Your six holes' })).not.toBeInTheDocument()
  })

  test('closing the intro closes the strip', async () => {
    localStorage.removeItem(cardIntroKey('me'))
    renderStrip()
    fireEvent.click(await screen.findByRole('button', { name: 'Hide your weekly card' }))
    expect(screen.queryByText(/New: a weekly card/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Your six holes' })).not.toBeInTheDocument()
  })
})

describe('the Monday reveal', () => {
  test("last week's result, once per week, until it's dismissed", async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(lastWeekRaw(ymd(1))))
    const { unmount } = renderStrip()

    expect(await screen.findByRole('heading', { name: `🔴 Last week: ${M}4 thru 5, in the red. Your red ring is on all week.` })).toBeInTheDocument()
    expect(screen.getByText('New card PR')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '@mike' })).toHaveAttribute('href', '/profile/mike')
    expect(screen.getByText(/Also in the red:/)).toHaveTextContent(`Also in the red: @mike ${M}6 ★`)
    expect(within(screen.getByRole('group', { name: "Last week's holes" })).getByRole('img', { name: 'Hole 3, Back and Forth: eagle' })).toBeInTheDocument()
    expect(stripHeading()).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_shown', { tier: 'red' })

    fireEvent.click(screen.getByRole('button', { name: "Dismiss last week's card" }))
    expect(localStorage.getItem(cardRevealKey('me'))).toBe('2026-11-23')
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_dismiss')
    expect(screen.getByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()

    unmount()
    renderStrip()
    expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Dismiss last week's card" })).not.toBeInTheDocument()
  })

  test('gone from Thursday', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(lastWeekRaw(ymd(-14))))
    renderStrip()
    expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: "Dismiss last week's card" })).not.toBeInTheDocument()
  })

  test('an unsigned week gets no reveal', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ week_start: ymd(1), last_week: null })))
    renderStrip()
    expect(await screen.findByText('New card · 6 holes, no bogeys')).toBeInTheDocument()
  })

  test('no share sheet: Share my link copies the invite link alone, says Link copied, and keeps the reveal', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined)
    setNavigator('clipboard', { writeText })
    const reply = cardReply(lastWeekRaw(ymd(1)))
    cardService.getWeeklyCard.mockResolvedValue(reply)
    renderStrip()

    fireEvent.click(await screen.findByRole('button', { name: 'Share my link' }))
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument()
    // The link alone: no card text, squares or words written for the golfer
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toBe(`${window.location.origin}/join/mark?ch=card`)
    expect(trackEvent).toHaveBeenCalledWith('card_reveal_share', { tier: 'red' })
    expect(screen.getByRole('button', { name: "Dismiss last week's card" })).toBeInTheDocument()
  })

  test('the share sheet when there is one; closing it is fine', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' })
    const share = jest.fn().mockRejectedValue(abort)
    const writeText = jest.fn().mockResolvedValue(undefined)
    setNavigator('share', share)
    setNavigator('clipboard', { writeText })
    cardService.getWeeklyCard.mockResolvedValue(cardReply(lastWeekRaw(ymd(1))))
    renderStrip()

    fireEvent.click(await screen.findByRole('button', { name: 'Share my link' }))
    await flush()
    expect(share).toHaveBeenCalledTimes(1)
    expect(share.mock.calls[0][0]).toEqual({ url: `${window.location.origin}/join/mark?ch=card` })
    expect(writeText).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Share my link' })).toBeInTheDocument()
  })

  test('neither a share sheet nor a clipboard: no Share button', async () => {
    cardService.getWeeklyCard.mockResolvedValue(cardReply(lastWeekRaw(ymd(1))))
    renderStrip()
    expect(await screen.findByRole('button', { name: "Dismiss last week's card" })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share my link' })).not.toBeInTheDocument()
  })

  test('no username yet (so no invite link): no Share button', async () => {
    setNavigator('share', jest.fn().mockResolvedValue(undefined))
    mockAuth = { user: { id: 'me' }, profile: { id: 'me', username: null } }
    cardService.getWeeklyCard.mockResolvedValue(cardReply(lastWeekRaw(ymd(1))))
    renderStrip()
    expect(await screen.findByRole('button', { name: "Dismiss last week's card" })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share my link' })).not.toBeInTheDocument()
  })
})

describe('staying up to date', () => {
  test("'dogleg:card-updated' redraws the strip", async () => {
    renderStrip()
    expect(await screen.findByText('New card · 6 holes, no bogeys')).toBeInTheDocument()

    const next = normalizeWeeklyCard(rawCard({ marks: { gallery: 'par' } }))
    act(() => {
      window.dispatchEvent(new CustomEvent(CARD_UPDATED_EVENT, { detail: next }))
    })
    expect(screen.getByText('E thru 1 · 2 more holes sign it')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Hole 2, Gallery: par' })).toBeInTheDocument()
  })

  test('re-reads on every Feed refresh, and a failed refresh keeps the card on screen', async () => {
    const { rerenderWith } = renderStrip({ refreshKey: 0 })
    expect(await screen.findByText('New card · 6 holes, no bogeys')).toBeInTheDocument()

    cardService.getWeeklyCard.mockResolvedValue({ data: null, error: { missing: false, message: 'offline' } })
    rerenderWith({ refreshKey: 1 })
    await waitFor(() => expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(2))
    await flush()
    expect(screen.getByText('New card · 6 holes, no bogeys')).toBeInTheDocument()

    cardService.getWeeklyCard.mockResolvedValue(cardReply(rawCard({ marks: { tee: 'par' } })))
    rerenderWith({ refreshKey: 2 })
    expect(await screen.findByText('E thru 1 · 2 more holes sign it')).toBeInTheDocument()
  })

  test("a different golfer signing in never sees the last one's card", async () => {
    const { rerenderWith } = renderStrip()
    expect(await screen.findByText('New card · 6 holes, no bogeys')).toBeInTheDocument()

    let resolveNext
    cardService.getWeeklyCard.mockReturnValue(new Promise((resolve) => { resolveNext = resolve }))
    mockAuth = { user: { id: 'other' }, profile: { id: 'other', username: 'other' } }
    localStorage.setItem(cardIntroKey('other'), '1')
    rerenderWith({})
    expect(stripHeading()).not.toBeInTheDocument()
    expect(cardService.forgetCard).toHaveBeenCalled()

    await act(async () => resolveNext(cardReply(rawCard({ marks: { tee: 'birdie' }, to_par: -1 }))))
    expect(screen.getByText(`${M}1 thru 1 · 2 more holes sign it`)).toBeInTheDocument()
  })
})
