import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Film, Upload } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { ReviewLog } from '@/hooks/useReview'
import type { moments } from './rows'

type Moment = ReturnType<typeof moments>[number]
interface Region {
  key: 'log' | 'skills' | 'party'
  box: [x: number, y: number, w: number, h: number] // shares of the frame
  row?: [y: number, h: number] // shares of the region
}
const frame = 1 / 30

/** The parts of the screen worth enlarging. */
function regions(meta: ReviewLog['meta'], kind: 'log' | 'hud', row?: number): Region[] {
  if (kind === 'hud') {
    // The player's UID sits right below the icons and stays out of the close-up.
    // Laid out for 2560 x 1440, held to the right edge and scaled with the height.
    const unit = (meta?.height ?? 1440) / 1440
    const width = (meta?.width ?? 2560) / unit
    const box = (x: number, y: number, w: number, h: number): Region['box'] => [
      (width - 2560 + x) / width,
      y / 1440,
      w / width,
      h / 1440,
    ]
    return [
      { key: 'skills', box: box(2130, 1230, 420, 172) },
      { key: 'party', box: box(2140, 320, 410, 470) },
    ]
  }
  if (!meta?.panel) return []
  const [x, y, w, pitch] = meta.panel
  const height = pitch * (meta.rows + 0.6)
  return [
    {
      key: 'log',
      box: [
        Math.max(0, x - pitch / 2) / meta.width,
        (y - pitch * 0.3) / meta.height,
        (w + pitch) / meta.width,
        height / meta.height,
      ],
      row: row && [(pitch * (row - 0.7)) / height, pitch / height],
    },
  ]
}

function Zoom({ region, draw }: { region: Region; draw: (canvas: HTMLCanvasElement, box: Region['box']) => void }) {
  const t = useT()
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => draw(ref.current, region.box))
  return (
    <figure className="min-w-0 space-y-1">
      <figcaption className="text-xs text-muted-foreground">{t('review.zoom.' + region.key)}</figcaption>
      <div className="relative overflow-hidden rounded-lg border border-border bg-black">
        <canvas ref={ref} data-box={region.box.join()} className="block w-full" />
        {region.row && (
          <span
            data-testid="row-mark"
            className="absolute inset-x-0 rounded-sm border-2 border-amber-400"
            style={{ top: region.row[0] * 100 + '%', height: region.row[1] * 100 + '%' }}
          />
        )}
      </div>
      {region.key === 'log' && <p className="text-xs text-muted-foreground">{t('review.zoom.logHint')}</p>}
    </figure>
  )
}

export function FrameView({
  name,
  log,
  moments,
  focus,
  kind,
}: {
  name: string
  log: ReviewLog
  moments: Moment[]
  focus: string // changes with the selected row
  kind: 'log' | 'hud'
}) {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const zooms = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState<'video' | 'wrongVideo' | null>(null)
  const [now, setNow] = useState(0)
  const [over, setOver] = useState(false)

  const pickFile = (file: File) => {
    if (url) URL.revokeObjectURL(url)
    setProblem(null)
    setUrl(URL.createObjectURL(file))
  }
  const draw = useCallback((canvas: HTMLCanvasElement, [x, y, w, h]: Region['box']) => {
    const v = video.current
    if (!canvas || !v?.videoWidth) return
    const [sw, sh] = [v.videoWidth * w, v.videoHeight * h]
    canvas.width = Math.round(sw)
    canvas.height = Math.round(sh)
    canvas.getContext('2d').drawImage(v, v.videoWidth * x, v.videoHeight * y, sw, sh, 0, 0, canvas.width, canvas.height)
  }, [])
  const paint = useCallback(() => {
    if (video.current) setNow(video.current.currentTime)
    for (const canvas of zooms.current?.querySelectorAll('canvas') ?? [])
      draw(canvas, canvas.dataset.box.split(',').map(Number) as Region['box'])
  }, [draw])

  // Every frame shown is also drawn enlarged, while playing and after a jump.
  useEffect(() => {
    const v = video.current
    if (!url || !v?.requestVideoFrameCallback) return
    let id = 0
    const next = () => {
      paint()
      id = v.requestVideoFrameCallback(next)
    }
    id = v.requestVideoFrameCallback(next)
    return () => v.cancelVideoFrameCallback(id)
  }, [url, paint])

  const jump = (pts: number) => {
    const v = video.current
    if (!v) return
    v.pause()
    if (pts + 0.004 < v.duration || !v.duration) {
      // A little into the frame, so rounding never lands on the one before.
      v.currentTime = Math.max(0, pts + 0.004)
    } else {
      // Files often claim to be a frame or two shorter than they are, and seeking
      // stops there. Playing out the end reaches the last frame.
      v.currentTime = Math.max(0, v.duration - 0.1)
      v.play().catch(() => {})
    }
  }
  const target = moments[0]?.pts
  useEffect(() => {
    if (target !== undefined) jump(target)
  }, [focus, target, url])
  const step = (n: number) => video.current && jump(video.current.currentTime - 0.004 + n * frame)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if ((e.target as HTMLElement).closest('input, video, [role=listbox], [role=tablist], [role=menu]')) return
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function check() {
    const v = video.current
    // The length was not known until now.
    if (target !== undefined && target + 0.004 >= v.duration) jump(target)
    const meta = log.meta
    const last = log.hits.findLast((h) => h.last)?.last.pts ?? 0
    const shape = meta && Math.abs(v.videoWidth / v.videoHeight - meta.width / meta.height) > 0.02
    setProblem(shape || v.duration < last - 0.5 ? 'wrongVideo' : null)
  }
  const here = moments.find((m) => m.row && Math.abs(now - m.pts) < 0.02)

  return (
    <div
      className={cn('space-y-3 rounded-xl', over && 'ring-2 ring-primary')}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files[0]) pickFile(e.dataTransfer.files[0])
      }}
    >
      <input
        ref={input}
        type="file"
        accept="video/*,.mkv"
        className="hidden"
        data-testid="video-file"
        onChange={(e) => {
          if (e.target.files[0]) pickFile(e.target.files[0])
          e.target.value = ''
        }}
      />
      {!url && (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-muted/40 p-6 text-center">
          <Film className="size-8 text-muted-foreground" />
          <p className="max-w-prose text-sm text-muted-foreground">{t('review.pickHint', { name })}</p>
          <Button onClick={() => input.current.click()}>
            <Upload className="size-4" />
            {t('review.pickVideo')}
          </Button>
        </div>
      )}
      {problem && <Alert variant="warning">{t('review.err.' + problem)}</Alert>}
      {url && (
        <div className="grid items-start gap-3 xl:grid-cols-2">
          <div className="min-w-0 space-y-3">
            <video
              ref={video}
              src={url}
              controls
              muted
              playsInline
              preload="auto"
              className="max-h-[48vh] w-full rounded-xl bg-black"
              onLoadedMetadata={check}
              onSeeked={paint}
              onEnded={paint}
              onError={() => setProblem('video')}
            />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button size="xs" variant="outline" aria-label={t('review.frameBack')} onClick={() => step(-1)}>
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button size="xs" variant="outline" aria-label={t('review.frameNext')} onClick={() => step(1)}>
                <ChevronRight className="size-3.5" />
              </Button>
              {moments.map((m) => (
                <Button key={m.key} size="xs" variant="outline" onClick={() => jump(m.pts)}>
                  {t('review.jump.' + m.key)}
                </Button>
              ))}
              {log.start !== null && (
                <span className="tabular-nums text-muted-foreground">
                  {t('review.clock', { n: Math.max(0, now - log.start).toFixed(2) })}
                </span>
              )}
              <Button size="xs" variant="ghost" className="ml-auto" onClick={() => input.current.click()}>
                {t('review.changeVideo')}
              </Button>
            </div>
          </div>
          <div ref={zooms} className={cn('grid min-w-0 gap-3', kind === 'hud' && 'grid-cols-2')}>
            {regions(log.meta, kind, here?.row).map((r) => (
              <Zoom key={r.key} region={r} draw={draw} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
