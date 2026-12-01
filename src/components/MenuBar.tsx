import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useRef, useState } from 'react'
import { activeStyleState, hasTextContext, isMathNodeSelection, selectionHasText, type ActiveStyle } from '../blockFormat.ts'
import { useI18n } from '../i18n.tsx'
import { resolveStyle, type ParagraphStyle } from '../settings.ts'
import { setLink } from '../setLink.ts'

type MenuItem = {
  label: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  checked?: boolean
  separator?: boolean
  run?: () => void
}

type MenuBarProps = {
  editor: Editor | null
  onHome: () => void
  onCreate: () => void
  onRename: () => void
  onDelete: () => void
  styles: ParagraphStyle[]
  inspecting: boolean
  onToggleInspect: () => void
  onLatex: () => void
  onStyle: (formatId: string | null) => void
  onEditStyles: () => void
  onSettings: () => void
  onCompile: () => void
}

export function MenuBar({
  editor,
  styles,
  inspecting,
  onToggleInspect,
  onHome,
  onCreate,
  onRename,
  onDelete,
  onLatex,
  onStyle,
  onEditStyles,
  onSettings,
  onCompile,
}: MenuBarProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState<string | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) {
        return {
          undo: false,
          redo: false,
          chars: 0,
          textContext: false,
          textMarks: false,
          canAlign: false,
          styleState: { kind: 'single', id: null } as ActiveStyle,
        }
      }
      const textContext = hasTextContext(current)
      const textMarks = textContext && !isMathNodeSelection(current)
      return {
        undo: current.can().undo(),
        redo: current.can().redo(),
        chars: current.getText().replace(/\s/g, '').length,
        textContext,
        textMarks,
        canAlign: selectionHasText(current.state),
        styleState: activeStyleState(current),
      }
    },
  })
  const caps = state ?? { undo: false, redo: false, chars: 0, textContext: false, textMarks: false, canAlign: false, styleState: { kind: 'single', id: null } as ActiveStyle }
  const mixed = caps.styleState.kind === 'mixed'
  const activeStyle = caps.styleState.kind === 'single' ? resolveStyle(styles, caps.styleState.id) : null

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpen(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const run = (item: MenuItem) => {
    if (item.disabled || !item.run) return
    setOpen(null)
    item.run()
  }

  const menus: { id: string; label: string; items: MenuItem[] }[] = [
    {
      id: 'file',
      label: t('menu.file'),
      items: [
        { label: t('menu.home'), run: onHome },
        { label: t('menu.new'), run: onCreate },
        { label: t('menu.rename'), run: onRename },
        { separator: true, label: '' },
        { label: t('menu.print'), shortcut: 'Ctrl+P', run: () => window.print() },
        { label: t('menu.compile'), run: onCompile },
        { separator: true, label: '' },
        {
          label: t('menu.delete'),
          danger: true,
          run: () => {
            if (window.confirm(t('menu.confirmDeleteDoc'))) onDelete()
          },
        },
      ],
    },
    {
      id: 'edit',
      label: t('menu.edit'),
      items: [
        { label: t('menu.undo'), shortcut: 'Ctrl+Z', disabled: !editor || !caps.undo, run: () => editor?.chain().focus().undo().run() },
        { label: t('menu.redo'), shortcut: 'Ctrl+Y', disabled: !editor || !caps.redo, run: () => editor?.chain().focus().redo().run() },
      ],
    },
    {
      id: 'view',
      label: t('menu.view'),
      items: [
        { label: t('toolbar.inspect'), checked: inspecting, run: onToggleInspect },
        { separator: true, label: '' },
        { label: t('menu.print'), shortcut: 'Ctrl+P', run: () => window.print() },
      ],
    },
    {
      id: 'insert',
      label: t('menu.insert'),
      items: [
        { label: t('menu.link'), disabled: !editor || !caps.textMarks, run: () => editor && setLink(editor, t) },
        { label: t('menu.latex'), disabled: !editor, run: onLatex },
        { label: t('menu.image'), disabled: true },
        { label: t('menu.table'), disabled: true },
      ],
    },
    {
      id: 'format',
      label: t('menu.format'),
      items: [
        { label: t('style.none'), disabled: !editor, checked: !mixed && !activeStyle, run: () => editor && onStyle(null) },
        ...styles.map((style) => ({
          label: style.name,
          disabled: !editor,
          checked: !mixed && style.id === activeStyle?.id,
          run: () => editor && onStyle(style.id),
        })),
        { separator: true, label: '' },
        { label: t('style.list'), disabled: !editor, run: onEditStyles },
        { separator: true, label: '' },
        { label: t('menu.bold'), shortcut: 'Ctrl+B', disabled: !editor || !caps.textMarks, run: () => editor?.chain().focus().toggleBold().run() },
        { label: t('menu.italic'), shortcut: 'Ctrl+I', disabled: !editor || !caps.textMarks, run: () => editor?.chain().focus().toggleItalic().run() },
        { label: t('menu.underline'), shortcut: 'Ctrl+U', disabled: !editor || !caps.textMarks, run: () => editor?.chain().focus().toggleUnderline().run() },
        { separator: true, label: '' },
        { label: t('menu.alignLeft'), disabled: !editor || !caps.canAlign, run: () => editor?.chain().focus().setTextAlign('left').run() },
        { label: t('menu.alignCenter'), disabled: !editor || !caps.canAlign, run: () => editor?.chain().focus().setTextAlign('center').run() },
        { label: t('menu.alignRight'), disabled: !editor || !caps.canAlign, run: () => editor?.chain().focus().setTextAlign('right').run() },
        { label: t('menu.alignJustify'), disabled: !editor || !caps.canAlign, run: () => editor?.chain().focus().setTextAlign('justify').run() },
      ],
    },
    {
      id: 'tools',
      label: t('menu.tools'),
      items: [{ label: t('menu.words', { count: caps.chars }) }, { label: t('menu.settings'), run: onSettings }],
    },
    {
      id: 'help',
      label: t('menu.help'),
      items: [{ label: t('menu.helpText') }],
    },
  ]

  return (
    <div className="menubar" role="menubar" ref={barRef}>
      {menus.map((menu) => (
        <div className="menu" key={menu.id}>
          <button
            type="button"
            role="menuitem"
            className={open === menu.id ? 'menu-label open' : 'menu-label'}
            aria-expanded={open === menu.id}
            aria-haspopup="menu"
            onClick={() => setOpen((current) => (current === menu.id ? null : menu.id))}
          >
            {menu.label}
          </button>
          {open === menu.id ? (
            <div className="menu-pop" role="menu">
              {menu.items.map((item, index) =>
                item.separator ? (
                  <div className="menu-sep" key={`${menu.id}-sep-${index}`} />
                ) : (
                  <button
                    key={`${menu.id}-${item.label}-${index}`}
                    type="button"
                    role="menuitem"
                    className={item.danger ? 'menu-item danger' : item.checked ? 'menu-item checked' : 'menu-item'}
                    disabled={item.disabled}
                    onClick={() => run(item)}
                  >
                    <span>{item.label}</span>
                    {item.shortcut ? <span className="menu-shortcut">{item.shortcut}</span> : null}
                  </button>
                ),
              )}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}
