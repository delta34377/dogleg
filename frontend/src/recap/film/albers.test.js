import { albers, nationalProjection, regionalProjection, LOWER48_HULL } from './albers'
import { MAP_BOX } from './beats/map'

// Reference values computed once with d3-geo 3.1.1 (geoConicEqualArea()
// .parallels().rotate().center().fitExtent(box, MultiPoint)) in a scratch
// folder, for the same inputs.
const D3_REGIONAL = {
  pins: [[-111.9455, 33.4573], [-112.0871, 33.4791], [-111.9233, 33.3681], [-111.8931, 33.6797]],
  minHalfSpan: 0.6,
  xy: [[190.8357, 358.1438], [159.3753, 352.3224], [195.7842, 381.9286], [202.4244, 298.8272]],
}
const D3_NATIONAL = {
  probe: [[-111.9455, 33.4573], [-117.245, 32.905], [-82.507, 27.333], [-122.75, 49.0], [-66.95, 44.81]],
  xy: [[82.5186, 370.2435], [48.9028, 367.8803], [273.4443, 418.6987], [49.2337, 241.3079], [336, 268.1347]],
}

describe('albers', () => {
  test('the map box', () => {
    expect(MAP_BOX).toEqual([[24, 180], [336, 500]])
  })

  test('regional fit matches d3-geo within 0.01 u', () => {
    const project = regionalProjection(D3_REGIONAL.pins, MAP_BOX, { minHalfSpan: D3_REGIONAL.minHalfSpan })
    D3_REGIONAL.pins.forEach((p, i) => {
      const [x, y] = project(p)
      expect(Math.abs(x - D3_REGIONAL.xy[i][0])).toBeLessThan(0.01)
      expect(Math.abs(y - D3_REGIONAL.xy[i][1])).toBeLessThan(0.01)
    })
  })

  test('national fit (US Albers, 29.5° / 45.5°) matches d3-geo within 0.01 u', () => {
    const project = nationalProjection(MAP_BOX)
    D3_NATIONAL.probe.forEach((p, i) => {
      const [x, y] = project(p)
      expect(Math.abs(x - D3_NATIONAL.xy[i][0])).toBeLessThan(0.01)
      expect(Math.abs(y - D3_NATIONAL.xy[i][1])).toBeLessThan(0.01)
    })
  })

  test('the lower 48 fills the box', () => {
    const project = nationalProjection(MAP_BOX)
    const xy = LOWER48_HULL.map(project)
    expect(Math.min(...xy.map((p) => p[0]))).toBeCloseTo(24, 6)
    expect(Math.max(...xy.map((p) => p[0]))).toBeCloseTo(336, 6)
    expect(Math.min(...xy.map((p) => p[1]))).toBeGreaterThanOrEqual(180 - 1e-6)
    expect(Math.max(...xy.map((p) => p[1]))).toBeLessThanOrEqual(500 + 1e-6)
  })

  test('north is up, east is right', () => {
    const p = albers(-96, 37.5, 29.5, 45.5)
    expect(p([-90, 37.5])[0]).toBeGreaterThan(p([-100, 37.5])[0])
    expect(p([-96, 45])[1]).toBeGreaterThan(p([-96, 30])[1])
  })

  test('close courses still get some country around them', () => {
    const project = regionalProjection([[-111.94, 33.45], [-111.95, 33.46]], MAP_BOX)
    const [a, b] = [project([-111.94, 33.45]), project([-111.95, 33.46])]
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(60)
  })
})
