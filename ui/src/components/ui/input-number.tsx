import * as React from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'

export interface InputNumberProps {
  id?: string
  value: string
  onValueChange: (next: string) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className?: string
  inputClassName?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
  decrementLabel?: string
  incrementLabel?: string
}

function clampValue(n: number, min?: number, max?: number) {
  let out = n
  if (min !== undefined && out < min) out = min
  if (max !== undefined && out > max) out = max
  return out
}

export const InputNumber = React.forwardRef<HTMLInputElement, InputNumberProps>(
  (
    {
      id,
      value,
      onValueChange,
      min,
      max,
      step = 1,
      disabled = false,
      className,
      inputClassName,
      'aria-label': ariaLabel,
      'aria-invalid': ariaInvalid,
      decrementLabel,
      incrementLabel,
    },
    ref,
  ) => {
    const t = useT()
    const trimmed = String(value ?? '').trim()
    const parsed = trimmed === '' ? Number.NaN : Number(trimmed)
    const isFiniteNum = Number.isFinite(parsed)
    const atMin = disabled || (min !== undefined && isFiniteNum && parsed <= min)
    const atMax = disabled || (max !== undefined && isFiniteNum && parsed >= max)

    function handleStep(direction: -1 | 1) {
      if (disabled) return
      let next: number
      if (!isFiniteNum) {
        next = direction === 1 ? (min ?? 1) : (max ?? 1)
      } else {
        next = Number((parsed + direction * step).toFixed(6))
      }
      onValueChange(String(clampValue(next, min, max)))
    }

    return (
      <div
        data-slot="input-number"
        className={cn(
          'inline-flex h-8 w-full min-w-[96px] items-center overflow-hidden rounded-lg border border-input bg-card shadow-2xs transition-colors',
          'hover:border-primary/40',
          'focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1',
          disabled && 'cursor-not-allowed bg-muted opacity-55',
          ariaInvalid && 'border-destructive focus-within:ring-destructive/30',
          className,
        )}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={
            decrementLabel ?? (ariaLabel ? t('input.decrementLabel', { label: ariaLabel }) : t('input.decrement'))
          }
          disabled={atMin}
          onClick={() => handleStep(-1)}
          className={cn(
            'flex h-full w-7 shrink-0 cursor-pointer items-center justify-center border-r border-border/70 text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-foreground active:bg-accent/80',
            'disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-muted-foreground',
          )}
        >
          <Minus className="size-3.5" />
        </button>
        <input
          ref={ref}
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid || undefined}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          className={cn(
            'h-full w-full min-w-0 flex-1 bg-transparent px-1 text-center text-sm font-semibold text-foreground tabular-nums focus:outline-none',
            '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
            'disabled:cursor-not-allowed',
            inputClassName,
          )}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={
            incrementLabel ?? (ariaLabel ? t('input.incrementLabel', { label: ariaLabel }) : t('input.increment'))
          }
          disabled={atMax}
          onClick={() => handleStep(1)}
          className={cn(
            'flex h-full w-7 shrink-0 cursor-pointer items-center justify-center border-l border-border/70 text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-foreground active:bg-accent/80',
            'disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-muted-foreground',
          )}
        >
          <Plus className="size-3.5" />
        </button>
      </div>
    )
  },
)
InputNumber.displayName = 'InputNumber'
