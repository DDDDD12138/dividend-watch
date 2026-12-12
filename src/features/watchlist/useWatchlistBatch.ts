import { useEffect, useState } from 'react'
import { batches } from '../../../shared/batches'

type BatchUpdate<T> = (previous: Record<string, T>) => Record<string, T>

export type WatchlistLoader<T> = (
  keys: string[],
  signal: AbortSignal,
  publish: (changes: BatchUpdate<T>) => void,
) => Promise<void>

interface Snapshot<T> {
  key: string
  visible: ReadonlySet<string>
  items: Record<string, T & { revision: number }>
}

export function createWatchlistBatch<T>(
  commit: (update: (previous: Snapshot<T>) => Snapshot<T>) => void,
) {
  // Keep completed owners so membership changes only request new keys.
  const owners = new Map<string, AbortController>()
  let pending: {
    controller: AbortController
    revision: number
    changes: BatchUpdate<T>
  }[] = []
  let frame: number | undefined

  function flush() {
    frame = undefined
    const batch = pending
    pending = []
    commit((previous) => {
      const items = { ...previous.items }
      for (const { controller, revision, changes } of batch) {
        const updates = changes(items)
        for (const id of Object.keys(updates)) {
          // A row may have been removed and re-added while waiting for this frame.
          if (!previous.visible.has(id) || owners.get(id) !== controller)
            continue
          items[id] = { ...updates[id], revision }
        }
      }
      return { ...previous, items }
    })
  }

  function sync(
    visible: ReadonlySet<string>,
    revision: number,
    batchSize: number,
    load: WatchlistLoader<T>,
  ) {
    const previousControllers = new Set(owners.values())
    for (const id of owners.keys()) {
      if (!visible.has(id)) owners.delete(id)
    }
    const retainedControllers = new Set(owners.values())
    for (const controller of previousControllers) {
      if (!retainedControllers.has(controller)) controller.abort()
    }
    const added = [...visible].filter((id) => !owners.has(id))
    for (const batch of batches(added, batchSize)) {
      const controller = new AbortController()
      for (const id of batch) owners.set(id, controller)

      // A mount immediately cleaned up by React StrictMode should never reach the network.
      queueMicrotask(() => {
        if (controller.signal.aborted) return
        void load(batch, controller.signal, (changes) => {
          if (controller.signal.aborted) return
          pending.push({ controller, revision, changes })
          frame ??= requestAnimationFrame(flush)
        })
      })
    }
  }

  function clear() {
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    pending = []
    for (const controller of new Set(owners.values())) controller.abort()
    owners.clear()
  }

  return { sync, clear }
}

export function useWatchlistBatch<T>(
  keys: string[],
  revision: number,
  batchSize: number,
  load: WatchlistLoader<T>,
) {
  const key = keys.join(',')
  const [snapshot, setSnapshot] = useState<Snapshot<T>>(() => ({
    key,
    visible: new Set(keys),
    items: {},
  }))
  if (snapshot.key !== key) {
    const visible = new Set(keys)
    setSnapshot({
      key,
      visible,
      items: Object.fromEntries(
        Object.entries(snapshot.items).filter(([id]) => visible.has(id)),
      ),
    })
  }
  const [batch] = useState(() => createWatchlistBatch<T>(setSnapshot))
  const { visible } = snapshot
  useEffect(() => batch.clear, [batch, revision])
  useEffect(() => {
    batch.sync(visible, revision, batchSize, load)
  }, [batch, visible, revision, batchSize, load])

  return {
    items: snapshot.items,
    loading: (id: string) => snapshot.items[id]?.revision !== revision,
  }
}
