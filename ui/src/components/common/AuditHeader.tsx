import type { ReactNode } from 'react'
import { ThemeToggleButton } from '@/lib/theme'

export function AuditHeader({ children }: { children: ReactNode }) {
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex min-h-16 w-[min(1152px,93%)] items-center gap-2 py-2 sm:gap-3">
        <a href="/" className="w-16 shrink-0 sm:w-20">
          <img src="/yuanzhou-light.svg" className="dark:hidden" alt="原轴" width="1178" height="632" />
          <img src="/yuanzhou-dark.svg" className="hidden dark:block" alt="原轴" width="1178" height="632" />
        </a>
        <nav className="ml-auto flex flex-wrap items-center justify-end gap-1.5 max-sm:gap-x-0.5 max-sm:[&_a]:px-1">
          {children}
          <ThemeToggleButton className="text-muted-foreground hover:text-foreground" />
        </nav>
      </div>
    </header>
  )
}
