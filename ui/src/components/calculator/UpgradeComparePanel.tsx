import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, SlidersHorizontal, CircleArrowUp, Loader2, Play, Square, Scale } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert } from '@/components/ui/alert'
import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Avatar } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
import { fixedUpgradeInput } from '@/lib/results'
import '@/lib/locales/compare'
import { buildCompareSnapshot, compareSnapshots, type CompareSnapshot, type ComparisonReport } from '@lib/compare.ts'
import {
  buildUpgradeVariants,
  getFourStarBenchmarkWeapon,
  getSignatureWeapon,
  type UpgradeVariant,
} from '@shared/team/upgrades.ts'
import { maxRefine } from '@shared/team/gear.ts'
import { fmt } from '@shared/format.ts'
import { CompareView, significanceBadgeStyle } from './CompareView'
import { UpgradeRace } from './UpgradeRace'
import { DpsAreaChart } from './ReportView'

interface EvaluatedRow {
  variant: UpgradeVariant
  snapshot: CompareSnapshot
  report: ComparisonReport | null
}

const signedPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

export function UpgradeComparePanel({
  slot,
  onSlotChange,
  busy,
  state,
  db,
  currentResult,
  conditionsKey,
  runEvaluate,
  runSimulate,
  onApplyVariant,
}: {
  slot: number
  onSlotChange: (slot: number) => void
  busy: boolean
  state: any
  db: any
  currentResult: any
  conditionsKey: string
  runEvaluate: (payload: any, signal: AbortSignal) => Promise<any>
  runSimulate: (input: any, signal: AbortSignal, onProgress?: (ev: any) => void) => Promise<any>
  onApplyVariant: (nextTeam: any[], label: string) => void
}) {
  const t = useT()
  const [detail, setDetail] = useState<EvaluatedRow | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (detail) detailRef.current?.scrollIntoView({ block: 'start' })
  }, [detail])
  const [includeC1, setIncludeC1] = useState(true)
  const [includeC2, setIncludeC2] = useState(true)
  const [includeC6, setIncludeC6] = useState(false)
  const [includeSigR1, setIncludeSigR1] = useState(true)
  const [includeCombo, setIncludeCombo] = useState(true)
  const [includeSigR5, setIncludeSigR5] = useState(false)
  const [includeFourStar, setIncludeFourStar] = useState(true)
  const [customWeaponId, setCustomWeaponId] = useState('')
  const [customRefine, setCustomRefine] = useState('1')
  const [mode, setMode] = useState<'fixed' | 'reopt'>('fixed')
  const [rebalanceCrit, setRebalanceCrit] = useState(false)

  const resultsRef = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null)
  const running = progress !== null
  const [error, setError] = useState('')
  const [rows, setRows] = useState<EvaluatedRow[]>([])
  const ctrlRef = useRef<AbortController | null>(null)
  const raceRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!running) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    raceRef.current?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  }, [running])

  const hasCurrentScript = Boolean(currentResult?.best?.script)

  const findChar = useCallback((id: string) => db.characters.find((c: any) => c.id === id), [db.characters])
  const members = useMemo(() => state.team.map((m: any) => findChar(m.id)), [state.team, findChar])
  const partyLabel = members.map((m: any) => m?.name ?? '').join(' / ')

  const member = state.team[slot]
  const charMeta = members[slot]
  const curWeapon = db.weapons.find((w: any) => w.id === member?.weapon)
  const sigWeapon = charMeta ? getSignatureWeapon(charMeta.id, db) : null
  const fourStarRef = charMeta && curWeapon?.rarity === 5 ? getFourStarBenchmarkWeapon(charMeta, member, db) : null
  const alreadyHoldingSig = Boolean(sigWeapon && curWeapon?.id === sigWeapon.id)
  const isAloy = charMeta?.id === 'aloy'

  const weaponOptions = useMemo(() => {
    if (!charMeta) return []
    return db.weapons
      .filter((w: any) => w.weaponType === charMeta.weaponType && w.rarity >= 4)
      .slice()
      .sort((a: any, b: any) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'zh'))
  }, [charMeta, db.weapons])

  const customWeaponObj = useMemo(
    () => weaponOptions.find((w: any) => w.id === customWeaponId) ?? null,
    [weaponOptions, customWeaponId],
  )

  const variants = useMemo(
    () =>
      buildUpgradeVariants(state, slot, db, {
        includeC1,
        includeC2,
        includeC6,
        includeSigR1,
        includeCombo,
        includeSigR5,
        includeFourStar,
        customWeaponId,
        customWeaponRefine: Number(customRefine) || 1,
        rebalanceCrit,
      }),
    [
      state,
      slot,
      db,
      includeC1,
      includeC2,
      includeC6,
      includeSigR1,
      includeCombo,
      includeSigR5,
      includeFourStar,
      customWeaponId,
      customRefine,
      rebalanceCrit,
    ],
  )

  const effectiveMode = hasCurrentScript ? mode : 'reopt'
  const hasRotationSensitive = variants.some((v) => v.id !== 'baseline' && v.mayAffectRotation)

  function stopRun() {
    ctrlRef.current?.abort()
    ctrlRef.current = null
    setProgress(null)
  }

  // Keep completed rows across tab switches, but never apply them to another team or set of options.
  const [run, setRun] = useState<{ variants: UpgradeVariant[]; mode: string; result: any } | null>(null)
  if (run && (run.variants !== variants || run.mode !== effectiveMode || run.result !== currentResult || busy)) {
    setRun(null)
    setRows([])
    setDetail(null)
    setError('')
    setProgress(null)
  }
  useEffect(() => () => ctrlRef.current?.abort(), [variants, effectiveMode, currentResult, busy])

  useEffect(() => {
    if (!running && rows.length > 1) resultsRef.current?.scrollIntoView({ block: 'nearest' })
  }, [running, rows])

  async function handleRun() {
    if (variants.length < 2) {
      setError(t('upgrade.noVariants'))
      return
    }
    ctrlRef.current?.abort()
    const ctrl = (ctrlRef.current = new AbortController())
    setRun({ variants, mode: effectiveMode, result: currentResult })
    setDetail(null)
    setError('')
    setRows([])

    const fixedScript = effectiveMode === 'fixed' ? currentResult?.best?.script : null
    const collected: EvaluatedRow[] = []
    let baseSnap: CompareSnapshot | null = null

    try {
      for (const [idx, variant] of variants.entries()) {
        ctrl.signal.throwIfAborted()
        const label = t(variant.labelKey, variant.labelVars)
        setProgress({ done: idx, total: variants.length, label })

        const variantState = { ...state, team: variant.team }

        let res: any
        if (fixedScript) {
          res = await runEvaluate(
            {
              input: fixedUpgradeInput(variantState, currentResult),
              script: fixedScript,
              driver: currentResult.best.driver,
              title: currentResult.best.title,
              order: currentResult.best.order,
              verified: true,
            },
            ctrl.signal,
          )
        } else {
          res = await runSimulate(variantState, ctrl.signal)
        }

        ctrl.signal.throwIfAborted()
        const snap = buildCompareSnapshot(res, members, partyLabel, conditionsKey, findChar, {
          team: variant.team,
          db,
          state: variantState,
          label: `${charMeta.name} · ${label}`,
        })

        if (variant.id === 'baseline') {
          baseSnap = snap
          collected.push({ variant, snapshot: snap, report: null })
        } else {
          const rep = baseSnap ? compareSnapshots(baseSnap, snap) : null
          collected.push({ variant, snapshot: snap, report: rep })
        }
        setRows([...collected])
      }
    } catch (e: any) {
      if (!ctrl.signal.aborted) {
        setError(e.message || t('app.simFailed'))
      }
    } finally {
      if (ctrlRef.current === ctrl) {
        ctrlRef.current = null
        setProgress(null)
      }
    }
  }

  const baseRow = rows.find((r) => r.variant.id === 'baseline') ?? null

  return (
    <div className="space-y-4">
      <Card className="space-y-4 px-4 py-4 sm:px-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 font-semibold">
            <CircleArrowUp className="size-4.5 text-primary" />
            {t('upgrade.title')}
          </h2>
          <p className="text-xs text-muted-foreground">{t('upgrade.subtitle')}</p>
        </div>

        {/* Character switcher */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-foreground">{t('upgrade.targetChar')}</div>
          <div className="lab-roster">
            {members.map((c: any, idx: number) => {
              const m = state.team[idx]
              const w = db.weapons.find((x: any) => x.id === m.weapon)
              const active = idx === slot
              return (
                <button
                  key={`${c.id}-${idx}`}
                  type="button"
                  disabled={running}
                  aria-pressed={active}
                  onClick={() => onSlotChange(idx)}
                  className={cn('lab-roster-slot flex items-center gap-2 text-left text-xs', c.element)}
                >
                  <Avatar char={c} className="size-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{c.name}</div>
                    <div className="text-[0.6875rem] text-muted-foreground truncate">
                      {t('card.consShort', { cons: m.cons })} · {w?.name} {t('card.refineShort', { refine: m.refine })}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Options Panel */}
        {charMeta && member && (
          <div className="space-y-3">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">{t('upgrade.optionsLabel')}</div>
              <div className="lab-upgrade-choices flex flex-wrap gap-2 text-[0.8125rem]">
                {!isAloy && member.cons + 1 <= 6 && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeC1}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeC1(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.c1', { cons: member.cons + 1 })}</span>
                  </label>
                )}
                {!isAloy && member.cons + 2 <= 6 && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeC2}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeC2(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.c2', { cons: member.cons + 2 })}</span>
                  </label>
                )}
                {!isAloy && member.cons < 6 && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeC6}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeC6(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.c6')}</span>
                  </label>
                )}
                {sigWeapon && !alreadyHoldingSig && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeSigR1}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeSigR1(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.sigR1', { weapon: sigWeapon.name })}</span>
                  </label>
                )}
                {sigWeapon && !alreadyHoldingSig && !isAloy && member.cons < 6 && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeCombo}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeCombo(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.combo')}</span>
                  </label>
                )}
                {(sigWeapon || (curWeapon?.rarity === 5 && member.refine < maxRefine(curWeapon))) && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeSigR5}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeSigR5(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.sigR5', { weapon: (sigWeapon ?? curWeapon).name })}</span>
                  </label>
                )}
                {fourStarRef && curWeapon?.rarity === 5 && (
                  <label className="flex cursor-pointer items-center gap-1.5 select-none">
                    <Checkbox
                      checked={includeFourStar}
                      disabled={running}
                      onCheckedChange={(v) => setIncludeFourStar(Boolean(v))}
                    />
                    <span>{t('upgrade.opt.fourStar', { weapon: fourStarRef.name })}</span>
                  </label>
                )}
              </div>
            </div>

            <details className="lab-fold border-t border-border/70">
              <summary>
                <SlidersHorizontal />
                {t('report.upgradeOptions')}
                <ChevronDown className="lab-caret" />
              </summary>
              <div className="grid grid-cols-1 gap-3 pb-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">{t('upgrade.customWeapon')}</div>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <Select
                        value={customWeaponId}
                        disabled={running}
                        onValueChange={(v) => {
                          setCustomWeaponId(v)
                          const w = weaponOptions.find((x: any) => x.id === v)
                          if (w) setCustomRefine(w.rarity === 5 ? '1' : String(maxRefine(w)))
                        }}
                      >
                        <SelectTrigger aria-label={t('upgrade.customWeapon')} size="sm" className="h-8 text-xs">
                          <SelectValue placeholder={t('upgrade.customWeaponNone')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="">{t('upgrade.customWeaponNone')}</SelectItem>
                          {weaponOptions.map((w: any) => (
                            <SelectItem key={w.id} value={w.id}>
                              {'★'.repeat(w.rarity)} {w.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {customWeaponObj && (
                      <div className="w-20">
                        <Select value={customRefine} disabled={running} onValueChange={setCustomRefine}>
                          <SelectTrigger size="sm" className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: maxRefine(customWeaponObj) }, (_, i) => i + 1).map((r) => (
                              <SelectItem key={r} value={String(r)}>
                                {t('card.refineShort', { refine: r })}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">{t('upgrade.modeLabel')}</div>
                  <Select
                    value={effectiveMode}
                    disabled={running || !hasCurrentScript}
                    onValueChange={(v) => setMode(v as 'fixed' | 'reopt')}
                  >
                    <SelectTrigger aria-label={t('upgrade.modeLabel')} size="sm" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixed">{t('upgrade.modeFixed')}</SelectItem>
                      <SelectItem value="reopt">{t('upgrade.modeReopt')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      !hasCurrentScript
                        ? 'upgrade.modeFixedNoScript'
                        : effectiveMode === 'fixed'
                          ? 'upgrade.fixedExplain'
                          : 'upgrade.bestExplain',
                    )}
                  </p>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs select-none">
                <Checkbox
                  checked={rebalanceCrit}
                  disabled={running}
                  onCheckedChange={(v) => setRebalanceCrit(Boolean(v))}
                />
                <span>{t('upgrade.rebalanceLabel')}</span>
              </label>
            </details>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {[
                  t(effectiveMode === 'fixed' ? 'upgrade.modeFixed' : 'upgrade.modeReopt'),
                  customWeaponObj && customWeaponObj.name + ' ' + t('card.refineShort', { refine: customRefine }),
                  rebalanceCrit && t('upgrade.rebalancedTag'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {running ? (
                <Button size="sm" variant="destructive" onClick={stopRun}>
                  <Square className="size-3.5" />
                  {t('upgrade.cancelBtn')}
                </Button>
              ) : (
                <Button size="sm" disabled={busy || variants.length < 2} onClick={handleRun}>
                  <Play className="size-3.5" />
                  {t('upgrade.runBtn', { count: variants.length })}
                </Button>
              )}
            </div>
            {effectiveMode === 'fixed' && hasRotationSensitive && (
              <p className="text-[0.6875rem] text-muted-foreground">{t('upgrade.rotationHint')}</p>
            )}
          </div>
        )}

        {run && (running || rows.length > 1) && (
          <div
            ref={raceRef}
            className="mo-rise space-y-2 rounded-xl border border-primary/35 bg-[var(--info-soft)]/50 px-4 py-3"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              {running ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" />
              ) : (
                <CircleArrowUp className="size-3.5 shrink-0" />
              )}
              <span>
                {progress
                  ? t('upgrade.runningProgress', {
                      done: progress.done + 1,
                      total: progress.total,
                      label: progress.label,
                    })
                  : t('upgrade.raceTitle')}
              </span>
            </div>
            {/* Keeps its place when the run ends, so the lanes do not jump. */}
            <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', !running && 'invisible')}>
              <div
                className="h-full rounded-full bg-primary transition-all duration-200"
                style={{
                  width: `${progress ? Math.max(8, Math.round((100 * progress.done) / Math.max(1, progress.total))) : 100}%`,
                }}
              />
            </div>
            <UpgradeRace
              lanes={run.variants.slice(1).map((variant) => {
                const sig = rows.find((row) => row.variant.id === variant.id)?.report?.significance
                return {
                  id: variant.id,
                  label: t(variant.labelKey, variant.labelVars),
                  gain: sig?.diffPct ?? null,
                  clear: sig?.status === 'significant_up',
                }
              })}
              current={progress ? run.variants[progress.done].id : null}
              running={running}
              element={charMeta?.element ?? ''}
            />
          </div>
        )}

        {error && (
          <Alert variant="destructive" className="text-xs">
            {error}
          </Alert>
        )}
      </Card>
      {/* Results Matrix Table */}
      {rows.length > 0 && (
        <div ref={resultsRef} className="overflow-x-auto rounded-xl border border-border bg-card scroll-mb-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('upgrade.colVariant')}</TableHead>
                <TableHead className="text-right">{t('upgrade.colGold')}</TableHead>
                <TableHead className="text-right">{t('upgrade.colDps')}</TableHead>
                <TableHead className="text-right">{t('upgrade.colGain')}</TableHead>
                <TableHead className="text-right">{t('upgrade.colPerGold')}</TableHead>
                <TableHead>{t('upgrade.colSig')}</TableHead>
                <TableHead>{t('upgrade.colDrivers')}</TableHead>
                <TableHead className="text-right">{t('upgrade.colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="mo-cascade">
              {rows.map((row) => {
                const isBase = row.variant.id === 'baseline'
                const label = t(row.variant.labelKey, row.variant.labelVars)
                const sig = row.report?.significance
                const topFactors = (row.report?.factors ?? [])
                  .filter((f) => f.key !== 'variance' && Math.abs(f.deltaDps) >= Math.max(30, row.snapshot.dps * 0.003))
                  .slice(0, 2)
                const perGold =
                  !isBase && sig && row.variant.extraGolds > 0 ? sig.diffPct / row.variant.extraGolds : null

                return (
                  <TableRow key={row.variant.id} className={cn(isBase && 'bg-muted/35')}>
                    <TableCell className="font-medium">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{label}</span>
                        {row.variant.rebalanced && (
                          <Badge variant="muted" className="text-[0.625rem]">
                            {t('upgrade.rebalancedTag')}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                      {isBase
                        ? t('upgrade.goldBase')
                        : row.variant.extraGolds > 0
                          ? t('upgrade.goldPlus', { n: row.variant.extraGolds })
                          : row.variant.extraGolds < 0
                            ? t('upgrade.goldMinus', { n: row.variant.extraGolds })
                            : t('upgrade.goldFree')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{fmt(row.snapshot.dps)}</TableCell>
                    <TableCell
                      className={cn(
                        'text-right tabular-nums font-semibold',
                        isBase || !sig || sig.status === 'tie'
                          ? 'text-muted-foreground'
                          : sig.diffDps > 0
                            ? 'text-[var(--positive)]'
                            : 'text-[var(--danger)]',
                      )}
                    >
                      {isBase || !sig ? '—' : signedPct(sig.diffPct)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">
                      {perGold != null ? (
                        <span className={cn('font-semibold', perGold > 0 ? 'text-primary' : 'text-muted-foreground')}>
                          {t('upgrade.perGoldVal', { pct: signedPct(perGold) })}
                        </span>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      {isBase || !sig ? (
                        <Badge variant="muted" className="text-[0.625rem]">
                          {t('upgrade.goldBase')}
                        </Badge>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap',
                            significanceBadgeStyle(sig.status),
                          )}
                        >
                          {t(`compare.verdict.${sig.status}`)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {topFactors.length
                          ? topFactors.map((f) => (
                              <span
                                key={f.key}
                                className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-[0.6875rem] whitespace-nowrap"
                              >
                                <span>{t(`compare.factor.${f.key}`)}</span>
                                <b className={cn(f.deltaDps > 0 ? 'text-[var(--positive)]' : 'text-[var(--danger)]')}>
                                  {signedPct(f.deltaPct)}
                                </b>
                              </span>
                            ))
                          : '—'}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {!isBase && baseRow && (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="xs"
                            variant="outline"
                            aria-expanded={detail === row}
                            onClick={() => setDetail(detail === row ? null : row)}
                          >
                            <Scale className="size-3" />
                            {t('upgrade.inspectDetail')}
                          </Button>
                          <Button
                            size="xs"
                            variant="secondary"
                            disabled={busy || running}
                            onClick={() => {
                              onApplyVariant(row.variant.team, `${charMeta.name} · ${label}`)
                            }}
                          >
                            <Check className="size-3" />
                            {t('upgrade.applyVariant')}
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {detail && baseRow && (
        <div ref={detailRef} className="space-y-3 scroll-mt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">
              {detail.snapshot.names} · {t('upgrade.inspectDetail')}
            </h3>
            <Button variant="outline" size="sm" onClick={() => setDetail(null)}>
              {t('common.close')}
            </Button>
          </div>
          <CompareView
            baseline={baseRow.snapshot}
            currentSnapshot={detail.snapshot}
            chars={members}
            chart={<DpsAreaChart best={detail.snapshot} baseline={baseRow.snapshot} element={charMeta.element} />}
          />
        </div>
      )}
    </div>
  )
}
