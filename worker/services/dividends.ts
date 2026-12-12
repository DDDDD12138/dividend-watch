import { chinaYear } from '../../shared/time'
import type { DividendSummary, Issue } from '../../shared/api'
import type { SummaryLoader } from '../summary-stream'
import {
  fetchDividends,
  fetchRecentDividends,
  isMissingPreDisclosureAmount,
  type EastmoneyResult,
} from '../providers/eastmoney'
import { buildDividendSummary, buildHistory } from './history'
import { sourceResult, type SourceDependencies } from './result'

const DIVIDEND_TTL = 3600
const SUMMARY_YEARS = 5
const isCacheableHistory = (value: EastmoneyResult) =>
  value.completeFetch && value.records.every((record) => !record.issues.length)

// Pre-disclosed amounts do not contribute to implemented totals or share notices.
const isCacheableSummary = (value: EastmoneyResult) =>
  value.completeFetch &&
  value.records.every((record) =>
    record.issues.every((issue) => isMissingPreDisclosureAmount(record, issue)),
  )

interface CachedSummary {
  data: DividendSummary
  fetchedAt: string
  issues: Issue[]
}

function sourceIssues(value: EastmoneyResult) {
  return [...value.issues, ...value.records.flatMap((record) => record.issues)]
}

export function dividendService(
  { cache, fetcher, now }: SourceDependencies,
  summaryLimit: { subrequests: number } | { fetches: number },
) {
  async function get(code: string) {
    const cached = await cache.get(
      `dividends/${code}`,
      DIVIDEND_TTL,
      () => fetchDividends(fetcher, code, now()),
      isCacheableHistory,
    )
    return sourceResult(
      buildHistory(code, cached.value, now()),
      'eastmoney',
      cached,
      sourceIssues(cached.value),
    )
  }

  const summaries: SummaryLoader = async (codes, at, emit, signal) => {
    const referenceYear = chinaYear(at) - 1
    const firstYear = referenceYear - SUMMARY_YEARS + 1
    const key = (code: string) => `dividend-summary/${referenceYear}/${code}`
    const missing: string[] = []
    await Promise.all(
      codes.map(async (code) => {
        const entry = await cache.read<CachedSummary>(key(code))
        if (!entry) {
          missing.push(code)
          return
        }
        const { data, issues } = entry
        emit(
          sourceResult(data, 'eastmoney', { value: entry, hit: true }, issues),
        )
      }),
    )
    if (!missing.length || signal.aborted) return

    // Cloudflare charges reads, pages and writes together. EdgeOne counts fetches only.
    const sharedBudget = 'subrequests' in summaryLimit
    const maxPages = sharedBudget
      ? summaryLimit.subrequests - codes.length
      : summaryLimit.fetches

    const pending: CachedSummary[] = []
    const writes: Promise<void>[] = []
    function publish(code: string, value: EastmoneyResult | null) {
      if (signal.aborted) return
      if (!value) {
        emit({ code, error: { code: 'UPSTREAM_UNAVAILABLE' } })
        return
      }
      const data = buildDividendSummary(
        buildHistory(code, value, at),
        firstYear,
      )
      const issues = sourceIssues(value)
      emit(sourceResult(data, 'eastmoney', { value, hit: false }, issues))
      if (isCacheableSummary(value))
        pending.push({ data, fetchedAt: value.fetchedAt, issues })
    }

    // The source reports success and total count after the rows.
    function commitPage(pages: number) {
      for (const entry of pending) {
        if (
          signal.aborted ||
          (sharedBudget && writes.length + pages >= maxPages)
        )
          break
        writes.push(cache.write(key(entry.data.code), DIVIDEND_TTL, entry))
      }
      pending.length = 0
    }

    try {
      await fetchRecentDividends(fetcher, missing, {
        firstYear,
        at,
        signal,
        maxPages,
        onCompany: publish,
        onPage: commitPage,
      })
    } finally {
      await Promise.all(writes)
    }
  }
  return { get, summaries }
}
