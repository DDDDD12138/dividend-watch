import { chinaYear } from '../shared/time'
import { MAX_WATCHLIST_SIZE, type ApiErrorCode } from '../shared/api'
import { MAX_SUMMARY_CODES } from '../shared/batches'

const codePattern = /^\d{6}$/
type InputErrorCode = Extract<
  ApiErrorCode,
  'INVALID_QUERY' | 'INVALID_SYMBOLS' | 'INVALID_CODE' | 'INVALID_CODES'
>
export class InvalidInput extends Error {
  override name = 'InvalidInput'
  code: InputErrorCode
  constructor(code: InputErrorCode) {
    super(code)
    this.code = code
  }
}

export function searchQuery(values: string[] = []): string {
  const query = (values[0] ?? '').trim()
  if (values.length !== 1 || !query || query.length > 50)
    throw new InvalidInput('INVALID_QUERY')
  return query
}

export function stockCode(code: string): string {
  if (!codePattern.test(code)) throw new InvalidInput('INVALID_CODE')
  return code
}

function stockList(
  query: Record<string, string[]>,
  name: 'codes' | 'symbols',
  limit: number,
  pattern: RegExp,
  error: InputErrorCode,
) {
  const values = query[name]
  if (Object.keys(query).length !== 1 || values?.length !== 1)
    throw new InvalidInput(error)
  const items = [...new Set(values[0].split(',').map((value) => value.trim()))]
  if (items.length > limit || items.some((value) => !pattern.test(value)))
    throw new InvalidInput(error)
  return items
}

export function stockSymbols(query: Record<string, string[]>) {
  return stockList(
    query,
    'symbols',
    MAX_WATCHLIST_SIZE,
    /^(sh|sz|bj)\d{6}$/,
    'INVALID_SYMBOLS',
  )
}

export function stockCodes(query: Record<string, string[]>) {
  return stockList(
    query,
    'codes',
    MAX_SUMMARY_CODES,
    codePattern,
    'INVALID_CODES',
  )
}

export function priceYears(values: string[] = [], now: Date): number[] {
  const parts = (values[0] ?? '').split(',')
  if (values.length !== 1 || parts.some((part) => !/^\d{4}$/.test(part)))
    throw new InvalidInput('INVALID_QUERY')
  const years = [...new Set(parts.map(Number))].sort((a, b) => a - b)
  if (years.some((year) => year < 1990 || year >= chinaYear(now)))
    throw new InvalidInput('INVALID_QUERY')
  return years
}
