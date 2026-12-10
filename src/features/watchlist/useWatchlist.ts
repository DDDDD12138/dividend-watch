import { useEffect, useMemo, useState } from 'react'
import {
  MAX_WATCHLIST_SIZE,
  stockSymbol,
  type ApiResponse,
  type Company,
  type StockIdentity,
} from '../../../shared/api'
import { request } from '../../data/api'
import { hasMarket, type Preferences } from './model'
import { useStoredPreferences } from './useStoredPreferences'

export function useCompanySearch(
  query: string,
  composing: boolean,
  revision: number,
) {
  const text = query.trim()
  const key = `${text}:${revision}`
  const [state, setState] = useState<{
    key: string
    response?: ApiResponse<Company[]>
    error?: string
  }>()
  useEffect(() => {
    if (!text || composing) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void request<Company[]>(
        `/api/companies?q=${encodeURIComponent(text)}`,
        controller.signal,
      ).then(
        (response) => {
          if (!controller.signal.aborted) setState({ key, response })
        },
        () => {
          if (!controller.signal.aborted)
            setState({ key, error: '搜索暂不可用，请重试' })
        },
      )
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [text, key, composing])
  const current = !composing && text && state?.key === key ? state : undefined
  return {
    response: current?.response,
    error: current?.error,
    loading: !!text && !composing && !current,
  }
}
export function usePreferences() {
  const { preferences, update, storageError } = useStoredPreferences()
  function add({ code, market }: StockIdentity) {
    return update((latest) => {
      if (
        latest.entries.length >= MAX_WATCHLIST_SIZE ||
        latest.entries.some((entry) => entry.code === code)
      )
        return latest
      return { ...latest, entries: [...latest.entries, { code, market }] }
    })
  }
  function remove(code: string) {
    update((latest) => ({
      ...latest,
      entries: latest.entries.filter((entry) => entry.code !== code),
    }))
  }
  const companies = useMemo(
    () => ({
      symbolByCode: new Map(
        preferences.entries
          .filter(hasMarket)
          .map((entry) => [entry.code, stockSymbol(entry)]),
      ),
      codes: preferences.entries.map((entry) => entry.code),
    }),
    [preferences.entries],
  )
  return {
    companies,
    expectedYield: preferences.expectedYield,
    sort: preferences.sort,
    setExpectedYield: (expectedYield: string) =>
      update((latest) => ({ ...latest, expectedYield })),
    setSort: (sort: Preferences['sort']) =>
      update((latest) => ({ ...latest, sort })),
    add,
    remove,
    storageError,
  }
}
