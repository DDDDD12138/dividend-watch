import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/api'
import {
  compareYields,
  metricsFor,
  validYield,
} from '../src/features/watchlist/model'

describe('watchlist settings and derived data', () => {
  it('rejects incomplete or out of range input without changing the saved yield', () => {
    for (const value of ['', '.', '5.', '-1', '0', '100.01', '1e1'])
      expect(validYield(value)).toBe(false)
    for (const value of ['0.01', '5.5', '100'])
      expect(validYield(value)).toBe(true)
  })
  it('sorts unknown yields last while keeping equal values stable', () => {
    expect(['0', undefined, '0.055', '0.04'].sort(compareYields)).toEqual([
      '0.055',
      '0.04',
      '0',
      undefined,
    ])
    expect(compareYields('0.05', '0.050')).toBe(0)
    expect(compareYields(undefined, '0')).toBe(1)
  })
  it('does not calculate with an undated quote', () => {
    const quote = { price: '8', quoteTime: null } as Quote
    expect(metricsFor('0.4', quote, '5.5')).toBeNull()
    expect(
      metricsFor(
        '0.4',
        { ...quote, quoteTime: '2026-10-20T15:00:00+08:00' },
        '5.5',
      )?.targetPrice,
    ).toBe('7.27')
  })
  it('does not derive any valuation from older annual sums when the previous year is unavailable', () => {
    const quote = {
      price: '10',
      quoteTime: '2026-10-25T10:00:00+08:00',
    } as Quote
    expect(metricsFor(null, quote, '5.5')).toBeNull()
    expect(metricsFor(undefined, quote, '5.5')).toBeNull()
    expect(metricsFor('0.4', undefined, '5.5')).toBeNull()
  })
})
