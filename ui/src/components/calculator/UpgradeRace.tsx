import React, { useRef } from 'react'
import { Crown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp, Sparks } from '@/components/common/Motion'
import { useGlide } from '@/hooks/useGlide'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'

export interface RaceLane {
  id: string
  label: string
  /** DPS change against the current build, once it is known. */
  gain: number | null
  /** The change is clearly more than chance. */
  clear?: boolean
}

/** Finished lanes by gain, then the others in the order they will run. */
export const raceOrder = (lanes: RaceLane[]) =>
  [...lanes].sort((a, b) =>
    a.gain == null || b.gain == null ? Number(a.gain == null) - Number(b.gain == null) : b.gain - a.gain,
  )

const signedPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

/** Every upgrade as a lane: its bar grows when its result is in, and it moves to its place among the others. */
export function UpgradeRace({
  lanes,
  current,
  running,
  element,
}: {
  lanes: RaceLane[]
  /** The lane being computed. */
  current: string | null
  running: boolean
  element: string
}) {
  const t = useT()
  const ref = useRef<HTMLOListElement>(null)
  const ordered = raceOrder(running ? lanes : lanes.filter((lane) => lane.gain != null))
  useGlide(ref, ordered.map((lane) => lane.id).join())
  const gains = lanes.map((lane) => lane.gain ?? 0)
  const low = Math.min(0, ...gains)
  const span = Math.max(0, ...gains) - low || 1
  const at = (gain: number) => (100 * (gain - low)) / span
  const winner = !running && ordered[0]?.clear && ordered[0].gain > 0 ? ordered[0].id : null
  return (
    <ol ref={ref} className={cn(element, 'mo-race')}>
      {ordered.map(({ id, label, gain }) => {
        const testing = running && id === current
        return (
          <li key={id} className={cn(gain == null && !testing && 'is-waiting', id === winner && 'is-winner')}>
            <span className="mo-race-name" title={label}>
              {id === winner && <Crown aria-hidden="true" />}
              <span>{label}</span>
            </span>
            <span className="mo-race-track" aria-hidden="true">
              {testing && <i className="mo-race-comet" />}
              <i
                className={cn('mo-race-bar', gain < 0 && 'is-loss')}
                style={{ left: `${at(Math.min(0, gain ?? 0))}%`, width: `${(100 * Math.abs(gain ?? 0)) / span}%` }}
              />
              <i className="mo-race-zero" style={{ left: `${at(0)}%` }} />
            </span>
            <b className="mo-race-gain">
              {gain != null ? (
                <CountUp value={gain} format={signedPct} ms={620} />
              ) : (
                <small>{t(testing ? 'upgrade.raceRunning' : 'upgrade.raceWaiting')}</small>
              )}
              {id === winner && <Sparks />}
            </b>
          </li>
        )
      })}
    </ol>
  )
}
