import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import { overallPercent, stageLabel } from '@/lib/progress'

/** A beam in the party's colours across the top of the page, which grows as the simulation advances. */
export function SimulationBeam({ simulation, elements }: { simulation: Simulation; elements: string[] }) {
  const t = useT()
  if (simulation.status !== 'running') return null
  const { progress } = simulation
  const percent = overallPercent(progress)
  return (
    <div
      role="progressbar"
      aria-label={stageLabel(progress, t)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="lab-beam"
      style={{ '--at': `${Math.max(2, percent)}%` } as React.CSSProperties}
    >
      <div className="lab-beam-fill">
        {elements.map((element, i) => (
          <i key={i} className={element} />
        ))}
      </div>
      <div className="lab-beam-tip">
        {/* Remounted by each new best, which replays its flare. */}
        <i key={progress?.bestDps ?? 0} />
      </div>
    </div>
  )
}
