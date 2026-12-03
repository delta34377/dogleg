// A d3-free Albers equal-area conic, fitted to a box: what the map beat needs,
// in plain maths (CRA's Jest can't import d3-geo v3, which is ESM-only).
// Checked against d3-geo's geoConicEqualArea().fitExtent (albers.test.js).
//   n  = (sin φ1 + sin φ2) / 2
//   C  = cos² φ1 + 2 n sin φ1
//   ρ(φ) = √(C − 2 n sin φ) / n
//   θ  = n (λ − λ0)
//   x  = ρ sin θ,  y = ρ0 − ρ cos θ   (y grows north; the fit flips it)

const R = Math.PI / 180

export function albers(lon0, lat0, p1, p2) {
  const n = (Math.sin(p1 * R) + Math.sin(p2 * R)) / 2
  const C = Math.cos(p1 * R) ** 2 + 2 * n * Math.sin(p1 * R)
  const rho = (lat) => Math.sqrt(Math.max(0, C - 2 * n * Math.sin(lat * R))) / n
  const rho0 = rho(lat0)
  return ([lon, lat]) => {
    let d = lon - lon0
    if (d > 180) d -= 360
    if (d < -180) d += 360
    const th = n * d * R
    const p = rho(lat)
    return [p * Math.sin(th), rho0 - p * Math.cos(th)]
  }
}

// Fit `points` ([lon, lat]) into [[x0, y0], [x1, y1]] (canvas units, y down),
// centred, keeping the aspect ratio. Returns ([lon, lat]) => [x, y].
export function fitProjection(raw, points, [[x0, y0], [x1, y1]]) {
  const xy = points.map(raw)
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of xy) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const k = Math.min((x1 - x0) / (maxX - minX || 1e-9), (y1 - y0) / (maxY - minY || 1e-9))
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const mx = (minX + maxX) / 2
  const my = (minY + maxY) / 2
  const project = (lonlat) => {
    const [x, y] = raw(lonlat)
    return [cx + (x - mx) * k, cy - (y - my) * k]
  }
  project.k = k
  return project
}

// Centred on the points' box, parallels 2° either side of its middle
export function fitAlbers(points, box) {
  const lons = points.map((p) => p[0])
  const lats = points.map((p) => p[1])
  const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  return fitProjection(albers(lon0, lat0, lat0 - 2, lat0 + 2), points, box)
}

// A regional map: the pins' box padded 25%, at least `minHalfSpan` degrees
// each way from its centre, so even two nearby courses get some context.
// SPEC 2.10 suggested 0.6° (about 40 miles); with only state borders as
// context, a metro-area year (most golfers) then sat in a small knot in the
// middle of an empty square, so the film uses 0.25° (about 17 miles), which
// spreads the pins and their replay arcs across the box.
export const MIN_HALF_SPAN = 0.25

export function regionalProjection(lonlats, box, { minHalfSpan = MIN_HALF_SPAN } = {}) {
  const lons = lonlats.map((p) => p[0])
  const lats = lonlats.map((p) => p[1])
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2
  const cy = (Math.min(...lats) + Math.max(...lats)) / 2
  const hx = Math.max(((Math.max(...lons) - Math.min(...lons)) / 2) * 1.25, minHalfSpan)
  const hy = Math.max(((Math.max(...lats) - Math.min(...lats)) / 2) * 1.25, minHalfSpan)
  return fitAlbers([[cx - hx, cy - hy], [cx + hx, cy + hy]], box)
}

// The lower 48's outline extremes (Cape Flattery to West Quoddy, the
// Northwest Angle to Key West): the national map fits these
export const LOWER48_HULL = Object.freeze([
  [-124.73, 48.38], [-124.21, 41.99], [-123.8, 39.8], [-120.6, 34.55], [-117.12, 32.53],
  [-114.72, 32.72], [-111.07, 31.33], [-106.53, 31.78], [-104.0, 29.3], [-97.15, 25.9],
  [-94.0, 29.68], [-89.4, 28.93], [-84.3, 29.9], [-82.8, 27.2], [-81.8, 24.55],
  [-80.03, 26.5], [-80.6, 28.2], [-81.4, 30.7], [-75.5, 35.2], [-75.95, 37.1],
  [-73.97, 40.5], [-69.95, 41.67], [-70.7, 43.07], [-66.95, 44.81], [-67.79, 47.07],
  [-69.22, 47.46], [-71.5, 45.01], [-79.76, 43.3], [-82.42, 42.97], [-83.45, 46.0],
  [-89.6, 48.0], [-95.15, 49.38], [-104.05, 49.0], [-117.03, 49.0], [-122.75, 49.0],
])

// The national map: the usual US Albers (parallels 29.5° and 45.5°, centred
// on 96° W), fitted to the lower 48
export function nationalProjection(box) {
  return fitProjection(albers(-96, 37.5, 29.5, 45.5), LOWER48_HULL, box)
}
