import { Profiler } from 'react'
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import RecentRounds from './RecentRounds'
import { roundsService } from '../services/roundsService'
import { handicapService, isHandicapPageReady } from '../services/handicapService'
import { supabase } from '../services/supabase'
import { trackFirstRoundIfFirst } from '../utils/adsConversion'
import { trackEvent } from '../utils/track'
import { CARRY_KEY, addDays, latestRecentRoundDate } from '../utils/handicapRounds'
import { localDateString } from '../utils/scoreValidation'
import { recapYearFor } from '../services/recapService'

let mockIds = 0
jest.mock('../services/roundsService', () => ({
  roundsService: { saveRound: jest.fn() },
  createRoundId: () => `round-${++mockIds}`,
}))
jest.mock('../services/handicapService', () => ({
  handicapService: { searchCourses: jest.fn(), getCourseTees: jest.fn(), getEstimate: jest.fn() },
  isHandicapPageReady: jest.fn(),
}))
let mockRated = 3
let mockExisting = [] // the golfer's saved rounds, for the "already saved" check
let mockYearRounds = 0 // the golfer's rounds in the film's year (from=recap)
let mockYearAsked = [] // the years that count was asked for: [from, to]
jest.mock('../services/supabase', () => ({
  supabase: { auth: { updateUser: jest.fn() }, from: jest.fn() },
}))
jest.mock('../utils/adsConversion', () => ({ trackFirstRoundIfFirst: jest.fn() }))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const TORREY = { course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA', num_holes: 18, total_par: 72 }
const NINE = { course_id: 'c9', course_name: 'Little Nine', club_name: 'Little Nine', city: 'Mesa', state: 'AZ', num_holes: 9, total_par: 36 }
const TEES = {
  c1: [{ tee_id: 'w', tee_name: 'White', tee_color: 'White', rating: 71.5, slope: 130, par: 72, holes: 18 }],
  c9: [{ tee_id: 'n', tee_name: 'Red', tee_color: 'Red', rating: 35.8, slope: 128, par: 36, holes: 9 }],
}
const COURSES = { c1: TORREY, c9: NINE }

const today = localDateString()
const latest = latestRecentRoundDate()
const d = (n) => addDays(latest, -n) // n days before the latest allowed date

function WhereAmI() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}{location.state ? ` ${JSON.stringify(location.state)}` : ''}</p>
}

function renderPage(entry = '/recent-rounds', { before = [] } = {}) {
  return render(
    <MemoryRouter initialEntries={[...before, entry]} initialIndex={before.length} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/recent-rounds" element={<RecentRounds />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
}

const round = (n) => screen.getByRole('group', { name: new RegExp(`^Round ${n}`) })
const carried = [
  { c: 'c1', t: 'w', d: d(30), s: 92, h: 18 },
  { c: 'c9', t: 'n', d: d(60), s: 44, h: 9 },
  { c: 'c1', t: 'w', d: d(10), s: 88, h: 18 },
]

// Calculator rounds played in the last 8 days
const sixDaysAgo = { c: 'c1', t: 'w', d: addDays(latest, 3), s: 86, h: 18 }
const yesterday = { c: 'c1', t: 'w', d: addDays(today, -1), s: 90, h: 18 }
const nineToday = { c: 'c9', t: 'n', d: today, s: 41, h: 9 }
// A round as the account holds it (for the "already saved" check)
const inAccount = (r, extra = {}) => ({ course_id: r.c, played_at: r.d, total_score: r.s, ...extra })

// The grey note under the intro: with calculator rounds on the page, and without
const NOTE_WITH_CALCULATOR_ROUNDS = 'Rounds are saved by the date you played them. For a round from the last 8 days, golfers who follow you can get a notification, like any new round.'
const NOTE_WITHOUT = 'These are rounds from more than a week ago, saved by the date you played them, so nobody gets a notification. Played in the last 8 days? Post it with Add Round, like any new round.'

function newGolfer(metadata = {}) {
  return { id: 'me', created_at: new Date().toISOString(), user_metadata: metadata }
}

let profileIndex
beforeEach(() => {
  localStorage.clear()
  mockIds = 0
  mockRated = 3
  mockExisting = []
  mockYearRounds = 0
  mockYearAsked = []
  profileIndex = 12.3
  mockAuth = {
    user: newGolfer(),
    profile: { id: 'me', handicap_index: null },
    loadProfile: jest.fn(async () => { mockAuth = { ...mockAuth, profile: { id: 'me', handicap_index: profileIndex } } }),
  }
  isHandicapPageReady.mockResolvedValue(true)
  handicapService.getCourseTees.mockImplementation(async (id) => ({
    data: COURSES[id] ? { course: COURSES[id], tees: TEES[id] } : null, error: null,
  }))
  handicapService.searchCourses.mockResolvedValue({ data: [TORREY], error: null })
  roundsService.saveRound.mockImplementation(async (r) => ({
    data: { id: r.id, achievements: r.date.startsWith(d(60)) ? [{ type: 'first_round' }] : [] }, error: null,
  }))
  trackEvent.mockClear()
  trackFirstRoundIfFirst.mockClear()
  supabase.auth.updateUser.mockReset()
  supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null })
  // countRatedRounds: from('rounds').select(..., { count, head }).eq().not().or()
  // alreadySaved: from('rounds').select(...).eq().in().gte().or()
  // countRoundsInYear: from('rounds').select(..., { count, head }).eq().gte().lt().or()
  supabase.from.mockImplementation(() => {
    let listing = false
    let from = null
    let to = null
    const chain = {
      select: () => chain, eq: () => chain, not: () => chain,
      gte: (column, value) => { from = value; return chain },
      lt: (column, value) => { to = value; return chain },
      in: () => { listing = true; return chain },
      or: () => {
        if (to !== null) {
          mockYearAsked.push([from, to])
          return Promise.resolve({ count: mockYearRounds, error: null })
        }
        return Promise.resolve(listing ? { data: mockExisting, error: null } : { count: mockRated, error: null })
      },
    }
    return chain
  })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('opens with the rounds from the handicap calculator filled in, and saves nothing until Save', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  renderPage()
  expect(await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)).toBeInTheDocument()
  expect(within(round(1)).getByText('Torrey Pines · La Jolla, CA')).toBeInTheDocument()
  expect(within(round(1)).getByLabelText('Tees')).toHaveValue('w')
  expect(within(round(1)).getByLabelText('Date played')).toHaveValue(d(30))
  expect(within(round(1)).getByLabelText('Score')).toHaveValue('92')
  expect(within(round(2)).getByLabelText('Score (9 holes)')).toHaveValue('44')
  // with calculator rounds on the page, the date boxes go up to today
  expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', today)
  // ...and the grey note is the one about the notification, also when every
  // calculator round is older than 8 days (a round added by hand may not be)
  expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
  expect(screen.queryByText(/nobody gets a notification/)).not.toBeInTheDocument()
  // the courses and tees were looked up again, once per course
  expect(handicapService.getCourseTees).toHaveBeenCalledTimes(2)
  expect(roundsService.saveRound).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Save 3 rounds' })).toBeInTheDocument()
})

test('while the calculator rounds are being filled in, the grey note is already the one about the notification', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
  let answer
  handicapService.getCourseTees.mockImplementation(() => new Promise((resolve) => {
    answer = () => resolve({ data: { course: TORREY, tees: TEES.c1 }, error: null })
  }))
  renderPage()
  expect(await screen.findByText('Filling in your rounds...')).toBeInTheDocument()
  expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
  expect(screen.queryByText(/nobody gets a notification/)).not.toBeInTheDocument()
  await act(async () => { answer() })
  expect(await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)).toBeInTheDocument()
})

test('with calculator rounds waiting, the old grey note and a blank form are never on screen, not even for one screen update', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  const seen = [] // the page's text at every screen update
  render(
    <MemoryRouter initialEntries={['/recent-rounds']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Profiler id="page" onRender={() => { seen.push(document.body.textContent) }}>
        <Routes>
          <Route path="/recent-rounds" element={<RecentRounds />} />
        </Routes>
      </Profiler>
    </MemoryRouter>
  )
  await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)
  const forms = seen.filter((text) => text.includes('Add your recent rounds'))
  expect(forms.length).toBeGreaterThan(1)
  expect(forms.filter((text) => text.includes('nobody gets a notification'))).toEqual([])
  // each time the form was drawn it either said the rounds were being filled in, or showed them
  expect(forms.filter((text) => !text.includes('Filling in your rounds...') && !text.includes('are filled'))).toEqual([])
})

test('calculator rounds that are gone by the time the form is ready (cleared or saved in another tab): the form is not left waiting for them', async () => {
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: carried }))
  let pageReady
  isHandicapPageReady.mockImplementation(() => new Promise((resolve) => { pageReady = () => resolve(true) }))
  renderPage()
  expect(await screen.findByText('Loading...')).toBeInTheDocument()
  localStorage.removeItem(CARRY_KEY)
  await act(async () => { pageReady() })
  await screen.findByRole('group', { name: /^Round 1/ })
  expect(screen.queryByText('Filling in your rounds...')).not.toBeInTheDocument()
  expect(screen.getByText(NOTE_WITHOUT)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
})

test('tapping Save saves them oldest first, as normal total-only rounds, then shows the new handicap', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: carried }))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))

  expect(await screen.findByText('Your handicap index: 12.3')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  const saved = roundsService.saveRound.mock.calls.map(([r]) => r)
  expect(saved.map((r) => r.date)).toEqual([`${d(60)}T00:00:00`, `${d(30)}T00:00:00`, `${d(10)}T00:00:00`])
  expect(saved[0]).toEqual(expect.objectContaining({
    id: 'round-1', userId: 'me', course_id: 'c9', tee_id: 'n', total: 44, front9: 44, back9: null,
    holes: [], holesDeclared: 9, photo: null, comment: '', par: 36,
  }))
  expect(saved[1]).toEqual(expect.objectContaining({
    course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines', tee_id: 'w',
    total: 92, front9: null, holesDeclared: 18, par: 72,
    tee: { tee_id: 'w', tee_name: 'White', tee_color: 'White', slope: 130, course_rating: 71.5 },
  }))
  // Google Ads "first round", the same call as after any post (it fires once, for the first round)
  expect(trackFirstRoundIfFirst).toHaveBeenCalledTimes(3)
  expect(trackFirstRoundIfFirst).toHaveBeenCalledWith(expect.objectContaining({ achievements: [{ type: 'first_round' }] }), 'me')
  expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 3 })
  // both copies of the calculator rounds are gone
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
  expect(mockAuth.loadProfile).toHaveBeenCalledWith('me')

  fireEvent.click(screen.getByRole('button', { name: 'See my stats' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/stats')
})

test('no handicap yet: says how many more rated rounds, in the app\'s words', async () => {
  profileIndex = null
  mockRated = 2
  mockAuth.user = newGolfer({ handicap_rounds: carried.slice(0, 2) })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Save 2 rounds' }))
  expect(await screen.findByText('1 more rated round until your handicap index.')).toBeInTheDocument()
})

test('a typed round from the last 8 days is refused here: it goes in with Add Round', async () => {
  renderPage()
  const box = within(await screen.findByRole('group', { name: /^Round 1/ }))
  fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
  fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
  await waitFor(() => expect(box.getByLabelText('Tees')).toHaveValue('w'))
  fireEvent.change(box.getByLabelText('Date played'), { target: { value: today } })
  fireEvent.change(box.getByLabelText('Score'), { target: { value: '88' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(within(round(1)).getByRole('alert')).toHaveTextContent('Played in the last 8 days? Post it with Add Round instead.')
  expect(roundsService.saveRound).not.toHaveBeenCalled()
})

test('one tap on Save takes every calculator round, the one from the last 8 days too, and the same screen shows the handicap', async () => {
  const all = [carried[0], sixDaysAgo, carried[1]]
  mockAuth.user = newGolfer({ handicap_rounds: all })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
  renderPage()
  // all three are rows in the form; none is set apart for Add Round
  expect(await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)).toBeInTheDocument()
  expect(screen.getAllByRole('group')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: 'Post with Add Round' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: /from the last 8 days/ })).not.toBeInTheDocument()
  // the grey note says, before the tap, what a round from the last 8 days means
  expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
  expect(screen.queryByText(/nobody gets a notification/)).not.toBeInTheDocument()
  expect(within(round(2)).getByLabelText('Date played')).toHaveValue(sixDaysAgo.d)
  expect(within(round(2)).getByLabelText('Date played')).toHaveAttribute('max', today)
  expect(roundsService.saveRound).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
  expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
  // oldest first, the recent one last, as a normal total-only round
  expect(roundsService.saveRound.mock.calls.map(([r]) => r.date.slice(0, 10))).toEqual([d(60), d(30), sixDaysAgo.d])
  expect(roundsService.saveRound.mock.calls[2][0]).toEqual(expect.objectContaining({
    course_id: 'c1', tee_id: 'w', total: 86, front9: null, holesDeclared: 18, par: 72, date: `${sixDaysAgo.d}T00:00:00`,
  }))
  expect(trackFirstRoundIfFirst).toHaveBeenCalledTimes(3)
  expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 3 })
  // both copies of the calculator rounds are gone
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  // nothing more to post, and still on this page (nothing opened Add Round)
  expect(screen.queryByRole('button', { name: 'Post with Add Round' })).not.toBeInTheDocument()
  expect(screen.queryByTestId('where')).not.toBeInTheDocument()
})

test('carried rounds already in the account (same course, date and score) are left out, and out of both copies', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: carried }))
  mockExisting = [{ course_id: 'c1', played_at: `${d(30)}T00:00:00+00:00`, total_score: 92 }]
  renderPage()
  expect(await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)).toBeInTheDocument()
  expect(within(round(1)).getByLabelText('Score (9 holes)')).toHaveValue('44')
  expect(within(round(2)).getByLabelText('Score')).toHaveValue('88')
  expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([carried[1], carried[2]])
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: [carried[1], carried[2]] } })
  fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
  expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
  expect(roundsService.saveRound).toHaveBeenCalledTimes(2)
})

test('carried values are checked again: a tee no longer on the course has to be picked, junk is dropped', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: [{ c: 'c1', t: 'gone', d: d(5), s: 88, h: 18 }, { c: 'x', t: 'y', d: 'soon', s: 'lots' }] })
  renderPage()
  await screen.findByText(/Your 1 round from the handicap calculator is filled/)
  expect(within(round(1)).getByLabelText('Tees')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(within(round(1)).getByRole('alert')).toHaveTextContent('Pick the tees you played.')
  expect(roundsService.saveRound).not.toHaveBeenCalled()
})

test('typed by hand: pick a course and tees, and nothing is saved from an empty form', async () => {
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByText('Add at least one round.')).toBeInTheDocument()

  const box = within(round(1))
  fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
  fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
  // one set of tees: picked for you
  await waitFor(() => expect(box.getByLabelText('Tees')).toHaveValue('w'))
  fireEvent.change(box.getByLabelText('Date played'), { target: { value: d(3) } })
  fireEvent.change(box.getByLabelText('Score'), { target: { value: '9a1' } })
  expect(box.getByLabelText('Score')).toHaveValue('91') // digits only
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('heading', { name: '1 round saved' })).toBeInTheDocument()
  expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 1 })
  expect(supabase.auth.updateUser).not.toHaveBeenCalled() // nothing in the sign-up details to tidy
})

test('a lost connection part-way: the next Save tries only the rest, with the same round ids', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  let calls = 0
  roundsService.saveRound.mockImplementation(async (r) => {
    calls += 1
    if (calls === 2) return { data: null, error: new Error('network'), stage: 'round' }
    return { data: { id: r.id, achievements: [] }, error: null }
  })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
  expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
  expect(screen.getByText(/Round 2 · saved ✓/)).toBeInTheDocument() // the oldest (row 2) went in

  fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
  expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  const ids = roundsService.saveRound.mock.calls.map(([r]) => r.id)
  expect(ids).toEqual(['round-1', 'round-2', 'round-2', 'round-3'])
})

test('a save that stops part-way: the rounds already saved leave both copies at once, the rest stay', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: carried }))
  let calls = 0
  roundsService.saveRound.mockImplementation(async (r) => {
    calls += 1
    if (calls === 2) return { data: null, error: new Error('network'), stage: 'round' }
    return { data: { id: r.id, achievements: [] }, error: null }
  })
  const { unmount } = renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
  await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")
  // the nine (oldest) went in: a later visit must not offer it again
  expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([carried[0], carried[2]])
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: [carried[0], carried[2]] } })
  unmount()
})

test('Clear with a calculator round from the last 8 days: it is forgotten in both copies, and the old note and the 9-day limit are back', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: [sixDaysAgo] })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: [sixDaysAgo] }))
  renderPage()
  await screen.findByText(/Your 1 round from the handicap calculator is filled/)
  expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
  expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', today)
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
  expect(screen.queryByText(/from the handicap calculator/)).not.toBeInTheDocument()
  expect(screen.getByText(NOTE_WITHOUT)).toBeInTheDocument()
  expect(within(round(1)).getByLabelText('Date played')).toHaveValue('')
  expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', latest)
})

test('Clear forgets the calculator rounds (browser and sign-up details)', async () => {
  mockAuth.user = newGolfer({ handicap_rounds: carried })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: carried }))
  renderPage()
  await screen.findByText(/Your 3 rounds from the handicap calculator/)
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
  expect(within(round(1)).getByLabelText('Course')).toHaveValue('')
})

describe('one Save for every calculator round, whatever its date', () => {
  test('every calculator round is from the last 8 days (browser copy only, as after a Google sign-up): the form is full, and two rounds on one day are saved in the order typed', async () => {
    const sameDay = { c: 'c1', t: 'w', d: yesterday.d, s: 97, h: 18 }
    const all = [nineToday, yesterday, sixDaysAgo, sameDay]
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: all }))
    renderPage()
    expect(await screen.findByText(/Your 4 rounds from the handicap calculator are filled/)).toBeInTheDocument()
    expect(screen.getAllByRole('group')).toHaveLength(4)
    expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save 4 rounds' }))
    expect(await screen.findByRole('heading', { name: '4 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total]))
      .toEqual([[sixDaysAgo.d, 86], [yesterday.d, 90], [yesterday.d, 97], [today, 41]])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).not.toHaveBeenCalled() // no copy in the sign-up details
  })

  test('with calculator rounds on the page, a round added by hand dated today is accepted and saved in the same tap', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    fireEvent.click(screen.getByRole('button', { name: '+ Add another round' }))
    const box = within(round(3))
    expect(box.getByLabelText('Date played')).toHaveAttribute('max', today)
    fireEvent.change(box.getByLabelText('Date played'), { target: { value: today } })
    fireEvent.change(box.getByLabelText('Score'), { target: { value: '88' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.date.slice(0, 10))).toEqual([d(30), sixDaysAgo.d, today])
  })

  test('a date after today is still refused: "The date can\'t be in the future."', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], { ...sixDaysAgo, d: addDays(today, 1) }] })
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(within(round(2)).getByRole('alert')).toHaveTextContent("The date can't be in the future.")
    expect(roundsService.saveRound).not.toHaveBeenCalled()
  })

  test('the newest round fails: the older two stay saved, and the next tap sends only that round, with the same id', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    let calls = 0
    roundsService.saveRound.mockImplementation(async (r) => {
      calls += 1
      if (calls === 3) return { data: null, error: new Error('network'), stage: 'round' }
      return { data: { id: r.id, achievements: [] }, error: null }
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(within(round(2)).getByRole('alert')).toHaveTextContent(/Couldn't save this round/)
    expect(screen.queryByText(/Your handicap index/)).not.toBeInTheDocument()
    // in between, both copies hold only the round that didn't go through
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([sixDaysAgo])
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: [sixDaysAgo] } })

    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.id)).toEqual(['round-1', 'round-2', 'round-3', 'round-3'])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  })

  test('a second tap while saving sends nothing more: three rounds, three saves', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    renderPage()
    const button = await screen.findByRole('button', { name: 'Save 3 rounds' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(3)
  })

  test('two taps before the page has drawn the "Saving..." button: still three rounds, three saves', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    renderPage()
    const button = await screen.findByRole('button', { name: 'Save 3 rounds' })
    // both land while the button is still enabled, so only the check inside save() stops the second
    act(() => { button.click(); button.click() })
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(3)
  })

  test('the browser copy is newer than the copy in the sign-up details (the calculator used again while signed in): after the Save the whole sign-up copy is emptied', async () => {
    const old = { c: 'c1', t: 'w', d: d(20), s: 99, h: 18 }
    mockAuth.user = {
      id: 'me',
      created_at: new Date(Date.now() - 3600000).toISOString(),
      user_metadata: { handicap_rounds: [old, carried[0]] },
    }
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now(), rounds: [carried[0], sixDaysAgo] }))
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    // the browser's rounds were the ones saved
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total])).toEqual([[d(30), 92], [sixDaysAgo.d, 86]])
    // the older list in the sign-up details goes too, so its other round is not offered later
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('from the year film too: a calculator round from the last 8 days is saved with the rest, and the note says so', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    renderPage('/recent-rounds?from=recap')
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    expect(screen.getByText(NOTE_WITH_CALCULATOR_ROUNDS)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(2)
  })

  test('no calculator rounds: the grey note reads as before, and the date box still stops 9 days ago', async () => {
    renderPage()
    await screen.findByRole('group', { name: /^Round 1/ })
    expect(screen.getByText(NOTE_WITHOUT)).toBeInTheDocument()
    expect(screen.queryByText(NOTE_WITH_CALCULATOR_ROUNDS)).not.toBeInTheDocument()
    expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', latest)
  })

  test('every calculator round is already in the account: no green box, three blank rows, the old note and the 9-day limit', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [sixDaysAgo] })
    mockExisting = [inAccount(sixDaysAgo)]
    renderPage()
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } }))
    await waitFor(() => expect(screen.queryByText('Filling in your rounds...')).not.toBeInTheDocument())
    expect(screen.queryByText(/from the handicap calculator/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('group')).toHaveLength(3)
    expect(within(round(1)).getByLabelText('Course')).toHaveValue('')
    expect(screen.getByText(NOTE_WITHOUT)).toBeInTheDocument()
    expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', latest)
  })

  test('a calculator round whose course can no longer be found is a row that says "Pick the course.": nothing is saved, and the round is not lost', async () => {
    const all = [carried[0], { c: 'gone', t: 'w', d: sixDaysAgo.d, s: 86, h: 18 }]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(within(round(2)).getByRole('alert')).toHaveTextContent('Pick the course.')
    expect(roundsService.saveRound).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual(all) // still in the browser's copy
  })
})

describe('the same page left open in a second tab (the check at Save)', () => {
  // saveRound from now on: fails when which(n) says so for the n-th call
  const failWhen = (which) => {
    let calls = 0
    roundsService.saveRound.mockImplementation(async (r) => {
      calls += 1
      if (which(calls)) return { data: null, error: new Error('network'), stage: 'round' }
      return { data: { id: r.id, achievements: [] }, error: null }
    })
  }
  // Hold the next check at Save open. Returns { asked(), answer() }.
  const holdTheCheck = () => {
    const usual = supabase.from.getMockImplementation()
    let release = null
    supabase.from.mockImplementation(() => {
      const chain = usual()
      const count = chain.or
      const pickCourses = chain.in
      let listing = false
      chain.in = (...args) => { listing = true; return pickCourses(...args) }
      chain.or = (...args) => (listing
        ? new Promise((resolve) => { release = () => resolve({ data: mockExisting, error: null }) })
        : count(...args))
      return chain
    })
    return { asked: () => release !== null, answer: () => release() }
  }
  // saveRound from now on, with the account behind it: a round that goes in
  // is in the account under its own id (the same id sent twice is still one
  // round, as with the real one). what(n) for the n-th call: 'fails'
  // (nothing goes in), 'lost' (the round goes in, but the reply is lost),
  // anything else: saved.
  const saveToAccount = (what = () => 'saved') => {
    let calls = 0
    roundsService.saveRound.mockImplementation(async (r) => {
      calls += 1
      const outcome = what(calls)
      if (outcome === 'fails') return { data: null, error: new Error('network'), stage: 'round' }
      if (!mockExisting.some((x) => x.id === r.id)) {
        // (the database marks the first round in an empty account)
        const achievements = mockExisting.length === 0 ? [{ type: 'first_round' }] : []
        mockExisting = [...mockExisting, { id: r.id, course_id: r.course_id, played_at: r.date, total_score: r.total, achievements }]
      }
      if (outcome === 'lost') return { data: null, error: new Error('network'), stage: 'round' }
      return { data: { id: r.id, achievements: mockExisting.find((x) => x.id === r.id).achievements }, error: null }
    })
  }
  // How many rounds in the account read like r (course, date played, score)
  const inAccountTimes = (r) => mockExisting.filter((x) => x.course_id === r.c
    && String(x.played_at).slice(0, 10) === r.d && x.total_score === r.s).length
  // Count the checks at Save from now on (each asks for the list of saved
  // rounds). Returns a function that gives the count so far.
  const countChecks = () => {
    const usual = supabase.from.getMockImplementation()
    let checks = 0
    supabase.from.mockImplementation(() => {
      const chain = usual()
      const pickCourses = chain.in
      chain.in = (...args) => { checks += 1; return pickCourses(...args) }
      return chain
    })
    return () => checks
  }
  // From now on the list of saved rounds can't be read (the count of rated
  // rounds still can). Returns a function that gives how often it was asked.
  const checkCannotBeRead = () => {
    const usual = supabase.from.getMockImplementation()
    let asked = 0
    supabase.from.mockImplementation(() => {
      const chain = usual()
      const answer = chain.or
      const pickCourses = chain.in
      let listing = false
      chain.in = (...args) => { listing = true; return pickCourses(...args) }
      chain.or = (...args) => {
        if (!listing) return answer(...args)
        asked += 1
        return Promise.resolve({ data: null, error: { message: 'offline' } })
      }
      return chain
    })
    return () => asked
  }
  // The recent_rounds_saved events sent so far
  const savedEvents = () => trackEvent.mock.calls.filter(([name]) => name === 'recent_rounds_saved')

  test('the other tab saved all three: tapping Save here sends nothing again, and the handicap shows', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    renderPage()
    expect(await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)).toBeInTheDocument()
    // meanwhile the other tab saved them: the rounds are in the account, and both copies are emptied
    localStorage.removeItem(CARRY_KEY)
    mockAuth = { ...mockAuth, user: newGolfer({ handicap_rounds: null }) }
    mockExisting = all.map((r) => inAccount(r, { id: `other-tab-${r.d}` }))

    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
    expect(roundsService.saveRound).not.toHaveBeenCalled()
    expect(trackFirstRoundIfFirst).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recent_rounds_saved', expect.anything())
    expect(screen.queryByText(/Worked out from all your rounds/)).not.toBeInTheDocument()
  })

  test('the other tab saved two of the three: only the third is sent, and only it is counted', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    renderPage()
    await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)
    mockExisting = [inAccount(carried[1]), inAccount(carried[0])]

    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total])).toEqual([[sixDaysAgo.d, 86]])
    expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 1 })
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('two found already saved and the third fails: both copies hold only the third', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    failWhen(() => true)
    renderPage()
    await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)
    mockExisting = [inAccount(carried[1], { id: 'other-tab-1' }), inAccount(carried[0], { id: 'other-tab-2' })]

    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()
    // the two found in the account are done with, though the Save stopped
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([sixDaysAgo])
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: [sixDaysAgo] } })
  })

  test('two found already saved and the third fails here, then the other tab saves it: the next tap here asks again and sends nothing', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    failWhen(() => true)
    renderPage()
    await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)
    mockExisting = [inAccount(carried[1], { id: 'other-tab-1' }), inAccount(carried[0], { id: 'other-tab-2' })]
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(1) // the third, refused

    // the other tab saves the third round too
    mockExisting = [...mockExisting, inAccount(sixDaysAgo, { id: 'other-tab-3' })]
    failWhen(() => false)
    supabase.from.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    // a calculator round was still to send, so it asked the account again
    expect(supabase.from).toHaveBeenCalledTimes(2) // the check, and the count of rated rounds
    expect(roundsService.saveRound).toHaveBeenCalledTimes(1) // nothing more was sent
    expect(trackEvent).not.toHaveBeenCalledWith('recent_rounds_saved', expect.anything())
  })

  test('two rows that read the same, the other tab saved one, the second fails here: it stays in both copies, and a later tap still sends it', async () => {
    const twin = { ...sixDaysAgo }
    const all = [carried[0], sixDaysAgo, twin]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    failWhen(() => true)
    renderPage()
    await screen.findByText(/Your 3 rounds from the handicap calculator are filled/)
    mockExisting = [inAccount(carried[0], { id: 'other-tab-1' }), inAccount(sixDaysAgo, { id: 'other-tab-2' })]
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(1)

    // it fails a second time: the row counted on the first tap is not counted again
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(2))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([twin])
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: [twin] } })

    failWhen(() => false)
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    // the account holds one of the two: the row counted before keeps it, the other goes in
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total, r.id]))
      .toEqual([[sixDaysAgo.d, 86, 'round-1'], [sixDaysAgo.d, 86, 'round-1'], [sixDaysAgo.d, 86, 'round-1']])
    expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 1 })
  })

  test('a row that failed is changed to read like a row found already saved: it is still sent', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [sixDaysAgo, carried[0]] })
    failWhen(() => true)
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    mockExisting = [inAccount(carried[0], { id: 'other-tab-1' })]
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()

    // round 1 (not saved) now reads like round 2 (found in the account): the same course, date and score
    fireEvent.change(within(round(1)).getByLabelText('Date played'), { target: { value: carried[0].d } })
    fireEvent.change(within(round(1)).getByLabelText('Score'), { target: { value: String(carried[0].s) } })
    failWhen(() => false)
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    // the account holds one such round and the form has two: the one counted before keeps it
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total]))
      .toEqual([[sixDaysAgo.d, 86], [carried[0].d, 92]])
  })

  test('the golfer leaves while the check at Save is being read: nothing is sent, and the rounds are still waiting', async () => {
    const all = [carried[0], sixDaysAgo]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    const { unmount } = renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    const check = holdTheCheck()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    await waitFor(() => expect(check.asked()).toBe(true))
    unmount()
    await act(async () => { check.answer() })
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(roundsService.saveRound).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual(all)
  })

  test('Clear cannot be tapped while saving', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    expect(screen.getByRole('button', { name: 'Clear' })).toBeEnabled()
    const check = holdTheCheck()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    await waitFor(() => expect(check.asked()).toBe(true))
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled()
    await act(async () => { check.answer() })
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound).toHaveBeenCalledTimes(2)
  })

  test('two calculator rounds that read the same, one already in the account: the other is still saved', async () => {
    const twin = { ...sixDaysAgo }
    mockAuth.user = newGolfer({ handicap_rounds: [sixDaysAgo, twin, carried[0]] })
    mockExisting = [inAccount(sixDaysAgo, { id: 'posted-with-add-round' })]
    renderPage()
    // one of the two is left out when the page opens
    expect(await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total]))
      .toEqual([[d(30), 92], [sixDaysAgo.d, 86]])
  })

  test('a lost reply on the first round: the next tap sends it again with the same id, and the first-round call still fires', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    let calls = 0
    roundsService.saveRound.mockImplementation(async (r) => {
      calls += 1
      if (calls === 1) {
        // the round went in, but the reply was lost
        mockExisting = [inAccount(carried[0], { id: r.id })]
        return { data: null, error: new Error('network'), stage: 'round' }
      }
      return { data: { id: r.id, achievements: calls === 2 ? [{ type: 'first_round' }] : [] }, error: null }
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByText("That round didn't save. Tap Save to try again.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    // the page's own round is not taken for one "already there": it goes through saveRound again
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.id)).toEqual(['round-1', 'round-1', 'round-2'])
    expect(trackFirstRoundIfFirst).toHaveBeenCalledWith(expect.objectContaining({ achievements: [{ type: 'first_round' }] }), 'me')
    expect(trackEvent).toHaveBeenCalledWith('recent_rounds_saved', { count: 2 })
  })

  test('the check cannot be read: every round is sent', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    const asked = checkCannotBeRead()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    expect(asked()).toBe(1)
    expect(roundsService.saveRound).toHaveBeenCalledTimes(2)
  })

  test('this page saved two rounds and the third did not go through, then the other tab saved the third: Save tapped here again sends nothing, and the card shows "3 rounds saved" and the handicap', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    saveToAccount((n) => (n === 3 ? 'fails' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2']) // this page's own two
    // both copies hold only the round that didn't go through
    expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([sixDaysAgo])
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: [sixDaysAgo] } })

    // The golfer finishes in the other tab: it finds the first two in the
    // account and sends the third under an id of its own. (The other tab's
    // tidying of the two copies is left out, to see this page do its own.)
    mockExisting = [...mockExisting, inAccount(sixDaysAgo, { id: 'other-tab-3' })]
    saveToAccount()
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
    // nothing more was sent: three tries in all (two saved, one refused), and each round is in the account once
    expect(roundsService.saveRound).toHaveBeenCalledTimes(3)
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2', 'other-tab-3'])
    expect(all.map(inAccountTimes)).toEqual([1, 1, 1])
    expect(checks()).toBe(1) // it asked the account, though it had saved rounds itself
    // the count sent is of the two rounds this page sent itself, and the
    // first-round call was made for those two only (the other tab made its own)
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 2 }]])
    expect(trackFirstRoundIfFirst.mock.calls.map(([saved]) => saved.id)).toEqual(['round-1', 'round-2'])
    // both copies are empty
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('this page saved two rounds and the reply for the third was lost: the next tap sends the third again with the same id, and the first-round call is made for it as for any saved round', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    saveToAccount((n) => (n === 3 ? 'lost' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    // the third did go in, under this page's own id
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2', 'round-3'])
    expect(trackFirstRoundIfFirst).toHaveBeenCalledTimes(2)

    saveToAccount()
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(checks()).toBe(1)
    // the page's own round is not taken for one "already there": it goes through saveRound again
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.id)).toEqual(['round-1', 'round-2', 'round-3', 'round-3'])
    expect(all.map(inAccountTimes)).toEqual([1, 1, 1])
    // Google Ads "first round": the same call as after any saved round, once
    // for each of the three, with what saveRound answered
    expect(trackFirstRoundIfFirst.mock.calls.map(([saved, userId]) => [saved.id, userId]))
      .toEqual([['round-1', 'me'], ['round-2', 'me'], ['round-3', 'me']])
    expect(trackFirstRoundIfFirst).toHaveBeenCalledWith({ id: 'round-1', achievements: [{ type: 'first_round' }] }, 'me')
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 3 }]])
  })

  test('two rounds that read the same, this page saved the first and the second did not go through: the next tap still sends the second', async () => {
    const twin = { ...sixDaysAgo }
    const all = [carried[0], sixDaysAgo, twin]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    saveToAccount((n) => (n === 3 ? 'fails' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(inAccountTimes(sixDaysAgo)).toBe(1) // the first of the two, sent by this page

    saveToAccount()
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(checks()).toBe(1)
    // the second is not taken for the first, which this page saved itself: it is sent
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total, r.id])).toEqual([
      [d(30), 92, 'round-1'], [sixDaysAgo.d, 86, 'round-2'], [sixDaysAgo.d, 86, 'round-3'], [sixDaysAgo.d, 86, 'round-3'],
    ])
    expect(inAccountTimes(sixDaysAgo)).toBe(2)
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 3 }]])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  })

  test('two rounds that read the same, this page saved the first, the second did not go through and the other tab then saved it: Save tapped here again sends nothing', async () => {
    const twin = { ...sixDaysAgo }
    const all = [carried[0], sixDaysAgo, twin]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    saveToAccount((n) => (n === 3 ? 'fails' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()

    // the other tab finds the first two in the account and sends the second of the two
    mockExisting = [...mockExisting, inAccount(twin, { id: 'other-tab-3' })]
    saveToAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    // The other tab's round is matched to the row still to send, not to the
    // row this page saved itself: nothing more is sent, and the account
    // holds the two rounds, not three
    expect(roundsService.saveRound).toHaveBeenCalledTimes(3)
    expect(inAccountTimes(sixDaysAgo)).toBe(2)
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2', 'other-tab-3'])
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 2 }]])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('two rounds that read the same, and the other tab saved one of them after this page had saved a round itself: one counts as already saved and the other is sent', async () => {
    const twin = { ...sixDaysAgo }
    const all = [carried[0], sixDaysAgo, twin]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    saveToAccount((n) => (n === 2 ? 'fails' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1']) // neither of the two that read the same is in yet

    // the other tab saves one of the two (its Save stopped there as well)
    mockExisting = [...mockExisting, inAccount(sixDaysAgo, { id: 'other-tab-2' })]
    saveToAccount()
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    // one saved round stands for one row: the other row is sent, once
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total, r.id])).toEqual([
      [d(30), 92, 'round-1'], [sixDaysAgo.d, 86, 'round-2'], [sixDaysAgo.d, 86, 'round-3'],
    ])
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'other-tab-2', 'round-3'])
    expect(inAccountTimes(sixDaysAgo)).toBe(2)
    expect(checks()).toBe(1)
    // this page sent two: the oldest round and one of the two that read the same
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 2 }]])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('two rounds that read the same, the reply for the first was lost here and the other tab then saved the second: Save tapped here again sends the first again with the same id, and nothing new', async () => {
    const twin = { ...sixDaysAgo }
    const all = [carried[0], sixDaysAgo, twin]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
    saveToAccount((n) => (n === 2 ? 'lost' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    // the first of the two did go in, under this page's own id
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2'])

    // the other tab finds those two in the account and sends the second of the two
    mockExisting = [...mockExisting, inAccount(twin, { id: 'other-tab-3' })]
    saveToAccount()
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(checks()).toBe(1)
    // The row whose reply was lost is not matched to the other tab's round:
    // its own round is in the account, so it goes through saveRound again
    // with the same id. The other tab's round stands for the other row.
    // Nothing new is sent, and the account holds the two rounds, not three.
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.total, r.id])).toEqual([
      [d(30), 92, 'round-1'], [sixDaysAgo.d, 86, 'round-2'], [sixDaysAgo.d, 86, 'round-2'],
    ])
    expect(mockExisting.map((x) => x.id)).toEqual(['round-1', 'round-2', 'other-tab-3'])
    expect(inAccountTimes(sixDaysAgo)).toBe(2)
    // this page sent two, and the first-round call was made for both
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 2 }]])
    expect(trackFirstRoundIfFirst.mock.calls.map(([saved]) => saved.id)).toEqual(['round-1', 'round-2'])
    expect(localStorage.getItem(CARRY_KEY)).toBeNull()
    expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  })

  test('the check cannot be read on a later tap, after this page saved a round itself: the rounds still to send are sent', async () => {
    const all = [carried[0], sixDaysAgo, carried[1]]
    mockAuth.user = newGolfer({ handicap_rounds: all })
    saveToAccount((n) => (n === 2 ? 'fails' : 'saved'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()

    saveToAccount()
    const asked = checkCannotBeRead()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(asked()).toBe(1) // it did ask, and got no answer
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.id)).toEqual(['round-1', 'round-2', 'round-2', 'round-3'])
    expect(all.map(inAccountTimes)).toEqual([1, 1, 1])
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 3 }]])
  })

  test('rounds typed by hand, no calculator rounds: Save does not ask the account which rounds are already there, on the first tap or on the next one after a round did not go through', async () => {
    saveToAccount((n) => (n === 2 ? 'fails' : 'saved'))
    renderPage()
    const first = within(await screen.findByRole('group', { name: /^Round 1/ }))
    fireEvent.change(first.getByLabelText('Course'), { target: { value: 'torrey' } })
    fireEvent.click(await first.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
    await waitFor(() => expect(first.getByLabelText('Tees')).toHaveValue('w'))
    fireEvent.change(first.getByLabelText('Date played'), { target: { value: d(3) } })
    fireEvent.change(first.getByLabelText('Score'), { target: { value: '91' } })
    // (the second row took the course and tees from the first)
    const second = within(round(2))
    fireEvent.change(second.getByLabelText('Date played'), { target: { value: d(1) } })
    fireEvent.change(second.getByLabelText('Score'), { target: { value: '95' } })
    supabase.from.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(supabase.from).not.toHaveBeenCalled() // the first tap asked the account nothing

    saveToAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
    expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
    expect(roundsService.saveRound.mock.calls.map(([r]) => r.id)).toEqual(['round-1', 'round-2', 'round-2'])
    expect(supabase.from).toHaveBeenCalledTimes(1) // only the count of rated rounds, after the Save
  })

  test('every calculator round was saved by this page and only a round typed by hand is left: the next tap does not ask the account which rounds are already there', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[1], carried[0]] })
    saveToAccount((n) => (n === 3 ? 'fails' : 'saved'))
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    fireEvent.click(screen.getByRole('button', { name: '+ Add another round' }))
    const box = within(round(3))
    fireEvent.change(box.getByLabelText('Date played'), { target: { value: today } })
    fireEvent.change(box.getByLabelText('Score'), { target: { value: '88' } })
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("2 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(checks()).toBe(1) // the first tap had calculator rounds to send, so it asked

    saveToAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(checks()).toBe(1) // not asked again: no calculator round was left to send
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.id]))
      .toEqual([[d(60), 'round-1'], [d(30), 'round-2'], [today, 'round-3'], [today, 'round-3']])
  })

  test('one calculator round was found already saved, this page saved the other, and a round typed by hand did not go through: the next tap has no calculator round to send and does not ask the account', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[1], carried[0]] })
    saveToAccount((n) => (n === 2 ? 'fails' : 'saved'))
    renderPage()
    await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)
    // the other tab saved the older of the two
    mockExisting = [inAccount(carried[1], { id: 'other-tab-1' })]
    fireEvent.click(screen.getByRole('button', { name: '+ Add another round' }))
    const box = within(round(3))
    fireEvent.change(box.getByLabelText('Date played'), { target: { value: today } })
    fireEvent.change(box.getByLabelText('Score'), { target: { value: '88' } })
    const checks = countChecks()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText("1 saved. One didn't go through: tap Save to try the rest again.")).toBeInTheDocument()
    expect(checks()).toBe(1)

    saveToAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    // Not asked again, though the list for the check would not be empty (it
    // holds the row found already saved): only the round typed by hand was left
    expect(checks()).toBe(1)
    expect(roundsService.saveRound.mock.calls.map(([r]) => [r.date.slice(0, 10), r.id]))
      .toEqual([[d(30), 'round-1'], [today, 'round-2'], [today, 'round-2']])
    expect(savedEvents()).toEqual([['recent_rounds_saved', { count: 2 }]])
  })
})

describe('after a full Save: the handicap first, then the sign-up details', () => {
  // The order the 3-second limit depends on (RecentRounds.js save() says
  // why). These tests use a stand-in for the database, so they can only pin
  // the order of the calls, not the sign-in lock itself.
  test('the sign-up details are emptied only after the handicap has been read', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    let profileRead
    mockAuth.loadProfile = jest.fn(() => new Promise((resolve) => {
      profileRead = () => { mockAuth = { ...mockAuth, profile: { id: 'me', handicap_index: profileIndex } }; resolve() }
    }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(mockAuth.loadProfile).toHaveBeenCalled())
    // the handicap is still being read: the update has not started
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(supabase.auth.updateUser).not.toHaveBeenCalled()
    await act(async () => { profileRead() })
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  })

  test('the button reads "Saving..." until the sign-up details are emptied, then the done card shows', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    let answer
    supabase.auth.updateUser.mockImplementation(() => new Promise((resolve) => { answer = () => resolve({ data: {}, error: null }) }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    await waitFor(() => expect(roundsService.saveRound).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } }))
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByRole('heading', { name: '3 rounds saved' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    await act(async () => { answer() })
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
  })

  test('the sign-up details never answer: the done card shows after 3 seconds, not before', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    supabase.auth.updateUser.mockImplementation(() => new Promise(() => {}))
    renderPage()
    const button = await screen.findByRole('button', { name: 'Save 3 rounds' })
    // a pretend clock from here, so the test can stand at 2.9 and at 3 seconds
    jest.useFakeTimers()
    try {
      fireEvent.click(button)
      // let the three saves and the two reads answer; the update is then waiting
      for (let i = 0; i < 50; i += 1) await act(async () => { await Promise.resolve() })
      expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
      await act(async () => { jest.advanceTimersByTime(2900) })
      expect(screen.queryByRole('heading', { name: '3 rounds saved' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
      await act(async () => { jest.advanceTimersByTime(100) })
      expect(screen.getByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
      expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  })

  test('the sign-up details cannot be emptied at all: the done card still shows', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    supabase.auth.updateUser.mockRejectedValue(new Error('offline'))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByRole('heading', { name: '3 rounds saved' })).toBeInTheDocument()
    expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
  })

  test('the golfer leaves while the handicap is being read: the sign-up details are still emptied', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo] })
    let profileRead
    mockAuth.loadProfile = jest.fn(() => new Promise((resolve) => { profileRead = resolve }))
    const { unmount } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 2 rounds' }))
    await waitFor(() => expect(mockAuth.loadProfile).toHaveBeenCalled())
    unmount()
    expect(supabase.auth.updateUser).not.toHaveBeenCalled()
    await act(async () => { profileRead() })
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } }))
  })
})

describe('the done card when the account has other rounds', () => {
  test('more rated rounds in the account than this page saved: the card says the handicap counts them all', async () => {
    mockRated = 12
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText('Your handicap index: 12.3')).toBeInTheDocument()
    expect(screen.getByText('Worked out from all your rounds on Dogleg, not only these.')).toBeInTheDocument()
  })

  test('no calculator rounds (a round typed by hand, 12 rated rounds in the account): the card is as before, without that line', async () => {
    mockRated = 12
    renderPage()
    const box = within(await screen.findByRole('group', { name: /^Round 1/ }))
    fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
    fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
    await waitFor(() => expect(box.getByLabelText('Tees')).toHaveValue('w'))
    fireEvent.change(box.getByLabelText('Date played'), { target: { value: d(3) } })
    fireEvent.change(box.getByLabelText('Score'), { target: { value: '91' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { name: '1 round saved' })).toBeInTheDocument()
    expect(screen.getByText('Your handicap index: 12.3')).toBeInTheDocument()
    expect(screen.queryByText(/Worked out from all your rounds/)).not.toBeInTheDocument()
  })

  test('a new golfer with only these three rounds does not see that line', async () => {
    mockAuth.user = newGolfer({ handicap_rounds: [carried[0], sixDaysAgo, carried[1]] })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Save 3 rounds' }))
    expect(await screen.findByText('Your handicap index: 12.3')).toBeInTheDocument()
    expect(screen.queryByText(/Worked out from all your rounds/)).not.toBeInTheDocument()
  })
})

test('until handicap_page.sql is in: not offered, points to Add Round', async () => {
  isHandicapPageReady.mockResolvedValue(false)
  renderPage()
  expect(await screen.findByText(/This is coming soon/)).toBeInTheDocument()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add Round' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/add')
})

describe('from the year film (?from=recap)', () => {
  const year = recapYearFor(new Date())
  // the end screen's router state: the app film's rounds, oldest first
  const filmRounds = Array.from({ length: 12 }, (_, i) => ({
    on: `${year}-${String(i + 1).padStart(2, '0')}-0${(i % 9) + 1}`,
    course: i === 11 ? null : `Course ${i + 1}`,
    score: 80 + i,
  }))

  async function saveOneTyped() {
    const box = within(await screen.findByRole('group', { name: /^Round 1/ }))
    fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
    fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
    await waitFor(() => expect(box.getByLabelText('Tees')).toHaveValue('w'))
    fireEvent.change(box.getByLabelText('Date played'), { target: { value: d(3) } })
    fireEvent.change(box.getByLabelText('Score'), { target: { value: '91' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('heading', { name: '1 round saved' })
  }

  test('from the end screen: the year in the heading, the rounds already in the film, and back to the film', async () => {
    renderPage({ pathname: '/recent-rounds', search: '?from=recap', state: { fromFilm: true, filmRounds } })
    expect(await screen.findByRole('heading', { level: 1, name: `Add rounds you played in ${year}` })).toBeInTheDocument()
    const list = screen.getByRole('region', { name: 'Already in your film' })
    const items = within(list).getAllByRole('listitem').map((li) => li.textContent)
    // the newest 10, newest first; a round without a course name leaves it out
    expect(items).toHaveLength(10)
    expect(items[0]).toBe(`Dec 3 · ${80 + 11}`)
    expect(items[1]).toBe('Nov 2 · Course 11 · 90')
    expect(items[9]).toBe('Mar 3 · Course 3 · 82')
    expect(within(list).getByText('and 2 more')).toBeInTheDocument()

    await saveOneTyped()
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    // the film first, above See my stats and Go to my feed
    expect(buttons.indexOf(`Watch my ${year} film again`)).toBe(0)
    expect(buttons.indexOf(`Watch my ${year} film again`)).toBeLessThan(buttons.indexOf('See my stats'))
    expect(buttons.indexOf('See my stats')).toBeLessThan(buttons.indexOf('Go to my feed'))
    fireEvent.click(screen.getByRole('button', { name: `Watch my ${year} film again` }))
    expect(screen.getByTestId('where')).toHaveTextContent('/recap')
  })

  test('from the end screen, "Watch my film again" goes back to the film (no loop through this page on close)', async () => {
    renderPage({ pathname: '/recent-rounds', search: '?from=recap', state: { fromFilm: true, filmRounds } }, { before: [{ pathname: '/recap', state: { film: 'the entry behind' } }] })
    expect(await screen.findByRole('heading', { level: 1, name: `Add rounds you played in ${year}` })).toBeInTheDocument()
    await saveOneTyped()
    fireEvent.click(screen.getByRole('button', { name: `Watch my ${year} film again` }))
    // the film's own history entry (its state shows it), not a new one
    expect(screen.getByTestId('where')).toHaveTextContent('/recap {"film":"the entry behind"}')
  })

  test('from the landing (no film yet): "Watch my film", no list', async () => {
    renderPage('/recent-rounds?from=recap')
    expect(await screen.findByRole('heading', { level: 1, name: `Add rounds you played in ${year}` })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Already in your film' })).not.toBeInTheDocument()
    // no round in the year yet: no link to an empty film above the form
    await waitFor(() => expect(mockYearAsked).toEqual([[`${year}-01-01`, `${year + 1}-01-01`]]))
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
    await saveOneTyped()
    expect(screen.queryByRole('button', { name: /film again/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: `Watch my ${year} film` }))
    expect(screen.getByTestId('where')).toHaveTextContent('/recap')
  })

  // Final pass round 1: a golfer who already plays on Dogleg (signed in
  // from a friend's film) had no way to their film before saving a round;
  // the body text spoke of "the last 12 months" and the date box took
  // rounds from another year, which aren't in the film
  test('the form says the film\'s year, keeps its date box to that year, and links to the film', async () => {
    mockYearRounds = 4
    renderPage('/recent-rounds?from=recap')
    expect(await screen.findByRole('heading', { level: 1, name: `Add rounds you played in ${year}` })).toBeInTheDocument()
    expect(screen.getByText(`Add the rounds you played in ${year} that aren't on Dogleg yet, and they go in your film. Just the course, tees, date and your score.`)).toBeInTheDocument()
    expect(screen.queryByText(/in the last 12 months/)).not.toBeInTheDocument()
    const box = within(await screen.findByRole('group', { name: /^Round 1/ })).getByLabelText('Date played')
    expect(box.getAttribute('min') >= `${year}-01-01`).toBe(true)
    expect(box.getAttribute('max') <= `${year}-12-31`).toBe(true)
    expect(box.getAttribute('min') <= box.getAttribute('max')).toBe(true)
    fireEvent.click(await screen.findByRole('button', { name: `Watch my ${year} film` }))
    expect(screen.getByTestId('where')).toHaveTextContent('/recap')
  })

  // Final pass round 2: the link showed for a brand-new golfer too (the
  // main way in: a friend's film, Make my film, sign-up), above the empty
  // form. It opened "No rounds in {year} yet", and closing that ended the
  // film trip, so the welcome screen covered the form
  test('a golfer with no round in the film\'s year gets no link to the film on the form', async () => {
    renderPage('/recent-rounds?from=recap')
    expect(await screen.findByRole('heading', { level: 1, name: `Add rounds you played in ${year}` })).toBeInTheDocument()
    await waitFor(() => expect(mockYearAsked).toHaveLength(1))
    await screen.findByRole('group', { name: /^Round 1/ })
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
    // once they've saved a round, the done screen opens their film
    await saveOneTyped()
    fireEvent.click(screen.getByRole('button', { name: `Watch my ${year} film` }))
    expect(screen.getByTestId('where')).toHaveTextContent('/recap')
  })

  test('while the count is unknown (or can\'t be read) there is no link', async () => {
    let answer
    supabase.from.mockImplementation(() => {
      const chain = {
        select: () => chain, eq: () => chain, gte: () => chain, lt: () => chain,
        or: () => new Promise((resolve) => { answer = resolve }),
      }
      return chain
    })
    renderPage('/recent-rounds?from=recap')
    await screen.findByRole('group', { name: /^Round 1/ })
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
    await act(async () => { answer({ count: null, error: { message: 'offline' } }) })
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
  })

  test('from the end screen, the form\'s link goes back to the film (no count asked)', async () => {
    renderPage({ pathname: '/recent-rounds', search: '?from=recap', state: { fromFilm: true, filmRounds } }, { before: [{ pathname: '/recap', state: { film: 'the entry behind' } }] })
    fireEvent.click(await screen.findByRole('button', { name: `Back to my ${year} film` }))
    expect(screen.getByTestId('where')).toHaveTextContent('/recap {"film":"the entry behind"}')
    expect(mockYearAsked).toEqual([])
  })

  test('junk in the router state is ignored', async () => {
    renderPage({ pathname: '/recent-rounds', search: '?from=recap', state: { fromFilm: 'yes', filmRounds: [{ on: 'soon', score: 90 }, null, { on: `${year}-05-04`, course: '  ', score: '88' }] } })
    const list = await screen.findByRole('region', { name: 'Already in your film' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['May 4 · 88'])
  })

  test('without from=recap: the page and its done screen are as before', async () => {
    renderPage({ pathname: '/recent-rounds', state: { fromFilm: true, filmRounds } })
    expect(await screen.findByRole('heading', { level: 1, name: 'Add your recent rounds' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Already in your film' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
    expect(screen.getByText(/in the last 12 months/)).toBeInTheDocument()
    await saveOneTyped()
    expect(screen.queryByRole('button', { name: /film/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')[0]).toHaveTextContent('See my stats')
  })
})
