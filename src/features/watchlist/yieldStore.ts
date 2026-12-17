import { useSyncExternalStore } from 'react'

export type YieldStore = ReturnType<typeof createYieldStore>

type Listener = () => void

export function useSavedYield(store: YieldStore) {
  return useSyncExternalStore(
    store.subscribeSaved,
    store.getSaved,
    store.getSaved,
  )
}

/** One per watchlist. Preferences remain the source of the saved value. */
export function createYieldStore(initial: string) {
  let saved = initial
  let current = initial
  const savedListeners = new Set<Listener>()
  const listeners = new Map<string, Set<Listener>>()
  const visible = new Set<string>()
  const elements = new Map<Element, string>()
  let observer: IntersectionObserver | undefined
  let frame = 0

  function notify(code: string) {
    listeners.get(code)?.forEach((listener) => listener())
  }

  function setVisible(code: string, next: boolean) {
    if (next === visible.has(code)) return
    if (next) visible.add(code)
    else visible.delete(code)
    if (current !== saved || frame) notify(code)
  }

  function observe(code: string, element: Element) {
    // Include new rows until the first observation, or permanently without IO.
    setVisible(code, true)
    if (typeof IntersectionObserver !== 'undefined') {
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const id = elements.get(entry.target)
            if (id !== undefined) setVisible(id, entry.isIntersecting)
          }
        },
        { rootMargin: '200px 0px' }, // About one extra card above and below.
      )
      elements.set(element, code)
      observer.observe(element)
    }
    return () => {
      visible.delete(code)
      elements.delete(element)
      observer?.unobserve(element)
      if (!elements.size) {
        observer?.disconnect()
        observer = undefined
      }
    }
  }

  function preview(value: string | null) {
    const next = value ?? saved
    if (current === next) return
    current = next
    visible.forEach(notify)
  }

  return {
    observe,
    preview,
    getSaved: () => saved,
    subscribeSaved(listener: Listener) {
      savedListeners.add(listener)
      return () => {
        savedListeners.delete(listener)
      }
    },
    getSnapshot: (code: string) => (visible.has(code) ? current : saved),
    subscribe(code: string, listener: Listener) {
      let group = listeners.get(code)
      if (!group) {
        group = new Set()
        listeners.set(code, group)
      }
      group.add(listener)
      return () => {
        group.delete(listener)
        if (!group.size) listeners.delete(code)
        if (!listeners.size && frame) cancelAnimationFrame(frame)
      }
    },
    publish(value: string) {
      if (value === saved) return preview(null)
      saved = value
      preview(null)
      savedListeners.forEach((listener) => listener())
      // Every snapshot already has the latest value. Spread only the offscreen
      // notifications across frames; entering rows catch up in setVisible.
      if (frame) cancelAnimationFrame(frame)
      const rest = [...listeners.keys()].filter((code) => !visible.has(code))
      function flush() {
        rest.splice(0, 32).forEach(notify)
        frame = rest.length ? requestAnimationFrame(flush) : 0
      }
      flush()
    },
  }
}
