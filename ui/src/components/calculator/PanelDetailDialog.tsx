import React, { useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCatalogPart } from '@/lib/catalog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Avatar, GearImage, compactName } from '@/components/common/GenshinMedia'
import { coverage } from '@public/mechanics.ts'
import { bonusText, combatSkills } from '@public/talent-editor.ts'
import { talentBonuses } from '@public/talents.ts'
import { elementNames, fmt } from '@public/ui.ts'

const names = {
  hp: '生命值',
  atk: '攻击力',
  def: '防御力',
  'hp%': '生命值',
  'atk%': '攻击力',
  'def%': '防御力',
  base_hp: '基础生命',
  base_atk: '基础攻击',
  base_def: '基础防御',
  em: '元素精通',
  er: '元素充能效率',
  cr: '暴击率',
  cd: '暴击伤害',
  heal: '治疗加成',
  'dmg%': '通用伤害加成',
  'atkspd%': '攻击速度加成',
  'phys%': '物理伤害加成',
}
const damageKeys = ['pyro', 'hydro', 'cryo', 'electro', 'anemo', 'geo', 'dendro'].map(e => e + '%')
for (const key of damageKeys) names[key] = elementNames[key.slice(0, -1)] + '元素伤害加成'

const isRate = k => k.endsWith('%') || ['er', 'cr', 'cd', 'heal'].includes(k)
const percent = v => (v * 100).toFixed(1) + '%'
const show = (k, v) => (isRate(k) ? percent(v) : fmt(v))
const signed = (k, v) =>
  (v > 0 ? '+' : '') +
  (isRate(k) ? Number((v * 100).toFixed(2)) + '%' : Number(v.toFixed(2)).toLocaleString('en-US'))
const fullName = k => (k === 'hp' ? '生命值上限' : names[k])

export function PanelDetailDialog({
  open,
  onOpenChange,
  initialIndex,
  team,
  panels,
  db,
  onEditMember,
}) {
  const [selected, setIndex] = useState<number>()
  const index = selected ?? initialIndex ?? 0
  const detail = useCatalogPart(db.partsPath, open && team?.[index] && panels?.length ? 'char-' + team[index].id : '')

  useEffect(() => {
    setIndex(undefined)
  }, [open, initialIndex])

  if (!team?.length || !panels?.length) return null

  const members = team.map(b => ({ ...db.characters.find(c => c.id === b.id), ...b }))
  const c = members[index]
  const p = panels[index]
  if (!c || !p) return null

  const s = p.stats
  const mainKeys = ['hp', 'atk', 'def', 'em', 'cr', 'cd', 'er', 'heal']
  const weapon = db.weapons.find(w => w.id === c.weapon)
  const sets = [...new Set(c.sets.filter(Boolean))].map(id => db.sets.find(x => x.id === id))
  const bonuses = talentBonuses(members, index)
  const skills = combatSkills(detail.data ?? c)
  const warnings = coverage(members).warnings
  const dmgKey = c.element + '%'
  const dmgFields = [dmgKey, ...damageKeys.filter(k => k !== dmgKey), 'phys%', 'dmg%', 'atkspd%']
  const talentTypes = ['普通攻击', '元素战技', '元素爆发']

  const renderFields = keys => (
    <dl className="mt-1.5 grid grid-cols-1 gap-x-7 text-[13px] sm:grid-cols-2">
      {keys.map(k => {
        const base = s['base_' + k]
        const bonus = s[k] - base
        return (
          <div
            key={k}
            className="flex min-h-9 flex-wrap items-center gap-x-2 border-b border-border py-1.5"
          >
            <dt className="text-[#4f6476]">{fullName(k)}</dt>
            <dd className="ml-auto text-right text-sm font-semibold">
              {show(k, s[k])}
              {base != null && (
                <small className="block text-[11px] font-normal text-muted-foreground">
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
      <DialogContent className="w-[min(94vw,680px)]">
        <DialogHeader>
          <DialogTitle>{c.name} · 初始面板</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 pt-4">
          <div className="grid grid-cols-4 gap-1.5">
            {members.map((m, i) => {
              const pressed = i === index
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-label={`查看${m.name}初始面板`}
                  aria-pressed={pressed}
                  onClick={() => setIndex(i)}
                  className={cn(
                    m.element,
                    'flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-xs transition-all sm:flex-row sm:text-[13px]',
                    pressed
                      ? 'bg-[color-mix(in_srgb,var(--pastel),white_28%)] font-semibold text-[var(--tone)] shadow-2xs'
                      : 'text-foreground/80 hover:bg-muted'
                  )}
                >
                  <Avatar char={m} />
                  <span className="truncate">{compactName(m.name)}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[#455e71]">
            <strong className="text-foreground">
              Lv.{c.level} · {c.cons} 命
            </strong>
            <span className="flex items-center gap-1.5">
              <GearImage item={weapon} className="!w-6.5 rounded-md" />
              {weapon?.name} Lv.{c.weaponLevel} · 精炼 {c.refine}
            </span>
            {sets.length ? (
              sets.map(set => (
                <span key={set.id} className="flex items-center gap-1.5">
                  <GearImage item={set} className="!w-6.5 rounded-md" />
                  {set.name} ×{c.sets[0] === c.sets[1] ? 4 : 2}
                </span>
              ))
            ) : (
              <span>无套装加成</span>
            )}
          </div>

          <div className="rounded-xl bg-muted/85 px-4 py-3.5">
            <div className="flex items-center">
              <h3 className="text-[15px] font-semibold">基础属性</h3>
              <span className="ml-auto text-xs text-muted-foreground">
                基础值 <i className="not-italic text-primary">+ 加成</i>
              </span>
            </div>
            {renderFields(mainKeys)}
            <div className="flex items-center gap-2 pt-2.5 text-xs text-[#4f6476]">
              <span>当前生命值</span>
              <strong className="ml-auto text-foreground">
                {fmt(p.currentHP)} / {fmt(s.hp)}
              </strong>
              <span className="text-primary font-medium">{percent(p.currentHP / s.hp)}</span>
            </div>
          </div>

          {detail.status}
          <div className={cn(c.element, 'grid grid-cols-3 divide-x divide-border text-center text-xs text-[#4f6476]')}>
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
                  <small className="mt-0.5 block text-[11px] text-primary">
                    基础 {c.talents[i]} · {bonusText(bonuses[i], members)}
                  </small>
                )}
              </div>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            天赋等级含命座与队友加成。技能倍率在出招时结算。
          </p>

          <div>
            <h3 className="text-[15px] font-semibold mb-1">伤害与攻速加成</h3>
            {renderFields(dmgFields)}
          </div>

          <div className="space-y-2">
            <h3 className="text-[15px] font-semibold">开场属性来源</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {members[0].name}
              在前台，尚未行动。攻击白值包含武器。下列加成已计入上方面板，需出招、命中或触发反应的效果另算。
            </p>
            {warnings.map((w, i) => (
              <p key={i} className="text-xs text-destructive">
                {w}
              </p>
            ))}
            <div className="divide-y divide-[#e8edef]">
              {p.sources.map(({ label, stats }, i) => (
                <div
                  key={i}
                  className="grid grid-cols-1 gap-1.5 py-2.5 text-xs text-[#4f6476] sm:grid-cols-[145px_1fr] sm:gap-3"
                >
                  <strong className="text-[13px] text-foreground break-words">{label}</strong>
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
            编辑配装
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
