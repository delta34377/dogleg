import { FIT_FLOOR, FIT_SLACK, FITS, fitCard, fitStyle, readFit, sameFit } from './cardFit'

describe('fitCard', () => {
  test('a card no taller than the room is drawn as it is', () => {
    expect(fitCard(300, 300)).toBe(FITS)
    expect(fitCard(120.5, 400)).toBe(FITS)
    expect(fitStyle(fitCard(300, 300))).toBeUndefined()
  })

  test('missing sizes (no layout, as in tests) leave the card as it is', () => {
    expect(fitCard(0, 300)).toBe(FITS)
    expect(fitCard(NaN, 300)).toBe(FITS)
    expect(fitCard(500, 0)).toBe(FITS)
    expect(fitCard(500, -20)).toBe(FITS)
  })

  test('a taller card: the room over its height, in thousandths, rounded down', () => {
    // the last card at 375x601: 494 px of card in 473 px of room
    const fit = fitCard(494, 473)
    expect(fit).toEqual({ scale: 0.957, scrolls: false, natural: 494, room: 473 })
    expect(494 * fit.scale).toBeLessThanOrEqual(473)
    expect(494 * 0.958).toBeGreaterThan(473)
  })

  // the lowest scale a card of this height is drawn at: FIT_SLACK px
  // shorter than at the floor
  const lowestFor = (natural) => (FIT_FLOOR * natural - FIT_SLACK) / natural

  test('never a fraction of a pixel over, whatever the sizes', () => {
    const wrong = []
    let scaled = 0
    let scrolled = 0
    for (let natural = 120; natural < 1400; natural += 7.3) {
      for (let room = 100; room < 900; room += 3.7) {
        const fit = fitCard(natural, room)
        const drawn = fit === FITS ? natural : fit.scale * natural
        const low = lowestFor(natural)
        const bad = fit === FITS ? natural > room
          : fit.scrolls ? drawn <= room || fit.scale >= FIT_FLOOR || fit.scale > low || fit.scale < low - 0.001
            : fit.scale >= 1 || drawn > room || fit.natural !== natural || fit.scale < low - 0.001
              || (fit.scale + 0.001) * natural <= room
        if (fit !== FITS && !fit.scrolls) scaled += 1
        if (fit.scrolls) scrolled += 1
        if (bad) wrong.push({ natural, room, fit })
      }
    }
    expect(wrong).toEqual([])
    expect(scaled).toBeGreaterThan(1000)
    expect(scrolled).toBeGreaterThan(1000)
  })

  // Review of the share-safe rule, round 7: laid out box / scale wide, a
  // line that missed fitting by less than a pixel un-wrapped at 0.999, and
  // a 4 px taller window drew the card 20 to 42 px taller, with more lines.
  // Laid out at the box's width, the drawn card follows the room: as the
  // window grows it never shrinks and never jumps, and its words never get
  // smaller (also where the scroll ends)
  test('as the room grows by 4 px steps, the card grows smoothly with it, its words never smaller', () => {
    const wrong = []
    for (const natural of [292, 332, 494, 980]) {
      let prev = null
      for (let room = 80; room <= natural + 40; room += 4) {
        const fit = fitCard(natural, room)
        // what shows in the box: the card, or the box's height when it scrolls
        const shown = Math.min(fit.scale * natural, room)
        if (prev && (fit.scale < prev.scale || shown < prev.shown || shown - prev.shown > 4 + 1)) {
          wrong.push({ natural, room, prev, scale: fit.scale, shown })
        }
        prev = { scale: fit.scale, shown }
      }
    }
    expect(wrong).toEqual([])
  })

  test('below the floor the card scrolls; at most a few px over there, it is drawn that little bit under it instead', () => {
    expect(FIT_FLOOR).toBeGreaterThanOrEqual(0.5)
    expect(FIT_FLOOR).toBeLessThan(1)
    expect(FIT_SLACK).toBeGreaterThan(0)
    expect(FIT_SLACK).toBeLessThanOrEqual(8)
    // 4 px shorter than at the floor: 596 of 1000
    expect(fitCard(1000, 400)).toEqual({ scale: 0.596, scrolls: true, natural: 1000, room: 400 })
    // exactly at the floor it fits
    expect(fitCard(1000, 1000 * FIT_FLOOR)).toMatchObject({ scale: FIT_FLOOR, scrolls: false })
    // (568x280, the last card after Invite friends opened its box: 0.8 px
    // over at the floor, and a "Scroll for more" for that, with nothing
    // more to see)
    expect(fitCard(1000, 1000 * FIT_FLOOR - 0.8)).toMatchObject({ scale: 0.599, scrolls: false })
    expect(fitCard(1000, 1000 * FIT_FLOOR - FIT_SLACK)).toMatchObject({ scale: 0.596, scrolls: false })
    expect(fitCard(1000, 1000 * FIT_FLOOR - FIT_SLACK - 0.5)).toMatchObject({ scale: 0.596, scrolls: true })
    // (a floor of its own: 0.75 of 500, less 4 px)
    expect(fitCard(500, 300, 0.75)).toMatchObject({ scale: 0.742, scrolls: true })
  })

  test('the wrapper: drawn smaller from its top centre, without the height it no longer shows', () => {
    const fit = fitCard(500, 400)
    expect(fit.scale).toBe(0.8)
    const style = fitStyle(fit)
    expect(style).toEqual({
      marginTop: 0,
      marginBottom: -(500 * (1 - 0.8)),
      transform: 'scale(0.8)',
      transformOrigin: '50% 0',
    })
    // never laid out wider than the box
    expect(style.width).toBeUndefined()
    expect(style.marginLeft).toBeUndefined()
    // drawn, it is the room's height
    expect(500 + style.marginBottom).toBeCloseTo(400, 9)
    expect(fitStyle(null)).toBeUndefined()
    expect(fitStyle(FITS)).toBeUndefined()
  })

  test('a card drawn a fraction of a pixel short of the room sits in the middle of the box; one that scrolls starts at the top', () => {
    const fit = fitCard(481, 400)
    expect(fit.scale).toBe(0.831)
    const style = fitStyle(fit)
    const drawn = fit.scale * fit.natural
    expect(style.marginTop).toBeCloseTo((400 - drawn) / 2, 9)
    // its margin box: the room
    expect(style.marginTop + fit.natural + style.marginBottom).toBeCloseTo(400, 9)
    const floor = fitStyle(fitCard(1000, 400))
    expect(floor.marginTop).toBe(0)
    expect(1000 + floor.marginBottom).toBeCloseTo(1000 * 0.596, 9)
  })

  test('sameFit compares every field', () => {
    const a = fitCard(500, 400)
    expect(sameFit(FITS, { scale: 1, scrolls: false, natural: 0, room: 0 })).toBe(true)
    expect(sameFit(a, fitCard(500, 400))).toBe(true)
    expect(sameFit(a, fitCard(501, 400))).toBe(false)
    expect(sameFit(a, fitCard(500, 401))).toBe(false)
    expect(sameFit(a, { ...a, room: 401 })).toBe(false)
    expect(sameFit(a, { ...a, scrolls: true })).toBe(false)
  })
})

describe('readFit', () => {
  const stageOf = () => {
    const stage = document.createElement('div')
    stage.style.padding = '8px 24px'
    jest.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ top: 68, bottom: 557, height: 489, left: 0, right: 375, width: 375 })
    return stage
  }

  afterEach(() => jest.restoreAllMocks())

  test('the wrapper\'s height as it is against the stage less its padding; nothing set on the page to measure it', async () => {
    const stage = stageOf()
    const wrapper = document.createElement('div')
    wrapper.style.transform = 'scale(0.9)'
    const seen = []
    new MutationObserver((records) => seen.push(...records)).observe(wrapper, { attributes: true })
    const real = window.getComputedStyle
    jest.spyOn(window, 'getComputedStyle').mockImplementation((el) => (el === wrapper ? { height: '494px' } : real(el)))
    // 489 less 16 of padding: 473 of room
    const fit = readFit(stage, wrapper)
    expect(fit).toEqual({ scale: 0.957, scrolls: false, natural: 494, room: 473 })
    expect(wrapper.getAttribute('style')).toBe('transform: scale(0.9);')
    await Promise.resolve()
    expect(seen).toEqual([])
  })

  test('the cue\'s row under the box, while it shows, is given back to the room', () => {
    const stage = stageOf()
    const wrapper = document.createElement('div')
    const real = window.getComputedStyle
    jest.spyOn(window, 'getComputedStyle').mockImplementation((el) => (el === wrapper ? { height: '494px' } : real(el)))
    expect(readFit(stage, wrapper, { reserved: 32 })).toEqual({ scale: 1, scrolls: false, natural: 0, room: 0 })
    expect(readFit(stage, wrapper, { reserved: 20 })).toMatchObject({ scale: 0.997, room: 493 })
  })

  test('a card that fits, or nothing to measure: as it is', () => {
    const stage = stageOf()
    const wrapper = document.createElement('div')
    jest.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ height: '300px' }))
    expect(readFit(stage, wrapper)).toBe(FITS)
    expect(wrapper.hasAttribute('style')).toBe(false)
    expect(readFit(null, wrapper)).toBe(FITS)
    expect(readFit(stage, null)).toBe(FITS)
  })
})
