import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { enablesStellarConduct } from '@shared/team/mechanics.ts'
import type { TeamState } from '@shared/team/settings.ts'

/** Battle conditions, and the button that starts or cancels a simulation. */
export function RunControls({
  state,
  simulation,
  hasBaseline,
  findChar,
  onSettings,
  onRun,
  onCancel,
}: {
  state: TeamState
  simulation: Simulation
  hasBaseline: boolean
  findChar: (id: string) => any
  onSettings: () => void
  onRun: () => void
  onCancel: () => void
}) {
  const t = useT()
  const running = simulation.status === 'running'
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
  return (
    <div className="lab-run">
      <button
        type="button"
        className="lab-conditions"
        onClick={onSettings}
        title={t('cmd.battleSettingsTitle', { level: state.enemy.level, count: state.enemy.count })}
      >
        <b>{t('cmd.battleSettings')}</b>
        <span>{conditions.join(' / ')}</span>
      </button>
      <button type="button" className="lab-start" onClick={running ? onCancel : onRun}>
        {running
          ? t('cmd.cancelSim')
          : hasBaseline
            ? t('compare.reoptCompare')
            : simulation.isStale
              ? t('cmd.rerunSim')
              : t('cmd.startSim')}
      </button>
    </div>
  )
}
