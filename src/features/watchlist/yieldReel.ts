import { decimal, units, yieldUnits } from '../../../shared/money'

const lower = units('0.01')
const upper = units('100')
const step = units('0.1')

export function formatYield(value: string) {
  const canonical = decimal(units(value))
  return canonical.includes('.') ? canonical : canonical + '.0'
}

// Index zero is the user's exact value, including any digits beyond tenths.
// The last interval on either side may be shorter to reach the legal endpoint.
export function createYieldScale(base: string) {
  const origin = yieldUnits(base)
  const ticks = (distance: bigint) => (distance + step - 1n) / step
  const min = Number(-ticks(origin - lower))
  const max = Number(ticks(upper - origin))
  return {
    min,
    max,
    limit: (position: number) => clamp(position, min, max),
    value(index: number) {
      if (index <= min) return decimal(lower)
      if (index >= max) return decimal(upper)
      return decimal(origin + BigInt(index) * step)
    },
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export function nearest(position: number) {
  // Round half steps symmetrically in either direction.
  return Math.sign(position) * Math.round(Math.abs(position)) || 0
}

const radius = 108
const anglePerStep = 0.36
/** Match a finger stroke to the projected distance between the center and its neighbor. */
export const pitch = Math.round(radius * Math.sin(anglePerStep))

/** Upward velocity in px/ms over the last 80 ms, fading out on a pause. */
export function velocity(
  points: readonly { y: number; t: number }[],
  now: number,
) {
  if (points.length < 2) return 0
  const last = points.at(-1)!
  const wait = now - last.t
  if (wait >= 75) return 0
  const cutoff = last.t - 80
  let i = points.length - 2
  while (i > 0 && points[i].t > cutoff) i--
  const a = points[i]
  const b = points[i + 1]
  const t = Math.max(cutoff, a.t)
  const start = a.y + ((b.y - a.y) * (t - a.t)) / Math.max(1, b.t - a.t)
  const speed = (start - last.y) / Math.max(16, last.t - t)
  return speed * clamp((75 - wait) / 55, 0, 1)
}

function smoothstep(t: number) {
  return t * t * (3 - 2 * t)
}

/** Protect short adjustments. A full flick carries about 90 ms of release velocity. */
export function extra(distance: number, velocity: number) {
  if (distance * velocity <= 0) return 0
  const travel = smoothstep(clamp((Math.abs(distance) - 48) / 44, 0, 1))
  const speed = smoothstep(clamp((Math.abs(velocity) - 0.3) / 0.45, 0, 1))
  if (!travel || !speed) return 0
  return clamp((velocity * 90) / pitch, -5, 5) * travel * speed
}

export function motion(
  delta: number,
  velocity: number,
  kind: 'step' | 'snap' | 'glide',
) {
  const travel = Math.abs(delta)
  let ms = clamp(70 + travel * 70, 70, 110)
  let slope = 1.65
  if (kind === 'step') {
    ms = clamp(88 + travel * 24, 100, 190)
    slope = 1.55
  } else if (kind === 'glide' && travel > 0) {
    // Shorten the glide for a nearer snap point instead of abruptly braking.
    ms = clamp((2.6 * travel * pitch) / Math.abs(velocity), 95, 295)
    slope = clamp((velocity * ms) / (delta * pitch), 1, 3)
  }
  // Cubic interpolation with a bounded initial slope and zero speed at rest.
  return {
    ms,
    progress: (t: number) =>
      t * (slope + t * (3 - 2 * slope + t * (slope - 2))),
  }
}

export function reelItemStyle(diff: number) {
  const distance = Math.abs(diff)
  const angle = diff * anglePerStep
  const y = radius * Math.sin(angle)
  const inner = Math.min(1, distance)
  const outer = clamp(distance - 1, 0, 1)
  const focus = 1 - smoothstep(inner)
  const scale = 1 - 0.15 * inner - 0.1 * outer
  return {
    opacity: Math.max(
      0,
      1 - 0.45 * inner - 0.35 * outer - 0.35 * Math.max(0, distance - 2),
    ),
    focus,
    transform: `translate3d(0, ${y}px, 0) rotateX(${-angle * 0.38}rad) scale(${scale})`,
  }
}
