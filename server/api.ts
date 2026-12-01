import type { IncomingMessage, ServerResponse } from 'node:http'
import { compileDocument, type CompileFormat } from './compile.js'
import {
  DocumentError,
  createDocument,
  deleteDocument,
  listDocuments,
  readDocument,
  updateDocument,
} from './documents.js'
import { StoreError, deleteLanguage, listLanguages, readSettings, saveLanguage, saveSettings } from './local.js'

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage, max: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += buffer.length
    if (size > max) throw new StoreError(413, 'too_large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function parseJson(raw: string) {
  try {
    return raw ? (JSON.parse(raw) as unknown) : {}
  } catch {
    throw new StoreError(400, 'invalid_json')
  }
}

async function handleDocuments(req: IncomingMessage, res: ServerResponse, parts: string[]) {
  if (parts.length === 2 && req.method === 'GET') {
    send(res, 200, await listDocuments())
    return
  }
  if (parts.length === 2 && req.method === 'POST') {
    send(res, 201, await createDocument())
    return
  }
  if (parts.length === 3 && parts[2] && req.method === 'GET') {
    const doc = await readDocument(parts[2])
    send(res, doc ? 200 : 404, doc ?? { error: 'not_found' })
    return
  }
  if (parts.length === 3 && parts[2] && req.method === 'PUT') {
    const parsed = parseJson(await readBody(req, 1_600_000))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      send(res, 400, { error: 'bad_content' })
      return
    }
    const doc = await updateDocument(parts[2], parsed as { title?: unknown; content?: unknown })
    send(res, doc ? 200 : 404, doc ?? { error: 'not_found' })
    return
  }
  if (parts.length === 3 && parts[2] && req.method === 'DELETE') {
    const removed = await deleteDocument(parts[2])
    send(res, removed ? 200 : 404, removed ? { ok: true } : { error: 'not_found' })
    return
  }
  send(res, 405, { error: 'unsupported' })
}

function sendBytes(res: ServerResponse, type: string, filename: string, body: Buffer) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'document'
  res.statusCode = 200
  res.setHeader('content-type', type)
  res.setHeader('content-disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  res.setHeader('content-length', body.length)
  res.end(body)
}

async function handleCompile(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') {
    send(res, 405, { error: 'unsupported' })
    return
  }
  const parsed = parseJson(await readBody(req, 6_000_000))
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new StoreError(400, 'bad_content')
  const record = parsed as { format?: unknown; title?: unknown; body?: unknown; emptyFontSize?: unknown; emptyLineSpacing?: unknown }
  const format: CompileFormat | null = record.format === 'pdf' || record.format === 'html' ? record.format : null
  if (!format || typeof record.body !== 'string' || !record.body.trim()) throw new StoreError(400, 'bad_content')
  const title = typeof record.title === 'string' ? record.title : 'document'
  const result = await compileDocument({
    format,
    title,
    body: record.body,
    emptyFontSize: record.emptyFontSize,
    emptyLineSpacing: record.emptyLineSpacing,
  })
  sendBytes(res, result.type, result.filename, result.body)
}

export async function handleApi(req: IncomingMessage, res: ServerResponse) {
  let pathname = '/'
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
  } catch {
    send(res, 400, { error: 'invalid_json' })
    return true
  }
  pathname = pathname.replace(/\/$/, '') || '/'
  if (!pathname.startsWith('/api/')) return false
  const parts = pathname.split('/').filter(Boolean)

  try {
    if (parts[1] === 'settings' && parts.length === 2 && req.method === 'GET') {
      send(res, 200, await readSettings())
      return true
    }
    if (parts[1] === 'settings' && parts.length === 2 && req.method === 'PUT') {
      send(res, 200, await saveSettings(parseJson(await readBody(req, 200_000))))
      return true
    }
    if (parts[1] === 'languages' && parts.length === 2 && req.method === 'GET') {
      send(res, 200, await listLanguages())
      return true
    }
    if (parts[1] === 'languages' && parts.length === 3 && parts[2] && req.method === 'PUT') {
      send(res, 200, await saveLanguage(parts[2], parseJson(await readBody(req, 200_000))))
      return true
    }
    if (parts[1] === 'languages' && parts.length === 3 && parts[2] && req.method === 'DELETE') {
      await deleteLanguage(parts[2])
      send(res, 200, { ok: true })
      return true
    }
    if (parts[1] === 'compile' && parts.length === 2) {
      await handleCompile(req, res)
      return true
    }
    if (parts[1] === 'documents') {
      await handleDocuments(req, res, parts)
      return true
    }
    send(res, parts[1] === 'settings' || parts[1] === 'languages' || parts[1] === 'documents' || parts[1] === 'compile' ? 405 : 404, {
      error: parts[1] === 'settings' || parts[1] === 'languages' || parts[1] === 'documents' || parts[1] === 'compile' ? 'unsupported' : 'not_found',
    })
    return true
  } catch (error) {
    if (error instanceof DocumentError || error instanceof StoreError) {
      send(res, error.status, { error: error.message })
      return true
    }
    send(res, 500, { error: 'save_failed' })
    return true
  }
}
