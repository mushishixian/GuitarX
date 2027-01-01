import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Check, ChevronDown } from 'lucide-react'

/** Accent themes: utilities use rgb(var(--acc) / alpha), SVG/canvas use var(--acc-hex). */
const ACCENTS = [
  { id: 'violet', label: '紫罗兰', hex: '#8b5cf6', rgb: '139 92 246' },
  { id: 'blue', label: '天蓝', hex: '#2563eb', rgb: '37 99 235' },
  { id: 'rose', label: '玫红', hex: '#e11d48', rgb: '225 29 72' },
  { id: 'orange', label: '橙', hex: '#ea580c', rgb: '234 88 12' },
  { id: 'amber', label: '琥珀', hex: '#d97706', rgb: '217 119 6' },
  { id: 'teal', label: '青绿', hex: '#0d9488', rgb: '13 148 136' },
] as const
type AccentId = (typeof ACCENTS)[number]['id']
const ACCENT_KEY = 'guitarx.accent'

/** Neutral-palette style presets; token values live in index.css under [data-style]. */
const STYLES = [
  { id: 'neutral', label: '冷灰（默认）', swatch: '#fafafa' },
  { id: 'warm', label: '暖纸', swatch: '#faf6ef' },
  { id: 'navy', label: '深蓝夜航', swatch: '#f3f6fa' },
  { id: 'forest', label: '森林', swatch: '#f2f6f0' },
] as const
type StyleId = (typeof STYLES)[number]['id']
const STYLE_KEY = 'guitarx.style'

function loadStyleId(): StyleId {
  try {
    const saved = localStorage.getItem(STYLE_KEY)
    return STYLES.some((s) => s.id === saved) ? (saved as StyleId) : 'neutral'
  } catch {
    return 'neutral'
  }
}

function loadAccentId(): AccentId {
  try {
    const saved = localStorage.getItem(ACCENT_KEY) ?? localStorage.getItem('guitarx.beginner.accent')
    return ACCENTS.some((a) => a.id === saved) ? (saved as AccentId) : 'violet'
  } catch {
    return 'violet'
  }
}

interface AccentContextValue {
  accent: (typeof ACCENTS)[number]
  setAccentId: (id: AccentId) => void
  styleId: StyleId
  setStyleId: (id: StyleId) => void
}

const AccentContext = createContext<AccentContextValue>({
  accent: ACCENTS[0],
  setAccentId: () => undefined,
  styleId: 'neutral',
  setStyleId: () => undefined,
})

export function AccentProvider({ children }: { children: ReactNode }) {
  const [accentId, setAccentId] = useState<AccentId>(loadAccentId)
  const [styleId, setStyleId] = useState<StyleId>(loadStyleId)
  const accent = ACCENTS.find((a) => a.id === accentId) ?? ACCENTS[0]
  useEffect(() => {
    try {
      localStorage.setItem(ACCENT_KEY, accentId)
      localStorage.setItem(STYLE_KEY, styleId)
    } catch {
      // storage unavailable: theme just stays in-memory
    }
  }, [accentId, styleId])
  return (
    <AccentContext.Provider value={{ accent, setAccentId, styleId, setStyleId }}>
      <div
        className="contents"
        data-style={styleId}
        style={{ '--acc': accent.rgb, '--acc-hex': accent.hex } as CSSProperties}
      >
        {children}
      </div>
    </AccentContext.Provider>
  )
}

export default function AccentPicker() {
  const { accent, setAccentId, styleId, setStyleId } = useContext(AccentContext)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="强调颜色与界面风格"
        title="强调颜色与界面风格"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-sm  "
      >
        <span
          className="size-4 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
          style={{ backgroundColor: accent.hex }}
          aria-hidden
        />
        <span className="hidden sm:inline">{accent.label}</span>
        <ChevronDown
          className={`size-3.5 text-[var(--faint)] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="强调颜色"
          className="absolute right-0 top-full z-50 mt-1.5 w-40 overflow-hidden rounded-xl border border-[var(--border2)] bg-[var(--panel)] py-1.5 shadow-2xl shadow-black/20   dark:shadow-black/60"
        >
          <li className="px-3 pb-1 pt-1.5 text-[11px] font-medium text-[var(--faint)]">强调颜色</li>
          {ACCENTS.map((a) => {
            const selected = a.id === accent.id
            return (
              <li key={a.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setAccentId(a.id)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors hover:bg-[var(--sunken)] ${selected ? 'font-medium' : ''}`}
                >
                  <span
                    className="size-4 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                    style={{ backgroundColor: a.hex }}
                    aria-hidden
                  />
                  <span className="flex-1">{a.label}</span>
                  {selected && <Check className="size-4 text-[rgb(var(--acc))]" aria-hidden />}
                </button>
              </li>
            )
          })}
          <li className="mt-1.5 border-t border-[var(--border)] px-3 pb-1 pt-2 text-[11px] font-medium text-[var(--faint)]">
            界面风格
          </li>
          {STYLES.map((s) => {
            const selected = s.id === styleId
            return (
              <li key={s.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setStyleId(s.id)
                    setOpen(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors hover:bg-[var(--sunken)] ${selected ? 'font-medium' : ''}`}
                >
                  <span
                    className="size-4 shrink-0 rounded ring-1 ring-black/10 dark:ring-white/20"
                    style={{ backgroundColor: s.swatch }}
                    aria-hidden
                  />
                  <span className="flex-1">{s.label}</span>
                  {selected && <Check className="size-4 text-[rgb(var(--acc))]" aria-hidden />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
