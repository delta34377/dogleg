import { Profiler } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import FilmView, { fallbackHandicapTile, filmPicture } from './FilmView'
import { trackEvent } from '../../utils/track'
import { reportError } from '../../utils/monitoring'
import { isRecapSeason, normalizeRecap, recapYearFor } from '../../services/recapService'
import { probeVideo, exportFilm } from '../../recap/film/exportFilm'
import { renderPoster } from '../../recap/film/poster'
import { prepareFilm } from '../../recap/film/prepare'
import { validatePlan } from '../../recap/film/validate'
import { buildFilmData } from '../../recap/derive'
import { withSwitches } from '../../recap/switches'
import { planFilm } from '../../recap/plan'
import { buildPersona, loadPersona } from '../../recap/__fixtures__/personas'
import { normalizeWrap } from '../../recap/normalizeWrap'
import { buildStoryCards, recapShareTiles, storyPicture } from './StoryFallback'
import { installCanvasMock } from '../../recap/__fixtures__/recordingCtx'
import { rawWithPhotos, withoutPhotos } from '../../recap/__fixtures__/photos'
import { PERSONAS } from '../../recap/__fixtures__/personas'
import { loadFilmAssets } from '../../recap/film/fonts'

// FilmView: the film's conductor. ONE FILM (founder, 2026-12-05): the plan
// the player plays is the very plan the poster is drawn from and the video
// encodes, made from the golfer's switches; a switch makes it again, and
// Watch again plays it. Every way the engine can fail ends in something
// that works (the v1 story, a dropped part, the v1 share card as the
// poster, the poster instead of the video), the poster and the video are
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
      // (the plan and prep the player was given, for the one-film checks)
      global.__player = props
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
  global.__player = null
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
const lastPoster = () => renderPoster.mock.calls[renderPoster.mock.calls.length - 1]
const ids = (plan) => plan.beats.map((b) => b.id)
const playedCaptions = () => within(screen.getByRole('list', { name: 'The film, part by part' })).getAllByRole('listitem').map((li) => li.textContent)
// The words no screen of the one film ever shows
const SPLIT_WORDS = /Different in your video|Not in your video|What friends see|Preview what friends see/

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
    validatePlan.mockImplementation(() => ['end'])
    renderFilm()
    expect(await findStory()).toBeInTheDocument()
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'validate', beat: 'end' })
  })

  test('a part that still can\'t be drawn after one re-plan', async () => {
    validatePlan.mockImplementation((plan) => [plan.beats[1].id])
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

  test('a part that throws while the film plays is dropped, the film goes on without it, and the poster and the video leave it out too', async () => {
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
    expect(ids(global.__player.plan)).not.toContain('birdies')
    // the poster is the film made without it
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(ids(lastPoster()[0])).not.toContain('birdies')
    expect(lastPoster()[0]).toBe(global.__player.plan)
  })

  // One film (founder, 2026-12-05): the v1 story that stands in for the
  // film shares a picture that says what its own cards say (storyPicture:
  // v1's numbers, the best round's score and to-par, the best Dogleg Score
  // the best card shows, badges, weeks in a row), private rounds counted
  // like any other. Never a course name, a date or another golfer
  test.each([
    ['buildFilmData throwing', () => buildFilmData.mockImplementation(() => { throw new Error('odd data') })],
    ['prepareFilm rejecting at the start', () => prepareFilm.mockRejectedValue(new Error('no canvas'))],
    ['an error while rendering', () => {
      global.__breakPlayer = true
      jest.spyOn(console, 'warn').mockImplementation(() => {})
    }],
  ])('%s: its picture says what its cards say', async (_, fail) => {
    withRadialGradient()
    fail()
    const p = persona('upIndex')
    const recap = {
      ...p.recap,
      longest_streak_weeks: 4,
      reactions_received: 0,
      achievements_count: 5,
      best_round: { ...p.recap.best_round, total_score: 79, vs_par: 7, is_private: true },
      best_dogleg_round: { ...p.recap.best_round, holes_played: 18, dogleg_score: 9.5, strokes_vs_usual: 8, is_private: true },
    }
    const tiles = recapShareTiles(storyPicture(recap))
    expect(tiles.map((x) => x.label)).toEqual(['BEST ROUND', 'HANDICAP', 'BIRDIES', 'BEST DOGLEG SCORE', 'BADGES', 'WEEK STREAK'])
    // (the cards say the same: the best card's 79, its "+7 vs par" and its
    // Dogleg Score chip, the badges and the weeks in a row)
    const cards = buildStoryCards(recap)
    const best = cards.find((c) => c.key === 'best')
    expect([best.big, best.chips[0], best.chips[1]]).toEqual(['79', '+7 vs par', expect.stringContaining('9.5')])
    expect(cards.find((c) => c.key === 'intro').lines).toContain('4 weeks in a row with a round')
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
    for (const ctx of v1Cards()) {
      expect(drewStreak(ctx)).toBe(true)
      expect(drew(ctx, /^BEST DOGLEG SCORE$/) && drew(ctx, /^9\.5$/)).toBe(true)
      expect(drew(ctx, /^BADGES$/)).toBe(true)
      expect(drew(ctx, /^79$/) && drew(ctx, /^\+7 vs par$/)).toBe(true)
      expect(drew(ctx, /Papago|Grayhawk|Encanto|McDonald|should_not_show|Should Not Show/)).toBe(false)
    }
  })
})

describe('a part that fails validation is left out', () => {
  test('the film drops it and plays on; the poster leaves it out too', async () => {
    validatePlan.mockImplementation((plan, prep) => {
      const real = actualValidatePlan(plan, prep)
      return plan.beats.some((b) => b.id === 'birdies') ? [...real, 'birdies'] : real
    })
    renderFilm('typical')
    await screen.findByTestId('film-canvas')
    expect(trackEvent).toHaveBeenCalledWith('recap_film_error', { year: 2026, stage: 'validate', beat: 'birdies' })
    expect(ids(global.__player.plan)).not.toContain('birdies')
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(renderPoster.mock.calls[0][0]).toBe(global.__player.plan)
  })
})

// ---- One film ------------------------------------------------------------------

describe('one film: what plays is what the poster and the video are made from', () => {
  // (a year with a photo on every round, private rounds' too, as the film
  // gets it; photos load at once)
  const loadingImage = class {
    constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000 }
    set src(value) {
      this._src = value
      if (value) setTimeout(() => this.onload && this.onload(), 0)
    }
  }
  const renderRaw = (id, raw, { video = true } = {}) => {
    const copy = JSON.parse(JSON.stringify(raw))
    if (copy.wrap) copy.wrap.settings = { video }
    const p = { recap: normalizeRecap(copy, 2026), wrap: copy.wrap ? normalizeWrap(copy.wrap) : null, username: PERSONAS[id].username }
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={p.recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    return p
  }

  test.each([
    ['typical', () => PERSONAS.typical.raw, true],
    ['allPrivate', () => PERSONAS.allPrivate.raw, true],
    ['richPrivate with photos', () => rawWithPhotos('richPrivate'), true],
    ['a lite film (v1Only)', () => PERSONAS.v1Only.raw, false],
    ['big (more than 150 rounds)', () => PERSONAS.big.raw, true],
  ])('%s: prepared once before the first frame; the player, the poster and the video get the same plan and prep', async (name, raw, makesVideo) => {
    global.Image = loadingImage
    const id = name.split(' ')[0] === 'a' ? 'v1Only' : name.split(' ')[0]
    renderRaw(id, raw())
    await screen.findByTestId('film-canvas')
    expect(prepareFilm).toHaveBeenCalledTimes(1)
    const { plan, prep } = global.__player
    expect(playedCaptions()).toEqual(plan.captions)
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(renderPoster).toHaveBeenCalledTimes(1)
    expect(lastPoster()[0]).toBe(plan)
    expect(lastPoster()[1]).toBe(prep)
    // (the lite film makes no video)
    await waitFor(() => expect(exportFilm.mock.calls.length).toBe(makesVideo ? 1 : 0))
    expect(exportFilm.mock.calls.map(([o]) => [o.plan === plan, o.prep === prep])).toEqual(makesVideo ? [[true, true]] : [])
    // (still one prepare: there is no second film to make)
    expect(prepareFilm).toHaveBeenCalledTimes(1)
    // private rounds in full: allPrivate's best round with its course
    expect(id !== 'allPrivate' || plan.beats.find((b) => b.id === 'best').data.course === 'Papago Golf Club').toBe(true)
    expect(document.body.textContent).not.toMatch(SPLIT_WORDS)
  })

  test.each([
    ['Your handicap', (plan) => !plan.captions.some((c) => /handicap/i.test(c))],
    ['Map', (plan) => !ids(plan).includes('map') && !plan.captions.some((c) => /A map of my courses/.test(c))],
    ['Course names', (plan) => !plan.captions.some((c) => /Papago|Grayhawk|Encanto|McDonald/.test(c))],
  ])('%s off: one more prepare, the poster and the video get the new plan, and Watch again plays it', async (label, without) => {
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    const before = prepareFilm.mock.calls.length
    fireEvent.click(screen.getByRole('switch', { name: label }))
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    expect(prepareFilm.mock.calls.length).toBe(before + 1)
    const plan = exportFilm.mock.calls[1][0].plan
    expect(lastPoster()[0]).toBe(plan)
    expect(exportFilm.mock.calls[1][0].prep).toBe(lastPoster()[1])
    expect(without(plan)).toBe(true)
    // the switch stays listed, off
    expect(screen.getByRole('switch', { name: label })).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await screen.findByTestId('film-canvas')
    expect(global.__player.plan).toBe(plan)
    expect(playedCaptions()).toEqual(plan.captions)
    expect(document.body.textContent).not.toMatch(SPLIT_WORDS)
  })

  test('Watch again while the film is being made again: it waits, then plays the new film, never the old one', async () => {
    renderFilm('typical')
    await toEnd()
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(1))
    const old = lastPoster()[0]
    let release
    const gate = new Promise((resolve) => { release = resolve })
    prepareFilm.mockImplementation(async (...args) => {
      await gate
      return actualPrepareFilm(...args)
    })
    fireEvent.click(screen.getByRole('switch', { name: 'Your handicap' }))
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    // (still the end screen: nothing plays yet)
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.getByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
    // (and it says so: review of the one film, the tap looked dead)
    expect(screen.getByRole('button', { name: 'Getting your film ready…' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Getting your film ready. It plays as soon as it is ready.')).toBeInTheDocument()
    await act(async () => { release() })
    await screen.findByTestId('film-canvas')
    await waitFor(() => expect(renderPoster).toHaveBeenCalledTimes(2))
    const plan = lastPoster()[0]
    expect(global.__player.plan).toBe(plan)
    expect(global.__player.plan).not.toBe(old)
    expect(ids(plan)).not.toContain('handicap')
    expect(playedCaptions()).toEqual(plan.captions)
  })

  // Review of the one film: a photo that never answers held every film made
  // again for the photos part's whole wait (5 s per switch). The film made
  // again keeps the photos it had (loaded) and waits for a missing one only
  // REBUILD_PHOTOS_MS
  test('one photo that never answers: after a switch, Watch again plays within about a second, with the photos the film had', async () => {
    // every photo loads at once, except one: its first try fails at once
    // (so the film plays without it), every later one never answers
    let tries = 0
    global.Image = class {
      constructor() { this.naturalWidth = 4000; this.naturalHeight = 3000 }
      set src(value) {
        this._src = value
        if (!value) return
        if (/p000/.test(value)) {
          tries += 1
          if (tries <= 2) setTimeout(() => this.onerror && this.onerror(new Error('gone')), 0)
          return
        }
        setTimeout(() => this.onload && this.onload(), 0)
      }
    }
    const raw = rawWithPhotos('typical', { pick: (r, i) => i < 5 })
    const copy = JSON.parse(JSON.stringify(raw))
    const p = { recap: normalizeRecap(copy, 2026), wrap: normalizeWrap(copy.wrap) }
    p.wrap.settings.video = false
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={p.recap} wrap={p.wrap} year={2026} username={PERSONAS.typical.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    await screen.findByTestId('film-canvas')
    const had = global.__player.plan.beats.find((b) => b.id === 'photos')
    expect(had).toBeTruthy()
    await toEnd()
    // (its film-sized copy and its original both failed: two tries)
    expect(tries).toBe(2)
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    const flipped = Date.now()
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await screen.findByTestId('film-canvas', {}, { timeout: 3000 })
    expect(Date.now() - flipped).toBeLessThan(2000)
    // (the missing photo was asked for again, and the film didn't wait for it)
    expect(tries).toBeGreaterThan(2)
    const now = global.__player.plan.beats.find((b) => b.id === 'photos')
    expect(now.data.items.length).toBe(had.data.items.length)
    expect(global.__player.plan.toggles.courseNames).toBe(false)
  })

  // Challenge of the one-film spec: two quick switches can each start a
  // prepare; the last one wins everywhere
  test('two quick switches: the poster, the video and Watch again all use the last', async () => {
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('switch', { name: 'Map' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    const plan = exportFilm.mock.calls[1][0].plan
    expect(plan.toggles).toEqual({ courseNames: false, map: false, handicap: true, photos: true })
    expect(lastPoster()[0]).toBe(plan)
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await screen.findByTestId('film-canvas')
    expect(global.__player.plan).toBe(plan)
  })

  test('a part that can\'t draw into the video is left out of what Watch again plays', async () => {
    exportFilm
      .mockImplementationOnce(async () => { throw Object.assign(new Error('bad'), { name: 'BeatError', beatId: 'map' }) })
      .mockImplementation(() => new Promise(() => {}))
    renderFilm('typical', { video: true })
    await toEnd()
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await screen.findByTestId('film-canvas')
    expect(ids(global.__player.plan)).not.toContain('map')
    expect(global.__player.plan).toBe(exportFilm.mock.calls[1][0].plan)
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
    // (standing in for the film's end card, it has no WEEK STREAK: the film
    // never shows weeks in a row)
    expect(v1Cards().some(drewStreak)).toBe(false)
  })

  // One film: the stand-in poster says what the film's end card says, and
  // nothing the film never shows (weeks in a row, badges, reactions), whatever
  // v1 says
  test('the v1 card as the poster says what the end card says: no WEEK STREAK, BADGES, REACTIONS or Dogleg Score tile the film lacks', async () => {
    renderPoster.mockRejectedValue(new Error('toBlob gave nothing'))
    withRadialGradient()
    const v1Cards = () => canvasMock.contexts.filter((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'MY 2026 ON DOGLEG'))
    const p = persona('upIndex')
    const recap = {
      ...p.recap,
      longest_streak_weeks: 4,
      reactions_received: 9,
      achievements_count: 7,
      best_dogleg_round: { ...p.recap.best_round, holes_played: 18, dogleg_score: 9.5, strokes_vs_usual: 8, is_private: false },
    }
    render(
      <MemoryRouter initialEntries={['/recap']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FilmView recap={recap} wrap={p.wrap} year={2026} username={p.username} onClose={jest.fn()} />
      </MemoryRouter>,
    )
    await toEnd()
    await screen.findByRole('img', { name: /^The end of your 2026 film/ })
    await waitFor(() => expect(v1Cards().length).toBeGreaterThan(0))
    expect(v1Cards().some(drewStreak)).toBe(false)
    expect(v1Cards().some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && /DOGLEG SCORE|out of 10|BADGES|REACTIONS/.test(String(e[1]))))).toBe(false)
    expect(v1Cards().some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'BIRDIES'))).toBe(true)
    expect(v1Cards().some((ctx) => ctx.__log.some((e) => e[0] === 'fillText' && e[1] === 'BEST ROUND'))).toBe(true)
  })

  // Final pass round 1: a switch makes the film again; when that fails, the
  // v1 story takes over, and its share picture brought the HANDICAP tile
  // back after "Your handicap" was switched off
  test('the engine failing after a switch: the v1 story\'s picture keeps the switch, and says what its cards say', async () => {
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
    // (its cards' weeks in a row: upIndex played 2 weeks in a row)
    expect(v1Cards().every(drewStreak)).toBe(true)
    // and no handicap card either: the cards say what the picture shows
    const seen = new Set()
    for (let i = 0; i < 8; i++) {
      for (const eyebrow of ['Handicap index', 'Where you played']) {
        if (screen.queryByText(eyebrow)) seen.add(eyebrow)
      }
      const nextButton = screen.queryByRole('button', { name: 'Next ›' })
      if (!nextButton) break
      fireEvent.click(nextButton)
    }
    expect([...seen]).toEqual(['Where you played'])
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

  // The stand-in poster (renderPoster failed) says what the film's end card
  // says: the best round's score and to-par as the film shows it (or none),
  // BEST NINE and MY ROUND, the course count with private-only clubs, the
  // birdies, the handicap per the switch, the Dogleg Score only with its
  // cell; never reactions, badges or weeks in a row
  test.each(['typical', 'upIndex', 'twoClubs', 'thinHbh', 'thinTotal', 'rich', 'richPrivate', 'mapMixed', 'allPrivate', 'onlyNines', 'homeCourse', 'parsOnly', 'big', 'v1Only', 'v1NoBest', 'v1Bare'])('filmPicture says what the end card says: %s', (id) => {
    const data = buildFilmData(loadPersona(id))
    for (const toggles of [{}, { handicap: false }, { courseNames: false, map: false }]) {
      const plan = planFilm(data, { toggles })
      const film = withSwitches(data, plan.toggles)
      const cells = plan.beats.find((b) => b.id === 'end').data.cells
      const cell = (re) => cells.find((c) => re.test(c.label)) || null
      const pic = filmPicture(plan, film)
      const tiles = recapShareTiles(pic)
      const tile = (re) => tiles.find((t) => re.test(t.label)) || null
      const where = `${id} ${JSON.stringify(toggles)}`
      // the best round: the end card's first cell, with the part's to-par
      const best = plan.beats.find((b) => b.id === 'best')
      const bestCell = cell(/^(BEST ROUND|BEST NINE|MY ROUND)$/)
      expect([where, tile(/^(BEST ROUND|BEST NINE|MY ROUND)$/)]).toEqual([where, bestCell
        ? { label: bestCell.label, value: bestCell.value, sub: best.data.toPar ? `${best.data.toPar} vs par` : null }
        : null])
      expect([where, !!tile(/^HANDICAP$/)]).toEqual([where, !!cell(/^HANDICAP$/)])
      // the courses: the end card's count, only when it has the cell
      expect([where, pic.courses]).toEqual([where, cell(/^COURSES$/) ? Number(cell(/^COURSES$/).value) : 0])
      // the birdies: the end card's under-par cell as it is (its label and
      // number), with the birdies part's "including N holes in one" (review
      // of the one film: never BIRDIES 13 "+ 1 eagle, 1 hole in one" where
      // the film says BIRDIES & EAGLES 15)
      const under = cell(/BIRDIE|EAGLE|HOLES? IN ONE/)
      const birdiesPart = plan.beats.find((b) => b.id === 'birdies')
      expect([where, tile(/BIRDIE|EAGLE|HOLES? IN ONE/)]).toEqual([where, under
        ? { label: under.label, value: under.value, sub: birdiesPart?.data?.including || null }
        : null])
      // every number on a tile is one of the end card's numbers
      const values = cells.map((c) => String(c.value))
      expect([where, tiles.map((t) => t.value).filter((v) => !values.includes(String(v)))]).toEqual([where, []])
      // (no birdie or better: the end card's PARS cell; review of the
      // one-film spec)
      const pars = cell(/^PARS$/)
      expect([where, tile(/^PARS$/)]).toEqual([where, pars ? { label: 'PARS', value: pars.value, sub: null } : null])
      expect([where, !!tile(/DOGLEG SCORE/)]).toEqual([where, !!cell(/DOGLEG SCORE/)])
      expect([where, tiles.filter((t) => /REACTIONS|BADGES|WEEK STREAK/.test(t.label))]).toEqual([where, []])
    }
  })

  test('filmPicture: a private best round in full, the lite film\'s v1 best round, and MY ROUND in a year of one round', () => {
    const pic = (id, toggles) => {
      const data = buildFilmData(loadPersona(id))
      const plan = planFilm(data, { toggles })
      return filmPicture(plan, withSwitches(data, plan.toggles))
    }
    expect(pic('typical').best).toEqual({ score: '80', toPar: '+8', label: 'BEST ROUND' })
    // (allPrivate: a private best round, 87 on par 72: no to-par past +9)
    expect(pic('allPrivate').best).toEqual({ score: '87', toPar: null, label: 'BEST ROUND' })
    expect(pic('allPrivate').courses).toBe(buildFilmData(loadPersona('allPrivate')).clubsTotal)
    expect(pic('v1Only').best).toEqual({ score: String(loadPersona('v1Only').recap.best_round.total_score), toPar: null, label: 'BEST ROUND' })
    expect(pic('v1Bare').best).toBeNull()
    expect(pic('thinTotal').best.label).toBe('MY ROUND')
    expect(pic('typical', { handicap: false }).handicapTile).toBe(false)
    expect(pic('typical').handicapTile).toEqual({ label: 'HANDICAP', value: '14.0', sub: 'down 2.1 since May' })
    // (a year of pars and no birdie: PARS, as the end card)
    expect(recapShareTiles(pic('parsOnly')).find((t) => t.label === 'PARS')).toEqual({ label: 'PARS', value: String(buildFilmData(loadPersona('parsOnly')).holes.counts.pars), sub: null })
  })

  test('a year of one round: the film, the stand-in poster and the simpler version\'s picture all say MY ROUND, a private round\'s too', () => {
    const labels = (film, recap) => {
      const plan = planFilm(film)
      return [
        plan.beats.find((b) => b.id === 'best').data.eyebrow,
        plan.beats.find((b) => b.id === 'end').data.cells[0].label,
        recapShareTiles(filmPicture(plan, withSwitches(film, plan.toggles)))[0].label,
        recapShareTiles(storyPicture(recap))[0].label,
      ]
    }
    for (const id of ['thinTotal', 'thinHbh']) {
      const p = loadPersona(id)
      expect([id, ...labels(buildFilmData(p), p.recap)]).toEqual([id, 'My round', 'MY ROUND', 'MY ROUND', 'MY ROUND'])
    }
    const year = (specs) => {
      const raw = JSON.parse(JSON.stringify(buildPersona('7e57a101', specs, { tenure: { joined_on: '2024-04-01', rounds_before_year: 12 } }).raw))
      const recap = normalizeRecap(raw, 2026)
      return labels(buildFilmData({ recap, wrap: normalizeWrap(raw.wrap), username: 'alex_fairway', today: '2026-12-14' }), recap)
    }
    expect(year([{ c: 'kenmac', on: '2026-06-06', score: 84, private: true }])).toEqual(['My round', 'MY ROUND', 'MY ROUND', 'MY ROUND'])
    expect(year([{ c: 'kenmac', on: '2026-06-06', score: 84 }, { c: 'papago', on: '2026-07-11', score: 88 }]))
      .toEqual(['Best round', 'BEST ROUND', 'BEST ROUND', 'BEST ROUND'])
  })

  test('a part that can\'t draw into the poster is left out of the film, and of what Watch again plays', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    await screen.findByTestId('film-canvas')
    expect(ids(global.__player.plan)).not.toContain('birdies')
    expect(global.__player.plan).toBe(renderPoster.mock.calls[1][0])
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
    // two quick switches: a new poster and a new video, from the latest film
    await waitFor(() => expect(exportFilm).toHaveBeenCalledTimes(2))
    expect(ids(lastPoster()[0])).not.toContain('map')
    expect(exportFilm.mock.calls[1][0].plan).toBe(lastPoster()[0])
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

  test('closing a replay (× or Escape) goes back to the end screen, switches kept', async () => {
    const { onClose } = renderFilm('typical')
    await toEnd()
    fireEvent.click(screen.getByRole('switch', { name: 'Course names' }))
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('heading', { name: 'Your 2026 film' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Course names' })).not.toBeChecked()
    expect(onClose).not.toHaveBeenCalled()
    // and Escape the same way
    fireEvent.click(screen.getByRole('button', { name: 'Watch again' }))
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

  test('photos that don\'t load: the part is left out of the film quietly (and so of the video), and the Photos switch is not offered', async () => {
    // (beforeEach: every image fails at once)
    renderPhotos('typical')
    await screen.findByTestId('film-canvas')
    expect(photosBeat(global.__player.plan)).toBeNull()
    await waitFor(() => expect(renderPoster).toHaveBeenCalled())
    expect(photosBeat(renderPoster.mock.calls[renderPoster.mock.calls.length - 1][0])).toBeNull()
    await toEnd()
    expect(screen.getByRole('switch', { name: 'Map' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Photos' })).not.toBeInTheDocument()
    expect(reportError).not.toHaveBeenCalled()
    expect(trackEvent).not.toHaveBeenCalledWith('recap_film_error', expect.objectContaining({ beat: 'photos' }))
  })

  test('photos that load: the part is in the film and so in its poster\'s plan and the video, its caption says what it shows, and Photos is offered', async () => {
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
    expect(share).toBe(global.__player.plan)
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

