import { type RefObject, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowLeftRight, ChevronDown, Eye, Play, RotateCcw, Settings, Square } from 'lucide-react'
import { Avatar } from '@/components/common/GenshinMedia'
import { useCountUp } from '@/hooks/useCountUp'
import type { Simulation } from '@/hooks/useSimulation'
import { gameText, useT } from '@/lib/i18n'
import { overallPercent, progressHeading, stageCount, stageHint, stageLabel } from '@/lib/progress'
import type { comparisonPhase } from '@/lib/results'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { EndComparisonButton } from './CompareBar'
import { DpsAreaChart, dominantDamageElement } from './ReportView'
import { StudioArt } from './StudioArt'
import '@/styles/progress.css'

function DpsDiff({ diff }: { diff: number }) {
  const same = Math.abs(diff) < 0.0005
  return (
    <em className={cn('lab-dps-diff', same ? '' : diff < 0 ? 'is-down' : 'is-up')}>
      {diff > 0.0005 ? '+' : ''}
      {(diff * 100).toFixed(1)}%
    </em>
  )
}

/** What the page does, the latest DPS, the button that starts a simulation and its battle conditions. */
export function CommandBar({
  state,
  simulation,
  leadElement,
  phase,
  onEndComparison,
  baselineDps,
  previousDps,
  example,
  staleLabel,
  missingSlots,
  onImport,
  onCompare,
  onSwap,
  runRef,
  findChar,
  onSettings,
  onReport,
  onRun,
  onCancel,
  covered = false,
  onShowProgress,
}: {
  state: TeamState
  simulation: Pick<Simulation, 'result' | 'members' | 'status' | 'progress' | 'isStale' | 'retesting'>
  /** Element of the first member, which colours the panel. */
  leadElement: string
  phase: ReturnType<typeof comparisonPhase>
  onEndComparison: () => void
  /** DPS of the pinned baseline. */
  baselineDps?: number
  previousDps?: number
  example?: boolean
  staleLabel?: string
  missingSlots?: number
  onImport?: () => void
  onCompare?: () => void
  onSwap?: (index: number) => void
  runRef?: RefObject<HTMLButtonElement | null>
  findChar: (id: string) => any
  onSettings: () => void
  onReport: () => void
  onRun: () => void
  onCancel: () => void
  /** Whether the progress theatre currently covers the party cards. */
  covered?: boolean
  /** Reopens the progress theatre after the user collapsed it. */
  onShowProgress?: () => void
}) {
  const t = useT()
  const { result, members, status, progress, isStale } = simulation
  const running = status === 'running'
  const fresh = !!result && !isStale && !running
  const viewResult = fresh && !phase
  const comparePrevious = viewResult && previousDps != null && !!onCompare
  const referenceDps = comparePrevious ? previousDps : baselineDps
  const evaluating = running && progress?.stage === 'evaluate'
  const fixed = fresh && (result.fixedScript || result.best.kind === 'fixed')
  const count = running ? stageCount(progress, t) : ''
  const conditions = [
    ['', t('cmd.target1'), t('cmd.target2'), t('cmd.target3')][state.enemy.count] +
      (state.enemy.count > 1 ? t('cmd.spacing', { spacing: state.enemy.spacing ?? 1.5 }) : ''),
    t('cmd.seconds', { duration: state.duration }) +
      (state.polestarMs && state.polestarMs !== 4000 && enablesStellarConduct(state.team)
        ? t('cmd.polestar', { ms: state.polestarMs })
        : ''),
    evaluating
      ? ''
      : t(fixed || (fresh && !result.optimization?.retested) ? 'cmd.iterations' : 'cmd.searchRuns', {
          count: fixed ? result.best.iterations : state.iterations,
        }),
    evaluating || fixed
      ? t('cmd.fixedMode')
      : state.driver
        ? t('cmd.driverMode', { name: findChar(state.driver).name })
        : state.deep
          ? t('cmd.deepMode')
          : t('cmd.autoMode'),
  ]
  const element = useMemo(() => (result ? dominantDamageElement(result.best, members) : ''), [result, members])
  // The engine keeps reporting the screening high even while it independently retests the finalists.
  const figure: number | null = (running ? progress?.bestDps : result?.best.dps) ?? null
  const dps = useCountUp(figure)
  const hasBaseline = phase != null
  const unchanged = phase === 'unchanged'
  const optimized = hasBaseline && result?.fixed && !result.fixed.sameAsBest
  const heading = hasBaseline ? 'compare.editB' : fresh ? 'cmd.complete' : 'cmd.headline'
  const lead = hasBaseline
    ? t(unchanged ? 'cmd.compareUnchanged' : 'cmd.compareLead')
    : isStale
      ? staleLabel || t('cmd.staleHint')
      : comparePrevious
        ? t('cmd.previous', { dps: fmt(previousDps) })
        : fresh
          ? t('cmd.resultHint')
          : t(onSwap ? 'cmd.pickTeam' : 'cmd.lead')
  return (
    <section className={cn('lab-console', leadElement, running && 'is-running')} aria-label={t('cmd.consoleAria')}>
      <StudioArt element={leadElement} quiet running={running} />
      {/* Both texts share one place, so the panel keeps its height when they swap. */}
      <div className="lab-console-intro">
        <div className={cn(running && 'is-away')}>
          <div className="lab-console-heading">
            <p className="lab-headline">{t(simulation.retesting ? 'cmd.runningPair' : heading)}</p>
            {hasBaseline && (
              <EndComparisonButton disabled={running || simulation.retesting} onClick={onEndComparison} />
            )}
            {viewResult && (
              <button type="button" className="lab-run-again" onClick={onRun}>
                <RotateCcw aria-hidden="true" />
                {t('cmd.runAgain')}
              </button>
            )}
          </div>
          <p className="lab-lead">{simulation.retesting ? t('cmd.pairHint') : lead}</p>
        </div>
        <div className={cn(!running && 'is-away')} aria-live="polite">
          {running && (
            <div className="lab-now">
              <div className="lab-console-heading">
                <p className="lab-headline">{progressHeading(progress, t, !!example, hasBaseline)}</p>
                {!covered && onShowProgress && (
                  <button type="button" className="lab-show-progress" onClick={onShowProgress}>
                    <Eye aria-hidden="true" />
                    {t('cmd.showProgress')}
                  </button>
                )}
              </div>
              <details className="lab-lead lab-progress-stage">
                <summary>
                  {stageHint(progress, t)}
                  <ChevronDown aria-hidden="true" />
                </summary>
                <p>{stageLabel(progress, t)}</p>
              </details>
            </div>
          )}
        </div>
      </div>
      {!!missingSlots && !running && (
        <div className="lab-gear-warning">
          {t('cmd.emptyArtifacts', { count: missingSlots })}
          <button type="button" onClick={onImport}>
            {t('nav.importBuild')}
          </button>
        </div>
      )}
      {!result && !running && onSwap ? (
        <div className="lab-preview-team">
          {members.map((char, i) => (
            <button
              key={char.id}
              type="button"
              aria-label={t('card.swapAria', { name: char.name })}
              onClick={() => onSwap(i)}
            >
              <Avatar char={char} />
              <span>{gameText(char.name)}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          className="lab-dps"
          disabled={!result || running}
          title={running ? undefined : t('cmd.viewContrib')}
          onClick={onReport}
        >
          <span className="lab-dps-label">
            {t(
              running
                ? evaluating
                  ? 'cmd.avgDps'
                  : 'cmd.bestSoFar'
                : isStale || simulation.retesting
                  ? 'cmd.lastDps'
                  : optimized
                    ? 'cmd.optimizedDps'
                    : 'cmd.avgDps',
            )}
            {fresh && referenceDps > 0 && <DpsDiff diff={result.best.dps / referenceDps - 1} />}
            {!running && result && (
              <span className="lab-view-result">
                {t('cmd.overview')} <ArrowDown />
              </span>
            )}
          </span>
          {/* Remounted by each new best, which replays its flash. */}
          <strong key={running ? figure : 'result'} className={cn(figure == null && 'is-empty')}>
            {figure == null ? '—' : fmt(dps)}
          </strong>
          {!running && result && <DpsAreaChart best={result.best} element={element} compact />}
          {/* Takes the chart's place at the same height, so nothing below it moves. */}
          {(running || !result) && (
            <span className="lab-step">
              {count && <span className="lab-overall">{t('cmd.overall', { percent: overallPercent(progress) })}</span>}
              {count && <span>{count}</span>}
              {running && progress?.elapsedMs > 0 && <span>{(progress.elapsedMs / 1000).toFixed(1)}s</span>}
            </span>
          )}
        </button>
      )}
      <div className="lab-run">
        {running ? (
          <button type="button" className="lab-start" onClick={onCancel}>
            <i aria-hidden="true">
              <Square />
            </i>
            {t('cmd.cancelSim')}
          </button>
        ) : viewResult ? (
          <button type="button" className="lab-start is-next" onClick={comparePrevious ? onCompare : onReport}>
            <i aria-hidden="true">{comparePrevious ? <ArrowLeftRight /> : <ArrowDown />}</i>
            {t(comparePrevious ? 'cmd.comparePrevious' : 'cmd.showOpening')}
          </button>
        ) : (
          <button
            type="button"
            ref={runRef}
            className="lab-start"
            onClick={onRun}
            disabled={unchanged || simulation.retesting}
          >
            <i aria-hidden="true">
              <Play />
            </i>
            {t(
              hasBaseline
                ? 'compare.reoptCompare'
                : isStale
                  ? 'cmd.rerunSim'
                  : example
                    ? 'cmd.runExample'
                    : 'cmd.startSim',
            )}
          </button>
        )}
        <button
          type="button"
          className="lab-conditions"
          onClick={onSettings}
          title={t('cmd.battleSettingsTitle', { level: state.enemy.level, count: state.enemy.count })}
        >
          <Settings />
          <b>{t('cmd.battleSettings')}</b>
          <span>
            {conditions.slice(0, 2).join(' · ')}
            <br />
            {conditions.slice(2).filter(Boolean).join(' · ')}
          </span>
        </button>
      </div>
    </section>
  )
}

/** Keep simulation within reach after scrolling to the last party slot. */
export function MobileRun({
  runRef,
  label,
  onRun,
  onUndo,
}: {
  runRef: RefObject<HTMLButtonElement | null>
  label: string
  onRun: () => void
  onUndo?: () => void
}) {
  const t = useT()
  const [pastButton, setPastButton] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setPastButton(entry.boundingClientRect.bottom <= 0))
    if (runRef.current) observer.observe(runRef.current)
    return () => observer.disconnect()
  }, [runRef])
  if (!pastButton) return null
  return (
    <div className="lab-mobile-run">
      {onUndo && (
        <button type="button" onClick={onUndo}>
          <RotateCcw aria-hidden="true" />
          {t('common.undo')}
        </button>
      )}
      <button type="button" onClick={onRun}>
        <Play aria-hidden="true" />
        {label}
      </button>
    </div>
  )
}
