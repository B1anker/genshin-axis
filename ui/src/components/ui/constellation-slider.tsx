import { RotateCcw } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'

/** Only the highest tier (C6) gets the multicolour blue → violet fill. */
export const CS_MAX_GRADIENT = 'linear-gradient(90deg, #1b3fd9 0%, #2f5bf2 38%, #7550ff 72%, #a855f7 100%)'

export function constellationFillGradient(index: number, maxIndex: number): string {
  if (maxIndex > 0 && index >= maxIndex) {
    return CS_MAX_GRADIENT
  }
  const ratio = maxIndex > 0 ? Math.min(1, Math.max(0, index / maxIndex)) : 0
  const startLight = 62 - Math.round(ratio * 6)
  const endLight = 52 - Math.round(ratio * 8)
  const startHue = 208 + Math.round(ratio * 10)
  const endHue = 216 + Math.round(ratio * 12)
  const start = `color-mix(in srgb, var(--primary) 60%, hsl(${startHue} 100% ${startLight}%))`
  const end = `color-mix(in srgb, var(--primary) 80%, hsl(${endHue} 100% ${endLight}%))`
  return `linear-gradient(90deg, ${start}, ${end})`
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

export function shouldBurstIntoMax(previousIndex: number, activeIndex: number, maxIndex: number): boolean {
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
  'aria-label': ariaLabel,
  onValueChange,
}: ConstellationSliderProps) {
  const t = useT()
  const resolvedAriaLabel = ariaLabel ?? t('cs.ariaLabel')
  const rangeId = useId()
  const maxIndex = Math.max(0, max)
  const safeVal = maxIndex === 0 ? 0 : Math.max(0, Math.min(maxIndex, Number.isFinite(value) ? value : 0))
  const isDisabled = disabled || maxIndex === 0

  const prevRef = useRef(safeVal)
  const [burstToken, setBurstToken] = useState<number | null>(null)

  // Fire the 16-spark burst only when arriving at maxIndex from a lower tier, regardless of
  // whether the change came from the range input, a stop button, or an icon in headerExtra.
  useEffect(() => {
    const prev = prevRef.current
    if (shouldBurstIntoMax(prev, safeVal, maxIndex)) {
      setBurstToken((token) => (token ?? 0) + 1)
    } else if (safeVal < maxIndex) {
      setBurstToken(null)
    }
    prevRef.current = safeVal
  }, [safeVal, maxIndex])

  const progress = maxIndex === 0 ? 0 : safeVal / maxIndex
  const atMaxTier = maxIndex > 0 && safeVal >= maxIndex
  const baseAccent = constellationAccentColor(safeVal, maxIndex)
  const accent = atMaxTier ? `color-mix(in srgb, ${baseAccent} 70%, var(--foreground))` : 'var(--primary)'
  const fillGradient = constellationFillGradient(safeVal, maxIndex)
  const energy = constellationMotionEnergy(progress)
  const displayTitle = activeLabel ?? (maxIndex === 0 ? t('cs.none') : t('cs.level', { n: safeVal }))
  const stopCount = maxIndex + 1
  const stops = Array.from({ length: stopCount }, (_, i) => i)
  const thumbPosition = `${progress * 100}%`

  return (
    <div
      data-slot="constellation-slider"
      data-active-index={safeVal}
      data-max-tier={atMaxTier ? 'true' : 'false'}
      style={{ '--cs-slider-accent': accent } as CSSProperties}
      className={cn('min-w-0', className)}
    >
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_6rem] items-center gap-2">
          <label htmlFor={rangeId} className="shrink-0 text-[0.8125rem] font-medium">
            {t('cs.label')}
          </label>
          <span
            key={`cs-title-${safeVal}`}
            title={displayTitle}
            className="cs-slider-title truncate text-[0.8125rem] font-semibold text-[var(--cs-slider-accent)]"
          >
            {displayTitle}
          </span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {headerExtra}
          <button
            type="button"
            aria-label={t('cs.resetAria')}
            title={t('cs.resetAria')}
            disabled={isDisabled || safeVal === 0}
            onClick={() => onValueChange(0)}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-35"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      {/* Inset by half a stop so thumb, tick marks, and buttons share the same centers. */}
      <div
        className={cn('cs-slider-track relative flex h-7 items-center select-none', !maxIndex && 'hidden')}
        style={{ marginInline: `${50 / stopCount}%` }}
      >
        <div className="relative h-2.5 w-full rounded-full bg-border">
          <div
            aria-hidden="true"
            data-max-tier={atMaxTier ? 'true' : 'false'}
            className="cs-slider-fill absolute inset-y-0 left-0 overflow-hidden rounded-full"
            style={
              {
                width: thumbPosition,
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
          {stops.map((level) => (
            <span
              key={level}
              aria-hidden="true"
              className={cn(
                'absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full',
                level <= safeVal ? 'bg-card/80' : 'bg-muted-foreground/45',
              )}
              style={{ left: `${(level * 100) / (maxIndex || 1)}%` }}
            />
          ))}
          <div
            aria-hidden="true"
            className="cs-slider-thumb pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: thumbPosition }}
          >
            <span
              key={`cs-thumb-${safeVal}`}
              className="cs-slider-thumb-dot cs-slider-thumb-pop relative block size-4 rounded-full border-2 border-[var(--cs-slider-accent)] shadow-sm"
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
          style={{ left: thumbPosition }}
        >
          {atMaxTier && burstToken !== null && (
            <div key={`cs-burst-${burstToken}`} className="cs-slider-burst">
              {CS_BURST_SPARKS.map((spark) => (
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
          aria-label={resolvedAriaLabel}
          aria-valuetext={displayTitle}
          onChange={(e) => {
            const next = Number(e.target.value)
            if (Number.isInteger(next) && next >= 0 && next <= maxIndex) {
              onValueChange(next)
            }
          }}
          className="absolute inset-y-0 -left-2 h-full w-[calc(100%+1rem)] cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
        />
      </div>

      {/* Discrete clickable stop labels with a travelling pill under the active stop */}
      {maxIndex > 0 && (
        <div className="relative flex items-stretch">
          <span
            aria-hidden="true"
            className="cs-slider-stop-pill pointer-events-none absolute inset-y-0 -translate-x-1/2 rounded-md"
            style={{
              left: `${((safeVal + 0.5) * 100) / stopCount}%`,
              width: `min(2.5rem, ${100 / stopCount}%)`,
              background: 'color-mix(in srgb, var(--cs-slider-accent) 12%, transparent)',
            }}
          />
          {stops.map((level) => {
            const active = level === safeVal
            return (
              <button
                key={level}
                type="button"
                aria-pressed={active}
                disabled={isDisabled}
                onClick={() => onValueChange(level)}
                className={cn(
                  'relative h-6 min-w-0 flex-1 cursor-pointer truncate rounded-md text-center text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                  active ? 'font-semibold' : 'text-muted-foreground hover:bg-muted/80 hover:text-foreground',
                )}
                style={active ? { color: accent } : undefined}
              >
                {t('card.consShort', { cons: level })}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
