import { MAX_SUMMARY_CODES } from '../../../shared/batches'
import type { DividendSummary } from '../../../shared/api'
import { readSummaries, summaryCode } from '../../../shared/dividendStream'
import {
  apiErrorMessage,
  requestError,
  requestResponse,
  type Resource,
} from '../../data/api'
import { useWatchlistBatch, type WatchlistLoader } from './useWatchlistBatch'

type DividendState = Omit<Resource<DividendSummary>, 'loading'>

export const loadSummaries: WatchlistLoader<DividendState> = async (
  codes,
  signal,
  publish,
) => {
  const pending = new Set(codes)
  let failure = '分红数据传输中断，请重试'
  try {
    const path = `/api/dividend-summaries?codes=${codes.join(',')}`
    await requestResponse(path, signal, async (response) => {
      for await (const line of readSummaries(response)) {
        const code = summaryCode(line)
        if (!pending.delete(code)) continue
        publish((previous) => ({
          [code]:
            'data' in line
              ? { response: line }
              : {
                  response: previous[code]?.response,
                  error: apiErrorMessage(line),
                },
        }))
      }
    })
  } catch (error) {
    if (!(error instanceof SyntaxError)) failure = requestError(error)
  }
  if (pending.size && !signal.aborted) {
    publish((previous) =>
      Object.fromEntries(
        [...pending].map((code) => [
          code,
          {
            response: previous[code]?.response,
            error: failure,
          },
        ]),
      ),
    )
  }
}

export function useWatchlistDividends(
  codes: string[],
  revision: number,
): Record<string, Resource<DividendSummary>> {
  const batch = useWatchlistBatch(
    codes,
    revision,
    MAX_SUMMARY_CODES,
    loadSummaries,
  )
  return Object.fromEntries(
    codes.map((code) => {
      const item = batch.items[code]
      const loading = batch.loading(code)
      return [
        code,
        {
          response: item?.response,
          loading,
          error: loading ? undefined : item?.error,
        },
      ]
    }),
  )
}
