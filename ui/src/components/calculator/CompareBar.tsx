import { useState } from 'react'
import { ArrowLeftRight, Pencil, Play, RotateCcw, X, Zap } from 'lucide-react'
import type { CompareBuildSummary, CompareSnapshot, ConfigDiffItem } from '@lib/compare.ts'
import { Avatar } from '@/components/common/GenshinMedia'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { fmt } from '@shared/format.ts'
import { formatConfigChange } from './CompareView'

export function EndComparisonButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <Button
      variant="outline"
      className="shrink-0 gap-1.5 border-primary/50 px-3 font-semibold text-primary hover:border-primary"
      disabled={disabled}
      onClick={onClick}
    >
      <X className="size-4" />
      {t('compare.unpinA')}
    </Button>
  )
}

interface CompareBarProps {
  baseline: CompareSnapshot
  builds: CompareBuildSummary[]
  findChar: (id: string) => any
  changes: ConfigDiffItem[]
  phase: 'unchanged' | 'pending' | 'ready'
  busy: boolean
  onEdit: (slot: number) => void
  onSwap: (slot: number) => void
  onSwapAB?: (() => void) | null
  onRun: () => void
  onFixedCompare: (() => void) | null
  onLoad: (() => void) | null
  onUnpin: () => void
}

/** A is the last simulated team until the first change. B always edits the live team. */
export function CompareBar({
  baseline,
  builds,
  findChar,
  changes,
  phase,
  busy,
  onEdit,
  onSwap,
  onSwapAB,
  onRun,
  onFixedCompare,
  onLoad,
  onUnpin,
}: CompareBarProps) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const ready = phase === 'ready'
  const Container = ready ? 'div' : Card
  const unchanged = phase === 'unchanged'
  const gear = (build: CompareBuildSummary) =>
    [t('card.consShort', { cons: build.cons }), build.weaponName, t('card.refineShort', { refine: build.refine })].join(
      ' · ',
    )

  return (
    <Container className={ready ? 'border-t border-border' : 'overflow-hidden'}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {ready ? (
            <Button size="sm" aria-expanded={editing} onClick={() => setEditing(!editing)}>
              <Pencil className="size-3.5" />
              {t('compare.editB')}
            </Button>
          ) : (
            <>
              <h2 className="font-semibold">{t('compare.editB')}</h2>
              <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                {t(unchanged ? 'compare.noChangesYet' : 'compare.pendingDiff')}
              </p>
            </>
          )}
          {ready && onSwapAB && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={onSwapAB} className="group">
              <ArrowLeftRight className="size-3.5 transition-transform duration-300 group-hover:rotate-180 motion-reduce:transition-none" />
              {t('compare.swapAB')}
            </Button>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {onLoad && !unchanged && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={onLoad}>
              <RotateCcw className="size-3.5" />
              {t('compare.loadA')}
            </Button>
          )}
          <EndComparisonButton disabled={busy} onClick={onUnpin} />
        </div>
      </div>
      {(!ready || editing) && (
        <>
          {!unchanged && (
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-3 sm:px-5">
              {!ready && changes.length > 0 && (
                <div className="mr-auto flex flex-wrap gap-1.5 text-xs" aria-live="polite">
                  {changes.flatMap((item) =>
                    item.changes.map((change, idx) => (
                      <span
                        key={item.charId + idx}
                        className="mo-pop rounded-md bg-[var(--info-soft)] px-2 py-1 text-primary"
                      >
                        <b>{item.charName}</b> {formatConfigChange(change, t)}
                      </span>
                    )),
                  )}
                </div>
              )}
              {onFixedCompare && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer py-2">{t('compare.fixedOption')}</summary>
                  <p className="max-w-sm leading-relaxed">{t('compare.fixedCompareTitle')}</p>
                  <Button className="mt-2" size="sm" variant="outline" disabled={busy} onClick={onFixedCompare}>
                    <Zap className="size-3.5" />
                    {t('compare.fixedCompare')}
                  </Button>
                </details>
              )}
              <Button disabled={busy} onClick={onRun}>
                <Play className="size-4" />
                {t('compare.reoptCompare')}
              </Button>
            </div>
          )}
          <div className="grid border-t border-border md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <section className="min-w-0 bg-muted/50 px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h3 className="text-sm font-semibold">{t('compare.baselineLabel')}</h3>
                <strong className="text-base tabular-nums">{fmt(baseline.dps)} DPS</strong>
              </div>
              {baseline.builds?.length ? (
                <div className="mt-2 grid grid-cols-2 gap-x-3 md:grid-cols-1">
                  {baseline.builds.map((build) => {
                    const char = findChar(build.id)
                    return (
                      <div key={build.id} className="flex min-w-0 items-center gap-2 py-1.5 md:min-h-13">
                        {char && <Avatar char={char} className="size-8 shrink-0" />}
                        <div className="min-w-0 text-xs md:text-[0.8125rem] md:flex md:flex-wrap md:items-center md:gap-x-3">
                          <b className="block truncate">{build.name}</b>
                          <span className="block truncate text-muted-foreground" title={gear(build)}>
                            {gear(build)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">{baseline.names}</p>
              )}
            </section>
            <section className="min-w-0 border-t border-border px-4 py-3 sm:px-5 md:border-t-0 md:border-l">
              <h3 className="text-sm font-semibold leading-6 text-primary">
                {t('compare.currentLabel')} · {t('compare.liveTeam')}
              </h3>
              <div className="mt-2 divide-y divide-border/60">
                {builds.map((build, slot) => (
                  <div key={build.id} className="flex min-h-13 items-center gap-2 py-1.5">
                    <Avatar char={findChar(build.id)} className="size-8 shrink-0" />
                    <div className="min-w-0 flex-1 text-xs md:text-[0.8125rem] sm:flex sm:flex-wrap sm:items-center sm:gap-x-3">
                      <b className="block truncate">{build.name}</b>
                      <span className="block truncate text-muted-foreground" title={gear(build)}>
                        {gear(build)}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t('compare.editMember', { name: build.name })}
                      onClick={() => onEdit(slot)}
                    >
                      <Pencil className="hidden size-3.5 sm:block" />
                      {t('card.build')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t('compare.swapMember', { name: build.name })}
                      onClick={() => onSwap(slot)}
                    >
                      <ArrowLeftRight className="hidden size-3.5 sm:block" />
                      {t('card.swap')}
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </Container>
  )
}
