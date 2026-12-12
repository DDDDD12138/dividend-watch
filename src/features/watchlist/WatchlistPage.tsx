import { Plus } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { FastScroll } from '../../components/FastScroll'
import { Button } from '../../components/Button'
import { RefreshButton } from '../../components/RefreshButton'
import { validYield } from './model'
import { StockRow } from './StockRow'
import { SortMenu } from './SortMenu'
import { usePreferences } from './useWatchlist'
import { useWatchlistPosition } from './useWatchlistPosition'
import { useWatchlistRows } from './useWatchlistRows'
import { useVisibleCompanies } from './useVisibleCompanies'
import { AddCompanyDialog } from './AddCompanyDialog'
import type { Company } from '../../../shared/api'
import { percent, timeLabel } from '../../lib/format'
import { CompanyOverviewDialog } from '../company/CompanyOverviewDialog'
import { useCompanyOverviewNavigation } from '../company/useCompanyOverviewNavigation'
import { homePage } from '../../../shared/public-pages'
import { PageMetadata } from '../../pages/PageMetadata'
import { DividendExamples, WatchlistHeading } from './WatchlistIntro'
import { WatchlistTable } from './WatchlistTable'
import './watchlist.css'

export function WatchlistPage() {
  useWatchlistPosition()
  const { overviewCode, openOverview, closeOverview } =
    useCompanyOverviewNavigation()
  const watchlist = usePreferences()
  const { companies, expectedYield, sort, storageError } = watchlist
  const followedCodes = companies.codes
  const { codes: visibleCodes, symbolByCode } = useVisibleCompanies(
    companies,
    overviewCode !== null,
  )
  const [revision, setRevision] = useState(0)
  const rows = useWatchlistRows(
    visibleCodes,
    symbolByCode,
    revision,
    expectedYield,
  )
  const { quotes } = rows
  const rowElements = useRef(new Map<string, HTMLTableRowElement>())
  const registerElement = useCallback(
    (code: string, element: HTMLTableRowElement) => {
      rowElements.current.set(code, element)
      return () => {
        rowElements.current.delete(code)
      }
    },
    [],
  )
  const getItemElement = useCallback(
    (code: string) => rowElements.current.get(code) ?? null,
    [],
  )
  const [yieldInput, setYieldInput] = useState(expectedYield)
  const [addedNames, setAddedNames] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  const invalidYield = !validYield(yieldInput)
  const codes = sort === 'yield' ? rows.order : visibleCodes
  const names = {
    ...addedNames,
    ...Object.fromEntries(
      Object.values(quotes.items).flatMap(({ quote }) =>
        quote ? [[quote.code, quote.name]] : [],
      ),
    ),
  }
  function add(company: Company) {
    if (!watchlist.add(company)) return
    setAddedNames((previous) => ({ ...previous, [company.code]: company.name }))
    setNotice(`已关注 ${company.name}`)
  }
  function remove(code: string) {
    watchlist.remove(code)
    setAddedNames((previous) => {
      const next = { ...previous }
      delete next[code]
      return next
    })
    setNotice(`已取消关注 ${names[code] ?? code}`)
  }
  const empty = codes.length === 0
  const addCompanyButton = (
    <Button variant="primary" onClick={() => setAdding(true)}>
      <Plus />
      添加关注
    </Button>
  )
  return (
    <main className="data-page watchlist-page">
      <PageMetadata {...homePage} />
      <header className="page-heading">
        <WatchlistHeading />
        {!empty && addCompanyButton}
      </header>
      {storageError && (
        <p className="error-text" role="alert">
          {storageError}
        </p>
      )}
      {rows.error && (
        <p className="error-text" role="status">
          {rows.error}
        </p>
      )}
      <section className="watchlist-surface" aria-label="自选公司">
        <div className="watchlist-toolbar">
          <h2 className="list-heading">
            关注列表 <span>{codes.length} 家</span>
          </h2>
          <div className="toolbar-actions">
            <div className="yield-control">
              <label htmlFor="expected-yield">期望股息率</label>
              <div className="yield-input">
                <input
                  id="expected-yield"
                  type="number"
                  min="0.01"
                  max="100"
                  step="any"
                  required
                  inputMode="decimal"
                  autoComplete="off"
                  value={yieldInput}
                  aria-invalid={invalidYield}
                  aria-describedby={invalidYield ? 'yield-error' : undefined}
                  onChange={(event) => {
                    const value = event.target.value
                    setYieldInput(value)
                    if (validYield(value)) watchlist.setExpectedYield(value)
                  }}
                />
                <span>%</span>
              </div>
              {invalidYield && (
                <span id="yield-error" className="error-text">
                  请输入 0.01–100，当前按 {expectedYield}% 计算
                </span>
              )}
            </div>

            {!empty && (
              <>
                <SortMenu value={sort} onChange={watchlist.setSort} />
                <RefreshButton
                  refreshing={rows.loading}
                  onRefresh={() => {
                    setRevision((value) => value + 1)
                    setNotice('已请求刷新，数据将分别更新')
                  }}
                />
              </>
            )}
          </div>
        </div>
        {quotes.error && !empty && (
          <p className="table-message error-text" role="status">
            {Object.values(quotes.items).some((item) => item.quote)
              ? '行情更新失败'
              : '行情加载失败'}
          </p>
        )}
        {!empty ? (
          <WatchlistTable>
            {codes.map((code) => (
              <StockRow
                key={code}
                registerElement={registerElement}
                code={code}
                name={names[code] ?? code}
                {...rows.items[code]}
                onOpenOverview={openOverview}
              />
            ))}
          </WatchlistTable>
        ) : (
          <div className="empty-state">
            <h2>你还没有关注任何公司</h2>
            <p className="secondary">关注后，可以在这里对比各家公司的股息率</p>
            {addCompanyButton}
            <DividendExamples />
          </div>
        )}
        <p className="table-footer">
          股息率与目标价格按上一财年税前每股已实施现金分红计算，未作送转调整。
        </p>
      </section>
      <FastScroll
        label="快速定位公司"
        items={codes.map((code) => {
          const { referenceYield } = rows.items[code]
          return {
            id: code,
            label: names[code] ?? code,
            value: referenceYield === undefined ? '—' : percent(referenceYield),
          }
        })}
        getItemElement={getItemElement}
        disabled={adding || overviewCode !== null}
      />
      <footer className="page-footer">
        <details className="data-info">
          <summary>数据说明</summary>
          <div>
            <p>
              行情来自腾讯，分红来自东方财富。打开页面或手动刷新时获取数据。
            </p>
            {quotes.fetchedAt && (
              <p>行情获取时间：{timeLabel(quotes.fetchedAt)}</p>
            )}
            <p>
              各公司行情时间见价格提示；“—”表示数据不可用，并非零分红。自选与设置保存在本浏览器。
            </p>
          </div>
        </details>
      </footer>
      <p className="sr-only" role="status">
        {notice}
      </p>
      {adding && (
        <AddCompanyDialog
          codes={followedCodes}
          names={names}
          onAdd={add}
          onRemove={remove}
          onClose={() => setAdding(false)}
        />
      )}
      {overviewCode && (
        <CompanyOverviewDialog
          key={overviewCode}
          code={overviewCode}
          symbol={
            companies.symbolByCode.get(overviewCode) ??
            symbolByCode.get(overviewCode)
          }
          name={names[overviewCode]}
          followed={followedCodes.includes(overviewCode)}
          followError={storageError}
          onFollow={add}
          onUnfollow={() => remove(overviewCode)}
          expectedYield={expectedYield}
          onClose={closeOverview}
        />
      )}
    </main>
  )
}
