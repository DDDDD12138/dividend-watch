import { useEffect, useState } from 'react'
import type { ApiResponse, Company } from '../../../shared/api'
import { request } from '../../data/api'
import type { Preferences } from './model'
import { readPreferences, writePreferences } from './preferencesStorage'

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
  const [initial] = useState(readPreferences)
  const [preferences, setPreferences] = useState(initial.preferences)
  const [storageError, setStorageError] = useState(initial.error)
  useEffect(() => initial.persistMigration?.(), [initial])
  function update(next: Preferences) {
    setPreferences(next)
    setStorageError(writePreferences(next))
  }
  return { preferences, update, storageError }
}
