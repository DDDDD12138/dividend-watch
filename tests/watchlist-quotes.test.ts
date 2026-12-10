import { expect, it } from 'vitest'
import type { QuoteItem } from '../shared/api'
import { reconcileQuotes } from '../src/features/watchlist/quotes'

function item(symbol: string, price = '10'): QuoteItem {
  const code = symbol.slice(2)
  return {
    symbol,
    quote: {
      code,
      name: `公司${code}`,
      market: 'SH',
      price,
      quoteTime: '2026-10-27T10:00:00+08:00',
      currency: 'CNY',
      issues: [],
    },
    error: null,
  }
}

it('retains only earlier quotes on a missing batch and marks them failed', () => {
  const previous = reconcileQuotes(['sh600000'], {}, [item('sh600000')])
  const pending = reconcileQuotes(['sh600000', 'sh600001'], previous, [])
  expect(pending['sh600000']).toEqual({
    quote: previous['sh600000'].quote,
    failed: true,
  })
  expect(pending['sh600001']).toEqual({ quote: null, failed: true })
  const updated = reconcileQuotes(['sh600000', 'sh600001'], pending, [
    item('sh600000', '12'),
    item('sh600001'),
  ])
  expect(updated['sh600000'].quote?.price).toBe('12')
  expect(updated['sh600001'].quote?.name).toBe('公司600001')
})

it('cleans removed companies and ignores their responses, including after re-adding', () => {
  const previous = reconcileQuotes(['sh600000', 'sh600001'], {}, [
    item('sh600000'),
    item('sh600001'),
  ])
  const removed = reconcileQuotes(['sh600001'], previous, [item('sh600000')])
  expect(Object.keys(removed)).toEqual(['sh600001'])
  expect(
    reconcileQuotes(['sh600000', 'sh600001'], removed, [])['sh600000'],
  ).toEqual({ quote: null, failed: true })
  expect(reconcileQuotes([], previous, [])).toEqual({})
})

it('keeps the last quote on individual failure while preserving the failure indication', () => {
  const previous = reconcileQuotes(['sh600000'], {}, [item('sh600000')])
  const failed = reconcileQuotes(['sh600000', 'sh600001'], previous, [
    ...['sh600000', 'sh600001'].map((symbol): QuoteItem => ({
      symbol,
      quote: null,
      error: { code: 'QUOTE_UNAVAILABLE' },
    })),
  ])
  expect(failed['sh600000']).toEqual({
    quote: previous['sh600000'].quote,
    failed: true,
  })
  expect(failed['sh600001']).toEqual({ quote: null, failed: true })
  const recovered = reconcileQuotes(['sh600000'], failed, [
    item('sh600000', '11'),
  ])
  expect(recovered['sh600000'].failed).toBe(false)
  expect(recovered['sh600000'].quote?.price).toBe('11')
})

it.each(['price', 'quoteTime'] as const)(
  'does not replace a usable quote with missing %s',
  (field) => {
    const previous = reconcileQuotes(['sh600000'], {}, [item('sh600000')])
    const incomplete = item('sh600000')
    incomplete.quote![field] = null
    const updated = reconcileQuotes(['sh600000'], previous, [incomplete])
    expect(updated['sh600000']).toEqual({
      quote: previous['sh600000'].quote,
      failed: true,
    })
    const first = reconcileQuotes(['sh600000'], {}, [incomplete])
    expect(first['sh600000'].quote?.name).toBe('公司600000')
    expect(first['sh600000'].failed).toBe(true)
  },
)

it('rejects a quote whose market differs from its result symbol, even for the same code', () => {
  const wrongMarket = item('sz000001')
  expect(reconcileQuotes(['sz000001'], {}, [wrongMarket])['sz000001']).toEqual({
    quote: null,
    failed: true,
  })
})
