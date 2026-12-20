import React from 'react'
import { presets } from '@public/settings.ts'
import { elementNames } from '@public/ui.ts'
import { Avatar } from '@/components/common/GenshinMedia'
import { cn } from '@/lib/utils'

const panorama = presets['冰神双冰双雷']
// Face centres within the wide party illustration, used to frame the small track portraits.
const faces = ['10% 15%', '39% 16%', '63% 13%', '91% 16%']

export function Portrait({ char, className = '' }) {
  const index = panorama.indexOf(char.id)
  if (index < 0) return <Avatar char={char} className={className} />
  return (
    <span className={cn('lab-portrait', className)} aria-hidden="true"
      style={{ backgroundPosition: faces[index] }} />
  )
}

export function ElementIcon({ element, className = '' }) {
  if (!Object.hasOwn(elementNames, element) || element === 'physical') return null
  return <img className={cn('lab-element', className)} src={`/lab-${element}.png`}
    alt={elementNames[element]} draggable={false} />
}
