import { afterEach, expect, it, vi } from 'vitest'
import { bindReel } from '../src/features/watchlist/reelView'
import { createYieldScale } from '../src/features/watchlist/yieldReel'

afterEach(() => vi.unstubAllGlobals())

class NodeStub {
  children: NodeStub[] = []
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  textContent = ''
  classList = { toggle: vi.fn() }
  append(...nodes: NodeStub[]) {
    this.children.push(...nodes)
  }
  replaceChildren(...nodes: NodeStub[]) {
    this.children = nodes
  }
}

function setup(value: string) {
  const drum = new NodeStub()
  const unit = new NodeStub()
  const setAttribute = vi.fn()
  vi.stubGlobal('document', { createElement: () => new NodeStub() })
  const root = {
    querySelector: (s: string) => (s === '.drum' ? drum : unit),
    setAttribute,
  }
  const scale = createYieldScale(value)
  const paint = bindReel(root as unknown as HTMLElement, scale)
  paint(0)
  const labels = () => drum.children.map((d) => d.children[0].textContent)
  return { paint, drum, unit, labels, setAttribute, scale }
}

it('moves existing nodes between steps and recycles only the outgoing label', () => {
  const { paint, drum, labels, setAttribute } = setup('6.25')
  const nodes = [...drum.children]
  const initial = labels()
  const positions = nodes.map((d) => d.style.transform)
  setAttribute.mockClear()
  paint(0.25)
  expect(labels()).toEqual(initial)
  expect(nodes.map((d) => d.style.transform)).not.toEqual(positions)
  expect(setAttribute).not.toHaveBeenCalled()
  paint(1)
  expect(setAttribute).toHaveBeenCalledWith('aria-valuenow', '6.35')
  expect(labels().filter((text) => !initial.includes(text))).toEqual(['6.65'])
  expect(drum.children).toHaveLength(7)
  nodes.forEach((node, i) => expect(drum.children[i]).toBe(node))
})

it('keeps the center and accessibility value in sync across jumps, reversals and bounds', () => {
  const { paint, drum, scale, setAttribute } = setup('9.95')
  for (const position of [1, -9, 89, scale.max + 0.2, scale.min - 0.2, 0]) {
    paint(position)
    const expected = scale.value(Math.round(position))
    expect(setAttribute).toHaveBeenCalledWith('aria-valuenow', expected)
    const active = drum.children.filter(
      (d) => Number(d.children[1].style.opacity) > 0.5,
    )
    expect(active).toHaveLength(1)
    const [regular, selected] = active[0].children
    expect(Number(regular.textContent)).toBe(Number(expected))
    expect(selected.dataset.text).toBe(regular.textContent)
    setAttribute.mockClear()
  }
})
