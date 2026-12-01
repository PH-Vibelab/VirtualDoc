import { useEffect, useRef, useState } from 'react'
import { explain, useI18n } from '../i18n.tsx'
import type { DocumentSummary } from '../types.ts'
import { DocMark } from './DocMark.tsx'

type HomeProps = {
  docs: DocumentSummary[]
  error: string | null
  onCreate: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
}

function formatUpdated(iso: string, locale: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date)
  }
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(date)
}

export function Home({ docs, error, onCreate, onOpen, onDelete }: HomeProps) {
  const { t, settings, openSettings } = useI18n()
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!pendingDeleteId) return
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setPendingDeleteId(null)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [pendingDeleteId])

  return (
    <div className="home">
      <header className="home-top">
        <DocMark />
        <span className="home-brand">VirtualDoc</span>
        <button type="button" className="settings-button" onClick={openSettings}>
          {t('home.settings')}
        </button>
      </header>
      {error ? <p className="docs-banner">{explain(t, error)}</p> : null}
      <div className="home-body">
        <nav className="home-nav" aria-label={t('home.nav')}>
          <button type="button" className="new-doc" onClick={onCreate}>
            <span className="new-doc-plus" aria-hidden="true">+</span>
            {t('home.new')}
          </button>
          <button type="button" className="nav-item active" aria-current="page">
            {t('home.page')}
          </button>
        </nav>
        <main className="home-main">
          <h1>{t('home.recent')}</h1>
          {docs.length === 0 ? (
            <p className="home-empty">{t('home.empty')}</p>
          ) : (
            <div className="recent">
              <div className="recent-head">
                <span>{t('home.name')}</span>
                <span>{t('home.modified')}</span>
                <span />
              </div>
              <ul className="recent-list">
                {docs.map((doc) => {
                  const pending = pendingDeleteId === doc.id
                  const title = doc.title || t('doc.untitled')
                  return (
                    <li key={doc.id} className="recent-row">
                      <button type="button" className="recent-open" onClick={() => onOpen(doc.id)}>
                        <DocMark small />
                        <span className="recent-name">{title}</span>
                      </button>
                      <span className="recent-time">{formatUpdated(doc.updatedAt, settings.locale)}</span>
                      <div className="row-menu" ref={pending ? menuRef : undefined}>
                        {pending ? (
                          <div className="menu-pop row-pop" role="menu">
                            <button type="button" className="menu-item danger" onClick={() => onDelete(doc.id)}>
                              {t('home.confirmDelete')}
                            </button>
                            <button type="button" className="menu-item" onClick={() => setPendingDeleteId(null)}>
                              {t('home.cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={t('home.deleteNamed', { title })}
                            onClick={() => setPendingDeleteId(doc.id)}
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                              <circle cx="5" cy="12" r="1.8" fill="currentColor" />
                              <circle cx="12" cy="12" r="1.8" fill="currentColor" />
                              <circle cx="19" cy="12" r="1.8" fill="currentColor" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
