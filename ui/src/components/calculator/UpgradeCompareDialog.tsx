import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleArrowUp, Loader2, Play, Square, Scale } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert } from '@/components/ui/alert'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Avatar } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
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
import { significanceBadgeStyle } from './CompareView'

interface EvaluatedRow {
  variant: UpgradeVariant
  result: any
  snapshot: CompareSnapshot
  report: ComparisonReport | null
}

const signedPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

export function UpgradeCompareDialog({
  open,
  onOpenChange,
  initialSlot = 0,
  state,
  db,
  currentResult,
  conditionsKey,
  runEvaluate,
  runSimulate,
  onApplyVariant,
  onInspectDiff,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialSlot?: number
  state: any
  db: any
  currentResult: any
  conditionsKey: string
  runEvaluate: (payload: any, signal: AbortSignal) => Promise<any>
  runSimulate: (input: any, signal: AbortSignal, onProgress?: (ev: any) => void) => Promise<any>
  onApplyVariant: (nextTeam: any[], label: string) => void
  onInspectDiff: (baselineSnap: CompareSnapshot, variantResult: any, variantState: any, variantMembers: any[]) => void
}) {
  const t = useT()
  const [slot, setSlot] = useState(initialSlot)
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

  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null)
  const [error, setError] = useState('')
  const [rows, setRows] = useState<EvaluatedRow[]>([])
  const ctrlRef = useRef<AbortController | null>(null)

  const hasCurrentScript = Boolean(currentResult?.best?.script)

  useEffect(() => {
    if (open) {
      setSlot(initialSlot)
      setError('')
      setRows([])
      setCustomWeaponId('')
      setCustomRefine('1')
      setMode(hasCurrentScript ? 'fixed' : 'reopt')
    } else {
      ctrlRef.current?.abort()
      ctrlRef.current = null
      setRunning(false)
      setProgress(null)
    }
  }, [open, initialSlot, hasCurrentScript])

  const findChar = (id: string) => db.characters.find((c: any) => c.id === id)
  const members = useMemo(() => state.team.map((m: any) => findChar(m.id)), [state.team, db.characters])
  const partyLabel = useMemo(() => members.map((m: any) => m?.name ?? '').join(' / '), [members])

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
    setRunning(false)
    setProgress(null)
  }

  async function handleRun() {
    if (variants.length < 2) {
      setError(t('upgrade.noVariants'))
      return
    }
    ctrlRef.current?.abort()
    const ctrl = (ctrlRef.current = new AbortController())
    setRunning(true)
    setError('')
    setRows([])

    const fixedScript = effectiveMode === 'fixed' ? currentResult?.best?.script : null
    const sharedSeed = currentResult?.optimization?.evalSeed ?? currentResult?.optimization?.firstSeed
    const collected: EvaluatedRow[] = []
    let baseSnap: CompareSnapshot | null = null

    try {
      for (const [idx, variant] of variants.entries()) {
        ctrl.signal.throwIfAborted()
        const label = t(variant.labelKey, variant.labelVars)
        setProgress({ done: idx, total: variants.length, label })

        const variantState = {
          ...state,
          team: variant.team,
          ...(fixedScript && sharedSeed != null ? { firstSeed: sharedSeed } : {}),
        }

        let res: any
        if (fixedScript) {
          res = await runEvaluate(
            {
              input: variantState,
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

        const snap = buildCompareSnapshot(res, members, partyLabel, conditionsKey, findChar, {
          team: variant.team,
          db,
          state: variantState,
          label: `${charMeta.name} · ${label}`,
          verified: Boolean(fixedScript),
          fixedScript: Boolean(fixedScript),
        })

        if (variant.id === 'baseline') {
          baseSnap = snap
          collected.push({ variant, result: res, snapshot: snap, report: null })
        } else {
          const rep = baseSnap ? compareSnapshots(baseSnap, snap) : null
          collected.push({ variant, result: res, snapshot: snap, report: rep })
        }
        setRows([...collected])
      }
      setProgress({ done: variants.length, total: variants.length, label: '' })
    } catch (e: any) {
      if (!ctrl.signal.aborted) {
        setError(e.message || t('app.simFailed'))
      }
    } finally {
      if (ctrlRef.current === ctrl) ctrlRef.current = null
      setRunning(false)
      setProgress(null)
    }
  }

  const baseRow = rows.find((r) => r.variant.id === 'baseline') ?? null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(96vw,64rem)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CircleArrowUp className="size-4.5 text-primary" />
            {t('upgrade.title')}
          </DialogTitle>
        </DialogHeader>

        <DialogBody className="space-y-4 pt-3">
          <p className="text-xs text-muted-foreground">{t('upgrade.subtitle')}</p>

          {/* Character switcher */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-foreground">{t('upgrade.targetChar')}</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {members.map((c: any, idx: number) => {
                const m = state.team[idx]
                const w = db.weapons.find((x: any) => x.id === m.weapon)
                const active = idx === slot
                return (
                  <button
                    key={`${c.id}-${idx}`}
                    type="button"
                    disabled={running}
                    onClick={() => {
                      setSlot(idx)
                      setRows([])
                      setCustomWeaponId('')
                      setError('')
                    }}
                    className={cn(
                      'flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors',
                      active
                        ? 'border-primary bg-[var(--info-soft)]/70 text-foreground shadow-xs'
                        : 'border-border bg-card hover:bg-muted/50 text-foreground/85',
                    )}
                  >
                    <Avatar char={c} className="size-8 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate">{c.name}</div>
                      <div className="text-[0.6875rem] text-muted-foreground truncate">
                        {t('card.consShort', { cons: m.cons })} · {w?.name}{' '}
                        {t('card.refineShort', { refine: m.refine })}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Options Panel */}
          {charMeta && member && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-3">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-foreground">{t('upgrade.optionsLabel')}</div>
                <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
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

              <div className="grid grid-cols-1 gap-3 border-t border-border/70 pt-3 sm:grid-cols-2">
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
                        <SelectTrigger size="sm" className="h-8 text-xs">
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
                    <SelectTrigger size="sm" className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixed">{t('upgrade.modeFixed')}</SelectItem>
                      <SelectItem value="reopt">{t('upgrade.modeReopt')}</SelectItem>
                    </SelectContent>
                  </Select>
                  {!hasCurrentScript && (
                    <p className="text-[0.6875rem] text-muted-foreground">{t('upgrade.modeFixedNoScript')}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs select-none">
                  <Checkbox
                    checked={rebalanceCrit}
                    disabled={running}
                    onCheckedChange={(v) => setRebalanceCrit(Boolean(v))}
                  />
                  <span>{t('upgrade.rebalanceLabel')}</span>
                </label>
                {running ? (
                  <Button size="sm" variant="destructive" onClick={stopRun}>
                    <Square className="size-3.5" />
                    {t('upgrade.cancelBtn')}
                  </Button>
                ) : (
                  <Button size="sm" disabled={variants.length < 2} onClick={handleRun}>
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

          {running && progress && (
            <div className="rounded-xl border border-primary/35 bg-[var(--info-soft)]/50 px-4 py-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-primary">
                <Loader2 className="size-3.5 animate-spin shrink-0" />
                <span>
                  {t('upgrade.runningProgress', {
                    done: progress.done + 1,
                    total: progress.total,
                    label: progress.label,
                  })}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-200"
                  style={{ width: `${Math.max(8, Math.round((100 * progress.done) / Math.max(1, progress.total)))}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive" className="text-xs">
              {error}
            </Alert>
          )}

          {/* Results Matrix Table */}
          {rows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-border">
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
                <TableBody>
                  {rows.map((row) => {
                    const isBase = row.variant.id === 'baseline'
                    const label = t(row.variant.labelKey, row.variant.labelVars)
                    const sig = row.report?.significance
                    const topFactors = (row.report?.factors ?? [])
                      .filter(
                        (f) => f.key !== 'variance' && Math.abs(f.deltaDps) >= Math.max(30, row.snapshot.dps * 0.003),
                      )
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
                            <span
                              className={cn('font-semibold', perGold > 0 ? 'text-primary' : 'text-muted-foreground')}
                            >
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
                                    <b
                                      className={cn(f.deltaDps > 0 ? 'text-[var(--positive)]' : 'text-[var(--danger)]')}
                                    >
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
                                onClick={() => {
                                  onInspectDiff(
                                    baseRow.snapshot,
                                    row.result,
                                    { ...state, team: row.variant.team },
                                    members,
                                  )
                                  onOpenChange(false)
                                }}
                              >
                                <Scale className="size-3" />
                                {t('upgrade.inspectDetail')}
                              </Button>
                              <Button
                                size="xs"
                                variant="secondary"
                                onClick={() => {
                                  onApplyVariant(row.variant.team, `${charMeta.name} · ${label}`)
                                  onOpenChange(false)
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
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
