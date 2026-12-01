import type { Editor } from '@tiptap/react'

export function setLink(editor: Editor, t: (key: string) => string) {
  const previous = editor.getAttributes('link').href
  const entered = window.prompt(t('link.prompt'), typeof previous === 'string' ? previous : 'https://')
  if (entered === null) return
  const href = entered.trim()
  if (!href) {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  if (!/^(https?:\/\/|mailto:)/i.test(href)) {
    window.alert(t('link.invalid'))
    return
  }
  const chain = editor.chain().focus()
  if (editor.state.selection.empty) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
  else chain.extendMarkRange('link').setLink({ href }).run()
}
