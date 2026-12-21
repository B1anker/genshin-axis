import React, { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'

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
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={dark ? '切换浅色主题' : '切换深色主题'}
      title={dark ? '切换浅色主题' : '切换深色主题'}
      onClick={toggle}
      className={className}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  )
}
