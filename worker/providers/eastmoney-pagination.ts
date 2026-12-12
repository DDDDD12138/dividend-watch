import type { Issue } from '../../shared/api'
import { SourceDataError, SourceError } from './errors'
import { readReportPage } from './eastmoney-stream'
import { object, readJson, request, type Fetcher } from './http'

type PageRequest = (fields: Record<string, string>) => URL | Request

const HISTORY_PAGE_LIMIT = 20
const HISTORY_PAGE_SIZE = 100
const TOTAL_TIMEOUT = 20_000
const PAGE_TIMEOUT = 10_000

export async function* eastmoneyPages(
  fetcher: Fetcher,
  buildRequest: PageRequest,
  parameters: Record<string, string>,
  {
    pageSize,
    maxPages,
    signal,
    onRows,
  }: {
    pageSize: number
    maxPages: number
    signal?: AbortSignal
    onRows?: (rows: unknown[]) => Promise<void>
  },
) {
  let pages = 1,
    count = 0
  const timeout = AbortSignal.timeout(TOTAL_TIMEOUT)
  const budget = signal ? AbortSignal.any([signal, timeout]) : timeout
  for (let page = 1; page <= pages; page++) {
    if (page > maxPages) throw new SourceError('eastmoney', 'Pagination limit')
    const input = buildRequest({
      sortColumns: 'REPORT_DATE',
      sortTypes: '-1',
      ...parameters,
      pageSize: String(pageSize),
      pageNumber: String(page),
    })
    const response = await request(
      fetcher,
      input,
      budget,
      PAGE_TIMEOUT,
      'eastmoney',
    )
    const { body: raw, delivered } = onRows
      ? await readReportPage(response, budget, onRows)
      : { body: await readJson(response, 'eastmoney'), delivered: 0 }
    const body = object(raw, 'eastmoney')
    // Only the first page can declare an empty history.
    if (
      page === 1 &&
      !delivered &&
      body.success === false &&
      body.code === 9201 &&
      body.result === null
    ) {
      yield { rows: [], count: 0, last: true, pages: 1 }
      return
    }
    if (body.success !== true)
      throw new SourceDataError('eastmoney', 'Source rejected request')
    const result = object(body.result, 'eastmoney')
    if (
      !Array.isArray(result.data) ||
      !Number.isInteger(result.pages) ||
      Number(result.pages) < 0 ||
      !Number.isInteger(result.count) ||
      Number(result.count) < 0 ||
      (result.pages === 0 && Number(result.count) > 0)
    )
      throw new SourceDataError('eastmoney', 'Invalid pagination')
    if (page === 1) {
      pages = Number(result.pages)
      count = Number(result.count)
    } else if (pages !== result.pages || count !== result.count) {
      throw new SourceDataError('eastmoney', 'Changing pagination')
    }
    if (!delivered && !result.data.length && count !== 0)
      throw new SourceDataError('eastmoney', 'Empty non-final page')
    yield {
      rows: result.data as unknown[],
      count,
      last: page >= pages,
      pages: Math.max(1, pages),
    }
  }
}

export async function fetchEastmoneyPages(
  fetcher: Fetcher,
  buildRequest: PageRequest,
  parameters: Record<string, string>,
  now: Date,
) {
  const rows: unknown[] = [],
    issues: Issue[] = []
  let pagesRead = 0,
    count = 0,
    completeFetch = true
  try {
    for await (const page of eastmoneyPages(fetcher, buildRequest, parameters, {
      pageSize: HISTORY_PAGE_SIZE,
      maxPages: HISTORY_PAGE_LIMIT,
    })) {
      pagesRead++
      rows.push(...page.rows)
      count = page.count
    }
  } catch (error) {
    if (!(error instanceof SourceError) || pagesRead === 0) throw error
    completeFetch = false
    issues.push({ code: 'INCOMPLETE_PAGINATION' })
  }
  if (count !== rows.length) {
    completeFetch = false
    issues.push({ code: 'COUNT_MISMATCH' })
  }
  return {
    rows,
    fetchedAt: now.toISOString(),
    fetchedRecords: rows.length,
    pagesRead,
    completeFetch,
    issues,
  }
}
