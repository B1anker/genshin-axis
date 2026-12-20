import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCatalogPart } from '@/lib/catalog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { GearImage, RarityStars, SlotIcon } from '@/components/common/GenshinMedia'
import { matchingGear, maxRefine, orderedGear, weaponInfo } from '@public/gear.ts'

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
  const isWeapons = Boolean(items?.[0]?.weaponType)
  const kind = isWeapons ? '武器' : '圣遗物套装'
  const scope = isWeapons ? items[0].weaponTypeName : `${count} 件套`

  const all = useMemo(
    () => orderedGear(items ?? [], selected, excluded, recommended),
    [items, excluded, selected, recommended]
  )

  const filters = useMemo(
    () => [
      ['', '全部'],
      ['5', '5 星'],
      ['4', '4 星'],
      ...(isWeapons
        ? [
            ['3', '3 星'],
            ['low', '1–2 星'],
          ]
        : []),
    ],
    [isWeapons]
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

  const search = useCatalogPart(partsPath, open && query.trim() ? 'search-' + (isWeapons ? items[0].weaponType : 'sets') : '')
  const shown = useMemo(
    () => !open || search.status ? [] : matchingGear(all, query, starFilter, search.data),
    [open, all, query, starFilter, search.status, search.data]
  )

  const currentItem = useMemo(() => {
    const match = shown.find(x => x.id === (currentId ?? selected))
    return match ?? shown[0] ?? null
  }, [shown, currentId, selected])
  const detail = useCatalogPart(partsPath, currentItem ? (isWeapons ? 'weapon-' : 'set-') + currentItem.id : '')

  const refineOf = item =>
    !item
      ? 1
      : item.id === refineState.id
        ? refineState.rank
        : item.id === selected
          ? initialRefine || 1
          : 1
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
        className="z-[60] h-[min(740px,92dvh)] w-[min(960px,96vw)] max-h-[92dvh]"
      >
        <DialogHeader className="flex-wrap gap-y-1">
          <DialogTitle>选择{kind}</DialogTitle>
          <Badge variant="secondary">
            {!isWeapons && characterName && `${characterName} · `}{scope}
          </Badge>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1.65fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1.86fr)_minmax(290px,1fr)] md:grid-rows-1">
          <section className="flex min-h-0 min-w-0 flex-col px-4 pt-3.5 md:px-5 md:pt-4">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#69808e]" />
              <Input
                ref={inputRef}
                type="search"
                autoComplete="off"
                aria-label={`搜索${kind}`}
                placeholder={
                  isWeapons ? '搜索武器、副属性或特效' : '搜索套装名称或效果，如精通、充能'
                }
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter' && shown.length === 1) confirmSelection(shown[0])
                  if (e.key === 'ArrowDown') gridRef.current?.querySelector('button')?.focus()
                }}
                className="h-10 border-transparent bg-[#f4f7f8] pl-9 focus-visible:border-input focus-visible:bg-white"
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
                        ? 'bg-[#e0f3f0] text-[#016a60] font-semibold'
                        : 'text-[#4c6475] hover:bg-muted'
                    )}
                  >
                    {label}
                  </button>
                )
              })}
              <small className="ml-auto text-xs text-muted-foreground" role="status">
                {shown.length}
                {isWeapons ? ' 把' : ' 套'}
              </small>
            </div>

            <div
              ref={gridRef}
              role="group"
              aria-label={`${kind}列表`}
              className="grid flex-1 content-start grid-cols-3 gap-2 overflow-y-auto pb-4 pr-1 sm:grid-cols-4 thin-scrollbar"
            >
              {search.status ? (
                <div className="col-span-full text-xs">{search.status}</div>
              ) : shown.length ? (
                shown.map(item => {
                  const pressed = currentItem?.id === item.id
                  const suggested = recommended.includes(item.id)
                  const summary = item.summary ?? (isWeapons
                    ? weaponInfo(item).stat
                    : item.bonuses.find(b => b.count === 2)?.description)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.name}
                      aria-label={item.name}
                      aria-description={suggested ? `${characterName}推荐套装` : undefined}
                      aria-pressed={pressed}
                      onClick={() => setCurrentId(item.id)}
                      onDoubleClick={() => confirmSelection(item)}
                      className={cn(
                        'relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border p-1.5 pb-2 text-center transition-all duration-150',
                        pressed
                          ? 'border-primary bg-[#ebf8f6] text-[#065c56] shadow-[0_0_0_1px_var(--primary)]'
                          : 'border-[#e2e8eb] bg-white hover:border-[#9ac6bf] hover:bg-[#f8fbfa]',
                        'active:scale-[0.98]'
                      )}
                    >
                      <div className={cn('relative w-full', !isWeapons && 'grid [&_img]:min-h-0')}>
                        <GearImage
                          item={item}
                          className="!h-[76px] !w-full !aspect-auto rounded-lg p-1.5"
                        />
                        {suggested && (
                          <span className="absolute top-1 left-1 rounded-md bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
                            推荐
                          </span>
                        )}
                        {item.id === selected && (
                          <span className={cn(
                            'absolute left-1 rounded-md bg-[#283846]/80 px-1.5 py-0.5 text-[10px] text-white',
                            suggested ? 'bottom-1' : 'top-1'
                          )}>
                            已装备
                          </span>
                        )}
                        {pressed && (
                          <span className="absolute top-1 right-1 inline-flex size-4.5 items-center justify-center rounded-full bg-primary text-white shadow-[0_0_0_2px_white]">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                      <strong className="w-full truncate text-xs font-semibold leading-tight">
                        {item.name}
                      </strong>
                      <small className="w-full truncate text-[11px] font-normal text-[#607180]">
                        {summary || '无副属性'}
                      </small>
                    </button>
                  )
                })
              ) : (
                <div className="col-span-full py-12 text-center text-xs leading-relaxed text-muted-foreground">
                  没有匹配的装备
                  <br />
                  试试其他关键词或星级
                </div>
              )}
            </div>
          </section>

          <aside
            ref={previewRef}
            aria-label="装备详情"
            aria-live="polite"
            className="overflow-y-auto border-t border-border bg-[#f6f8f8] p-4 md:border-t-0 md:border-l md:p-5 thin-scrollbar"
          >
            {detail.status ? detail.status : currentItem ? (
              <GearDetailPreview
                item={detail.data ? { ...currentItem, ...detail.data } : currentItem}
                isWeapons={isWeapons}
                refine={refine}
                count={count}
                onRefineChange={r => currentItem && setRefineState({ id: currentItem.id, rank: r })}
              />
            ) : (
              <p className="py-12 text-center text-xs text-muted-foreground">没有可预览的装备</p>
            )}
          </aside>
        </div>

        <DialogFooter className="justify-between">
          <span className="mr-auto text-xs text-muted-foreground">
            {excluded ? '另一套已从列表排除' : '点击预览，双击直接选用'}
          </span>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={!currentItem} onClick={() => confirmSelection(currentItem)}>
            选用{isWeapons ? '武器' : '套装'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GearDetailPreview({ item, isWeapons, refine, count, onRefineChange }) {
  if (isWeapons) {
    const { level, atk, stat, value } = weaponInfo(item)
    const maxR = maxRefine(item)
    const rank = Math.min(refine, maxR)
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3.5 border-b border-border pb-4">
          <GearImage item={item} className="!w-20 rounded-xl" />
          <div className="min-w-0">
            <small className="text-xs text-muted-foreground">
              {item.weaponTypeName} · Lv.{level}
            </small>
            <h2 className="my-0.5 text-base font-semibold leading-snug text-foreground">
              {item.name}
            </h2>
            <RarityStars item={item} className="text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-0.5 text-xs text-muted-foreground">
            <span>基础攻击力</span>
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
          <div className="flex items-center gap-1.5 text-xs text-[#506978]" role="group" aria-label="选择精炼等级">
            <span>精炼</span>
            {item.effects.map((_, i) => {
              const r = i + 1
              const pressed = rank === r
              return (
                <button
                  key={r}
                  type="button"
                  aria-label={`精炼 ${r} 阶`}
                  aria-pressed={pressed}
                  onClick={() => onRefineChange(r)}
                  className={cn(
                    'w-7 cursor-pointer rounded-md py-1 text-center font-medium transition-colors',
                    pressed
                      ? 'bg-primary text-white'
                      : 'bg-[#e8edef] text-foreground hover:bg-[#d8e2e5]'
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
            <h3 className="text-sm font-semibold text-[#086e63]">
              {item.passive}
              <small className="ml-2 font-normal text-muted-foreground">精炼 {rank} 阶</small>
            </h3>
            <p className="mt-1.5 whitespace-pre-line text-xs leading-7 text-[#435a6b]">
              {item.effects[rank - 1] ?? ''}
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">无武器特效</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3.5 border-b border-border pb-4">
        <GearImage item={item} className="!w-20 rounded-xl" />
        <div className="min-w-0">
          <small className="text-xs text-muted-foreground">圣遗物套装</small>
          <h2 className="my-0.5 text-base font-semibold leading-snug text-foreground">
            {item.name}
          </h2>
          <RarityStars item={item} className="text-sm" />
        </div>
      </div>

      <div className="space-y-4">
        {item.bonuses.map(b => {
          const unused = b.count > count
          return (
            <section key={b.count}>
              <h3 className={cn('text-sm font-semibold', unused ? 'text-muted-foreground' : 'text-[#086e63]')}>
                {b.count} 件套
                {unused && <small className="ml-2 font-normal">当前组合未启用</small>}
              </h3>
              <p className={cn('mt-1 whitespace-pre-line text-xs leading-7', unused ? 'text-muted-foreground' : 'text-[#435a6b]')}>
                {b.description}
              </p>
            </section>
          )
        })}
      </div>

      <div className="grid gap-2 border-t border-border pt-4">
        {item.pieces.map((p, i) => (
          <span key={i} className="flex items-center gap-2 text-xs text-[#435a6b]">
            <SlotIcon index={i} />
            {p.name}
          </span>
        ))}
      </div>
    </div>
  )
}
