import { useCallback, useEffect, useRef, useState } from 'react'
import type { Preferences } from './model'
import { migrateWatchlistMarkets } from './migrateWatchlistMarkets'
import { readPreferences, writePreferences } from './preferencesStorage'

type Change = (current: Preferences) => Preferences

export function useStoredPreferences() {
  const [initial] = useState(readPreferences)
  const [preferences, setPreferences] = useState(initial.preferences)
  const latest = useRef(initial.preferences)
  const [storageError, setStorageError] = useState(initial.error)

  const apply = useCallback((change: Change) => {
    const next = change(latest.current)
    if (next === latest.current) return false
    latest.current = next
    setPreferences(next)
    return true
  }, [])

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

  return { preferences, update, storageError }
}
