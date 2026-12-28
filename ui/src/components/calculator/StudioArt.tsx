import { useEffect, useRef } from 'react'
import { MOTIFS, StudioScene } from '@/lib/studio-art'
import { EMBLEMS } from './PartyArt'

/** Animated element backdrop. `children` (the portrait) sits between its back and front layers. */
export function StudioArt({
  element,
  quiet = false,
  running = false,
  burst,
  burstDelay = 0,
  children,
}: {
  element?: string
  /** Faint version for the control panel. */
  quiet?: boolean
  running?: boolean
  /** Plays a burst each time this value changes. */
  burst?: unknown
  /** Seconds to wait before that burst. */
  burstDelay?: number
  children?: React.ReactNode
}) {
  const back = useRef<HTMLCanvasElement>(null)
  const front = useRef<HTMLCanvasElement>(null)
  const scene = useRef<StudioScene | null>(null)
  const lastBurst = useRef(burst)
  const known = !!element && Object.hasOwn(MOTIFS, element)

  useEffect(() => {
    if (!known) return
    const host = back.current.closest<HTMLElement>('.lab-member, .lab-console')
    scene.current = new StudioScene(back.current, front.current, host, element, EMBLEMS[element], quiet)
    return () => {
      scene.current.destroy()
      scene.current = null
    }
  }, [element, known, quiet])
  useEffect(() => {
    if (scene.current) scene.current.running = running
  }, [running, element])
  useEffect(() => {
    if (lastBurst.current === burst) return
    lastBurst.current = burst
    scene.current?.burst(burstDelay)
  }, [burst, burstDelay])

  return (
    <>
      {known && <canvas ref={back} className="studio-art" data-element={element} aria-hidden="true" />}
      {children}
      {known && !quiet && <canvas ref={front} className="studio-art is-front" aria-hidden="true" />}
    </>
  )
}
