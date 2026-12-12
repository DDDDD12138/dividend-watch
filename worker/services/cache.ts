export interface ResponseCache {
  match(key: Request): Promise<Response | undefined>
  put(key: Request, value: Response): Promise<void>
}
export class SourceCache {
  private cache: ResponseCache | undefined
  private now: () => Date
  constructor(cache?: ResponseCache, now: () => Date = () => new Date()) {
    this.cache = cache
    this.now = now
  }
  private request(key: string) {
    // Versioned contracts keep earlier source responses out of current caches.
    return new Request(`https://dividend-watch-cache.invalid/a-share-v3/${key}`)
  }

  async read<T>(key: string): Promise<T | undefined> {
    try {
      const response = await this.cache?.match(this.request(key))
      if (response) {
        const entry = (await response.json()) as { expiresAt: number; value: T }
        if (entry.expiresAt > this.now().getTime()) return entry.value
      }
    } catch {
      /* Cache failure does not prevent a source request. */
    }
  }

  async write<T>(key: string, ttl: number, value: T) {
    try {
      await this.cache?.put(
        this.request(key),
        Response.json(
          { expiresAt: this.now().getTime() + ttl * 1000, value },
          { headers: { 'Cache-Control': `public, max-age=${ttl}` } },
        ),
      )
    } catch {
      /* Non-durable optimization, not the data source. */
    }
  }

  async get<T>(
    key: string,
    ttl: number,
    load: () => Promise<T>,
    cacheable: (value: T) => boolean,
  ): Promise<{ value: T; hit: boolean }> {
    const cached = await this.read<T>(key)
    if (cached !== undefined) return { value: cached, hit: true }
    const value = await load()
    if (cacheable(value)) await this.write(key, ttl, value)
    return { value, hit: false }
  }
}
