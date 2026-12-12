import { useEffect, useRef, useState } from 'react'
import { batches } from '../../../shared/batches'

type BatchUpdate<T> = (previous: Record<string, T>) => Record<string, T>

export type WatchlistLoader<T> = (
  keys: string[],
  signal: AbortSignal,
  publish: (changes: BatchUpdate<T>) => void,
) => Promise<void>

// A batch may outlive a membership change. Only the latest owner may update each row.
export function useWatchlistBatch<T>(
  keys: string[],
  revision: number,
  batchSize: number,
  load: WatchlistLoader<T>,
) {
  const key = keys.join(',')
  const [snapshot, setSnapshot] = useState<{
    key: string
    items: Record<string, T & { revision: number }>
  }>({ key, items: {} })
  if (snapshot.key !== key) {
    const wanted = new Set(keys)
    setSnapshot({
      key,
      items: Object.fromEntries(
        Object.entries(snapshot.items).filter(([id]) => wanted.has(id)),
      ),
    })
  }
  // Entries remain after completion so membership changes only request new keys.
  const owners = useRef(new Map<string, AbortController>())
  const lastRevision = useRef(revision)

  useEffect(() => {
    const requests = owners.current
    return () => {
      for (const controller of new Set(requests.values())) controller.abort()
      requests.clear()
    }
  }, [])

  useEffect(() => {
    const currentKeys = key ? key.split(',') : []
    const wanted = new Set(currentKeys)
    const requests = owners.current
    const previousControllers = new Set(requests.values())
    if (lastRevision.current !== revision) {
      requests.clear()
      lastRevision.current = revision
    }
    for (const id of requests.keys()) {
      if (!wanted.has(id)) requests.delete(id)
    }
    const retainedControllers = new Set(requests.values())
    for (const controller of previousControllers) {
      if (!retainedControllers.has(controller)) controller.abort()
    }
    const added = currentKeys.filter((id) => !requests.has(id))
    for (const batch of batches(added, batchSize)) {
      const controller = new AbortController()
      for (const id of batch) requests.set(id, controller)

      function publish(changes: BatchUpdate<T>) {
        if (controller.signal.aborted) return
        setSnapshot((previous) => {
          const items = { ...previous.items }
          const visible = new Set(previous.key.split(','))
          const updates = changes(previous.items)
          for (const id of Object.keys(updates)) {
            if (!visible.has(id) || requests.get(id) !== controller) continue
            items[id] = { ...updates[id], revision }
          }
          return { ...previous, items }
        })
      }

      // A mount immediately cleaned up by React StrictMode should never reach the network.
      queueMicrotask(() => {
        if (!controller.signal.aborted)
          void load(batch, controller.signal, publish)
      })
    }
  }, [key, revision, batchSize, load])

  return {
    items: snapshot.items,
    loading: (id: string) => snapshot.items[id]?.revision !== revision,
  }
}
