import { useState, type ComponentProps } from 'react'
import { stockSymbol, type CompanyProfile } from '../../../shared/api'
import { useDividends, useResource } from '../../data/api'
import { dividendStatusFor } from '../dividends/model'
import { quoteStatusFor } from '../watchlist/quotes'
import { useQuotes } from '../watchlist/useQuotes'
import { useSavedYield, type YieldStore } from '../watchlist/yieldStore'
import { CompanyOverview } from './CompanyOverview'

type Props = Pick<
  ComponentProps<typeof CompanyOverview>,
  | 'code'
  | 'name'
  | 'followed'
  | 'followError'
  | 'onFollow'
  | 'onUnfollow'
  | 'onClose'
>

// Requests and trial state live with the dialog, independently of list membership.
export function CompanyOverviewDialog({
  code,
  name,
  symbol,
  yieldStore,
  ...props
}: Props & { symbol?: string; yieldStore: YieldStore }) {
  const expectedYield = useSavedYield(yieldStore)
  const history = useDividends(code, 0)
  const [revision, setRevision] = useState(0)
  const profile = useResource<CompanyProfile>(
    `/api/companies/${code}/profile`,
    revision,
  )
  const company = profile.response?.data.company
  const quoteSymbol = symbol ?? (company && stockSymbol(company))
  const quotes = useQuotes(quoteSymbol ? [quoteSymbol] : [], 0)
  const item = quoteSymbol ? quotes.items[quoteSymbol] : undefined
  const loading = quotes.loading || (!quoteSymbol && profile.loading)
  const quote = item?.quote
  return (
    <CompanyOverview
      code={code}
      name={quote?.name ?? name}
      expectedYield={expectedYield}
      quote={quote ?? null}
      history={history}
      {...props}
      profile={profile}
      retryProfile={() => setRevision((value) => value + 1)}
      quoteLoading={loading}
      quoteStatus={quoteStatusFor(item, loading, quotes.error)}
      dividendStatus={dividendStatusFor(history)}
    />
  )
}
