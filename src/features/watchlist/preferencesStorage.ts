import { MAX_WATCHLIST_SIZE } from '../../../shared/api'
import {
  defaultPreferences,
  hasMarket,
  validYield,
  type Preferences,
  type WatchlistEntry,
} from './model'

const STORAGE_KEY = 'dividend-watch.preferences'

function isEntry(value: unknown): value is WatchlistEntry {
  if (typeof value !== 'object' || value === null) return false
  const { code, market } = value as Record<string, unknown>
  return (
    typeof code === 'string' &&
    /^\d{6}$/.test(code) &&
    (market === null || market === 'SH' || market === 'SZ' || market === 'BJ')
  )
}

function parsePreferences(
  entries: unknown,
  expectedYield: unknown,
  sort: unknown,
): Preferences {
  if (
    !Array.isArray(entries) ||
    entries.length > MAX_WATCHLIST_SIZE ||
    !entries.every(isEntry) ||
    new Set(entries.map((entry) => entry.code)).size !== entries.length
  )
    throw new Error('Invalid watchlist entries')
  if (typeof expectedYield !== 'string' || !validYield(expectedYield))
    throw new Error('Invalid expected yield')
  if (sort !== 'added' && sort !== 'yield') throw new Error('Invalid sort')
  return { entries, expectedYield, sort }
}

function storePreferences(preferences: Preferences) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ version: 2, ...preferences }),
  )
}

export function writePreferences(preferences: Preferences): string {
  try {
    storePreferences(preferences)
    return ''
  } catch {
    return '本地保存失败，本次修改仅在当前页面有效。'
  }
}

function persistMigrationIfUnchanged(
  original: string,
  preferences: Preferences,
) {
  try {
    if (localStorage.getItem(STORAGE_KEY) !== original) return
    storePreferences(preferences)
  } catch {
    // Keep using the migrated preferences in memory and retry on the next visit.
  }
}

export function readPreferences(): {
  preferences: Preferences
  error: string
  persistMigration?: () => void
} {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === null) return { preferences: defaultPreferences, error: '' }
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'object' || value === null)
      throw new Error('Invalid settings')
    const { version, entries, codes, expectedYield, sort } = value as Record<
      string,
      unknown
    >
    if (version === 2)
      return {
        preferences: parsePreferences(entries, expectedYield, sort),
        error: '',
      }
    if (version === 1 && Array.isArray(codes)) {
      const migrated = codes.map((code: unknown) => ({ code, market: null }))
      const preferences = parsePreferences(migrated, expectedYield, sort)
      return {
        preferences,
        error: '',
        persistMigration: () => persistMigrationIfUnchanged(saved, preferences),
      }
    }
    throw new Error('Invalid settings')
  } catch {
    return {
      preferences: defaultPreferences,
      error: '无法读取本地设置，当前使用默认设置；原记录未被覆盖。',
    }
  }
}

export function readFollowedIdentity(code: string) {
  const entry = readPreferences().preferences.entries.find(
    (item) => item.code === code,
  )
  return entry && hasMarket(entry) ? entry : undefined
}
