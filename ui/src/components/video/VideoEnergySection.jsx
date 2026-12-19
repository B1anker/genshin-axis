import React, { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Avatar } from '@/components/common/GenshinMedia'
import { abilityName } from '@public/ability-names.mjs'
import { elementNames, fmt } from '@public/ui.mjs'

const archon = 'anastasya'
const fixed = x => (Number.isFinite(x) ? x.toFixed(2) : '—')
const precise = x => (Number.isFinite(x) ? Number(x.toFixed(6)) : '—')
const seconds = x => fixed(x) + ' s'
const energyFmt = x => (x > 0 ? '+' : '') + fixed(x)
const percent = x => (Number.isFinite(x) ? fixed(100 * x) + '%' : '—')
const stamp = (t, f) => [t == null ? '' : seconds(t), f == null ? '' : 'F' + f].filter(Boolean).join(' · ') || '未确认'
const inside = (c, t) => t != null && t >= c.from && t < c.to
const startingEnergy = (ledger, c, id) =>
  ledger.events.findLast(e => e.t < c.from && e.recipients.some(r => r.id === id))?.recipients.find(
    r => r.id === id
  ).post ?? ledger.opening[id]

const recoveryLabels = {
  favonius: '西风可触发，补 A',
  finish: '接近满能，补 A',
  swap: '切人接球',
  pickup: '开 Q 前等球',
  cd: '满能等冷却',
}

function VideoEnergyCollapsible({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1.5">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1.5 space-y-1.5 text-xs">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function VideoEnergyReceipt({ e, r, who }) {
  const [open, setOpen] = useState(false)
  const particle = e.type === 'particle'
  const kind = particle
    ? (e.element === 'none' ? '无色' : elementNames[e.element] ?? e.element) + '微粒 × ' + e.count
    : e.type === 'drain'
      ? '消耗'
      : '直接回复'
  const crit = (e.critHits ?? []).map(h => abilityName(e.sourceId, h.ability, h.tag))
  const more = crit.length ? '同帧暴击 · ' + crit.join('、') + '　' : ''
  const recipient = e.activeId ? who(e.activeId) : '—'

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'border-t border-[#edf1f2]',
        e.favonius && 'bg-[#f2faf8] shadow-[inset_3px_0_#59afa3]'
      )}
    >
      <CollapsibleTrigger className="grid w-full cursor-pointer grid-cols-[1fr_1.3fr_.7fr_12px] md:grid-cols-[.8fr_1.8fr_.8fr_1.2fr_1.2fr_.8fr_14px] items-center gap-2 px-3 py-2.5 text-right text-xs transition-colors hover:bg-[#097a740a]">
        <span className="text-left">
          {seconds(e.t)}
          <small className="block text-[11px] text-muted-foreground">F{e.frame}</small>
        </span>
        <span className="text-left">
          {e.label}
          <small className="block text-[11px] text-muted-foreground">{kind}</small>
        </span>
        <span className="hidden md:block">
          {particle ? (
            <>
              {seconds(e.producedT)}
              <small className="block text-[11px] text-muted-foreground">F{e.produced}</small>
            </>
          ) : (
            '—'
          )}
        </span>
        <span className="hidden md:block">
          {recipient}
          {particle && (
            <small className="block text-[11px] text-muted-foreground">
              {r.active ? '前台' : '后台'} · {percent(r.er)}
            </small>
          )}
        </span>
        <span className="hidden md:block">
          {fixed(r.pre)} → {fixed(r.post)}
        </span>
        <span>
          <b className={r.delta < 0 ? 'text-[#b14917]' : 'text-primary'}>{energyFmt(r.delta)}</b>
          {r.overflow > 0 && (
            <small className="block text-[11px] text-muted-foreground">
              溢出 {fixed(r.overflow)}
            </small>
          )}
        </span>
        <ChevronRight
          className={cn('size-3 text-muted-foreground transition-transform', open && 'rotate-90')}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3 pt-1 text-xs leading-relaxed text-muted-foreground">
        <div>
          {more}
          {particle ? `飞行 ${e.frame - e.produced} 帧` : '直接结算'} · {e.key}
        </div>
        {e.recipients.map((x, i) => (
          <div key={i}>
            {who(x.id)}
            {x.active != null && `（${x.active ? '前台' : '后台'} · ${percent(x.er)}）`}　
            {precise(x.pre)} → {precise(x.post)}　应计 {precise(x.amount)} · 实得 {precise(x.delta)}{' '}
            · 溢出 {precise(x.overflow)}
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function VideoEnergySection({ data, people, initialAdaptive = false }) {
  const [state, setState] = useState({ cycle: 5, run: 'baseline', person: archon })

  useEffect(() => {
    if (initialAdaptive && data?.policy && data.runs) {
      const fixedRun = data.runs.find(r => r.id === 'fixed')
      const missedCycle = fixedRun?.windows.find(w => !w.cast)?.cycle ?? 1
      setState(s => ({ ...s, run: 'adaptive', cycle: missedCycle }))
    }
  }, [initialAdaptive, data])

  if (data === 'loading') {
    return <p className="p-5 text-xs text-muted-foreground">正在读取逐帧能量…</p>
  }
  if (!data || data === 'error') {
    return (
      <div className="p-5">
        <Alert variant="warning">
          逐帧充能数据加载失败。请检查实机核验数据，再重新打开此页签。
        </Alert>
      </div>
    )
  }

  const run = data.runs.find(r => r.id === state.run) ?? data.runs[0]
  const c = data.cycles.find(x => x.cycle === state.cycle) ?? data.cycles[0]
  const who = id => people.get(id)?.name ?? id ?? '未知'
  const { ledger } = run

  const groups = [
    ['单次西风对照', 'baseline', 'paired', 'danica'],
    ['引擎与手法', 'current', 'revised', 'entry'],
    ['全程判暴与飞行', 'film', 'travel', 'travelFilm'],
  ]
  if (data.policy) groups.push(['动态补能', 'adaptive', 'fixed'])
  const activeGroup = groups.find(g => g.includes(run.id)) ?? groups[0]
  const { revised } = data.experiments
  const isAdaptive = activeGroup[1] === 'adaptive'
  const distribution = isAdaptive ? data.policy.adaptive : revised

  // Decision list for recovery
  const recoveryRows = (run.recovery ?? []).filter(e => inside(c, e.frame / 60))

  // Evidence data
  const allEvents = [...run.ledger.events, ...run.ledger.inFlight]
  const particles = allEvents.filter(e => e.type === 'particle' && inside(c, e.producedT))
  const procs = particles.filter(e => e.favonius)
  const skills = data.skills.filter(s => s.cycle === c.cycle)
  const favRows = data.favonius.filter(f => f.cycle === c.cycle)
  const favIds = [...new Set([...favRows.map(f => f.id), ...procs.map(e => e.sourceId)])]
  const inference = f => (f.proc == null ? '未确认' : f.proc ? '推测触发' : '推测未触发')
  const pickup = e => (e.activeId ? stamp(e.t, e.frame) + ' · ' + who(e.activeId) : '飞行中')

  const tFn = frame => (frame - run.ledger.startFrame) / data.simulationFps
  const onFieldHits = run.attempts.filter(a => a.id === a.active && inside(c, tFn(a.frame)))
  const attemptFrames = new Map()
  for (const hit of onFieldHits) {
    const k = hit.id + '/' + hit.frame
    if (!attemptFrames.has(k)) attemptFrames.set(k, [])
    attemptFrames.get(k).push(hit)
  }

  // Receipts
  const receiptRows = ledger.events
    .filter(e => inside(c, e.t))
    .flatMap(e => e.recipients.filter(r => r.id === state.person).map(r => ({ e, r })))
  const opening = startingEnergy(ledger, c, state.person)
  const closing = receiptRows.at(-1)?.r.post ?? opening
  const queries = ledger.decisions.filter(q => inside(c, q.t) && q.id === state.person)
  const swaps = ledger.swaps.filter(s => inside(c, s.t))
  const late = allEvents.filter(e => inside(c, e.producedT) && e.t >= c.to)
  const qResult = q =>
    q.cast
      ? '施放'
      : q.ready
        ? '可用'
        : [
            q.deficit ? '差 ' + fixed(q.deficit) : '',
            q.cdFrames ? '冷却剩 ' + q.cdFrames + ' 帧' : '',
          ]
            .filter(Boolean)
            .join(' · ') || '不可用'

  return (
    <div id="ice-energy" className="p-4 sm:p-5 text-[13px] space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" aria-label="定位冰神输出轮次">
          {data.cycles.map(x => {
            const pressed = x.cycle === c.cycle
            return (
              <Button
                key={x.cycle}
                variant={pressed ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={pressed}
                onClick={() => setState(s => ({ ...s, cycle: x.cycle }))}
                className={cn(pressed && 'border-primary bg-[#edf9f7] text-[#08665e]')}
              >
                第 {x.cycle} 轮
              </Button>
            )
          })}
        </div>
        <Button variant="outline" size="xs" asChild className="ml-auto text-xs">
          <a href={run.id === 'adaptive' ? '/video-policy.json' : '/video-energy.json'} download>
            <Download className="size-3.5" />
            下载充能 JSON
          </a>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {groups.map(g => {
          const pressed = g === activeGroup
          return (
            <Button
              key={g[1]}
              variant={pressed ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={pressed}
              onClick={() => setState(s => ({ ...s, run: g[1] }))}
              className={cn(pressed && 'border-primary bg-[#edf9f7] text-[#08665e]')}
            >
              {g[0]}
            </Button>
          )
        })}
        <span className="ml-auto text-xs text-muted-foreground">
          {isAdaptive ? '动态轴' : '固定轴'}自然暴击 · {distribution.counts[6] ?? 0} /{' '}
          {isAdaptive ? data.policy.count : revised.count} 场开出 6 次 Q
        </span>
      </div>

      {/* Runs selector cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="切换模拟版本">
        {activeGroup.slice(1).map(id => {
          const r = data.runs.find(x => x.id === id)
          if (!r) return null
          const w = r.windows.find(x => x.cycle === c.cycle)
          const need = w?.need ?? r.ledger.decisions.find(d => d.id === archon)?.need
          const gap = need - w?.value
          const note = w?.cast ? '已施放' : gap > 1e-6 ? '差 ' + fixed(gap) : '未施放'
          const count = r.windows.filter(x => x.cast).length
          const pressed = r.id === run.id
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={pressed}
              onClick={() => setState(s => ({ ...s, run: r.id }))}
              className={cn(
                'cursor-pointer rounded-xl border p-3.5 text-left transition-all duration-150 active:scale-[0.99]',
                pressed
                  ? 'border-primary bg-[#edf9f7] text-[#08665e] shadow-2xs'
                  : 'border-border bg-white hover:border-primary/40 hover:bg-muted/40'
              )}
            >
              <div className="flex items-baseline gap-1.5">
                <span className="font-medium">{r.title}</span>
                <small className="ml-auto text-xs text-muted-foreground">全程 {count} Q</small>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <b className="text-[22px] leading-tight">{fixed(w?.value)}</b>
                <span className="text-muted-foreground">/ {need ?? '—'}</span>
                <strong className={cn('ml-auto', w?.cast ? 'text-primary' : 'text-[#b14917]')}>
                  {note}
                </strong>
              </div>
              <span className="my-2 block h-1.5 overflow-hidden rounded-full bg-[#dee9e8]">
                <i
                  className={cn('block h-full rounded-full', w?.cast ? 'bg-primary' : 'bg-[#c17235]')}
                  style={{ width: `${need && w ? Math.min((w.value / need) * 100, 100) : 0}%` }}
                />
              </span>
              <small className="block text-xs text-muted-foreground">
                轮初 {fixed(startingEnergy(r.ledger, c, archon))} ·{' '}
                {w ? `检查 ${stamp((w.frame - r.ledger.startFrame) / 60, w.frame)}` : '无检查记录'}
              </small>
            </button>
          )
        })}
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        上方显示第 {c.cycle} 轮冰神 Q 检查时的能量。
        <b className="text-foreground">
          {run.title} · 单次重放 {fmt(run.dps)} DPS
        </b>
        　{run.note}
      </p>

      {ledger.warnings.map((w, i) => (
        <p key={i} className="text-xs font-semibold text-[#b14917]">
          {w}
        </p>
      ))}

      {run.recovery && (
        <VideoEnergyCollapsible title={`第 ${c.cycle} 轮的动态调整 · ${recoveryRows.length} 次`} defaultOpen>
          {recoveryRows.length ? (
            recoveryRows.map((e, i) => (
              <p key={i}>
                {stamp(e.frame / 60, e.frame)}　{who(run.ledger.team[e.index].id)} ·{' '}
                {recoveryLabels[e.kind]}　本人能量 {fixed(e.energy)} / {e.max}，预计前台接球 +
                {fixed(e.incoming)}
              </p>
            ))
          ) : (
            <p>本轮没有触发额外操作。</p>
          )}
        </VideoEnergyCollapsible>
      )}

      {/* Evidence Box */}
      <div className="rounded-xl bg-muted/85 p-4 space-y-2.5 text-xs">
        <div className="grid grid-cols-3 gap-3 pb-2.5 border-b border-border md:grid-cols-[160px_repeat(3,1fr)]">
          <b className="col-span-3 md:col-span-1 text-sm">录像 · 冰神</b>
          <div>
            <small className="block text-muted-foreground">长 E 命中</small>
            {stamp(c.skill, c.skillFrame)}
          </div>
          <div>
            <small className="block text-muted-foreground">Q 槽闪光 → 满槽</small>
            {stamp(null, c.flashFrame)} → {stamp(null, c.readyFrame)}
          </div>
          <div>
            <small className="block text-muted-foreground">Q 命中</small>
            {stamp(c.burst, c.burstFrame)}
          </div>
        </div>

        {favIds.map(id => {
          const seen = favRows.filter(f => f.id === id)
          const sim = procs.filter(e => e.sourceId === id)
          return (
            <div
              key={id}
              className="grid grid-cols-1 gap-2 border-b border-border pb-2.5 md:grid-cols-[160px_1fr_1fr]"
            >
              <b>{who(id)} · 西风</b>
              <div>
                <small className="block text-muted-foreground">录像</small>
                {seen.length
                  ? seen.map((f, i) => (
                      <p key={i}>
                        <b>{inference(f)}</b> · {f.label}
                        {(f.clock != null || f.frame != null) && ` · ${stamp(f.clock, f.frame)}`}
                      </p>
                    ))
                  : '未标注'}
              </div>
              <div>
                <small className="block text-muted-foreground">模拟</small>
                {sim.length
                  ? sim.map((e, i) => (
                      <p key={i}>
                        {stamp(e.producedT, e.produced)} 产 {e.count} 球 → {pickup(e)}
                      </p>
                    ))
                  : '本轮未触发'}
              </div>
            </div>
          )
        })}

        <div className="space-y-1.5">
          <div className="hidden md:grid grid-cols-[1fr_1fr_1.3fr_1.4fr] gap-3 text-muted-foreground">
            <span>技能产球</span>
            <span>录像命中</span>
            <span>模拟产球</span>
            <span>模拟接球</span>
          </div>
          {skills.map((s, i) => {
            const batches = particles.filter(
              e => !e.favonius && e.sourceId === s.id && e.kind === 'skill'
            )
            return (
              <div
                key={i}
                className="grid grid-cols-1 gap-2 border-t border-border/60 pt-1.5 md:grid-cols-[1fr_1fr_1.3fr_1.4fr]"
              >
                <b>
                  {who(s.id)} · {abilityName(s.id, s.ability, s.tag)}
                </b>
                <div>
                  <small className="md:hidden block text-muted-foreground">录像命中</small>
                  {stamp(s.clock, s.frame)}
                </div>
                <div>
                  <small className="md:hidden block text-muted-foreground">模拟产球</small>
                  {batches.length
                    ? batches.map((e, j) => (
                        <div key={j}>
                          {stamp(e.producedT, e.produced)} · {elementNames[e.element] ?? '无元素'} ×{' '}
                          {e.count}
                        </div>
                      ))
                    : '无对应产球'}
                </div>
                <div>
                  <small className="md:hidden block text-muted-foreground">模拟接球</small>
                  {batches.length ? batches.map((e, j) => <div key={j}>{pickup(e)}</div>) : '—'}
                </div>
              </div>
            )
          })}
        </div>

        <p className="text-muted-foreground pt-1">
          录像 30 帧/秒，模拟 60 帧/秒。按木桩计时对齐，F 为各自从 0 起算的帧号。录像中的西风触发根据在场暴击和冷却推断，技能每批
          5 颗按角色机制估算。画面无法核实每颗球的到达帧、接球人和能量变化。
        </p>

        <VideoEnergyCollapsible
          title={`辅助 Q 录像帧与模拟西风判定（前台 ${onFieldHits.length} 击）`}
        >
          <p>
            录像 · {who('alyosha')} Q 首次显示冷却 F{data.supportCasts.alyosha[c.cycle - 1]}　
            {who('danica')} Q 特写 F{data.supportCasts.danica[c.cycle - 1]}
          </p>
          <p className="text-muted-foreground">
            模拟只列西风持有者在前台时的命中。两把精 5 西风各有 6 秒冷却，每把武器同帧多击只可触发一次。
          </p>
          <div className="divide-y divide-border">
            <div className="hidden md:grid grid-cols-[1fr_.7fr_2.5fr_.9fr] gap-2 py-1 text-muted-foreground">
              <span>模拟命中</span>
              <span>角色</span>
              <span>技能 · 伤害 · 暴击</span>
              <span>西风判定</span>
            </div>
            {[...attemptFrames.values()].map((group, idx) => {
              const [h] = group
              const outcome = h.procFrame != null ? '触发一组' : h.icd ? `冷却剩 ${h.icd} 帧` : '未触发'
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-1.5 py-1.5 md:grid-cols-[1fr_.7fr_2.5fr_.9fr]"
                >
                  <span>{stamp(tFn(h.frame), h.frame)}</span>
                  <span>{who(h.id)}</span>
                  <span>
                    {group.map((a, j) => (
                      <div key={j}>
                        {abilityName(a.id, a.ability, a.tag)} · {fmt(a.damage)} ·{' '}
                        {a.crit == null ? '判暴未知' : a.crit ? '暴击' : '未暴击'}
                      </div>
                    ))}
                  </span>
                  <b>{outcome}</b>
                </div>
              )
            })}
          </div>
        </VideoEnergyCollapsible>

        {c.notes?.length > 0 && (
          <VideoEnergyCollapsible title={`原片逐帧观察（${c.notes.length}）`}>
            {c.notes.map((note, i) => (
              <p key={i}>{note}</p>
            ))}
          </VideoEnergyCollapsible>
        )}
      </div>

      {/* Receipts */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <b>模拟明细</b>
          <div className="flex flex-wrap gap-1.5" aria-label="查看角色能量">
            {ledger.team.map(m => {
              const pressed = m.id === state.person
              return (
                <Button
                  key={m.id}
                  variant={pressed ? 'secondary' : 'outline'}
                  size="xs"
                  aria-pressed={pressed}
                  onClick={() => setState(s => ({ ...s, person: m.id }))}
                  className={cn(pressed && 'border-primary bg-[#edf9f7] text-[#08665e]')}
                >
                  <Avatar char={people.get(m.id)} className="!size-6" />
                  {who(m.id)}
                </Button>
              )
            })}
          </div>
          <span className="ml-auto text-xs">
            轮初 {fixed(opening)} → 轮末 {fixed(closing)}
          </span>
        </div>

        <div className="text-xs text-muted-foreground space-y-1">
          <p>
            桩计时 {seconds(c.from)} 至 {seconds(c.to)}
            · 按结算时间分轮，展开可看全队能量。前台接球列下方显示所选角色的前后台与充能效率。
          </p>
          <VideoEnergyCollapsible
            title={`${who(state.person)} Q 检查与施放（${queries.length}） · 全队上场记录（${swaps.length}）`}
          >
            {[...swaps, ...queries]
              .sort((a, b) => a.frame - b.frame)
              .map((q, i) => (
                <p key={i}>
                  {stamp(q.t, q.frame)}　
                  {q.cast == null
                    ? `${who(q.id)}上场`
                    : `${precise(q.value)} / ${q.need} · ${qResult(q)}`}
                </p>
              ))}
          </VideoEnergyCollapsible>
        </div>

        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <div className="hidden md:grid grid-cols-[.8fr_1.8fr_.8fr_1.2fr_1.2fr_.8fr_14px] gap-2 bg-muted px-3 py-2 text-right text-xs font-medium text-muted-foreground">
            <span className="text-left">接球 / 结算</span>
            <span className="text-left">来源</span>
            <span>产球</span>
            <span>前台接球</span>
            <span>结算前 → 后</span>
            <span>实得</span>
            <span />
          </div>
          {receiptRows.length ? (
            receiptRows.map(({ e, r }, i) => (
              <VideoEnergyReceipt key={i} e={e} r={r} who={who} />
            ))
          ) : (
            <p className="py-8 text-center text-xs text-muted-foreground">本轮该角色无能量结算</p>
          )}
        </div>

        {late.map((e, i) => (
          <p key={i} className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            {stamp(e.producedT, e.produced)} · {e.label} · {e.count} 球，轮末仍在飞行，预计{' '}
            {stamp(e.t, e.frame)} 到达。
          </p>
        ))}
      </div>
    </div>
  )
}
