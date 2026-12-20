import React, { useMemo, useState } from 'react'
import { ArrowDownWideNarrow, ChevronDown, Crosshair, RotateCcw, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { abilityName } from '@public/ability-names.ts'
import { auraText } from '@public/aura-log.ts'
import { bonusHtml } from '@public/bonuses.ts'
import { elementNames, reactions } from '@public/ui.ts'
import { FormulaPanel, FormulaPreviewLine } from './FormulaPanel'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const attackTypes = ['', '普攻', '重击', '下落攻击', '战技', '长按战技', '爆发', '圣遗物', '武器']
const secondsAt = hit => Number((hit.frame / 60).toFixed(2))
const percent = n => numeric.format(n * 100) + '%'
const factor = n => '×' + Number(n.toFixed(4))
const reactionName = r => reactions[r] || (r ? '其他反应' : '—')

export function HitDetailRow({
  hit,
  names,
  charId,
  extended = false,
  defaultOpen = false,
  onJumpToFrame = undefined,
}: {
  hit: any
  names: any
  charId?: any
  extended?: boolean
  defaultOpen?: boolean
  onJumpToFrame?: (frame: number) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [hovered, setHovered] = useState(false)
  const [flipUp, setFlipUp] = useState(false)

  const time = secondsAt(hit).toFixed(2) + '秒'
  const element = elementNames[hit.element] || '其他'
  const type = attackTypes[hit.tag]
  const title = reactions[hit.ability] || abilityName(charId, hit.ability, hit.tag, extended)
  const ability =
    type && !title.startsWith(type) && title !== '元素' + type ? `${type} · ${title}` : title

  const previewMarkup = useMemo(() => (hovered && !open ? bonusHtml(hit, names) : ''), [hovered, open, hit, names])
  const detailBonusMarkup = useMemo(() => (open ? bonusHtml(hit, names) : ''), [open, hit, names])

  const c = hit.calc
  const mathRows = useMemo(() => {
    if (!open) return []
    const rows = []
    const add = (label, value, fmtFn = numeric.format) => {
      if (value != null) rows.push([label, fmtFn(value)])
    }
    add('命中帧', hit.frame)
    add('来源帧', hit.sourceFrame)
    add('目标编号', hit.target)
    if (hit.aura) {
      const { before, after, applied, attempted, triggers } = hit.aura
      add('处理前元素底', auraText(before), String)
      if (hit.element !== 'physical' && attempted > 0) {
        add('本击附着量', applied ? numeric.format(applied / 25) + 'U' : '未通过附着冷却', String)
      }
      add('处理后元素底', auraText(after), String)
      if (triggers.length) {
        add('本击触发', `${names[hit.index]} · ${triggers.map(reactionName).join('、')}`, String)
      }
    }
    if (!c) return rows
    add('角色等级', c.char_lvl)
    add('目标等级', c.target_lvl)
    add('元素精通', c.em)
    if (c.talent) {
      add('技能倍率', c.talent, percent)
      add(c.use_def ? '防御力' : c.use_hp ? '生命上限' : c.use_em ? '精通基数' : '攻击力', c.total_scaling)
    }
    if (c.flat_dmg) add('附加基础伤害', c.flat_dmg)
    add(hit.shared ? '加权基础伤害' : '基础伤害', c.base_dmg)
    add('暴击率', c.cr, percent)
    add('暴击伤害', c.cd, percent)
    add('无视防御', c.ignore_def, percent)
    if (!(c.ignore_def >= 1)) add('防御修正', c.def_adj, percent)
    add('防御区系数', c.def_mod, factor)
    add('实际抗性', c.res, percent)
    add('抗性区系数', c.res_mod, factor)
    if (c.amp_mult_total) {
      add('基础反应倍率', c.react_mult, factor)
      add('精通增幅', c.em_bonus, percent)
      add('额外反应加成', c.react_bonus, percent)
      add('总增幅倍率', c.amp_mult_total, factor)
    }
    if (c.elevation_bonus) add('提升加成', c.elevation_bonus, percent)
    if (c.damage_grp_mult !== 1) add('伤害组系数', c.damage_grp_mult, factor)
    add('本次伤害', hit.damage)
    return rows
  }, [open, hit, names, c])

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="relative border-b border-[#e7edf1] transition-colors"
    >
      <CollapsibleTrigger
        onMouseEnter={e => {
          const rect = e.currentTarget.getBoundingClientRect()
          setFlipUp(rect.bottom > window.innerHeight - 260)
          setHovered(true)
        }}
        onMouseLeave={() => setHovered(false)}
        onFocus={e => {
          if (e.target.matches(':focus-visible')) {
            const rect = e.currentTarget.getBoundingClientRect()
            setFlipUp(rect.bottom > window.innerHeight - 260)
            setHovered(true)
          }
        }}
        onBlur={() => setHovered(false)}
        className={cn(
          'grid w-full cursor-pointer items-center gap-2.5 px-3 py-3 text-left text-[13px] transition-colors',
          'grid-cols-[64px_minmax(0,1fr)_36px_auto_18px] md:grid-cols-[72px_84px_minmax(0,1fr)_36px_72px_110px_18px]',
          'hover:bg-[#f1f9f8]',
          open && 'bg-[#f1f9f8]'
        )}
      >
        <time className="text-xs text-[#526c7e]">{time}</time>
        <span className="hidden md:inline truncate font-medium text-foreground">{names[hit.index]}</span>
        <span className="min-w-0 truncate text-xs text-[#526c7e]">
          <span className="mr-1.5 font-medium text-foreground md:hidden">{names[hit.index]} ·</span>
          {ability}
        </span>
        <span className="text-xs text-muted-foreground">{element}</span>
        <span className="hidden md:inline text-xs text-primary">{reactionName(hit.reaction)}</span>
        <strong className="text-right font-semibold text-foreground">
          {hit.shared && <span className="mr-1.5 text-[11px] font-medium text-primary">共算</span>}
          {hit.crit && <span className="mr-1.5 text-[11px] font-medium text-[#ac5818]">暴击</span>}
          {Math.round(hit.damage).toLocaleString('zh-CN')}
        </strong>
        <ChevronDown
          className={cn(
            'size-4 justify-self-center text-muted-foreground transition-transform duration-150',
            open && 'rotate-180 text-primary'
          )}
        />
      </CollapsibleTrigger>

      {hovered && !open && (
        <div
          role="tooltip"
          className={cn(
            'pointer-events-none absolute right-4 z-40 max-h-60 w-[min(430px,92vw)] overflow-hidden rounded-xl border border-border bg-card p-3 shadow-xl animate-in fade-in-0 zoom-in-95 duration-150',
            flipUp ? 'bottom-full mb-1' : 'top-full mt-1'
          )}
        >
          <FormulaPreviewLine hit={hit} names={names} />
          <div dangerouslySetInnerHTML={{ __html: previewMarkup }} />
        </div>
      )}

      <CollapsibleContent className="space-y-3 bg-[#f8fbfc] px-3 py-3">
        {onJumpToFrame && (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="xs"
              onClick={() => onJumpToFrame(hit.frame)}
              className="text-primary"
            >
              <Crosshair className="size-3.5" />
              在输出时间轴定位 ({secondsAt(hit).toFixed(2)}s · 第 {hit.frame} 帧)
            </Button>
          </div>
        )}
        <FormulaPanel hit={hit} names={names} />

        <Collapsible>
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs font-medium text-primary hover:underline">
            <ChevronDown className="size-3.5" />
            命中时的增益、属性与元素附着
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2 space-y-3 rounded-xl border border-border/70 bg-white p-3">
            <div dangerouslySetInnerHTML={{ __html: detailBonusMarkup }} />
            {hit.shared && (
              <div className="space-y-1.5 border-t border-border/60 pt-2 text-xs">
                {!hit.contributors?.length ? (
                  <p className="text-muted-foreground">
                    这次反应按多人的贡献结算，日志不足以核实各自的数值。
                  </p>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      伤害记在{names[hit.index]}名下。各自判定暴击，按下列权重合计后再计算抗性。
                    </p>
                    {hit.contributors.map((p, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-1 border-b border-border/60 py-1.5 sm:grid-cols-[minmax(110px,auto)_1fr_auto] sm:items-center"
                      >
                        <strong>
                          {names[p.index]}
                          {p.level ? ` ${p.level} 级` : ''}
                        </strong>
                        <span className="text-muted-foreground">
                          {`精通 ${numeric.format(p.em)} · 暴击率 ${percent(p.cr)} · 暴伤 ${percent(p.cd)}`}
                        </span>
                        <b className="text-primary">
                          {(p.crit ? '暴击 ' : '') + numeric.format(p.damage) + ' × ' + percent(p.mult)}
                        </b>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
              {mathRows.map(([k, v]) => (
                <div key={k} className="rounded-lg bg-muted/60 px-2.5 py-2">
                  <dt className="text-[11px] text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 text-xs font-semibold text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </CollapsibleContent>
        </Collapsible>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HitListView({ sample, names, chars, extended = false, onJumpToFrame }) {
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

  const reactionOptions = useMemo(() => {
    const ids = [...new Set(hits.map(h => h.reaction).filter(Boolean))]
    return ids.map(id => [id, reactionName(id)])
  }, [hits])

  const targetOptions = useMemo(
    () => [...new Set<number>(hits.map((h: any) => h.target).filter((t: any): t is number => t != null))].sort((a, b) => a - b),
    [hits]
  )

  const filtered = useMemo(() => {
    const lo = fromStr === '' ? 0 : Number(fromStr) || 0
    const hi = toStr === '' ? Infinity : Number(toStr)
    const q = skillQuery.trim().toLowerCase()
    const list = hits.filter(h => {
      if (!includeZero && !(h.damage > 0)) return false
      if (actor && h.index !== Number(actor)) return false
      if (reaction && (h.reaction || 'none') !== reaction) return false
      if (critFilter === 'crit' && !h.crit) return false
      if (critFilter === 'noncrit' && h.crit) return false
      if (targetFilter && h.target !== Number(targetFilter)) return false
      const sec = secondsAt(h)
      if (sec < lo || sec > hi) return false
      if (q) {
        const title = reactions[h.ability] || abilityName(chars?.[h.index]?.id, h.ability, h.tag, extended)
        const haystack = `${title} ${h.ability ?? ''} ${names[h.index] ?? ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    if (sortBy === 'damage') {
      return [...list].sort((a, b) => b.damage - a.damage || a.frame - b.frame)
    }
    return list
  }, [hits, actor, reaction, skillQuery, critFilter, targetFilter, sortBy, fromStr, toStr, includeZero, chars, extended, names])

  if (!hits.length) {
    return <p className="text-sm text-muted-foreground">本轮没有命中记录。</p>
  }

  const loVal = fromStr === '' ? 0 : Number(fromStr) || 0
  const hiVal = toStr === '' ? Infinity : Number(toStr)
  const totalDamage = filtered.reduce((sum, h) => sum + h.damage, 0)
  const shown = filtered.slice(0, limit)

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
      <p className="text-xs text-muted-foreground">
        单轮样本 · 悬停预览本击算式与增益，点击展开代入过程、复算差值，或直接跳至时间轴对应帧。
      </p>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6 items-end">
        <div className="col-span-2 space-y-1">
          <Label htmlFor="hit-skill-q">搜索技能名</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="hit-skill-q"
              type="search"
              placeholder="如 坠日斩、超绽放、裁灭…"
              value={skillQuery}
              onChange={e => { setSkillQuery(e.target.value); setLimit(60) }}
              className="h-9 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label>伤害归属</Label>
          <Select value={actor} onValueChange={v => { setActor(v); setLimit(60) }}>
            <SelectTrigger aria-label="伤害归属">
              <SelectValue placeholder="全部角色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部角色</SelectItem>
              {names.map((name, i) => (
                <SelectItem key={i} value={String(i)}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>伤害反应</Label>
          <Select value={reaction} onValueChange={v => { setReaction(v); setLimit(60) }}>
            <SelectTrigger aria-label="伤害反应">
              <SelectValue placeholder="全部反应" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部反应</SelectItem>
              <SelectItem value="none">无标记</SelectItem>
              {reactionOptions.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>暴击筛选</Label>
          <Select value={critFilter} onValueChange={v => { setCritFilter(v); setLimit(60) }}>
            <SelectTrigger aria-label="暴击筛选">
              <SelectValue placeholder="全部命中" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部命中</SelectItem>
              <SelectItem value="crit">仅暴击</SelectItem>
              <SelectItem value="noncrit">仅未暴击</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>排序方式</Label>
          <Select value={sortBy} onValueChange={v => { setSortBy(v); setLimit(60) }}>
            <SelectTrigger aria-label="排序方式">
              <ArrowDownWideNarrow className="size-3.5 text-primary shrink-0" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="time">按时间先后</SelectItem>
              <SelectItem value="damage">按伤害降序</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {targetOptions.length > 1 && (
          <div className="space-y-1">
            <Label>目标</Label>
            <Select value={targetFilter} onValueChange={v => { setTargetFilter(v); setLimit(60) }}>
              <SelectTrigger aria-label="按目标筛选">
                <SelectValue placeholder="全部目标" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">全部目标</SelectItem>
                {targetOptions.map(t => (
                  <SelectItem key={t} value={String(t)}>
                    目标 {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="hit-from">起始秒数</Label>
          <Input
            id="hit-from"
            type="number"
            min={0}
            step="any"
            placeholder="0"
            value={fromStr}
            onChange={e => { setFromStr(e.target.value); setLimit(60) }}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="hit-to">结束秒数</Label>
          <Input
            id="hit-to"
            type="number"
            min={0}
            step="any"
            placeholder="不限"
            value={toStr}
            onChange={e => { setToStr(e.target.value); setLimit(60) }}
          />
        </div>

        <label className="flex h-9 cursor-pointer items-center gap-2 text-xs text-foreground/85 select-none">
          <Checkbox
            aria-label="含零伤害"
            checked={includeZero}
            onCheckedChange={v => { setIncludeZero(Boolean(v)); setLimit(60) }}
          />
          含零伤害
        </label>

        <Button variant="outline" size="sm" onClick={handleReset} className="h-9 text-primary">
          <RotateCcw className="size-3.5" />
          重置
        </Button>
      </div>

      <div className="text-sm font-semibold text-primary" aria-live="polite">
        {loVal > hiVal
          ? '结束秒数需大于或等于起始秒数'
          : filtered.length
            ? `${filtered.length} 条记录 · 合计 ${Math.round(totalDamage).toLocaleString('zh-CN')} 伤害`
            : '没有符合条件的记录'}
      </div>

      <div className="rounded-xl border border-border bg-white overflow-visible">
        <div className="hidden md:grid grid-cols-[72px_84px_minmax(0,1fr)_36px_72px_110px_18px] gap-2.5 rounded-t-xl bg-muted/80 px-3 py-2 text-xs font-medium text-muted-foreground">
          <span>时间</span>
          <span>角色</span>
          <span>伤害来源</span>
          <span>属性</span>
          <span>反应</span>
          <span className="text-right">伤害</span>
          <span />
        </div>
        <div>
          {shown.map((hit, i) => (
            <HitDetailRow
              key={`${hit.frame}-${hit.index}-${hit.target}-${i}`}
              hit={hit}
              names={names}
              charId={chars?.[hit.index]?.id}
              extended={extended}
              onJumpToFrame={onJumpToFrame}
            />
          ))}
        </div>
      </div>

      {filtered.length > limit && (
        <Button
          variant="outline"
          className="w-full text-primary"
          onClick={() => setLimit(n => n + 60)}
        >
          展开更多 · 还剩 {filtered.length - limit} 条
        </Button>
      )}
    </section>
  )
}
