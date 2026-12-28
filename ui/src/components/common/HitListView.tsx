import React, { useMemo, useState } from 'react'
import { ArrowDownWideNarrow, ChevronDown, Crosshair, RotateCcw, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { nth, useIntro } from '@/components/common/Motion'
import { DamageNumber, PartyFilter, ReactionTag } from '@/components/common/Hud'
import { Who } from '@/components/common/Themed'
import { Avatar, portraitSrc } from '@/components/common/GenshinMedia'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { abilityName } from '@shared/combat/ability-names.ts'
import { auraText } from '@shared/combat/aura.ts'
import { elementNames, reactions } from '@shared/labels.ts'
import { getLocale, localizeElement, localizeReaction, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'
import { HitBonusSummary } from '@/components/common/HitBonusSummary'
import { ElementIcon } from '@/components/calculator/PartyArt'
import { FormulaPanel, FormulaPreviewLine } from './FormulaPanel'
import { HitEvidencePanel, countHitBuffs } from './HitEvidencePanel'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const secondsAt = (hit) => Number((hit.frame / 60).toFixed(2))
const percent = (n) => numeric.format(n * 100) + '%'
const factor = (n) => '×' + Number(n.toFixed(4))
const reactionName = (r) => {
  const locale = getLocale()
  if (r && reactions[r]) return localizeReaction(r, locale)
  return r ? translate(locale, 'analysis.otherReaction') : '—'
}

function hitAbility(hit, char) {
  const locale = getLocale()
  const type = hit.tag >= 1 && hit.tag <= 8 ? translate(locale, `hit.attack.${hit.tag}`) : ''
  const title = reactions[hit.ability]
    ? localizeReaction(hit.ability, locale)
    : abilityName(char?.id, hit.ability, hit.tag)
  const plain = !type || title.startsWith(type) || title === translate(locale, 'hit.elemPrefix') + type
  return plain ? title : `${type} · ${title}`
}

/** The three hardest hits of the fight. */
function TopHits({ hits, chars, names, onSelect }) {
  const t = useT()
  const top = useMemo(() => [...hits].sort((a, b) => b.damage - a.damage).slice(0, 3), [hits])
  if (top.length < 3 || !(top[2].damage > 0)) return null
  return (
    <section aria-label={t('hit.top')} className="space-y-2.5">
      <h3 className="lab-title">{t('hit.top')}</h3>
      <div className="hud-top">
        {top.map((hit, i) => {
          const char = hit.shared ? null : chars?.[hit.index]
          return (
            <button
              key={`${hit.frame}-${i}`}
              type="button"
              disabled={!onSelect}
              title={onSelect ? t('hit.jumpOnTimeline') : undefined}
              onClick={() => onSelect?.(hit.frame, hit)}
              style={nth(i)}
              className={cn(hit.element, 'hud-top-hit', i === 0 && 'is-first')}
            >
              {char && <img src={portraitSrc(char)} alt="" />}
              <em>{i + 1}</em>
              <span>
                <DamageNumber hit={hit} />
                <strong>{hitAbility(hit, char)}</strong>
                <span className="hud-top-note">
                  {hit.shared ? t('analysis.shared') : names[hit.index]} · {secondsAt(hit).toFixed(2)}s
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function HitDetailRow({
  best = 0,
  hit,
  names,
  char,
  defaultOpen = false,
  onJumpToFrame = undefined,
}: {
  /** The hardest hit of the list, which the bar behind the row is measured against. */
  best?: number
  hit: any
  names: any
  char?: any
  defaultOpen?: boolean
  onJumpToFrame?: (frame: number, hit: any) => void
}) {
  const t = useT()
  const locale = getLocale()
  const [open, setOpen] = useState(defaultOpen)
  const [hovered, setHovered] = useState(false)
  const [flipUp, setFlipUp] = useState(false)

  const time = t('hit.timeSec', { sec: secondsAt(hit).toFixed(2) })
  const element = elementNames[hit.element] ? localizeElement(hit.element, locale) : t('analysis.other')
  const ability = hitAbility(hit, char)

  const buffCount = useMemo(() => countHitBuffs(hit), [hit])

  const c = hit.calc
  const mathRows = useMemo(() => {
    if (!open) return []
    const rows = []
    const add = (label, value, fmtFn = numeric.format) => {
      if (value != null) rows.push([label, fmtFn(value)])
    }
    add(t('hit.math.hitFrame'), hit.frame)
    add(t('hit.math.sourceFrame'), hit.sourceFrame)
    add(t('hit.math.target'), hit.target)
    if (hit.aura) {
      const { before, after, applied, attempted, triggers } = hit.aura
      add(t('hit.math.auraBefore'), auraText(before), String)
      if (hit.element !== 'physical' && attempted > 0) {
        add(t('hit.math.applied'), applied ? numeric.format(applied / 25) + 'U' : t('hit.math.icdFail'), String)
      }
      add(t('hit.math.auraAfter'), auraText(after), String)
      if (triggers.length) {
        add(
          t('hit.math.triggers'),
          `${names[hit.index]} · ${triggers.map(reactionName).join(t('timeline.scope.listSep'))}`,
          String,
        )
      }
    }
    if (!c) return rows
    add(t('hit.math.charLvl'), c.char_lvl)
    add(t('hit.math.targetLvl'), c.target_lvl)
    add(t('hit.math.em'), c.em)
    if (c.talent) {
      add(t('hit.math.talent'), c.talent, percent)
      add(
        c.use_def
          ? t('hit.math.def')
          : c.use_hp
            ? t('hit.math.hp')
            : c.use_em
              ? t('hit.math.emBase')
              : t('hit.math.atk'),
        c.total_scaling,
      )
    }
    if (c.flat_dmg) add(t('hit.math.flatDmg'), c.flat_dmg)
    add(hit.shared ? t('hit.math.weightedBaseDmg') : t('hit.math.baseDmg'), c.base_dmg)
    add(t('hit.math.cr'), c.cr, percent)
    add(t('hit.math.cd'), c.cd, percent)
    add(t('hit.math.ignoreDef'), c.ignore_def, percent)
    if (!(c.ignore_def >= 1)) add(t('hit.math.defAdj'), c.def_adj, percent)
    add(t('hit.math.defMod'), c.def_mod, factor)
    add(t('hit.math.res'), c.res, percent)
    add(t('hit.math.resMod'), c.res_mod, factor)
    if (c.amp_mult_total) {
      add(t('hit.math.reactMult'), c.react_mult, factor)
      add(t('hit.math.emBonus'), c.em_bonus, percent)
      add(t('hit.math.reactBonus'), c.react_bonus, percent)
      add(t('hit.math.ampTotal'), c.amp_mult_total, factor)
    }
    if (c.elevation_bonus) add(t('hit.math.elevation'), c.elevation_bonus, percent)
    if (c.damage_grp_mult !== 1) add(t('hit.math.grpMult'), c.damage_grp_mult, factor)
    add(t('hit.math.damage'), hit.damage)
    return rows
  }, [open, hit, names, c, t])

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(hit.element, 'hud-hit relative', hit.crit && 'is-crit')}
      style={{ '--power': best > 0 ? Math.sqrt(hit.damage / best) : 0 } as React.CSSProperties}
    >
      <CollapsibleTrigger
        onMouseEnter={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          setFlipUp(rect.bottom > window.innerHeight - 260)
          setHovered(true)
        }}
        onMouseLeave={() => setHovered(false)}
        onFocus={(e) => {
          if (e.target.matches(':focus-visible')) {
            const rect = e.currentTarget.getBoundingClientRect()
            setFlipUp(rect.bottom > window.innerHeight - 260)
            setHovered(true)
          }
        }}
        onBlur={() => setHovered(false)}
        className={cn(
          'grid w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-[0.8125rem]',
          'grid-cols-[3rem_minmax(0,1fr)_auto_auto_1.125rem] md:grid-cols-[3.75rem_9rem_minmax(0,1fr)_5rem_8.5rem_7.5rem_1.125rem]',
        )}
      >
        <time className="text-xs text-muted-foreground">{time}</time>
        <span className="hidden min-w-0 md:block">
          {char && !hit.shared ? <Who char={char} className="max-w-full" /> : names[hit.index]}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-foreground/85">
          {char && <Avatar char={char} className="size-7 shrink-0 text-xs md:!hidden" />}
          <span className="truncate">{ability}</span>
        </span>
        <span
          className={cn(
            hit.element,
            'inline-flex items-center gap-1 whitespace-nowrap text-xs text-[var(--tone,var(--muted-foreground))]',
          )}
        >
          <ElementIcon element={hit.element} className="size-3" />
          <span className="max-md:sr-only">{element}</span>
        </span>
        <span className="hidden min-w-0 md:block">
          {hit.reaction ? (
            <ReactionTag element={hit.element}>{reactionName(hit.reaction)}</ReactionTag>
          ) : (
            <span className="text-muted-foreground/50">—</span>
          )}
        </span>
        <span className="flex items-center justify-end gap-1.5">
          {hit.shared && <span className="text-[0.6875rem] font-medium text-primary">{t('hit.sharedBadge')}</span>}
          <DamageNumber hit={hit} />
        </span>
        <ChevronDown
          className={cn(
            'size-4 justify-self-center text-muted-foreground transition-transform duration-150',
            open && 'rotate-180 text-primary',
          )}
        />
      </CollapsibleTrigger>

      {hovered && !open && (
        <div
          role="tooltip"
          className={cn(
            'pointer-events-none absolute right-4 z-40 max-h-60 w-[min(26.875rem,92vw)] overflow-hidden rounded-xl border border-border bg-card p-3 shadow-xl animate-in fade-in-0 zoom-in-95 duration-150',
            flipUp ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
        >
          <FormulaPreviewLine hit={hit} names={names} />
          <HitBonusSummary hit={hit} names={names} />
        </div>
      )}

      <CollapsibleContent className="space-y-3 bg-muted/45 px-3 py-3">
        {onJumpToFrame && (
          <div className="flex justify-end">
            <Button variant="outline" size="xs" onClick={() => onJumpToFrame(hit.frame, hit)} className="text-primary">
              <Crosshair className="size-3.5" />
              {hit.damage > 0 ? t('hit.jumpOnTimeline') : t('hit.jumpZero')} ({secondsAt(hit).toFixed(2)}s ·{' '}
              {t('analysis.atFrame', { frame: hit.frame })})
            </Button>
          </div>
        )}
        <FormulaPanel hit={hit} names={names} />

        <Collapsible>
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs font-medium text-primary hover:underline [&[data-state=open]>svg]:rotate-180">
            <ChevronDown className="size-3.5 transition-transform duration-150" />
            {t('hit.evidenceToggle')}
            {buffCount > 0 && (
              <span className="font-normal text-muted-foreground">
                {t('hit.evidenceBuffCount', { count: buffCount })}
              </span>
            )}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <HitEvidencePanel hit={hit} names={names} mathRows={mathRows} />
          </CollapsibleContent>
        </Collapsible>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HitListView({ sample, names, chars, onJumpToFrame }) {
  const t = useT()
  const [actor, setActor] = useState('')
  const [reaction, setReaction] = useState('')
  const [skillQuery, setSkillQuery] = useState('')
  const [critFilter, setCritFilter] = useState('')
  const [targetFilter, setTargetFilter] = useState('')
  const [sortBy, setSortBy] = useState('time') // 'time' | 'damage'
  const [fromStr, setFromStr] = useState('')
  const [toStr, setToStr] = useState('')
  const [includeZero, setIncludeZero] = useState(false)
  const [limit, setLimit] = useState(60)

  const hits = sample?.hits ?? []

  const reactionOptions = useMemo<[string, string][]>(() => {
    const ids = [...new Set<string>(hits.map((h: any) => h.reaction).filter(Boolean))]
    return ids.map((id) => [id, reactionName(id)])
  }, [hits])

  const targetOptions = useMemo(
    () =>
      [...new Set<number>(hits.map((h: any) => h.target).filter((t: any): t is number => t != null))].sort(
        (a, b) => a - b,
      ),
    [hits],
  )

  // Only when the tab opens: the rows must hold still while a search is typed.
  const intro = useIntro()
  const filtered = useMemo(() => {
    const lo = fromStr === '' ? 0 : Number(fromStr) || 0
    const hi = toStr === '' ? Infinity : Number(toStr)
    const q = skillQuery.trim().toLowerCase()
    const list = hits.filter((h) => {
      if (!includeZero && !(h.damage > 0)) return false
      if (actor && h.index !== Number(actor)) return false
      if (reaction && (h.reaction || 'none') !== reaction) return false
      if (critFilter === 'crit' && !h.crit) return false
      if (critFilter === 'noncrit' && h.crit) return false
      if (targetFilter && h.target !== Number(targetFilter)) return false
      const sec = secondsAt(h)
      if (sec < lo || sec > hi) return false
      if (q) {
        const title = reactions[h.ability] || abilityName(chars?.[h.index]?.id, h.ability, h.tag)
        const haystack = `${title} ${h.ability ?? ''} ${names[h.index] ?? ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    if (sortBy === 'damage') {
      return [...list].sort((a, b) => b.damage - a.damage || a.frame - b.frame)
    }
    return list
  }, [hits, actor, reaction, skillQuery, critFilter, targetFilter, sortBy, fromStr, toStr, includeZero, chars, names])

  if (!hits.length) {
    return <p className="text-sm text-muted-foreground">{t('hit.empty')}</p>
  }

  const loVal = fromStr === '' ? 0 : Number(fromStr) || 0
  const hiVal = toStr === '' ? Infinity : Number(toStr)
  const totalDamage = filtered.reduce((sum, h) => sum + h.damage, 0)
  const shown = filtered.slice(0, limit)
  const best = hits.reduce((max, h) => Math.max(max, h.damage), 0)

  function handleReset() {
    setActor('')
    setReaction('')
    setSkillQuery('')
    setCritFilter('')
    setTargetFilter('')
    setSortBy('time')
    setFromStr('')
    setToStr('')
    setIncludeZero(false)
    setLimit(60)
  }

  return (
    <section className="space-y-4">
      <TopHits hits={hits} chars={chars} names={names} onSelect={onJumpToFrame} />
      <PartyFilter
        chars={chars}
        value={actor}
        label={t('hit.filter.actor')}
        onChange={(v) => {
          setActor(v)
          setLimit(60)
        }}
      />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-9 items-end">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="hit-skill-q">{t('hit.filter.search')}</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="hit-skill-q"
              type="search"
              placeholder={t('hit.filter.searchPlaceholder')}
              value={skillQuery}
              onChange={(e) => {
                setSkillQuery(e.target.value)
                setLimit(60)
              }}
              className="h-9 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label>{t('hit.filter.reaction')}</Label>
          <Select
            value={reaction}
            onValueChange={(v) => {
              setReaction(v)
              setLimit(60)
            }}
          >
            <SelectTrigger aria-label={t('hit.filter.reaction')}>
              <SelectValue placeholder={t('hit.filter.allReactions')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('hit.filter.allReactions')}</SelectItem>
              <SelectItem value="none">{t('hit.filter.noReaction')}</SelectItem>
              {reactionOptions.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>{t('hit.filter.crit')}</Label>
          <Select
            value={critFilter}
            onValueChange={(v) => {
              setCritFilter(v)
              setLimit(60)
            }}
          >
            <SelectTrigger aria-label={t('hit.filter.crit')}>
              <SelectValue placeholder={t('hit.filter.allHits')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('hit.filter.allHits')}</SelectItem>
              <SelectItem value="crit">{t('hit.filter.critOnly')}</SelectItem>
              <SelectItem value="noncrit">{t('hit.filter.nonCritOnly')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>{t('hit.filter.sort')}</Label>
          <Select
            value={sortBy}
            onValueChange={(v) => {
              setSortBy(v)
              setLimit(60)
            }}
          >
            <SelectTrigger aria-label={t('hit.filter.sort')}>
              <ArrowDownWideNarrow className="size-3.5 text-primary shrink-0" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="time">{t('hit.filter.sortTime')}</SelectItem>
              <SelectItem value="damage">{t('hit.filter.sortDamage')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {targetOptions.length > 1 && (
          <div className="space-y-1">
            <Label>{t('hit.filter.target')}</Label>
            <Select
              value={targetFilter}
              onValueChange={(v) => {
                setTargetFilter(v)
                setLimit(60)
              }}
            >
              <SelectTrigger aria-label={t('hit.filter.targetAria')}>
                <SelectValue placeholder={t('analysis.allTargets')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t('analysis.allTargets')}</SelectItem>
                {targetOptions.map((tId) => (
                  <SelectItem key={tId} value={String(tId)}>
                    {t('analysis.target', { id: tId })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="hit-from">{t('hit.filter.from')}</Label>
          <Input
            id="hit-from"
            type="number"
            min={0}
            step="any"
            placeholder="0"
            value={fromStr}
            onChange={(e) => {
              setFromStr(e.target.value)
              setLimit(60)
            }}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="hit-to">{t('hit.filter.to')}</Label>
          <Input
            id="hit-to"
            type="number"
            min={0}
            step="any"
            placeholder={t('hit.filter.toPlaceholder')}
            value={toStr}
            onChange={(e) => {
              setToStr(e.target.value)
              setLimit(60)
            }}
          />
        </div>

        <label className="flex h-9 cursor-pointer items-center gap-2 text-xs text-foreground/85 select-none">
          <Checkbox
            aria-label={t('hit.filter.includeZero')}
            checked={includeZero}
            onCheckedChange={(v) => {
              setIncludeZero(Boolean(v))
              setLimit(60)
            }}
          />
          {t('hit.filter.includeZero')}
        </label>

        <Button variant="ghost" size="sm" onClick={handleReset} className="h-9 justify-self-start text-primary">
          <RotateCcw className="size-3.5" />
          {t('analysis.reset')}
        </Button>
      </div>

      <div className="text-[0.8125rem] font-semibold text-muted-foreground" aria-live="polite">
        {loVal > hiVal
          ? t('hit.rangeError')
          : filtered.length
            ? t('hit.summary', {
                count: filtered.length,
                damage: Math.round(totalDamage).toLocaleString('zh-CN'),
              })
            : t('hit.noMatch')}
      </div>

      <div className="hud-sheet">
        <div className="hidden md:grid grid-cols-[3.75rem_9rem_minmax(0,1fr)_5rem_8.5rem_7.5rem_1.125rem] gap-2.5 hud-sheet-head">
          <span>{t('hit.col.time')}</span>
          <span>{t('hit.col.char')}</span>
          <span>{t('hit.col.source')}</span>
          <span>{t('hit.col.element')}</span>
          <span>{t('hit.col.reaction')}</span>
          <span className="text-right">{t('hit.col.damage')}</span>
          <span />
        </div>
        <div className={cn('hud-log', intro && 'mo-cascade')}>
          {shown.map((hit, i) => (
            <HitDetailRow
              key={`${hit.frame}-${hit.index}-${hit.target}-${i}`}
              hit={hit}
              best={best}
              names={names}
              char={chars?.[hit.index]}
              onJumpToFrame={onJumpToFrame}
            />
          ))}
        </div>
      </div>

      {filtered.length > limit && (
        <Button variant="outline" className="w-full text-primary" onClick={() => setLimit((n) => n + 60)}>
          {t('hit.more', { count: filtered.length - limit })}
        </Button>
      )}
    </section>
  )
}
