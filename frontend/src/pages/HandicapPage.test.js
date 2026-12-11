import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import HandicapPage, { APP_LINE, ESTIMATE_LABEL, HOW_HEADING, HOW_TEXT, INTRO_LINE, PAGE_TITLE, PAGE_DESCRIPTION, explainEstimate } from './HandicapPage'
import { handicapService, checkHandicapPage } from '../services/handicapService'
import { trackEvent } from '../utils/track'
import { CARRY_KEY, addDays, latestRecentRoundDate } from '../utils/handicapRounds'
import { localDateString } from '../utils/scoreValidation'

jest.mock('../services/handicapService', () => ({
  handicapService: { getEstimate: jest.fn(), searchCourses: jest.fn(), getCourseTees: jest.fn() },
  checkHandicapPage: jest.fn(),
}))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
let mockAuth
jest.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const LANDING = '/handicap?gclid=abc123&utm_source=google&utm_term=handicap%20calculator'
const TORREY = { course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines', city: 'La Jolla', state: 'CA', num_holes: 18, total_par: 72 }
const TEES = [
  { tee_id: 'w', tee_name: 'White', tee_color: 'White', rating: 71.5, slope: 130, par: 72, holes: 18 },
  { tee_id: 'b', tee_name: 'Blue', tee_color: 'Blue', rating: 73.8, slope: 138, par: 72, holes: 18 },
]
const ESTIMATE = {
  ok: true, index: 12.3, counting: 3, needed: 3, used: 1, adjustment: -2.0, nine_pairs: false,
  rounds: [
    { i: 0, differential: 17.8, in_index: false, rating: 71.5, slope: 130 },
    { i: 1, differential: 14.3, in_index: true, rating: 71.5, slope: 130 },
    { i: 2, differential: 20.4, in_index: false, rating: 71.5, slope: 130 },
  ],
}

function WhereAmI() {
  const location = useLocation()
  return (
    <p data-testid="where">
      {location.pathname}{location.search}{location.state ? ` ${JSON.stringify(location.state)}` : ''}
    </p>
  )
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[LANDING]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/handicap" element={<><HandicapPage /><WhereAmI /></>} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>
  )
}

const round = (n) => screen.getByRole('group', { name: new RegExp(`^Round ${n}`) })
// "How a golf handicap is calculated": the explanation, below the calculator
const howSection = () => screen.getByRole('region', { name: HOW_HEADING })
// true when `later` comes after `earlier` on the page
const isBelow = (later, earlier) => Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)
// Dates in the last 12 months, whenever the tests run
const D1 = addDays(localDateString(), -90)
const D2 = addDays(localDateString(), -60)
const D3 = addDays(localDateString(), -30)

async function fillRow(n, { date = D2, score = '88', tee = 'w' } = {}) {
  const box = within(round(n))
  // (a course picked on a round above is already filled in on this one)
  if (box.queryByLabelText('Course')) {
    fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
    fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
  }
  await box.findByRole('option', { name: 'White · 71.5 / 130' })
  await waitFor(() => expect(box.getByLabelText('Tees')).not.toBeDisabled())
  fireEvent.change(box.getByLabelText('Tees'), { target: { value: tee } })
  fireEvent.change(box.getByLabelText('Date played'), { target: { value: date } })
  fireEvent.change(box.getByLabelText('Score'), { target: { value: score } })
}

async function fillThree() {
  await fillRow(1, { date: D1, score: '92' })
  await fillRow(2, { date: D2, score: '88' })
  await fillRow(3, { date: D3, score: '95' })
}

beforeEach(() => {
  localStorage.clear()
  mockAuth = { user: null }
  checkHandicapPage.mockResolvedValue('ready')
  handicapService.searchCourses.mockResolvedValue({ data: [TORREY], error: null })
  handicapService.getCourseTees.mockResolvedValue({ data: { course: TORREY, tees: TEES }, error: null })
  handicapService.getEstimate.mockResolvedValue({ data: ESTIMATE, error: null })
  trackEvent.mockClear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

test('answers the search: its own title and description, the heading, and how a handicap is worked out (below the calculator)', async () => {
  document.title = 'Dogleg.io - The Strava for Golf'
  const meta = document.createElement('meta')
  meta.setAttribute('name', 'description')
  meta.setAttribute('content', 'The Strava for golf')
  document.head.appendChild(meta)

  const { unmount } = renderPage()
  expect(document.title).toBe(PAGE_TITLE)
  expect(PAGE_TITLE).toBe('Golf Handicap Calculator (Free) | Dogleg')
  expect(meta.getAttribute('content')).toBe(PAGE_DESCRIPTION)
  expect(screen.getByRole('heading', { level: 1, name: 'Calculate your golf handicap' })).toBeInTheDocument()
  // the explanation is on the page from the start, under its own heading
  expect(HOW_HEADING).toBe('How a golf handicap is calculated')
  expect(within(howSection()).getByRole('heading', { level: 2, name: HOW_HEADING })).toBeInTheDocument()
  expect(within(howSection()).getByText(/course rating, times 113, divided by the slope/)).toBeInTheDocument()
  expect(within(howSection()).getByText(/the best 8 of your last 20/)).toBeInTheDocument()
  for (const paragraph of HOW_TEXT) expect(within(howSection()).getByText(paragraph)).toBeInTheDocument()
  // "That is the ... method" is about the two paragraphs of sums, so it comes
  // straight after them (not after the line about Dogleg looking up the rating)
  expect(HOW_TEXT[0]).toMatch(/course rating, times 113, divided by the slope/)
  expect(HOW_TEXT[1]).toMatch(/the best 8 of your last 20/)
  expect(HOW_TEXT[2]).toMatch(/^That is the .*WHS\)? method\./)
  expect(trackEvent).toHaveBeenCalledWith('handicap_page_view')
  expect(await screen.findByRole('group', { name: /^Round 1/ })).toBeInTheDocument()
  expect(screen.getAllByRole('group')).toHaveLength(3) // three rows to start
  // ...and below the calculator, not between the heading and the first round
  expect(isBelow(howSection(), screen.getByRole('button', { name: 'Calculate my handicap' }))).toBe(true)
  expect(isBelow(howSection(), screen.getByText(/^Free, no sign-up\./))).toBe(true)

  unmount()
  expect(document.title).toBe('Dogleg.io - The Strava for Golf')
  expect(meta.getAttribute('content')).toBe('The Strava for golf')
  meta.remove()
})

// The founder, 2026-12-06: the top is short, so a visitor from an ad reaches
// the first round's boxes fast (the long explanation used to sit here)
test('the top is short: the heading, one line that asks for rounds, what Dogleg is, then the first round', async () => {
  expect(INTRO_LINE).toBe('Enter 3 to 5 recent rounds and get your handicap estimate. Free, no sign-up needed.')
  const { unmount } = renderPage()
  // the line shows while the page is still checking the calculator is there
  expect(screen.getByText(INTRO_LINE)).toBeInTheDocument()
  // ...and "Loading..." is one screen tall, so the explanation at the bottom
  // of the page doesn't show under the heading for a moment
  expect(screen.getByText('Loading...')).toHaveClass('min-h-screen')
  await screen.findByRole('group', { name: /^Round 1/ })
  // everything on the page above the first round, word for word
  expect(document.body.textContent.split('Round 1')[0]).toBe(`Calculate your golf handicap${INTRO_LINE}${APP_LINE}`)
  unmount()

  // signed in: the same, without the line about what Dogleg is
  mockAuth = { user: { id: 'me' } }
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  expect(document.body.textContent.split('Round 1')[0]).toBe(`Calculate your golf handicap${INTRO_LINE}`)
})

test('says what Dogleg is, for visitors from the ads ("Free Golf Handicap App", "Track Every Golf Round")', async () => {
  expect(APP_LINE).toBe('Dogleg is a free golf app: track every round, and your handicap updates itself each time you post one.')
  const { unmount } = renderPage()
  expect(screen.getByText(APP_LINE)).toBeInTheDocument()
  unmount()

  // a signed-in golfer already has the app: no pitch
  mockAuth = { user: { id: 'me' } }
  renderPage()
  expect(await screen.findByRole('group', { name: /^Round 1/ })).toBeInTheDocument()
  expect(screen.queryByText(APP_LINE)).not.toBeInTheDocument()
})

// docs/google_ads.md, "What the /handicap ads promise": the table there says
// where the page shows each one. Change the page and that table together.
test('everything the ads promise is on the page before a visitor calculates', async () => {
  renderPage()
  expect(await screen.findByRole('group', { name: /^Round 1/ })).toBeInTheDocument()
  expect(screen.queryByTestId('estimate')).not.toBeInTheDocument() // nothing calculated yet
  const how = within(howSection())

  // "Calculate Your Golf Handicap"
  expect(screen.getByRole('heading', { level: 1, name: 'Calculate your golf handicap' })).toBeInTheDocument()
  // free, and no sign-up needed to calculate: the line under the heading, and the note under the button
  expect(screen.getByText(/Free, no sign-up needed\.$/)).toBe(screen.getByText(INTRO_LINE))
  expect(screen.getByText(/^Free, no sign-up\./)).toBeInTheDocument()
  expect(isBelow(screen.getByText(/^Free, no sign-up\./), screen.getByRole('button', { name: 'Calculate my handicap' }))).toBe(true)
  // 3-5 recent rounds / recent scores: the line under the heading, three rows, each with a Score box
  expect(screen.getByText(/Enter 3 to 5 recent rounds/)).toBe(screen.getByText(INTRO_LINE))
  expect(screen.getAllByRole('group')).toHaveLength(3)
  for (const n of [1, 2, 3]) expect(within(round(n)).getByLabelText('Score')).toBeInTheDocument()
  expect(how.getByText(/With 3 to 5 rounds it is your best one/)).toBeInTheDocument()
  // pick the course and tees: the rows (the Tees list opens once a course is picked), and the how-section
  expect(within(round(1)).getByLabelText('Course')).toBeInTheDocument()
  expect(how.getByText(/when you pick your course and tees/)).toBeInTheDocument()
  // uses course rating and slope: the how-section
  expect(how.getByText(/course rating, times 113, divided by the slope/)).toBeInTheDocument()
  expect(how.getByText(/You don't need to know the course rating or slope/)).toBeInTheDocument()
  // an estimate: the line under the heading, the note under the button, the how-section
  expect(screen.getByText(/get your handicap estimate/)).toBe(screen.getByText(INTRO_LINE))
  expect(screen.getByText(/only to work out the estimate/)).toBeInTheDocument()
  expect(how.getByText(/Dogleg's number is a WHS-style estimate/)).toBeInTheDocument()
  // keep it automatic with a free account; a free golf app that tracks every round
  expect(screen.getByText(/free golf app: track every round, and your handicap updates itself/)).toBe(screen.getByText(APP_LINE))

  // the copy rules: an estimate, never "official", "USGA", "GHIN" or "Handicap Index"
  expect(document.body.textContent).not.toMatch(/official|USGA|GHIN|handicap index/i)
})

test('until handicap_page.sql is in: "coming soon", and still offers a free account', async () => {
  checkHandicapPage.mockResolvedValue('missing')
  renderPage()
  expect(await screen.findByRole('heading', { name: 'The calculator is coming soon' })).toBeInTheDocument()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  // the top doesn't ask for rounds there's no form for
  expect(screen.queryByText(INTRO_LINE)).not.toBeInTheDocument()
  expect(screen.queryByText(/Enter 3 to 5 recent rounds/)).not.toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/\benter\b.*\brounds/i)
  // what Dogleg is, and how a handicap is worked out, are still there
  expect(screen.getByText(APP_LINE)).toBeInTheDocument()
  expect(within(howSection()).getByText(/course rating, times 113, divided by the slope/)).toBeInTheDocument()
  expect(isBelow(howSection(), screen.getByRole('heading', { name: 'The calculator is coming soon' }))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Create a free account' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/login {"mode":"signup","from":"/"}')
  // the sign-up funnel's landing_cta (utils/signupFunnel.js): which button
  expect(trackEvent).toHaveBeenCalledWith('landing_cta', { page: 'handicap', cta: 'coming_soon_signup' })
})

test('a failed check (offline, a server error) is not "coming soon": the form shows, and Calculate says what went wrong', async () => {
  checkHandicapPage.mockResolvedValue('unreachable')
  handicapService.getEstimate.mockResolvedValue({ data: null, error: { missing: false, message: 'Failed to fetch' } })
  renderPage()
  expect(await screen.findByRole('group', { name: /^Round 1/ })).toBeInTheDocument()
  expect(screen.queryByText('The calculator is coming soon')).not.toBeInTheDocument()
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(await screen.findByText("Couldn't work out your estimate. Check your connection and try again.")).toBeInTheDocument()
})

test('a course picked on one round is filled in on the untouched rounds below, and on added rows', async () => {
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillRow(1, { date: D1, score: '92' })
  for (const n of [2, 3]) {
    expect(within(round(n)).getByText('Torrey Pines · La Jolla, CA')).toBeInTheDocument()
    expect(within(round(n)).getByLabelText('Tees')).toHaveValue('w')
  }
  // still blank until a date or score goes in: one round is not three
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter at least 3 rounds. A handicap needs 3.')
  fireEvent.click(screen.getByRole('button', { name: '+ Add another round' }))
  expect(within(round(4)).getByText('Torrey Pines · La Jolla, CA')).toBeInTheDocument()
  // "Change" picks another course for that round only
  fireEvent.click(within(round(2)).getByRole('button', { name: /^Change course/ }))
  expect(within(round(2)).getByLabelText('Course')).toHaveValue('')
  expect(within(round(3)).getByText('Torrey Pines · La Jolla, CA')).toBeInTheDocument()
})

test('a tapped course shows at once, with "Loading tees...", while its tees load', async () => {
  let release
  handicapService.getCourseTees.mockImplementation(() => new Promise((resolve) => { release = resolve }))
  renderPage()
  const box = within(await screen.findByRole('group', { name: /^Round 1/ }))
  fireEvent.change(box.getByLabelText('Course'), { target: { value: 'torrey' } })
  fireEvent.click(await box.findByRole('button', { name: 'Torrey Pines · La Jolla, CA' }))
  expect(box.getByText('Torrey Pines · La Jolla, CA')).toBeInTheDocument()
  expect(box.getByRole('option', { name: 'Loading tees...' })).toBeInTheDocument()
  expect(box.getByLabelText('Tees')).toBeDisabled()
  release({ data: { course: TORREY, tees: TEES }, error: null })
  expect(await box.findByRole('option', { name: 'White · 71.5 / 130' })).toBeInTheDocument()
})

test('the score box brings up the number keyboard; rows can be added up to 20', async () => {
  renderPage()
  const score = within(await screen.findByRole('group', { name: /^Round 1/ })).getByLabelText('Score')
  expect(score).toHaveAttribute('inputmode', 'numeric')
  expect(within(round(1)).getByLabelText('Date played')).toHaveAttribute('type', 'date')
  for (let i = 0; i < 17; i++) fireEvent.click(screen.getByRole('button', { name: '+ Add another round' }))
  expect(screen.getAllByRole('group')).toHaveLength(20)
  expect(screen.queryByRole('button', { name: '+ Add another round' })).not.toBeInTheDocument()
})

// On an iPhone the Date box was drawn wider than its half of the row and ran
// into the Score box (the founder's screenshot, 2026-12-06). These classes
// are the fix (RoundRows.js says what each is for). A test can't measure the
// layout, so this only stops them being taken off by accident.
test('the Date box keeps the classes that hold it inside its half of the row on an iPhone', async () => {
  renderPage()
  const box = within(await screen.findByRole('group', { name: /^Round 1/ }))
  const date = box.getByLabelText('Date played')
  // iPhone only: its built-in look off, so "as wide as its column" is obeyed
  expect(date).toHaveClass('supports-[-webkit-touch-callout:none]:appearance-none')
  expect(date).toHaveClass('w-full', 'min-w-0', 'max-w-full', 'box-border')
  // a long date is cut off inside the box, never drawn over the Score box
  expect(date).toHaveClass('overflow-hidden', 'whitespace-nowrap')
  // both boxes the same fixed height, 46px (at least 44 for a thumb): an empty date box can't collapse
  expect(date).toHaveClass('h-[46px]', 'align-top')
  expect(box.getByLabelText('Score')).toHaveClass('h-[46px]')
  // the narrowest phones: less side padding, so the date fits
  expect(date).toHaveClass('px-2', 'max-[359px]:px-1')
})

test('checks the form first: 3 rounds needed, and each problem shown on its round', async () => {
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter at least 3 rounds. A handicap needs 3.')

  await fillRow(1, { score: '30' })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(within(round(1)).getByRole('alert')).toHaveTextContent('An 18-hole score from 45 to 160 counts toward a handicap.')
  expect(handicapService.getEstimate).not.toHaveBeenCalled()

  // a date in the future
  fireEvent.change(within(round(1)).getByLabelText('Score'), { target: { value: '88' } })
  fireEvent.change(within(round(1)).getByLabelText('Date played'), { target: { value: '2099-01-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(within(round(1)).getByRole('alert')).toHaveTextContent("The date can't be in the future.")
})

test('shows the estimate with its label right next to it, each round\'s differential, and how it was worked out', async () => {
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))

  // the number and its label together, nothing between them
  const estimate = await screen.findByTestId('estimate')
  expect(estimate).toHaveTextContent(`Your handicap estimate: 12.3${ESTIMATE_LABEL}`)
  expect(within(estimate).getByText('12.3')).toBeInTheDocument()
  expect(ESTIMATE_LABEL).toBe('WHS-style estimate, not an official Handicap Index')
  expect(screen.getByText('An official index comes from a golf association.')).toBeInTheDocument()
  expect(screen.getByText('Your lowest of 3 differentials, minus 2.0 (the WHS method for 3 rounds).')).toBeInTheDocument()

  const table = screen.getByRole('table')
  const cells = within(table).getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[3].textContent)
  expect(cells).toEqual(['17.8', '14.3 ✓', '20.4'])

  expect(handicapService.getEstimate).toHaveBeenCalledWith([
    { tee_id: 'w', date: D1, score: 92, holes: 18 },
    { tee_id: 'w', date: D2, score: 88, holes: 18 },
    { tee_id: 'w', date: D3, score: 95, holes: 18 },
  ])
  expect(trackEvent).toHaveBeenCalledWith('handicap_estimate_shown', { rounds: 3 })

  // brought into view and focused (on a phone it appears below the keyboard)
  await waitFor(() => expect(screen.getByRole('region', { name: 'Your estimate' })).toHaveFocus())

  // how a handicap is worked out is still on the page, below the result
  expect(within(howSection()).getByText(/course rating, times 113, divided by the slope/)).toBeInTheDocument()
  expect(isBelow(howSection(), screen.getByRole('region', { name: 'Your estimate' }))).toBe(true)

  // Never claims to be official, USGA or GHIN (the label itself says it isn't)
  const text = document.body.textContent.split(ESTIMATE_LABEL).join('')
  expect(text).not.toMatch(/official handicap/i)
  expect(text).not.toMatch(/USGA/i)
  expect(text).not.toMatch(/GHIN/i)
})

test('"Save these and keep it automatic": the rounds go to sign-up, and the landing address was never changed', async () => {
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  await screen.findByText('12.3')
  // gclid and utm tags are still in the address for Google's tag
  expect(screen.getByTestId('where')).toHaveTextContent(LANDING)

  fireEvent.click(screen.getByRole('button', { name: 'Save these and keep it automatic' }))
  expect(trackEvent).toHaveBeenCalledWith('handicap_save_click', { rounds: 3 })
  // its own event only: no landing_cta for this button
  expect(trackEvent).not.toHaveBeenCalledWith('landing_cta', expect.anything())
  expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toEqual([
    { c: 'c1', t: 'w', d: D1, s: 92, h: 18 },
    { c: 'c1', t: 'w', d: D2, s: 88, h: 18 },
    { c: 'c1', t: 'w', d: D3, s: 95, h: 18 },
  ])
  expect(screen.getByTestId('where')).toHaveTextContent('/login {"mode":"signup","from":"/recent-rounds"}')
})

test('signed in, "Save these" goes straight to "Add your recent rounds" (and the note says so)', async () => {
  mockAuth = { user: { id: 'me' } }
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  // one of the three was played 6 days ago: the note is the same whatever the dates
  await fillRow(1, { date: D1, score: '92' })
  await fillRow(2, { date: D2, score: '88' })
  await fillRow(3, { date: addDays(latestRecentRoundDate(), 3), score: '95' })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  const button = await screen.findByRole('button', { name: 'Save these and keep it automatic' })
  expect(screen.getByText('These rounds are saved only when you tap Save on the next screen.')).toBeInTheDocument()
  expect(screen.queryByText(/after signing in/)).not.toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/Add Round|last 8 days/)
  fireEvent.click(button)
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/recent-rounds$/)
})

test('a round from the last 8 days counts in the estimate and carries over with the others, and the note says nothing about Add Round', async () => {
  const lastWeekend = addDays(latestRecentRoundDate(), 3) // played 6 days ago
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillRow(1, { date: D1, score: '92' })
  await fillRow(2, { date: D2, score: '88' })
  await fillRow(3, { date: lastWeekend, score: '95' })
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(await screen.findByTestId('estimate')).toHaveTextContent('12.3')
  expect(handicapService.getEstimate.mock.calls[0][0][2]).toEqual({ tee_id: 'w', date: lastWeekend, score: 95, holes: 18 })
  // the note is the plain sentence, whatever the rounds' dates
  expect(screen.getByText('Free account. Your handicap updates itself every time you post a round. These rounds are saved only when you tap Save after signing in.'))
    .toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/Add Round|last 8 days/)
  fireEvent.click(screen.getByRole('button', { name: 'Save these and keep it automatic' }))
  // all three carry over (one Save on "Add your recent rounds" takes them all)
  expect(JSON.parse(localStorage.getItem(CARRY_KEY)).rounds).toHaveLength(3)
})

test('the database refuses one round: that round is marked', async () => {
  handicapService.getEstimate.mockResolvedValue({ data: { ok: false, error: 'bad_round', round: 1, reason: 'tee' }, error: null })
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(await within(round(2)).findByRole('alert')).toHaveTextContent('Pick the tees you played.')
  expect(screen.queryByText(ESTIMATE_LABEL)).not.toBeInTheDocument()
})

test('not enough rated rounds: no estimate, says why, and no estimate event', async () => {
  handicapService.getEstimate.mockResolvedValue({
    data: { ...ESTIMATE, index: null, used: null, adjustment: null, counting: 2,
            rounds: ESTIMATE.rounds.map((r, i) => ({ ...r, in_index: false, differential: i === 2 ? null : r.differential })) },
    error: null,
  })
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(await screen.findByText(/2 of your rounds count so far/)).toBeInTheDocument()
  expect(screen.queryByText(ESTIMATE_LABEL)).not.toBeInTheDocument()
  expect(trackEvent).not.toHaveBeenCalledWith('handicap_estimate_shown', expect.anything())
})

test('the function disappears after the page opened: back to "coming soon"', async () => {
  handicapService.getEstimate.mockResolvedValue({ data: null, error: { missing: true } })
  renderPage()
  await screen.findByRole('group', { name: /^Round 1/ })
  await fillThree()
  fireEvent.click(screen.getByRole('button', { name: 'Calculate my handicap' }))
  expect(await screen.findByRole('heading', { name: 'The calculator is coming soon' })).toBeInTheDocument()
  // the line that asks for rounds goes with the form
  expect(screen.queryByText(INTRO_LINE)).not.toBeInTheDocument()
  expect(within(howSection()).getByText(/course rating, times 113, divided by the slope/)).toBeInTheDocument()
})

test('explainEstimate', () => {
  expect(explainEstimate({ index: 9.8, counting: 20, used: 8, adjustment: 0 }))
    .toBe('The average of your lowest 8 of 20 differentials (the WHS method for 20 rounds).')
  expect(explainEstimate({ index: 12, counting: 6, used: 2, adjustment: -1 }))
    .toBe('The average of your lowest 2 of 6 differentials, minus 1.0 (the WHS method for 6 rounds).')
  expect(explainEstimate({ index: 15, counting: 0, nine_pairs: true })).toMatch(/pairs of your 9-hole rounds/)
  expect(explainEstimate({ index: null })).toBeNull()
})
