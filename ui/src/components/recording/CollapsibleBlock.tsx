import React, { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

export function CollapsibleBlock({
  title,
  extra,
  defaultOpen = false,
  className,
  children,
}: {
  title: React.ReactNode
  extra?: React.ReactNode
  defaultOpen?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('pt-1', className)}>
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-left text-[13.5px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-150', open && 'rotate-180')} />
        <span>{title}</span>
        {extra}
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsible-content pt-2 text-[13px] leading-relaxed text-foreground">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}
