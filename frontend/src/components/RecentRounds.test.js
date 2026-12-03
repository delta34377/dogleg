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
  expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('max', latest)
  // the courses and tees were looked up again, once per course
  expect(handicapService.getCourseTees).toHaveBeenCalledTimes(2)
  expect(roundsService.saveRound).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Save 3 rounds' })).toBeInTheDocument()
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

test('a carried round from the last 8 days is listed apart: the rest save, and it opens in Add Round, filled in', async () => {
  const lastWeekend = { c: 'c1', t: 'w', d: addDays(latest, 3), s: 86, h: 18 } // played 6 days ago
  const all = [carried[0], lastWeekend, carried[1]]
  mockAuth.user = newGolfer({ handicap_rounds: all })
  localStorage.setItem(CARRY_KEY, JSON.stringify({ savedAt: Date.now() - 60000, rounds: all }))
  renderPage()
  // the older two are in the form; the recent one waits for Add Round, not as an error
  expect(await screen.findByText(/Your 2 rounds from the handicap calculator are filled/)).toBeInTheDocument()
  expect(screen.getAllByRole('group')).toHaveLength(2)
  const recent = screen.getByRole('region', { name: 'Your round from the last 8 days' })
  expect(recent).toHaveTextContent('Torrey Pines · La Jolla, CA')
  expect(recent).toHaveTextContent('86')
  expect(recent).toHaveTextContent(/posted with Add Round, like any new round, so your friends see it/)

  fireEvent.click(screen.getByRole('button', { name: 'Save 2 rounds' }))
  expect(await screen.findByRole('heading', { name: '2 rounds saved' })).toBeInTheDocument()
  expect(roundsService.saveRound).toHaveBeenCalledTimes(2)
  expect(roundsService.saveRound.mock.calls.map(([r]) => r.date.slice(0, 10))).toEqual([d(60), d(30)])
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  // the saved two are out of both copies; the recent one still waits in them
  expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([lastWeekend])
  expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: [lastWeekend] } })

  // ...and is offered again after saving
  fireEvent.click(within(screen.getByRole('region', { name: 'Your round from the last 8 days' }))
    .getByRole('button', { name: 'Post with Add Round' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/add')
  const state = JSON.parse(screen.getByTestId('where').textContent.replace('/add ', ''))
  expect(state.recentRound).toEqual({
    course: expect.objectContaining({ course_id: 'c1', course_name: 'Torrey Pines' }),
    teeId: 'w', date: lastWeekend.d, holes: 18, score: 86,
  })
  // handed over: gone from both copies
  expect(localStorage.getItem(CARRY_KEY)).toBeNull()
  expect(supabase.auth.updateUser).toHaveBeenLastCalledWith({ data: { handicap_rounds: null } })
  expect(roundsService.saveRound).toHaveBeenCalledTimes(2) // never saved from here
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

test('Clear forgets all the calculator rounds, the one waiting for Add Round too', async () => {
  const lastWeekend = { c: 'c1', t: 'w', d: addDays(latest, 3), s: 86, h: 18 }
  mockAuth.user = newGolfer({ handicap_rounds: [lastWeekend] })
  renderPage()
  const recent = await screen.findByRole('region', { name: 'Your round from the last 8 days' })
  expect(screen.queryByText(/from the handicap calculator are filled/)).not.toBeInTheDocument()
  fireEvent.click(within(recent).getByRole('button', { name: 'Clear' }))
  expect(screen.queryByRole('region', { name: /from the last 8 days/ })).not.toBeInTheDocument()
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ data: { handicap_rounds: null } })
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
