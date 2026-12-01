import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { StoreError } from './local.js'
import { renderPdf } from './pdf.js'

export type CompileFormat = 'pdf' | 'html'

const documentCss = `
@page { size: letter; margin: 72px 72px 96px; }
html, body { margin: 0; background: #fff; color: #202124; }
.doc-body {
  color: #202124;
  font-family: Arial, "Helvetica Neue", "Microsoft YaHei", sans-serif;
  font-size: var(--empty-font-size, 11pt);
  line-height: calc(var(--empty-font-size, 11pt) + var(--empty-line-spacing, 6pt));
}
.doc-body > *:first-child { margin-top: 0; }
.doc-body p {
  margin: 0;
  font-size: var(--empty-font-size, 11pt);
  line-height: calc(var(--empty-font-size, 11pt) + var(--empty-line-spacing, 6pt));
}
.doc-body ul, .doc-body ol { margin: 0 0 8px; padding: 0; list-style: none; }
.doc-body li { padding-left: var(--marker-gutter, 2em); }
.doc-body ol { counter-reset: item calc(attr(start number, 1) - 1); }
.doc-body ol > li { counter-increment: item; }
.doc-body ol > li > p:first-child::before,
.doc-body ul > li > p:first-child::before {
  display: inline-block;
  width: var(--marker-gutter, 2em);
  margin-left: calc(-1 * var(--marker-gutter, 2em));
  box-sizing: border-box;
  padding-right: 0.35em;
  text-align: right;
  white-space: nowrap;
  font-size: var(--marker-size, inherit);
  font-family: var(--marker-family, inherit);
}
.doc-body ol > li > p:first-child::before { content: counter(item) "."; }
.doc-body ul > li > p:first-child::before {
  content: "";
  height: 1em;
  vertical-align: -0.08em;
  background-color: currentColor;
  -webkit-mask: var(--marker-bullet-mask, url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%225%22 fill=%22black%22/%3E%3C/svg%3E')) right 0.35em center / 0.42em 0.42em no-repeat;
  mask: var(--marker-bullet-mask, url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%225%22 fill=%22black%22/%3E%3C/svg%3E')) right 0.35em center / 0.42em 0.42em no-repeat;
}
.doc-body ol > li:has(> p:only-child > br:only-child) { counter-increment: none; }
.doc-body li > p:only-child:has(> br:only-child)::before { content: none; }
.doc-body a { color: #3c4043; text-decoration: underline; }
.math-inline, .math-block { font-size: var(--empty-font-size, 11pt); }
.math-inline { display: inline-block; max-width: 100%; vertical-align: baseline; }
.math-inline.math-gap-before { padding-left: 0.3em; }
.math-inline.math-gap-after { padding-right: 0.3em; }
.math-block { display: block; margin: max(4px, calc(var(--math-line-spacing, var(--empty-line-spacing, 6pt)) / 2)) 0; text-align: center; break-inside: avoid; }
.math-body { display: inline-block; max-width: 100%; }
.math-block .math-body { display: block; }
.math-error { color: #c5221f; font-family: Consolas, "Courier New", monospace; }
.katex { white-space: normal; line-height: 1.2; }
.katex-display { margin: 0; overflow: visible; }
.katex-display > .katex { white-space: normal; line-height: inherit; }
.math-wrapped .katex-html > .base {
  margin-top: calc(var(--math-line-spacing, var(--empty-line-spacing, 6pt)) / 2);
  margin-bottom: calc(var(--math-line-spacing, var(--empty-line-spacing, 6pt)) / 2);
}
`

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => {
    if (char === '&') return '&amp;'
    if (char === '<') return '&lt;'
    if (char === '>') return '&gt;'
    return '&quot;'
  })
}

function cleanFragment(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(?:body|html|head)>/gi, '')
    .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, '')
}

function fileTitle(title: string) {
  const cleaned = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return cleaned || 'document'
}

function cssLength(value: unknown, fallback: string) {
  return typeof value === 'string' && /^\d+(\.\d+)?pt$/.test(value) ? value : fallback
}

async function katexStyles() {
  const candidates = [
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'katex', 'dist'),
    path.resolve(process.cwd(), 'node_modules', 'katex', 'dist'),
  ]
  for (const candidate of candidates) {
    try {
      const css = await readFile(path.join(candidate, 'katex.min.css'), 'utf8')
      return css.replaceAll('url(fonts/', 'url(https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/fonts/')
    } catch {
      // 换下一个目录。
    }
  }
  throw new StoreError(500, 'compile_failed')
}

export async function compileDocument(input: {
  format: CompileFormat
  title: string
  body: string
  emptyFontSize?: unknown
  emptyLineSpacing?: unknown
}) {
  const title = fileTitle(input.title)
  const fontSize = cssLength(input.emptyFontSize, '11pt')
  const spacing = cssLength(input.emptyLineSpacing, '6pt')
  const body = cleanFragment(input.body)
  if (input.format === 'pdf') {
    try {
      const pdf = await renderPdf({ title, html: body, fontSize, spacing })
      if (pdf.length < 100) throw new StoreError(500, 'compile_failed')
      return { filename: `${title}.pdf`, type: 'application/pdf', body: pdf }
    } catch (error) {
      if (error instanceof StoreError) throw error
      console.error(error)
      throw new StoreError(500, 'compile_failed')
    }
  }
  const katex = await katexStyles()
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${katex}</style>
<style>:root{--empty-font-size:${fontSize};--empty-line-spacing:${spacing}}${documentCss}</style>
</head>
<body>
${body}
</body>
</html>`
  return { filename: `${title}.html`, type: 'text/html; charset=utf-8', body: Buffer.from(html) }
}
