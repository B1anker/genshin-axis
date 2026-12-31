import { useEffect, useRef, useState } from 'react'
import { EyeOff } from 'lucide-react'
import { portraitSrc } from '@/components/common/GenshinMedia'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import { hasStageCount, overallPercent, stageCount, stageLabel } from '@/lib/progress'
import { SearchScene } from '@/lib/search-art'
import { EMBLEMS } from './PartyArt'

type Progress = Simulation['progress']

/** How long a finished run stays open, for its last flourish. */
const FINALE_MS = 650

/** Progress to show in the opened panel, or null once it should close. Auto-runs on load stay uncovered. */
export function useCurtain({ status, progress, autoRun }: Simulation) {
  const running = status === 'running'
  const [wasRunning, setWasRunning] = useState(running)
  const [dismissed, setDismissed] = useState(false)
  if (running !== wasRunning) {
    setWasRunning(running)
    if (running) setDismissed(false)
  }
  const active = running && !autoRun && !dismissed
  const [shown, setShown] = useState<Progress>(active ? progress : null)
  if (active && progress && progress !== shown) setShown(progress)
  if ((dismissed || autoRun) && shown) setShown(null)
  const finished = !running && !autoRun && !dismissed && status === 'idle' && shown?.stage === 'sample'
  useEffect(() => {
    if (active || !shown) return
    const timer = setTimeout(() => setShown(null), finished ? FINALE_MS : 0)
    return () => clearTimeout(timer)
  }, [active, shown, finished])
  return {
    shown,
    finished,
    dismissed: running && !autoRun && dismissed,
    dismiss: () => setDismissed(true),
    restore: () => setDismissed(false),
  }
}

/** The control panel opened across the party: what the search is doing right now, and how far it is. */
export function SearchTheatre({
  members,
  shown,
  finished,
  onDismiss,
}: {
  members: any[]
  shown: Progress
  finished: boolean
  onDismiss?: () => void
}) {
  const t = useT()
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<SearchScene | null>(null)
  const open = !!shown
  // The last figure stays up while the panel closes.
  const [last, setLast] = useState({ shown, finished })
  if (shown && (shown !== last.shown || finished !== last.finished)) setLast({ shown, finished })
  const percent = last.finished ? 100 : hasStageCount(last.shown) ? overallPercent(last.shown) : undefined
  const count = !last.finished && stageCount(last.shown, t)
  const value =
    percent === undefined
      ? t('cmd.progressPending')
      : [t('cmd.overall', { percent }), count].filter(Boolean).join(' · ')
  const party = members.map((c) => `${c.id}:${c.element}`).join()

  useEffect(() => {
    scene.current = new SearchScene(
      canvas.current,
      members.map((c) => ({ id: c.id, element: c.element, src: portraitSrc(c), emblem: EMBLEMS[c.element] ?? '' })),
      host.current.querySelectorAll('i'),
    )
    return () => {
      scene.current.destroy()
      scene.current = null
    }
    // `party` names everything the scene takes from the members
  }, [party])
  useEffect(() => {
    if (open) scene.current?.start()
  }, [open, party])
  useEffect(() => {
    if (finished || !shown) scene.current?.stop(finished)
    else scene.current?.update(shown, overallPercent(shown))
  }, [shown, finished, party])

  return (
    <div ref={host} className="lab-theatre" aria-hidden={!open}>
      {members.map((c, i) => (
        <i key={i} className={c.element} style={{ '--n': i } as React.CSSProperties} />
      ))}
      <div className="lab-theatre-room">
        <div className="lab-theatre-view">
          <canvas ref={canvas} aria-hidden="true" />
          <strong
            role="progressbar"
            aria-label={stageLabel(last.shown, t)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={value}
          >
            {percent === undefined ? (
              <span className="lab-progress-pending">{value}</span>
            ) : (
              <>
                <span className="lab-progress-caption">{t('cmd.overallLabel')}</span>
                {percent}
                <small>%</small>
              </>
            )}
          </strong>
          {open && !finished && onDismiss && (
            <button type="button" className="lab-theatre-hide" onClick={onDismiss}>
              <EyeOff aria-hidden="true" />
              {t('cmd.hideProgress')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
