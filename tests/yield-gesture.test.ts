import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createYieldGesture } from '../src/features/watchlist/yieldGesture'

const point = (clientY: number, timeStamp = 0) => ({
  pointerId: 1,
  clientX: 100,
  clientY,
  timeStamp,
})

function setup(reduced = false) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const events = {
    render: vi.fn(),
    preview: vi.fn(),
    save: vi.fn(),
    dismiss: vi.fn(),
  }
  return { gesture: createYieldGesture('6.25', events), ...events }
}

describe('mobile expected yield interaction', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(performance.now()), 16),
    )
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('previews steps during a direct drag and only saves the final value', () => {
    const { gesture, preview, save, dismiss } = setup()
    gesture.down(point(200), true)
    gesture.move(point(150, 30))
    gesture.move(point(110, 90))
    expect(preview.mock.calls).toEqual([['6.35'], ['6.45']])
    expect(save).not.toHaveBeenCalled()
    gesture.up(point(110, 200), 0)
    vi.runAllTimers()
    expect(save).toHaveBeenCalledExactlyOnceWith('6.45')
    expect(dismiss).toHaveBeenCalledOnce()
  })
  it('recognizes taps on both the button and the center of the open reel', () => {
    const { gesture, save, dismiss } = setup()
    gesture.down(point(0), true)
    expect(gesture.up(point(0), 0)).toBe(true)
    gesture.down(point(0), false)
    expect(gesture.up(point(0), 0)).toBe(true)
    vi.runAllTimers()
    expect(save).not.toHaveBeenCalled()
    expect(dismiss).not.toHaveBeenCalled()
  })
  it.each([
    [38, 180, '6.35'],
    [48, 40, '6.35'],
    [120, 500, '6.55'],
    [120, 100, '6.85'],
    [120, 60, '7.05'],
    [-120, 60, '5.45'],
  ] as const)(
    'settles a %d px stroke in %d ms without intermediate saves',
    (distance, duration, value) => {
      const { gesture, save, dismiss } = setup()
      gesture.down(point(200), true)
      gesture.move(point(200 - distance / 2, duration / 2))
      gesture.up(point(200 - distance, duration), 0)
      vi.runAllTimers()
      expect(save).toHaveBeenCalledExactlyOnceWith(value)
      expect(dismiss).toHaveBeenCalledOnce()
    },
  )
  it('combines small wheel deltas into steps and leaves zoom alone', () => {
    const { gesture, render, save } = setup()
    const wheel = {
      deltaY: 100,
      deltaX: 0,
      deltaMode: 0,
      ctrlKey: false,
      preventDefault: vi.fn(),
    }
    gesture.wheel({ ...wheel, ctrlKey: true })
    expect(wheel.preventDefault).not.toHaveBeenCalled()
    gesture.wheel({ ...wheel, deltaY: 30 })
    vi.runAllTimers()
    expect(render).not.toHaveBeenCalled()
    for (const deltaY of [70, 100, -100]) gesture.wheel({ ...wheel, deltaY })
    vi.runAllTimers()
    expect(save).toHaveBeenCalledExactlyOnceWith('6.35')
  })
  it('follows the first 4px of a drag without changing the selected value', () => {
    const { gesture, preview, render } = setup()
    gesture.down(point(100), true)
    gesture.move(point(96, 8))
    expect(render).toHaveBeenLastCalledWith(4 / 38)
    expect(preview).not.toHaveBeenCalled()
  })
  it('cancels an interrupted direct drag without persisting the preview', () => {
    const { gesture, save, preview, dismiss } = setup()
    gesture.down(point(200), true)
    gesture.move(point(150, 30))
    gesture.cancelPointer(2)
    expect(gesture.dragging).toBe(true)
    gesture.cancelPointer(1)
    expect(gesture.dragging).toBe(false)
    expect(preview).toHaveBeenLastCalledWith(null)
    expect(save).not.toHaveBeenCalled()
    expect(dismiss).toHaveBeenCalledOnce()
  })
  it('accumulates rapid taps and retains the requested destination on dismissal', () => {
    const { gesture, save } = setup()
    for (const offset of [40, 68, -40]) {
      gesture.down(point(0), false)
      gesture.up(point(0), offset)
    }
    gesture.finish()
    vi.runAllTimers()
    expect(save).toHaveBeenCalledExactlyOnceWith('6.45')
  })
  it('can stop a flick with a tap without starting the keyboard', () => {
    const { gesture, save } = setup()
    gesture.down(point(200), false)
    gesture.up(point(80, 50), 0)
    gesture.down(point(100), false)
    expect(gesture.up(point(100), 0)).toBe(false)
    vi.runAllTimers()
    expect(save).toHaveBeenCalledExactlyOnceWith('6.55')
  })
  it('respects reduced motion and restores the opening value on Escape', () => {
    const { gesture, save } = setup(true)
    gesture.down(point(200), false)
    gesture.up(point(80, 50), 0)
    expect(save).toHaveBeenCalledExactlyOnceWith('6.55')
    gesture.finish(true)
    expect(save).toHaveBeenLastCalledWith('6.25')
  })
  it('cleans up animations and automatic dismissal on unmount', () => {
    const { gesture, save, dismiss } = setup()
    gesture.step(1)
    gesture.stop()
    vi.runAllTimers()
    expect(save).not.toHaveBeenCalled()
    gesture.down(point(100), true)
    gesture.up(point(52, 20), 0)
    gesture.stop()
    vi.runAllTimers()
    expect(dismiss).not.toHaveBeenCalled()
  })
})
