import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localizePreset, useLocale, useT } from '@/lib/i18n'
import { presets } from '@shared/team/settings.ts'
import { recordingName } from '@shared/team/state.ts'

const custom = '__custom__'

/** Loads one of the ready-made teams. */
export function PresetSelect({
  presetName,
  onPreset,
}: {
  /** Empty for a team that matches no preset. */
  presetName: string
  onPreset: (name: string) => void
}) {
  const [locale] = useLocale()
  const t = useT()
  return (
    <Select
      value={presetName || custom}
      onValueChange={(name) => {
        if (name !== custom) onPreset(name)
      }}
    >
      <SelectTrigger size="sm" aria-label={t('nav.presetAria')} className="lab-preset">
        <SelectValue data-slot="select-value" placeholder={t('nav.customTeam')} />
      </SelectTrigger>
      <SelectContent>
        {!presetName && (
          <SelectItem value={custom} disabled>
            {t('nav.customTeam')}
          </SelectItem>
        )}
        <SelectItem value={recordingName}>{localizePreset(recordingName, locale)}</SelectItem>
        {Object.keys(presets).map((k) => (
          <SelectItem key={k} value={k}>
            {localizePreset(k, locale)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
