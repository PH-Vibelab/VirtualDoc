import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSONContent } from '@tiptap/core'
import { activeStyleId, applyBlockStyle } from '../blockFormat.ts'
import { editorExtensions } from '../extensions.tsx'
import { inspectStyleRules, styleSwatch } from '../formatInspect.ts'
import { explain, useI18n } from '../i18n.tsx'
import { mathHost, type MathEdit } from '../mathHost.ts'
import { compileSnapshot } from '../compileSnapshot.ts'
import { letterFormat, liveDocSpacing, liveSettings, liveStyles, resolveStyle, type ParagraphStyle } from '../settings.ts'
import type { SaveState } from '../types.ts'
import { DocMark } from './DocMark.tsx'
import { CompileDialog } from './CompileDialog.tsx'
import { LatexDialog } from './LatexDialog.tsx'
import { MenuBar } from './MenuBar.tsx'
import { StylesDialog } from './StylesDialog.tsx'
import { Toolbar } from './Toolbar.tsx'

type DocEditorProps = {
  docId: string
  title: string
  content: JSONContent
  styles: ParagraphStyle[]
  emptyLineSpacing: number
  saveState: SaveState
  error: string | null
  onTitle: (title: string) => void
  onContent: (content: JSONContent) => void
  onStyles: (styles: ParagraphStyle[], emptyLineSpacing: number) => void
  onHome: () => void
  onCreate: () => void
  onDelete: () => void
}

export function DocEditor({
  docId,
  title,
  content,
  styles,
  emptyLineSpacing,
  saveState,
  error,
  onTitle,
  onContent,
  onStyles,
  onHome,
  onCreate,
  onDelete,
}: DocEditorProps) {
  const { t, settings, openSettings } = useI18n()
  const onContentRef = useRef(onContent)
  const titleRef = useRef<HTMLInputElement>(null)
  const shareRef = useRef<HTMLDivElement>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [latexOpen, setLatexOpen] = useState(false)
  const [mathEdit, setMathEdit] = useState<MathEdit | null>(null)
  const [stylesOpen, setStylesOpen] = useState(false)
  const [compileOpen, setCompileOpen] = useState(false)
  const [styleFocus, setStyleFocus] = useState('')
  const [inspecting, setInspecting] = useState(false)

  useEffect(() => {
    onContentRef.current = onContent
  }, [onContent])

  useEffect(() => {
    document.title = `${title.trim() || t('doc.untitled')} - VirtualDoc`
    return () => {
      document.title = 'VirtualDoc'
    }
  }, [title, t])

  useEffect(() => {
    if (!shareOpen) return
    const close = (event: MouseEvent) => {
      if (!shareRef.current?.contains(event.target as Node)) setShareOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [shareOpen])

  useEffect(() => {
    mathHost.open = (edit) => setMathEdit(edit)
    return () => {
      mathHost.open = null
    }
  }, [])

  const editor = useEditor(
    {
      extensions: editorExtensions(),
      content,
      editorProps: {
        attributes: {
          class: 'doc-body',
          spellcheck: 'false',
          'aria-label': t('editor.body'),
        },
      },
      onUpdate: ({ editor: current }) => {
        onContentRef.current(current.getJSON())
      },
    },
    [docId],
  )

  useLayoutEffect(() => {
    liveSettings.current = settings
    liveStyles.current = styles
    liveDocSpacing.current = emptyLineSpacing
    const root = document.documentElement
    root.style.setProperty('--empty-font-size', `${letterFormat(settings.paragraph).fontSize}pt`)
    root.style.setProperty('--empty-line-spacing', `${emptyLineSpacing}pt`)
    let sheet = document.getElementById('virtualdoc-inspect-style') as HTMLStyleElement | null
    if (!sheet) {
      sheet = document.createElement('style')
      sheet.id = 'virtualdoc-inspect-style'
      document.head.appendChild(sheet)
    }
    sheet.textContent = inspecting ? inspectStyleRules(styles) : ''
    if (!editor || editor.isDestroyed) return
    editor.view.dom.classList.toggle('is-inspecting', inspecting)
    editor.view.dispatch(editor.state.tr.setMeta('scriptFormat', true).setMeta('addToHistory', false))
    return () => {
      liveStyles.current = []
      liveDocSpacing.current = 6
      editor.view.dom.classList.remove('is-inspecting')
      if (sheet) sheet.textContent = ''
      root.style.setProperty('--empty-font-size', `${letterFormat(settings.paragraph).fontSize}pt`)
      root.style.setProperty('--empty-line-spacing', '6pt')
    }
  }, [settings, styles, emptyLineSpacing, inspecting, editor])

  const publishNow = () => {
    if (editor) onContent(editor.getJSON())
  }

  const status = saveState === 'saving' ? t('editor.saving') : saveState === 'error' ? t('editor.saveFailed') : t('editor.saved')

  const editStyles = (focusId?: string) => {
    const focus = focusId ?? (editor ? resolveStyle(styles, activeStyleId(editor))?.id ?? '' : '')
    setStyleFocus(focus)
    setStylesOpen(true)
  }

  return (
    <div className="docs-shell">
      <header className="docs-top">
        <div className="docs-title-row">
          <button
            type="button"
            className="docs-logo"
            aria-label={t('editor.back')}
            onClick={() => {
              publishNow()
              onHome()
            }}
          >
            <DocMark />
          </button>
          <div className="docs-title-block">
            <div className="docs-name-wrap">
              <span className="docs-name-mirror" aria-hidden="true">
                {title || ' '}
              </span>
              <input
                ref={titleRef}
                className="docs-name"
                size={1}
                value={title}
                maxLength={120}
                spellCheck={false}
                aria-label={t('editor.title')}
                onChange={(event) => onTitle(event.target.value)}
                onBlur={() => {
                  if (!title.trim()) onTitle(t('doc.untitled'))
                }}
              />
            </div>
            <MenuBar
              editor={editor}
              styles={styles}
              inspecting={inspecting}
              onToggleInspect={() => setInspecting((value) => !value)}
              onHome={() => {
                publishNow()
                onHome()
              }}
              onCreate={() => {
                publishNow()
                onCreate()
              }}
              onRename={() => {
                titleRef.current?.focus()
                titleRef.current?.select()
              }}
              onDelete={onDelete}
              onLatex={() => setLatexOpen(true)}
              onStyle={(formatId) => editor && applyBlockStyle(editor, formatId)}
              onEditStyles={() => editStyles()}
              onSettings={openSettings}
              onCompile={() => setCompileOpen(true)}
            />
          </div>
          <div className="docs-title-actions">
            <span className={saveState === 'error' ? 'docs-save error' : 'docs-save'}>{status}</span>
            <div className="share-anchor" ref={shareRef}>
              <button type="button" className="docs-share" aria-expanded={shareOpen} onClick={() => setShareOpen((open) => !open)}>
                {t('editor.share')}
              </button>
              {shareOpen ? (
                <div className="menu-pop share-pop" role="dialog" aria-label={t('editor.share')}>
                  <p>{t('editor.shareLocal')}</p>
                  <p>{t('editor.shareLater')}</p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        {editor ? (
          <Toolbar
            editor={editor}
            styles={styles}
            inspecting={inspecting}
            onLatex={() => setLatexOpen(true)}
            onEditStyles={() => editStyles()}
            onToggleInspect={() => setInspecting((value) => !value)}
            onStyle={(formatId) => applyBlockStyle(editor, formatId)}
          />
        ) : (
          <div className="docs-toolbar" />
        )}
        {inspecting ? (
          <div className="format-bar" role="region" aria-label={t('toolbar.inspect')}>
            {styles.length ? (
              styles.map((style) => {
                const swatch = styleSwatch(styles, style.id, t('style.none'))
                return (
                  <button
                    key={style.id}
                    type="button"
                    className={`format-chip format-tone-${swatch.tone}`}
                    onClick={() => editStyles(style.id)}
                  >
                    <span className="format-dot" />
                    <span className="format-chip-name">{style.name}</span>
                  </button>
                )
              })
            ) : (
              <span className="format-bar-empty">{t('inspect.none')}</span>
            )}
          </div>
        ) : null}
      </header>
      {error ? <p className="docs-banner">{explain(t, error)}</p> : null}
      <div
        className="docs-canvas"
        onMouseDown={(event) => {
          const target = event.target as HTMLElement
          if (target.closest('.doc-body') || !editor) return
          editor.chain().focus('end').run()
        }}
      >
        <div className="docs-page">
          <EditorContent editor={editor} />
        </div>
      </div>
      {compileOpen ? (
        <CompileDialog
          title={title}
          snapshot={() => {
            const root = document.querySelector('.doc-body')
            return root instanceof HTMLElement ? compileSnapshot(root) : null
          }}
          onClose={() => setCompileOpen(false)}
        />
      ) : null}
      {latexOpen || mathEdit ? (
        <LatexDialog
          initial={mathEdit?.latex ?? ''}
          display={mathEdit?.display ?? false}
          editing={Boolean(mathEdit)}
          onClose={() => {
            setLatexOpen(false)
            setMathEdit(null)
          }}
          onSubmit={(latex, display) => {
            if (mathEdit) mathEdit.apply(latex, display)
            else if (editor) {
              const formatId = activeStyleId(editor)
              editor
                .chain()
                .focus()
                .insertContent({
                  type: display ? 'mathBlock' : 'mathInline',
                  attrs: formatId ? { latex, formatId } : { latex },
                })
                .run()
            }
            setLatexOpen(false)
            setMathEdit(null)
          }}
        />
      ) : null}
      {stylesOpen ? (
        <StylesDialog
          styles={styles}
          emptyLineSpacing={emptyLineSpacing}
          selectedId={styleFocus}
          onClose={() => setStylesOpen(false)}
          onSave={(next, nextEmptyLineSpacing) => {
            onStyles(next, nextEmptyLineSpacing)
            setStylesOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}
