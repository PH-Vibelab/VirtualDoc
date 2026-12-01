import { useEffect, useState } from 'react'
import { bulletIcons, bulletSvg, normalizeBulletIcon } from '../bullets.ts'
import { useI18n } from '../i18n.tsx'
import { clampLineSpacing, cleanStyles, cloneStyles, newStyleId, nextStyleName, type ParagraphStyle } from '../settings.ts'
import { FormatsEditor } from './FormatFields.tsx'
import { SelectMenu } from './SelectMenu.tsx'

type StylesDialogProps = {
  styles: ParagraphStyle[]
  emptyLineSpacing: number
  selectedId: string
  onClose: () => void
  onSave: (styles: ParagraphStyle[], emptyLineSpacing: number) => void
}

export function StylesDialog({ styles, emptyLineSpacing, selectedId, onClose, onSave }: StylesDialogProps) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(() => cloneStyles(styles))
  const [docSpacing, setDocSpacing] = useState(() => clampLineSpacing(emptyLineSpacing, 6))
  const [selected, setSelected] = useState(() => (styles.some((item) => item.id === selectedId) ? selectedId : styles[0]?.id ?? ''))
  const current = draft.find((item) => item.id === selected) ?? null

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const patchStyle = (id: string, patch: Partial<Pick<ParagraphStyle, 'name' | 'formats'>>) => {
    setDraft((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  const add = () => {
    const created: ParagraphStyle = {
      id: newStyleId(),
      name: nextStyleName(draft, t('style.sample')),
      formats: { fontSize: 11, lineSpacing: 6, segments: [], bulletIcon: 'disc' },
    }
    setDraft((list) => [...list, created])
    setSelected(created.id)
  }

  const removeCurrent = () => {
    if (!current) return
    const index = draft.findIndex((style) => style.id === current.id)
    const next = draft.filter((style) => style.id !== current.id)
    setDraft(next)
    setSelected(next[index]?.id ?? next[index - 1]?.id ?? '')
  }

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t('style.list')}>
        <h2>{t('style.list')}</h2>
        <div className="style-bar">
          {draft.length ? (
            <SelectMenu
              className="style-select"
              ariaLabel={t('style.formats')}
              value={current?.id ?? ''}
              options={draft.map((item) => ({ value: item.id, label: item.name || t('style.sample') }))}
              onChange={setSelected}
            />
          ) : null}
          {draft.length < 24 ? (
            <button type="button" className="dialog-secondary" onClick={add}>
              {t('style.add')}
            </button>
          ) : null}
          {current ? (
            <button type="button" className="dialog-secondary" onClick={removeCurrent}>
              {t('style.remove')}
            </button>
          ) : null}
        </div>
        {current ? (
          <div className="style-panel">
            <label className="style-name-row">
              <span>{t('style.name')}</span>
              <input
                aria-label={t('style.name')}
                value={current.name}
                maxLength={40}
                onChange={(event) => patchStyle(current.id, { name: event.target.value })}
              />
            </label>
            <FormatsEditor key={current.id} value={current.formats} onChange={(formats) => patchStyle(current.id, { formats })} />
          </div>
        ) : null}
        <div className="style-doc-section">
          {current ? (
            <>
              <label className="style-doc-line">
                <span>{t('settings.fontSize')}</span>
                <input
                  type="number"
                  min={6}
                  max={96}
                  step={1}
                  aria-label={t('settings.fontSize')}
                  value={current.formats.fontSize}
                  onChange={(event) =>
                    patchStyle(current.id, { formats: { ...current.formats, fontSize: Number(event.target.value) } })
                  }
                />
              </label>
              <label className="style-doc-line">
                <span>{t('settings.lineSpacing')}</span>
                <input
                  type="number"
                  min={0}
                  max={72}
                  step={1}
                  aria-label={t('settings.lineSpacing')}
                  value={current.formats.lineSpacing}
                  onChange={(event) =>
                    patchStyle(current.id, { formats: { ...current.formats, lineSpacing: Number(event.target.value) } })
                  }
                />
              </label>
              <div className="style-doc-line bullet-picker-row">
                <span>{t('settings.bulletIcon')}</span>
                <div className="bullet-picker" role="radiogroup" aria-label={t('settings.bulletIcon')}>
                  {bulletIcons.map((icon) => {
                    const selected = normalizeBulletIcon(current.formats.bulletIcon) === icon
                    return (
                      <button
                        key={icon}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={t(`settings.bullet.${icon}`)}
                        className={selected ? 'bullet-option active' : 'bullet-option'}
                        onClick={() => patchStyle(current.id, { formats: { ...current.formats, bulletIcon: icon } })}
                        dangerouslySetInnerHTML={{ __html: bulletSvg(icon) }}
                      />
                    )
                  })}
                </div>
              </div>
            </>
          ) : null}
          <label className="style-doc-line">
            <span>{t('settings.emptyLineSpacing')}</span>
            <input
              type="number"
              min={0}
              max={72}
              step={1}
              aria-label={t('settings.emptyLineSpacing')}
              value={docSpacing}
              onChange={(event) => setDocSpacing(Number(event.target.value))}
            />
          </label>
        </div>
        <div className="dialog-actions">
          <button type="button" className="dialog-secondary" onClick={onClose}>
            {t('style.cancel')}
          </button>
          <button
            type="button"
            className="dialog-primary"
            onClick={() => onSave(cleanStyles(draft, t('style.sample')), clampLineSpacing(docSpacing, 6))}
          >
            {t('style.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
