import { birdieTiming, chartXs, notInVideo, planFilm } from './plan'
import { forAudience } from './audience'
import { CAPS, DEFAULT_TOGGLES, SETTLE_MARGIN, XF } from './contracts'
import { PERSONA_IDS } from './__fixtures__/personas'
import { ALL_TOGGLES, filmOf, planOf } from './__fixtures__/films'

const shape = (plan) => plan.beats.map((b) => `${b.id}(${b.variant})`).join(' ')
const ids = (plan) => plan.beats.map((b) => b.id)
const OFF = (k) => ({ ...DEFAULT_TOGGLES, [k]: false })
const cellsOf = (plan) => plan.beats.find((b) => b.id === 'end').data.cells.map((c) => c.label)

const EXPECTED = {
  thinTotal: ['cover(default) best(nocard) courses(one) end(default)', 16.75],
  thinHbh: ['cover(default) best(card) birdies(one) courses(one) end(default)', 24.4],
  backfill: ['cover(default) shots(rounds) best(nocard) courses(one) end(default)', 22.9],
  twoClubs: ['cover(default) shots(months) best(nocard) courses(tiles) map(regional) handicap(first) end(default)', 35.2],
  typical: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.35],
  noUsername: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.35],
  upIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(up) end(default)', 42.35],
  lateRise: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.35],
  steadyIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(steady) end(default)', 40.85],
  rich: ['cover(default) shots(months) best(card) bestball(card) birdies(grid) courses(tiles) map(national) handicap(down) end(default)', 50.0],
  v1Bare: ['cover(default) end(default)', 7.45],
}

describe('planFilm: the expected plans', () => {
  test.each(Object.keys(EXPECTED))('%s, both audiences (default switches)', (id) => {
    const [beats, total] = EXPECTED[id]
    for (const audience of ['app', 'share']) {
      const plan = planOf(id, audience)
      expect(shape(plan)).toBe(beats)
      expect(plan.total).toBeCloseTo(total, 2)
      expect(plan.audience).toBe(audience)
    }
  })

  test('typical in share with names and map off', () => {
    const plan = planOf('typical', 'share', { courseNames: false, map: false, handicap: true })
    expect(shape(plan)).toBe('cover(default) shots(months) best(nocard) birdies(few) courses(tiles) handicap(down) end(default)')
    expect(plan.total).toBeCloseTo(34.7, 2)
  })

  test('the chart sets the handicap beat\'s length', () => {
    expect(planOf('typical').beats.find((b) => b.id === 'handicap').dur).toBe(5.5)
    expect(planOf('upIndex').beats.find((b) => b.id === 'handicap').dur).toBe(5.5)
    expect(planOf('lateRise').beats.find((b) => b.id === 'handicap').dur).toBe(5.5)
    expect(planOf('steadyIndex').beats.find((b) => b.id === 'handicap').dur).toBe(4.0)
    expect(planOf('twoClubs').beats.find((b) => b.id === 'handicap').dur).toBe(4.0)
  })

  test('starts follow the cross-fade', () => {
    const plan = planOf('rich')
    expect(plan.beats[0].start).toBe(0)
    plan.beats.slice(1).forEach((b, k) => {
      expect(b.start).toBeCloseTo(plan.beats[k].start + plan.beats[k].dur - XF, 6)
    })
    const last = plan.beats[plan.beats.length - 1]
    expect(plan.total).toBeCloseTo(last.start + last.dur, 6)
    expect(plan.captions).toEqual(plan.beats.map((b) => b.caption))
  })

  test('lite plans', () => {
    expect(ids(planOf('v1NoBest'))).toEqual(['cover', 'shots', 'best', 'end'])
    expect(planOf('v1NoBest').beats.find((b) => b.id === 'best').data).toEqual(expect.objectContaining({ eyebrow: 'My round', score: '45' }))
    const bare = planOf('v1Bare')
    expect(ids(bare)).toEqual(['cover', 'end'])
    expect(cellsOf(bare)).not.toContain('MY ROUND')
    expect(cellsOf(bare)).not.toContain('BEST ROUND')
    expect(shape(planOf('v1Up'))).toBe('cover(default) shots(lite) best(nocard) courses(lite) handicap(up) end(default)')
    expect(planOf('v1Only').lite).toBe(true)
  })

  test('no persona, audience or switch combination throws', () => {
    for (const id of PERSONA_IDS) {
      for (const toggles of ALL_TOGGLES) {
        expect(() => planOf(id, 'share', toggles)).not.toThrow()
      }
      expect(() => planOf(id, 'app')).not.toThrow()
    }
  })
})

describe('the cells and the 1- and 2-round rules', () => {
  test('a 1-round film has no shots beat and no ROUNDS, HOLES or SHOTS cell', () => {
    for (const id of ['thinTotal', 'thinHbh', 'nineTwice']) {
      const plan = planOf(id)
      expect(ids(plan)).not.toContain('shots')
      const cells = cellsOf(plan)
      expect(cells).not.toContain('ROUNDS')
      expect(cells).not.toContain('HOLES')
      expect(cells).not.toContain('SHOTS')
      expect(cells[0]).toBe('MY ROUND')
    }
    expect(cellsOf(planOf('thinHbh'))).toEqual(['MY ROUND', 'BIRDIE'])
    expect(cellsOf(planOf('thinTotal'))).toEqual(['MY ROUND'])
  })

  test('a 2-round film has no ROUNDS cell', () => {
    const film = filmOf('typical')
    const two = { ...film, rounds: film.rounds.slice(0, 2), totals: { rounds: 2, holes: 36, shots: 187 } }
    const plan = planFilm(two, { audience: 'app' })
    expect(cellsOf(plan)).not.toContain('ROUNDS')
    expect(cellsOf(plan)).toContain('HOLES')
  })

  // Verify round 3: the rich poster said "14 BIRDIES" with 12 birdies, an
  // eagle and a hole in one. The cell now names B4's unit.
  test('the under-par cell names the same unit as B4, never "birdies" for an eagle', () => {
    const cell = (id, audience = 'app') => planOf(id, audience).beats.find((b) => b.id === 'end').data.cells[2]
    const unit = (id, audience = 'app') => planOf(id, audience).beats.find((b) => b.id === 'birdies').data.unit
    for (const audience of ['app', 'share']) {
      expect(cell('rich', audience)).toEqual(expect.objectContaining({ label: 'BIRDIES & EAGLES', value: '14' }))
      expect(unit('rich', audience)).toBe('birdies & eagles')
      expect(cell('bestBall', audience)).toEqual(expect.objectContaining({ label: 'BIRDIES & EAGLES', value: '5' }))
      expect(cell('typical', audience)).toEqual(expect.objectContaining({ label: 'BIRDIES', value: '2' }))
    }
    // every persona: the label is B4's unit in capitals (lite keeps v1's birdies)
    for (const id of PERSONA_IDS) {
      const plan = planOf(id)
      const b4 = plan.beats.find((b) => b.id === 'birdies')
      const c = plan.beats.find((b) => b.id === 'end').data.cells.find((x) => /BIRDIE|EAGLE|HOLES? IN ONE/.test(x.label))
      if (!b4 || b4.variant === 'pars' || !c) continue
      expect([id, c.label]).toEqual([id, b4.variant === 'lite' ? (b4.data.n === 1 ? 'BIRDIE' : 'BIRDIES') : b4.data.unit.toUpperCase()])
      expect(c.value).toBe(b4.data.nText)
    }
  })

  // Verify round 3: with 14-20 cells the hole-of-the-year line was fully in
  // for only 0.3-0.4 s before the grid faded
  test('the hole-of-the-year line stays readable for at least 1.7 s in every layout', () => {
    for (const cells of [2, 6, 7, 12, 14, 15, 20]) {
      const variant = cells <= 6 ? 'few' : 'grid'
      const dur = variant === 'few' ? 6.0 : 6.5
      const { lineAt, settle } = birdieTiming(cells)
      expect(dur - XF - (lineAt + 0.4)).toBeGreaterThanOrEqual(1.7)
      expect(settle).toBeLessThanOrEqual(dur - SETTLE_MARGIN)
    }
    for (const id of ['rich', 'richPrivate']) {
      const b = planOf(id).beats.find((x) => x.id === 'birdies')
      expect(b.variant).toBe('grid')
      expect(b.dur).toBe(6.5)
      expect(b.data.line).toBe('Hole in one')
      expect(b.dur - XF - (birdieTiming(b.data.cells.length).lineAt + 0.4)).toBeGreaterThanOrEqual(1.7)
    }
  })

  test('typical cells, and the handicap cell follows the beat', () => {
    expect(cellsOf(planOf('typical'))).toEqual(['BEST ROUND', 'HOLES', 'BIRDIES', 'COURSES', 'HANDICAP', 'SHOTS'])
    const down = planOf('typical').beats.find((b) => b.id === 'end').data.cells.find((c) => c.label === 'HANDICAP')
    expect(down).toEqual(expect.objectContaining({ value: '14.0', extra: '↓2.1' }))
    const up = planOf('upIndex').beats.find((b) => b.id === 'end').data.cells.find((c) => c.label === 'HANDICAP')
    expect(up).toEqual(expect.objectContaining({ value: '13.4', extra: null }))
    expect(cellsOf(planOf('twoClubs'))).toContain('FIRST HANDICAP')
    expect(cellsOf(planOf('typical', 'share', OFF('handicap')))).not.toContain('HANDICAP')
    expect(cellsOf(planOf('steadyIndex'))).toContain('HANDICAP')
  })

  test('the poster says "So far" until the year is over, and never a date', () => {
    const end = planOf('typical').beats.find((b) => b.id === 'end').data
    expect(end.soFar).toBe('So far in 2026')
    expect(end.cta).toEqual({ line1: 'Make your own year in golf', line2: 'www.dogleg.io/j/alex_fairway/r' })
    expect(planOf('noUsername').beats.find((b) => b.id === 'end').data.cta.line2).toBe('www.dogleg.io')
  })
})

describe('the no-repeat rule', () => {
  test.each(PERSONA_IDS)('%s: every beat adds a fact; hero facts are distinct', (id) => {
    for (const audience of ['app', 'share']) {
      const plan = planOf(id, audience)
      const seen = new Set()
      const heroes = new Set()
      for (const b of plan.beats) {
        if (b.id === 'end') continue
        expect(b.facts).toContain(b.heroFact)
        expect(b.facts.some((f) => !seen.has(f))).toBe(true)
        expect(heroes.has(b.heroFact)).toBe(false)
        heroes.add(b.heroFact)
        b.facts.forEach((f) => seen.add(f))
      }
      const hasShots = plan.beats.some((b) => b.id === 'shots')
      expect([...heroes].some((h) => h.startsWith('shots:'))).toBe(hasShots)
    }
  })

  test('map and best-ball facts', () => {
    const rich = planOf('rich')
    const bb = rich.beats.find((b) => b.id === 'bestball')
    expect(bb.heroFact).toBe('bestball:course-papago')
    expect(bb.facts).toEqual(expect.arrayContaining(['bbcard:course-papago', 'bbrounds:3', 'course:course-papago']))
    const map = planOf('typical').beats.find((b) => b.id === 'map')
    expect(map.heroFact).toBe('map:4')
    expect(map.facts).toEqual(expect.arrayContaining(['pin:club-papago', 'farthest:club-grayhawk']))
    expect(map.facts.filter((f) => f.startsWith('stop:')).length).toBeGreaterThanOrEqual(2)
    const hcp = planOf('upIndex').beats.find((b) => b.id === 'handicap')
    expect(hcp.facts).toEqual(['index:13.4', 'delta:1.4', 'series', 'low:11.6'])
    expect(planOf('firstBuilt').beats.find((b) => b.id === 'handicap').facts).toContain('built:5')
  })
})

describe('captions', () => {
  const cap = (id, beat, audience = 'app', toggles) => planOf(id, audience, toggles).beats.find((b) => b.id === beat).caption

  test('cover, shots, best', () => {
    expect(cap('typical', 'cover')).toBe('2026. My season in golf, by @alex_fairway.')
    expect(cap('noUsername', 'cover')).toBe('2026. My season in golf.')
    expect(cap('thinTotal', 'cover')).toBe('2026. My first season on Dogleg, by @alex_fairway.')
    expect(cap('rich', 'cover')).toBe('2026. My season, hole by hole, by @alex_fairway.')
    expect(cap('typical', 'shots')).toBe('968 shots: 11 rounds, 198 holes.')
    expect(cap('typical', 'best')).toBe('Best round: 80, +8 to par at Raptor @ Grayhawk Golf Club on September 13.')
    expect(cap('rich', 'best')).toBe('Best round: 79, +7 to par (First time under 80) at South Course @ Torrey Pines Golf Course on April 12.')
    expect(cap('allPrivate', 'best', 'share')).toBe('Best round: 87 (Broke 90).')
    expect(cap('typical', 'best', 'share', OFF('courseNames'))).toBe('Best round: 80, +8 to par on September 13.')
  })

  test('handicap, all four', () => {
    expect(cap('typical', 'handicap')).toBe('Handicap index 14.0, down 2.1 since May.')
    expect(cap('upIndex', 'handicap')).toBe('Handicap index 13.4, from 12.0 in January.')
    expect(cap('twoClubs', 'handicap')).toBe('My first Dogleg handicap: 22.6.')
    expect(cap('steadyIndex', 'handicap')).toBe('Handicap index 14.0, steady all season.')
  })

  test('map', () => {
    expect(cap('typical', 'map')).toBe('A map of my courses in Arizona. Farthest from Papago: Grayhawk, 16 miles.')
    expect(cap('typical', 'map', 'share', OFF('courseNames'))).toBe('A map of my courses in Arizona.')
    expect(cap('rich', 'map')).toBe('A map of my courses across 3 states. Farthest from Kierland: Winter Park, 1,835 miles.')
    // shared: no club is the centre of the map (that reads as "home")
    expect(cap('mapMixed', 'map', 'share')).toBe('A map of my courses. Farthest apart: Papago and Starr Pass, 101 miles.')
    expect(cap('typical', 'map', 'share')).toBe('A map of my courses in Arizona. Farthest apart: Grayhawk and Ken McDonald, 22 miles.')
  })

  test('best-ball', () => {
    expect(cap('rich', 'bestball')).toBe('My best-ball card at Papago Golf Club: 79, my best score on every hole from 3 rounds.')
    expect(cap('rich', 'bestball', 'share', OFF('courseNames'))).toBe('My best-ball card: 79, my best score on every hole from 3 rounds.')
  })

  test('birdies, courses, end', () => {
    expect(cap('typical', 'birdies')).toBe('2 birdies. Birdie on the hardest hole at Papago.')
    expect(cap('rich', 'birdies')).toBe('14 birdies & eagles. Hole in one.')
    expect(cap('parsOnly', 'birdies')).toBe('7 pars.')
    expect(cap('v1Only', 'birdies')).toBe('3 birdies.')
    expect(cap('typical', 'courses')).toBe('4 courses in Arizona: Papago (4), Encanto (3), Grayhawk (2).')
    expect(cap('thinHbh', 'courses')).toBe('Papago in Arizona: 18 holes, 6,902 yards.')
    expect(cap('v1Only', 'courses')).toBe('3 courses.')
    expect(cap('typical', 'end')).toBe("That's my 2026. Make your own year in golf at www.dogleg.io/j/alex_fairway/r.")
    expect(cap('noUsername', 'end')).toBe("That's my 2026. Make your own year in golf at www.dogleg.io.")
  })
})

describe('exclude, caps and timing', () => {
  test('exclude removes a beat and re-times the rest', () => {
    const full = planOf('typical')
    const plan = planFilm(forAudience(filmOf('typical'), 'app'), { audience: 'app', exclude: ['birdies'] })
    expect(ids(plan)).toEqual(['cover', 'shots', 'best', 'courses', 'map', 'handicap', 'end'])
    expect(plan.total).toBeCloseTo(full.total - 6.0 + XF, 6)
    expect(plan.beats.find((b) => b.id === 'courses').start).toBeCloseTo(full.beats.find((b) => b.id === 'birdies').start, 6)
  })

  test('cover and end cannot be excluded', () => {
    const film = forAudience(filmOf('typical'), 'app')
    for (const id of ['cover', 'end']) {
      let error = null
      try {
        planFilm(film, { audience: 'app', exclude: [id] })
      } catch (e) {
        error = e
      }
      expect(error && error.name).toBe('CannotExclude')
    }
  })

  test('caps are 55 s and real plans stay under them', () => {
    expect(CAPS).toEqual({ share: 55, app: 55 })
    for (const id of PERSONA_IDS) {
      expect(planOf(id, 'app').total).toBeLessThanOrEqual(CAPS.app)
      expect(planOf(id, 'share').total).toBeLessThanOrEqual(CAPS.share)
    }
  })

  test('over a cap, beats drop in DROP_ORDER (synthetic caps)', () => {
    jest.isolateModules(() => {
      // (rich is 50.0 s: 45.35 s without the best-ball card, 37.7 s without the map too)
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAPS: Object.freeze({ share: 40, app: 46 }) }))
      const { planFilm: plan40 } = require('./plan')
      const app = plan40(forAudience(filmOf('rich'), 'app'), { audience: 'app' })
      expect(ids(app)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'map', 'handicap', 'end'])
      expect(app.total).toBeLessThanOrEqual(46)
      const share = plan40(forAudience(filmOf('rich'), 'share', DEFAULT_TOGGLES), { audience: 'share' })
      expect(ids(share)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'handicap', 'end'])
      expect(share.total).toBeLessThanOrEqual(40)
    })
    jest.dontMock('./contracts')
  })

  test.each(PERSONA_IDS)('%s: every beat settles by dur - 0.4', (id) => {
    for (const audience of ['app', 'share']) {
      for (const b of planOf(id, audience).beats) {
        expect(b.settle).toBeLessThanOrEqual(b.dur - SETTLE_MARGIN + 1e-9)
      }
    }
  })
})

describe('private beats and notInVideo', () => {
  test('share plans are never private', () => {
    for (const id of PERSONA_IDS) {
      expect(planOf(id, 'share').beats.every((b) => b.private === false && b.appOnly === false)).toBe(true)
    }
  })

  test('mapMixed: the app map is private', () => {
    const app = planOf('mapMixed')
    const share = planOf('mapMixed', 'share')
    expect(app.beats.find((b) => b.id === 'map').private).toBe(true)
    // the courses tiles show the private-only club's tile in the app too
    expect(notInVideo(app, share)).toEqual(new Set(['courses', 'map']))
  })

  test('typical with the handicap switch off', () => {
    const set = notInVideo(planOf('typical'), planOf('typical', 'share', OFF('handicap')))
    expect(set).toEqual(new Set(['handicap']))
    expect(notInVideo(planOf('typical'), planOf('typical', 'share', OFF('map')))).toEqual(new Set(['map']))
    expect(notInVideo(planOf('typical'), planOf('typical', 'share'))).toEqual(new Set())
  })

  test('allPrivate: every beat that shows a private detail', () => {
    const app = planOf('allPrivate')
    const set = notInVideo(app, planOf('allPrivate', 'share'))
    expect(set).toEqual(new Set(['best', 'bestball', 'birdies', 'courses', 'map']))
    expect(set.has('cover')).toBe(false)
    expect(set.has('end')).toBe(false)
  })

  test('allPrivate: no courses part in the share film when every club is private-only', () => {
    const share = planOf('allPrivate', 'share')
    expect(ids(share)).not.toContain('courses')
    expect(ids(planOf('allPrivate'))).toContain('courses')
  })
})

describe('signature', () => {
  test('changes with the switches and the beats', () => {
    const a = planOf('typical', 'share').signature
    expect(planOf('typical', 'share').signature).toBe(a)
    expect(planOf('typical', 'share', OFF('courseNames')).signature).not.toBe(a)
    expect(planOf('typical', 'share', OFF('handicap')).signature).not.toBe(a)
    expect(planOf('typical', 'app').signature).not.toBe(a)
    expect(JSON.parse(a)).toEqual(expect.objectContaining({ audience: 'share', toggles: DEFAULT_TOGGLES }))
  })
})

test('a share plan can only be made from the share film', () => {
  let error = null
  try {
    planFilm(filmOf('allPrivate'), { audience: 'share' })
  } catch (e) {
    error = e
  }
  expect(error && error.name).toBe('NotShareFilm')
})

describe('chartXs: by day in the app, by month in share (verify round 2)', () => {
  test('app points sit by day', () => {
    const xs = chartXs([{ on: '2026-01-01', index: 20 }, { on: '2026-04-04', index: 19 }, { on: '2026-12-14', index: 18 }])
    expect(xs[0]).toBe(0)
    expect(xs[1]).toBeCloseTo(93 / 347, 6)
    expect(xs[2]).toBe(1)
  })

  test('share points sit in their month, a month\'s points spread evenly; the 1 January start at the left edge', () => {
    const xs = chartXs([
      { on: null, month: '2026-01', index: 20, start: true },
      { on: null, month: '2026-04', index: 19, start: false },
      { on: null, month: '2026-04', index: 18.5, start: false },
      { on: null, month: '2026-06', index: 18, start: false },
    ])
    // positions 0, 3.25, 3.75, 5.5 months
    expect(xs.map((x) => Math.round(x * 1e4) / 1e4)).toEqual([0, 0.5909, 0.6818, 1])
  })

  test('a film day in the next January still sits after December', () => {
    const xs = chartXs([
      { on: null, month: '2026-11', index: 14, start: false },
      { on: null, month: '2026-12', index: 13.5, start: false },
      { on: null, month: '2027-01', index: 13, start: false },
    ])
    expect(xs[0]).toBe(0)
    expect(xs[1]).toBeCloseTo(0.5, 6)
    expect(xs[2]).toBe(1)
  })

  test('the share plan of upIndex keeps the chart and its labels', () => {
    const b = planOf('upIndex', 'share').beats.find((x) => x.id === 'handicap')
    expect(b.data.chart.firstMonth).toBe('JAN')
    expect(b.data.chart.points[0].x).toBe(0)
    expect(b.data.chart.points[b.data.chart.points.length - 1].x).toBe(1)
    expect(b.data.chart.lowLabel).toBe('Low 11.6')
  })
})
