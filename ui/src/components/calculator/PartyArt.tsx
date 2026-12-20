import React from 'react'
import { elementNames } from '@public/ui.ts'
import { cn } from '@/lib/utils'

export function ElementIcon({ element, className = '' }) {
  if (!Object.hasOwn(elementNames, element) || element === 'physical') return null
  return <img className={cn('lab-element', className)} src={`/lab-${element}.png`}
    alt={elementNames[element]} draggable={false} />
}
