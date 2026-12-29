import type React from 'react'
import { CircleHelp } from 'lucide-react'
import { Avatar } from '@/components/common/GenshinMedia'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** A character in a list or table: portrait and name. */
export function Who({ char, className }: { char: any; className?: string }) {
  return (
    <span className={cn(char.element, 'lab-who', className)}>
      <Avatar char={char} />
      <b>{char.name}</b>
    </span>
  )
}

/** Shown where a list has nothing in it yet. */
export function Empty({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="lab-empty">
      <span aria-hidden="true">
        <Icon />
      </span>
      <p>{children}</p>
    </div>
  )
}

/** An explanation that is only read when it is wanted. */
export function Hint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={label} className="lab-hint">
            <CircleHelp />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-72 whitespace-normal text-xs leading-relaxed">{children}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
