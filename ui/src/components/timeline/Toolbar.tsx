import React, { useState } from 'react'
import { ChevronLeft, ChevronRight, Crosshair, MousePointer, Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { HintTooltip } from './HintTooltip'
import { LegendPopover } from './Legend'
import { clock } from './format'
import { SPEEDS } from './playback'
import { MIN_SPAN_FRAMES, defaultWindow } from './viewport'
import '@/lib/locales/analysis'

/** Zoom, pan, frame scrubber and the jumps to notable moments. */
export function TimelineToolbar({
  seconds,
  total,
  start,
  end,
  span,
  f,
  peakHit,
  skippedBurst,
  hoverFollow,
  showSeals,
  playback,
  onZoom,
  onPan,
  onInspectFrame,
  onJump,
  onPeakHit,
  onSkippedBurst,
  onToggleFollow,
}: {
  seconds: number
  total: number
  start: number
  end: number
  span: number
  f: number
  peakHit: any
  /** The first burst that was skipped for lack of energy. */
  skippedBurst: { frame: number; name: string } | null
  hoverFollow: boolean
  showSeals: boolean
  /** Combat reports use the recording's own player. */
  playback?: {
    playing: boolean
    speed: number
    onTogglePlay: () => void
    onSpeed: (speed: number) => void
  }
  onZoom: (span: number) => void
  onPan: (direction: number) => void
  onInspectFrame: (frame: number) => void
  onJump: (frame: number) => void
  onPeakHit: () => void
  onSkippedBurst: () => void
  onToggleFollow: () => void
}) {
  const t = useT()
  const [jumpInput, setJumpInput] = useState('')
  const limit = Math.max(0, total - 1)
  const zoomSteps = [MIN_SPAN_FRAMES, 300, 600, defaultWindow].filter((step) => step < total).concat(total)
  const matchedZoomStep = zoomSteps.find((step) => Math.abs(step - span) <= 1)

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault()
    const raw = jumpInput.trim().toLowerCase()
    if (!raw) return
    let target: number | null = null
    if (raw.startsWith('f')) {
      const n = Number(raw.slice(1))
      if (Number.isFinite(n)) target = n
    } else {
      const n = Number(raw.replace(/s$/, ''))
      if (Number.isFinite(n)) target = Math.round(n * 60)
    }
    if (target != null) {
      onJump(target)
      setJumpInput('')
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 hud-deck border-b border-border px-2.5 py-1.5 text-xs">
      <div className="w-28 shrink-0">
        <Select
          value={matchedZoomStep != null ? String(matchedZoomStep) : '__custom__'}
          onValueChange={(v) => {
            if (v !== '__custom__') onZoom(Number(v))
          }}
        >
          <SelectTrigger size="sm" aria-label={t('timeline.zoomAria')} className="h-7 bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {matchedZoomStep == null && (
              <SelectItem value="__custom__" disabled>
                {t('timeline.secondsUnit', { val: Number((span / 60).toFixed(1)) })}
              </SelectItem>
            )}
            {zoomSteps.map((step) => (
              <SelectItem key={step} value={String(step)}>
                {step === total ? t('timeline.fullMatch', { seconds }) : t('timeline.secondsUnit', { val: step / 60 })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-0.5 whitespace-nowrap">
        <HintTooltip content={t('timeline.panLeftTip')}>
          <Button
            variant="outline"
            size="icon-xs"
            aria-label={t('timeline.panLeftAria')}
            disabled={start === 0}
            onClick={() => onPan(-1)}
            className="size-7 bg-card"
          >
            <ChevronLeft className="size-3.5" />
          </Button>
        </HintTooltip>
        <b className="min-w-[4.625rem] text-center text-[0.71875rem] font-semibold tabular-nums text-foreground">
          {Number((start / 60).toFixed(1))}–{Number((end / 60).toFixed(1))}s
        </b>
        <HintTooltip content={t('timeline.panRightTip')}>
          <Button
            variant="outline"
            size="icon-xs"
            aria-label={t('timeline.panRightAria')}
            disabled={end >= total}
            onClick={() => onPan(1)}
            className="size-7 bg-card"
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </HintTooltip>
      </div>

      <span className="hidden h-4 w-px bg-border sm:inline-block" />

      {playback && (
        <div className="flex items-center gap-1">
          <HintTooltip content={t(playback.playing ? 'timeline.pauseTip' : 'timeline.playTip')}>
            <button
              type="button"
              onClick={playback.onTogglePlay}
              data-playing={playback.playing || undefined}
              className="hud-play"
            >
              <i aria-hidden="true">{playback.playing ? <Pause /> : <Play />}</i>
              {t(playback.playing ? 'timeline.pause' : 'timeline.play')}
            </button>
          </HintTooltip>
          <HintTooltip content={t('timeline.speedTip')}>
            <Button
              variant="outline"
              size="xs"
              aria-label={t('timeline.speedAria', { speed: playback.speed })}
              onClick={() => playback.onSpeed(SPEEDS[(SPEEDS.indexOf(playback.speed) + 1) % SPEEDS.length])}
              className="h-7 w-11 bg-card px-0 text-xs tabular-nums"
            >
              {playback.speed}×
            </Button>
          </HintTooltip>
        </div>
      )}

      {/* Integrated Frame Scrubber */}
      <div className="flex min-w-[14rem] flex-1 items-center gap-1.5 md:min-w-[20.5rem]">
        <span className="hud-clock shrink-0">
          {clock(f)}{' '}
          <small className="font-normal text-muted-foreground">{t('analysis.frameCompact', { frame: f })}</small>
        </span>
        <Button
          variant="outline"
          size="icon-xs"
          aria-label={t('timeline.prevFrameAria')}
          disabled={f === 0}
          onClick={() => onInspectFrame(f - 1)}
          className="size-6 shrink-0 bg-card"
        >
          <ChevronLeft className="size-3.5" />
        </Button>
        <Slider
          aria-label={t('timeline.selectFrameAria')}
          min={0}
          max={limit}
          step={1}
          value={[f]}
          onValueChange={([val]) => onInspectFrame(val)}
          className="min-w-[4.5rem] flex-1"
        />
        <Button
          variant="outline"
          size="icon-xs"
          aria-label={t('timeline.nextFrameAria')}
          disabled={f === limit}
          onClick={() => onInspectFrame(f + 1)}
          className="size-6 shrink-0 bg-card"
        >
          <ChevronRight className="size-3.5" />
        </Button>
        <form onSubmit={handleJumpSubmit} className="hidden shrink-0 items-center gap-1 md:flex">
          <Input
            value={jumpInput}
            onChange={(e) => setJumpInput(e.target.value)}
            placeholder={t('timeline.jumpPlaceholder')}
            aria-label={t('timeline.jumpAria')}
            className="h-7 w-20 bg-card px-2 text-xs"
          />
        </form>
      </div>

      {/* Quick actions + Hover Follow + Legend Popover */}
      <div className="flex flex-wrap items-center gap-1">
        {peakHit && (
          <HintTooltip content={t('timeline.peakHitTip', { damage: fmt(peakHit.damage) })}>
            <Button variant="ghost" size="xs" onClick={onPeakHit} className="h-7 px-2 text-xs text-primary">
              <Crosshair className="size-3.5" />
              {t('timeline.peakHit', { time: clock(peakHit.frame) })}
            </Button>
          </HintTooltip>
        )}
        {skippedBurst && (
          <HintTooltip content={t('timeline.firstSkippedQTip', { name: skippedBurst.name })}>
            <Button
              variant="ghost"
              size="xs"
              onClick={onSkippedBurst}
              className="h-7 px-2 text-xs text-[var(--warning)]"
            >
              {t('timeline.firstSkippedQ', { time: clock(skippedBurst.frame) })}
            </Button>
          </HintTooltip>
        )}
        <HintTooltip content={t('timeline.hoverFollowTip')}>
          <Button
            variant={hoverFollow ? 'secondary' : 'outline'}
            size="xs"
            aria-pressed={hoverFollow}
            onClick={onToggleFollow}
            className={cn('h-7 px-2 text-xs', !hoverFollow && 'bg-card')}
          >
            <MousePointer className="size-3" />
            <span className="hidden sm:inline">{t(hoverFollow ? 'timeline.hoverFollow' : 'timeline.clickToLock')}</span>
          </Button>
        </HintTooltip>
        <LegendPopover showSeals={showSeals} />
      </div>
    </div>
  )
}
