import type { JSONContent } from '@tiptap/core'
import type { AppSettings, LanguagePack, ParagraphStyle } from './settings.ts'
import type { CompileFormat } from './compileSnapshot.ts'
import type { DocumentRecord, DocumentSummary } from './types.ts'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  })

  if (!response.ok) {
    let message = 'request_failed'
    try {
      const body: unknown = await response.json()
      if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
        message = body.error
      }
    } catch {
      // 保留默认错误文案。
    }
    throw new Error(message)
  }

  return (await response.json()) as T
}

export const api = {
  list: () => request<DocumentSummary[]>('/api/documents'),
  create: () => request<DocumentRecord>('/api/documents', { method: 'POST' }),
  read: (id: string) => request<DocumentRecord>(`/api/documents/${id}`),
  update: (
    id: string,
    body: { title: string; content: JSONContent; formats?: null; styles?: ParagraphStyle[]; emptyLineSpacing?: number },
  ) =>
    request<DocumentRecord>(`/api/documents/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  remove: (id: string) => request<{ ok: true }>(`/api/documents/${id}`, { method: 'DELETE' }),
  settings: () => request<AppSettings>('/api/settings'),
  saveSettings: (settings: AppSettings) =>
    request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  languages: () => request<LanguagePack[]>('/api/languages'),
  saveLanguage: (pack: { code: string; name: string; strings: Record<string, string> }) =>
    request<LanguagePack>(`/api/languages/${encodeURIComponent(pack.code)}`, {
      method: 'PUT',
      body: JSON.stringify(pack),
    }),
  deleteLanguage: (code: string) =>
    request<{ ok: true }>(`/api/languages/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  compile: async (body: {
    format: CompileFormat
    title: string
    body: string
    emptyFontSize: string
    emptyLineSpacing: string
  }) => {
    const response = await fetch('/api/compile', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      let message = 'request_failed'
      try {
        const payload: unknown = await response.json()
        if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') message = payload.error
      } catch {
        // 保留默认错误文案。
      }
      throw new Error(message)
    }
    const blob = await response.blob()
    const extension = body.format === 'pdf' ? 'pdf' : 'html'
    const filename = `${body.title.trim() || 'document'}.${extension}`
    return { blob, filename }
  },
}
