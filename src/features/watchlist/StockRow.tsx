import { LoaderCircle } from 'lucide-react'
import { useCallback } from 'react'
import { Button } from '../../components/Button'
import type { metricsFor } from './model'
import { percent, timeLabel } from '../../lib/format'
import { Link } from 'react-router'
import type { Resource } from '../../data/api'
import type { DividendSummary } from '../../../shared/api'
import { dividendStatusFor, issueText } from '../dividends/model'
import { DividendNotices } from '../dividends/DividendNotices'
import { dividendNoticeText } from '../dividends/dividendNoticeContent'
import { isUsableQuote, quoteStatusFor, type WatchlistQuote } from './quotes'

interface Props {
  registerElement?: (code: string, element: HTMLTableRowElement) => () => void
  code: string
  summary: Resource<DividendSummary>
  name: string
  item?: WatchlistQuote & { loading: boolean; error?: string }
  metrics: ReturnType<typeof metricsFor>
  onOpenOverview: () => void
}
export function StockRow({
  registerElement,
  code,
  summary,
  name,
  item,
  metrics,
  onOpenOverview,
}: Props) {
  const ref = useCallback(
    (element: HTMLTableRowElement | null) => {
      if (element) return registerElement?.(code, element)
    },
    [code, registerElement],
  )
  const data = summary.response?.data
  const quote = item?.quote
  const reference = data?.referenceDividend
  const loading = summary.loading || !!item?.loading
  const years = data?.years ?? []
  const max = Math.max(...years.map((year) => Number(year.amount ?? 0)), 0)
  const price = isUsableQuote(quote) ? quote.price : null
  const dividendStatus = dividendStatusFor(summary)
  const missingDividend =
    !summary.error &&
    reference?.issues[0]?.code === 'MISSING_REFERENCE_YEAR' &&
    reference.notices.length === 0
  const quoteStatus = quoteStatusFor(item, item?.loading ?? false, item?.error)
  const dividendTitle = [
    reference ? `${reference.fiscalYear} 财年每股已实施分红` : '',
    ...(reference?.issues.map(issueText) ?? []),
    ...(reference?.notices.map(dividendNoticeText) ?? []),
    summary.response
      ? `获取于 ${timeLabel(summary.response.meta.fetchedAt)}`
      : '',
    summary.error ?? '',
  ]
    .filter(Boolean)
    .join('；')
  return (
    <tr
      ref={ref}
      aria-busy={loading}
      data-missing-dividend={missingDividend || undefined}
    >
      <th scope="row" className="company-cell">
        <strong>
          <Button
            variant="text"
            className="company-name-button"
            aria-haspopup="dialog"
            onClick={onOpenOverview}
          >
            {name}
          </Button>
        </strong>
        <span className="secondary company-meta">
          {code}
          <span className="row-refresh">
            {loading && (
              <LoaderCircle
                className="is-spinning"
                role="img"
                aria-label="更新中"
              >
                <title>更新中</title>
              </LoaderCircle>
            )}
          </span>
        </span>
      </th>
      <td className="trend-cell">
        <Link
          className="dividend-link"
          to={`/dividends/${code}`}
          aria-label={`查看 ${name} 的分红记录`}
        >
          {years.length ? (
            <>
              <div
                className="trend"
                role="img"
                aria-label={years
                  .map(
                    ({ year, amount }) =>
                      `${year}年：${amount === null ? '未知' : `${amount}元每股`}`,
                  )
                  .join('；')}
              >
                {years.map(({ year, amount }) => (
                  <div
                    className="trend-track"
                    key={year}
                    title={`${year}：${amount === null ? '未知' : `${amount} 元/股`}`}
                  >
                    {amount === null ? (
                      <span className="trend-missing">—</span>
                    ) : amount === '0' ? (
                      <span className="trend-zero">0</span>
                    ) : (
                      <span
                        className="trend-bar"
                        style={{
                          height: `${max ? (Number(amount) / max) * 100 : 0}%`,
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
              <span className="secondary">
                {years[0].year} — {years[years.length - 1].year} · 明细
              </span>
            </>
          ) : (
            <>
              <div className="trend" aria-hidden="true" />
              <span className="secondary">
                {summary.loading ? '加载中…' : '分红加载失败'}
              </span>
            </>
          )}
        </Link>
      </td>
      <td
        className="dividend-cell"
        data-label="上一财年分红"
        title={dividendTitle}
      >
        <strong className="money-value">
          {reference?.cashPerShare != null ? `¥${reference.cashPerShare}` : '—'}
        </strong>
        <span className="secondary">
          {reference ? '每股' : summary.loading ? '加载中…' : null}
          {reference && (
            <DividendNotices mode="compact" notices={reference.notices} />
          )}
        </span>
        {dividendStatus && (
          <span className="row-status" role="status">
            {dividendStatus}
          </span>
        )}
      </td>
      <td
        className="price-cell"
        data-label="当前价"
        title={
          quote?.quoteTime
            ? `行情时间：${timeLabel(quote.quoteTime)}`
            : undefined
        }
      >
        <strong className="money-value">
          {price ? `¥${Number(price).toFixed(2)}` : '—'}
        </strong>
        {quoteStatus && <span className="row-status">{quoteStatus}</span>}
      </td>
      <td className="yield-cell" data-label="参考股息率">
        <strong className="yield-value">
          {metrics ? percent(metrics.referenceYield) : '—'}
        </strong>
      </td>
      <td data-label="目标价格" className="target-cell">
        <strong className="money-value">
          {metrics ? `¥${metrics.targetPrice}` : '—'}
        </strong>
      </td>
      <td data-label="距目标价格" className="gap-cell">
        {metrics ? (
          metrics.reached ? (
            <span className="status-badge">已达到</span>
          ) : (
            <>
              <span className="gap-label">需下跌 </span>
              <strong>{percent(metrics.requiredDrop, 1)}</strong>
            </>
          )
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
}
