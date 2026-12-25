import React, { useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCatalogPart } from '@/lib/catalog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Avatar, GearImage, compactName } from '@/components/common/GenshinMedia'
import { coverage } from '@shared/team/mechanics.ts'
import { bonusText, combatSkills } from '@shared/team/talents.ts'
import { talentBonuses } from '@shared/team/talents.ts'
import { fmt } from '@shared/format.ts'
import { localizeElement, useLocale, useT } from '@/lib/i18n'

const damageKeys = ['pyro', 'hydro', 'cryo', 'electro', 'anemo', 'geo', 'dendro'].map((e) => e + '%')

const isRate = (k) => k.endsWith('%') || ['er', 'cr', 'cd', 'heal'].includes(k)
const percent = (v) => (v * 100).toFixed(1) + '%'
const show = (k, v) => (isRate(k) ? percent(v) : fmt(v))
const signed = (k, v) =>
  (v > 0 ? '+' : '') + (isRate(k) ? Number((v * 100).toFixed(2)) + '%' : Number(v.toFixed(2)).toLocaleString('en-US'))

export function PanelDetailDialog({ open, onOpenChange, initialIndex, team, panels, db, onEditMember }) {
  const [locale] = useLocale()
  const t = useT()
  const names: Record<string, string> = {
    hp: t('stat.hp'),
    atk: t('stat.atk'),
    def: t('stat.def'),
    'hp%': t('stat.hp'),
    'atk%': t('stat.atk'),
    'def%': t('stat.def'),
    base_hp: t('stat.baseHp'),
    base_atk: t('stat.baseAtk'),
    base_def: t('stat.baseDef'),
    em: t('stat.em'),
    er: t('stat.er'),
    cr: t('stat.cr'),
    cd: t('stat.cd'),
    heal: t('stat.heal'),
    'dmg%': t('stat.dmgAll'),
    'atkspd%': t('stat.atkspd'),
    'phys%': t('stat.physDmg'),
  }
  for (const key of damageKeys) names[key] = t('stat.elemDmg', { elem: localizeElement(key.slice(0, -1), locale) })
  const fullName = (k: string) => (k === 'hp' ? t('stat.hpMax') : names[k])
  const [selected, setIndex] = useState<number>()
  const index = selected ?? initialIndex ?? 0
  const detail = useCatalogPart(db.partsPath, open && team?.[index] && panels?.length ? 'char-' + team[index].id : '')

  useEffect(() => {
    setIndex(undefined)
  }, [open, initialIndex])

  if (!team?.length || !panels?.length) return null

  const members = team.map((b) => ({ ...db.characters.find((c) => c.id === b.id), ...b }))
  const c = members[index]
  const p = panels[index]
  if (!c || !p) return null

  const s = p.stats
  const mainKeys = ['hp', 'atk', 'def', 'em', 'cr', 'cd', 'er', 'heal']
  const weapon = db.weapons.find((w) => w.id === c.weapon)
  const sets = [...new Set(c.sets.filter(Boolean))].map((id) => db.sets.find((x) => x.id === id))
  const bonuses = talentBonuses(members, index)
  const skills = combatSkills(detail.data ?? c)
  const warnings = coverage(members).warnings
  const dmgKey = c.element + '%'
  const dmgFields = [dmgKey, ...damageKeys.filter((k) => k !== dmgKey), 'phys%', 'dmg%', 'atkspd%']
  const talentTypes = [t('panel.talentNormal'), t('panel.talentSkill'), t('panel.talentBurst')]

  const renderFields = (keys) => (
    <dl className="mt-1.5 grid grid-cols-1 gap-x-7 text-[0.8125rem] sm:grid-cols-2">
      {keys.map((k) => {
        const base = s['base_' + k]
        const bonus = s[k] - base
        return (
          <div key={k} className="flex min-h-9 flex-wrap items-center gap-x-2 border-b border-border py-1.5">
            <dt className="text-muted-foreground">{fullName(k)}</dt>
            <dd className="ml-auto text-right text-sm font-semibold">
              {show(k, s[k])}
              {base != null && (
                <small className="block text-[0.6875rem] font-normal text-muted-foreground">
                  {fmt(base)}{' '}
                  <i className="not-italic text-primary">
                    {bonus >= 0 ? '+' : '−'} {fmt(Math.abs(bonus))}
                  </i>
                </small>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,42.5rem)]">
        <DialogHeader>
          <DialogTitle>{t('panel.title', { name: c.name })}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 pt-4">
          <div className="grid grid-cols-4 gap-1.5">
            {members.map((m, i) => {
              const pressed = i === index
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-label={t('card.viewPanelAria', { name: m.name })}
                  aria-pressed={pressed}
                  onClick={() => setIndex(i)}
                  className={cn(
                    m.element,
                    'flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-xs transition-all sm:flex-row sm:text-[0.8125rem]',
                    pressed
                      ? 'bg-[color-mix(in_srgb,var(--pastel),white_28%)] font-semibold text-[var(--tone)] shadow-2xs'
                      : 'text-foreground/80 hover:bg-muted',
                  )}
                >
                  <Avatar char={m} />
                  <span className="truncate">{compactName(m.name)}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8125rem] text-muted-foreground">
            <strong className="text-foreground">
              Lv.{c.level} · {t('card.consShort', { cons: c.cons })}
            </strong>
            <span className="flex items-center gap-1.5">
              <GearImage item={weapon} className="!w-6.5 rounded-md" />
              {t('panel.weaponInfo', { name: weapon?.name ?? '', lvl: c.weaponLevel, refine: c.refine })}
            </span>
            {sets.length ? (
              sets.map((set) => (
                <span key={set.id} className="flex items-center gap-1.5">
                  <GearImage item={set} className="!w-6.5 rounded-md" />
                  {set.name} ×{c.sets[0] === c.sets[1] ? 4 : 2}
                </span>
              ))
            ) : (
              <span>{t('panel.noSetBonus')}</span>
            )}
          </div>

          <div className="rounded-xl bg-muted/85 px-4 py-3.5">
            <div className="flex items-center">
              <h3 className="text-[0.9375rem] font-semibold">{t('panel.baseStats')}</h3>
              <span className="ml-auto text-xs text-muted-foreground">
                {t('panel.baseLabel')} <i className="not-italic text-primary">{t('panel.bonusLabel')}</i>
              </span>
            </div>
            {renderFields(mainKeys)}
            <div className="flex items-center gap-2 pt-2.5 text-xs text-muted-foreground">
              <span>{t('panel.currentHp')}</span>
              <strong className="ml-auto text-foreground">
                {fmt(p.currentHP)} / {fmt(s.hp)}
              </strong>
              <span className="text-primary font-medium">{percent(p.currentHP / s.hp)}</span>
            </div>
          </div>

          {detail.status}
          <div
            className={cn(
              c.element,
              'grid grid-cols-3 divide-x divide-border text-center text-xs text-muted-foreground',
            )}
          >
            {talentTypes.map((label, i) => (
              <div key={label} className="px-2">
                <img
                  src={skills[i].image}
                  title={skills[i].name}
                  alt=""
                  className="mx-auto mb-1 size-7 rounded-full bg-[var(--tone)] p-0.5 object-contain"
                />
                {label} <b className="text-foreground">Lv.{p.levels[i]}</b>
                {bonuses[i].length > 0 && (
                  <small className="mt-0.5 block text-[0.6875rem] text-primary">
                    {t('panel.talentBase', { lvl: c.talents[i], bonus: bonusText(bonuses[i], members) })}
                  </small>
                )}
              </div>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">{t('panel.talentNote')}</p>

          <div>
            <h3 className="text-[0.9375rem] font-semibold mb-1">{t('panel.dmgAndSpeed')}</h3>
            {renderFields(dmgFields)}
          </div>

          <div className="space-y-2">
            <h3 className="text-[0.9375rem] font-semibold">{t('panel.sourcesTitle')}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t('panel.sourcesNote', { name: members[0].name })}
            </p>
            {warnings.map((w, i) => (
              <p key={i} className="text-xs text-destructive">
                {w}
              </p>
            ))}
            <div className="divide-y divide-border/70">
              {p.sources.map(({ label, stats }, i) => (
                <div
                  key={i}
                  className="grid grid-cols-1 gap-1.5 py-2.5 text-xs text-muted-foreground sm:grid-cols-[9.0625rem_1fr] sm:gap-3"
                >
                  <strong className="text-[0.8125rem] text-foreground break-words">{label}</strong>
                  <div className="flex flex-wrap gap-x-3.5 gap-y-1">
                    {Object.entries(stats).map(([k, v]) => (
                      <span key={k}>
                        {names[k]} <b className="text-primary">{signed(k, v)}</b>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button
            onClick={() => {
              onOpenChange(false)
              onEditMember(index)
            }}
          >
            <Pencil className="size-3.5" />
            {t('panel.editBuild')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
