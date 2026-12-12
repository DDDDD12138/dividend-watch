import { afterEach, expect, it, vi } from 'vitest'
import {
  createWatchlistBatch,
  type WatchlistLoader,
} from '../src/features/watchlist/useWatchlistBatch'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const schedule = vi.fn<(callback: FrameRequestCallback) => number>(() => 1)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', schedule)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const load = vi.fn<WatchlistLoader<{ value: number }>>().mockResolvedValue()
  const visible: ReadonlySet<string> = new Set(['a', 'b', 'c'])
  let snapshot = { key: 'a,b,c', visible, items: {} }
  const commit = vi.fn()
  const batch = createWatchlistBatch<{ value: number }>((update) => {
    snapshot = update(snapshot)
    commit()
  })
  function publish(request: number, id: string, value: number) {
    load.mock.calls[request][2](() => ({ [id]: { value } }))
  }
  function flush() {
    schedule.mock.lastCall![0](0)
    return snapshot.items
  }
  return { batch, visible, load, schedule, cancel, publish, commit, flush }
}

it('commits one snapshot per frame across streams and shows partial results', async () => {
  const { batch, visible, load, schedule, publish, commit, flush } = setup()
  batch.sync(visible, 1, 2, load)
  await Promise.resolve()
  publish(0, 'a', 1)
  publish(1, 'c', 3)
  expect(schedule).toHaveBeenCalledOnce()
  expect(commit).not.toHaveBeenCalled()
  const first = flush()
  expect(first).toEqual({
    a: { value: 1, revision: 1 },
    c: { value: 3, revision: 1 },
  })
  expect(commit).toHaveBeenCalledOnce()
  publish(0, 'b', 2)
  expect(flush()).toEqual({ ...first, b: { value: 2, revision: 1 } })
  expect(first).not.toHaveProperty('b')
  expect(commit).toHaveBeenCalledTimes(2)
})

it('drops a queued result if its row was removed and re-added before the frame', async () => {
  const { batch, visible, load, publish, flush } = setup()
  batch.sync(visible, 1, 3, load)
  await Promise.resolve()
  publish(0, 'a', 1)
  publish(0, 'b', 2)
  batch.sync(new Set(['b', 'c']), 1, 3, load)
  batch.sync(visible, 1, 3, load)
  await Promise.resolve()
  expect(load.mock.calls[1][0]).toEqual(['a'])
  expect(flush()).toEqual({ b: { value: 2, revision: 1 } })
  publish(1, 'a', 4)
  expect(flush()).toHaveProperty('a.value', 4)
})

it('cancels queued frames and ignores late results on refresh or unmount', async () => {
  const { batch, visible, load, cancel, schedule, publish, flush } = setup()
  batch.sync(visible, 1, 3, load)
  await Promise.resolve()
  publish(0, 'a', 1)
  batch.clear()
  expect(cancel).toHaveBeenCalledWith(1)
  expect(load.mock.calls[0][1].aborted).toBe(true)
  publish(0, 'b', 2)
  expect(schedule).toHaveBeenCalledOnce()
  batch.sync(visible, 2, 3, load)
  await Promise.resolve()
  publish(1, 'c', 3)
  expect(flush()).toEqual({ c: { value: 3, revision: 2 } })
})
