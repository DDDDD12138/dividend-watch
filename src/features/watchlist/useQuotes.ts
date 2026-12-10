import { useEffect, useRef, useState } from 'react'
import type { ApiResponse, QuoteItem } from '../../../shared/api'
import { requestError } from '../../data/api'
import { reconcileQuotes, requestQuotes, type WatchlistQuote } from './quotes'

interface QuoteState extends WatchlistQuote {
  error?: string
  fetchedAt?: string
  revision: number
}

export function useQuotes(symbols: string[], revision: number) {
  const key = symbols.join(',')
  const [snapshot, setSnapshot] = useState<{
    key: string
    items: Record<string, QuoteState>
  }>({ key, items: {} })
  if (snapshot.key !== key) {
    const wanted = new Set(symbols)
    setSnapshot({
      key,
      items: Object.fromEntries(
        Object.entries(snapshot.items).filter(([symbol]) => wanted.has(symbol)),
      ),
    })
  }
  // Entries remain after completion so membership changes only request new symbols.
  const owners = useRef(new Map<string, AbortController>())
  const lastRevision = useRef(revision)

  useEffect(() => {
    const requests = owners.current
    return () => {
      for (const controller of new Set(requests.values())) controller.abort()
      requests.clear()
    }
  }, [])

  useEffect(() => {
    const currentSymbols = key ? key.split(',') : []
    const wanted = new Set(currentSymbols)
    const requests = owners.current
    const previousControllers = new Set(requests.values())
    if (lastRevision.current !== revision) {
      requests.clear()
      lastRevision.current = revision
    }
    for (const symbol of requests.keys()) {
      if (!wanted.has(symbol)) requests.delete(symbol)
    }
    const retainedControllers = new Set(requests.values())
    for (const controller of previousControllers) {
      if (!retainedControllers.has(controller)) controller.abort()
    }
    const added = currentSymbols.filter((symbol) => !requests.has(symbol))
    if (!added.length) return

    const controller = new AbortController()
    for (const symbol of added) requests.set(symbol, controller)

    function settle(response?: ApiResponse<QuoteItem[]>, error?: string) {
      if (controller.signal.aborted) return
      setSnapshot((previous) => {
        const visible = new Set(previous.key.split(','))
        const activeSymbols = added.filter(
          (symbol) =>
            visible.has(symbol) && requests.get(symbol) === controller,
        )
        if (!activeSymbols.length) return previous
        const updated = reconcileQuotes(
          activeSymbols,
          previous.items,
          response?.data ?? [],
        )
        const next = { ...previous.items }
        for (const symbol of activeSymbols) {
          next[symbol] = {
            ...updated[symbol],
            fetchedAt:
              response?.meta.fetchedAt ?? previous.items[symbol]?.fetchedAt,
            error,
            revision,
          }
        }
        return { ...previous, items: next }
      })
    }
    void requestQuotes(added, controller.signal).then(
      (response) => settle(response),
      (error: unknown) => settle(undefined, requestError(error)),
    )
  }, [key, revision])

  const items = Object.fromEntries(
    symbols.map((symbol) => {
      const item = snapshot.items[symbol]
      return [
        symbol,
        {
          quote: item?.quote ?? null,
          failed: item?.failed ?? false,
          fetchedAt: item?.fetchedAt,
          loading: !item || item.revision !== revision,
          error: item?.revision === revision ? item.error : undefined,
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
