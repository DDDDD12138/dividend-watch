import { afterEach, expect, it, vi } from 'vitest'
import { createYieldStore } from '../src/features/watchlist/yieldStore'

it('publishes one snapshot per change, including a return to the saved yield', () => {
  const store = createYieldStore('5.5')
  const seen: string[] = []
  store.subscribe('a', () => seen.push(store.getSnapshot('a')))

  store.publish('5.5')
  store.publish('5.6')
  store.publish('5.6')
  store.publish('5.7')
  store.publish('5.5')

  expect(seen).toEqual(['5.6', '5.7', '5.5'])
})

it('scopes listeners to one watchlist and drops them when a row unmounts', () => {
  const first = createYieldStore('6.25')
  const second = createYieldStore('4.5')
  const removed = vi.fn()
  const remaining = vi.fn()
  const otherPage = vi.fn()
  const unsubscribe = first.subscribe('a', removed)
  first.subscribe('a', remaining)
  second.subscribe('a', otherPage)

  first.publish('6.35')
  unsubscribe()
  first.publish('6.45')

  expect(removed).toHaveBeenCalledTimes(1)
  expect(remaining).toHaveBeenCalledTimes(2)
  expect(first.getSnapshot('a')).toBe('6.45')
  expect(otherPage).not.toHaveBeenCalled()
  expect(second.getSnapshot('a')).toBe('4.5')
})

afterEach(() => vi.unstubAllGlobals())

function mockViewport() {
  const observe = vi.fn()
  const unobserve = vi.fn()
  const disconnect = vi.fn()
  const created = vi.fn()
  let deliver: (entries: Partial<IntersectionObserverEntry>[]) => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof deliver, options: IntersectionObserverInit) {
        created(options)
        deliver = callback
      }
      observe = observe
      unobserve = unobserve
      disconnect = disconnect
    },
  )
  return {
    created,
    observe,
    unobserve,
    disconnect,
    visibility(target: Element, isIntersecting: boolean) {
      deliver([{ target, isIntersecting }])
    },
  }
}

it('previews nearby rows and publishes a saved value to all rows', () => {
  const view = mockViewport()
  const store = createYieldStore('5.5')
  const far = {} as Element
  store.observe('near', {} as Element)
  store.observe('far', far)
  view.visibility(far, false)
  expect(view.created).toHaveBeenCalledExactlyOnceWith({
    rootMargin: '200px 0px',
  })
  expect(view.observe).toHaveBeenCalledTimes(2)

  const nearChanged = vi.fn()
  const farChanged = vi.fn()
  const saved = vi.fn()
  store.subscribe('near', nearChanged)
  store.subscribe('far', farChanged)
  store.subscribeSaved(saved)
  store.preview('5.7')
  store.preview('5.7')
  expect(store.getSnapshot('near')).toBe('5.7')
  expect(store.getSnapshot('far')).toBe('5.5')
  expect(store.getSaved()).toBe('5.5')
  expect(nearChanged).toHaveBeenCalledOnce()
  expect(farChanged).not.toHaveBeenCalled()
  expect(saved).not.toHaveBeenCalled()

  store.publish('5.7')
  expect(store.getSnapshot('far')).toBe('5.7')
  expect(store.getSaved()).toBe('5.7')
  expect(nearChanged).toHaveBeenCalledOnce()
  expect(farChanged).toHaveBeenCalledOnce()
  expect(saved).toHaveBeenCalledOnce()
})

it('uses the latest save when a row scrolls into view before its frame', () => {
  const view = mockViewport()
  const store = createYieldStore('5.5')
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) =>
    frames.push(run),
  )
  vi.stubGlobal('cancelAnimationFrame', () => frames.pop())
  const rows = Array.from({ length: 70 }, (_, i) => {
    const code = String(i)
    const element = {} as Element
    store.observe(code, element)
    view.visibility(element, false)
    const seen: string[] = []
    store.subscribe(code, () => seen.push(store.getSnapshot(code)))
    return { element, seen }
  })
  store.publish('6')
  store.publish('7')
  const last = rows.at(-1)!
  expect(last.seen).toEqual([])
  view.visibility(last.element, true)
  expect(last.seen).toEqual(['7'])
  while (frames.length) frames.shift()!(0)
  expect(rows.every(({ seen }) => seen.at(-1) === '7')).toBe(true)
})

it('catches up on entry, stops previewing on exit and restores the saved value on cancel', () => {
  const view = mockViewport()
  const store = createYieldStore('6.25')
  const element = {} as Element
  store.observe('a', element)
  const seen: string[] = []
  store.subscribe('a', () => seen.push(store.getSnapshot('a')))
  view.visibility(element, false)
  store.preview('6.35')
  expect(seen).toEqual([])
  view.visibility(element, true)
  view.visibility(element, true)
  expect(seen).toEqual(['6.35'])
  view.visibility(element, false)
  store.preview('6.45')
  store.preview('6.55')
  expect(store.getSnapshot('a')).toBe('6.25')
  view.visibility(element, true)
  store.preview(null)
  expect(seen).toEqual(['6.35', '6.25', '6.55', '6.25'])
})

it('ignores late observations after removing a row and disconnects with the last row', () => {
  const view = mockViewport()
  const store = createYieldStore('5.5')
  const old = {} as Element
  const current = {} as Element
  const remove = store.observe('a', old)
  const removeOther = store.observe('b', {} as Element)
  remove()
  expect(view.unobserve).toHaveBeenCalledWith(old)
  expect(view.disconnect).not.toHaveBeenCalled()
  const stop = store.observe('a', current)
  view.visibility(current, false)
  view.visibility(old, true)
  store.preview('6')
  expect(store.getSnapshot('a')).toBe('5.5')
  stop()
  removeOther()
  expect(view.disconnect).toHaveBeenCalledOnce()
})

it('continues previewing before the first observation and in browsers without an observer', () => {
  vi.stubGlobal('IntersectionObserver', undefined)
  const store = createYieldStore('5.5')
  const remove = store.observe('a', {} as Element)
  const change = vi.fn()
  store.subscribe('a', change)
  store.preview('5.6')
  expect(store.getSnapshot('a')).toBe('5.6')
  store.publish('7')
  expect(store.getSnapshot('a')).toBe('7')
  expect(change).toHaveBeenCalledTimes(2)
  remove()
})
