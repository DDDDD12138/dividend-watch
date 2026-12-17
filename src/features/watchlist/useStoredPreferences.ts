import { useCallback, useEffect, useRef, useState } from 'react'
import type { Preferences } from './model'
import { migrateWatchlistMarkets } from './migrateWatchlistMarkets'
import { readPreferences, writePreferences } from './preferencesStorage'
import { createYieldStore } from './yieldStore'

type Change = (current: Preferences) => Preferences

export function useStoredPreferences() {
  const [initial] = useState(readPreferences)
  const [{ entries, sort }, setList] = useState(() => ({
    entries: initial.preferences.entries,
    sort: initial.preferences.sort,
  }))
  const [yieldStore] = useState(() =>
    createYieldStore(initial.preferences.expectedYield),
  )
  const latest = useRef(initial.preferences)
  const [storageError, setStorageError] = useState(initial.error)

  const apply = useCallback(
    (change: Change) => {
      const previous = latest.current
      const next = change(previous)
      if (next === previous) return false
      latest.current = next
      // A yield-only save must not rebuild the watchlist or re-run its ranking.
      if (next.entries !== previous.entries || next.sort !== previous.sort)
        setList({ entries: next.entries, sort: next.sort })
      if (next.expectedYield !== previous.expectedYield)
        yieldStore.publish(next.expectedYield)
      return true
    },
    [yieldStore],
  )

  useEffect(() => {
    const controller = new AbortController()
    void migrateWatchlistMarkets(
      initial,
      controller.signal,
      (change, error) => {
        apply(change)
        if (error) setStorageError(error)
      },
    )
    return () => controller.abort()
  }, [initial, apply])

  function update(change: Change) {
    if (!apply(change)) return false
    setStorageError(writePreferences(latest.current))
    return true
  }

  return { entries, sort, yieldStore, update, storageError }
}
