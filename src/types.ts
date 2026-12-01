import type { JSONContent } from '@tiptap/core'
import type { ParagraphFormats, ParagraphStyle } from './settings.ts'

export type DocumentRecord = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  content: JSONContent
  formats?: ParagraphFormats | null
  styles?: ParagraphStyle[] | null
  emptyLineSpacing?: number
}

export type DocumentSummary = Pick<DocumentRecord, 'id' | 'title' | 'updatedAt'>

export type SaveState = 'saved' | 'saving' | 'error'
