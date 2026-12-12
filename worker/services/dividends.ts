import { chinaYear } from '../../shared/time'
import type { DividendSummary, Issue } from '../../shared/api'
import type { SummaryLoader } from '../summary-stream'
import {
  fetchDividends,
  recentDividendGroups,
  type EastmoneyResult,
} from '../providers/eastmoney'
import { buildDividendSummary, buildHistory } from './history'
import { sourceResult, type SourceDependencies } from './result'

const DIVIDEND_TTL = 3600
const SUMMARY_YEARS = 5
const isCacheableHistory = (value: EastmoneyResult) =>
  value.completeFetch && value.records.every((record) => !record.issues.length)

interface CachedSummary {
  data: DividendSummary
  fetchedAt: string
  issues: Issue[]
}

function sourceIssues(value: EastmoneyResult) {
  return [...value.issues, ...value.records.flatMap((record) => record.issues)]
}

export function dividendService({ cache, fetcher, now }: SourceDependencies) {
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

    const groups = recentDividendGroups(fetcher, missing, firstYear, at, signal)
    const writes: Promise<void>[] = []
    try {
      for await (const { code, value } of groups) {
        if (signal.aborted) return
        if (!value) {
          emit({ code, error: { code: 'UPSTREAM_UNAVAILABLE' } })
          continue
        }
        const data = buildDividendSummary(
          buildHistory(code, value, at),
          firstYear,
        )
        const issues = sourceIssues(value)
        emit(sourceResult(data, 'eastmoney', { value, hit: false }, issues))
        if (isCacheableHistory(value)) {
          const entry: CachedSummary = {
            data,
            fetchedAt: value.fetchedAt,
            issues,
          }
          writes.push(cache.write(key(code), DIVIDEND_TTL, entry))
        }
      }
    } finally {
      await Promise.all(writes)
    }
  }
  return { get, summaries }
}
