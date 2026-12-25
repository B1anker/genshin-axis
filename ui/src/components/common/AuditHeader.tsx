import type { ReactNode } from 'react'
import { ThemeToggleButton } from '@/lib/theme'
import { LanguageSwitcher } from '@/components/common/LanguageSwitcher'
import { useT } from '@/lib/i18n'

export function AuditHeader({ children }: { children: ReactNode }) {
  const t = useT()
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex min-h-16 w-[min(72rem,93%)] items-center gap-2 py-2 sm:gap-3">
        <a href="/" className="w-16 shrink-0 sm:w-20">
          <img src="/yuanzhou-light.svg" className="dark:hidden" alt={t('brand.name')} width="1178" height="632" />
          <img src="/yuanzhou-dark.svg" className="hidden dark:block" alt={t('brand.name')} width="1178" height="632" />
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
