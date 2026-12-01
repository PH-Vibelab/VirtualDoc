export type CompileFormat = 'pdf' | 'html'

export function compileSnapshot(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement
  const style = getComputedStyle(root)
  clone.className = 'doc-body'
  clone.removeAttribute('contenteditable')
  clone.removeAttribute('role')
  clone.style.setProperty('--empty-font-size', style.getPropertyValue('--empty-font-size').trim() || '11pt')
  clone.style.setProperty('--empty-line-spacing', style.getPropertyValue('--empty-line-spacing').trim() || '6pt')
  clone.querySelectorAll<HTMLElement>('[contenteditable]').forEach((node) => node.removeAttribute('contenteditable'))
  clone.querySelectorAll('.math-selected, .selected').forEach((node) => node.classList.remove('math-selected', 'selected'))
  clone.querySelectorAll<HTMLElement>('.math-inline, .math-block').forEach((node) => node.replaceChildren())
  return {
    body: clone.outerHTML,
    emptyFontSize: clone.style.getPropertyValue('--empty-font-size'),
    emptyLineSpacing: clone.style.getPropertyValue('--empty-line-spacing'),
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
