import type { JSONContent } from '@tiptap/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { DocEditor } from './components/DocEditor.tsx'
import { Home } from './components/Home.tsx'
import { SettingsDialog } from './components/SettingsDialog.tsx'
import { presentDocument } from './docStyle.ts'
import { useI18n } from './i18n.tsx'
import { clampLineSpacing, type ParagraphStyle } from './settings.ts'
import type { DocumentRecord, DocumentSummary, SaveState } from './types.ts'

type SavePayload = {
  id: string
  title: string
  content: JSONContent
  styles: ParagraphStyle[]
  emptyLineSpacing: number
}

export default function App() {
  const { t, settingsOpen, closeSettings } = useI18n()
  const [docs, setDocs] = useState<DocumentSummary[]>([])
  const [current, setCurrent] = useState<DocumentRecord | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const currentRef = useRef<DocumentRecord | null>(null)
  const dirtyRef = useRef<SavePayload | null>(null)
  const timerRef = useRef<number | null>(null)
  const tailRef = useRef<Promise<void>>(Promise.resolve())

  const applySaved = useCallback((payload: SavePayload, updatedAt: string) => {
    const pendingTitle = dirtyRef.current?.id === payload.id ? dirtyRef.current.title : payload.title
    const title = pendingTitle.trim() || '未命名文档'
    setDocs((list) =>
      list
        .map((item) => (item.id === payload.id ? { ...item, title, updatedAt } : item))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    )
    if (currentRef.current?.id === payload.id) {
      currentRef.current = { ...currentRef.current, updatedAt }
    }
    setCurrent((doc) => (doc && doc.id === payload.id ? { ...doc, updatedAt } : doc))
  }, [])

  const runSave = useCallback(async () => {
    if (!dirtyRef.current) return
    setSaveState('saving')
    while (dirtyRef.current) {
      const payload = dirtyRef.current
      dirtyRef.current = null
      try {
        const saved = await api.update(payload.id, {
          title: payload.title,
          content: payload.content,
          formats: null,
          styles: payload.styles,
          emptyLineSpacing: payload.emptyLineSpacing,
        })
        applySaved(payload, saved.updatedAt)
      } catch (err) {
        if (!dirtyRef.current) dirtyRef.current = payload
        setSaveState('error')
        setError(err instanceof Error ? err.message : 'save_failed')
        return
      }
    }
    setSaveState('saved')
    setError(null)
  }, [applySaved])

  const flush = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const next = tailRef.current.then(runSave, runSave)
    tailRef.current = next.then(
      () => undefined,
      () => undefined,
    )
    await next
  }, [runSave])

  const queueSave = useCallback(
    (payload: SavePayload) => {
      dirtyRef.current = payload
      setSaveState('saving')
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        void flush()
      }, 400)
    },
    [flush],
  )

  useEffect(() => {
    let cancelled = false
    api
      .list()
      .then((list) => {
        if (cancelled) return
        setDocs(list)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'read_failed')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void flush()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flush])

  useEffect(() => {
    const onLeave = () => {
      const payload = dirtyRef.current
      if (!payload) return
      dirtyRef.current = null
      void fetch(`/api/documents/${payload.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: payload.title,
          content: payload.content,
          formats: null,
          styles: payload.styles,
          emptyLineSpacing: payload.emptyLineSpacing,
        }),
        keepalive: true,
      })
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [])

  function adopt(doc: DocumentRecord) {
    const presented = presentDocument(doc.content, doc.styles, doc.formats ?? null, t('style.sample'))
    const emptyLineSpacing = clampLineSpacing(doc.emptyLineSpacing, 6)
    return {
      doc: { ...doc, content: presented.content, styles: presented.styles, formats: null, emptyLineSpacing },
      changed: presented.changed,
    }
  }

  function savePayload(doc: DocumentRecord): SavePayload {
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      styles: doc.styles ?? [],
      emptyLineSpacing: clampLineSpacing(doc.emptyLineSpacing, 6),
    }
  }

  async function goHome() {
    await flush()
    if (dirtyRef.current) return
    currentRef.current = null
    setCurrent(null)
  }

  async function openDocument(id: string) {
    if (currentRef.current?.id === id) return
    await flush()
    if (dirtyRef.current) return
    const raw = await api.read(id)
    const { doc, changed } = adopt(raw)
    currentRef.current = doc
    setCurrent(doc)
    setSaveState('saved')
    setError(null)
    if (changed && doc.styles?.length) queueSave(savePayload(doc))
  }

  async function createDocument() {
    await flush()
    if (dirtyRef.current) return
    const raw = await api.create()
    const { doc, changed } = adopt(raw)
    currentRef.current = doc
    setDocs((list) => [{ id: doc.id, title: doc.title, updatedAt: doc.updatedAt }, ...list])
    setCurrent(doc)
    setSaveState('saved')
    setError(null)
    if (changed && doc.styles?.length) queueSave(savePayload(doc))
  }

  async function deleteDocument(id: string) {
    await flush()
    await api.remove(id)
    dirtyRef.current = dirtyRef.current?.id === id ? null : dirtyRef.current
    setDocs((list) => list.filter((item) => item.id !== id))
    if (currentRef.current?.id === id) {
      currentRef.current = null
      setCurrent(null)
    }
  }

  function changeTitle(title: string) {
    const doc = currentRef.current
    if (!doc) return
    const next = { ...doc, title }
    currentRef.current = next
    setCurrent(next)
    queueSave(savePayload(next))
  }

  function changeContent(content: JSONContent) {
    const doc = currentRef.current
    if (!doc) return
    const next = { ...doc, content }
    currentRef.current = next
    queueSave(savePayload(next))
  }

  function changeStyles(styles: ParagraphStyle[], emptyLineSpacing: number) {
    const doc = currentRef.current
    if (!doc) return
    const next = { ...doc, styles, formats: null, emptyLineSpacing: clampLineSpacing(emptyLineSpacing, 6) }
    currentRef.current = next
    setCurrent(next)
    queueSave(savePayload(next))
  }

  let body
  if (loading) body = <div className="docs-boot">{t('boot.loading')}</div>
  else if (!current) {
    body = (
      <Home
        docs={docs}
        error={error}
        onCreate={() => void createDocument()}
        onOpen={(id) => void openDocument(id)}
        onDelete={(id) => void deleteDocument(id)}
      />
    )
  } else {
    body = (
      <DocEditor
        key={current.id}
        docId={current.id}
        title={current.title}
        content={current.content}
        styles={current.styles ?? []}
        emptyLineSpacing={clampLineSpacing(current.emptyLineSpacing, 6)}
        saveState={saveState}
        error={error}
        onTitle={changeTitle}
        onContent={changeContent}
        onStyles={changeStyles}
        onHome={() => void goHome()}
        onCreate={() => void createDocument()}
        onDelete={() => void deleteDocument(current.id)}
      />
    )
  }

  return (
    <>
      {body}
      {settingsOpen ? <SettingsDialog onClose={closeSettings} /> : null}
    </>
  )
}
