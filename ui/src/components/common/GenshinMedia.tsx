import React, { useState } from 'react'
import { cn } from '@/lib/utils'
import { Fresh } from './Motion'
import { dec, fmt } from '@shared/format.ts'
import { gameText, localizeElement, useLocale, useT } from '@/lib/i18n'

export const portraitSrc = (char: any): string => char.image || `/icons/characters/${char.icon}.png`

export const compactName = (name) => (name ?? '').replace(/ \((.)元素\)/, '（$1）')

export const rarityOf = (item) => item?.rarity ?? (item?.rarities ? Math.max(...item.rarities) : 5)

const slotPaths = [
  'M12 8C7 2 4 10 8 12C1 14 7 21 11 16C12 23 20 19 16 14C23 15 22 6 16 9C19 3 10 1 12 8Z M12 10a2 2 0 1 1 0 4a2 2 0 1 1 0-4',
  'M4 21L16 8M7 18C4 11 9 6 20 3L19 10L15 12L18 13Q14 19 7 18Z',
  'M5 3H19M5 21H19M7 3V6C7 9 12 10 12 12S7 15 7 18V21M17 3V6C17 9 12 10 12 12S17 15 17 18V21M10 18L12 16L14 18Z',
  'M5 4H19L18 10A6 6 0 0 1 6 10ZM6 8H18M12 15V20M8 21H16',
  'M5 16L3 6L8 10L12 4L16 10L21 6L19 16ZM6 20H18M12 11V13',
]

export function SlotIcon({ index, className }: { index: number; className?: string }) {
  return (
    <svg
      width="1.0625rem"
      height="1.0625rem"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('shrink-0 text-primary/75', className)}
    >
      <path d={slotPaths[index] ?? slotPaths[0]} />
    </svg>
  )
}

export function Avatar({ char, className, lazy = false }: { char: any; className?: string; lazy?: boolean }) {
  const [hidden, setHidden] = useState(false)
  if (!char) return null
  const src = char.image || (char.icon ? `/icons/characters/${char.icon}.png` : '')
  return (
    <span className={cn('avatar', char.element, className)}>
      <span>{gameText(char.name)?.[0] ?? '?'}</span>
      {!hidden && src && (
        <img className="face" alt="" loading={lazy ? 'lazy' : undefined} src={src} onError={() => setHidden(true)} />
      )}
    </span>
  )
}

export function GearImage({ item, className }: { item: any; className?: string }) {
  const [hidden, setHidden] = useState(false)
  if (!item) return <span className={cn('gear-empty', className)}>＋</span>
  const r = rarityOf(item)
  return (
    <span className={cn('gear-image', `rarity-${r}`, className)}>
      {!hidden && item.image && <img src={item.image} alt="" decoding="async" onError={() => setHidden(true)} />}
    </span>
  )
}

export function RarityStars({ item, className }: { item: any; className?: string }) {
  const t = useT()
  if (!item) return null
  const r = rarityOf(item)
  return (
    <span className={cn('stars', `rarity-${r}`, className)} aria-label={t('media.starsAria', { r })}>
      {'★'.repeat(r)}
    </span>
  )
}

const statRate = (k) => k.endsWith('%') || ['er', 'cr', 'cd', 'heal'].includes(k)
export const formatPanelValue = (k, v) => (statRate(k) ? (v * 100).toFixed(1) + '%' : fmt(v))

export function StatGrid({
  char,
  panel,
  columns = 2,
  className,
}: {
  char: any
  panel: any
  columns?: number
  className?: string
}) {
  const [locale] = useLocale()
  const t = useT()
  if (!char || !panel) return null
  const dmgKey = char.element + '%'
  const elemLabel = localizeElement(char.element, locale)
  const statNames = {
    hp: t('stat.hpMax'),
    atk: t('stat.atk'),
    def: t('stat.def'),
    em: t('stat.em'),
    cr: t('stat.cr'),
    cd: t('stat.cd'),
    er: t('stat.er'),
  }
  const rows = [
    ['hp', t('stat.short.hp')],
    ['atk', t('stat.short.atk')],
    ['def', t('stat.short.def')],
    ['em', t('stat.short.em')],
    ['cr', t('stat.short.cr')],
    ['cd', t('stat.short.cd')],
    ['er', t('stat.short.er')],
    [dmgKey, t('stat.short.elemDmg', { elem: elemLabel })],
  ]
  return (
    <span
      className={cn(
        'grid gap-x-4 gap-y-1',
        columns === 4 ? 'grid-cols-2 sm:grid-cols-4 gap-x-6' : 'grid-cols-2',
        className,
      )}
    >
      {rows.map(([k, label]) => {
        const value = formatPanelValue(k, panel.stats[k])
        const full = k === dmgKey ? t('stat.elemDmg', { elem: elemLabel }) : statNames[k]
        return (
          <span
            key={`${char.id}-${k}`}
            title={`${full} ${value}`}
            className="flex items-center justify-between gap-2 text-xs leading-5 whitespace-nowrap text-muted-foreground"
          >
            <span>{label}</span>
            <Fresh as="b" value={value} className="rounded-xs font-semibold text-foreground">
              {value}
            </Fresh>
          </span>
        )
      })}
    </span>
  )
}

export { dec }
