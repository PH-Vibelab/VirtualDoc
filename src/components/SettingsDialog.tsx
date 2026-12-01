import { useEffect, useRef, useState, type DragEvent } from 'react'
import { explain, useI18n } from '../i18n.tsx'
import { languageCodePattern } from '../settings.ts'
import { SelectMenu } from './SelectMenu.tsx'

function stringMap(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const strings: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') return null
    strings[key] = item
  }
  return strings
}

function readPackFromFile(raw: string, fileName: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  const baseName = fileName.replace(/\.json$/i, '').trim()
  const code = typeof record.code === 'string' && record.code.trim() ? record.code.trim() : baseName
  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : code
  if (!languageCodePattern.test(code) || !name) return null
  if (record.strings && typeof record.strings === 'object' && !Array.isArray(record.strings)) {
    const strings = stringMap(record.strings)
    return strings ? { code, name, strings } : null
  }
  return null
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { settings, languages, t, updateSettings, saveLanguage, deleteLanguage } = useI18n()
  const fileRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await action()
    } catch (error) {
      setMessage(explain(t, error instanceof Error ? error.message : 'request_failed'))
    } finally {
      setBusy(false)
    }
  }

  const handleFile = (file: File | undefined) => {
    if (!file) return
    void run(async () => {
      const raw = await file.text()
      const pack = readPackFromFile(raw, file.name)
      if (!pack) {
        setMessage(t('settings.invalidLanguage'))
        return
      }
      await saveLanguage(pack)
    })
  }

  const onDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault()
    setDragging(false)
    if (busy) return
    handleFile(event.dataTransfer.files[0])
  }

  return (
    <div className="dialog-backdrop">
      <div className="dialog settings-dialog" role="dialog" aria-modal="true" aria-label={t('settings.title')}>
        <h2>{t('settings.title')}</h2>
        {message ? <p className="dialog-error">{message}</p> : null}

        <section className="dialog-section">
          <h3>{t('settings.language')}</h3>
          <SelectMenu
            className="settings-select"
            ariaLabel={t('settings.language')}
            value={settings.locale}
            options={languages.map((pack) => ({ value: pack.code, label: pack.code }))}
            onChange={(locale) => {
              void run(async () => {
                await updateSettings({ ...settings, locale })
              })
            }}
          />
          <ul className="settings-lang">
            {languages.map((pack) => (
              <li key={pack.code}>
                <span className="settings-lang-name">{pack.code}</span>
                <span className="language-badge">{pack.official ? t('settings.official') : t('settings.customBadge')}</span>
                {pack.official ? null : (
                  <button
                    type="button"
                    className="dialog-secondary"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(t('settings.confirmDeleteLanguage', { name: pack.code }))) return
                      void run(async () => {
                        await deleteLanguage(pack.code)
                      })
                    }}
                  >
                    {t('settings.deleteLanguage')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="dialog-section">
          <h3>{t('settings.custom')}</h3>
          <input
            ref={fileRef}
            className="file-input-hidden"
            type="file"
            accept=".json,application/json"
            aria-label={t('settings.uploadLanguage')}
            onChange={(event) => {
              handleFile(event.target.files?.[0])
              event.target.value = ''
            }}
          />
          <button
            type="button"
            className={dragging ? 'upload-box dragging' : 'upload-box'}
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault()
              if (!busy) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5v-2z"
              />
            </svg>
            <span className="upload-box-title">{t('settings.uploadLanguage')}</span>
            <span className="upload-box-hint">{t('settings.uploadHint')}</span>
          </button>
        </section>

        <div className="dialog-actions">
          <button type="button" className="dialog-primary" onClick={onClose}>
            {t('settings.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
