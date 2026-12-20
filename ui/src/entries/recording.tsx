import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, ChevronRight, Download, Eye, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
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
import { Avatar } from '@/components/common/GenshinMedia'
import { ThemeToggleButton } from '@/lib/theme'
import { filterRows, rowsCsv, probeCsv, cohortCsv, timingCsv, timingHitCsv } from '@public/recording.ts'
import { evidence, gapReport, crossReport } from '@public/recording-events.ts'
import { elementNames, fmt, reactions } from '@public/ui.ts'
import '@/styles/shadcn.css'

const statusText = {
  matched: '已配对',
  missing: '缺失',
  extra: '模拟额外',
  beforeOnly: '仅修前额外',
}
const finite = Number.isFinite
const number = n => (finite(n) ? fmt(n) : '—')
const seconds = (n, digits = 2) => (finite(n) ? n.toFixed(digits) + ' 秒' : '—')
const percent = n =>
  !finite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(n && Math.abs(n) < 0.005 ? 4 : 2) + '%'
const relative = (value, base) => (finite(value) && base > 0 ? ((value - base) * 100) / base : null)
const subtract = (a, b) => (finite(a) && finite(b) ? +(a - b).toFixed(4) : null)
const signed = n =>
  finite(n)
    ? (n > 0 ? '+' : '') + (n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 })
    : '—'
const critText = r =>
  r.observed == null
    ? '无原片'
    : r.crit == null
      ? '未判断'
      : r.crit
        ? '推断暴击'
        : '推断未暴击'
const simCrit = r => (r?.simCrit == null ? '' : r.simCrit ? '暴击' : '未暴击')
const warnCls = n => (finite(n) && Math.abs(n) >= 5 ? 'text-[#b4441f] font-semibold' : '')
const elementName = r => elementNames[r.element] ?? r.element
const reactionName = r => reactions[r.reaction] ?? r.reaction
const byTime = (a, b) => (a.t ?? a.simT ?? a.before?.simT) - (b.t ?? b.simT ?? b.before?.simT)

const hitValue = (r, basis) => (basis === 'c6' ? r?.c6Mean : basis === 'avg' ? r?.avg : r?.compared)
const hitGap = (r, basis) => subtract(hitValue(r, basis), r.observed)
const hitRate = (r, basis) => relative(hitValue(r, basis), r.observed)
function hitResult(r, basis) {
  if (r.observed == null) return r.status
  return finite(hitValue(r, basis)) ? 'matched' : 'missing'
}

function downloadCsv(csv, filename) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.download = filename + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function CollapsibleBlock({
  title,
  extra,
  defaultOpen = false,
  className,
  children,
}: {
  title: React.ReactNode
  extra?: React.ReactNode
  defaultOpen?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('pt-1', className)}>
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-left text-[13.5px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-150', open && 'rotate-180')} />
        <span>{title}</span>
        {extra}
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsible-content pt-2 text-[13px] leading-relaxed text-foreground">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

function HitDetailLine({ s, observed, label }) {
  if (!s || (s.frame == null && !finite(s.avg))) {
    return <div className="flex flex-wrap gap-x-4 gap-y-1">{label}没有匹配命中</div>
  }
  const diffCompared = observed == null ? null : subtract(s.compared, observed)
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <b className="text-foreground">{label}</b>
      {s.frame == null ? (
        <span>单场缺失</span>
      ) : (
        <>
          <span>
            {seconds(s.simT, 3)} · 帧 {number(s.frame)} · {s.skill ?? ''}
          </span>
          <span>
            自然单场 <b className="text-foreground">{number(s.raw)}</b> {simCrit(s)}
          </span>
          <span>
            档位诊断 <b className="text-foreground">{number(s.compared)}</b>
            {observed == null ? '' : ' · 较原片 ' + signed(diffCompared)}
          </span>
        </>
      )}
      {(finite(s.normal) || finite(s.critical)) && (
        <span>
          试算　未暴击 <b className="text-foreground">{number(s.normal)}</b> · 暴击{' '}
          <b className="text-foreground">{number(s.critical)}</b>
        </span>
      )}
      {finite(s.avg) && (
        <span>
          配对 {number(s.avgCount)} 场 · 自然均值{' '}
          <b className="text-foreground">{number(s.avg)}</b>
          {finite(s.critMean) ? ` · 其中 ${s.crits} 次暴击，均值 ${number(s.critMean)}` : ''}
        </span>
      )}
      {finite(s.c6Mean) && (
        <span>
          三击全暴组 <b className="text-foreground">{number(s.c6Mean)}</b> · 配对 {s.c6Count} 场
        </span>
      )}
      {s.layers != null && (
        <span>
          极星辉域 <b className="text-foreground">{number(s.layers)} 层</b>
        </span>
      )}
      {s.field != null && (
        <span>
          反应系数 <b className="text-foreground">×{String(s.field)}</b>
        </span>
      )}
      {s.simAtk != null && (
        <span>
          攻击 <b className="text-foreground">{s.simAtk.toFixed(2)}</b>
        </span>
      )}
    </div>
  )
}

function HitEntryRow({ row: r, basis, hasBefore }) {
  const [open, setOpen] = useState(false)
  const effectiveBasis = r.observed == null ? 'tier' : basis
  const skill = r.skill ?? r.before?.skill
  const rxName = reactionName(r)
  const extraReaction = skill?.includes(rxName) ? '' : rxName
  const detail = [skill, extraReaction, elementName(r)].filter(Boolean).join(' · ')
  const delta = hitGap(r, effectiveBasis)
  const status = hitResult(r, effectiveBasis)
  const previous = hasBefore ? hitValue(r.before, effectiveBasis) : r.raw
  const currentVal = hitValue(r, effectiveBasis)
  const prevDiff = relative(previous, r.observed)
  const currDiff = relative(currentVal, r.observed)
  const countKey = effectiveBasis === 'c6' ? 'c6Count' : 'avgCount'
  const counts = [hasBefore ? number(r.before?.[countKey] ?? 0) : '', number(r[countKey] ?? 0)]
    .filter(Boolean)
    .join(' → ')
  const averageMode = effectiveBasis !== 'tier'

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b border-border last:border-b-0">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            'group grid w-full cursor-pointer items-center gap-x-2.5 gap-y-2 px-2 py-2.5 text-left text-[13px] transition-colors',
            'grid-cols-4 md:grid-cols-[6.5em_minmax(0,1fr)_repeat(4,10%)_9.5em] md:text-right',
            open ? 'bg-[#f4f9f9]' : 'hover:bg-[#f4f9f9]'
          )}
        >
          <span className="col-span-2 text-left text-xs text-muted-foreground md:col-span-1">
            {r.t == null ? '模拟 ' + seconds(r.simT ?? r.before?.simT) : seconds(r.t)}
          </span>
          <span className="col-span-4 row-start-1 text-left md:col-span-1 md:row-start-auto">
            <b className={cn('transition-colors', open ? 'text-primary' : 'group-hover:text-primary')}>
              {r.name}
            </b>{' '}
            <small className="inline text-xs text-muted-foreground md:block">{detail}</small>
          </span>
          <b className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">原片伤害</span>
            {number(r.observed)}
          </b>
          <span className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {hasBefore ? '修前' : '自然单场'}
            </span>
            {number(previous)}
            {prevDiff != null && (
              <small className={cn('block text-xs text-muted-foreground', warnCls(prevDiff))}>
                {percent(prevDiff)}
              </small>
            )}
          </span>
          <span className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {hasBefore ? '修后' : '档位诊断'}
            </span>
            {number(currentVal)}
            {currDiff != null && (
              <small className={cn('block text-xs text-muted-foreground', warnCls(currDiff))}>
                {percent(currDiff)}
              </small>
            )}
          </span>
          <span
            className={cn(
              'text-left md:text-right',
              status === 'matched'
                ? warnCls(hitRate(r, effectiveBasis))
                : 'font-semibold text-[#b4441f]'
            )}
          >
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {hasBefore ? '修后' : '诊断'}减原片
            </span>
            {delta == null ? statusText[status] : signed(Math.round(delta))}
          </span>
          <span className="col-span-2 row-start-2 flex items-center justify-end gap-1.5 text-xs text-muted-foreground md:col-span-1 md:row-start-auto">
            <span>{averageMode && r.observed != null ? '配对 ' + counts + ' 场' : critText(r)}</span>
            <ChevronRight
              className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')}
            />
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsible-content bg-[#f8fbfb] px-3 pb-3 pt-1 text-xs text-muted-foreground">
        <div className="space-y-1.5 border-t border-border/70 pt-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              {r.videoFrame == null ? (
                '无对应原片记录'
              ) : (
                <>
                  原片日志 <b className="text-foreground">{seconds(r.pts, 3)}</b> · 帧{' '}
                  {number(r.videoFrame)}
                  {r.logRow ? ' · 第 ' + number(r.logRow) + ' 行' : ''}
                </>
              )}
            </span>
            <span>{critText(r)}</span>
            {r.videoLayers != null && (
              <>
                <span>
                  原片图标 <b className="text-foreground">{number(r.videoLayers)} 层</b>
                </span>
                <span>
                  画面攻击 <b className="text-foreground">{r.videoAtk?.toFixed(2) ?? '—'}</b> · 暴伤{' '}
                  <b className="text-foreground">{r.videoCd?.toFixed(2) ?? '—'}%</b>
                </span>
              </>
            )}
          </div>
          {hasBefore && (
            <div className="border-t border-border/70 pt-1.5">
              <HitDetailLine s={r.before} observed={r.observed} label="修前" />
            </div>
          )}
          <div className="border-t border-border/70 pt-1.5">
            <HitDetailLine s={r} observed={r.observed} label={hasBefore ? '修后' : '模拟'} />
          </div>
          {[r.normal, r.critical, r.before?.normal, r.before?.critical].some(finite) && (
            <p className="pt-1 text-muted-foreground">
              {r.crit == null && r.observed != null ? '此击未判断暴击，诊断保留自然单场值。' : ''}
              按模拟暴伤试算的两档仅供定位，空白档位不可用，不能据此确认原片暴击。
            </p>
          )}
          {r.fieldOnly != null && r.layers !== r.videoLayers && (
            <div className="border-t border-border/70 pt-1.5">
              {r.crit == null ? '按自然单场' : '按推断暴击档'}，仅换原片层数　
              {number(r.compared)} × {(1.4 + 0.05 * r.videoLayers).toFixed(2)} ÷{' '}
              {r.field.toFixed(2)} ≈ <b className="text-foreground">{number(r.fieldOnly)}</b>
              （未计入统计）
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function TimingReview({ base, data }) {
  const [withCancel, setWithCancel] = useState(true)
  const { controls, timing, fixed, motion, early } = data
  const trial = withCancel ? motion : fixed
  const original = controls.original
  const blocked = trial.blocked[0]
  const attempt = blocked?.attempts[0]
  const evidenceImages = [
    ['pulse', '10.68 秒前的辉域图标与追击'],
    ['unseal-comparison', '第二轮第五段被打断与第三轮完整第五段'],
    ['unseal-tail', '49.53 至 51.51 秒的面板与逐击日志'],
  ]
  useEffect(() => {
    if (location.hash === '#timing') document.getElementById('timing')?.scrollIntoView()
  }, [])

  return (
    <Card id="timing" aria-label="逐帧复核" className="scroll-mt-3">
      <CardHeader className="flex-wrap">
        <CardTitle>逐帧复核 · 辉域与解封</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => downloadCsv(timingCsv(base, data), '逐帧复核-160场')}>
            <Download /> 160 场对照
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadCsv(timingHitCsv(data), '逐帧复核-关键命中')}>
            <Download /> 关键命中
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px] leading-relaxed tabular-nums">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">10.68 秒 · 刷新赶在追击前</h3>
            录像第 513 帧升到 6 层，第 516 帧才跳伤害。原轴先命中（第 {original.read[0].frame} 帧），
            再刷新（第 {original.pulses[2][0]} 帧），只吃到 4 层。用图标测得的 {timing.period / 1000} 秒周期校时，
            第 {trial.pulses[2][0]} 帧结算 5 次冰雷附着和天赋的 1 层，追击系数从 1.60 变为 1.70。
          </div>
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">50.19–51.51 秒 · 解封起点晚了</h3>
            录像第 1449 帧战技打断普攻第五段，第 1456 帧冰框消失。原轴漏了起手，少算 30 点解封进度。
            补上后解封从模拟第 {original.unseal[0]} 帧提前到第 {motion.unseal[0]} 帧，
            8 秒增益随之从 {seconds(original.tailEnd / 60)} 提前到 {seconds(motion.tailEnd / 60)} 结束。
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="校时对照手法">
          {[false, true].map(add => (
            <Button key={String(add)} size="sm" aria-pressed={add === withCancel}
              variant={add === withCancel ? 'default' : 'outline'} onClick={() => setWithCancel(add)}>
              {add ? '校时 · 补第五段起手' : '校时 · 原 95 步'}
            </Button>
          ))}
          <span className="text-muted-foreground">仅切换本区。保留原配装和 95 个输入时间，校时参数仅用于这段录像。</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-live="polite">
          {[
            ['原片 DPS', number(base.reported)],
            ['原轴 160 场均值', number(base.mean)],
            ['校时 160 场均值', number(trial.mean)],
            ['校时与原片差距', percent(relative(trial.mean, base.reported))],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <strong className="text-lg">{value}</strong>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right">
            <caption className="pb-2 text-left text-xs text-muted-foreground">
              逐击按暴击档复算，整场保留随机判暴。帧号均从 0 算起。
            </caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>{['战报时间', '录像帧', '原片', '原轴暴击档', '校时暴击档', '差值', '校时层数'].map(label =>
                <th className="px-2 py-2" key={label} scope="col">{label}</th>)}</tr>
            </thead>
            <tbody>
              {trial.read.filter(h => h.t === 10.68 || (h.t >= 49.92 && h.t <= 51.51)).map(h => {
                const initial = original.read.find(hit => hit.ordinal === h.ordinal)
                const delta = Math.round(h.critical) - h.observed
                return (
                  <tr key={h.ordinal} className="border-b border-border">
                    <th className="px-2 py-1.5 font-medium" scope="row">{seconds(h.t)}</th>
                    <td className="px-2">{h.videoFrame}</td>
                    <td className="px-2">{number(h.observed)}</td>
                    <td className="px-2 text-muted-foreground">{number(initial.critical)}</td>
                    <td className="px-2 font-semibold">{number(h.critical)}</td>
                    <td className={cn('px-2', Math.abs(delta) > h.observed * .01 ? 'font-semibold text-[#b4441f]' : 'text-primary')}>
                      {signed(delta)}
                    </td>
                    <td className="px-2">{h.layers ?? '普通冰伤'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p>
          <b className="text-[#b4441f]">49.92 秒仍有偏差。</b>
          将解封判定再提前 4 个模拟帧，这一击会变成 {number(early.read.find(h => h.t === 49.92).critical)}。
          但第三轮解封会更早，和录像偏差更大，未采用。
        </p>
        <p className="text-muted-foreground">
          按每击双暴计算的期望为 {number(trial.expectedMean)} DPS，三次六命追击全暴的 {trial.critical.count} 场平均为 {number(trial.critical.mean)} DPS。
          校时后，{trial.count} 次共同命中的加权绝对误差为 {trial.wape.toFixed(2)}%（沿用先前推断的暴击档，其余按种子 1）。
          共 {trial.completeCount}/{trial.samples.length} 场放出全部大招。
          {attempt && <>第 {blocked.seed} 场在第 {attempt.frame} 帧仅有 {attempt.value.toFixed(2)}/{attempt.need} 能量，少开一次大招，仍计入均值。</>}
        </p>
        <CollapsibleBlock title="查看原片逐帧证据与增益变化">
          <p>
            第 1691 帧面板显示武器强化已到期，攻击力从 5,002.65 降至 4,792.02。49.92 秒冻结后恢复 210.63，
            解封增益退场又减少 216.62，净变化 −5.99。第 1707 帧面板为 4,786.03，暴伤降了 46.8 个百分点。
            面板刷新慢于伤害日志，无法精确判断同帧先后。
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {evidenceImages.map(([name, label]) => (
              <a key={name} href={`/recording-${name}.jpg`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                <img className="mb-1 w-full rounded-lg border" src={`/recording-${name}.jpg`} alt={label} loading="lazy" />
                {label} ↗
              </a>
            ))}
          </div>
        </CollapsibleBlock>
      </CardContent>
    </Card>
  )
}

function RecordingApp({ base, cross, checks, catalog, timing }) {
  const hasScenarios = Boolean(base.calibrated && base.revised)
  const scenarioList = useMemo(() => {
    if (!hasScenarios) return []
    return [
      {
        name: '严格复现',
        key: 'team',
        result: base,
        duration: '4 秒',
        note: '保留原始手法和 4 秒辉域计时，用于核对相同输入下的机制修正。',
      },
      {
        name: '校准辉域',
        key: 'calibrated',
        result: base.calibrated,
        duration: '3,910 毫秒',
        note: '保持严格版的动作与时机，仅把辉域计时改为录像测得的 3,910 毫秒。',
      },
      {
        name: '复核手法',
        key: 'revised',
        result: base.revised,
        duration: '3,910 毫秒',
        note: '沿用校准后的辉域计时，补记一次第五段普攻起手取消，另有 5 处输入时机各校正 4 个模拟帧。差异包含手法变化。',
      },
      ...(base.legacy
        ? [
            {
              name: '交叉验证前',
              key: 'team',
              result: base.legacy,
              duration: '4 秒',
              note: '保留上次的原轴与旧引擎结果，便于复核当时三击全暴的 38 场。下载的配置与严格复现相同。',
            },
          ]
        : []),
    ]
  }, [base, hasScenarios])

  const [scenarioIdx, setScenarioIdx] = useState(0)
  const [basis, setBasis] = useState('tier')
  const [person, setPerson] = useState('')
  const [difference, setDifference] = useState('all')
  const [minimumText, setMinimumText] = useState('')
  const [sort, setSort] = useState('time')
  const hitsHeadingRef = useRef(null)

  const elementByActorId = useMemo(() => {
    const map = new Map()
    for (const c of catalog?.characters ?? []) map.set(c.id, c.element)
    return map
  }, [catalog])

  const currentScenario = hasScenarios ? scenarioList[scenarioIdx] : null
  const data = useMemo(
    () =>
      hasScenarios
        ? {
            ...currentScenario.result,
            before: base.before,
            calibration: base.calibration,
          }
        : base,
    [hasScenarios, currentScenario, base]
  )
  const scenarioName = currentScenario?.name ?? ''

  const handleSelectScenario = idx => {
    setScenarioIdx(idx)
    setPerson('')
    setDifference('all')
    setMinimumText('')
    setSort('time')
    setBasis('tier')
  }

  const resetFilters = () => {
    setPerson('')
    setDifference('all')
    setMinimumText('')
    setSort('time')
  }

  const {
    actions,
    rows,
    actors,
    seedDps,
    baseSeed,
    before,
    iterations,
    duration,
    reported,
    total,
    maxHit,
    mean,
    p10,
    p90,
    notes,
  } = data
  const both = Boolean(before)
  const afterLabel = both ? '修后' : ''

  const peak = Math.max(reported, mean, before?.mean ?? 0, 1)
  const meanDelta = relative(mean, reported)
  const pairedRows = useMemo(() => rows.filter(r => r.status === 'matched'), [rows])
  const inferredRows = useMemo(() => pairedRows.filter(r => r.crit != null), [pairedRows])
  const observedCount = useMemo(() => rows.filter(r => r.observed != null).length, [rows])
  const beforePaired = useMemo(
    () => rows.filter(r => r.observed != null && finite(r.before?.compared)).length,
    [rows]
  )
  const extraCount = useMemo(() => rows.filter(r => r.status === 'extra').length, [rows])
  const beforeExtra = useMemo(
    () => rows.filter(r => r.observed == null && finite(r.before?.compared)).length,
    [rows]
  )

  const keyRows = useMemo(() => rows.filter(r => r.videoLayers != null), [rows])
  const { findingRows, fieldSample } = useMemo(() => {
    const largest = [...keyRows].sort((a, b) => b.observed - a.observed)
    const unresolved = largest.find(r => r.crit == null)
    const picked = unresolved ? [unresolved, ...largest.filter(r => r !== unresolved)] : largest
    const changed = (r, s) =>
      r.crit != null && s?.field > 0 && s.layers != null && s.layers !== r.videoLayers
    return {
      findingRows: picked.slice(0, 4).sort(byTime),
      fieldSample: largest.find(r => changed(r, r.before) || changed(r, r)),
    }
  }, [keyRows])

  const evidenceHtml = useMemo(() => evidence(data), [data])
  const crossHtml = useMemo(() => (cross ? crossReport(base, cross) : ''), [base, cross])
  const gapHtml = useMemo(
    () => (checks ? gapReport(checks, base.legacy ?? base) : ''),
    [checks, base]
  )

  const minimumNum = Number.parseFloat(minimumText) || 0
  const hasAvg = useMemo(() => rows.some(r => finite(r.avg)), [rows])
  const selectedRows = useMemo(
    () =>
      filterRows(rows, {
        id: person,
        difference,
        minimum: minimumNum,
        sort,
        basis,
      }),
    [rows, person, difference, minimumNum, sort, basis]
  )

  const resultCounts = useMemo(() => {
    const counts = { matched: 0, missing: 0, extra: 0, beforeOnly: 0 }
    let unresolved = 0
    for (const r of selectedRows) {
      const res = hitResult(r, basis)
      if (res in counts) counts[res] += 1
      if (r.status === 'matched' && r.crit == null) unresolved += 1
    }
    return { ...counts, unresolved }
  }, [selectedRows, basis])

  const doubleMissSamples = useMemo(
    () => (data.samples ?? []).filter(s => s.c6 === '111' && s.iceBursts === '00'),
    [data.samples]
  )
  const doubleMissMean = doubleMissSamples.length
    ? doubleMissSamples.reduce((n, s) => n + s.dps, 0) / doubleMissSamples.length
    : null

  const fieldSampleInfo = useMemo(() => {
    if (!fieldSample) return null
    const changed = (r, s) =>
      r.crit != null && s?.field > 0 && s.layers != null && s.layers !== r.videoLayers
    const s = changed(fieldSample, fieldSample.before) ? fieldSample.before : fieldSample
    const label = s === fieldSample.before ? '修前' : both ? '修后' : '模拟'
    const target = 1.4 + 0.05 * fieldSample.videoLayers
    const estimate = (s.compared * target) / s.field
    return { sample: fieldSample, s, label, target, estimate }
  }, [fieldSample, both])

  const averageMode = basis !== 'tier'
  const legendReading =
    basis === 'c6'
      ? `只统计各版三次六命追击全暴的场次。${before ? `修前 ${before.critical?.count ?? 0} 场、` : ''}${both ? '修后 ' : ''}${data.critical?.count ?? 0} 场，入选种子可能不同。每击按配对场次求均值，额外命中仅列种子 1。`
      : averageMode
        ? `每击仅统计 ${iterations} 场中与原片配对成功的场次，分母逐击变化，不能相加还原全队均值。额外命中仍按单场列出。`
        : `自然单场取种子 ${baseSeed}，${both ? `修前 ${number(before.seedDps)}、修后 ` : ''}${number(seedDps)} DPS。表内按${both ? '同一' : '伤害'}档位诊断，未判断时保留自然单场值。`

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex h-16 w-[min(1152px,93%)] items-center gap-3">
          <a
            href="/"
            className="flex items-center gap-2.5 text-lg font-bold text-foreground no-underline"
          >
            <img src="/star.svg" width="32" height="32" alt="" />
            提瓦特演算室
          </a>
          <nav className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" asChild className="text-primary">
              <a href="/video.html">零命录像核验</a>
            </Button>
            <Button variant="ghost" size="sm" asChild className="text-primary">
              <a href="/">返回计算器</a>
            </Button>
            <Button size="sm" asChild>
              <a href="/?preset=recording">载入录像配装</a>
            </Button>
            <ThemeToggleButton className="text-muted-foreground hover:text-foreground" />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-[min(1152px,93%)] flex-1 space-y-4 pb-6">
        {/* Title bar & quick downloads */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold">木桩原片核验</h1>
          <nav className="ml-auto flex flex-wrap items-center gap-2">
            {timing && <Button variant="outline" size="sm" asChild><a href="#timing">逐帧复核</a></Button>}
            <Button variant="outline" size="sm" asChild>
              <a href="/recording-equipment.md" download>
                <Download className="size-3.5" />
                配装记录
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/recording-frames.tsv" download>
                <Download className="size-3.5" />
                逐帧表
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a
                href={`/recording-${currentScenario?.key ?? 'team'}.txt`}
                download
              >
                <Download className="size-3.5" />
                {currentScenario ? `${currentScenario.name}配置` : '复跑配置'}
              </a>
            </Button>
          </nav>
        </div>

        {/* Scenario switcher */}
        {hasScenarios && (
          <section aria-label="模拟口径" className="space-y-1.5">
            <div
              role="group"
              aria-label="切换模拟口径"
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
            >
              {scenarioList.map(({ name, result: res, duration: dur }, i) => {
                const pressed = i === scenarioIdx
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => handleSelectScenario(i)}
                    className={cn(
                      'grid cursor-pointer gap-1 rounded-xl border px-4 py-3 text-left transition-all duration-150 active:scale-[0.99]',
                      pressed
                        ? 'border-primary bg-[#e7f5f3] text-[#086e68] ring-1 ring-primary shadow-2xs'
                        : 'border-border bg-white hover:border-primary/50 hover:bg-muted/30'
                    )}
                  >
                    <span className="flex flex-wrap items-baseline gap-1.5 text-[15px] font-semibold">
                      {name}
                      <small className="ml-auto text-xs font-normal text-muted-foreground">
                        {res.actions.length} 步 · 辉域 {dur}
                      </small>
                    </span>
                    <span className="flex flex-wrap items-baseline gap-1.5 text-[13px]">
                      自然均值 <b className="text-lg font-bold">{number(res.mean)}</b> DPS
                      <small className="ml-auto text-xs font-normal text-muted-foreground">
                        较原片 {percent(relative(res.mean, res.reported))}
                      </small>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="px-0.5 text-xs text-muted-foreground" aria-live="polite">
              {currentScenario.note} 各口径均与同一版修前结果对照。
            </p>
          </section>
        )}

        {/* Critical cohort highlight */}
        {Boolean(data.critical?.count) && (
          <Card className="border-[#bedbd6]">
            <CardContent className="space-y-2.5 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">三次六命追击都暴击</h2>
                <span className="text-xs text-muted-foreground">
                  {data.critical.count} / {iterations} 场
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto"
                  onClick={() =>
                    downloadCsv(cohortCsv(data), `${scenarioName || 'recording'}-三击全暴场次`)
                  }
                >
                  <Download className="size-3.5" />
                  导出这 {data.critical.count} 场
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#eef8f6] px-4 py-3 text-[13px] text-[#456963] md:grid-cols-4">
                <div>
                  组内平均 DPS
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {number(data.critical.mean)}
                  </strong>
                </div>
                <div>
                  较原片 {number(reported)}
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {percent(relative(data.critical.mean, reported))}
                  </strong>
                </div>
                <div>
                  第 10 至 90 百分位
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {number(data.critical.p10)} – {number(data.critical.p90)}
                  </strong>
                </div>
                <div>
                  达到或超过原片
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {data.critical.atOrAbove} / {data.critical.count} 场
                  </strong>
                </div>
              </div>
              <p className="text-[13px] text-muted-foreground">
                按引擎记录的三次六命追击逐场筛选，其他命中照常判暴。原片两次冰神大招都接近未暴击档。
                {doubleMissSamples.length
                  ? `本组里两次大招也都未暴击的仅 ${doubleMissSamples.length} 场，均值 ${number(doubleMissMean)} DPS（${percent(relative(doubleMissMean, reported))}）。样本很少，仅供对照。`
                  : ''}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Comparison grid: DPS + Actors + Diagnostic aside */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[43fr_57fr]">
          <Card className="flex flex-col justify-between">
            <CardContent className="space-y-3 pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold">全队 DPS</h2>
                <span className="text-xs text-muted-foreground">
                  {seconds(duration)} · {both ? '每版 ' : ''}
                  {number(iterations)} 次模拟
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-primary">
                <strong className="text-4xl font-bold leading-tight">{number(mean)}</strong>
                <b className={cn('text-sm', warnCls(meanDelta))}>
                  {afterLabel}均值较原片 {percent(meanDelta)}
                </b>
              </div>

              <div className="space-y-2">
                {[
                  { label: '原片读数', val: reported, type: 'video' },
                  ...(before ? [{ label: '修前自然均值', val: before.mean, type: 'previous' }] : []),
                  { label: afterLabel + '自然均值', val: mean, type: 'natural' },
                ].map(item => {
                  const diff = relative(item.val, reported)
                  return (
                    <div
                      key={item.label}
                      className={cn(
                        'grid grid-cols-[6.2em_1fr_5em_5em] items-center gap-2 text-right text-[13px]',
                        item.type === 'natural' && 'font-semibold text-primary'
                      )}
                    >
                      <span className="text-left">{item.label}</span>
                      <span className="h-2.5 overflow-hidden rounded-full bg-muted">
                        <i
                          className={cn(
                            'block h-full rounded-full',
                            item.type === 'natural'
                              ? 'bg-primary'
                              : item.type === 'previous'
                                ? 'bg-[#9cb1c1]'
                                : 'bg-[#455f7e]'
                          )}
                          style={{ width: `${(100 * item.val) / peak}%` }}
                        />
                      </span>
                      <b>{number(item.val)}</b>
                      <span className={warnCls(diff)}>
                        {item.type === 'video' ? '基准' : percent(diff)}
                      </span>
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#edf7f5] px-3 py-2 text-[13px] text-[#166960]">
                <span>{afterLabel}自然模拟 P10 – P90</span>
                <b>
                  {number(p10)} – {number(p90)}
                </b>
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>
                  {afterLabel} {iterations} 场中有{' '}
                  {(data.samples ?? []).filter(s => s.dps >= reported).length} 场达到或超过原片 DPS。
                </p>
                <p>
                  原片总伤约 {number(total)} · 最高单击 {number(maxHit)}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-2 pt-4">
              <h2 className="text-base font-semibold">各来源总伤害</h2>
              <div
                className={cn(
                  'hidden items-center gap-2.5 border-b border-border pb-1.5 text-right text-xs text-muted-foreground md:grid',
                  both ? 'grid-cols-[minmax(0,1fr)_repeat(3,6em)]' : 'grid-cols-[minmax(0,1fr)_repeat(2,6em)]'
                )}
              >
                <span className="text-left">配装</span>
                <span>原片</span>
                {both && <span>修前均值</span>}
                <span>{afterLabel || '自然'}均值</span>
              </div>
              <div className="divide-y divide-border">
                {actors.map(a => {
                  const prev = before?.actors?.find(b => b.id === a.id)
                  const diff = relative(a.meanDamage, a.observed)
                  const charObj =
                    a.id === 'reaction'
                      ? null
                      : {
                          name: a.name,
                          element: elementByActorId.get(a.id),
                          image: `/icons/characters/UI_AvatarIcon_${encodeURIComponent(a.id[0].toUpperCase() + a.id.slice(1))}.png`,
                        }
                  return (
                    <div
                      key={a.id}
                      className={cn(
                        'grid grid-cols-3 items-start gap-2 py-2 text-left text-[13px] md:items-center md:text-right',
                        both
                          ? 'md:grid-cols-[minmax(0,1fr)_repeat(3,6em)]'
                          : 'md:grid-cols-[minmax(0,1fr)_repeat(2,6em)]'
                      )}
                    >
                      <div className="col-span-3 flex items-center gap-2 text-left md:col-span-1">
                        {charObj && <Avatar char={charObj} className="!size-9" />}
                        <div className="min-w-0">
                          <b>{a.name}</b>{' '}
                          {a.weapon && (
                            <>
                              <span className="text-xs text-muted-foreground">
                                {a.level} 级 · {a.cons} 命 · 基础天赋 {a.talents.join('/')}
                              </span>
                              <small className="block text-xs text-muted-foreground">
                                {a.weapon} 精 {a.refine} · {a.set}
                              </small>
                            </>
                          )}
                        </div>
                      </div>
                      <div>
                        <span className="block text-[11px] text-muted-foreground md:hidden">原片</span>
                        {number(a.observed)}
                      </div>
                      {both && (
                        <div>
                          <span className="block text-[11px] text-muted-foreground md:hidden">
                            修前均值
                          </span>
                          {number(prev?.meanDamage)}
                        </div>
                      )}
                      <div>
                        <span className="block text-[11px] text-muted-foreground md:hidden">
                          {both ? '修后' : '自然'}均值
                        </span>
                        <b>{number(a.meanDamage)}</b>
                        <small className={cn('block text-xs text-muted-foreground', warnCls(diff))}>
                          {percent(diff)}
                        </small>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>

          <aside className="space-y-2 rounded-2xl bg-[#ecf2f5] px-5 py-3.5 text-[13px] text-[#41576a] lg:col-span-2">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
              <b className="text-foreground">单场档位诊断 DPS</b>
              {before && (
                <div className="text-[#68528f]">
                  修前 <b className="mx-1 text-base text-[#5a4282]">{number(before.matchedDps)}</b>{' '}
                  {percent(relative(before.matchedDps, reported))}
                </div>
              )}
              <div className="text-[#68528f]">
                {afterLabel}{' '}
                <b className="mx-1 text-base text-[#5a4282]">{number(data.matchedDps)}</b>{' '}
                {percent(relative(data.matchedDps, reported))}
              </div>
            </div>
            <p>
              原片未标注每击是否暴击。按来源、元素和时间配对后，
              {before
                ? '两版共用修前推断的暴击档位。未能判断的命中保留各自的自然单场值。'
                : '根据伤害档位推断暴击，未判断时保留自然单场值。'}
              诊断只用于查差，计入模拟额外命中，不补入缺失伤害。
            </p>
            <p>
              <b className="text-foreground">逐击对照</b>　原片 {observedCount} 跳。
              {before
                ? `修前配对 ${beforePaired}，缺失 ${observedCount - beforePaired}，额外 ${beforeExtra}。`
                : ''}
              {afterLabel}配对 {pairedRows.length}，缺失 {observedCount - pairedRows.length}，额外{' '}
              {extraCount}。其中 {inferredRows.length} 跳可推断是否暴击，
              {pairedRows.length - inferredRows.length} 跳未判断。
            </p>
            {data.metrics && (
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-white/80 px-3 py-2 text-xs">
                <b className="text-foreground">逐击加权绝对误差</b>
                <span>
                  两版均配对 {number(data.metrics.count)} 跳　
                  {finite(data.metrics.beforeWape) ? data.metrics.beforeWape.toFixed(2) + '%' : '—'} →{' '}
                  <b className="text-foreground">
                    {finite(data.metrics.wape) ? data.metrics.wape.toFixed(2) + '%' : '—'}
                  </b>
                </span>
                <span>
                  其中固定暴击档位 {number(data.metrics.inferredCount)} 跳　
                  {finite(data.metrics.beforeInferredWape)
                    ? data.metrics.beforeInferredWape.toFixed(2) + '%'
                    : '—'}{' '}
                  →{' '}
                  <b className="text-foreground">
                    {finite(data.metrics.inferredWape)
                      ? data.metrics.inferredWape.toFixed(2) + '%'
                      : '—'}
                  </b>
                </span>
                <small className="w-full text-muted-foreground">
                  修前 → 修后。各击诊断伤害与原片差值的绝对值之和 ÷ 同组原片伤害之和。
                </small>
              </div>
            )}
            <p>
              <b className="text-foreground">大招次数</b>　{afterLabel} {data.completeCount} /{' '}
              {iterations} 场与录像一致，这些场次平均 {number(data.completeMean)} DPS。自然均值保留所有场次。
            </p>
            {Boolean(notes?.length) && (
              <CollapsibleBlock title="核验说明与限制">
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-[#41576a]">
                  {notes.map((n, idx) => (
                    <li key={idx}>{n}</li>
                  ))}
                </ul>
              </CollapsibleBlock>
            )}
          </aside>
        </div>

        {timing && <TimingReview base={base} data={timing} />}

        {/* Key findings */}
        <Card>
          <CardHeader>
            <CardTitle>关键命中</CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                resetFilters()
                setDifference('hud')
                setBasis('tier')
                hitsHeadingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              <Eye className="size-3.5" />
              查看 {keyRows.length} 处画面对照
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {findingRows.map(r => (
                <article
                  key={r.ordinal ?? `${r.t}-${r.name}`}
                  className="rounded-xl bg-muted p-3 text-[13px] leading-relaxed"
                >
                  <b className="block text-xs text-muted-foreground">
                    {seconds(r.t)} · {r.skill?.replace(' · 星超导', '') ?? '未配对'}
                  </b>
                  <div>
                    原片 <strong className="text-xl">{number(r.observed)}</strong>
                  </div>
                  <div>
                    {both ? `修前 ${number(r.before?.compared)} → 修后` : '模拟'}{' '}
                    <b>{number(r.compared)}</b>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    辉域　原片 {number(r.videoLayers)} 层 · 模拟{' '}
                    {both ? `${number(r.before?.layers)} → ` : ''}
                    {number(r.layers)} 层
                  </div>
                  <small className="text-xs font-medium text-primary">
                    {r.crit == null
                      ? '未判暴，保留自然单场值'
                      : `${critText(r)} · 较原片 ${percent(relative(r.compared, r.observed))}`}
                  </small>
                </article>
              ))}
            </div>

            {evidenceHtml && (
              <div
                className="recording-html"
                dangerouslySetInnerHTML={{ __html: evidenceHtml }}
              />
            )}

            {fieldSampleInfo && (
              <CollapsibleBlock title="如何检查极星辉域层数的影响？">
                <p className="text-muted-foreground">
                  {seconds(fieldSampleInfo.sample.t)}这次命中，原片图标为{' '}
                  {fieldSampleInfo.sample.videoLayers} 层，{fieldSampleInfo.label}为{' '}
                  {fieldSampleInfo.s.layers} 层。保持推断的暴击档，只替换辉域倍率，
                  {number(fieldSampleInfo.s.compared)} × {fieldSampleInfo.target.toFixed(2)} ÷{' '}
                  {fieldSampleInfo.s.field.toFixed(2)} ≈ {number(fieldSampleInfo.estimate)}
                  ，与原片 {number(fieldSampleInfo.sample.observed)} 相差约{' '}
                  {number(Math.abs(fieldSampleInfo.estimate - fieldSampleInfo.sample.observed))}{' '}
                  点。试算不计入 DPS。
                </p>
              </CollapsibleBlock>
            )}

            <CollapsibleBlock title="查看第二轮的冻结与攻击力变化">
              <div className="space-y-2.5 text-muted-foreground">
                <p>
                  画面先后出现冻结、星超导与潮湿、再次冻结。仅凭这些标记，无法还原同帧冰、雷、水的附着顺序。
                </p>
                <img
                  src="/recording-reactions.jpg"
                  alt="原片局部，左为冻结，中间显示星超导与潮湿，右为再次冻结"
                  loading="lazy"
                  width="1740"
                  height="720"
                  className="block h-auto w-full rounded-lg border border-border"
                />
                <div className="grid grid-cols-3 text-center text-xs">
                  <span>第 1,531 帧 · 冻结</span>
                  <span>第 1,625 帧 · 潮湿</span>
                  <span>第 1,699 帧 · 冻结</span>
                </div>
                <p>
                  从第 1,690 帧到第 1,707 帧，冰神面板攻击从 5,002.65 降至 4,792.02，再到
                  4,786.03，暴伤从 320.04% 降到 273.24%。面板刷新有延迟，增益失效帧仍有不确定性。
                </p>
              </div>
            </CollapsibleBlock>
          </CardContent>
        </Card>

        {/* Cross validation */}
        {crossHtml && (
          <Card id="cross" aria-label="交叉验证">
            <CardContent className="pt-4">
              <div
                className="recording-html"
                dangerouslySetInnerHTML={{ __html: crossHtml }}
              />
            </CardContent>
          </Card>
        )}

        {/* Historical gap experiments */}
        {gapHtml && (
          <Card id="gaps">
            <CardContent className="pt-3">
              <CollapsibleBlock
                title="历史实验　交叉验证前的 5 次漏击、2 次额外命中与辉域中断"
                className="pt-0"
              >
                <div className="space-y-3">
                  <div
                    id="gap-results"
                    className="recording-html"
                    dangerouslySetInnerHTML={{ __html: gapHtml }}
                  />
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadCsv(
                          probeCsv((base.legacy ?? base).rows, checks),
                          '原片与独立实验逐击对照'
                        )
                      }
                    >
                      <Download className="size-3.5" />
                      导出独立实验逐击对照
                    </Button>
                  </div>
                  <CollapsibleBlock title="查看原片战报和图标变化">
                    <div className="space-y-2.5 text-muted-foreground">
                      <p>
                        战报按从左到右、从上到下排列。原片帧依次为
                        917、938、1,001、1,087、1,666、1,834、1,877、2,408。右栏是反应记录，同一击可以出现两条反应。
                      </p>
                      <img
                        src="/recording-combat-log.jpg"
                        alt="八个时刻的伤害和反应战报"
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                      <p>
                        第 1,802、1,803、1,806、1,807、1,825、1,842 帧。星形图标先从 4 变 5，面板随后变为
                        33%。
                      </p>
                      <img
                        src="/recording-clock.jpg"
                        alt="六帧辉域图标与增伤面板"
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                      <p>
                        53.40 秒冰命中有 1 单位附着。54.24 秒仅有一次雷伤，反应栏出现两条星超导。
                      </p>
                      <img
                        src="/recording-element-log.jpg"
                        alt="原片冰附着和星超导记录"
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                    </div>
                  </CollapsibleBlock>
                </div>
              </CollapsibleBlock>
            </CardContent>
          </Card>
        )}

        {/* Rotation actions */}
        {Boolean(actions.length) && (
          <Card>
            <CardContent className="pt-3">
              <CollapsibleBlock
                title="复现手法与动作帧"
                extra={
                  <Badge variant="secondary" className="ml-1 font-normal">
                    {actions.length} 个动作
                  </Badge>
                }
                className="pt-0"
              >
                <p className="mb-2 text-xs text-muted-foreground">
                  按木桩时间排列。每项列出估计起手、原片帧、单场实际执行时间与判断依据。
                </p>
                <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                  {actions.map((a, idx) => (
                    <div
                      key={idx}
                      className="border-t border-border py-1.5 text-[13px]"
                    >
                      <span className="inline-block min-w-[68px] font-medium text-primary">
                        {seconds(a.t)}
                      </span>
                      <b>{a.name}</b> {a.action}{' '}
                      <span className="text-xs text-muted-foreground">
                        原片帧 {number(a.videoFrame)}
                      </span>
                      <small className="block pl-[68px] text-xs text-muted-foreground">
                        模拟 {seconds(a.simTime)} · {a.source}
                      </small>
                    </div>
                  ))}
                </div>
              </CollapsibleBlock>
            </CardContent>
          </Card>
        )}

        {/* Hit-by-hit breakdown */}
        <Card aria-labelledby="hits-heading">
          <CardHeader className="flex-wrap gap-2">
            <CardTitle id="hits-heading" ref={hitsHeadingRef} className="scroll-mt-20">
              逐击对照
            </CardTitle>
            {hasAvg && (
              <div
                role="group"
                aria-label="逐击对照口径"
                className="inline-flex rounded-lg bg-muted p-0.5"
              >
                {[
                  { id: 'tier', label: '同档诊断' },
                  { id: 'avg', label: '逐击自然均值' },
                  { id: 'c6', label: '三击全暴组' },
                ].map(item => {
                  const pressed = basis === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setBasis(item.id)}
                      className={cn(
                        'cursor-pointer rounded-md px-3 py-1 text-xs transition-all duration-150',
                        pressed
                          ? 'bg-white font-semibold text-primary shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {item.label}
                    </button>
                  )
                })}
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={!selectedRows.length}
              onClick={() =>
                downloadCsv(
                  rowsCsv(selectedRows, scenarioName),
                  `原片逐击对照-${scenarioName}`
                )
              }
            >
              <Download className="size-3.5" />
              导出筛选结果 CSV
            </Button>
          </CardHeader>

          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {legendReading}
              偏差以原片为基准，{both ? '筛选与排序默认看修后，' : ''}
              最低伤害优先取原片。展开可看原片日志出现的帧，帧号从 0 起，不能视为起手帧。
            </p>

            {/* Filters using shadcn Select / Input / Button — zero native <select> */}
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.35fr_1fr_1.2fr_auto] lg:items-end">
              <div className="space-y-1">
                <Label htmlFor="filter-person">伤害来源</Label>
                <Select value={person} onValueChange={setPerson}>
                  <SelectTrigger id="filter-person" className="bg-white">
                    <SelectValue placeholder="全部来源" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">全部来源</SelectItem>
                    {actors.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-difference">对照结果</Label>
                <Select value={difference} onValueChange={setDifference}>
                  <SelectTrigger id="filter-difference" className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部结果</SelectItem>
                    <SelectItem value="hud">原片辉域图标已核对</SelectItem>
                    {both && (
                      <>
                        <SelectItem value="paired">两版单场均配对</SelectItem>
                        <SelectItem value="inferred">均配对且档位固定</SelectItem>
                        <SelectItem value="improved">偏差缩小</SelectItem>
                        <SelectItem value="worse">偏差扩大</SelectItem>
                        <SelectItem value="fixed">修后恢复配对</SelectItem>
                        <SelectItem value="lost">修后失去配对</SelectItem>
                        <SelectItem value="beforeOnly">仅修前模拟额外</SelectItem>
                      </>
                    )}
                    <SelectItem value="flagged">偏差 ≥ 5% 或未配对</SelectItem>
                    <SelectItem value="matched">已配对</SelectItem>
                    <SelectItem value="missing">模拟缺失</SelectItem>
                    <SelectItem value="extra">模拟额外</SelectItem>
                    <SelectItem value="unresolved">配对后仍无法判暴</SelectItem>
                    <SelectItem value="changed">推断与单场暴击不同</SelectItem>
                    <SelectItem value="low">偏低 ≥ 5%</SelectItem>
                    <SelectItem value="high">偏高 ≥ 5%</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-minimum">最低单击伤害</Label>
                <Input
                  id="filter-minimum"
                  type="number"
                  inputMode="numeric"
                  step="any"
                  min="0"
                  placeholder="不限"
                  value={minimumText}
                  onChange={e => setMinimumText(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-sort">排列顺序</Label>
                <Select value={sort} onValueChange={setSort}>
                  <SelectTrigger id="filter-sort" className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="time">按时间</SelectItem>
                    <SelectItem value="damage">伤害从高到低</SelectItem>
                    <SelectItem value="gap">伤害差值绝对值</SelectItem>
                    <SelectItem value="rate">偏差百分比绝对值</SelectItem>
                    {both && <SelectItem value="impact">伤害改变量绝对值</SelectItem>}
                  </SelectContent>
                </Select>
              </div>

              <Button variant="outline" className="w-full lg:w-auto" onClick={resetFilters}>
                <RotateCcw className="size-3.5" />
                重置
              </Button>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-muted-foreground"
              aria-live="polite"
            >
              <b className="text-foreground">
                显示 {selectedRows.length} / {rows.length} 条
              </b>
              <span>
                {both ? '修后' : ''}配对 {resultCounts.matched}
                {averageMode ? '' : `（未判断暴击 ${resultCounts.unresolved}）`} · 缺失{' '}
                {resultCounts.missing} · 模拟额外 {resultCounts.extra}
                {resultCounts.beforeOnly ? ` · 仅修前额外 ${resultCounts.beforeOnly}` : ''}
              </span>
            </div>

            <div className="hidden grid-cols-[6.5em_minmax(0,1fr)_repeat(4,10%)_9.5em] items-center gap-2.5 rounded-lg bg-muted px-2 py-2 text-right text-xs font-semibold text-muted-foreground md:grid">
              <span className="text-left">木桩时间</span>
              <span className="text-left">角色与模拟技能</span>
              <span>原片伤害</span>
              <span>{both ? '修前' : '自然单场'}</span>
              <span>{both ? '修后' : '档位诊断'}</span>
              <span>{both ? '修后减原片' : '诊断减原片'}</span>
              <span className="pr-4">{averageMode ? '配对场次' : '暴击推断'}</span>
            </div>

            {selectedRows.length ? (
              <div className="divide-y divide-border rounded-xl border border-border/80">
                {selectedRows.map((r, idx) => (
                  <HitEntryRow
                    key={r.ordinal ?? `${r.t ?? r.simT}-${r.id}-${idx}`}
                    row={r}
                    basis={basis}
                    hasBefore={both}
                  />
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                没有符合条件的命中，可重置筛选。
              </p>
            )}
          </CardContent>
        </Card>
      </main>

      <footer className="py-5 text-center text-xs text-muted-foreground">
        本地录像复现 ·{' '}
        <a href="/recording.json" download className="underline underline-offset-2">
          下载完整核验数据
        </a>
      </footer>
    </div>
  )
}

function RecordingRoot() {
  const [state, setState] = useState({
    status: 'loading',
    base: null,
    cross: null,
    checks: null,
    catalog: null,
    timing: null,
  })

  useEffect(() => {
    fetch('/recording.json')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('核验数据不可用'))))
      .then(async base => {
        const [cross, checks, catalog, timing] = await Promise.all([
          fetch('/recording-cross.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/recording-checks.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/catalog.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/recording-timing.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
        ])
        setState({ status: 'ready', base, cross, checks, catalog, timing })
      })
      .catch(() => setState({ status: 'error', base: null, cross: null, checks: null, catalog: null, timing: null }))
  }, [])

  if (state.status === 'loading') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-16 text-center text-sm text-primary" role="status">
        正在读取原片核验数据…
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-10">
        <Alert variant="warning">
          无法读取本地核验数据，请确认报告已生成后刷新。
        </Alert>
      </div>
    )
  }
  return (
    <RecordingApp
      base={state.base}
      cross={state.cross}
      checks={state.checks}
      catalog={state.catalog}
      timing={state.timing}
    />
  )
}

createRoot(document.getElementById('root')).render(<RecordingRoot />)
