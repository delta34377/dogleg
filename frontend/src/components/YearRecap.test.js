import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import YearRecap, { buildStoryCards, recapShareTiles, drawRecapImage } from './YearRecap'
import { normalizeRecap, recapYearFor } from '../services/recapService'
import { supabase } from '../services/supabase'
import { trackEvent } from '../utils/track'

// The year-in-review story at /recap, with get_year_recap faked. The share
// image is drawn on a <canvas>, which jsdom doesn't implement: these tests
// swap in one that records the text drawn on it (like ShareModal.test.js).
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me' }, profile: { id: 'me', username: 'alex_fairway' } }),
}))

// What get_year_recap answers for a busy year
const FULL = {
  year: 2026,
  through: '2026-12-31',
  complete: true,
  rounds: 42,
  rounds_18: 38,
  rounds_9: 4,
  holes: 720,
  strokes: 3612,
  courses: 9,
  avg_score_18: 86.4,
  avg_dogleg_score: 6.8,
  most_played_course: {
    course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines Golf Course',
    rounds: 12, best_score: 81, private_only: false,
  },
  best_round: {
    id: 'r-best', short_code: 'ABC123', total_score: 79, par: 72, vs_par: 7, played_at: '2026-07-04',
    course_id: 'c2', course_name: 'Balboa Park', club_name: 'Balboa Park Golf Course', dogleg_score: 9.1, is_private: false,
  },
  best_dogleg_round: {
    id: 'r-dog', short_code: 'DOG123', dogleg_score: 9.4, strokes_vs_usual: -7, total_score: 81, holes_played: 18,
    played_at: '2026-08-02', course_id: 'c1', course_name: 'Torrey Pines', club_name: 'Torrey Pines Golf Course', is_private: false,
  },
  handicap: { start: 16.2, end: 13.1, change: -3.1 },
  birdies: 23,
  eagles: 1,
  aces: 0,
  pars: 140,
  holes_with_scores: 500,
  most_birdies_in_a_round: 4,
  achievements: [
    { type: 'broke_80', label: '💯 First time breaking 80', count: 1, round_id: 'r-best', played_at: '2026-07-04' },
    { type: 'personal_best', label: '🏆 New personal best', count: 3, round_id: 'r-best', played_at: '2026-07-04' },
  ],
  achievements_count: 6,
  reactions_received: 212,
  comments_received: 48,
  fans: 17,
  biggest_fan: { id: 'u-mike', username: 'mike', full_name: 'Mike', avatar_url: null, reactions: 34, comments: 6 },
  top_partner: { id: 'u-sam', username: 'sam', full_name: 'Sam', avatar_url: null, name: null, rounds: 11 },
  reactions_given: 150,
  comments_given: 20,
  golfers_invited: 2,
  rounds_by_month: [1, 2, 3, 4, 5, 6, 7, 5, 4, 3, 1, 1],
  busiest_month: 7,
  longest_streak_weeks: 6,
  first_round_on: '2026-01-04',
  last_round_on: '2026-12-20',
}

const EMPTY = { year: 2026, through: '2026-12-03', complete: false, rounds: 0, handicap: { start: null, end: null, change: null } }

let drawnText
let originalImage
let originalCreateObjectURL
let originalRevokeObjectURL

function recordingContext() {
  return new Proxy({}, {
    get(target, prop) {
      if (prop === 'fillText') return (text) => drawnText.push(String(text))
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} })
      if (prop in target) return target[prop]
      return () => {} // every other drawing call does nothing
    },
  })
}

function setNavigatorShare(share, canShare) {
  Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true })
  Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true, writable: true })
}

beforeEach(() => {
  drawnText = []
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => recordingContext())
  jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,')
  jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['png'], { type: 'image/png' })))
  // Images (the logo) "fail" straight away, so the image falls back to text
  originalImage = global.Image
  global.Image = class {
    set src(value) {
      this._src = value
      setTimeout(() => this.onerror && this.onerror(new Error('no images in tests')), 0)
    }
    get src() { return this._src }
  }
  originalCreateObjectURL = URL.createObjectURL
  originalRevokeObjectURL = URL.revokeObjectURL
  setNavigatorShare(undefined, undefined)
  document.body.style.overflow = ''
})

afterEach(() => {
  global.Image = originalImage
  URL.createObjectURL = originalCreateObjectURL
  URL.revokeObjectURL = originalRevokeObjectURL
  delete navigator.share
  delete navigator.canShare
  jest.restoreAllMocks()
})

function renderRecap(path = '/recap?year=2026') {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<p>The Feed</p>} />
        <Route path="/recap" element={<YearRecap />} />
        <Route path="/add" element={<p>Add a round</p>} />
      </Routes>
    </MemoryRouter>
  )
}

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))

async function goToShareCard() {
  await screen.findByText('rounds posted')
  for (let i = 0; i < 6; i++) next()
  await screen.findByRole('heading', { name: 'Share your 2026' })
}

describe('the story', () => {
  test('tap through six cards of big numbers to the share card', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()

    // 1. How much golf
    expect(await screen.findByText('42')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_recap', { p_year: 2026 })
    expect(screen.getByRole('region', { name: 'Your 2026 on Dogleg' })).toBeInTheDocument()
    expect(screen.getByText('rounds posted')).toBeInTheDocument()
    expect(screen.getByText('720 holes · 3,612 strokes')).toBeInTheDocument()
    expect(screen.getByText('Busiest month: July, with 7 rounds')).toBeInTheDocument()
    expect(screen.getByText('6 weeks in a row with a round')).toBeInTheDocument()
    expect(screen.getByText('Card 1 of 7')).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_view', { year: 2026, has_rounds: true })

    // 2. Where
    next()
    expect(screen.getByText('different courses')).toBeInTheDocument()
    expect(screen.getByText('Your go-to: Torrey Pines Golf Course')).toBeInTheDocument()
    expect(screen.getByText('12 rounds there, best of 81')).toBeInTheDocument()

    // 3. The best round
    next()
    expect(screen.getByText('Your best round')).toBeInTheDocument()
    expect(screen.getByText('79')).toBeInTheDocument()
    expect(screen.getByText('Balboa Park Golf Course · Jul 4')).toBeInTheDocument()
    expect(screen.getByText('+7 vs par')).toBeInTheDocument()
    expect(screen.getByText('🐶 9.4/10 best Dogleg Score')).toBeInTheDocument()
    expect(screen.getByText('Average 18: 86.4')).toBeInTheDocument()

    // 4. The handicap
    next()
    expect(screen.getByText('13.1')).toBeInTheDocument()
    expect(screen.getByText('handicap index, from 16.2 in January')).toBeInTheDocument()
    expect(screen.getByText("Down 3.1 strokes. That's real progress.")).toBeInTheDocument()

    // 5. Highlights
    next()
    expect(screen.getByText('23')).toBeInTheDocument()
    expect(screen.getByText('birdies')).toBeInTheDocument()
    expect(screen.getByText('🦅 1 eagle')).toBeInTheDocument()
    expect(screen.getByText('4 in one round')).toBeInTheDocument()
    expect(screen.getByText('140 pars')).toBeInTheDocument()
    expect(screen.getByText('Plus 6 badges earned')).toBeInTheDocument()
    expect(screen.getByText('🏆 New personal best ×3')).toBeInTheDocument()

    // 6. The people
    next()
    expect(screen.getByText('212')).toBeInTheDocument()
    expect(screen.getByText('reactions on your rounds')).toBeInTheDocument()
    expect(screen.getByText('and 48 comments, from 17 golfers')).toBeInTheDocument()
    expect(screen.getByText('Biggest fan: @mike (34 reactions)')).toBeInTheDocument()
    expect(screen.getByText('Most rounds with @sam (11)')).toBeInTheDocument()
    expect(screen.getByText('You cheered on friends 170 times')).toBeInTheDocument()
    expect(screen.getByText('You brought 2 golfers to Dogleg')).toBeInTheDocument()

    // 7. Share
    next()
    expect(screen.getByRole('heading', { name: 'Share your 2026' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Your 2026 on Dogleg, ready to share' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())
    expect(screen.getByText('Bring your golf buddies into 2027.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next ›' })).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_finish', { year: 2026 })

    // Watch again starts over
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    expect(screen.getByText('rounds posted')).toBeInTheDocument()
  })

  test('tapping the screen moves on; its left side, Back and the left arrow go back', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    const stage = screen.getByTestId('recap-stage')
    jest.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 600, right: 300, bottom: 600 })

    fireEvent.click(stage, { clientX: 250 })
    expect(screen.getByText('different courses')).toBeInTheDocument()
    fireEvent.click(stage, { clientX: 30 })
    expect(screen.getByText('rounds posted')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'ArrowRight' })
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getByText('Your best round')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(screen.getByText('different courses')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '‹ Back' }))
    expect(screen.getByText('rounds posted')).toBeInTheDocument()
  })

  test('the page under the story does not scroll, and Escape or × goes back to the app', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    const { unmount } = renderRecap()
    await screen.findByText('rounds posted')
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(await screen.findByText('The Feed')).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
    unmount()

    renderRecap()
    await screen.findByText('rounds posted')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(await screen.findByText('The Feed')).toBeInTheDocument()
  })

  test('without ?year (or with one it cannot show) it asks for the story year', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap('/recap?year=1999')
    await screen.findByText('rounds posted')
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_recap', { p_year: recapYearFor(new Date()) })
  })
})

describe('sharing', () => {
  test('a phone that can share files gets the image with the invite link in the text', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    const canShare = jest.fn(() => true)
    setNavigatorShare(share, canShare)
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const { files, title, text } = share.mock.calls[0][0]
    expect(files).toHaveLength(1)
    expect(files[0]).toBeInstanceOf(File)
    expect(files[0].name).toBe('dogleg-2026-year-in-review.png')
    expect(files[0].type).toBe('image/png')
    expect(title).toBe('My 2026 on Dogleg')
    expect(text).toBe('My 2026 on Dogleg: 42 rounds, best round 79, 23 birdies, handicap down 3.1. '
      + 'Track your golf with me on Dogleg: http://localhost/join/alex_fairway?ch=recap')
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'share' }))
  })

  test('closing the share sheet is not an error', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' })
    setNavigatorShare(jest.fn().mockRejectedValue(abort), jest.fn(() => true))
    URL.createObjectURL = jest.fn(() => 'blob:recap')
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_share', expect.anything())
  })

  test('without file sharing, Share saves the image', async () => {
    const saved = []
    URL.createObjectURL = jest.fn(() => 'blob:recap')
    URL.revokeObjectURL = jest.fn()
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
      saved.push({ href: this.href, download: this.download })
    })
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(await screen.findByText('Saved. Post it anywhere and tag your golf buddies.')).toBeInTheDocument()
    expect(saved).toEqual([{ href: 'blob:recap', download: 'dogleg-2026-year-in-review.png' }])
    expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'download' })
  })

  test('a browser that cannot draw: no preview, Share stays off, the invite still works', async () => {
    HTMLCanvasElement.prototype.getContext.mockImplementation(() => null)
    jest.spyOn(console, 'error').mockImplementation(() => {})
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Share' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
  })
})

describe('the share image', () => {
  test('has the year, the headline numbers and the short invite link, and no one else', async () => {
    const recap = normalizeRecap(FULL)
    await drawRecapImage({ recap, username: 'alex_fairway', inviteUrl: 'https://www.dogleg.io/join/alex_fairway?ch=recap', scale: 1 })

    for (const text of ['MY 2026 ON DOGLEG', '@alex_fairway', '42', 'rounds', 'BEST ROUND', '79', '+7 vs par',
      'HANDICAP', '13.1', 'down 3.1 since Jan', 'BIRDIES', '23', 'BEST DOGLEG SCORE', '9.4',
      '📍 Most played: Torrey Pines Golf Course (12)', 'Play along in 2027', 'www.dogleg.io/j/alex_fairway/r']) {
      expect(drawnText).toContain(text)
    }
    // People type the printed link by hand: no query string to lose
    expect(drawnText.join(' ')).not.toMatch(/\?ch=|\/join\//)
    // Other golfers' names and the best round's course stay in the app
    expect(drawnText.join(' ')).not.toMatch(/mike|sam|Balboa/)
  })

  test("a course played only in private rounds isn't named", async () => {
    const recap = normalizeRecap({ ...FULL, most_played_course: { ...FULL.most_played_course, private_only: true } })
    await drawRecapImage({ recap, username: 'alex_fairway', inviteUrl: null, scale: 1 })
    expect(drawnText.join(' ')).not.toMatch(/Torrey/)
    expect(drawnText).toContain('www.dogleg.io')
  })

  test('six tiles at most, the most brag-worthy first', () => {
    expect(recapShareTiles(normalizeRecap(FULL)).map((t) => t.label)).toEqual(
      ['BEST ROUND', 'HANDICAP', 'BIRDIES', 'BEST DOGLEG SCORE', 'REACTIONS', 'BADGES'])
  })
})

describe('other answers', () => {
  test('no rounds that year: one card that points at Add Round', async () => {
    supabase.rpc.mockResolvedValue({ data: EMPTY, error: null })
    renderRecap()
    expect(await screen.findByRole('heading', { name: 'No rounds in 2026 yet' })).toBeInTheDocument()
    // The year isn't over: a round posted now is part of 2026, not 2027
    expect(screen.getByText('Post a round and it shows up here.')).toBeInTheDocument()
    expect(screen.queryByText(/2027 story/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next ›' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invite your golf buddies' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Post a round' }))
    expect(await screen.findByText('Add a round')).toBeInTheDocument()
  })

  test('no rounds in a year that is over: the next year starts now', async () => {
    supabase.rpc.mockResolvedValue({ data: { ...EMPTY, through: '2026-12-31', complete: true }, error: null })
    renderRecap()
    expect(await screen.findByRole('heading', { name: 'No rounds in 2026' })).toBeInTheDocument()
    expect(screen.getByText('Post a round and your 2027 story starts now.')).toBeInTheDocument()
  })

  test('a database without the year in review yet: "almost ready", nothing logged', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_year_recap' } })
    renderRecap()
    expect(await screen.findByRole('heading', { name: 'Your year in review is almost ready' })).toBeInTheDocument()
    expect(console.error).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the feed' }))
    expect(await screen.findByText('The Feed')).toBeInTheDocument()
  })

  test('a failed load says so and Retry tries again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    supabase.rpc
      .mockResolvedValueOnce({ data: null, error: { code: '500', message: 'boom' } })
      .mockResolvedValueOnce({ data: FULL, error: null })
    renderRecap()
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('heading', { name: "Couldn't load your year" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('rounds posted')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
  })
})

describe('buildStoryCards', () => {
  test('a quiet year: only the cards with something to say, and kind words', () => {
    const cards = buildStoryCards(normalizeRecap({
      year: 2026, complete: false, rounds: 1, rounds_9: 1, holes: 9, strokes: 48, courses: 1,
      most_played_course: { course_name: 'Mission Bay', club_name: null, rounds: 1 },
      handicap: { start: 20.0, end: 20.6, change: 0.6 },
      rounds_by_month: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0], busiest_month: 6, longest_streak_weeks: 1,
    }))
    expect(cards.map((c) => c.key)).toEqual(['intro', 'courses', 'handicap'])
    expect(cards[0]).toMatchObject({ big: '1', unit: 'round posted', lines: ['9 holes · 48 strokes'],
      footnote: "The year isn't over. Every round you post adds to this." })
    expect(cards[1]).toMatchObject({ unit: 'course', lines: ['Mission Bay'] })
    expect(cards[2].lines).toEqual(['Up 0.6. 2027 is a fresh card.'])
  })

  test('a first handicap, a plus handicap, and badges without hole-by-hole scores', () => {
    const first = buildStoryCards(normalizeRecap({ year: 2026, rounds: 5, courses: 2, handicap: { start: null, end: 24.3, change: null } }))
    expect(first.find((c) => c.key === 'handicap')).toMatchObject({ big: '24.3', unit: 'your first Dogleg handicap' })

    const plus = buildStoryCards(normalizeRecap({ year: 2026, rounds: 30, courses: 2, handicap: { start: 0.4, end: -1.2, change: -1.6 } }))
    expect(plus.find((c) => c.key === 'handicap')).toMatchObject({ big: '+1.2', unit: 'handicap index, from 0.4 in January' })

    const badges = buildStoryCards(normalizeRecap({
      year: 2026, rounds: 5, courses: 2, achievements_count: 2,
      achievements: [{ type: 'broke_90', label: '💯 First time breaking 90', count: 1 }],
    }))
    expect(badges.find((c) => c.key === 'highlights')).toMatchObject({
      big: '2', unit: 'badges earned', chips: ['💯 First time breaking 90'] })
  })

  test('a year with friends but no reactions yet leads with what you gave', () => {
    const cards = buildStoryCards(normalizeRecap({
      year: 2026, rounds: 3, courses: 1, reactions_given: 4, comments_given: 1,
      top_partner: { id: null, username: null, name: 'Dad', rounds: 2 },
    }))
    expect(cards.find((c) => c.key === 'social')).toMatchObject({
      big: '5', unit: 'times you cheered on friends', lines: ['Most rounds with Dad (2)'], footnote: null })
  })

  test('a biggest fan who only commented is named with their comments, not "0 reactions"', () => {
    const cards = buildStoryCards(normalizeRecap({
      year: 2026, rounds: 3, courses: 1, reactions_received: 0, comments_received: 4, fans: 1,
      biggest_fan: { id: 'u-bob', username: 'bob', reactions: 0, comments: 4 },
    }))
    const social = cards.find((c) => c.key === 'social')
    expect(social).toMatchObject({ big: '4', unit: 'comments on your rounds' })
    expect(social.lines).toContain('Biggest fan: @bob (4 comments)')
    expect(social.lines.join(' ')).not.toMatch(/0 reactions/)
  })

  test('no rounds: no story cards', () => {
    expect(buildStoryCards(normalizeRecap(EMPTY))).toEqual([])
    expect(buildStoryCards(null)).toEqual([])
  })
})
