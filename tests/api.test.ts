import { describe, expect, it, vi } from 'vitest'
import { MAX_QUOTE_SYMBOLS, MAX_SUMMARY_CODES } from '../shared/batches'
import type {
  ApiResponse,
  Company,
  DividendHistory,
  QuoteItem,
} from '../shared/api'
import { readSummaries } from '../shared/dividendStream'
import { createApp } from '../worker/app'
import { SourceCache, type ResponseCache } from '../worker/services/cache'
import { now, bankCompanies } from './support/context'
import {
  apiFetcher,
  reportParams,
  dividendRow,
  eastmoneyPage,
  quoteText,
} from './support/providers'
class MemoryCache implements ResponseCache {
  entries = new Map<string, Response>()
  async match(key: Request) {
    return this.entries.get(key.url)?.clone()
  }
  async put(key: Request, value: Response) {
    this.entries.set(key.url, value.clone())
  }
}
describe('API contracts', () => {
  const app = createApp({ fetcher: apiFetcher, now: () => now })
  it('retains health response', async () => {
    expect(await (await app.request('/api/health')).json()).toEqual({
      status: 'ok',
      service: 'dividend-watch',
    })
  })
  it.each([
    '/api/companies/xx/dividends',
    '/api/dividend-summaries',
    '/api/dividend-summaries?codes=',
    '/api/dividend-summaries?codes=601939,',
    '/api/dividend-summaries?codes=sh601939',
    '/api/dividend-summaries?codes=601939&codes=600000',
    '/api/dividend-summaries?codes=601939&symbols=sh601939',
    '/api/dividend-summaries?codes=' +
      Array.from({ length: MAX_SUMMARY_CODES + 1 }, (_, i) => 600000 + i).join(
        ',',
      ),
    '/api/companies',
    '/api/companies?q= ',
    '/api/companies?q=a&q=b',
    '/api/companies?q=' + 'x'.repeat(51),
  ])('rejects invalid input %s', async (path) => {
    expect((await app.request(path)).status).toBe(400)
  })
  it('returns 404 for unknown paths', async () => {
    expect((await app.request('/api/missing')).status).toBe(404)
  })
  it('returns source history without fake payout fields', async () => {
    const response = await app.request('/api/companies/601939/dividends')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const body = (await response.json()) as ApiResponse<DividendHistory>
    expect(body.data).not.toHaveProperty('company')
    expect(body.data.referenceDividend.cashPerShare).toBe('0.2')
    expect(body.meta.source).toBe('eastmoney')
    expect(body.meta.issues).toEqual([])
    expect(
      body.data.records.every(
        (r) => r.payDate === null && r.announcementUrl === null,
      ),
    ).toBe(true)
    expect(body.data).not.toHaveProperty('complete')
    expect(body.data.records[0]).not.toHaveProperty('stage')
  })
  it('returns search identities from Eastmoney instead of fetching every quote', async () => {
    const fetcher = vi.fn(apiFetcher)
    const app = createApp({ fetcher })
    const body = (await (
      await app.request('/api/companies?q=建设')
    ).json()) as ApiResponse<Company[]>
    expect(body.data).toEqual([bankCompanies[0]])
    expect(body.meta.source).toBe('eastmoney')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(String(fetcher.mock.calls[0][0])).toContain(
      'searchapi.eastmoney.com',
    )
  })
  it('returns 503 rather than fixtures or false not-found when a source fails', async () => {
    const failed = createApp({
      fetcher: async () => {
        throw new Error('upstream details')
      },
    })
    for (const path of [
      '/api/companies?q=银行',
      '/api/quotes?symbols=sh601939',
      '/api/companies/601939/dividends',
    ]) {
      const response = await failed.request(path)
      expect(response.status).toBe(503)
      expect(await response.text()).not.toContain('upstream details')
    }
  })
  it('requests the supplied symbols and preserves per-symbol failures', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input))
      if (url.hostname === 'qt.gtimg.cn') {
        expect(url.pathname.slice(3)).toBe('sh601398,sh601939,sh999999')
        return new Response(quoteText('601939', 'CCB'))
      }
      return apiFetcher(input)
    })
    const app = createApp({ fetcher, now: () => now })
    const body = (await (
      await app.request('/api/quotes?symbols=sh601939,sh601398,sh999999')
    ).json()) as ApiResponse<QuoteItem[]>
    expect(body.data[0].quote?.name).toBe('CCB')
    expect(body.data[0].quote?.market).toBe('SH')
    expect(body.data[1].error?.code).toBe('QUOTE_UNAVAILABLE')
    expect(body.data[2].error?.code).toBe('QUOTE_UNAVAILABLE')
  })
  it.each([
    ['600900', 'SH'],
    ['000001', 'SZ'],
    ['300750', 'SZ'],
    ['920002', 'BJ'],
  ] as const)(
    'accepts %s through market identity, without a stock allowlist',
    async (code, market) => {
      const fetcher = vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input))
        if (url.hostname === 'qt.gtimg.cn') {
          expect(url.pathname.slice(3)).toBe(`${market.toLowerCase()}${code}`)
          return new Response(
            quoteText(
              code,
              'SourceName',
              '10',
              '20261019161456',
              market.toLowerCase(),
            ),
          )
        }
        throw new Error('Unexpected upstream ' + url)
      })
      const app = createApp({ fetcher, now: () => now })
      expect(
        (
          await app.request(
            `/api/quotes?symbols=${market.toLowerCase()}${code}`,
          )
        ).status,
      ).toBe(200)
    },
  )
  it.each([
    ['601939', 1],
    ['999999', 0],
  ] as const)(
    'reads dividends for %s without looking up the company, including on cache hit',
    async (code, count) => {
      const fetcher = vi.fn(apiFetcher)
      const app = createApp({
        fetcher,
        now: () => now,
        cache: new MemoryCache(),
      })
      for (const state of ['miss', 'hit']) {
        const res = await app.request(`/api/companies/${code}/dividends`)
        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.data.records).toHaveLength(count)
        expect(body.data.code).toBe(code)
        expect(body.data).not.toHaveProperty('company')
        expect(body.meta.cache).toBe(state)
      }
      expect(fetcher).toHaveBeenCalledOnce()
      expect(fetcher.mock.calls[0][0]).toMatchObject({
        method: 'POST',
        url: 'https://datacenter-web.eastmoney.com/api/data/v1/get',
      })
    },
  )
  it('keeps company, quotes and dividend caches independent', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request) =>
      String(input).includes('qt.gtimg.cn')
        ? new Response(null, { status: 503 })
        : apiFetcher(input),
    )
    const app = createApp({ fetcher, cache: new MemoryCache(), now: () => now })
    await app.request('/api/companies/601939/dividends')
    expect((await app.request('/api/quotes?symbols=sh601939')).status).toBe(503)
    const body = (await (
      await app.request('/api/companies/601939/dividends')
    ).json()) as ApiResponse<DividendHistory>
    expect(body.meta.cache).toBe('hit')
    expect(
      fetcher.mock.calls.filter(
        ([input]) =>
          input instanceof Request && input.url.includes('datacenter-web'),
      ),
    ).toHaveLength(1)
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).includes('searchapi')),
    ).toHaveLength(0)
  })
  it('normalizes quote cache keys but returns items in requested order', async () => {
    const fetcher = vi.fn(async (input: string | URL | Request) =>
      new URL(String(input)).hostname === 'qt.gtimg.cn'
        ? new Response(quoteText('601939', 'CCB') + quoteText('601398', 'ICBC'))
        : apiFetcher(input),
    )
    const app = createApp({ fetcher, cache: new MemoryCache(), now: () => now })
    await app.request('/api/quotes?symbols=sh601939,sh601398')
    const body = (await (
      await app.request('/api/quotes?symbols=sh601398,sh601939')
    ).json()) as ApiResponse<QuoteItem[]>
    expect(body.meta.cache).toBe('hit')
    expect(body.data.map((item) => item.symbol)).toEqual([
      'sh601398',
      'sh601939',
    ])
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).includes('qt.gtimg')),
    ).toHaveLength(1)
  })
  it('does not present rejected dividend identity as a successful empty history', async () => {
    const app = createApp({
      now: () => now,
      fetcher: async () =>
        Response.json({
          success: true,
          result: {
            pages: 1,
            count: 1,
            data: [{ SECURITY_CODE: '600000' }],
          },
        }),
    })
    expect((await app.request('/api/companies/601939/dividends')).status).toBe(
      503,
    )
  })
})
describe('cache TTL', () => {
  it('expires and tolerates cache failures', async () => {
    let time = 0
    const cache = new SourceCache(new MemoryCache(), () => new Date(time)),
      load = vi.fn(async () => ({ value: '1' }))
    expect((await cache.get('source', 60, load, () => true)).hit).toBe(false)
    time = 59_000
    expect((await cache.get('source', 60, load, () => true)).hit).toBe(true)
    time = 60_000
    expect((await cache.get('source', 60, load, () => true)).hit).toBe(false)
    expect(load).toHaveBeenCalledTimes(2)
    const broken = new SourceCache({
      match: async () => {
        throw new Error()
      },
      put: async () => {
        throw new Error()
      },
    })
    expect((await broken.get('source', 60, load, () => true)).value).toEqual({
      value: '1',
    })
  })
  it('does not cache incomplete or failed source responses', async () => {
    const cache = new SourceCache(new MemoryCache()),
      load = vi.fn(async () => ({ complete: false }))
    await cache.get('source', 60, load, () => false)
    await cache.get('source', 60, load, () => false)
    expect(load).toHaveBeenCalledTimes(2)
    const fail = vi.fn(async () => {
      throw new Error('failed')
    })
    await expect(cache.get('bad', 60, fail, () => true)).rejects.toThrow()
    await expect(cache.get('bad', 60, fail, () => true)).rejects.toThrow()
    expect(fail).toHaveBeenCalledTimes(2)
  })
})

it('fetches a full batch of symbols in one cold Tencent request without any identity lookup', async () => {
  const codes = Array.from({ length: MAX_QUOTE_SYMBOLS }, (_, index) =>
    String(600000 + index),
  )
  const symbols = codes.map((code) => 'sh' + code).join(',')
  const fetcher = vi.fn(
    async () =>
      new Response(codes.map((code) => quoteText(code, 'Company')).join('')),
  )
  const app = createApp({ fetcher, cache: new MemoryCache(), now: () => now })
  const response = await app.request('/api/quotes?symbols=' + symbols)
  expect(response.status).toBe(200)
  expect(
    (await response.json()).data.map((item: QuoteItem) => item.symbol),
  ).toEqual(symbols.split(','))
  expect(fetcher).toHaveBeenCalledOnce()
  expect(fetcher).toHaveBeenCalledWith(
    new URL('https://qt.gtimg.cn/q=' + symbols),
    expect.objectContaining({ redirect: 'manual' }),
  )
})

it('keeps same-code symbols distinct across markets, including missing quotes', async () => {
  const cache = new MemoryCache()
  const text =
    quoteText('000001', 'SZ bank', '10', '20261019161456', 'sz') +
    quoteText('000001', 'SH index', '20')
  const fetcher = vi.fn(async () => new Response(text))
  const app = createApp({ fetcher, cache, now: () => now })
  for (const symbols of [
    ['sz000001', 'sh000001'],
    ['sh000001', 'sz000001'],
  ]) {
    const body = await (
      await app.request('/api/quotes?symbols=' + symbols.join(','))
    ).json()
    expect(
      body.data.map((item: QuoteItem) => [item.symbol, item.quote?.market]),
    ).toEqual(
      symbols.map((symbol) => [symbol, symbol.slice(0, 2).toUpperCase()]),
    )
  }
  expect(fetcher).toHaveBeenCalledOnce()
  const missing = await (
    await app.request('/api/quotes?symbols=sz000001,bj000001')
  ).json()
  expect(missing.data[1]).toMatchObject({
    symbol: 'bj000001',
    quote: null,
    error: { code: 'QUOTE_UNAVAILABLE' },
  })
})

it('does not read the previous cache namespace', async () => {
  const cache = new MemoryCache()
  await cache.put(
    new Request('https://dividend-watch-cache.invalid/a-share-v2/source'),
    Response.json({ expiresAt: now.getTime() + 60_000, value: 'old' }),
  )
  const load = vi.fn(async () => 'current')
  const source = new SourceCache(cache, () => now)
  expect(await source.get('source', 60, load, () => true)).toEqual({
    value: 'current',
    hit: false,
  })
  expect(await source.get('source', 60, load, () => true)).toEqual({
    value: 'current',
    hit: true,
  })
  expect(load).toHaveBeenCalledTimes(1)
})

it('recomputes the dividend reference year after Shanghai midnight with cached source records', async () => {
  let time = new Date('2026-12-31T15:59:00Z')
  const fetcher = vi.fn(apiFetcher)
  const app = createApp({ fetcher, cache: new MemoryCache(), now: () => time })
  const before = (await (
    await app.request('/api/companies/601939/dividends')
  ).json()) as ApiResponse<DividendHistory>
  time = new Date('2026-12-31T16:01:00Z')
  const after = (await (
    await app.request('/api/companies/601939/dividends')
  ).json()) as ApiResponse<DividendHistory>
  expect(before.data.referenceDividend.fiscalYear).toBe(2025)
  expect(after.data.referenceDividend.fiscalYear).toBe(2026)
  expect(after.meta.cache).toBe('hit')
  expect(after.meta.fetchedAt).toBe(before.meta.fetchedAt)
  expect(fetcher).toHaveBeenCalledOnce()
})

describe('five-year dividend summary', () => {
  async function readSummary(app: ReturnType<typeof createApp>) {
    const response = await app.request('/api/dividend-summaries?codes=601939')
    const stream = readSummaries(response)
    const { value } = await stream.next()
    expect((await stream.next()).done).toBe(true)
    if (!value || !('data' in value)) throw new Error('Expected one summary')
    return value
  }

  it('requests the report window, caches just the summary and rolls over at Shanghai New Year', async () => {
    let at = new Date('2026-12-31T15:59:59Z')
    const cache = new MemoryCache()
    const filters: (string | null)[] = []
    const fetcher = vi.fn(async (input: string | URL | Request) => {
      const filter = (await reportParams(input)).get('filter')
      filters.push(filter)
      if (filter === '(SECURITY_CODE="601939")')
        return eastmoneyPage([dividendRow()])
      return eastmoneyPage([
        dividendRow({ REPORT_DATE: '2023-12-31', PRETAX_BONUS_RMB: 4 }),
        dividendRow({ PRETAX_BONUS_RMB: 0 }),
        dividendRow({ REPORT_DATE: '2026-06-30', IT_RATIO: 1 }),
      ])
    })
    const app = createApp({ now: () => at, cache, fetcher })
    const first = await readSummary(app)
    expect(Object.keys(first.data).sort()).toEqual([
      'code',
      'referenceDividend',
      'years',
    ])
    expect(first.data.years).toEqual([
      { year: 2021, amount: null },
      { year: 2022, amount: null },
      { year: 2023, amount: '0.4' },
      { year: 2024, amount: null },
      { year: 2025, amount: '0' },
    ])
    expect(first.data.referenceDividend).toMatchObject({
      fiscalYear: 2025,
      cashPerShare: '0',
      notices: [{ code: 'SHARE_BASIS_CHANGED' }],
    })
    expect(first.meta.cache).toBe('miss')
    expect((await readSummary(app)).meta.cache).toBe('hit')
    expect(fetcher).toHaveBeenCalledOnce()
    const entry = await [...cache.entries.values()][0].clone().json()
    expect(entry.value.data).toEqual(first.data)
    expect(JSON.stringify(entry)).not.toContain('"records"')
    const detail = await (
      await app.request('/api/companies/601939/dividends')
    ).json()
    expect(detail.data.records).toHaveLength(1)
    at = new Date('2026-12-31T16:00:00Z')
    const next = await readSummary(app)
    expect(next.meta.cache).toBe('miss')
    expect(next.data.years.map((y) => y.year)).toEqual([
      2022, 2023, 2024, 2025, 2026,
    ])
    expect(next.data.referenceDividend.fiscalYear).toBe(2026)
    expect(filters).toEqual([
      `(SECURITY_CODE in ("601939"))(REPORT_DATE>='2021-01-01')`,
      '(SECURITY_CODE="601939")',
      `(SECURITY_CODE in ("601939"))(REPORT_DATE>='2022-01-01')`,
    ])
  })

  it('caches only the summary when a pre-disclosure lacks a cash amount', async () => {
    const pending = dividendRow({
      REPORT_DATE: '2026-06-30',
      ASSIGN_PROGRESS: '预披露',
      PRETAX_BONUS_RMB: null,
    })
    const fetcher = vi.fn(async () => eastmoneyPage([pending, dividendRow()]))
    const app = createApp({ now: () => now, cache: new MemoryCache(), fetcher })
    const first = await readSummary(app)
    expect(first.data.referenceDividend.cashPerShare).toBe('0.2029')
    expect(first.meta.issues).toMatchObject([
      { code: 'MISSING_FIELD', field: 'PRETAX_BONUS_RMB' },
    ])
    expect(await readSummary(app)).toEqual({
      data: first.data,
      meta: { ...first.meta, cache: 'hit' },
    })
    expect(fetcher).toHaveBeenCalledOnce()

    for (let i = 0; i < 2; i++) {
      const detail = await (
        await app.request('/api/companies/601939/dividends')
      ).json()
      expect(detail.meta.cache).toBe('miss')
      expect(detail.meta.issues).toEqual(first.meta.issues)
    }
  })

  it.each([
    { ASSIGN_PROGRESS: '实施分配', PRETAX_BONUS_RMB: null },
    { ASSIGN_PROGRESS: '预披露', PRETAX_BONUS_RMB: 'bad' },
    { ASSIGN_PROGRESS: '预披露', PRETAX_BONUS_RMB: null, IT_RATIO: 'bad' },
    { ASSIGN_PROGRESS: null, PRETAX_BONUS_RMB: null },
  ])('does not cache summaries with other record issues: %j', async (row) => {
    const cache = new MemoryCache()
    const app = createApp({
      now: () => now,
      cache,
      fetcher: async () => eastmoneyPage([dividendRow(row)]),
    })
    await readSummary(app)
    expect(cache.entries.size).toBe(0)
  })

  it('keeps incomplete totals unknown and retries unassigned records', async () => {
    const app = createApp({
      now: () => now,
      cache: new MemoryCache(),
      fetcher: async () =>
        eastmoneyPage([dividendRow(), dividendRow({ REPORT_DATE: null })]),
    })
    for (let i = 0; i < 2; i++) {
      const body = await readSummary(app)
      expect(body.meta.cache).toBe('miss')
      expect(body.data.years).toHaveLength(5)
      expect(body.data.years.every((point) => point.amount === null)).toBe(true)
      expect(body.data.referenceDividend.cashPerShare).toBeNull()
      expect(body.data.referenceDividend.issues).toContainEqual({
        code: 'INCOMPLETE_FETCH',
      })
    }
  })
  it('returns five unknown amounts for an empty report window', async () => {
    const app = createApp({
      now: () => now,
      fetcher: async () =>
        Response.json({ success: false, result: null, code: 9201 }),
    })
    const body = await readSummary(app)
    expect(body.data.years).toEqual(
      [2021, 2022, 2023, 2024, 2025].map((year) => ({ year, amount: null })),
    )
    expect(body.data.referenceDividend.issues).toEqual([
      { code: 'MISSING_REFERENCE_YEAR' },
    ])
  })
})
