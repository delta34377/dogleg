import { BLOCK_GAP, MAX_BLOCK_W, MAX_UNIT, TOWERS_BOX, towerGeometry } from './rows'
import { shotColumns, planFilm } from '../plan'
import { filmOf, planOf } from '../__fixtures__/films'

describe('every shot: the season as towers of rounds', () => {
  test('one column per month from the first played to the last; an empty month keeps its place', () => {
    const film = filmOf('typical')
    const { mode, columns, months } = shotColumns(film)
    expect(mode).toBe('months')
    expect(columns.map((c) => c.label)).toEqual(['MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV'])
    expect(months).toBe(9)
    // every round is one block, as many strokes as it was drawn with
    expect(columns.reduce((a, c) => a + c.rounds.length, 0)).toBe(film.rounds.length)
    // a month between two played ones, with no golf, is an empty column
    const gappy = { ...film, rounds: film.rounds.filter((r) => r.month !== 5) }
    const g = shotColumns(gappy)
    expect(g.columns.find((c) => c.label === 'MAY').rounds).toEqual([])
    expect(g.months).toBe(8)
  })

  test('within a month the biggest round is at the bottom (no order of days)', () => {
    const { columns } = shotColumns(filmOf('rich'))
    columns.forEach((c) => c.rounds.slice(1).forEach((s, i) => expect(s).toBeLessThanOrEqual(c.rounds[i])))
  })

  test('a one-month year: a column per round, in date order; 13+ rounds share 12 columns', () => {
    const backfill = shotColumns(filmOf('backfill'))
    expect(backfill.mode).toBe('rounds')
    expect(backfill.columns).toHaveLength(4)
    expect(backfill.columns.every((c) => c.label === null && c.rounds.length === 1)).toBe(true)
    const film = filmOf('typical')
    const many = { ...film, rounds: Array.from({ length: 25 }, (_, i) => ({ ...film.rounds[0], id: `r${i}`, month: 3 })) }
    const grouped = shotColumns(many)
    expect(grouped.columns.length).toBeLessThanOrEqual(12)
    expect(grouped.columns.reduce((a, c) => a + c.rounds.length, 0)).toBe(25)
  })

  test('the shots beat names no course and carries no hole scores', () => {
    for (const id of ['backfill', 'typical', 'rich', 'v1Only']) {
      for (const audience of ['app', 'share']) {
        const beat = planOf(id, audience).beats.find((b) => b.id === 'shots')
        if (!beat) continue
        const json = JSON.stringify(beat.data)
        expect(json).not.toMatch(/"scores"/)
        beat.data.columns.forEach((c) => {
          expect(c.label === null || /^[A-Z]{3}$/.test(c.label)).toBe(true)
          c.rounds.forEach((s) => expect(typeof s).toBe('number'))
        })
        expect(beat.facts.some((f) => f.startsWith('club:'))).toBe(false)
      }
    }
  })

  test('the footer says rounds and months, never the old "rounds · holes"', () => {
    const typical = planFilm(filmOf('typical'), { audience: 'app' }).beats.find((b) => b.id === 'shots')
    expect(typical.data.footer).toBe('11 rounds in 9 months')
    const backfill = planFilm(filmOf('backfill'), { audience: 'app' }).beats.find((b) => b.id === 'shots')
    expect(backfill.data.footer).toMatch(/^4 rounds in [A-Z][a-z]+$/)
    expect(typical.data.footer).not.toContain('·')
  })

  test('the tallest tower reaches the top of the box; blocks stack from the ground with a gap', () => {
    const geo = towerGeometry([{ label: 'A', rounds: [90, 85, 88, 92] }, { label: 'B', rounds: [92] }, { label: 'C', rounds: [] }])
    const [a, b, c] = geo.columns
    expect(a.blocks[0].y + a.blocks[0].h).toBeCloseTo(TOWERS_BOX.floor, 6)
    expect(a.blocks[1].y + a.blocks[1].h).toBeCloseTo(a.blocks[0].y - BLOCK_GAP, 6)
    const top = Math.min(...a.blocks.map((x) => x.y))
    expect(top).toBeCloseTo(TOWERS_BOX.top, 6)
    // a block is as tall as its strokes
    expect(a.blocks[0].h / a.blocks[1].h).toBeCloseTo(90 / 85, 6)
    expect(b.blocks).toHaveLength(1)
    expect(c.blocks).toHaveLength(0)
    // the columns share the width; blocks centred, never wider than MAX_BLOCK_W
    expect(geo.pitch).toBeCloseTo(104, 6)
    expect(geo.blockW).toBeLessThanOrEqual(MAX_BLOCK_W)
    expect(b.x + geo.blockW / 2).toBeCloseTo(24 + 104 * 1.5, 6)
    // reveal order: column by column, bottom up, by strokes
    expect(geo.columns.flatMap((col) => col.blocks.map((x) => x.s0))).toEqual([0, 90, 175, 263, 355])
    expect(geo.totalStrokes).toBe(447)
  })

  test('a small year keeps its blocks a sensible size: they stand lower, not taller', () => {
    const geo = towerGeometry([{ label: 'A', rounds: [90] }, { label: 'B', rounds: [44] }])
    expect(geo.unit).toBe(MAX_UNIT)
    expect(geo.columns[0].blocks[0].h).toBeCloseTo(90 * MAX_UNIT, 6)
    expect(geo.columns[1].blocks[0].h).toBeCloseTo(44 * MAX_UNIT, 6)
  })

  test('a very busy month still fits the box', () => {
    const geo = towerGeometry([{ label: 'A', rounds: Array.from({ length: 60 }, () => 80) }])
    const blocks = geo.columns[0].blocks
    expect(Math.min(...blocks.map((x) => x.y))).toBeGreaterThanOrEqual(TOWERS_BOX.top - 0.01)
    expect(geo.gap).toBe(1)
    blocks.forEach((x) => expect(x.h).toBeGreaterThan(2))
  })

  // Founder feedback round 1: the end card's season print (every round,
  // every stroke in one band) read as TV static; the end card has none
  test('the end card has no season print', () => {
    for (const id of ['typical', 'thinTotal', 'thinHbh', 'backfill', 'v1Only']) {
      const end = planFilm(filmOf(id), { audience: 'app' }).beats.find((b) => b.id === 'end').data
      expect(end.print).toBeUndefined()
    }
  })
})
