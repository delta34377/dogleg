import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import YearRecap, { buildStoryCards, recapShareTiles, drawRecapImage } from './YearRecap'
import { pictureTiles, storyPicture } from './recap/StoryFallback'
import { normalizeRecap, recapYearFor } from '../services/recapService'
import { supabase } from '../services/supabase'
import { trackEvent } from '../utils/track'
import { reportError } from '../utils/monitoring'
import { filmSupport } from '../recap/film/support'
import { PERSONAS } from '../recap/__fixtures__/personas'
import { installCanvasMock } from '../recap/__fixtures__/recordingCtx'
import { rawWithPhotos } from '../recap/__fixtures__/photos'
import { loadPhoto, releasePhotos } from '../recap/film/photoLoader'
import { loadFilmAssets } from '../recap/film/fonts'
import { loadBasemap } from '../recap/film/prepare'
import { forgetYearWrapRequest, yearWrapRequest } from '../recap/wrapService'
import { StrictMode } from 'react'

// /recap, with get_year_wrap / get_year_recap faked. jsdom can't play the
// canvas film (no Path2D or FontFace), so most of these run the v1 story
// (StoryFallback), as a browser without canvas support would; the film
// itself has its own tests (recap/FilmView.test.js, FilmPlayer.test.js).
// The share image is drawn on a <canvas>, which jsdom doesn't implement:
// these tests swap in one that records the text drawn on it (like
// ShareModal.test.js).
jest.mock('../services/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../utils/monitoring', () => ({ reportError: jest.fn() }))
jest.mock('../recap/film/support', () => ({ filmSupport: jest.fn() }))
// (the film's fixed assets, watched: the real loads run)
jest.mock('../recap/film/fonts', () => {
  const actual = jest.requireActual('../recap/film/fonts')
  return { ...actual, loadFilmAssets: jest.fn(), actualLoadFilmAssets: actual.loadFilmAssets }
})
jest.mock('../recap/film/prepare', () => {
  const actual = jest.requireActual('../recap/film/prepare')
  return { ...actual, loadBasemap: jest.fn(), actualLoadBasemap: actual.loadBasemap }
})
const { actualLoadFilmAssets } = jest.requireMock('../recap/film/fonts')
const { actualLoadBasemap } = jest.requireMock('../recap/film/prepare')
// (mockAuth: what useAuth answers; a test can make the profile come late)
const SIGNED_IN = { user: { id: 'me' }, profile: { id: 'me', username: 'alex_fairway' }, profileLoading: false }
let mockAuth = SIGNED_IN
jest.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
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
  mockAuth = SIGNED_IN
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
  filmSupport.mockReturnValue(false)
  loadFilmAssets.mockImplementation(actualLoadFilmAssets)
  loadBasemap.mockImplementation(actualLoadBasemap)
})

afterEach(() => {
  global.Image = originalImage
  URL.createObjectURL = originalCreateObjectURL
  // (jsdom has none: a no-op, since Save's 1 s revoke timer can still fire
  // in a later test under load; final pass round 1 saw that flake)
  URL.revokeObjectURL = originalRevokeObjectURL || (() => {})
  delete navigator.share
  delete navigator.canShare
  jest.restoreAllMocks()
  // (a request a test's page never took is not carried into the next test)
  forgetYearWrapRequest()
})

const recapTree = (path) => (
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/" element={<p>The Feed</p>} />
      <Route path="/recap" element={<YearRecap />} />
      <Route path="/add" element={<p>Add a round</p>} />
    </Routes>
  </MemoryRouter>
)

function renderRecap(path = '/recap?year=2026') {
  const utils = render(recapTree(path))
  return { ...utils, rerenderRecap: () => utils.rerender(recapTree(path)) }
}

// rpc answers by function name (anything not listed: missing)
function answerByName(answers) {
  supabase.rpc.mockImplementation((name) => Promise.resolve(answers[name]
    || { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } }))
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
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_wrap', { p_year: 2026, p_tz: 'America/Los_Angeles' })
    expect(screen.getByRole('region', { name: 'Your 2026 on Dogleg' })).toBeInTheDocument()
    expect(screen.getByText('rounds posted')).toBeInTheDocument()
    expect(screen.getByText('720 holes · 3,612 strokes')).toBeInTheDocument()
    expect(screen.getByText('Busiest month: July, with 7 rounds')).toBeInTheDocument()
    expect(screen.getByText('6 weeks in a row with a round')).toBeInTheDocument()
    expect(screen.getByText('Card 1 of 7')).toBeInTheDocument()
    // (a phone that can't play the film never loads the film's assets)
    expect(loadFilmAssets).not.toHaveBeenCalled()
    expect(loadBasemap).not.toHaveBeenCalled()
    // (FULL has v1 keys only: the lite film's data, the story in this browser;
    // a get_year_wrap answer without a usable wrap says so: bad_wrap)
    expect(trackEvent).toHaveBeenCalledWith('recap_view', { year: 2026, has_rounds: true, source: 'v2', film: false, fallback: 'bad_wrap' })

    // 2. Where
    next()
    expect(screen.getByText('different courses')).toBeInTheDocument()
    expect(screen.getByText('Your go-to: Torrey Pines Golf Course')).toBeInTheDocument()
    expect(screen.getByText('12 rounds there, best of 81')).toBeInTheDocument()

    // 3. The best round
    next()
    expect(screen.getByText('Your best round')).toBeInTheDocument()
    expect(screen.getByText('79')).toBeInTheDocument()
    // (its day is in a span of its own: round 8)
    expect(screen.getAllByTestId('recap-card-part').map((el) => el.textContent.replace(/\s+/g, ' '))).toContain('Balboa Park Golf Course · Jul 4')
    expect(screen.getByText('+7 vs par')).toBeInTheDocument()
    // the Dogleg Score chip only for the best round's own (this one is another round's), and no average
    expect(screen.queryByText(/best Dogleg Score/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Average 18/)).not.toBeInTheDocument()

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
    // (a phone on its side: the preview in the left column, Share in the
    // right one, so it is in view at 844x390; the harness renders it.
    // Review of the share-safe rule, round 3)
    const land = (el) => el.className.split(/\s+/)
      .filter((c) => c.startsWith('[@media(orientation:landscape)_and_(max-height:500px)]:')).map((c) => c.split(']:')[1])
    expect(land(screen.getByTestId('recap-card'))).toContain('grid')
    expect(land(screen.getByTestId('recap-preview'))).toContain('col-start-1')
    expect(land(screen.getByRole('button', { name: 'Share' }))).toContain('col-start-2')
    // "Bring your golf buddies" beside its Invite friends button, and the
    // card's sizes by the screen's height, so all of it is in the box: at
    // 740x360 Invite friends was cut by the box's edge, at 375x667 cut in
    // half, at 360x640 below the box (review of the rule, round 5; the
    // harness renders every size)
    const invite = screen.getByTestId('recap-invite')
    expect(land(invite)).toEqual(expect.arrayContaining(['col-start-2', 'flex', 'items-center']))
    expect(invite).toContainElement(screen.getByText('Bring your golf buddies into 2027.'))
    expect(invite).toContainElement(screen.getByRole('button', { name: 'Invite friends' }))
    const sized = (el, variant) => el.className.split(/\s+/)
      .filter((c) => c.startsWith(`${variant}:`)).map((c) => c.slice(variant.length + 1))
    const preview = screen.getByTestId('recap-preview')
    expect(sized(preview, '[@media(min-height:601px)_and_(max-height:700px)]')).toContain('w-32')
    expect(sized(preview, '[@media(max-height:600px)]')).toContain('w-24')
    expect(sized(preview, '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]')).toContain('w-28')
    // (600 px tall or less, and on its side 359 px or less, no "That's a wrap")
    expect(sized(screen.getByTestId('recap-wrap-eyebrow'), '[@media(max-height:600px)]')).toContain('hidden')
    expect(sized(screen.getByTestId('recap-wrap-eyebrow'), '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]')).toContain('block')
    expect(sized(screen.getByTestId('recap-stage'), '[@media(max-height:700px)]')).toContain('py-2')
    // Watch again sits in the bar next to Done, outside the box that
    // scrolls (at the card's foot it started below the box on a phone on
    // its side and at 375x553 and 375x667; review of the rule, round 4)
    const watch = screen.getByRole('button', { name: 'Watch again' })
    expect(screen.getByTestId('recap-stage')).not.toContainElement(watch)
    expect(within(screen.getByTestId('recap-bar')).getByRole('button', { name: 'Done' })).toBeInTheDocument()
    expect(screen.getByTestId('recap-bar')).toContainElement(watch)

    // Watch again starts over
    fireEvent.click(watch)
    expect(screen.getByText('rounds posted')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Watch again' })).not.toBeInTheDocument()
  })

  // A phone on its side (500 px tall or less): every card was taller than
  // its box (262 px at 844x390) and started its lines below it, while a
  // tap moves on. Its words under the big number go in a second column,
  // and the head is a little smaller (review of the share-safe rule, round
  // 4; the harness renders it), a step smaller again at 359 px tall or
  // less (at 568x320 a falling handicap's two-line unit and the crew card
  // ran past the box: round 5). A card with nothing under its number keeps
  // one column.
  test('a phone on its side: each card is two columns, the lines next to the big number', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    const SIDE = '[@media(orientation:landscape)_and_(max-height:500px)]'
    const SIDE_L = '[@media(orientation:landscape)_and_(min-height:360px)_and_(max-height:500px)]'
    const SIDE_S = '[@media(orientation:landscape)_and_(max-height:359px)]'
    const sized = (el, variant) => el.className.split(/\s+/)
      .filter((c) => c.startsWith(`${variant}:`)).map((c) => c.slice(variant.length + 1))
    const land = (el) => sized(el, SIDE)
    for (let i = 0; i < 6; i++) {
      const card = screen.getByTestId('recap-card')
      expect(land(card)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'max-w-2xl']))
      expect(within(card).getByTestId('recap-card-head')).toContainElement(within(card).getByTestId('recap-card-big'))
      const big = within(card).getByTestId('recap-card-big')
      expect(land(big)).toContain('text-6xl')
      expect(sized(big, SIDE_L)).toContain('mt-2')
      expect(sized(big, SIDE_S)).toContain('mt-1')
      // (the two sizes never both apply, and the plain one sets no space
      // that either changes: the smaller would lose to it, as Tailwind puts
      // arbitrary variants in the order of their names)
      expect(land(big).filter((c) => /^mt-/.test(c))).toEqual([])
      // the right column's first line has no space over it
      const [firstPart, ...others] = within(within(card).getByTestId('recap-card-rest')).getAllByTestId('recap-card-part')
      expect(land(firstPart)).toContain('mt-0')
      others.forEach((el) => {
        expect(land(el)).not.toContain('mt-0')
        expect(sized(el, SIDE_S).some((c) => /^mt-/.test(c))).toBe(true)
      })
      next()
    }
    // the handicap went up with no line under it: one column
    cleanup()
    supabase.rpc.mockResolvedValue({ data: { ...FULL, handicap: { start: 12.1, end: 13.1, change: 1.0 } }, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    for (let i = 0; i < 3; i++) next()
    expect(screen.getByText('handicap index, from 12.1 in January')).toBeInTheDocument()
    expect(land(screen.getByTestId('recap-card'))).not.toContain('grid')
    expect(screen.queryByTestId('recap-card-rest')).not.toBeInTheDocument()
  })

  // Review of the share-safe rule, round 5: "and 48 comments, from 17
  // golfers" finishes the unit's phrase. As the first of the lines it
  // opened the right-hand column on a phone on its side, above the phrase
  // it ends; it sits under the unit, with the big number, in every layout
  test('the crew card: "and N comments" stays with its unit, never the first of the lines', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    for (let i = 0; i < 5; i++) next()
    const head = screen.getByTestId('recap-card-head')
    expect(within(head).getByText('reactions on your rounds')).toBeInTheDocument()
    expect(within(head).getByTestId('recap-card-more')).toHaveTextContent('and 48 comments, from 17 golfers')
    // right after the unit, with the big number
    expect(within(head).getAllByText(/\S/).map((el) => el.textContent))
      .toEqual(['🙌', 'Your golf crew', '212', 'reactions on your rounds', 'and 48 comments, from 17 golfers'])
    const [firstPart] = within(screen.getByTestId('recap-card-rest')).getAllByTestId('recap-card-part')
    expect(firstPart).toHaveTextContent('Biggest fan: @mike (34 reactions)')
    expect(screen.getByTestId('recap-card-rest')).not.toHaveTextContent(/comments, from/)
  })

  // Review of the share-safe rule, round 1: the box no longer centres its
  // card (a card taller than the box had its top pushed above the box,
  // where no scroll reaches: "That's a wrap / Share your 2026" at 375x553);
  // the card centres itself with auto margins, which give way to a scroll
  // from the top. (The layout itself: the harness renders at 375x553.)
  test('the card centres itself, so a tall one scrolls from its top', async () => {
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    const stage = screen.getByTestId('recap-stage')
    expect(stage.className).toMatch(/\boverflow-y-auto\b/)
    expect(stage.className).toMatch(/\bflex-col\b/)
    expect(stage.className).not.toMatch(/\b(items-center|justify-center)\b/)
    expect(screen.getByTestId('recap-card').className).toMatch(/\bmy-auto\b/)
  })

  // Review of the share-safe rule, round 6: breakpoints alone left cards
  // past the box at sizes between the ones checked (browser tabs, a busy
  // year's Highlights). The story measures each card against the room in
  // its box (cardFit.js; the harness sweeps every size) and draws a taller
  // one smaller; a card that fits has no style at all, and only below the
  // floor does the box scroll, with a cue. Round 7: the card is laid out at
  // the box's width (round 6 laid it out box / scale wide, so its lines
  // re-wrapped and the card jumped 20 to 42 px as a window grew by 4 px),
  // and the cue has a row of its own under the box (over the card's foot
  // it covered its words and the Share button).
  describe('every card fits its box', () => {
    // A box of 300 x 400 px less 8 px of padding over and under (room 384),
    // and a card whose height the test sets
    let cardHeight
    beforeEach(() => {
      const realRect = HTMLElement.prototype.getBoundingClientRect
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
        if (this.dataset?.testid === 'recap-stage') return { top: 68, bottom: 468, height: 400, left: 0, right: 300, width: 300 }
        return realRect.call(this)
      })
      const realStyle = window.getComputedStyle
      jest.spyOn(window, 'getComputedStyle').mockImplementation(function style(el, ...rest) {
        if (el?.dataset?.testid === 'recap-stage') return { paddingTop: '8px', paddingBottom: '8px', paddingLeft: '24px', paddingRight: '24px' }
        if (el?.dataset?.testid === 'recap-fit') return { height: `${cardHeight()}px` }
        return realStyle.call(window, el, ...rest)
      })
    })

    test('a card that fits: no style, centred by its wrapper\'s auto margins', async () => {
      cardHeight = () => 300
      supabase.rpc.mockResolvedValue({ data: FULL, error: null })
      renderRecap()
      await screen.findByText('rounds posted')
      const wrapper = screen.getByTestId('recap-fit')
      expect(wrapper).toContainElement(screen.getByTestId('recap-card'))
      expect(wrapper.className).toMatch(/\bmy-auto\b/)
      expect(wrapper.getAttribute('style')).toBeNull()
      expect(wrapper).toHaveAttribute('data-fit-scale', '1')
      expect(screen.queryByTestId('recap-scroll-row')).not.toBeInTheDocument()
      expect(screen.queryByTestId('recap-scroll-cue')).not.toBeInTheDocument()
    })

    test('a taller card is drawn smaller by the room over its height, laid out at the box\'s width', async () => {
      cardHeight = () => 470
      supabase.rpc.mockResolvedValue({ data: FULL, error: null })
      renderRecap()
      await screen.findByText('rounds posted')
      const wrapper = screen.getByTestId('recap-fit')
      // 384 / 470 = 0.8170...: 0.817
      expect(wrapper).toHaveAttribute('data-fit-scale', '0.817')
      expect(wrapper.style.transform).toBe('scale(0.817)')
      expect(wrapper.style.transformOrigin).toBe('50% 0')
      // never laid out wider than the box: no width, no --fit, no margin
      // to the side; the card's own max width as it always was
      expect(wrapper.style.width).toBe('')
      expect(wrapper.style.marginLeft).toBe('')
      expect(wrapper.style.getPropertyValue('--fit')).toBe('')
      expect(screen.getByTestId('recap-card').className).toMatch(/(^|\s)max-w-sm(\s|$)/)
      // in the middle of the room: what it leaves, half over and half under
      const spare = (384 - 0.817 * 470) / 2
      expect(parseFloat(wrapper.style.marginTop)).toBeCloseTo(spare, 3)
      expect(parseFloat(wrapper.style.marginBottom)).toBeCloseTo(spare - 470 * (1 - 0.817), 3)
      expect(screen.queryByTestId('recap-scroll-cue')).not.toBeInTheDocument()
      // the next card that fits is drawn as it is again (jsdom keeps an
      // emptied margin in the attribute; the harness checks the page)
      cardHeight = () => 200
      next()
      expect(screen.getByText('different courses')).toBeInTheDocument()
      const after = screen.getByTestId('recap-fit')
      expect(after).toHaveAttribute('data-fit-scale', '1')
      expect(after.style.transform).toBe('')
    })

    test('a few px too tall at the floor: drawn that little bit under it, with no scroll and no cue', async () => {
      // 646 px: at 0.6 it is 387.6 px, 3.6 px over the room
      cardHeight = () => 646
      supabase.rpc.mockResolvedValue({ data: FULL, error: null })
      renderRecap()
      await screen.findByText('rounds posted')
      expect(screen.getByTestId('recap-fit')).toHaveAttribute('data-fit-scale', '0.594')
      expect(screen.queryByTestId('recap-scroll-row')).not.toBeInTheDocument()
      expect(screen.queryByTestId('recap-scroll-cue')).not.toBeInTheDocument()
    })

    test('too tall even at the floor: the box scrolls, with a cue in a row of its own under it, until its end', async () => {
      cardHeight = () => 1000
      supabase.rpc.mockResolvedValue({ data: FULL, error: null })
      renderRecap()
      await screen.findByText('rounds posted')
      const wrapper = screen.getByTestId('recap-fit')
      // 4 px shorter than at the floor (0.6): 0.596
      expect(wrapper).toHaveAttribute('data-fit-scale', '0.596')
      const stage = screen.getByTestId('recap-stage')
      const row = screen.getByTestId('recap-scroll-row')
      expect(screen.getByTestId('recap-scroll-cue')).toHaveTextContent('Scroll for more')
      // under the box, never in it (over the card)
      expect(stage).not.toContainElement(row)
      expect(stage.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(row.className).toMatch(/\bshrink-0\b/)
      // scrolled to its end, the cue goes and its row stays, so the box
      // doesn't grow back
      Object.defineProperty(stage, 'scrollHeight', { value: 616, configurable: true })
      Object.defineProperty(stage, 'clientHeight', { value: 368, configurable: true })
      stage.scrollTop = 248
      fireEvent.scroll(stage)
      expect(screen.queryByTestId('recap-scroll-cue')).not.toBeInTheDocument()
      expect(screen.getByTestId('recap-scroll-row')).toBeInTheDocument()
      // the next card starts at its top, with its cue
      next()
      expect(screen.getByText('different courses')).toBeInTheDocument()
      expect(stage.scrollTop).toBe(0)
      expect(screen.getByTestId('recap-scroll-cue')).toBeInTheDocument()
    })
  })

  // Review of the share-safe rule, round 7: a word wider than the card (a
  // typed partner's name of up to 40 letters, a 20-letter username) ran past
  // the screen's side; round 6's overflow-x-hidden then cut it there. Every
  // line of words that can hold a name wraps anywhere in a long word, and
  // the box is as it was before round 6 (it scrolls sideways only if
  // something still runs past it).
  test('long words wrap in the card, never past the screen\'s side', async () => {
    const LONG = 'dave.thompson.golfer@example.com'
    supabase.rpc.mockResolvedValue({
      data: {
        ...FULL,
        reactions_received: 0, comments_received: 0, fans: 0, biggest_fan: null, reactions_given: 0, comments_given: 0,
        top_partner: { id: null, username: null, full_name: null, avatar_url: null, name: LONG, rounds: 7 },
      },
      error: null,
    })
    renderRecap()
    await screen.findByText('rounds posted')
    const WRAP = '[overflow-wrap:anywhere]'
    const wraps = (el) => el.className.split(/\s+/).includes(WRAP)
    const stage = screen.getByTestId('recap-stage')
    expect(stage.className).not.toMatch(/overflow-x-hidden/)
    // every story card: the unit and `more` (under the big number), every
    // line, chip and footnote
    const notWrapping = []
    const units = []
    let seen = 0
    for (let i = 0; i < 12; i++) {
      const card = screen.getByTestId('recap-card')
      const head = within(card).queryByTestId('recap-card-head')
      if (!head) break
      seen += 1
      const texts = within(head).getAllByText(/\S/)
      const under = texts.slice(texts.indexOf(within(card).getByTestId('recap-card-big')) + 1)
      units.push(...under.map((el) => el.textContent))
      const parts = within(card).queryAllByTestId('recap-card-part').filter((el) => el.tagName !== 'UL')
      const chips = within(card).queryAllByRole('listitem')
      ;[...under, ...parts, ...chips].forEach((el) => { if (!wraps(el)) notWrapping.push(el.textContent) })
      next()
    }
    expect(seen).toBeGreaterThan(4)
    expect(notWrapping).toEqual([])
    // the crew card names the partner in its unit
    expect(units).toContain(`rounds with ${LONG}`)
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
    expect(supabase.rpc).toHaveBeenCalledWith('get_year_wrap', { p_year: recapYearFor(new Date()), p_tz: 'America/Los_Angeles' })
  })
})

describe('sharing', () => {
  test('a phone that can share files gets the image, and the text is the link alone', async () => {
    const share = jest.fn().mockResolvedValue(undefined)
    const canShare = jest.fn(() => true)
    setNavigatorShare(share, canShare)
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const { files, text } = share.mock.calls[0][0]
    expect(files).toHaveLength(1)
    expect(files[0]).toBeInstanceOf(File)
    expect(files[0].name).toBe('dogleg-2026-year-in-review.png')
    expect(files[0].type).toBe('image/png')
    expect(Object.keys(share.mock.calls[0][0]).sort()).toEqual(['files', 'text'])
    // the golfer's short link and nothing else: no words written for them
    expect(text).toBe('http://localhost/j/alex_fairway/r')
    // canShare was asked about the exact payload that was shared
    expect(canShare).toHaveBeenCalledWith(share.mock.calls[0][0])
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'poster' }))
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

  test('an iPhone that can\'t share files: the press-and-hold sheet, never a download', async () => {
    jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148')
    URL.createObjectURL = jest.fn(() => 'blob:recap')
    URL.revokeObjectURL = jest.fn()
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    const sheet = await screen.findByRole('dialog', { name: 'Save the poster' })
    expect(sheet).toHaveTextContent('Press and hold the picture, then tap Save to Photos.')
    expect(within(sheet).getByRole('img')).toHaveAttribute('src', 'blob:recap')
    expect(click).not.toHaveBeenCalled()
    expect(trackEvent).toHaveBeenCalledWith('recap_share', { year: 2026, method: 'save_sheet' })
    // Escape closes the sheet, not the story
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Share your 2026' })).toBeInTheDocument()
  })

  test('one share at a time: a second tap while the sheet is open does nothing', async () => {
    let finish
    const share = jest.fn(() => new Promise((resolve) => { finish = resolve }))
    setNavigatorShare(share, jest.fn(() => true))
    supabase.rpc.mockResolvedValue({ data: FULL, error: null })
    renderRecap()
    await goToShareCard()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    fireEvent.click(screen.getByRole('button', { name: /^(Share|Sharing…)$/ }))
    expect(share).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }))
    expect(share).toHaveBeenCalledTimes(2)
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

// The simpler version's picture (StoryFallback, on a phone that can't play
// the film, and after any engine failure) says what its own cards say
// (storyPicture, from v1's numbers; one film, founder 2026-12-05: what the
// golfer sees is what is shared). Never a course name, a date or another
// golfer
describe('the share image', () => {

  test('has the year, the headline numbers and the short invite link, and no one else', async () => {
    const recap = normalizeRecap(FULL)
    await drawRecapImage({ picture: storyPicture(recap), username: 'alex_fairway', inviteUrl: 'https://www.dogleg.io/join/alex_fairway?ch=recap', scale: 1 })
    for (const text of ['MY 2026 ON DOGLEG', '@alex_fairway', '42', 'rounds', '720 holes · 3,612 strokes · 9 courses', 'BEST ROUND', '79',
      '+7 vs par', 'HANDICAP', '13.1', 'down 3.1 since Jan', 'BIRDIES', '23', '+ 1 eagle', 'REACTIONS', '212', 'BADGES', '6',
      'WEEK STREAK', 'Play along in 2027', 'www.dogleg.io/j/alex_fairway/r']) {
      expect(drawnText).toContain(text)
    }
    const first = drawnText.join('|')
    // People type the printed link by hand: no query string to lose
    expect(first).not.toMatch(/\?ch=|\/join\//)
    // Other golfers' names, the best round's course and day, and where they
    // play most stay in the app; no averages
    expect(first).not.toMatch(/mike|sam|Balboa|Torrey|Most played|AVERAGE|Jul 4|July/)
    // a raw recap draws the same picture (read as the cards read it)
    drawnText.length = 0
    await drawRecapImage({ recap, username: 'alex_fairway', inviteUrl: 'https://www.dogleg.io/join/alex_fairway?ch=recap', scale: 1 })
    expect(drawnText.join('|')).toBe(first)
  })

  test('a handicap that went up is shown, plainly', async () => {
    const recap = normalizeRecap({ ...FULL, handicap: { start: 12.3, end: 13.4, change: 1.1 } })
    await drawRecapImage({ recap, username: 'alex_fairway', inviteUrl: 'https://www.dogleg.io/j/alex_fairway/r', scale: 1 })
    expect(drawnText).toContain('HANDICAP')
    expect(drawnText).toContain('13.4')
    expect(drawnText).toContain('from 12.3')
    const tile = recapShareTiles(recap).find((t) => t.label === 'HANDICAP')
    expect(tile).toEqual({ label: 'HANDICAP', value: '13.4', sub: 'from 12.3' })
    expect(drawnText.join(' ')).not.toMatch(/\b(up|worse|bad|lost)\b/i)
    // ...and none when "Your handicap" was off in the film before it failed
    expect(recapShareTiles(storyPicture(recap, { handicap: false })).map((t) => t.label)).not.toContain('HANDICAP')
  })

  test('the best round: v1\'s, as the best card says it; its to-par only at +9 or better; MY ROUND in a year of one round; a private one like any other', () => {
    const best = (over) => recapShareTiles(storyPicture(normalizeRecap({ ...FULL, ...over })))[0]
    expect(best({})).toEqual({ label: 'BEST ROUND', value: '79', sub: '+7 vs par' })
    expect(best({ best_round: { ...FULL.best_round, vs_par: 9 } }).sub).toBe('+9 vs par')
    expect(best({ best_round: { ...FULL.best_round, total_score: 84, vs_par: 12 } })).toEqual({ label: 'BEST ROUND', value: '84', sub: null })
    expect(best({ best_round: { ...FULL.best_round, is_private: true } })).toEqual({ label: 'BEST ROUND', value: '79', sub: '+7 vs par' })
    expect(best({ rounds: 1, best_round: { ...FULL.best_round, vs_par: 0 } })).toEqual({ label: 'MY ROUND', value: '79', sub: 'E vs par' })
    // no best round, no tile
    expect(recapShareTiles(storyPicture(normalizeRecap({ ...FULL, best_round: null, best_dogleg_round: null }))).map((t) => t.label)).not.toContain('BEST ROUND')
  })

  test("a course played only in private rounds isn't named", async () => {
    const recap = normalizeRecap({ ...FULL, most_played_course: { ...FULL.most_played_course, private_only: true } })
    await drawRecapImage({ recap, username: 'alex_fairway', inviteUrl: null, scale: 1 })
    expect(drawnText.join(' ')).not.toMatch(/Torrey/)
    expect(drawnText).toContain('www.dogleg.io')
  })

  test('six tiles at most, the most brag-worthy first; the best Dogleg Score only where a card shows it; never an average', () => {
    const labels = (raw) => recapShareTiles(storyPicture(normalizeRecap(raw))).map((t) => t.label)
    expect(labels(FULL)).toEqual(['BEST ROUND', 'HANDICAP', 'BIRDIES', 'REACTIONS', 'BADGES', 'WEEK STREAK'])
    // the best card's chip: the best Dogleg Score is the best round's own
    const own = { ...FULL, best_dogleg_round: { ...FULL.best_dogleg_round, id: 'r-best', dogleg_score: 9.1 } }
    expect(labels(own)).toEqual(['BEST ROUND', 'HANDICAP', 'BIRDIES', 'BEST DOGLEG SCORE', 'REACTIONS', 'BADGES'])
    expect(recapShareTiles(storyPicture(normalizeRecap(own))).find((t) => t.label === 'BEST DOGLEG SCORE')).toEqual({ label: 'BEST DOGLEG SCORE', value: '9.1', sub: 'out of 10' })
    // "Your best day" (no best round): the best Dogleg Score in its place
    expect(labels({ ...FULL, best_round: null })).toEqual(['HANDICAP', 'BIRDIES', 'BEST DOGLEG SCORE', 'REACTIONS', 'BADGES', 'WEEK STREAK'])
    // fewer things to say, fewer tiles
    expect(labels({ ...FULL, reactions_received: 0, achievements_count: 0, achievements: [], longest_streak_weeks: 1 })).toEqual(['BEST ROUND', 'HANDICAP', 'BIRDIES'])
    expect(labels(FULL).join(' ')).not.toMatch(/AVERAGE/)
  })

  // v1's counts, as the highlights card says them (only with hole scores);
  // a year without a birdie has no big "0" (an eagle or a hole in one alone
  // gets its own tile). v1 counts holes in one among the eagles; the tile
  // and the card both name them apart ("+ 1 eagle, 1 hole in one", and the
  // card's "1 eagle" and "1 hole in one"; review of the one film: the card
  // said "2 eagles")
  test('the birdies: v1\'s counts, as the highlights card, and no BIRDIES 0 tile', () => {
    const UNDER = ['BIRDIE', 'BIRDIES', 'EAGLE', 'EAGLES', 'HOLE IN ONE', 'HOLES IN ONE']
    const tile = (birdies, eagles, aces, over = {}) => recapShareTiles(storyPicture(normalizeRecap({ ...FULL, birdies, eagles, aces, ...over })))
      .find((t) => UNDER.includes(t.label)) || null
    expect(tile(23, 1, 0)).toEqual({ label: 'BIRDIES', value: '23', sub: '+ 1 eagle' })
    expect(tile(3, 2, 1)).toEqual({ label: 'BIRDIES', value: '3', sub: '+ 1 eagle, 1 hole in one' })
    expect(tile(2, 3, 2).sub).toBe('+ 1 eagle, 2 holes in one')
    expect(tile(3, 1, 1).sub).toBe('+ 1 hole in one')
    expect(tile(3, 2, 0).sub).toBe('+ 2 eagles')
    expect(tile(3, 0, 0).sub).toBeNull()
    expect(tile(1, 0, 0)).toEqual({ label: 'BIRDIE', value: '1', sub: null })
    expect(tile(0, 0, 0)).toBeNull()
    expect(tile(0, 1, 0)).toEqual({ label: 'EAGLE', value: '1', sub: null })
    expect(tile(0, 3, 0)).toEqual({ label: 'EAGLES', value: '3', sub: null })
    expect(tile(0, 1, 1)).toEqual({ label: 'HOLE IN ONE', value: '1', sub: null })
    expect(tile(0, 2, 1)).toEqual({ label: 'EAGLES', value: '2', sub: 'incl. 1 hole in one' })
    // no hole-by-hole scores: no highlights card about birdies, no tile
    expect(tile(23, 1, 0, { holes_with_scores: 0 })).toBeNull()
    // the highlights card counts them as its tile does
    const card = (birdies, eagles, aces) => buildStoryCards(normalizeRecap({ ...FULL, birdies, eagles, aces })).find((c) => c.key === 'highlights')
    const said = (c) => [c.big, c.unit, ...c.chips.filter((x) => /eagle|hole in one|holes in one/.test(x))]
    expect(said(card(3, 2, 1))).toEqual(['3', 'birdies', '🦅 1 eagle', '🎯 1 hole in one'])
    expect(said(card(3, 1, 1))).toEqual(['3', 'birdies', '🎯 1 hole in one'])
    expect(said(card(2, 3, 2))).toEqual(['2', 'birdies', '🦅 1 eagle', '🎯 2 holes in one'])
    expect(said(card(0, 1, 1))).toEqual(['1', 'hole in one'])
    expect(said(card(0, 2, 2))).toEqual(['2', 'holes in one'])
    expect(said(card(0, 2, 1))).toEqual(['2', 'eagles', '🎯 incl. 1 hole in one'])
    expect(said(card(0, 3, 0))).toEqual(['3', 'eagles'])
  })

  // For every persona: each tile is a number one of the story's cards says,
  // and every number the cards say that has a tile has it (at most six, in
  // the tiles' order)
  test.each(Object.keys(PERSONAS))('%s: the picture says what the cards say', (id) => {
    const recap = normalizeRecap(JSON.parse(JSON.stringify(PERSONAS[id].raw)), 2026)
    const cards = buildStoryCards(recap)
    const card = (key) => cards.find((c) => c.key === key) || null
    const pic = storyPicture(recap)
    const tiles = recapShareTiles(pic)
    // the courses line: the "Where you played" card's number
    expect(pic.courses > 0 ? String(pic.courses) : null).toBe(card('courses') ? card('courses').big : null)
    const best = card('best')
    const ownBest = best && best.eyebrow !== 'Your best day' ? best : null
    const h = card('highlights')
    const under = h && /^(birdies?|eagles?|holes? in one)$/.test(h.unit) ? h : null
    const dog = (best?.chips || []).find((c) => /best Dogleg Score/.test(c)) || (best?.eyebrow === 'Your best day' ? best.big : null)
    const social = card('social')
    const reactions = social && /^reactions? on your rounds$/.test(social.unit) ? social.big : null
    const badges = recap.achievements_count > 0
    const streak = (card('intro').lines || []).find((l) => /weeks in a row with a round$/.test(l)) || null
    const expected = [
      ownBest && ['BEST ROUND|MY ROUND', ownBest.big, (ownBest.chips || []).find((c) => /vs par$/.test(c)) || null],
      card('handicap') && ['HANDICAP', card('handicap').big],
      under && ['BIRDIES?|EAGLES?|HOLES? IN ONE', under.big],
      dog && ['BEST DOGLEG SCORE', String(dog).match(/\d+\.\d/)[0]],
      reactions && ['REACTIONS', reactions],
      badges && ['BADGES', String(recap.achievements_count)],
      streak && ['WEEK STREAK', streak.match(/^(\d+)/)[1]],
    ].filter(Boolean).slice(0, 6)
    expect(tiles.map((t) => [t.label, t.value])).toEqual(expected.map(([label, value]) => [expect.stringMatching(new RegExp(`^(${label})$`)), value]))
    // the best round's "vs par": the best card's chip
    const bestTile = tiles.find((t) => /^(BEST ROUND|MY ROUND)$/.test(t.label)) || null
    expect(bestTile ? bestTile.sub : null).toBe(ownBest ? expected[0][2] : null)
    // never a name or a date
    expect(JSON.stringify(tiles)).not.toMatch(/[A-Z][a-z]+ \d{1,2}\b|Papago|Torrey|should_not_show|Should Not Show/)
  })
})

// Review round 5: many pictures have an odd number of tiles; the last one
// sat alone on the left of its row, then (round 5) alone in the middle of
// it. A picture has 0 to 6 tiles: an odd last one spans its whole row, as
// on the film's end card. Review of the rule, round 0: one row was 112
// u tall at the top of the band, over 186 u of bare green, and in a tile
// the number sat at the top and its line at the bottom; now one row is 170
// u, two rows fill the band, the block sits in the band's middle, and
// inside a tile the label, number and line are one block in its middle
test('the picture\'s tiles: two to a row, an odd last one across the row, in the middle of the band', async () => {
  const boxes = (n) => pictureTiles(n).map((b) => [b.x, b.w])
  expect(boxes(1)).toEqual([[20, 320]])
  expect(boxes(2)).toEqual([[20, 154], [186, 154]])
  expect(boxes(3)).toEqual([[20, 154], [186, 154], [20, 320]])
  expect(boxes(4)).toEqual([[20, 154], [186, 154], [20, 154], [186, 154]])
  expect(boxes(5)[4]).toEqual([20, 320])
  expect(boxes(6).map((b) => b[1])).toEqual([154, 154, 154, 154, 154, 154])
  // one row: tall, with a big number, in the middle of the band (262-542)
  expect(pictureTiles(2).map((b) => [b.y, b.h, b.valuePx])).toEqual([[317, 170, 56], [317, 170, 56]])
  expect(pictureTiles(4).map((b) => [b.y, b.h, b.valuePx])).toEqual([[262, 135, 48], [262, 135, 48], [407, 135, 48], [407, 135, 48]])
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const t = pictureTiles(n)
    const last = t[t.length - 1]
    // never past the link's pill (at 560), never on each other, as much
    // room above the block as below it
    expect(last.y + last.h).toBeLessThanOrEqual(548)
    expect(Math.abs((t[0].y - 262) - (542 - last.y - last.h))).toBeLessThanOrEqual(1)
    t.forEach((a, i) => t.slice(i + 1).forEach((b) => {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
      expect(apart).toBe(true)
    }))
  }
  const at = []
  HTMLCanvasElement.prototype.getContext.mockImplementation(() => new Proxy({}, {
    get(target, prop) {
      if (prop === 'fillText') return (text, x, y) => at.push([String(text), x, y])
      if (prop === 'measureText') return (text) => ({ width: String(text).length * 8 })
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop() {} })
      if (prop in target) return target[prop]
      return () => {}
    },
  }))
  const x = (label) => at.find(([t]) => t === label)[1]
  const y = (label) => at.find(([t]) => t === label)[2]
  const three = normalizeRecap({ ...FULL, reactions_received: 0, achievements_count: 0, achievements: [], longest_streak_weeks: 1 })
  await drawRecapImage({ picture: storyPicture(three), username: 'alex_fairway', inviteUrl: null, scale: 1 })
  expect(['BEST ROUND', 'HANDICAP', 'BIRDIES'].map(x)).toEqual([32, 198, 32])
  // a row's labels and numbers line up, a tile's block sits in its middle
  // (BEST ROUND and HANDICAP: 135 u tall from 262, a block of 18 + 38 + 10
  // + 11 = 77 u, so the label at 262 + 29)
  expect(['BEST ROUND', 'HANDICAP'].map(y)).toEqual([291, 291])
  expect(['79', '13.1'].map(y)).toEqual([309, 309])
  expect(y('+7 vs par')).toBe(357)
  at.length = 0
  await drawRecapImage({ picture: storyPicture(normalizeRecap(FULL)), username: 'alex_fairway', inviteUrl: null, scale: 1 })
  // six tiles: three rows of two, inside the band (262-542)
  const six = ['BEST ROUND', 'HANDICAP', 'BIRDIES', 'REACTIONS', 'BADGES', 'WEEK STREAK']
  expect(six.map(x)).toEqual([32, 198, 32, 198, 32, 198])
  expect(six.map(y).every((v) => v >= 262 && v <= 542)).toBe(true)
  expect([y('BEST ROUND'), y('BIRDIES'), y('BADGES')]).toEqual([...new Set([y('BEST ROUND'), y('BIRDIES'), y('BADGES')])])
  expect(y('WEEK STREAK')).toBe(y('BADGES'))
  const lastRow = pictureTiles(6)[5]
  expect(lastRow.y + lastRow.h).toBeLessThanOrEqual(542)
  // no tiles at all (one 12-hole round, no reactions, no handicap): the
  // big number moves down into the band
  at.length = 0
  const bare = normalizeRecap({
    ...FULL, rounds: 1, holes: 12, strokes: 61, courses: 0, reactions_received: 0, achievements_count: 0, achievements: [], longest_streak_weeks: 1,
    best_round: null, best_dogleg_round: null, holes_with_scores: 0, handicap: { start: null, end: null, change: null },
  })
  await drawRecapImage({ picture: storyPicture(bare), username: 'alex_fairway', inviteUrl: null, scale: 1 })
  expect(y('1')).toBe(274)
  expect(y('12 holes · 61 strokes')).toBe(378)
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
    // and rounds already played this year go in through the film's add-rounds form
    expect(screen.getByRole('link', { name: 'Add rounds you played in 2026' })).toHaveAttribute('href', '/recent-rounds?from=recap')

    fireEvent.click(screen.getByRole('link', { name: 'Post a round' }))
    expect(await screen.findByText('Add a round')).toBeInTheDocument()
  })

  test("the invite button there sends invite_share (from 'recap', and how: share or copy)", async () => {
    supabase.rpc.mockResolvedValue({ data: EMPTY, error: null })
    setNavigatorShare(jest.fn().mockResolvedValue(undefined), undefined)
    const { unmount } = renderRecap()
    fireEvent.click(await screen.findByRole('button', { name: 'Invite your golf buddies' }))
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'recap', method: 'share' }))
    expect(navigator.share).toHaveBeenCalledWith({ url: expect.stringContaining('ch=recap') })
    unmount()

    // No share sheet: the link is copied
    setNavigatorShare(undefined, undefined)
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      renderRecap()
      fireEvent.click(await screen.findByRole('button', { name: 'Invite your golf buddies' }))
      await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('invite_share', { from: 'recap', method: 'copy' }))
    } finally {
      delete navigator.clipboard
    }
    // never the golfer's username
    expect(JSON.stringify(trackEvent.mock.calls.filter(([name]) => name === 'invite_share'))).not.toContain('alex_fairway')
  })

  test('no rounds in a year that is over: the next year starts now', async () => {
    supabase.rpc.mockResolvedValue({ data: { ...EMPTY, through: '2026-12-31', complete: true }, error: null })
    renderRecap()
    expect(await screen.findByRole('heading', { name: 'No rounds in 2026' })).toBeInTheDocument()
    expect(screen.getByText('Post a round and your 2027 story starts now.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Add rounds you played/ })).not.toBeInTheDocument()
  })

  test('a database without either function yet: "almost ready", nothing logged', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    answerByName({
      get_year_wrap: { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_year_wrap' } },
      get_year_recap: { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_year_recap' } },
    })
    renderRecap()
    expect(await screen.findByRole('heading', { name: 'Your year in review is almost ready' })).toBeInTheDocument()
    expect(console.error).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the feed' }))
    expect(await screen.findByText('The Feed')).toBeInTheDocument()
  })

  test('both failing says so, and Retry tries again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const boom = { data: null, error: { code: '500', message: 'boom' } }
    let calls = 0
    supabase.rpc.mockImplementation((name) => {
      calls += 1
      if (calls <= 2) return Promise.resolve(boom) // get_year_wrap, then get_year_recap
      return Promise.resolve(name === 'get_year_wrap' ? { data: FULL, error: null } : boom)
    })
    renderRecap()
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('heading', { name: "Couldn't load your year" })).toBeInTheDocument()
    expect(supabase.rpc.mock.calls.map(([name]) => name)).toEqual(['get_year_wrap', 'get_year_recap'])
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('rounds posted')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledTimes(3)
  })

  test('get_year_wrap not there yet: the v1 call, then the story', async () => {
    answerByName({
      get_year_wrap: { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.get_year_wrap' } },
      get_year_recap: { data: FULL, error: null },
    })
    renderRecap()
    expect(await screen.findByText('rounds posted')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenLastCalledWith('get_year_recap', { p_year: 2026 })
    expect(reportError).not.toHaveBeenCalled()
    expect(trackEvent).toHaveBeenCalledWith('recap_view', { year: 2026, has_rounds: true, source: 'v1', film: false, fallback: 'PGRST202' })
  })

  test('get_year_wrap failing (42703): the v1 call, then the story, not the Retry card', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    answerByName({
      get_year_wrap: { data: null, error: { code: '42703', message: 'column "x" does not exist' } },
      get_year_recap: { data: FULL, error: null },
    })
    renderRecap()
    expect(await screen.findByText('rounds posted')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(supabase.rpc.mock.calls.map(([name]) => name)).toEqual(['get_year_wrap', 'get_year_recap'])
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(trackEvent).toHaveBeenCalledWith('recap_view', expect.objectContaining({ source: 'v1', fallback: '42703' }))
  })

  test('signed out: the Retry card, and no fallback call', async () => {
    answerByName({ get_year_wrap: { data: null, error: { code: 'PGRST301', message: 'JWT expired' } } })
    renderRecap()
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByRole('heading', { name: "Couldn't load your year" })).toBeInTheDocument()
    expect(supabase.rpc.mock.calls.map(([name]) => name)).toEqual(['get_year_wrap'])
  })
})

describe('the film', () => {
  let canvasMock
  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext.mockRestore()
    HTMLCanvasElement.prototype.toBlob.mockRestore()
    canvasMock = installCanvasMock()
    filmSupport.mockReturnValue(true)
    URL.createObjectURL = jest.fn(() => 'blob:poster')
    URL.revokeObjectURL = jest.fn()
  })
  afterEach(() => canvasMock.restore())

  test('a browser that can play it gets the film: the canvas, not the story', async () => {
    supabase.rpc.mockResolvedValue({ data: PERSONAS.typical.raw, error: null })
    renderRecap()
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('film-canvas')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('region', { name: 'Your 2026 on Dogleg' })).toBeInTheDocument()
    expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_view', { year: 2026, has_rounds: true, source: 'v2', film: true })
    expect(document.body.style.overflow).toBe('hidden')
  })

  // The film starts sooner (review of the slow start): its font, the dog
  // and the map's outlines load while the year's data does, and the film
  // waits for those same loads instead of starting its own
  test('the film\'s font, dog and map outlines start loading as the page opens, and the film uses those same loads', async () => {
    let answer
    supabase.rpc.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    // (the dog loads)
    global.Image = class {
      set src(value) {
        this._src = value
        if (value) setTimeout(() => this.onload && this.onload(), 0)
      }

      get src() { return this._src }
    }
    renderRecap()
    // the year's data not in yet: already asked for, and the assets with it
    expect(screen.getByRole('status')).toHaveTextContent('Adding up your year…')
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(loadFilmAssets).toHaveBeenCalledTimes(1)
    expect(loadBasemap).toHaveBeenCalledTimes(1)
    const early = loadFilmAssets.mock.results[0].value
    await act(async () => { answer({ data: PERSONAS.typical.raw, error: null }) })
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    // the film's own call: the same load, not a second one
    expect(loadFilmAssets).toHaveBeenCalledTimes(2)
    expect(loadFilmAssets.mock.results[1].value).toBe(early)
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.anything())
  })

  test('get_year_wrap: asked for once per golfer, year and Retry; a golfer\'s answer that comes after someone else signed in is never shown', async () => {
    const answers = []
    supabase.rpc.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
    const { rerenderRecap } = renderRecap()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    // (the same golfer, drawn again: no new request)
    rerenderRecap()
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    mockAuth = { user: { id: 'someone-else' }, profile: { id: 'someone-else', username: 'pat_links' }, profileLoading: false }
    rerenderRecap()
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    // the first golfer's year comes back now: dropped
    await act(async () => { answers[0]({ data: PERSONAS.typical.raw, error: null }) })
    expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Adding up your year…')
    expect(trackEvent).not.toHaveBeenCalledWith('recap_view', expect.anything())
    // the golfer signed in now: theirs
    await act(async () => { answers[1]({ data: EMPTY, error: null }) })
    expect(await screen.findByRole('heading', { name: 'No rounds in 2026 yet' })).toBeInTheDocument()
    expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_view', expect.objectContaining({ has_rounds: false }))
  })

  // A render React throws away before it shows the page (a cold open
  // straight onto /recap draws the page several times while the profile
  // loads) asks with the same request as the one it keeps: one
  // get_year_wrap per opening (review of the faster start: up to 4).
  // StrictMode draws every render twice and runs the effects twice
  test('get_year_wrap: one request per opening, also when React draws the page more than once before it shows it', async () => {
    supabase.rpc.mockResolvedValue({ data: PERSONAS.typical.raw, error: null })
    render(<StrictMode>{recapTree('/recap?year=2026')}</StrictMode>)
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    expect(supabase.rpc.mock.calls.map(([name]) => name)).toEqual(['get_year_wrap'])
    // leaving and opening the page again asks again (never an old answer)
    cleanup()
    supabase.rpc.mockClear()
    renderRecap()
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    expect(supabase.rpc.mock.calls.map(([name]) => name)).toEqual(['get_year_wrap'])
  })

  test('yearWrapRequest: one request per key until the page has it; another key, or one the page took, asks again', () => {
    supabase.rpc.mockImplementation(() => new Promise(() => {}))
    const a = yearWrapRequest('me|2026|0', 2026)
    // (a render that is thrown away, then the one that is kept)
    expect(yearWrapRequest('me|2026|0', 2026)).toBe(a)
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    const b = yearWrapRequest('me|2026|1', 2026)
    expect(b).not.toBe(a)
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
    // the page took it: the next opening asks again
    forgetYearWrapRequest(b)
    expect(yearWrapRequest('me|2026|1', 2026)).not.toBe(b)
    expect(supabase.rpc).toHaveBeenCalledTimes(3)
    // (forgetting one it no longer keeps changes nothing)
    const c = yearWrapRequest('me|2026|1', 2026)
    forgetYearWrapRequest(b)
    expect(yearWrapRequest('me|2026|1', 2026)).toBe(c)
    expect(supabase.rpc).toHaveBeenCalledTimes(3)
  })

  test('yearWrapRequest: a request no page took is not given to a page opened much later', () => {
    supabase.rpc.mockImplementation(() => new Promise(() => {}))
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const a = yearWrapRequest('me|2026|0', 2026)
    now.mockReturnValue(1_000_000 + 29_000)
    expect(yearWrapRequest('me|2026|0', 2026)).toBe(a)
    now.mockReturnValue(1_000_000 + 31_000)
    expect(yearWrapRequest('me|2026|0', 2026)).not.toBe(a)
    expect(supabase.rpc).toHaveBeenCalledTimes(2)
  })

  test('a profile that loads after the year\'s data: the film waits for it, and has the @username and link', async () => {
    mockAuth = { user: { id: 'me' }, profile: null, profileLoading: true }
    supabase.rpc.mockResolvedValue({ data: PERSONAS.typical.raw, error: null })
    const { rerenderRecap } = renderRecap()
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_view', expect.objectContaining({ film: true })))
    // the year is here, the profile isn't: still preparing, no film yet
    expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
    mockAuth = SIGNED_IN
    rerenderRecap()
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    const drewHandle = () => canvasMock.contexts.some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /@alex_fairway/.test(String(e[1]))))
    await waitFor(() => expect(drewHandle()).toBe(true))
  })

  test('a profile that never comes: the film starts anyway after a few seconds, without a handle', async () => {
    jest.useFakeTimers()
    try {
      mockAuth = { user: { id: 'me' }, profile: null, profileLoading: true }
      supabase.rpc.mockResolvedValue({ data: PERSONAS.typical.raw, error: null })
      renderRecap()
      await act(async () => { await Promise.resolve() })
      await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_view', expect.objectContaining({ film: true })))
      expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
      await act(async () => { jest.advanceTimersByTime(3900) })
      expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
      for (let i = 0; i < 100 && !screen.queryByTestId('film-canvas'); i++) {
        // eslint-disable-next-line no-await-in-loop
        await act(async () => { jest.advanceTimersByTime(100); await Promise.resolve() })
      }
      expect(screen.getByTestId('film-canvas')).toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  })

  // The page starts loading the photos part's photos as soon as the year's
  // data is there, before the film (and a late profile). Closing it before
  // any film was shown must still let them go (YearRecap's own cleanup;
  // FilmView's only runs once a film was shown)
  test('closing the page while it waits for the profile frees the photos it started loading', async () => {
    const started = []
    global.Image = class {
      constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000 }
      set src(value) {
        this._src = value
        if (!value) return
        started.push(value)
        setTimeout(() => this.onload && this.onload(), 0)
      }
      get src() { return this._src }
      decode() { return Promise.resolve() }
    }
    try {
      mockAuth = { user: { id: 'me' }, profile: null, profileLoading: true }
      supabase.rpc.mockResolvedValue({ data: rawWithPhotos('typical'), error: null })
      const { unmount } = renderRecap()
      await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_view', expect.objectContaining({ film: true })))
      const photos = () => started.filter((src) => /round-photos/.test(src))
      await waitFor(() => expect(photos().length).toBeGreaterThan(0))
      const first = photos()[0]
      // (its film-sized copy, from storage's image service)
      expect(first).toMatch(/\/storage\/v1\/render\/image\/public\/round-photos\/[^?]+\?width=720&height=720&resize=contain&quality=80$/)
      const url = first.replace('/storage/v1/render/image/public/', '/storage/v1/object/public/').split('?')[0]
      // the page's own copy (no second download), shrunk and kept
      const photo = await loadPhoto(url)
      expect(photo.canvas.width).toBeGreaterThan(0)
      expect(started.filter((src) => src === first)).toHaveLength(1)
      // still waiting for the profile: no film was ever shown
      expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
      unmount()
      expect(photo.canvas.width).toBe(0)
      // and a later film downloads it again
      await loadPhoto(url)
      expect(started.filter((src) => src === first)).toHaveLength(2)
    } finally {
      releasePhotos()
    }
  })

  test.each(['v1Only', 'v1NoBest', 'v1Bare', 'v1Up'])('the lite film for %s plays without throwing', async (id) => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    supabase.rpc.mockResolvedValue({ data: PERSONAS[id].raw, error: null })
    renderRecap()
    expect(await screen.findByTestId('film-canvas')).toBeInTheDocument()
    expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.anything())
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
    // a handicap that went up: the number and where it started, and no line under it
    expect(cards[2]).toMatchObject({ big: '20.6', unit: 'handicap index, from 20.0 in January', lines: [] })
  })

  test('reactions and comments: the comments finish the unit (`more`), the lines start with the fan', () => {
    const social = buildStoryCards(normalizeRecap(FULL)).find((c) => c.key === 'social')
    expect(social).toMatchObject({ big: '212', unit: 'reactions on your rounds', more: 'and 48 comments, from 17 golfers' })
    expect(social.lines[0]).toBe('Biggest fan: @mike (34 reactions)')
    expect(social.lines.join(' ')).not.toMatch(/comments, from/)
  })

  test('the best round\'s chips: its own Dogleg Score only, to par only at +9 or better', () => {
    const same = buildStoryCards(normalizeRecap({ ...FULL, best_dogleg_round: { ...FULL.best_dogleg_round, id: 'r-best' } }))
    expect(same.find((c) => c.key === 'best').chips).toEqual(['+7 vs par', '🐶 9.4/10 best Dogleg Score'])
    const high = buildStoryCards(normalizeRecap({ ...FULL, best_round: { ...FULL.best_round, vs_par: 10 } }))
    expect(high.find((c) => c.key === 'best').chips).toEqual([])
  })

  // A year of one round: "Your round", as the film says "My round" and the
  // pictures MY ROUND (review of the share-safe rule, round 4: the card
  // said "Your best round" next to a picture saying MY ROUND)
  test('a year of one round: "Your round", never "Your best round"', () => {
    const one = buildStoryCards(normalizeRecap({ ...FULL, rounds: 1, rounds_by_month: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0] }))
    expect(one.find((c) => c.key === 'best')).toMatchObject({ eyebrow: 'Your round', big: '79' })
    expect(buildStoryCards(normalizeRecap({ ...FULL, rounds: 2 })).find((c) => c.key === 'best').eyebrow).toBe('Your best round')
  })

  test('a first handicap, a plus handicap, and badges without hole-by-hole scores', () => {
    const first = buildStoryCards(normalizeRecap({ year: 2026, rounds: 5, courses: 2, handicap: { start: null, end: 24.3, change: null } }))
    expect(first.find((c) => c.key === 'handicap')).toMatchObject({ big: '24.3', unit: 'your Dogleg handicap', lines: ['Earned this year. Now watch it drop.'] })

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
    expect(social).toMatchObject({ big: '4', unit: 'comments on your rounds', more: null })
    expect(social.lines).toContain('Biggest fan: @bob (4 comments)')
    expect(social.lines.join(' ')).not.toMatch(/0 reactions/)
  })

  // Review of the share-safe rule, round 6: a narrow card wrapped "...
  // Golf Resort · Nov" over "22", and on its side opened a line with
  // "· Apr 12". The day and the dot are held to their words.
  test('the best round\'s place and day never break inside the day or before the dot', () => {
    const NB = '\u00a0'
    const cards = buildStoryCards(normalizeRecap(FULL))
    expect(cards.find((c) => c.key === 'best').lines).toEqual([`Balboa Park Golf Course${NB}·${NB}Jul${NB}4`])
    // no place: the day alone; no day: the place alone
    const noPlace = buildStoryCards(normalizeRecap({ ...FULL, best_round: { ...FULL.best_round, course_name: null, club_name: null, played_at: '2026-11-22' } }))
    expect(noPlace.find((c) => c.key === 'best').lines).toEqual([`Nov${NB}22`])
    const noDay = buildStoryCards(normalizeRecap({ ...FULL, best_round: { ...FULL.best_round, played_at: null } }))
    expect(noDay.find((c) => c.key === 'best').lines).toEqual(['Balboa Park Golf Course'])
    // the best day (no best round) too
    const dog = buildStoryCards(normalizeRecap({ ...FULL, best_round: null }))
    expect(dog.find((c) => c.key === 'best').lines).toEqual([`Torrey Pines Golf Course${NB}·${NB}Aug${NB}2`])
  })

  // Review of the share-safe rule, round 8: round 7's
  // [overflow-wrap:anywhere] broke a place word too long for the card
  // anywhere in "<last word> · Apr 12", the date too ("Apr 1" over "2" for
  // a 26-letter word at 320 wide). The card draws the day in a span that
  // never wraps; the line reads as before.
  test('the best round\'s card draws its day in a span that never wraps', async () => {
    const NB = '\u00a0'
    const LONG = 'Golfclub Mittelrheinischerbademsxxx'
    supabase.rpc.mockResolvedValue({ data: { ...FULL, best_round: { ...FULL.best_round, course_name: null, club_name: LONG } }, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    next()
    next()
    expect(screen.getByText('Your best round')).toBeInTheDocument()
    const day = screen.getByTestId('recap-card-day')
    expect(day.tagName).toBe('SPAN')
    expect(day.className.split(/\s+/)).toContain('whitespace-nowrap')
    expect(day.textContent).toBe(`Jul${NB}4`)
    // the line: the place, the dot and then the day, wrapping anywhere in
    // the place's long word
    const line = screen.getAllByTestId('recap-card-part').find((el) => el.textContent === `${LONG}${NB}·${NB}Jul${NB}4`)
    expect(within(line).getByTestId('recap-card-day')).toBe(day)
    expect(line.className.split(/\s+/)).toContain('[overflow-wrap:anywhere]')
    // no other card has one
    let more = 0
    while (screen.queryByRole('button', { name: 'Next ›' }) && more < 12) {
      next()
      more += 1
      expect(screen.queryByTestId('recap-card-day')).not.toBeInTheDocument()
    }
    expect(more).toBeGreaterThan(2)
  })

  test('a best round with no place: its day alone, as a plain line', async () => {
    supabase.rpc.mockResolvedValue({ data: { ...FULL, best_round: { ...FULL.best_round, course_name: null, club_name: null } }, error: null })
    renderRecap()
    await screen.findByText('rounds posted')
    next()
    next()
    expect(screen.getByText('Your best round')).toBeInTheDocument()
    expect(screen.queryByTestId('recap-card-day')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('recap-card-part').map((el) => el.textContent.replace(/\s+/g, ' '))).toContain('Jul 4')
  })

  test('no rounds: no story cards', () => {
    expect(buildStoryCards(normalizeRecap(EMPTY))).toEqual([])
    expect(buildStoryCards(null)).toEqual([])
  })
})
