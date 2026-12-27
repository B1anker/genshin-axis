import { useMemo } from 'react'
import { Clock, Play, Repeat, Settings, Square, Target, Wand2 } from 'lucide-react'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { DpsAreaChart, dominantDamageElement } from './ReportView'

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
  const { result, members, status, isStale } = simulation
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
          <span>{isStale ? t('cmd.lastDps') : t('cmd.avgDps')}</span>
          <strong>{result ? fmt(result.best.dps) : '—'}</strong>
          {result && baselineDps > 0 && <DpsDiff diff={result.best.dps / baselineDps - 1} />}
          {result && <DpsAreaChart best={result.best} element={element} compact />}
        </button>
        {status === 'running' ? (
          <button type="button" className="lab-start" onClick={onCancel}>
            <span className="lab-start-icon">
              <Square />
            </span>
            {t('cmd.cancelSim')}
          </button>
        ) : (
          <button type="button" className="lab-start" onClick={onRun}>
            <span className="lab-start-icon">
              <Play />
            </span>
            {hasBaseline ? t('compare.reoptCompare') : isStale ? t('cmd.rerunSim') : t('cmd.startSim')}
          </button>
        )}
      </div>
    </div>
  )
}
