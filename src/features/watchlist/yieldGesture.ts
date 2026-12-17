import {
  createYieldScale,
  extra,
  motion,
  nearest,
  pitch,
  velocity,
} from './yieldReel'

type Pointer = Pick<
  PointerEvent,
  'pointerId' | 'clientX' | 'clientY' | 'timeStamp'
>
type AnimationKind = 'step' | 'snap' | 'glide'

interface Drag {
  id: number
  direct: boolean
  x: number
  y: number
  start: number
  moved: boolean
  samples: { y: number; t: number }[]
}

interface Callbacks {
  render: (position: number) => void
  preview: (value: string | null) => void
  save: (value: string) => void
  dismiss: () => void
}

// A session keeps one fixed scale, even after a tap saves a new value.
// Only the picker receives fractional positions. The list sees whole steps.
export function createYieldGesture(base: string, callbacks: Callbacks) {
  const scale = createYieldScale(base)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let position = 0
  let selected = 0
  let saved = 0
  let drag: Drag | null = null
  let animation: { target: number; kind: AnimationKind } | null = null
  let frame = 0
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let wheelPixels = 0

  function pause() {
    cancelAnimationFrame(frame)
    clearTimeout(closeTimer)
  }

  function stop() {
    pause()
    animation = null
  }

  function paint(next: number) {
    position = next
    callbacks.render(next)
    const index = scale.limit(nearest(next))
    if (index === selected) return
    selected = index
    callbacks.preview(index === saved ? null : scale.value(index))
  }

  function commit(index: number) {
    paint(index)
    if (saved === index) return
    saved = index
    callbacks.save(index === 0 ? base : scale.value(index))
  }

  // Repeated taps and keys can arrive before the previous step is painted.
  function destination() {
    return animation?.kind === 'step' ? animation.target : selected
  }

  function finish(cancel = false) {
    const index = cancel ? 0 : destination()
    stop()
    drag = null
    commit(index)
    callbacks.dismiss()
  }

  function settle(
    goal: number,
    kind: AnimationKind,
    speed = 0,
    direct = false,
  ) {
    stop()
    const from = position
    const target = scale.limit(nearest(goal))
    const delta = target - from
    function done() {
      animation = null
      commit(target)
      if (direct)
        closeTimer = setTimeout(callbacks.dismiss, reduced.matches ? 30 : 95)
    }
    if (reduced.matches || Math.abs(delta) < 0.009) {
      done()
      return
    }
    const { ms, progress } = motion(delta, speed, kind)
    const start = performance.now()
    animation = { target, kind }
    function animate(now: number) {
      const t = Math.max(0, (now - start) / ms)
      if (t >= 1) return done()
      paint(from + delta * progress(t))
      frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
  }

  function step(by: number) {
    if (!drag) settle(destination() + by, 'step')
  }

  function down(e: Pointer, direct: boolean) {
    // Retain the destination until a tap becomes a drag.
    pause()
    wheelPixels = 0
    drag = {
      id: e.pointerId,
      direct,
      x: e.clientX,
      y: e.clientY,
      start: position,
      moved: false,
      samples: [{ t: e.timeStamp, y: e.clientY }],
    }
  }

  function move(e: Pointer) {
    if (!drag || drag.id !== e.pointerId) return
    const distance = drag.y - e.clientY
    if (!drag.moved && Math.abs(distance) < 4) return
    drag.moved = true
    animation = null
    const samples = drag.samples
    if (samples.at(-1)?.y === e.clientY) return
    samples.push({ t: e.timeStamp, y: e.clientY })
    while (samples.length > 2 && samples[1].t < e.timeStamp - 85)
      samples.shift()
    const next = drag.start + distance / pitch
    const boundary = scale.limit(next)
    paint(boundary + 0.24 * Math.tanh((next - boundary) / 0.4))
  }

  function cancelPointer(id: number) {
    if (drag?.id !== id) return
    const { start, direct } = drag
    drag = null
    if (direct) finish(true)
    else settle(start, 'snap')
  }

  // A tap activates the original button or the center of the open reel.
  function up(e: Pointer, offset: number): boolean {
    if (!drag || drag.id !== e.pointerId) return false
    move(e)
    const { x, y, moved, direct, samples } = drag
    drag = null
    if (moved) {
      const speed = velocity(samples, e.timeStamp)
      const goal =
        position + (reduced.matches ? 0 : extra(y - e.clientY, speed))
      settle(goal, nearest(goal) === selected ? 'snap' : 'glide', speed, direct)
      return false
    }
    if (direct) return true
    if (animation?.kind === 'glide' || Math.abs(e.clientX - x) > 12)
      settle(position, 'snap')
    else if (Math.abs(offset) < 22) {
      if (!animation) return true
      settle(animation.target, 'snap')
    } else step(Math.sign(offset) * (Math.abs(offset) > 56 ? 2 : 1))
    return false
  }

  function wheel(
    event: Pick<
      WheelEvent,
      'ctrlKey' | 'deltaX' | 'deltaY' | 'deltaMode' | 'preventDefault'
    >,
  ) {
    if (
      !event.deltaY ||
      event.ctrlKey ||
      Math.abs(event.deltaY) < Math.abs(event.deltaX)
    )
      return
    event.preventDefault()
    if (drag) return
    if (event.deltaMode !== 0) return step(Math.sign(event.deltaY))
    // Combine small trackpad deltas into discrete wheel steps.
    wheelPixels += event.deltaY
    const ticks = Math.trunc(wheelPixels / 100)
    wheelPixels %= 100
    if (ticks) step(ticks)
  }

  return {
    scale,
    get dragging() {
      return drag !== null
    },
    down,
    move,
    up,
    cancelPointer,
    wheel,
    step,
    finish,
    stop,
  }
}
