import { describe, expect, it } from 'vitest'
import { countdown, formatDate, formatNumber, formatStatNumber, timeUntil } from './utils'

describe('mission date helpers', () => {
  it('preserves coarse launch precision (EN épinglé)', () => {
    expect(formatDate('2030-09-01T00:00:00Z', 'Month', 'en')).toBe('September 2030')
    expect(formatDate('2030-01-01T00:00:00Z', 'Year', 'en')).toBe('2030')
    expect(formatDate('2030-09-01T00:00:00Z', 'Month', 'fr')).toBe('septembre 2030')
  })
  it('calculates a launch countdown', () => {
    const now = Date.parse('2030-01-01T00:00:00Z')
    expect(countdown('2030-01-03T02:03:04Z', now)).toEqual({
      days: 2,
      hours: 2,
      minutes: 3,
      seconds: 4,
    })
  })
  it('formats future refresh estimates in both locales', () => {
    const now = Date.parse('2030-01-01T00:00:00Z')
    expect(timeUntil('2030-01-01T01:42:00Z', now, 'en')).toContain('1')
    expect(timeUntil('2030-01-01T01:42:00Z', now, 'en')).toContain('hr')
    expect(timeUntil('2029-12-31T23:59:00Z', now, 'en')).toBe('now')
    expect(timeUntil('2029-12-31T23:59:00Z', now, 'fr')).toBe('maintenant')
  })
})

describe('formatNumber', () => {
  it('formats a normal number per locale', () => {
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber(8100, 1)).toBe('8,100.0')
    expect(formatNumber(1234567, 0, 'fr').replace(/\s+/g, ' ')).toBe('1 234 567')
    expect(formatStatNumber(98.38, 2, 'fr').replace(/\s+/g, ' ')).toBe('98,38')
  })
  it('returns an em dash for non-finite values', () => {
    expect(formatNumber(NaN)).toBe('—')
    expect(formatNumber(Infinity)).toBe('—')
    expect(formatNumber(-Infinity)).toBe('—')
  })
})
