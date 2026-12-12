import { MAX_SUMMARY_GROUP_SIZE } from '../shared/batches'
import { readSummaries, summaryCode } from '../shared/dividendStream'
import type { SummaryLoader } from './summary-stream'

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

    // Use the fewest Worker calls and balance the remaining codes across them.
    const calls = []
    const count = Math.ceil(codes.length / MAX_SUMMARY_GROUP_SIZE)
    let start = 0
    for (let left = count; left > 0; left--) {
      const size = Math.ceil((codes.length - start) / left)
      calls.push(relay(codes.slice(start, start + size)))
      start += size
    }
    // Finish independent streams before marking any missing codes as unavailable.
    for (const result of await Promise.allSettled(calls)) {
      if (result.status === 'rejected' && !signal.aborted)
        console.error('Summary worker failed', result.reason)
    }
  }
}
