import type { EastmoneyDividend, Issue } from '../../shared/api'
import { InvalidAmount, decimal, perShare, units } from '../../shared/money'
import { date, fingerprint, object, type Fetcher } from './http'
import { SourceDataError, SourceError } from './errors'
import { eastmoneyPages, fetchEastmoneyPages } from './eastmoney-pagination'
export const eastmoneyUrl =
  'https://datacenter-web.eastmoney.com/api/data/v1/get'

// EdgeOne requires URLSearchParams to be serialized before constructing a Request.
export function eastmoneyRequest(fields: Record<string, string>) {
  return new Request(eastmoneyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  })
}

export interface EastmoneyResult {
  records: EastmoneyDividend[]
  fetchedAt: string
  pagesRead: number
  fetchedRecords: number
  completeFetch: boolean
  issues: Issue[]
}
function amount(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string' && typeof raw !== 'number')
    throw new SourceDataError('eastmoney', 'Invalid amount')
  let value = String(raw)
  if (typeof raw === 'number' && /e/i.test(value)) {
    value = raw.toFixed(8)
    if (Number(value) !== raw)
      throw new SourceDataError('eastmoney', 'Excess precision')
  }
  return decimal(units(value))
}
function optionalText(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string')
    throw new SourceDataError('eastmoney', 'Invalid text')
  return raw.trim() || null
}
export async function normalizeRecord(
  code: string,
  value: unknown,
): Promise<EastmoneyDividend> {
  const raw = object(value, 'eastmoney')
  if (
    raw.SECURITY_CODE !== code ||
    typeof raw.SECUCODE !== 'string' ||
    !raw.SECUCODE.startsWith(code + '.') ||
    !/^\d{6}\.[A-Z]{2}$/.test(raw.SECUCODE)
  )
    throw new SourceDataError('eastmoney', 'Invalid stock identity')
  const recordId = await fingerprint(raw),
    issues: Issue[] = []
  function read<T>(
    field: string,
    parser: (value: unknown) => T | null,
    required = false,
  ): T | null {
    try {
      const result = parser(raw[field])
      if (required && result === null)
        issues.push({ code: 'MISSING_FIELD', field, recordId })
      return result
    } catch (error) {
      if (
        !(error instanceof SourceDataError) &&
        !(error instanceof InvalidAmount)
      )
        throw error
      issues.push({ code: 'INVALID_FIELD', field, recordId })
      return null
    }
  }
  const parseDate = (value: unknown) => date(value, 'eastmoney')
  const reportDate = read('REPORT_DATE', parseDate, true)
  const progress = read('ASSIGN_PROGRESS', optionalText, true)
  const cashPerTenShares = read('PRETAX_BONUS_RMB', amount, true)
  let cashPerShare: string | null = null
  if (cashPerTenShares !== null) {
    try {
      cashPerShare = perShare(cashPerTenShares)
    } catch (error) {
      if (!(error instanceof InvalidAmount)) throw error
      issues.push({
        code: 'INVALID_FIELD',
        field: 'PRETAX_BONUS_RMB',
        recordId,
      })
    }
  }
  return {
    recordId,
    code,
    reportDate,
    fiscalYear: reportDate ? +reportDate.slice(0, 4) : null,
    sourceName: read('SECURITY_NAME_ABBR', optionalText),
    progress,
    cashPerTenShares,
    cashPerShare,
    planNoticeDate: read('PLAN_NOTICE_DATE', parseDate),
    latestNoticeDate: read('NOTICE_DATE', parseDate),
    recordDate: read('EQUITY_RECORD_DATE', parseDate),
    exDate: read('EX_DIVIDEND_DATE', parseDate),
    payDate: null,
    announcementUrl: null,
    bonusRatio: read('BONUS_RATIO', amount),
    transferRatio: read('IT_RATIO', amount),
    description: read('IMPL_PLAN_PROFILE', optionalText),
    issues,
    raw,
  }
}

export function isMissingPreDisclosureAmount(
  record: EastmoneyDividend,
  issue: Issue,
) {
  return (
    record.progress === '预披露' &&
    issue.code === 'MISSING_FIELD' &&
    issue.field === 'PRETAX_BONUS_RMB'
  )
}

const dividendReport = {
  reportName: 'RPT_SHAREBONUS_DET',
  columns: 'ALL',
  source: 'WEB',
  client: 'WEB',
}

export async function fetchDividends(
  fetcher: Fetcher,
  code: string,
  now: Date,
) {
  const page = await fetchEastmoneyPages(
    fetcher,
    eastmoneyRequest,
    {
      ...dividendReport,
      filter: `(SECURITY_CODE="${code}")`,
    },
    now,
  )
  return normalizeDividends(code, page)
}

async function normalizeDividends(
  code: string,
  page: Awaited<ReturnType<typeof fetchEastmoneyPages>>,
): Promise<EastmoneyResult> {
  const { rows: rawRows, issues, pagesRead, fetchedRecords, fetchedAt } = page
  let { completeFetch } = page
  const records: EastmoneyDividend[] = [],
    seen = new Set<string>()
  for (const raw of rawRows) {
    try {
      const row = await normalizeRecord(code, raw)
      if (records.length && row.raw.SECUCODE !== records[0].raw.SECUCODE)
        throw new SourceError('eastmoney', 'Conflicting dividend securities')
      if (seen.has(row.recordId)) continue
      seen.add(row.recordId)
      records.push(row)
    } catch (error) {
      if (!(error instanceof SourceDataError)) throw error
      issues.push({ code: 'INVALID_RECORD_IDENTITY' })
      completeFetch = false
    }
  }
  // An unassignable record might belong to any fiscal year: don't silently omit it.
  if (records.some((row) => row.fiscalYear === null)) {
    completeFetch = false
    issues.push({ code: 'UNASSIGNED_REPORT_PERIOD' })
  }
  if (!completeFetch && !records.length)
    throw new SourceError('eastmoney', 'No usable dividend records')
  return {
    records,
    fetchedAt,
    pagesRead,
    fetchedRecords,
    completeFetch,
    issues,
  }
}

// Eastmoney returns at most 500 rows per page for this report.
const SUMMARY_PAGE_SIZE = 500

/** Release closed groups by page. The last company may continue on the next page. */
export async function* recentDividendGroups(
  fetcher: Fetcher,
  codes: string[],
  firstYear: number,
  at: Date,
  signal: AbortSignal,
  maxPages: number,
) {
  const selection = codes.map((code) => `"${code}"`).join(',')
  const parameters = {
    ...dividendReport,
    filter: `(SECURITY_CODE in (${selection}))(REPORT_DATE>='${firstYear}-01-01')`,
    sortColumns: 'SECURITY_CODE,REPORT_DATE',
    sortTypes: '1,-1',
  }
  const pending = new Map<string, unknown[]>(codes.map((code) => [code, []]))
  let current = '',
    count = 0,
    pagesRead = 0
  const pages = eastmoneyPages(fetcher, eastmoneyRequest, parameters, {
    pageSize: SUMMARY_PAGE_SIZE,
    maxPages,
    signal,
  })
  for await (const page of pages) {
    pagesRead++
    count += page.rows.length
    if (count > page.count || (page.last && count !== page.count))
      throw new SourceDataError('eastmoney', 'Dividend count mismatch')

    const closed: string[] = []
    for (const raw of page.rows) {
      const code = object(raw, 'eastmoney').SECURITY_CODE
      if (typeof code !== 'string' || !pending.has(code) || code < current)
        throw new SourceDataError(
          'eastmoney',
          'Unexpected dividend order or code',
        )
      if (current && current !== code) closed.push(current)
      current = code
      pending.get(code)!.push(raw)
    }

    // Only a verified final page can establish that a requested code has no rows.
    for (const code of page.last ? pending.keys() : closed) {
      const rows = pending.get(code)!
      pending.delete(code)
      try {
        const value = await normalizeDividends(code, {
          rows,
          pagesRead,
          fetchedAt: at.toISOString(),
          fetchedRecords: rows.length,
          completeFetch: true,
          issues: [],
        })
        yield { code, value, pages: page.pages }
      } catch (error) {
        if (!(error instanceof SourceError)) throw error
        yield { code, value: null, pages: page.pages }
      }
    }
  }
}
