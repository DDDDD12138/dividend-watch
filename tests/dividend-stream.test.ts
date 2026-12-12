import { afterEach, expect, it, vi } from 'vitest'
import type {
  ApiResponse,
  DividendSummary,
  DividendSummaryLine,
} from '../shared/api'
import {
  FREE_SUBREQUESTS,
  MAX_SUMMARY_CODES,
  MAX_SUMMARY_GROUP_SIZE,
} from '../shared/batches'
import { dividendService } from '../worker/services/dividends'
import { SourceCache } from '../worker/services/cache'
import { readSummaries, summaryCode } from '../shared/dividendStream'
import { loadSummaries } from '../src/features/watchlist/useWatchlistDividends'
import { createApp } from '../worker/app'
import { boundSummaries } from '../worker/summary-binding'
import { summaryResponse } from '../worker/summary-stream'
import { now } from './support/context'
import { dividendRow, eastmoneyPage, reportParams } from './support/providers'

afterEach(() => {
  vi.useRealTimers()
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

function streamingReport() {
  const put = vi.fn(async () => {})
  const cancel = vi.fn()
  let upstream!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      upstream = controller
    },
    cancel,
  })
  const app = createApp({
    fetcher: async () => new Response(body),
    now: () => now,
    cache: { match: async () => undefined, put },
  })
  const send = (text: string) =>
    upstream.enqueue(new TextEncoder().encode(text))
  const response = app.request(path + '601398,601939,600000')
  return { upstream, cancel, send, response, put }
}

const twoCompanies =
  '{"result":{"pages":1,"data":[' +
  JSON.stringify(bank) +
  ',' +
  JSON.stringify(dividendRow())

it('publishes a closed company before the page ends, but caches only after validation', async () => {
  const { upstream, send, response, put } = streamingReport()
  const stream = readSummaries(await response)
  send(twoCompanies)
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601398' },
  })
  expect(put).not.toHaveBeenCalled()
  send(
    ',' +
      JSON.stringify(
        dividendRow({ REPORT_DATE: '2025-06-30', PRETAX_BONUS_RMB: 1 }),
      ) +
      '],"count":3},"success":true}',
  )
  upstream.close()
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601939', referenceDividend: { cashPerShare: '0.3029' } },
  })
  expect((await stream.next()).value).toMatchObject({
    data: {
      code: '600000',
      years: expect.arrayContaining([{ year: 2025, amount: null }]),
    },
  })
  expect((await stream.next()).done).toBe(true)
  expect(put).toHaveBeenCalledTimes(3)
})

it('publishes a closed company when a chunk ends at result but the root is still open', async () => {
  const { upstream, send, response, put } = streamingReport()
  const stream = readSummaries(await response)
  send(twoCompanies + '],"count":2}')
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601398' },
  })
  expect(put).not.toHaveBeenCalled()
  send(',"success":true}')
  upstream.close()
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601939' },
  })
  expect((await stream.next()).value).toMatchObject({
    data: { code: '600000' },
  })
  expect((await stream.next()).done).toBe(true)
  expect(put).toHaveBeenCalledTimes(3)
})

it('keeps UTF-8 characters, escapes and nested values intact across arbitrary chunks', async () => {
  const { upstream, response } = streamingReport()
  const rows = [
    {
      ...bank,
      IMPL_PLAN_PROFILE: '分红 }], "data":[{ \\ "',
      extra: [{ a: '}' }],
    },
    { ...bank, REPORT_DATE: '2025-06-30', PRETAX_BONUS_RMB: 1 },
    dividendRow(),
  ]
  const json = JSON.stringify(
    {
      version: 'v1',
      result: { pages: 1, data: rows, count: rows.length },
      success: true,
    },
    null,
    2,
  )
  for (const byte of new TextEncoder().encode(json))
    upstream.enqueue(Uint8Array.of(byte))
  upstream.close()
  const result = await lines(await response)
  expect(result.map(summaryCode)).toEqual(['601398', '601939', '600000'])
  expect(result[0]).toMatchObject({
    data: { referenceDividend: { cashPerShare: '0.3029' } },
  })
  expect(result[1]).toMatchObject({
    data: { referenceDividend: { cashPerShare: '0.2029' } },
  })
})

it.each([
  ['truncated JSON', ''],
  ['trailing comma', ',],"count":2},"success":true}'],
  [
    'missing comma',
    JSON.stringify(dividendRow()) + '],"count":3},"success":true}',
  ],
  ['wrong total', '],"count":3},"success":true}'],
  ['rejected response', '],"count":2},"success":false}'],
  ['lost connection', null],
] as const)(
  'keeps only already published groups and skips cache writes on %s',
  async (_, tail) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { upstream, send, response, put } = streamingReport()
    const stream = readSummaries(await response)
    send(twoCompanies)
    expect((await stream.next()).value).toMatchObject({
      data: { code: '601398' },
    })
    if (tail === null) upstream.error(new Error('reset'))
    else {
      send(tail)
      upstream.close()
    }
    expect((await stream.next()).value).toEqual(failed('601939'))
    expect((await stream.next()).value).toEqual(failed('600000'))
    expect((await stream.next()).done).toBe(true)
    expect(put).not.toHaveBeenCalled()
  },
)

it('cancels an open upstream body after the first company when the client disconnects', async () => {
  const { send, response, cancel, put } = streamingReport()
  const stream = readSummaries(await response)
  send(twoCompanies)
  expect((await stream.next()).value).toMatchObject({
    data: { code: '601398' },
  })
  await stream.return(undefined)
  expect(cancel).toHaveBeenCalledOnce()
  expect(put).not.toHaveBeenCalled()
})

it('stops normalizing buffered companies when the reader cancels after the first result', async () => {
  const codes = Array.from({ length: 17 }, (_, i) => String(600000 + i))
  const rows = codes.map((code) =>
    dividendRow({ SECURITY_CODE: code, SECUCODE: code + '.SH' }),
  )
  const digest = vi.spyOn(crypto.subtle, 'digest')
  const { summaries } = dividendService(
    {
      fetcher: async () => eastmoneyPage(rows),
      cache: new SourceCache(),
      now: () => now,
    },
    { fetches: 64 },
  )
  const finished = deferred<void>()
  const response = summaryResponse(codes, now, async (...args) => {
    try {
      await summaries(...args)
    } finally {
      finished.resolve()
    }
  })
  const reader = response.body!.getReader()
  expect((await reader.read()).done).toBe(false)
  await reader.cancel()
  await finished.promise
  // One more digest may already have started when cancellation arrives.
  expect(digest.mock.calls.length).toBeLessThanOrEqual(2)
})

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

async function coldGroup(pages: number, hits = 0) {
  const codes = Array.from({ length: MAX_SUMMARY_GROUP_SIZE }, (_, i) =>
    String(600000 + i),
  )
  const cached = new Set(codes.slice(0, hits))
  const match = vi.fn(async (request: Request) => {
    const code = request.url.split('/').at(-1)!
    if (cached.has(code))
      return Response.json({
        expiresAt: now.getTime() + 1000,
        value: { data: { code }, fetchedAt: now.toISOString(), issues: [] },
      })
  })
  const put = vi.fn(async () => {})
  const fetcher = vi.fn(async (input: URL | RequestInfo) => {
    const page = Number((await reportParams(input)).get('pageNumber'))
    const code = codes[Math.min(hits + page - 1, codes.length - 1)]
    return eastmoneyPage(
      [dividendRow({ SECURITY_CODE: code, SECUCODE: code + '.SH' })],
      pages,
      pages,
    )
  })
  const cache = new SourceCache({ match, put }, () => now)
  const { summaries } = dividendService(
    { fetcher, cache, now: () => now },
    { subrequests: FREE_SUBREQUESTS },
  )
  const rows = await lines(
    await createApp({ summaries }).request(path + codes.join(',')),
  )
  return {
    codes,
    rows,
    reads: match.mock.calls.length,
    fetched: fetcher.mock.calls.length,
    writes: put.mock.calls.length,
  }
}

it.each([
  // Source pages, cache hits, writes.
  [1, 0, 24],
  [2, 0, 24],
  [3, 0, 23],
  [3, 1, 23],
  [21, 0, 5],
  [26, 0, 0],
])(
  'reserves %i pages before writing a full Free group with %i hits',
  async (pages, hits, expectedWrites) => {
    const { codes, rows, reads, fetched, writes } = await coldGroup(pages, hits)
    expect(rows.filter((row) => 'data' in row)).toHaveLength(codes.length)
    expect(reads).toBe(codes.length)
    expect(fetched).toBe(pages)
    expect(writes).toBe(expectedWrites)
    expect(reads + fetched + writes).toBeLessThanOrEqual(50)
  },
)

it('keeps closed groups but never caches or confirms incomplete results at the Free limit', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const { codes, rows, fetched, writes } = await coldGroup(27)
  expect(fetched).toBe(26)
  expect(writes).toBe(0)
  expect(rows.filter((row) => 'data' in row)).toHaveLength(23)
  expect(rows.at(-1)).toEqual(failed(codes[23]))
})

it('posts all 744 missing codes in one form without splitting the direct query', async () => {
  const codes = Array.from({ length: MAX_SUMMARY_CODES }, (_, i) =>
    String(600000 + i),
  )
  const fetcher = vi.fn(async (_input: URL | RequestInfo) => eastmoneyPage([]))
  const rows = await lines(
    await createApp({ fetcher }).request(path + codes.join(',')),
  )
  expect(rows.map(summaryCode).sort()).toEqual(codes)
  expect(rows.every((row) => 'data' in row)).toBe(true)
  expect(fetcher).toHaveBeenCalledOnce()
  expect(fetcher.mock.calls[0][0]).toMatchObject({
    url: 'https://datacenter-web.eastmoney.com/api/data/v1/get',
  })
  const form = await reportParams(fetcher.mock.calls[0][0])
  expect(form.get('pageSize')).toBe('500')
  expect(form.get('filter')?.match(/\d{6}/g)).toEqual(codes)
})

it.each([
  [24, [24]],
  [25, [13, 12]],
  [50, [17, 17, 16]],
  [100, [20, 20, 20, 20, 20]],
] as const)(
  'balances %i codes across the fewest worker calls',
  async (count, sizes) => {
    const codes = Array.from({ length: count }, (_, i) => String(600000 + i))
    const groups: string[][] = []
    const summaries = boundSummaries({
      fetch: async (request) => {
        const { codes } = (await request.json()) as { codes: string[] }
        groups.push(codes)
        return new Response('')
      },
    })
    await summaries(codes, now, () => {}, new AbortController().signal)
    expect(groups.map((group) => group.length)).toEqual(sizes)
    expect(groups.flat()).toEqual(codes)
  },
)

it('uses the available service calls for a full batch and isolates one broken stream', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const codes = Array.from({ length: MAX_SUMMARY_CODES }, (_, i) =>
    String(600000 + i),
  )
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
  expect(groups).toHaveLength(31)
  expect(groups.every((group) => group.length === 24)).toBe(true)
  expect(rows.map(summaryCode).sort()).toEqual(codes)
  expect(rows.filter((row) => 'data' in row)).toHaveLength(
    codes.length - MAX_SUMMARY_GROUP_SIZE,
  )
  expect(
    rows.filter(
      (row) => 'error' in row && row.error.code === 'UPSTREAM_UNAVAILABLE',
    ),
  ).toHaveLength(MAX_SUMMARY_GROUP_SIZE)
})

it('keeps streamed results when the body stalls, counting partial lines as activity', async () => {
  vi.useFakeTimers()
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller
    },
  })
  vi.stubGlobal('fetch', async () => new Response(body))
  const items: Record<
    string,
    { response?: ApiResponse<DividendSummary>; error?: string }
  > = {}
  const done = loadSummaries(
    ['601398', '601939'],
    new AbortController().signal,
    (update) => Object.assign(items, update(items)),
  )
  const encoder = new TextEncoder()
  await vi.advanceTimersByTimeAsync(20_000)
  stream.enqueue(encoder.encode('{"data":{"code":"601398"}}\n'))
  await vi.advanceTimersByTimeAsync(20_000)
  stream.enqueue(encoder.encode('{"data":'))
  await vi.advanceTimersByTimeAsync(29_999)
  expect(items['601398'].response?.data.code).toBe('601398')
  expect(items['601939']).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  await done
  expect(items['601939'].error).toBe('请求超时，请重试')
  expect(vi.getTimerCount()).toBe(0)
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
