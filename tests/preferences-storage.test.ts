import { afterEach, expect, it, vi } from 'vitest'
import { defaultPreferences } from '../src/features/watchlist/model'
import {
  readPreferences,
  writePreferences,
} from '../src/features/watchlist/preferencesStorage'

const key = 'dividend-watch.preferences'
const legacy = {
  version: 1,
  codes: ['601939', '000001'],
  expectedYield: '6.25',
  sort: 'yield',
}

function mockStorage(value: unknown) {
  const items = new Map([[key, JSON.stringify(value)]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, text: string) => items.set(key, text),
  })
  return items
}
afterEach(() => vi.unstubAllGlobals())

it('migrates valid code-only preferences once, retaining order and settings', () => {
  const items = mockStorage(legacy)
  const loaded = readPreferences()
  expect(loaded.preferences).toEqual({
    entries: [
      { code: '601939', market: null },
      { code: '000001', market: null },
    ],
    expectedYield: '6.25',
    sort: 'yield',
  })
  expect(items.get(key)).toBe(JSON.stringify(legacy))
  loaded.persistMigration!()
  expect(JSON.parse(items.get(key)!)).toEqual({
    version: 2,
    ...loaded.preferences,
  })
  expect(readPreferences()).toEqual({
    preferences: loaded.preferences,
    error: '',
  })
})

it('does not overwrite settings changed after the migration read', () => {
  mockStorage(legacy)
  const loaded = readPreferences()
  expect(writePreferences(defaultPreferences)).toBe('')
  loaded.persistMigration!()
  expect(readPreferences()).toEqual({
    preferences: defaultPreferences,
    error: '',
  })
})

it('reads all saved markets alongside unknown markets', () => {
  const preferences = {
    ...defaultPreferences,
    entries: [
      { code: '000001', market: 'SZ' },
      { code: '601939', market: 'SH' },
      { code: '920001', market: 'BJ' },
      { code: '000651', market: null },
    ],
  }
  mockStorage({ version: 2, ...preferences })
  expect(readPreferences()).toEqual({ preferences, error: '' })
})

it('round-trips a watchlist larger than one API request', () => {
  mockStorage(legacy)
  const entries = Array.from({ length: 501 }, (_, i) => ({
    code: String(600000 + i),
    market: 'SH' as const,
  }))
  const preferences = { ...defaultPreferences, entries }
  expect(writePreferences(preferences)).toBe('')
  expect(readPreferences()).toEqual({ preferences, error: '' })
})

it('leaves invalid saved settings intact', () => {
  const entry = { code: '601939', market: 'SH' }
  const stored = { version: 2, ...defaultPreferences }
  for (const value of [
    { ...legacy, codes: ['000001', '000001'] },
    { ...legacy, codes: ['invalid'] },
    ...[
      { entries: [entry, { ...entry, market: null }] },
      { entries: [{ ...entry, code: 'not-a-code' }] },
      { entries: [{ ...entry, market: 'HK' }] },
      { entries: [{ code: '601939' }] },
      { version: 3 },
      { expectedYield: '0' },
      { sort: 'other' },
    ].map((change) => ({ ...stored, ...change })),
  ]) {
    const items = mockStorage(value)
    const loaded = readPreferences()
    expect(loaded.error).toBeTruthy()
    expect(loaded.persistMigration).toBeUndefined()
    expect(items.get(key)).toBe(JSON.stringify(value))
  }
})
