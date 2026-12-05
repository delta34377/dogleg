import { BIRDIE_PACE, birdieTiming, cardBlocks, chartXs, noteFor, planFilm } from './plan'
import { BEAT_DURATIONS, BEAT_ORDER, CAP, DEFAULT_TOGGLES, MAP_MAX_DUR, SETTLE_MARGIN, XF } from './contracts'
import { PERSONA_IDS, YEAR, buildPersona, loadPersona } from './__fixtures__/personas'
import { normalizeRecap } from '../services/recapService'
import { normalizeWrap } from './normalizeWrap'
import { buildFilmData } from './derive'
import { ALL_TOGGLES, filmOf, planOf } from './__fixtures__/films'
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
  // (no 1 January index: the chart starts at the first rated day's index)
  typical: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85],
  noUsername: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85],
  upIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(up) end(default)', 42.85],
  lateRise: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(down) end(default)', 42.85],
  steadyIndex: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(regional) handicap(steady) end(default)', 41.35],
  rich: ['cover(default) shots(months) best(card) birdies(grid) courses(tiles) map(national) handicap(down) end(default)', 48.35],
  // (founder feedback round 1: a season of trips; the map's camera visits two groups of courses)
  roadTrip: ['cover(default) shots(months) best(nocard) birdies(few) courses(tiles) map(national) handicap(down) end(default)', 46.45],
  v1Bare: ['cover(default) end(default)', 7.45],
}

describe('planFilm: the expected plans', () => {
  test.each(Object.keys(EXPECTED))('%s (default switches)', (id) => {
    const [beats, total] = EXPECTED[id]
    const plan = planOf(id)
    expect(shape(plan)).toBe(beats)
    expect(plan.total).toBeCloseTo(total, 2)
    expect(plan.toggles).toEqual(DEFAULT_TOGGLES)
  })

  test('typical with names and map off', () => {
    const plan = planOf('typical', { courseNames: false, map: false, handicap: true, photos: true })
    expect(shape(plan)).toBe('cover(default) shots(months) best(nocard) birdies(few) courses(tiles) handicap(down) end(default)')
    expect(plan.total).toBeCloseTo(35.2, 2)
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

  test('no persona or switch combination throws', () => {
    expect(ALL_TOGGLES).toHaveLength(16)
    for (const id of PERSONA_IDS) {
      for (const toggles of ALL_TOGGLES) {
        expect(() => planOf(id, toggles)).not.toThrow()
      }
    }
  })
})

// Founder, 2026-12-04: "the best scorecard should do something showing
// birdies and bogeys". Golf's marks on every hole with a par, whatever the
// round's score; the big to-par and the par totals still stop at +9 (no
// way to work out a hidden to-par from them)
describe("the best round's scorecard marks", () => {
  const notesOf = (card) => card.flatMap((bl) => bl.holes.map((h) => h.note))
  const bestOf = (id, toggles) => planOf(id, toggles).beats.find((b) => b.id === 'best')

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
    const b = bestOf('thinHbh')
    expect([b.variant, b.data.toPar]).toEqual(['card', null])
    const notes = notesOf(b.data.card)
    expect(notes).toContain('circle')
    expect(notes.filter((n) => n === 'square' || n === 'double-square').length).toBeGreaterThanOrEqual(10)
    expect(b.data.card.map((bl) => bl.parTotal)).toEqual([null, null])
    expect(b.facts.some((f) => f.startsWith('topar:'))).toBe(false)
  })

  test('within +9 (rich, 79 on par 72): the to-par, the par totals and the same marks', () => {
    const b = bestOf('rich')
    expect(b.data.toPar).toBe('+7')
    expect(b.data.card.every((bl) => /^\d+$/.test(bl.parTotal))).toBe(true)
    expect(notesOf(b.data.card)).toEqual(expect.arrayContaining(['square']))
  })

  test("the card is the same whatever the switches, marks and all; a private best round's too", () => {
    for (const id of ['thinHbh', 'rich', 'nineTwice', 'allPrivate']) {
      const card = bestOf(id).data.card
      expect([id, Array.isArray(card)]).toEqual([id, true])
      for (const toggles of ALL_TOGGLES) expect([id, bestOf(id, toggles).data.card]).toEqual([id, card])
    }
    // (allPrivate: its best round is a private one, in full)
    expect(notesOf(bestOf('allPrivate').data.card)).toContain('square')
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
    const plan = planFilm(two)
    expect(cellsOf(plan)).not.toContain('ROUNDS')
    expect(cellsOf(plan)).toContain('HOLES')
  })

  // A year over 150 rounds whose v1 best round is older than the newest 150
  // the film has: the best part and the BEST ROUND cell (the poster) say
  // v1's best round, never the lowest of the 150 (review of the one-film spec)
  test('a year over 150 rounds: Best round is v1\'s, also when it is older than the newest 150', () => {
    const p = loadPersona('big')
    const older = { ...p.recap.best_round, id: 'older-than-the-150', total_score: 71, played_at: '2026-01-03', course_name: 'Encanto', club_name: 'Encanto Golf Course' }
    const film = buildFilmData({ ...p, recap: { ...p.recap, best_round: older } })
    for (const t of [DEFAULT_TOGGLES, OFF('courseNames')]) {
      const plan = planFilm(film, { toggles: t })
      const best = plan.beats.find((b) => b.id === 'best')
      expect(best.data).toEqual(expect.objectContaining({ eyebrow: 'Best round', score: '71', card: null, date: 'Jan 3', course: t.courseNames ? 'Encanto Golf Course' : null }))
      expect(plan.beats.find((b) => b.id === 'end').data.cells[0]).toEqual(expect.objectContaining({ label: 'BEST ROUND', value: '71' }))
      expect(JSON.stringify(plan.beats.map((b) => b.caption)).includes('Encanto')).toBe(t.courseNames)
    }
  })

  // Verify round 3: the rich poster said "14 BIRDIES" with 12 birdies, an
  // eagle and a hole in one. The cell now names B4's unit.
  test('the under-par cell names the same unit as B4, never "birdies" for an eagle', () => {
    const cell = (id) => planOf(id).beats.find((b) => b.id === 'end').data.cells[2]
    const unit = (id) => planOf(id).beats.find((b) => b.id === 'birdies').data.unit
    expect(cell('rich')).toEqual(expect.objectContaining({ label: 'BIRDIES & EAGLES', value: '14' }))
    expect(unit('rich')).toBe('birdies & eagles')
    expect(cell('homeCourse')).toEqual(expect.objectContaining({ label: 'BIRDIES & EAGLES', value: '5' }))
    expect(cell('typical')).toEqual(expect.objectContaining({ label: 'BIRDIES', value: '2' }))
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
    for (const toggles of [DEFAULT_TOGGLES, OFF('courseNames')]) {
      const beats = planOf(id, toggles).beats
      expect(ids({ beats })).not.toContain('bestball')
      beats.filter((b) => b.id === 'birdies').forEach((b) => expect([b.variant, b.dur - XF - b.settle >= 3.0 - 1e-9]).toEqual([b.variant, true]))
    }
  })

  // Final pass round 3: with more than 20 under-par holes the grid draws 19
  // cells and '+N more'; a hole of the year after the 19th (a late ace) went
  // into '+N more' while the line under the grid still described it
  test('the hole of the year is always one of the drawn cells, marked once', () => {
    const gridOf = (specials) => {
      const p = buildPersona('50000001', specials.map((sp, k) => ({
        c: 'papago', on: `${YEAR}-${String(3 + Math.floor(k / 2)).padStart(2, '0')}-${k % 2 ? '20' : '06'}`, score: 86, hbh: true, specials: sp,
      })), { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
      return planFilm(film).beats.find((b) => b.id === 'birdies')
    }
    const three = { 1: 3, 2: 3, 5: 3 }
    // 9 rounds of 3 birdies, then 2 birdies and an ace on the 3rd: 30 holes, the ace last
    const late = [...Array(9).fill(three), { 1: 3, 2: 3, 3: 1 }]
    // the same with the ace in the first round
    const early = [{ 1: 3, 2: 3, 3: 1 }, ...Array(9).fill(three)]
    for (const [specs, at] of [[late, 18], [early, 2]]) {
      const b = gridOf(specs)
      expect(b.variant).toBe('grid')
      expect(b.data.n).toBe(30)
      expect(b.data.line).toBe('Hole in one')
      expect(b.data.cells).toHaveLength(20)
      expect(b.data.cells[19]).toEqual({ more: '+11 more' })
      const heroes = b.data.cells.map((c, i) => (c.hero ? i : -1)).filter((i) => i >= 0)
      expect(heroes).toEqual([at])
      expect(b.data.cells[at]).toEqual(expect.objectContaining({ kind: 'ace', hole: '3' }))
      // the cells drawn are the facts (19, the ace among them)
      expect(b.facts.filter((f) => f.startsWith('hole:'))).toHaveLength(19)
    }
  })

  // One film (founder, 2026-12-05): a private round's birdies show like any
  // other round's, with their club, month and par
  test('a private hole of the year is shown like any other: its club, par, month and line', () => {
    const filmWith = (specs) => {
      const p = buildPersona('50000002', specs, { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
      const raw = JSON.parse(JSON.stringify(p.raw))
      const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
      expect(film.rounds.some((r) => r.private)).toBe(true)
      return film
    }
    const birdiesOf = (specials, more = [], toggles) => planFilm(filmWith([
      { c: 'papago', on: `${YEAR}-03-01`, score: 92 },
      { c: 'grayhawk', on: `${YEAR}-04-08`, score: 94 },
      { c: 'kierlandIA', on: `${YEAR}-05-10`, score: 90, hbh: true, specials, private: true },
      ...more,
    ]), { toggles }).beats.find((b) => b.id === 'birdies')
    const one = birdiesOf({ 5: 3 })
    expect(one.data).toEqual(expect.objectContaining({ label: 'HOLE 5 · KIERLAND', unit: 'birdie', line1: 'Birdie on a 407-yard par 4', line3: 'May' }))
    expect(one.caption).toBe('1 birdie. Birdie on a 407-yard par 4.')
    // a grid whose hole of the year is private: its line, club and month,
    // and the count goes up by each cell's own kind
    const grid = birdiesOf({ 2: 2, 5: 3, 9: 3 }, [{ c: 'papago', on: `${YEAR}-06-01`, score: 88, hbh: true, specials: { 1: 3, 3: 2 } }])
    expect(grid.data.line).toBe('Eagle on a par 4')
    expect(grid.data.cells.find((c) => c.hero)).toEqual({ hole: '2', club: 'Kierland', month: 'May', hero: true, kind: 'eagle' })
    expect(grid.data.units[0]).toBe('eagle')
    // with course names off, every cell shows its hole number only
    const bare = birdiesOf({ 2: 2, 5: 3, 9: 3 }, [], OFF('courseNames'))
    expect(bare.data.cells.map((c) => [c.hole, c.club, c.month])).toEqual([['2', null, null], ['5', null, null], ['9', null, null]])
    expect(bare.data.line).toBe('Eagle on a par 4')
  })

  // Final pass round 3: a club's name over ROUND 4 read oddly. One film: a
  // private round's row is named like any other
  test('pars rows: named, a private round too; ROUND n with course names off', () => {
    const p = buildPersona('50000003', [
      { c: 'papago', on: `${YEAR}-03-01`, score: 80, hbh: true },
      { c: 'grayhawk', on: `${YEAR}-04-08`, score: 82, hbh: true },
      { c: 'encanto', on: `${YEAR}-05-10`, score: 81, hbh: true, private: true },
    ], { tenure: { joined_on: '2025-06-01', rounds_before_year: 12 } })
    const raw = JSON.parse(JSON.stringify(p.raw))
    const film = buildFilmData({ recap: normalizeRecap(raw, YEAR), wrap: normalizeWrap(raw.wrap), username: p.username, today: p.today })
    const rows = (toggles) => planFilm(film, { toggles }).beats.find((b) => b.id === 'birdies').data.rows.map((r) => r.label)
    expect(rows(DEFAULT_TOGGLES)).toEqual(['Papago', 'Grayhawk', 'Encanto'])
    expect(rows(OFF('courseNames'))).toEqual(['ROUND 1', 'ROUND 2', 'ROUND 3'])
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
    expect(cellsOf(planOf('typical', OFF('handicap')))).not.toContain('HANDICAP')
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
    for (const toggles of ALL_TOGGLES) {
      const plan = planOf(id, toggles)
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
  const cap = (id, beat, toggles) => planOf(id, toggles).beats.find((b) => b.id === beat).caption

  test('cover, shots, best', () => {
    expect(cap('typical', 'cover')).toBe('2026. My season in golf, by @alex_fairway.')
    expect(cap('noUsername', 'cover')).toBe('2026. My season in golf.')
    expect(cap('thinTotal', 'cover')).toBe('2026. My first season on Dogleg, by @alex_fairway.')
    // (never "My season, hole by hole": a one-word change from another golf
    // app's opening line)
    expect(cap('rich', 'cover')).toBe('2026. My season in golf, by @alex_fairway.')
    expect(cap('typical', 'shots')).toBe('968 shots: 11 rounds, 198 holes.')
    expect(cap('typical', 'best')).toBe('Best round: 80, +8 to par at Raptor @ Grayhawk Golf Club on September 13.')
    // (and its Dogleg Score pill, as the part draws it)
    expect(cap('rich', 'best')).toMatch(/^Best round: 79, \+7 to par \(First time under 80\) at South Course @ Torrey Pines Golf Course on April 12\. Dogleg Score \d\.\d, Heater\.$/)
    // (a private best round, like any other)
    expect(cap('allPrivate', 'best')).toBe('Best round: 87 (Broke 90) at Papago Golf Club on October 3. Dogleg Score 6.7.')
    expect(cap('allPrivate', 'best', OFF('courseNames'))).toBe('Best round: 87 (Broke 90) on October 3. Dogleg Score 6.7.')
    expect(cap('typical', 'best', OFF('courseNames'))).toBe('Best round: 80, +8 to par on September 13.')
  })

  // The best round's Dogleg Score pill is said in its caption ("Show as
  // text", a screen reader) whenever the part draws it, and never otherwise
  // (review of the one film: the text view left it out)
  test('best: the Dogleg Score pill the part draws, said after the round', () => {
    const bests = PERSONA_IDS.map((id) => [id, planOf(id).beats.find((b) => b.id === 'best')]).filter(([, b]) => b)
    // what each caption says about the Dogleg Score, and what the part draws
    const said = bests.map(([id, b]) => [id, (b.caption.match(/ (Dogleg Score \d+\.\d[^.]*)\.$/) || [])[1] || null])
    const drawn = bests.map(([id, b]) => [id, b.data.chip ? b.data.chip.replace(' · ', ', ') : null])
    expect(said).toEqual(drawn)
    expect(drawn.filter(([, chip]) => chip).length).toBeGreaterThan(0)
  })

  test('handicap, all four', () => {
    expect(cap('typical', 'handicap')).toBe('Handicap index 14.0, down 2.1 since May.')
    expect(cap('upIndex', 'handicap')).toBe('Handicap index 13.4, from 12.0 in January.')
    expect(cap('twoClubs', 'handicap')).toBe('My Dogleg handicap: 22.6.')
    expect(cap('steadyIndex', 'handicap')).toBe('Handicap index 14.0, steady all season.')
  })

  test('map', () => {
    expect(cap('typical', 'map')).toBe('A map of my courses in Arizona. Farthest from Papago: Grayhawk, 16 miles.')
    expect(cap('typical', 'map', OFF('courseNames'))).toBe('A map of my courses in Arizona.')
    expect(cap('rich', 'map')).toBe('A map of my courses across 3 states. Farthest from Kierland: Winter Park, 1,835 miles.')
    // (a private-only club in California is on the map, and in its states)
    expect(cap('mapMixed', 'map')).toBe('A map of my courses across 2 states. Farthest from Papago: Coyote Hills, 344 miles.')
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
  // wipe follows (it holds B2 until WIPE into B3) or another part does (a
  // lite film with no best round goes on to its birdies: B2 runs WIPE
  // longer)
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
    const noBest = planFilm({ ...filmOf('v1Only'), best: null })
    for (const [id, plan, next, dur] of [['v1Only', planOf('v1Only'), 'best', 6.5], ['v1Only without a best round', noBest, 'birdies', 7.0], ['big', planOf('big'), 'best', 6.5], ['typical', planOf('typical'), 'best', 6.5]]) {
      const i = plan.beats.findIndex((b) => b.id === 'shots')
      expect([id, plan.beats[i + 1].id, plan.beats[i].dur]).toEqual([id, next, dur])
      expect(fullFor(plan)).toBeGreaterThanOrEqual(1.74)
      expect(fullFor(plan)).toBeLessThanOrEqual(1.77)
    }
  })

  test('exclude removes a beat and re-times the rest', () => {
    const full = planOf('typical')
    const plan = planFilm(filmOf('typical'), { exclude: ['birdies'] })
    expect(ids(plan)).toEqual(['cover', 'shots', 'best', 'courses', 'map', 'handicap', 'end'])
    expect(plan.total).toBeCloseTo(full.total - full.beats.find((b) => b.id === 'birdies').dur + XF, 6)
    expect(plan.beats.find((b) => b.id === 'courses').start).toBeCloseTo(full.beats.find((b) => b.id === 'birdies').start, 6)
  })

  test('cover and end cannot be excluded', () => {
    const film = filmOf('typical')
    for (const id of ['cover', 'end']) {
      let error = null
      try {
        planFilm(film, { exclude: [id] })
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
  test('the cap is 60 s, the longest possible plan fits with nine photos, and no real plan drops a beat', () => {
    expect(CAP).toBe(60)
    expect(BEAT_ORDER).not.toContain('bestball')
    const longest = Math.max(...Object.values(BEAT_DURATIONS.cover)) + Math.max(...Object.values(BEAT_DURATIONS.shots))
      + Math.max(...Object.values(BEAT_DURATIONS.best))
      + Math.max(...Object.values(BEAT_DURATIONS.birdies)) + Math.max(...Object.values(BEAT_DURATIONS.courses))
      + MAP_MAX_DUR + Math.max(...Object.values(BEAT_DURATIONS.handicap)) + BEAT_DURATIONS.end.default - 7 * XF
    expect(longest).toBeCloseTo(51.85, 6)
    const withPhotos = longest + BEAT_DURATIONS.photos.pile - XF
    expect(withPhotos).toBeCloseTo(57.35, 6)
    expect(withPhotos).toBeLessThanOrEqual(CAP)
    jest.isolateModules(() => {
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAP: Infinity }))
      const { planFilm: uncapped } = require('./plan')
      for (const id of PERSONA_IDS) {
        const plan = planOf(id)
        expect(plan.total).toBeLessThanOrEqual(CAP)
        const all = uncapped(filmOf(id))
        expect([id, ids(plan)]).toEqual([id, ids(all)])
      }
    })
    jest.dontMock('./contracts')
  })

  test('over a cap, beats drop in DROP_ORDER (synthetic caps)', () => {
    jest.isolateModules(() => {
      // (rich is 48.35 s: 40.7 s without the map, 35.55 s without the handicap too)
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAP: 45 }))
      const { planFilm: plan45 } = require('./plan')
      const plan = plan45(filmOf('rich'))
      expect(ids(plan)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'handicap', 'end'])
      expect(plan.total).toBeLessThanOrEqual(45)
    })
    jest.isolateModules(() => {
      jest.doMock('./contracts', () => ({ ...jest.requireActual('./contracts'), CAP: 40 }))
      const { planFilm: plan40 } = require('./plan')
      const plan = plan40(filmOf('rich'))
      expect(ids(plan)).toEqual(['cover', 'shots', 'best', 'birdies', 'courses', 'end'])
      expect(plan.total).toBeLessThanOrEqual(40)
    })
    jest.dontMock('./contracts')
  })

  test.each(PERSONA_IDS)('%s: every beat settles by dur - 0.4', (id) => {
    for (const toggles of ALL_TOGGLES) {
      for (const b of planOf(id, toggles).beats) {
        expect(b.settle).toBeLessThanOrEqual(b.dur - SETTLE_MARGIN + 1e-9)
      }
    }
  })
})

describe('the plan records the switches it was made with', () => {
  test('toggles, the four switches as given (each on unless false)', () => {
    expect(planOf('typical').toggles).toEqual(DEFAULT_TOGGLES)
    expect(planOf('typical', OFF('courseNames')).toggles).toEqual(OFF('courseNames'))
    expect(planFilm(filmOf('typical'), { toggles: { map: false } }).toggles).toEqual(OFF('map'))
    expect(planFilm(filmOf('typical')).toggles).toEqual(DEFAULT_TOGGLES)
    // (nothing about who sees it: there is one film)
    for (const key of ['audience', 'reducedMotion', 'signature']) expect(planOf('typical')).not.toHaveProperty(key)
  })
})

describe('chartXs: by day (SPEC 2.7)', () => {
  test('points sit by day', () => {
    const xs = chartXs([{ on: '2026-01-01', index: 20 }, { on: '2026-04-04', index: 19 }, { on: '2026-12-14', index: 18 }])
    expect(xs[0]).toBe(0)
    expect(xs[1]).toBeCloseTo(93 / 347, 6)
    expect(xs[2]).toBe(1)
  })

  test('a film day in the next January still sits after December', () => {
    const xs = chartXs([
      { on: '2026-11-15', index: 14 },
      { on: '2026-12-15', index: 13.5 },
      { on: '2027-01-14', index: 13 },
    ])
    expect(xs[0]).toBe(0)
    expect(xs[1]).toBeCloseTo(0.5, 6)
    expect(xs[2]).toBe(1)
  })

  test('upIndex: the chart from 1 January, its labels and its season low', () => {
    const b = planOf('upIndex').beats.find((x) => x.id === 'handicap')
    expect(b.data.chart.firstMonth).toBe('JAN')
    expect(b.data.chart.points[0].x).toBe(0)
    expect(b.data.chart.points[b.data.chart.points.length - 1].x).toBe(1)
    expect(b.data.chart.lowLabel).toBe('Low 11.6')
    expect(b.facts).toContain('low:11.6')
  })

  // No 1 January index (typical): the chart starts at the first rated
  // day's index, "Down 2.1 since May"
  test('typical: the chart starts at the first rated day', () => {
    const b = planOf('typical').beats.find((x) => x.id === 'handicap')
    expect([b.variant, b.data.line, b.data.chart.firstMonth, b.data.chart.startLabel]).toEqual(['down', 'Down 2.1 since May', 'MAY', '16.1'])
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
    for (const toggles of ALL_TOGGLES) {
      const r = tourOf(planOf(id, toggles))
      if (!r) continue
      const { m, tour, chords, pin } = r
      expect(tour.arcs).toHaveLength(Math.max(0, m.data.stops.length - 1))
      chords.forEach((c) => expect([id, c >= MIN_ARC]).toEqual([id, true]))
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
  })

  test('a season of trips (roadTrip): the camera zooms in on both groups of nearby clubs', () => {
    const { m, tour, chords } = tourOf(planOf('roadTrip'))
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
    const { m, tour, chords } = tourOf(planFilm(film))
    expect(m.variant).toBe('regional')
    expect(m.data.stops).toHaveLength(6)
    // Papago -> Encanto (8 miles) and Ken McDonald -> Grayhawk (21) in the Phoenix close-up
    expect(tour.arcs[0].view).toBe(tour.arcs[4].view)
    expect(tour.views[tour.arcs[0].view].s).toBeGreaterThan(MIN_ZOOM_SEEN)
    // San Diego -> Los Angeles (110 miles) reads on the whole map
    expect(tour.arcs[2].view).toBe(0)
    expect(Math.min(...chords)).toBeGreaterThanOrEqual(MIN_ARC)
  })

  test("a private round's club is on the map and in the replay (richPrivate), whatever the other switches", () => {
    for (const toggles of ALL_TOGGLES.filter((t) => t.map)) {
      const map = planOf('richPrivate', toggles).beats.find((b) => b.id === 'map').data
      expect(map.pins.map((p) => p.clubKey)).toContain('club-coyote')
      expect(map.stops.map((s) => s.clubKey)).toContain('club-coyote')
    }
  })
})
