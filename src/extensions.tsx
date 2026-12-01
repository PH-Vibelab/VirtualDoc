import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core'
import { BulletList, OrderedList } from '@tiptap/extension-list'
import TextAlign from '@tiptap/extension-text-align'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { NodeViewRendererProps } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import katex from 'katex'
import { allowsTextChange, canMakeList, cursorFormatId, decorateSliceWithFormat, selectionHasText } from './blockFormat.ts'
import { bulletMask, normalizeBulletIcon } from './bullets.ts'
import { mathHost } from './mathHost.ts'
import { cssFamily, formatFor, formatStyle } from './script.ts'
import { formatsForStyle, letterFormat, scopeFamily } from './settings.ts'

function formatAttributes() {
  return {
    formatId: {
      default: null,
      parseHTML: (element: HTMLElement) => element.getAttribute('data-format') || null,
      renderHTML: (attributes: { formatId?: string | null }) => {
        if (!attributes.formatId) return {}
        return { 'data-format': attributes.formatId }
      },
    },
  }
}

const TextFormat = Mark.create({
  name: 'textFormat',
  inclusive: true,
  excludes: 'textFormat',
  addAttributes() {
    return formatAttributes()
  },
  parseHTML() {
    return [{ tag: 'span[data-format]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0]
  },
})

function paintMath(dom: HTMLElement, body: HTMLElement, latex: string, block: boolean) {
  dom.setAttribute('data-latex', latex)
  body.className = 'math-body'
  if (!latex.trim()) {
    body.textContent = 'LaTeX'
    body.classList.add('math-error')
    return
  }
  try {
    body.innerHTML = katex.renderToString(latex, { throwOnError: true, displayMode: block, strict: 'ignore' })
  } catch {
    body.textContent = latex
    body.classList.add('math-error')
  }
}

function inkBounds(root: HTMLElement) {
  let top = Infinity
  let bottom = -Infinity
  let found = false
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (el.closest('.katex-mathml')) return
    if (el.classList.contains('strut') || el.classList.contains('pstrut') || el.classList.contains('vlist-s')) return
    if (el.children.length > 0) return
    const text = (el.textContent ?? '').replace(/[\s\u200b]/g, '')
    const rule =
      el.classList.contains('frac-line') ||
      el.classList.contains('overline') ||
      el.classList.contains('underline') ||
      el.classList.contains('sqrt-line') ||
      el.tagName === 'svg' ||
      el.tagName === 'line' ||
      el.tagName === 'rect' ||
      el.tagName === 'path'
    if (!text && !rule) return
    const rect = el.getBoundingClientRect()
    if (rect.width < 0.5 || rect.height < 0.5) return
    found = true
    if (rect.top < top) top = rect.top
    if (rect.bottom > bottom) bottom = rect.bottom
  })
  return found ? { top, bottom } : null
}

function needsMathGap(node: { isText: boolean; text?: string | null } | null | undefined) {
  // Keep a non-space gap beside real text. Leading/trailing spaces next to
  // inline-block math can collapse, so don't rely on those spaces alone.
  return Boolean(node?.isText && node.text && /\S/u.test(node.text))
}

function mathNode(name: string, block: boolean) {
  return Node.create({
    name,
    group: block ? 'block' : 'inline',
    inline: !block,
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        latex: {
          default: '',
          parseHTML: (element: HTMLElement) => element.getAttribute('data-latex') ?? '',
          renderHTML: (attributes: { latex?: string }) => ({ 'data-latex': attributes.latex ?? '' }),
        },
        ...formatAttributes(),
      }
    },
    parseHTML() {
      return [{ tag: block ? 'div[data-latex]' : 'span[data-latex]' }]
    },
    renderHTML({ HTMLAttributes }) {
      const tag = block ? 'div' : 'span'
      return [tag, mergeAttributes(HTMLAttributes, { class: block ? 'math-block' : 'math-inline' }), HTMLAttributes.latex ?? '']
    },
    addNodeView() {
      return ({ node, editor, getPos }: NodeViewRendererProps) => {
        const dom = document.createElement(block ? 'div' : 'span')
        dom.className = block ? 'math-block' : 'math-inline'
        dom.contentEditable = 'false'
        const body = document.createElement(block ? 'div' : 'span')
        body.className = 'math-body'
        dom.appendChild(body)
        let current = node
        let selected = false
        const position = () => {
          if (typeof getPos !== 'function') return undefined
          try {
            const pos = getPos()
            return typeof pos === 'number' ? pos : undefined
          } catch {
            return undefined
          }
        }
        const applyGaps = () => {
          if (block) return
          const pos = position()
          if (typeof pos !== 'number') {
            dom.classList.remove('math-gap-before', 'math-gap-after')
            return
          }
          const at = editor.state.doc.resolve(pos)
          const parent = at.parent
          const index = at.index()
          dom.classList.toggle('math-gap-before', needsMathGap(index > 0 ? parent.child(index - 1) : null))
          dom.classList.toggle('math-gap-after', needsMathGap(index < parent.childCount - 1 ? parent.child(index + 1) : null))
        }
        const applyLatex = () => {
          const formatId = typeof current.attrs.formatId === 'string' && current.attrs.formatId ? current.attrs.formatId : ''
          if (formatId) dom.setAttribute('data-format', formatId)
          else dom.removeAttribute('data-format')
          const formats = formatsForStyle(current.attrs.formatId)
          dom.style.fontSize = formats ? `${formats.fontSize}pt` : ''
          dom.style.lineHeight = ''
          if (formats) dom.style.setProperty('--math-line-spacing', `${formats.lineSpacing}pt`)
          else dom.style.removeProperty('--math-line-spacing')
        }
        let lastHostWidth = 0
        const syncSpacing = () => {
          dom.style.paddingTop = ''
          dom.style.paddingBottom = ''
          dom.classList.remove('math-wrapped')
          const html = body.querySelector('.katex-html') as HTMLElement | null
          if (!html) return
          const bases = Array.from(html.children).filter((el): el is HTMLElement => el.classList.contains('base'))
          if (bases.length > 1) {
            let firstTop: number | null = null
            let wrapped = false
            for (const base of bases) {
              const rect = base.getBoundingClientRect()
              if (rect.height === 0) continue
              if (firstTop === null) firstTop = rect.top
              else if (Math.abs(rect.top - firstTop) > Math.max(8, rect.height * 0.6)) {
                wrapped = true
                break
              }
            }
            if (wrapped) dom.classList.add('math-wrapped')
          }
          const domRect = dom.getBoundingClientRect()
          if (domRect.width === 0 || domRect.height === 0) return
          const ink = inkBounds(html)
          if (!ink) return
          const extraTop = Math.ceil(domRect.top - ink.top)
          const extraBottom = Math.ceil(ink.bottom - domRect.bottom)
          if (extraTop > 1) dom.style.paddingTop = `${extraTop}px`
          if (extraBottom > 1) dom.style.paddingBottom = `${extraBottom}px`
        }
        const draw = () => {
          paintMath(dom, body, typeof current.attrs.latex === 'string' ? current.attrs.latex : '', block)
          dom.classList.toggle('selected', selected)
          applyGaps()
          applyLatex()
          syncSpacing()
        }
        draw()
        const onDoc = () => {
          applyGaps()
          applyLatex()
          syncSpacing()
        }
        const hostElement = () => {
          if (editor.isDestroyed) return null
          try {
            return editor.view.dom
          } catch {
            return null
          }
        }
        editor.on('transaction', onDoc)
        const observer =
          typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                const host = hostElement()
                if (!host) return
                const width = host.clientWidth
                if (width === lastHostWidth) return
                lastHostWidth = width
                syncSpacing()
              })
            : null
        const frame = requestAnimationFrame(() => {
          const host = hostElement()
          if (host) {
            lastHostWidth = host.clientWidth
            observer?.observe(host)
          }
          onDoc()
        })
        dom.addEventListener('dblclick', (event) => {
          event.preventDefault()
          event.stopPropagation()
          const latex = typeof current.attrs.latex === 'string' ? current.attrs.latex : ''
          mathHost.open?.({
            latex,
            display: block,
            apply: (next, nextDisplay) => {
              const pos = typeof getPos === 'function' ? getPos() : undefined
              if (typeof pos !== 'number') return
              const typeName = nextDisplay ? 'mathBlock' : 'mathInline'
              const type = editor.schema.nodes[typeName]
              if (!type) return
              const tr = editor.state.tr
              const formatId = typeof current.attrs.formatId === 'string' && current.attrs.formatId ? current.attrs.formatId : null
              if (typeName === current.type.name) tr.setNodeMarkup(pos, undefined, { ...current.attrs, latex: next })
              else tr.replaceWith(pos, pos + current.nodeSize, type.create(formatId ? { latex: next, formatId } : { latex: next }))
              editor.view.dispatch(tr)
            },
          })
        })
        return {
          dom,
          ignoreMutation: () => true,
          update: (updated: { type: { name: string }; attrs: { latex?: string; formatId?: string | null } }) => {
            if (updated.type.name !== name) return false
            current = updated as typeof current
            draw()
            return true
          },
          selectNode() {
            selected = true
            dom.classList.add('selected')
          },
          deselectNode() {
            selected = false
            dom.classList.remove('selected')
          },
          destroy() {
            cancelAnimationFrame(frame)
            observer?.disconnect()
            editor.off('transaction', onDoc)
          },
        }
      }
    },
  })
}

const MathInline = mathNode('mathInline', false)
const MathBlock = mathNode('mathBlock', true)

function firstFormatId(node: ProseMirrorNode) {
  let found: string | null = null
  node.descendants((child) => {
    if (found) return false
    if (child.isText) {
      const mark = child.marks.find((item) => item.type.name === 'textFormat')
      const id = mark?.attrs.formatId
      if (typeof id === 'string' && id) {
        found = id
        return false
      }
      return
    }
    if (child.type.name === 'mathInline' || child.type.name === 'mathBlock') {
      const id = child.attrs.formatId
      if (typeof id === 'string' && id) {
        found = id
        return false
      }
    }
  })
  return found
}

function paragraphCount(doc: { descendants: (f: (node: { type: { name: string } }) => void) => void }) {
  let count = 0
  doc.descendants((node) => {
    if (node.type.name === 'paragraph') count += 1
  })
  return count
}

const ScriptFormat = Extension.create({
  name: 'scriptFormat',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('scriptFormat'),
        filterTransaction(tr, state) {
          return allowsTextChange(tr, state)
        },
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null
          if (transactions.some((tr) => tr.getMeta('history$') || tr.storedMarksSet)) return null
          const { selection } = newState
          if (!selection.empty) return null
          const parent = selection.$from.parent
          if (parent.type.name !== 'paragraph' || parent.content.size !== 0) return null
          if (cursorFormatId(newState)) return null
          const oldFormat = cursorFormatId(oldState)
          if (!oldFormat) return null
          if (paragraphCount(newState.doc) <= paragraphCount(oldState.doc)) return null
          const markType = newState.schema.marks.textFormat
          if (!markType) return null
          return newState.tr.addStoredMark(markType.create({ formatId: oldFormat }))
        },
        props: {
          transformPasted(slice, view) {
            const formatId = cursorFormatId(view.state)
            return decorateSliceWithFormat(slice, formatId, view.state.schema.marks.textFormat)
          },
          decorations(state) {
            const decorations: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (node.type.name === 'listItem') {
                const formats = formatsForStyle(firstFormatId(node))
                if (formats) {
                  const family = scopeFamily(formats, 'number') ?? letterFormat(formats).fontFamily
                  const icon = normalizeBulletIcon(formats.bulletIcon)
                  decorations.push(
                    Decoration.node(pos, pos + node.nodeSize, {
                      style: `--marker-size:${formats.fontSize}pt;--marker-family:${cssFamily(family)};--marker-gutter:${(formats.fontSize * 2).toFixed(2)}pt;--marker-bullet:${icon};--marker-bullet-mask:${bulletMask(icon)}`,
                    }),
                  )
                }
              }
              if (!node.isText || !node.text) return
              if (node.marks.some((mark) => mark.type.name === 'link')) return
              const mark = node.marks.find((item) => item.type.name === 'textFormat')
              const formats = formatsForStyle(mark?.attrs.formatId)
              if (!formats?.segments.length) return
              let index = 0
              let start = 0
              let style = ''
              const paint = (end: number, current: string) => {
                if (end <= start) return
                decorations.push(Decoration.inline(pos + start, pos + end, { style: current }))
              }
              for (const char of node.text) {
                const next = formatStyle(formatFor(char, formats))
                if (index === 0) style = next
                else if (next !== style) {
                  paint(index, style)
                  start = index
                  style = next
                }
                index += char.length
              }
              paint(index, style)
            })
            const { selection } = state
            if (!selection.empty && !(selection instanceof NodeSelection)) {
              state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
                if (node.type.name !== 'mathInline' && node.type.name !== 'mathBlock') return
                if (pos >= selection.from && pos + node.nodeSize <= selection.to) {
                  decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'math-selected' }))
                }
                return false
              })
            }
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})

function blockIsBlank(node: ProseMirrorNode): boolean {
  if (node.type.name === 'mathInline' || node.type.name === 'mathBlock') return false
  if (node.isText) return !node.text?.trim()
  let blank = true
  node.forEach((child) => {
    if (!blockIsBlank(child)) blank = false
  })
  return blank
}

function sameList(left: ProseMirrorNode, right: ProseMirrorNode) {
  if (left.type !== right.type) return false
  if (left.type.name !== 'orderedList' && left.type.name !== 'bulletList') return false
  if (left.type.name !== 'orderedList') return true
  const start = typeof right.attrs.start === 'number' ? right.attrs.start : 1
  return start === 1 && (left.attrs.type ?? null) === (right.attrs.type ?? null)
}

const JoinLists = Extension.create({
  name: 'joinLists',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('joinLists'),
        appendTransaction(transactions, _old, state) {
          const blanks: { from: number; to: number; content: ProseMirrorNode[] }[] = []
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'orderedList' && node.type.name !== 'bulletList') return
            if (!blockIsBlank(node)) return
            const content: ProseMirrorNode[] = []
            node.forEach((item) => item.forEach((child) => content.push(child)))
            blanks.push({ from: pos, to: pos + node.nodeSize, content })
            return false
          })
          const tr = state.tr.setMeta('scriptFormat', true)
          if (transactions.every((item) => item.getMeta('addToHistory') === false)) tr.setMeta('addToHistory', false)
          for (const range of blanks.sort((left, right) => right.from - left.from)) {
            tr.replaceWith(range.from, range.to, range.content.length ? range.content : state.schema.nodes.paragraph.create())
          }
          const points: number[] = []
          tr.doc.descendants((node, pos) => {
            let offset = pos + 1
            let previous: ProseMirrorNode | null = null
            for (let index = 0; index < node.childCount; index += 1) {
              const child = node.child(index)
              if (previous && sameList(previous, child)) points.push(offset)
              previous = child
              offset += child.nodeSize
            }
          })
          const aligns: { pos: number; attrs: Record<string, unknown> }[] = []
          tr.doc.descendants((node, pos) => {
            if (node.type.name !== 'paragraph' || !blockIsBlank(node)) return
            const align = node.attrs.textAlign
            if (align !== 'center' && align !== 'right' && align !== 'justify') return
            aligns.push({ pos, attrs: { ...node.attrs, textAlign: 'left' } })
          })
          if (!blanks.length && !points.length && !aligns.length) return null
          for (const item of aligns.sort((left, right) => right.pos - left.pos)) tr.setNodeMarkup(item.pos, undefined, item.attrs)
          for (const point of points.sort((left, right) => right - left)) tr.join(point)
          return tr.steps.length ? tr : null
        },
      }),
    ]
  },
})

const FormattedBulletList = BulletList.extend({
  addCommands() {
    const parent = this.parent?.()
    return {
      ...parent,
      toggleBulletList: () => (props) => {
        if (!canMakeList(props.state, 'bulletList')) return false
        return parent?.toggleBulletList?.()(props) ?? false
      },
    }
  },
  addInputRules() {
    return []
  },
})

const FormattedOrderedList = OrderedList.extend({
  addCommands() {
    const parent = this.parent?.()
    return {
      ...parent,
      toggleOrderedList: () => (props) => {
        if (!canMakeList(props.state, 'orderedList')) return false
        return parent?.toggleOrderedList?.()(props) ?? false
      },
    }
  },
  addInputRules() {
    return []
  },
  addProseMirrorPlugins() {
    const guard = new Plugin({
      key: new PluginKey('orderedListFormat'),
      props: {
        handlePaste(view, event) {
          if (canMakeList(view.state, 'orderedList')) return
          const html = event.clipboardData?.getData('text/html') ?? ''
          if (html.trim()) return
          const text = event.clipboardData?.getData('text/plain') ?? ''
          if (!/^(\s*)(\d+|[a-zA-Z]+)[.)]\s+/m.test(text)) return
          return false
        },
      },
    })
    return [...(this.parent?.() ?? []), guard]
  },
})

export function editorExtensions() {
  return [
    StarterKit.configure({
      heading: false,
      bulletList: false,
      orderedList: false,
      link: { openOnClick: false, autolink: true },
    }),
    FormattedBulletList,
    FormattedOrderedList,
    TextFormat,
    TextAlign.extend({
      addCommands() {
        const parent = this.parent?.()
        return {
          ...parent,
          setTextAlign: (alignment: string) => (props) => {
            if (!selectionHasText(props.state)) return false
            return parent?.setTextAlign?.(alignment)(props) ?? false
          },
        }
      },
    }).configure({
      types: ['paragraph'],
      defaultAlignment: 'left',
    }),
    MathInline,
    MathBlock,
    ScriptFormat,
    JoinLists,
  ]
}
