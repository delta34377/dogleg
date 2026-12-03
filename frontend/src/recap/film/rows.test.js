import { liteGeometry, liteSeasonPrint, rowGeometry, rowLength, seasonPrint } from './rows'
import { shotRows, planFilm } from '../plan'
import { filmOf } from '../__fixtures__/films'

const totals = (strokes) => ({ strokes, scores: null })
const hbh = (scores) => ({ strokes: scores.reduce((a, b) => a + b, 0), scores })

describe('rows', () => {
  test('months mode skips empty months', () => {
    const film = filmOf('typical')
    const { mode, rows } = shotRows(film, 'app')
    expect(mode).toBe('months')
    expect(rows.map((r) => r.label)).toEqual(['MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV'])
  })

  test('rounds mode for one month; 13+ rounds group into 12 rows', () => {
    const backfill = shotRows(filmOf('backfill'), 'app')
    expect(backfill.mode).toBe('rounds')
    expect(backfill.rows).toHaveLength(4)
    const film = filmOf('typical')
    const many = { ...film, rounds: Array.from({ length: 25 }, (_, i) => ({ ...film.rounds[0], id: `r${i}`, month: 3 })) }
    const grouped = shotRows(many, 'app')
    expect(grouped.rows).toHaveLength(Math.ceil(25 / Math.ceil(25 / 12)))
    expect(grouped.rows.length).toBeLessThanOrEqual(12)
    expect(grouped.rows[0].label).toBe('MAR')
    expect(grouped.rows.slice(1).every((r) => r.label === null)).toBe(true)
  })

  test('in share, 3+ rows of one club become ROUND n', () => {
    const { rows } = shotRows({ ...filmOf('backfill'), audience: 'share' }, 'share')
    expect(rows.map((r) => r.label)).toEqual(['ROUND 1', 'ROUND 2', 'ROUND 3', 'ROUND 4'])
    expect(shotRows(filmOf('backfill'), 'app').rows[0].label).toBe('Encanto')
  })

  test('the pitch makes the busiest row 312 u wide', () => {
    const rows = [{ label: 'A', rounds: [totals(90), totals(85)] }, { label: 'B', rounds: [totals(100)] }]
    const geo = rowGeometry(rows)
    expect(geo.p).toBeCloseTo(312 / rowLength(rows[0].rounds), 9)
    expect(geo.rows[0].x1 - 24).toBeCloseTo(312, 6)
    expect(geo.rows[1].x1 - 24).toBeLessThan(312)
  })

  test('hole-by-hole rounds are bars, totals are tally gates of five', () => {
    const geo = rowGeometry([{ label: 'A', rounds: [hbh([4, 5, 3, 6, 8, 4, 4, 5, 4]), totals(47)] }])
    const marks = geo.rows[0].marks
    expect(marks.filter((m) => m.type === 'bar')).toHaveLength(9)
    expect(marks.filter((m) => m.type === 'gate')).toHaveLength(9)
    expect(marks.filter((m) => m.type === 'tick')).toHaveLength(2)
    const bars = marks.filter((m) => m.type === 'bar')
    expect(bars[2].h).toBeLessThan(bars[4].h)
  })

  test('a dense row (pitch under 0.9 u) turns each gate into one bar with alternating heights', () => {
    const geo = rowGeometry([{ label: 'A', rounds: Array.from({ length: 6 }, () => totals(95)) }])
    expect(geo.p).toBeLessThan(0.9)
    const gates = geo.rows[0].marks.filter((m) => m.gate)
    expect(gates.length).toBeGreaterThan(0)
    expect(gates[0].h).not.toBe(gates[1].h)
    expect(geo.rows[0].marks.some((m) => m.type === 'gate')).toBe(false)
  })

  test('lite: one block per round', () => {
    const geo = liteGeometry([{ label: 'MAR', blocks: 1 }, { label: 'APR', blocks: 3 }])
    expect(geo.rows.map((r) => r.blocks.length)).toEqual([1, 3])
    expect(geo.count).toBe(4)
    expect(geo.rows[1].blocks[0].w).toBe(18)
  })

  test('season print band heights: 28 / 80 / 108 / 100 u for 3 / 2 / 1 rows of cells and one big cell', () => {
    const plan = (id) => planFilm(filmOf(id), { audience: 'app' }).beats.find((b) => b.id === 'end').data.print
    const three = plan('typical')
    expect(three.bottom - three.top).toBe(28)
    const film = filmOf('thinTotal')
    expect(plan('thinTotal').bottom - plan('thinTotal').top).toBe(100)
    expect(film.rounds).toHaveLength(1)
    const two = planFilm({ ...filmOf('thinHbh') }, { audience: 'app' }).beats.find((b) => b.id === 'end').data
    expect(two.cells).toHaveLength(2)
    expect(two.print.bottom - two.print.top).toBe(108)
    const twoRows = planFilm(filmOf('backfill'), { audience: 'app' }).beats.find((b) => b.id === 'end').data
    expect(Math.ceil(twoRows.cells.length / 2)).toBe(2)
    expect(twoRows.print.bottom - twoRows.print.top).toBe(80)
  })

  test('the season print draws every round, the hero brighter, a dot over each hole under par', () => {
    const print = seasonPrint([
      { ...hbh([4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4]), hero: true, under: [1] },
      { ...totals(95), hero: false, under: [] },
    ], { top: 366, bottom: 474 })
    expect(print.marks.filter((m) => m.hero)).toHaveLength(18)
    expect(print.marks.filter((m) => !m.hero).length).toBeGreaterThan(0)
    expect(print.dots).toHaveLength(1)
    const many = seasonPrint(Array.from({ length: 150 }, () => ({ ...totals(90), under: [] })), { top: 366, bottom: 474 })
    expect(many.lines).toBeGreaterThan(1)
    expect(many.p).toBeGreaterThan(0.1)
    expect(many.marks.every((m) => m.yc > 366 && m.yc < 474)).toBe(true)
    const lite = liteSeasonPrint([0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], { top: 312, bottom: 474 })
    expect(lite.blocks).toHaveLength(3)
  })
})
