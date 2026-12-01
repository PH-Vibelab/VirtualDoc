type DocMarkProps = {
  small?: boolean
}

export function DocMark({ small = false }: DocMarkProps) {
  const size = small ? 20 : 28
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <path fill="#3c4043" d="M5.2 3.2h9.1L21.2 10v12.2a1.6 1.6 0 0 1-1.6 1.6H6.8a1.6 1.6 0 0 1-1.6-1.6V4.8a1.6 1.6 0 0 1 1.6-1.6h.4z" />
      <path fill="#dadce0" d="M14.3 3.2 21.2 10h-5.3a1.6 1.6 0 0 1-1.6-1.6V3.2z" />
      <path fill="#fff" d="M8.2 13h9.4v1.35H8.2zm0 2.7h9.4v1.35H8.2zm0 2.7h6.2v1.35H8.2z" />
    </svg>
  )
}
