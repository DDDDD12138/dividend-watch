import {
  type createYieldScale,
  formatYield,
  nearest,
  reelItemStyle,
} from './yieldReel'

const radius = 3
const slotCount = 2 * radius + 1

/** React owns the shell. Only this session writes the drum, unit and ARIA value. */
export function bindReel(
  node: HTMLElement,
  scale: ReturnType<typeof createYieldScale>,
) {
  const drum = node.querySelector<HTMLElement>('.drum')!
  const unit = node.querySelector<HTMLElement>('.unit-line')!
  // Recycle a label only when it has rolled out of sight. Fade between two
  // fixed font weights instead of changing the text layout on every frame.
  const slots = Array.from({ length: slotCount }, () => {
    const digit = document.createElement('div')
    digit.className = 'digit'
    const normal = document.createElement('span')
    const selected = document.createElement('span')
    digit.append(normal, selected)
    return { digit, normal, selected, index: NaN }
  })
  drum.replaceChildren(...slots.map((s) => s.digit))
  let center = NaN

  return (position: number) => {
    const next = scale.limit(nearest(position))
    if (next !== center) {
      center = next
      const value = scale.value(center)
      const text = formatYield(value)
      // With tabular digits the hidden width sample only depends on length.
      if (unit.dataset.width?.length !== text.length) unit.dataset.width = text
      unit.classList.toggle('wide', text.length > 5)
      node.setAttribute('aria-valuenow', value)
      node.setAttribute('aria-valuetext', text + '%')
    }
    for (let index = center - radius; index <= center + radius; index++) {
      const slot = slots[((index % slotCount) + slotCount) % slotCount]
      const { digit, normal, selected } = slot
      if (slot.index !== index) {
        slot.index = index
        const text =
          index < scale.min || index > scale.max
            ? ''
            : formatYield(scale.value(index))
        normal.textContent = text
        selected.dataset.text = text
        digit.classList.toggle('wide', text.length > 5)
      }
      const { opacity, focus, transform } = reelItemStyle(index - position)
      digit.style.transform = transform
      normal.style.opacity = String(opacity * (1 - focus))
      selected.style.opacity = String(opacity * focus)
    }
  }
}
