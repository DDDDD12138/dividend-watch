import { readSummaries, summaryCode } from '../shared/dividendStream'
import type { SummaryLoader } from './summary-stream'

// 13 reads + up to 20 source pages + 13 writes fit one Free invocation.
export const GROUP_SIZE = 13

export function boundSummaries(service: {
  fetch(request: Request): Promise<Response>
}): SummaryLoader {
  return async (codes, at, emit, signal) => {
    async function relay(group: string[]) {
      const request = new Request('https://dividend-summaries.internal/', {
        method: 'POST',
        body: JSON.stringify({ codes: group, at }),
        signal,
      })
      const response = await service.fetch(request)
      for await (const line of readSummaries(response)) {
        if (signal.aborted) return
        if (group.includes(summaryCode(line))) emit(line)
      }
    }

    const calls = []
    for (let start = 0; start < codes.length; start += GROUP_SIZE) {
      calls.push(relay(codes.slice(start, start + GROUP_SIZE)))
    }
    // Each stream finishes independently. The response marks only missing codes as failed.
    const results = await Promise.allSettled(calls)
    for (const result of results) {
      if (result.status === 'rejected' && !signal.aborted)
        console.error('Summary worker failed', result.reason)
    }
  }
}
