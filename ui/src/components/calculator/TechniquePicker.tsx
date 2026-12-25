import { Card } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localizeTechnique, useLocale, useT } from '@/lib/i18n'
import { techniques } from '@shared/team/settings.ts'

/** Manual combos, for the few characters that have more than one. */
export function TechniquePicker({
  team,
  driver,
  findChar,
  onChange,
}: {
  team: any[]
  driver: string
  findChar: (id: string) => any
  onChange: (id: string, technique: string) => void
}) {
  const [locale] = useLocale()
  const t = useT()
  const builds = team.filter((c) => techniques[c.id])
  if (!builds.length) return null
  return (
    <Card className="mt-3 px-4 py-3 space-y-2.5">
      {builds.map((c) => {
        const name = findChar(c.id).name
        const other = driver && driver !== c.id
        const description =
          c.id === 'mavuika'
            ? t('tech.desc.mavuika')
            : c.technique === 'fiveThree'
              ? t('tech.desc.skirkFiveThree')
              : t('tech.desc.skirkChargeCancel')
        return (
          <div key={c.id} className="flex flex-wrap items-center gap-3">
            <span className="text-[0.8125rem] font-semibold whitespace-nowrap">{t('tech.title', { name })}</span>
            <div className="w-56">
              <Select value={c.technique ?? 'standard'} onValueChange={(val) => onChange(c.id, val)}>
                <SelectTrigger size="sm" aria-label={t('tech.title', { name })} className="text-primary font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries<string>(techniques[c.id]).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {localizeTechnique(c.id, k, label, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <span className="text-xs text-muted-foreground">
              {other ? t('tech.currentDriver', { name: findChar(driver).name }) : ''}
              {description}
              {t('tech.autoDriver', { name })}
            </span>
          </div>
        )
      })}
    </Card>
  )
}
