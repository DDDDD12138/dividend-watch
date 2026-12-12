import { LoaderCircle } from 'lucide-react'
import { memo, useCallback } from 'react'
import { Button } from '../../components/Button'
import type { stockRowData } from './model'
import { percent, percentOneDecimal, timeLabel } from '../../lib/format'
import { Link } from 'react-router'
import { dividendStatusFor, issueText } from '../dividends/model'
import { DividendNotices } from '../dividends/DividendNotices'
import { dividendNoticeText } from '../dividends/dividendNoticeContent'
import { isUsableQuote, quoteStatusFor } from './quotes'

type Props = ReturnType<typeof stockRowData> & {
  registerElement?: (code: string, element: HTMLTableRowElement) => () => void
  code: string
  name: string
  onOpenOverview: (code: string) => void
}
export const StockRow = memo(function StockRow({
  registerElement,
  code,
  name,
  dividendResponse,
  dividendLoading,
  dividendError,
  quote,
  quoteLoading,
  quoteFailed,
  quoteError,
  referenceYield,
  targetPrice,
  reached,
  requiredDrop,
  onOpenOverview,
}: Props) {
  const ref = useCallback(
    (element: HTMLTableRowElement | null) => {
      if (element) return registerElement?.(code, element)
    },
    [code, registerElement],
  )
  const data = dividendResponse?.data
  const reference = data?.referenceDividend
  const loading = dividendLoading || quoteLoading
  const years = data?.years ?? []
  const max = Math.max(...years.map((year) => Number(year.amount ?? 0)), 0)
  const price = isUsableQuote(quote) ? quote.price : null
  const dividendStatus = dividendStatusFor({
    response: dividendResponse,
    loading: dividendLoading,
    error: dividendError,
  })
  const quoteStatus = quoteStatusFor(
    { quote, failed: quoteFailed },
    quoteLoading,
    quoteError,
  )
  const missingDividend =
    !dividendError &&
    reference?.issues[0]?.code === 'MISSING_REFERENCE_YEAR' &&
    reference.notices.length === 0
  const dividendTitle = [
    reference ? `${reference.fiscalYear} 财年每股已实施分红` : '',
    ...(reference?.issues.map(issueText) ?? []),
    ...(reference?.notices.map(dividendNoticeText) ?? []),
    dividendResponse
      ? `获取于 ${timeLabel(dividendResponse.meta.fetchedAt)}`
      : '',
    dividendError ?? '',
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
            onClick={() => onOpenOverview(code)}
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
                {dividendLoading ? '加载中…' : '分红加载失败'}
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
          {reference ? '每股' : dividendLoading ? '加载中…' : null}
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
          {referenceYield === undefined ? '—' : percent(referenceYield)}
        </strong>
      </td>
      <td data-label="目标价格" className="target-cell">
        <strong className="money-value">
          {targetPrice === undefined ? '—' : `¥${targetPrice}`}
        </strong>
      </td>
      <td data-label="距目标价格" className="gap-cell">
        {requiredDrop !== undefined ? (
          reached ? (
            <span className="status-badge">已达到</span>
          ) : (
            <>
              <span className="gap-label">需下跌 </span>
              <strong>{percentOneDecimal(requiredDrop)}</strong>
            </>
          )
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
})
