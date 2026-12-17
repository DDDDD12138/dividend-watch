import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { validYield } from './model'
import { MobileYield } from './MobileYield'
import { useSavedYield, type YieldStore } from './yieldStore'

const mobileQuery = '(max-width: 760px)'

function subscribe(notify: () => void) {
  const media = window.matchMedia(mobileQuery)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}

interface Props {
  yieldStore: YieldStore
  onChange: (value: string) => void
}

interface Draft {
  text?: string
  deferSave: boolean
}

export function ExpectedYieldControl({ yieldStore, onChange }: Props) {
  const value = useSavedYield(yieldStore)
  const mobile = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  )
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState(false)
  // Keep mobile drafts pending even when rotating to desktop width.
  const deferSave = mobile || !!draft?.deferSave
  const text = draft?.text ?? value
  const next = text.trim()

  useLayoutEffect(() => {
    if (!deferSave || !draft) return
    // Keep the preview steady while typing the decimal point in e.g. 7.5.
    const preview = next.replace(/\.$/, '')
    yieldStore.preview(validYield(preview) ? preview : null)
  }, [deferSave, draft, next, yieldStore])

  function change(raw: string) {
    const text = raw.replace(/[,，。]/g, '.')
    setError(false)
    if (deferSave || !validYield(text)) setDraft({ text, deferSave })
    else {
      setDraft(null)
      onChange(text)
    }
  }

  function finish(cancel = false) {
    const valid = validYield(next)
    if (!cancel && valid && next !== value) onChange(next)
    else yieldStore.preview(null)
    setError(!cancel && !valid)
    setDraft(null)
  }

  const invalid = error || (!deferSave && !!draft)
  return (
    <div className="yield-control mobile-yield">
      {mobile && !draft ? (
        <MobileYield
          value={value}
          onChange={onChange}
          onPreview={yieldStore.preview}
          onOpen={() => setError(false)}
          onEdit={(text) => setDraft({ text, deferSave: true })}
        />
      ) : (
        <>
          <label htmlFor="expected-yield">期望股息率</label>
          <div
            className={text.length > 5 ? 'yield-input extended' : 'yield-input'}
          >
            <span className="edit-size" data-text={text}>
              <input
                id="expected-yield"
                type={deferSave ? 'text' : 'number'}
                min="0.01"
                max="100"
                step="any"
                required
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                autoFocus={deferSave}
                onFocus={(event) => {
                  if (deferSave && draft?.text === undefined)
                    event.currentTarget.select()
                }}
                value={text}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'yield-error' : undefined}
                onChange={(event) => change(event.target.value)}
                onBlur={deferSave ? () => finish() : undefined}
                onKeyDown={(event) => {
                  if (!deferSave || event.nativeEvent.isComposing) return
                  if (event.key === 'Enter' || event.key === 'Escape') {
                    event.preventDefault()
                    finish(event.key === 'Escape')
                    requestAnimationFrame(() =>
                      document
                        .getElementById('expected-yield')
                        ?.focus({ preventScroll: true }),
                    )
                  }
                }}
              />
            </span>
            <span className="suffix">%</span>
          </div>
        </>
      )}
      {invalid && (
        <span role="alert" id="yield-error" className="error-text">
          请输入 0.01–100，最多 8 位小数，当前按 {value}% 计算
        </span>
      )}
    </div>
  )
}
