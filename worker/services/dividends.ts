import { fetchDividends, type EastmoneyResult } from '../providers/eastmoney'
import { SourceError } from '../providers/errors'
import { buildHistory } from './history'
import { sourceResult, type SourceDependencies } from './result'

const DIVIDEND_TTL = 3600
const isCacheableHistory = (value: EastmoneyResult) =>
  value.completeFetch && value.records.every((record) => !record.issues.length)

export function dividendService({ cache, fetcher, now }: SourceDependencies) {
  async function get(code: string) {
    const cached = await cache.get(
      `dividends/${code}`,
      DIVIDEND_TTL,
      () => fetchDividends(fetcher, code, now()),
      isCacheableHistory,
    )
    const { value } = cached
    if (!value.completeFetch && !value.records.length)
      throw new SourceError('eastmoney', 'No usable dividend records')
    return sourceResult(buildHistory(code, value, now()), 'eastmoney', cached, [
      ...value.issues,
      ...value.records.flatMap((record) => record.issues),
    ])
  }
  return { get }
}
