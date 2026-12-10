import type { Company, StockIdentity } from '../../../shared/api'
import { request } from '../../data/api'
import type { Preferences } from './model'
import { readPreferences, writePreferences } from './preferencesStorage'

function fillMissingMarket(
  preferences: Preferences,
  identity: StockIdentity,
): Preferences {
  const entry = preferences.entries.find((item) => item.code === identity.code)
  if (!entry || entry.market !== null) return preferences
  return {
    ...preferences,
    entries: preferences.entries.map((item) =>
      item === entry ? { code: entry.code, market: identity.market } : item,
    ),
  }
}

export async function migrateWatchlistMarkets(
  initial: ReturnType<typeof readPreferences>,
  signal: AbortSignal,
  onResolved: (
    change: (current: Preferences) => Preferences,
    storageError: string,
  ) => void,
) {
  initial.persistMigration?.()
  // Let an immediately unmounted list cancel before starting a network request.
  await Promise.resolve()
  for (const { code, market } of initial.preferences.entries) {
    if (signal.aborted) return
    if (market !== null) continue
    let company: Company | undefined
    try {
      const response = await request<Company[]>(
        `/api/companies?q=${code}`,
        signal,
      )
      company = response.data.find((item) => item.code === code)
    } catch {
      // Leave this entry pending for the next visit.
      continue
    }
    if (signal.aborted) return
    if (!company) continue

    // A search can finish after settings changed in this or another tab.
    const saved = readPreferences()
    const entry = saved.preferences.entries.find((item) => item.code === code)
    if (!entry) continue
    const identity = { code, market: entry.market ?? company.market }
    const applyMarket = (current: Preferences) =>
      fillMissingMarket(current, identity)
    const error =
      entry.market === null
        ? writePreferences(applyMarket(saved.preferences))
        : ''
    onResolved(applyMarket, error)
  }
}
