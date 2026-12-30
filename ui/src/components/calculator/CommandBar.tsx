import { useMemo } from 'react'
import { ArrowDown, Eye, Play, Settings, Square } from 'lucide-react'
import { useCountUp } from '@/hooks/useCountUp'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import { overallPercent, stageHint, stageLabel } from '@/lib/progress'
import type { comparisonPhase } from '@/lib/results'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { EndComparisonButton } from './CompareBar'
import { DpsAreaChart, dominantDamageElement } from './ReportView'
import { StudioArt } from './StudioArt'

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
  const conditions = [
    ['', t('cmd.target1'), t('cmd.target2'), t('cmd.target3')][state.enemy.count] +
      (state.enemy.count > 1 ? t('cmd.spacing', { spacing: state.enemy.spacing ?? 1.5 }) : ''),
    t('cmd.seconds', { duration: state.duration }) +
      (state.polestarMs && state.polestarMs !== 4000 && enablesStellarConduct(state.team)
        ? t('cmd.polestar', { ms: state.polestarMs })
        : ''),
    t('cmd.iterations', { count: state.iterations }),
    state.driver
      ? t('cmd.driverMode', { name: findChar(state.driver).name })
      : state.deep
        ? t('cmd.deepMode')
        : t('cmd.autoMode'),
  ]
  const element = useMemo(() => (result ? dominantDamageElement(result.best, members) : ''), [result, members])
  // While running, the figure is the best rotation found so far and climbs from zero.
  const figure: number | null = (running ? progress?.bestDps : result?.best.dps) ?? null
  const dps = useCountUp(figure)
  const hasBaseline = phase != null
  const unchanged = phase === 'unchanged'
  const optimized = hasBaseline && result?.fixed && !result.fixed.sameAsBest
  return (
    <section className={cn('lab-console', leadElement, running && 'is-running')} aria-label={t('cmd.consoleAria')}>
      <StudioArt element={leadElement} quiet running={running} />
      {/* Both texts share one place, so the panel keeps its height when they swap. */}
      <div className="lab-console-intro">
        <div className={cn(running && 'is-away')}>
          <div className="lab-console-heading">
            <p className="lab-headline">{t(hasBaseline ? 'compare.editB' : 'cmd.headline')}</p>
            {hasBaseline && (
              <EndComparisonButton disabled={running || simulation.retesting} onClick={onEndComparison} />
            )}
          </div>
          <p className="lab-lead">
            {hasBaseline
              ? t(unchanged ? 'cmd.compareUnchanged' : 'cmd.compareLead')
              : t(isStale ? 'cmd.staleHint' : 'cmd.lead')}
          </p>
        </div>
        <div className={cn(!running && 'is-away')} aria-live="polite">
          {running && (
            <div key={progress?.stage} className="lab-now">
              <div className="lab-console-heading">
                <p className="lab-headline">{stageLabel(progress, t)}</p>
                {!covered && onShowProgress && (
                  <button type="button" className="lab-show-progress" onClick={onShowProgress}>
                    <Eye aria-hidden="true" />
                    {t('cmd.showProgress')}
                  </button>
                )}
              </div>
              <p className="lab-lead">{stageHint(progress, t)}</p>
            </div>
          )}
        </div>
      </div>
      <button
        type="button"
        className="lab-dps"
        disabled={!result || running}
        title={t('cmd.viewContrib')}
        onClick={onReport}
      >
        <span className="lab-dps-label">
          {t(running ? 'cmd.bestSoFar' : isStale ? 'cmd.lastDps' : optimized ? 'cmd.optimizedDps' : 'cmd.avgDps')}
          {!running && result && baselineDps > 0 && <DpsDiff diff={result.best.dps / baselineDps - 1} />}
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
            {running && (
              <>
                {!covered && `${overallPercent(progress)}% · `}
                {progress?.total > 0 && `${progress.done} / ${progress.total} · `}
                {((progress?.elapsedMs ?? 0) / 1000).toFixed(1)}s
              </>
            )}
          </span>
        )}
      </button>
      <div className="lab-run">
        {running ? (
          <button type="button" className="lab-start" onClick={onCancel}>
            <i aria-hidden="true">
              <Square />
            </i>
            {t('cmd.cancelSim')}
          </button>
        ) : (
          <button type="button" className="lab-start" onClick={onRun} disabled={unchanged || simulation.retesting}>
            <i aria-hidden="true">
              <Play />
            </i>
            {t(hasBaseline ? 'compare.reoptCompare' : isStale ? 'cmd.rerunSim' : 'cmd.startSim')}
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
          <span>{conditions.join(' · ')}</span>
        </button>
      </div>
    </section>
  )
}
