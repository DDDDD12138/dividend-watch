import { memo, useCallback, useSyncExternalStore } from 'react'
import type { Quote } from '../../../shared/api'
import { percentOneDecimal } from '../../lib/format'
import { metricsFor } from './model'
import type { YieldStore } from './yieldStore'

interface Props {
  code: string
  yieldStore: YieldStore
  dividend: string | null | undefined
  quote: Quote | null
}

export const TargetMetrics = memo(function TargetMetrics({
  code,
  yieldStore,
  dividend,
  quote,
}: Props) {
  const subscribe = useCallback(
    (notify: () => void) => yieldStore.subscribe(code, notify),
    [code, yieldStore],
  )
  const snapshot = () => yieldStore.getSnapshot(code)
  const expectedYield = useSyncExternalStore(subscribe, snapshot, snapshot)
  const metrics = metricsFor(dividend, quote, expectedYield)
  return (
    <>
      <td data-label="目标价格" className="target-cell">
        <strong className="money-value">
          {metrics ? `¥${metrics.targetPrice}` : '—'}
        </strong>
      </td>
      <td data-label="距目标价格" className="gap-cell">
        {!metrics ? (
          '—'
        ) : metrics.reached ? (
          <span className="status-badge">已达到</span>
        ) : (
          <>
            <span className="gap-label">需下跌 </span>
            <strong>{percentOneDecimal(metrics.requiredDrop)}</strong>
          </>
        )}
      </td>
    </>
  )
})
