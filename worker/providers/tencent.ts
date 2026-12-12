import { SourceDataError } from './errors'
import type { Market, Issue, QuoteItem } from '../../shared/api'
import { InvalidAmount, decimal, units } from '../../shared/money'
import { date, readBytes, request, type Fetcher } from './http'
export function parseQuotes(
  body: string,
  fetchedAt: string,
  symbols: string[],
): QuoteItem[] {
  const rows = new Map<string, string | null>()
  for (const [, symbol, row] of body.matchAll(
    /v_((?:sh|sz|bj)\d{6})="([^"]*)"/g,
  )) {
    // Duplicate rows are ambiguous even if the last one looks valid.
    rows.set(symbol, rows.has(symbol) ? null : row)
  }
  return symbols.map((symbol): QuoteItem => {
    const code = symbol.slice(2)
    const row = rows.get(symbol)
    if (row == null)
      return {
        symbol,
        quote: null,
        error: { code: 'QUOTE_UNAVAILABLE' },
      }
    const fields = row.split('~')
    if (fields.length < 31 || fields[2] !== code || !fields[1]?.trim())
      return {
        symbol,
        quote: null,
        error: { code: 'INVALID_QUOTE' },
      }
    const issues: Issue[] = []
    let price: string | null = null,
      quoteTime: string | null = null
    try {
      const value = units(fields[3])
      if (value <= 0n || value % 1_000_000n !== 0n)
        throw new SourceDataError('tencent', 'Invalid price')
      price = decimal(value)
    } catch (error) {
      if (
        !(error instanceof SourceDataError) &&
        !(error instanceof InvalidAmount)
      )
        throw error
      issues.push({ code: 'INVALID_PRICE' })
    }
    try {
      const stamp = fields[30]
      if (
        !/^\d{14}$/.test(stamp) ||
        +stamp.slice(8, 10) > 23 ||
        +stamp.slice(10, 12) > 59 ||
        +stamp.slice(12, 14) > 59
      )
        throw new SourceDataError('tencent', 'Invalid time')
      const day = date(
        `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}`,
        'tencent',
      )
      const time = `${day}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:${stamp.slice(12, 14)}+08:00`
      if (Date.parse(time) > Date.parse(fetchedAt) + 60_000)
        throw new SourceDataError('tencent', 'Future quote')
      quoteTime = time
    } catch (error) {
      if (!(error instanceof SourceDataError)) throw error
      issues.push({ code: 'INVALID_QUOTE_TIME' })
    }
    return {
      symbol,
      quote: {
        code,
        market: symbol.slice(0, 2).toUpperCase() as Market,
        name: fields[1].trim(),
        currency: 'CNY',
        price,
        quoteTime,
        issues,
      },
      error: null,
    }
  })
}
export async function fetchQuotes(
  fetcher: Fetcher,
  now: Date,
  symbols: string[],
) {
  const response = await request(
    fetcher,
    `https://qt.gtimg.cn/q=${symbols.join(',')}`,
    AbortSignal.timeout(5000),
    5000,
    'tencent',
  )
  const bytes = await readBytes(response, 'tencent')
  const decoder = new TextDecoder('gb18030', { fatal: true, ignoreBOM: false })
  let text: string
  try {
    text = decoder.decode(bytes)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw new SourceDataError('tencent', 'Invalid quote encoding', {
      cause: error,
    })
  }
  return {
    items: parseQuotes(text, now.toISOString(), symbols),
    fetchedAt: now.toISOString(),
  }
}
