import type { Market, StockIdentity, Quote } from '../../../shared/api'
import { calculateMetrics, units } from '../../../shared/money'
import { isUsableQuote } from './quotes'

export interface WatchlistEntry {
  code: string
  market: Market | null
}
export function hasMarket(entry: WatchlistEntry): entry is StockIdentity {
  return entry.market !== null
}
export interface Preferences {
  entries: WatchlistEntry[]
  expectedYield: string
  sort: 'added' | 'yield'
}
export const defaultPreferences: Preferences = {
  entries: [],
  expectedYield: '5.5',
  sort: 'added',
}
export function validYield(value: string): boolean {
  try {
    calculateMetrics(null, null, value)
    return true
  } catch {
    return false
  }
}
export function metricsFor(
  cashPerShare: string | null | undefined,
  quote: Quote | null | undefined,
  expectedYield: string,
) {
  return calculateMetrics(
    cashPerShare ?? null,
    isUsableQuote(quote) ? quote.price : null,
    expectedYield,
  )
}
export function compareYields(a: string | undefined, b: string | undefined) {
  if (a === undefined) return b === undefined ? 0 : 1
  if (b === undefined) return -1
  const left = units(a),
    right = units(b)
  return left === right ? 0 : left > right ? -1 : 1
}
