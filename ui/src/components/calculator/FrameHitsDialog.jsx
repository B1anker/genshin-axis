import React from 'react'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { HitDetailRow } from '@/components/common/HitListView'

export function FrameHitsDialog({
  open,
  onOpenChange,
  frame,
  hits,
  selectedHit = 0,
  names,
  chars,
  note,
  extended = false,
}) {
  if (!hits?.length) return null
  const clock = (frame / 60).toFixed(2) + 's'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(96vw,1000px)]">
        <DialogHeader>
          <DialogTitle>
            {clock} · 第 {frame} 帧命中
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {note && (
            <p className="rounded-lg bg-[#fff6e9] px-3 py-2 text-xs text-[#9d5316]">{note}</p>
          )}
          <div className="rounded-xl border border-border bg-white overflow-hidden">
            {hits.map((hit, i) => (
              <HitDetailRow
                key={`${hit.frame}-${hit.index}-${hit.target}-${i}`}
                hit={hit}
                names={names}
                charId={chars?.[hit.index]?.id}
                extended={extended}
                defaultOpen={i === selectedHit}
              />
            ))}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
