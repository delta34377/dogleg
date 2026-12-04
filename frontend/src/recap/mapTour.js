// The map's camera (founder feedback round 1: "the map needs to zoom in if
// only showing part of the country since the short travel lines don't
// really show up well if it's close by").
//
// The map opens on every course (the lower 48, or the region the courses
// are in), then replays the season in date order. Each arc of the replay is
// drawn in a view where it is at least MIN_ARC long: the whole map when it
// already is, else a view fitted to the group of nearby courses it belongs
// to (a "cluster": courses chained within CLUSTER_MILES of each other), or
// to the two groups it joins. The camera flies between those views, and back
// to the whole map for the end line.
//
// Used by derive.js (which rounds the replay stops at: pickStops), plan.js
// (the camera's views and timing, and so the beat's length: planTour) and
// the map beat (where the camera is at a moment: cameraAt). Pure: numbers
// in, numbers out. A view is { cx, cy, s }: the point of the whole map
// (base units, MAP_BOX coordinates) at the centre of the box, and the zoom
// over the whole map.

import { nationalProjection, regionalProjection } from './film/albers'

/** The map's box on the frame, in u: [[x0, y0], [x1, y1]]. */
export const MAP_BOX = Object.freeze([[24, 180], [336, 500]])
const BOX_W = 312
const BOX_H = 320
const CX = 180
const CY = 340

/** The whole map. */
export const OVERVIEW = Object.freeze({ cx: CX, cy: CY, s: 1 })

/** An arc shorter than this (u) in a view is too short to read there (about 42 CSS px at 375 wide, 120 px in the video). */
export const MIN_ARC = 40
/** Courses chained within this many miles of each other are one group. */
export const CLUSTER_MILES = 60
/**
 * Courses this close to a course played more are one place for the replay:
 * even zoomed in as far as the camera goes, a hop between them would be
 * shorter than MIN_ARC (two clubs a mile apart are never a trip).
 */
export const PLACE_MILES = 2
/** A fitted view spans at least this many degrees either way from its centre (about 7 miles). */
export const ZOOM_MIN_HALF_SPAN = 0.1
/** A fitted view that zooms in less than this is not worth a camera move: the whole map is used. */
export const MIN_ZOOM = 1.4
/** The replay stops (0.6 s per caption is about the least that reads; verify round 2). */
export const MAX_STOPS = 6
/** Pins closer than this (u) on screen are one spot: they share one name (beats/map.js). */
export const SAME_SPOT = 10

/** The beat's clock, in seconds. */
export const TOUR = Object.freeze({
  intro: 1.5, // the whole map, its pins popping in, before the replay
  minIntro: 1.0, // the intro shortens to this before the replay is squeezed
  stop: 0.65, // each stop on the whole map: its arc draws, then its caption reads
  zoomStop: 0.85, // each stop in a close-up (its labels are new: a little longer)
  // The camera rests at least this long on each close-up, its labels fully
  // in for all but LABELS_IN (0.15 s) of it: a close-up with one stop holds
  // its stop longer (verify round 2: a close-up of one stop was at rest for
  // 0.85 s, its labels fully in for 0.7 s, against 1.7 s for a close-up of
  // two stops)
  zoomRest: 1.6,
  move: 0.7, // a camera move
  arc: 0.4, // an arc draws in this
  endGap: 0, // from the replay's end to the end line
  endFade: 0.4, // the end line fades in
  endHold: 1.65, // then stays fully in before the next beat's cross-fade
  minStop: 0.5,
  minMove: 0.5,
})

const EARTH_MILES = 3958.8
const RAD = Math.PI / 180

export function haversineMiles(a, b) {
  const dLat = (b.lat - a.lat) * RAD
  const dLng = (b.lng - a.lng) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)))
}

const r3 = (v) => Math.round(v * 1000) / 1000
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** The whole map's projection: the lower 48, or the pins' region (as the beat always drew it). */
export function baseProjection(scope, lonlats) {
  return scope === 'regional' ? regionalProjection(lonlats, MAP_BOX) : nationalProjection(MAP_BOX)
}

/** A point of the whole map (base u) on the frame, through a view. */
export function toScreen(p, v) {
  return [CX + (p[0] - v.cx) * v.s, CY + (p[1] - v.cy) * v.s]
}

/** The part of the whole map (base u) a view shows: [x0, y0, x1, y1]. */
export function viewRect(v) {
  const hw = BOX_W / 2 / v.s
  const hh = BOX_H / 2 / v.s
  return [v.cx - hw, v.cy - hh, v.cx + hw, v.cy + hh]
}

export const sameView = (a, b) => Math.abs(a.cx - b.cx) < 1e-6 && Math.abs(a.cy - b.cy) < 1e-6 && Math.abs(a.s - b.s) < 1e-6

// Single-linkage groups of 0..n-1: each item gets the smallest index of its group
function linkGroups(n, near) {
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i) => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    return r
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!near(i, j)) continue
      const a = find(i)
      const b = find(j)
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
    }
  }
  return Array.from({ length: n }, (_, i) => find(i))
}

/**
 * The view that fits these places (as a regional map fits its pins: their
 * box padded 25%, at least `minHalfSpan` degrees either way), or OVERVIEW
 * when that would zoom in less than MIN_ZOOM.
 */
export function fitView(lonlats, project, minHalfSpan = ZOOM_MIN_HALF_SPAN) {
  if (!lonlats.length) return OVERVIEW
  const lons = lonlats.map((p) => p[0])
  const lats = lonlats.map((p) => p[1])
  const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2
  const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2
  const hx = Math.max(((Math.max(...lons) - Math.min(...lons)) / 2) * 1.25, minHalfSpan)
  const hy = Math.max(((Math.max(...lats) - Math.min(...lats)) / 2) * 1.25, minHalfSpan)
  // The padded box's edges (a parallel is curved on a conic projection) and the places
  const pts = [...lonlats]
  for (let k = 0; k <= 4; k++) {
    const u = -1 + k / 2
    pts.push([lon0 + u * hx, lat0 - hy], [lon0 + u * hx, lat0 + hy], [lon0 - hx, lat0 + u * hy], [lon0 + hx, lat0 + u * hy])
  }
  const xy = pts.map(project)
  const xs = xy.map((p) => p[0])
  const ys = xy.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs)
  const h = Math.max(...ys) - Math.min(...ys)
  const s = Math.min(BOX_W / Math.max(w, 1e-9), BOX_H / Math.max(h, 1e-9))
  if (!(s >= MIN_ZOOM) || !Number.isFinite(s)) return OVERVIEW
  return { cx: r3((Math.min(...xs) + Math.max(...xs)) / 2), cy: r3((Math.min(...ys) + Math.max(...ys)) / 2), s: r3(s) }
}

/**
 * The map's geometry: each pin on the whole map, its group of nearby
 * courses (`cluster`), that group's own view (`homeOf`), and its "place"
 * (the index of the first pin, in the pins' order, within PLACE_MILES of it:
 * never a chain, so a metro of clubs a few miles apart keeps them all).
 * pins: [{ clubKey, lat, lng }] (the map's pins, most played first).
 */
export function tourGeometry(pins, scope) {
  const lonlats = pins.map((p) => [p.lng, p.lat])
  const project = baseProjection(scope, lonlats)
  const xy = lonlats.map(project)
  const cluster = linkGroups(pins.length, (i, j) => haversineMiles(pins[i], pins[j]) <= CLUSTER_MILES)
  const members = new Map()
  cluster.forEach((c, i) => {
    if (!members.has(c)) members.set(c, [])
    members.get(c).push(i)
  })
  const homeOf = new Map()
  members.forEach((idx, c) => homeOf.set(c, idx.length >= 2 ? fitView(idx.map((i) => lonlats[i]), project) : OVERVIEW))
  const leaders = []
  const place = pins.map((p, i) => {
    const lead = leaders.find((k) => haversineMiles(pins[k], p) < PLACE_MILES)
    if (lead !== undefined) return lead
    leaders.push(i)
    return i
  })
  return { project, lonlats, xy, cluster, members, homeOf, place, pins, index: new Map(pins.map((p, i) => [p.clubKey, i])) }
}

/**
 * The view arc i -> j (pin indexes) is drawn in: the whole map when the arc
 * is at least MIN_ARC long there; else its group's view (an arc within one
 * group), or the view of both groups (an arc between two); else the view
 * fitted to its two ends.
 */
export function arcView(geo, i, j) {
  const chord = (v) => dist(toScreen(geo.xy[i], v), toScreen(geo.xy[j], v))
  if (chord(OVERVIEW) >= MIN_ARC) return OVERVIEW
  const ci = geo.cluster[i]
  const cj = geo.cluster[j]
  const tries = ci === cj
    ? [geo.homeOf.get(ci)]
    : [fitView([...geo.members.get(ci), ...geo.members.get(cj)].map((k) => geo.lonlats[k]), geo.project)]
  tries.push(fitView([geo.lonlats[i], geo.lonlats[j]], geo.project))
  return tries.find((v) => v !== OVERVIEW && chord(v) >= MIN_ARC) || tries[tries.length - 1]
}

// Share `extra` out in proportion to each item's room (largest remainder,
// earlier first on a tie), never past an item's room
function share(extra, room) {
  const total = room.reduce((a, b) => a + b, 0)
  const n = Math.min(extra, total)
  const want = room.map((r) => (total ? (r * n) / total : 0))
  const alloc = want.map((w) => Math.floor(w + 1e-9))
  let left = n - alloc.reduce((a, b) => a + b, 0)
  const order = want.map((_, i) => i).sort((a, b) => (want[b] - alloc[b]) - (want[a] - alloc[a]) || a - b)
  for (const i of order) {
    if (left <= 0) break
    if (alloc[i] < room[i]) {
      alloc[i] += 1
      left -= 1
    }
  }
  return alloc
}

// k of a visit's runs, spread evenly over it (its first always), each a
// different place from the pick before it where a run next to it is
function spread(runs, k) {
  const m = runs.length
  if (k >= m) return runs
  if (k <= 1) return [runs[0]]
  const idx = Array.from({ length: k }, (_, j) => Math.round((j * (m - 1)) / (k - 1)))
  for (let j = 1; j < k; j++) {
    const prev = runs[idx[j - 1]].place
    if (runs[idx[j]].place !== prev) continue
    const hi = j + 1 < k ? idx[j + 1] : m
    for (let d = 1; d < m; d++) {
      const c = [idx[j] - d, idx[j] + d].find((x) => x > idx[j - 1] && x < hi && runs[x].place !== prev
        && (j + 1 >= k || runs[x].place !== runs[idx[j + 1]].place))
      if (c !== undefined) {
        idx[j] = c
        break
      }
      if (idx[j] - d <= idx[j - 1] && idx[j] + d >= hi) break
    }
  }
  return idx.map((i) => runs[i])
}

// k of the trips (visits to a group of courses in a row; two in a row are
// always different groups), spread evenly over the season: each the trip
// nearest its even share of the season that is another place than the one
// before it and leaves enough trips for the rest. (Sampled evenly, with a
// pick that repeated the place before it then dropped, 10 trips back and
// forth between two places gave 2 stops)
function sampleTrips(visits, k, differs) {
  const m = visits.length
  const out = []
  let prev = -1
  for (let j = 0; j < k; j++) {
    const target = k > 1 ? (j * (m - 1)) / (k - 1) : 0
    const last = m - (k - j)
    let pick = -1
    for (let x = prev + 1; x <= last; x++) {
      if (prev >= 0 && !differs(visits[prev].runs[0], visits[x].runs[0])) continue
      if (pick < 0 || Math.abs(x - target) < Math.abs(pick - target)) pick = x
    }
    if (pick < 0) break
    out.push(visits[pick])
    prev = pick
  }
  return out
}

/**
 * The replay's stops, from every change of club in date order (seq: items
 * with a clubKey that is one of the pins): one per place visited in a row,
 * and at most `max`. While there are at most `max` trips to another group
 * of courses, every one keeps a stop, and the rest go first to the groups
 * with more places to show, then to the longest stays, spread over the
 * season; with more, `max` trips sampled evenly over the season. Never the
 * same place twice in a row. [] when fewer than 2.
 */
export function pickStops(seq, geo, max = MAX_STOPS) {
  const runs = []
  for (const s of seq) {
    const i = geo.index.get(s.clubKey)
    if (i === undefined) continue
    const place = geo.place[i]
    if (runs.length && runs[runs.length - 1].place === place) continue
    runs.push({ item: s, place, cluster: geo.cluster[i] })
  }
  // (a club next to a different place can still be within PLACE_MILES of
  // the one before it: not a trip either)
  const pinOf = (p) => geo.pins[geo.index.get(p.item.clubKey)]
  const differs = (a, b) => a.place !== b.place && haversineMiles(pinOf(a), pinOf(b)) >= PLACE_MILES
  let picks
  if (runs.length <= max) {
    picks = runs
  } else {
    // Visits: runs in one group of courses in a row
    const visits = []
    for (const r of runs) {
      const last = visits[visits.length - 1]
      if (last && last.cluster === r.cluster) last.runs.push(r)
      else visits.push({ cluster: r.cluster, runs: [r] })
    }
    if (visits.length >= max) {
      picks = sampleTrips(visits, max, differs).map((v) => v.runs[0])
    } else {
      const places = visits.map((v) => new Set(v.runs.map((r) => r.place)).size)
      const first = share(max - visits.length, places.map((n) => n - 1))
      const left = max - visits.length - first.reduce((a, b) => a + b, 0)
      const more = share(left, visits.map((v, i) => v.runs.length - 1 - first[i]))
      picks = visits.flatMap((v, i) => spread(v.runs, 1 + first[i] + more[i]))
    }
  }
  const out = []
  for (const p of picks) {
    const last = out[out.length - 1]
    if (!last || differs(last, p)) out.push(p)
  }
  return out.length >= 2 ? out.map((p) => p.item) : []
}

// The factor k (0..1) that brings sum(max(floor, x * k)) down to budget, or
// 0 when even every item at its floor doesn't fit (the floors win)
function squeezeFactor(items, budget) {
  const total = (k) => items.reduce((a, { x, floor }) => a + Math.max(floor, x * k), 0)
  if (total(1) <= budget + 1e-9) return 1
  if (total(0) >= budget - 1e-9) return 0
  let lo = 0
  let hi = 1
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    if (total(mid) > budget) hi = mid
    else lo = mid
  }
  return lo
}

/**
 * The camera's plan for one map beat.
 * pins: [{ clubKey, lat, lng }]; stops: [{ clubKey }] in replay order.
 * Returns { views, moves, stopAt, arcs, replayEnd, endAt, dur, intro }:
 *   views[0] is OVERVIEW; moves [{ from, to, t0, t1 }] (view indexes);
 *   stopAt[i] when stop i becomes the current one (its ring and caption);
 *   arcs[a] = { view, at } for the arc from stop a to stop a + 1;
 *   endAt when the end line starts fading in; dur the beat's length;
 *   intro when the replay starts (the pins pop in before it).
 * Each close-up rests at least TOUR.zoomRest. When that runs the beat past
 * maxDur the intro shortens first (to TOUR.minIntro), then every stop and
 * move is squeezed alike (never below TOUR.minStop / TOUR.minMove).
 */
export function planTour(pins, stops, scope, { xf = 0.35, minDur = 8.0, maxDur = 11.5 } = {}) {
  const tail = TOUR.endFade + TOUR.endHold + xf
  const views = [OVERVIEW]
  const finish = (endAt, extra) => ({
    views, ...extra, endAt: r3(endAt), dur: Math.max(minDur, Math.ceil((endAt + tail) * 10 - 1e-6) / 10),
  })
  const n = stops.length
  if (n < 2 || pins.length < 2) return finish(minDur - tail, { moves: [], stopAt: [], arcs: [], replayEnd: null, intro: TOUR.intro })
  const geo = tourGeometry(pins, scope)
  const viewId = (v) => {
    let k = views.findIndex((w) => sameView(w, v))
    if (k < 0) {
      views.push(v)
      k = views.length - 1
    }
    return k
  }
  const idx = stops.map((s) => geo.index.get(s.clubKey))
  const arcViews = idx.slice(1).map((j, a) => viewId(arcView(geo, idx[a], j)))
  // Where the camera is for each step: stop 0 in the first arc's view, then each arc's
  const want = [arcViews[0], ...arcViews]
  let cam = 0
  let moveCount = 0
  for (const v of want) {
    if (v !== cam) {
      moveCount += 1
      cam = v
    }
  }
  if (cam !== 0) moveCount += 1
  // Each step's stop; a close-up's last stop holds until the camera has
  // rested there TOUR.zoomRest
  const steps = want.map((v) => (v === 0 ? TOUR.stop : TOUR.zoomStop))
  want.forEach((v, i) => {
    if (v === 0 || want[i + 1] === v) return
    let first = i
    while (first > 0 && want[first - 1] === v) first -= 1
    const rest = steps.slice(first, i + 1).reduce((a, b) => a + b, 0)
    if (rest < TOUR.zoomRest) steps[i] += TOUR.zoomRest - rest
  })
  // Past maxDur (6 stops and 6 moves at most): a shorter intro, then the
  // whole replay squeezed, never below 0.5 s a stop or a move
  const natural = steps.reduce((a, b) => a + b, 0) + moveCount * TOUR.move
  const intro = Math.min(TOUR.intro, Math.max(TOUR.minIntro, maxDur - TOUR.endGap - tail - natural))
  const budget = maxDur - intro - TOUR.endGap - tail
  const k = squeezeFactor([
    ...steps.map((x) => ({ x, floor: TOUR.minStop })),
    ...Array.from({ length: moveCount }, () => ({ x: TOUR.move, floor: TOUR.minMove })),
  ], budget)
  const stopOf = (i) => Math.max(TOUR.minStop, steps[i] * k)
  const move = Math.max(TOUR.minMove, TOUR.move * k)
  const moves = []
  const stopAt = []
  const arcs = []
  let t = intro
  cam = 0
  want.forEach((v, i) => {
    if (v !== cam) {
      moves.push({ from: cam, to: v, t0: r3(t), t1: r3(t + move) })
      t += move
      cam = v
    }
    if (i > 0) arcs.push({ view: v, at: r3(t), dur: r3(Math.min(TOUR.arc, stopOf(i) * 0.6)) })
    stopAt.push(r3(t))
    t += stopOf(i)
  })
  const replayEnd = r3(t)
  if (cam !== 0) {
    moves.push({ from: cam, to: 0, t0: r3(t), t1: r3(t + move) })
    t += move
  }
  return finish(Math.max(minDur - tail, t + TOUR.endGap), { moves, stopAt, arcs, replayEnd, intro: r3(intro) })
}

const inout = (u) => (u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2)
const clamp01 = (v) => Math.min(1, Math.max(0, v))

// A view part of the way (u, 0..1) from a to b along van Wijk and Nuij's
// smooth zoom-and-pan path ("Smooth and efficient zooming and panning",
// IEEE InfoVis 2003; rho = sqrt 2): a long move between two close-ups pulls
// back, flies and zooms in again, and a zoom from the whole map into one
// group of courses glides the group to the middle as it grows
const RHO = Math.SQRT2
export function between(a, b, u) {
  if (u <= 0) return a
  if (u >= 1) return b
  const w0 = BOX_W / a.s
  const w1 = BOX_W / b.s
  const dx = b.cx - a.cx
  const dy = b.cy - a.cy
  const d2 = dx * dx + dy * dy
  if (d2 < 1e-12) {
    const w = w0 * (w1 / w0) ** u
    return { cx: a.cx + u * dx, cy: a.cy + u * dy, s: BOX_W / w }
  }
  const d = Math.sqrt(d2)
  const b0 = (w1 * w1 - w0 * w0 + RHO ** 4 * d2) / (2 * w0 * RHO ** 2 * d)
  const b1 = (w1 * w1 - w0 * w0 - RHO ** 4 * d2) / (2 * w1 * RHO ** 2 * d)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
  const s = u * (r1 - r0)
  const k = (w0 / (RHO ** 2 * d)) * (Math.cosh(r0) * Math.tanh(s + r0) - Math.sinh(r0))
  const w = (w0 * Math.cosh(r0)) / Math.cosh(s + r0)
  return { cx: a.cx + k * dx, cy: a.cy + k * dy, s: BOX_W / w }
}

/** Where the camera is at local time t: { view, at: index of the view it rests on, or null while moving } */
export function cameraAt(tour, t) {
  const views = tour.views || [OVERVIEW]
  let at = 0
  for (const m of tour.moves || []) {
    if (t < m.t0) break
    if (t < m.t1) {
      const u = inout(clamp01((t - m.t0) / Math.max(1e-6, m.t1 - m.t0)))
      return { view: between(views[m.from], views[m.to], u), at: null, move: m }
    }
    at = m.to
  }
  return { view: views[at], at, move: null }
}

export default planTour
