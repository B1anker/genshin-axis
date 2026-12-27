import { Cpu, RotateCcw, Save, SlidersHorizontal, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { localizeTier, useLocale, useT } from '@/lib/i18n'
import { teamTierPresets } from '@shared/team/quick-build.ts'

export function TeamToolbar({
  engineLabel,
  starts,
  panelsExpanded,
  canUndo,
  onTier,
  onEmpty,
  onTogglePanels,
  onUndo,
  onSave,
}: {
  /** Named only while the browser runs the engine itself. */
  engineLabel?: string
  /** Which members start without energy. */
  starts: boolean[]
  panelsExpanded: boolean
  canUndo: boolean
  onTier: (id: string) => void
  onEmpty: (empty: boolean) => void
  onTogglePanels: () => void
  onUndo: () => void
  onSave: () => void
}) {
  const [locale] = useLocale()
  const t = useT()
  const emptyCount = starts.filter(Boolean).length
  const partlyEmpty = emptyCount > 0 && emptyCount < starts.length
  return (
    <div className="lab-team-tools flex flex-wrap items-center gap-3 mb-3">
      <h2 id="party-title" className="star-heading">
        {t('party.title')}
      </h2>
      {engineLabel && (
        <Badge variant="muted">
          <Cpu />
          {engineLabel}
        </Badge>
      )}
      {/* Team-wide standard tier preset */}
      <div className="w-[9.6875rem] sm:w-[10.9375rem]">
        <Select
          value=""
          onValueChange={(id) => {
            if (id) onTier(id)
          }}
        >
          <SelectTrigger size="sm" aria-label={t('party.tierAria')} className="text-xs">
            <Sparkles className="size-3.5 text-primary shrink-0" />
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
      </div>

      <label
        title={t('party.zeroTitle')}
        className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-foreground/85 whitespace-nowrap select-none"
      >
        <Switch
          aria-label={t('party.zeroAria')}
          checked={emptyCount === starts.length}
          indeterminate={partlyEmpty}
          onCheckedChange={onEmpty}
        />
        <span>{partlyEmpty ? t('party.zeroPartial', { count: emptyCount }) : t('party.zeroLabel')}</span>
      </label>
      <div className="ml-auto flex items-center gap-1.5">
        <Button
          variant={panelsExpanded ? 'secondary' : 'outline'}
          size="sm"
          aria-pressed={panelsExpanded}
          title={t('party.togglePanelsTitle')}
          aria-label={panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
          onClick={onTogglePanels}
        >
          <SlidersHorizontal className="size-3.5" />
          <span className="hidden sm:inline">
            {panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
          </span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!canUndo}
          title={t('party.undoTitle')}
          aria-label={t('common.undo')}
          onClick={onUndo}
        >
          <RotateCcw className="size-3.5" />
          <span className="hidden sm:inline">{t('common.undo')}</span>
        </Button>
        <Button variant="outline" size="sm" onClick={onSave}>
          <Save className="size-4" />
          {t('nav.saveTeam')}
        </Button>
      </div>
    </div>
  )
}
