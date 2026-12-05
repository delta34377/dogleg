import { Profiler } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import FilmView, { fallbackHandicapTile, shareHandicapTile, standInShare } from './FilmView'
import { trackEvent } from '../../utils/track'
import { reportError } from '../../utils/monitoring'
import { isRecapSeason, normalizeRecap, recapYearFor } from '../../services/recapService'
import { probeVideo, exportFilm } from '../../recap/film/exportFilm'
import { renderPoster } from '../../recap/film/poster'
import { prepareFilm } from '../../recap/film/prepare'
import { validatePlan } from '../../recap/film/validate'
import { buildFilmData } from '../../recap/derive'
import { forAudience } from '../../recap/audience'
import { planFilm } from '../../recap/plan'
import { buildPersona, loadPersona } from '../../recap/__fixtures__/personas'
import { normalizeWrap } from '../../recap/normalizeWrap'
import { recapShareTiles } from './StoryFallback'
import { installCanvasMock } from '../../recap/__fixtures__/recordingCtx'
import { rawWithPhotos, withoutPhotos } from '../../recap/__fixtures__/photos'
import { PERSONAS } from '../../recap/__fixtures__/personas'
import { loadFilmAssets } from '../../recap/film/fonts'

// FilmView: the film's conductor. Every way the engine can fail ends in
// something that works (the v1 story, a dropped part, the v1 share card as
// the poster, the poster instead of the video), the poster and the video are
// never drawn at the same time, and the video is only made when it can be.
// The real engine runs on persona data; the exporter and (where noted) the
// poster are mocked.
jest.mock('../../utils/track', () => ({ trackEvent: jest.fn() }))
jest.mock('../../utils/monitoring', () => ({ reportError: jest.fn() }))
// The end screen offers "Add past rounds" only in the recap season of the
// film's year: pinned here, so the tests don't depend on today's date
// (verify round 3: the test failed outside 1 Dec - 15 Jan)
jest.mock('../../services/recapService', () => ({
  ...jest.requireActual('../../services/recapService'),
  isRecapSeason: jest.fn(),
  recapYearFor: jest.fn(),
}))
jest.mock('../../recap/film/exportFilm', () => ({ probeVideo: jest.fn(), exportFilm: jest.fn(), preloadEncoder: jest.fn(() => Promise.resolve(true)) }))
jest.mock('../../recap/film/poster', () => ({ renderPoster: jest.fn() }))
jest.mock('../../recap/film/prepare', () => {
  const actual = jest.requireActual('../../recap/film/prepare')
  return { ...actual, prepareFilm: jest.fn(), actualPrepareFilm: actual.prepareFilm }
})
jest.mock('../../recap/film/validate', () => {
  const actual = jest.requireActual('../../recap/film/validate')
  return { ...actual, validatePlan: jest.fn(), actualValidatePlan: actual.validatePlan }
})
jest.mock('../../recap/derive', () => {
  const actual = jest.requireActual('../../recap/derive')
  return { ...actual, buildFilmData: jest.fn(), actualBuildFilmData: actual.buildFilmData }
})
jest.mock('../../recap/film/fonts', () => {
  const actual = jest.requireActual('../../recap/film/fonts')
  return { ...actual, loadFilmAssets: jest.fn(), actualLoadFilmAssets: actual.loadFilmAssets }
})
jest.mock('./FilmPlayer', () => {
  const actual = jest.requireActual('./FilmPlayer')
  const { createElement: h } = jest.requireActual('react')
  return {
    __esModule: true,
    ...actual,
    default: function MaybeBrokenPlayer(props) {
      if (global.__breakPlayer) throw new Error('render broke')
      return h(actual.default, props)
    },
  }
})

const { actualPrepareFilm } = jest.requireMock('../../recap/film/prepare')
const { actualValidatePlan } = jest.requireMock('../../recap/film/validate')
const { actualBuildFilmData } = jest.requireMock('../../recap/derive')
const { actualLoadFilmAssets } = jest.requireMock('../../recap/film/fonts')

const PNG = new Blob(['png'], { type: 'image/png' })
let canvasMock
let originalImage

beforeEach(() => {
  canvasMock = installCanvasMock()
  isRecapSeason.mockReturnValue(true)
  recapYearFor.mockReturnValue(2026)
  prepareFilm.mockImplementation(actualPrepareFilm)
  validatePlan.mockImplementation(actualValidatePlan)
  buildFilmData.mockImplementation(actualBuildFilmData)
  loadFilmAssets.mockImplementation(actualLoadFilmAssets)
  renderPoster.mockImplementation(async () => PNG)
  probeVideo.mockResolvedValue({ ok: true, width: 1080, height: 1920, bitrate: 2500000, scale: 3 })
  exportFilm.mockImplementation(() => new Promise(() => {}))
  originalImage = global.Image
  global.Image = class {
    set src(value) {
      this._src = value
      setTimeout(() => this.onerror && this.onerror(new Error('no images in tests')), 0)
    }
  }
  let n = 0
  URL.createObjectURL = jest.fn(() => `blob:poster-${++n}`)
  URL.revokeObjectURL = jest.fn()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  global.__breakPlayer = false
})

afterEach(() => {
  jest.useRealTimers()
  global.Image = originalImage
  global.__breakPlayer = false
  canvasMock.restore()
  jest.restoreAllMocks()
})

function persona(id, { video = false } = {}) {
  const p = loadPersona(id)
  if (p.wrap) p.wrap.settings.video = video
  return p
}

function WhereAmI() {
  const location = useLocation()
  return <pre data-testid="where">{JSON.stringify({ path: `${location.pathname}${location.search}`, state: location.state })}</pre>
}

function renderFilm(id = 'typical', options = {}) {
  const p = persona(id, options)
  const onClose = jest.fn()
  const utils = render(
    <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/recap" element={<FilmView recap={p.recap} wrap={p.wrap} year={2026} username={p.username} onClose={onClose} />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </MemoryRouter>,
  )
  return { p, onClose, ...utils }
}

async function toEnd() {
  if (!screen.queryByRole('heading', { name: 'Your 2026 film' })) await screen.findByRole('button', { name: 'Next ›' })
  for (let i = 0; i < 12 && !screen.queryByRole('heading', { name: 'Your 2026 film' }); i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
  }
  return screen.findByRole('heading', { name: 'Your 2026 film' })
}

// The v1 story's first card
const findStory = () => screen.findByText('rounds posted')

// (the v1 card has a radial glow the recording canvas lacks)
function withRadialGradient() {
  const recording = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function getContext(kind) {
    const ctx = recording.call(this, kind)
    if (ctx && !ctx.__state.createRadialGradient) ctx.createRadialGradient = () => ({ addColorStop() {} })
    return ctx
  }
}
const drewStreak = (ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /WEEK STREAK|weeks in a row/.test(String(e[1])))

describe('when the engine fails, the v1 story', () => {
  test('buildFilmData throwing', async () => {
    buildFilmData.mockImplementation(() => { throw new Error('odd data') })
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
    expect(screen.queryByTestId('film-canvas')).not.toBeInTheDocument()
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'odd data' }))
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'derive' })
  })

  test('prepareFilm rejecting', async () => {
    prepareFilm.mockRejectedValue(new Error('no canvas'))
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'no canvas' }))
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'prepare' })
  })

  test('prepareFilm taking more than 8 s', async () => {
    jest.useFakeTimers()
    prepareFilm.mockImplementation(() => new Promise(() => {}))
    renderFilm()
    expect(screen.getByRole('status')).toHaveTextContent('Adding up your year…')
    await act(async () => { jest.advanceTimersByTime(8100) })
    expect(await findStory()).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'prepare' })
  })

  test('the cover or the end card that can\'t be drawn', async () => {
    validatePlan.mockImplementation((plan, prep) => (plan.audience === 'app' ? ['end'] : actualValidatePlan(plan, prep)))
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'validate', beat: 'end' })
  })

  test('a part that still can\'t be drawn after one re-plan', async () => {
    validatePlan.mockImplementation((plan) => (plan.audience === 'app' ? [plan.beats[1].id] : []))
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
  })

  test('an error while rendering (the local error boundary)', async () => {
    global.__breakPlayer = true
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'render broke' }), expect.anything())
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'play' })
  })

  test('a part that throws while the film plays is dropped, and the film goes on without it', async () => {
    const { BEATS } = jest.requireActual('../../recap/film/beats')
    const draw = BEATS.birdies.draw
    let broken = false
    jest.spyOn(BEATS.birdies, 'draw').mockImplementation((...args) => {
      if (broken) throw new Error('bad hole')
      return draw(...args)
    })
    renderFilm('typical')
    await screen.findByTestId('film-canvas')
    broken = true
    // to the birdies part
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'play', beat: 'birdies' }))
    // the film was planned again without it, from the part after it
    await waitFor(() => expect(screen.getByTestId('film-caption').textContent).toMatch(/courses/))
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('film-canvas')).toBeInTheDocument()
  })

  // Review round 4: on a phone that plays the film, a failure before the
  // end screen showed v1's own picture: a WEEK STREAK tile (it counts
  // private rounds, so it told a private round's week: public rounds on May
  // 4, 11 and 25 read 4 with a private one on May 18, 2 with it on May 29)
  // and a private best round's to-par. It stands in for the film's picture
  // from the start now; only a phone that can't play the film (YearRecap,
  // no FilmView) gets v1's own. Since the share-safe rule's review round 0
  // it never shows v1's best round or birdies (each moves with a private
  // round's course): with the film's data, the film's own (here the public
  // 80 at +8 and 2 birdies); without it, neither
  test.each([
    ['buildFilmData throwing', () => buildFilmData.mockImplementation(() => { throw new Error('odd data') }), false],
    ['prepareFilm rejecting at the start', () => prepareFilm.mockRejectedValue(new Error('no canvas')), true],
    ['the share film failing while the app film plays', () => prepareFilm.mockImplementation((plan, opts) => (plan.audience === 'share'
      ? Promise.reject(new Error('share prepare broke'))
      : actualPrepareFilm(plan, opts))), true],
    ['an error while rendering', () => {
      global.__breakPlayer = true
      jest.spyOn(console, 'warn').mockImplementation(() => {})
    }, true],
  ])('%s: its picture has no WEEK STREAK, BADGES or Dogleg Score tile, nor v1\'s best round', async (_, fail, withFilm) => {
    withRadialGradient()
    fail()
    const p = persona('upIndex')
    const recap = {
      ...p.recap,
      longest_streak_weeks: 4,
      reactions_received: 0,
      achievements_count: 5,
      best_round: { ...p.recap.best_round, total_score: 79, vs_par: 7, is_private: true },
      // (review round 6: the year's best Dogleg Score; since the share-safe
      // rule never shown, a public round's either)
      best_dogleg_round: { ...p.recap.best_round, holes_played: 18, dogleg_score: 9.5, strokes_vs_usual: 8, is_private: false },
    }
    // (v1's numbers for this year have all of them; the picture's tiles,
    // made share-safe, none: v1 alone gives the handicap only)
    expect(recapShareTiles(recap).map((x) => x.label)).toEqual(['HANDICAP'])
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    expect(await findStory()).toBeInTheDocument()
    const v1Cards = () => canvasMock.contexts.filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    // (the small preview and the full-size picture)
    await waitFor(() => expect(v1Cards().length).toBeGreaterThanOrEqual(2))
    const drew = (ctx, re) => ctx.__log.some((e) => e[0] === 'fillText' && re.test(String(e[1])))
    expect(v1Cards().some(drewStreak)).toBe(false)
    expect(v1Cards().some((ctx) => drew(ctx, /DOGLEG SCORE|out of 10/))).toBe(false)
    expect(v1Cards().some((ctx) => drew(ctx, /BADGES|earned/))).toBe(false)
    expect(v1Cards().some((ctx) => drew(ctx, /^79$|\+7 vs par/))).toBe(false)
    const filmsOwn = (ctx) => drew(ctx, /^80$/) && drew(ctx, /^\+8 vs par$/) && drew(ctx, /^BIRDIES$/) && drew(ctx, /^2$/)
    const anyBest = (ctx) => drew(ctx, /^BEST ROUND$|^BIRDIES$|vs par/)
    expect([v1Cards().every(filmsOwn), v1Cards().some(anyBest)]).toEqual([withFilm, withFilm])
  })
})

// Review round 5: with the film's data failing (buildFilmData throws), the
// tie check above never ran, and v1's best round is the later of a tie: the
// picture printed the to-par when a tied private round came before the
// public best and left it out when it came after, so it told the private
// round's place in the season. With no film data it has no best round at
// all now (v1's moves with a private round's course too)
test('buildFilmData throwing: a private round that ties the public best gives the same picture, before or after it', async () => {
  withRadialGradient()
  const season = (on) => {
    const p = buildPersona('7e57a1e6', [
      { c: 'papago', on: '2026-05-04', score: 88, hbh: true },
      { c: 'papago', on: '2026-06-20', score: 79, hbh: true },
      { c: 'kenmac', on, score: 79, hbh: true, private: true },
    ], { tenure: { joined_on: '2024-04-01', rounds_before_year: 12 }, handicap: { start: 18, end: 16.5 } })
    const raw = JSON.parse(JSON.stringify(p.raw))
    return { recap: normalizeRecap(raw, 2026), wrap: normalizeWrap(raw.wrap), username: p.username }
  }
  const picture = async (s) => {
    buildFilmData.mockImplementation(() => { throw new Error('odd data') })
    const from = canvasMock.contexts.length
    const { unmount } = render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={s.recap} wrap={s.wrap} year={2026} username={s.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    expect(await findStory()).toBeInTheDocument()
    const cards = () => canvasMock.contexts.slice(from).filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    // (the full-size picture, the one shared)
    await waitFor(() => expect(cards().some((ctx) => ctx.__log.some((e) => e[0] === 'toBlob'))).toBe(true))
    const full = cards().find((ctx) => ctx.__log.some((e) => e[0] === 'toBlob'))
    const log = JSON.stringify(full.__log)
    unmount()
    return log
  }
  const before = season('2026-06-05')
  const after = season('2026-06-28')
  // (v1 gives the tie to the later round: the public one, then the private one)
  expect([before.recap.best_round.is_private, after.recap.best_round.is_private]).toEqual([false, true])
  expect(standInShare(null, before.recap).best).toBeNull()
  const a = await picture(before)
  const b = await picture(after)
  // (no film data: no best round at all since the share-safe rule's review
  // round 0, v1's being the lowest counting 18)
  expect(a).not.toMatch(/BEST ROUND|vs par/)
  expect(a).toMatch(/HANDICAP/)
  expect(b).toBe(a)
}, 30000)

// The share-safe rule (recap/shareSafe.js, the founder, 2026-12-04), on
// every path FilmView falls back on: two years that differ only in where
// and when a private round was played (May 3 at Papago, or May 28 at Ken
// McDonald), and in what get_year_recap then answers differently (the real
// engine's answers for such a pair: its weeks in a row, badges count, best
// Dogleg Score round, course count, and which round of the tied 88s is the
// best), draw the same picture and share the same file name and text
describe('the share-safe rule on every path that falls back', () => {
  const year = (later) => {
    const p = buildPersona('5afe0f11', [
      { c: 'papago', on: '2026-03-01', score: 95, hbh: true, specials: { 3: 2 } },
      { c: 'papago', on: '2026-05-04', score: 92 },
      { c: 'grayhawk', on: '2026-05-11', score: 88, hbh: true },
      { c: 'papago', on: '2026-05-25', score: 91 },
      { c: later ? 'kenmac' : 'papago', on: later ? '2026-05-28' : '2026-05-03', score: 88, private: true },
    ], { tenure: { joined_on: '2024-04-01', rounds_before_year: 5 }, handicap: { start: 19.6, end: 15.0 } })
    const raw = JSON.parse(JSON.stringify(p.raw))
    const priv = raw.wrap.rounds.find((r) => r.private)
    Object.assign(raw, later
      ? { longest_streak_weeks: 2, achievements_count: 8, best_dogleg_round: { ...raw.best_round, id: priv.id, dogleg_score: 9.5, holes_played: 18, is_private: true } }
      : { longest_streak_weeks: 3, achievements_count: 4, best_dogleg_round: { ...raw.best_round, dogleg_score: 8.1, holes_played: 18, is_private: false } })
    raw.wrap.rounds.forEach((r) => { r.dog = later ? 7.2 : 7.0 })
    return { recap: normalizeRecap(raw, 2026), wrap: normalizeWrap(raw.wrap), username: p.username }
  }
  // The full-size picture (the one shared) and what the share sheet gets
  const picture = async (y, { poster = false } = {}) => {
    const from = canvasMock.contexts.length
    const shared = []
    Object.defineProperty(navigator, 'share', { value: jest.fn(async (payload) => { shared.push(payload) }), configurable: true, writable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true, writable: true })
    const { unmount } = render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={y.recap} wrap={y.wrap} year={2026} username={y.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    if (poster) {
      await toEnd()
      await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    } else {
      expect(await findStory()).toBeInTheDocument()
    }
    const cards = () => canvasMock.contexts.slice(from).filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    await waitFor(() => expect(cards().some((ctx) => ctx.__log.some((e) => e[0] === 'toBlob'))).toBe(true))
    const log = JSON.stringify(cards().find((ctx) => ctx.__log.some((e) => e[0] === 'toBlob')).__log)
    let sent = null
    if (!poster) {
      for (let i = 0; i < 10 && !screen.queryByRole('heading', { name: 'Share your 2026' }); i++) {
        fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
      }
      await waitFor(() => expect(screen.getByRole('button', { name: 'Share' })).toBeEnabled())
      fireEvent.click(screen.getByRole('button', { name: 'Share' }))
      await waitFor(() => expect(shared).toHaveLength(1))
      sent = { files: shared[0].files.map((f) => [f.name, f.type]), text: shared[0].text, keys: Object.keys(shared[0]) }
    }
    unmount()
    delete navigator.share
    delete navigator.canShare
    return { log, sent }
  }

  test.each([
    ['buildFilmData throwing', () => buildFilmData.mockImplementation(() => { throw new Error('odd data') }), false],
    ['prepareFilm rejecting at the start', () => prepareFilm.mockRejectedValue(new Error('no canvas')), true],
    ['the share film failing while the app film plays', () => prepareFilm.mockImplementation((plan, opts) => (plan.audience === 'share'
      ? Promise.reject(new Error('share prepare broke'))
      : actualPrepareFilm(plan, opts))), true],
    ['an error while rendering', () => {
      global.__breakPlayer = true
      jest.spyOn(console, 'warn').mockImplementation(() => {})
    }, true],
  ])('%s: the same picture and the same share', async (_, fail, withFilm) => {
    withRadialGradient()
    fail()
    const a = await picture(year(false))
    const b = await picture(year(true))
    // (with the film's data its best round, the public 88, and its birdie,
    // a BIRDIE tile since round 4 of the rule's review; without it neither)
    expect([/BEST ROUND/.test(a.log), /"BIRDIE"/.test(a.log)]).toEqual([withFilm, withFilm])
    expect(a.log).not.toMatch(/"BIRDIES"/)
    expect(a.log).not.toMatch(/WEEK STREAK|BADGES|DOGLEG SCORE|vs par/)
    expect(b.log).toBe(a.log)
    expect(a.sent).toEqual({ files: [['dogleg-2026-year-in-review.png', 'image/png']], text: expect.stringMatching(/\/j\/alex_fairway\/r$/), keys: ['files', 'text'] })
    expect(b.sent).toEqual(a.sent)
  }, 30000)

  test('the poster that stands in for the film\'s: the same picture', async () => {
    withRadialGradient()
    renderPoster.mockRejectedValue(new Error('toBlob gave nothing'))
    const a = await picture(year(false), { poster: true })
    const b = await picture(year(true), { poster: true })
    expect(a.log).toMatch(/BEST ROUND/)
    expect(b.log).toBe(a.log)
  }, 30000)
})

describe('a part that fails validation is left out', () => {
  test('the app film drops it and plays on', async () => {
    validatePlan.mockImplementation((plan, prep) => {
      const real = actualValidatePlan(plan, prep)
      return plan.beats.some((b) => b.id === 'birdies') ? [...real, 'birdies'] : real
    })
    renderFilm('typical')
    await screen.findByTestId('film-canvas')
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'validate', beat: 'birdies' })
    // the share film too, when it's prepared
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(renderPoster.mock.calls[0][0].beats.map((b) => b.id)).not.toContain('birdies')
  })
})

describe('the poster', () => {
  test('when the film\'s poster can\'t be drawn, the v1 share card is the poster (no note)', async () => {
    renderPoster.mockRejectedValue(new Error('toBlob gave nothing'))
    // (the v1 card has a radial glow the recording canvas lacks)
    const recording = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function getContext(kind) {
      const ctx = recording.call(this, kind)
      if (ctx && !ctx.__state.createRadialGradient) ctx.createRadialGradient = () => ({ addColorStop() {} })
      return ctx
    }
    renderFilm('typical')
    await toEnd()
    const img = await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    expect(img).toHaveAttribute('src', expect.stringMatching(/^blob:poster-/))
    // drawn by StoryFallback's drawRecapImage
    const drew = canvasMock.contexts.some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    expect(drew).toBe(true)
    expect(screen.queryByText(/couldn't/)).not.toBeInTheDocument()
  })

  test('the v1 card as the poster follows "Your handicap": off, no HANDICAP tile', async () => {
    renderPoster.mockRejectedValue(new Error('toBlob gave nothing'))
    const recording = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function getContext(kind) {
      const ctx = recording.call(this, kind)
      if (ctx && !ctx.__state.createRadialGradient) ctx.createRadialGradient = () => ({ addColorStop() {} })
      return ctx
    }
    const v1Cards = () => canvasMock.contexts.filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    const drewHandicap = (ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /HANDICAP/.test(String(e[1])))
    renderFilm('upIndex')
    await toEnd()
    await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    await waitFor(() => expect(v1Cards().length).toBeGreaterThan(0))
    // on: the tile is there (stated neutrally: from the start value)
    expect(drewHandicap(v1Cards()[v1Cards().length - 1])).toBe(true)
    const before = v1Cards().length
    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    await waitFor(() => expect(v1Cards().length).toBeGreaterThan(before))
    expect(drewHandicap(v1Cards()[v1Cards().length - 1])).toBe(false)
    // (with the HANDICAP tile out, v1's own picture would have room for
    // WEEK STREAK; standing in for the film's, it never has it)
    expect(v1Cards().some(drewStreak)).toBe(false)
  })

  // The weeks in a row count private rounds, so the tile told a private
  // round's week (public rounds on May 4, 11 and 25: 4 with a private one
  // on May 18, 2 with it on May 29); the film's picture never tells its day
  // Review round 6: nor a private round's BEST DOGLEG SCORE (it moves with
  // the round's day and course; the film never shows it). The share-safe
  // rule (2026-12-04): no Dogleg Score at all, and no BADGES
  test('the v1 card as the poster has no WEEK STREAK, BADGES or Dogleg Score tile, whatever v1 says', async () => {
    renderPoster.mockRejectedValue(new Error('toBlob gave nothing'))
    withRadialGradient()
    const v1Cards = () => canvasMock.contexts.filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    const p = persona('upIndex')
    const recap = {
      ...p.recap,
      longest_streak_weeks: 4,
      reactions_received: 0,
      achievements_count: 7,
      best_dogleg_round: { ...p.recap.best_round, holes_played: 18, dogleg_score: 9.5, strokes_vs_usual: 8, is_private: false },
    }
    expect(recapShareTiles(recap).map((x) => x.label)).toEqual(['HANDICAP'])
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    await toEnd()
    await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    await waitFor(() => expect(v1Cards().length).toBeGreaterThan(0))
    expect(v1Cards().some(drewStreak)).toBe(false)
    expect(v1Cards().some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /DOGLEG SCORE|out of 10|BADGES/.test(String(e[1]))))).toBe(false)
    expect(v1Cards().some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'BIRDIES'))).toBe(true)
  })

  // Final pass round 1: a switch refreshes the share film; when that fails,
  // the v1 story takes over, and its share picture brought the HANDICAP tile
  // back after "Your handicap" was switched off
  test('the engine failing after a switch: the v1 story\'s picture keeps the switch', async () => {
    const recording = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function getContext(kind) {
      const ctx = recording.call(this, kind)
      if (ctx && !ctx.__state.createRadialGradient) ctx.createRadialGradient = () => ({ addColorStop() {} })
      return ctx
    }
    const v1Cards = () => canvasMock.contexts.filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    const drewHandicap = (ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /HANDICAP/.test(String(e[1])))
    renderFilm('upIndex')
    await toEnd()
    await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    expect(v1Cards()).toHaveLength(0)
    prepareFilm.mockImplementation(async () => { throw new Error('prepare broke') })
    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    expect(await findStory()).toBeInTheDocument()
    await waitFor(() => expect(v1Cards().length).toBeGreaterThanOrEqual(2))
    expect(v1Cards().some(drewHandicap)).toBe(false)
    // it stands in for the film's picture: no WEEK STREAK either
    expect(v1Cards().some(drewStreak)).toBe(false)
  })

  test('fallbackHandicapTile: the switch, and every direction stated neutrally', () => {
    expect(fallbackHandicapTile({ kind: 'down', end: 12.4, start: 14.5, delta: -2.1, series: [{ on: '2026-05-02', index: 14.5 }] }, false)).toBe(false)
    expect(fallbackHandicapTile(null, true)).toBe(false)
    expect(fallbackHandicapTile({ kind: 'up', end: 14.1, start: 12.0, delta: 2.1, series: [] }, true)).toEqual({ value: '14.1', label: 'HANDICAP', sub: 'from 12.0' })
    expect(fallbackHandicapTile({ kind: 'steady', end: 9.0, start: 9.0, delta: 0, series: [] }, true).sub).toBe('steady all year')
    // (a first index: never "first one" under the year's end index, which
    // read as the first one being that number; final pass round 5)
    // (and, review of the share-safe rule round 0, "new this year" rather
    // than no line: a first index has no 1 January one)
    expect(fallbackHandicapTile({ kind: 'first', end: 21.3, start: null, delta: null, series: [], firstRounds: null }, true)).toEqual({ label: 'HANDICAP', value: '21.3', sub: 'new this year' })
    expect(fallbackHandicapTile({ kind: 'first', end: 21.3, start: null, delta: null, series: [], firstRounds: 6 }, true).sub).toBe('built from 6 rounds')
  })

  // Final pass round 4: the stand-in picture's tile says what the shared
  // film says, never the app film's start (without a 1 January index that
  // was the first rated day's index, which a private round's day moved)
  test('shareHandicapTile: the handicap as the shared film has it', () => {
    const film = (id) => buildFilmData(loadPersona(id))
    const typical = film('typical')
    expect(fallbackHandicapTile(typical.handicap, true).sub).toBe('down 2.1 since May')
    expect(shareHandicapTile(typical, true)).toEqual({ label: 'HANDICAP', value: '14.0', sub: 'new this year' })
    expect(shareHandicapTile(typical, false)).toBe(false)
    // with a 1 January index, the same as the film's
    const up = film('upIndex')
    expect(shareHandicapTile(up, true)).toEqual(fallbackHandicapTile(up.handicap, true))
    expect(shareHandicapTile(null, true)).toBe(false)
  })

  // Final pass round 1 and review round 6: in a year of more than 150
  // rounds the film has the newest 150 only. Since the share-safe rule's
  // review round 0 the picture's best round comes only from the year's
  // rounds (derive.js pickShareHero), never v1's: none without them
  test('the picture\'s best round: its to-par only from the film\'s own public best round', () => {
    const film = buildFilmData(loadPersona('typical'))
    const vsPar = (f) => standInShare(f, loadPersona('typical').recap).best?.vsPar != null
    expect(vsPar(film)).toBe(true)
    // v1 saying something else changes nothing
    const recap = loadPersona('typical').recap
    expect(standInShare(film, { ...recap, best_round: { ...recap.best_round, is_private: true, total_score: 70 } }).best)
      .toEqual(standInShare(film, recap).best)
    // the year's best round private: its score only
    const priv = { ...film, rounds: film.rounds.map((r) => (r.id === film.best.hero.id ? { ...r, private: true } : r)) }
    expect(vsPar(priv)).toBe(false)
    expect(standInShare(priv, recap).best).toEqual({ score: film.best.hero.score, vsPar: null, label: 'BEST ROUND' })
    // no rounds, the lite film, a truncated year: no best round at all
    expect(vsPar(null)).toBe(false)
    expect(standInShare(null, recap).best).toBeNull()
    expect(standInShare({ ...film, rounds: [] }, recap).best).toBeNull()
    expect(standInShare({ ...film, lite: true }, recap).best).toBeNull()
    expect(standInShare({ ...film, truncated: true }, recap).best).toBeNull()
  })

  // Review round 6: in a year of more than 150 rounds the film has the
  // newest 150, so a private round that ties the public best but was
  // played earlier isn't among them: the picture printed the to-par when
  // the private round fell outside the 150 and left it out when it fell
  // inside, so it told where in the month the private round was played
  test('a truncated year: the same picture wherever a private tie falls (and no best round)', () => {
    const pad = (n) => String(n).padStart(2, '0')
    const year = (privOn) => {
      const specs = []
      // 14 rounds in January (Jan 2, 4, ... 28), then every other day to December
      for (let m = 1; m <= 12 && specs.length < 158; m++) {
        for (let d = 2; d <= 28 && specs.length < 158; d += 2) {
          if (m !== 11 || d !== 2) specs.push({ c: ['papago', 'encanto', 'grayhawk'][specs.length % 3], on: `2026-${pad(m)}-${pad(d)}`, score: 84 + (specs.length % 15) })
        }
      }
      specs.push({ c: 'papago', on: '2026-11-02', score: 79, hbh: true })
      specs.push({ c: 'kenmac', on: privOn, score: 79, private: true })
      const p = buildPersona('7e57a1e7', specs, { tenure: { joined_on: '2024-04-01', rounds_before_year: 30 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const recap = normalizeRecap(raw, 2026)
      return { film: buildFilmData({ recap, wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today }), recap }
    }
    const tiles = ({ film, recap }) => recapShareTiles(standInShare(film, recap))
    const outside = year('2026-01-01')
    const inside = year('2026-01-27')
    expect([outside.film.truncated, inside.film.truncated]).toEqual([true, true])
    // (outside the 150 the film can't see the tie; inside it can)
    expect(outside.film.rounds.some((r) => r.private)).toBe(false)
    expect(inside.film.rounds.some((r) => r.private)).toBe(true)
    expect(tiles(outside).map((t) => t.label)).not.toContain('BEST ROUND')
    expect(tiles(inside)).toEqual(tiles(outside))
  })

  // Final pass round 5: a private round that ties the film's public best
  // round. v1 gives a tie to the later round, so the stand-in picture
  // printed the to-par only when the private round came first, and told
  // the order of the two. The shared best round is the public one whichever
  // came first (pickShareHero), with its own to-par, as the shared film
  test('a private round that ties the best round: the public one and its to-par, whichever came first', () => {
    const year = (priv) => {
      const p = buildPersona('7e57a1e5', [
        { c: 'papago', on: '2026-03-07', score: 91, hbh: true },
        { c: 'papago', on: '2026-06-13', score: 79, hbh: true },
        { c: 'grayhawk', on: '2026-09-19', score: 87 },
        { c: 'kenmac', hbh: true, private: true, ...priv },
      ], { tenure: { joined_on: '2024-04-01', rounds_before_year: 12 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const recap = normalizeRecap(raw, 2026)
      return { film: buildFilmData({ recap, wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today }), recap }
    }
    const tile = ({ film, recap }) => recapShareTiles(standInShare(film, recap)).find((x) => x.label === 'BEST ROUND')
    const before = year({ on: '2026-06-06', score: 79 })
    const after = year({ on: '2026-06-20', score: 79 })
    // (the film's hero: the public round when the private one came first)
    expect(before.film.best.hero.private).toBe(false)
    expect(after.film.best.hero.private).toBe(true)
    expect(tile(before)).toEqual({ label: 'BEST ROUND', value: '79', sub: '+7 vs par' })
    expect(tile(after)).toEqual(tile(before))
    // ...and whether the private one counts for records (its course's
    // rating decides) changes nothing either
    expect(tile(year({ on: '2026-06-06', score: 79, counts: false }))).toEqual(tile(before))
    // a lower private round: its score alone, whether it counts or not
    const lower = year({ on: '2026-06-06', score: 77 })
    expect(tile(lower)).toEqual({ label: 'BEST ROUND', value: '77', sub: null })
    expect(tile(year({ on: '2026-06-06', score: 77, counts: false }))).toEqual(tile(lower))
  })

  // Review of the share-safe rule, round 3: in a year of one round the
  // shared film's best round part says "My round" and its end card (and so
  // the poster) MY ROUND, but the pictures said BEST ROUND. They say what
  // the end card says now, a private round's included
  test('a year of one round: the pictures say MY ROUND, as the shared film\'s end card', () => {
    const shared = (film, recap) => {
      const plan = planFilm(forAudience(film, 'share'), { audience: 'share' })
      return [
        plan.beats.find((b) => b.id === 'best').data.eyebrow,
        plan.beats.find((b) => b.id === 'end').data.cells[0].label,
        recapShareTiles(standInShare(film, recap))[0].label,
        recapShareTiles(standInShare(film, recap, false))[0].label,
      ]
    }
    for (const id of ['thinTotal', 'thinHbh']) {
      const p = loadPersona(id)
      expect([id, ...shared(buildFilmData(p), p.recap)]).toEqual([id, 'My round', 'MY ROUND', 'MY ROUND', 'MY ROUND'])
    }
    const year = (specs) => {
      const raw = JSON.parse(JSON.stringify(buildPersona('7e57a101', specs, { tenure: { joined_on: '2024-04-01', rounds_before_year: 12 } }).raw))
      const recap = normalizeRecap(raw, 2026)
      return shared(buildFilmData({ recap, wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: '2026-12-14' }), recap)
    }
    expect(year([{ c: 'kenmac', on: '2026-06-06', score: 84, private: true }])).toEqual(['My round', 'MY ROUND', 'MY ROUND', 'MY ROUND'])
    expect(year([{ c: 'kenmac', on: '2026-06-06', score: 84 }, { c: 'papago', on: '2026-07-11', score: 88 }]))
      .toEqual(['Best round', 'BEST ROUND', 'BEST ROUND', 'BEST ROUND'])
  })

  test('a part that can\'t draw into the poster is left out of the share film', async () => {
    renderPoster.mockImplementation(async (plan) => {
      if (plan.beats.some((b) => b.id === 'birdies')) throw Object.assign(new Error('bad'), { name: 'BeatError', beatId: 'birdies' })
      return PNG
    })
    renderFilm('typical')
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    expect(renderPoster.mock.calls[1][0].beats.map((b) => b.id)).not.toContain('birdies')
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'poster', beat: 'birdies' })
    await toEnd()
    expect(await screen.findByRole('img', { name: /^The end of your 2026 film/ })).toBeInTheDocument()
  })
})

describe('the video', () => {
  test('the end screen\'s first paint, before the video check has started, already says the video is being made', async () => {
    // the Profiler reports each commit before its effects run, so this sees
    // the end screen as first painted (the check starts in an effect)
    let firstEnd = null
    const onRender = () => {
      if (firstEnd) return
      if (screen.queryByRole('heading', { name: 'Your 2026 film' })) firstEnd = screen.getAllByRole('button').map((b) => b.textContent)
    }
    const p = persona('typical', { video: true })
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Profiler id="film" onRender={onRender}>
          <FilmView recap={p.recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />
        </Profiler>
      </MemoryRouter>,
    )
    await toEnd()
    expect(firstEnd).toContain('Getting your video ready… 0%')
    expect(firstEnd.filter((text) => /^Save or share/.test(text))).toEqual([])
    expect(probeVideo).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Getting your video ready… 0%' })).toBeInTheDocument()
  })

  test('a phone that can\'t make one: no encode, the primary shares the poster, one event', async () => {
    probeVideo.mockResolvedValue({ ok: false, reason: 'no-webcodecs' })
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith('recap_video', { year: 2026, ok: false, res: null, ms: 0, stage: 'unsupported', restarts: 0 }))
    expect(exportFilm).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save or share the poster' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share the poster' })).not.toBeInTheDocument()
    // the probe runs once per visit
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await toEnd()
    expect(probeVideo).toHaveBeenCalledTimes(1)
    expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_video')).toHaveLength(1)
  })

  test('the switch off (wrap.settings.video false): no probe, no encode, the poster', async () => {
    renderFilm('typical', { video: false })
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(probeVideo).not.toHaveBeenCalled()
    expect(exportFilm).not.toHaveBeenCalled()
    expect(screen.queryByText(/Getting your video ready/)).not.toBeInTheDocument()
  })

  test('the lite film never makes a video', async () => {
    renderFilm('v1Only')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(probeVideo).not.toHaveBeenCalled()
    expect(exportFilm).not.toHaveBeenCalled()
  })

  test('the poster and the encode never run at the same time', async () => {
    let active = 0
    let most = 0
    const busy = async (ms) => {
      active += 1
      most = Math.max(most, active)
      await new Promise((resolve) => setTimeout(resolve, ms))
      active -= 1
    }
    renderPoster.mockImplementation(async () => {
      await busy(40)
      return PNG
    })
    exportFilm.mockImplementation(async ({ signal }) => {
      active += 1
      most = Math.max(most, active)
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 60)
        signal.addEventListener('abort', () => { clearTimeout(timer); resolve() })
      })
      active -= 1
      if (signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' })
      return new File(['mp4'], 'dogleg-2026.mp4', { type: 'video/mp4' })
    })
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('switch', { name: 'Map' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    // two quick switches: one new poster, one new video, from the latest share film
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    expect(renderPoster).toHaveBeenCalledTimes(2)
    expect(renderPoster.mock.calls[1][0].beats.map((b) => b.id)).not.toContain('map')
    expect(exportFilm.mock.calls[1][0].plan).toBe(renderPoster.mock.calls[1][0])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save or share the poster' })).toBeEnabled())
    expect(most).toBe(1)
  })

  test('a part that breaks the video is left out, and the video made again', async () => {
    exportFilm
      .mockImplementationOnce(async () => { throw Object.assign(new Error('bad'), { name: 'BeatError', beatId: 'map' }) })
      .mockImplementation(() => new Promise(() => {}))
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    expect(exportFilm.mock.calls[1][0].plan.beats.map((b) => b.id)).not.toContain('map')
    expect(renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0].beats.map((b) => b.id)).not.toContain('map')
    expect(trackEvent).toHaveBeenCalledWith('recap_video', expect.objectContaining({ ok: false, stage: 'beat' }))
    expect(screen.getByText(/Getting your video ready/)).toBeInTheDocument()
  })

  test('closing "Preview what friends see" (× or Escape) goes back to the end screen, switches kept', async () => {
    const { onClose } = renderFilm('typical')
    await toEnd()
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Preview what friends see' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toBeChecked()
    expect(onClose).not.toHaveBeenCalled()
    // and Escape the same way
    fireEvent.click(screen.getByRole('button', { name: 'Preview what friends see' }))
    await screen.findByRole('button', { name: 'Close' })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(await screen.findByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toBeChecked()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('Done closes, and leaving the screen stops the encode and frees the poster', async () => {
    const { onClose, unmount } = renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    const { signal } = exportFilm.mock.calls[0][0]
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()
    expect(signal.aborted).toBe(true)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(URL.createObjectURL.mock.results[URL.createObjectURL.mock.results.length - 1].value)
  })
})

describe('analytics', () => {
  test('the first play and the finish, once each; Show as text', async () => {
    renderFilm('typical')
    await screen.findByTestId('film-canvas')
    expect(trackEvent).toHaveBeenCalledWith('recap_film_play', { year: 2026, beats: expect.any(Number), seconds: expect.any(Number), lite: false })
    fireEvent.click(screen.getByRole('button', { name: 'Show as text' }))
    expect(trackEvent).toHaveBeenCalledWith('recap_text_view', { year: 2026 })
    fireEvent.click(screen.getByRole('button', { name: 'Back to the film' }))
    await toEnd()
    expect(trackEvent).toHaveBeenCalledWith('recap_finish', { year: 2026 })
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await toEnd()
    expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_finish')).toHaveLength(1)
    expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_film_play')).toHaveLength(1)
    // never a name or an id in any event
    const params = JSON.stringify(trackEvent.mock.calls)
    expect(params).not.toMatch(/alex_fairway|Papago|club-|course-/)
  })

  test('recap_film_play once per page view, when a late username mounts the film again', async () => {
    const playOnceRef = { current: false }
    const p = persona('typical')
    const view = (username) => (
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView key={username || 'none'} recap={p.recap} wrap={p.wrap} year={2026} username={username} onClose={jest.fn()} playOnceRef={playOnceRef} />
      </MemoryRouter>
    )
    const { rerender } = render(view(null))
    await screen.findByTestId('film-canvas')
    await waitFor(() => expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_film_play')).toHaveLength(1))
    rerender(view('alex_fairway'))
    await screen.findByTestId('film-canvas')
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(trackEvent.mock.calls.filter(([name]) => name === 'recap_film_play')).toHaveLength(1)
  })

  test('"Add past rounds" hands the film\'s rounds to /recent-rounds, oldest first', async () => {
    const { p } = renderFilm('typical')
    await toEnd()
    fireEvent.click(screen.getByRole('button', { name: 'Add past rounds →' }))
    expect(trackEvent).toHaveBeenCalledWith('recap_add_rounds_open', { year: 2026 })
    const { path, state } = JSON.parse(screen.getByTestId('where').textContent)
    expect(path).toBe('/recent-rounds?from=recap')
    expect(state.fromFilm).toBe(true)
    expect(state.filmRounds).toHaveLength(p.wrap.rounds.length)
    const days = state.filmRounds.map((r) => r.on)
    expect(days).toEqual([...days].sort())
    expect(state.filmRounds[0]).toEqual({ on: expect.stringMatching(/^2026-\d\d-\d\d$/), course: expect.any(String), score: expect.any(Number) })
  })

  test('out of the recap season (or for another year) there is no "Add past rounds"', async () => {
    isRecapSeason.mockReturnValue(false)
    renderFilm('typical')
    await toEnd()
    expect(screen.queryByRole('button', { name: 'Add past rounds →' })).not.toBeInTheDocument()
  })

  test('in the season of a later year, a 2026 film has no "Add past rounds"', async () => {
    recapYearFor.mockReturnValue(2027)
    renderFilm('typical')
    await toEnd()
    expect(screen.queryByRole('button', { name: 'Add past rounds →' })).not.toBeInTheDocument()
  })
})

// ---- The photos part ("My year in photos"; review of the photos part, round 1)

describe('the photos part', () => {
  // A persona's year with a photo on every round (or the raw given)
  function renderPhotos(id = 'typical', raw = rawWithPhotos(id)) {
    const copy = JSON.parse(JSON.stringify(raw))
    const p = { recap: normalizeRecap(copy, 2026), wrap: normalizeWrap(copy.wrap), username: PERSONAS[id].username }
    p.wrap.settings.video = false
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/recap" element={<FilmView recap={p.recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />} />
        </Routes>
      </MemoryRouter>,
    )
    return p
  }
  // A photo that loads (a 4000 x 3000 camera picture) or never answers
  const loadingImage = class {
    constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000 }
    set src(value) {
      this._src = value
      if (value) setTimeout(() => this.onload && this.onload(), 0)
    }
  }
  const silentImage = class { set src(value) { this._src = value } }
  const photosBeat = (plan) => plan.beats.find((b) => b.id === 'photos') || null

  test('slow fonts and photos that never come: the film still plays (the photos part left out quietly), never the v1 story', async () => {
    jest.useFakeTimers()
    global.Image = silentImage
    // the fonts and the dog take 3.2 s (their own limit is 3 s each)
    loadFilmAssets.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ fonts: undefined, logo: null }), 3200)))
    renderPhotos('typical')
    expect(screen.getByRole('status')).toHaveTextContent('Adding up your year…')
    // (the photos part waits no later than 2 s before the 8 s limit, then
    // the film is prepared again without it)
    for (let i = 0; i < 70 && !screen.queryByTestId('film-canvas'); i++) {
      await act(async () => { jest.advanceTimersByTime(100) })
    }
    expect(screen.getByTestId('film-canvas')).toBeInTheDocument()
    expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.anything())
    expect(reportError).not.toHaveBeenCalled()
    // (and it stays: nothing falls back after the 8 s limit)
    await act(async () => { jest.advanceTimersByTime(3000) })
    expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
    expect(screen.getByTestId('film-canvas')).toBeInTheDocument()
    // (let every photo's own 4 s limits run out: the film-sized copies' all
    // at once, then the originals', one pair after another, so no load is
    // left waiting on a fake timer)
    for (let i = 0; i < 60; i++) await act(async () => { jest.advanceTimersByTime(1000) })
    // (many steps of the fake clock, each preparing for real: a busy machine
    // needs more than Jest's 5 s)
  }, 30000)

  test('photos that don\'t load: the part is left out of the shared film quietly, and the Photos switch is not offered', async () => {
    // (beforeEach: every image fails at once)
    renderPhotos('typical')
    await screen.findByTestId('film-canvas')
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(photosBeat(renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0])).toBeNull()
    await toEnd()
    expect(screen.getByRole('switch', { name: 'Map' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Photos' })).not.toBeInTheDocument()
    expect(reportError).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.objectContaining({ beat: 'photos' }))
  })

  test('photos that load: the part is in the film and the shared film, its caption says what it shows, and Photos is offered', async () => {
    const asked = []
    global.Image = class extends loadingImage {
      set src(value) {
        if (value) asked.push(value)
        super.src = value
      }
    }
    renderPhotos('typical')
    await screen.findByTestId('film-canvas')
    // (each photo's film-sized copy from storage's image service, never the
    // full-size original)
    const photos = asked.filter((src) => /round-photos/.test(src))
    expect(photos.length).toBeGreaterThanOrEqual(3)
    expect(photos.every((src) => /\/storage\/v1\/render\/image\/public\/round-photos\/[^?]+\?width=720&height=720&resize=contain&quality=80$/.test(src))).toBe(true)
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    const share = renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0]
    const ph = photosBeat(share)
    expect(ph).not.toBeNull()
    expect(ph.caption).toMatch(new RegExp(`^My year in photos: ${ph.data.items.length} photos from my rounds`))
    await toEnd()
    expect(screen.getByRole('switch', { name: 'Photos' })).toBeChecked()
  })

  // The SQL ships after the app: until the new year_wrap.sql is pasted, the
  // get_year_wrap pasted on 2026-12-03 sends no `photo` on any round. The
  // film then plays as before the part: no photos part, no Photos switch,
  // never the v1 story, nothing reported, no photo asked for
  test('a get_year_wrap from before the photos part (no round has a `photo`): the film plays without it, never the v1 story', async () => {
    const images = []
    global.Image = class {
      set src(value) {
        images.push(value)
        setTimeout(() => this.onerror && this.onerror(new Error('no images in tests')), 0)
      }
    }
    const raw = withoutPhotos(rawWithPhotos('typical'))
    expect(raw.wrap.rounds.length).toBeGreaterThanOrEqual(3)
    expect(raw.wrap.rounds.some((r) => 'photo' in r)).toBe(false)
    const { wrap } = renderPhotos('typical', raw)
    expect(wrap.rounds.every((r) => r.photo === null)).toBe(true)
    await screen.findByTestId('film-canvas')
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    const share = renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0]
    expect(photosBeat(share)).toBeNull()
    expect(share.beats.map((b) => b.id)).toEqual(expect.arrayContaining(['cover', 'best', 'end']))
    await toEnd()
    expect(screen.getByRole('switch', { name: 'Map' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Photos' })).not.toBeInTheDocument()
    expect(screen.queryByText('rounds posted')).not.toBeInTheDocument()
    expect(reportError).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.anything())
    expect(images.filter((src) => /round-photos/.test(String(src)))).toEqual([])
  })
})

