import { useEffect, useReducer } from 'react'
import { metricsFor } from './model'
import { resolveOrder } from './order'
import { readYieldOrder, writeYieldOrder } from './orderStorage'
import { useQuotes } from './useQuotes'
import { useWatchlistDividends } from './useWatchlistDividends'

type Ranking = ReturnType<typeof readYieldOrder>

function rememberOrder(
  previous: Ranking,
  { order, error = previous.error }: { order: string[]; error?: string },
): Ranking {
  if (previous.order === order && previous.error === error) return previous
  return { order, error }
}

export function useWatchlistRows(
  codes: string[],
  symbolByCode: ReadonlyMap<string, string>,
  revision: number,
  expectedYield: string,
) {
  const quotes = useQuotes([...symbolByCode.values()], revision)
  const summaries = useWatchlistDividends(codes, revision)
  const items = Object.fromEntries(
    codes.map((code) => {
      const symbol = symbolByCode.get(code)
      const item = symbol ? quotes.items[symbol] : undefined
      const summary = summaries[code]
      const metrics = metricsFor(
        summary.response?.data.referenceDividend.cashPerShare,
        item?.quote,
        expectedYield,
      )
      return [code, { item, summary, metrics }]
    }),
  )

  const loading =
    quotes.loading || codes.some((code) => summaries[code].loading)
  const [saved, remember] = useReducer(rememberOrder, codes, readYieldOrder)
  const order = resolveOrder(
    saved.order,
    codes,
    loading,
    (code) => items[code].metrics?.referenceYield,
  )

  // Keep membership current while loading, but only persist a settled ranking.
  useEffect(() => {
    remember({ order, error: loading ? undefined : writeYieldOrder(order) })
  }, [order, loading])

  return { items, quotes, order, loading, error: saved.error }
}
