import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { activeStyleState, activeTextAlign, hasTextContext, isMathNodeSelection, selectionHasText } from '../blockFormat.ts'
import { useI18n } from '../i18n.tsx'
import { fontLabel, letterFormat, resolveStyle, type ParagraphStyle } from '../settings.ts'
import { setLink } from '../setLink.ts'

type ToolbarProps = {
  editor: Editor
  styles: ParagraphStyle[]
  inspecting: boolean
  onLatex: () => void
  onEditStyles: () => void
  onToggleInspect: () => void
  onStyle: (formatId: string | null) => void
}

type IconName = 'undo' | 'redo' | 'print' | 'bold' | 'italic' | 'underline' | 'link' | 'list' | 'numbered' | 'left' | 'center' | 'right' | 'justify'

const paths: Record<IconName, string> = {
  undo: 'M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z',
  redo: 'M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22l2.36.78c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z',
  print: 'M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z',
  bold: 'M15.6 10.79c.97-.67 1.65-1.77 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.09 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42zM10 6.5h3c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5h-3v-3zm3.5 9H10v-3h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5z',
  italic: 'M10 4v3h2.21l-3.42 8H6v3h8v-3h-2.21l3.42-8H18V4h-8z',
  underline: 'M12 17c3.31 0 6-2.69 6-6V3h-2.5v8c0 1.93-1.57 3.5-3.5 3.5S8.5 12.93 8.5 11V3H6v8c0 3.31 2.69 6 6 6zm-7 2v2h14v-2H5z',
  link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
  list: 'M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-8v2h14V5H7z',
  numbered: 'M2 17h2v.5H3v1h1v.5H2v1h3v-4H2v1zm1-9h1V4H2v1h1v3zm-1 3h1.8L2 13.1v.9h3v-1H3.2L5 10.9V10H2v1zm5-6v2h14V5H7zm0 14h14v-2H7v2zm0-6h14v-2H7v2z',
  left: 'M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z',
  center: 'M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z',
  right: 'M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z',
  justify: 'M3 21h18v-2H3v2zm0-4h18v-2H3v2zm0-4h18v-2H3v2zm0-4h18V7H3v2zM3 3v2h18V3H3z',
}

function Icon({ name }: { name: IconName }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d={paths[name]} />
    </svg>
  )
}

function SizeLabel({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const span = ref.current
    const context = document.createElement('canvas').getContext('2d')
    if (!span || !context) return
    const style = getComputedStyle(span)
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const measured = context.measureText(text)
    span.style.marginLeft = `${measured.actualBoundingBoxLeft}px`
    span.style.marginRight = `${measured.actualBoundingBoxRight - measured.width}px`
  }, [text])
  return (
    <span className="tool-label size-label">
      <span ref={ref}>{text}</span>
    </span>
  )
}

function Caret() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M7 10l5 5 5-5z" />
    </svg>
  )
}

export function Toolbar({ editor, styles, inspecting, onLatex, onEditStyles, onToggleInspect, onStyle }: ToolbarProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const textContext = hasTextContext(current)
      const mathNode = isMathNodeSelection(current)
      const textMarks = textContext && !mathNode
      return {
        styleState: activeStyleState(current),
        textContext,
        mathNode,
        textMarks,
        bold: textMarks && current.isActive('bold'),
        italic: textMarks && current.isActive('italic'),
        underline: textMarks && current.isActive('underline'),
        bullet: textContext && current.isActive('bulletList'),
        ordered: textContext && current.isActive('orderedList'),
        canBullet: current.can().toggleBulletList(),
        canOrdered: current.can().toggleOrderedList(),
        link: textMarks && current.isActive('link'),
        align: activeTextAlign(current),
        canAlign: selectionHasText(current.state),
        undo: current.can().undo(),
        redo: current.can().redo(),
      }
    },
  })

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const mixed = active.styleState.kind === 'mixed'
  const currentStyle = active.styleState.kind === 'single' ? resolveStyle(styles, active.styleState.id) : null
  const styleLabel = mixed ? '—' : currentStyle?.name ?? t('style.none')
  const align = active.align
  const letter = !active.mathNode && currentStyle && currentStyle.formats.segments.length ? letterFormat(currentStyle.formats) : null
  const fontDisplay = letter ? fontLabel(letter.fontFamily) : ''
  const sizeDisplay = currentStyle ? String(currentStyle.formats.fontSize) : ''

  const keep = (event: ReactMouseEvent) => event.preventDefault()
  const choose = (action: () => void) => {
    setOpen(false)
    action()
  }

  return (
    <div className="docs-toolbar" role="toolbar" aria-label={t('toolbar.format')} ref={barRef}>
      <button type="button" className="icon-button" aria-label={t('toolbar.undo')} disabled={!active.undo} onMouseDown={keep} onClick={() => editor.chain().focus().undo().run()}>
        <Icon name="undo" />
      </button>
      <button type="button" className="icon-button" aria-label={t('toolbar.redo')} disabled={!active.redo} onMouseDown={keep} onClick={() => editor.chain().focus().redo().run()}>
        <Icon name="redo" />
      </button>
      <button type="button" className="icon-button" aria-label={t('toolbar.print')} onMouseDown={keep} onClick={() => window.print()}>
        <Icon name="print" />
      </button>
      <span className="tool-sep" />
      <div className="pop-anchor">
        <button type="button" className="select-chip style-chip" aria-expanded={open} onMouseDown={keep} onClick={() => setOpen((value) => !value)}>
          <span>{styleLabel}</span>
          <Caret />
        </button>
        {open ? (
          <div className="menu-pop style-pop" role="menu">
            <button
              type="button"
              role="menuitem"
              className={!mixed && !currentStyle ? 'menu-item checked' : 'menu-item'}
              onMouseDown={keep}
              onClick={() => choose(() => onStyle(null))}
            >
              <span>{t('style.none')}</span>
            </button>
            {styles.length ? <div className="menu-sep" /> : null}
            {styles.map((style) => (
              <button
                key={style.id}
                type="button"
                role="menuitem"
                className={!mixed && currentStyle?.id === style.id ? 'menu-item checked' : 'menu-item'}
                onMouseDown={keep}
                onClick={() => choose(() => onStyle(style.id))}
              >
                <span>{style.name}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {fontDisplay ? (
        <span className="tool-label"><span>{fontDisplay}</span></span>
      ) : null}
      {sizeDisplay ? <SizeLabel text={sizeDisplay} /> : null}
      <span className="tool-sep" />
      <button type="button" className={active.bold ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.bold')} aria-pressed={active.bold} disabled={!active.textMarks} onMouseDown={keep} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Icon name="bold" />
      </button>
      <button type="button" className={active.italic ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.italic')} aria-pressed={active.italic} disabled={!active.textMarks} onMouseDown={keep} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Icon name="italic" />
      </button>
      <button type="button" className={active.underline ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.underline')} aria-pressed={active.underline} disabled={!active.textMarks} onMouseDown={keep} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <Icon name="underline" />
      </button>
      <button type="button" className={active.link ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.link')} aria-pressed={active.link} disabled={!active.textMarks} onMouseDown={keep} onClick={() => setLink(editor, t)}>
        <Icon name="link" />
      </button>
      <span className="tool-sep" />
      <button type="button" className={align === 'left' ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.alignLeft')} aria-pressed={align === 'left'} disabled={!active.canAlign} onMouseDown={keep} onClick={() => editor.chain().focus().setTextAlign('left').run()}>
        <Icon name="left" />
      </button>
      <button type="button" className={align === 'center' ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.alignCenter')} aria-pressed={align === 'center'} disabled={!active.canAlign} onMouseDown={keep} onClick={() => editor.chain().focus().setTextAlign('center').run()}>
        <Icon name="center" />
      </button>
      <button type="button" className={align === 'right' ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.alignRight')} aria-pressed={align === 'right'} disabled={!active.canAlign} onMouseDown={keep} onClick={() => editor.chain().focus().setTextAlign('right').run()}>
        <Icon name="right" />
      </button>
      <button type="button" className={align === 'justify' ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.alignJustify')} aria-pressed={align === 'justify'} disabled={!active.canAlign} onMouseDown={keep} onClick={() => editor.chain().focus().setTextAlign('justify').run()}>
        <Icon name="justify" />
      </button>
      <span className="tool-sep" />
      <button type="button" className={active.bullet ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.bullet')} aria-pressed={active.bullet} disabled={!active.canBullet} onMouseDown={keep} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <Icon name="list" />
      </button>
      <button type="button" className={active.ordered ? 'icon-button active' : 'icon-button'} aria-label={t('toolbar.numbered')} aria-pressed={active.ordered} disabled={!active.canOrdered} onMouseDown={keep} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <Icon name="numbered" />
      </button>
      <span className="tool-sep" />
      <button type="button" className="text-button" onMouseDown={keep} onClick={onLatex}>
        {t('toolbar.latex')}
      </button>
      <button type="button" className="text-button" onMouseDown={keep} onClick={onEditStyles}>
        {t('toolbar.paragraph')}
      </button>
      <button type="button" className={inspecting ? 'text-button active' : 'text-button'} aria-pressed={inspecting} onMouseDown={keep} onClick={onToggleInspect}>
        {t('toolbar.inspect')}
      </button>
    </div>
  )
}
