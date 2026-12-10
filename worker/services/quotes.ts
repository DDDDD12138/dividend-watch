import { SourceError } from '../providers/errors'
import { fetchQuotes } from '../providers/tencent'
import { sourceResult, type SourceDependencies } from './result'

const QUOTE_TTL = 60
const isCacheableQuotes = (value: Awaited<ReturnType<typeof fetchQuotes>>) =>
  value.items.every((item) => item.quote && !item.quote.issues.length)

export function quoteService({ cache, fetcher, now }: SourceDependencies) {
  async function get(symbols: string[]) {
    const requested = [...symbols].sort()
    const cached = await cache.get(
      `quotes/symbols/${requested.join(',')}`,
      QUOTE_TTL,
      () => fetchQuotes(fetcher, now(), requested),
      isCacheableQuotes,
    )
    const items = new Map(cached.value.items.map((item) => [item.symbol, item]))
    const data = symbols.map((symbol) => items.get(symbol)!)
    if (data.every((item) => !item.quote?.price || !item.quote.quoteTime))
      throw new SourceError('tencent', 'No usable quotes')
    return sourceResult(
      data,
      'tencent',
      cached,
      data.flatMap((item) =>
        item.error
          ? [{ code: item.error.code, field: item.symbol }]
          : (item.quote?.issues ?? []),
      ),
    )
  }
  return { get }
}
