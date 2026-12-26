import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { localizeTier, useLocale, useT } from '@/lib/i18n'
import { teamTierPresets } from '@shared/team/quick-build.ts'
import { PresetSelect } from './PresetSelect'

export function TeamToolbar({
  presetName,
  engineLabel,
  starts,
  panelsExpanded,
  canUndo,
  onPreset,
  onTier,
  onEmpty,
  onTogglePanels,
  onUndo,
  onSave,
  children,
}: {
  /** Empty for a team that matches no preset. */
  presetName: string
  /** Named only while the browser runs the engine itself. */
  engineLabel?: string
  /** Which members start without energy. */
  starts: boolean[]
  panelsExpanded: boolean
  canUndo: boolean
  onPreset: (name: string) => void
  onTier: (id: string) => void
  onEmpty: (empty: boolean) => void
  onTogglePanels: () => void
  onUndo: () => void
  onSave: () => void
  /** Controls that start the simulation. */
  children?: ReactNode
}) {
  const [locale] = useLocale()
  const t = useT()
  const emptyCount = starts.filter(Boolean).length
  const partlyEmpty = emptyCount > 0 && emptyCount < starts.length
  return (
    <div className="lab-toolbar">
      <PresetSelect presetName={presetName} onPreset={onPreset} />
      <div className="lab-team-tools">
        <Select
          value=""
          onValueChange={(id) => {
            if (id) onTier(id)
          }}
        >
          <SelectTrigger size="sm" aria-label={t('party.tierAria')} className="lab-tier">
            <SelectValue>{t('party.tierPlaceholder')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {teamTierPresets.map((tier) => (
              <SelectItem key={tier.id} value={tier.id}>
                {localizeTier(tier.id, tier.label, locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={panelsExpanded}
          title={t('party.togglePanelsTitle')}
          onClick={onTogglePanels}
        >
          {panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
        </Button>
        <Button variant="ghost" size="xs" disabled={!canUndo} title={t('party.undoTitle')} onClick={onUndo}>
          {t('common.undo')}
        </Button>
        <Button variant="ghost" size="xs" onClick={onSave}>
          {t('nav.saveTeam')}
        </Button>
        <label title={t('party.zeroTitle')}>
          <Switch
            aria-label={t('party.zeroAria')}
            checked={emptyCount === starts.length}
            indeterminate={partlyEmpty}
            onCheckedChange={onEmpty}
          />
          <span>{partlyEmpty ? t('party.zeroPartial', { count: emptyCount }) : t('party.zeroLabel')}</span>
        </label>
        {engineLabel && <Badge variant="muted">{engineLabel}</Badge>}
      </div>
      {children}
    </div>
  )
}
