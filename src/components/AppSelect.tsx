import { Check, ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

export interface AppSelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

export interface AppSelectProps {
  value: string
  options: AppSelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  size?: 'xs' | 'sm' | 'md'
  className?: string
  menuClassName?: string
  ariaLabel?: string
  title?: string
}

const SIZE_CLASSES: Record<NonNullable<AppSelectProps['size']>, string> = {
  xs: 'h-6 px-2 text-[11px]',
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-9 px-3 text-xs',
}

function firstEnabledIndex(options: AppSelectOption[]): number {
  const idx = options.findIndex((o) => !o.disabled)
  return idx === -1 ? 0 : idx
}

function selectedIndexOf(options: AppSelectOption[], value: string): number {
  const idx = options.findIndex((o) => o.value === value)
  return idx === -1 ? firstEnabledIndex(options) : idx
}

function stepEnabled(options: AppSelectOption[], from: number, dir: 1 | -1): number {
  if (options.length === 0) return 0
  for (let step = 1; step <= options.length; step++) {
    const idx = (from + dir * step + options.length * step) % options.length
    if (!options[idx]?.disabled) return idx
  }
  return from
}

export default function AppSelect({
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  size = 'sm',
  className,
  menuClassName,
  ariaLabel,
  title,
}: AppSelectProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(() => selectedIndexOf(options, value))
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})

  const selectedOption = options.find((o) => o.value === value)
  const displayLabel = selectedOption?.label ?? placeholder ?? ''

  const computePosition = useCallback((): CSSProperties | null => {
    const trigger = triggerRef.current
    if (!trigger) return null
    const rect = trigger.getBoundingClientRect()
    const neededHeight = Math.min(260, options.length * 36 + 16)
    const spaceBelow = window.innerHeight - rect.bottom - 6
    const spaceAbove = rect.top - 6
    const flipUp = spaceBelow < neededHeight && spaceAbove > spaceBelow
    const maxLeft = window.innerWidth - 8 - rect.width
    const left = Math.max(8, Math.min(rect.left, maxLeft))
    const style: CSSProperties = {
      position: 'fixed',
      left,
      minWidth: rect.width,
      maxWidth: window.innerWidth - 16,
      zIndex: 70,
    }
    if (flipUp) {
      style.bottom = window.innerHeight - rect.top + 6
    } else {
      style.top = rect.bottom + 6
    }
    return style
  }, [options.length])

  const reposition = useCallback(() => {
    const next = computePosition()
    if (next) setMenuStyle(next)
  }, [computePosition])

  const openMenu = useCallback(() => {
    if (disabled) return
    setHighlightedIndex(selectedIndexOf(options, value))
    const next = computePosition()
    if (next) setMenuStyle(next)
    setOpen(true)
  }, [computePosition, disabled, options, value])

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const selectIndex = useCallback(
    (index: number) => {
      const opt = options[index]
      if (!opt || opt.disabled) return
      onChange(opt.value)
      setOpen(false)
      triggerRef.current?.focus()
    },
    [onChange, options],
  )

  // Re-measure once the portal menu exists so a naturally wider menu can be
  // shifted left instead of overflowing the right viewport edge.
  useLayoutEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const trigger = triggerRef.current
    if (!menu || !trigger) return
    const next = computePosition()
    if (next) {
      if (typeof next.left === 'number') menu.style.left = `${next.left}px`
      if (typeof next.top === 'number') menu.style.top = `${next.top}px`
      else menu.style.top = ''
      if (typeof next.bottom === 'number') menu.style.bottom = `${next.bottom}px`
      else menu.style.bottom = ''
      if (typeof next.minWidth === 'number') menu.style.minWidth = `${next.minWidth}px`
      if (typeof next.maxWidth === 'number') menu.style.maxWidth = `${next.maxWidth}px`
    }
    const menuRect = menu.getBoundingClientRect()
    const overflow = menuRect.right - (window.innerWidth - 8)
    if (overflow > 0) {
      const rect = trigger.getBoundingClientRect()
      menu.style.left = `${Math.max(8, rect.left - overflow)}px`
    }
    const selectedIdx = selectedIndexOf(options, value)
    menu
      .querySelector<HTMLElement>(`[data-index="${selectedIdx}"]`)
      ?.scrollIntoView({ block: 'nearest' })
    // Only on open; width/options-height changes are handled by resize/scroll below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      closeMenu(false)
    }
    const onResize = () => reposition()
    const onScroll = () => reposition()
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, closeMenu, reposition])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeMenu(true)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        setHighlightedIndex((prev) => stepEnabled(options, prev, 1))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setHighlightedIndex((prev) => stepEnabled(options, prev, -1))
      } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault()
        e.stopPropagation()
        selectIndex(highlightedIndex)
      } else if (e.key === 'Tab') {
        closeMenu(false)
      }
    }
    // Capture phase: an open AppSelect handles Escape/Enter/Space before
    // page-level global shortcut listeners (bubble phase on window).
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, closeMenu, options, highlightedIndex, selectIndex])

  useEffect(() => {
    if (!open) return
    menuRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlightedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [highlightedIndex, open])

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      openMenu()
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-app-select-trigger="true"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sunken)] text-[var(--text)] transition-colors hover:border-[var(--border2)] hover:bg-[var(--panel)] focus:border-[rgb(var(--acc)/0.75)] focus:ring-2 focus:ring-[rgb(var(--acc)/0.16)] focus:outline-none ${
          open ? 'border-[rgb(var(--acc)/0.75)] ring-2 ring-[rgb(var(--acc)/0.16)]' : ''
        } ${SIZE_CLASSES[size]} ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${className ?? ''}`}
      >
        <span className={`truncate ${selectedOption ? '' : 'text-[var(--faint)]'}`}>{displayLabel}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-[var(--faint)] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            data-app-select-menu="true"
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            className={`z-[70] max-h-64 overflow-y-auto rounded-xl border border-[var(--border2)] bg-[var(--panel)] p-1 shadow-xl backdrop-blur-md [scrollbar-width:thin] ${menuClassName ?? ''}`}
          >
            {options.map((opt, index) => {
              const isSelected = opt.value === value
              const isHighlighted = index === highlightedIndex
              return (
                <button
                  key={`${opt.value}-${index}`}
                  type="button"
                  role="option"
                  data-index={index}
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => {
                    if (!opt.disabled) setHighlightedIndex(index)
                  }}
                  onClick={() => selectIndex(index)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text)] transition-colors ${
                    isHighlighted && !opt.disabled ? 'bg-[var(--sunken)]' : ''
                  } hover:bg-[var(--sunken)] ${
                    isSelected ? 'bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]' : ''
                  } ${opt.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{opt.label}</span>
                    {opt.description ? (
                      <span className="mt-0.5 block text-[10px] font-normal text-[var(--faint)]">
                        {opt.description}
                      </span>
                    ) : null}
                  </span>
                  {isSelected ? (
                    <Check className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <span className="size-3.5 shrink-0" aria-hidden />
                  )}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </>
  )
}
