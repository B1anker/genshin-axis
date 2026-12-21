import React, { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { abilityName } from '@public/ability-names.ts'
import { auraChanged, auraText } from '@public/aura-log.ts'
import { elementNames, fmt, reactions } from '@public/ui.ts'

const reactionLabel = (k) => reactions[k] ?? '其他反应'
const units = (value) => (value > 0 && value < 0.025 ? '<0.001U' : +(value / 25).toFixed(3) + 'U')
const factor = (n) => '×' + Number(n.toFixed(3))
const bike = new Map([
  ['Flamestrider Charged Attack (Cyclic)', '循环重击'],
  ['Flamestrider Charged Attack (Final)', '终结重击'],
  ['Flamestrider Sprint', '摩托冲刺'],
])

function applicationText(hit) {
  const { aura, element } = hit
  if (!Object.hasOwn(elementNames, element) || element === 'physical') return '无元素附着'
  if (!aura) return '附着未记录'
  if (!(aura.attempted > 0)) return '无附着量'
  if (aura.applied === 0) return '附着冷却 · ' + units(aura.attempted) + ' → 0U'
  const initial = aura.attempted === aura.applied ? '' : units(aura.attempted) + ' → '
  return '施加 ' + initial + units(aura.applied)
}

function classifyHits(hits: any[], chars: any[], actions: any[]) {
  const previous = new Map()
  const combos = new Map()
  const dashes = actions.filter((a) => a.action === 'dash' && chars[a.index]?.id === 'mavuika')
  return hits.map((hit) => {
    const kind = chars[hit.index]?.id === 'mavuika' ? bike.get(hit.ability) : null
    const combo = hit.aura?.combo
    const chain = hit.aura?.triggers ?? []
    const keys = new Set<string>(chain)
    if (hit.reaction) keys.add(hit.reaction)
    const info: Record<string, any> = { hit, kind, keys, chain }
    if (!kind) return info
    if (Number.isInteger(combo)) {
      if (!combos.has(combo)) combos.set(combo, combos.size + 1)
      info.series = combos.get(combo)
    }
    const prev = previous.get(hit.target)
    if (kind === '循环重击') {
      if (prev) {
        info.gap = hit.frame - prev.frame
        info.scope =
          info.series == null || prev.aura?.combo == null ? '相隔' : prev.aura.combo === combo ? '同段' : '跨段'
        info.dash = dashes.some((a) => a.frame >= prev.frame && a.frame < hit.frame)
      }
      previous.set(hit.target, hit)
    } else if (kind === '终结重击' && prev && Number.isInteger(combo) && prev.aura?.combo === combo) {
      info.scope = '距同段末次循环'
      info.gap = hit.frame - prev.frame
    }
    return info
  })
}

export function AuraLogView({ hits, chars, totalFrames, onJump, actions = [] }) {
  const [target, setTarget] = useState('')
  const [actor, setActor] = useState('')
  const [reaction, setReaction] = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [onlyBike, setOnlyBike] = useState(false)
  const [limit, setLimit] = useState(36)

  const rows = useMemo(
    () =>
      classifyHits(
        hits.filter((h) => h.frame >= 0 && h.frame < totalFrames),
        chars,
        actions,
      ),
    [hits, chars, totalFrames, actions],
  )

  const targets = useMemo(() => [...new Set(rows.map((r) => r.hit.target))].sort((a, b) => a - b), [rows])
  const reactionNames = useMemo(() => [...new Set(rows.flatMap((r) => [...r.keys]))], [rows])
  const hasBike = useMemo(() => rows.some((r) => r.kind), [rows])

  const filtered = useMemo(
    () =>
      rows.filter(
        ({ hit, kind, keys }) =>
          (!target || hit.target === Number(target)) &&
          (!actor ||
            (hit.shared ? hit.contributors?.some((c) => c.index === Number(actor)) : hit.index === Number(actor))) &&
          (!reaction || (reaction === 'none' ? !keys.size && !hit.aura?.reacted : keys.has(reaction))) &&
          (!onlyChanged || auraChanged(hit)) &&
          (!onlyBike || kind),
      ),
    [rows, target, actor, reaction, onlyChanged, onlyBike],
  )

  const sunfellHits = useMemo(
    () => filtered.map((r) => r.hit).filter((h) => chars[h.index]?.id === 'mavuika' && h.ability === 'Sunfell Slice'),
    [filtered, chars],
  )

  const meltSummary = useMemo(() => {
    const groups = new Map()
    for (const { hit: h } of filtered) {
      if (h.reaction !== 'melt') continue
      const base = h.calc?.react_mult
      const key = [h.index, h.element, base].join('/')
      if (!groups.has(key)) {
        groups.set(key, {
          actor: chars[h.index]?.name,
          element: h.element,
          base,
          hits: 0,
          damage: 0,
          amps: [],
        })
      }
      const g = groups.get(key)
      g.hits++
      g.damage += h.damage
      if (h.calc?.amp_mult_total > 0) g.amps.push(h.calc.amp_mult_total)
    }
    return [...groups.values()]
  }, [filtered, chars])

  const bikeSummary = useMemo(() => {
    const byTarget = new Map()
    for (const r of filtered) {
      if (!r.kind) continue
      const id = r.hit.target
      if (!byTarget.has(id)) byTarget.set(id, [])
      byTarget.get(id).push(r)
    }
    return [...byTarget.entries()].map(([id, items]) => {
      const count = (kind) => items.filter((r) => r.kind === kind)
      const spins = count('循环重击')
      const gaps = new Map()
      for (const r of spins) if (r.scope === '同段') gaps.set(r.gap, (gaps.get(r.gap) ?? 0) + 1)
      return {
        id,
        spins: spins.length,
        melts: spins.filter((r) => r.hit.reaction === 'melt').length,
        finals: count('终结重击').length,
        sprints: count('摩托冲刺').length,
        gaps: [...gaps],
      }
    })
  }, [filtered])

  if (!rows.length) {
    return <div className="text-xs text-[#536c7b]">本轮没有命中记录。</div>
  }

  function reset() {
    setTarget('')
    setActor('')
    setReaction('')
    setOnlyChanged(false)
    setOnlyBike(false)
    setLimit(36)
  }

  const hint = onlyChanged
    ? '显示挂底、清底和元素种类变化。自然衰减请看时间轴。'
    : '25 点耐久为 1U，施加量与命中后残留量分别显示。'

  return (
    <div className="space-y-3 text-[13px]">
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[115px] max-w-[184px] flex-1 space-y-1">
          <Label>目标</Label>
          <Select
            value={target}
            onValueChange={(v) => {
              setTarget(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label="目标">
              <SelectValue placeholder="全部目标" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部目标</SelectItem>
              {targets.map((i) => (
                <SelectItem key={i} value={String(i)}>
                  目标 {i}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-[115px] max-w-[184px] flex-1 space-y-1">
          <Label>命中角色</Label>
          <Select
            value={actor}
            onValueChange={(v) => {
              setActor(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label="命中角色">
              <SelectValue placeholder="全部角色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部角色</SelectItem>
              {chars.map((c, i) => (
                <SelectItem key={i} value={String(i)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-[115px] max-w-[184px] flex-1 space-y-1">
          <Label>反应类型</Label>
          <Select
            value={reaction}
            onValueChange={(v) => {
              setReaction(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label="反应类型">
              <SelectValue placeholder="全部反应" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部反应</SelectItem>
              {reactionNames.map((k) => (
                <SelectItem key={k} value={k}>
                  {reactionLabel(k)}
                </SelectItem>
              ))}
              <SelectItem value="none">无反应记录</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <label
          title="只保留新增、清除或改变元素底的命中。单纯改变残留量不计入。"
          className="flex h-8 cursor-pointer items-center gap-1.5 text-xs text-foreground/85 select-none"
        >
          <Checkbox
            aria-label="仅看换底"
            checked={onlyChanged}
            onCheckedChange={(v) => {
              setOnlyChanged(Boolean(v))
              setLimit(36)
            }}
          />
          仅看换底
        </label>

        {hasBike && (
          <label className="flex h-8 cursor-pointer items-center gap-1.5 text-xs text-foreground/85 select-none">
            <Checkbox
              aria-label="只看摩托"
              checked={onlyBike}
              onCheckedChange={(v) => {
                setOnlyBike(Boolean(v))
                setLimit(36)
              }}
            />
            只看摩托
          </label>
        )}

        <Button variant="outline" size="sm" onClick={reset} className="text-primary">
          <RotateCcw className="size-3.5" />
          重置
        </Button>
      </div>

      {sunfellHits.length > 0 && (
        <div className="rounded-xl bg-muted px-3.5 py-2.5 space-y-1">
          <strong className="block text-[13px]">
            玛薇卡 · 爆发首击融化 {sunfellHits.filter((h) => h.reaction === 'melt').length} / {sunfellHits.length}
          </strong>
          {sunfellHits.map((h, i) => {
            const melted = h.reaction === 'melt'
            const tag = melted ? '融化' : h.reaction ? reactionLabel(h.reaction) : '未融化'
            return (
              <button
                key={i}
                type="button"
                title={`定位坠日斩 · 第 ${h.frame} 帧`}
                onClick={() => onJump(h.frame, h)}
                className="group grid w-full cursor-pointer grid-cols-[120px_1fr_auto] items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-white"
              >
                <span className="text-primary group-hover:underline">
                  {(h.frame / 60).toFixed(2)}s · 目标 {h.target}
                </span>
                <span className="text-muted-foreground">命中前 {auraText(h.aura?.before)}</span>
                <b className={melted ? 'text-primary' : 'text-[#9b501d]'}>
                  {tag} · {fmt(h.damage)}
                </b>
              </button>
            )
          })}
        </div>
      )}

      {meltSummary.length > 0 && (
        <div className="rounded-xl bg-[#f0f8f7] px-3.5 py-2.5 space-y-1 text-xs">
          <strong className="block text-[13px]">融化触发者</strong>
          {meltSummary.map((g, i) => {
            const factors = []
            if (g.base > 0) factors.push('基础 ' + factor(g.base))
            if (g.amps.length === g.hits) {
              const lo = factor(Math.min(...g.amps))
              const hi = factor(Math.max(...g.amps))
              factors.push('实际 ' + lo + (hi === lo ? '' : ' – ' + hi))
            }
            return (
              <div
                key={i}
                className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_1fr_auto] items-baseline gap-2 py-0.5"
              >
                <b>
                  {g.actor} · {elementNames[g.element] ?? '其他元素'}触发 {g.hits} 次
                </b>
                <span className="text-muted-foreground">{factors.join('　') || '倍率未记录'}</span>
                <b className="text-right text-primary">{fmt(g.damage)} 伤害</b>
              </div>
            )
          })}
          <div className="text-[#536c7b]">合计触发融化的整次命中伤害，包含基础伤害与暴击。</div>
        </div>
      )}

      {bikeSummary.length > 0 && (
        <div className="rounded-xl bg-muted px-3.5 py-2.5 space-y-1 text-xs">
          <strong className="block text-[13px]">玛薇卡 · 摩托命中</strong>
          {bikeSummary.map((b) => (
            <div key={b.id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-0.5">
              <b>目标 {b.id}</b>
              <span>
                循环 {b.spins} 击（融化 {b.melts}） · 终结 {b.finals} 击 · 冲刺 {b.sprints} 击
              </span>
              {b.gaps.length > 0 && (
                <span className="text-muted-foreground">
                  同段间隔 {b.gaps.map(([f, n]) => `${f} 帧 × ${n}`).join('、')}
                </span>
              )}
            </div>
          ))}
          <div className="text-[#536c7b]">
            转一圈约 45 帧（0.75
            秒）。间隔按同目标同段循环命中的实际帧差计算，终结、冲刺、跨段另列。引擎未给循环重击设置自身卡肉时长。
          </div>
        </div>
      )}

      <div className="text-xs leading-relaxed text-[#536c7b]" aria-live="polite">
        {filtered.length ? `${filtered.length} 条命中 · 点击定位。${hint}` : '没有符合条件的命中。'}
      </div>

      {filtered.length > 0 && (
        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <div className="hidden md:grid grid-cols-[64px_minmax(0,1fr)_minmax(0,1.16fr)_minmax(0,.96fr)_82px] gap-2.5 bg-muted px-3 py-2 text-xs font-medium text-[#536c7b]">
            <span>时间</span>
            <span>角色与招式</span>
            <span>元素底变化 · 附着判定</span>
            <span>反应链或反应伤害</span>
            <span className="text-right">命中伤害</span>
          </div>
          {filtered.slice(0, limit).map(({ hit: h, kind, series, gap, scope, dash, chain }, idx) => {
            const name = h.shared ? '多人共算' : chars[h.index].name
            const ability = kind ?? reactions[h.ability] ?? abilityName(chars[h.index].id, h.ability, h.tag)
            const stateText = applicationText(h)
            const amp = ['melt', 'vaporize', 'aggravate', 'spread'].includes(h.reaction)
            const chainNames = chain.map(reactionLabel)
            if (amp && !chain.includes(h.reaction)) chainNames.push(reactionLabel(h.reaction))
            const text = chainNames.join(' → ') || (h.aura?.reacted ? '反应未注明' : '')
            const damageTag = !amp && h.reaction ? reactionLabel(h.reaction) + '伤害' : ''

            return (
              <button
                key={`${h.frame}-${h.index}-${idx}`}
                type="button"
                title={`跳至第 ${h.frame} 帧 · ${ability}`}
                onClick={() => onJump(h.frame, h)}
                className="grid w-full cursor-pointer grid-cols-[55px_minmax(0,1fr)_minmax(70px,30%)] md:grid-cols-[64px_minmax(0,1fr)_minmax(0,1.16fr)_minmax(0,.96fr)_82px] items-center gap-2.5 border-b border-[#e6edef] px-3 py-2.5 text-left text-[13px] transition-colors hover:bg-[#f4faf9]"
              >
                <span className="font-medium text-primary">
                  {(h.frame / 60).toFixed(2)}s
                  <small className="block text-[11px] font-normal text-[#536c7b]">{h.frame} 帧</small>
                </span>
                <span className="min-w-0">
                  {name} · 目标 {h.target}
                  <small className="block text-xs text-[#536c7b]">
                    {series ? `第 ${series} 段 · ` : ''}
                    {ability}
                  </small>
                  {gap != null && (
                    <small className="block text-xs text-primary">
                      {scope} {gap} 帧{dash ? ' · 期间冲刺' : ''}
                    </small>
                  )}
                </span>
                <span className="col-span-2 md:col-span-1 min-w-0">
                  {h.aura ? `${auraText(h.aura.before)} → ${auraText(h.aura.after)}` : '元素底未记录'}
                  <small
                    className={cn(
                      'block text-xs',
                      stateText.startsWith('附着冷却') ? 'text-[#9b501d]' : 'text-[#536c7b]',
                    )}
                  >
                    {elementNames[h.element] ?? '其他元素'} · {stateText}
                  </small>
                </span>
                <span className={text ? 'font-semibold text-primary' : 'text-[#536c7b]'}>
                  {text || damageTag || '—'}
                  {text && damageTag && <small className="block text-xs font-normal text-[#536c7b]">{damageTag}</small>}
                  {h.calc?.react_mult > 0 && h.calc?.amp_mult_total > 0 && (
                    <small className="block text-xs font-normal text-[#536c7b]">
                      基础 {factor(h.calc.react_mult)} · 实际 {factor(h.calc.amp_mult_total)}
                    </small>
                  )}
                </span>
                <strong className="text-right font-semibold">
                  {fmt(h.damage)}
                  {h.crit && <small className="block text-[11px] font-normal text-[#9b501d]">暴击</small>}
                </strong>
              </button>
            )
          })}
        </div>
      )}

      {filtered.length > limit && (
        <Button variant="outline" className="w-full text-primary" onClick={() => setLimit((n) => n + 36)}>
          查看更多 · 还剩 {filtered.length - limit} 条
        </Button>
      )}
    </div>
  )
}
