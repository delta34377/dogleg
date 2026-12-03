import { isAbroad, normalizeState, stateName, STATE_NAMES } from './states'

describe('states', () => {
  test('50 states and DC', () => {
    expect(Object.keys(STATE_NAMES)).toHaveLength(51)
  })

  test('normalizeState takes a code or a name in any case', () => {
    expect(normalizeState('Arizona')).toBe('AZ')
    expect(normalizeState('arizona')).toBe('AZ')
    expect(normalizeState(' az ')).toBe('AZ')
    expect(normalizeState('AZ')).toBe('AZ')
    expect(normalizeState('New York')).toBe('NY')
    expect(normalizeState('district of columbia')).toBe('DC')
    expect(normalizeState('Ontario')).toBeNull()
    expect(normalizeState('ON')).toBeNull()
    expect(normalizeState('')).toBeNull()
    expect(normalizeState(null)).toBeNull()
  })

  test('stateName', () => {
    expect(stateName('AZ')).toBe('Arizona')
    expect(stateName('XX')).toBeNull()
  })

  test('isAbroad only for a given country that is not the US', () => {
    expect(isAbroad(null, 'AZ')).toBe(false)
    expect(isAbroad(null, null)).toBe(false)
    expect(isAbroad('USA', 'AZ')).toBe(false)
    expect(isAbroad('United States of America', null)).toBe(false)
    expect(isAbroad('u.s.', null)).toBe(false)
    expect(isAbroad('Canada', 'ON')).toBe(true)
    expect(isAbroad('Mexico', null)).toBe(true)
  })
})
