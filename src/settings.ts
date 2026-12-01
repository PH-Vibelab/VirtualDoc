import { normalizeBulletIcon, type BulletIcon } from './bullets.ts'

export const languageCodePattern = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{2,8})?$/
export const segmentKinds = ['letter', 'number', 'symbol', 'ascii', 'language'] as const

export function isEnglishCode(code: string) {
  return /^en(-|$)/i.test(code)
}

export type SegmentKind = (typeof segmentKinds)[number]
export type { BulletIcon }

export type TextFormat = {
  fontFamily: string
  fontSize: number
  lineSpacing: number
}

export type SegmentScope = {
  kind: SegmentKind
  language?: string
}

export type FormatSegment = {
  id: string
  fontFamily: string
  scopes: SegmentScope[]
}

export type ParagraphFormats = {
  fontSize: number
  lineSpacing: number
  segments: FormatSegment[]
  latex?: boolean
  bulletIcon?: BulletIcon
}

export type ParagraphStyle = {
  id: string
  name: string
  formats: ParagraphFormats
}

export type AppSettings = {
  locale: string
  emptyLineSpacing: number
  paragraph: ParagraphFormats
}

export type LanguagePack = {
  code: string
  name: string
  official: boolean
  strings: Record<string, string>
}

const builtinFormat: TextFormat = { fontFamily: 'Arial', fontSize: 11, lineSpacing: 6 }

function segment(id: string, fontFamily: string, scopes: SegmentScope[]): FormatSegment {
  return { id, fontFamily, scopes }
}

export function emptyFormats(): ParagraphFormats {
  return { fontSize: builtinFormat.fontSize, lineSpacing: builtinFormat.lineSpacing, segments: [], bulletIcon: 'disc' }
}

export function defaultSettings(): AppSettings {
  return {
    locale: 'zh-CN',
    emptyLineSpacing: 6,
    paragraph: {
      fontSize: 11,
      lineSpacing: 6,
      bulletIcon: 'disc',
      segments: [
        segment('letter', 'Arial', [{ kind: 'letter' }]),
        segment('number', 'Arial', [{ kind: 'number' }]),
        segment('ascii', 'Arial', [{ kind: 'ascii' }]),
        segment('zh-CN', '"Microsoft YaHei", sans-serif', [{ kind: 'language', language: 'zh-CN' }]),
      ],
    },
  }
}

export const liveSettings: { current: AppSettings } = { current: defaultSettings() }
export const liveStyles: { current: ParagraphStyle[] } = { current: [] }
export const liveDocSpacing: { current: number } = { current: 6 }

export function clampLineSpacing(value: unknown, fallback = 6) {
  return typeof value === 'number' ? clampNumber(value, 0, 72, fallback) : fallback
}

export function baseFormats(): ParagraphFormats {
  return liveStyles.current[0]?.formats ?? liveSettings.current.paragraph
}

export function formatsForStyle(formatId: unknown): ParagraphFormats | null {
  const id = typeof formatId === 'string' ? formatId : ''
  if (!id) return null
  return liveStyles.current.find((item) => item.id === id)?.formats ?? null
}

export function resolveStyle(styles: ParagraphStyle[], formatId: string | null): ParagraphStyle | null {
  if (!formatId) return null
  return styles.find((item) => item.id === formatId) ?? null
}

function clampNumber(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100))
}

function legacyLineSpacing(lineHeight: number, fontSize: number, fallback: number) {
  if (!Number.isFinite(lineHeight)) return fallback
  return clampNumber(Math.round((lineHeight - 1) * fontSize * 10) / 10, 0, 72, fallback)
}

export function newSegmentId() {
  return `s${Math.random().toString(36).slice(2, 10)}`
}

export function newStyleId() {
  return `f${Math.random().toString(36).slice(2, 10)}`
}

export function nextStyleName(styles: ParagraphStyle[], label: string) {
  const base = label.trim().slice(0, 20) || 'Format'
  for (let index = styles.length + 1; index < styles.length + 100; index += 1) {
    const name = `${base} ${index}`.slice(0, 40)
    if (!styles.some((item) => item.name === name)) return name
  }
  return base.slice(0, 40)
}

export function ensureFormats(value: unknown, fallback: ParagraphFormats): ParagraphFormats {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (Array.isArray((value as { segments?: unknown }).segments) || 'latex' in value)
  ) {
    return paragraphFromUnknown(value, emptyFormats())
  }
  const parsed = paragraphFromUnknown(value, fallback)
  return parsed.segments.length || parsed.latex ? parsed : emptyFormats()
}

export function cloneStyles(styles: ParagraphStyle[]): ParagraphStyle[] {
  return styles.map((item) => ({ id: item.id, name: item.name, formats: cloneFormats(item.formats) }))
}

export function cleanStyles(value: unknown, label: string): ParagraphStyle[] {
  if (!Array.isArray(value)) return []
  const styles: ParagraphStyle[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (styles.length >= 24) break
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    let id = typeof record.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(record.id) ? record.id : ''
    if (!id || seen.has(id)) id = newStyleId()
    seen.add(id)
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 40) : ''
    styles.push({
      id,
      name: name || nextStyleName(styles, label),
      formats: ensureFormats(record.formats, emptyFormats()),
    })
  }
  return styles
}

export function scopeKey(scope: SegmentScope) {
  return scope.kind === 'language' ? `language:${scope.language ?? ''}` : scope.kind
}

function withMetrics(formats: ParagraphFormats, fontFamily: string): TextFormat {
  return { fontFamily, fontSize: formats.fontSize, lineSpacing: formats.lineSpacing }
}

export function scopeFamily(formats: ParagraphFormats, kind: Exclude<SegmentKind, 'language'>): string | null {
  for (const item of formats.segments) {
    if (item.scopes.some((scope) => scope.kind === kind)) return item.fontFamily
  }
  return null
}

export function letterFormat(formats: ParagraphFormats): TextFormat {
  return withMetrics(formats, scopeFamily(formats, 'letter') ?? formats.segments[0]?.fontFamily ?? builtinFormat.fontFamily)
}

export function scopeFormat(formats: ParagraphFormats, kind: Exclude<SegmentKind, 'language'>): TextFormat | null {
  const fontFamily = scopeFamily(formats, kind)
  return fontFamily ? withMetrics(formats, fontFamily) : null
}

export function hasScope(formats: ParagraphFormats, scope: SegmentScope) {
  const key = scopeKey(scope)
  return formats.segments.some((item) => item.scopes.some((current) => scopeKey(current) === key))
}

export function addLanguageScope(formats: ParagraphFormats, code: string): ParagraphFormats {
  const scope: SegmentScope = { kind: 'language', language: code }
  if (!languageCodePattern.test(code) || hasScope(formats, scope)) return formats
  return {
    ...formats,
    segments: [...formats.segments, { id: newSegmentId(), fontFamily: letterFormat(formats).fontFamily, scopes: [scope] }],
  }
}

export function removeLanguageScope(formats: ParagraphFormats, code: string): ParagraphFormats {
  return {
    ...formats,
    segments: formats.segments
      .map((item) => ({
        ...item,
        scopes: item.scopes.filter((scope) => !(scope.kind === 'language' && scope.language === code)),
      }))
      .filter((item) => item.scopes.length > 0),
  }
}

function readFamily(value: unknown, fallback: string): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const family = (value as { fontFamily?: unknown }).fontFamily
  if (typeof family !== 'string') return null
  const fontFamily = family.trim().slice(0, 80)
  return fontFamily || fallback
}

function readLegacyMetrics(value: unknown): { fontSize: number; lineSpacing: number } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.fontSize !== 'number') return null
  const fontSize = clampNumber(record.fontSize, 6, 96, builtinFormat.fontSize)
  const lineSpacing =
    typeof record.lineSpacing === 'number'
      ? clampNumber(record.lineSpacing, 0, 72, builtinFormat.lineSpacing)
      : typeof record.lineHeight === 'number'
        ? legacyLineSpacing(record.lineHeight, fontSize, builtinFormat.lineSpacing)
        : null
  if (lineSpacing === null) return null
  return { fontSize, lineSpacing }
}

function readScope(value: unknown, seen: Set<string>): SegmentScope | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const kind = record.kind
  if (typeof kind !== 'string' || !segmentKinds.includes(kind as SegmentKind)) return null
  const language = typeof record.language === 'string' ? record.language : ''
  const scope: SegmentScope =
    kind === 'language' && !isEnglishCode(language)
      ? { kind: 'language', language }
      : kind === 'language'
        ? { kind: 'ascii' }
        : { kind: kind as SegmentKind }
  if (scope.kind === 'language' && !languageCodePattern.test(scope.language ?? '')) return null
  const key = scopeKey(scope)
  if (seen.has(key)) return null
  seen.add(key)
  return scope
}

export function cleanSegments(value: unknown, fallbackFamily: string): FormatSegment[] {
  if (!Array.isArray(value)) return []
  const segments: FormatSegment[] = []
  const seenScopes = new Set<string>()
  const seenIds = new Set<string>()
  for (const item of value) {
    if (segments.length >= 24) break
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    const scopes: SegmentScope[] = []
    if (Array.isArray(record.scopes)) {
      for (const raw of record.scopes) {
        if (scopes.length >= 12) break
        const scope = readScope(raw, seenScopes)
        if (scope) scopes.push(scope)
      }
    }
    if (!scopes.length) continue
    let id = typeof record.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(record.id) ? record.id : ''
    if (!id || seenIds.has(id)) id = newSegmentId()
    seenIds.add(id)
    const fontFamily = readFamily(record.fontFamily ? { fontFamily: record.fontFamily } : record.format, fallbackFamily) ?? fallbackFamily
    segments.push({ id, fontFamily, scopes })
  }
  return segments
}

function legacySegments(record: Record<string, unknown>, fallbackFamily: string): FormatSegment[] {
  const segments: FormatSegment[] = []
  const seen = new Set<string>()
  const push = (id: string, format: unknown, scope: SegmentScope) => {
    const key = scopeKey(scope)
    if (seen.has(key) || segments.length >= 24) return
    seen.add(key)
    segments.push({ id, fontFamily: readFamily(format, fallbackFamily) ?? fallbackFamily, scopes: [scope] })
  }
  push('letter', record.letter, { kind: 'letter' })
  push('number', record.number, { kind: 'number' })
  const languages = record.languages
  if (languages && typeof languages === 'object' && !Array.isArray(languages)) {
    for (const [code, format] of Object.entries(languages)) {
      if (!languageCodePattern.test(code)) continue
      if (isEnglishCode(code)) {
        push('ascii', format, { kind: 'ascii' })
        continue
      }
      push(code, format, { kind: 'language', language: code })
    }
  }
  return segments
}

function readSharedMetrics(record: Record<string, unknown>, fallback: ParagraphFormats) {
  if (typeof record.fontSize === 'number') {
    const fontSize = clampNumber(record.fontSize, 6, 96, fallback.fontSize)
    const lineSpacing =
      typeof record.lineSpacing === 'number'
        ? clampNumber(record.lineSpacing, 0, 72, fallback.lineSpacing)
        : fallback.lineSpacing
    return { fontSize, lineSpacing }
  }
  const sources = Array.isArray(record.segments) ? record.segments : []
  let first: { fontSize: number; lineSpacing: number } | null = null
  for (const item of sources) {
    if (!item || typeof item !== 'object') continue
    const source = item as { format?: unknown; scopes?: unknown }
    const metrics = readLegacyMetrics(source.format)
    if (!metrics) continue
    if (!first) first = metrics
    if (Array.isArray(source.scopes) && source.scopes.some((scope) => scope && typeof scope === 'object' && (scope as { kind?: unknown }).kind === 'letter')) {
      return metrics
    }
  }
  if (first) return first
  return readLegacyMetrics(record.latex) ?? { fontSize: fallback.fontSize, lineSpacing: fallback.lineSpacing }
}

function readLatexFlag(value: unknown) {
  if (value === true) return true
  return Boolean(value && typeof value === 'object' && typeof (value as { fontSize?: unknown }).fontSize === 'number')
}

export function paragraphFromUnknown(value: unknown, fallback: ParagraphFormats): ParagraphFormats {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return cloneFormats(fallback)
  const record = value as Record<string, unknown>
  const metrics = readSharedMetrics(record, fallback)
  const latex = readLatexFlag(record.latex)
  const bulletIcon = normalizeBulletIcon(record.bulletIcon ?? fallback.bulletIcon)
  const family = letterFormat(fallback).fontFamily
  if (Array.isArray(record.segments)) {
    return { ...metrics, segments: cleanSegments(record.segments, family), bulletIcon, ...(latex ? { latex: true } : {}) }
  }
  if ('letter' in record || 'number' in record || 'languages' in record) {
    return { ...metrics, segments: legacySegments(record, family), bulletIcon, ...(latex ? { latex: true } : {}) }
  }
  if (latex) return { ...metrics, segments: [], bulletIcon, latex: true }
  return { ...cloneFormats(fallback), bulletIcon }
}

export function clampSettings(settings: AppSettings): AppSettings {
  const fallback = defaultSettings()
  const paragraph = paragraphFromUnknown(settings.paragraph, fallback.paragraph)
  const resolvedParagraph = paragraph.segments.length ? paragraph : cloneFormats(fallback.paragraph)
  const legacyHeight = (settings as AppSettings & { emptyLineHeight?: unknown }).emptyLineHeight
  const rawSpacing =
    typeof settings.emptyLineSpacing === 'number'
      ? settings.emptyLineSpacing
      : typeof legacyHeight === 'number'
        ? legacyLineSpacing(legacyHeight, letterFormat(resolvedParagraph).fontSize, fallback.emptyLineSpacing)
        : fallback.emptyLineSpacing
  return {
    locale: languageCodePattern.test(settings.locale) ? settings.locale : fallback.locale,
    emptyLineSpacing: clampNumber(rawSpacing, 0, 72, fallback.emptyLineSpacing),
    paragraph: resolvedParagraph,
  }
}

export function cloneFormats(formats: ParagraphFormats): ParagraphFormats {
  return {
    fontSize: formats.fontSize,
    lineSpacing: formats.lineSpacing,
    bulletIcon: normalizeBulletIcon(formats.bulletIcon),
    segments: formats.segments.map((item) => ({
      id: item.id,
      fontFamily: item.fontFamily,
      scopes: item.scopes.map((scope) => ({ ...scope })),
    })),
    ...(formats.latex ? { latex: true } : {}),
  }
}

export function formatsFromAttr(value: unknown, fallback: ParagraphFormats): ParagraphFormats {
  return paragraphFromUnknown(value, fallback)
}

export function fontLabel(family: string) {
  const first = family.split(',')[0]?.replace(/["']/g, '').trim()
  return first || 'Arial'
}
