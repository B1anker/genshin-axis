import React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function HintTooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  contentClassName,
}: {
  content: React.ReactNode
  children: React.ReactElement
  side?: React.ComponentPropsWithoutRef<typeof TooltipContent>['side']
  align?: React.ComponentPropsWithoutRef<typeof TooltipContent>['align']
  contentClassName?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} className={contentClassName}>
        {content}
      </TooltipContent>
    </Tooltip>
  )
}

/** Who an effect applies to, and what it does. */
export function ScopeDetail({ scope, detail }: { scope: string; detail: string }) {
  if (!scope && !detail) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] leading-snug text-slate-200">
      {scope && (
        <span className="inline-flex shrink-0 items-center rounded bg-white/14 px-1.5 py-0.5 text-[0.625rem] font-medium leading-none text-sky-200">
          {scope}
        </span>
      )}
      {detail && <span>{detail}</span>}
    </div>
  )
}
