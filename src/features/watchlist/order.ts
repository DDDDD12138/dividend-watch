import { compareYields } from './model'

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((code, index) => code === b[index])
}

export function reconcileOrder(order: string[], codes: string[]): string[] {
  const followed = new Set(codes)
  const saved = new Set(order)
  return [
    ...order.filter((code) => followed.has(code)),
    ...codes.filter((code) => !saved.has(code)),
  ]
}

// Membership changes are immediate. Keep the last ranking until the entire refresh settles.
export function resolveOrder(
  previous: string[],
  codes: string[],
  loading: boolean,
  yieldFor: (code: string) => string | undefined,
) {
  const next = reconcileOrder(previous, codes)
  if (!loading) next.sort((a, b) => compareYields(yieldFor(a), yieldFor(b)))
  return sameOrder(previous, next) ? previous : next
}
