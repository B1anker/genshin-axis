import { useEffect, useRef, useState } from 'react'
import { portraitSrc } from '@/components/common/GenshinMedia'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import { overallPercent, stageLabel } from '@/lib/progress'
import { SearchScene } from '@/lib/search-art'
import { EMBLEMS } from './PartyArt'

type Progress = Simulation['progress']

/** How long a finished run stays open, for its last flourish. */
const FINALE_MS = 650

/** Progress to show in the opened panel, or null once it should close. A cancelled or failed run closes at once. */
export function useCurtain({ status, progress }: Simulation) {
  const running = status === 'running'
  const [shown, setShown] = useState<Progress>(running ? progress : null)
  if (running && progress && progress !== shown) setShown(progress)
  const finished = !running && status === 'idle' && shown?.stage === 'sample'
  useEffect(() => {
    if (running || !shown) return
    const timer = setTimeout(() => setShown(null), finished ? FINALE_MS : 0)
    return () => clearTimeout(timer)
  }, [running, shown, finished])
  return { shown, finished }
}

/** The control panel opened across the party: what the search is doing right now, and how far it is. */
export function SearchTheatre({ members, shown, finished }: { members: any[]; shown: Progress; finished: boolean }) {
  const t = useT()
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<SearchScene | null>(null)
  const open = !!shown
  // The last figure stays up while the panel closes.
  const [last, setLast] = useState<Progress>(shown)
  if (shown && shown !== last) setLast(shown)
  const percent = finished || (!open && last?.stage === 'sample') ? 100 : overallPercent(last)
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
            aria-label={stageLabel(last, t)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            {percent}
            <small>%</small>
          </strong>
        </div>
      </div>
    </div>
  )
}
