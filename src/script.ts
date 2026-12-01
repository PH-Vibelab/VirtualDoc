import { letterFormat, scopeFormat, type ParagraphFormats, type TextFormat } from './settings.ts'

const languageScripts: Record<string, string> = {
  'zh-CN': 'Han',
  'zh-Hans': 'Han',
  'zh-TW': 'Han',
  'zh-Hant': 'Han',
  'zh-HK': 'Han',
  zh: 'Han',
  ja: 'Kana',
  jp: 'Kana',
  ko: 'Hangul',
  kr: 'Hangul',
  ar: 'Arabic',
  ru: 'Cyrillic',
  uk: 'Cyrillic',
  bg: 'Cyrillic',
  sr: 'Cyrillic',
  el: 'Greek',
  th: 'Thai',
  he: 'Hebrew',
  iw: 'Hebrew',
  fr: 'Latin',
  de: 'Latin',
  es: 'Latin',
  pt: 'Latin',
  it: 'Latin',
  vi: 'Latin',
  id: 'Latin',
  tr: 'Latin',
  pl: 'Latin',
  nl: 'Latin',
}

function scriptForCode(code: string) {
  return languageScripts[code] ?? languageScripts[code.split('-')[0] ?? ''] ?? 'Latin'
}

function fullwidthPunctuation(char: string) {
  const code = char.codePointAt(0) ?? 0
  if (code >= 0x3000 && code <= 0x303f) return true
  if (code >= 0xfe10 && code <= 0xfe19) return true
  if (code >= 0xfe30 && code <= 0xfe4f) return true
  const fullwidth =
    (code >= 0xff01 && code <= 0xff0f) ||
    (code >= 0xff1a && code <= 0xff20) ||
    (code >= 0xff3b && code <= 0xff40) ||
    (code >= 0xff5b && code <= 0xff60)
  return fullwidth && (/^\p{P}$/u.test(char) || /^\p{S}$/u.test(char))
}

function charScript(char: string) {
  if (/^\p{Script=Han}$/u.test(char)) return 'Han'
  if (/^\p{Script=Hiragana}$/u.test(char) || /^\p{Script=Katakana}$/u.test(char)) return 'Kana'
  if (/^\p{Script=Hangul}$/u.test(char)) return 'Hangul'
  if (/^\p{Script=Arabic}$/u.test(char)) return 'Arabic'
  if (/^\p{Script=Cyrillic}$/u.test(char)) return 'Cyrillic'
  if (/^\p{Script=Greek}$/u.test(char)) return 'Greek'
  if (/^\p{Script=Thai}$/u.test(char)) return 'Thai'
  if (/^\p{Script=Hebrew}$/u.test(char)) return 'Hebrew'
  if (/^\p{Script=Latin}$/u.test(char)) return 'Latin'
  return null
}

function languageFormat(formats: ParagraphFormats, script: string): TextFormat | null {
  for (const segment of formats.segments) {
    if (segment.scopes.some((scope) => scope.kind === 'language' && scope.language && scriptForCode(scope.language) === script)) {
      return { fontFamily: segment.fontFamily, fontSize: formats.fontSize, lineSpacing: formats.lineSpacing }
    }
  }
  return null
}

export function formatFor(char: string, formats: ParagraphFormats): TextFormat {
  const fallback = letterFormat(formats)
  if (/^\p{Nd}$/u.test(char)) return scopeFormat(formats, 'number') ?? fallback
  if (fullwidthPunctuation(char)) return languageFormat(formats, 'Han') ?? scopeFormat(formats, 'symbol') ?? fallback
  const symbol = /^\p{P}$/u.test(char) || /^\p{S}$/u.test(char)
  if (symbol) return scopeFormat(formats, 'symbol') ?? fallback
  const code = char.codePointAt(0) ?? 0
  if (code <= 0x7f) return scopeFormat(formats, 'ascii') ?? fallback
  const script = charScript(char)
  if (script) {
    const language = languageFormat(formats, script)
    if (language) return language
  }
  return fallback
}

export function cssFamily(family: string) {
  return family.replace(/[^a-zA-Z0-9\u0080-\uFFFF ,"'._-]/g, '').trim() || 'Arial'
}

export function formatStyle(format: TextFormat, metrics = true) {
  const family = cssFamily(format.fontFamily)
  if (!metrics) return `font-family:${family}`
  const size = Number.isFinite(format.fontSize) ? format.fontSize : 11
  const spacing = Number.isFinite(format.lineSpacing) ? Math.max(0, format.lineSpacing) : 6
  return `font-family:${family};font-size:${size}pt;line-height:${size + spacing}pt`
}
