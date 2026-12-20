import React, { useMemo, useState } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { dec, elementNames } from '@public/ui.ts'
import { productionGroups } from '@public/energy.ts'

const seconds = f => (f / 60).toFixed(2) + 's'
const amount = v => Number(v.toFixed(2))
const numberFmt = n => (Number.isFinite(n) ? String(+n.toFixed(2)) : '—')
const changeFmt = n => (Math.abs(n) < 1e-8 ? '0' : n > 0 ? '+' + numberFmt(n) : numberFmt(n))
const overflows = r => r.overflow > 1e-8
const sumKey = (rows, key) => rows.reduce((v, row) => v + (row[key] ?? 0), 0)
const isParticle = e => e.type === 'particle'
const isPending = e => isParticle(e) && !e.recipients.length

const sourcesMap = {
  skill: '技能与天赋',
  team: '共鸣',
  equipment: '装备',
  enemy: '敌人掉落',
  normal: '普通回能',
  other: '其他',
}
const sourceKind = kind =>
  kind === 'set' || kind === 'weapon' ? 'equipment' : Object.hasOwn(sourcesMap, kind) ? kind : 'other'

function batches(events) {
  const rows = []
  for (const e of events) {
    const last = rows.at(-1)
    if (
      e.type === 'direct' &&
      last?.type === 'direct' &&
      last.frame === e.frame &&
      last.key === e.key &&
      last.source === e.source &&
      last.label === e.label &&
      !last.recipients.some(a => e.recipients.some(b => a.index === b.index))
    ) {
      last.recipients.push(...e.recipients)
    } else {
      rows.push({ ...e, recipients: [...e.recipients] })
    }
  }
  return rows
}

function JumpStampButton({ frame, label, total, onJump }) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= total) return null
  return (
    <button
      type="button"
      title={`${label} · 第 ${frame} 帧`}
      aria-label={`跳到${label} ${seconds(frame)}，第 ${frame} 帧`}
      onClick={() => onJump(frame)}
      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-primary transition-colors hover:bg-[#dcf0ed] hover:underline"
    >
      {(label === '产球' || label === '接球') && (
        <span className="text-[11px] text-[#586f7e]">{label[0]}</span>
      )}
      {seconds(frame)}
    </button>
  )
}

function EnergyLogEntry({ entry: e, chars, total, onJump }) {
  const [open, setOpen] = useState(false)
  const pending = isPending(e)
  const particle = isParticle(e)
  const isElement = Object.hasOwn(elementNames, e.element)
  const tag = particle
    ? (isElement ? elementNames[e.element] : '无元素') + '微粒 × ' + numberFmt(e.count)
    : e.resource ?? (e.type === 'drain' ? '扣能' : '直充')

  const rows = e.recipients
  const target =
    rows.length === 1
      ? chars[rows[0].index]?.name
      : rows.length === chars.length
        ? '全队'
        : `${rows.length} 人`
  const actual = sumKey(rows, 'delta')
  const lost = sumKey(rows.filter(overflows), 'overflow')

  const notes = []
  if (particle) {
    notes.push(e.produced != null ? `产球第 ${e.produced} 帧` : '产球时刻未记录')
    if (pending) {
      notes.push(`预计 ${seconds(e.frame)} 抵达，已超出模拟时长，未计入回能`)
    } else {
      notes.push(`接球第 ${e.frame} 帧`)
      if (e.produced != null) notes.push(`间隔 ${e.frame - e.produced} 帧`)
      if (e.active != null) notes.push(`前台 ${chars[e.active].name}`)
    }
  } else {
    notes.push(`${e.resource ?? '元素能量'} · 第 ${e.frame} 帧`)
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'grid grid-cols-[74px_minmax(0,1fr)] md:grid-cols-[146px_minmax(0,1fr)] items-center gap-x-2 border-b border-[#e6edef] px-2 transition-colors',
        open ? 'bg-[#f4f9f9]' : 'hover:bg-[#f4f9f9]'
      )}
    >
      <div className="flex flex-wrap items-center gap-0.5 py-2">
        {particle && e.produced !== e.frame ? (
          <>
            <JumpStampButton frame={e.produced} label="产球" total={total} onJump={onJump} />
            {pending ? (
              <small className="ml-1 text-xs text-[#a75016]">未接球</small>
            ) : (
              <JumpStampButton frame={e.frame} label="接球" total={total} onJump={onJump} />
            )}
          </>
        ) : (
          <JumpStampButton
            frame={e.frame}
            label={particle ? '产球与接球' : '结算'}
            total={total}
            onJump={onJump}
          />
        )}
      </div>

      <CollapsibleTrigger className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto_14px] md:grid-cols-[minmax(0,1fr)_minmax(94px,.55fr)_78px_66px_14px] items-center gap-2.5 py-2.5 text-right text-[13px] text-foreground">
        <span className="text-left">
          <span className="font-medium">{e.label}</span>
          <small className={cn(isElement && e.element, 'mt-0.5 block text-xs text-[var(--tone,#586f7e)]')}>
            {tag}
          </small>
        </span>
        <span className="hidden md:block text-left">
          {pending ? '模拟结束' : target}
          {particle && e.active != null && (
            <small className="mt-0.5 block text-xs text-[#586f7e]">
              {rows.length === 1
                ? e.active === rows[0].index
                  ? '前台'
                  : '后台'
                : `前台 ${chars[e.active].name}`}
            </small>
          )}
        </span>
        <strong className={actual < 0 ? 'text-[#91521c]' : 'text-primary font-semibold'}>
          {pending ? '—' : changeFmt(actual)}
        </strong>
        <span className={cn('hidden md:inline', lost > 0 ? 'text-[#a75016]' : 'text-[#586f7e]')}>
          {pending || !lost ? '—' : numberFmt(lost)}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 justify-self-center text-[#657e8e] transition-transform duration-150',
            open && 'rotate-180'
          )}
        />
      </CollapsibleTrigger>

      <CollapsibleContent className="col-span-full mb-2.5 rounded-lg bg-white px-3 py-2.5 text-left text-xs">
        <div className="pb-1.5 text-[#586f7e]">{notes.join(' · ')}</div>
        {!pending && (
          <>
            <div className="hidden md:grid grid-cols-[minmax(104px,1fr)_.7fr_minmax(155px,1.25fr)_.7fr_.65fr_.6fr] gap-2.5 py-1.5 text-right text-[#586f7e]">
              <span className="text-left">角色</span>
              <span>充能效率</span>
              <span>结算前 → 结算后 / 上限</span>
              <span>计入上限前</span>
              <span>实际变化</span>
              <span>溢出</span>
            </div>
            {rows.map((r, idx) => (
              <div
                key={idx}
                className="grid grid-cols-3 gap-2 border-t border-[#e6edef] py-2 text-right md:grid-cols-[minmax(104px,1fr)_.7fr_minmax(155px,1.25fr)_.7fr_.65fr_.6fr] md:items-center"
              >
                <strong className="col-span-2 text-left md:col-span-1">
                  {chars[r.index]?.name}
                  {typeof r.active === 'boolean' && (
                    <small
                      className={cn(
                        'ml-1.5 inline-block text-[11px] font-normal',
                        r.active ? 'font-semibold text-primary' : 'text-[#586f7e]'
                      )}
                    >
                      {r.active ? '前台' : '后台'}
                    </small>
                  )}
                </strong>
                {!e.resource && r.max === 0 ? (
                  <span className="col-span-full md:col-span-5 text-left md:text-right text-[#586f7e]">
                    该角色不使用元素能量
                  </span>
                ) : (
                  <>
                    <span>{r.er == null ? '—' : numberFmt(r.er * 100) + '%'}</span>
                    <span className="col-span-3 md:col-span-1">
                      {numberFmt(r.pre)} → {numberFmt(r.post)} / {numberFmt(r.max)}
                    </span>
                    <span>{changeFmt(r.amount)}</span>
                    <span className={r.delta < 0 ? 'text-[#91521c]' : 'text-primary font-semibold'}>
                      {changeFmt(r.delta)}
                    </span>
                    <span className={overflows(r) ? 'text-[#a75016]' : ''}>
                      {numberFmt(r.overflow)}
                    </span>
                  </>
                )}
              </div>
            ))}
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function EnergyLogView({ events, chars, totalFrames, onJump }) {
  const [kind, setKind] = useState('')
  const [actor, setActor] = useState('')
  const [type, setType] = useState('')
  const [onlyOverflow, setOnlyOverflow] = useState(false)
  const [limit, setLimit] = useState(24)

  const rows = useMemo(() => batches(events ?? []), [events])
  const typesMap = useMemo(() => {
    const map = { particle: '微粒', direct: '直充', drain: '扣能' }
    for (const e of rows) if (e.resource) map[e.resource] = e.resource
    return map
  }, [rows])

  const filtered = useMemo(() => {
    const out = []
    for (const row of rows) {
      if (kind && sourceKind(row.kind) !== kind) continue
      if (type && (row.resource ?? row.type) !== type) continue
      const recipients =
        actor === '' ? row.recipients : row.recipients.filter(r => r.index === Number(actor))
      if (actor !== '' && !recipients.length) continue
      if (onlyOverflow && !recipients.some(overflows)) continue
      out.push({ ...row, recipients })
    }
    return out
  }, [rows, kind, actor, type, onlyOverflow])

  if (!events?.length) {
    return <div className="py-2 text-xs text-[#586f7e]">本轮没有可显示的资源变化记录。</div>
  }

  const missed = filtered.filter(isPending).length
  const scope = actor === '' ? '多人的变化按行合计' : `仅统计${chars[Number(actor)].name}`

  function reset() {
    setKind('')
    setActor('')
    setType('')
    setOnlyOverflow(false)
    setLimit(24)
  }

  return (
    <div className="space-y-3 text-[13px]">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,185px))_auto_auto] items-end">
        <div className="space-y-1">
          <Label>来源类型</Label>
          <Select value={kind} onValueChange={v => { setKind(v); setLimit(24) }}>
            <SelectTrigger size="sm" aria-label="来源类型">
              <SelectValue placeholder="全部来源" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部来源</SelectItem>
              {Object.entries(sourcesMap).map(([v, t]) => (
                <SelectItem key={v} value={v}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>受益角色</Label>
          <Select value={actor} onValueChange={v => { setActor(v); setLimit(24) }}>
            <SelectTrigger size="sm" aria-label="受益角色">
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

        <div className="space-y-1">
          <Label>变化方式</Label>
          <Select value={type} onValueChange={v => { setType(v); setLimit(24) }}>
            <SelectTrigger size="sm" aria-label="变化方式">
              <SelectValue placeholder="全部方式" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">全部方式</SelectItem>
              {Object.entries(typesMap).map(([v, t]) => (
                <SelectItem key={v} value={v}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="flex h-8 cursor-pointer items-center gap-2 text-xs text-foreground/85 select-none">
          <Checkbox
            aria-label="仅看溢出"
            checked={onlyOverflow}
            onCheckedChange={v => { setOnlyOverflow(Boolean(v)); setLimit(24) }}
          />
          仅看溢出
        </label>

        <Button variant="outline" size="sm" onClick={reset} className="text-primary">
          <RotateCcw className="size-3.5" />
          重置
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#586f7e]" aria-live="polite">
        <b className="text-[13px] text-primary">
          {filtered.length ? `${filtered.length} 条记录` : '没有符合条件的记录'}
        </b>
        {missed > 0 && <span className="text-[#a75016]">{missed} 批未接球</span>}
        {filtered.length > 0 && <span>{scope}。点击时间定位，展开查看明细。</span>}
      </div>

      {filtered.length > 0 && (
        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <div className="hidden md:grid grid-cols-[146px_minmax(0,1fr)_minmax(94px,.55fr)_78px_66px_14px] gap-2.5 bg-muted px-3 py-2 text-right text-xs font-medium text-[#586f7e]">
            <span className="text-left">产球 / 结算时间</span>
            <span className="text-left">来源与方式</span>
            <span className="text-left">受益角色</span>
            <span>实际变化</span>
            <span>溢出</span>
            <span />
          </div>
          {filtered.slice(0, limit).map((e, i) => (
            <EnergyLogEntry
              key={`${e.frame}-${e.key}-${i}`}
              entry={e}
              chars={chars}
              total={totalFrames}
              onJump={onJump}
            />
          ))}
        </div>
      )}

      {filtered.length > limit && (
        <Button
          variant="outline"
          className="w-full text-primary"
          onClick={() => setLimit(n => n + 24)}
        >
          查看更多 · 还剩 {filtered.length - limit} 条
        </Button>
      )}
    </div>
  )
}

const resourceName = id => (id === 'mavuika' ? '战意' : id === 'skirk' ? '蛇之狡谋' : '元素能量')
const qLabels = {
  normal: '普通 Q',
  spirit: '战意 Q',
  subtlety: '伤害 Q',
  flash: '强化 Q',
  symphony: '特殊 Q',
  apex: '特殊 Q',
}
const independentQ = mode => mode === 'symphony' || mode === 'apex'
const cdOf = q => Math.max(0, q.until - q.frame)
const shortfall = q => (q.value < q.need ? '缺 ' + Math.ceil((q.need - q.value) * 100) / 100 : '')
const reasonOf = q => {
  const waiting = q.charges < 1 && !independentQ(q.mode)
  return [shortfall(q), waiting ? '冷却 ' + seconds(cdOf(q)) : ''].filter(Boolean).join(' · ') || '条件未满足'
}

const explainText = {
  mavuika: '战意上限 200，达到 100 才能开 Q，来源包括消耗夜魂值和普攻命中。',
  skirk: '蛇之狡谋上限 100，普通爆发至少需要 50。七相一闪中可直接施放强化 Q，两种 Q 共用冷却。',
  flins: '普通 Q 需要 80 点能量。特殊状态下的小 Q 只需 30 点，不受普通 Q 冷却限制。',
  varesa: '普通 Q 需要 70 点能量。特殊状态下的小 Q 只需 30 点，不受普通 Q 冷却限制。',
}

function QJumpBtn({
  frame,
  text,
  onJump,
  subtleBg = false,
}: {
  frame: number | null | undefined
  text?: string
  onJump: (frame: number) => void
  subtleBg?: boolean
}) {
  if (frame == null) return <span className="text-[#788896]">—</span>
  return (
    <button
      type="button"
      title={`跳至第 ${frame} 帧`}
      onClick={() => onJump(frame)}
      className={cn(
        'inline-block cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-[#086f69] underline decoration-dotted decoration-[#86b7b4] underline-offset-3 transition-colors',
        subtleBg ? 'bg-[#f1f8f7] hover:bg-[#dff1ee]' : 'hover:bg-[#e2f4f2]'
      )}
    >
      {text ?? seconds(frame)}
    </button>
  )
}

export function EnergyPanelView({ sample, chars, onJump, standalone = false }) {
  const [subTab, setSubTab] = useState('burst')
  const [who, setWho] = useState('')

  const { trace, energy } = sample ?? {}
  if (!energy) return null
  const { players, events, warnings } = energy
  const decisions = useMemo(
    () => players.flatMap(p => [...p.casts, ...p.skips]).sort((a, b) => a.frame - b.frame),
    [players]
  )
  const castCount = decisions.filter(q => q.cast).length
  const notes = chars.map(c => (explainText[c.id] ? `${c.name} · ${explainText[c.id]}` : '')).filter(Boolean)
  const opening = trace.bursts.map(s => s[0].data)
  const mode = opening.every(q => q.value === 0)
    ? '全队零资源'
    : opening.every(q => q.value === q.max)
      ? '全队满资源'
      : '逐人设置'

  const whoIdx = who === '' ? null : Number(who)
  const selectedPlayer = whoIdx != null ? players[whoIdx] : null
  const burstRows = decisions.filter(q => whoIdx == null || q.index === whoIdx)
  const groups = useMemo(() => (subTab === 'produce' ? productionGroups(events) : []), [subTab, events])

  return (
    <div
      className={cn(
        'text-[13px] space-y-3',
        !standalone && 'mt-5 border-t border-border pt-5'
      )}
      id="energyPanel"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <h3 className="text-base font-semibold text-foreground">能量与爆发</h3>
        <span>{mode}开局</span>
        <span className={cn('ml-auto font-medium', warnings.length ? 'text-[#a65618]' : 'text-[#08765d]')}>
          {warnings.length ? '需要核对' : castCount ? `${castCount} 次 Q 已核验` : '本轮未施放 Q'}
        </span>
      </div>

      {warnings.map((w, i) => (
        <div key={i} className="rounded-lg bg-[#fdf1ed] px-3 py-2 text-xs text-[#b04c28]">
          {w}
        </div>
      ))}

      <div className="overflow-x-auto rounded-xl border border-border bg-white">
        <div className="min-w-[460px]">
          <div className="grid grid-cols-[minmax(0,1.2fr)_1fr_.6fr_1fr_1.1fr_.8fr] items-center bg-[#f4f8f8] px-2.5 py-2 text-center text-xs text-[#526c7d]">
            <span className="text-left">角色</span>
            <span>开局资源</span>
            <span>产球</span>
            <span>首次满</span>
            <span>首次就绪</span>
            <span>实放 Q</span>
          </div>
          {players.map((p, i) => {
            const q = opening[i]
            const c = chars[i]
            const first = Math.min(p.windows[0]?.start ?? Infinity, p.casts[0]?.frame ?? Infinity)
            return (
              <div
                key={c.id}
                className={cn(
                  c.element,
                  'grid grid-cols-[minmax(0,1.2fr)_1fr_.6fr_1fr_1.1fr_.8fr] items-center border-t border-[#e9eef0] px-2.5 py-2 text-center text-xs'
                )}
              >
                <b className="text-left text-[var(--tone)]">{c.name}</b>
                <span title={resourceName(c.id)}>
                  {amount(q.value)}/{q.max}
                </span>
                <span>{dec(p.particles)}</span>
                <div>
                  <QJumpBtn frame={p.full[0]} onJump={onJump} />
                </div>
                <div>
                  <QJumpBtn frame={Number.isFinite(first) ? first : null} onJump={onJump} />
                </div>
                <span>{p.casts.length}</span>
              </div>
            )
          })}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        产球含角色与其装备生成的微粒。就绪只看资源和冷却，出招还受切人和动作限制。点击时间可回到输出轴。
      </p>
      {notes.map((s, i) => (
        <p key={i} className="text-xs text-muted-foreground">
          {s}
        </p>
      ))}

      <div className="flex flex-wrap items-center gap-1.5 pt-2">
        {[
          ['burst', 'Q 判定'],
          ['produce', '产球统计'],
          ['energy', '回能明细'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={subTab === id}
            onClick={() => setSubTab(id)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors',
              subTab === id
                ? 'bg-[#dff1ee] text-[#096f66] font-semibold'
                : 'text-[#596f80] hover:bg-muted'
            )}
          >
            {label}
          </button>
        ))}

        {subTab === 'burst' && (
          <div className="ml-auto w-36">
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger size="sm" aria-label="筛选爆发角色">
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
        )}
      </div>

      {subTab === 'burst' && (
        <div className="space-y-2">
          {selectedPlayer && (
            <div className="space-y-1 rounded-lg bg-[#f5f9fa] px-3 py-2 text-xs text-[#425668]">
              <div className="flex flex-wrap items-center gap-2">
                <span>资源已满</span>
                {selectedPlayer.full.length
                  ? selectedPlayer.full.map((t, i) => (
                      <QJumpBtn key={i} frame={t} onJump={onJump} />
                    ))
                  : '未满'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span>Q 就绪</span>
                {selectedPlayer.windows.length
                  ? selectedPlayer.windows.map((w, i) => (
                      <QJumpBtn
                        key={i}
                        frame={w.start}
                        text={`${qLabels[w.mode]} ${seconds(w.start)} – ${seconds(w.end)}`}
                        onJump={onJump}
                      />
                    ))
                  : '无持续窗口'}
              </div>
            </div>
          )}

          <div className="max-h-[345px] divide-y divide-[#edf1f3] overflow-y-auto thin-scrollbar">
            {burstRows.length ? (
              burstRows.map((q, idx) => {
                const c = chars[q.index]
                const label = qLabels[q.mode]
                const meter = `${resourceName(c.id)} ${amount(q.value)} / ${q.max}`
                const cost = q.mode === 'flash' ? '七相一闪中免消耗' : `需要 ${q.need}`
                const actual = independentQ(q.mode)
                  ? `特殊 Q 独立 · 普通 Q 冷却 ${seconds(cdOf(q))}`
                  : `按下前冷却 ${seconds(cdOf(q))}`
                const duration = q.cdEnd != null ? q.cdEnd - q.cdStart : q.appliedCD
                return (
                  <div
                    key={`${q.frame}-${q.index}-${idx}`}
                    className={cn(c.element, 'grid grid-cols-[54px_76px_1fr] sm:grid-cols-[64px_104px_1fr] items-baseline gap-2 py-2 text-xs')}
                  >
                    <div>
                      <QJumpBtn frame={q.frame} onJump={onJump} />
                    </div>
                    <b className="text-[var(--tone)]">{c.name}</b>
                    <div>
                      <strong className={cn('mr-2.5', q.cast ? 'text-[#08765d]' : 'text-[#a65618]')}>
                        {q.cast ? `施放 ${label}` : `${label} 未就绪 · ${reasonOf(q)}`}
                      </strong>
                      <span className="text-[#536879]">
                        {meter}（{cost}）{q.cast ? ` · ${actual}` : ''}
                      </span>
                      {q.cast && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[#607582]">
                          {q.drain != null && (
                            <QJumpBtn frame={q.drain} text={`扣除 ${seconds(q.drain)}`} onJump={onJump} />
                          )}
                          {q.cdStart != null ? (
                            <>
                              <span>·</span>
                              <QJumpBtn
                                frame={q.cdStart}
                                text={`起算 ${seconds(q.cdStart)}`}
                                onJump={onJump}
                              />
                              {q.cdEnd != null ? (
                                <>
                                  <span>·</span>
                                  <QJumpBtn
                                    frame={q.cdEnd}
                                    text={`冷却结束 ${seconds(q.cdEnd)}`}
                                    onJump={onJump}
                                  />
                                </>
                              ) : (
                                <span>· 结束时仍在冷却</span>
                              )}
                              <span>
                                · {q.cdEnd != null ? '实际 ' : '初始 '}
                                {seconds(duration)}
                                {duration !== q.baseCD ? `（基础 ${seconds(q.baseCD)}）` : ''}
                              </span>
                            </>
                          ) : (
                            !independentQ(q.mode) && (
                              <span>截至 {seconds(trace.frames)} 未记录冷却起算</span>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="py-4 text-xs text-muted-foreground">
                这套手法没有检查或施放该角色的爆发。
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'produce' && (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">
            按本次回放的产球来源分组。每批列出产生时间和数量，点击可核对触发时的动作。接球与溢出见「回能明细」。
          </div>
          {groups.length ? (
            <div className="divide-y divide-[#edf1f3]">
              {groups.map((g, idx) => (
                <div key={idx} className="py-2.5 text-[13px] text-[#475e70]">
                  <b>{g.label}</b> · {elementNames[g.element] ?? '无色'}微粒 {dec(g.count)} 颗 ·{' '}
                  {g.batches.length} 批
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {g.batches.map((e, j) =>
                      e.produced == null ? (
                        <span key={j} className="text-xs">
                          时间未知 ×{e.count}
                        </span>
                      ) : (
                        <QJumpBtn
                          key={j}
                          frame={e.produced}
                          subtleBg
                          text={`${seconds(e.produced)} ×${e.count}${e.recipients.length ? '' : '（未接到）'}`}
                          onJump={onJump}
                        />
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">本轮没有产球记录。</p>
          )}
        </div>
      )}

      {subTab === 'energy' && (
        <EnergyLogView events={events} chars={chars} totalFrames={trace.frames} onJump={onJump} />
      )}
    </div>
  )
}
