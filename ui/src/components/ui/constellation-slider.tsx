import { RotateCcw, Zap } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/** Only the highest tier (C6) gets the multicolour blue → violet fill. */
export const CS_MAX_GRADIENT =
  'linear-gradient(90deg, #1b3fd9 0%, #2f5bf2 38%, #7550ff 72%, #a855f7 100%)'

export function constellationFillGradient(index: number, maxIndex: number): string {
  if (maxIndex > 0 && index >= maxIndex) {
    return CS_MAX_GRADIENT
  }
  const ratio = maxIndex > 0 ? Math.min(1, Math.max(0, index / maxIndex)) : 0
  const startLight = 62 - Math.round(ratio * 6)
  const endLight = 52 - Math.round(ratio * 8)
  const startHue = 208 + Math.round(ratio * 10)
  const endHue = 216 + Math.round(ratio * 12)
  return `linear-gradient(90deg, hsl(${startHue} 100% ${startLight}%), hsl(${endHue} 100% ${endLight}%))`
}

export function constellationAccentColor(index: number, maxIndex: number): string {
  return maxIndex > 0 && index >= maxIndex ? '#8b5cf6' : '#2563eb'
}

export function constellationMotionEnergy(progress: number): number {
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0
  return Math.round((1 + clamped * 0.9) * 100) / 100
}

export const CS_BURST_SPARKS: ReadonlyArray<{
  x: number
  y: number
  delay: number
  size: number
}> = [
  { x: 0, y: -30, delay: 0, size: 5 },
  { x: 14, y: -27, delay: 14, size: 4 },
  { x: 25, y: -16, delay: 6, size: 6 },
  { x: 31, y: -2, delay: 20, size: 5 },
  { x: 26, y: 15, delay: 10, size: 4 },
  { x: 15, y: 27, delay: 24, size: 5 },
  { x: 1, y: 31, delay: 4, size: 6 },
  { x: -14, y: 27, delay: 18, size: 4 },
  { x: -26, y: 16, delay: 8, size: 5 },
  { x: -31, y: 1, delay: 28, size: 5 },
  { x: -25, y: -16, delay: 12, size: 6 },
  { x: -14, y: -27, delay: 22, size: 4 },
  { x: 8, y: -20, delay: 32, size: 4 },
  { x: 20, y: 8, delay: 26, size: 4 },
  { x: -9, y: 21, delay: 36, size: 4 },
  { x: -21, y: -8, delay: 30, size: 4 },
]

export const CS_BURST_DELAY_MS = 100

export function shouldBurstIntoMax(
  previousIndex: number,
  activeIndex: number,
  maxIndex: number
): boolean {
  return maxIndex > 0 && activeIndex >= maxIndex && previousIndex < maxIndex
}

export interface ConstellationSliderProps {
  value: number
  max?: number
  activeLabel?: string
  headerExtra?: ReactNode
  disabled?: boolean
  className?: string
  'aria-label'?: string
  onValueChange: (value: number) => void
}

export function ConstellationSlider({
  value,
  max = 6,
  activeLabel,
  headerExtra,
  disabled = false,
  className,
  'aria-label': ariaLabel = '命座等级',
  onValueChange,
}: ConstellationSliderProps) {
  const rangeId = useId()
  const maxIndex = Math.max(0, max)
  const safeVal =
    maxIndex === 0 ? 0 : Math.max(0, Math.min(maxIndex, Number.isFinite(value) ? value : 0))
  const isDisabled = disabled || maxIndex === 0

  const prevRef = useRef(safeVal)
  const [burstToken, setBurstToken] = useState<number | null>(null)

  // Fire the 16-spark burst only when arriving at maxIndex from a lower tier, regardless of
  // whether the change came from the range input, a stop button, or an icon in headerExtra.
  useEffect(() => {
    const prev = prevRef.current
    if (shouldBurstIntoMax(prev, safeVal, maxIndex)) {
      setBurstToken(token => (token ?? 0) + 1)
    } else if (safeVal < maxIndex) {
      setBurstToken(null)
    }
    prevRef.current = safeVal
  }, [safeVal, maxIndex])

  const progress = maxIndex === 0 ? 0 : safeVal / maxIndex
  const atMaxTier = maxIndex > 0 && safeVal >= maxIndex
  const accent = constellationAccentColor(safeVal, maxIndex)
  const fillGradient = constellationFillGradient(safeVal, maxIndex)
  const energy = constellationMotionEnergy(progress)
  const displayTitle = activeLabel ?? (maxIndex === 0 ? '暂无命座' : `${safeVal} 命`)
  const stopCount = maxIndex + 1
  const stops = maxIndex > 0 ? Array.from({ length: stopCount }, (_, i) => i) : []

  return (
    <div
      data-slot="constellation-slider"
      data-active-index={safeVal}
      data-max-tier={atMaxTier ? 'true' : 'false'}
      style={{ '--cs-slider-accent': accent } as CSSProperties}
      className={cn(
        'rounded-xl border border-border/80 bg-card/85 px-3 py-2.5 shadow-2xs',
        className
      )}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-md"
            style={{ color: accent }}
            aria-hidden="true"
          >
            <Zap size={13} className="fill-current" />
          </span>
          <span className="shrink-0 text-xs font-medium text-muted-foreground">命座</span>
          <span
            key={`cs-title-${safeVal}`}
            className="cs-slider-title min-w-0 truncate bg-clip-text text-[13px] font-semibold leading-tight text-transparent"
            style={{ backgroundImage: fillGradient }}
          >
            {displayTitle}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          {headerExtra}
          <button
            type="button"
            aria-label="重置为 0 命"
            title="重置为 0 命"
            disabled={isDisabled || safeVal === 0}
            onClick={() => onValueChange(0)}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-35"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* Thick pill track with three drifting star layers and a thumb burst on C6 arrival */}
      <div className="cs-slider-track relative flex h-7 w-full items-center select-none">
        <div className="relative h-6 w-full overflow-hidden rounded-full bg-zinc-200/85 shadow-inner dark:bg-zinc-800/90">
          <div
            aria-hidden="true"
            data-max-tier={atMaxTier ? 'true' : 'false'}
            className="cs-slider-fill absolute inset-y-0 left-0 rounded-full"
            style={
              {
                width: `calc(24px + (100% - 24px) * ${progress})`,
                backgroundImage: fillGradient,
                '--cs-slider-energy': `${energy}`,
              } as CSSProperties
            }
          >
            <span
              className="cs-slider-stars cs-slider-stars-a pointer-events-none absolute inset-0"
              style={{ opacity: atMaxTier ? 0.95 : 0.62 }}
            />
            <span
              className="cs-slider-stars cs-slider-stars-b pointer-events-none absolute inset-0"
              style={{ opacity: atMaxTier ? 0.8 : 0.45 }}
            />
            <span
              className="cs-slider-stars cs-slider-stars-c pointer-events-none absolute inset-0"
              style={{ opacity: atMaxTier ? 0.7 : 0.36 }}
            />
          </div>
          <div
            aria-hidden="true"
            className="cs-slider-thumb pointer-events-none absolute top-1/2 -translate-y-1/2"
            style={{ left: `calc(2px + (100% - 24px) * ${progress})` }}
          >
            <span
              key={`cs-thumb-${safeVal}`}
              className="cs-slider-thumb-dot cs-slider-thumb-pop relative block size-5 rounded-full shadow-[0_1px_4px_rgba(0,0,0,0.28)] ring-1 ring-black/5"
            >
              {!(atMaxTier && burstToken !== null) && (
                <span
                  className="cs-slider-thumb-pulse pointer-events-none absolute inset-0 rounded-full"
                  style={{ boxShadow: `0 0 0 2px ${accent}` }}
                />
              )}
            </span>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="cs-slider-thumb-anchor pointer-events-none absolute top-1/2 z-10"
          style={{ left: `calc(12px + (100% - 24px) * ${progress})` }}
        >
          {atMaxTier && burstToken !== null && (
            <div key={`cs-burst-${burstToken}`} className="cs-slider-burst">
              {CS_BURST_SPARKS.map(spark => (
                <span
                  key={`${spark.x}:${spark.y}`}
                  className="cs-slider-burst-spark"
                  style={
                    {
                      '--cs-spark-x': `${spark.x}px`,
                      '--cs-spark-y': `${spark.y}px`,
                      '--cs-spark-size': `${spark.size}px`,
                      animationDelay: `${CS_BURST_DELAY_MS + spark.delay}ms`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          )}
        </div>

        <input
          id={rangeId}
          type="range"
          min={0}
          max={maxIndex}
          step={1}
          value={safeVal}
          disabled={isDisabled}
          aria-label={ariaLabel}
          aria-valuetext={displayTitle}
          onChange={e => {
            const next = Number(e.target.value)
            if (Number.isInteger(next) && next >= 0 && next <= maxIndex) {
              onValueChange(next)
            }
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      </div>

      {/* Discrete clickable stop labels with a travelling pill under the active stop */}
      {stops.length > 0 && (
        <div className="relative mt-1.5 flex items-stretch">
          <span
            aria-hidden="true"
            className="cs-slider-stop-pill pointer-events-none absolute inset-y-0 rounded-md"
            style={{
              left: `calc(${(safeVal * 100) / stopCount}% + 3px)`,
              width: `calc(${100 / stopCount}% - 6px)`,
              background: atMaxTier ? 'rgba(139,92,246,0.16)' : 'rgba(37,99,235,0.12)',
            }}
          />
          {stops.map(level => {
            const active = level === safeVal
            return (
              <button
                key={level}
                type="button"
                aria-pressed={active}
                disabled={isDisabled}
                onClick={() => onValueChange(level)}
                className={cn(
                  'relative z-10 min-w-0 flex-1 cursor-pointer truncate rounded-md px-0.5 py-0.5 text-center text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  active
                    ? 'font-semibold'
                    : 'text-muted-foreground hover:bg-muted/80 hover:text-foreground'
                )}
                style={active ? { color: accent } : undefined}
              >
                {level}命
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
