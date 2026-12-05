// Per-beat strings at each beat's still time (instead of snapshots: the
// Playwright sheets cover the look, these pin down what is said).

import { DEFAULT_TOGGLES, MIN_TEXT_U, XF } from '../contracts'
import { cardBlocks } from '../plan'
import { COLORS } from './theme'
import { formatCount } from '../format'
import { calls, createRecordingCtx, fontPx, installCanvasMock, texts, textsWithFonts } from '../__fixtures__/recordingCtx'
import { TEST_FONTS, planOf, prepOf } from '../__fixtures__/films'
import { drawFilm } from './drawFilm'
import { stillTime } from './timeline'
import { BEATS } from './beats'
import { MIN_RANGE, chartGeometry, segmentHitsBox } from './beats/handicap'
import { ARC_WIDTH, SETTLED_ALPHA, arcInBox, arcPoints, bordersAlpha } from './beats/map'
import { MIN_ARC, cameraAt, toScreen, viewRect } from '../mapTour'
import { createLayerCache } from './layers'
import { BLOCK_GAP, CARD_COL, CARD_TOP, COL_W, GLIDE, HOLE_GREEN, HOLE_PATH, HOLE_WIDTH, MARK_DY, SCORECARD, SCORE_DY, TOTAL_COL, UNIT_GAP, X0, colX, countUp, countWidth, countWidths, drawCard, holeBox, unitSlots } from './kit'
import { wrapBalanced } from './text'
import { FILL, MARK, fillNote } from './notation'
import { CTA, DOG, FINISH, HANDLE_Y, HEAD, TILES, TILES_BOTTOM, YEAR_Y } from './beats/end'
import { COVER } from './beats/cover'
import { CARD_ON_GREEN } from './beats/best'

let mock
beforeAll(() => { mock = installCanvasMock() })
afterAll(() => mock.restore())

async function stills(id, audience = 'app', toggles = DEFAULT_TOGGLES) {
  const plan = planOf(id, audience, toggles)
  const prep = await prepOf(plan)
  const out = {}
  for (const b of plan.beats) {
    const ctx = createRecordingCtx()
    drawFilm(ctx, stillTime(b), prep, 1, (beatId, e) => { throw e })
    out[b.id] = texts(ctx)
  }
  return out
}

const WM = ['@alex_fairway · 2026', 'dogleg.io']
const CARD_GRID = (blocks) => blocks.flatMap((b) => b)

test('every beat module exists and draws', () => {
  expect(Object.keys(BEATS)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'map', 'handicap', 'photos', 'end'])
  Object.values(BEATS).forEach((m) => expect(typeof m.draw).toBe('function'))
})

test('thinTotal', async () => {
  const s = await stills('thinTotal')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My first season on Dogleg', '@alex_fairway'])
  expect(s.best).toEqual(['My round', '97', 'Broke 100', 'Firecliff @ Desert Willow Golf Resort', 'Nov 22', ...WM])
  expect(s.courses).toEqual(['Desert Willow', 'In Arizona', ...Array.from({ length: 18 }, (_, i) => String(i + 1)), '18 holes · 7,007 yards', ...WM])
  expect(s.end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '97', 'MY ROUND', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('thinHbh', async () => {
  const s = await stills('thinHbh')
  expect(s.best.slice(0, 5)).toEqual(['My round', '88', 'Broke 90', 'Papago Golf Club', 'Nov 8'])
  expect(s.best).toEqual(expect.arrayContaining(['OUT', 'IN', '43', '45', 'Dogleg Score 7.4']))
  // its marks, but no par totals next to OUT / IN (88 is +16: no to-par)
  expect(s.best).not.toContain('36')
  expect(s.birdies).toEqual(['HOLE 1 · PAPAGO', '1', 'birdie', '1', 'Birdie on the hardest hole at Papago', 'Par 4 · 412 yards', 'November', ...WM])
  expect(s.courses).toEqual(expect.arrayContaining(['Papago', 'In Arizona', '18 holes · 6,902 yards']))
  expect(s.end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '88', 'MY ROUND', '1', 'BIRDIE', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('typical', async () => {
  const s = await stills('typical')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My season in golf', '@alex_fairway'])
  expect(s.shots).toEqual(['968', 'shots', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', '11 rounds in 9 months', ...WM])
  expect(s.best).toEqual(['Best round', '80', '+8', 'Raptor @ Grayhawk Golf Club', 'Sep 13', ...WM])
  expect(s.birdies).toEqual(['2', 'birdies', '1', 'Papago', 'May', '13', 'Ken McDonald', 'Jul', 'Birdie on the hardest hole at Papago', ...WM])
  expect(s.courses).toEqual(['4 courses', 'In Arizona', 'Papago', '4 rounds', 'Encanto', '3 rounds', 'Grayhawk', '2 rounds', 'Ken McDonald', '2 rounds', ...WM])
  // (a map as close as a metro area is a plain card from the start: its
  // corner says where it is)
  expect(s.map).toEqual(['4 courses', 'Papago', 'Grayhawk', 'Encanto', 'Ken McDonald', 'ARIZONA', 'Nov 15 · Papago', 'Farthest from Papago: Grayhawk, 16 miles', ...WM])
  expect(s.handicap).toEqual(['14.0', 'handicap index', 'MAY', 'NOV', '16.1', '14.0', 'Down 2.1 since May', ...WM])
  expect(s.end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '80', 'BEST ROUND', '198', 'HOLES', '2', 'BIRDIES', '4', 'COURSES',
    '14.0', '↓2.1', 'HANDICAP', '968', 'SHOTS', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('typical in share with names off: no names, the date of the best round stays', async () => {
  const s = await stills('typical', 'share', { ...DEFAULT_TOGGLES, courseNames: false })
  expect(s.best).toEqual(['Best round', '80', '+8', 'Sep 13', ...WM])
  expect(s.birdies).toEqual(['2', 'birdies', '1', '13', 'Birdie on the hardest hole on the course', ...WM])
  expect(s.courses).toEqual(['4 courses', 'In Arizona', '4 rounds', '3 rounds', '2 rounds', '2 rounds', ...WM])
  expect(s.map).toEqual(['4 courses', 'ARIZONA', ...WM])
})

test('rich', async () => {
  const s = await stills('rich')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My season in golf', '@alex_fairway'])
  expect(s.shots.slice(0, 2)).toEqual(['2,659', 'shots'])
  expect(s.shots).toContain('40 rounds in 11 months')
  expect(s.best.slice(0, 6)).toEqual(['Best round', '79', '+7', 'First time under 80', 'South Course @ Torrey Pines Golf Course', 'Apr 12'])
  expect(s.best).toEqual(expect.arrayContaining(['OUT', '36', '39', 'IN', '40', 'Dogleg Score 8.6 · Heater']))
  expect(s.birdies.slice(0, 3)).toEqual(['14', 'birdies & eagles', 'including 1 hole in one'])
  expect(s.birdies).toContain('Hole in one')
  expect(s.courses.slice(0, 2)).toEqual(['9 courses', 'Across 3 states · 1 abroad'])
  expect(s.map[0]).toBe('9 courses')
  // (too long for one line here: two, broken after the colon)
  expect(s.map).toEqual(expect.arrayContaining(['Farthest from Kierland:', 'Winter Park, 1,835 miles']))
  expect(s.handicap).toEqual(['12.4', 'handicap index', 'JAN', 'NOV', '15.8', '12.4', 'Down 3.4 since January', ...WM])
  expect(s.end).toEqual(expect.arrayContaining(['79', 'BEST ROUND', '558', 'HOLES', '14', 'BIRDIES & EAGLES', '9', 'COURSES', '12.4', '↓3.4', 'HANDICAP', '2,659', 'SHOTS']))
  expect(CARD_GRID([s.best])).toContain('18')
})

test('B6 upIndex: neutral, with the chart and the season low', async () => {
  const s = await stills('upIndex', 'share')
  // (no "Low" in the shared film: its lowest month end is not the season
  // low; final pass round 5. The golfer's own film keeps it)
  expect(s.handicap).toEqual(['13.4', 'handicap index', 'JAN', 'NOV', '12.0', '13.4', 'From 12.0 in January', ...WM])
  expect((await stills('upIndex')).handicap).toContain('Low 11.6')
  expect(s.end).toContain('HANDICAP')
  expect(s.end).not.toContain('↓1.4')
})

test('B6 firstBuilt and the other short versions', async () => {
  const first = await stills('firstBuilt')
  // (final pass round 5: "my Dogleg handicap" and HANDICAP, never "first":
  // the number is the year's end index, not the first one)
  expect(first.handicap).toEqual(['24.3', 'my Dogleg handicap', 'Built from 5 rounds', ...WM])
  expect(first.end).toContain('HANDICAP')
  expect(first.end).not.toContain('FIRST HANDICAP')
  expect((await stills('twoClubs')).handicap).toEqual(['22.6', 'my Dogleg handicap', ...WM])
  expect((await stills('steadyIndex')).handicap).toEqual(['14.0', 'handicap index', 'Steady all season', ...WM])
  // (verify round 3) without the chart the group sits mid-frame: number at
  // 300, line at 338 (it sat at the top over an empty two thirds)
  const plan = planOf('steadyIndex')
  const prep = await prepOf(plan)
  const beat = plan.beats.find((b) => b.id === 'handicap')
  const ctx = createRecordingCtx()
  BEATS.handicap.draw(ctx, beat.dur - 0.5, beat, prep)
  const at = Object.fromEntries(calls(ctx, 'fillText').map(([text, , y]) => [text, y]))
  expect(at['14.0']).toBe(300)
  // (the test font is wide, so the unit wraps under the number here: +18)
  const wraps = prep.byBeat.handicap.unitWraps
  expect(at['Steady all season']).toBe(wraps ? 356 : 338)
  const rule = calls(ctx, 'fillRect').find(([, , w, h]) => h === 1 && w > 300)
  expect(rule[1]).toBe(wraps ? 373.5 : 359.5)
})

test('the map, mapMixed: app vs share', async () => {
  const app = await stills('mapMixed', 'app')
  expect(app.map).toEqual(expect.arrayContaining(['4 courses', 'Papago', 'Starr Pass', 'Coyote Hills', 'Farthest from Papago:', 'Coyote Hills, 344 miles']))
  const share = await stills('mapMixed', 'share')
  // (the share-safe rule: the video counts the clubs with public rounds)
  expect(share.map).toEqual(expect.arrayContaining(['3 courses', 'Papago', 'Starr Pass', 'Farthest apart:', 'Papago and Starr Pass, 101 miles']))
  expect(share.map.join(' ')).not.toMatch(/Farthest from|within 25 miles of/)
  expect(share.map.join(' ')).not.toContain('Coyote')
  const named = share.map.filter((t) => / · /.test(t) && !t.startsWith('@'))
  expect(named.length).toBeLessThanOrEqual(1)
})

// Verify round 3: the state borders (and the Mexico border) ran past the map
// box over the title, the replay caption and the watermark
// Final pass round 1: the map's end line ("Farthest apart: ...") was fully
// in for 0.65 s (fade in by 6.0 s, cross-fade out from 6.65 s): the shared
// video can't be paused, so it must read for at least 1.5 s
describe('the map end line stays readable', () => {
  // the effective alpha of every fillText (save / restore / set:globalAlpha)
  const alphaTexts = (log) => {
    const out = []
    const stack = []
    let alpha = 1
    for (const e of log) {
      if (e[0] === 'save') stack.push(alpha)
      else if (e[0] === 'restore') alpha = stack.length ? stack.pop() : 1
      else if (e[0] === 'set:globalAlpha') alpha = e[1]
      else if (e[0] === 'fillText') out.push({ text: String(e[1]), alpha })
    }
    return out
  }

  test.each([['rich', 'app'], ['rich', 'share'], ['typical', 'app'], ['typical', 'share'], ['mapMixed', 'share'], ['twoClubs', 'app']])('%s, %s: fully in for at least 1.5 s', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'map')
    expect(beat).toBeTruthy()
    const prep = await prepOf(plan)
    const lines = (prep.byBeat.map.endLines || []).map((l) => l.text)
    expect(lines.length).toBeGreaterThan(0)
    const step = 0.05
    let full = 0
    for (let t = beat.start; t < beat.start + beat.dur; t += step) {
      const ctx = createRecordingCtx()
      drawFilm(ctx, t, prep, 1, (beatId, e) => { throw e })
      const drawn = alphaTexts(ctx.__log)
      if (lines.every((text) => drawn.some((x) => x.text === text && x.alpha >= 0.99))) full += step
    }
    expect(full).toBeGreaterThanOrEqual(1.5)
  })

  // ... and so does the handicap chart's line ("Down 3.4 since January"),
  // which was fully in for 1.35 s
  // (typical shares a first handicap, without a chart: no 1 January index)
  test.each([['typical', 'app'], ['lateRise', 'share'], ['upIndex', 'share'], ['lateRise', 'app'], ['rich', 'share']])('%s, %s: the handicap chart line too', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'handicap')
    expect(beat && beat.variant).toBeTruthy()
    expect(beat.dur).toBe(5.5)
    const prep = await prepOf(plan)
    const line = beat.data.line
    expect(line).toBeTruthy()
    const step = 0.05
    let full = 0
    for (let t = beat.start; t < beat.start + beat.dur; t += step) {
      const ctx = createRecordingCtx()
      drawFilm(ctx, t, prep, 1, (beatId, e) => { throw e })
      if (alphaTexts(ctx.__log).some((x) => x.text === line && x.alpha >= 0.99)) full += step
    }
    expect(full).toBeGreaterThanOrEqual(1.5)
  })
})

describe('the map draws its borders and arcs inside the map box only', () => {
  const BOX = [24, 180, 312, 320]
  const clipBefore = (log, i) => {
    // the nearest clip before log[i] is the map box, and no restore came between
    for (let j = i - 1; j >= 0; j--) {
      if (log[j][0] === 'restore') return false
      if (log[j][0] === 'clip') return JSON.stringify(log[j - 1]) === JSON.stringify(['rect', ...BOX])
    }
    return false
  }

  // (maps that keep their land: a metro-sized one is a plain card, below)
  test.each([['mapMixed', 'app'], ['rich', 'share'], ['rich', 'app'], ['richPrivate', 'app']])('%s, %s: every border stroke is clipped to the box', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'map')
    expect(beat).toBeTruthy()
    // the layer path (a cached offscreen canvas) and the direct path
    for (const layers of [createLayerCache(3), null]) {
      const prep = await prepOf(plan, { layers })
      const p = prep.byBeat.map
      expect(p.rings.length).toBeGreaterThan(0)
      // only rings that reach into one of the camera's views are kept
      const rects = p.tour.views.map(viewRect)
      p.rings.forEach((ring) => {
        const [x0, y0, x1, y1] = ring.box
        expect(rects.some(([a, b, c, d]) => x1 >= a && x0 <= c && y1 >= b && y0 <= d)).toBe(true)
      })
      const before = mock.contexts.length
      const ctx = createRecordingCtx()
      drawFilm(ctx, beat.start + beat.dur - 0.6, prep, 1, (beatId, e) => { throw e })
      const logs = layers ? mock.contexts.slice(before).map((c) => c.__log) : [ctx.__log]
      expect(logs.length).toBeGreaterThan(0)
      const strokes = logs.flatMap((log) => log.map((e, i) => [log, i]).filter(([, i]) => log[i][0] === 'stroke'))
      expect(strokes.length).toBeGreaterThan(0)
      // the borders and the arcs (polylines) are clipped; the pins' rings
      // (a path ending in an arc) are inside the box anyway
      const lines = strokes.filter(([log, i]) => log.slice(0, i).reverse().find((e) => ['arc', 'lineTo', 'closePath'].includes(e[0]))?.[0] !== 'arc')
      expect(lines.length).toBeGreaterThan(0)
      lines.forEach(([log, i]) => expect(clipBefore(log, i)).toBe(true))
    }
  })

  test('arcs bend to the side that keeps them in the box, in the view each is drawn in', async () => {
    for (const id of ['mapMixed', 'rich', 'typical', 'richPrivate', 'homeCourse', 'twoClubs', 'roadTrip']) {
      const plan = planOf(id, 'app')
      if (!plan.beats.some((b) => b.id === 'map')) continue
      const prep = await prepOf(plan)
      const { arcs, tour } = prep.byBeat.map
      arcs.forEach((pts, i) => pts.map((q) => toScreen(q, tour.views[tour.arcs[i].view])).forEach(([x, y]) => {
        expect(x).toBeGreaterThanOrEqual(24)
        expect(x).toBeLessThanOrEqual(336)
        expect(y).toBeGreaterThanOrEqual(180)
        expect(y).toBeLessThanOrEqual(500)
      }))
    }
  })

  // Founder feedback round 1: on the lower-48 map the hops between clubs
  // in one metro area, or within one winter-trip area, drew lines of
  // 0 to 2 u. Read off the frames: each arc, once drawn and while it is the
  // newest (orange, full strength), is a stroke at least MIN_ARC long
  // wherever the camera rests (it shrinks only while the camera flies out)
  test.each([['roadTrip', 'app'], ['roadTrip', 'share'], ['rich', 'app'], ['richPrivate', 'app'], ['typical', 'share'], ['mapMixed', 'app']])('%s, %s: every replayed arc is drawn at least MIN_ARC long', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'map')
    const prep = await prepOf(plan, { layers: null })
    const lens = []
    for (let t = 0; t < beat.dur; t += 1 / 30) {
      if (cameraAt(beat.data.tour, t).move) continue
      const ctx = createRecordingCtx()
      BEATS.map.draw(ctx, t, beat, prep)
      // complete arcs at full strength (the newest, orange): 25-point
      // polylines stroked at least ARC_WIDTH wide, alpha 1
      let pts = []
      let alpha = 1
      let width = 1
      for (const e of ctx.__log) {
        if (e[0] === 'set:globalAlpha') alpha = e[1]
        else if (e[0] === 'set:lineWidth') width = e[1]
        else if (e[0] === 'beginPath') pts = []
        else if (e[0] === 'moveTo' || e[0] === 'lineTo') pts.push([e[1], e[2]])
        else if (e[0] === 'stroke' && width >= ARC_WIDTH && alpha >= 0.99 && pts.length === 25) {
          lens.push(Math.hypot(pts[24][0] - pts[0][0], pts[24][1] - pts[0][1]))
        }
      }
    }
    expect(lens.length).toBeGreaterThan(0)
    expect(Math.min(...lens)).toBeGreaterThanOrEqual(MIN_ARC - 0.05)
  })

  test.each([['roadTrip', 'app'], ['rich', 'share'], ['richPrivate', 'app'], ['typical', 'app']])('%s, %s: in every view the labels clear each other and every pin', async (id, audience) => {
    const plan = planOf(id, audience)
    const prep = await prepOf(plan)
    const { labels, pins, tour } = prep.byBeat.map
    // the recording ctx measures 0.5 em a character
    const widthOf = (t) => t.length * 13 * 0.5
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
    let n = 0
    labels.forEach((set, k) => {
      const v = tour.views[k]
      const boxes = set.map((l) => {
        const [px, py] = toScreen(pins.find((p) => p.clubKey === l.clubKey).base, v)
        const x = px + l.dx
        const x0 = l.align === 'left' ? x : l.align === 'right' ? x - widthOf(l.text) : x - widthOf(l.text) / 2
        return [x0, py + l.dy - 10, x0 + widthOf(l.text), py + l.dy + 2]
      })
      n += boxes.length
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(hit(a, b)).toBe(false)))
      pins.forEach((p) => {
        const [x, y] = toScreen(p.base, v)
        boxes.forEach((b) => expect(hit(b, [x - 4, y - 4, x + 4, y + 4])).toBe(false))
      })
    })
    expect(n).toBeGreaterThan(0)
  })

  // In a close-up of a few towns the simplified state borders are a few
  // straight lines in the wrong place (coastal courses "in the sea"; founder
  // feedback round 2: gone by 3x, and a metro-sized regional map is plain)
  test('the land fades out in a close-up', async () => {
    expect(bordersAlpha({ s: 1 })).toBe(1)
    expect(bordersAlpha({ s: 1.5 })).toBe(1)
    expect(bordersAlpha({ s: 3 })).toBe(0)
    expect(bordersAlpha({ s: 56 })).toBe(0)
    // a regional map of a few states keeps its land; a metro area's is a plain card
    expect(bordersAlpha({ s: 1 }, 5.7)).toBe(1)
    expect(bordersAlpha({ s: 1 }, 84)).toBe(0)
    const plan = planOf('roadTrip')
    const beat = plan.beats.find((b) => b.id === 'map')
    const prep = await prepOf(plan, { layers: null })
    const logAt = (t) => {
      const ctx = createRecordingCtx()
      BEATS.map.draw(ctx, t, beat, prep)
      return ctx.__log
    }
    // (a state is a run of lineTo, closed; the card's rounded corners are arcs)
    const rings = (log) => log.filter((e, i) => e[0] === 'closePath' && log[i - 1][0] === 'lineTo').length
    const closeUp = logAt(beat.data.tour.arcs[0].at + 0.2)
    expect(rings(closeUp)).toBe(0)
    expect(rings(logAt(beat.dur - 0.6))).toBeGreaterThan(10)
    // the card stays under the close-up, filled plain
    expect(closeUp.some((e) => e[0] === 'set:fillStyle' && e[1] === COLORS.track)).toBe(true)
    // a metro-sized regional map draws no land at all, only its card
    const metro = planOf('typical')
    const metroBeat = metro.beats.find((b) => b.id === 'map')
    expect(metroBeat.variant).toBe('regional')
    const metroPrep = await prepOf(metro, { layers: null })
    const ctx = createRecordingCtx()
    BEATS.map.draw(ctx, metroBeat.dur - 0.6, metroBeat, metroPrep)
    expect(rings(ctx.__log)).toBe(0)
    expect(ctx.__log.some((e) => e[0] === 'set:fillStyle' && e[1] === COLORS.track)).toBe(true)
  })

  // Founder feedback round 2: the settled arcs, dimmed to 35% in light
  // green, all but vanished on the light map. Every arc stroke is at least
  // ARC_WIDTH wide; the newest is orange, the others green-700 at
  // SETTLED_ALPHA (never under 0.7) once settled
  test.each([['roadTrip', 'app'], ['richPrivate', 'app'], ['rich', 'share'], ['typical', 'app']])('%s, %s: the replay\'s arcs stay clearly visible', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'map')
    const prep = await prepOf(plan, { layers: null })
    const arcStrokes = (t) => {
      const ctx = createRecordingCtx()
      BEATS.map.draw(ctx, t, beat, prep)
      const out = []
      let pts = 0
      let alpha = 1
      let width = 1
      let color = null
      for (const e of ctx.__log) {
        if (e[0] === 'set:globalAlpha') alpha = e[1]
        else if (e[0] === 'set:lineWidth') width = e[1]
        else if (e[0] === 'set:strokeStyle') color = e[1]
        else if (e[0] === 'beginPath' || e[0] === 'moveTo') pts = e[0] === 'moveTo' ? 1 : 0
        else if (e[0] === 'lineTo') pts += 1
        else if (e[0] === 'stroke' && pts >= 2 && pts <= 25 && (color === COLORS.panel || color === COLORS.flag)) out.push({ alpha, width, color })
      }
      return out
    }
    const { arcs, replayEnd } = beat.data.tour
    expect(arcs.length).toBeGreaterThan(0)
    expect(SETTLED_ALPHA).toBeGreaterThanOrEqual(0.7)
    // at the end line: every arc, green-700, clearly visible
    const end = arcStrokes(beat.dur - 0.6)
    expect(end).toHaveLength(arcs.length)
    end.forEach((s) => expect(s).toEqual({ alpha: SETTLED_ALPHA, width: expect.any(Number), color: COLORS.panel }))
    end.forEach((s) => expect(s.width).toBeGreaterThanOrEqual(ARC_WIDTH))
    // while the replay runs: the newest arc orange at full strength
    for (let i = 0; i < arcs.length; i++) {
      const until = i + 1 < arcs.length ? arcs[i + 1].at : replayEnd
      const mid = arcStrokes((arcs[i].at + arcs[i].dur + until) / 2)
      expect(mid.filter((s) => s.color === COLORS.flag)).toEqual([expect.objectContaining({ alpha: 1 })])
      expect(mid.filter((s) => s.color === COLORS.panel)).toHaveLength(i)
    }
  })

  // Two clubs a few u apart share one label: in a close-up it is the
  // stop's own name (the caption's), not the club played more
  test('in a close-up the stop shown there gets its own label', async () => {
    const plan = planOf('richPrivate')
    const beat = plan.beats.find((b) => b.id === 'map')
    const prep = await prepOf(plan)
    const { labels, tour } = prep.byBeat.map
    const v = tour.arcs[0].view
    expect(v).toBeGreaterThan(0)
    expect(beat.data.stops[0].caption).toBe('Feb 7 · Papago')
    expect(labels[v].map((l) => l.text)).toContain('Papago')
    // the whole map keeps the clubs played most
    expect(labels[0].map((l) => l.text)).toContain('Kierland')
  })

  test('arcInBox flips an arc that would leave the box', () => {
    // two pins along the top edge: the usual side bends up, out of the box
    const a = [60, 186]
    const b = [300, 186]
    expect(arcPoints(a, b, -1).some(([, y]) => y < 180)).toBe(true)
    const pts = arcInBox(a, b, -1)
    expect(pts.every(([, y]) => y >= 180)).toBe(true)
  })
})

// ---- The best round's marks (founder, 2026-12-04) --------------------------------
//
// "The best scorecard should do something showing birdies and bogeys ...
// either a color or the square vs circle": both. Each mark's tint goes under
// its number, its line over it; a circle's line green, a square's orange

// Replays the log: each fill and stroke with the colour it was drawn in,
// and each text, in drawing order
function paintOrder(ctx) {
  const out = []
  let fill = null
  let stroke = null
  for (const e of ctx.__log) {
    if (e[0] === 'set:fillStyle') fill = e[1]
    else if (e[0] === 'set:strokeStyle') stroke = e[1]
    else if (e[0] === 'fill') out.push(['fill', fill])
    else if (e[0] === 'stroke') out.push(['stroke', stroke])
    else if (e[0] === 'fillText') out.push(['text', String(e[1]), e[2]])
  }
  return out
}

describe("the best round's marks", () => {
  test.each([['thinHbh', 'app'], ['thinHbh', 'share'], ['rich', 'share']])('%s, %s: a tint under each marked number, its line over it', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'best')
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    BEATS.best.draw(ctx, beat.dur - 0.5, beat, prep)
    const order = paintOrder(ctx)
    const holes = beat.data.card.flatMap((bl, bi) => bl.holes.filter((h) => h.score !== null).map((h, c) => ({ ...h, bi, x: colX(c) })))
    const marked = holes.filter((h) => h.note)
    const tint = { circle: COLORS.leaf, 'double-circle': COLORS.sprout, square: COLORS.peach, 'double-square': COLORS.peach }
    const line = (n) => (n.includes('circle') ? COLORS.greenText : COLORS.rust)
    expect(marked.some((h) => h.note.includes('square'))).toBe(true)
    // every tint and line colour, as many times as there are marks (a
    // double has two lines)
    const count = (kind, color) => order.filter(([k, c]) => k === kind && c === color).length
    for (const color of new Set(Object.values(tint))) {
      expect([color, count('fill', color)]).toEqual([color, marked.filter((h) => tint[h.note] === color).length])
    }
    const lines = marked.reduce((a, h) => a + (h.note.startsWith('double') ? 2 : 1), 0)
    expect(count('stroke', COLORS.rust) + count('stroke', COLORS.greenText)).toBe(lines)
    // the tint comes before the number, the line after it
    const textAt = []
    let k = 0
    for (const h of holes) {
      const from = k
      const at = order.findIndex((e, i) => i >= from && e[0] === 'text' && e[1] === h.score && Math.abs(e[2] - h.x) < 0.01)
      textAt.push(at)
      k = at + 1
    }
    expect(textAt.every((at) => at >= 0)).toBe(true)
    const around = holes.map((h, j) => [h.slot, h.note, order[textAt[j] - 1], order[textAt[j] + 1]]).filter(([, note]) => note)
    expect(around).toEqual(marked.map((h) => [h.slot, h.note, ['fill', tint[h.note]], ['stroke', line(h.note)]]))
  })

  test('the line leads: no tint before its line starts, both done together', async () => {
    expect(FILL.lead).toBeGreaterThan(0)
    expect(FILL.lead + FILL.dur).toBeLessThanOrEqual(0.25 + 1e-9)
    const ctx = createRecordingCtx()
    fillNote(ctx, 'square', 100, 100, FILL.lead, COLORS.peach)
    expect(calls(ctx, 'fill')).toEqual([])
    fillNote(ctx, 'square', 100, 100, 0.25, COLORS.peach)
    expect(calls(ctx, 'fill').length).toBe(1)
  })

  test('every mark stays inside its hole column and the card, rounded corners included', () => {
    const outerRing = MARK.r2 + MARK.lw2 / 2
    const outerHalf = MARK.s2 / 2 + MARK.lw2 / 2
    // two outer marks side by side keep 4 u of white between them
    expect(CARD_COL - 2 * Math.max(outerRing, outerHalf)).toBeGreaterThanOrEqual(4)
    // a double's two lines keep 1 u of white between them
    expect(MARK.r2 - MARK.r1 - MARK.lw2).toBeGreaterThanOrEqual(1 - 1e-9)
    expect((MARK.s2 - MARK.s1) / 2 - MARK.lw2).toBeGreaterThanOrEqual(1 - 1e-9)
    // hole 1 or 10: 2 u inside the card's left edge; 2 u over its bottom
    // edge (a block's card runs from 2 u over its top to 62 u under it)
    const cx = colX(0) - X0
    const cy = MARK_DY
    expect(cx - outerRing).toBeGreaterThanOrEqual(2)
    expect(62 - 0.5 - (cy + outerHalf)).toBeGreaterThanOrEqual(2)
    // and the outer square's rounded corner 1.5 u inside the card's rounded
    // corner (radius 9; the best round's card is edged in white, so its
    // white runs half a unit past that)
    expect(CARD_ON_GREEN.edge).toBe(COLORS.white)
    const corner = { x: 9, y: 62 - 9 }
    const reach = Math.hypot(cx - corner.x, cy - corner.y) - (MARK.s2 / 2 - MARK.q2) * Math.SQRT2 - MARK.q2 - MARK.lw2 / 2
    expect(9 + 0.5 + reach).toBeGreaterThanOrEqual(1.5)
  })

  // A score of 10 or more on a marked hole (a made-up 18: a 12 on a par 5
  // and a 10 on a par 4, double squares) prints at 13 so its two digits
  // fit inside the inner square with 1 u of white each side; centred on
  // the mark as a one-digit score is. Without marks it prints at 17
  test('a two-digit score inside its mark prints smaller, centred, and fits', () => {
    const scores = [4, 12, 3, 6, 4, 5, 3, 5, 4, 4, 10, 3, 5, 4, 4, 3, 5, 4]
    const pars = [4, 5, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]
    const drawn = (notation) => {
      const { blocks } = cardBlocks(scores, pars, { notation })
      const ctx = createRecordingCtx()
      drawCard(ctx, { fonts: TEST_FONTS }, 1, 10, blocks, SCORECARD, { printAt: () => 0 })
      const at = calls(ctx, 'fillText')
      return textsWithFonts(ctx).map((e, i) => ({ ...e, x: at[i][1], y: at[i][2] }))
    }
    const marked = drawn('marks')
    const cell = (list, slot) => {
      const bi = slot > 9 ? 1 : 0
      const x = colX((slot - 1) % 9)
      const top = CARD_TOP + bi * BLOCK_GAP
      // (the score row: under the par row, in its hole's column)
      return list.find((e) => Math.abs(e.x - x) < 0.01 && e.y > top + SCORE_DY - 3 && e.y <= top + SCORE_DY + 0.01 && e.text === String(scores[slot - 1]))
    }
    const notes = cardBlocks(scores, pars, { notation: 'marks' }).blocks.flatMap((bl) => bl.holes.map((h) => h.note))
    expect([notes[1], notes[3], notes[10]]).toEqual(['double-square', 'square', 'double-square'])
    expect([2, 11].map((s) => cell(marked, s).px)).toEqual([MIN_TEXT_U, MIN_TEXT_U])
    expect([4, 6].map((s) => cell(marked, s).px)).toEqual([17, 17])
    // the middle of the digits (0.36 em over the baseline) on the mark's centre
    for (const slot of [2, 4, 11]) {
      const e = cell(marked, slot)
      const top = CARD_TOP + (slot > 9 ? BLOCK_GAP : 0)
      expect([slot, Math.abs(e.y - 0.36 * e.px - (top + MARK_DY)) < 0.1]).toEqual([slot, true])
    }
    // two bold digits are at most 0.62 em each (Inter, Arial and Liberation
    // Sans measure 0.55 to 0.56 in Chromium; system faces with wider digits
    // get room): at 13 they fit the inner square's white with 1 u each side,
    // at 17 even 0.55 em digits would not
    const room = MARK.s1 - MARK.lw2
    expect(2 * 0.62 * MIN_TEXT_U + 2).toBeLessThanOrEqual(room)
    expect(2 * 0.55 * 17 + 2).toBeGreaterThan(room)
    // no marks: every score at 17
    const plain = drawn('none')
    expect([2, 4, 11].map((s) => cell(plain, s).px)).toEqual([17, 17, 17])
  })
})

// The courses list (founder feedback round 2): each bar is sized from the
// plan's own number of rounds, never read back out of the "14 rounds" text
describe('the courses list: every bar as long as its rounds', () => {
  test.each([['rich', 'app'], ['rich', 'share'], ['typical', 'app'], ['roadTrip', 'app'], ['twoClubs', 'share'], ['big', 'app']])('%s, %s', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'courses')
    expect(beat && beat.variant).toBe('tiles')
    const tiles = beat.data.tiles.filter((t) => !t.more)
    // the plan carries the number; its count says the same
    tiles.forEach((t) => {
      expect(Number.isInteger(t.rounds) && t.rounds > 0).toBe(true)
      expect(t.count).toBe(t.rounds === 1 ? '1 round' : `${formatCount(t.rounds)} rounds`)
      expect(t.skyline).toBeUndefined()
    })
    const prep = await prepOf(plan)
    const { rows, layout } = prep.byBeat.courses
    const most = Math.max(...tiles.map((t) => t.rounds))
    // the bars as drawn on the settled frame: green fills on the rows' tracks
    const ctx = createRecordingCtx()
    BEATS.courses.draw(ctx, stillTime(beat) - beat.start, beat, prep)
    const fills = []
    let color = null
    let pts = []
    for (const e of ctx.__log) {
      if (e[0] === 'set:fillStyle') color = e[1]
      else if (e[0] === 'beginPath') pts = []
      else if (e[0] === 'moveTo' || e[0] === 'lineTo') pts.push([e[1], e[2]])
      else if (e[0] === 'fill' && color === COLORS.green && pts.length) {
        const xs = pts.map((q) => q[0])
        fills.push(Math.max(...xs) - Math.min(...xs))
      }
    }
    const bars = rows.filter((r) => !r.more)
    expect(fills).toHaveLength(bars.length)
    bars.forEach((row, k) => {
      const want = (312 * tiles[k].rounds) / most
      expect(row.barW).toBeCloseTo(want, 6)
      // (a bar is never shorter than its own rounded ends)
      expect(fills[k]).toBeCloseTo(Math.max(layout.barH, want), 1)
    })
    // the longest bar is the club with the most rounds, the full column
    const longest = fills.indexOf(Math.max(...fills))
    expect(tiles[longest].rounds).toBe(most)
    expect(fills[longest]).toBeCloseTo(312, 1)
  })

  test('a tile without a number draws no bar (the text is never parsed)', async () => {
    const plan = planOf('typical')
    const beat = plan.beats.find((b) => b.id === 'courses')
    const odd = { ...beat, data: { ...beat.data, tiles: beat.data.tiles.map((t, i) => (i === 1 ? { ...t, rounds: undefined } : t)) } }
    const prep = await prepOf({ ...plan, beats: plan.beats.map((b) => (b === beat ? odd : b)) })
    expect(prep.byBeat.courses.rows[1].barW).toBe(0)
    expect(prep.byBeat.courses.rows[0].barW).toBeCloseTo(312, 6)
  })
})

test('lite beats', async () => {
  const s = await stills('v1Only')
  // (the months between the ones played keep their place, empty)
  expect(s.shots).toEqual(['712', 'shots', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', '8 rounds in 5 months', ...WM])
  expect(s.best).toEqual(['Best round', '84', 'Papago Golf Club', 'Aug 16', ...WM])
  expect(s.birdies).toEqual(['3', 'birdies', ...WM])
  expect(s.courses).toEqual(['3 courses', ...WM])
  expect(s.handicap).toEqual(['16.4', 'handicap index', 'Down 1.8 since January', ...WM])
  expect((await stills('v1Up')).handicap).toEqual(['13.4', 'handicap index', 'From 12.3 in January', ...WM])
  // one 12-hole round and no best round: its holes and strokes, never an
  // empty band between the header and the link
  expect((await stills('v1Bare')).end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '12', 'HOLES', '61', 'SHOTS', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('no username: no handle anywhere, the link is the site', async () => {
  const s = await stills('noUsername')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My season in golf'])
  expect(s.shots.slice(-1)).toEqual(['dogleg.io'])
  expect(s.end.slice(-2)).toEqual(['Make your own year in golf', 'www.dogleg.io'])
})

// ---- The handicap chart's labels: never crossed by the line ---------------

const measureChart = (text, px) => String(text).length * px * 0.55
const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function expectClearLabels(chart) {
  const g = chartGeometry(chart, measureChart)
  const labels = [['start', g.start], ['end', g.end], ...(g.low ? [['low', g.low]] : [])]
  for (const [name, label] of labels) {
    const crossed = []
    for (let i = 1; i < g.pts.length; i++) if (segmentHitsBox(g.pts[i - 1], g.pts[i], label.box)) crossed.push(i)
    expect({ name, crossed }).toEqual({ name, crossed: [] })
  }
  expect(overlap(g.start.box, g.end.box)).toBe(false)
  return g
}

const chartOf = (indexes, { low = false } = {}) => {
  let lowIdx = 0
  indexes.forEach((v, i) => { if (v < indexes[lowIdx]) lowIdx = i })
  return {
    points: indexes.map((index, i) => ({ x: i / (indexes.length - 1), index })),
    lowIdx,
    startLabel: indexes[0].toFixed(1),
    endLabel: indexes[indexes.length - 1].toFixed(1),
    lowLabel: low ? `Low ${indexes[lowIdx].toFixed(1)}` : null,
  }
}

describe('B6 chart: the line never runs through a label', () => {
  test('lateRise (the persona)', () => {
    const beat = planOf('lateRise').beats.find((b) => b.id === 'handicap')
    expect(beat.data.chart).toBeTruthy()
    expectClearLabels(beat.data.chart)
  })
  test.each([
    ['a late rise', [11.2, 11.0, 10.9, 11.1, 10.8, 11.0, 13.9], {}],
    ['a late drop', [14.2, 14.0, 14.3, 14.1, 14.2, 11.0], {}],
    ['a V', [14.0, 12.1, 10.2, 8.4, 10.1, 12.3, 13.8], {}],
    ['an inverted V', [8.2, 10.4, 12.6, 14.1, 12.2, 10.3, 8.6], {}],
    ['a V with its low marked', [14.0, 11.0, 7.9, 11.2, 13.6], { low: true }],
    ['a sharp first step', [9.0, 15.0, 15.2, 15.1, 15.3], {}],
    ['two points, rising', [9.4, 12.8], {}],
    ['two points, falling', [12.8, 9.4], {}],
    // (final pass round 5: small changes on the 2-stroke minimum scale)
    ['a 0.1 rise', [14.0, 14.1], {}],
    ['a 0.5 drop by month ends', [13.0, 13.0, 12.5], {}],
    ['a 0.1 rise with a wiggle', [14.0, 14.3, 13.9, 14.1], {}],
    ['a small V with its low marked', [14.0, 13.2, 13.9], { low: true }],
    ['a 1.9 drop over a year', [15.0, 14.6, 14.1, 13.8, 13.4, 13.1], {}],
  ])('%s', (_, indexes, opts) => { // every row passes opts: a missing arg would make Jest wait for done()
    expectClearLabels(chartOf(indexes, opts))
  })
})

// Final pass round 5: min/max scaling drew a 0.1 or 0.5 change as a
// full-height cliff (neutral in every direction means not dramatising one)
describe('B6 chart: the vertical scale spans at least 2 strokes, centred on the season', () => {
  const H = 460 - 232
  const ysOf = (indexes) => chartGeometry(chartOf(indexes), measureChart).pts.map((p) => p[1])
  test('the minimum', () => {
    expect(MIN_RANGE).toBe(2.0)
  })
  test('a 0.1 change is a small move in the middle of the box, up or down', () => {
    for (const indexes of [[14.0, 14.1], [14.1, 14.0]]) {
      const ys = ysOf(indexes)
      expect(Math.abs(ys[1] - ys[0])).toBeCloseTo((H * 0.1) / 2.6, 6)
      expect((ys[0] + ys[1]) / 2).toBeCloseTo(232 + H / 2, 6)
    }
    // lower values lower on screen
    const [a, b] = ysOf([14.0, 14.1])
    expect(b).toBeLessThan(a)
  })
  test('a 0.5 drop is a quarter of the scale, not the whole box', () => {
    const ys = ysOf([13.0, 13.0, 12.5])
    expect(ys[2] - ys[0]).toBeCloseTo((H * 0.5) / 2.6, 6)
    expect(ys[2] - ys[0]).toBeLessThan(H / 4)
  })
  test('2 strokes or more: lowest and highest 15% of the range in from the box', () => {
    for (const indexes of [[16.0, 14.0], [16.0, 12.0, 13.5], [8.0, 15.5]]) {
      const ys = ysOf(indexes)
      expect(Math.min(...ys)).toBeCloseTo(232 + (H * 0.15) / 1.3, 6)
      expect(Math.max(...ys)).toBeCloseTo(460 - (H * 0.15) / 1.3, 6)
    }
  })
})

// ---- Count-ups: the unit is never run into -------------------------------

// The display face's digits are proportional: a measuring ctx with widths
// like it (the recording ctx's are monospace, which would hide the bug)
const SERIF = { 0: 0.52, 1: 0.33, 2: 0.47, 3: 0.46, 4: 0.5, 5: 0.46, 6: 0.5, 7: 0.42, 8: 0.5, 9: 0.5, ',': 0.22 }
function proportionalCtx() {
  const ctx = { font: '10px sans-serif' }
  ctx.measureText = (s) => ({ width: [...String(s)].reduce((w, ch) => w + (SERIF[ch] ?? 0.5), 0) * fontPx(ctx.font) })
  return ctx
}

test('countWidth: the widest count on the way to 712 is 699, not 712', () => {
  const w = (s) => proportionalCtx().measureText(s).width
  const widest = Math.max(...Array.from({ length: 713 }, (_, k) => w(formatCount(k))))
  expect(countWidth(w, 712)).toBeCloseTo(widest, 6)
  expect(widest).toBeGreaterThan(w('712'))
  // commas too: the widest on the way to 1,204
  const widest2 = Math.max(...Array.from({ length: 1205 }, (_, k) => w(formatCount(k))))
  expect(countWidth(w, 1204)).toBeCloseTo(widest2, 6)
})

// countWidths adds each pair's kerning to its characters' widths (the
// display face kerns ',1' and '47', for example): the same as measuring
// every count, at 132 measures
test('countWidths: every count\'s width from its characters and pairs, kerning included', () => {
  const KERN = { ',1': -6.5, 47: -3.6, 74: -2.9, '7,': -5.5 }
  const w = (s) => {
    const str = String(s)
    let x = proportionalCtx().measureText(str).width
    for (let i = 1; i < str.length; i++) x += KERN[str.slice(i - 1, i + 1)] || 0
    return x
  }
  let calls = 0
  const counted = (s) => { calls += 1; return w(s) }
  const widths = countWidths(counted, 2500)
  expect(calls).toBe(11 + 121)
  for (const k of [0, 7, 47, 74, 471, 1000, 1147, 1471, 2500]) expect(widths[k]).toBeCloseTo(w(formatCount(k)), 9)
  // where the unit waits: past the widest count still to come in its run
  // (its length; at the total's length, its first digit too)
  const slots = unitSlots(widths, X0)
  const widestFrom = (k, hi) => Math.max(...Array.from({ length: hi - k + 1 }, (_, i) => w(formatCount(k + i))))
  expect(slots[1471]).toBeCloseTo(X0 + widestFrom(1471, 1999) + UNIT_GAP, 9)
  expect(slots[2100]).toBeCloseTo(X0 + widestFrom(2100, 2500) + UNIT_GAP, 9)
  expect(slots[42]).toBeCloseTo(X0 + widestFrom(42, 99) + UNIT_GAP, 9)
  expect(slots[420]).toBeCloseTo(X0 + widestFrom(420, 999) + UNIT_GAP, 9)
  expect(slots[2500]).toBeCloseTo(X0 + w('2,500') + UNIT_GAP, 9)
  // (nothing is drawn at 0: it waits where 1 will)
  expect(slots[0]).toBe(slots[1])
  // within a run it never moves right
  const rightward = []
  for (let k = 1001; k <= 2500; k++) if (k !== 2000 && slots[k] > slots[k - 1]) rightward.push(k)
  expect(rightward).toEqual([])
})

// Founder feedback round 2: the unit waited past the widest the whole
// count could reach ("1 shot" with "shot" 200 u away). It then sat past the
// widest count of the shown count's length, so while a count with 1s in it
// slowed to its total, "shots" sat 50-70 u away (verify round 1, Daylight).
// It now waits past the widest count still to come at that length: it
// clears the number, never moves with each number, only steps left within
// a length (as the widest still to come goes by) and glides right when the
// count gains a digit, then settles next to the total
test('B2 counting up to 712 shots: "shots" always clears the number and never jitters with it', async () => {
  const plan = planOf('typical')
  const beat = plan.beats.find((b) => b.id === 'shots')
  beat.data = { ...beat.data, shots: 712, shotsText: '712' }
  const prep = await prepOf(plan)
  const measuring = proportionalCtx()
  prep.byBeat.shots = BEATS.shots.prepare(beat, { fonts: TEST_FONTS, measure: measuring, layers: null, basemap: null, logo: null })
  const heroW = (s) => { measuring.font = `96px ${TEST_FONTS.display}`; return measuring.measureText(s).width }
  const xs = []
  const settled = []
  let counted = 0
  for (let t = 0; t <= beat.dur; t += 0.02) {
    const ctx = createRecordingCtx()
    drawFilm(ctx, beat.start + t, prep, 1, (id, e) => { throw e })
    let font = null
    let hero = null
    let unit = null
    for (const e of ctx.__log) {
      if (e[0] === 'set:font') font = e[1]
      if (e[0] !== 'fillText') continue
      if (fontPx(font) === 96 && /^[\d,]+$/.test(String(e[1]))) hero = { text: String(e[1]), x: e[2] }
      if (String(e[1]) === beat.data.unit || String(e[1]) === beat.data.unitOne) unit = { x: e[2] }
    }
    if (!hero) continue
    counted += 1
    expect(unit).toBeTruthy()
    expect(hero.x).toBe(X0)
    const need = Math.round((X0 + heroW(hero.text) + UNIT_GAP) * 100) / 100
    expect(unit.x).toBeGreaterThanOrEqual(need - 0.01)
    if (t < 4.4) xs.push({ t, x: unit.x, len: hero.text.replace(/,/g, '').length, extra: unit.x - need, n: Number(hero.text.replace(/,/g, '')) })
    if (t > 4.4 + GLIDE + 0.02) settled.push(unit.x)
  }
  expect(counted).toBeGreaterThan(100)
  // settled: next to the total
  expect(settled.length).toBeGreaterThan(0)
  settled.forEach((x) => expect(x).toBeCloseTo(X0 + heroW('712') + UNIT_GAP, 1))
  // while counting: it moves right only on its way to a new digit, never
  // with each number; within a length, only left, and only a few times
  const newDigit = xs.filter((p, i) => i > 0 && p.len > xs[i - 1].len).map((p) => p.t)
  expect(newDigit).toHaveLength(2)
  // (a new run: a new digit, or at the total's length a new first digit)
  const newRun = xs.filter((p, i) => i > 0 && (p.len > xs[i - 1].len || (p.len === 3 && String(p.n)[0] !== String(xs[i - 1].n)[0]))).map((p) => p.t)
  expect(newRun.length).toBeGreaterThanOrEqual(2)
  expect(newRun.length).toBeLessThanOrEqual(2 + 6)
  const nearNewRun = (p) => newRun.some((tc) => p.t > tc - GLIDE - 0.05 && p.t < tc + 0.05)
  const nearNewDigit = (p) => newDigit.some((tc) => p.t > tc - GLIDE - 0.05 && p.t < tc + 0.05)
  const rightward = xs.slice(1).filter((p, i) => p.x > xs[i].x + 0.01 && !nearNewRun(p)).map((p) => p.t)
  expect(rightward).toEqual([])
  // (a step glides over a few frames: count where each one starts)
  const moving = xs.map((p, i) => i > 0 && Math.abs(p.x - xs[i - 1].x) > 0.01)
  const steps = moving.filter((m, i) => m && !moving[i - 1]).length
  const numbers = new Set(xs.map((p) => p.n)).size
  expect(numbers).toBeGreaterThan(100)
  expect(steps).toBeGreaterThan(0)
  expect(steps).toBeLessThan(numbers / 6)
  // never further than the old rule put it (past the widest count of the
  // shown length), and as the count slows to its total, close to it
  const { byLen } = prep.byBeat.shots.unit
  const further = xs.filter((p) => !nearNewDigit(p) && p.x > byLen[p.len] + 0.01).map((p) => p.n)
  expect(further).toEqual([])
  const tail = xs.filter((p) => p.t > 3.4)
  expect(tail.length).toBeGreaterThan(20)
  const meanExtra = (list) => list.reduce((a, p) => a + p.extra, 0) / list.length
  const oldExtra = tail.map((p) => byLen[p.len] - (p.x - p.extra))
  expect(meanExtra(tail)).toBeLessThan(0.75 * (oldExtra.reduce((a, b) => a + b, 0) / oldExtra.length))
  expect(meanExtra(xs)).toBeLessThan(0.9 * (xs.reduce((a, p) => a + byLen[p.len] - (p.x - p.extra), 0) / xs.length))
  // "1 shot" has its unit next to a one-digit number, not past "699"
  const first = xs.find((p) => p.len === 1)
  expect(first.x).toBeLessThan(X0 + heroW('99') + UNIT_GAP)
})

// Verify round 2: on the end card (the poster, the MP4's last frame) each
// stat label sat 2.3 u over the next row's number and 7.7 u under its own,
// so "BEST ROUND" read as the label of the "2" below it. With the display
// serif's cap height (about 0.73 em: 24.7 u at 34 u) and 13 u caps (about
// 9 u high), every label must have clearly more air under it than over it.
// Verify round 3: the counts started at 1 under a plural unit ("1 shots"),
// so they jumped from nothing to 10. Founder feedback round 1: "for mine it
// randomly started at 10, and then only kept counting from 11-14". A count
// now runs 1, 2, 3 ... and the unit is singular at 1
test('countUp: nothing, then 1, 2, 3 ... to the total, never a jump to 10', () => {
  expect(countUp(712, 0)).toBe(0)
  expect(countUp(712, 0.001)).toBe(0)
  expect(countUp(712, 0.0015)).toBe(1)
  expect(countUp(712, 0.003)).toBe(2)
  expect(countUp(712, 0.5)).toBe(356)
  expect(countUp(712, 1)).toBe(712)
  expect(countUp(14, 1 / 14)).toBe(1)
  expect(countUp(14, 2 / 14)).toBe(2)
  expect(countUp(7, 0.2)).toBe(1)
  expect(countUp(7, 3)).toBe(7)
})

const SINGULAR = new Set(['shot', 'par', 'birdie', 'eagle', 'hole in one'])
test.each(['typical', 'rich', 'richPrivate', 'parsOnly', 'roadTrip', 'homeCourse', 'nineTwice'])('%s: every count runs 1, 2, 3 ... with the unit singular at 1', async (id) => {
  for (const audience of ['app', 'share']) {
    const plan = planOf(id, audience)
    const prep = await prepOf(plan)
    for (const beat of plan.beats.filter((b) => ['shots', 'birdies'].includes(b.id) && !['one', 'lite'].includes(b.variant))) {
      const total = beat.id === 'shots' ? beat.data.shots : beat.data.n ?? beat.data.p
      const seen = []
      for (let t = 0; t <= beat.dur; t += 1 / 30) {
        const ctx = createRecordingCtx()
        BEATS[beat.id].draw(ctx, t, beat, prep)
        const items = textsWithFonts(ctx)
        const at = items.findIndex((x) => x.px === 96)
        if (at < 0) continue
        const v = Number(items[at].text.replace(/,/g, ''))
        const unit = items[at + 1].text
        expect([beat.id, v, SINGULAR.has(unit)]).toEqual([beat.id, v, v === 1])
        if (seen[seen.length - 1] !== v) seen.push(v)
      }
      // it starts low, never goes down, and ends on the total
      expect([beat.id, seen[0] <= 2]).toEqual([beat.id, true])
      seen.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(seen[i]))
      expect(seen[seen.length - 1]).toBe(total)
      // the birdies: one more per circle that lands, 1 to the total, every number
      const everyOne = beat.id === 'birdies' && beat.variant !== 'pars' && total <= 20
      expect(seen).toEqual(everyOne ? Array.from({ length: total }, (_, k) => k + 1) : seen)
    }
  }
})

// Founder feedback round 2: under a grid the hole-of-the-year line was fitted
// to one line and cut ("Birdie on the 2nd-hardest hole at The Par..."). It
// wraps instead, before " at <club>" when it can; never an ellipsis
describe('the hole-of-the-year line is never cut short', () => {
  const LONG = 'Birdie on the 2nd-hardest hole at Raptor Course @ Grayhawk Golf Club'
  test.each([['rich', 'app'], ['rich', 'share'], ['typical', 'app'], ['roadTrip', 'app']])('%s, %s', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'birdies')
    expect(['few', 'grid']).toContain(beat.variant)
    for (const line of [beat.data.line, LONG]) {
      const odd = { ...beat, data: { ...beat.data, line, yardsSuffix: null } }
      const prep = await prepOf({ ...plan, beats: plan.beats.map((b) => (b === beat ? odd : b)) })
      const p = prep.byBeat.birdies
      expect(p.lines.join(' ')).toBe(line)
      expect(p.lines.join(' ')).not.toContain('…')
      expect(p.lines.length).toBeLessThanOrEqual(2)
      expect(p.linePx).toBeGreaterThanOrEqual(13)
      // every line fits the column (the recording ctx: 0.5 em a character)
      p.lines.forEach((l) => expect(l.length * p.linePx * 0.5).toBeLessThanOrEqual(312))
      // (a long club goes to the second line whole)
      expect(line === LONG ? p.lines : null).toEqual(line === LONG ? ['Birdie on the 2nd-hardest hole', 'at Raptor Course @ Grayhawk Golf Club'] : null)
      // drawn, both lines clear of the watermark
      const ctx = createRecordingCtx()
      BEATS.birdies.draw(ctx, odd.dur - 0.5, odd, prep)
      const ys = ctx.__log.filter((e) => e[0] === 'fillText' && p.lines.includes(String(e[1]))).map((e) => e[3])
      expect(ys).toHaveLength(p.lines.length)
      expect(Math.max(...ys)).toBeLessThanOrEqual(572 - 20)
    }
  })
})

// Verify round 1 (Daylight): under four rows of two-line club names the
// hole line sat 9 u below the last name, the grid's own gap, and read as
// one more row (or a third line of the name above it). Its capitals (about
// 0.72 em) now clear the last name's baseline by 18 u or more, at every
// grid size, and its lines stay above the watermark
describe('the hole-of-the-year line sits clear of the grid above it', () => {
  test.each([7, 9, 12, 13, 14, 16, 17, 20])('%i badges, club names on one or two lines', async (count) => {
    const { birdieLayout, holeLineY, HOLE_LINE_STEP } = await import('./beats/birdies')
    for (const wrap of [false, true]) {
      const layout = birdieLayout(count, { wrap })
      const last = layout.cells[layout.cells.length - 1]
      const nameBottom = layout.monthDy ? last.y + layout.monthDy : last.y + layout.clubDy + ((layout.clubLines || 1) - 1) * 15
      const y = holeLineY(count, layout)
      expect(y - 0.72 * 15 - nameBottom).toBeGreaterThanOrEqual(18)
      // two lines, or three at 13 u, end above the content zone's 545
      expect(y + 2 * HOLE_LINE_STEP).toBeLessThanOrEqual(545)
    }
  })

  test('drawn: rich, 14 badges with two-line names', async () => {
    const plan = planOf('rich')
    const beat = plan.beats.find((b) => b.id === 'birdies')
    const prep = await prepOf(plan)
    const p = prep.byBeat.birdies
    expect(p.layout.clubLines).toBe(2)
    const ctx = createRecordingCtx()
    BEATS.birdies.draw(ctx, beat.dur - 0.5, beat, prep)
    const fills = ctx.__log.filter((e) => e[0] === 'fillText')
    const names = new Set(p.clubs.flat().filter(Boolean))
    const lowestName = Math.max(...fills.filter((e) => names.has(String(e[1]))).map((e) => e[3]))
    const lineYs = fills.filter((e) => p.lines.includes(String(e[1]))).map((e) => e[3])
    expect(lineYs).toHaveLength(p.lines.length)
    expect(Math.min(...lineYs) - 0.72 * (p.linePx || 15) - lowestName).toBeGreaterThanOrEqual(18)
    expect(Math.max(...lineYs)).toBeLessThanOrEqual(572 - 20)
  })
})

// Verify round 1 (Daylight): the pars version started its rows at 220 u
// whatever their number, so three rounds ended at 330 u over an empty
// lower half. Fewer than eight rows sit in the band's middle, and four or
// fewer get bigger squares; eight rows stay as they were
describe('the pars grid fills its band', () => {
  test('parsGrid: eight rows from 220 u as before; fewer in the middle, bigger with four or fewer', async () => {
    const { parsGrid, PARS_TOP, PARS_BOTTOM } = await import('./beats/birdies')
    const rows = (n, pars = 3) => Array.from({ length: n }, () => ({ label: 'ROUND 1', pars }))
    expect(parsGrid(rows(8))).toEqual({ pitch: 20, size: 16, rowStep: 38, top: 220 })
    for (let n = 1; n <= 8; n++) {
      const g = parsGrid(rows(n))
      const bottom = g.top + (n - 1) * g.rowStep + 18 + g.size
      // centred in the band (to a unit), never above its top
      expect(g.top).toBeGreaterThanOrEqual(PARS_TOP)
      expect(Math.abs((g.top - PARS_TOP) - (PARS_BOTTOM - bottom))).toBeLessThanOrEqual(1)
      expect(g.size).toBe(n <= 4 ? 24 : 16)
      // each label clear of the squares above it
      expect(g.rowStep - 18 - g.size).toBeGreaterThanOrEqual(4)
    }
    // long rows still fit the column
    for (const pars of [11, 12, 18]) {
      const g = parsGrid(rows(3, pars))
      expect((pars - 1) * g.pitch + g.size).toBeLessThanOrEqual(312 + 1e-9)
    }
  })

  test('parsOnly: three rounds use the middle of the frame', async () => {
    const plan = planOf('parsOnly')
    const beat = plan.beats.find((b) => b.id === 'birdies')
    expect(beat.variant).toBe('pars')
    expect(beat.data.rows).toHaveLength(3)
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    BEATS.birdies.draw(ctx, beat.dur - 0.3, beat, prep)
    const g = prep.byBeat.birdies.grid
    // each row's label drawn where the grid says, the first below 220 u
    const labelYs = ctx.__log.filter((e) => e[0] === 'fillText' && beat.data.rows.some((r) => r.label.toUpperCase() === String(e[1]))).map((e) => e[3])
    expect(labelYs).toEqual([0, 1, 2].map((i) => g.top + i * g.rowStep + 13))
    expect(g.top).toBeGreaterThan(220)
    // the lowest squares end in the lower half of the content zone (80-545),
    // well clear of the watermark
    const lastBottom = g.top + 2 * g.rowStep + 18 + g.size
    expect(lastBottom).toBeGreaterThan(400)
    expect(lastBottom).toBeLessThan(545 - 60)
  })
})

// rich: 14 cells (12 birdies, an eagle and a hole in one). The count
// shows 1 when the first circle lands, 2 with the second ... 14 with the
// last (count-ups started at 10 before founder feedback round 1)
test('a grid of 14 cells counts one per circle that lands', async () => {
  const plan = planOf('rich')
  const beat = plan.beats.find((b) => b.id === 'birdies')
  const prep = await prepOf(plan)
  const starts = prep.byBeat.birdies.timing.starts
  expect(beat.data.cells).toHaveLength(14)
  for (let k = 0; k < 14; k++) {
    const ctx = createRecordingCtx()
    BEATS.birdies.draw(ctx, starts[k] + 0.31, beat, prep)
    const hero = textsWithFonts(ctx).find((x) => x.px === 96)
    expect(hero.text).toBe(String(k + 1))
  }
  // the unit follows what has landed: an eagle and a hole in one make it "birdies & eagles"
  expect(beat.data.units[0]).toBe('birdie')
  expect(beat.data.units[13]).toBe('birdies & eagles')
})

// (Daylight look: the numbers sit in tiles under a green header card, the
// link in a green button under them; this replaced the old layout check of
// numbers at x 24 / 186 over a season print)
describe('end card: every stat label reads with its own number, inside its own tile', () => {
  const CAP = 0.72
  const LABEL_CAP = 9.4
  test.each(['typical', 'rich', 'thinHbh', 'thinTotal', 'backfill', 'upIndex', 'twoClubs', 'big', 'v1Only', 'roadTrip'])('%s', async (id) => {
    const plan = planOf(id, 'share')
    const end = plan.beats.find((b) => b.id === 'end')
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    drawFilm(ctx, plan.total - 0.001, prep, 1, (beatId, e) => { throw e })
    let font = null
    const items = []
    for (const e of ctx.__log) {
      if (e[0] === 'set:font') font = e[1]
      if (e[0] === 'fillText') items.push({ text: String(e[1]), x: e[2], y: e[3], px: fontPx(font) })
    }
    const tiles = prep.byBeat.end.tiles
    expect(tiles.map((c) => c.label)).toEqual(end.data.cells.map((c) => c.label))
    expect(tiles.length).toBeGreaterThan(0)
    for (const c of tiles) {
      const num = items.find((i) => i.text === c.value && i.px === c.vpx && i.x === c.vx)
      const label = items.find((i) => i.text === c.label && i.px === 13 && i.x === c.lx)
      expect({ cell: c.label, num: !!num, label: !!label }).toEqual({ cell: c.label, num: true, label: true })
      // the label close under its own number, both inside the tile
      const above = (label.y - LABEL_CAP) - num.y
      expect(above).toBeGreaterThanOrEqual(3)
      expect(above).toBeLessThanOrEqual(30)
      expect(num.y - c.vpx * CAP).toBeGreaterThanOrEqual(c.ty + 4)
      expect(label.y + 3).toBeLessThanOrEqual(c.ty + c.th)
    }
    // the tiles sit under the header card and above the link button
    expect(Math.min(...tiles.map((c) => c.ty))).toBeGreaterThanOrEqual(HEAD.y + HEAD.h + 8)
    expect(Math.max(...tiles.map((c) => c.ty + c.th))).toBeLessThanOrEqual(CTA.y - 8)
    const link = items.find((i) => i.text === end.data.cta.line2 || i.text.startsWith('www.dogleg.io'))
    expect(link.y).toBeLessThanOrEqual(528)
    // a one-round film: its one number big
    expect(tiles.length === 1 ? tiles[0].vpx >= 64 : true).toBe(true)
    // Founder feedback round 1: no season print (it read as TV static). The
    // tiles fill the room between the header card and the link: no empty band
    expect(end.data.print).toBeUndefined()
    expect(Math.min(...tiles.map((c) => c.ty))).toBe(TILES.top)
    expect(Math.abs(Math.max(...tiles.map((c) => c.ty + c.th)) - TILES_BOTTOM)).toBeLessThan(0.01)
    // nothing else is drawn between the header card and the link (no bars)
    const rects = ctx.__log.filter((e) => e[0] === 'fillRect' && e[3] < 400 && e[2] > HEAD.y + HEAD.h && e[2] < CTA.y)
    expect(rects).toEqual([])
  })

  // Every counted cell runs 1, 2, 3 ... (eased, so thousands start low) and
  // reads singular at 1; BIRDIES & EAGLES and the scores fade in whole
  test.each(['rich', 'typical', 'roadTrip', 'thinHbh', 'parsOnly'])('%s: the counts start low, the label singular at 1', async (id) => {
    const plan = planOf(id, 'share')
    const end = plan.beats.find((b) => b.id === 'end')
    const prep = await prepOf(plan)
    const counted = prep.byBeat.end.tiles.filter((c) => Number.isInteger(c.count))
    const firsts = new Map()
    for (let t = end.start + XF; t <= plan.total; t += 1 / 30) {
      const ctx = createRecordingCtx()
      drawFilm(ctx, t, prep, 1, (beatId, e) => { throw e })
      let font = null
      const items = []
      for (const e of ctx.__log) {
        if (e[0] === 'set:font') font = e[1]
        if (e[0] === 'fillText') items.push({ text: String(e[1]), x: e[2], y: e[3], px: fontPx(font) })
      }
      for (const c of counted) {
        const num = items.find((i) => i.px === c.vpx && i.x === c.vx && Math.abs(i.y - c.vy) < 0.01)
        if (!num) continue
        const v = Number(num.text.replace(/,/g, ''))
        if (!firsts.has(c.label)) firsts.set(c.label, v)
        const label = items.find((i) => i.px === 13 && i.x === c.lx && Math.abs(i.y - c.ly) < 0.01)
        expect([c.label, v, label && label.text]).toEqual([c.label, v, v === 1 ? c.labelOne : c.label])
      }
    }
    // (under 100: 1 first; a count in the hundreds or thousands may first show a few)
    counted.forEach((c) => expect([c.label, firsts.get(c.label) <= (c.count >= 100 ? 5 : 1)]).toEqual([c.label, true]))
    expect(end.data.cells.filter((c) => /&|HANDICAP|BEST/.test(c.label)).every((c) => c.count === null)).toBe(true)
  })

  // Founder feedback round 2: a counted tile showed its pale fill for about
  // 0.2 s before its first number. In every frame a counted tile's fill is
  // drawn, its number is too
  test.each(['typical', 'rich', 'roadTrip'])('%s: no counted tile is ever empty', async (id) => {
    const plan = planOf(id, 'share')
    const end = plan.beats.find((b) => b.id === 'end')
    const prep = await prepOf(plan)
    const counted = prep.byBeat.end.tiles.filter((c) => Number.isInteger(c.count))
    expect(counted.length).toBeGreaterThan(0)
    for (let t = 0; t < end.dur; t += 1 / 60) {
      const ctx = createRecordingCtx()
      BEATS.end.draw(ctx, t, end, prep)
      let pts = []
      const fills = []
      for (const e of ctx.__log) {
        if (e[0] === 'beginPath') pts = []
        else if (e[0] === 'moveTo' || e[0] === 'lineTo') pts.push([e[1], e[2]])
        else if (e[0] === 'fill' && pts.length) fills.push([Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1]))])
      }
      const nums = ctx.__log.filter((e) => e[0] === 'fillText').map((e) => [e[2], e[3]])
      for (const c of counted) {
        const tile = fills.some(([x, y]) => Math.abs(x - c.tx) < 0.01 && Math.abs(y - c.ty) < 0.01)
        const num = nums.some(([x, y]) => x === c.vx && Math.abs(y - c.vy) < 0.01)
        expect([c.label, t, !tile || num]).toEqual([c.label, t, true])
      }
    }
  })
})

// Founder feedback round 2: the poster (the share film's last frame) had
// 88 u of white over its header card, and the hole under the link (and on
// the cover) ran out of the frame
describe('the end card and the cover fill the frame; their holes sit inside it', () => {
  test('the holes are wholly inside the frame, 8 u or more from every edge', () => {
    for (const box of [holeBox(), holeBox({ ...FINISH })]) {
      expect(box[0]).toBeGreaterThanOrEqual(8)
      expect(box[1]).toBeGreaterThanOrEqual(8)
      expect(box[2]).toBeLessThanOrEqual(352)
      expect(box[3]).toBeLessThanOrEqual(632)
    }
    // the cover's fairway stays under the handle (its green and flag to the
    // right of the longest handle); the end card's hole under the link
    expect(Math.min(...HOLE_PATH.map(([, y]) => y)) - HOLE_WIDTH / 2).toBeGreaterThan(COVER.handleY + 4)
    expect(HOLE_GREEN.x - HOLE_GREEN.r).toBeGreaterThan(X0 + 21 * 15 * 0.6)
    expect(holeBox({ ...FINISH })[1]).toBeGreaterThan(CTA.y + CTA.h)
  })

  test.each(['typical', 'rich', 'thinTotal', 'v1Only'])('%s: the poster has no empty band at the top or the bottom', async (id) => {
    const plan = planOf(id, 'share')
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    drawFilm(ctx, plan.total - 0.001, prep, 3, (beatId, e) => { throw e })
    // the header card starts within the frame's top 40 u, the hole ends in its last 24 u
    expect(HEAD.y).toBeLessThanOrEqual(40)
    expect(holeBox({ ...FINISH })[3]).toBeGreaterThanOrEqual(616)
    // every word is in the player's content zone (y 80-545), the dog above the handle
    expect(YEAR_Y - 72 * 0.72).toBeGreaterThanOrEqual(80)
    expect(DOG.y + DOG.size).toBeLessThanOrEqual(HANDLE_Y - 17)
    expect(CTA.y + CTA.h).toBeLessThanOrEqual(545)
    let font = null
    const words = []
    for (const e of ctx.__log) {
      if (e[0] === 'set:font') font = e[1]
      if (e[0] === 'fillText') words.push({ text: String(e[1]), top: e[3] - fontPx(font) * 0.72, y: e[3] })
    }
    expect(words.length).toBeGreaterThan(5)
    expect(words.filter((w) => w.top < 80 - 0.5 || w.y > 545)).toEqual([])
  })

  test('a 20-character handle fits the header card whole, at 15 u or more', async () => {
    const plan = planOf('typical', 'share')
    const end = plan.beats.find((b) => b.id === 'end')
    const long = { ...end, data: { ...end.data, handle: '@abcdefghij_klmnopqrs' } }
    const prep = await prepOf({ ...plan, beats: plan.beats.map((b) => (b === end ? long : b)) })
    expect(prep.byBeat.end.name.text).toBe('@abcdefghij_klmnopqrs')
    expect(prep.byBeat.end.name.px).toBeGreaterThanOrEqual(15)
  })
})

// ---- Every shot: the season as towers of rounds ------------------------------
//
// The old rows of per-hole bars, one row per month, read as another golf
// app's sound-wave strips (the founder asked for a film that looks less
// like it): each round is now one block on its month's tower
describe('B2: towers of rounds', () => {
  const greenFills = (ctx) => {
    const out = []
    let color = null
    let pts = []
    for (const e of ctx.__log) {
      if (e[0] === 'set:fillStyle') color = e[1]
      else if (e[0] === 'beginPath') pts = []
      else if (e[0] === 'moveTo' || e[0] === 'lineTo') pts.push([e[1], e[2]])
      else if (e[0] === 'fill' && color === COLORS.green && pts.length) {
        const xs = pts.map((q) => q[0])
        const ys = pts.map((q) => q[1])
        out.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) })
      }
    }
    return out
  }

  test.each([['typical', 'app'], ['rich', 'share'], ['backfill', 'app'], ['v1Only', 'app']])('%s, %s: one block per round, standing on the ground, no per-hole bars', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'shots')
    const prep = await prepOf(plan)
    const ctx = createRecordingCtx()
    BEATS.shots.draw(ctx, stillTime(beat) - beat.start, beat, prep)
    const blocks = greenFills(ctx)
    const rounds = beat.data.columns.reduce((a, c) => a + c.rounds.length, 0)
    expect(blocks).toHaveLength(rounds)
    expect(rounds).toBe(planOf(id, audience).beats.find((b) => b.id === 'shots').data.columns.flatMap((c) => c.rounds).length)
    // nothing narrow and per-hole: no fillRect bars at all
    expect(calls(ctx, 'fillRect')).toEqual([])
    const { geo } = prep.byBeat.shots
    blocks.forEach((b) => {
      expect(b.y).toBeGreaterThanOrEqual(geo.top - 0.01)
      expect(b.y + b.h).toBeLessThanOrEqual(geo.floor + 0.01)
    })
  })

  test('the blocks land with the count: none before it starts, all once it is done', async () => {
    const plan = planOf('typical')
    const beat = plan.beats.find((b) => b.id === 'shots')
    const prep = await prepOf(plan)
    const at = (t) => {
      const ctx = createRecordingCtx()
      BEATS.shots.draw(ctx, t, beat, prep)
      return greenFills(ctx).length
    }
    expect(at(0.3)).toBe(0)
    const mid = at(2.4)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(11)
    expect(at(4.8)).toBe(11)
  })
})

// ---- Birdie grid labels: never cut mid-word -----------------------------------

describe('the birdie grid names each club whole', () => {
  test.each([['rich', 'app'], ['rich', 'share'], ['richPrivate', 'app']])('%s, %s', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'birdies')
    expect(beat.variant).toBe('grid')
    const prep = await prepOf(plan)
    const { clubs, layout } = prep.byBeat.birdies
    const names = beat.data.cells.map((c) => c.club)
    clubs.forEach((lines, k) => {
      if (!names[k]) return
      // whole words of the club's own name, no ellipsis
      lines.forEach((l) => expect(l).not.toContain('…'))
      expect(names[k].startsWith(lines.join(' ')) || names[k].replace(/^The /, '').startsWith(lines.join(' '))).toBe(true)
      // at 13 u, inside its cell, with air between neighbours
      lines.forEach((l) => expect(l.length * 13 * 0.5).toBeLessThanOrEqual(70))
    })
    // a name that needed two lines got them, with rows far enough apart
    const two = clubs.some((l) => l && l.length === 2)
    expect(two).toBe(true)
    expect(layout.clubLines).toBe(2)
    expect(layout.cells[4].y - layout.cells[0].y).toBe(70)
  })

  test('clubLabel: whole, two lines, whole words, an ellipsis only for one long word', async () => {
    const { clubLabel } = await import('./beats/birdies')
    const m = createRecordingCtx()
    // (13 u at 0.5 em a character: 70 u holds 10 characters)
    expect(clubLabel(m, 'Papago', 70, 'X')).toEqual(['Papago'])
    expect(clubLabel(m, 'Ken McDonald', 70, 'X', { lines: 2 })).toEqual(['Ken', 'McDonald'])
    // the most even break where both lines fit
    expect(clubLabel(m, 'Oak Hill North', 70, 'X', { lines: 2 })).toEqual(['Oak Hill', 'North'])
    // no break fits both halves: whole words on both lines
    expect(clubLabel(m, 'Pebble Creek North', 70, 'X', { lines: 2 })).toEqual(['Pebble', 'Creek'])
    expect(clubLabel(m, 'Pebble Creek North', 70, 'X')).toEqual(['Pebble'])
    expect(clubLabel(m, 'The Pebble Creek', 70, 'X')).toEqual(['Pebble'])
    expect(clubLabel(m, 'Supercalifragilistic', 70, 'X')[0]).toMatch(/…$/)
  })
})

// ---- B3 on its own: a shared private best round ------------------------------

test('a shared private best round sits in the middle of its green card', async () => {
  const plan = planOf('allPrivate', 'share')
  const beat = plan.beats.find((b) => b.id === 'best')
  expect(beat.data.course).toBeNull()
  expect(beat.data.date).toBeNull()
  expect(beat.data.card).toBeNull()
  const prep = await prepOf(plan)
  const L = prep.byBeat.best.L
  // the block from the eyebrow's top to the score's baseline, centred in y 84-554
  const top = L.eyebrow - 30 * 0.72
  expect(Math.abs((top + L.score) / 2 - (84 + 470 / 2))).toBeLessThanOrEqual(1)
  // the golfer's own film (course, date, nines) keeps its place
  const app = await prepOf(planOf('allPrivate', 'app'))
  expect(app.byBeat.best.L.eyebrow).toBeLessThan(L.eyebrow)
})

// Review of the share-safe rule, round 4: the share plan drops the Dogleg
// Score chip, which filled the 64 u between the scorecard's foot (490 u)
// and the green card's (554 u); the shared film showed that strip bare
// under the card, with 22 u over the eyebrow
test('a shared best round with its scorecard sits in the middle of its green card', async () => {
  const { BEST_CARD, bestLayout } = await import('./beats/best')
  for (const id of ['rich', 'thinHbh']) {
    const share = planOf(id, 'share')
    const beat = share.beats.find((b) => b.id === 'best')
    expect([id, beat.data.chip, beat.data.card.length]).toEqual([id, null, 2])
    const prep = await prepOf(share)
    const L = prep.byBeat.best.L
    const top = L.eyebrow - 30 * 0.72
    const foot = L.cardTop + 66 + 62
    // as much green over the eyebrow as under the scorecard, within a unit
    expect([id, Math.abs((top - BEST_CARD.y) - (BEST_CARD.y + BEST_CARD.h - foot)) <= 1]).toEqual([id, true])
    expect(top - BEST_CARD.y).toBeGreaterThan(40)
    // drawn there: the scorecard's OUT and IN, and its last score, at the
    // layout's rows; everything moved by the same amount
    const ctx = createRecordingCtx()
    BEATS.best.draw(ctx, beat.dur - 0.01, beat, prep)
    const at = (text) => calls(ctx, 'fillText').find(([t]) => String(t) === text)
    expect(at('OUT')[2]).toBeCloseTo(L.cardTop + 13, 6)
    expect(at('IN')[2]).toBeCloseTo(L.cardTop + 66 + 13, 6)
    expect(at(beat.data.eyebrow)[2]).toBeCloseTo(L.eyebrow, 6)
    const dy = L.cardTop - 362
    expect(L.eyebrow - 128).toBe(dy)
    expect(L.score - 282).toBe(dy)
    // the golfer's own film, with its chip, keeps its place
    const app = planOf(id, 'app')
    const appBeat = app.beats.find((b) => b.id === 'best')
    expect(appBeat.data.chip).toEqual(expect.any(String))
    expect(bestLayout(true, appBeat.data)).toEqual(expect.objectContaining({ eyebrow: 128, score: 282, cardTop: 362 }))
    const appPrep = await prepOf(app)
    expect(appPrep.byBeat.best.L.cardTop).toBe(362)
  }
  // a card's own blocks decide it, nothing else
  expect(bestLayout(true, { chip: null, card: [{}, {}] }).cardTop).toBe(383)
  expect(bestLayout(true, { chip: 'Dogleg Score 8.6', card: [{}, {}] }).cardTop).toBe(362)
})

test('a milestone tag on two lines ends above the to-par', async () => {
  const plan = planOf('rich')
  const beat = plan.beats.find((b) => b.id === 'best')
  // a wide sans (as when the display face doesn't load): the tag wraps
  const wide = { font: '10px x', measureText(s) { return { width: String(s).length * fontPx(this.font) * 0.62 } } }
  const prep = await prepOf(plan)
  prep.byBeat.best = BEATS.best.prepare(beat, { fonts: TEST_FONTS, measure: wide, layers: null, basemap: null, logo: null })
  expect(prep.byBeat.best.tag.lines).toHaveLength(2)
  const ctx = createRecordingCtx()
  BEATS.best.draw(ctx, 3, beat, prep)
  const drawn = textsWithFonts(ctx)
  const ys = calls(ctx, 'fillText')
  const lastTag = ys.filter(([text]) => prep.byBeat.best.tag.lines.includes(String(text))).map(([, , y]) => y)
  const toPar = ys.find(([text]) => String(text) === beat.data.toPar)
  expect(drawn.find((x) => x.text === beat.data.toPar).px).toBe(26)
  // the to-par's cap top is at least 12 u under the tag's last baseline
  expect(toPar[2] - 26 * 0.72 - Math.max(...lastTag)).toBeGreaterThanOrEqual(12)
})

// Verify round 2: with the system sans (Outfit not loaded) a greedy break
// left the number alone: "First time under" / "80"
test('a milestone tag on two lines keeps its number with its words', () => {
  const plan = planOf('rich')
  const beat = plan.beats.find((b) => b.id === 'best')
  // sans faces from narrow to wide: some wrap the tag
  const widthAt = (k) => ({ font: '10px x', measureText(s) { return { width: String(s).length * fontPx(this.font) * k } } })
  const tagged = { ...beat, data: { ...beat.data, tag: 'First time under 80' } }
  let seen = 0
  for (let k = 0.5; k <= 0.72; k += 0.01) {
    const p = BEATS.best.prepare(tagged, { fonts: TEST_FONTS, measure: widthAt(k), layers: null, basemap: null, logo: null })
    if (!p.tag || p.tag.lines.length < 2) continue
    seen += 1
    expect([k, p.tag.lines]).toEqual([k, ['First time', 'under 80']])
  }
  expect(seen).toBeGreaterThan(0)
  // the break whose longer line is the shortest
  const m = widthAt(0.5)
  expect(wrapBalanced(m, 'First time under 100', 80, { px: 15, family: 'x' }).lines).toEqual(['First time', 'under 100'])
  expect(wrapBalanced(m, 'Broke 90', 200, { px: 15, family: 'x' })).toEqual({ lines: ['Broke 90'], fits: true })
  expect(wrapBalanced(m, 'Personal best', 40, { px: 15, family: 'x' }).fits).toBe(false)
})

// ---- The scorecard's OUT / IN column -------------------------------------------
//
// Verify round 2: with ten equal 31.2 u columns the bold "OUT" (about 28.5 u
// at 13 u in Inter, a little more in SF Pro) ended 0.7 u inside the card's
// edge, at its rounded corner. Nine holes of 30.4 u and a 38.4 u OUT / IN
// column keep at least 3 u

test('the OUT / IN label keeps 3 u inside the card edge; a hole still holds a double circle', async () => {
  expect(9 * CARD_COL + TOTAL_COL).toBeCloseTo(COL_W, 6)
  const OUT_W = 30 // a bold sans "OUT" at 13 u, with a little to spare
  expect(colX(9) + OUT_W / 2).toBeLessThanOrEqual(X0 + COL_W - 3)
  // a double circle is 26.25 u across with its line, a double square 25.25 u
  expect(CARD_COL).toBeGreaterThanOrEqual(2 * (MARK.r2 + MARK.lw2 / 2) + 4)
  expect(colX(8) + CARD_COL / 2).toBeCloseTo(X0 + 9 * CARD_COL, 6)
  for (const id of ['thinHbh', 'rich']) {
    const plan = planOf(id)
    for (const beat of plan.beats.filter((b) => b.id === 'best' && b.data.card)) {
      const prep = await prepOf(plan)
      const ctx = createRecordingCtx()
      BEATS[beat.id].draw(ctx, beat.dur - 0.5, beat, prep)
      const label = calls(ctx, 'fillText').find(([text]) => text === 'OUT')
      expect([id, beat.id, Math.abs(label[1] - colX(9)) < 0.01]).toEqual([id, beat.id, true])
      // the shaded total band runs from the ninth hole's edge to the card's
      const band = calls(ctx, 'fillRect').find(([x, , w]) => Math.abs(x - (X0 + 9 * CARD_COL)) < 1e-6 && Math.abs(w - TOTAL_COL) < 1e-6)
      expect([id, beat.id, !!band]).toEqual([id, beat.id, true])
    }
  }
})

// ---- B5 with few clubs: the list in the middle of the frame ------------------

test('two or three clubs: bigger rows in the middle of the band, not at its top', async () => {
  const { ROWS_BOTTOM, ROWS_TOP, rowsLayout } = await import('./beats/courses')
  for (const n of [2, 3, 4]) {
    const L = rowsLayout(n)
    const first = L.top
    const last = L.top + (n - 1) * L.step + L.namePx + L.barDy + L.barH / 2 + 2
    // as much room over the list as under it, within a unit
    expect(Math.abs((first - ROWS_TOP) - (ROWS_BOTTOM - last))).toBeLessThanOrEqual(1)
  }
  expect(rowsLayout(2).namePx).toBe(20)
  // a long list still starts at the top of the band
  expect(rowsLayout(12).top - ROWS_TOP).toBeLessThanOrEqual(4)
  // twoClubs: its rows are drawn there
  const plan = planOf('twoClubs', 'share')
  const prep = await prepOf(plan)
  expect(prep.byBeat.courses.layout.top).toBeGreaterThan(ROWS_TOP + 60)
})

// ---- B7: the year never runs into the dog -------------------------------------

test('the end card\'s year steps down when the face that loaded is wider', async () => {
  const { YEAR_PX, YEAR_ROOM } = await import('./beats/end')
  const plan = planOf('typical', 'share')
  const beat = plan.beats.find((b) => b.id === 'end')
  const narrow = BEATS.end.prepare(beat, { fonts: TEST_FONTS, measure: createRecordingCtx(), layers: null, basemap: null, logo: null })
  expect(narrow.yearPx).toBe(YEAR_PX)
  // digits as wide as a heavy system sans's (about 0.66 em)
  const wide = { font: '10px x', measureText(s) { return { width: String(s).length * fontPx(this.font) * 0.66 } } }
  const fallback = BEATS.end.prepare(beat, { fonts: TEST_FONTS, measure: wide, layers: null, basemap: null, logo: null })
  expect(fallback.yearPx).toBeLessThan(YEAR_PX)
  expect(4 * fallback.yearPx * 0.66).toBeLessThanOrEqual(YEAR_ROOM)
})
