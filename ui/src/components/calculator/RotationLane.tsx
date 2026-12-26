import { useMemo } from 'react'
import { useT } from '@/lib/i18n'
import { actionTitle, turnLabel, turns } from '@shared/combat/timeline.ts'

const at = (frame: number, seconds: number) => `${(100 * frame) / (seconds * 60)}%`

/** Second marks shared by the lanes below. */
export function LaneRuler({ seconds }: { seconds: number }) {
  const step = seconds > 60 ? 20 : 10
  return (
    <>
      {Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step).map((s) => (
        <span key={s} style={{ left: at(s * 60, seconds) }}>
          {s}
          {s === 0 && 's'}
        </span>
      ))}
    </>
  )
}

/** Damage of one member in each second. */
function DamageProfile({ damage, peak }: { damage: number[]; peak: number }) {
  return (
    <svg viewBox={`0 0 ${damage.length} 1`} preserveAspectRatio="none" aria-hidden="true">
      {damage.map(
        (value, second) =>
          value > 0 && (
            <rect
              key={second}
              x={second + 0.1}
              width="0.8"
              y={1 - Math.sqrt(value / peak)}
              height={Math.sqrt(value / peak)}
            />
          ),
      )}
    </svg>
  )
}

/** One member's turns on the field in the replayed fight, with a star at every burst. */
export function RotationLane({
  sample,
  slot,
  seconds,
  name,
  onOpen,
}: {
  /** Null before the first result. */
  sample: any
  slot: number
  seconds: number
  name: string
  onOpen?: () => void
}) {
  const t = useT()
  const { mine, damage, peak } = useMemo(() => {
    const totals = [0, 1, 2, 3].map(() => Array<number>(seconds).fill(0))
    for (const hit of sample?.hits ?? []) {
      const second = Math.floor(hit.frame / 60)
      if (second < seconds && totals[hit.index]) totals[hit.index][second] += hit.damage
    }
    return {
      mine: sample ? turns(sample.actions, seconds * 60).filter((turn) => turn.index === slot) : [],
      damage: totals[slot] ?? [],
      peak: Math.max(1, ...totals.flat()),
    }
  }, [sample, slot, seconds])
  if (!sample) return <div className="lab-lane" />
  return (
    <button type="button" className="lab-lane" aria-label={t('sheet.laneAria', { name })} onClick={onOpen}>
      {mine.map((turn, i) => {
        const next = mine[i + 1]?.start ?? seconds * 60
        return (
          <span
            key={turn.start}
            className="lab-turn"
            style={{ left: at(turn.start, seconds), width: at(turn.end - turn.start, seconds) }}
            title={`${(turn.start / 60).toFixed(1)}s ${turn.actions.map((a) => actionTitle(a)).join(' › ')}`}
          >
            <span style={{ width: `${(100 * (next - turn.start)) / Math.max(1, turn.end - turn.start)}%` }}>
              {turnLabel(turn)}
            </span>
            {turn.actions
              .filter((a) => a.action === 'burst')
              .map((a) => (
                <svg
                  key={a.frame}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  style={{
                    left: `min(${(100 * (a.frame - turn.start)) / Math.max(1, turn.end - turn.start)}%, 100% - 1rem)`,
                  }}
                >
                  <path d="M12 0Q13.6 10.4 24 12Q13.6 13.6 12 24Q10.4 13.6 0 12Q10.4 10.4 12 0Z" />
                </svg>
              ))}
          </span>
        )
      })}
      <DamageProfile damage={damage} peak={peak} />
    </button>
  )
}
