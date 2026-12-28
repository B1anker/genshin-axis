import React from 'react'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { HitDetailRow } from '@/components/common/HitListView'
import { useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

export function FrameHitsDialog({ open, onOpenChange, frame, hits, selectedHit = 0, names, chars, note }) {
  const t = useT()
  if (!hits?.length) return null
  const clock = (frame / 60).toFixed(2) + 's'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(96vw,62.5rem)]">
        <DialogHeader>
          <DialogTitle>{t('frameDialog.title', { clock, frame })}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {note && (
            <p className="rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning)]">{note}</p>
          )}
          <div className="hud-sheet hud-log">
            {hits.map((hit, i) => (
              <HitDetailRow
                key={`${hit.frame}-${hit.index}-${hit.target}-${i}`}
                hit={hit}
                best={Math.max(...hits.map((h) => h.damage))}
                names={names}
                char={chars?.[hit.index]}
                defaultOpen={i === selectedHit}
              />
            ))}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
