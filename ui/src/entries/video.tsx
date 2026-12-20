import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, ChevronRight, Download, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { HitAuditSection } from '@/components/video/HitAuditSection'
import { IceComparisonSection } from '@/components/video/IceComparisonSection'
import { VideoEnergySection } from '@/components/video/VideoEnergySection'
import { ThemeToggleButton } from '@/lib/theme'
import { abilityName } from '@public/ability-names.ts'
import { sameTrials } from '@public/video-comparison.ts'
import { withAdaptiveRun } from '@public/video-energy.ts'
import { elementNames, fmt } from '@public/ui.ts'
import '@/styles/shadcn.css'

const titles = { ice: '冰神站场', danica: '达妮卡站场', swirl: '薇斯纳星扩散' }
const keyLabels = {
  attack: 'A · 普攻',
  charge: '重击',
  skill: 'E · 战技',
  hold: '长按 E',
  burst: 'Q · 爆发',
  swap: '切人',
  dash: '冲刺',
  jump: '跳跃',
  wait: '等待',
  unseal2: '裁灭 1',
  unseal3: '裁灭 2',
  unseal4: '裁灭 3',
}
const statusLabels = { missing: '缺失', 'timing-mismatch': '错位', 'unknown-crit': '判暴不明' }
const skillTitle = h => abilityName(h.id, h.ability, h.tag)
const whoName = (people, id) => (people.get(id)?.name ?? id).replace(' (冰元素)', '（冰）')
const sign = x => (x > 0 ? '+' : '')
const percent = x => (x == null ? '—' : sign(x) + x.toFixed(2) + '%')
const statPct = v => (v * 100).toFixed(1) + '%'
const warnCls = x => (Math.abs(x) >= 5 ? 'text-[#b14917] font-semibold' : '')
const isBig = h => h.status !== 'matched' || Math.abs(h.errorPct) >= 5
const seconds = t => t.toFixed(2) + ' s'
const shownDmg = h => (h.status === 'matched' ? fmt(h.compared) : statusLabels[h.status] ?? '—')
const verdictText = h => (h.shared ? '共享' : h.crit == null ? '未知' : h.crit ? '暴击' : '未暴击')

function ActionTurnsList({
  trace,
  accept,
  teamId,
  people,
  showCount,
  onCountText,
}: {
  trace: any
  accept: (a: any) => boolean
  teamId: string
  people: Map<string, any>
  showCount: boolean
  onCountText?: (text: string) => void
}) {
  const list = useMemo(() => trace.actions.filter(accept), [trace.actions, accept])
  useEffect(() => {
    if (showCount) {
      onCountText?.(
        `${teamId === 'ice' ? '固定轴 · ' : ''}修正后 · 种子 ${trace.seed} · ${list.length} 个动作`
      )
    }
  }, [showCount, teamId, trace.seed, list.length, onCountText])

  const runs = useMemo(() => {
    const out = []
    for (const a of list) {
      if (!out.length || a.id !== out.at(-1).id || a.action === 'swap') {
        out.push({ id: a.id, actions: [] })
      }
      out.at(-1).actions.push(a)
    }
    return out
  }, [list])

  return (
    <div className="space-y-2">
      <p className="px-5 pt-3 text-xs text-muted-foreground">
        时间为模拟输入相对打桩起点的秒数。动作受充能和冷却限制，实际命中可能延后。
      </p>
      {runs.length ? (
        <div className="divide-y divide-muted">
          {runs.map(({ id, actions }, idx) => {
            const c = people.get(id)
            return (
              <div
                key={idx}
                className={cn(
                  c?.element,
                  'grid grid-cols-1 gap-2 px-5 py-3 text-[13px] md:grid-cols-[145px_1fr] md:items-start'
                )}
              >
                <strong className="flex items-center gap-2 pt-1 text-[var(--tone)]">
                  <Avatar char={c} />
                  {whoName(people, id)}
                </strong>
                <div className="flex flex-wrap gap-1.5">
                  {actions.map((a, j) => (
                    <span
                      key={j}
                      className={cn(
                        'rounded-lg px-2.5 py-1.5 text-xs',
                        a.action === 'burst'
                          ? 'bg-[var(--pastel)] font-semibold text-[var(--tone)]'
                          : 'bg-muted text-foreground'
                      )}
                    >
                      <small className="block text-[11px] font-normal text-muted-foreground">
                        {seconds(a.t)}
                      </small>
                      {keyLabels[a.action] ?? a.action.replace('unseal', '解封 ')}
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">没有记录到动作</p>
      )}
    </div>
  )
}

function InitialPanelsGrid({ trace, source, people, gear }) {
  return (
    <div className="space-y-3 px-5 py-3">
      <p className="text-xs text-muted-foreground">
        模拟第 0 帧 · 天赋含命座加成。装备按视频面板总词条还原。
        {source.warmupFrames
          ? `本场打桩前有 ${source.warmupFrames} 帧准备时间（60 帧/秒）。`
          : ''}
      </p>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries<any>(trace.initial).map(([id, p]) => {
          const c = people.get(id)
          const b = source.builds?.[id]
          const w = b ? gear.get(b.weapon) : null
          const s = b ? gear.get(b.set) : null
          const values = {
            生命值: fmt(p.hp),
            攻击力: fmt(p.atk),
            防御力: fmt(p.def),
            元素精通: fmt(p.em),
            暴击率: statPct(p.cr),
            暴击伤害: statPct(p.cd),
            元素充能效率: statPct(p.er),
            [elementNames[c.element] + '元素伤害']: statPct(p[c.element]),
            通用增伤: statPct(p.dmg),
            初始能量: fmt(p.energy),
          }
          return (
            <div
              key={id}
              className={cn(
                c.element,
                'overflow-hidden rounded-xl border border-border bg-white pb-2'
              )}
            >
              <strong className="mb-1.5 flex items-center gap-2 bg-[color-mix(in_srgb,var(--pastel),white_42%)] px-3.5 py-2.5 text-sm">
                <Avatar char={c} />
                {whoName(people, id)}
              </strong>
              {b && (
                <div className="space-y-1 border-b border-border pb-1.5 mb-1.5">
                  <div className="flex items-center px-3.5 py-0.5 text-[13px] text-muted-foreground">
                    等级 / 命座
                    <b className="ml-auto text-foreground">
                      {b.level} 级 · {b.cons} 命
                    </b>
                  </div>
                  <div className="flex items-center px-3.5 py-0.5 text-[13px] text-muted-foreground">
                    天赋 A/E/Q
                    <b className="ml-auto text-foreground">{b.effective.join(' / ')}</b>
                  </div>
                  {[
                    [w, b.weapon, `${b.weaponLevel} 级 精${b.refine}`],
                    [s, b.set, '4 件'],
                  ].map(([g, gid, label], idx) => (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center gap-1.5 px-3.5 py-0.5 text-[13px]"
                    >
                      {g?.image && (
                        <img alt="" src={g.image} className="size-7 object-contain" />
                      )}
                      <b className="text-foreground">{g?.name ?? gid}</b>
                      <span className="ml-auto text-xs text-muted-foreground">{label}</span>
                    </div>
                  ))}
                </div>
              )}
              {Object.entries(values).map(([label, v]) => (
                <div
                  key={label}
                  className="flex items-center px-3.5 py-1 text-[13px] text-muted-foreground"
                >
                  <span>{label}</span>
                  <b className="ml-auto text-foreground">{v}</b>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ShotDetailRow({ hit: h, oldHit, fps, people }) {
  const [open, setOpen] = useState(false)
  const frames = Math.round(h.offset * fps)
  const delta = Number.isFinite(frames) ? sign(frames) + frames + ' 帧' : '—'
  const last = h.failedChecks?.at(-1)
  const extra = last
    ? `${seconds(h.failedChecks[0].t)} 至 ${seconds(last.t)}，检查 Q 共 ${h.failedChecks.length} 次，末次能量 ${last.value.toFixed(2)} / ${last.need}`
    : h.raw == null
      ? '未找到对应命中'
      : `模拟命中 ${seconds(h.simulatedTime)} · 原始伤害 ${fmt(h.raw)}（${
          h.shared ? '共享' : h.simulatedCrit == null ? '未知' : h.simulatedCrit ? '暴击' : '未暴击'
        }）`
  const c = people.get(h.id)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'border-t border-[#edf1f2]',
        isBig(h) && 'bg-[#fff9f2] shadow-[inset_3px_0_#e6ac65]'
      )}
    >
      <CollapsibleTrigger
        className={cn(
          'grid w-full cursor-pointer items-center gap-2.5 px-5 py-2.5 text-right text-[13px] transition-colors hover:bg-[#097a740a]',
          'grid-cols-[58px_minmax(160px,2.2fr)_repeat(6,minmax(0,1fr))_14px]',
          open && 'bg-[#097a740a]'
        )}
      >
        <span className="text-left text-muted-foreground">{seconds(h.t)}</span>
        <span className="flex min-w-0 items-center gap-2 text-left font-semibold">
          {c && <Avatar char={c} className="!size-7" />}
          <span className="min-w-0 truncate">
            {whoName(people, h.id)}
            <small className="block truncate text-xs font-normal text-muted-foreground">
              {skillTitle(h)}
            </small>
          </span>
        </span>
        <span className="text-xs text-muted-foreground">{verdictText(h)}</span>
        <span>{fmt(h.damage)}</span>
        <span>{shownDmg(oldHit)}</span>
        <b>{shownDmg(h)}</b>
        <strong className={warnCls(h.errorPct)}>{percent(h.errorPct)}</strong>
        <span className="text-xs text-muted-foreground">{delta}</span>
        <ChevronRight
          className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-5 pb-3 pt-1 text-xs text-muted-foreground break-words">
        {extra} · 视频第 {h.ordinal} 次 · {skillTitle(h)}
        {h.videoFrame != null && ` · 录像帧 ${h.videoFrame}`}
      </CollapsibleContent>
    </Collapsible>
  )
}

function VideoApp({ results, catalog }) {
  const people = useMemo(
    () => new Map<string, any>(catalog.characters.map((c: any) => [c.id, c])),
    [catalog.characters]
  )
  const gear = useMemo(
    () => new Map([...catalog.weapons, ...catalog.sets].map(g => [g.id, g])),
    [catalog.weapons, catalog.sets]
  )

  const parseHash = () => {
    const h = location.hash.slice(1)
    if (h === 'ice-energy' || h === 'ice-adaptive') {
      return { teamId: 'ice', view: 'energy', adaptive: h === 'ice-adaptive' }
    }
    return {
      teamId: results.cases.find(c => c.id === h)?.id ?? results.cases[0].id,
      view: 'hits',
      adaptive: false,
    }
  }

  const [route, setRoute] = useState(parseHash)
  const [person, setPerson] = useState('')
  const [outliers, setOutliers] = useState(false)
  const [legacyOpen, setLegacyOpen] = useState(route.view === 'energy')
  const [countText, setCountText] = useState('')

  const [auditData, setAuditData] = useState(null)
  const [iceEnergy, setIceEnergy] = useState(null)
  const [icePolicy, setIcePolicy] = useState(null)
  const replayRef = useRef(null)

  useEffect(() => {
    const onHash = () => {
      const next = parseHash()
      setRoute(next)
      setPerson('')
      setOutliers(false)
      if (next.teamId === 'ice' && next.view === 'energy') setLegacyOpen(true)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [results])

  const team = results.cases.find(c => c.id === route.teamId) ?? results.cases[0]
  const isIce = team.id === 'ice'

  // Lazy load ice validation JSONs
  useEffect(() => {
    if (!isIce) return
    if (auditData == null) {
      setAuditData('loading')
      fetch('/video-audit.json')
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(setAuditData)
        .catch(() => setAuditData('error'))
    }
    if (iceEnergy == null) {
      setIceEnergy('loading')
      fetch('/video-energy.json')
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(setIceEnergy)
        .catch(() => setIceEnergy('error'))
    }
    if (icePolicy == null) {
      setIcePolicy('loading')
      fetch('/video-policy.json')
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(setIcePolicy)
        .catch(() => setIcePolicy('error'))
    }
  }, [isIce])

  useEffect(() => {
    if (route.view === 'energy') {
      replayRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [route.view, iceEnergy, auditData])

  const energyData = useMemo(() => {
    if (!iceEnergy || iceEnergy === 'loading' || iceEnergy === 'error') return iceEnergy
    const pol = icePolicy && icePolicy !== 'loading' && icePolicy !== 'error' ? icePolicy : null
    return pol && sameTrials(team, results, pol) ? withAdaptiveRun(iceEnergy, pol) : iceEnergy
  }, [iceEnergy, icePolicy, team, results])

  // Summary cards for non-ice or inside legacy collapsible
  const summaryCards = useMemo(() => {
    const { video: b, after: a, measuredDps: actual, reportedDps, duration } = team
    const max = Math.max(actual, a.meanDps, b.meanDps)
    const bars = [
      [reportedDps != null ? '视频读数' : '实测反算', actual, null, 'real'],
      ['修正前', a.meanDps, a.errorPct, 'old'],
      ['修正后', b.meanDps, b.errorPct, 'now'],
    ]
    const ids = Object.keys(b.characters).sort(
      (x, y) => b.characters[y].damage - b.characters[x].damage
    )
    const ceiling = Math.max(
      1,
      ...(Object.values(team.actual) as number[]),
      ...ids.map(id => b.characters[id].damage)
    )
    return (
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[42fr_58fr]">
        <Card className="p-5 space-y-2.5 text-[13px]">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">
              {isIce ? '固定轴 · ' : ''}全队 DPS
            </h2>
            <span className="ml-auto text-xs text-muted-foreground">
              {duration} 秒 · 每版 {results.count} 次模拟
            </span>
          </div>
          <div className="flex items-baseline gap-3 text-primary font-semibold">
            <strong className="text-4xl font-bold tracking-tight">{fmt(b.meanDps)}</strong>
            <span className={warnCls(b.errorPct)}>较实测 {percent(b.errorPct)}</span>
          </div>
          {bars.map(([label, v, err, kind]) => (
            <div
              key={label}
              className="grid min-h-8 grid-cols-[54px_1fr_65px_64px] items-center gap-2.5 text-right"
            >
              <span className="text-left">{label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-[#f0f3f5]">
                <i
                  className={cn(
                    'block h-full rounded-full',
                    kind === 'real' ? 'bg-[#415d7c]' : kind === 'old' ? 'bg-[#aebcc8]' : 'bg-primary'
                  )}
                  style={{ width: `${(100 * v) / max}%` }}
                />
              </div>
              <b>{fmt(v)}</b>
              <span className={cn('text-xs text-muted-foreground', err != null && warnCls(err))}>
                {err == null ? '基准' : percent(err)}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            修正后 P10–P90　{fmt(b.p10)} – {fmt(b.p90)} DPS
          </p>
        </Card>

        <Card className="p-5 space-y-2 text-[13px]">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">
              {isIce ? '固定轴 · ' : ''}个人总伤
            </h2>
            <span className="ml-auto text-xs text-muted-foreground">Q 次数为模拟均值</span>
          </div>
          <div className="grid grid-cols-[minmax(120px,1.45fr)_1fr_1fr_.8fr_1fr] items-center gap-2.5 py-1 text-right text-xs text-muted-foreground">
            <span className="text-left">角色</span>
            <span>实测</span>
            <span>修正后</span>
            <span>误差</span>
            <span>Q 前 → 后</span>
          </div>
          <div className="divide-y divide-muted">
            {ids.map(id => {
              const observed = team.actual[id]
              const now = b.characters[id]
              const old = a.characters[id]
              const c = people.get(id)
              return (
                <div
                  key={id}
                  className="grid min-h-12 grid-cols-[minmax(120px,1.45fr)_1fr_1fr_.8fr_1fr] items-center gap-2.5 text-right"
                >
                  <div className="flex min-w-0 items-center gap-2 text-left">
                    <Avatar char={c} />
                    <span className="truncate">{whoName(people, id)}</span>
                  </div>
                  <div>
                    {observed == null ? '—' : fmt(observed)}
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#f0f3f5]">
                      <i
                        className="block h-full bg-[#415d7c]"
                        style={{ width: `${(100 * (observed ?? 0)) / ceiling}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    {fmt(now.damage)}
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#f0f3f5]">
                      <i
                        className="block h-full bg-primary"
                        style={{ width: `${(100 * now.damage) / ceiling}%` }}
                      />
                    </div>
                  </div>
                  <span className={warnCls(now.errorPct)}>{percent(now.errorPct)}</span>
                  <span className="whitespace-nowrap">
                    {old.meanQ.toFixed(2)} → {now.meanQ.toFixed(2)}
                  </span>
                </div>
              )
            })}
          </div>
        </Card>

        {ids
          .filter(id => b.characters[id].bursts?.length > 1)
          .map(id => (
            <Card
              key={id}
              className="col-span-full flex flex-wrap gap-x-5 gap-y-1.5 px-4 py-2.5 text-[13px] text-muted-foreground"
            >
              <b className="text-foreground">{whoName(people, id)}开 Q 次数与全队 DPS</b>
              {b.characters[id].bursts.map((g, i) => (
                <span key={i}>
                  {g.n} 次　<strong className="text-primary">{fmt(g.meanDps)}</strong>（{g.count}{' '}
                  组）
                </span>
              ))}
            </Card>
          ))}
      </div>
    )
  }, [team, isIce, results.count, people])

  const filteredHits = useMemo(() => {
    const t = team.video.trace
    const out = []
    const errors = []
    t.hits.forEach((h, i) => {
      if ((person && h.id !== person) || (outliers && !isBig(h))) return
      out.push({ h, oldHit: team.after.trace.hits[i] })
      if (h.errorPct != null) errors.push(Math.abs(h.errorPct))
    })
    errors.sort((a, b) => a - b)
    const mid = errors.length / 2
    const median = errors.length
      ? (errors[Math.floor(mid)] + errors[Math.ceil(mid) - 1]) / 2
      : null
    return {
      rows: out,
      total: t.hits.length,
      medianText: `显示 ${out.length} / ${t.hits.length} 条 · 所选标注绝对误差中位数 ${median == null ? '—' : median.toFixed(2) + '%'}`,
    }
  }, [team, person, outliers])

  const baselineContent = (
    <div className="space-y-4">
      {isIce && (
        <IceComparisonSection
          team={team}
          batch={results}
          energy={iceEnergy}
          policy={icePolicy}
        />
      )}

      {isIce ? (
        <Collapsible>
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
            <ChevronDown className="size-4" />
            固定轴 · 角色修正前后、个人总伤与 Q 次数
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2.5 space-y-2.5">
            <p className="text-xs text-muted-foreground">
              下表的修正前后只比较角色动作与伤害校准。两版均使用同一套充能机制和固定手法。
            </p>
            {summaryCards}
          </CollapsibleContent>
        </Collapsible>
      ) : (
        summaryCards
      )}

      <Card ref={replayRef} className="overflow-hidden">
        <Tabs
          value={route.view}
          onValueChange={tab => {
            if (tab === 'energy' || route.view === 'energy') {
              history.replaceState(null, '', tab === 'energy' ? '#ice-energy' : '#ice')
            }
            setRoute(r => ({ ...r, view: tab }))
          }}
          className="gap-0"
        >
          <div className="border-b border-border bg-muted/25 px-5 py-1.5">
            <TabsList aria-label="重放数据">
              <TabsTrigger value="hits">逐击对照</TabsTrigger>
              <TabsTrigger value="actions">动作时间表</TabsTrigger>
              <TabsTrigger value="initial">初始面板</TabsTrigger>
              {isIce && <TabsTrigger value="energy">逐帧充能</TabsTrigger>}
            </TabsList>
          </div>

          {route.view !== 'initial' && route.view !== 'energy' && (
            <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
              <div className="w-40">
                <Select value={person} onValueChange={setPerson}>
                  <SelectTrigger size="sm" aria-label="按角色筛选">
                    <SelectValue placeholder="全部角色" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">全部角色</SelectItem>
                    {Object.keys(team.video.characters).map(id => (
                      <SelectItem key={id} value={id}>
                        {whoName(people, id)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {route.view === 'hits' && (
                <label className="flex cursor-pointer items-center gap-2 text-[13px] select-none">
                  <Checkbox
                    aria-label="仅看误差 ≥ 5% 或未匹配"
                    checked={outliers}
                    onCheckedChange={v => setOutliers(Boolean(v))}
                  />
                  仅看误差 ≥ 5% 或未匹配
                </label>
              )}
              <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
                {route.view === 'hits' ? filteredHits.medianText : countText}
              </span>
            </div>
          )}

          <TabsContent value="hits" className="pb-3">
            <div className="space-y-1.5 px-5 py-3 text-xs text-muted-foreground">
              <p>
                按同角色、技能和序号比对，冰神 Q 按前后 2
                秒内唯一命中匹配。仅按已标注的暴击状态换算非共享单击，整队 DPS 保留原始结果。帧差按{' '}
                {team.fps} 帧/秒换算，正数表示较晚，偏移超过 {results.maxOffset}{' '}
                秒标记错位。展开可看原始值。
              </p>
              {isIce && (
                <p>
                  下表为固定轴角色修正前后对照。录像开场达妮卡攻击力 2,837，战报面板为
                  2,473。模拟从零能量、无前轮增益开始。
                  <a href="#ice-energy" className="ml-1 text-primary hover:underline">
                    查看每轮 Q 前的逐帧充能
                  </a>
                </p>
              )}
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="grid grid-cols-[58px_minmax(160px,2.2fr)_repeat(6,minmax(0,1fr))_14px] gap-2.5 bg-muted px-5 py-2 text-right text-xs font-medium text-muted-foreground">
                  <span className="text-left">桩计时</span>
                  <span className="text-left">角色与技能</span>
                  <span>视频判暴</span>
                  <span>实测</span>
                  <span>修正前</span>
                  <span>修正后</span>
                  <span>误差</span>
                  <span>帧差</span>
                  <span />
                </div>
                {filteredHits.rows.length ? (
                  filteredHits.rows.map(({ h, oldHit }, i) => (
                    <ShotDetailRow
                      key={i}
                      hit={h}
                      oldHit={oldHit}
                      fps={team.fps}
                      people={people}
                    />
                  ))
                ) : (
                  <p className="py-10 text-center text-sm text-muted-foreground">没有符合当前条件的标注</p>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="actions" className="pb-3">
            <ActionTurnsList
              trace={team.video.trace}
              accept={a => !person || a.id === person}
              teamId={team.id}
              people={people}
              showCount={route.view === 'actions'}
              onCountText={setCountText}
            />
          </TabsContent>

          <TabsContent value="initial" className="pb-3">
            <InitialPanelsGrid
              trace={team.video.trace}
              source={team}
              people={people}
              gear={gear}
            />
          </TabsContent>

          {isIce && (
            <TabsContent value="energy">
              <VideoEnergySection
                data={energyData}
                people={people}
                initialAdaptive={route.adaptive}
              />
            </TabsContent>
          )}
        </Tabs>
      </Card>
    </div>
  )

  const extraAuditStages =
    auditData && auditData !== 'loading' && auditData !== 'error' && auditData.rotation ? (
      <>
        <AuditCollapsible
          title="原片配装与开场面板"
          content={
            <InitialPanelsGrid
              trace={auditData.rotation}
              source={auditData.rotation}
              people={people}
              gear={gear}
            />
          }
        />
        <AuditCollapsible
          title={`固定轴复跑 · ${auditData.rotation.actions.length} 个动作 · ${auditData.rotation.casts.length} 次 Q`}
          content={
            <>
              <p className="text-xs text-muted-foreground">
                按原片推定按键。种子 {auditData.seed}{' '}
                用于复现相同开大次数。能量、冷却与动作锁由引擎判定。
              </p>
              <ActionTurnsList
                trace={auditData.rotation}
                accept={() => true}
                teamId={team.id}
                people={people}
                showCount={false}
              />
            </>
          }
        />
      </>
    ) : null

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
          <nav className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="sm" asChild className="text-primary">
              <a href="/recording.html">六命冰神打桩核验</a>
            </Button>
            <Button variant="ghost" size="sm" asChild className="text-primary">
              <a href="/">返回计算器</a>
            </Button>
            <ThemeToggleButton className="text-muted-foreground hover:text-foreground" />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-[min(1152px,93%)] flex-1 space-y-4 pb-6">
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold">实机核验</h1>
          <nav className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" asChild>
              <a href={`/?video=${encodeURIComponent(team.id)}`}>在计算器中载入此队</a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a
                download
                href={isIce ? '/video-audit.json' : `/video-${encodeURIComponent(team.id)}.txt`}
              >
                <Download className="size-4" />
                {isIce ? '下载逐击数据' : '下载配置'}
              </a>
            </Button>
            <Button size="sm" asChild>
              <a href={team.url} target="_blank" rel="noreferrer">
                <Play className="size-3.5 fill-current" />
                原视频
              </a>
            </Button>
          </nav>
        </div>

        {/* Team switcher */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="切换实测队伍">
          {results.cases.map(c => {
            const pressed = c.id === team.id
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => {
                  location.hash = c.id
                }}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-between gap-2 rounded-2xl border px-3 py-3 font-semibold transition-all duration-150 sm:flex-row sm:px-4 active:scale-[0.99]',
                  pressed
                    ? 'border-primary bg-[#e7f6f3] text-[#066d66] shadow-2xs'
                    : 'border-border bg-white hover:border-[#84bcb6] hover:bg-muted/30'
                )}
              >
                <span className="text-xs sm:text-sm">{titles[c.id] ?? c.id}</span>
                <span className="flex pl-2">
                  {Object.keys(c.video.characters).map(id => (
                    <Avatar
                      key={id}
                      char={people.get(id)}
                      className="-ml-2 !size-7 sm:!size-9 border-2 border-white"
                    />
                  ))}
                </span>
              </button>
            )
          })}
        </div>

        {isIce ? (
          <>
            <HitAuditSection
              data={auditData}
              people={people}
              extraStages={extraAuditStages}
            />
            <Collapsible open={legacyOpen} onOpenChange={setLegacyOpen} className="pt-2">
              <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 text-[13px] font-medium text-primary hover:underline">
                <ChevronDown
                  className={cn('size-4 transition-transform', legacyOpen && 'rotate-180')}
                />
                手法优化实验（旧版基线）
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    以下实验沿用旧引擎和旧版录像读数。多场平均 DPS
                    只用于比较手法，命中时间和伤害以上方原片标注为准。
                  </span>
                  <a
                    href="/video-ice.txt"
                    download
                    className="ml-auto whitespace-nowrap text-primary hover:underline"
                  >
                    下载固定轴
                  </a>
                </div>
                {baselineContent}
              </CollapsibleContent>
            </Collapsible>
          </>
        ) : (
          baselineContent
        )}
      </main>

      <footer className="py-5 text-center text-xs text-muted-foreground">
        非官方模拟工具 · 基于公开录像复现，配装与按键时机可能存在误差 ·{' '}
        <a href="/video-results.json" download className="underline underline-offset-2">
          下载录像对照数据
        </a>
      </footer>
    </div>
  )
}

function AuditCollapsible({ title, content }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-[13px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{content}</CollapsibleContent>
    </Collapsible>
  )
}

function VideoRoot() {
  const [loaded, setLoaded] = useState({ status: 'loading', results: null, catalog: null })

  useEffect(() => {
    Promise.all([
      fetch('/video-results.json').then(r => (r.ok ? r.json() : Promise.reject())),
      fetch('/catalog.json').then(r => (r.ok ? r.json() : Promise.reject())),
    ])
      .then(([results, catalog]) => setLoaded({ status: 'ready', results, catalog }))
      .catch(() => setLoaded({ status: 'error', results: null, catalog: null }))
  }, [])

  if (loaded.status === 'loading') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-16 text-center text-sm text-primary">
        正在读取实测数据…
      </div>
    )
  }
  if (loaded.status === 'error') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-10">
        <Alert variant="warning">
          核验数据加载失败，请先运行 bun run validate:video 再刷新。
        </Alert>
      </div>
    )
  }
  return <VideoApp results={loaded.results} catalog={loaded.catalog} />
}

createRoot(document.getElementById('root')).render(<VideoRoot />)
