import type {
  AnnualDividend,
  DividendHistory,
  DividendSummary,
  EastmoneyDividend,
  Issue,
} from '../../shared/api'
import { EASTMONEY_IMPLEMENTED_PROGRESS } from '../../shared/api'
import { sumAmounts } from '../../shared/money'
import {
  dividendNotices,
  uniqueDividendNotices,
} from '../../shared/dividendNotices'
import { chinaYear } from '../../shared/time'
import { eastmoneyUrl, type EastmoneyResult } from '../providers/eastmoney'
/** Only clear, distinct record/ex dates establish separate distributions in one report period. */
function hasAmbiguousRecords(rows: EastmoneyDividend[]): boolean {
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i],
        b = rows[j]
      if (a.reportDate !== b.reportDate) continue
      if (
        !a.recordDate ||
        !a.exDate ||
        !b.recordDate ||
        !b.exDate ||
        a.recordDate === b.recordDate ||
        a.exDate === b.exDate
      )
        return true
    }
  }
  return false
}
export function buildHistory(
  code: string,
  input: EastmoneyResult,
  now: Date,
): DividendHistory {
  const rows = input.records
  const currentYear = chinaYear(now)
  const years = [
    ...new Set(
      rows.flatMap((row) => (row.fiscalYear === null ? [] : [row.fiscalYear])),
    ),
  ].sort((a, b) => b - a)
  const annualSummaries: AnnualDividend[] = years.map((year) => {
    const records = rows.filter((row) => row.fiscalYear === year)
    const implemented = records.filter(
      (row) => row.progress === EASTMONEY_IMPLEMENTED_PROGRESS,
    )
    const calculationIssues: Issue[] = []
    const ambiguous = hasAmbiguousRecords(implemented)
    const missingProgress = records.some((row) => row.progress === null)
    if (ambiguous) calculationIssues.push({ code: 'AMBIGUOUS_RECORDS' })
    if (missingProgress) calculationIssues.push({ code: 'MISSING_PROGRESS' })
    if (!input.completeFetch)
      calculationIssues.push({ code: 'INCOMPLETE_FETCH' })
    const implementedTotal =
      ambiguous || missingProgress || !input.completeFetch
        ? null
        : sumAmounts(implemented.map((row) => row.cashPerShare))
    if (!implemented.length)
      calculationIssues.push({ code: 'NO_IMPLEMENTED_RECORDS' })
    else if (implemented.some((row) => row.cashPerShare === null))
      calculationIssues.push({ code: 'MISSING_CASH_AMOUNT' })
    if (!implemented.some((row) => row.reportDate === `${year}-12-31`))
      calculationIssues.push({ code: 'NO_IMPLEMENTED_YEAR_END_REPORT' })
    if (year >= currentYear)
      calculationIssues.push({ code: 'FISCAL_YEAR_NOT_ENDED' })
    return {
      fiscalYear: year,
      implementedTotal,
      implementedRecordCount: implemented.length,
      calculationIssues,
      notices: uniqueDividendNotices(records.flatMap(dividendNotices)),
    }
  })
  const referenceYear = currentYear - 1
  const reference = annualSummaries.find(
    (year) => year.fiscalYear === referenceYear,
  )
  const referenceIssues: Issue[] = reference
    ? [...reference.calculationIssues]
    : [
        ...(input.completeFetch ? [] : [{ code: 'INCOMPLETE_FETCH' }]),
        { code: 'MISSING_REFERENCE_YEAR' },
      ]
  const notices = uniqueDividendNotices(
    annualSummaries
      .filter((year) => year.fiscalYear >= referenceYear)
      .flatMap((year) => year.notices),
  )
  return {
    code,
    source: 'eastmoney',
    sourceUrl: eastmoneyUrl,
    records: rows,
    annualSummaries,
    referenceDividend: {
      fiscalYear: referenceYear,
      cashPerShare:
        reference && referenceIssues.length === 0
          ? reference.implementedTotal
          : null,
      basis: 'eastmoney_implemented_sum',
      issues: referenceIssues,
      notices,
    },
    coverage: {
      fetchedRecords: input.fetchedRecords,
      returnedRecords: rows.length,
      pagesRead: input.pagesRead,
      completeFetch: input.completeFetch,
    },
  }
}

export function buildDividendSummary(
  { code, annualSummaries, referenceDividend }: DividendHistory,
  firstYear: number,
): DividendSummary {
  const years: DividendSummary['years'] = []
  for (let year = firstYear; year <= referenceDividend.fiscalYear; year++) {
    const annual = annualSummaries.find((item) => item.fiscalYear === year)
    years.push({ year, amount: annual?.implementedTotal ?? null })
  }
  return { code, years, referenceDividend }
}
