import { Check, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { LOCALES, useLocale, useT } from '@/lib/i18n'

export function LanguageSwitcher({
  className = '',
  compact = false,
  variant = 'button',
}: {
  className?: string
  compact?: boolean
  variant?: 'button' | 'nav'
}) {
  const [locale, updateLocale] = useLocale()
  const t = useT()
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'nav' ? (
          <button
            type="button"
            aria-label={t('lang.switch')}
            title={`${t('lang.label')}: ${current.label}`}
            className={className}
          >
            <Globe />
            {!compact && <span>{current.short}</span>}
          </button>
        ) : (
          <Button
            variant="ghost"
            size={compact ? 'icon-sm' : 'sm'}
            aria-label={t('lang.switch')}
            title={`${t('lang.label')}: ${current.label}`}
            className={className}
          >
            <Globe className="size-4" />
            {!compact && <span className="hidden sm:inline text-xs font-medium">{current.short}</span>}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        {LOCALES.map((item) => (
          <DropdownMenuItem key={item.code} onSelect={() => updateLocale(item.code)}>
            <span className="flex-1">{item.label}</span>
            {item.code === locale && <Check className="size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
