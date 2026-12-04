import { BIRDIE_PACE, birdieTiming, cardBlocks, chartXs, noteFor, notInVideo, planFilm } from './plan'
import { forAudience } from './audience'
import { BEAT_DURATIONS, BEAT_ORDER, CAPS, DEFAULT_TOGGLES, MAP_MAX_DUR, SETTLE_MARGIN, XF } from './contracts'
import { PERSONA_IDS, YEAR, buildPersona } from './__fixtures__/personas'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap } from './normalizeWrap'
import { buildFilmData } from './derive'
import { ALL_TOGGLES, audienceFilm, filmOf, planOf } from './__fixtures__/films'
import { MIN_ARC, PLACE_MILES, TOUR, haversineMiles, toScreen, tourGeometry } from './mapTour'

const MIN_ZOOM_SEEN = 3

const shape = (plan) => plan.beats.map((b) => `${b.id}(${b.variant})`).join(' ')
const ids = (plan) => plan.beats.map((b) => b.id)
const OFF = (k) => ({ ...DEFAULT_TOGGLES, [k]: false })
const cellsOf = (plan) => plan.beats.find((b) => b.id === 'end').data.cells.map((c) => c.label)

const EXPECTED = {
  thinTotal: ['cover(default) best(nocard) courses(one) end(default)', 16.75],
  thinHbh: ['cover(default) best(card) birdies(one) courses(one) end(default)', 26.1],
  backfill: ['cover(default) shots(rounds) best(nocard) courses(one) end(default)', 22.9],
  twoClubs: ['cover(default) shots(months) best(nocard) courses(tiles) map(regional) handicap(first) end(default)', 35.2],
  // (no 1 January index: a first handicap, with no chart, in the share film)
  typical: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85,
    'cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(first) end(default)', 41.35],
  noUsername: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85,
    'cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(first) end(default)', 41.35],
  upIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(up) end(default)', 42.85],
  lateRise: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85],
  steadyIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(steady) end(default)', 41.35],
  rich: ['cover(default) shots(months) best(card) birdies(grid) courses(tiles) map(national) handicap(down) end(default)', 48.35],
  // (founder feedback round 1: a season of trips; the map's camera visits two groups of courses)
  roadTrip: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(national) handicap(down) end(default)', 46.45],
  v1Bare: ['cover(default) end(default)', 7.45],
}

describe('planFilm: the expected plans', () => {
  test.each(Object.keys(EXPECTED))('%s, both audiences (default switches)', (id) => {
    const [beats, total, shareBeats = beats, shareTotal = total] = EXPECTED[id]
    for (const audience of ['app', 'share']) {
      const plan = planOf(id, audience)
      expect(shape(plan)).toBe(audience === 'share' ? shareBeats : beats)
      expect(plan.total).toBeCloseTo(audience === 'share' ? shareTotal : total, 2)
      expect(plan.audience).toBe(audience)
    }
  })

  test('typical in share with names and map off', () => {
    const plan = planOf('typical', 'share', { courseNames: false, map: false, handicap: true })
    expect(shape(plan)).toBe('cover(default) shots(months) best(nocard) birdies(few) courses(tiles) handicap(first) end(default)')
    expect(plan.total).toBeCloseTo(33.7, 2)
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

// Founder, 2026-12-04: "the best scorecard should do something showing
// birdies and bogeys". Golf's marks on every hole with a par, whatever the
// round's score; the big to-par and the par totals still stop at +9 (no
// way to work out a hidden to-par from them), and a private best round in
// the shared film still has no card at all
describe("the best round's scorecard marks", () => {
  const notesOf = (card) => card.flatMap((bl) => bl.holes.map((h) => h.note))
  const bestOf = (id, audience = 'app', toggles) => planOf(id, audience, toggles).beats.find((b) => b.id === 'best')

  test('noteFor: circle, double circle, square, double square; nothing for a par, a missing par or score, or notation none', () => {
    expect([3, 2, 1, 4, 5, 6, 9].map((v) => noteFor(v, 4, 'marks'))).toEqual(['circle', 'double-circle', 'double-circle', null, 'square', 'double-square', 'double-square'])
    expect(noteFor(5, null, 'marks')).toBeNull()
    expect(noteFor(null, 4, 'marks')).toBeNull()
    expect(noteFor(5, 4, 'none')).toBeNull()
    expect(noteFor(3, 4, 'none')).toBeNull()
    // (the old names draw nothing: a stale film can't draw half the marks)
    expect(noteFor(5, 4, 'full')).toBeNull()
    expect(noteFor(3, 4, 'circles')).toBeNull()
  })

  test('cardBlocks: the same marks with or without the par totals', () => {
    const pars = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]
    const scores = pars.map((p, i) => p + [1, 2, 0, -1, -2, 1, 0, 3, 0][i % 9])
    const hidden = cardBlocks(scores, pars, { notation: 'marks' })
    expect(hidden.blocks[0].holes.map((h) => h.note)).toEqual(['square', 'double-square', null, 'circle', 'double-circle', 'square', null, 'double-square', null])
    expect(hidden.blocks.map((b) => b.parTotal)).toEqual([null, null])
    const shown = cardBlocks(scores, pars, { notation: 'marks', parTotals: true })
    expect(shown.blocks.map((b) => b.parTotal)).toEqual(['36', '36'])
    expect(notesOf(shown.blocks)).toEqual(notesOf(hidden.blocks))
    expect(notesOf(cardBlocks(scores, pars, { notation: 'none', parTotals: true }).blocks).every((n) => n === null)).toBe(true)
    // (no options: no marks, no par totals)
    expect(notesOf(cardBlocks(scores, pars).blocks).every((n) => n === null)).toBe(true)
  })

  test('a best round past +9 (thinHbh, 88 on par 72): its birdie circled, its bogeys squared, no to-par, no par totals', () => {
    for (const audience of ['app', 'share']) {
      const b = bestOf('thinHbh', audience)
      expect([audience, b.variant, b.data.toPar]).toEqual([audience, 'card', null])
      const notes = notesOf(b.data.card)
      expect(notes).toContain('circle')
      expect(notes.filter((n) => n === 'square' || n === 'double-square').length).toBeGreaterThanOrEqual(10)
      expect(b.data.card.map((bl) => bl.parTotal)).toEqual([null, null])
      expect(b.facts.some((f) => f.startsWith('topar:'))).toBe(false)
    }
  })

  test('within +9 (rich, 79 on par 72): the to-par, the par totals and the same marks', () => {
    for (const audience of ['app', 'share']) {
      const b = bestOf('rich', audience)
      expect(b.data.toPar).toBe('+7')
      expect(b.data.card.every((bl) => /^\d+$/.test(bl.parTotal))).toBe(true)
      expect(notesOf(b.data.card)).toEqual(expect.arrayContaining(['square']))
    }
  })

  test("a public best round's card is the same in the video as in the app, marks and all; a private one's has no card there", () => {
    for (const id of ['thinHbh', 'rich', 'nineTwice']) {
      const app = bestOf(id)
      const share = bestOf(id, 'share')
      if (!app.data.card) continue
      expect([id, share.data.card]).toEqual([id, app.data.card])
    }
    // with course names off too (the marks have nothing to do with names)
    expect(bestOf('thinHbh', 'share', OFF('courseNames')).data.card).toEqual(bestOf('thinHbh').data.card)
    expect(bestOf('allPrivate', 'share').data.card).toBeNull()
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
      expect(cell('homeCourse', audience)).toEqual(expect.objectContaining({ label: 'BIRDIES & EAGLES', value: '5' }))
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
  // for only 0.3-0.4 s before the grid faded. Founder feedback round 1: the
  // cells still landed 6 a second (a whole grid in 2.4 s) and the grid held
  // 1.8 s
  test('the birdie cells land at most about 3 a second at first, and the finished grid holds 3 s', () => {
    for (let cells = 2; cells <= 20; cells++) {
      const t = birdieTiming(cells)
      // the first six cells (or all of a short layout) at most 3 a second
      for (let k = 1; k < Math.min(cells, 6); k++) expect(t.starts[k] - t.starts[k - 1]).toBeGreaterThanOrEqual(1 / 3 - 1e-9)
      // later cells never land faster than 6 a second, and they never slow down
      for (let k = 1; k < cells; k++) expect(t.starts[k] - t.starts[k - 1]).toBeGreaterThanOrEqual(1 / 6)
      for (let k = 2; k < cells; k++) expect(t.starts[k] - t.starts[k - 1]).toBeLessThanOrEqual(t.starts[k - 1] - t.starts[k - 2] + 0.002)
      // the finished grid and its line: fully in, then at least 3 s before the cross-fade
      expect(t.dur - XF - (t.lineAt + 0.4)).toBeGreaterThanOrEqual(3.0 - 1e-9)
      expect(t.settle).toBeLessThanOrEqual(t.dur - SETTLE_MARGIN)
      // a 20-cell grid still settles inside the longest birdies beat
      expect(t.dur).toBeLessThanOrEqual(cells <= 6 ? BEAT_DURATIONS.birdies.few : BEAT_DURATIONS.birdies.grid)
    }
    expect(birdieTiming(14).starts.slice(0, 3)).toEqual([BIRDIE_PACE.first, 0.94, 1.28])
    for (const id of ['rich', 'richPrivate']) {
      const b = planOf(id).beats.find((x) => x.id === 'birdies')
      expect(b.variant).toBe('grid')
      expect(b.dur).toBe(9.5)
      expect(b.data.line).toBe('Hole in one')
      expect(b.dur - XF - (birdieTiming(b.data.cells.length).lineAt + 0.4)).toBeGreaterThanOrEqual(3.0)
    }
  })

  // Founder feedback round 1: "the birdies card goes too quickly". It
  // holds, finished, before the cross-fade (the best-ball card, which held
  // 3.6 s, is gone: founder, 2026-12-04)
  test.each(PERSONA_IDS)('%s: every birdies layout holds 3 s, fully drawn; no best-ball card', (id) => {
    for (const audience of ['app', 'share']) {
      const beats = planOf(id, audience).beats
      expect(ids({ beats })).not.toContain('bestball')
      beats.filter((b) => b.id === 'birdies').forEach((b) => expect([b.variant, b.dur - XF - b.settle >= 3.0 - 1e-9]).toEqual([b.variant, true]))
    }
  })

  // Final pass round 3: with more than 20 under-par holes the grid draws 19
  // cells and '+N more'; a hole of the year after the 19th (a late ace) went
  // into '+N more' while the line under the grid still described it
  test('the hole of the year is always one of the drawn cells, marked once', () => {
    const gridOf = (specials, aud) => {
      const p = buildPersona('50000001', specials.map((sp, k) => ({
        c: 'papago', on: `${YEAR}-${String(3 + Math.floor(k / 2)).padStart(2, '0')}-${k % 2 ? '20' : '06'}`, score: 86, hbh: true, specials: sp,
      })), { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
      return planFilm(forAudience(film, aud), { audience: aud }).beats.find((b) => b.id === 'birdies')
    }
    const three = { 1: 3, 2: 3, 5: 3 }
    // 9 rounds of 3 birdies, then 2 birdies and an ace on the 3rd: 30 holes, the ace last
    const late = [...Array(9).fill(three), { 1: 3, 2: 3, 3: 1 }]
    // the same with the ace in the first round
    const early = [{ 1: 3, 2: 3, 3: 1 }, ...Array(9).fill(three)]
    for (const aud of ['app', 'share']) {
      for (const [specs, at] of [[late, 18], [early, 2]]) {
        const b = gridOf(specs, aud)
        expect(b.variant).toBe('grid')
        expect(b.data.n).toBe(30)
        expect(b.data.line).toBe('Hole in one')
        expect(b.data.cells).toHaveLength(20)
        expect(b.data.cells[19]).toEqual({ more: '+11 more' })
        const heroes = b.data.cells.map((c, i) => (c.hero ? i : -1)).filter((i) => i >= 0)
        expect([aud, heroes]).toEqual([aud, [at]])
        expect(b.data.cells[at]).toEqual(expect.objectContaining({ kind: 'ace', hole: '3' }))
        // the cells drawn are the facts (19, the ace among them)
        expect(b.facts.filter((f) => f.startsWith('hole:'))).toHaveLength(19)
      }
    }
  })

  // Final pass round 3: a private round's birdies show by hole number only
  // (Privacy 3.6), so a private hole of the year never prints its par
  test('shared, a private hole of the year says what it was, never its par', () => {
    const birdiesOf = (specials, aud, more = []) => {
      const p = buildPersona('50000002', [
        { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
        { c: 'grayhawk', on: `${YEAR}-04-08`, score: 94 },
        { c: 'kierlandIA', on: `${YEAR}-05-10`, score: 90, hbh: true, specials, private: true },
        ...more,
      ], { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
      return planFilm(forAudience(film, aud), { audience: aud }).beats.find((b) => b.id === 'birdies')
    }
    const birdie = birdiesOf({ 5: 3 }, 'share')
    // (one hole: "1 birdie" says what it was, with no line under it; final
    // pass round 4: it read "1 birdie ... Birdie")
    expect(birdie.data).toEqual(expect.objectContaining({ label: 'HOLE 5', unit: 'birdie', line1: null, line2: null, line3: null }))
    expect(birdie.caption).toBe('1 birdie.')
    expect(birdiesOf({ 7: 1 }, 'share').data).toEqual(expect.objectContaining({ label: 'HOLE 7', unit: 'hole in one', line1: null, line2: null }))
    // the golfer's own film keeps it all
    expect(birdiesOf({ 5: 3 }, 'app').data).toEqual(expect.objectContaining({ label: 'HOLE 5 · KIERLAND', line1: 'Birdie on a 407-yard par 4', line3: 'May' }))
    // a grid whose hole of the year is private: its line too
    const grid = birdiesOf({ 2: 2, 5: 3, 9: 3 }, 'share', [{ c: 'papago', on: `${YEAR}-06-01`, score: 88, hbh: true, specials: { 1: 3, 3: 2 } }])
    expect(grid.data.line).toBe('Eagle')
    expect(grid.data.cells.find((c) => c.hero)).toEqual(expect.objectContaining({ hole: '2', private: true, club: null, month: null }))
    // Final pass round 5: a private birdie in a year of birdies only: no
    // "Birdie" under "2 birdies" (the caption read "2 birdies. Birdie."),
    // in the few and the grid layouts; the golfer's own film keeps its line
    const few = birdiesOf({ 5: 3, 9: 3 }, 'share')
    expect(few.variant).toBe('few')
    expect(few.data).toEqual(expect.objectContaining({ unit: 'birdies', line: null, yardsSuffix: null }))
    expect(few.caption).toBe('2 birdies.')
    expect(few.facts.some((f) => f.startsWith('holeline:'))).toBe(false)
    const many = birdiesOf({ 1: 3, 2: 3, 5: 3, 6: 3, 9: 3, 10: 3, 11: 3 }, 'share')
    expect(many.variant).toBe('grid')
    expect(many.data.line).toBeNull()
    expect(many.caption).toBe('7 birdies.')
    expect(birdiesOf({ 5: 3, 9: 3 }, 'app').data.line).toMatch(/^Birdie on /)
    expect(birdiesOf({ 5: 3, 9: 3 }, 'app').caption).toMatch(/^2 birdies\. Birdie on /)
    // ...while "Eagle" in a year of eagles still says which one it was
    const eagles = birdiesOf({ 4: 3, 8: 3 }, 'share')
    expect(eagles.data).toEqual(expect.objectContaining({ unit: 'eagles', line: 'Eagle' }))
    expect(eagles.caption).toBe('2 eagles. Eagle.')
  })

  // Final pass round 3: a club's name over ROUND 4 read oddly
  test('shared pars rows: ROUND n on every row when one of them is a private round', () => {
    const p = buildPersona('50000003', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 80, hbh: true },
      { c: 'grayhawk', on: `${YEAR}-04-08`, score: 82, hbh: true },
      { c: 'encanto', on: `${YEAR}-05-10`, score: 81, hbh: true, private: true },
    ], { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
    const raw = JSON.parse(JSON.stringify(p.raw))
    const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
    const rows = (aud) => planFilm(forAudience(film, aud), { audience: aud }).beats.find((b) => b.id === 'birdies').data.rows.map((r) => r.label)
    expect(rows('app')).toEqual(['Papago', 'Grayhawk', 'Encanto'])
    expect(rows('share')).toEqual(['ROUND 1', 'ROUND 2', 'ROUND 3'])
    // without a private row, the names stay
    const pub = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: { ...normalizeWrap(raw.wrap), rounds: normalizeWrap(raw.wrap).rounds.slice(0, 2) }, username: p.username, today: p.today })
    expect(planFilm(forAudience(pub, 'share'), { audience: 'share' }).beats.find((b) => b.id === 'birdies').data.rows.map((r) => r.label))
      .toEqual(['Papago', 'Grayhawk'])
  })

  test('typical cells, and the handicap cell follows the beat', () => {
    expect(cellsOf(planOf('typical'))).toEqual(['BEST ROUND', 'HOLES', 'BIRDIES', 'COURSES', 'HANDICAP', 'SHOTS'])
    const down = planOf('typical').beats.find((b) => b.id === 'end').data.cells.find((c) => c.label === 'HANDICAP')
    expect(down).toEqual(expect.objectContaining({ value: '14.0', extra: '↓2.1' }))
    const up = planOf('upIndex').beats.find((b) => b.id === 'end').data.cells.find((c) => c.label === 'HANDICAP')
    expect(up).toEqual(expect.objectContaining({ value: '13.4', extra: null }))
    // (a first index too: HANDICAP with no arrow, never FIRST HANDICAP;
    // final pass round 5)
    expect(cellsOf(planOf('twoClubs'))).toContain('HANDICAP')
    expect(cellsOf(planOf('twoClubs'))).not.toContain('FIRST HANDICAP')
    expect(planOf('twoClubs').beats.find((b) => b.id === 'end').data.cells.find((c) => c.label === 'HANDICAP').extra).toBeNull()
    expect(cellsOf(planOf('typical', 'share'))).toContain('HANDICAP')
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

  test('map and handicap facts', () => {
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
    // (never "My season, hole by hole": a one-word change from another golf
    // app's opening line)
    expect(cap('rich', 'cover')).toBe('2026. My season in golf, by @alex_fairway.')
    expect(cap('typical', 'shots')).toBe('968 shots: 11 rounds, 198 holes.')
    expect(cap('typical', 'best')).toBe('Best round: 80, +8 to par at Raptor @ Grayhawk Golf Club on September 13.')
    expect(cap('rich', 'best')).toBe('Best round: 79, +7 to par (First time under 80) at South Course @ Torrey Pines Golf Course on April 12.')
    expect(cap('allPrivate', 'best', 'share')).toBe('Best round: 87 (Broke 90).')
    expect(cap('typical', 'best', 'share', OFF('courseNames'))).toBe('Best round: 80, +8 to par on September 13.')
  })

  test('handicap, all four', () => {
    expect(cap('typical', 'handicap')).toBe('Handicap index 14.0, down 2.1 since May.')
    expect(cap('upIndex', 'handicap')).toBe('Handicap index 13.4, from 12.0 in January.')
    expect(cap('twoClubs', 'handicap')).toBe('My Dogleg handicap: 22.6.')
    // (the shared first handicap of a golfer with no 1 January index)
    expect(cap('typical', 'handicap', 'share')).toBe('My Dogleg handicap: 14.0.')
    expect(cap('steadyIndex', 'handicap')).toBe('Handicap index 14.0, steady all season.')
  })

  test('map', () => {
    expect(cap('typical', 'map')).toBe('A map of my courses in Arizona. Farthest from Papago: Grayhawk, 16 miles.')
    expect(cap('typical', 'map', 'share', OFF('courseNames'))).toBe('A map of my courses in Arizona.')
    expect(cap('rich', 'map')).toBe('A map of my courses across 3 states. Farthest from Kierland: Winter Park, 1,835 miles.')
    // shared: no club is the centre of the map (that reads as "home")
    // (the share-safe rule: the states of the clubs with public rounds, which
    // are all the shared film counts; the private-only club in California
    // isn't one)
    expect(cap('mapMixed', 'map', 'share')).toBe('A map of my courses in Arizona. Farthest apart: Papago and Starr Pass, 101 miles.')
    expect(cap('typical', 'map', 'share')).toBe('A map of my courses in Arizona. Farthest apart: Grayhawk and Ken McDonald, 22 miles.')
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
  // Review of the share-safe rule, round 1: B2's line ("8 rounds in 5
  // months", fully in from 4.9 s) reads as long whether the best round's
  // wipe follows (it holds B2 until WIPE into B3) or another part does (the
  // lite film's share goes on to the handicap: B2 runs WIPE longer)
  test('the shots part\'s line is fully in for 1.75 s, whatever comes next', () => {
    const { beatsAt } = require('./film/timeline')
    const fullFor = (plan) => {
      const shots = plan.beats.find((b) => b.id === 'shots')
      let n = 0
      for (let t = shots.start + 4.9; t < shots.start + shots.dur + 1; t += 0.01) {
        const on = beatsAt(plan, t).find((x) => x.beat.id === 'shots')
        if (on && on.alpha >= 0.999) n += 1
      }
      return Math.round(n) / 100
    }
    for (const [id, audience, next, dur] of [['v1Only', 'app', 'best', 6.5], ['v1Only', 'share', 'handicap', 7.0], ['big', 'share', 'handicap', 7.0], ['typical', 'share', 'best', 6.5]]) {
      const plan = planOf(id, audience)
      const i = plan.beats.findIndex((b) => b.id === 'shots')
      expect([id, audience, plan.beats[i + 1].id, plan.beats[i].dur]).toEqual([id, audience, next, dur])
      expect(fullFor(plan)).toBeGreaterThanOrEqual(1.74)
      expect(fullFor(plan)).toBeLessThanOrEqual(1.77)
    }
  })

  test('exclude removes a beat and re-times the rest', () => {
    const full = planOf('typical')
    const plan = planFilm(forAudience(filmOf('typical'), 'app'), { audience: 'app', exclude: ['birdies'] })
    expect(ids(plan)).toEqual(['cover', 'shots', 'best', 'courses', 'map', 'handicap', 'end'])
    expect(plan.total).toBeCloseTo(full.total - full.beats.find((b) => b.id === 'birdies').dur + XF, 6)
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

  // Founder feedback round 1: the slower birdies and the map's camera made
  // the longest plan longer; the caps went from 55 s to 60 s (every story's
  // limit), so nothing a film had before is dropped. Founder, 2026-12-04: no
  // best-ball card (8.0 s), so the longest plan, with the photos page's nine
  // photos, is 57.35 s: the page never has to make room
  test('caps are 60 s, the longest possible plan fits with nine photos, and no real plan drops a beat', () => {
    expect(CAPS).toEqual({ share: 60, app: 60 })
    expect(BEAT_ORDER).not.toContain('bestball')
    const longest = Math.max(...Object.values(BEAT_DURATIONS.cover)) + Math.max(...Object.values(BEAT_DURATIONS.shots))
      + Math.max(...Object.values(BEAT_DURATIONS.best))
      + Math.max(...Object.values(BEAT_DURATIONS.birdies)) + Math.max(...Object.values(BEAT_DURATIONS.courses))
      + MAP_MAX_DUR + Math.max(...Object.values(BEAT_DURATIONS.handicap)) + BEAT_DURATIONS.end.default - 7 * XF
    expect(longest).toBeCloseTo(51.85, 6)
    const withPhotos = longest + BEAT_DURATIONS.photos.pile - XF
    expect(withPhotos).toBeCloseTo(57.35, 6)
    expect(withPhotos).toBeLessThanOrEqual(Math.min(CAPS.app, CAPS.share))
    jest.isolateModules(() => {
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAPS: Object.freeze({ share: Infinity, app: Infinity }) }))
      const { planFilm: uncapped } = require('./plan')
      for (const id of PERSONA_IDS) {
        for (const audience of ['app', 'share']) {
          const plan = planOf(id, audience)
          expect(plan.total).toBeLessThanOrEqual(CAPS[audience])
          const all = uncapped(audienceFilm(id, audience), { audience })
          expect([id, audience, ids(plan)]).toEqual([id, audience, ids(all)])
        }
      }
    })
    jest.dontMock('./contracts')
  })

  test('over a cap, beats drop in DROP_ORDER (synthetic caps)', () => {
    jest.isolateModules(() => {
      // (rich is 48.35 s: 40.7 s without the map, 35.55 s without the handicap too)
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAPS: Object.freeze({ share: 40, app: 45 }) }))
      const { planFilm: plan45 } = require('./plan')
      const app = plan45(forAudience(filmOf('rich'), 'app'), { audience: 'app' })
      expect(ids(app)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'handicap', 'end'])
      expect(app.total).toBeLessThanOrEqual(45)
      const share = plan45(forAudience(filmOf('rich'), 'share', DEFAULT_TOGGLES), { audience: 'share' })
      expect(ids(share)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'end'])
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
    // the courses tiles show the private-only club's tile in the app too,
    // and the app's end card counts it (4 courses; the video's 3)
    expect(notInVideo(app, share)).toEqual(new Set(['courses', 'map', 'end']))
  })

  test('lateRise with the handicap switch off', () => {
    // (the end card has no HANDICAP cell then: final pass round 5)
    const set = notInVideo(planOf('lateRise'), planOf('lateRise', 'share', OFF('handicap')))
    expect(set).toEqual(new Set(['handicap', 'end']))
    expect(notInVideo(planOf('lateRise'), planOf('lateRise', 'share', OFF('map')))).toEqual(new Set(['map']))
    expect(notInVideo(planOf('lateRise'), planOf('lateRise', 'share'))).toEqual(new Set())
  })

  // Final pass round 4: the shared handicap beat can say something else
  // than the golfer's own (no 1 January index: a first handicap there), and
  // the app film says so. Final pass round 5: the end card too ("HANDICAP
  // 14.0 ↓2.1" in the app, "HANDICAP 14.0" shared)
  test('a handicap beat that says something else in the video', () => {
    const app = planOf('typical')
    const share = planOf('typical', 'share')
    const a = app.beats.find((b) => b.id === 'handicap')
    const b = share.beats.find((x) => x.id === 'handicap')
    expect([a.variant, a.data.line]).toEqual(['down', 'Down 2.1 since May'])
    expect([b.variant, b.data.line, b.data.chart]).toEqual(['first', null, null])
    expect(notInVideo(app, share)).toEqual(new Set(['handicap', 'end']))
    expect(notInVideo(app, planOf('typical', 'share', OFF('map')))).toEqual(new Set(['map', 'handicap', 'end']))
    // the same kind, line and labels on a coarser chart: no chip
    const up = planOf('upIndex')
    const upShare = planOf('upIndex', 'share')
    expect(upShare.beats.find((x) => x.id === 'handicap').data.chart.points.length)
      .toBeLessThanOrEqual(up.beats.find((x) => x.id === 'handicap').data.chart.points.length)
    expect(notInVideo(up, upShare)).toEqual(new Set())
    // The shared film has no "Low" (final pass round 5): left out, as the
    // chart's other points are, it is no chip on its own...
    expect(up.beats.find((x) => x.id === 'handicap').data.chart.lowLabel).toBe('Low 11.6')
    expect(upShare.beats.find((x) => x.id === 'handicap').data.chart.lowLabel).toBeNull()
    // ...but a shared beat that states something else still is one
    const says = (edit) => {
      const s = JSON.parse(JSON.stringify(upShare))
      edit(s.beats.find((x) => x.id === 'handicap'))
      return notInVideo(up, s).has('handicap')
    }
    expect(says(() => {})).toBe(false)
    expect(says((h) => { h.variant = 'first' })).toBe(true)
    expect(says((h) => { h.data.big = '13.5' })).toBe(true)
    expect(says((h) => { h.data.line = 'From 12.5 in January' })).toBe(true)
    expect(says((h) => { h.data.chart.startLabel = '12.5' })).toBe(true)
    expect(says((h) => { h.data.chart.endLabel = '13.5' })).toBe(true)
    expect(says((h) => { h.data.chart.firstMonth = 'FEB' })).toBe(true)
    expect(says((h) => { h.data.chart.lastMonth = 'DEC' })).toBe(true)
    expect(says((h) => { h.data.chart.lowLabel = 'Low 11.0' })).toBe(false)
  })

  // Final pass round 5: the end card is in both films; the chip only when
  // its cells say something else
  test('an end card that says something else in the video', () => {
    const endOf = (p) => p.beats.find((b) => b.id === 'end').data.cells.map((c) => [c.label, c.value, c.extra])
    expect(endOf(planOf('typical'))).toContainEqual(['HANDICAP', '14.0', '↓2.1'])
    expect(endOf(planOf('typical', 'share'))).toContainEqual(['HANDICAP', '14.0', null])
    // every persona with its default switches: the chip exactly where a cell
    // differs: typical's no-1-January "↓2.1" (and its copy), and since the
    // share-safe rule the COURSES cell of a year with a private-only club
    // (the video counts the clubs with public rounds; none in a lite film),
    // a year of more than 150 rounds (big: the lite film's numbers) and a
    // lite film whose best round comes from best_dogleg_round (v1NoBest)
    const flagged = PERSONA_IDS.filter((id) => notInVideo(planOf(id), planOf(id, 'share')).has('end'))
    expect(flagged).toEqual(['typical', 'noUsername', 'richPrivate', 'mapMixed', 'allPrivate', 'big', 'v1Only', 'v1NoBest', 'v1Up'])
    for (const id of PERSONA_IDS) {
      const same = JSON.stringify(endOf(planOf(id))) === JSON.stringify(endOf(planOf(id, 'share')))
      expect([id, notInVideo(planOf(id), planOf(id, 'share')).has('end')]).toEqual([id, !same])
    }
    // the share order of the rounds (private rounds as tallies) is no chip
    // on its own: the end card draws no round (it had a season print); its
    // only difference is the COURSES cell
    const cellsBut = (p) => endOf(p).filter((c) => c[0] !== 'COURSES')
    expect(cellsBut(planOf('richPrivate', 'share'))).toEqual(cellsBut(planOf('richPrivate')))
    expect(endOf(planOf('richPrivate'))).toContainEqual(['COURSES', '10', null])
    expect(endOf(planOf('richPrivate', 'share'))).toContainEqual(['COURSES', '9', null])
    // a value or the small change that differs is one
    const edited = (edit) => {
      const s = JSON.parse(JSON.stringify(planOf('upIndex', 'share')))
      edit(s.beats.find((b) => b.id === 'end').data.cells)
      return notInVideo(planOf('upIndex'), s).has('end')
    }
    expect(edited(() => {})).toBe(false)
    expect(edited((cells) => { cells.find((c) => c.label === 'HANDICAP').value = '13.5' })).toBe(true)
    expect(edited((cells) => { cells.find((c) => c.label === 'HANDICAP').extra = '↓0.1' })).toBe(true)
    expect(edited((cells) => { cells.pop() })).toBe(true)
  })

  // Review of the share-safe rule, round 0: the lite film's share (and a
  // year of more than 150 rounds, which shares it) has no best round part
  // at all (v1's best round is the lowest counting 18, and whether a
  // private round counts moves with its course); the golfer's film says
  // so on its own best round part. Its date counts too: a public best
  // round keeps it in every share
  test('a best round the video leaves out, or shows without its date', () => {
    for (const id of ['v1Only', 'v1Up', 'big']) {
      expect([id, ids(planOf(id)).includes('best'), ids(planOf(id, 'share')).includes('best'), notInVideo(planOf(id), planOf(id, 'share')).has('best')])
        .toEqual([id, true, false, true])
    }
    const s = JSON.parse(JSON.stringify(planOf('typical', 'share')))
    expect(notInVideo(planOf('typical'), s).has('best')).toBe(false)
    s.beats.find((b) => b.id === 'best').data.date = null
    expect(notInVideo(planOf('typical'), s).has('best')).toBe(true)
    // (the course a switch takes off is no chip)
    expect(notInVideo(planOf('typical'), planOf('typical', 'share', OFF('courseNames'))).has('best')).toBe(false)
  })

  // Review of the share-safe rule, round 1: the video never has a Dogleg
  // Score, so a best round part that shows one in the app is marked (as an
  // end card with a DOGLEG SCORE cell already was)
  test('a best round part whose Dogleg Score chip the video leaves out', () => {
    for (const id of ['thinHbh', 'roadTrip']) {
      const app = planOf(id)
      const best = app.beats.find((b) => b.id === 'best')
      expect([id, best.data.chip !== null, planOf(id, 'share').beats.find((b) => b.id === 'best').data.chip]).toEqual([id, true, null])
      expect([id, notInVideo(app, planOf(id, 'share')).has('best')]).toEqual([id, true])
    }
    // no chip in the app: nothing to mark
    expect(planOf('typical').beats.find((b) => b.id === 'best').data.chip).toBeNull()
    expect(notInVideo(planOf('typical'), planOf('typical', 'share')).has('best')).toBe(false)
  })

  // Review of the share-safe rule, round 1: a year of more than 150 rounds
  // shares the lite film's shots part (every block the year's average),
  // where the app stacks its newest 150 rounds: another variant is marked
  test('a part the video draws another way', () => {
    const app = planOf('big')
    const share = planOf('big', 'share')
    const v = (plan) => plan.beats.find((b) => b.id === 'shots').variant
    expect([v(app), v(share)]).toEqual(['months', 'lite'])
    expect(notInVideo(app, share).has('shots')).toBe(true)
    for (const id of ['typical', 'rich', 'v1Only']) expect([id, notInVideo(planOf(id), planOf(id, 'share')).has('shots')]).toEqual([id, false])
  })

  test('allPrivate: every beat that shows a private detail', () => {
    const app = planOf('allPrivate')
    const set = notInVideo(app, planOf('allPrivate', 'share'))
    // (and the end card: the video counts no course, every club being
    // private-only)
    expect(set).toEqual(new Set(['best', 'birdies', 'courses', 'map', 'end']))
    expect(set.has('cover')).toBe(false)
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

  test('the share plan of upIndex keeps the chart and its labels, but no "Low"', () => {
    const b = planOf('upIndex', 'share').beats.find((x) => x.id === 'handicap')
    expect(b.data.chart.firstMonth).toBe('JAN')
    expect(b.data.chart.points[0].x).toBe(0)
    expect(b.data.chart.points[b.data.chart.points.length - 1].x).toBe(1)
    // (final pass round 5: the lowest month end is not the season low)
    expect(b.data.chart.lowLabel).toBeNull()
    expect(b.facts.some((f) => f.startsWith('low:'))).toBe(false)
    // the golfer's own film keeps its season low
    expect(planOf('upIndex').beats.find((x) => x.id === 'handicap').data.chart.lowLabel).toBe('Low 11.6')
  })
})

// Founder feedback round 1: "the map needs to zoom in if only showing part
// of the country since the short travel lines don't really show up well if
// it's close by". Their clubs were in two metro areas and a few states
// apart: on the lower-48 map the hops inside each area were
// 0-2 u long, and three stops in a row were the same club
describe("the map's camera", () => {
  const tourOf = (plan) => {
    const m = plan.beats.find((b) => b.id === 'map')
    if (!m) return null
    const geo = tourGeometry(m.data.pins, m.data.scope)
    const xy = m.data.stops.map((s) => geo.xy[geo.index.get(s.clubKey)])
    const tour = m.data.tour
    const chords = tour.arcs.map((a, i) => {
      const v = tour.views[a.view]
      const [p, q] = [toScreen(xy[i], v), toScreen(xy[i + 1], v)]
      return Math.round(Math.hypot(p[0] - q[0], p[1] - q[1]) * 10) / 10
    })
    return { m, tour, chords, pin: (s) => m.data.pins.find((p) => p.clubKey === s.clubKey) }
  }

  test.each(PERSONA_IDS)('%s: every replayed arc is at least MIN_ARC long in the view it is drawn in', (id) => {
    for (const audience of ['app', 'share']) {
      for (const toggles of audience === 'app' ? [DEFAULT_TOGGLES] : ALL_TOGGLES) {
        const r = tourOf(planOf(id, audience, toggles))
        if (!r) continue
        const { m, tour, chords, pin } = r
        expect(tour.arcs).toHaveLength(Math.max(0, m.data.stops.length - 1))
        chords.forEach((c) => expect([id, audience, c >= MIN_ARC]).toEqual([id, audience, true]))
        // never the same club, or one within PLACE_MILES, twice in a row
        m.data.stops.slice(1).forEach((s, i) => expect(haversineMiles(pin(s), pin(m.data.stops[i]))).toBeGreaterThanOrEqual(PLACE_MILES))
        // 8.0 to 11.5 s, the end line fully in for 1.65 s, on the whole map
        expect(m.dur).toBeGreaterThanOrEqual(8.0)
        expect(m.dur).toBeLessThanOrEqual(MAP_MAX_DUR)
        expect(m.dur - XF - (tour.endAt + 0.4)).toBeGreaterThanOrEqual(1.65 - 1e-9)
        const last = tour.moves[tour.moves.length - 1] || { to: 0, t1: 0 }
        expect(last.to).toBe(0)
        expect(last.t1).toBeLessThanOrEqual(tour.endAt)
        // each arc starts once the camera rests on its view
        tour.arcs.forEach((a) => {
          const moving = tour.moves.find((mv) => a.at > mv.t0 + 1e-9 && a.at < mv.t1 - 1e-9)
          expect(moving).toBeUndefined()
        })
        // numbers only: the camera says nothing a name or a date could
        expect(JSON.stringify(tour)).not.toMatch(/"[^"]*[A-Za-z][^"]*"\s*[,}\]]/)
      }
    }
  })

  test('a season of trips (roadTrip): the camera zooms in on both groups of nearby clubs', () => {
    for (const audience of ['app', 'share']) {
      const { m, tour, chords } = tourOf(planOf('roadTrip', audience))
      expect(m.variant).toBe('national')
      expect(m.data.stops.map((s) => s.caption)).toEqual([
        'Feb 7 · Cypress Hollow', 'Feb 12 · Gulf Pines', 'Apr 18 · Harbor Field', 'Sep 5 · Lantern Hill', 'Oct 3 · Bluebonnet Ranch', 'Nov 7 · Orange Grove',
      ])
      // Naples and Boston each get a close-up; the long trips are drawn on the whole map
      expect(tour.views).toHaveLength(3)
      expect(tour.arcs.map((a) => a.view)).toEqual([1, 0, 2, 0, 0])
      expect(tour.views[1].s).toBeGreaterThan(50)
      expect(tour.views[2].s).toBeGreaterThan(50)
      // on the whole map the Naples hop would be about 2 u
      expect(chords[0]).toBeGreaterThan(100)
      expect(tour.moves.map((mv) => [mv.from, mv.to])).toEqual([[0, 1], [1, 0], [0, 2], [2, 0]])
      // Boston's close-up has one stop: it holds TOUR.zoomRest (1.6 s), paid
      // for by a shorter opening view (11.2 s with 0.85 s there)
      const boston = tour.moves.findIndex((mv) => mv.to === 2)
      expect(tour.moves[boston + 1].t0 - tour.moves[boston].t1).toBeCloseTo(TOUR.zoomRest, 6)
      expect(tour.intro).toBeCloseTo(1.05, 6)
      expect(m.dur).toBe(11.5)
    }
  })

  test('a one-metro year (typical) reads on the whole map: no camera move', () => {
    const { m, tour, chords } = tourOf(planOf('typical'))
    expect(m.variant).toBe('regional')
    expect(tour.views).toHaveLength(1)
    expect(tour.moves).toEqual([])
    expect(Math.min(...chords)).toBeGreaterThanOrEqual(MIN_ARC)
  })

  test('a two-state year: the metro hops zoom in, the drive between states does not', () => {
    const p = buildPersona('50000002', [
      { c: 'papago', on: `${YEAR}-02-07`, score: 90 },
      { c: 'encanto', on: `${YEAR}-03-07`, score: 91 },
      { c: 'torrey', on: `${YEAR}-04-11`, score: 92 },
      { c: 'rancho', on: `${YEAR}-05-09`, score: 93 },
      { c: 'kenmac', on: `${YEAR}-06-13`, score: 88 },
      { c: 'grayhawk', on: `${YEAR}-07-11`, score: 89 },
    ], { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
    const film = buildFilmData({ recap: normalizeRecap(p.raw, YEAR), wrap: normalizeWrap(p.raw.wrap), username: p.username, today: p.today })
    for (const audience of ['app', 'share']) {
      const { m, tour, chords } = tourOf(planFilm(forAudience(film, audience), { audience }))
      expect(m.variant).toBe('regional')
      expect(m.data.stops).toHaveLength(6)
      // Papago -> Encanto (8 miles) and Ken McDonald -> Grayhawk (21) in the Phoenix close-up
      expect(tour.arcs[0].view).toBe(tour.arcs[4].view)
      expect(tour.views[tour.arcs[0].view].s).toBeGreaterThan(MIN_ZOOM_SEEN)
      // San Diego -> Los Angeles (110 miles) reads on the whole map
      expect(tour.arcs[2].view).toBe(0)
      expect(Math.min(...chords)).toBeGreaterThanOrEqual(MIN_ARC)
    }
  })

  test('the shared camera never depends on a private round (richPrivate shares what rich does)', () => {
    const shared = (id) => planOf(id, 'share').beats.find((b) => b.id === 'map').data
    expect(shared('richPrivate').tour).toEqual(shared('rich').tour)
    expect(shared('richPrivate').stops).toEqual(shared('rich').stops)
    // the app film's own map does replay the private round's club
    expect(planOf('richPrivate').beats.find((b) => b.id === 'map').data.stops.map((s) => s.clubKey)).toContain('club-coyote')
  })
})
