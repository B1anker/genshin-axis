import { useCallback, useMemo, useState } from 'react'
import { Check, Copy, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { CatalogChar } from '@/hooks/useCombatReport'
import { localizeElement, useLocale, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { CombatHit, CombatHitStatus, CombatReportData } from '@lib/recording/combat-report.ts'
import { elementColor, formatInt, formatRatioPct, ratioTextClass } from './colors'

type SortKey = 'time' | 'damage' | 'deviation' | 'confidence'

function CopyBlock({ title, text }: { title: string; text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <Button
          size="xs"
          variant="outline"
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1800)
              },
              () => {},
            )
          }
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {t(copied ? 'combat.copied' : 'combat.copy')}
        </Button>
      </div>
      <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
        {text || '—'}
      </pre>
    </div>
  )
}

function StatusBadge({ status }: { status: CombatHitStatus }) {
  const t = useT()
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        status === 'matched' && 'bg-[var(--positive-soft)] text-[var(--positive)]',
        status === 'damage' && 'bg-[var(--warning-soft)] text-[var(--warning)]',
        status === 'unmatched' && 'bg-[var(--danger-soft)] text-[var(--danger)]',
      )}
    >
      {t('combat.status.' + status)}
    </span>
  )
}

export function CombatTables({
  report,
  actorFilter,
  selectedHitIndex,
  catalogById,
  onSelectHit,
  onSeekTime,
}: {
  report: CombatReportData
  actorFilter: string | null
  selectedHitIndex: number | null
  catalogById: Map<string, CatalogChar>
  onSelectHit: (hit: CombatHit) => void
  onSeekTime: (pts: number) => void
}) {
  const t = useT()
  const [locale] = useLocale()
  const [statusFilter, setStatusFilter] = useState<'all' | CombatHitStatus>('all')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('time')

  const actorName = useCallback(
    (id: string) =>
      id === 'reaction'
        ? t('combat.char.reaction')
        : (catalogById.get(id)?.name ?? report.party.find((p) => p.id === id)?.name ?? id),
    [catalogById, report.party, t],
  )

  const baseHits = useMemo(
    () => (actorFilter ? report.hits.filter((h) => h.id === actorFilter) : report.hits),
    [report.hits, actorFilter],
  )

  const deviantHits = useMemo(
    () =>
      baseHits
        .filter((h) => h.ratio !== null && Math.abs(h.ratio - 1) >= 0.05)
        .sort((a, b) => Math.abs((b.ratio ?? 1) - 1) - Math.abs((a.ratio ?? 1) - 1)),
    [baseHits],
  )

  const unmatchedHits = useMemo(
    () => baseHits.filter((h) => h.status === 'unmatched').sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)),
    [baseHits],
  )

  const filteredAllHits = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = baseHits.filter((h) => {
      if (statusFilter !== 'all' && h.status !== statusFilter) return false
      if (!q) return true
      const name = actorName(h.id).toLowerCase()
      const skill = (h.skill ?? '').toLowerCase()
      return name.includes(q) || skill.includes(q) || h.id.toLowerCase().includes(q)
    })
    return [...list].sort((a, b) => {
      if (sortBy === 'damage') return b.damage - a.damage
      if (sortBy === 'deviation') return Math.abs((b.ratio ?? 1) - 1) - Math.abs((a.ratio ?? 1) - 1)
      if (sortBy === 'confidence') return (b.confidence ?? 0) - (a.confidence ?? 0)
      return a.time - b.time
    })
  }, [baseHits, statusFilter, search, sortBy, actorName])

  const actionEvents = useMemo(() => {
    const events: {
      key: string
      time: number
      pts: number | null
      actorId: string
      kind: 'swap' | 'cast' | 'attack' | 'obs'
      label: string
      detail: string
      damage: number
    }[] = []
    for (const [i, s] of report.stretches.entries()) {
      if (actorFilter && s.id !== actorFilter) continue
      events.push({
        key: `s-${i}`,
        time: s.start,
        pts: s.pts,
        actorId: s.id,
        kind: 'swap',
        label: t('combat.action.swap'),
        detail: `${s.duration.toFixed(2)}s · ${s.hitCount} hits`,
        damage: s.damage,
      })
    }
    for (const [i, c] of report.casts.entries()) {
      if (actorFilter && c.id !== actorFilter) continue
      const parts = [c.status]
      if (c.hold) parts.push(t('combat.action.hold'))
      if (c.cooldown !== null && c.cooldown !== undefined) parts.push(`CD ${c.cooldown.toFixed(1)}s`)
      if (c.reason) parts.push(c.reason)
      events.push({
        key: `c-${i}`,
        time: c.time,
        pts: c.pts ?? report.meta.start + c.time,
        actorId: c.id,
        kind: 'cast',
        label: t('combat.action.cast', { action: c.action }),
        detail: parts.join(' · '),
        damage: c.damage,
      })
    }
    for (const [i, a] of report.attacks.entries()) {
      if (actorFilter && a.id !== actorFilter) continue
      events.push({
        key: `a-${i}`,
        time: a.time,
        pts: report.meta.start + a.time,
        actorId: a.id,
        kind: 'attack',
        label: a.name || t('combat.action.attack'),
        detail: `${a.hitCount} hits`,
        damage: a.damage,
      })
    }
    return events.sort((a, b) => a.time - b.time)
  }, [report, actorFilter, t])

  const renderHitRow = (h: CombatHit, showConf = false) => {
    const active = selectedHitIndex === h.index
    return (
      <tr
        key={h.index}
        onClick={() => {
          onSelectHit(h)
          if (h.pts !== null) onSeekTime(h.pts)
        }}
        className={cn(
          'cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/50',
          active && 'bg-accent/60',
        )}
      >
        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-muted-foreground">
          {h.firstFrame ?? '—'}
        </td>
        <td className="px-3 py-2 text-right text-xs tabular-nums">{h.time.toFixed(2)}s</td>
        <td className="px-3 py-2 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: elementColor(h.element) }} />
            {actorName(h.id)}
          </span>
        </td>
        <td className="max-w-52 truncate px-3 py-2 text-xs text-muted-foreground">
          {h.skill ?? localizeElement(h.elementEst, locale)}
        </td>
        <td className="px-3 py-2 text-right text-xs font-semibold tabular-nums">{formatInt(h.damage)}</td>
        <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
          {h.simDamage !== null ? formatInt(h.simDamage) : '—'}
        </td>
        <td className="px-3 py-2 text-center text-xs text-muted-foreground">
          {h.crit === true ? t('combat.crit.yes') : h.crit === false ? t('combat.crit.no') : t('combat.crit.none')}
        </td>
        <td className={cn('px-3 py-2 text-right text-xs font-semibold tabular-nums', ratioTextClass(h.ratio))}>
          {formatRatioPct(h.ratio)}
        </td>
        <td className="px-3 py-2 text-center">
          <StatusBadge status={h.status} />
        </td>
        {showConf && (
          <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
            {h.confidence !== null ? h.confidence.toFixed(3) : '—'}
          </td>
        )}
      </tr>
    )
  }

  return (
    <Card>
      <CardContent className="p-4">
        <Tabs defaultValue={deviantHits.length > 0 ? 'deviant' : 'hits'}>
          <TabsList className="mb-4 flex h-auto flex-wrap justify-start gap-1">
            <TabsTrigger value="deviant">{t('combat.tab.deviant', { n: deviantHits.length })}</TabsTrigger>
            <TabsTrigger value="hits">{t('combat.tab.hits', { n: baseHits.length })}</TabsTrigger>
            <TabsTrigger value="unmatched">{t('combat.tab.unmatched', { n: unmatchedHits.length })}</TabsTrigger>
            <TabsTrigger value="actions">{t('combat.tab.actions', { n: actionEvents.length })}</TabsTrigger>
            <TabsTrigger value="artifacts">{t('combat.tab.artifacts')}</TabsTrigger>
          </TabsList>

          <TabsContent value="deviant" className="mt-0">
            {deviantHits.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('combat.emptyTable')}</p>
            ) : (
              <div className="max-h-[30rem] overflow-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-muted/95 text-[11px] text-muted-foreground backdrop-blur">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-right">{t('combat.col.frame')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.time')}</th>
                      <th className="px-3 py-2">{t('combat.col.actor')}</th>
                      <th className="px-3 py-2">{t('combat.col.skill')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.observed')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.simulated')}</th>
                      <th className="px-3 py-2 text-center">{t('combat.col.crit')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.ratio')}</th>
                      <th className="px-3 py-2 text-center">{t('combat.col.status')}</th>
                    </tr>
                  </thead>
                  <tbody>{deviantHits.map((h) => renderHitRow(h, false))}</tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="hits" className="mt-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('combat.filter.search')}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | CombatHitStatus)}>
                <SelectTrigger className="h-8 w-36 text-xs" aria-label={t('combat.filter.status')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('combat.filter.status.all')}</SelectItem>
                  <SelectItem value="matched">{t('combat.filter.status.matched')}</SelectItem>
                  <SelectItem value="damage">{t('combat.filter.status.damage')}</SelectItem>
                  <SelectItem value="unmatched">{t('combat.filter.status.unmatched')}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                <SelectTrigger className="h-8 w-36 text-xs" aria-label={t('combat.filter.sort')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="time">{t('combat.sort.time')}</SelectItem>
                  <SelectItem value="damage">{t('combat.sort.damage')}</SelectItem>
                  <SelectItem value="deviation">{t('combat.sort.deviation')}</SelectItem>
                  <SelectItem value="confidence">{t('combat.sort.confidence')}</SelectItem>
                </SelectContent>
              </Select>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                {t('combat.showingCount', { shown: filteredAllHits.length, total: baseHits.length })}
              </span>
            </div>
            {filteredAllHits.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('combat.emptyTable')}</p>
            ) : (
              <div className="max-h-[30rem] overflow-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-muted/95 text-[11px] text-muted-foreground backdrop-blur">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-right">{t('combat.col.frame')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.time')}</th>
                      <th className="px-3 py-2">{t('combat.col.actor')}</th>
                      <th className="px-3 py-2">{t('combat.col.skill')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.observed')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.simulated')}</th>
                      <th className="px-3 py-2 text-center">{t('combat.col.crit')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.ratio')}</th>
                      <th className="px-3 py-2 text-center">{t('combat.col.status')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.conf')}</th>
                    </tr>
                  </thead>
                  <tbody>{filteredAllHits.map((h) => renderHitRow(h, true))}</tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="unmatched" className="mt-0">
            {unmatchedHits.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('combat.emptyTable')}</p>
            ) : (
              <div className="max-h-[30rem] overflow-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-muted/95 text-[11px] text-muted-foreground backdrop-blur">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-right">{t('combat.col.frame')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.time')}</th>
                      <th className="px-3 py-2">{t('combat.col.actor')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.observed')}</th>
                      <th className="px-3 py-2">{t('combat.col.element')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.conf')}</th>
                      <th className="px-3 py-2 text-right">{t('combat.col.track')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unmatchedHits.map((h) => (
                      <tr
                        key={h.index}
                        onClick={() => {
                          onSelectHit(h)
                          if (h.pts !== null) onSeekTime(h.pts)
                        }}
                        className={cn(
                          'cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/50',
                          selectedHitIndex === h.index && 'bg-accent/60',
                        )}
                      >
                        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {h.firstFrame ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-xs tabular-nums">{h.time.toFixed(2)}s</td>
                        <td className="px-3 py-2 text-xs font-medium">{actorName(h.id)}</td>
                        <td className="px-3 py-2 text-right text-xs font-semibold tabular-nums">
                          {formatInt(h.damage)}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block size-2 rounded-full"
                              style={{ backgroundColor: elementColor(h.elementEst) }}
                            />
                            {localizeElement(h.elementEst, locale)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right text-xs tabular-nums">
                          {h.confidence !== null ? h.confidence.toFixed(3) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
                          {h.trackLen ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="actions" className="mt-0">
            <div className="max-h-[30rem] overflow-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-muted/95 text-[11px] text-muted-foreground backdrop-blur">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2 text-right">{t('combat.col.time')}</th>
                    <th className="px-3 py-2">{t('combat.col.actor')}</th>
                    <th className="px-3 py-2">{t('combat.col.action')}</th>
                    <th className="px-3 py-2">{t('combat.col.detail')}</th>
                    <th className="px-3 py-2 text-right">{t('combat.col.observed')}</th>
                  </tr>
                </thead>
                <tbody>
                  {actionEvents.map((ev) => (
                    <tr
                      key={ev.key}
                      onClick={() => ev.pts !== null && onSeekTime(ev.pts)}
                      className="cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/50"
                    >
                      <td className="px-3 py-2 text-right text-xs tabular-nums">{ev.time.toFixed(2)}s</td>
                      <td className="px-3 py-2 text-xs font-medium">{actorName(ev.actorId)}</td>
                      <td className="px-3 py-2 text-xs">
                        <Badge variant={ev.kind === 'cast' ? 'default' : ev.kind === 'swap' ? 'secondary' : 'outline'}>
                          {ev.label}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{ev.detail}</td>
                      <td className="px-3 py-2 text-right text-xs tabular-nums">
                        {ev.damage > 0 ? formatInt(ev.damage) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="artifacts" className="mt-0 space-y-6">
            <CopyBlock title={t('combat.artifacts.script')} text={report.reconstructed} />
            <CopyBlock title={t('combat.artifacts.report')} text={report.reportMarkdown} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}
