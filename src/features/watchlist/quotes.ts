import { stockSymbol, type Quote, type QuoteItem } from '../../../shared/api'
import { request } from '../../data/api'

export function requestQuotes(symbols: string[], signal: AbortSignal) {
  return request<QuoteItem[]>(
    `/api/quotes?symbols=${symbols.join(',')}`,
    signal,
  )
}

export interface WatchlistQuote {
  quote: Quote | null
  failed: boolean
}

export function isUsableQuote(
  quote: Quote | null | undefined,
): quote is Quote & { price: string; quoteTime: string } {
  return !!(quote?.price && quote.quoteTime)
}

export function quoteStatusFor(
  item: WatchlistQuote | undefined,
  loading: boolean,
  error?: string,
) {
  if (loading || !(error || item?.failed || !item?.quote)) return null
  return isUsableQuote(item?.quote) ? '更新失败' : '行情暂不可用'
}

// Apply only results for the requested symbols. A failed refresh keeps its last quote.
export function reconcileQuotes(
  symbols: string[],
  previous: Record<string, WatchlistQuote>,
  incoming: QuoteItem[],
): Record<string, WatchlistQuote> {
  const updates = new Map(incoming.map((item) => [item.symbol, item]))
  return Object.fromEntries(
    symbols.map((symbol) => {
      const item = updates.get(symbol)
      const last = previous[symbol]?.quote ?? null
      const quote = item?.quote
      if (!quote || item.error || stockSymbol(quote) !== symbol)
        return [symbol, { quote: last, failed: true }]
      if (isUsableQuote(quote)) return [symbol, { quote, failed: false }]
      return [
        symbol,
        { quote: isUsableQuote(last) ? last : quote, failed: true },
      ]
    }),
  )
}
