import type { DividendSummaryLine } from '../shared/api'
import { summaryCode } from '../shared/dividendStream'
import { SourceError } from './providers/errors'

export type SummaryLoader = (
  codes: string[],
  at: Date,
  emit: (line: DividendSummaryLine) => void,
  signal: AbortSignal,
) => Promise<void>

export function summaryResponse(
  codes: string[],
  at: Date,
  load: SummaryLoader,
  requestSignal?: AbortSignal,
) {
  const cancel = new AbortController()
  const signal = requestSignal
    ? AbortSignal.any([cancel.signal, requestSignal])
    : cancel.signal
  const encoder = new TextEncoder()
  const pending = new Set(codes)
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      function emit(line: DividendSummaryLine) {
        if (signal.aborted || !pending.delete(summaryCode(line))) return
        controller.enqueue(encoder.encode(JSON.stringify(line) + '\n'))
      }
      async function run() {
        let failure: 'UPSTREAM_UNAVAILABLE' | 'INTERNAL_ERROR' =
          'UPSTREAM_UNAVAILABLE'
        try {
          await load(codes, at, emit, signal)
        } catch (error) {
          if (!signal.aborted) {
            console.error('Dividend stream failed', error)
            if (!(error instanceof SourceError)) failure = 'INTERNAL_ERROR'
          }
        }
        if (!cancel.signal.aborted) {
          for (const code of pending) emit({ code, error: { code: failure } })
          controller.close()
        }
      }
      void run()
    },
    cancel() {
      cancel.abort()
    },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
    },
  })
}
