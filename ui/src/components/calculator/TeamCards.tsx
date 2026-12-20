import React, { useState } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, ChevronRight, Loader2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { compactName, GearImage, StatGrid } from '@/components/common/GenshinMedia'
import { cn } from '@/lib/utils'
import { elementNames } from '@public/ui.ts'

function MemberPortraitImg({ char }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  const src = char.image || `/icons/characters/${char.icon}.png`
  return (
    <img
      className="face pointer-events-none absolute -right-2 -bottom-2.5 w-[54%] max-w-[151px] transition-transform duration-200 group-hover:scale-105 drop-shadow-[0_4px_5px_rgba(43,51,65,0.12)]"
      alt=""
      src={src}
      onError={() => setHidden(true)}
    />
  )
}

export function TeamCards({
  db, state, members, starts, panelsState, onEdit, onSwap, onMove, onPanel, onRetry,
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const findSet = id => db.sets.find(s => s.id === id)

  function setSummaryText(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a) return { text: '无套装', icons: [] }
    const sA = findSet(a)
    if (a === b) return { text: `${sA?.name ?? a} ×4`, icons: sA ? [sA] : [] }
    if (b) {
      const sB = findSet(b)
      return { text: `${sA?.name ?? a} + ${sB?.name ?? b}`, icons: [sA, sB].filter(Boolean) }
    }
    return { text: `${sA?.name ?? a} ×2`, icons: sA ? [sA] : [] }
  }

  return (
    <section
      aria-label="四人配装与初始面板"
      className="lab-team grid grid-cols-2 gap-3 min-[880px]:grid-cols-4 lg:gap-4"
    >
      {state.team.map((b, i) => {
        const c = members[i]
        const w = db.weapons.find(x => x.id === b.weapon)
        const panel = panelsState.panels?.[i]
        const setInfo = setSummaryText(b.sets)
        const isDriver = state.driver === b.id
        const isZero = starts[i]
        return (
          <Card
            key={`${b.id}-${i}`}
            draggable
            onDragStart={() => setDragIdx(i)}
            onDragOver={e => e.preventDefault()}
            onDrop={() => {
              if (dragIdx != null && dragIdx !== i) onMove(dragIdx, i)
              setDragIdx(null)
            }}
            onDragEnd={() => setDragIdx(null)}
            className={cn(
              c.element,
              'overflow-hidden transition-opacity',
              dragIdx === i && 'opacity-60 ring-2 ring-primary/40'
            )}
          >
            <button
              type="button"
              aria-label={`配置${c.name}`}
              onClick={() => onEdit(i)}
              className="portrait-banner group relative block h-[106px] sm:h-[122px] w-full cursor-pointer overflow-hidden text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="portrait-marks" aria-hidden="true">
                ✦
              </span>
              <MemberPortraitImg char={c} />
              <span className="lab-profile relative z-10 flex h-full flex-col items-start justify-center gap-0.5 pl-3 sm:pl-3.5">
                <span className="lab-level flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[var(--tone)]">
                  <span>
                    {elementNames[c.element]} Lv.{b.level} · {b.cons}命
                  </span>
                  {isDriver && (
                    <span className="rounded bg-[var(--tone)] px-1 text-[9px] text-white">
                      站场
                    </span>
                  )}
                  {isZero && (
                    <span className="rounded bg-[#b64429] px-1 text-[9px] text-white">
                      零能
                    </span>
                  )}
                </span>
                <strong className="max-w-full truncate leading-snug tracking-wide text-foreground" title={c.name}>
                  {compactName(c.name)}
                </strong>
                <span
                  title={`${w?.name ?? ''} 精炼 ${b.refine} 阶`}
                  className="flex max-w-full items-center gap-1 text-[11px] text-muted-foreground"
                >
                  <GearImage item={w} className="!w-[20px] rounded-md" />
                  <span className="truncate">{w?.name}</span>
                  <span className="shrink-0 font-semibold text-foreground/80">精{b.refine}</span>
                </span>
                <span
                  title={`${setInfo.text} · 天赋 ${b.talents.join('/')}`}
                  className="flex max-w-full items-center gap-1 text-[10.5px] text-muted-foreground"
                >
                  {setInfo.icons[0] && (
                    <GearImage item={setInfo.icons[0]} className="!w-[16px] rounded-sm" />
                  )}
                  <span className="truncate">{setInfo.text}</span>
                  <span className="shrink-0 opacity-80">· {b.talents.join('/')}</span>
                </span>
              </span>
            </button>

            <button
              type="button"
              disabled={panelsState.status === 'loading' && !panel}
              aria-label={`查看${c.name}初始面板`}
              onClick={() => {
                if (panelsState.status === 'error') {
                  onRetry()
                } else if (panel || panelsState.status === 'idle') {
                  onPanel(i)
                }
              }}
              className={cn(
                panelsState.status !== 'idle' && 'min-h-[124px]',
                'lab-stats block w-full px-3 sm:px-3.5 py-2.5 text-left text-xs transition-colors',
                panelsState.status === 'loading' && !panel
                  ? 'cursor-wait'
                  : 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--pastel),transparent_78%)]'
              )}
            >
              {panelsState.status === 'idle' ? (
                <span className="flex items-center justify-between font-medium text-[var(--tone)]">
                  查看初始面板 <ChevronRight className="size-3.5" />
                </span>
              ) : panelsState.status === 'loading' && !panel ? (
                <span className="text-muted-foreground">正在读取初始面板…</span>
              ) : panelsState.status === 'error' && !panel ? (
                <>
                  <span className="block font-medium text-destructive">
                    初始面板读取失败 · 重试
                  </span>
                  <span className="mt-1 block text-muted-foreground">
                    {panelsState.error}
                  </span>
                </>
              ) : panel ? (
                <>
                  <span className="mb-1.5 flex items-center text-xs font-semibold text-foreground">
                    初始面板
                    {panelsState.status === 'loading' && (
                      <Loader2 className="ml-1.5 size-3 animate-spin text-muted-foreground" />
                    )}
                    <span className="ml-auto flex items-center gap-0.5 text-[11px] font-medium text-[var(--tone)]">
                      详情 <ChevronRight className="size-3.5" />
                    </span>
                  </span>
                  <StatGrid char={c} panel={panel} className="lab-stats-grid" />
                </>
              ) : null}
            </button>

            <div className="lab-team-actions flex items-center gap-1 border-t border-border px-1.5 py-1.5">
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 0}
                title="向左移动站位"
                aria-label={`将${c.name}左移`}
                onClick={() => onMove(i, i - 1)}
                className="size-6 text-muted-foreground"
              >
                <ArrowLeft className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={`编辑${c.name}配装`}
                onClick={() => onEdit(i)}
                className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
              >
                <Pencil className="size-3" />
                配装
              </Button>
              <span className="h-3.5 w-px bg-border" aria-hidden="true" />
              <Button
                variant="ghost"
                size="xs"
                aria-label={`替换${c.name}`}
                onClick={() => onSwap(i)}
                className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
              >
                <ArrowLeftRight className="size-3" />
                换人
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 3}
                title="向右移动站位"
                aria-label={`将${c.name}右移`}
                onClick={() => onMove(i, i + 1)}
                className="size-6 text-muted-foreground"
              >
                <ArrowRight className="size-3" />
              </Button>
            </div>
          </Card>
        )
      })}
    </section>
  )
}
