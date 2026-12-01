import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import { downloadBlob, type CompileFormat } from '../compileSnapshot.ts'
import { explain, useI18n } from '../i18n.tsx'
import { SelectMenu } from './SelectMenu.tsx'

const formats: CompileFormat[] = ['pdf', 'html']

export function CompileDialog({
  title,
  snapshot,
  onClose,
}: {
  title: string
  snapshot: () => { body: string; emptyFontSize: string; emptyLineSpacing: string } | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const [format, setFormat] = useState<CompileFormat>('pdf')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const run = async () => {
    const source = snapshot()
    if (!source) return
    setBusy(true)
    setError('')
    try {
      const result = await api.compile({ format, title, ...source })
      downloadBlob(result.blob, result.filename)
      onClose()
    } catch (caught) {
      setError(explain(t, caught instanceof Error ? caught.message : 'request_failed'))
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop">
      <div className="dialog compile-dialog" role="dialog" aria-modal="true" aria-label={t('compile.title')}>
        <h2>{t('compile.title')}</h2>
        <label className="style-doc-line">
          <span>{t('compile.format')}</span>
          <SelectMenu
            className="compile-format"
            value={format}
            ariaLabel={t('compile.format')}
            options={formats.map((item) => ({ value: item, label: t(`compile.${item}`) }))}
            disabled={busy}
            onChange={(next) => setFormat(next as CompileFormat)}
          />
        </label>
        {error ? <p className="dialog-error">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="dialog-secondary" disabled={busy} onClick={onClose}>
            {t('style.cancel')}
          </button>
          <button type="button" className="dialog-primary" disabled={busy} onClick={() => void run()}>
            {busy ? t('compile.running') : t('compile.run')}
          </button>
        </div>
      </div>
    </div>
  )
}
