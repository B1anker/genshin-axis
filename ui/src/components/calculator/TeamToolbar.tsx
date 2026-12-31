import { useRef, useState } from 'react'
import { ChevronDown, Cpu, PanelsTopLeft, RotateCcw, Save, SlidersHorizontal, UsersRound } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { localizeTier, useLocale, useT } from '@/lib/i18n'
import { teamTierPresets } from '@shared/team/quick-build.ts'

export function TeamTierPreview({
  tier,
  hasAloy,
  onApply,
  onCancel,
}: {
  tier: (typeof teamTierPresets)[number]
  hasAloy?: boolean
  onApply: () => void
  onCancel: () => void
}) {
  const t = useT()
  return (
    <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3">
      <div className="min-w-0 flex-1 basis-80 space-y-1 text-xs leading-relaxed" aria-live="polite">
        <p className="font-medium text-foreground">
          {t('party.tierPreview', { cons: tier.cons, talents: tier.talents.join('/'), rolls: tier.rolls })}
          {hasAloy && tier.cons > 0 && ` · ${t('party.tierAloy')}`}
        </p>
        <p className="text-muted-foreground">{t('party.tierKeep')}</p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={onApply}>
          {t('party.tierApply')}
        </Button>
      </div>
    </div>
  )
}

export function TeamToolbar({
  engineLabel,
  hasAloy,
  expanded,
  onToggle,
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
  hasAloy?: boolean
  expanded: boolean
  onToggle: () => void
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
  const [tierId, setTierId] = useState('')
  const tier = teamTierPresets.find((entry) => entry.id === tierId)
  const tierTrigger = useRef<HTMLButtonElement>(null)
  function closePreview() {
    setTierId('')
    tierTrigger.current?.focus()
  }
  const emptyCount = starts.filter(Boolean).length
  const partlyEmpty = emptyCount > 0 && emptyCount < starts.length
  return (
    <>
      <div className="lab-team-tools">
        <h2 id="party-title">
          <button type="button" aria-controls="party-options" aria-expanded={expanded} onClick={onToggle}>
            <SlidersHorizontal />
            {t('party.title')}
            <ChevronDown className="lab-caret" />
          </button>
        </h2>
        {engineLabel && (
          <Badge variant="muted">
            <Cpu />
            {engineLabel}
          </Badge>
        )}

        <Button
          variant={panelsExpanded ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={panelsExpanded}
          title={t('party.togglePanelsTitle')}
          aria-label={panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
          onClick={onTogglePanels}
        >
          <PanelsTopLeft className="size-3.5" />
          <span>{panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}</span>
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {canUndo && (
            <Button
              variant="ghost"
              size="sm"
              title={t('party.undoTitle')}
              aria-label={t('common.undo')}
              onClick={onUndo}
            >
              <RotateCcw className="size-3.5" />
              <span>{t('common.undo')}</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onSave}>
            <Save className="size-4" />
            {t('nav.saveTeam')}
          </Button>
        </div>
      </div>
      <div id="party-options" className="lab-team-options" hidden={!expanded}>
        {/* Team-wide standard tier preset */}
        <div className="max-w-full w-[15.5rem]">
          <Select value={tierId} onValueChange={setTierId}>
            <SelectTrigger ref={tierTrigger} size="sm" aria-label={t('party.tierAria')} className="text-xs">
              <UsersRound className="size-3.5 text-primary shrink-0" />
              <SelectValue>{tier ? localizeTier(tier.id, tier.label, locale) : t('party.tierPlaceholder')}</SelectValue>
            </SelectTrigger>
            <SelectContent className="max-w-[calc(100vw-1rem)]">
              {teamTierPresets.map((option) => (
                <SelectItem key={option.id} value={option.id} className="text-xs">
                  <span className="block">{localizeTier(option.id, option.label, locale)}</span>
                  <span className="block text-muted-foreground">
                    {t('party.tierDetails', { talents: option.talents.join('/') })}
                  </span>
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
        {tier && (
          <TeamTierPreview
            tier={tier}
            hasAloy={hasAloy}
            onApply={() => {
              onTier(tier.id)
              closePreview()
            }}
            onCancel={closePreview}
          />
        )}
      </div>
    </>
  )
}
