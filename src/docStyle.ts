import type { JSONContent } from '@tiptap/core'
import { cleanStyles, emptyFormats, ensureFormats, newStyleId, nextStyleName, type ParagraphFormats, type ParagraphStyle } from './settings.ts'

function signature(formats: ParagraphFormats) {
  return JSON.stringify({
    fontSize: formats.fontSize,
    lineSpacing: formats.lineSpacing,
    segments: formats.segments.map((item) => ({ fontFamily: item.fontFamily, scopes: item.scopes })),
    latex: formats.latex ?? false,
    bulletIcon: formats.bulletIcon ?? 'disc',
  })
}

function stylesFromDocument(styles: unknown, formats: unknown, label: string) {
  if (Array.isArray(styles)) return cleanStyles(styles, label)
  if (formats && typeof formats === 'object' && !Array.isArray(formats)) {
    const parsed = ensureFormats(formats, emptyFormats())
    if (parsed.segments.length || parsed.latex) return [{ id: newStyleId(), name: nextStyleName([], label), formats: parsed }]
  }
  return []
}

function applyInheritedFormat(children: JSONContent[], formatId: string): JSONContent[] {
  return children.map((child) => {
    if (child.type === 'text') {
      const marks = Array.isArray(child.marks) ? [...child.marks] : []
      if (marks.some((mark) => mark.type === 'link' || mark.type === 'textFormat')) return child
      marks.push({ type: 'textFormat', attrs: { formatId } })
      return { ...child, marks }
    }
    if (child.type === 'mathInline') {
      if (child.attrs && typeof child.attrs.formatId === 'string' && child.attrs.formatId) return child
      return { ...child, attrs: { ...(child.attrs ?? {}), formatId } }
    }
    return child
  })
}

function listStart(node: JSONContent) {
  return typeof node.attrs?.start === 'number' ? node.attrs.start : 1
}

function canJoinLists(left: JSONContent, right: JSONContent) {
  if (!left.type || left.type !== right.type) return false
  if (left.type !== 'orderedList' && left.type !== 'bulletList') return false
  if (left.type !== 'orderedList') return true
  return listStart(right) === 1 && (left.attrs?.type ?? null) === (right.attrs?.type ?? null)
}

function joinListSiblings(content: JSONContent[], state: { changed: boolean }) {
  const next: JSONContent[] = []
  let changed = false
  for (const child of content) {
    const previous = next[next.length - 1]
    if (previous && canJoinLists(previous, child)) {
      next[next.length - 1] = { ...previous, content: [...(previous.content ?? []), ...(child.content ?? [])] }
      changed = true
      continue
    }
    next.push(child)
  }
  if (!changed) return content
  state.changed = true
  return next
}

function migrateNode(node: JSONContent, styles: ParagraphStyle[], label: string, state: { changed: boolean }): JSONContent {
  let type = node.type
  const attrs = node.attrs ? { ...node.attrs } : undefined
  if (type === 'heading') {
    type = 'paragraph'
    if (attrs) delete attrs.level
    state.changed = true
  }
  let inheritedFormatId = ''
  if (type === 'paragraph' && attrs) {
    if ('formats' in attrs) {
      const raw = attrs.formats
      delete attrs.formats
      state.changed = true
      if (raw && typeof raw === 'object') {
        const formats = ensureFormats(raw, emptyFormats())
        const currentId = typeof attrs.formatId === 'string' ? attrs.formatId : ''
        if ((formats.segments.length || formats.latex) && !styles.some((item) => item.id === currentId)) {
          const key = signature(formats)
          let match = styles.find((item) => signature(item.formats) === key)
          if (!match) {
            match = { id: newStyleId(), name: nextStyleName(styles, label), formats }
            styles.push(match)
          }
          attrs.formatId = match.id
        }
      }
    }
    if ('formatId' in attrs) {
      if (typeof attrs.formatId === 'string' && attrs.formatId) inheritedFormatId = attrs.formatId
      delete attrs.formatId
      state.changed = true
    }
  }
  let content = node.content?.map((child) => migrateNode(child, styles, label, state))
  if (inheritedFormatId && content?.length) {
    content = applyInheritedFormat(content, inheritedFormatId)
  }
  if (content && content.length > 1) content = joinListSiblings(content, state)
  const sameType = type === node.type
  const sameAttrs = JSON.stringify(attrs ?? null) === JSON.stringify(node.attrs ?? null)
  const sameContent = content === node.content || JSON.stringify(content ?? null) === JSON.stringify(node.content ?? null)
  if (sameType && sameAttrs && sameContent) return node
  const next: JSONContent = { ...node, type }
  if (attrs && Object.keys(attrs).length) next.attrs = attrs
  else delete next.attrs
  if (content) next.content = content
  else delete next.content
  return next
}

export function presentDocument(content: JSONContent, styles: unknown, formats: unknown, label: string) {
  const nextStyles = stylesFromDocument(styles, formats, label)
  const state = { changed: false }
  const nextContent = migrateNode(content, nextStyles, label, state)
  const stylesChanged = JSON.stringify(styles ?? null) !== JSON.stringify(nextStyles)
  const formatsChanged = formats != null
  return {
    content: nextContent,
    styles: nextStyles,
    changed: state.changed || stylesChanged || formatsChanged,
  }
}
