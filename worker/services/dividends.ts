import { chinaYear } from '../../shared/time'
import { fetchDividends, type EastmoneyResult } from '../providers/eastmoney'
import { SourceError } from '../providers/errors'
import { buildDividendSummary, buildHistory } from './history'
import { sourceResult, type SourceDependencies } from './result'

const DIVIDEND_TTL = 3600
const isCacheableHistory = (value: EastmoneyResult) =>
  value.completeFetch && value.records.every((record) => !record.issues.length)

const SUMMARY_YEARS = 5

function historyFor(code: string, value: EastmoneyResult, at: Date) {
  if (!value.completeFetch && !value.records.length)
    throw new SourceError('eastmoney', 'No usable dividend records')
  return buildHistory(code, value, at)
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
      historyFor(code, cached.value, now()),
      'eastmoney',
      cached,
      sourceIssues(cached.value),
    )
  }

  async function summary(code: string) {
    const at = now()
    const referenceYear = chinaYear(at) - 1
    const firstYear = referenceYear - SUMMARY_YEARS + 1
    const cached = await cache.get(
      `dividend-summary/${referenceYear}/${code}`,
      DIVIDEND_TTL,
      async () => {
        const value = await fetchDividends(fetcher, code, at, firstYear)
        const history = historyFor(code, value, at)
        return {
          data: buildDividendSummary(history, firstYear),
          fetchedAt: value.fetchedAt,
          issues: sourceIssues(value),
          cacheable: isCacheableHistory(value),
        }
      },
      (entry) => entry.cacheable,
    )
    return sourceResult(
      cached.value.data,
      'eastmoney',
      cached,
      cached.value.issues,
    )
  }
  return { get, summary }
}
