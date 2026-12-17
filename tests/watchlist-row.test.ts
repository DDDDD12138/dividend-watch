import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import type { DividendSummary } from '../shared/api'
import type { Resource } from '../src/data/api'
import { stockRowData } from '../src/features/watchlist/model'
import { StockRow } from '../src/features/watchlist/StockRow'
import { createYieldStore } from '../src/features/watchlist/yieldStore'
import { bankCompanies, now } from './support/context'

function dividendSummary(): DividendSummary {
  return {
    code: '601939',
    years: [
      { year: 2021, amount: null },
      { year: 2022, amount: '0' },
      { year: 2023, amount: null },
      { year: 2024, amount: '0.4' },
      { year: 2025, amount: '0.3' },
    ],
    referenceDividend: {
      fiscalYear: 2025,
      cashPerShare: '0.3',
      basis: 'eastmoney_implemented_sum',
      issues: [],
      notices: [],
    },
  }
}

const quote = {
  ...bankCompanies[0],
  price: '10',
  quoteTime: now.toISOString(),
  currency: 'CNY' as const,
  issues: [],
}

const loadedQuote = { loading: false, failed: false, quote }

function renderRow(
  summary: Resource<DividendSummary>,
  item: Parameters<typeof stockRowData>[1] = loadedQuote,
  yieldStore = createYieldStore('5.5'),
) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      {},
      createElement(
        'table',
        {},
        createElement(
          'tbody',
          {},
          createElement(StockRow, {
            ...stockRowData(summary, item),
            yieldStore,
            code: '601939',
            name: quote.name,
            onOpenOverview: vi.fn(),
          }),
        ),
      ),
    ),
  )
}

it('keeps every row prop shallowly equal when another company updates', () => {
  const summary: Resource<DividendSummary> = {
    loading: false,
    response: {
      data: dividendSummary(),
      meta: {
        source: 'eastmoney',
        fetchedAt: now.toISOString(),
        cache: 'miss',
        issues: [],
      },
    },
  }
  const before = stockRowData(summary, loadedQuote)
  const after = stockRowData({ ...summary }, { ...loadedQuote })
  for (const key of Object.keys(before) as (keyof typeof before)[]) {
    expect(after[key], key).toBe(before[key])
  }
  expect(before.referenceYield).toBe('0.03')
  expect(before).not.toHaveProperty('targetPrice')
})

it('changes the target and gap without changing the reference yield', () => {
  const summary: Resource<DividendSummary> = {
    loading: false,
    response: {
      data: dividendSummary(),
      meta: {
        source: 'eastmoney',
        fetchedAt: now.toISOString(),
        cache: 'hit',
        issues: [],
      },
    },
  }
  const store = createYieldStore('6')
  const before = renderRow(summary, loadedQuote, store)
  expect(before).toContain('¥5.00')
  expect(before).toContain('50.0%')
  store.publish('3')
  const after = renderRow(summary, loadedQuote, store)
  expect(after).toContain('已达到')
  expect(after).not.toContain('需下跌')
  for (const row of [before, after]) {
    expect(row).toContain('class="yield-value">3.00%')
  }
})

it.each([
  [true, false],
  [false, true],
  [true, true],
  [false, false],
])(
  'keeps values visible and marks the row busy until both requests finish (dividends: %s, quotes: %s)',
  (summaryLoading, quoteLoading) => {
    const data = dividendSummary()
    const html = renderRow(
      {
        loading: summaryLoading,
        response: {
          data,
          meta: {
            source: 'eastmoney',
            fetchedAt: now.toISOString(),
            cache: 'miss',
            issues: [],
          },
        },
      },
      { ...loadedQuote, loading: quoteLoading },
    )
    const loading = summaryLoading || quoteLoading
    expect(html).toContain(`<tr aria-busy="${loading}">`)
    expect(html).toContain('class="row-refresh"')
    expect(html.includes('aria-label="更新中"')).toBe(loading)
    expect(html).not.toContain('更新中</span>')
    expect(html).toContain('2021年：未知；2022年：0元每股')
    expect(html).toContain('¥10.00')
    expect(html).toContain('¥0.3')
    expect(html).toContain('3.00%')
    expect(html).toContain('45.5%')
  },
)

it('shows quote failures independently while dividends are loading', () => {
  const summary = { loading: true }
  const failed = { ...loadedQuote, failed: true }
  const stale = renderRow(summary, failed)
  expect(stale).toContain('¥10.00')
  expect(stale).toContain('更新失败')
  expect(stale).not.toContain('分红加载失败')
  expect(renderRow(summary, { ...failed, quote: null })).toContain(
    '行情暂不可用',
  )
  expect(renderRow(summary, { ...failed, loading: true })).not.toContain(
    '更新失败',
  )
})

it('shows a concise refresh failure while keeping valuation and fetch time available', () => {
  const data = dividendSummary()
  const html = renderRow({
    loading: false,
    error: '网络连接失败',
    response: {
      data,
      meta: {
        source: 'eastmoney',
        fetchedAt: now.toISOString(),
        cache: 'miss',
        issues: [],
      },
    },
  })
  expect(html).toContain('更新失败</span>')
  expect(html).not.toContain('更新中')
  expect(html).toContain('获取于 10/20 09:00')
  expect(html).not.toContain('更新失败 · 使用')
  expect(html).toContain('3.00%')
  expect(html).toContain('¥0.3')
})

it('does not substitute data from another company or year on the first failed request', () => {
  const html = renderRow({
    loading: false,
    error: '网络连接失败',
  })
  expect(html).toContain('分红加载失败')
  expect(html).not.toContain('更新失败 · 使用')
  expect(html).toContain('class="yield-value">—</strong>')
})
it('shows share changes as information while keeping cash, yield and target visible', () => {
  const data = dividendSummary()
  data.referenceDividend.notices = [{ code: 'SHARE_BASIS_CHANGED' }]
  const html = renderRow({
    loading: false,
    response: {
      data,
      meta: {
        source: 'eastmoney',
        fetchedAt: now.toISOString(),
        cache: 'miss',
        issues: [],
      },
    },
  })
  expect(html).toContain(
    '<span class="dividend-notice dividend-notice--info">有送转</span>',
  )
  expect(html).not.toContain('class="row-status"')
  expect(html).toContain('¥0.3')
  expect(html).toContain('3.00%')
  expect(html).toContain('¥5.45')
})
it.each([
  ['missing-year', '上一财年暂无分红记录'],
  ['incomplete', '分红记录尚未获取完整'],
])(
  'uses the same reason in the visible status and explanation for %s',
  (scenario, message) => {
    const data = dividendSummary()
    data.referenceDividend.cashPerShare = null
    data.referenceDividend.issues = [
      {
        code:
          scenario === 'missing-year'
            ? 'MISSING_REFERENCE_YEAR'
            : 'INCOMPLETE_FETCH',
      },
    ]
    const html = renderRow({
      loading: false,
      response: {
        data,
        meta: {
          source: 'eastmoney',
          fetchedAt: now.toISOString(),
          cache: 'miss',
          issues: [],
        },
      },
    })
    expect(html).toContain(
      `<span class="row-status" role="status">${message}</span>`,
    )
    const title = html.match(/class="dividend-cell"[^>]*title="([^"]*)"/)?.[1]
    expect(title).toContain(message)
    expect(html).not.toContain('该财年暂不可计算')
  },
)
