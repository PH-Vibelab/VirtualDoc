import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export class StoreError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'StoreError'
    this.status = status
  }
}

export type SegmentScope = {
  kind: 'letter' | 'number' | 'symbol' | 'ascii' | 'language'
  language?: string
}

export type FormatSegment = {
  id: string
  fontFamily: string
  scopes: SegmentScope[]
}

const bulletIcons = new Set(['disc', 'circle', 'square', 'dash', 'diamond', 'arrow'])

export type BulletIcon = 'disc' | 'circle' | 'square' | 'dash' | 'diamond' | 'arrow'

export type ParagraphFormats = {
  fontSize: number
  lineSpacing: number
  segments: FormatSegment[]
  latex?: boolean
  bulletIcon?: BulletIcon
}

function normalizeBulletIcon(value: unknown): BulletIcon {
  return typeof value === 'string' && bulletIcons.has(value) ? (value as BulletIcon) : 'disc'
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

const codePattern = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{2,8})?$/
const stringKeyPattern = /^[a-zA-Z0-9_.-]{1,80}$/

function dataRoot() {
  return path.resolve(process.env.VIRTUALDOC_ROOT ?? path.join(process.cwd(), 'data'))
}

function officialDir() {
  return path.resolve(process.env.VIRTUALDOC_OFFICIAL_LANGUAGES ?? path.join(process.cwd(), 'languages'))
}

function userLanguageDir() {
  return path.join(dataRoot(), 'languages')
}

function settingsPath() {
  return path.join(dataRoot(), 'settings.json')
}

function isNotFound(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

const segmentKinds = new Set(['letter', 'number', 'symbol', 'ascii', 'language'])

function isEnglishCode(code: string) {
  return /^en(-|$)/i.test(code)
}

function segment(id: string, fontFamily: string, scopes: SegmentScope[]): FormatSegment {
  return { id, fontFamily, scopes }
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

function clamp(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100))
}

function legacySpacing(lineHeight: number, fontSize: number, fallback: number) {
  if (!Number.isFinite(lineHeight)) return fallback
  return clamp(Math.round((lineHeight - 1) * fontSize * 10) / 10, 0, 72, fallback)
}

function cleanFamily(value: unknown, fallback: string) {
  if (typeof value === 'string') {
    const fontFamily = value.trim().slice(0, 80)
    return fontFamily || fallback
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  const family = (value as { fontFamily?: unknown }).fontFamily
  if (typeof family !== 'string') return fallback
  const fontFamily = family.trim().slice(0, 80)
  return fontFamily || fallback
}

function readLegacyMetrics(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.fontSize !== 'number') return null
  const fontSize = clamp(record.fontSize, 6, 96, 11)
  const lineSpacing =
    typeof record.lineSpacing === 'number'
      ? clamp(record.lineSpacing, 0, 72, 6)
      : typeof record.lineHeight === 'number'
        ? legacySpacing(record.lineHeight, fontSize, 6)
        : null
  if (lineSpacing === null) return null
  return { fontSize, lineSpacing }
}

function scopeKey(scope: SegmentScope) {
  return scope.kind === 'language' ? `language:${scope.language ?? ''}` : scope.kind
}

function cleanScope(value: unknown, seen: Set<string>): SegmentScope | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.kind !== 'string' || !segmentKinds.has(record.kind)) return null
  const language = typeof record.language === 'string' ? record.language : ''
  const scope: SegmentScope =
    record.kind === 'language' && !isEnglishCode(language)
      ? { kind: 'language', language }
      : record.kind === 'language'
        ? { kind: 'ascii' }
        : { kind: record.kind as SegmentScope['kind'] }
  if (scope.kind === 'language' && !codePattern.test(scope.language ?? '')) return null
  const key = scopeKey(scope)
  if (seen.has(key)) return null
  seen.add(key)
  return scope
}

function cleanSegments(value: unknown, fallbackFamily: string): FormatSegment[] {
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
        const scope = cleanScope(raw, seenScopes)
        if (scope) scopes.push(scope)
      }
    }
    if (!scopes.length) continue
    let id = typeof record.id === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(record.id) ? record.id : ''
    if (!id || seenIds.has(id)) id = `s${segments.length}${Math.random().toString(36).slice(2, 8)}`
    seenIds.add(id)
    const fontFamily = cleanFamily(typeof record.fontFamily === 'string' ? record.fontFamily : record.format, fallbackFamily)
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
    segments.push({ id, fontFamily: cleanFamily(format, fallbackFamily), scopes: [scope] })
  }
  push('letter', record.letter, { kind: 'letter' })
  push('number', record.number, { kind: 'number' })
  const languages = record.languages
  if (languages && typeof languages === 'object' && !Array.isArray(languages)) {
    for (const [code, format] of Object.entries(languages)) {
      if (!codePattern.test(code)) continue
      if (isEnglishCode(code)) {
        push('ascii', format, { kind: 'ascii' })
        continue
      }
      push(code, format, { kind: 'language', language: code })
    }
  }
  return segments
}

function sharedMetrics(record: Record<string, unknown>, fallback: ParagraphFormats) {
  if (typeof record.fontSize === 'number') {
    return {
      fontSize: clamp(record.fontSize, 6, 96, fallback.fontSize),
      lineSpacing: clamp(typeof record.lineSpacing === 'number' ? record.lineSpacing : fallback.lineSpacing, 0, 72, fallback.lineSpacing),
    }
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

function cleanParagraph(value: unknown, fallback: ParagraphFormats): ParagraphFormats {
  const fallbackFamily = fallback.segments[0]?.fontFamily ?? 'Arial'
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  const record = value as Record<string, unknown>
  const segments = Array.isArray(record.segments)
    ? cleanSegments(record.segments, fallbackFamily)
    : 'letter' in record || 'number' in record || 'languages' in record
      ? legacySegments(record, fallbackFamily)
      : []
  if (!segments.length) return fallback
  const latex = record.latex === true || Boolean(record.latex && typeof record.latex === 'object')
  const bulletIcon = normalizeBulletIcon(record.bulletIcon ?? fallback.bulletIcon)
  return { ...sharedMetrics(record, fallback), segments, bulletIcon, ...(latex ? { latex: true } : {}) }
}

function cleanSettings(value: unknown): AppSettings {
  const fallback = defaultSettings()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback
  const record = value as Record<string, unknown>
  const locale = typeof record.locale === 'string' && codePattern.test(record.locale) ? record.locale : fallback.locale
  const paragraph = cleanParagraph(record.paragraph, fallback.paragraph)
  const baseFontSize = paragraph.fontSize
  const emptyLineSpacing =
    typeof record.emptyLineSpacing === 'number'
      ? clamp(record.emptyLineSpacing, 0, 72, fallback.emptyLineSpacing)
      : typeof record.emptyLineHeight === 'number'
        ? legacySpacing(record.emptyLineHeight, baseFontSize, fallback.emptyLineSpacing)
        : fallback.emptyLineSpacing
  return {
    locale,
    emptyLineSpacing,
    paragraph,
  }
}

function assertSettings(value: unknown): AppSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new StoreError(400, 'invalid_settings')
  const record = value as Record<string, unknown>
  if (typeof record.locale !== 'string' || !codePattern.test(record.locale)) throw new StoreError(400, 'invalid_settings')
  if (typeof record.emptyLineSpacing !== 'number' && typeof record.emptyLineHeight !== 'number') {
    throw new StoreError(400, 'invalid_settings')
  }
  const cleaned = cleanSettings(value)
  if (cleaned.locale !== record.locale) throw new StoreError(400, 'invalid_settings')
  return cleaned
}

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(value, null, 2), 'utf8')
}

export async function readSettings(): Promise<AppSettings> {
  try {
    const raw = await readFile(settingsPath(), 'utf8')
    const settings = cleanSettings(JSON.parse(raw) as unknown)
    return settings
  } catch (error) {
    if (isNotFound(error) || error instanceof SyntaxError) {
      const settings = defaultSettings()
      await writeJson(settingsPath(), settings)
      return settings
    }
    throw error
  }
}

export async function saveSettings(value: unknown): Promise<AppSettings> {
  const settings = assertSettings(value)
  await writeJson(settingsPath(), settings)
  return settings
}

function stringMap(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const strings: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (!stringKeyPattern.test(key) || typeof item !== 'string' || item.length > 500) return null
    if (Object.keys(strings).length >= 400) return null
    strings[key] = item
  }
  return strings
}

async function readPackFile(file: string, official: boolean): Promise<LanguagePack | null> {
  try {
    const raw = await readFile(file, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const record = parsed as Record<string, unknown>
    const code = typeof record.code === 'string' ? record.code : ''
    const expected = path.basename(file, '.json')
    if (code !== expected || !codePattern.test(code)) return null
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 80) : ''
    const strings = stringMap(record.strings)
    if (!name || !strings) return null
    return { code, name, official, strings }
  } catch {
    return null
  }
}

async function packsIn(dir: string, official: boolean) {
  let names: string[] = []
  try {
    names = await readdir(dir)
  } catch (error) {
    if (isNotFound(error)) return []
    throw error
  }
  const packs: LanguagePack[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const pack = await readPackFile(path.join(dir, name), official)
    if (pack) packs.push(pack)
  }
  return packs
}

export async function listLanguages(): Promise<LanguagePack[]> {
  const official = await packsIn(officialDir(), true)
  const custom = await packsIn(userLanguageDir(), false)
  const seen = new Set(official.map((pack) => pack.code))
  const packs = [...official]
  for (const pack of custom) {
    if (seen.has(pack.code)) continue
    packs.push(pack)
  }
  packs.sort((a, b) => a.name.localeCompare(b.name))
  return packs
}

async function officialCodes() {
  const packs = await packsIn(officialDir(), true)
  return new Set(packs.map((pack) => pack.code))
}

export async function saveLanguage(code: string, value: unknown): Promise<LanguagePack> {
  if (!codePattern.test(code)) throw new StoreError(400, 'invalid_language')
  if (await officialCodes().then((codes) => codes.has(code))) throw new StoreError(400, 'official_language')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new StoreError(400, 'invalid_language')
  const record = value as Record<string, unknown>
  if (record.code !== code) throw new StoreError(400, 'invalid_language')
  const name = typeof record.name === 'string' ? record.name.trim().slice(0, 80) : ''
  const strings = stringMap(record.strings)
  if (!name || !strings) throw new StoreError(400, 'invalid_language')
  const pack = { code, name, strings }
  await writeJson(path.join(userLanguageDir(), `${code}.json`), pack)
  return { ...pack, official: false }
}

export async function deleteLanguage(code: string) {
  if (!codePattern.test(code)) throw new StoreError(400, 'invalid_language')
  if (await officialCodes().then((codes) => codes.has(code))) throw new StoreError(400, 'official_language')
  try {
    await rm(path.join(userLanguageDir(), `${code}.json`))
  } catch (error) {
    if (isNotFound(error)) throw new StoreError(404, 'language_missing')
    throw error
  }
}
