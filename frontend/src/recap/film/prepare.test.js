// prepareFilm's state outlines (loadBasemap): the page starts them as it
// opens (FilmView warmFilmAssets) and a plan with a map waits for that same
// load.

describe('loadBasemap: one load for the page and the film', () => {
  const fresh = () => {
    let mod
    jest.isolateModules(() => { mod = require('./prepare') })
    return mod
  }

  test('every call shares one load, and gets the lower 48\'s outlines', async () => {
    const { loadBasemap } = fresh()
    const early = loadBasemap()
    expect(loadBasemap()).toBe(early)
    const base = await early
    expect(base).toBeTruthy()
    expect(typeof base).toBe('object')
    // (after it loaded, too)
    expect(loadBasemap()).toBe(early)
    expect(await loadBasemap()).toBe(base)
  })

  test('outlines that can\'t load: null (the map is drawn without them), never thrown, and the next call tries again', async () => {
    let mod
    jest.isolateModules(() => {
      jest.doMock('./usStates.json', () => { throw new Error('offline') })
      mod = require('./prepare')
    })
    const first = mod.loadBasemap()
    await expect(first).resolves.toBeNull()
    expect(mod.loadBasemap()).not.toBe(first)
    jest.dontMock('./usStates.json')
  })
})
