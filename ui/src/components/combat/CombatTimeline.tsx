import { useCallback, useMemo, useState } from 'react'
import { FX_RULER_H, PixiEffectsRuler } from '@/components/timeline/EffectsRuler'
import { TimelineLegend, legendFor } from '@/components/timeline/Legend'
import { MemberLabel } from '@/components/timeline/MemberLabel'
import { PixiRotationCanvas } from '@/components/timeline/RotationCanvas'
import { TimelineToolbar } from '@/components/timeline/Toolbar'
import { clamp } from '@/components/timeline/format'
import type { CritState } from '@/components/timeline/hits'
import { useLaneMetrics } from '@/components/timeline/hooks'
import { createHoverBus } from '@/components/timeline/hover-bus'
import { MIN_SPAN_FRAMES, defaultWindow } from '@/components/timeline/viewport'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CatalogChar } from '@/hooks/useCombatReport'
import { useT } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { cn } from '@/lib/utils'
import { turns } from '@shared/combat/timeline.ts'
import type { CombatHit, CombatReportData } from '@lib/recording/combat-report.ts'
import { formatInt, formatRatioPct, ratioTextClass } from './colors'

interface TimelineCombatHit {
  frame: number
  index: number
  shared?: boolean
  damage: number
  element: string
  ability: string
  reaction?: string
  sourceFrame?: number
  crit?: boolean
  combatHit: CombatHit
}

const KNOWN_REACTIONS = new Set([
  'overload',
  'superconduct',
  'electrocharged',
  'shatter',
  'bloom',
  'hyperbloom',
  'burgeon',
  'burning',
  'swirl-pyro',
  'swirl-hydro',
  'swirl-electro',
  'swirl-cryo',
])

function classifyAttackAction(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes('charge')) return 'charge'
  if (lower.includes('plunge')) return 'high_plunge'
  return 'attack'
}

export function CombatTimeline({
  report,
  actorFilter,
  selectedHitIndex,
  catalogById,
  onSelectActor,
  onSelectHit,
  onSeekTime,
}: {
  report: CombatReportData
  actorFilter: string | null
  selectedHitIndex: number | null
  catalogById: Map<string, CatalogChar>
  onSelectActor: (id: string | null) => void
  onSelectHit: (hit: CombatHit) => void
  onSeekTime: (pts: number) => void
}) {
  const t = useT()
  const uiK = uiScale()
  const seconds = Math.max(1, Math.ceil(report.meta.duration))
  const total = seconds * 60
  const limit = Math.max(0, total - 1)

  const chars = useMemo(
    () =>
      report.party.map((p) => {
        const c = catalogById.get(p.id)
        return {
          id: p.id,
          name: c?.name ?? p.name,
          element: c?.element ?? 'physical',
          icon: c?.icon,
          image: c?.image,
          rarity: c?.rarity ?? 5,
        }
      }),
    [report.party, catalogById],
  )

  const charIndexById = useMemo(() => new Map(chars.map((c, idx) => [c.id, idx])), [chars])

  const [showUnmatched, setShowUnmatched] = useState(false)

  // Compute MemberLabel damage shares from verified (paired) hits so unmatched OCR glitches don't skew percentages.
  const shares = useMemo(() => {
    const byId = new Map<string, number>()
    let pairedTotal = 0
    for (const h of report.hits) {
      if (h.status === 'unmatched' || !(h.damage > 0)) continue
      byId.set(h.id, (byId.get(h.id) ?? 0) + h.damage)
      pairedTotal += h.damage
    }
    const denom = Math.max(1, pairedTotal)
    const map: Record<string, number> = {}
    for (const c of chars) map[c.id] = (100 * (byId.get(c.id) ?? 0)) / denom
    return map
  }, [report.hits, chars])

  const groups = useMemo(() => {
    const actions: { frame: number; index: number; action: string; variant?: string }[] = []
    for (const s of report.stretches) {
      const idx = charIndexById.get(s.id)
      if (idx === undefined) continue
      actions.push({ frame: clamp(Math.round(s.start * 60), 0, limit), index: idx, action: 'swap' })
    }
    for (const c of report.casts) {
      const idx = charIndexById.get(c.id)
      if (idx === undefined) continue
      if (c.action === 'Switch-in') continue
      actions.push({
        frame: clamp(Math.round(c.time * 60), 0, limit),
        index: idx,
        action: c.action === 'Q' ? 'burst' : 'skill',
        variant: c.action === 'E' && c.hold ? 'hold' : undefined,
      })
    }
    for (const a of report.attacks) {
      const idx = charIndexById.get(a.id)
      if (idx === undefined) continue
      actions.push({
        frame: clamp(Math.round(a.time * 60), 0, limit),
        index: idx,
        action: classifyAttackAction(a.name),
      })
    }
    actions.sort((a, b) => a.frame - b.frame || (a.action === 'swap' ? -1 : b.action === 'swap' ? 1 : 0))
    return turns(actions, total)
  }, [report.stretches, report.casts, report.attacks, charIndexById, limit, total])

  const { allTimelineHits, hitFrames, hasSharedHits, verifiedCount, unmatchedCount } = useMemo(() => {
    const mapped: TimelineCombatHit[] = []
    let shared = false
    let verified = 0
    let unmatched = 0
    for (const h of report.hits) {
      if (!(h.damage > 0)) continue
      const isUnmatched = h.status === 'unmatched'
      if (isUnmatched) unmatched++
      else verified++
      // Never attribute unverified/unmatched floating hits onto a character's lane;
      // when toggled on, keep them in the bottom shared lane only.
      if (isUnmatched && !showUnmatched) continue
      const idx = isUnmatched ? undefined : charIndexById.get(h.id)
      const isShared = idx === undefined
      if (isShared) shared = true
      const reaction = h.skill && KNOWN_REACTIONS.has(h.skill.toLowerCase()) ? h.skill.toLowerCase() : undefined
      mapped.push({
        frame: clamp(Math.round(h.time * 60), 0, limit),
        index: idx ?? 0,
        shared: isShared || undefined,
        damage: h.damage,
        element: h.element && h.element !== 'unknown' ? h.element : 'physical',
        ability: h.skill ?? (isUnmatched ? t('combat.status.unmatched') : (h.action ?? '')),
        reaction,
        sourceFrame: h.pressed !== null ? clamp(Math.round(h.pressed * 60), 0, limit) : undefined,
        crit: h.crit === true ? true : h.crit === false ? false : undefined,
        combatHit: h,
      })
    }
    mapped.sort((a, b) => a.frame - b.frame)
    const frames: { frame: number; data: TimelineCombatHit[] }[] = []
    for (const hit of mapped) {
      if (frames.at(-1)?.frame !== hit.frame) frames.push({ frame: hit.frame, data: [] })
      frames.at(-1)!.data.push(hit)
    }
    return {
      allTimelineHits: mapped,
      hitFrames: frames,
      hasSharedHits: shared,
      verifiedCount: verified,
      unmatchedCount: unmatched,
    }
  }, [report.hits, charIndexById, limit, t, showUnmatched])

  const peakHit = useMemo(() => {
    // Prefer matched/paired hits for peak jump so garbled OCR outliers don't hijack "peak hit".
    const paired = allTimelineHits.filter((h) => h.combatHit.status !== 'unmatched')
    const pool = paired.length ? paired : allTimelineHits
    return pool.reduce<TimelineCombatHit | null>((best, h) => (h.damage > (best?.damage ?? 0) ? h : best), null)
  }, [allTimelineHits])

  const { legendItems, critItems } = useMemo(() => legendFor(hitFrames), [hitFrames])

  const hoverBus = useMemo(() => createHoverBus(), [])
  const [f, setF] = useState(() => allTimelineHits[0]?.frame ?? 0)
  const [span, setSpan] = useState(() => Math.min(defaultWindow, total))
  const [viewStart, setViewStart] = useState(0)
  const [hoverFollow, setHoverFollow] = useState(false)
  const [critFocus, setCritFocus] = useState<CritState | null>(null)

  const effectiveSpan = Math.min(Math.max(MIN_SPAN_FRAMES, span), total)
  const maxStart = Math.max(0, total - effectiveSpan)

  // Sync external table selection -> timeline frame & viewport during render (avoids cascading effect renders)
  const selectedTimelineHit = useMemo(
    () =>
      selectedHitIndex !== null ? (allTimelineHits.find((h) => h.combatHit.index === selectedHitIndex) ?? null) : null,
    [allTimelineHits, selectedHitIndex],
  )
  const [syncedHitIndex, setSyncedHitIndex] = useState<number | null>(null)
  if (selectedHitIndex !== syncedHitIndex) {
    setSyncedHitIndex(selectedHitIndex)
    const rawHit = selectedHitIndex !== null ? report.hits[selectedHitIndex] : null
    if (rawHit?.status === 'unmatched' && !showUnmatched) {
      setShowUnmatched(true)
    }
    const targetFrame = selectedTimelineHit?.frame ?? (rawHit ? clamp(Math.round(rawHit.time * 60), 0, limit) : null)
    if (targetFrame !== null) {
      setF(targetFrame)
      if (targetFrame < viewStart || targetFrame > viewStart + effectiveSpan) {
        setViewStart(clamp(Math.round(targetFrame - effectiveSpan / 2), 0, maxStart))
      }
    }
  }

  const start = clamp(viewStart, 0, maxStart)
  const end = Math.min(total, start + effectiveSpan)

  const selectedCharIndex = actorFilter ? (charIndexById.get(actorFilter) ?? null) : null
  const highlightedHits = useMemo(() => {
    if (!actorFilter) return null
    return new Set(allTimelineHits.filter((h) => h.combatHit.id === actorFilter))
  }, [allTimelineHits, actorFilter])

  const activeIndex = useMemo(() => {
    const g = groups.find((grp) => f >= grp.start && f < grp.end)
    return g ? g.index : null
  }, [groups, f])

  const { lanesRef, memberRowRefs, sharedRowRef, metrics: trackMetrics } = useLaneMetrics(chars.length, hasSharedHits)
  const sharedLaneHeight = hasSharedHits ? Math.round(32 * uiK) : 0
  const rotationRowCount = chars.length + (hasSharedHits ? 1 : 0)

  const updateViewport = useCallback(
    (nextStart: number, nextSpan?: number) => {
      const s = nextSpan != null ? Math.min(Math.max(MIN_SPAN_FRAMES, nextSpan), total) : effectiveSpan
      if (nextSpan != null) setSpan(s)
      setViewStart(clamp(nextStart, 0, Math.max(0, total - s)))
    },
    [effectiveSpan, total],
  )

  const zoomTo = useCallback(
    (nextSpan: number) => {
      const s = Math.min(Math.max(MIN_SPAN_FRAMES, nextSpan), total)
      const anchor = f >= start && f <= end ? f : start + effectiveSpan / 2
      const ratio = effectiveSpan > 0 ? (anchor - start) / effectiveSpan : 0.5
      setSpan(s)
      setViewStart(clamp(Math.round(anchor - ratio * s), 0, Math.max(0, total - s)))
    },
    [total, f, start, end, effectiveSpan],
  )

  const pan = useCallback(
    (direction: number) => {
      const step = Math.max(60, Math.round(effectiveSpan * 0.5))
      setViewStart(clamp(start + direction * step, 0, maxStart))
    },
    [effectiveSpan, start, maxStart],
  )

  const inspectFrame = useCallback(
    (frame: number, center = false) => {
      const next = clamp(Math.round(frame), 0, limit)
      setF(next)
      if (center || next < start || next > end) {
        setViewStart(clamp(Math.round(next - effectiveSpan / 2), 0, maxStart))
      }
      onSeekTime(report.meta.start + next / 60)
    },
    [limit, start, end, effectiveSpan, maxStart, onSeekTime, report.meta.start],
  )

  const handleSelectHit = useCallback(
    (hit: TimelineCombatHit, viaHover = false) => {
      setF(hit.frame)
      if (!viaHover) {
        onSelectHit(hit.combatHit)
        if (hit.combatHit.pts !== null) onSeekTime(hit.combatHit.pts)
      }
    },
    [onSelectHit, onSeekTime],
  )

  const frameEntry = useMemo(() => hitFrames.find((hf) => hf.frame === f), [hitFrames, f])
  const selectedHitOffset = useMemo(() => {
    if (!frameEntry || !selectedTimelineHit) return 0
    const idx = frameEntry.data.indexOf(selectedTimelineHit)
    return idx >= 0 ? idx : 0
  }, [frameEntry, selectedTimelineHit])

  const inspectedCombatHit = selectedTimelineHit?.combatHit ?? frameEntry?.data[0]?.combatHit ?? null
  const actorName = (id: string) =>
    id === 'reaction'
      ? t('combat.char.reaction')
      : (catalogById.get(id)?.name ?? report.party.find((p) => p.id === id)?.name ?? id)

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <TooltipProvider delayDuration={180}>
          <div className="lab-page">
            <div className="rotation-view">
              <div className="timeline-dock">
                <div className="timeline-dock-shell border-0 shadow-none">
                  <TimelineToolbar
                    seconds={seconds}
                    total={total}
                    start={start}
                    end={end}
                    span={effectiveSpan}
                    f={f}
                    peakHit={peakHit}
                    skippedBurst={null}
                    hoverFollow={hoverFollow}
                    showSeals={false}
                    onZoom={zoomTo}
                    onPan={pan}
                    onInspectFrame={(frame) => inspectFrame(frame)}
                    onJump={(frame) => {
                      setHoverFollow(false)
                      inspectFrame(frame, true)
                    }}
                    onPeakHit={() => {
                      if (!peakHit) return
                      setHoverFollow(false)
                      inspectFrame(peakHit.frame, true)
                      handleSelectHit(peakHit)
                    }}
                    onSkippedBurst={() => {}}
                    onToggleFollow={() => setHoverFollow((v) => !v)}
                  />

                  <div className="timeline-axis-grid timeline-axis-sync bg-card">
                    <div
                      style={{ height: `${FX_RULER_H * uiK}px` }}
                      className="relative flex items-end justify-between border-r border-border/60 px-2.5 pb-1.5 text-[0.6875rem] text-muted-foreground shadow-[inset_0_-0.0625rem_0_var(--track-rule)]"
                    >
                      <span className="truncate text-sm font-bold text-foreground xl:text-base">
                        {t('combat.section.timeline')}
                      </span>
                    </div>
                    <PixiEffectsRuler
                      total={total}
                      start={start}
                      span={effectiveSpan}
                      f={f}
                      hoverBus={hoverBus}
                      onViewportChange={updateViewport}
                      onInspectFrame={(frame) => inspectFrame(frame)}
                      onCenterFrame={() => setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))}
                    />
                  </div>

                  <div ref={lanesRef} className="tl-lanes rotation-tracks timeline-axis-grid timeline-axis-sync">
                    {chars.map((c, i) => {
                      const isSelectedChar = selectedCharIndex === i
                      return (
                        <div
                          key={c.id}
                          ref={(el) => {
                            memberRowRefs.current[i] = el
                            if (memberRowRefs.current.length > chars.length) memberRowRefs.current.length = chars.length
                          }}
                          className={cn(
                            'col-start-1 rotation-member relative border-r border-border/60',
                            c.element,
                            i % 2 === 1 && 'bg-foreground/[0.02]',
                            !isSelectedChar && activeIndex === i && 'rotation-member-active',
                            isSelectedChar && 'bg-accent/70',
                          )}
                        >
                          <MemberLabel
                            char={c}
                            share={shares[c.id]}
                            seal={undefined}
                            selfSealed={false}
                            meter={null}
                            selected={isSelectedChar}
                            onToggle={() => onSelectActor(isSelectedChar ? null : c.id)}
                          />
                        </div>
                      )
                    })}

                    {hasSharedHits && (
                      <div
                        ref={sharedRowRef}
                        className={cn(
                          'col-start-1 flex items-center justify-end border-r border-border/60 pr-2.5 text-xs font-medium text-muted-foreground',
                          chars.length % 2 === 1 && 'bg-foreground/[0.02]',
                        )}
                        style={{ height: sharedLaneHeight + 'px' }}
                      >
                        {showUnmatched ? t('combat.timeline.sharedLane') : t('combat.char.reaction')}
                      </div>
                    )}

                    <PixiRotationCanvas
                      chars={chars}
                      groups={groups}
                      activeIndex={activeIndex}
                      hitFrames={hitFrames}
                      total={total}
                      start={start}
                      span={effectiveSpan}
                      f={f}
                      selectedHit={selectedHitOffset}
                      latestHits={frameEntry?.data}
                      hoverFollow={hoverFollow}
                      rulerHeight={0}
                      laneHeight={trackMetrics.laneH}
                      rowBottoms={trackMetrics.rowBottoms}
                      totalHeightOverride={trackMetrics.totalH}
                      damageHeight={sharedLaneHeight}
                      rowSpan={rotationRowCount}
                      highlightedOwnerIndex={selectedCharIndex}
                      highlightedHits={highlightedHits}
                      critFocus={critFocus}
                      hoverBus={hoverBus}
                      onViewportChange={updateViewport}
                      onInspectFrame={(frame) => inspectFrame(frame)}
                      onSelectHit={(_, hit, via) => handleSelectHit(hit as TimelineCombatHit, via === 'hover')}
                      onCenterFrame={() => setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))}
                    />
                  </div>

                  {hitFrames.length > 0 && (
                    <TimelineLegend
                      legendItems={legendItems}
                      critItems={critItems}
                      focus={critFocus}
                      onFocusChange={setCritFocus}
                    />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/35 px-3 py-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {inspectedCombatHit && (
                        <>
                          <span className="tabular-nums text-muted-foreground">
                            {inspectedCombatHit.time.toFixed(2)}s
                            {inspectedCombatHit.firstFrame !== null ? ` · #${inspectedCombatHit.firstFrame}` : ''}
                          </span>
                          <span className="font-medium">{actorName(inspectedCombatHit.id)}</span>
                          {inspectedCombatHit.skill && (
                            <span className="max-w-56 truncate text-muted-foreground">{inspectedCombatHit.skill}</span>
                          )}
                          <span className="font-semibold tabular-nums">{formatInt(inspectedCombatHit.damage)}</span>
                          {inspectedCombatHit.simDamage !== null && (
                            <span className="tabular-nums text-muted-foreground">
                              / {formatInt(inspectedCombatHit.simDamage)}
                            </span>
                          )}
                          {inspectedCombatHit.ratio !== null && (
                            <span
                              className={cn('font-semibold tabular-nums', ratioTextClass(inspectedCombatHit.ratio))}
                            >
                              {formatRatioPct(inspectedCombatHit.ratio)}
                            </span>
                          )}
                          <Badge variant="outline" className="text-[10px]">
                            {t('combat.status.' + inspectedCombatHit.status)}
                          </Badge>
                        </>
                      )}
                    </div>
                    {unmatchedCount > 0 && (
                      <Button
                        size="xs"
                        variant={showUnmatched ? 'secondary' : 'ghost'}
                        onClick={() => setShowUnmatched((v) => !v)}
                      >
                        {showUnmatched
                          ? t('combat.timeline.verifiedOnly', { n: verifiedCount })
                          : t('combat.timeline.showUnmatched', { n: unmatchedCount })}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </TooltipProvider>
      </CardContent>
    </Card>
  )
}
