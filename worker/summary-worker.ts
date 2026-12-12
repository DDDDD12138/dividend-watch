import { SourceCache } from './services/cache'
import { dividendService } from './services/dividends'
import { summaryResponse } from './summary-stream'
import { FREE_SUBREQUESTS, MAX_SUMMARY_GROUP_SIZE } from '../shared/batches'

const dividends = dividendService(
  {
    cache: new SourceCache(caches.default),
    fetcher: fetch,
    now: () => new Date(),
  },
  { subrequests: FREE_SUBREQUESTS },
)

export default {
  async fetch(request: Request) {
    const { codes, at } = (await request.json()) as {
      codes: string[]
      at: string
    }
    if (codes.length > MAX_SUMMARY_GROUP_SIZE)
      return new Response(null, { status: 400 })
    return summaryResponse(
      codes,
      new Date(at),
      dividends.summaries,
      request.signal,
    )
  },
}
