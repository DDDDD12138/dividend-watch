import { Plus } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { FastScroll } from '../../components/FastScroll'
import { Button } from '../../components/Button'
import { RefreshButton } from '../../components/RefreshButton'
import { MAX_WATCHLIST_SIZE } from '../../../shared/api'
import { validYield } from './model'
import { StockRow } from './StockRow'
import { SortMenu } from './SortMenu'
import { usePreferences } from './useWatchlist'
import { useQuotes } from './useQuotes'
import { useWatchlistPosition } from './useWatchlistPosition'
import { useWatchlistRows } from './useWatchlistRows'
import { useVisibleCompanies } from './useVisibleCompanies'
import { AddCompanyDialog } from './AddCompanyDialog'
import type { Company } from '../../../shared/api'
import { percent, timeLabel } from '../../lib/format'
import { CompanyOverviewDialog } from '../company/CompanyOverviewDialog'
import { useCompanyOverviewNavigation } from '../company/useCompanyOverviewNavigation'
import './watchlist.css'

export function WatchlistPage() {
  useWatchlistPosition()
  const { overviewCode, openOverview, closeOverview } =
    useCompanyOverviewNavigation()
  const { preferences, update, storageError } = usePreferences()
  const followedCodes = preferences.entries.map((entry) => entry.code)
  const visibleCodes = useVisibleCompanies(followedCodes, overviewCode !== null)
  const [revision, setRevision] = useState(0)
  const rows = useWatchlistRows(visibleCodes, revision)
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
  const quotes = useQuotes(visibleCodes, revision)
  const [yieldInput, setYieldInput] = useState(preferences.expectedYield)
  const [addedNames, setAddedNames] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')
  const refreshing = quotes.loading || rows.loading
  const invalidYield = !validYield(yieldInput)
  const codes = preferences.sort === 'yield' ? rows.order : visibleCodes
  const names = {
    ...addedNames,
    ...Object.fromEntries(
      Object.entries(quotes.items).flatMap(([code, item]) =>
        item.quote ? [[code, item.quote.name]] : [],
      ),
    ),
  }
  function add(company: Company) {
    if (
      followedCodes.includes(company.code) ||
      followedCodes.length >= MAX_WATCHLIST_SIZE
    )
      return
    setAddedNames((previous) => ({ ...previous, [company.code]: company.name }))
    const entry = { code: company.code, market: company.market }
    update({ ...preferences, entries: [...preferences.entries, entry] })
    setNotice(`已添加 ${company.name}`)
  }
  function remove(code: string) {
    const entries = preferences.entries.filter((entry) => entry.code !== code)
    update({ ...preferences, entries })
    setAddedNames((previous) => {
      const next = { ...previous }
      delete next[code]
      return next
    })
    setNotice(`已移除 ${names[code] ?? code}`)
  }
  return (
    <main className="data-page watchlist-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">YOUR DIVIDEND WATCHLIST</p>
          <h1>我关注的公司</h1>
          <p className="secondary">看看分红是否稳定，再看看现在的价格。</p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setAdding(true)
          }}
        >
          <Plus />
          添加公司
        </Button>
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
                    if (validYield(value))
                      update({ ...preferences, expectedYield: value })
                  }}
                />
                <span>%</span>
              </div>
              {invalidYield && (
                <span id="yield-error" className="error-text">
                  请输入 0.01–100，当前按 {preferences.expectedYield}% 计算
                </span>
              )}
            </div>

            <SortMenu
              value={preferences.sort}
              onChange={(sort) => update({ ...preferences, sort })}
            />
            <RefreshButton
              refreshing={refreshing}
              onRefresh={() => {
                setRevision((value) => value + 1)
                setNotice('已请求刷新，数据将分别更新')
              }}
            />
          </div>
        </div>
        {quotes.error && codes.length > 0 && (
          <p className="table-message error-text" role="status">
            {Object.values(quotes.items).some((item) => item.quote)
              ? '行情更新失败'
              : '行情加载失败'}
          </p>
        )}
        {codes.length ? (
          <table className="stock-table">
            <colgroup>
              <col className="col-company" />
              <col className="col-trend" />
              <col className="col-dividend" />
              <col />
              <col />
              <col className="col-target" />
              <col className="col-gap" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">公司</th>
                <th scope="col">近 5 年分红 · 已实施合计</th>
                <th scope="col">上一财年分红</th>
                <th scope="col">当前价</th>
                <th scope="col">参考股息率</th>
                <th scope="col" className="target-cell">
                  目标价格
                </th>
                <th scope="col">距目标价格</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((code) => (
                <StockRow
                  key={code}
                  registerElement={registerElement}
                  code={code}
                  name={names[code]}
                  item={quotes.items[code]}
                  quoteLoading={quotes.items[code].loading}
                  quoteError={quotes.items[code].error}
                  expectedYield={preferences.expectedYield}
                  revision={revision}
                  onResult={rows.onResult}
                  onOpenOverview={() => openOverview(code)}
                />
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty-state">
            <span className="empty-mark" aria-hidden="true">
              <Plus />
            </span>
            <h2>从第一家公司开始</h2>
            <p className="secondary">
              添加你关注的公司，查看历史分红与目标价格。
            </p>
            <Button onClick={() => setAdding(true)}>添加关注</Button>
          </div>
        )}
        <p className="table-footer">
          股息率与目标价格按上一财年税前每股已实施现金分红计算，未作送转调整。
        </p>
      </section>
      <FastScroll
        label="快速定位公司"
        items={codes.map((code) => ({
          id: code,
          label: rows.results[code]?.name ?? names[code] ?? code,
          value:
            rows.results[code]?.yield !== undefined
              ? percent(rows.results[code].yield)
              : '—',
        }))}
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
          name={names[overviewCode]}
          followed={followedCodes.includes(overviewCode)}
          followLimitReached={followedCodes.length >= MAX_WATCHLIST_SIZE}
          followError={storageError}
          onFollow={add}
          onUnfollow={() => remove(overviewCode)}
          expectedYield={preferences.expectedYield}
          onClose={closeOverview}
        />
      )}
    </main>
  )
}
