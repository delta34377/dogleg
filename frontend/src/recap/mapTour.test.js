// The map's camera (founder feedback round 1): pure geometry and timing.
import {
  CLUSTER_MILES, MIN_ARC, OVERVIEW, PLACE_MILES, TOUR, arcView, between, cameraAt, fitView, pickStops, planTour,
  toScreen, tourGeometry,
} from './mapTour'
import { MAP_MAX_DUR, XF } from './contracts'

const pin = (clubKey, lat, lng) => ({ clubKey, lat, lng })
// A northeast metro (two clubs 1.2 miles apart), a Gulf coast trio, Austin, Orlando
const PINS = [
  pin('harbor', 42.25, -71.0), pin('tidewater', 42.265, -71.012), pin('lantern', 42.47, -71.06), pin('quarry', 42.15, -71.25),
  pin('cypress', 26.14, -81.76), pin('egret', 26.28, -81.75), pin('gulf', 26.02, -81.7), pin('austin', 30.27, -97.74), pin('orlando', 28.55, -81.38),
]
const chord = (geo, a, b, v) => {
  const [p, q] = [toScreen(geo.xy[geo.index.get(a)], v), toScreen(geo.xy[geo.index.get(b)], v)]
  return Math.hypot(p[0] - q[0], p[1] - q[1])
}

describe('geometry', () => {
  const geo = tourGeometry(PINS, 'national')

  test('groups of courses within CLUSTER_MILES, places within PLACE_MILES', () => {
    expect(CLUSTER_MILES).toBe(60)
    expect(PLACE_MILES).toBe(2)
    const c = (k) => geo.cluster[geo.index.get(k)]
    const pl = (k) => geo.place[geo.index.get(k)]
    expect(new Set(['harbor', 'tidewater', 'lantern', 'quarry'].map(c)).size).toBe(1)
    expect(new Set(['cypress', 'egret', 'gulf'].map(c)).size).toBe(1)
    expect(c('orlando')).not.toBe(c('cypress'))
    expect(pl('tidewater')).toBe(pl('harbor'))
    expect(pl('lantern')).not.toBe(pl('harbor'))
  })

  test('an arc short on the whole map is drawn zoomed in, at least MIN_ARC long', () => {
    expect(chord(geo, 'harbor', 'lantern', OVERVIEW)).toBeLessThan(5)
    const v = arcView(geo, geo.index.get('harbor'), geo.index.get('lantern'))
    expect(v.s).toBeGreaterThan(20)
    expect(chord(geo, 'harbor', 'lantern', v)).toBeGreaterThanOrEqual(MIN_ARC)
    // a long trip reads on the whole map
    expect(arcView(geo, geo.index.get('harbor'), geo.index.get('austin'))).toBe(OVERVIEW)
    // two groups 170 miles apart: a view of both
    const both = arcView(geo, geo.index.get('cypress'), geo.index.get('orlando'))
    expect(both).not.toBe(OVERVIEW)
    expect(chord(geo, 'cypress', 'orlando', both)).toBeGreaterThanOrEqual(MIN_ARC)
  })

  test('a fitted view that would barely zoom is the whole map', () => {
    const project = geo.project
    expect(fitView([[-124, 48], [-70, 25]], project)).toBe(OVERVIEW)
    expect(fitView([[-71, 42.25]], project).s).toBeGreaterThan(MIN_ARC)
  })
})

describe('pickStops', () => {
  const geo = tourGeometry(PINS, 'national')
  const seq = ['cypress', 'egret', 'gulf', 'cypress', 'harbor', 'tidewater', 'harbor', 'lantern', 'tidewater', 'quarry', 'harbor', 'lantern', 'austin', 'orlando']
    .map((clubKey, i) => ({ roundId: `r${i}`, clubKey }))

  test('with at most 6 trips every trip keeps a stop; never the same place twice in a row; at most 6', () => {
    const stops = pickStops(seq, geo).map((s) => s.clubKey)
    expect(stops).toHaveLength(6)
    expect(stops).toEqual(expect.arrayContaining(['austin', 'orlando']))
    expect(stops.some((k) => ['cypress', 'egret', 'gulf'].includes(k))).toBe(true)
    expect(stops.some((k) => ['harbor', 'lantern', 'quarry'].includes(k))).toBe(true)
    stops.slice(1).forEach((k, i) => expect(geo.place[geo.index.get(k)]).not.toBe(geo.place[geo.index.get(stops[i])]))
  })

  // Verify round 2: with more than 6 trips the trips were sampled evenly
  // and a pick that repeated the place before it dropped, so 8 trips back
  // and forth gave 4 stops and 10 gave 2
  test('more than 6 trips: 6 of them, spread over the season, never the same place twice in a row', () => {
    const trips = (keys) => keys.map((clubKey, i) => ({ roundId: `t${i}`, clubKey }))
    const placeOf = (k) => geo.place[geo.index.get(k)]
    for (const n of [7, 8, 10, 12, 20]) {
      const seq = trips(Array.from({ length: n }, (_, i) => (i % 2 ? 'austin' : 'harbor')))
      const stops = pickStops(seq, geo)
      expect([n, stops.length]).toEqual([n, 6])
      stops.slice(1).forEach((st, i) => expect(placeOf(st.clubKey)).not.toBe(placeOf(stops[i].clubKey)))
      // in date order, from the first trip, reaching into the season's last third
      const at = stops.map((st) => seq.indexOf(st))
      expect(at[0]).toBe(0)
      at.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(at[i]))
      expect(at[5]).toBeGreaterThanOrEqual(Math.floor((2 * (n - 1)) / 3))
    }
    // a third group once in the middle
    const mixed = trips(['harbor', 'austin', 'harbor', 'austin', 'harbor', 'orlando', 'harbor', 'austin', 'harbor', 'austin'])
    const stops = pickStops(mixed, geo).map((st) => st.clubKey)
    expect(stops).toHaveLength(6)
    stops.slice(1).forEach((k, i) => expect(placeOf(k)).not.toBe(placeOf(stops[i])))
    // two groups of nearby clubs, two clubs each, 8 trips
    const pairs = trips(['harbor', 'lantern', 'cypress', 'gulf', 'harbor', 'lantern', 'cypress', 'gulf', 'quarry', 'harbor', 'egret', 'cypress', 'lantern', 'quarry', 'gulf', 'egret'])
    const p = pickStops(pairs, geo)
    expect(p).toHaveLength(6)
    p.slice(1).forEach((st, i) => expect(placeOf(st.clubKey)).not.toBe(placeOf(p[i].clubKey)))
  })

  test('two clubs 1.2 miles apart are never a hop; fewer than 2 stops is none', () => {
    const hops = pickStops(['harbor', 'tidewater', 'harbor', 'tidewater'].map((clubKey, i) => ({ roundId: `h${i}`, clubKey })), geo)
    expect(hops).toEqual([])
  })
})

// Where the camera rests: { view, from, to } between its moves
const rests = (tour) => {
  const out = []
  let view = 0
  let from = 0
  for (const m of tour.moves) {
    out.push({ view, from, to: m.t0 })
    view = m.to
    from = m.t1
  }
  out.push({ view, from, to: tour.dur })
  return out
}

describe('planTour and the camera', () => {
  test('a season of trips: zoom in, back out, zoom in, end on the whole map', () => {
    const stops = ['cypress', 'gulf', 'harbor', 'lantern', 'austin', 'orlando'].map((clubKey) => ({ clubKey }))
    const tour = planTour(PINS, stops, 'national', { xf: XF, maxDur: MAP_MAX_DUR })
    expect(tour.arcs.map((a) => a.view)).toEqual([1, 0, 2, 0, 0])
    expect(tour.moves.map((m) => [m.from, m.to])).toEqual([[0, 1], [1, 0], [0, 2], [2, 0]])
    expect(tour.stopAt[0]).toBeCloseTo(tour.intro + TOUR.move, 6)
    expect(tour.dur).toBeLessThanOrEqual(MAP_MAX_DUR)
    expect(tour.dur - XF - (tour.endAt + TOUR.endFade)).toBeGreaterThanOrEqual(TOUR.endHold - 1e-9)
  })

  // Verify round 2: a close-up with one stop rested 0.85 s (its labels fully
  // in for 0.7 s), against 1.7 s for one with two stops
  test('every close-up rests at least TOUR.zoomRest; a shorter intro pays for it before anything is squeezed', () => {
    expect(TOUR.zoomRest).toBeGreaterThanOrEqual(1.55)
    // a close-up of two stops, a stop on the whole map, a close-up of one,
    // two more on the whole map: the busy season that ran short
    const stops = ['cypress', 'gulf', 'harbor', 'lantern', 'austin', 'orlando'].map((clubKey) => ({ clubKey }))
    const tour = planTour(PINS, stops, 'national', { xf: XF, maxDur: MAP_MAX_DUR })
    const ups = rests(tour).filter((r) => r.view > 0)
    expect(ups).toHaveLength(2)
    ups.forEach((r) => expect(r.to - r.from).toBeGreaterThanOrEqual(TOUR.zoomRest - 1e-9))
    expect(tour.intro).toBeLessThan(TOUR.intro)
    expect(tour.intro).toBeGreaterThanOrEqual(TOUR.minIntro)
    // nothing else squeezed
    tour.moves.forEach((m) => expect(m.t1 - m.t0).toBeCloseTo(TOUR.move, 6))
    expect(tour.stopAt[3] - tour.stopAt[2]).toBeCloseTo(TOUR.stop + TOUR.move, 6)
    expect(tour.dur).toBeLessThanOrEqual(MAP_MAX_DUR)
    // a quiet season keeps the whole intro; its close-up of two stops rests 1.7 s
    const quiet = planTour(PINS, ['harbor', 'lantern', 'austin'].map((clubKey) => ({ clubKey })), 'national', { xf: XF, maxDur: MAP_MAX_DUR })
    expect(quiet.intro).toBe(TOUR.intro)
    expect(rests(quiet).filter((r) => r.view > 0).map((r) => r.to - r.from)).toEqual([expect.closeTo(2 * TOUR.zoomStop, 6)])
  })

  test('the busiest replay (6 stops, a move before every one) is squeezed into MAP_MAX_DUR', () => {
    // six groups far apart in a row, each arc between two of them read in a close-up
    const far = [pin('a', 40.0, -75.0), pin('b', 40.9, -75.0), pin('c', 41.8, -75.0), pin('d', 42.7, -75.0), pin('e', 43.6, -75.0), pin('f', 44.5, -75.0), pin('z', 30.0, -120.0)]
    const tour = planTour(far, ['a', 'b', 'c', 'd', 'e', 'f'].map((clubKey) => ({ clubKey })), 'national', { xf: XF, maxDur: MAP_MAX_DUR })
    expect(tour.moves).toHaveLength(6)
    expect(tour.dur).toBe(MAP_MAX_DUR)
    expect(tour.intro).toBe(TOUR.minIntro)
    tour.stopAt.slice(1).forEach((t, i) => expect(t - tour.stopAt[i]).toBeGreaterThanOrEqual(TOUR.minStop - 1e-9))
    tour.moves.forEach((m) => expect(m.t1 - m.t0).toBeGreaterThanOrEqual(TOUR.minMove - 1e-9))
    // each close-up still rests longer than a bare stop
    rests(tour).filter((r) => r.view > 0).forEach((r) => expect(r.to - r.from).toBeGreaterThan(TOUR.minStop + 0.3))
  })

  test('no replay: 8.0 s on the whole map', () => {
    const tour = planTour(PINS, [], 'national', { xf: XF })
    expect(tour).toEqual(expect.objectContaining({ views: [OVERVIEW], moves: [], arcs: [], dur: 8.0 }))
    expect(tour.endAt).toBeCloseTo(5.6, 6)
  })

  test('the camera: at rest, moving along the smooth zoom, then at rest again', () => {
    const z = { cx: 300, cy: 300, s: 50 }
    const tour = { views: [OVERVIEW, z], moves: [{ from: 0, to: 1, t0: 1, t1: 2 }, { from: 1, to: 0, t0: 3, t1: 4 }] }
    expect(cameraAt(tour, 0.5)).toEqual({ view: OVERVIEW, at: 0, move: null })
    expect(cameraAt(tour, 2.5)).toEqual({ view: z, at: 1, move: null })
    expect(cameraAt(tour, 4.5).at).toBe(0)
    const mid = cameraAt(tour, 1.5)
    expect(mid.at).toBeNull()
    expect(mid.view.s).toBeGreaterThan(1)
    expect(mid.view.s).toBeLessThan(50)
    expect(between(OVERVIEW, z, 0)).toBe(OVERVIEW)
    expect(between(OVERVIEW, z, 1)).toBe(z)
    const near = between(OVERVIEW, z, 0.999)
    expect(near.s).toBeCloseTo(50, 0)
    expect(near.cx).toBeCloseTo(300, 0)
  })
})
