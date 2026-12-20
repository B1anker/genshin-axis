import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Alert } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Avatar } from '@/components/common/GenshinMedia'
import { abilityName } from '@public/ability-names.ts'
import { auraText } from '@public/aura-log.ts'
import { selectAuditRows } from '@public/video-audit.ts'
import { fmt, reactions } from '@public/ui.ts'

const numberFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const amount = n => (Number.isFinite(n) ? fmt(n) : '—')
const rate = (v, base) => (Number.isFinite(v) && base > 0 ? (v / base - 1) * 100 : null)
const difference = r => (r.status === 'matched' ? rate(r.compared, r.damage) : null)
const signed = (n, places) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(places) : '—')
const percent = n => (Number.isFinite(n) ? signed(n, 2) + '%' : '—')
const shift = n => (Number.isFinite(n) ? signed(n, 3) + ' s' : '—')
const seconds = t => (Number.isFinite(t) ? t.toFixed(2) + ' s' : '—')

function skillLabel({ id, ability, t }) {
  if (id === 'anastasya' && ability === 'Unknown' && t === 99.9) {
    return '裁灭同档额外一击（来源待确认）'
  }
  if (!ability || ability === 'Unknown') return '技能待确认'
  const title = abilityName(id, ability)
  return (/^Normal \d/.test(ability) ? '普攻 · ' : '') + title
}

const skillKey = r => r.id + '/' + (r.ability ?? '')
const evidence = r => (r.crit == null || !['mark', 'tier'].includes(r.source) ? 'unknown' : r.source)
const sourceText = { mark: '原片标注', tier: '档位推断', unknown: '未确认' }
const statusText = { missing: '仅原片', extra: '仅模拟', matched: '已匹配' }
const uncertain = r => r.status !== 'matched' || Math.abs(difference(r)) >= 5
const isCommon = r =>
  r.common ?? (r.status === 'matched' && Number.isFinite(r.before) && Number.isFinite(r.compared))
const warnCls = n => (Math.abs(n) >= 5 ? 'text-[#b14917] font-semibold' : '')

const modifiersMap = {
  'tom-2pc': '千岩牢固 · 两件套',
  'alyosha-a4': '阿罗夏 · 突破天赋 2',
  'danica-a4': '达妮卡 · 突破天赋 2',
  'furnace-2pc': '炉火融炼之心 · 两件套',
  'furnace-4pc-atk': '炉火融炼之心 · 四件套攻击力',
  'disenchantment-2pc': '影中沉凝的幻灭 · 两件套',
  'disenchantment-4pc-cr': '影中沉凝的幻灭 · 四件套暴击率',
  'finaleofthedeep-atk-boost': '海渊终曲 · 攻击力',
  'finaleofthedeep-bond-flatatk-boost': '海渊终曲 · 清除生命之契后加攻',
  'polestar-field-phys-shred': '极星辉域 · 物理减抗',
}

const stateLabels = {
  common: '前后可比',
  outliers: '偏差 ≥ 5% 或未匹配',
  timing: '时差 ≥ 0.1 秒',
  missing: '仅原片',
  extra: '仅模拟',
}

const evidenceNotes = {
  mark: '结合原片跳字与已有标注判断',
  tier: '根据同一招的伤害档位推断，可能受增益变化影响',
  unknown: '原片不足以确认本击是否暴击',
}

function AuditStageCollapsible({ title, children }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-[13px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2 space-y-2 text-xs">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function AuditShotRow({ row: r, people }) {
  const [open, setOpen] = useState(false)
  const err = difference(r)
  const extra = r.status === 'extra'
  const when = extra && r.t == null && Number.isFinite(r.frame) ? r.frame / 60 : r.t
  const charMeta = people.get(r.id)
  const charName = charMeta?.name ?? r.id
  const src = evidence(r)
  const why = r.status === 'extra' ? '原片未配对，模拟保留自然判暴' : evidenceNotes[src]

  const c = r.calc ?? {}
  const pctFmt = v => numberFmt.format(v * 100) + '%'
  const mathItems = []
  const addMath = (label, v, fmtFn = numberFmt.format) => {
    if (Number.isFinite(v)) mathItems.push([label, fmtFn(v)])
  }
  addMath('攻击力', c.total_scaling)
  addMath('技能倍率', c.talent, pctFmt)
  addMath('元素精通', c.em)
  addMath('暴击率', c.cr, pctFmt)
  addMath('暴击伤害', c.cd, pctFmt)
  addMath('伤害加成', c.bonus_dmg, pctFmt)
  addMath('反应加成', c.react_bonus, pctFmt)
  addMath('精通加成', c.em_bonus, pctFmt)
  addMath('目标抗性', c.res, pctFmt)
  addMath('抗性区系数', c.res_mod, v => '×' + Number(v.toFixed(4)))
  addMath('无视防御', c.ignore_def, pctFmt)
  addMath('防御区系数', c.def_mod, v => '×' + Number(v.toFixed(4)))
  addMath('极星辉域层数', r.stacks)
  const reaction =
    reactions[r.reaction] ?? r.reaction ?? (/Stellar[ -]Conduct/.test(r.ability) ? '星超导' : '')
  if (reaction) mathItems.push(['关联反应', reaction])
  if (Array.isArray(r.aura)) mathItems.push(['命中前元素底', auraText(r.aura)])
  if (Array.isArray(r.triggers)) {
    mathItems.push(['本击触发', r.triggers.map(x => reactions[x] ?? x).join('、') || '无'])
  }

  const framesList = [
    r.videoFrame != null && `原片证据帧 ${r.videoFrame}（30 帧/秒，日志可能延后显示）`,
    r.frame != null && `模拟第 ${r.frame} 帧（${seconds(r.frame / 60)}）`,
    Number.isFinite(r.offset) && `时差 ${shift(r.offset)}`,
    Number.isFinite(r.raw) && `自然判暴伤害 ${amount(r.raw)}`,
  ].filter(Boolean)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'border-t border-[#edf1f2]',
        uncertain(r) && 'bg-[#fff9f2] shadow-[inset_3px_0_#e6ac65]'
      )}
    >
      <CollapsibleTrigger
        className={cn(
          'grid w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-right text-[13px] transition-colors hover:bg-[#097a740a]',
          'grid-cols-[58px_minmax(150px,2.2fr)_repeat(6,minmax(0,1fr))_14px]',
          open && 'bg-[#097a740a]'
        )}
      >
        <span className="text-left text-muted-foreground">
          {seconds(when)}
          {r.status !== 'matched' && (
            <small className="block text-[11px] text-[#b14917]">{statusText[r.status]}</small>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-left font-semibold">
          {charMeta && <Avatar char={charMeta} className="!size-7" />}
          <span className="min-w-0 truncate">
            {charName}
            <small className="block truncate text-xs font-normal text-muted-foreground">
              {skillLabel(r)}
            </small>
          </span>
        </span>
        <span className="text-muted-foreground text-xs">
          {r.status === 'extra'
            ? '自然判暴'
            : src === 'unknown'
              ? '未确认'
              : (
                  <>
                    {r.crit ? '暴击' : '未暴击'}
                    <small className="block text-[11px]">{sourceText[src]}</small>
                  </>
                )}
        </span>
        <span>{extra ? '—' : amount(r.damage)}</span>
        <span>{amount(r.before)}</span>
        <b>{r.status === 'missing' ? '—' : amount(r.compared)}</b>
        <strong className={warnCls(err)}>{percent(err)}</strong>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{shift(r.offset)}</span>
        <ChevronRight
          className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')}
        />
      </CollapsibleTrigger>

      <CollapsibleContent className="bg-[#f6f9fa] px-5 py-3 text-xs leading-relaxed">
        <div>
          <b className="text-primary">{r.category ?? statusText[r.status]}</b>　{r.detail ?? ''}
          {!isCommon(r) && ' 本击未计入顶部可比总伤。'}
        </div>
        <div>{framesList.join(' · ')}</div>
        <div>
          判暴依据　{why}。{r.simCrit == null ? '' : `复跑本击${r.simCrit ? '暴击' : '未暴击'}。`}
        </div>
        {mathItems.length > 0 && (
          <div className="my-2 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-white px-3 py-2 sm:grid-cols-3 md:grid-cols-4">
            {mathItems.map(([k, v]) => (
              <span key={k} className="flex items-center justify-between gap-2 text-muted-foreground">
                <span>{k}</span>
                <b className="text-foreground">{v}</b>
              </span>
            ))}
          </div>
        )}
        {r.mods?.length > 0 && (
          <div>模拟增益　{r.mods.map(m => modifiersMap[m] ?? m).join('、')}</div>
        )}
        {r.ability && r.ability !== 'Unknown' && (
          <div className="text-muted-foreground">技能记录　{skillLabel(r)}</div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HitAuditSection({ data, people, extraStages }) {
  const [idFilter, setIdFilter] = useState('')
  const [abilityFilter, setAbilityFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [stateFilter, setStateFilter] = useState('')

  const rows = data?.rows ?? []

  const idOptions = useMemo(
    () => [...new Set(rows.map(r => r.id))].map(id => [id, people.get(id)?.name ?? id]),
    [rows, people]
  )
  const abilityOptions = useMemo(() => {
    const map = new Map()
    for (const r of rows) {
      if (!r.ability || (idFilter && r.id !== idFilter)) continue
      const k = skillKey(r)
      if (!map.has(k)) {
        map.set(k, (idFilter ? '' : (people.get(r.id)?.name ?? r.id) + ' · ') + skillLabel(r))
      }
    }
    return [...map.entries()]
  }, [rows, idFilter, people])
  const categoryOptions = useMemo(
    () => [...new Set<string>(rows.filter((r: any) => r.category).map((r: any) => String(r.category)))],
    [rows]
  )

  const selected = useMemo(
    () =>
      selectAuditRows(rows, {
        id: idFilter,
        ability: abilityFilter,
        source: sourceFilter,
        category: categoryFilter,
        state: stateFilter,
      }),
    [rows, idFilter, abilityFilter, sourceFilter, categoryFilter, stateFilter]
  )

  if (data === 'loading') {
    return (
      <Card className="p-6 text-center text-sm text-primary">正在读取原片逐击核验…</Card>
    )
  }

  if (data?.id !== 'ice' || !rows.length) {
    return (
      <Alert variant="warning">
        原片逐击数据暂不可用。下方旧版手法实验仍可单独查看。
      </Alert>
    )
  }

  const {
    beforeTotal,
    comparedTotal,
    matchedTotal,
    matchedCount,
    observedCount,
    expectedHits,
    extraCount,
  } = data
  const comparedCount = data.comparedCount ?? rows.filter(isCommon).length
  const max = Math.max(1, beforeTotal, comparedTotal, matchedTotal)
  const delta = rate(comparedTotal, matchedTotal)
  const absolute = Number.isFinite(data.wape)
  const entries = Object.entries<any>(data.byId ?? {}).sort((a, b) => b[1].actual - a[1].actual)

  const errors = selected.map(difference).filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b)
  const mid = errors.length / 2
  const median = errors.length
    ? ((errors[Math.floor(mid)] + errors[Math.ceil(mid) - 1]) / 2).toFixed(2) + '%'
    : '—'

  const srcCount = src => rows.filter(r => r.status !== 'extra' && evidence(r) === src).length
  const latestStage = data.stages?.at(-1)
  const obsDiff = data.total - data.observedTotal

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-3 text-[13px]">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.27fr)]">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-semibold">原片逐击核验</h2>
              <span className="ml-auto text-xs text-muted-foreground">
                同手法 · {amount(comparedCount)} 跳可比
              </span>
            </div>

            <div className="flex flex-wrap gap-x-7 gap-y-2">
              {absolute && (
                <div>
                  <span className="block text-xs text-muted-foreground">修正后逐击绝对误差</span>
                  <strong className={cn('text-2xl font-bold text-primary', warnCls(data.wape))}>
                    {data.wape.toFixed(2)}%
                  </strong>
                  {Number.isFinite(data.beforeWape) && (
                    <small className="ml-2 text-xs text-muted-foreground">
                      修正前 {data.beforeWape.toFixed(2)}%
                    </small>
                  )}
                </div>
              )}
              <div>
                <span className="block text-xs text-muted-foreground">修正后总伤偏差</span>
                <strong className={cn('text-2xl font-bold text-primary', warnCls(delta))}>
                  {percent(delta)}
                </strong>
              </div>
            </div>

            {[
              ['原片', matchedTotal, 'real'],
              ['修正前', beforeTotal, 'old'],
              ['修正后', comparedTotal, 'now'],
            ].map(([label, value, kind]) => (
              <div
                key={label}
                className="grid grid-cols-[46px_1fr_84px_64px] items-center gap-2.5 text-right"
              >
                <span className="text-left">{label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#f0f3f5]">
                  <i
                    className={cn(
                      'block h-full rounded-full',
                      kind === 'real'
                        ? 'bg-[#415d7c]'
                        : kind === 'old'
                          ? 'bg-[#aebcc8]'
                          : 'bg-primary'
                    )}
                    style={{ width: `${(100 * (value ?? 0)) / max}%` }}
                  />
                </div>
                <b>{amount(value)}</b>
                <span className="text-xs text-muted-foreground">
                  {kind === 'real' ? '基准' : percent(rate(value, matchedTotal))}
                </span>
              </div>
            ))}

            <p className="text-xs text-muted-foreground">
              只比较同判暴且修正前后都能配对的命中。
              {absolute &&
                '逐击绝对误差为各击伤害差的绝对值之和除以可比原片总伤。总伤偏差会抵消正负差值。'}
            </p>
          </div>

          <div className="border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <div className="flex items-center">
              <h2 className="text-[17px] font-semibold">全程命中与总伤</h2>
              <span className="ml-auto text-xs text-muted-foreground">
                {data.duration} 秒 · 含未匹配命中
              </span>
            </div>
            <div className="mt-2 grid grid-cols-[1.3fr_.85fr_.5fr_1fr_1fr] gap-2 py-1.5 text-right text-xs text-muted-foreground">
              <span className="text-left">角色</span>
              <span>已录 / 应有</span>
              <span>匹配</span>
              <span>原片</span>
              <span>复跑</span>
            </div>
            <div className="divide-y divide-[#edf1f2]">
              {entries.map(([id, p]) => {
                const m = people.get(id)
                return (
                  <div
                    key={id}
                    className="grid min-h-10 grid-cols-[1.3fr_.85fr_.5fr_1fr_1fr] items-center gap-2 text-right"
                  >
                    <span className="flex items-center gap-2 text-left font-medium">
                      {m && <Avatar char={m} className="!size-7" />}
                      <span className="truncate">{m?.name ?? id}</span>
                    </span>
                    <span>
                      {amount(p.count)} / {amount(p.expected)}
                    </span>
                    <span>{amount(p.matched)}</span>
                    <b>{amount(p.actual)}</b>
                    <b>{amount(p.simulated)}</b>
                  </div>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              按判暴复跑，未配对的模拟命中保留自然判暴。
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-[#eef7f5] px-3.5 py-2.5 text-xs">
          <span>
            原片已录 <b className="ml-1 text-primary">{observedCount} / {expectedHits}</b>
          </span>
          <span>
            已匹配 <b className="ml-1 text-primary">{matchedCount}</b>
          </span>
          <span>
            仅原片 <b className="ml-1 text-primary">{observedCount - matchedCount}</b>
          </span>
          <span>
            仅模拟 <b className="ml-1 text-primary">{extraCount}</b>
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          仅本次原片核验按片头读数复原了开场前台角色身上残留的两层阿罗夏攻击力加成。
        </p>

        {data.bursts?.length > 0 && (
          <AuditStageCollapsible
            title={`冰神${data.bursts.length === 6 ? '六次' : ''} Q · 面板复核`}
          >
            <p className="text-muted-foreground">
              箭头从模拟值指向原片读数。极星辉域层数由增伤栏推算。图标和面板可能分帧刷新。代入原片面板独立复核，只用于排查差异，不改动复跑结果。
            </p>
            <Table aria-label="冰神 Q 伤害和面板对照">
              <TableHeader>
                <TableRow>
                  <TableHead>桩计时</TableHead>
                  <TableHead>实机伤害</TableHead>
                  <TableHead>引擎伤害</TableHead>
                  <TableHead>攻击力（模拟 → 原片）</TableHead>
                  <TableHead>辉域层数（模拟 → 原片）</TableHead>
                  <TableHead>复核伤害</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.bursts.map((b, i) => (
                  <React.Fragment key={i}>
                    <TableRow>
                      <TableCell className="font-semibold">
                        {seconds(b.t)}
                        {b.videoFrame != null && (
                          <small className="block text-[11px] font-normal text-muted-foreground">
                            面板证据帧 {b.videoFrame}
                          </small>
                        )}
                      </TableCell>
                      <TableCell>{amount(b.damage)}</TableCell>
                      <TableCell>{amount(b.compared)}</TableCell>
                      <TableCell>
                        {(Number.isFinite(b.attack) ? numberFmt.format(b.attack) : '—') +
                          ' → ' +
                          (Number.isFinite(b.hudAttack) ? numberFmt.format(b.hudAttack) : '—')}
                      </TableCell>
                      <TableCell>
                        {(Number.isFinite(b.stacks) ? numberFmt.format(b.stacks) : '—') +
                          ' → ' +
                          (Number.isFinite(b.hudStacks) ? numberFmt.format(b.hudStacks) : '—')}
                      </TableCell>
                      <TableCell>{amount(b.verified)}</TableCell>
                    </TableRow>
                    {b.detail && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-left text-muted-foreground whitespace-normal">
                          {b.detail}
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </AuditStageCollapsible>
        )}

        {data.fieldReadings?.length > 0 && (
          <AuditStageCollapsible
            title={`极星辉域 · ${data.fieldReadings.filter(p => p.observed === p.simulated).length} / ${data.fieldReadings.length} 个周期层数相同`}
          >
            <p className="text-muted-foreground">
              按第几次刷新配对。原片为 30 帧/秒，模拟为 60
              帧/秒。相邻两次层数不变时只列取样帧。增伤栏可晚于图标刷新，不能直接当作生效时刻。
            </p>
            <div className="divide-y divide-border">
              <div className="grid grid-cols-5 py-1.5 text-right text-muted-foreground">
                <span className="text-left">原片图标帧</span>
                <span>增伤栏帧</span>
                <span>模拟帧</span>
                <span>原片层数</span>
                <span>模拟层数</span>
              </div>
              {data.fieldReadings.map((s, i) => (
                <div key={i} className="grid grid-cols-5 py-1.5 text-right">
                  <span className="text-left">
                    {s.videoFrame}
                    {s.transition ? '' : '（取样）'}
                  </span>
                  <span>{s.statFrame ?? '—'}</span>
                  <span>{s.frame ?? '—'}</span>
                  <b>{s.observed}</b>
                  <b className={s.observed === s.simulated ? '' : 'text-[#b14917]'}>
                    {s.simulated ?? '—'}
                  </b>
                </div>
              ))}
            </div>
          </AuditStageCollapsible>
        )}

        {data.sensitivity?.length > 0 && (
          <AuditStageCollapsible title="各项机制修正对逐击绝对误差的影响">
            <p className="text-muted-foreground">
              每次只撤销一项修正，在判暴一致的共同命中上比较。各项相互影响，差值不能直接相加。
            </p>
            <div className="divide-y divide-border">
              {data.sensitivity.map((x, i) => (
                <div key={i} className="grid grid-cols-4 py-1.5 text-right">
                  <b className="text-left">{x.label}</b>
                  <span>{amount(x.count)} 跳</span>
                  <span>撤销 {x.without.toFixed(2)}%</span>
                  <span>保留 {x.with.toFixed(2)}%</span>
                </div>
              ))}
            </div>
          </AuditStageCollapsible>
        )}

        <AuditStageCollapsible
          title={`全程 DPS 对照 · 原片战报 ${amount(data.measuredDps)} DPS${latestStage ? ` · ${latestStage.label} ${amount(latestStage.dps)} DPS（${percent(rate(latestStage.dps, data.measuredDps))}）` : ''}`}
        >
          <div className="divide-y divide-border">
            <div className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right text-muted-foreground">
              <span className="text-left">阶段</span>
              <span>命中</span>
              <span>总伤</span>
              <span>DPS</span>
              <span>较战报</span>
            </div>
            <div className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right">
              <span className="text-left">原片战报</span>
              <span>{amount(data.expectedHits)} 跳</span>
              <span>{amount(data.total)}</span>
              <b>{amount(data.measuredDps)}</b>
              <span>基准</span>
            </div>
            {(data.stages ?? []).map((s, i) => (
              <div key={i} className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right">
                <span className="text-left">{s.label}</span>
                <span>{amount(s.count)} 跳</span>
                <span>{amount(s.total)}</span>
                <b>{amount(s.dps)}</b>
                <span>{percent(rate(s.dps, data.measuredDps))}</span>
              </div>
            ))}
          </div>
          <p className="text-muted-foreground">
            原片已录 {data.observedCount} 跳整数伤害合计 {amount(data.observedTotal)}，与战报相差{' '}
            {amount(Math.abs(obsDiff))} 点。
            {data.observedCount === data.expectedHits
              ? '逐跳显示会舍去小数。'
              : '尚有未录入命中，逐跳显示也会舍去小数。'}
            复跑覆盖全程，仍可能有判暴、动作时机与增益差异。
          </p>
        </AuditStageCollapsible>

        {extraStages}
      </Card>

      {/* Audit Filterable Table */}
      <Card className="overflow-hidden pt-4">
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <h2 className="text-[17px] font-semibold">逐击明细</h2>
          <span className="text-xs text-muted-foreground">
            判暴依据　已标注 {srcCount('mark')} 跳 · 档位推断 {srcCount('tier')} 跳 · 未知{' '}
            {srcCount('unknown')} 跳
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 px-5 pb-3 md:grid-cols-[.95fr_1.8fr_1fr_1.2fr_1.28fr_max-content]">
          <Select
            value={idFilter}
            onValueChange={v => {
              setIdFilter(v)
              setAbilityFilter('')
            }}
          >
            <SelectTrigger size="sm" aria-label="核验角色">
              <SelectValue placeholder="全部角色" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部角色</SelectItem>
              {idOptions.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={abilityFilter} onValueChange={setAbilityFilter}>
            <SelectTrigger size="sm" aria-label="核验技能">
              <SelectValue placeholder="全部技能" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部技能</SelectItem>
              {abilityOptions.map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger size="sm" aria-label="判暴依据">
              <SelectValue placeholder="全部判暴依据" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部判暴依据</SelectItem>
              {Object.entries(sourceText).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger size="sm" aria-label="差异归因">
              <SelectValue placeholder="全部归因" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部归因</SelectItem>
              {categoryOptions.map(c => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={stateFilter} onValueChange={setStateFilter}>
            <SelectTrigger size="sm" aria-label="命中状态">
              <SelectValue placeholder="全部命中" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部命中</SelectItem>
              {Object.entries(stateLabels).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIdFilter('')
              setAbilityFilter('')
              setSourceFilter('')
              setCategoryFilter('')
              setStateFilter('')
            }}
            className="text-primary"
          >
            <RotateCcw className="size-3.5" />
            重置
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-2.5 text-xs text-muted-foreground">
          <b aria-live="polite" className="text-foreground">
            显示 {selected.length} / {rows.length} 条 · 匹配命中绝对偏差中位数 {median}
          </b>
          <span>正时差表示模拟较晚。展开可查原片证据帧、模拟倍率和增益。</span>
        </div>

        <div
          role="region"
          aria-label="逐击记录"
          tabIndex={0}
          className="max-h-[min(74vh,810px)] overflow-auto thin-scrollbar"
        >
          <div className="sticky top-0 z-10 hidden md:grid grid-cols-[58px_minmax(150px,2.2fr)_repeat(6,minmax(0,1fr))_14px] gap-2 bg-muted px-4 py-2 text-right text-xs font-medium text-muted-foreground">
            <span className="text-left">桩计时</span>
            <span className="text-left">角色与技能</span>
            <span>判暴依据</span>
            <span>原片</span>
            <span>修正前</span>
            <span>修正后</span>
            <span>偏差</span>
            <span>时差</span>
            <span />
          </div>
          {selected.length ? (
            selected.map((r, i) => <AuditShotRow key={i} row={r} people={people} />)
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">没有符合条件的记录</p>
          )}
        </div>
      </Card>
    </div>
  )
}
