import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Film, RefreshCw, Upload, X } from 'lucide-react'
import { AuditHeader } from '@/components/common/AuditHeader'
import { Avatar } from '@/components/common/GenshinMedia'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCatalogChars, useCombatReport, useCombatReportList } from '@/hooks/useCombatReport'
import { useDocumentTitle, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { CombatHit, CombatReportData } from '@lib/recording/combat-report.ts'
import { CombatCharts } from './CombatCharts'
import { CombatTables } from './CombatTables'
import { CombatTimeline } from './CombatTimeline'
import {
  elementColor,
  formatCompact,
  formatDiffPct,
  formatInt,
  formatRatioPct,
  ratioTextClass,
  STATUS_COLORS,
} from './colors'

function CommandBox({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs">{text}</code>
      <Button
        size="xs"
        variant="ghost"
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
  )
}

function LocalVideoDrawer({ seekPts, seekNonce }: { seekPts: number | null; seekNonce: number }) {
  const t = useT()
  const videoRef = useRef<HTMLVideoElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [open, setOpen] = useState(false)

  const pickFile = (file: File) => {
    if (url) URL.revokeObjectURL(url)
    setUrl(URL.createObjectURL(file))
    setOpen(true)
  }

  useEffect(() => {
    if (!url || seekPts === null || !videoRef.current) return
    const v = videoRef.current
    v.pause()
    v.currentTime = Math.max(0, seekPts + 0.004)
  }, [url, seekPts, seekNonce])

  return (
    <Card>
      <CardContent className="space-y-3 p-3.5">
        <input
          ref={inputRef}
          type="file"
          accept="video/*,.mkv"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.[0]) pickFile(e.target.files[0])
            e.target.value = ''
          }}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <Film className="size-4 text-[var(--lab-gold)]" />
          <span className="text-sm font-medium">{t('combat.video.title')}</span>
          <span className="text-xs text-muted-foreground">{t('combat.video.hint')}</span>
          <div className="ml-auto flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => inputRef.current?.click()}>
              <Upload className="size-3.5" />
              {t(url ? 'combat.video.change' : 'combat.video.pick')}
            </Button>
            {url && (
              <Button size="xs" variant="ghost" onClick={() => setOpen((v) => !v)}>
                {t(open ? 'combat.video.hide' : 'combat.video.show')}
              </Button>
            )}
          </div>
        </div>
        {url && open && (
          <video
            ref={videoRef}
            src={url}
            controls
            muted
            playsInline
            preload="auto"
            className="max-h-[46vh] w-full rounded-xl bg-black"
          />
        )}
      </CardContent>
    </Card>
  )
}

function ReportWorkspace({ report }: { report: CombatReportData }) {
  const t = useT()
  const catalogById = useCatalogChars()
  const [actorFilter, setActorFilter] = useState<string | null>(null)
  const [selectedHit, setSelectedHit] = useState<CombatHit | null>(null)
  const [seekState, setSeekState] = useState<{ pts: number | null; nonce: number }>({ pts: null, nonce: 0 })

  const handleSeek = useCallback((pts: number) => {
    setSeekState((prev) => ({ pts, nonce: prev.nonce + 1 }))
  }, [])

  const { summary, meta } = report
  const matchRate = summary.totalHits > 0 ? (summary.matched / summary.totalHits) * 100 : 0
  const dmgMismatchRate = summary.totalHits > 0 ? (summary.damageMismatch / summary.totalHits) * 100 : 0
  const unmatchedRate = summary.totalHits > 0 ? (summary.unmatched / summary.totalHits) * 100 : 0
  const avgDps = meta.duration > 0 ? summary.totalDamage / meta.duration : 0
  const matchedShare = summary.totalDamage > 0 ? (summary.matchedDamage / summary.totalDamage) * 100 : 0

  const fieldSecById = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of report.stretches) map.set(s.id, (map.get(s.id) ?? 0) + s.duration)
    return map
  }, [report.stretches])
  const totalFieldSec = Math.max(
    0.01,
    [...fieldSecById.values()].reduce((a, b) => a + b, 0),
  )

  return (
    <div className="space-y-5">
      {/* Hero KPI strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="space-y-1.5 p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('combat.window')}</span>
              {meta.hudMode && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {meta.hudMode}
                </Badge>
              )}
            </div>
            <div className="text-xl font-semibold tabular-nums">
              {meta.start.toFixed(2)}s – {meta.end.toFixed(2)}s
            </div>
            <p className="text-xs tabular-nums text-muted-foreground">
              {t('combat.duration', { n: meta.duration.toFixed(2) })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2 p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('combat.matchRate')}</span>
              {(meta.rescued ?? 0) > 0 && (
                <Badge variant="outline" className="text-[11px]">
                  {t('combat.rescuedBadge', { n: meta.rescued })}
                </Badge>
              )}
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-semibold tabular-nums text-[var(--positive)]">{matchRate.toFixed(1)}%</span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {summary.matched} / {summary.totalHits}
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
              <div style={{ width: `${matchRate}%`, backgroundColor: STATUS_COLORS.matched }} />
              <div style={{ width: `${dmgMismatchRate}%`, backgroundColor: STATUS_COLORS.damage }} />
              <div style={{ width: `${unmatchedRate}%`, backgroundColor: STATUS_COLORS.unmatched }} />
            </div>
            <p className="text-[11px] tabular-nums text-muted-foreground">
              {t('combat.matchedDesc', {
                matched: summary.matched,
                damage: summary.damageMismatch,
                unmatched: summary.unmatched,
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5 p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('combat.actionsSummary')}</span>
              {summary.obsKeysCount > 0 && (
                <Badge variant="outline" className="text-[11px]">
                  {t('combat.obsKeysBadge', { n: summary.obsKeysCount })}
                </Badge>
              )}
            </div>
            <div className="text-xl font-semibold tabular-nums">
              {summary.observedCasts} E/Q · {summary.attacksCount} A
            </div>
            <p className="text-xs tabular-nums text-muted-foreground">
              {t('combat.actionsDesc', {
                stretches: summary.stretchesCount,
                casts: summary.observedCasts,
                attacks: summary.attacksCount,
              })}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1.5 p-4">
            <div className="text-xs text-muted-foreground">{t('combat.totalDamage')}</div>
            <div className="text-xl font-semibold tabular-nums">{formatInt(summary.totalDamage)}</div>
            <p className="text-xs tabular-nums text-muted-foreground">
              {t('combat.avgDps', { dps: formatCompact(avgDps), share: matchedShare.toFixed(1) })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Per-character accuracy & deviation cards */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">{t('combat.section.characters')}</h2>
            <p className="text-xs text-muted-foreground">{t('combat.section.charactersHint')}</p>
          </div>
          {actorFilter && (
            <Button size="xs" variant="outline" onClick={() => setActorFilter(null)}>
              <X className="size-3.5" />
              {t('combat.char.clearFilter')}
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {report.gear.map((g) => {
            const char = catalogById.get(g.id)
            const member = report.party.find((p) => p.id === g.id)
            const name = g.id === 'reaction' ? t('combat.char.reaction') : (char?.name ?? member?.name ?? g.id)
            const color = elementColor(char?.element)
            const active = actorFilter === g.id
            const fieldSec = fieldSecById.get(g.id) ?? 0
            const fieldPct = (fieldSec / totalFieldSec) * 100
            const dmgPct = summary.totalDamage > 0 ? (g.totalDamage / summary.totalDamage) * 100 : 0
            // Gauge marker position: 50%..150% mapped to 0%..100%
            const markerPct = g.ratio > 0 ? Math.max(2, Math.min(98, ((g.ratio - 0.5) / 1.0) * 100)) : 50
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setActorFilter(active ? null : g.id)}
                className={cn(
                  'group cursor-pointer rounded-xl border bg-card p-3.5 text-left shadow-xs transition-all',
                  active ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50',
                )}
              >
                <div className="mb-2.5 flex items-center gap-2.5">
                  {char ? (
                    <Avatar char={char} className="size-10 shrink-0" />
                  ) : (
                    <span
                      className="flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                      style={{ backgroundColor: color }}
                    >
                      {name[0]}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{name}</div>
                    <div className="text-[11px] tabular-nums text-muted-foreground">
                      {t('combat.char.pairedHits', { n: g.count })}
                    </div>
                  </div>
                </div>

                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className={cn('text-lg font-bold tabular-nums', ratioTextClass(g.ratio || null))}>
                    {formatRatioPct(g.ratio || null)}
                  </span>
                  <span className={cn('text-xs font-medium tabular-nums', ratioTextClass(g.ratio || null))}>
                    {formatDiffPct(g.ratio || null)}
                  </span>
                </div>

                {/* Centered 100% deviation gauge */}
                <div className="relative mb-2.5 h-2 w-full rounded-full bg-muted">
                  <span
                    className="absolute inset-y-0 left-[45%] w-[10%] rounded-full bg-[var(--positive)]/25"
                    aria-hidden="true"
                  />
                  <span
                    className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-foreground/30"
                    aria-hidden="true"
                  />
                  {g.ratio > 0 && (
                    <span
                      className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-card shadow-xs"
                      style={{ left: `${markerPct}%`, backgroundColor: color }}
                    />
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                  <span>{t('combat.char.damageShare', { pct: dmgPct.toFixed(1) })}</span>
                  {fieldSec > 0 && (
                    <span>{t('combat.char.fieldTime', { sec: fieldSec.toFixed(1), pct: fieldPct.toFixed(0) })}</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Optional local video frame sync */}
      <LocalVideoDrawer seekPts={seekState.pts} seekNonce={seekState.nonce} />

      {/* Interactive multi-track timeline */}
      <CombatTimeline
        report={report}
        actorFilter={actorFilter}
        selectedHitIndex={selectedHit?.index ?? null}
        catalogById={catalogById}
        onSelectActor={setActorFilter}
        onSelectHit={setSelectedHit}
        onSeekTime={handleSeek}
      />

      {/* Analytics charts row */}
      <CombatCharts
        report={report}
        actorFilter={actorFilter}
        catalogById={catalogById}
        onSelectActor={setActorFilter}
      />

      {/* Drill-down tables & artifacts */}
      <CombatTables
        report={report}
        actorFilter={actorFilter}
        selectedHitIndex={selectedHit?.index ?? null}
        catalogById={catalogById}
        onSelectHit={setSelectedHit}
        onSeekTime={handleSeek}
      />
    </div>
  )
}

export function CombatReportApp() {
  const t = useT()
  useDocumentTitle('page.title.combat')
  const { status, list, reload } = useCombatReportList()
  const [chosen, setChosen] = useState(() => new URLSearchParams(location.search).get('name'))
  const name = list.find((r) => r.name === chosen)?.name ?? list[0]?.name ?? null
  const { data, loading, failed } = useCombatReport(name)

  const select = (next: string) => {
    setChosen(next)
    history.replaceState(null, '', '?name=' + encodeURIComponent(next))
  }

  return (
    <>
      <AuditHeader>
        <Button asChild variant="ghost" size="sm">
          <a href="/video.html">{t('nav.videoAudit')}</a>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a href="/recording.html">{t('nav.recordingAudit')}</a>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <a href="/review.html">{t('nav.recordingReview')}</a>
        </Button>
      </AuditHeader>
      <main className="mx-auto w-[min(88rem,95%)] space-y-5 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold">{t('combat.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('combat.intro')}</p>
          </div>
          {name && (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={name} onValueChange={select}>
                <SelectTrigger className="w-[min(28rem,85vw)]" aria-label={t('combat.selectReport')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {list.map((r) => (
                    <SelectItem key={r.name} value={r.name}>
                      {t('combat.option', {
                        name: r.clipStem,
                        duration: r.duration.toFixed(1),
                        matched: r.matched,
                        total: r.totalHits,
                      })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" onClick={reload} aria-label={t('combat.refresh')}>
                <RefreshCw className="size-3.5" />
              </Button>
            </div>
          )}
        </div>

        {(status === 'loading' || loading) && (
          <p className="py-12 text-center text-sm text-muted-foreground" role="status">
            {t('combat.loading')}
          </p>
        )}

        {(status === 'error' || failed) && (
          <Alert variant="warning" className="flex items-center gap-3">
            {t('combat.err.load')}
            <Button size="xs" variant="outline" onClick={reload}>
              {t('combat.retry')}
            </Button>
          </Alert>
        )}

        {status === 'ready' && !list.length && (
          <Card>
            <CardContent className="space-y-3 p-6">
              <p className="text-sm">{t('combat.empty')}</p>
              <CommandBox text="bun run read:combat 实战录像.mp4 --team 配装.txt" />
            </CardContent>
          </Card>
        )}

        {data && <ReportWorkspace key={data.name} report={data.report} />}
      </main>
    </>
  )
}
