import fs from 'fs'
import path from 'path'
import { normalizeWrap, toSlots, WRAP_CAPS } from './normalizeWrap'
import { PERSONAS } from './__fixtures__/personas'

const round = (over = {}) => ({
  id: 'r1', code: 'ABC', on: '2026-05-01', course_key: 'c1', club_key: 'k1', course: 'Papago', club: 'Papago Golf Club',
  holes: 18, score: 88, f9: 44, b9: 44, par: 72, scores: null, pars: null, yards: null, nine_course: false, private: false,
  counts: true, rated: true, dog: 6.1, better: null, badges: ['first_round'], same_day: 1, ...over,
})
const wrap = (over = {}) => ({ version: 2, today: '2026-12-14', tz: 'America/Phoenix', settings: { video: true }, tenure: { joined_on: '2025-01-01', rounds_before_year: 3 }, rounds: [round()], courses: [], clubs: [], handicap_series: [], ...over })

describe('normalizeWrap', () => {
  test('garbage is null', () => {
    expect(normalizeWrap(null)).toBeNull()
    expect(normalizeWrap('wrap')).toBeNull()
    expect(normalizeWrap([])).toBeNull()
    expect(normalizeWrap({})).toBeNull()
    expect(normalizeWrap({ version: 1 })).toBeNull()
    expect(normalizeWrap({ version: 'two' })).toBeNull()
  })

  test('a real persona comes through with its snake_case keys', () => {
    const w = normalizeWrap(PERSONAS.typical.raw.wrap)
    expect(w.version).toBe(2)
    expect(w.rounds).toHaveLength(11)
    expect(w.rounds[0]).toEqual(expect.objectContaining({ course_key: expect.any(String), club_key: expect.any(String), same_day: 1 }))
    expect(w.clubs[0]).toEqual(expect.objectContaining({ club_key: 'club-papago', lat: 33.4573 }))
    expect(w.handicap_series).toHaveLength(7)
  })

  test('18-slot arrays: exactly 18 integers or nulls, else the whole array is null', () => {
    const good = Array(18).fill(4)
    expect(toSlots(good)).toEqual(good)
    expect(toSlots([...Array(17).fill(4), null])).toHaveLength(18)
    expect(toSlots(Array(17).fill(4))).toBeNull()
    expect(toSlots(Array(19).fill(4))).toBeNull()
    expect(toSlots([...Array(17).fill(4), 4.5])).toBeNull()
    expect(toSlots([...Array(17).fill(4), 'x'])).toBeNull()
    expect(toSlots(['4', ...Array(17).fill(4)])[0]).toBe(4)
    const w = normalizeWrap(wrap({ rounds: [round({ scores: Array(9).fill(5), pars: [...Array(17).fill(4), 3.5] })] }))
    expect(w.rounds[0].scores).toBeNull()
    expect(w.rounds[0].pars).toBeNull()
  })

  test('video is on only for a real true', () => {
    expect(normalizeWrap(wrap()).settings.video).toBe(true)
    expect(normalizeWrap(wrap({ settings: { video: 'true' } })).settings.video).toBe(false)
    expect(normalizeWrap(wrap({ settings: { video: 1 } })).settings.video).toBe(false)
    expect(normalizeWrap(wrap({ settings: null })).settings.video).toBe(false)
  })

  test('rounds without a valid id, date or score are dropped', () => {
    const w = normalizeWrap(wrap({
      rounds: [
        round({ id: '' }), round({ id: 'r2', on: '05/01/2026' }), round({ id: 'r3', score: 8 }),
        round({ id: 'r4', score: 201 }), round({ id: 'r5', score: 88.5 }), round({ id: 'r6', score: null }), round({ id: 'r7' }),
      ],
    }))
    expect(w.rounds.map((r) => r.id)).toEqual(['r7'])
  })

  test('a missing club_key falls back to the course, then the round', () => {
    const w = normalizeWrap(wrap({ rounds: [round({ id: 'a', club_key: null }), round({ id: 'b', club_key: '', course_key: null })] }))
    expect(w.rounds[0].club_key).toBe('course:c1')
    expect(w.rounds[1].club_key).toBe('round:b')
  })

  test('values are coerced', () => {
    const w = normalizeWrap(wrap({ rounds: [round({ holes: 27, same_day: 0, private: 'true', badges: ['a', 3, null, 'b'], course: '  ' })] }))
    const r = w.rounds[0]
    expect(r.holes).toBeNull()
    expect(r.same_day).toBe(1)
    expect(r.private).toBe(false)
    expect(r.badges).toEqual(['a', 'b'])
    expect(r.course).toBeNull()
    expect(normalizeWrap(wrap({ tenure: undefined })).tenure).toEqual({ joined_on: null, rounds_before_year: 0 })
    expect(normalizeWrap(wrap({ rounds_total: undefined })).rounds_total).toBe(1)
  })

  test('coordinates are both null unless both are valid', () => {
    const clubs = [
      { club_key: 'a', lat: 33.4, lng: -111.9 },
      { club_key: 'b', lat: 95, lng: -111.9 },
      { club_key: 'c', lat: 33.4, lng: null },
      { club_key: 'd', lat: 0, lng: 0 },
      { name: 'no key' },
    ]
    const w = normalizeWrap(wrap({ clubs }))
    expect(w.clubs.map((c) => [c.club_key, c.lat, c.lng])).toEqual([['a', 33.4, -111.9], ['b', null, null], ['c', null, null], ['d', null, null]])
  })

  // The caps are get_year_wrap's own (database/year_wrap.sql), and the
  // share-safe rule's club and course checks read this same constant
  // (shareSafe.js): a list cut shorter or longer than the SQL's would let
  // "the list holds every public club" go false with every other test
  // passing (review of the share-safe rule, round 1)
  test('caps: the same as get_year_wrap\'s', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../../../database/year_wrap.sql'), 'utf8')
    const cap = (name) => Number((sql.match(new RegExp(`${name}\\s+constant\\s+int\\s*:=\\s*(\\d+)`)) || [])[1])
    expect({ rounds: cap('max_rounds'), courses: cap('max_courses'), clubs: cap('max_clubs'), series: cap('max_points') })
      .toEqual({ ...WRAP_CAPS })
  })

  test('caps: rounds keep the newest 150, courses 40, clubs 40, series 60 with its first and last', () => {
    const many = Array.from({ length: 160 }, (_, i) => round({ id: `r${i}`, on: `2026-${String(1 + Math.floor(i / 14)).padStart(2, '0')}-${String(1 + (i % 14)).padStart(2, '0')}` }))
    const courses = Array.from({ length: 45 }, (_, i) => ({ course_key: `c${i}` }))
    const clubs = Array.from({ length: 45 }, (_, i) => ({ club_key: `k${i}` }))
    const series = Array.from({ length: 70 }, (_, i) => ({ on: `2026-${String(1 + Math.floor(i / 7)).padStart(2, '0')}-${String(1 + (i % 7)).padStart(2, '0')}`, index: 20 - i / 10 }))
    const w = normalizeWrap(wrap({ rounds: many, courses, clubs, handicap_series: [...series].reverse().concat([{ on: 'x', index: 1 }, { on: '2026-02-02', index: null }]) }))
    expect(w.rounds).toHaveLength(WRAP_CAPS.rounds)
    expect(w.rounds[0].id).toBe('r10')
    expect(w.rounds[149].id).toBe('r159')
    expect(w.courses).toHaveLength(40)
    expect(w.clubs).toHaveLength(40)
    expect(w.handicap_series).toHaveLength(60)
    expect(w.handicap_series[0]).toEqual(series[0])
    expect(w.handicap_series[59]).toEqual(series[69])
    expect(w.rounds_total).toBe(150)
  })
})
