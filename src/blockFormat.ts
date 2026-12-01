import { Fragment, Slice, type Mark as ProseMark, type MarkType, type Node as ProseNode } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep, RemoveMarkStep } from '@tiptap/pm/transform'
import type { Editor } from '@tiptap/react'
import { formatsForStyle } from './settings.ts'

export type ActiveStyle = { kind: 'single'; id: string | null } | { kind: 'mixed' }

function validFormatId(value: unknown): string | null {
  return typeof value === 'string' && value && formatsForStyle(value) ? value : null
}

function textFormatId(marks: readonly ProseMark[]): string | null {
  const mark = marks.find((item) => item.type.name === 'textFormat')
  return validFormatId(mark?.attrs.formatId)
}

export function cursorFormatId(state: EditorState): string | null {
  const { selection } = state
  if (selection instanceof NodeSelection && (selection.node.type.name === 'mathInline' || selection.node.type.name === 'mathBlock')) {
    return validFormatId(selection.node.attrs.formatId)
  }
  const marks = state.storedMarks ?? selection.$from.marks()
  return textFormatId(marks)
}

export function activeStyleFromState(state: EditorState): ActiveStyle {
  const { selection } = state
  if (selection instanceof NodeSelection && (selection.node.type.name === 'mathInline' || selection.node.type.name === 'mathBlock')) {
    return { kind: 'single', id: validFormatId(selection.node.attrs.formatId) }
  }
  if (selection.empty) {
    return { kind: 'single', id: cursorFormatId(state) }
  }
  const { from, to } = selection
  let found = false
  let first: string | null = null
  let mixed = false
  const record = (id: string | null) => {
    if (!found) {
      found = true
      first = id
      return
    }
    if (first !== id) mixed = true
  }
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (mixed) return false
    if (node.type.name === 'mathInline' || node.type.name === 'mathBlock') {
      if (pos >= from && pos + node.nodeSize <= to) record(validFormatId(node.attrs.formatId))
      return false
    }
    if (!node.isText || !node.text) return
    if (node.marks.some((mark) => mark.type.name === 'link')) return
    record(textFormatId(node.marks))
  })
  if (mixed) return { kind: 'mixed' }
  if (!found) return { kind: 'single', id: cursorFormatId(state) }
  return { kind: 'single', id: first }
}

export function activeStyleState(editor: Editor): ActiveStyle {
  return activeStyleFromState(editor.state)
}

function blockIsBlank(node: ProseNode) {
  if (node.type.name === 'mathInline' || node.type.name === 'mathBlock') return false
  if (node.isText) return !node.text?.trim()
  let blank = true
  node.forEach((child) => {
    if (!blockIsBlank(child)) blank = false
  })
  return blank
}

export function selectionHasText(state: EditorState) {
  const { selection } = state
  if (selection.empty) return !blockIsBlank(selection.$from.parent)
  let found = false
  state.doc.nodesBetween(selection.from, selection.to, (node) => {
    if (found) return false
    if ((node.isText && node.text?.trim()) || node.type.name === 'mathInline' || node.type.name === 'mathBlock') found = true
  })
  return found
}

export function canMakeList(state: EditorState, listName: 'bulletList' | 'orderedList') {
  const { $from, $to } = state.selection
  const inside = (pos: typeof $from) => {
    for (let depth = pos.depth; depth > 0; depth -= 1) {
      if (pos.node(depth).type.name === listName) return true
    }
    return false
  }
  if (inside($from) && inside($to)) return true
  if (!selectionHasText(state)) return false
  const style = activeStyleFromState(state)
  return style.kind === 'single' && style.id !== null
}

export function activeStyleId(editor: Editor): string | null {
  const current = activeStyleState(editor)
  return current.kind === 'single' ? current.id : null
}

export function hasTextContext(editor: Editor): boolean {
  const { selection, doc } = editor.state
  if (selection instanceof NodeSelection) return selection.node.isInline
  if (selection.empty) return selection.$from.parent.isTextblock
  let found = false
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (found) return false
    if (node.isTextblock) {
      found = true
      return false
    }
  })
  return found
}

export function isMathNodeSelection(editor: Editor): boolean {
  const { selection } = editor.state
  return selection instanceof NodeSelection && (selection.node.type.name === 'mathInline' || selection.node.type.name === 'mathBlock')
}

export type TextAlignValue = 'left' | 'center' | 'right' | 'justify'

export function activeTextAlign(editor: Editor): TextAlignValue | null {
  if (!hasTextContext(editor)) return null
  const { selection, doc } = editor.state
  const normalize = (value: unknown): TextAlignValue =>
    value === 'center' || value === 'right' || value === 'justify' ? value : 'left'
  if (selection instanceof NodeSelection || selection.empty) {
    const { $from } = selection
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      const node = $from.node(depth)
      if (node.type.name !== 'paragraph') continue
      if (blockIsBlank(node)) return 'left'
      return normalize(node.attrs.textAlign)
    }
    return null
  }
  let found = false
  let first: TextAlignValue | null = null
  let mixed = false
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (mixed) return false
    if (node.type.name !== 'paragraph' || blockIsBlank(node)) return
    const current = normalize(node.attrs.textAlign)
    if (!found) {
      found = true
      first = current
    } else if (first !== current) {
      mixed = true
    }
    return false
  })
  if (mixed) return null
  return first ?? 'left'
}

function unformattedText(doc: ProseNode) {
  let text = ''
  doc.descendants((node) => {
    if (!node.isText || !node.text) return
    if (node.marks.some((mark) => mark.type.name === 'link')) return
    if (textFormatId(node.marks)) return
    text += node.text
  })
  return text
}

function keptByDeletion(before: string, after: string) {
  let index = 0
  for (const char of before) {
    if (index < after.length && char === after[index]) index += 1
  }
  return index === after.length
}

export function allowsTextChange(tr: Transaction, state: EditorState) {
  if (!tr.docChanged || tr.getMeta('history$') || tr.getMeta('formatChange') || tr.getMeta('scriptFormat')) return true
  if (tr.steps.length && tr.steps.every((step) => step instanceof AddMarkStep || step instanceof RemoveMarkStep)) return true
  const after = unformattedText(tr.doc)
  if (!after) return true
  const before = unformattedText(state.doc)
  return keptByDeletion(before, after)
}

function decorateFragment(fragment: Fragment, mark: ProseMark, markType: MarkType): Fragment {
  const children: ProseNode[] = []
  let changed = false
  fragment.forEach((child) => {
    if (child.isText) {
      if (!child.marks.some((item) => item.type.name === 'link') && !textFormatId(child.marks)) {
        const cleaned = markType.removeFromSet(child.marks)
        children.push(child.mark(mark.addToSet(cleaned)))
        changed = true
        return
      }
      children.push(child)
      return
    }
    if (child.childCount) {
      const nextContent = decorateFragment(child.content, mark, markType)
      if (nextContent !== child.content) {
        children.push(child.copy(nextContent))
        changed = true
        return
      }
    }
    children.push(child)
  })
  return changed ? Fragment.fromArray(children) : fragment
}

export function decorateSliceWithFormat(slice: Slice, formatId: string | null, markType: MarkType | undefined): Slice {
  if (!formatId || !markType) return slice
  const mark = markType.create({ formatId })
  const next = decorateFragment(slice.content, mark, markType)
  return next === slice.content ? slice : new Slice(next, slice.openStart, slice.openEnd)
}

export function applyBlockStyle(editor: Editor, formatId: string | null) {
  return editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const markType = state.schema.marks.textFormat
      if (!markType) return false
      tr.setMeta('formatChange', true)
      const { selection } = state
      if (selection instanceof NodeSelection && (selection.node.type.name === 'mathInline' || selection.node.type.name === 'mathBlock')) {
        tr.setNodeMarkup(selection.from, undefined, { ...selection.node.attrs, formatId })
        return true
      }
      const nextMark = formatId ? markType.create({ formatId }) : null
      if (selection.empty) {
        tr.removeStoredMark(markType)
        if (nextMark) tr.addStoredMark(nextMark)
        return true
      }
      const { from, to } = selection
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'mathInline' || node.type.name === 'mathBlock') {
          if (pos >= from && pos + node.nodeSize <= to) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, formatId })
          }
          return false
        }
        if (!node.isText || !node.text) return
        if (node.marks.some((mark) => mark.type.name === 'link')) return
        const start = Math.max(pos, from)
        const end = Math.min(pos + node.nodeSize, to)
        if (end <= start) return
        tr.removeMark(start, end, markType)
        if (nextMark) tr.addMark(start, end, nextMark)
      })
      tr.removeStoredMark(markType)
      if (nextMark) tr.addStoredMark(nextMark)
      return true
    })
    .run()
}
