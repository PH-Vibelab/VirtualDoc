import { useState } from 'react'
import { useI18n } from '../i18n.tsx'
import {
  isEnglishCode,
  languageCodePattern,
  letterFormat,
  newSegmentId,
  scopeKey,
  segmentKinds,
  type FormatSegment,
  type ParagraphFormats,
  type SegmentKind,
  type SegmentScope,
} from '../settings.ts'
import { SelectMenu } from './SelectMenu.tsx'

function scopeFrom(kind: SegmentKind, code: string): SegmentScope | null {
  if (kind !== 'language') return { kind }
  const language = code.trim()
  if (!languageCodePattern.test(language) || isEnglishCode(language)) return null
  return { kind: 'language', language }
}

type ScopeChoice = SegmentKind | 'latex'

const scopeChoices: readonly ScopeChoice[] = [...segmentKinds, 'latex']

function ScopeControls({
  used,
  label,
  onAdd,
  onAddLatex,
}: {
  used: Set<string>
  label: string
  onAdd: (scope: SegmentScope) => void
  onAddLatex: () => void
}) {
  const { t, languages } = useI18n()
  const languageOptions = languages
    .filter((pack) => !isEnglishCode(pack.code))
    .map((pack) => ({ value: pack.code, label: pack.code }))
  const [kind, setKind] = useState<ScopeChoice>('symbol')
  const [code, setCode] = useState(languageOptions[0]?.value ?? 'zh-CN')
  const [notice, setNotice] = useState('')
  const selectedCode = languageOptions.some((item) => item.value === code) ? code : (languageOptions[0]?.value ?? code)

  const add = () => {
    if (kind === 'latex') {
      if (used.has('latex')) {
        setNotice(t('settings.scopeUsed'))
        return
      }
      setNotice('')
      onAddLatex()
      return
    }
    const scope = scopeFrom(kind, selectedCode)
    if (!scope) {
      setNotice(t('settings.invalidCode'))
      return
    }
    if (used.has(scopeKey(scope))) {
      setNotice(t('settings.scopeUsed'))
      return
    }
    setNotice('')
    onAdd(scope)
  }

  return (
    <div>
      <div className="segment-add">
        <SelectMenu
          className="scope-select"
          value={kind}
          ariaLabel={t('settings.kind')}
          options={scopeChoices.map((item) => ({
            value: item,
            label: t(item === 'language' ? 'settings.scopeLanguage' : `settings.${item}`),
          }))}
          onChange={(next) => setKind(next as ScopeChoice)}
        />
        {kind === 'language' ? (
          <SelectMenu
            className="code-select"
            value={selectedCode}
            ariaLabel={t('settings.code')}
            options={languageOptions}
            onChange={setCode}
          />
        ) : null}
        <button type="button" className="dialog-secondary" onClick={add}>
          {label}
        </button>
      </div>
      {notice ? <p className="settings-hint">{notice}</p> : null}
    </div>
  )
}

function scopeLabel(scope: SegmentScope, t: (key: string) => string) {
  if (scope.kind === 'language') return scope.language ?? ''
  return t(`settings.${scope.kind}`)
}

export function FormatsEditor({ value, onChange }: { value: ParagraphFormats; onChange: (next: ParagraphFormats) => void }) {
  const { t } = useI18n()
  const used = new Set(value.segments.flatMap((item) => item.scopes.map((scope) => scopeKey(scope))))
  if (value.latex) used.add('latex')
  const rows = value.segments.flatMap((segment) => segment.scopes.map((scope) => ({ segment, scope })))

  const setSegments = (segments: FormatSegment[]) => {
    onChange({ ...value, segments })
  }

  const setLatex = (latex: boolean) => {
    if (latex) onChange({ ...value, latex: true })
    else {
      const next = { ...value }
      delete next.latex
      onChange(next)
    }
  }

  const updateSegment = (id: string, next: FormatSegment) => {
    setSegments(value.segments.map((item) => (item.id === id ? next : item)))
  }

  return (
    <div className="format-editor">
      {rows.length || value.latex ? (
        <div className="format-table">
          <div className="format-head">
            <span>{t('settings.kind')}</span>
            <span>{t('settings.font')}</span>
            <span />
          </div>
          {rows.map(({ segment, scope }) => (
            <div className="format-line" key={`${segment.id}-${scopeKey(scope)}`}>
              <span>{scopeLabel(scope, t)}</span>
              <input
                aria-label={t('settings.font')}
                value={segment.fontFamily}
                onChange={(event) => updateSegment(segment.id, { ...segment, fontFamily: event.target.value })}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={t('settings.removeScope')}
                onClick={() => {
                  const scopes = segment.scopes.filter((item) => scopeKey(item) !== scopeKey(scope))
                  setSegments(
                    scopes.length
                      ? value.segments.map((item) => (item.id === segment.id ? { ...segment, scopes } : item))
                      : value.segments.filter((item) => item.id !== segment.id),
                  )
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          ))}
          {value.latex ? (
            <div className="format-line">
              <span>{t('settings.latex')}</span>
              <span />
              <button type="button" className="icon-button" aria-label={t('settings.removeScope')} onClick={() => setLatex(false)}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <ScopeControls
        used={used}
        label={t('settings.addScope')}
        onAdd={(scope) =>
          setSegments([...value.segments, { id: newSegmentId(), fontFamily: letterFormat(value).fontFamily, scopes: [scope] }])
        }
        onAddLatex={() => setLatex(true)}
      />
    </div>
  )
}
