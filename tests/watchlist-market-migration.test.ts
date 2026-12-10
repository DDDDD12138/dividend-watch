import { afterEach, expect, it, vi } from 'vitest'
import {
  defaultPreferences,
  type WatchlistEntry,
} from '../src/features/watchlist/model'
import { migrateWatchlistMarkets } from '../src/features/watchlist/migrateWatchlistMarkets'
import {
  readPreferences,
  writePreferences,
} from '../src/features/watchlist/preferencesStorage'

function startWith(entries: WatchlistEntry[]) {
  const items = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  })
  writePreferences({ ...defaultPreferences, entries })
}
function pendingResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const saved = () => readPreferences().preferences
const migrate = (controller = new AbortController()) =>
  migrateWatchlistMarkets(readPreferences(), controller.signal, vi.fn())
const results = (...codes: string[]) =>
  Response.json({
    data: codes.map((code) => ({ code, market: 'SZ', name: '测试公司' })),
  })
afterEach(() => vi.unstubAllGlobals())

it('saves exact matches immediately and retries only unresolved entries on the next visit', async () => {
  startWith([
    { code: '601939', market: 'SH' },
    { code: '000001', market: null },
    { code: '000002', market: null },
    { code: '000003', market: null },
  ])
  const last = pendingResponse()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(results('000009', '000001'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(last.promise)
  vi.stubGlobal('fetch', fetch)
  const first = migrate()
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
  expect(saved().entries.map((item) => item.market)).toEqual([
    'SH',
    'SZ',
    null,
    null,
  ])
  last.resolve(results('000009'))
  await first
  fetch
    .mockResolvedValueOnce(results('000002'))
    .mockResolvedValueOnce(results('000003'))
  await migrate()
  await migrate()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    ['000001', '000002', '000003', '000002', '000003'].map(
      (code) => '/api/companies?q=' + code,
    ),
  )
  expect(saved().entries.map((item) => item.market)).toEqual([
    'SH',
    'SZ',
    'SZ',
    'SZ',
  ])
})

it('merges into the latest settings and never restores removed or replaces resolved entries', async () => {
  startWith(
    ['000001', '000002', '000003'].map((code) => ({ code, market: null })),
  )
  const pending = pendingResponse()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(results('000002'))
      .mockResolvedValueOnce(results('000003')),
  )
  let page = saved()
  const run = migrateWatchlistMarkets(
    readPreferences(),
    new AbortController().signal,
    (apply) => {
      page = apply(page)
    },
  )
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  writePreferences({
    entries: [
      { code: '000004', market: 'SZ' },
      { code: '000003', market: 'SH' },
      { code: '000002', market: null },
    ],
    expectedYield: '7',
    sort: 'yield',
  })
  // The page may have additional edits that haven't been persisted.
  page = { ...saved(), expectedYield: '8' }
  pending.resolve(results('000001'))
  await run
  expect(page).toEqual({ ...saved(), expectedYield: '8' })
  expect(saved()).toEqual({
    entries: [
      { code: '000004', market: 'SZ' },
      { code: '000003', market: 'SH' },
      { code: '000002', market: 'SZ' },
    ],
    expectedYield: '7',
    sort: 'yield',
  })
})

it('ignores late responses and stops looking up companies after leaving the list', async () => {
  startWith(['000001', '000002'].map((code) => ({ code, market: null })))
  const pending = pendingResponse()
  const fetch = vi.fn().mockReturnValue(pending.promise)
  vi.stubGlobal('fetch', fetch)
  const controller = new AbortController()
  const run = migrate(controller)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  controller.abort()
  pending.resolve(results('000001'))
  await run
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(saved().entries.every((entry) => entry.market === null)).toBe(true)
})
