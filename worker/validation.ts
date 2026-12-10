import { chinaYear } from '../shared/time'
import { MAX_WATCHLIST_SIZE, type ApiErrorCode } from '../shared/api'

const codePattern = /^\d{6}$/
type InputErrorCode = Extract<
  ApiErrorCode,
  'INVALID_QUERY' | 'INVALID_SYMBOLS' | 'INVALID_CODE'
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

export function stockSymbols(query: Record<string, string[]>): string[] {
  if (Object.keys(query).length !== 1 || query.symbols?.length !== 1)
    throw new InvalidInput('INVALID_SYMBOLS')
  const symbols = [
    ...new Set(query.symbols[0].split(',').map((symbol) => symbol.trim())),
  ]
  if (
    symbols.length > MAX_WATCHLIST_SIZE ||
    symbols.some((symbol) => !/^(sh|sz|bj)\d{6}$/.test(symbol))
  )
    throw new InvalidInput('INVALID_SYMBOLS')
  return symbols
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
