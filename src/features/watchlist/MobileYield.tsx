import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { createYieldGesture } from './yieldGesture'
import { formatYield } from './yieldReel'
import { bindReel } from './reelView'
import './yield-reel.css'

interface Props {
  value: string
  onChange: (value: string) => void
  onPreview: (value: string | null) => void
  onOpen: () => void
  onEdit: (firstDigit?: string) => void
}

type Gesture = ReturnType<typeof createYieldGesture>

export function MobileYield({
  value,
  onChange,
  onPreview,
  onOpen,
  onEdit,
}: Props) {
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const [touched, setTouched] = useState(false)
  const reel = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const editOnTap = useRef(false)
  const openingScroll = useRef(0)
  const formatted = formatYield(value)

  function reveal() {
    reel.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    openingScroll.current = window.scrollY
  }

  function begin(event?: PointerEvent<HTMLButtonElement>) {
    if (gesture) return
    const session = createYieldGesture(value, {
      render: (position) => paint(position),
      preview: onPreview,
      save: onChange,
      dismiss: () => setGesture(null),
    })
    const paint = bindReel(reel.current!, session.scale)
    paint(0)
    setTouched(!!event)
    onOpen()
    setGesture(session)
    if (event) {
      // Keep capture on the original button for a press-and-drag through opening.
      event.currentTarget.setPointerCapture(event.pointerId)
      session.down(event, true)
    }
  }

  useLayoutEffect(() => {
    if (!gesture) return
    const node = reel.current!
    node.focus({ preventScroll: true })
    if (!gesture.dragging) reveal()
    const close = () => {
      if (!gesture.dragging) gesture.finish()
    }
    const scroll = () => {
      if (window.scrollY !== openingScroll.current) close()
    }
    const row = node.parentElement!
    const outside = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary || !(event.target instanceof Node)) return
      if (event.target === row || !row.contains(event.target)) close()
    }
    node.addEventListener('wheel', gesture.wheel, { passive: false })
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', scroll, { passive: true })
    return () => {
      gesture.stop()
      onPreview(null)
      node.removeEventListener('wheel', gesture.wheel)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', scroll)
    }
  }, [gesture, onPreview])

  function manual(firstDigit?: string) {
    if (!gesture) return
    gesture.finish()
    onEdit(firstDigit)
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (!gesture) return
    setTouched(false)
    const deltas: Record<string, number> = {
      ArrowUp: 1,
      ArrowDown: -1,
      PageUp: 5,
      PageDown: -5,
    }
    const key = event.key
    if (key === 'Escape' || key === 'Enter') {
      gesture.finish(key === 'Escape')
      button.current?.focus({ preventScroll: true })
    } else if (key === ' ') manual()
    else if (/^[0-9]$/.test(key)) manual(key)
    else if (deltas[key]) gesture.step(deltas[key])
    else return
    event.preventDefault()
  }
  function cancel(event: PointerEvent<HTMLElement>) {
    gesture?.cancelPointer(event.pointerId)
  }
  const drag = {
    onPointerMove: (event: PointerEvent<HTMLElement>) => gesture?.move(event),
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  }
  return (
    <>
      <label
        htmlFor="expected-yield"
        onClick={(event) => {
          if (!gesture) return
          event.preventDefault()
          gesture.finish()
        }}
      >
        期望股息率
      </label>
      <div
        className={
          formatted.length > 5 ? 'yield-input extended' : 'yield-input'
        }
      >
        <button
          className="hit"
          type="button"
          id="expected-yield"
          ref={button}
          aria-label={'期望股息率 ' + formatted + '%，上下拖动或点按调整'}
          aria-expanded={!!gesture}
          tabIndex={gesture ? -1 : 0}
          {...drag}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return
            event.preventDefault()
            begin(event)
          }}
          onPointerUp={(event) => {
            if (gesture?.up(event, 0)) reveal()
          }}
          onClick={() => begin()}
        >
          <span className="rest-value">
            {formatted}
            <span className="suffix">%</span>
          </span>
        </button>
      </div>
      <div
        ref={reel}
        className={touched ? 'reel touched' : 'reel'}
        inert={!gesture}
        role="spinbutton"
        aria-label="期望股息率，点按选中值或按空格手动输入"
        aria-valuemin={0.01}
        aria-valuemax={100}
        tabIndex={gesture ? 0 : -1}
        {...drag}
        onPointerDown={(event) => {
          if (!gesture || !event.isPrimary || event.button !== 0) return
          setTouched(true)
          editOnTap.current = false
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.down(event, false)
        }}
        onPointerUp={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          editOnTap.current =
            gesture?.up(event, event.clientY - rect.top - rect.height / 2) ??
            false
        }}
        onClick={(event) => {
          if (editOnTap.current || event.detail === 0) {
            editOnTap.current = false
            manual()
          }
        }}
        onKeyDown={key}
        onBlur={(event) => {
          if (
            gesture &&
            !gesture.dragging &&
            event.relatedTarget &&
            event.relatedTarget !== button.current
          )
            gesture.finish()
        }}
      >
        <div className="shell" aria-hidden="true">
          <div className="band">
            <div className="unit-line">
              <span className="suffix">%</span>
            </div>
          </div>
          <div className="drum" />
        </div>
      </div>
    </>
  )
}
