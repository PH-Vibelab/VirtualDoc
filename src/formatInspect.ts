import type { ParagraphStyle } from './settings.ts'

export type FormatSwatch = {
  tone: string
  fg: string
  bg: string
  line: string
  label: string
  none: boolean
}

export const formatPalette = [
  { tone: '0', fg: '#1967d2', bg: 'rgba(26, 115, 232, 0.10)', line: 'rgba(26, 115, 232, 0.48)' },
  { tone: '1', fg: '#137333', bg: 'rgba(24, 128, 56, 0.10)', line: 'rgba(24, 128, 56, 0.48)' },
  { tone: '2', fg: '#8430ce', bg: 'rgba(147, 52, 230, 0.10)', line: 'rgba(147, 52, 230, 0.48)' },
  { tone: '3', fg: '#c26401', bg: 'rgba(232, 113, 10, 0.11)', line: 'rgba(232, 113, 10, 0.50)' },
  { tone: '4', fg: '#007b83', bg: 'rgba(18, 181, 203, 0.11)', line: 'rgba(0, 123, 131, 0.48)' },
  { tone: '5', fg: '#b80672', bg: 'rgba(229, 37, 146, 0.10)', line: 'rgba(184, 6, 114, 0.46)' },
] as const

export const noneSwatchColors = {
  tone: 'none',
  fg: '#5f6368',
  bg: 'rgba(95, 99, 104, 0.08)',
  line: 'rgba(95, 99, 104, 0.42)',
} as const

export function styleSwatch(styles: ParagraphStyle[], formatId: string | null, noneLabel: string): FormatSwatch {
  if (formatId) {
    const index = styles.findIndex((item) => item.id === formatId)
    if (index >= 0) {
      const colors = formatPalette[index % formatPalette.length]!
      return { ...colors, label: styles[index]!.name, none: false }
    }
  }
  return { ...noneSwatchColors, label: noneLabel, none: true }
}

export function inspectStyleRules(styles: ParagraphStyle[]): string {
  return styles
    .map((style, index) => {
      const bg = formatPalette[index % formatPalette.length]!.bg
      const id = CSS.escape(style.id)
      return [
        `.doc-body.is-inspecting span[data-format="${id}"]:not(.math-inline) { background: ${bg}; }`,
        `.doc-body.is-inspecting .math-inline[data-format="${id}"] > .math-body { background: ${bg}; }`,
        `.doc-body.is-inspecting .math-block[data-format="${id}"] .katex-display > .katex { display: inline-block; max-width: 100%; background: ${bg}; }`,
      ].join('\n')
    })
    .join('\n')
}
