import { renderPoster as makePoster } from './poster'
import { installCanvasMock } from '../__fixtures__/recordingCtx'
import { planOf, prepOf } from '../__fixtures__/films'

let mock
beforeEach(() => { mock = installCanvasMock() })
afterEach(() => mock.restore())

describe('renderPoster', () => {
  test('draws the film\'s last frame at x3, fully opaque, as a PNG', async () => {
    const plan = planOf('typical')
    const prep = await prepOf(plan)
    const before = mock.contexts.length
    const blob = await makePoster(plan, prep)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('image/png')
    const ctx = mock.contexts[before]
    const log = ctx.__log
    expect(log[0]).toEqual(['setTransform', 3, 0, 0, 3, 0, 0])
    const strings = log.filter((e) => e[0] === 'fillText').map((e) => e[1])
    // (typical's handicap came down: HANDICAP with its ↓2.1, never FIRST
    // HANDICAP; final pass round 5)
    expect(strings).toEqual(expect.arrayContaining(['BEST ROUND', 'HOLES', 'BIRDIES', 'COURSES', 'HANDICAP', 'SHOTS', 'www.dogleg.io/j/alex_fairway/r']))
    expect(strings).not.toContain('FIRST HANDICAP')
    const alphas = log.filter((e) => e[0] === 'set:globalAlpha').map((e) => e[1])
    expect(alphas.length).toBeGreaterThan(0)
    expect(alphas.every((a) => a === 1)).toBe(true)
    expect(log.some((e) => e[0] === 'toBlob' && e[1] === 'image/png')).toBe(true)
    // the canvas is released after
    expect(ctx.__state.canvas.width).toBe(0)
    expect(ctx.__state.canvas.height).toBe(0)
  })

  // One film: the poster is the last frame of the very plan the golfer
  // watches, whatever the switches (a private round's data too)
  test('the poster is the plan\'s own end card, with the switches it was made with', async () => {
    for (const [id, toggles] of [['allPrivate', undefined], ['typical', { handicap: false }]]) {
      const plan = planOf(id, toggles)
      const prep = await prepOf(plan)
      const before = mock.contexts.length
      await makePoster(plan, prep)
      const strings = mock.contexts[before].__log.filter((e) => e[0] === 'fillText').map((e) => e[1])
      const cells = plan.beats.find((b) => b.id === 'end').data.cells.map((c) => c.label)
      expect(strings).toEqual(expect.arrayContaining(cells))
      expect(strings.includes('HANDICAP')).toBe(cells.includes('HANDICAP'))
    }
  })

  test('a beat that fails is reported with its id', async () => {
    const plan = planOf('typical')
    const prep = await prepOf(plan)
    const broken = { ...prep, byBeat: { ...prep.byBeat, end: null } }
    await expect(makePoster(plan, broken)).rejects.toMatchObject({ name: 'BeatError', beatId: 'end' })
  })
})
