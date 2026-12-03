import {
  dayLabel, dayLong, formatCount, formatIndex, localDateString, monthLong, monthOf, monthShort, ordinal, plural, shortName, truncate,
} from './format'

describe('format', () => {
  test('formatCount uses en-US separators', () => {
    expect(formatCount(1234)).toBe('1,234')
    expect(formatCount(2659)).toBe('2,659')
    expect(formatCount(12)).toBe('12')
    expect(formatCount(1234567)).toBe('1,234,567')
    expect(formatCount(null)).toBe('0')
  })

  test('formatIndex shows plus handicaps with a +', () => {
    expect(formatIndex(-1.2)).toBe('+1.2')
    expect(formatIndex(14)).toBe('14.0')
    expect(formatIndex(13.45)).toBe('13.5')
    expect(formatIndex(0)).toBe('0.0')
    expect(formatIndex(-0.01)).toBe('0.0')
  })

  test('months and days', () => {
    expect(monthShort(1)).toBe('Jan')
    expect(monthShort(12)).toBe('Dec')
    expect(monthLong(5)).toBe('May')
    expect(monthLong(9)).toBe('September')
    expect(monthShort(13)).toBeNull()
    expect(monthOf('2026-09-29')).toBe(9)
    expect(dayLabel('2026-09-29')).toBe('Sep 29')
    expect(dayLabel('2026-11-08')).toBe('Nov 8')
    expect(dayLong('2026-09-29')).toBe('September 29')
    expect(dayLabel('nope')).toBeNull()
  })

  test('ordinals', () => {
    expect([1, 2, 3, 4, 5, 6, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '5th', '6th', '11th', '12th', '13th', '21st', '22nd', '101st'],
    )
  })

  test('plural', () => {
    expect(plural(1, 'round')).toBe('1 round')
    expect(plural(3, 'round')).toBe('3 rounds')
    expect(plural(1200, 'hole')).toBe('1,200 holes')
  })

  test('shortName drops the club suffix, keeps short names, fixes ALL CAPS', () => {
    expect(shortName('Papago Golf Club')).toBe('Papago')
    expect(shortName('Encanto Golf Course')).toBe('Encanto')
    expect(shortName('Desert Willow Golf Resort')).toBe('Desert Willow')
    expect(shortName('Riverside Golf & Country Club')).toBe('Riverside')
    expect(shortName('Oak Hills Golf and Country Club')).toBe('Oak Hills')
    expect(shortName('Lakeside Country Club')).toBe('Lakeside')
    expect(shortName('Pine Links Golf Links')).toBe('Pine Links')
    expect(shortName('Mesa CC')).toBe('Mesa')
    expect(shortName('Mesa C.C.')).toBe('Mesa')
    expect(shortName('Ox GC')).toBe('Ox GC')
    expect(shortName('PEBBLE CREEK GOLF CLUB')).toBe('Pebble Creek')
    expect(shortName('  ')).toBeNull()
    expect(shortName(null)).toBeNull()
  })

  // A club named after a state read as the state ("Colorado" under
  // "Across 3 states", and in "Farthest apart: Colorado and ..."): it keeps
  // a short suffix
  test('shortName keeps a suffix on a name that would read as a place', () => {
    expect(shortName('Colorado Golf Club')).toBe('Colorado GC')
    expect(shortName('Virginia CC')).toBe('Virginia CC')
    expect(shortName('Maryland Golf & Country Club')).toBe('Maryland CC')
    expect(shortName('NEW MEXICO GOLF CLUB')).toBe('New Mexico GC')
    expect(shortName('Scotland Golf Links')).toBe('Scotland GC')
    expect(shortName('Ohio C.C.')).toBe('Ohio CC')
    // a place with more to its name is still cut as before
    expect(shortName('Arizona Biltmore Golf Club')).toBe('Arizona Biltmore')
    expect(shortName('Mesa CC')).toBe('Mesa')
    // a bare state name with no suffix to cut stays as it is
    expect(shortName('Colorado')).toBe('Colorado')
  })

  test('localDateString is the phone\'s own date', () => {
    expect(localDateString(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31')
    expect(localDateString(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  test('truncate', () => {
    expect(truncate('Ken McDonald', 9)).toBe('Ken McDo…')
    expect(truncate('Papago', 9)).toBe('Papago')
  })
})
