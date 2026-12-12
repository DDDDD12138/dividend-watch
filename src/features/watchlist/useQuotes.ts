import { MAX_QUOTE_SYMBOLS } from '../../../shared/batches'
import type { ApiResponse, QuoteItem } from '../../../shared/api'
import { requestError } from '../../data/api'
import { reconcileQuotes, requestQuotes, type WatchlistQuote } from './quotes'
import { useWatchlistBatch, type WatchlistLoader } from './useWatchlistBatch'

interface QuoteState extends WatchlistQuote {
  error?: string
  fetchedAt?: string
}

const loadQuotes: WatchlistLoader<QuoteState> = async (
  symbols,
  signal,
  publish,
) => {
  let response: ApiResponse<QuoteItem[]> | undefined
  let error: string | undefined
  try {
    response = await requestQuotes(symbols, signal)
  } catch (cause) {
    error = requestError(cause)
  }
  publish((previous) => {
    const quotes = reconcileQuotes(symbols, previous, response?.data ?? [])
    return Object.fromEntries(
      symbols.map((symbol) => [
        symbol,
        {
          ...quotes[symbol],
          fetchedAt: response?.meta.fetchedAt ?? previous[symbol]?.fetchedAt,
          error,
        },
      ]),
    )
  })
}

export function useQuotes(symbols: string[], revision: number) {
  const snapshot = useWatchlistBatch(
    symbols,
    revision,
    MAX_QUOTE_SYMBOLS,
    loadQuotes,
  )
  const items = Object.fromEntries(
    symbols.map((symbol) => {
      const item = snapshot.items[symbol]
      const loading = snapshot.loading(symbol)
      return [
        symbol,
        {
          quote: item?.quote ?? null,
          failed: item?.failed ?? false,
          fetchedAt: item?.fetchedAt,
          loading,
          error: loading ? undefined : item?.error,
        },
      ]
    }),
  )
  const values = Object.values(items)
  return {
    items,
    loading: values.some((item) => item.loading),
    error: values.find((item) => item.error)?.error,
    fetchedAt: values
      .flatMap((item) => (item.fetchedAt ? [item.fetchedAt] : []))
      .sort()
      .at(-1),
  }
}
