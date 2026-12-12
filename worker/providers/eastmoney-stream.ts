import { SourceDataError, SourceError } from './errors'

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (cause) {
    throw new SourceDataError('eastmoney', 'Invalid JSON', { cause })
  }
}

// Scan each character once, including when a quoted string or escape spans chunks.
// JSON.parse handles the actual values, including any nested objects in a row.
function rowScanner() {
  // Scanning starts inside result.data, with the root and result objects open.
  const resultDepth = 2
  let depth = resultDepth
  let quoted = false
  let escaped = false
  return (chunk: string) => {
    let end = 0
    let closed = false
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]
      if (quoted) {
        if (escaped) escaped = false
        else if (c === '\\') escaped = true
        else if (c === '"') quoted = false
      } else if (c === '"') quoted = true
      else if (c === '{') depth++
      else if (c === '}') {
        depth--
        if (!closed && depth === resultDepth) end = i + 1
      } else if (c === ']' && depth === resultDepth) closed = true
    }
    return { end, closed, complete: depth === 0 }
  }
}

async function* readChunks(response: Response, signal: AbortSignal) {
  if (!response.body)
    throw new SourceError('eastmoney', 'Missing dividend body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false })
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    while (true) {
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        decoder.decode()
        return
      }
      yield decoder.decode(value, { stream: true })
    }
  } catch (cause) {
    throw new SourceError('eastmoney', 'Source body unavailable', { cause })
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

// Once a batch has been consumed, the next bytes must either end the array
// or separate that batch from the following object. Never accept a trailing comma.
function afterBatch(text: string) {
  if (/^[ \r\n\t]*\]/.test(text)) return text
  const separator = /^[ \r\n\t]*,[ \r\n\t]*(?=\{)/.exec(text)
  if (!separator)
    throw new SourceDataError('eastmoney', 'Invalid row separator')
  return text.slice(separator[0].length)
}

export async function readReportPage(
  response: Response,
  signal: AbortSignal,
  onRows: (rows: unknown[]) => Promise<void>,
) {
  const scan = rowScanner()
  let header = ''
  let buffer = ''
  let closed = false
  let delivered = 0
  for await (const chunk of readChunks(response, signal)) {
    buffer += chunk
    if (closed) continue
    let part = chunk
    if (!header) {
      const match = /"data"\s*:\s*\[/.exec(buffer)
      if (!match) continue
      const start = match.index + match[0].length
      // Check the path before publishing anything from the array.
      header = buffer.slice(0, start)
      const prefix = parse(header + ']}}') as {
        result?: { data?: unknown }
        success?: boolean
      }
      if (!Array.isArray(prefix.result?.data) || prefix.success === false)
        throw new SourceDataError('eastmoney', 'Invalid dividend envelope')
      buffer = buffer.slice(start)
      part = buffer
    }
    const boundary = scan(part)
    closed = boundary.closed
    // When the whole envelope is available, check its metadata first.
    if (!boundary.end || boundary.complete) continue
    const end = buffer.length - part.length + boundary.end
    const batch = buffer.slice(0, end)
    const rows = parse(
      '[' + (delivered ? afterBatch(batch) : batch) + ']',
    ) as unknown[]
    await onRows(rows)
    delivered += rows.length
    buffer = buffer.slice(end)
  }
  // Reattach only the unconsumed part of result.data to its envelope.
  const body = parse(header + (delivered ? afterBatch(buffer) : buffer))
  return { body, delivered }
}
