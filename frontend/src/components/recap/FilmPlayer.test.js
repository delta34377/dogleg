import { act, fireEvent, render, screen, within } from '@testing-library/react'
import FilmPlayer, { frameLayout } from './FilmPlayer'
import { installCanvasMock } from '../../recap/__fixtures__/recordingCtx'
import { planOf, prepOf } from '../../recap/__fixtures__/films'
import { notInVideo } from '../../recap/plan'
import { BEATS } from '../../recap/film/beats'
import { XF } from '../../recap/contracts'
import { FULL_VIEW, drawFilm } from '../../recap/film/drawFilm'
import { ART_AIR, fittedBox, holeBox } from '../../recap/film/kit'
import { coverHoleFit } from '../../recap/film/beats/cover'
import { CTA, FINISH, HEAD, TILES_BOTTOM, finishFit, headShift } from '../../recap/film/beats/end'
import { createRecordingCtx, fontPx } from '../../recap/__fixtures__/recordingCtx'

// The film player with the real engine (persona plans, recording canvas)
// and Jest's fake clock, which drives requestAnimationFrame and
// performance.now: autoplay, the controls, holds, keys, captions, reduced
// motion, the chips, and a part that throws mid-play.

let canvasMock
beforeEach(() => {
  canvasMock = installCanvasMock()
})
afterEach(() => {
  jest.useRealTimers()
  canvasMock.restore()
  jest.restoreAllMocks()
})

async function setup(id = 'typical', { audience = 'app', toggles, reducedMotion = false, ...props } = {}) {
  const plan = planOf(id, audience, toggles, { reducedMotion })
  const prep = await prepOf(plan)
  const handlers = {
    onEnd: jest.fn(),
    onClose: jest.fn(),
    onBeatError: jest.fn(),
    onPlayingChange: jest.fn(),
    onFirstPlay: jest.fn(),
    onTextView: jest.fn(),
  }
  jest.useFakeTimers()
  const utils = render(
    <FilmPlayer plan={plan} prep={prep} year={2026} reducedMotion={reducedMotion} {...handlers} {...props} />,
  )
  return { plan, prep, ...handlers, ...utils }
}

const advance = (ms) => act(() => { jest.advanceTimersByTime(ms) })
const caption = () => screen.getByTestId('film-caption').textContent
const part = () => /Part (\d+) of (\d+)/.exec(screen.getByRole('region').textContent)?.[1]
const pauseButton = () => screen.getByRole('button', { name: /^(Pause|Play) film$/ })
const tapLayer = () => screen.getByTestId('film-tap')
const captionOf = (plan, id) => plan.beats.find((b) => b.id === id).caption

function tapAt(x) {
  jest.spyOn(tapLayer(), 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 600, right: 300, bottom: 600 })
  fireEvent.pointerDown(tapLayer())
  fireEvent.pointerUp(tapLayer())
  fireEvent.click(tapLayer(), { clientX: x })
}

describe('playback', () => {
  test('plays on its own, then stops on the poster and opens the end screen', async () => {
    const { plan, onEnd, onFirstPlay, onPlayingChange } = await setup('typical')
    expect(screen.getByTestId('film-canvas')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('region', { name: 'Your 2026 on Dogleg' })).toBeInTheDocument()
    expect(onFirstPlay).toHaveBeenCalledTimes(1)
    expect(onPlayingChange).toHaveBeenLastCalledWith(true)
    expect(pauseButton()).toHaveAccessibleName('Pause film')
    expect(caption()).toBe(plan.captions[0])

    advance(5000)
    expect(caption()).toBe(plan.captions[1])
    expect(onEnd).not.toHaveBeenCalled()

    advance(plan.total * 1000)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(caption()).toBe(plan.captions[plan.captions.length - 1])
    expect(onPlayingChange).toHaveBeenLastCalledWith(false)
    // the last frame drawn is the poster frame (total - 0.001), fully opaque
    const ctx = canvasMock.contexts.find((c) => c.__state.canvas === screen.getByTestId('film-canvas'))
    const last = ctx.__log.filter((e) => e[0] === 'fillText').slice(-1)[0]
    expect(last[1]).toBe('www.dogleg.io/j/alex_fairway/r')
    advance(10000)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onFirstPlay).toHaveBeenCalledTimes(1)
  })

  test('the canvas keeps 9:16 and the content zone between the bars (SPEC 3.4)', () => {
    // 390 x 844 installed app: 390 x 763 stage
    const app = frameLayout(390, 763)
    expect(app.s).toBeCloseTo(1.083, 3)
    expect(app.width / app.height).toBeCloseTo(9 / 16, 5)
    // the content zone (y 80-545) sits between the two 44 px bars
    expect(app.top + 80 * app.s).toBeGreaterThanOrEqual(44 - 1e-9)
    expect(app.top + 545 * app.s).toBeLessThanOrEqual(763 - 44 + 1e-9)
    // iPhone SE in a Safari tab: 13 u is still 13 px
    expect(frameLayout(375, 553).s).toBeCloseTo(1, 3)
    // no bigger than 480 x 853 on a desktop
    expect(frameLayout(1400, 1000).width).toBeCloseTo(480, 5)
  })

  // The holes on the cover and the end card are drawn below the content
  // zone: on these phones the bars covered them (and the top bar the end
  // card's header). The player passes the band its bars leave (`view`)
  describe('the cover and the end card keep clear of the bars', () => {
    const PHONES = [[375, 667], [390, 664], [393, 659], [375, 553], [390, 797], [390, 844]]
    test.each(PHONES)('%i x %i', (w, h) => {
      const L = frameLayout(w, h)
      const v = L.view
      // the band between the two 44 px bars, in u
      expect(v.top).toBeCloseTo(Math.max(0, (44 - L.top) / L.s), 6)
      expect(v.bottom).toBeCloseTo(Math.min(640, (h - 44 - L.top) / L.s), 6)
      expect(v.top).toBeLessThanOrEqual(80 + 1e-9)
      expect(v.bottom).toBeGreaterThanOrEqual(545 - 1e-9)
      // the cover's hole: drawn, wholly inside the band
      const cover = fittedBox(holeBox(), coverHoleFit(v))
      expect(cover).not.toBeNull()
      expect(cover[1]).toBeGreaterThanOrEqual(v.top)
      expect(cover[3]).toBeLessThanOrEqual(v.bottom - ART_AIR + 1e-6)
      // the end card's hole: under the link and inside the band, or left out
      const fit = finishFit(v)
      const box = fit ? fittedBox(holeBox({ ...FINISH }), fit) : null
      expect(fit === null || box[1] >= CTA.y + CTA.h).toBe(true)
      expect(fit === null || box[3] <= v.bottom - ART_AIR + 1e-6).toBe(true)
      expect(fit === null || fit.k >= 0.5).toBe(true)
      // the header card's top clear of the top bar
      expect(HEAD.y + headShift(v)).toBeGreaterThanOrEqual(v.top + 4)
    })

    test('a tall phone, the poster and the video: nothing moves', () => {
      for (const v of [FULL_VIEW, frameLayout(390, 844).view]) {
        expect(headShift(v)).toBe(0)
        expect(finishFit(v)).toEqual(expect.objectContaining({ k: 1, top: holeBox({ ...FINISH })[1] }))
        expect(coverHoleFit(v)).toEqual(expect.objectContaining({ k: 1, top: holeBox()[1] }))
      }
      // the iPhone SE in Safari: the end card's hole would be a sliver; it goes
      expect(finishFit(frameLayout(375, 553).view)).toBeNull()
    })

    test.each([[390, 664], [375, 553]])('%i x %i: every word of the end card is between the bars, the tiles under the header', async (w, h) => {
      const plan = planOf('rich', 'app')
      const prep = await prepOf(plan)
      const v = frameLayout(w, h).view
      const ctx = createRecordingCtx()
      drawFilm(ctx, plan.total - 0.001, prep, 1, (id, e) => { throw e }, v)
      let font = null
      const words = []
      for (const e of ctx.__log) {
        if (e[0] === 'set:font') font = e[1]
        if (e[0] === 'fillText') words.push({ text: String(e[1]), top: e[3] - fontPx(font) * 0.72, y: e[3] })
      }
      expect(words.length).toBeGreaterThan(8)
      expect(words.filter((x) => x.top < v.top || x.y > v.bottom)).toEqual([])
      const dy = headShift(v)
      expect(dy).toBeGreaterThan(0)
      const tiles = prep.byBeat.end.tilesBy[[0, 24, 48].indexOf(dy)]
      tiles.forEach((c) => {
        expect(c.ty).toBeGreaterThanOrEqual(HEAD.y + dy + HEAD.h)
        expect(c.ty + c.th).toBeLessThanOrEqual(TILES_BOTTOM + 1e-6)
      })
    })
  })

  test('the bottom bar turns solid only where the watermark would show through it', () => {
    // iPhone SE in a Safari tab: the watermark (y 560 u+) runs under the bar
    expect(frameLayout(375, 553).solidBottomBar).toBe(true)
    // every taller phone: the 72 % bar as before
    for (const [w, h] of [[375, 667], [390, 664], [390, 763], [390, 844], [430, 932], [1400, 1000]]) {
      expect({ w, h, solid: frameLayout(w, h).solidBottomBar }).toEqual({ w, h, solid: false })
    }
  })
})

describe('pause', () => {
  test('the Pause button and Space pause and play; Space on a button is left to the button', async () => {
    const { plan, onPlayingChange } = await setup('typical')
    fireEvent.click(pauseButton())
    expect(pauseButton()).toHaveAccessibleName('Play film')
    expect(onPlayingChange).toHaveBeenLastCalledWith(false)
    advance(20000)
    expect(caption()).toBe(plan.captions[0])

    fireEvent.keyDown(document.body, { key: ' ' })
    expect(pauseButton()).toHaveAccessibleName('Pause film')
    advance(4000)
    expect(caption()).toBe(plan.captions[1])

    fireEvent.keyDown(document.body, { key: ' ' })
    expect(pauseButton()).toHaveAccessibleName('Play film')
    // a Space on a focused button is that button's own
    fireEvent.keyDown(screen.getByRole('button', { name: 'Next ›' }), { key: ' ' })
    expect(pauseButton()).toHaveAccessibleName('Play film')
  })

  test('press and hold pauses while held; letting go resumes, and the click after it is not a tap', async () => {
    const { plan } = await setup('typical')
    advance(3500) // into the second part
    expect(caption()).toBe(plan.captions[1])
    fireEvent.pointerDown(tapLayer())
    advance(300)
    expect(pauseButton()).toHaveAccessibleName('Play film')
    advance(20000)
    expect(caption()).toBe(plan.captions[1])
    fireEvent.pointerUp(tapLayer())
    fireEvent.click(tapLayer(), { clientX: 280 })
    expect(pauseButton()).toHaveAccessibleName('Pause film')
    // the click that ended the hold did not skip a part
    expect(caption()).toBe(plan.captions[1])
    // a quick tap still does
    tapAt(280)
    expect(caption()).toBe(plan.captions[2])
  })

  test('a system gesture cancelling a hold resumes and is never a tap', async () => {
    const { plan } = await setup('typical')
    advance(3500)
    fireEvent.pointerDown(tapLayer())
    advance(400)
    expect(pauseButton()).toHaveAccessibleName('Play film')
    fireEvent.pointerCancel(tapLayer())
    expect(pauseButton()).toHaveAccessibleName('Pause film')
    fireEvent.click(tapLayer(), { clientX: 280 })
    expect(caption()).toBe(plan.captions[1])
    // a cancel before the hold registered is not a tap either
    fireEvent.pointerDown(tapLayer())
    fireEvent.pointerCancel(tapLayer())
    fireEvent.click(tapLayer(), { clientX: 280 })
    expect(caption()).toBe(plan.captions[1])
  })

  test('the page going hidden pauses the film', async () => {
    const { plan } = await setup('typical')
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(pauseButton()).toHaveAccessibleName('Play film')
    hidden.mockReturnValue(false)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    advance(20000)
    expect(caption()).toBe(plan.captions[0])
  })
})

describe('moving around', () => {
  test('taps: the right 70% goes on, the left 30% goes back (restart after 1 s in)', async () => {
    const { plan } = await setup('typical')
    tapAt(250)
    expect(caption()).toBe(plan.captions[1])
    tapAt(250)
    expect(caption()).toBe(plan.captions[2])
    // less than 1 s in: the part before
    tapAt(30)
    expect(caption()).toBe(plan.captions[1])
    // more than 1 s in: this part again, from its start
    advance(2000)
    tapAt(30)
    expect(caption()).toBe(plan.captions[1])
    expect(part()).toBe('2')
    tapAt(30)
    expect(caption()).toBe(plan.captions[0])
  })

  test('the arrows and the Back / Next buttons', async () => {
    const { plan, onEnd } = await setup('thinTotal')
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(caption()).toBe(plan.captions[1])
    fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
    expect(caption()).toBe(plan.captions[2])
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    expect(caption()).toBe(plan.captions[1])
    fireEvent.click(screen.getByRole('button', { name: '‹ Back' }))
    expect(caption()).toBe(plan.captions[0])
    // Next on the end card finishes the film
    plan.captions.slice(1).forEach(() => fireEvent.keyDown(document.body, { key: 'ArrowRight' }))
    expect(caption()).toBe(plan.captions[plan.captions.length - 1])
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  test('Escape and × close; Escape while typing does not', async () => {
    const { onClose } = await setup('thinTotal')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
    input.remove()
  })
})

describe('for screen readers', () => {
  test('the live region follows the film, part by part, and every caption is listed', async () => {
    const { plan } = await setup('typical')
    const seen = [caption()]
    for (let t = 0; t <= plan.total * 1000 + 500; t += 250) {
      advance(250)
      if (caption() !== seen[seen.length - 1]) seen.push(caption())
    }
    expect(seen).toEqual(plan.captions)
    expect(screen.getByTestId('film-caption')).toHaveAttribute('aria-live', 'polite')
    const list = screen.getByRole('list', { name: 'The film, part by part', hidden: true })
    expect(within(list).getAllByRole('listitem', { hidden: true }).map((li) => li.textContent)).toEqual(plan.captions)
  })

  test('Show as text lists every caption and pauses the film', async () => {
    const { plan, onTextView } = await setup('typical')
    advance(3500)
    fireEvent.click(screen.getByRole('button', { name: 'Show as text' }))
    expect(onTextView).toHaveBeenCalledTimes(1)
    const sheet = screen.getByRole('dialog', { name: 'The film as text' })
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(plan.captions)
    advance(20000)
    expect(caption()).toBe(plan.captions[1])
    // Escape closes the text, not the film
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(pauseButton()).toHaveAccessibleName('Pause film')
  })
})

describe('reduced motion', () => {
  test('step mode: each part shown complete, changed by a cut after max(6 s, its length) or a tap', async () => {
    const { plan } = await setup('typical', { reducedMotion: true })
    const ctx = canvasMock.contexts.find((c) => c.__state.canvas === screen.getByTestId('film-canvas'))
    expect(caption()).toBe(plan.captions[0])
    // the cover is 2.8 s long: it still holds for 6 s
    advance(5800)
    expect(caption()).toBe(plan.captions[0])
    advance(400)
    expect(caption()).toBe(plan.captions[1])
    // every frame drawn so far is a beat's finished still, never a cross-fade
    const alphas = ctx.__log.filter((e) => e[0] === 'set:globalAlpha').map((e) => e[1])
    expect(alphas.every((a) => a === 1)).toBe(true)
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(caption()).toBe(plan.captions[2])
    fireEvent.click(pauseButton())
    advance(30000)
    expect(caption()).toBe(plan.captions[2])
  })
})

test('unmounting gives the canvas\'s memory back (iOS has a total canvas budget)', async () => {
  const { unmount } = await setup('typical')
  const canvas = screen.getByTestId('film-canvas')
  expect(canvas.width).toBeGreaterThan(1)
  unmount()
  expect(canvas.width).toBe(0)
  expect(canvas.height).toBe(0)
})

describe('the chips', () => {
  test('"Not in your video" on a part the shared video leaves out (the handicap, switched off)', async () => {
    const share = planOf('typical', 'share', { courseNames: true, map: true, handicap: false })
    const app = planOf('typical', 'app')
    const missing = notInVideo(app, share)
    expect(missing.has('handicap')).toBe(true)
    const inVideo = new Set(share.beats.map((b) => b.id))
    const { plan } = await setup('typical', { notInVideo: missing, inVideo })
    expect(screen.queryByText('Not in your video')).not.toBeInTheDocument()
    const at = plan.beats.findIndex((b) => b.id === 'handicap')
    for (let i = 0; i < at; i++) fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(caption()).toBe(captionOf(plan, 'handicap'))
    expect(screen.getByText('Not in your video')).toBeInTheDocument()
    // the end card is in the video, without its HANDICAP cell (final pass
    // round 5)
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(caption()).toBe(captionOf(plan, 'end'))
    expect(screen.queryByText('Not in your video')).not.toBeInTheDocument()
    expect(screen.getByText('Different in your video')).toBeInTheDocument()
  })

  test('"Different in your video" on the app\'s map when it shows a private club (the video has the map, with fewer pins)', async () => {
    const app = planOf('mapMixed', 'app')
    const share = planOf('mapMixed', 'share')
    const missing = notInVideo(app, share)
    expect(missing.has('map')).toBe(true)
    const inVideo = new Set(share.beats.map((b) => b.id))
    const { plan } = await setup('mapMixed', { notInVideo: missing, inVideo })
    const at = plan.beats.findIndex((b) => b.id === 'map')
    for (let i = 0; i < at; i++) fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(caption()).toBe(captionOf(plan, 'map'))
    expect(screen.getByText('Different in your video')).toBeInTheDocument()
    expect(screen.queryByText('Not in your video')).not.toBeInTheDocument()
  })

  test('"What friends see" all through the share preview', async () => {
    const { plan } = await setup('typical', { audience: 'share', mode: 'preview' })
    expect(screen.getByText('What friends see')).toBeInTheDocument()
    plan.beats.slice(1).forEach(() => fireEvent.keyDown(document.body, { key: 'ArrowRight' }))
    expect(screen.getByText('What friends see')).toBeInTheDocument()
    expect(screen.queryByText('Not in your video')).not.toBeInTheDocument()
  })
})

test('a part that throws mid-play is reported once and skipped: the film goes on', async () => {
  const realDraw = BEATS.birdies.draw
  jest.spyOn(BEATS.birdies, 'draw').mockImplementation(() => { throw new Error('bad hole') })
  const { plan, onBeatError } = await setup('typical')
  const birdies = plan.beats.find((b) => b.id === 'birdies')
  const courses = plan.beats.find((b) => b.id === 'courses')
  advance((birdies.start + XF) * 1000 + 100)
  expect(onBeatError).toHaveBeenCalledTimes(1)
  expect(onBeatError).toHaveBeenCalledWith('birdies', expect.any(Error))
  // never left on the broken part
  expect(caption()).toBe(courses.caption)
  advance(1000)
  expect(caption()).toBe(courses.caption)
  expect(onBeatError).toHaveBeenCalledTimes(1)
  BEATS.birdies.draw = realDraw
})
