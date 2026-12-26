import { useMemo } from 'react'
import { Clock, Loader2, Play, Repeat, Settings, Square, Target, Wand2 } from 'lucide-react'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { DpsAreaChart, dominantDamageElement } from './ReportView'
import { progressPercent } from './SimulationStatus'

function DpsDiff({ diff }: { diff: number }) {
  const same = Math.abs(diff) < 0.0005
  return (
    <em
      className={cn(
        'lab-dps-diff',
        same ? 'text-muted-foreground' : diff < 0 ? 'text-[var(--danger)]' : 'text-[var(--positive)]',
      )}
    >
      {diff > 0.0005 ? '+' : ''}
      {(diff * 100).toFixed(1)}%
    </em>
  )
}

/** Takes the place of the DPS while a new result is computed. */
function RunProgress({ progress, lastDps }: { progress: any; lastDps: number }) {
  const t = useT()
  return (
    <span className="lab-run">
      <span>
        <Loader2 className="animate-spin" />
        <span className="truncate">{progress?.label || t('cmd.computing')}</span>
        <small>
          {progress?.total > 1 && `${progress.done} / ${progress.total} · `}
          {((progress?.elapsedMs ?? 0) / 1000).toFixed(1)}s
        </small>
      </span>
      <span className="truncate">
        {progress?.bestDps != null
          ? t('cmd.bestSoFar', { dps: fmt(progress.bestDps) })
          : `${t('cmd.lastDps')} ${fmt(lastDps)}`}
      </span>
    </span>
  )
}

/** Battle conditions, the latest DPS and the button that starts a simulation. */
export function CommandBar({
  state,
  simulation,
  hasBaseline,
  baselineDps,
  findChar,
  onSettings,
  onReport,
  onRun,
  onCancel,
}: {
  state: TeamState
  simulation: Simulation
  hasBaseline: boolean
  /** DPS of the pinned baseline. */
  baselineDps?: number
  findChar: (id: string) => any
  onSettings: () => void
  onReport: () => void
  onRun: () => void
  onCancel: () => void
}) {
  const t = useT()
  const { result, members, status, isStale, progress } = simulation
  const running = status === 'running'
  const element = useMemo(() => (result ? dominantDamageElement(result.best, members) : ''), [result, members])
  return (
    <div className="lab-command-bar">
      <div className="lab-command">
        <button
          type="button"
          className="lab-conditions"
          onClick={onSettings}
          title={t('cmd.battleSettingsTitle', { level: state.enemy.level, count: state.enemy.count })}
        >
          <span>
            <Settings />
            {t('cmd.battleSettings')}
          </span>
          <span>
            <Target />
            {['', t('cmd.target1'), t('cmd.target2'), t('cmd.target3')][state.enemy.count]}
            {state.enemy.count > 1 && t('cmd.spacing', { spacing: state.enemy.spacing ?? 1.5 })}
          </span>
          <span>
            <Clock />
            {t('cmd.seconds', { duration: state.duration })}
            {state.polestarMs && state.polestarMs !== 4000 && enablesStellarConduct(state.team)
              ? t('cmd.polestar', { ms: state.polestarMs })
              : ''}
          </span>
          <span>
            <Repeat />
            {t('cmd.iterations', { count: state.iterations })}
          </span>
          <span>
            <Wand2 />
            {state.driver
              ? t('cmd.driverMode', { name: findChar(state.driver).name })
              : state.deep
                ? t('cmd.deepMode')
                : t('cmd.autoMode')}
          </span>
        </button>
        <button type="button" className="lab-dps" disabled={!result} title={t('cmd.viewContrib')} onClick={onReport}>
          {running && result ? (
            <RunProgress progress={progress} lastDps={result.best.dps} />
          ) : (
            <>
              <span>{isStale ? t('cmd.lastDps') : t('cmd.avgDps')}</span>
              <strong>{result ? fmt(result.best.dps) : '—'}</strong>
              {result && baselineDps > 0 && <DpsDiff diff={result.best.dps / baselineDps - 1} />}
              {result && <DpsAreaChart best={result.best} element={element} compact />}
            </>
          )}
        </button>
        {running ? (
          <button type="button" className="lab-start" onClick={onCancel}>
            <Square />
            {t('cmd.cancelSim')}
          </button>
        ) : (
          <button
            type="button"
            className="lab-start"
            title={t('cmd.runShortcut')}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onClick={onRun}
          >
            <Play />
            {hasBaseline ? t('compare.reoptCompare') : isStale ? t('cmd.rerunSim') : t('cmd.startSim')}
          </button>
        )}
      </div>
      <span role="status" className="sr-only">
        {running && result && (progress?.label || t('cmd.computing'))}
      </span>
      {running && result && (
        <div
          role="progressbar"
          aria-label={progress?.label || t('cmd.computing')}
          aria-valuenow={progressPercent(progress)}
          title={t('cmd.progressHint', { iterations: state.iterations, duration: state.duration })}
          className="lab-progress"
        >
          <div style={{ width: `${Math.max(5, progressPercent(progress))}%` }} />
        </div>
      )}
    </div>
  )
}
