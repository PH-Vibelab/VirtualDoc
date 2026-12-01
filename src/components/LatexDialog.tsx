import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { useI18n } from '../i18n.tsx'

type LatexDialogProps = {
  initial: string
  display: boolean
  editing: boolean
  onClose: () => void
  onSubmit: (latex: string, display: boolean) => void
}

export function LatexDialog({ initial, display, editing, onClose, onSubmit }: LatexDialogProps) {
  const { t } = useI18n()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [latex, setLatex] = useState(initial)
  const [block, setBlock] = useState(display)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useLayoutEffect(() => {
    const sync = () => {
      const el = inputRef.current
      if (!el) return
      const border = el.offsetHeight - el.clientHeight
      el.style.height = '0px'
      const max = Math.min(280, Math.floor(window.innerHeight * 0.4))
      const needed = el.scrollHeight + border
      el.style.height = `${Math.min(needed, max)}px`
      el.style.overflowY = needed > max ? 'auto' : 'hidden'
    }
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [latex])

  const preview = useMemo(() => {
    const source = latex.trim()
    if (!source) return { html: '', error: '' }
    try {
      return { html: katex.renderToString(source, { throwOnError: true, displayMode: block, strict: 'ignore' }), error: '' }
    } catch (error) {
      return { html: '', error: error instanceof Error ? error.message : t('latex.empty') }
    }
  }, [latex, block, t])

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-label={editing ? t('latex.edit') : t('latex.title')}>
        <h2>{editing ? t('latex.edit') : t('latex.title')}</h2>
        <label className="stack-label">
          {t('latex.source')}
          <textarea
            ref={inputRef}
            className="latex-input"
            rows={1}
            value={latex}
            spellCheck={false}
            autoFocus
            onChange={(event) => setLatex(event.target.value)}
          />
        </label>
        <div className="language-row">
          <label>
            <input type="radio" checked={!block} onChange={() => setBlock(false)} /> {t('latex.inline')}
          </label>
          <label>
            <input type="radio" checked={block} onChange={() => setBlock(true)} /> {t('latex.block')}
          </label>
        </div>
        <h3>{t('latex.preview')}</h3>
        {preview.error ? <p className="dialog-error">{preview.error}</p> : null}
        {preview.html ? <div className="latex-preview" dangerouslySetInnerHTML={{ __html: preview.html }} /> : null}
        {message ? <p className="dialog-error">{message}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="dialog-secondary" onClick={onClose}>
            {t('latex.cancel')}
          </button>
          <button
            type="button"
            className="dialog-primary"
            onClick={() => {
              if (!latex.trim()) {
                setMessage(t('latex.empty'))
                return
              }
              if (preview.error) {
                setMessage(preview.error)
                return
              }
              onSubmit(latex.trim(), block)
            }}
          >
            {editing ? t('latex.apply') : t('latex.insert')}
          </button>
        </div>
      </div>
    </div>
  )
}
