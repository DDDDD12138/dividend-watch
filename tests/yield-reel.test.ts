import { describe, expect, it } from 'vitest'
import {
  createYieldScale,
  extra,
  formatYield,
  motion,
  nearest,
  pitch,
  reelItemStyle,
  velocity,
} from '../src/features/watchlist/yieldReel'

describe('expected yield reel', () => {
  it('preserves the original fractional offset without floating point drift', () => {
    const scale = createYieldScale('6.2500')
    expect([-1, 0, 1, 10].map(scale.value)).toEqual([
      '6.15',
      '6.25',
      '6.35',
      '7.25',
    ])
    expect(createYieldScale('9.95').value(1)).toBe('10.05')
    expect(createYieldScale('0.12345678').value(998)).toBe('99.92345678')
  })

  it('only pads integral values for display', () => {
    const next = createYieldScale('5.9').value(1)
    expect(next).toBe('6')
    expect(formatYield(next)).toBe('6.0')
    expect(formatYield('6.25000000')).toBe('6.25')
    expect(formatYield('99.12345678')).toBe('99.12345678')
  })

  it.each(['0.01', '0.01000001', '5.5', '6.25', '99.99999999', '100'])(
    'reaches each boundary exactly once from %s and clamps overshoot',
    (start) => {
      const { min, max, value, limit } = createYieldScale(start)
      expect(value(0)).toBe(start)
      expect(limit(min - 1)).toBe(min)
      expect(limit(max + 1)).toBe(max)
      expect(value(min - 1)).toBe('0.01')
      expect(value(min)).toBe('0.01')
      expect(Number(value(min + 1))).toBeGreaterThan(0.01)
      expect(Number(value(max - 1))).toBeLessThan(100)
      expect(value(max)).toBe('100')
      expect(value(max + 1)).toBe('100')
    },
  )

  it('keeps fractional drag positions until snapping to the nearest step', () => {
    const { limit } = createYieldScale('5.5')
    expect(limit(-1.5)).toBe(-1.5)
    expect([-1.5, -0.5, -0.49, 0.49, 0.5, 1.5].map(nearest)).toEqual([
      -2, -1, 0, 0, 1, 2,
    ])
  })

  it.each(['', '0', '0.009', '100.00000001', '6.123456789'])(
    'rejects an invalid starting yield %s',
    (start) => {
      expect(() => createYieldScale(start)).toThrow()
    },
  )
})

describe('yield reel gestures', () => {
  it('measures recent motion independently of event frequency and stops on a pause', () => {
    expect(velocity([], 0)).toBe(0)
    for (const interval of [10, 30, 60]) {
      const points = Array.from({ length: 120 / interval + 1 }, (_, i) => ({
        t: i * interval,
        y: 240 - 2 * i * interval,
      }))
      expect(velocity(points, 120)).toBeCloseTo(2)
      expect(velocity(points, 173)).toBeCloseTo(0.8)
      expect(velocity(points, 195)).toBe(0)
    }
  })

  it('reserves inertia for intentional flicks and caps their extra travel', () => {
    for (const direction of [-1, 1]) {
      expect(extra(direction * pitch, direction * 5)).toBe(0)
      expect(extra(direction * 48, direction * 5)).toBe(0)
      expect(extra(direction * 120, direction * 0.3)).toBe(0)
      expect(extra(direction * 120, -direction * 3)).toBe(0)
      expect(extra(direction * 120, direction * 3)).toBe(direction * 5)
    }
  })

  it('matches the projected row spacing and carries release speed into the glide', () => {
    expect(pitch).toBe(Math.round(108 * Math.sin(0.36)))
    for (const speed of [-2, -1.2, 1.2, 2]) {
      const distance = Math.sign(speed) * 120
      const from = distance / pitch
      const delta = nearest(from + extra(distance, speed)) - from
      const { ms, progress } = motion(delta, speed, 'glide')
      expect((progress(0.001) * delta * pitch) / (0.001 * ms)).toBeCloseTo(
        speed,
        2,
      )
    }
  })

  it.each(['step', 'snap', 'glide'] as const)(
    'lands without overshoot for %s',
    (kind) => {
      for (const delta of [-2, 0, 0.15, 4]) {
        const { ms, progress } = motion(delta, delta * 10, kind)
        expect(ms).toBeGreaterThan(0)
        expect(ms).toBeLessThanOrEqual(250)
        expect(progress(0)).toBe(0)
        expect(progress(1)).toBeCloseTo(1)
        const frames = Array.from({ length: 21 }, (_, i) => progress(i / 20))
        expect(frames.every((n, i) => i === 0 || n >= frames[i - 1])).toBe(true)
      }
    },
  )

  it('fades and scales the neighboring rows symmetrically', () => {
    expect(reelItemStyle(0)).toMatchObject({ opacity: 1, focus: 1 })
    expect(reelItemStyle(-1).opacity).toBeCloseTo(0.55)
    expect(reelItemStyle(2).opacity).toBeCloseTo(0.2)
    expect(reelItemStyle(3).opacity).toBe(0)
    expect(reelItemStyle(-0.5).focus).toBe(reelItemStyle(0.5).focus)
  })
})
