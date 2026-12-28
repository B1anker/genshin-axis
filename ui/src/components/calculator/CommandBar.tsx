import { useMemo } from 'react'
import { ArrowDown, Play, Settings, Square } from 'lucide-react'
import { useCountUp } from '@/hooks/useCountUp'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import type { comparisonPhase } from '@/lib/results'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { EndComparisonButton } from './CompareBar'
import { DpsAreaChart, dominantDamageElement } from './ReportView'
import { SimulationProgress } from './SimulationStatus'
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
}: {
  state: TeamState
  simulation: Pick<Simulation, 'result' | 'members' | 'status' | 'isStale' | 'retesting' | 'progress'>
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
}) {
  const t = useT()
  const { result, members, status, isStale } = simulation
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
  const dps = useCountUp(result?.best.dps ?? 0)
  const hasBaseline = phase != null
  const unchanged = phase === 'unchanged'
  const optimized = hasBaseline && result?.fixed && !result.fixed.sameAsBest
  return (
    <section
      className={cn('lab-console', leadElement, status === 'running' && 'is-running')}
      aria-label={t('cmd.consoleAria')}
    >
      <StudioArt element={leadElement} quiet running={status === 'running'} />
      <div className="lab-console-intro">
        <div className="lab-console-heading">
          <p className="lab-headline">{t(hasBaseline ? 'compare.editB' : 'cmd.headline')}</p>
          {hasBaseline && (
            <EndComparisonButton disabled={status === 'running' || simulation.retesting} onClick={onEndComparison} />
          )}
        </div>
        {status !== 'running' && (
          <p className="lab-lead">
            {hasBaseline
              ? t(unchanged ? 'cmd.compareUnchanged' : 'cmd.compareLead')
              : t(isStale ? 'cmd.staleHint' : 'cmd.lead')}
          </p>
        )}
      </div>
      {status === 'running' && !hasBaseline ? (
        <SimulationProgress progress={simulation.progress} iterations={state.iterations} duration={state.duration} />
      ) : (
        <button type="button" className="lab-dps" disabled={!result} title={t('cmd.viewContrib')} onClick={onReport}>
          <span className="lab-dps-label">
            {t(isStale ? 'cmd.lastDps' : optimized ? 'cmd.optimizedDps' : 'cmd.avgDps')}
            {result && baselineDps > 0 && <DpsDiff diff={result.best.dps / baselineDps - 1} />}
            {result && (
              <span className="lab-view-result">
                {t('cmd.overview')} <ArrowDown />
              </span>
            )}
          </span>
          <strong className={cn(!result && 'is-empty')}>{result ? fmt(dps) : '—'}</strong>
          {result && <DpsAreaChart best={result.best} element={element} compact />}
        </button>
      )}
      <div className="lab-run">
        {status === 'running' ? (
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
