import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCatalogPart } from '@/lib/catalog'
import { useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { GearImage, RarityStars, SlotIcon } from '@/components/common/GenshinMedia'
import { matchingGear, maxRefine, orderedGear, weaponInfo } from '@shared/team/gear.ts'

const noRecommendations: string[] = []

export function GearPickerDialog({
  partsPath = '',
  open,
  onOpenChange,
  items,
  selected,
  excluded = '',
  initialRefine = 1,
  count = 4,
  recommended = noRecommendations,
  characterName = '',
  onChoose,
}) {
  const t = useT()
  const isWeapons = Boolean(items?.[0]?.weaponType)
  const kind = isWeapons ? t('gear.kindWeapon') : t('gear.kindSet')
  const scope = isWeapons ? items[0].weaponTypeName : t('gear.setCount', { count })

  const all = useMemo(
    () => orderedGear(items ?? [], selected, excluded, recommended),
    [items, excluded, selected, recommended],
  )

  const filters = useMemo(
    () => [
      ['', t('common.all')],
      ['5', t('gear.star', { n: 5 })],
      ['4', t('gear.star', { n: 4 })],
      ...(isWeapons
        ? [
            ['3', t('gear.star', { n: 3 })],
            ['low', t('gear.starLow')],
          ]
        : []),
    ],
    [isWeapons, t],
  )

  const [query, setQuery] = useState('')
  const [starFilter, setStarFilter] = useState('')
  const [currentId, setCurrentId] = useState<string>()
  const [refineState, setRefineState] = useState({ id: selected, rank: initialRefine || 1 })
  const inputRef = useRef(null)
  const gridRef = useRef(null)
  const previewRef = useRef(null)

  useEffect(() => {
    setQuery('')
    setStarFilter('')
    setCurrentId(undefined)
    setRefineState({ id: selected, rank: initialRefine || 1 })
    if (!open) return
    const timer = setTimeout(() => inputRef.current?.focus(), 40)
    return () => clearTimeout(timer)
  }, [open, selected, initialRefine])

  const search = useCatalogPart(
    partsPath,
    open && query.trim() ? 'search-' + (isWeapons ? items[0].weaponType : 'sets') : '',
  )
  const shown = useMemo(
    () => (!open || search.status ? [] : matchingGear(all, query, starFilter, search.data)),
    [open, all, query, starFilter, search.status, search.data],
  )

  const currentItem = useMemo(() => {
    const match = shown.find((x) => x.id === (currentId ?? selected))
    return match ?? shown[0] ?? null
  }, [shown, currentId, selected])
  const detail = useCatalogPart(partsPath, currentItem ? (isWeapons ? 'weapon-' : 'set-') + currentItem.id : '')

  const refineOf = (item) =>
    !item ? 1 : item.id === refineState.id ? refineState.rank : item.id === selected ? initialRefine || 1 : 1
  const refine = refineOf(currentItem)

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0
  }, [query, starFilter])

  useEffect(() => {
    if (previewRef.current) previewRef.current.scrollTop = 0
  }, [currentItem?.id])

  function confirmSelection(item = currentItem) {
    if (!item) return
    const chosenRefine = refineOf(item)
    onOpenChange(false)
    onChoose(item, isWeapons ? Math.min(chosenRefine, maxRefine(item)) : undefined)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="z-[60]"
        className="z-[60] h-[min(46.25rem,92dvh)] w-[min(60rem,96vw)] max-h-[92dvh]"
      >
        <DialogHeader className="flex-wrap gap-y-1">
          <DialogTitle>{t('gear.title', { kind })}</DialogTitle>
          <Badge variant="secondary">
            {!isWeapons && characterName && `${characterName} · `}
            {scope}
          </Badge>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1.65fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1.86fr)_minmax(18.125rem,1fr)] md:grid-rows-1">
          <section className="flex min-h-0 min-w-0 flex-col px-4 pt-3.5 md:px-5 md:pt-4">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={inputRef}
                type="search"
                autoComplete="off"
                aria-label={t('gear.searchAria', { kind })}
                placeholder={isWeapons ? t('gear.searchWeaponPlaceholder') : t('gear.searchSetPlaceholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter' && shown.length === 1) confirmSelection(shown[0])
                  if (e.key === 'ArrowDown') gridRef.current?.querySelector('button')?.focus()
                }}
                className="h-10 border-transparent bg-muted pl-9 focus-visible:border-input focus-visible:bg-card"
              />
            </div>

            <div className="my-3 flex flex-wrap items-center gap-1.5">
              {filters.map(([id, label]) => {
                const active = starFilter === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStarFilter(id)}
                    className={cn(
                      'cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-[var(--info-soft)] text-primary font-semibold'
                        : 'text-muted-foreground hover:bg-muted',
                    )}
                  >
                    {label}
                  </button>
                )
              })}
              <small className="ml-auto text-xs text-muted-foreground" role="status">
                {isWeapons
                  ? t('gear.countWeapon', { count: shown.length })
                  : t('gear.countSet', { count: shown.length })}
              </small>
            </div>

            <div
              ref={gridRef}
              role="group"
              aria-label={t('gear.listAria', { kind })}
              className="mo-cascade grid flex-1 content-start grid-cols-3 gap-2 overflow-y-auto pb-4 pr-1 sm:grid-cols-4 thin-scrollbar"
            >
              {search.status ? (
                <div className="col-span-full text-xs">{search.status}</div>
              ) : shown.length ? (
                shown.map((item) => {
                  const pressed = currentItem?.id === item.id
                  const suggested = recommended.includes(item.id)
                  const summary =
                    item.summary ??
                    (isWeapons ? weaponInfo(item).stat : item.bonuses.find((b) => b.count === 2)?.description)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.name}
                      aria-label={item.name}
                      aria-description={suggested ? t('gear.recommendedAria', { name: characterName }) : undefined}
                      aria-pressed={pressed}
                      onClick={() => setCurrentId(item.id)}
                      onDoubleClick={() => confirmSelection(item)}
                      className={cn(
                        'relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border p-1.5 pb-2 text-center transition-all duration-150',
                        pressed
                          ? 'border-primary bg-[var(--info-soft)] text-primary shadow-[0_0_0_0.0625rem_var(--primary)]'
                          : 'border-border bg-card hover:border-primary/45 hover:bg-accent/35',
                        'active:scale-[0.98]',
                      )}
                    >
                      <div className={cn('relative w-full', !isWeapons && 'grid [&_img]:min-h-0')}>
                        <GearImage item={item} className="!h-[4.75rem] !w-full !aspect-auto rounded-lg p-1.5" />
                        {suggested && (
                          <span className="absolute top-1 left-1 rounded-md bg-primary px-1.5 py-0.5 text-[0.6875rem] font-semibold text-primary-foreground">
                            {t('gear.recommended')}
                          </span>
                        )}
                        {item.id === selected && (
                          <span
                            className={cn(
                              'absolute left-1 rounded-md bg-foreground/80 px-1.5 py-0.5 text-[0.625rem] text-background',
                              suggested ? 'bottom-1' : 'top-1',
                            )}
                          >
                            {t('gear.equipped')}
                          </span>
                        )}
                        {pressed && (
                          <span className="mo-pop absolute top-1 right-1 inline-flex size-4.5 items-center justify-center rounded-full bg-primary text-white shadow-[0_0_0_0.125rem_white]">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                      <strong className="w-full truncate text-xs font-semibold leading-tight">{item.name}</strong>
                      <small className="w-full truncate text-[0.6875rem] font-normal text-muted-foreground">
                        {summary || t('gear.noSubstat')}
                      </small>
                    </button>
                  )
                })
              ) : (
                <div className="col-span-full py-12 text-center text-xs leading-relaxed text-muted-foreground">
                  {t('gear.emptyLine1')}
                  <br />
                  {t('gear.emptyLine2')}
                </div>
              )}
            </div>
          </section>

          <aside
            ref={previewRef}
            aria-label={t('gear.detailAria')}
            aria-live="polite"
            className="overflow-y-auto border-t border-border bg-muted/45 p-4 md:border-t-0 md:border-l md:p-5 thin-scrollbar"
          >
            {detail.status ? (
              detail.status
            ) : currentItem ? (
              <GearDetailPreview
                key={currentItem.id}
                item={detail.data ? { ...currentItem, ...detail.data } : currentItem}
                isWeapons={isWeapons}
                refine={refine}
                count={count}
                onRefineChange={(r) => currentItem && setRefineState({ id: currentItem.id, rank: r })}
              />
            ) : (
              <p className="py-12 text-center text-xs text-muted-foreground">{t('gear.noPreview')}</p>
            )}
          </aside>
        </div>

        <DialogFooter className="justify-between">
          <span className="mr-auto text-xs text-muted-foreground">
            {excluded ? t('gear.excludedHint') : t('gear.clickHint')}
          </span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!currentItem} onClick={() => confirmSelection(currentItem)}>
            {t('gear.choose', { kind: isWeapons ? t('gear.kindWeapon') : t('gear.kindSet') })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GearDetailPreview({ item, isWeapons, refine, count, onRefineChange }) {
  const t = useT()
  if (isWeapons) {
    const { level, atk, stat, value } = weaponInfo(item)
    const maxR = maxRefine(item)
    const rank = Math.min(refine, maxR)
    return (
      <div className="mo-rise space-y-4">
        <div className="flex items-center gap-3.5 border-b border-border pb-4">
          <GearImage item={item} className="mo-gleam !w-20 rounded-xl" />
          <div className="min-w-0">
            <small className="text-xs text-muted-foreground">
              {item.weaponTypeName} · Lv.{level}
            </small>
            <h2 className="my-0.5 text-base font-semibold leading-snug text-foreground">{item.name}</h2>
            <RarityStars item={item} className="text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-0.5 text-xs text-muted-foreground">
            <span>{t('gear.baseAtk')}</span>
            <b className="text-lg font-bold text-foreground">{atk}</b>
          </div>
          {stat && (
            <div className="grid gap-0.5 text-xs text-muted-foreground">
              <span>{stat}</span>
              <b className="text-lg font-bold text-foreground">{value}</b>
            </div>
          )}
        </div>

        {item.effects.length > 1 && (
          <div
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
            role="group"
            aria-label={t('gear.refineGroupAria')}
          >
            <span>{t('gear.refine')}</span>
            {item.effects.map((_, i) => {
              const r = i + 1
              const pressed = rank === r
              return (
                <button
                  key={r}
                  type="button"
                  aria-label={t('gear.refineAria', { r })}
                  aria-pressed={pressed}
                  onClick={() => onRefineChange(r)}
                  className={cn(
                    'w-7 cursor-pointer rounded-md py-1 text-center font-medium transition-colors',
                    pressed ? 'bg-primary text-primary-foreground' : 'bg-secondary text-foreground hover:bg-accent',
                  )}
                >
                  {r}
                </button>
              )
            })}
          </div>
        )}

        {item.passive ? (
          <div>
            <h3 className="text-sm font-semibold text-primary">
              {item.passive}
              <small className="ml-2 font-normal text-muted-foreground">{t('gear.refineLabel', { r: rank })}</small>
            </h3>
            <p className="mt-1.5 whitespace-pre-line text-xs leading-7 text-foreground/85">
              {item.effects[rank - 1] ?? ''}
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t('gear.noPassive')}</p>
        )}
      </div>
    )
  }

  return (
    <div className="mo-rise space-y-4">
      <div className="flex items-center gap-3.5 border-b border-border pb-4">
        <GearImage item={item} className="mo-gleam !w-20 rounded-xl" />
        <div className="min-w-0">
          <small className="text-xs text-muted-foreground">{t('gear.kindSet')}</small>
          <h2 className="my-0.5 text-base font-semibold leading-snug text-foreground">{item.name}</h2>
          <RarityStars item={item} className="text-sm" />
        </div>
      </div>

      <div className="space-y-4">
        {item.bonuses.map((b) => {
          const unused = b.count > count
          return (
            <section key={b.count}>
              <h3 className={cn('text-sm font-semibold', unused ? 'text-muted-foreground' : 'text-primary')}>
                {t('gear.setCount', { count: b.count })}
                {unused && <small className="ml-2 font-normal">{t('gear.inactiveBonus')}</small>}
              </h3>
              <p
                className={cn(
                  'mt-1 whitespace-pre-line text-xs leading-7',
                  unused ? 'text-muted-foreground' : 'text-foreground/85',
                )}
              >
                {b.description}
              </p>
            </section>
          )
        })}
      </div>

      <div className="grid gap-2 border-t border-border pt-4">
        {item.pieces.map((p, i) => (
          <span key={i} className="flex items-center gap-2 text-xs text-foreground/85">
            <SlotIcon index={i} />
            {p.name}
          </span>
        ))}
      </div>
    </div>
  )
}
