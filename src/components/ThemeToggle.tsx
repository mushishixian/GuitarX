import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

const STORAGE_KEY = 'guitarx-theme'

export default function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) return saved === 'dark'
    return document.documentElement.classList.contains('dark')
  })

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light')
  }, [dark])

  const toggle = () => setDark((v) => !v)

  return (
    <button
      type="button"
      onClick={toggle}
      title={dark ? '切换到日间模式' : '切换到夜间模式'}
      aria-label={dark ? '切换到日间模式' : '切换到夜间模式'}
      className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--faint)] transition-colors hover:bg-[var(--track)]   dark:hover:bg-[var(--sunken)]"
    >
      {dark ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
    </button>
  )
}
