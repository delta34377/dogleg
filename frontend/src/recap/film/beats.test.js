// Per-beat strings at each beat's still time (instead of snapshots: the
// Playwright sheets cover the look, these pin down what is said).

import { DEFAULT_TOGGLES } from '../contracts'
import { formatCount } from '../format'
import { calls, createRecordingCtx, fontPx, installCanvasMock, texts, textsWithFonts } from '../__fixtures__/recordingCtx'
import { TEST_FONTS, planOf, prepOf } from '../__fixtures__/films'
import { drawFilm } from './drawFilm'
import { stillTime } from './timeline'
import { BEATS } from './beats'
import { MIN_RANGE, chartGeometry, segmentHitsBox } from './beats/handicap'
import { arcInBox, arcPoints } from './beats/map'
import { createLayerCache } from './layers'
import { UNIT_GAP, X0, countUp, countWidth } from './kit'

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
  expect(Object.keys(BEATS)).toEqual(['cover', 'shots', 'best', 'bestball', 'birdies', 'courses', 'map', 'handicap', 'end'])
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
  // circles only (88 is +16): no par totals next to OUT / IN
  expect(s.best).not.toContain('36')
  expect(s.birdies).toEqual(['HOLE 1 · PAPAGO', '1', 'birdie', '1', 'Birdie on the hardest hole at Papago', 'Par 4 · 412 yards', 'November', ...WM])
  expect(s.courses).toEqual(expect.arrayContaining(['Papago', 'In Arizona', '18 holes · 6,902 yards']))
  expect(s.end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '88', 'MY ROUND', '1', 'BIRDIE', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('typical', async () => {
  const s = await stills('typical')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My season in golf', '@alex_fairway'])
  expect(s.shots).toEqual(['968', 'shots', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', '11 rounds · 198 holes', ...WM])
  expect(s.best).toEqual(['Best round', '80', '+8', 'Raptor @ Grayhawk Golf Club', 'Sep 13', ...WM])
  expect(s.birdies).toEqual(['2', 'birdies', '1', 'Papago', 'May', '13', 'Ken McDonald', 'Jul', 'Birdie on the hardest hole at Papago', ...WM])
  expect(s.courses).toEqual(['4 courses', 'In Arizona', 'Papago', '4 rounds', 'Encanto', '3 rounds', 'Grayhawk', '2 rounds', 'Ken McDonald', '2 rounds', ...WM])
  expect(s.map).toEqual(['4 courses', 'Papago', 'Encanto', 'Grayhawk', 'Ken McDonald', 'Nov 15 · Papago', 'Farthest from Papago: Grayhawk, 16 miles', ...WM])
  expect(s.handicap).toEqual(['14.0', 'handicap index', 'MAY', 'NOV', '16.1', '14.0', 'Down 2.1 since May', ...WM])
  expect(s.end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', '80', 'BEST ROUND', '198', 'HOLES', '2', 'BIRDIES', '4', 'COURSES',
    '14.0', '↓2.1', 'HANDICAP', '968', 'SHOTS', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
})

test('typical in share with names off: no names, the date of the best round stays', async () => {
  const s = await stills('typical', 'share', { ...DEFAULT_TOGGLES, courseNames: false })
  expect(s.best).toEqual(['Best round', '80', '+8', 'Sep 13', ...WM])
  expect(s.birdies).toEqual(['2', 'birdies', '1', '13', 'Birdie on the hardest hole on the course', ...WM])
  expect(s.courses).toEqual(['4 courses', 'In Arizona', '4 rounds', '3 rounds', '2 rounds', '2 rounds', ...WM])
  expect(s.map).toEqual(['4 courses', ...WM])
})

test('rich', async () => {
  const s = await stills('rich')
  expect(s.cover).toEqual(['dogleg.io', '2026', 'My season, hole by hole', '@alex_fairway'])
  expect(s.shots.slice(0, 2)).toEqual(['2,659', 'shots'])
  expect(s.shots).toContain('40 rounds · 558 holes')
  expect(s.best.slice(0, 6)).toEqual(['Best round', '79', '+7', 'First time under 80', 'South Course @ Torrey Pines Golf Course', 'Apr 12'])
  expect(s.best).toEqual(expect.arrayContaining(['OUT', '36', '39', 'IN', '40', 'Dogleg Score 8.6 · Heater']))
  expect(s.bestball.slice(0, 4)).toEqual(['My best-ball card', '79', 'Papago Golf Club', 'My best score on every hole, from 3 rounds'])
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
  expect(share.map).toEqual(expect.arrayContaining(['4 courses', 'Papago', 'Starr Pass', 'Farthest apart:', 'Papago and Starr Pass, 101 miles']))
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

  test.each([['mapMixed', 'app'], ['mapMixed', 'share'], ['rich', 'app'], ['typical', 'share'], ['richPrivate', 'app']])('%s, %s: every border stroke is clipped to the box', async (id, audience) => {
    const plan = planOf(id, audience)
    const beat = plan.beats.find((b) => b.id === 'map')
    expect(beat).toBeTruthy()
    // the layer path (a cached offscreen canvas) and the direct path
    for (const layers of [createLayerCache(3), null]) {
      const prep = await prepOf(plan, { layers })
      const p = prep.byBeat.map
      expect(p.rings.length).toBeGreaterThan(0)
      // only rings that reach into the box are kept
      p.rings.forEach((ring) => {
        const xs = ring.map((q) => q[0])
        const ys = ring.map((q) => q[1])
        expect(Math.max(...xs) >= 24 && Math.min(...xs) <= 336 && Math.max(...ys) >= 180 && Math.min(...ys) <= 500).toBe(true)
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

  test('arcs bend to the side that keeps them in the box', async () => {
    for (const id of ['mapMixed', 'rich', 'typical', 'richPrivate', 'bestBall', 'twoClubs']) {
      const plan = planOf(id, 'app')
      if (!plan.beats.some((b) => b.id === 'map')) continue
      const prep = await prepOf(plan)
      prep.byBeat.map.arcs.flat().forEach(([x, y]) => {
        expect(x).toBeGreaterThanOrEqual(24)
        expect(x).toBeLessThanOrEqual(336)
        expect(y).toBeGreaterThanOrEqual(180)
        expect(y).toBeLessThanOrEqual(500)
      })
    }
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

test('the best-ball card, bestBall persona: app (4 rounds) vs share (3 public rounds)', async () => {
  const app = await stills('bestBall', 'app')
  const share = await stills('bestBall', 'share')
  expect(app.bestball.slice(0, 4)).toEqual(['My best-ball card', expect.any(String), 'Encanto Golf Course', 'My best score on every hole, from 4 rounds'])
  expect(share.bestball.slice(0, 4)).toEqual(['My best-ball card', expect.any(String), 'Encanto Golf Course', 'My best score on every hole, from 3 rounds'])
  expect(Number(share.bestball[1])).toBeGreaterThan(Number(app.bestball[1]))
})

test('lite beats', async () => {
  const s = await stills('v1Only')
  expect(s.shots).toEqual(['712', 'shots', 'MAR', 'APR', 'JUN', 'AUG', 'OCT', '8 rounds · 144 holes', ...WM])
  expect(s.best).toEqual(['Best round', '84', 'Papago Golf Club', 'Aug 16', ...WM])
  expect(s.birdies).toEqual(['3', 'birdies', ...WM])
  expect(s.courses).toEqual(['3 courses', ...WM])
  expect(s.handicap).toEqual(['16.4', 'handicap index', 'Down 1.8 since January', ...WM])
  expect((await stills('v1Up')).handicap).toEqual(['13.4', 'handicap index', 'From 12.3 in January', ...WM])
  expect((await stills('v1Bare')).end).toEqual(['dogleg.io', '2026', '@alex_fairway', 'So far in 2026', 'Make your own year in golf', 'www.dogleg.io/j/alex_fairway/r'])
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

// Instrument Serif's digits are proportional: a measuring ctx with widths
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

test('B2 counting up to 712 shots: "shots" always clears the number, never moves while counting', async () => {
  const plan = planOf('typical')
  const beat = plan.beats.find((b) => b.id === 'shots')
  beat.data = { ...beat.data, shots: 712, shotsText: '712' }
  const prep = await prepOf(plan)
  const measuring = proportionalCtx()
  prep.byBeat.shots = BEATS.shots.prepare(beat, { fonts: TEST_FONTS, measure: measuring, layers: null, basemap: null, logo: null })
  const heroW = (s) => { measuring.font = `96px ${TEST_FONTS.display}`; return measuring.measureText(s).width }
  const xs = new Set()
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
      if (String(e[1]) === beat.data.unit) unit = { x: e[2] }
    }
    if (!hero) continue
    counted += 1
    expect(unit).toBeTruthy()
    expect(hero.x).toBe(X0)
    expect(unit.x).toBeGreaterThanOrEqual(Math.round((X0 + heroW(hero.text) + UNIT_GAP) * 100) / 100 - 0.01)
    if (t < 4.4) xs.add(unit.x)
  }
  expect(counted).toBeGreaterThan(100)
  expect(xs.size).toBe(1)
})

// Verify round 2: on the end card (the poster, the MP4's last frame) each
// stat label sat 2.3 u over the next row's number and 7.7 u under its own,
// so "BEST ROUND" read as the label of the "2" below it. With the display
// serif's cap height (about 0.73 em: 24.7 u at 34 u) and 13 u caps (about
// 9 u high), every label must have clearly more air under it than over it.
// Verify round 3: the counts started at 1 under a plural unit ("1 shots")
test('countUp: nothing, then 10 or more, then the total', () => {
  expect(countUp(712, 0)).toBe(0)
  expect(countUp(712, 0.001)).toBe(0)
  expect(countUp(712, 0.0015)).toBe(10)
  expect(countUp(712, 0.5)).toBe(356)
  expect(countUp(712, 1)).toBe(712)
  expect(countUp(7, 0.2)).toBe(7)
})

test.each(['typical', 'rich', 'parsOnly'])('%s: no count on its way up shows 1 to 9 under a plural unit', async (id) => {
  const plan = planOf(id)
  const prep = await prepOf(plan)
  for (const beat of plan.beats.filter((b) => ['shots', 'birdies'].includes(b.id))) {
    const total = beat.id === 'shots' ? beat.data.shots : beat.data.n ?? beat.data.p
    if (!(total >= 10)) continue
    for (let t = 0; t <= beat.dur; t += 1 / 30) {
      const ctx = createRecordingCtx()
      BEATS[beat.id].draw(ctx, t, beat, prep)
      const heroes = textsWithFonts(ctx).filter((x) => x.px === 96).map((x) => Number(x.text.replace(/,/g, '')))
      heroes.forEach((v) => expect([beat.id, t, v >= 10]).toEqual([beat.id, t, true]))
    }
  }
})

describe('end card: every stat label reads with its own number', () => {
  const NUM_CAP = 24.7
  const LABEL_CAP = 9
  test.each(['typical', 'rich', 'thinHbh', 'thinTotal', 'backfill', 'upIndex', 'twoClubs', 'big', 'v1Only'])('%s', async (id) => {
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
    const cells = end.data.cells
    expect(cells.length).toBeGreaterThan(0)
    const cellX = (c) => (c.col === 0 ? 24 : 186)
    const capOf = (c) => (NUM_CAP / 34) * c.px
    const gaps = []
    for (const c of cells) {
      const num = items.find((i) => i.text === c.value && i.px === c.px && i.x === cellX(c))
      const label = items.find((i) => i.text === c.label && i.px === 13 && i.x === cellX(c))
      expect({ cell: c.label, num: !!num, label: !!label }).toEqual({ cell: c.label, num: true, label: true })
      const above = (label.y - LABEL_CAP) - num.y
      expect(above).toBeGreaterThanOrEqual(6)
      const below = cells.find((n) => n.col === c.col && n.row === c.row + 1)
      if (below) gaps.push({ cell: c.label, above, below: (below.baseline - capOf(below)) - label.y })
    }
    // more air under each label (to the next number) than over it (to its own)
    expect(gaps.filter((g) => g.below < 10 || g.below <= g.above + 3)).toEqual([])
    // 14 u of air between the header and the first row of numbers
    const headerY = Math.max(...items.filter((i) => i.text === end.data.soFar || i.text === end.data.handle).map((i) => i.y))
    expect((cells[0].baseline - capOf(cells[0])) - headerY).toBeGreaterThanOrEqual(13.5)
    // a one-round film: its one number big (64 u)
    expect(cells.length === 1 ? cells[0].px : 34).toBe(cells.length === 1 ? 64 : cells[0].px)
    // The season print starts under the last label; the link box under the print
    const lastLabelY = Math.max(...cells.map((c) => c.baseline + c.labelDy))
    expect(end.data.print.top).toBeGreaterThanOrEqual(lastLabelY + 10)
    expect(end.data.print.bottom).toBeLessThanOrEqual(482)
  })
})
