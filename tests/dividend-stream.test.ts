import { afterEach, expect, it, vi } from 'vitest'
import type {
  ApiResponse,
  DividendSummary,
  DividendSummaryLine,
} from '../shared/api'
import { readSummaries, summaryCode } from '../shared/dividendStream'
import { loadSummaries } from '../src/features/watchlist/useWatchlistDividends'
import { createApp } from '../worker/app'
import { boundSummaries } from '../worker/summary-binding'
import { now } from './support/context'
import { dividendRow, eastmoneyPage, reportParams } from './support/providers'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const path = '/api/dividend-summaries?codes='
const bank = dividendRow({ SECURITY_CODE: '601398', SECUCODE: '601398.SH' })
const failed = (code: string) => ({
  code,
  error: { code: 'UPSTREAM_UNAVAILABLE' },
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function lines(response: Response) {
  const results: DividendSummaryLine[] = []
  for await (const result of readSummaries(response)) results.push(result)
  return results
}

it('streams closed groups before the next page, keeps split records together and waits to confirm empty codes', async () => {
  const second = deferred<Response>()
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(eastmoneyPage([bank, dividendRow()], 2, 3))
    .mockReturnValueOnce(second.promise)
  const app = createApp({ fetcher, now: () => now })
  const response = await app.request(path + '601939,601398,600000,601398')
  expect(response.headers.get('Content-Type')).toContain('application/x-ndjson')
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  const stream = readSummaries(response)
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601398' },
  })
  const query = await reportParams(fetcher.mock.calls[0][0])
  expect(query.get('filter')).toBe(
    `(SECURITY_CODE in ("601939","601398","600000"))(REPORT_DATE>='2021-01-01')`,
  )
  expect(query.get('sortColumns')).toBe('SECURITY_CODE,REPORT_DATE')
  expect(query.get('pageNumber')).toBe('1')
  second.resolve(
    eastmoneyPage(
      [dividendRow({ REPORT_DATE: '2025-06-30', PRETAX_BONUS_RMB: 1 })],
      2,
      3,
    ),
  )
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601939', referenceDividend: { cashPerShare: '0.3029' } },
  })
  expect((await stream.next()).value).toMatchObject({
    data: {
      code: '600000',
      referenceDividend: { issues: [{ code: 'MISSING_REFERENCE_YEAR' }] },
    },
  })
  expect((await stream.next()).done).toBe(true)
  const nextPage = await reportParams(fetcher.mock.calls[1][0])
  query.set('pageNumber', '2')
  expect(Object.fromEntries(nextPage)).toEqual(Object.fromEntries(query))
})

it('keeps completed summaries on page failure and only queries unresolved companies on retry', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const entries = new Map<string, Response>()
  const retry = deferred<Response>()
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(eastmoneyPage([bank, dividendRow()], 2, 3))
    .mockRejectedValueOnce(new Error('disconnect'))
    .mockReturnValueOnce(retry.promise)
  const app = createApp({
    fetcher,
    now: () => now,
    cache: {
      match: async (key) => entries.get(key.url)?.clone(),
      put: async (key, value) => {
        entries.set(key.url, value)
      },
    },
  })
  const url = path + '601398,601939,600000'
  const first = await lines(await app.request(url))
  expect(first).toEqual([
    expect.objectContaining({
      data: expect.objectContaining({ code: '601398' }),
    }),
    failed('601939'),
    failed('600000'),
  ])
  expect(entries.size).toBe(1)
  const stream = readSummaries(await app.request(url))
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601398' },
    meta: { cache: 'hit' },
  })
  retry.resolve(eastmoneyPage([dividendRow()]))
  for await (const line of stream) expect(line).toHaveProperty('data')
  expect(
    (await reportParams(fetcher.mock.calls[2][0])).get('filter'),
  ).not.toContain('601398')
})

it.each([
  ['out of order', [dividendRow(), bank], 2],
  ['wrong count', [bank, dividendRow()], 3],
  ['unrequested code', [bank, dividendRow({ SECURITY_CODE: '999999' })], 2],
] as const)(
  'rejects a page with %s before publishing or caching its groups',
  async (_, rows, count) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const put = vi.fn()
    const app = createApp({
      cache: { match: async () => undefined, put },
      fetcher: async () => eastmoneyPage([...rows], 1, count),
    })
    expect(await lines(await app.request(path + '601398,601939'))).toEqual([
      failed('601398'),
      failed('601939'),
    ])
    expect(put).not.toHaveBeenCalled()
  },
)

it('isolates conflicting securities to their own company', async () => {
  const app = createApp({
    fetcher: async () =>
      eastmoneyPage([bank, { ...bank, SECUCODE: '601398.SZ' }, dividendRow()]),
  })
  const rows = await lines(await app.request(path + '601398,601939'))
  expect(rows[0]).toEqual(failed('601398'))
  expect(rows[1]).toMatchObject({ data: { code: '601939' } })
})

it('cancels the upstream request when the downstream reader disconnects', async () => {
  const started = deferred<AbortSignal>()
  const app = createApp({
    fetcher: async (_, init) => {
      const signal = init!.signal!
      started.resolve(signal)
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      )
    },
  })
  const response = await app.request(path + '601939')
  const signal = await started.promise
  await response.body!.cancel()
  expect(signal.aborted).toBe(true)
})

it('fans 50 codes out to bounded service calls and isolates one broken stream', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const codes = Array.from({ length: 50 }, (_, i) => String(600000 + i))
  const groups: string[][] = []
  const child = createApp({
    now: () => now,
    fetcher: async () => eastmoneyPage([]),
  })
  const service = {
    fetch: async (request: Request) => {
      const { codes: group, at } = (await request.json()) as {
        codes: string[]
        at: string
      }
      expect(at).toBe(now.toISOString())
      groups.push(group)
      if (group.includes(codes[0])) throw new Error('unavailable')
      return child.request(path + group.join(','))
    },
  }
  const app = createApp({ summaries: boundSummaries(service), now: () => now })
  const rows = await lines(await app.request(path + codes.join(',')))
  expect(groups.map((group) => group.length)).toEqual([13, 13, 13, 11])
  expect(rows.map(summaryCode).sort()).toEqual(codes)
  expect(rows.filter((row) => 'data' in row)).toHaveLength(37)
  expect(
    rows.filter(
      (row) => 'error' in row && row.error.code === 'UPSTREAM_UNAVAILABLE',
    ),
  ).toHaveLength(13)
})

it('reads split UTF-8 and coalesced lines, keeping the last successful response for unfinished rows', async () => {
  const app = createApp({
    fetcher: async () => eastmoneyPage([bank, dividendRow()]),
    now: () => now,
  })
  const initial = await lines(await app.request(path + '601398,601939'))
  const bytes = new TextEncoder().encode(
    JSON.stringify({ ...initial[0], note: '测试' }) +
      '\n' +
      JSON.stringify(failed('600000')) +
      '\n{"data":',
  )
  const split = bytes.indexOf(0xe6) + 1
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.slice(0, split))
            controller.enqueue(bytes.slice(split))
            controller.close()
          },
        }),
      ),
  )
  if (!('data' in initial[1])) throw new Error('Expected an initial summary')
  const items: Record<
    string,
    { response?: ApiResponse<DividendSummary>; error?: string }
  > = {
    '601939': { response: initial[1] },
  }
  await loadSummaries(
    ['601398', '601939', '600000'],
    new AbortController().signal,
    (update) => Object.assign(items, update(items)),
  )
  expect(items['601398'].response).toMatchObject({ note: '测试' })
  expect(items['601939']).toMatchObject({
    response: initial[1],
    error: expect.any(String),
  })
  expect(items['600000'].error).toBe('数据暂不可用，请稍后重试')
})
