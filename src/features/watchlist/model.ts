import type {
  DividendSummary,
  Market,
  StockIdentity,
  Quote,
} from '../../../shared/api'
import { calculateMetrics, units } from '../../../shared/money'
import type { Resource } from '../../data/api'
import { isUsableQuote, type WatchlistQuote } from './quotes'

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
export function stockRowData(
  summary: Resource<DividendSummary>,
  item: (WatchlistQuote & { loading: boolean; error?: string }) | undefined,
  expectedYield: string,
) {
  const metrics = metricsFor(
    summary.response?.data.referenceDividend.cashPerShare,
    item?.quote,
    expectedYield,
  )
  // Only the original response and quote need object identity across stream updates.
  return {
    dividendResponse: summary.response,
    dividendLoading: summary.loading,
    dividendError: summary.error,
    quote: item?.quote ?? null,
    quoteLoading: item?.loading ?? false,
    quoteFailed: item?.failed ?? false,
    quoteError: item?.error,
    ...metrics,
  }
}
export function compareYields(a: string | undefined, b: string | undefined) {
  if (a === undefined) return b === undefined ? 0 : 1
  if (b === undefined) return -1
  const left = units(a),
    right = units(b)
  return left === right ? 0 : left > right ? -1 : 1
}
