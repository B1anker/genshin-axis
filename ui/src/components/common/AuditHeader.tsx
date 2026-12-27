import type { ReactNode } from 'react'
import { ThemeToggleButton } from '@/lib/theme'
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher'
import { BrandLogo } from '@/components/common/Ornaments'

export function AuditHeader({ children }: { children: ReactNode }) {
  return (
    <header className="border-b border-[var(--lab-gold)]/30">
      <div className="mx-auto flex min-h-16 w-[min(72rem,93%)] items-center gap-2 py-2 sm:gap-3">
        <a href="/" className="w-16 shrink-0 sm:w-20">
          <BrandLogo />
        </a>
        <nav className="ml-auto flex flex-wrap items-center justify-end gap-1.5 max-sm:gap-x-0.5 max-sm:[&_a]:px-1">
          {children}
          <LanguageSwitcher className="text-muted-foreground hover:text-foreground" />
          <ThemeToggleButton className="text-muted-foreground hover:text-foreground" />
        </nav>
      </div>
    </header>
  )
}
