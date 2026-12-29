import { useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Crosshair, Plus } from 'lucide-react'
import { localizeElement, useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { type Box, type Clip, type Mark, type Candidate } from '@lib/recording/annotation.ts'

export const framePath = (clip: Clip, frame: number) => '/annotations/clip/' + clip.id + '/' + frame
export function Crop({ clip, frame, box }: { clip: Clip; frame: number; box: Box }) {
  const [x, y, r, b] = box
  const px = Math.max(6, Math.floor((r - x) * 0.09)),
    py = Math.max(4, Math.floor((b - y) * 0.11))
  const left = Math.max(0, x - px),
    top = Math.max(0, y - py)
  const width = Math.min(r + px, clip.width) - left,
    height = Math.min(b + py, clip.height) - top
  return (
    <svg aria-hidden="true" className="h-full w-full" viewBox={[left, top, width, height].join(' ')}>
      <image href={framePath(clip, frame)} width={clip.width} height={clip.height} />
    </svg>
  )
}

export function framePoint(e: PointerEvent<SVGSVGElement>, { width, height }: Clip) {
  const rect = e.currentTarget.getBoundingClientRect()
  return [
    Math.max(0, Math.min(width, Math.round(((e.clientX - rect.left) * width) / rect.width))),
    Math.max(0, Math.min(height, Math.round(((e.clientY - rect.top) * height) / rect.height))),
  ]
}

export function AnnotationFrame({
  clip,
  track,
  marks,
  draft,
  onBox,
  onFrame,
  onNew,
  onReady,
}: {
  clip: Clip
  track?: Candidate
  marks: Mark[]
  draft: Mark
  onBox: (box: Box) => void
  onFrame: (frame: number) => void
  onNew: () => void
  onReady: (frame: number) => void
}) {
  const t = useT()
  const [failed, setFailed] = useState<number>()
  const start = useRef<number[] | null>(null)
  const { frame, box } = draft
  const { stride, times, width, height } = clip
  const drag = (e: PointerEvent<SVGSVGElement>) => {
    if (!start.current) return
    const [x, y] = start.current
    const [r, b] = framePoint(e, clip)
    onBox([Math.min(x, r), Math.min(y, b), Math.max(x, r), Math.max(y, b)])
  }
  const outline = ([x, y, r, b]: Box, active: boolean) => (
    <rect
      x={x}
      y={y}
      width={r - x}
      height={b - y}
      stroke={active ? '#ffdb61' : '#62f4bd'}
      fill="none"
      strokeWidth={active ? 2.4 : 1.7}
      vectorEffect="non-scaling-stroke"
      style={{ filter: 'drop-shadow(0 0 2px #111)' }}
    />
  )
  return (
    <section className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
          <Crosshair className="size-4 text-primary" />
          {times[frame / stride]?.toFixed(2)}s
          <span className="text-xs font-normal text-muted-foreground">F{frame}</span>
        </div>
        <Button variant="outline" size="sm" onClick={onNew}>
          <Plus className="size-4" />
          {t('label.add')}
        </Button>
      </div>
      <div
        className="relative mx-auto overflow-hidden rounded-xl bg-black lg:max-w-[min(100%,72vh)]"
        style={{ aspectRatio: width / height }}
      >
        <img
          key={frame}
          src={framePath(clip, frame)}
          alt={t('label.frame')}
          draggable={false}
          onLoad={() => {
            setFailed(undefined)
            onReady(frame)
          }}
          onError={() => {
            setFailed(frame)
            onReady(-1)
          }}
          className="w-full"
        />
        {failed === frame && (
          <p role="alert" className="absolute inset-4 text-white">
            {t('label.frameError')}
          </p>
        )}
        <svg
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
          viewBox={'0 0 ' + width + ' ' + height}
          role="img"
          aria-label={t('label.draw', { n: stride })}
          onPointerDown={(e) => {
            if (e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId)
              start.current = framePoint(e, clip)
            }
          }}
          onPointerMove={drag}
          onLostPointerCapture={() => {
            start.current = null
          }}
          onPointerUp={(e) => {
            if (start.current && Math.abs(start.current[0] - framePoint(e, clip)[0]) > 3) drag(e)
            start.current = null
          }}
        >
          {marks
            .filter((m) => m.frame === frame && m.id !== draft.id && m.kind !== 'skip')
            .map((m) => (
              <g key={m.id}>{outline(m.box, false)}</g>
            ))}
          {outline(box, true)}
        </svg>
      </div>
      <FrameSlider clip={clip} frame={frame} onFrame={onFrame} />
      <p className="text-xs text-muted-foreground">{t('label.draw', { n: stride })}</p>
      {track && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {track.samples.map((s) => (
            <button
              type="button"
              key={s.frame}
              aria-pressed={frame === s.frame}
              onClick={() => onFrame(s.frame)}
              className="w-24 shrink-0 overflow-hidden rounded-lg border border-border bg-card text-xs aria-pressed:border-primary aria-pressed:bg-accent"
            >
              <div className="h-10 bg-black/90">
                <Crop clip={clip} {...s} />
              </div>
              <div className="py-1 tabular-nums">
                {s.text} · {localizeElement(s.element)}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

export function FrameSlider({ clip, frame, onFrame }: { clip: Clip; frame: number; onFrame: (value: number) => void }) {
  const t = useT()
  const { times, stride } = clip
  const last = (times.length - 1) * stride
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={t('label.previous')}
        disabled={frame <= 0}
        onClick={() => onFrame(frame - stride)}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <input
        className="min-w-0 flex-1 accent-primary"
        type="range"
        aria-label={t('label.frame')}
        min="0"
        max={last}
        step={stride}
        value={frame}
        onChange={(e) => onFrame(+e.target.value)}
      />
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={t('label.next')}
        disabled={frame >= last}
        onClick={() => onFrame(frame + stride)}
      >
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}
