import type { DividendSummaryLine } from './api'

export function summaryCode(line: DividendSummaryLine) {
  return 'data' in line ? line.data.code : line.code
}

// A chunk can split a UTF-8 character or contain several company records.
export async function* readSummaries(response: Response) {
  if (!response.ok || !response.body) throw new Error('分红数据暂不可用')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false })
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        yield JSON.parse(line) as DividendSummaryLine
      }
    }
    if (buffer || decoder.decode()) throw new Error('分红数据传输中断')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
