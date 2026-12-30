import React, { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

const THEME_KEY = 'teyvat.v1.theme'

function getInitialDark() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark') return true
    if (saved === 'light') return false
  } catch {
    /* ignore */
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

export function applyTheme(dark) {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', Boolean(dark))
}

export function useTheme() {
  const [dark, setDark] = useState(() => {
    const v = getInitialDark()
    applyTheme(v)
    return v
  })

  useEffect(() => {
    applyTheme(dark)
    try {
      localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light')
    } catch {
      /* ignore */
    }
  }, [dark])

  return [dark, () => setDark((d) => !d)] as const
}

export function ThemeToggleButton({ className = '' }: { className?: string }) {
  const [dark, toggle] = useTheme()
  const t = useT()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={dark ? t('theme.toLight') : t('theme.toDark')}
      title={dark ? t('theme.toLight') : t('theme.toDark')}
      onClick={toggle}
      className={className}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}
