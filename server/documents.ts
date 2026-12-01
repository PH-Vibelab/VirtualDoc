import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export type DocContent = {
  type?: string
  content?: DocContent[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  attrs?: Record<string, unknown>
}

export type DocumentRecord = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  content: DocContent
  formats?: unknown
  styles?: unknown
  emptyLineSpacing?: number
}

export type DocumentSummary = Pick<DocumentRecord, 'id' | 'title' | 'updatedAt'>

const dataDir = path.resolve(
  process.env.VIRTUALDOC_DATA ??
    path.join(process.env.VIRTUALDOC_ROOT ?? path.join(process.cwd(), 'data'), 'documents'),
)
const maxBytes = 1_500_000
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class DocumentError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function emptyContent(): DocContent {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

async function ensureDir() {
  await mkdir(dataDir, { recursive: true })
}

function fileFor(id: string) {
  if (!idPattern.test(id)) throw new DocumentError(400, 'bad_id')
  return path.join(dataDir, `${id}.json`)
}

function isNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  )
}

function normalizeTitle(value: unknown) {
  if (typeof value !== 'string') throw new DocumentError(400, 'bad_title')
  const trimmed = value.trim().slice(0, 120)
  return trimmed || '未命名文档'
}

function normalizeFormats(value: unknown) {
  if (value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DocumentError(400, 'bad_content')
  if (JSON.stringify(value).length > 80_000) throw new DocumentError(400, 'too_large')
  return value
}

const styleIdPattern = /^[a-zA-Z0-9_-]{1,40}$/

function normalizeStyles(value: unknown) {
  if (!Array.isArray(value) || value.length > 24) throw new DocumentError(400, 'bad_content')
  if (!value.length) return []
  if (JSON.stringify(value).length > 200_000) throw new DocumentError(400, 'too_large')
  const seen = new Set<string>()
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new DocumentError(400, 'bad_content')
    const record = item as Record<string, unknown>
    if (typeof record.id !== 'string' || !styleIdPattern.test(record.id) || seen.has(record.id)) {
      throw new DocumentError(400, 'bad_content')
    }
    seen.add(record.id)
    if (typeof record.name !== 'string') throw new DocumentError(400, 'bad_content')
    const name = record.name.trim().slice(0, 40)
    if (!name) throw new DocumentError(400, 'bad_content')
    if (!record.formats || typeof record.formats !== 'object' || Array.isArray(record.formats)) {
      throw new DocumentError(400, 'bad_content')
    }
    return { id: record.id, name, formats: record.formats }
  })
}

function normalizeEmptyLineSpacing(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new DocumentError(400, 'bad_content')
  return Math.min(72, Math.max(0, Math.round(value * 100) / 100))
}

function normalizeContent(value: unknown): DocContent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DocumentError(400, 'bad_content')
  }
  const content = value as DocContent
  if (content.type !== 'doc') throw new DocumentError(400, 'bad_content')
  if (JSON.stringify(content).length > maxBytes) {
    throw new DocumentError(400, 'too_large')
  }
  return content
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  await ensureDir()
  const names = await readdir(dataDir)
  const docs: DocumentSummary[] = []

  for (const name of names) {
    const match = /^([0-9a-f-]{36})\.json$/i.exec(name)
    if (!match) continue
    try {
      const raw = await readFile(path.join(dataDir, name), 'utf8')
      const doc = JSON.parse(raw) as Partial<DocumentRecord>
      if (doc.id === match[1] && typeof doc.title === 'string' && typeof doc.updatedAt === 'string') {
        docs.push({ id: doc.id, title: doc.title, updatedAt: doc.updatedAt })
      }
    } catch {
      // 跳过损坏的文件，避免一篇坏文档挡住整个列表。
    }
  }

  docs.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
  return docs
}

export async function createDocument(): Promise<DocumentRecord> {
  await ensureDir()
  const now = new Date().toISOString()
  const doc: DocumentRecord = {
    id: randomUUID(),
    title: '未命名文档',
    createdAt: now,
    updatedAt: now,
    content: emptyContent(),
  }
  await writeFile(fileFor(doc.id), JSON.stringify(doc, null, 2), 'utf8')
  return doc
}

export async function readDocument(id: string): Promise<DocumentRecord | null> {
  try {
    const raw = await readFile(fileFor(id), 'utf8')
    return JSON.parse(raw) as DocumentRecord
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
}

export async function updateDocument(
  id: string,
  input: { title?: unknown; content?: unknown; formats?: unknown; styles?: unknown; emptyLineSpacing?: unknown },
): Promise<DocumentRecord | null> {
  const existing = await readDocument(id)
  if (!existing) return null
  const doc: DocumentRecord = {
    ...existing,
    title: normalizeTitle(input.title),
    content: normalizeContent(input.content),
    updatedAt: new Date().toISOString(),
  }
  if ('formats' in input) doc.formats = normalizeFormats(input.formats)
  if ('styles' in input) doc.styles = normalizeStyles(input.styles)
  if ('emptyLineSpacing' in input) doc.emptyLineSpacing = normalizeEmptyLineSpacing(input.emptyLineSpacing)
  await writeFile(fileFor(id), JSON.stringify(doc, null, 2), 'utf8')
  return doc
}

export async function deleteDocument(id: string) {
  try {
    await rm(fileFor(id))
    return true
  } catch (error) {
    if (isNotFound(error)) return false
    throw error
  }
}
