import { afterEach, describe, expect, it, vi } from 'vitest'
import { request, requestError } from '../src/data/api'

afterEach(() => vi.unstubAllGlobals())

function fail(body: unknown, status = 404) {
  vi.stubGlobal('fetch', async () => Response.json(body, { status }))
  return request('/api/test', new AbortController().signal)
}

describe('client error presentation', () => {
  it('distinguishes an unsupported company from a missing endpoint with the same HTTP status', async () => {
    await expect(
      fail({ error: { code: 'UNSUPPORTED_COMPANY' } }),
    ).rejects.toThrow('暂不支持该公司')
    await expect(fail({ error: { code: 'NOT_FOUND' } })).rejects.toThrow(
      '接口不存在，请刷新页面后重试',
    )
  })
  it('uses the typed error code for validation and internal errors', async () => {
    await expect(
      fail({ error: { code: 'INVALID_CODE' } }, 400),
    ).rejects.toThrow('股票代码必须为六位数字')
    await expect(
      fail({ error: { code: 'INTERNAL_ERROR' } }, 500),
    ).rejects.toThrow('服务出现异常，请稍后重试')
  })
  it.each([
    null,
    {},
    { error: null },
    { error: { code: 'NEW_CODE' } },
    { error: { code: 'toString' } },
  ])(
    'uses a generic message for unrecognized error bodies: %j',
    async (body) => {
      await expect(fail(body)).rejects.toThrow('数据暂不可用，请稍后重试')
    },
  )
  it('does not infer unsupported companies from non-JSON 404 responses', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('<h1>Not found</h1>', { status: 404 }),
    )
    await expect(
      request('/api/test', new AbortController().signal),
    ).rejects.toThrow('数据暂不可用，请稍后重试')
  })
  it.each([
    [new DOMException('timeout', 'TimeoutError'), '请求超时，请重试'],
    [new TypeError('Failed to fetch'), '网络连接失败，请重试'],
  ])('preserves network and timeout feedback', async (error, message) => {
    vi.stubGlobal('fetch', async () => {
      throw error
    })
    const caught = await request(
      '/api/test',
      new AbortController().signal,
    ).catch((error: unknown) => error)
    expect(requestError(caught)).toBe(message)
  })
  it('keeps successful responses intact', async () => {
    const response = {
      data: [],
      meta: {
        source: 'eastmoney',
        fetchedAt: '2026-10-20T01:00:00Z',
        cache: 'miss',
        issues: [],
      },
    }
    vi.stubGlobal('fetch', async () => Response.json(response))
    expect(
      await request('/api/companies?q=银行', new AbortController().signal),
    ).toEqual(response)
  })
})

describe('API idle timeout', () => {
  afterEach(() => vi.useRealTimers())

  it('allows a JSON download to exceed 30 seconds while data is arriving', async () => {
    vi.useFakeTimers()
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        stream = controller
      },
    })
    vi.stubGlobal('fetch', async () => new Response(body))
    const result = request('/api/test', new AbortController().signal)
    const encoder = new TextEncoder()
    await vi.advanceTimersByTimeAsync(20_000)
    stream.enqueue(encoder.encode('{"data":'))
    await vi.advanceTimersByTimeAsync(20_000)
    stream.enqueue(encoder.encode('[]}'))
    stream.close()
    await expect(result).resolves.toEqual({ data: [] })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('times out while waiting for response headers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      (_path: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () =>
            reject(new TypeError('Failed to fetch')),
          )
        }),
    )
    const result = request('/api/test', new AbortController().signal)
    const timedOut = expect(result).rejects.toMatchObject({
      name: 'TimeoutError',
    })
    await vi.advanceTimersByTimeAsync(30_000)
    await timedOut
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a stalled body immediately when the caller aborts', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    vi.stubGlobal(
      'fetch',
      async () => new Response(new ReadableStream({ cancel })),
    )
    const controller = new AbortController()
    const result = request('/api/test', controller.signal)
    await vi.advanceTimersByTimeAsync(1)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})
