import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import GettingStartedCard, {
  GETTING_STARTED_EVENT,
  gettingStartedKey,
  inviteSharedKey,
  isNewAccount,
  markInviteShared,
} from './GettingStartedCard'
import WeeklyCardStrip from './WeeklyCardStrip'
import { supabase } from '../services/supabase'
import { growthService } from '../services/growthService'
import { cardService, normalizeWeeklyCard } from '../services/cardService'
import { cardIntroKey } from '../utils/weeklyCard'
import { trackEvent } from '../utils/track'

jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn() } }))
jest.mock('../services/growthService', () => ({ growthService: { getReferralStats: jest.fn() } }))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
// (only for the tests with the weekly card strip under the checklist)
jest.mock('../services/cardService', () => ({
  ...jest.requireActual('../services/cardService'),
  cardService: { getWeeklyCard: jest.fn(), forgetCard: jest.fn() },
}))
// A stand-in for the share button: tapping it "shares" the invite link
jest.mock('./InviteButton', () => ({ label, onShared, channel }) => (
  <button type="button" data-channel={channel} onClick={() => onShared?.('copy')}>{label}</button>
))

let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const DAY = 24 * 60 * 60 * 1000
const newUser = (daysOld = 2) => ({ id: 'me', created_at: new Date(Date.now() - daysOld * DAY).toISOString() })

// What the fake database answers
let db
// A fake Supabase query: chainable, resolves by table
function fakeQuery(table) {
  const calls = []
  const query = { calls }
  for (const name of ['select', 'eq', 'neq', 'not', 'in', 'order', 'limit']) {
    query[name] = (...args) => {
      calls.push([name, ...args])
      return query
    }
  }
  query.then = (resolve, reject) => {
    let reply
    if (table === 'follows') reply = { count: db.follows, error: null }
    else if (table === 'comments') reply = { data: db.comments, error: null }
    else if (table === 'rounds' && calls.some(([name]) => name === 'in')) reply = { count: db.friendRounds, error: null }
    else if (table === 'rounds') reply = { count: db.rounds, error: null }
    return Promise.resolve(reply).then(resolve, reject)
  }
  return query
}

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="path">{location.pathname}</p>
}

// feedHidden: the app shell is showing another page (the Feed stays mounted)
function renderCard(props = {}) {
  const tree = ({ feedHidden = false, ...p }) => (
    <MemoryRouter initialEntries={['/']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <div hidden={feedHidden}>
        <GettingStartedCard {...p} />
        {db.articles && <article>A friend's round</article>}
      </div>
      <Routes><Route path="*" element={<WhereAmI />} /></Routes>
    </MemoryRouter>
  )
  const utils = render(tree(props))
  return { ...utils, rerenderWith: (p) => utils.rerender(tree(p)) }
}

const title = () => screen.findByRole('heading', { name: /Getting started/ })
const stepLink = (name) => screen.getByRole('link', { name: new RegExp(name) })
const path = () => screen.getByTestId('path').textContent

beforeEach(() => {
  localStorage.clear()
  mockAuth = { user: newUser(), profile: { id: 'me', username: 'newbie', avatar_url: null } }
  db = { follows: 0, rounds: 0, comments: [], friendRounds: 0, referrals: 0, articles: false }
  supabase.from.mockImplementation(fakeQuery)
  growthService.getReferralStats.mockImplementation(async () => ({ data: { count: db.referrals, recent: [] }, error: null }))
})

test('only accounts under 30 days old see it', () => {
  const now = Date.now()
  expect(isNewAccount({ id: 'me', created_at: new Date(now - 29 * DAY).toISOString() }, now)).toBe(true)
  expect(isNewAccount({ id: 'me', created_at: new Date(now - 31 * DAY).toISOString() }, now)).toBe(false)
  expect(isNewAccount({ id: 'me' }, now)).toBe(false)
  expect(isNewAccount(null, now)).toBe(false)
})

test('an older account sees nothing and nothing is read', async () => {
  mockAuth = { ...mockAuth, user: newUser(45) }
  renderCard()
  expect(screen.queryByRole('heading', { name: /Getting started/ })).not.toBeInTheDocument()
  expect(supabase.from).not.toHaveBeenCalled()
  expect(growthService.getReferralStats).not.toHaveBeenCalled()
})

test('starts with the username ticked and shows progress', async () => {
  db.follows = 2
  renderCard()
  expect(await title()).toHaveTextContent('Getting started · 1 of 6')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
  expect(screen.getByText('Pick a username')).toHaveClass('line-through')
  // Part way to five follows
  expect(within(stepLink('Follow 5 golfers')).getByText('2/5')).toBeInTheDocument()
})

test('a profile photo, a round and five follows tick their steps', async () => {
  mockAuth = { ...mockAuth, profile: { ...mockAuth.profile, avatar_url: 'https://x/me.jpg' } }
  db.follows = 5
  db.rounds = 1
  renderCard()
  expect(await title()).toHaveTextContent('Getting started · 4 of 6')
  expect(screen.getByText('Add a profile photo')).toHaveClass('line-through')
  expect(screen.getByText('Follow 5 golfers')).toHaveClass('line-through')
  expect(screen.getByText('Post your first round')).toHaveClass('line-through')
  expect(screen.queryByRole('link', { name: /Post your first round/ })).not.toBeInTheDocument()
})

test('each open step links to where it gets done', async () => {
  renderCard()
  await title()
  expect(stepLink('Add a profile photo')).toHaveAttribute('href', '/profile')
  expect(stepLink('Follow 5 golfers')).toHaveAttribute('href', '/search-users')
  expect(stepLink('Post your first round')).toHaveAttribute('href', '/add')

  fireEvent.click(stepLink('Post your first round'))
  expect(path()).toBe('/add')
  expect(trackEvent).toHaveBeenCalledWith('getting_started_click', { step: 'round' })
})

test('"Comment on a friend\'s round" scrolls to the first round card', async () => {
  db.articles = true
  const scrollIntoView = jest.fn()
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView
  renderCard()
  await title()
  fireEvent.click(stepLink("Comment on a friend's round"))
  expect(scrollIntoView).toHaveBeenCalled()
  expect(path()).toBe('/')
  delete window.HTMLElement.prototype.scrollIntoView
})

test('"Comment on a friend\'s round" with no rounds to comment on goes to find golfers', async () => {
  renderCard()
  await title()
  fireEvent.click(stepLink("Comment on a friend's round"))
  expect(path()).toBe('/search-users')
})

test("a comment on someone else's round ticks that step", async () => {
  db.comments = [{ round_id: 'r1' }, { round_id: 'r1' }, { round_id: 'r2' }]
  db.friendRounds = 1
  renderCard()
  expect(await title()).toHaveTextContent('2 of 6')
  expect(screen.getByText("Comment on a friend's round")).toHaveClass('line-through')
  // The check asked only about rounds that aren't theirs
  const roundsCheck = supabase.from.mock.results
    .map((r) => r.value)
    .find((q) => q.calls.some(([name]) => name === 'in'))
  expect(roundsCheck.calls).toContainEqual(['in', 'id', ['r1', 'r2']])
  expect(roundsCheck.calls).toContainEqual(['neq', 'user_id', 'me'])
})

test('sharing the invite link ticks "Invite a friend" and is remembered', async () => {
  renderCard()
  await title()
  // (its invite link says it came from the Feed: ?ch=feed)
  expect(screen.getByRole('button', { name: 'Invite' })).toHaveAttribute('data-channel', 'feed')
  fireEvent.click(screen.getByRole('button', { name: 'Invite' }))
  expect(await title()).toHaveTextContent('2 of 6')
  expect(screen.getByText('Invite a friend')).toHaveClass('line-through')
  expect(localStorage.getItem(inviteSharedKey('me'))).toBe('1')
  expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'getting_started' })
})

test('a friend who joined from their invite ticks it too', async () => {
  db.referrals = 1
  renderCard()
  expect(await title()).toHaveTextContent('2 of 6')
  expect(screen.getByText('Invite a friend')).toHaveClass('line-through')
})

test('the × hides it for good on this browser', async () => {
  const { unmount } = renderCard()
  await title()
  fireEvent.click(screen.getByRole('button', { name: 'Hide getting started' }))
  expect(screen.queryByRole('heading', { name: /Getting started/ })).not.toBeInTheDocument()
  expect(localStorage.getItem(gettingStartedKey('me'))).toBe('dismissed')
  expect(trackEvent).toHaveBeenCalledWith('getting_started_dismiss', { done: 1 })

  unmount()
  supabase.from.mockClear()
  renderCard()
  expect(screen.queryByRole('heading', { name: /Getting started/ })).not.toBeInTheDocument()
  expect(supabase.from).not.toHaveBeenCalled()
})

describe('the weekly card strip under it (hidden while the checklist is up)', () => {
  const HOLES = ['tee', 'gallery', 'answers', 'welcome', 'partners', 'friend']
  const weeklyCard = () => ({
    data: normalizeWeeklyCard({
      enabled: true, week_start: '2026-11-23', ends_at: new Date(Date.now() + 3 * DAY).toISOString(), winter: false,
      holes: HOLES.map((key) => ({ key, mark: null, n: 0 })), thru: 0, to_par: 0, signed: false,
    }),
    error: null,
  })
  const stripHeading = () => screen.queryByRole('heading', { name: /Your weekly card/ })

  // The Feed draws the two one above the other and re-renders neither when
  // the checklist is hidden
  function renderBoth() {
    return render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <GettingStartedCard />
        <WeeklyCardStrip />
      </MemoryRouter>,
    )
  }

  beforeEach(() => {
    localStorage.setItem(cardIntroKey('me'), '1')
    cardService.getWeeklyCard.mockResolvedValue(weeklyCard())
  })

  test('the × shows the strip straight away', async () => {
    const heard = []
    const listen = (event) => heard.push(event.detail)
    window.addEventListener(GETTING_STARTED_EVENT, listen)
    try {
      renderBoth()
      await title()
      expect(stripHeading()).not.toBeInTheDocument()
      expect(cardService.getWeeklyCard).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Hide getting started' }))
      expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
      expect(cardService.getWeeklyCard).toHaveBeenCalledTimes(1)
      expect(heard).toEqual([{ userId: 'me', state: 'dismissed' }])
    } finally {
      window.removeEventListener(GETTING_STARTED_EVENT, listen)
    }
  })

  test('finishing every step shows it too, under "You\'re all set"', async () => {
    markInviteShared('me')
    mockAuth = { ...mockAuth, profile: { ...mockAuth.profile, avatar_url: 'https://x/me.jpg' } }
    Object.assign(db, { follows: 7, rounds: 2, comments: [{ round_id: 'r1' }], friendRounds: 1 })
    renderBoth()
    expect(await screen.findByText("You're all set 🎉")).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
  })

  test('a browser that blocks storage: the × still shows the strip', async () => {
    const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      renderBoth()
      await title()
      fireEvent.click(screen.getByRole('button', { name: 'Hide getting started' }))
      expect(await screen.findByRole('heading', { name: /Your weekly card/ })).toBeInTheDocument()
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })

  test("another account's checklist doesn't show this golfer's strip", async () => {
    renderBoth()
    await title()
    act(() => { window.dispatchEvent(new CustomEvent(GETTING_STARTED_EVENT, { detail: { userId: 'someone-else', state: 'dismissed' } })) })
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(stripHeading()).not.toBeInTheDocument()
    expect(cardService.getWeeklyCard).not.toHaveBeenCalled()
  })
})

test('a Feed refresh re-reads the progress', async () => {
  const { rerenderWith } = renderCard({ refreshKey: 0 })
  expect(await title()).toHaveTextContent('1 of 6')

  db.rounds = 1 // they posted a round on the Add Round page
  rerenderWith({ refreshKey: 1 })
  await waitFor(() => expect(screen.getByRole('heading', { name: /Getting started/ })).toHaveTextContent('2 of 6'))
})

test('a follow anywhere in the app re-reads the progress', async () => {
  renderCard()
  expect(await title()).toHaveTextContent('1 of 6')

  db.follows = 5
  act(() => { window.dispatchEvent(new CustomEvent('feedRefresh', { detail: { reason: 'follow', userId: 'g1', following: true } })) })
  await waitFor(() => expect(screen.getByRole('heading', { name: /Getting started/ })).toHaveTextContent('2 of 6'))
})

test("everything done: \"You're all set\" once, then gone", async () => {
  markInviteShared('me')
  mockAuth = { ...mockAuth, profile: { ...mockAuth.profile, avatar_url: 'https://x/me.jpg' } }
  Object.assign(db, { follows: 7, rounds: 2, comments: [{ round_id: 'r1' }], friendRounds: 1 })

  const { rerenderWith, unmount } = renderCard({ refreshKey: 0 })
  expect(await screen.findByText("You're all set 🎉")).toBeInTheDocument()
  expect(localStorage.getItem(gettingStartedKey('me'))).toBe('done')
  expect(trackEvent).toHaveBeenCalledWith('getting_started_complete')

  // The next Feed refresh hides it
  rerenderWith({ refreshKey: 1 })
  expect(screen.queryByText("You're all set 🎉")).not.toBeInTheDocument()

  // ...and it never comes back
  unmount()
  supabase.from.mockClear()
  renderCard({ refreshKey: 0 })
  expect(supabase.from).not.toHaveBeenCalled()
  expect(screen.queryByText("You're all set 🎉")).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /Getting started/ })).not.toBeInTheDocument()
})

test('"You\'re all set" reached while the Feed was hidden waits until it has been seen', async () => {
  markInviteShared('me')
  mockAuth = { ...mockAuth, profile: { ...mockAuth.profile, avatar_url: 'https://x/me.jpg' } }
  Object.assign(db, { follows: 7, rounds: 2, comments: [{ round_id: 'r1' }], friendRounds: 1 })

  const { rerenderWith } = renderCard({ refreshKey: 0, feedHidden: true })
  expect(await screen.findByText("You're all set 🎉")).toBeInTheDocument()

  // Back on the Feed: its catch-up refresh must not clear it straight away
  rerenderWith({ refreshKey: 1, feedHidden: false })
  expect(screen.getByText("You're all set 🎉")).toBeInTheDocument()

  // The refresh after that does
  rerenderWith({ refreshKey: 2, feedHidden: false })
  expect(screen.queryByText("You're all set 🎉")).not.toBeInTheDocument()
})

test('a count that fails to load just shows that step as not done', async () => {
  supabase.from.mockImplementation((table) => {
    const query = fakeQuery(table)
    if (table === 'follows') {
      query.then = (resolve) => Promise.resolve({ count: null, error: { message: 'offline' } }).then(resolve)
    }
    return query
  })
  growthService.getReferralStats.mockResolvedValue({ data: null, error: { message: 'missing', missing: true } })
  renderCard()
  expect(await title()).toHaveTextContent('1 of 6')
  expect(stepLink('Follow 5 golfers')).toBeInTheDocument()
})

test('blocked storage does not break it', async () => {
  const getItem = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  renderCard()
  await title()
  fireEvent.click(screen.getByRole('button', { name: 'Hide getting started' }))
  expect(screen.queryByRole('heading', { name: /Getting started/ })).not.toBeInTheDocument()
  getItem.mockRestore()
  setItem.mockRestore()
})
