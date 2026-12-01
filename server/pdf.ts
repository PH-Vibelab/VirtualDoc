import { createRequire } from 'node:module'
import { open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseHTML } from 'linkedom'

const require = createRequire(import.meta.url)

type PdfDoc = {
  font: (name: string) => PdfDoc
  fontSize: (size: number) => PdfDoc
  fillColor: (color: string) => PdfDoc
  strokeColor: (color: string) => PdfDoc
  lineWidth: (width: number) => PdfDoc
  registerFont: (name: string, src: string, family?: string) => PdfDoc
  widthOfString: (text: string) => number
  text: (text: string, x: number, y: number, options?: Record<string, unknown>) => PdfDoc
  save: () => PdfDoc
  restore: () => PdfDoc
  translate: (x: number, y: number) => PdfDoc
  scale: (x: number, y?: number) => PdfDoc
  transform: (a: number, b: number, c: number, d: number, e: number, f: number) => PdfDoc
  path: (path: string) => PdfDoc
  moveTo: (x: number, y: number) => PdfDoc
  lineTo: (x: number, y: number) => PdfDoc
  closePath: () => PdfDoc
  rect: (x: number, y: number, width: number, height: number) => PdfDoc
  circle: (x: number, y: number, radius: number) => PdfDoc
  fill: (color?: string) => PdfDoc
  stroke: (color?: string) => PdfDoc
  addPage: () => PdfDoc
  end: () => void
  on: (event: string, listener: (value: Buffer) => void) => PdfDoc
  page: { width: number; height: number }
  _font?: { ascender?: number; descender?: number }
}

type Slot = 'regular' | 'bold' | 'italic' | 'boldItalic'

type Face = {
  key: string
  file?: string
  postscript?: string
  standard: string
}

type FontIndex = Map<string, Partial<Record<Slot, Face>>>

type Matrix = [number, number, number, number, number, number]

type Style = {
  families: string[]
  size: number
  line: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  color: string
  link?: string
}

type MathBox = {
  svg: string
  width: number
  ascent: number
  descent: number
  size: number
}

type Piece = {
  text: string
  face: Face
  size: number
  line: number
  color: string
  underline: boolean
  strike: boolean
  link?: string
  oblique: boolean
  width: number
  math?: MathBox
  gapBefore: number
}

type BulletIcon = 'disc' | 'circle' | 'square' | 'dash' | 'diamond' | 'arrow'

type Marker = ({ text: string; face: Face; size: number } | { bullet: BulletIcon; size: number }) & { gutter: number }

function normalizeBulletIcon(value: string | null | undefined): BulletIcon {
  if (value === 'circle' || value === 'square' || value === 'dash' || value === 'diamond' || value === 'arrow') return value
  return 'disc'
}

function paintBulletIcon(doc: PdfDoc, icon: BulletIcon, right: number, baseline: number, size: number) {
  const box = Math.max(2, size * 0.42)
  const left = right - box
  const top = baseline - size * 0.42
  const cx = left + box / 2
  const cy = top + box / 2
  doc.fillColor('#202124')
  doc.strokeColor('#202124')
  if (icon === 'disc') {
    doc.circle(cx, cy, box * 0.32).fill()
    return
  }
  if (icon === 'circle') {
    doc.lineWidth(Math.max(0.6, box * 0.12))
    doc.circle(cx, cy, box * 0.28).stroke()
    return
  }
  if (icon === 'square') {
    doc.rect(cx - box * 0.26, cy - box * 0.26, box * 0.52, box * 0.52).fill()
    return
  }
  if (icon === 'dash') {
    doc.rect(left + box * 0.08, cy - box * 0.08, box * 0.84, box * 0.16).fill()
    return
  }
  if (icon === 'diamond') {
    doc
      .moveTo(cx, cy - box * 0.34)
      .lineTo(cx + box * 0.34, cy)
      .lineTo(cx, cy + box * 0.34)
      .lineTo(cx - box * 0.34, cy)
      .closePath()
      .fill()
    return
  }
  doc
    .moveTo(left + box * 0.22, top + box * 0.12)
    .lineTo(left + box * 0.82, cy)
    .lineTo(left + box * 0.22, top + box * 0.88)
    .closePath()
    .fill()
}

type Dom = {
  nodeType: number
  nodeName: string
  textContent: string | null
  childNodes: ArrayLike<Dom>
  getAttribute: (name: string) => string | null
}

const identity: Matrix = [1, 0, 0, 1, 0, 0]
const standardFace: Record<Slot, string> = {
  regular: 'Helvetica',
  bold: 'Helvetica-Bold',
  italic: 'Helvetica-Oblique',
  boldItalic: 'Helvetica-BoldOblique',
}

let fontIndex: Promise<FontIndex> | null = null
let mathConverter: Promise<(latex: string, display: boolean) => string> | null = null

function lengthPt(value: string | null | undefined, fallback: number) {
  if (!value) return fallback
  const match = /^(-?\d+(?:\.\d+)?)(pt|px)?$/i.exec(value.trim())
  if (!match) return fallback
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return fallback
  return match[2]?.toLowerCase() === 'px' ? amount * 0.75 : amount
}

function linePt(value: string, size: number, fallback: number) {
  const match = /^(-?\d+(?:\.\d+)?)(pt|px|%)?$/i.exec(value.trim())
  if (!match) return fallback
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return fallback
  if (!match[2]) return amount * size
  if (match[2] === '%') return (amount / 100) * size
  return match[2].toLowerCase() === 'px' ? amount * 0.75 : amount
}

function declarations(style: string | null) {
  const result = new Map<string, string>()
  if (!style) return result
  for (const part of style.split(';')) {
    const index = part.indexOf(':')
    if (index <= 0) continue
    result.set(part.slice(0, index).trim().toLowerCase(), part.slice(index + 1).trim())
  }
  return result
}

function familyList(value: string) {
  const names: string[] = []
  let current = ''
  let quote = ''
  for (const char of value) {
    if (quote) {
      if (char === quote) quote = ''
      else current += char
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === ',') {
      const name = current.trim()
      if (name) names.push(name)
      current = ''
      continue
    }
    current += char
  }
  const last = current.trim()
  if (last) names.push(last)
  return names
}

function classes(node: Dom) {
  return new Set((node.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
}

function tag(node: Dom) {
  return node.nodeName.toLowerCase()
}

function children(node: Dom) {
  return Array.from(node.childNodes)
}

function elements(node: Dom) {
  return children(node).filter((child) => child.nodeType === 1)
}

function fontRoots() {
  const home = homedir()
  const roots = [
    process.env.WINDIR && path.join(process.env.WINDIR, 'Fonts'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'),
    path.join(home, 'Library', 'Fonts'),
    '/Library/Fonts',
    '/System/Library/Fonts',
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    path.join(home, '.local', 'share', 'fonts'),
    path.join(home, '.fonts'),
  ]
  return roots.filter((item): item is string => Boolean(item))
}

function entryPath(root: string, entry: { name: string; parentPath?: string }) {
  if (entry.parentPath) return path.join(entry.parentPath, entry.name)
  return path.isAbsolute(entry.name) ? entry.name : path.join(root, entry.name)
}

async function readExact(handle: Awaited<ReturnType<typeof open>>, start: number, length: number) {
  const buf = Buffer.alloc(length)
  const { bytesRead } = await handle.read(buf, 0, length, start)
  return bytesRead === length ? buf : null
}

function utf16be(buf: Buffer) {
  const swapped = Buffer.alloc(buf.length - (buf.length % 2))
  for (let index = 0; index + 1 < buf.length; index += 2) {
    swapped[index] = buf[index + 1]
    swapped[index + 1] = buf[index]
  }
  return swapped.toString('utf16le').replace(/\u0000/g, '').trim()
}

function nameText(platform: number, buf: Buffer) {
  if (platform === 3 || platform === 0) return utf16be(buf)
  return buf.toString('latin1').trim()
}

async function namesAt(handle: Awaited<ReturnType<typeof open>>, offset: number) {
  const header = await readExact(handle, offset, 12)
  if (!header) return null
  const tables = header.readUInt16BE(4)
  if (tables < 1 || tables > 128) return null
  const directory = await readExact(handle, offset + 12, tables * 16)
  if (!directory) return null
  let nameOffset = -1
  let nameLength = 0
  for (let index = 0; index < tables; index += 1) {
    const at = index * 16
    if (directory.toString('latin1', at, at + 4) !== 'name') continue
    nameOffset = directory.readUInt32BE(at + 8)
    nameLength = directory.readUInt32BE(at + 12)
  }
  if (nameOffset < 0 || nameLength < 6 || nameLength > 1_000_000) return null
  const table = await readExact(handle, nameOffset, nameLength)
  if (!table) return null
  const count = table.readUInt16BE(2)
  const stringOffset = table.readUInt16BE(4)
  const records: { platform: number; id: number; value: string }[] = []
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 12
    if (at + 12 > table.length) break
    const platform = table.readUInt16BE(at)
    const id = table.readUInt16BE(at + 6)
    const length = table.readUInt16BE(at + 8)
    const start = stringOffset + table.readUInt16BE(at + 10)
    if (![1, 2, 6, 16, 17].includes(id) || start < 0 || start + length > table.length) continue
    const value = nameText(platform, table.subarray(start, start + length))
    if (value) records.push({ platform, id, value })
  }
  return records
}

function values(records: { platform: number; id: number; value: string }[], id: number) {
  const preferred = records.filter((record) => record.id === id && (record.platform === 3 || record.platform === 0))
  const list = preferred.length ? preferred : records.filter((record) => record.id === id)
  return [...new Set(list.map((record) => record.value))]
}

function slotOf(subfamily: string): Slot | null {
  const name = subfamily.toLowerCase().replace(/[\s_-]+/g, '')
  if (['regular', 'normal', 'roman', 'book', 'medium', 'plain', 'upright'].includes(name)) return 'regular'
  if (['bold', 'boldmt'].includes(name)) return 'bold'
  if (['italic', 'oblique', 'italicmt'].includes(name)) return 'italic'
  if (['bolditalic', 'boldoblique', 'boldit', 'bolditalicmt'].includes(name)) return 'boldItalic'
  return null
}

async function facesIn(file: string) {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(file, 'r')
    const marker = await readExact(handle, 0, 12)
    if (!marker) return []
    const offsets: number[] = []
    if (marker.toString('latin1', 0, 4) === 'ttcf') {
      const countBuf = await readExact(handle, 8, 4)
      const count = countBuf?.readUInt32BE(0) ?? 0
      if (count < 1 || count > 64) return []
      const table = await readExact(handle, 12, count * 4)
      if (!table) return []
      for (let index = 0; index < count; index += 1) offsets.push(table.readUInt32BE(index * 4))
    } else offsets.push(0)
    const faces: { families: string[]; slot: Slot; postscript?: string; collection: boolean }[] = []
    for (const offset of offsets) {
      const records = await namesAt(handle, offset)
      if (!records) continue
      const sub = values(records, 17)[0] ?? values(records, 2)[0] ?? 'Regular'
      const slot = slotOf(sub)
      const families = slot ? [...values(records, 16), ...values(records, 1)] : values(records, 1)
      const postscript = values(records, 6)[0]
      if (!families.length) continue
      if (offsets.length > 1 && !postscript) continue
      faces.push({ families, slot: slot ?? 'regular', postscript, collection: offsets.length > 1 })
    }
    return faces
  } catch {
    return []
  } finally {
    await handle?.close()
  }
}

async function loadFonts() {
  const index: FontIndex = new Map()
  const files: string[] = []
  for (const root of fontRoots()) {
    try {
      const entries = await readdir(root, { recursive: true, withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isFile() || !/\.(ttf|otf|ttc|otc)$/i.test(entry.name)) continue
        files.push(entryPath(root, entry))
        if (files.length >= 4000) break
      }
    } catch {
      // 字体目录不存在时继续找下一处。
    }
    if (files.length >= 4000) break
  }
  for (const file of files) {
    for (const face of await facesIn(file)) {
      const stored: Face = {
        key: `${file}\0${face.postscript ?? ''}`,
        file,
        postscript: face.collection ? face.postscript : undefined,
        standard: standardFace[face.slot],
      }
      for (const family of face.families) {
        const key = family.toLowerCase()
        const group = index.get(key) ?? {}
        group[face.slot] ??= stored
        index.set(key, group)
      }
    }
  }
  return index
}

function fonts() {
  fontIndex ??= loadFonts()
  return fontIndex
}

function expand(name: string) {
  const key = name.toLowerCase()
  const aliases: Record<string, string[]> = {
    仿宋: ['FangSong', 'STFangsong'],
    fangsong: ['仿宋', 'STFangsong'],
    宋体: ['SimSun', 'NSimSun'],
    simsun: ['宋体'],
    黑体: ['SimHei'],
    楷体: ['KaiTi', 'STKaiti'],
    微软雅黑: ['Microsoft YaHei'],
    'microsoft yahei': ['微软雅黑'],
    serif: ['Times New Roman', 'SimSun'],
    'sans-serif': ['Arial', 'Microsoft YaHei'],
    monospace: ['Consolas', 'Courier New'],
  }
  return [name, ...(aliases[key] ?? [])]
}

function lookup(index: FontIndex, names: string[], slot: Slot) {
  const queue = names.flatMap((name) => expand(name))
  const han = names.some((name) => /\p{Script=Han}/u.test(name))
  queue.push(...(han ? ['SimSun', 'Microsoft YaHei', 'Noto Sans CJK SC'] : ['Arial', 'Times New Roman']))
  const seen = new Set<string>()
  const fallback = () => ({ face: { key: standardFace[slot], standard: standardFace[slot] } satisfies Face, slot })
  for (const name of queue) {
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const group = index.get(key)
    if (!group) continue
    if (group[slot]) return { face: group[slot], slot }
    if (slot === 'boldItalic' && (group.bold || group.italic)) return { face: (group.bold ?? group.italic) as Face, slot: group.bold ? 'bold' as const : 'italic' as const }
    if (group.regular) return { face: group.regular, slot: 'regular' as const }
  }
  return fallback()
}

function useFont(doc: PdfDoc, face: Face, size: number, registered: Set<string>) {
  try {
    if (face.file) {
      if (!registered.has(face.key)) {
        doc.registerFont(face.key, face.file, face.postscript)
        registered.add(face.key)
      }
      doc.font(face.key).fontSize(size)
      return
    }
  } catch {
    // 这个字体文件读不出来时退回内置字体。
  }
  doc.font(face.standard).fontSize(size)
}

function metrics(doc: PdfDoc) {
  const ascender = doc._font?.ascender ?? 800
  const descender = doc._font?.descender ?? -200
  return { ascender: ascender / 1000, descender: Math.abs(descender) / 1000 }
}

function mathEngine() {
  mathConverter ??= (async () => {
    const dictionary = require('mathjax-full/js/core/MmlTree/OperatorDictionary.js') as {
      getRange: (text: string) => unknown
    }
    const original = dictionary.getRange
    dictionary.getRange = (text: string) => original(text) ?? [0, 0, 0, 'mo']
    const { mathjax } = require('mathjax-full/js/mathjax.js') as {
      mathjax: { document: (source: string, options: unknown) => { convert: (latex: string, options: { display: boolean }) => unknown } }
    }
    const { TeX } = require('mathjax-full/js/input/tex.js') as { TeX: new (options: { packages: string[] }) => unknown }
    const { SVG } = require('mathjax-full/js/output/svg.js') as { SVG: new (options: { fontCache: string }) => unknown }
    const { liteAdaptor } = require('mathjax-full/js/adaptors/liteAdaptor.js') as {
      liteAdaptor: () => { outerHTML: (node: unknown) => string }
    }
    const { RegisterHTMLHandler } = require('mathjax-full/js/handlers/html.js') as {
      RegisterHTMLHandler: (adaptor: unknown) => void
    }
    require('mathjax-full/js/input/tex/ams/AmsConfiguration.js')
    require('mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js')
    require('mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js')
    const adaptor = liteAdaptor()
    RegisterHTMLHandler(adaptor)
    const document = mathjax.document('', {
      InputJax: new TeX({ packages: ['base', 'ams', 'newcommand', 'boldsymbol'] }),
      OutputJax: new SVG({ fontCache: 'local' }),
    })
    return (latex: string, display: boolean) => adaptor.outerHTML(document.convert(latex, { display }))
  })()
  return mathConverter
}

function viewBoxOf(svg: Dom) {
  const parts = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (parts.length !== 4 || parts.some((item) => !Number.isFinite(item))) return [0, -800, 1000, 1000]
  return parts
}

function matrixOf(value: string | null): Matrix {
  let current = identity
  if (!value) return current
  for (const match of value.matchAll(/(matrix|translate|scale|rotate)\(([^)]*)\)/g)) {
    const numbers = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    let next = identity
    if (match[1] === 'matrix' && numbers.length === 6) next = numbers as Matrix
    if (match[1] === 'translate') next = [1, 0, 0, 1, numbers[0] || 0, numbers[1] || 0]
    if (match[1] === 'scale') next = [numbers[0] || 1, 0, 0, numbers.length > 1 ? numbers[1] : numbers[0] || 1, 0, 0]
    if (match[1] === 'rotate') {
      const angle = ((numbers[0] || 0) * Math.PI) / 180
      next = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]
    }
    current = [
      current[0] * next[0] + current[2] * next[1],
      current[1] * next[0] + current[3] * next[1],
      current[0] * next[2] + current[2] * next[3],
      current[1] * next[2] + current[3] * next[3],
      current[0] * next[4] + current[2] * next[5] + current[4],
      current[1] * next[4] + current[3] * next[5] + current[5],
    ]
  }
  return current
}

function multiply(left: Matrix, right: Matrix): Matrix {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ]
}

function paintSvg(doc: PdfDoc, svg: string, x: number, baseline: number, size: number, color: string) {
  const { document } = parseHTML(svg)
  const root = document.querySelector('svg') as Dom | null
  if (!root) return
  const paths = new Map<string, string>()
  for (const node of Array.from(document.querySelectorAll('path')) as unknown as Dom[]) {
    const id = node.getAttribute('id')
    const data = node.getAttribute('d')
    if (id && data) paths.set(id, data)
  }
  const [minX, , ,] = viewBoxOf(root)
  const scale = size / 1000
  doc.save()
  doc.translate(x - minX * scale, baseline)
  doc.scale(scale, scale)
  doc.fillColor(color)
  const draw = (node: Dom, matrix: Matrix) => {
    const name = tag(node)
    if (name === 'defs') return
    const next = multiply(matrix, matrixOf(node.getAttribute('transform')))
    if (name === 'use') {
      const href = node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? ''
      const data = paths.get(href.replace(/^#/, ''))
      if (!data) return
      const placed = multiply(next, [1, 0, 0, 1, Number(node.getAttribute('x')) || 0, Number(node.getAttribute('y')) || 0])
      doc.save()
      doc.transform(...placed)
      doc.path(data).fill()
      doc.restore()
      return
    }
    if (name === 'rect') {
      const width = Number(node.getAttribute('width'))
      const height = Number(node.getAttribute('height'))
      if (!(width > 0) || !(height > 0)) return
      doc.save()
      doc.transform(...next)
      doc.rect(Number(node.getAttribute('x')) || 0, Number(node.getAttribute('y')) || 0, width, height).fill()
      doc.restore()
      return
    }
    for (const child of elements(node)) draw(child, next)
  }
  draw(root, identity)
  doc.restore()
}

function createDocument(title: string) {
  const PDFDocument = require('pdfkit') as new (options: unknown) => PdfDoc
  return new PDFDocument({
    size: 'letter',
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    info: { Title: title },
  })
}

function isBreak(char: string) {
  return /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(char) || (char.codePointAt(0) ?? 0) >= 0xff00
}

function tokens(text: string) {
  const parts: string[] = []
  let word = ''
  const flush = () => {
    if (!word) return
    parts.push(word)
    word = ''
  }
  for (const char of text.replace(/[\u200b\ufeff]/g, '')) {
    if (char === '\n' || char === ' ' || char === '\t') {
      flush()
      parts.push(char === '\t' ? ' ' : char)
      continue
    }
    if (isBreak(char)) {
      flush()
      parts.push(char)
      continue
    }
    word += char
  }
  flush()
  return parts
}

export async function renderPdf(input: { title: string; html: string; fontSize: string; spacing: string }) {
  const index = await fonts()
  const size = lengthPt(input.fontSize, 11)
  const spacing = lengthPt(input.spacing, 6)
  const base: Style = {
    families: ['Arial', 'Microsoft YaHei', 'sans-serif'],
    size,
    line: size + spacing,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: '#202124',
  }
  const doc = createDocument(input.title)
  const registered = new Set<string>()
  const chunks: Buffer[] = []
  doc.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', () => reject(new Error('compile_failed')))
  })
  const marginX = 54
  const marginTop = 54
  const marginBottom = 72
  const pageWidth = doc.page.width
  const pageBottom = doc.page.height - marginBottom
  let y = marginTop
  const engine = await mathEngine().catch(() => null)

  const ensure = (height: number) => {
    if (y > marginTop && y + height > pageBottom) {
      doc.addPage()
      y = marginTop
    }
  }

  const measure = (face: Face, fontSize: number, text: string) => {
    useFont(doc, face, fontSize, registered)
    return doc.widthOfString(text)
  }

  const styled = (style: Style, node: Dom): Style => {
    const next: Style = { ...style, families: [...style.families] }
    const decl = declarations(node.getAttribute('style'))
    const gap = Math.max(0, style.line - style.size)
    if (decl.has('font-family')) next.families = familyList(decl.get('font-family') ?? '')
    if (decl.has('font-size')) next.size = lengthPt(decl.get('font-size'), next.size)
    if (decl.has('line-height')) next.line = linePt(decl.get('line-height') ?? '', next.size, next.line)
    else if (decl.has('font-size')) next.line = next.size + gap
    const weight = decl.get('font-weight') ?? ''
    if (weight === 'bold' || Number(weight) >= 600) next.bold = true
    const slant = decl.get('font-style') ?? ''
    if (slant === 'italic' || slant === 'oblique') next.italic = true
    const decoration = decl.get('text-decoration') ?? ''
    if (decoration.includes('underline')) next.underline = true
    if (decoration.includes('line-through')) next.strike = true
    const color = decl.get('color')
    if (color && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(color)) next.color = color
    const name = tag(node)
    if (name === 'strong' || name === 'b') next.bold = true
    if (name === 'em' || name === 'i') next.italic = true
    if (name === 'u') next.underline = true
    if (name === 's' || name === 'del') next.strike = true
    if (name === 'code') next.families = ['Consolas', 'Courier New', 'monospace']
    if (name === 'a') {
      const href = node.getAttribute('href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) {
        next.link = href
        next.underline = true
        next.color = '#3c4043'
      }
    }
    return next
  }

  const mathBox = async (latex: string, display: boolean, fontSize: number): Promise<MathBox | null> => {
    if (!engine || !latex.trim()) return null
    try {
      const svg = engine(latex, display)
      const { document } = parseHTML(svg)
      const root = document.querySelector('svg') as Dom | null
      if (!root) return null
      const [, minY, width, height] = viewBoxOf(root)
      const scale = fontSize / 1000
      return {
        svg,
        width: Math.max(0, width) * scale,
        ascent: Math.max(0, -minY) * scale,
        descent: Math.max(0, minY + height) * scale,
        size: fontSize,
      }
    } catch {
      return null
    }
  }

  const pieceFor = (style: Style, text: string, math?: MathBox, gapBefore = 0, gapAfter = 0): Piece => {
    const wanted: Slot = style.bold && style.italic ? 'boldItalic' : style.bold ? 'bold' : style.italic ? 'italic' : 'regular'
    const found = lookup(index, style.families, wanted)
    const face = found.face
    const oblique = style.italic && found.slot !== 'italic' && found.slot !== 'boldItalic'
    const width = math ? gapBefore + math.width + gapAfter : measure(face, style.size, text)
    return {
      text,
      face,
      size: style.size,
      line: style.line,
      color: style.color,
      underline: style.underline,
      strike: style.strike,
      link: style.link,
      oblique,
      width,
      math,
      gapBefore,
    }
  }

  const collect = (node: Dom, style: Style, output: Array<Piece | 'break' | Dom>) => {
    for (const child of children(node)) {
      if (child.nodeType === 3) {
        const text = (child.textContent ?? '').replace(/[\u200b\ufeff]/g, '')
        if (text) output.push(pieceFor(style, text))
        continue
      }
      if (child.nodeType !== 1) continue
      const name = tag(child)
      if (name === 'script' || name === 'style') continue
      const kind = classes(child)
      if (name === 'br') {
        if (!kind.has('ProseMirror-trailingBreak') && !kind.has('ProseMirror-separator')) output.push('break')
        continue
      }
      if (kind.has('math-inline') || kind.has('math-block')) {
        output.push(child)
        continue
      }
      collect(child, styled(style, child), output)
    }
  }

  const layoutPieces = async (source: Array<Piece | 'break' | Dom>, style: Style, maxWidth: number) => {
    const prepared: Array<Piece | 'break'> = []
    for (const item of source) {
      if (item === 'break' || !('nodeType' in item)) {
        prepared.push(item)
        continue
      }
      const local = styled(style, item)
      const latex = item.getAttribute('data-latex') ?? ''
      const gap = local.size * 0.3
      const before = classes(item).has('math-gap-before') ? gap : 0
      const after = classes(item).has('math-gap-after') ? gap : 0
      let box = await mathBox(latex, classes(item).has('math-block'), local.size)
      if (box && box.width + before + after > maxWidth) {
        const fit = maxWidth / Math.max(box.width + before + after, 1)
        box = { ...box, width: box.width * fit, ascent: box.ascent * fit, descent: box.descent * fit, size: box.size * fit }
      }
      prepared.push(box ? pieceFor(local, '', box, before, after) : pieceFor({ ...local, families: ['Consolas', 'monospace'], color: '#c5221f' }, latex.trim() || 'LaTeX'))
    }
    const lines: Piece[][] = []
    let line: Piece[] = []
    let used = 0
    const commit = () => {
      lines.push(line)
      line = []
      used = 0
    }
    const place = (part: Piece) => {
      if (part.width > maxWidth && !part.math && part.text.length > 1) {
        for (const char of part.text) place({ ...part, text: char, width: measure(part.face, part.size, char) })
        return
      }
      const wrap = used > 0 && used + part.width > maxWidth + 0.1
      if (wrap && part.text === ' ') {
        commit()
        return
      }
      if (wrap) commit()
      line.push(part)
      used += part.width
    }
    for (const item of prepared) {
      if (item === 'break') {
        commit()
        continue
      }
      if (item.math) {
        place(item)
        continue
      }
      for (const token of tokens(item.text)) {
        if (token === '\n') {
          commit()
          continue
        }
        place({ ...item, text: token, width: measure(item.face, item.size, token) })
      }
    }
    if (line.length || lines.length === 0) lines.push(line)
    return lines
  }

  const drawLines = (lines: Piece[][], x: number, width: number, align: 'left' | 'center' | 'right' | 'justify', marker: Marker | null) => {
    lines.forEach((line, index) => {
      let ascent = 0
      let descent = 0
      let lineHeight = base.line
      for (const part of line) {
        if (part.math) {
          ascent = Math.max(ascent, part.math.ascent)
          descent = Math.max(descent, part.math.descent)
        } else if (part.text) {
          useFont(doc, part.face, part.size, registered)
          const box = metrics(doc)
          ascent = Math.max(ascent, box.ascender * part.size)
          descent = Math.max(descent, box.descender * part.size)
        }
        lineHeight = Math.max(lineHeight, part.line)
      }
      if (!line.length) {
        ascent = base.size * 0.8
        descent = base.size * 0.2
      }
      const natural = Math.max(1, ascent + descent)
      lineHeight = Math.max(lineHeight, natural)
      ensure(lineHeight)
      const baseline = y + (lineHeight - natural) / 2 + ascent
      const content = line.reduce((sum, part) => sum + part.width, 0)
      let start = x
      const spare = width - content
      if (align === 'center') start += Math.max(0, spare) / 2
      if (align === 'right') start += Math.max(0, spare)
      const last = index === lines.length - 1
      const spaces = line.filter((part) => part.text === ' ').length
      const justify = align === 'justify' && !last && spaces > 0 && spare > 0 ? spare / spaces : 0
      if (marker && index === 0) {
        const gap = Math.max(2, marker.size * 0.2)
        if ('bullet' in marker) {
          paintBulletIcon(doc, marker.bullet, x - gap, baseline, marker.size)
        } else {
          const markerWidth = measure(marker.face, marker.size, marker.text)
          useFont(doc, marker.face, marker.size, registered)
          doc.fillColor('#202124')
          doc.text(marker.text, x - gap - markerWidth, baseline, { lineBreak: false, baseline: 'alphabetic' })
        }
      }
      let cursor = start
      for (const part of line) {
        const extra = part.text === ' ' ? justify : 0
        if (part.math) {
          paintSvg(doc, part.math.svg, cursor + part.gapBefore, baseline, part.math.size, part.color)
        } else if (part.text && part.text !== '\n') {
          useFont(doc, part.face, part.size, registered)
          doc.fillColor(part.color)
          doc.text(part.text, cursor, baseline, {
            lineBreak: false,
            baseline: 'alphabetic',
            underline: part.underline,
            strike: part.strike,
            link: part.link,
            oblique: part.oblique ? 12 : false,
          })
        }
        cursor += part.width + extra
      }
      y += lineHeight
    })
  }

  const blockAlign = (node: Dom) => {
    const value = declarations(node.getAttribute('style')).get('text-align')
    if (value === 'center' || value === 'right' || value === 'justify') return value
    return 'left' as const
  }

  const drawParagraph = async (node: Dom, style: Style, x: number, width: number, marker: Marker | null) => {
    const local = styled(style, node)
    if (tag(node) === 'pre' || tag(node) === 'code') local.families = ['Consolas', 'Courier New', 'monospace']
    const collected: Array<Piece | 'break' | Dom> = []
    collect(node, local, collected)
    drawLines(await layoutPieces(collected, local, width), x, width, blockAlign(node), marker)
  }

  const drawMathBlock = async (node: Dom, style: Style, x: number, width: number) => {
    const local = styled(style, node)
    const spacingPt = lengthPt(declarations(node.getAttribute('style')).get('--math-line-spacing'), spacing)
    const margin = Math.max(3, spacingPt / 2)
    const latex = node.getAttribute('data-latex') ?? ''
    const box = await mathBox(latex, true, local.size)
    if (!box) {
      const failed = pieceFor({ ...local, families: ['Consolas', 'monospace'], color: '#c5221f' }, latex.trim() || 'LaTeX')
      drawLines([[failed]], x, width, 'center', null)
      return
    }
    let drawn = box
    const limit = pageBottom - marginTop
    if (drawn.width > width || drawn.ascent + drawn.descent > limit) {
      const fit = Math.min(width / Math.max(drawn.width, 1), limit / Math.max(drawn.ascent + drawn.descent, 1))
      drawn = { ...drawn, width: drawn.width * fit, ascent: drawn.ascent * fit, descent: drawn.descent * fit, size: drawn.size * fit }
    }
    const height = drawn.ascent + drawn.descent + margin * 2
    ensure(height)
    y += margin
    paintSvg(doc, drawn.svg, x + Math.max(0, (width - drawn.width) / 2), y + drawn.ascent, drawn.size, '#202124')
    y += drawn.ascent + drawn.descent + margin
  }

  const drawBlocks = async (nodes: Dom[], style: Style, x: number, width: number, marker: Marker | null): Promise<void> => {
    let pending = marker
    for (const node of nodes) {
      const name = tag(node)
      const kind = classes(node)
      if (name === 'ul' || name === 'ol') {
        await drawList(node, style, x, width)
      } else if (kind.has('math-block')) {
        await drawMathBlock(node, style, x, width)
      } else if (name === 'blockquote') {
        await drawBlocks(elements(node), style, x + 18, width - 18, pending)
      } else if (name === 'hr') {
        ensure(12)
        y += 6
        doc.save()
        doc.translate(x, y)
        doc.rect(0, 0, width, 0.6).fill('#dadce0')
        doc.restore()
        y += 6
      } else if (name === 'div' && !kind.has('math-inline')) {
        await drawBlocks(elements(node), style, x, width, pending)
      } else {
        await drawParagraph(node, style, x, width, pending)
      }
      pending = null
    }
  }

  const drawList = async (node: Dom, style: Style, x: number, width: number) => {
    const ordered = tag(node) === 'ol'
    let number = Number(node.getAttribute('start') ?? '1')
    if (!Number.isFinite(number)) number = 1
    for (const item of elements(node).filter((child) => tag(child) === 'li')) {
      const visible = (child: Dom): boolean =>
        Boolean((child.textContent ?? '').trim()) ||
        Boolean(child.getAttribute('data-latex')) ||
        classes(child).has('math-inline') ||
        classes(child).has('math-block') ||
        elements(child).some(visible)
      if (!visible(item)) {
        drawLines([[]], x, width, 'left', null)
        continue
      }
      const decl = declarations(item.getAttribute('style'))
      const markerSize = lengthPt(decl.get('--marker-size'), style.size)
      const gutter = Math.max(markerSize, lengthPt(decl.get('--marker-gutter'), markerSize * 2))
      const markerFamily = decl.get('--marker-family')
      const markerFace = lookup(index, markerFamily ? familyList(markerFamily) : style.families, 'regular').face
      const body = elements(item)
      const marker: Marker = ordered
        ? { text: `${number}.`, face: markerFace, size: markerSize, gutter }
        : { bullet: normalizeBulletIcon(decl.get('--marker-bullet')), size: markerSize, gutter }
      number += 1
      await drawBlocks(body, styled(style, item), x + gutter, Math.max(1, width - gutter), marker)
    }
    y += 6
  }

  const { document } = parseHTML(`<!DOCTYPE html><body>${input.html}</body>`)
  const root = (document.querySelector('.doc-body') as Dom | null) ?? (document.body as unknown as Dom)
  await drawBlocks(elements(root), base, marginX, pageWidth - marginX * 2, null)
  doc.end()
  return done
}
