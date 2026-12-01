import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

export type SelectOption = {
  value: string
  label: string
}

type SelectMenuProps = {
  value: string
  options: SelectOption[]
  ariaLabel: string
  className?: string
  disabled?: boolean
  onChange: (value: string) => void
}

export function SelectMenu({ value, options, ariaLabel, className, disabled, onChange }: SelectMenuProps) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState<CSSProperties | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = options.find((item) => item.value === value) ?? options[0] ?? null

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const gap = 4
      const margin = 12
      const below = window.innerHeight - rect.bottom - margin
      const above = rect.top - margin
      const up = below < 180 && above > below
      const maxHeight = Math.max(80, Math.min(280, (up ? above : below) - gap))
      setMenuStyle(
        up
          ? { left: rect.left, width: rect.width, bottom: window.innerHeight - rect.top + gap, maxHeight }
          : { left: rect.left, width: rect.width, top: rect.bottom + gap, maxHeight },
      )
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        className={className ? `select-trigger ${className}${open ? ' open' : ''}` : `select-trigger${open ? ' open' : ''}`}
        onClick={() => setOpen((shown) => !shown)}
      >
        <span className="select-value">{current?.label ?? ''}</span>
        <svg className="select-caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && menuStyle
        ? createPortal(
            <div ref={menuRef} className="select-menu" role="listbox" aria-label={ariaLabel} style={menuStyle}>
              {options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  className={option.value === value ? 'select-option active' : 'select-option'}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                  }}
                >
                  <span>{option.label}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
