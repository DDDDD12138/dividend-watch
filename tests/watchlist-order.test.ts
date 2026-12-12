import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveOrder } from '../src/features/watchlist/order'
import {
  readYieldOrder,
  writeYieldOrder,
  YIELD_ORDER_KEY,
} from '../src/features/watchlist/orderStorage'

const codes = ['601939', '601398', '601988']
const order = [...codes].reverse()

describe('ranking the current watchlist', () => {
  const values = new Map([
    ['601939', '0.09'],
    ['601398', '0.05'],
    ['601988', '0.06'],
  ])
  const yieldFor = (code: string) => values.get(code)

  it('keeps the last ranking until the refresh settles, including retained values', () => {
    expect(resolveOrder(order, codes, true, yieldFor)).toBe(order)
    expect(resolveOrder(order, codes, false, yieldFor)).toEqual([
      '601939',
      '601988',
      '601398',
    ])
  })

  it('ranks valid values including zero before unavailable ones', () => {
    const yields = new Map([
      ['601939', '0.06'],
      ['601398', '0'],
    ])
    expect(
      resolveOrder(order, codes, false, (code) => yields.get(code)),
    ).toEqual(codes)
  })

  it('preserves the ranking for equal yields, unknown yields and unchanged membership', () => {
    for (const value of ['0.05', undefined]) {
      expect(resolveOrder(order, [...codes], false, () => value)).toBe(order)
    }
  })

  it('preserves the relative order of unknown companies', () => {
    expect(
      resolveOrder(order, codes, false, (code) =>
        code === '601939' ? '0.04' : undefined,
      ),
    ).toEqual(['601939', '601988', '601398'])
  })

  it('drops removed companies even when they still have a yield and immediately ranks remaining results', () => {
    expect(resolveOrder(order, ['601398', '601988'], false, yieldFor)).toEqual([
      '601988',
      '601398',
    ])
    expect(resolveOrder(order, [], false, yieldFor)).toEqual([])
  })

  it('appends newly followed or re-added companies until their results arrive', () => {
    const removed = resolveOrder(order, ['601398', '601988'], true, yieldFor)
    const added = resolveOrder(removed, codes, true, yieldFor)
    expect(added).toEqual(['601988', '601398', '601939'])
    expect(resolveOrder(added, codes, false, yieldFor)).toEqual([
      '601939',
      '601988',
      '601398',
    ])
  })
})
describe('order persistence', () => {
  const stored = new Map<string, string>()
  const setItem = vi.fn((key: string, value: string) => stored.set(key, value))
  beforeEach(() => {
    stored.clear()
    setItem.mockClear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem,
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads and normalizes the saved sequence without writing', () => {
    expect(readYieldOrder(codes)).toEqual({ order: codes, error: '' })
    stored.set(YIELD_ORDER_KEY, '["601988","600000","601939"]')
    expect(readYieldOrder(codes)).toEqual({
      order: ['601988', '601939', '601398'],
      error: '',
    })
    expect(setItem).not.toHaveBeenCalled()
  })

  it('saves only codes, skips identical writes and supports clearing', () => {
    expect(writeYieldOrder(order)).toBe('')
    expect(writeYieldOrder([...order])).toBe('')
    expect(setItem).toHaveBeenCalledTimes(1)
    expect([...stored.entries()]).toEqual([
      [YIELD_ORDER_KEY, JSON.stringify(order)],
    ])
    expect(readYieldOrder(codes).order).toEqual(order)
    writeYieldOrder([])
    expect(readYieldOrder(codes).order).toEqual(codes)
  })

  it.each([
    'invalid',
    'null',
    '{}',
    '[601939]',
    '["601939","601939"]',
    '["bad"]',
  ])('reports invalid storage without rewriting it: %s', (text) => {
    stored.set(YIELD_ORDER_KEY, text)
    expect(readYieldOrder(codes)).toEqual({
      order: codes,
      error: '排序记录读取失败',
    })
    expect(setItem).not.toHaveBeenCalled()
  })

  it('reports unavailable storage without interrupting the page', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('Denied')
      },
    })
    expect(readYieldOrder(codes)).toEqual({
      order: codes,
      error: '排序记录读取失败',
    })
    expect(writeYieldOrder(order)).toBe('排序记录保存失败')
  })

  it('can save the same ranking after a previous write failure', () => {
    setItem.mockImplementationOnce(() => {
      throw new Error('Quota exceeded')
    })
    expect(writeYieldOrder(order)).toBe('排序记录保存失败')
    expect(writeYieldOrder(order)).toBe('')
    expect(readYieldOrder(codes).order).toEqual(order)
  })
})
