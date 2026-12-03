import { validatePlan, nullContext } from './validate'
import { prepareFilm } from './prepare'
import { BEATS } from './beats'
import { installCanvasMock } from '../__fixtures__/recordingCtx'
import { TEST_FONTS, planOf, prepOf } from '../__fixtures__/films'
import { createLayerCache } from './layers'

let mock
beforeEach(() => { mock = installCanvasMock() })
afterEach(() => {
  mock.restore()
  jest.restoreAllMocks()
})

describe('validatePlan', () => {
  test('a clean plan has nothing to drop', async () => {
    for (const id of ['typical', 'rich', 'thinHbh', 'v1Bare']) {
      const plan = planOf(id, 'share')
      expect(validatePlan(plan, await prepOf(plan))).toEqual([])
    }
  })

  test('a beat whose draw throws is returned; the others are not', async () => {
    const plan = planOf('typical')
    const prep = await prepOf(plan)
    jest.spyOn(BEATS.birdies, 'draw').mockImplementation(() => { throw new Error('boom') })
    expect(validatePlan(plan, prep)).toEqual(['birdies'])
  })

  test('a beat whose prepare throws is returned too, and prepareFilm still resolves', async () => {
    const plan = planOf('typical')
    jest.spyOn(BEATS.map, 'prepare').mockImplementation(() => { throw new Error('no map') })
    const prep = await prepareFilm(plan, { fonts: TEST_FONTS, layers: createLayerCache(3), basemap: null })
    expect(prep.failed).toEqual(['map'])
    expect(validatePlan(plan, prep)).toEqual(['map'])
  })

  test('a negative radius throws there as it would in a real canvas', () => {
    expect(() => nullContext().arc(0, 0, -1, 0, 1)).toThrow()
  })

  test('without a canvas it still validates (stand-in context)', async () => {
    const plan = planOf('typical')
    const prep = await prepOf(plan)
    mock.restore()
    jest.spyOn(document, 'createElement').mockImplementation(() => ({ getContext: () => null }))
    expect(validatePlan(plan, prep)).toEqual([])
  })

  test('prepareFilm rejects only for failures outside the beats', async () => {
    mock.restore()
    jest.spyOn(document, 'createElement').mockImplementation(() => ({ getContext: () => null }))
    await expect(prepareFilm(planOf('typical'), { fonts: TEST_FONTS })).rejects.toThrow(/canvas/)
  })
})
