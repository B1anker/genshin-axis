import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { HoverBus } from './hover-bus'
import '@/lib/locales/analysis'

export interface TooltipState {
  x: number
  y: number
  below?: boolean
  title: string
  subtitle?: string
}

export function TimelineTooltip({ tooltip }: { tooltip: TooltipState | null }) {
  if (!tooltip || typeof document === 'undefined') return null
  return createPortal(
    <div
      style={{
        left: tooltip.x + 'px',
        top: tooltip.y + 'px',
        transform: tooltip.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
      className="pointer-events-none fixed z-50 w-max max-w-[min(28.75rem,calc(100vw-1.5rem))] rounded-lg bg-[#2f3850]/95 px-2.5 py-1.5 font-sans text-[0.71875rem] leading-snug text-white shadow-lg"
    >
      <div className="truncate font-semibold">{tooltip.title}</div>
      {tooltip.subtitle && (
        <div className="mt-0.5 truncate text-[0.6875rem] font-normal text-slate-300 tabular-nums">
          {tooltip.subtitle}
        </div>
      )}
    </div>,
    document.body,
  )
}

export function CrosshairLine({
  hoverBus,
  start,
  span,
}: {
  hoverBus: HoverBus | null | undefined
  start: number
  span: number
}) {
  const lineRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef({ start, span })
  viewRef.current = { start, span }

  useEffect(() => {
    const el = lineRef.current
    if (!el || !hoverBus) return
    const sync = (hf: number | null) => {
      const { start: s, span: sp } = viewRef.current
      if (hf == null || sp <= 0 || hf < s || hf > s + sp) {
        el.style.opacity = '0'
        return
      }
      const pct = ((hf - s) / sp) * 100
      el.style.left = `${pct}%`
      el.style.opacity = '1'
    }
    sync(hoverBus.getFrame())
    return hoverBus.subscribe(sync)
  }, [hoverBus, start, span])

  if (!hoverBus) return null
  return (
    <div
      ref={lineRef}
      aria-hidden="true"
      style={{ opacity: 0 }}
      className="pointer-events-none absolute inset-y-0 z-10 w-0 border-l border-dashed border-foreground/45"
    />
  )
}
