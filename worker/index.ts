import { env } from 'cloudflare:workers'
import { createApp } from './app'
import { boundSummaries } from './summary-binding'

export default createApp({
  cache: caches.default,
  summaries: boundSummaries(env.DIVIDEND_SUMMARIES),
})
