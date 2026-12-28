import { useMemo } from 'react'
import { Avatar } from '@/components/common/GenshinMedia'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { CatalogChar } from '@/hooks/useCombatReport'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { computeRatioHistogram, type CombatReportData } from '@lib/recording/combat-report.ts'
import { elementColor, formatCompact } from './colors'

export function CombatCharts({
  report,
  actorFilter,
  catalogById,
  onSelectActor,
}: {
  report: CombatReportData
  actorFilter: string | null
  catalogById: Map<string, CatalogChar>
  onSelectActor: (id: string | null) => void
}) {
  const t = useT()

  const filteredHits = useMemo(
    () => (actorFilter ? report.hits.filter((h) => h.id === actorFilter) : report.hits),
    [report.hits, actorFilter],
  )

  const bins = useMemo(() => computeRatioHistogram(filteredHits), [filteredHits])
  const maxBin = Math.max(1, ...bins.map((b) => b.count))

  const actorRows = useMemo(() => {
    const fieldById = new Map<string, number>()
    for (const s of report.stretches) {
      fieldById.set(s.id, (fieldById.get(s.id) ?? 0) + s.duration)
    }
    const dmgById = new Map<string, number>()
    for (const h of report.hits) {
      dmgById.set(h.id, (dmgById.get(h.id) ?? 0) + h.damage)
    }
    const totalField = Math.max(
      0.01,
      [...fieldById.values()].reduce((a, b) => a + b, 0),
    )
    const totalDmg = Math.max(1, report.summary.totalDamage)
    const ids = [...new Set([...report.party.map((p) => p.id), ...dmgById.keys()])]
    return ids.map((id) => {
      const char = catalogById.get(id)
      const member = report.party.find((p) => p.id === id)
      const fieldSec = fieldById.get(id) ?? 0
      const dmg = dmgById.get(id) ?? 0
      return {
        id,
        char,
        name: id === 'reaction' ? t('combat.char.reaction') : (char?.name ?? member?.name ?? id),
        element: char?.element ?? 'unknown',
        fieldSec,
        fieldPct: (fieldSec / totalField) * 100,
        dmg,
        dmgPct: (dmg / totalDmg) * 100,
      }
    })
  }, [report, catalogById, t])

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('combat.chart.ratioHist')}</CardTitle>
          <p className="text-xs text-muted-foreground">{t('combat.chart.ratioHistHint')}</p>
        </CardHeader>
        <CardContent className="pt-2">
          <div className="grid h-48 grid-cols-7 items-end gap-2 pt-4">
            {bins.map((bin) => {
              const heightPct = bin.count > 0 ? Math.max(6, (bin.count / maxBin) * 100) : 0
              const barColor =
                bin.tone === 'positive'
                  ? 'bg-[var(--positive)]'
                  : bin.tone === 'warning'
                    ? 'bg-[var(--warning)]/80'
                    : 'bg-[var(--danger)]/80'
              return (
                <div key={bin.id} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <span className="text-xs font-medium tabular-nums text-foreground">
                    {bin.count > 0 ? bin.count : ''}
                  </span>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className={cn('w-full rounded-t-md transition-all', bin.count > 0 ? barColor : 'h-0.5 bg-border')}
                      style={bin.count > 0 ? { height: `${heightPct}%` } : undefined}
                      title={`${t('combat.bin.' + bin.id)}: ${bin.count}`}
                    />
                  </div>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{t('combat.bin.' + bin.id)}</span>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t('combat.chart.fieldVsDmg')}</CardTitle>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm bg-primary/70" />
              {t('combat.chart.dmgShare')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm bg-[var(--lab-gold)]/70" />
              {t('combat.chart.fieldShare')}
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-2">
          {actorRows.map((row) => {
            const color = elementColor(row.element)
            const active = actorFilter === row.id
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => onSelectActor(active ? null : row.id)}
                className={cn(
                  'block w-full cursor-pointer rounded-lg p-2 text-left transition-colors',
                  active ? 'bg-accent/70 ring-1 ring-primary/40' : 'hover:bg-muted/60',
                )}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 font-medium">
                    {row.char ? (
                      <Avatar char={row.char} className="size-6 shrink-0" />
                    ) : (
                      <span className="inline-block size-2.5 rounded-full" style={{ backgroundColor: color }} />
                    )}
                    <span>{row.name}</span>
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatCompact(row.dmg)} ({row.dmgPct.toFixed(1)}%) · {row.fieldSec.toFixed(1)}s (
                    {row.fieldPct.toFixed(0)}%)
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, row.dmgPct)}%`, backgroundColor: color }}
                    />
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-[var(--lab-gold)]/80 transition-all"
                      style={{ width: `${Math.min(100, row.fieldPct)}%` }}
                    />
                  </div>
                </div>
              </button>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}
