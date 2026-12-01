export type MathEdit = {
  latex: string
  display: boolean
  apply: (latex: string, display: boolean) => void
}

export const mathHost: { open: ((edit: MathEdit) => void) | null } = { open: null }
