import { FIT_FLOOR, FITS, fitCard, fitStyle, readFit, sameFit } from './cardFit'

// A card of fixed height (it never wraps)
const fixed = (h) => () => h
// A card of words that wrap, in a box `box` px wide: `head` px of heading,
// then `chars` characters of 8 px in lines of 20 px, in a card at most
// `max` px wide; laid out for a scale, both widths are divided by it
const wrapping = ({ box, head = 120, chars = 300, max = 384 }) => (scale) => {
  const w = Math.min(box, max) / scale
  return head + Math.ceil((chars * 8) / w) * 20
}

describe('fitCard', () => {
  test('a card no taller than the room is drawn as it is', () => {
    expect(fitCard(fixed(300), 300, 320)).toBe(FITS)
    expect(fitCard(fixed(120.5), 400, 320)).toBe(FITS)
    expect(fitStyle(fitCard(fixed(300), 300, 320))).toBeUndefined()
  })

  test('missing sizes (no layout, as in tests) leave the card as it is', () => {
    expect(fitCard(fixed(0), 300, 320)).toBe(FITS)
    expect(fitCard(fixed(NaN), 300, 320)).toBe(FITS)
    expect(fitCard(fixed(500), 0, 320)).toBe(FITS)
    expect(fitCard(fixed(500), 300, 0)).toBe(FITS)
    expect(fitCard(fixed(500), -20, 320)).toBe(FITS)
  })

  test('a card that does not wrap: the largest scale, in thousandths, at which it fits', () => {
    // the last card at 375x601: 494 px of card in 473 px of room
    const fit = fitCard(fixed(494), 473, 327)
    expect(fit).toEqual({ scale: 0.957, scrolls: false, natural: 494, box: 327, room: 473 })
    expect(494 * fit.scale).toBeLessThanOrEqual(473)
    expect(494 * 0.958).toBeGreaterThan(473)
  })

  test('a card that wraps is laid out for the scale, so it is drawn bigger than its height alone allows', () => {
    const box = 272 // 320 px wide, less the stage's padding
    const heightAt = wrapping({ box })
    expect(heightAt(1)).toBe(300) // 120 + 9 lines of 20
    const room = 240
    const fit = fitCard(heightAt, room, box)
    expect(fit.scrolls).toBe(false)
    // better than the height alone (0.8)
    expect(fit.scale).toBeGreaterThan(0.8)
    // it fits, laid out for its scale, and one thousandth more does not
    expect(fit.natural).toBe(heightAt(fit.scale))
    expect(fit.scale * fit.natural).toBeLessThanOrEqual(room)
    const more = fit.scale + 0.001
    expect(more * heightAt(more)).toBeGreaterThan(room)
  })

  test('never a fraction of a pixel over, whatever the sizes', () => {
    const wrong = []
    let scaled = 0
    for (const chars of [40, 200, 520]) {
      for (const box of [272, 312, 327, 512]) {
        const heightAt = wrapping({ box, chars })
        for (let room = 150; room < 420; room += 9.5) {
          const fit = fitCard(heightAt, room, box)
          const drawn = fit === FITS ? heightAt(1) : fit.scale * heightAt(fit.scale)
          const bad = fit === FITS ? drawn > room
            : fit.scrolls ? fit.scale !== FIT_FLOOR || drawn <= room
              : fit.scale < FIT_FLOOR || fit.scale >= 1 || drawn > room || fit.natural !== heightAt(fit.scale)
          if (fit !== FITS && !fit.scrolls) scaled += 1
          if (bad) wrong.push({ chars, box, room, fit })
        }
      }
    }
    expect(wrong).toEqual([])
    expect(scaled).toBeGreaterThan(20)
  })

  test('below the floor the card stays at the floor and scrolls', () => {
    expect(FIT_FLOOR).toBeGreaterThanOrEqual(0.5)
    expect(FIT_FLOOR).toBeLessThan(1)
    const fit = fitCard(fixed(1000), 400, 300)
    expect(fit).toEqual({ scale: FIT_FLOOR, scrolls: true, natural: 1000, box: 300, room: 400 })
    // exactly at the floor it still fits
    expect(fitCard(fixed(1000), 1000 * FIT_FLOOR, 300)).toMatchObject({ scale: FIT_FLOOR, scrolls: false })
    expect(fitCard(fixed(500), 300, 300, 0.75)).toMatchObject({ scale: 0.75, scrolls: true })
  })

  test('the wrapper: laid out for the scale, centred on the box, drawn smaller from its top centre, without the height it no longer shows', () => {
    const fit = fitCard(fixed(500), 400, 300)
    expect(fit.scale).toBe(0.8)
    const style = fitStyle(fit)
    expect(style).toEqual({
      '--fit': 0.8,
      width: 375,
      marginLeft: -37.5,
      marginTop: 0,
      marginBottom: -(500 * (1 - 0.8)),
      transform: 'scale(0.8)',
      transformOrigin: '50% 0',
    })
    // drawn, it is the box's width and the room's height
    expect(style.width * fit.scale).toBeCloseTo(300, 9)
    expect(500 + style.marginBottom).toBeCloseTo(400, 9)
    expect(fitStyle(null)).toBeUndefined()
    expect(fitStyle(FITS)).toBeUndefined()
  })

  test('a card that wraps to less than the room at its scale sits in the middle of the box', () => {
    // 480 as it is, 440 laid out for any smaller scale, in 400 of room
    const fit = fitCard((scale) => (scale < 1 ? 440 : 480), 400, 300)
    expect(fit.scale).toBe(0.909)
    const style = fitStyle(fit)
    const drawn = fit.scale * fit.natural
    expect(style.marginTop).toBeCloseTo((400 - drawn) / 2, 9)
    // its margin box: the room
    expect(style.marginTop + fit.natural + style.marginBottom).toBeCloseTo(400, 9)
    // at the floor it starts at the top and the box scrolls
    const floor = fitStyle(fitCard(fixed(1000), 400, 300))
    expect(floor.marginTop).toBe(0)
    expect(1000 + floor.marginBottom).toBeCloseTo(1000 * FIT_FLOOR, 9)
  })

  test('sameFit compares every field', () => {
    const a = fitCard(fixed(500), 400, 300)
    expect(sameFit(FITS, { scale: 1, scrolls: false, natural: 0, box: 0, room: 0 })).toBe(true)
    expect(sameFit(a, fitCard(fixed(500), 400, 300))).toBe(true)
    expect(sameFit(a, fitCard(fixed(501), 400, 300))).toBe(false)
    expect(sameFit(a, fitCard(fixed(500), 400, 301))).toBe(false)
    expect(sameFit(a, { ...a, room: 401 })).toBe(false)
    expect(sameFit(a, { ...a, scrolls: true })).toBe(false)
  })
})

describe('readFit', () => {
  test('the wrapper\'s height laid out for each scale tried, against the stage less its padding; its style put back', () => {
    const stage = document.createElement('div')
    const wrapper = document.createElement('div')
    stage.style.padding = '8px 24px'
    wrapper.style.transform = 'scale(0.9)'
    jest.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ top: 68, bottom: 557, height: 489, left: 0, right: 375, width: 375 })
    // jsdom has no layout: the height follows the width and --fit tried
    // (with no style of its own, the wrapper is the box's 327 px wide)
    const tried = []
    const real = window.getComputedStyle
    jest.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el !== wrapper) return real(el)
      const width = el.style.width ? parseFloat(el.style.width) : 327
      const fit = Number(el.style.getPropertyValue('--fit') || 1)
      tried.push([width, fit, el.getAttribute('style')])
      return { height: `${width < 340 ? 494 : 470}px` }
    })
    const fit = readFit(stage, wrapper)
    // as it is: its own style taken away, nothing set
    expect(tried[0]).toEqual([327, 1, null])
    // then laid out for each scale: box / scale wide
    tried.slice(1).forEach(([width, scale]) => expect(width).toBeCloseTo(327 / scale, 9))
    expect(tried.length).toBeGreaterThan(2)
    expect(fit.box).toBe(327)
    expect(fit.scrolls).toBe(false)
    // 473 px of room: laid out wider than 340 px it is 470 tall
    expect(fit.scale * fit.natural).toBeLessThanOrEqual(473)
    expect(fit.scale).toBeGreaterThan(473 / 494)
    expect(fit.natural).toBe(470)
    expect(wrapper.getAttribute('style')).toBe('transform: scale(0.9);')
    window.getComputedStyle.mockRestore()
  })

  test('a card that fits, or nothing to measure: as it is', async () => {
    const stage = document.createElement('div')
    const wrapper = document.createElement('div')
    jest.spyOn(stage, 'getBoundingClientRect').mockReturnValue({ top: 68, bottom: 557, height: 489, left: 0, right: 375, width: 375 })
    wrapper.style.height = '300px'
    expect(readFit(stage, wrapper)).toBe(FITS)
    expect(wrapper.getAttribute('style')).toBe('height: 300px;')
    // a wrapper without a style is left without one, and never given one
    // while it is measured (a card that fits is never touched)
    const bare = document.createElement('div')
    const seen = []
    new MutationObserver((records) => seen.push(...records)).observe(bare, { attributes: true })
    jest.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ height: '300px' }))
    expect(readFit(stage, bare)).toBe(FITS)
    expect(bare.hasAttribute('style')).toBe(false)
    await Promise.resolve()
    expect(seen).toEqual([])
    expect(readFit(null, wrapper)).toBe(FITS)
    expect(readFit(stage, null)).toBe(FITS)
  })
})
