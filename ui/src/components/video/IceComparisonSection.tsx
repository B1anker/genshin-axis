import React, { useState } from 'react'
import { ChevronDown, ChevronRight, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { sameTrials } from '@public/video-comparison.ts'
import { fmt } from '@public/ui.ts'

const diff = (v, base) => (v / base - 1) * 100
const pct = v => (v > 0 ? '+' : '') + v.toFixed(2) + '%'
const signed = v => (Math.round(v) === 0 ? '0' : (v > 0 ? '+' : '') + fmt(v))
const six = s => s.counts?.[6] ?? 0
const range = s => fmt(s.p10) + ' – ' + fmt(s.p90)

function DeviationSpan({ dps, actual }) {
  const d = diff(dps, actual)
  return <span className={Math.abs(d) >= 5 ? 'font-semibold text-[#b14917]' : ''}>{pct(d)}</span>
}

export function IceComparisonSection({ team, batch, energy, policy }) {
  const [detailOpen, setDetailOpen] = useState(false)
  const [missOpen, setMissOpen] = useState(false)

  if (team.id !== 'ice') return null
  if (energy === 'loading') {
    return (
      <Card className="p-5">
        <p className="text-xs text-muted-foreground">正在核对固定轴和动态轴…</p>
      </Card>
    )
  }

  const { measuredDps: actual, video: fixed } = team
  const { count } = batch
  const paired = sameTrials(team, batch, policy) ? policy.paired : null
  const dynamic = paired && policy.adaptive
  const primary = dynamic || fixed
  const fixedSix = fixed.characters.anastasya.bursts.find(g => g.n === 6)?.count ?? 0
  const max = Math.max(actual, primary.meanDps, fixed.meanDps)

  const groups = fixed.characters.anastasya.bursts
  const sixQ = groups.find(g => g.n === 6)
  const missed = groups.filter(g => g.n < 6)
  const n = missed.reduce((sum, g) => sum + g.count, 0)
  const missedDps = n && missed.reduce((sum, g) => sum + g.count * g.meanDps, 0) / n
  const gap = sixQ && sixQ.meanDps - fixed.meanDps
  const film = energy?.runs?.find(
    r => r.id === 'film' && r.configSha256 === team.configSha256 && Array.isArray(r.condition)
  )

  const renderCompareRow = (label, dps, nText, kind) => (
    <div className="grid min-h-8 grid-cols-[64px_1fr_65px_67px_76px] items-center gap-2.5 text-right text-[13px]">
      <span className={cn('text-left', kind === 'now' && 'font-semibold text-primary')}>
        {label}
      </span>
      <div className="h-2 overflow-hidden rounded-full bg-[#f0f3f5]">
        <i
          className={cn(
            'block h-full rounded-full',
            kind === 'real' ? 'bg-[#415d7c]' : kind === 'old' ? 'bg-[#aebcc8]' : 'bg-primary'
          )}
          style={{ width: `${(dps / max) * 100}%` }}
        />
      </div>
      <b className={kind === 'now' ? 'text-primary' : ''}>{fmt(dps)}</b>
      {kind === 'real' ? (
        <span className="text-muted-foreground">基准</span>
      ) : (
        <DeviationSpan dps={dps} actual={actual} />
      )}
      <span className="font-medium">{nText}</span>
    </div>
  )

  const renderSplitRow = (label, dps) => (
    <div className="grid min-h-8 grid-cols-[1fr_65px_65px] items-center gap-2.5 text-right text-[13px]">
      <span className="text-left">{label}</span>
      <b>{fmt(dps)}</b>
      <DeviationSpan dps={dps} actual={actual} />
    </div>
  )

  const remainingText = paired
    ? Object.entries<number>(policy.adaptive.counts)
        .filter(([q, cnt]) => Number(q) < 6 && cnt > 0)
        .sort(([a], [b]) => Number(b) - Number(a))
        .map(([q, cnt]) => `${cnt} 场 ${q} 次`)
        .join('、')
    : ''

  const validated =
    paired &&
    Number.isFinite(policy.holdout?.baseline?.meanDps) &&
    Number.isFinite(policy.holdout?.adaptive?.meanDps)

  return (
    <Card className="p-5 space-y-4">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] text-[13px]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-semibold">全队 DPS</h2>
            <span className="ml-auto text-xs text-muted-foreground">
              {team.duration} 秒 · 同配装 · {dynamic ? '各 ' : ''}
              {count} 场自然暴击
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 text-primary font-semibold">
            <span>{dynamic ? '动态' : '固定'}轴均值</span>
            <strong className="text-3xl font-bold tracking-tight">{fmt(primary.meanDps)}</strong>
            <span className="text-muted-foreground font-normal">
              {dynamic ? (
                `较固定轴 ${pct(diff(dynamic.meanDps, fixed.meanDps))}`
              ) : (
                <>
                  较实机 <DeviationSpan dps={primary.meanDps} actual={actual} />
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-[64px_1fr_65px_67px_76px] gap-2.5 text-right text-xs text-muted-foreground">
            <span className="text-left">手法</span>
            <span />
            <span>DPS</span>
            <span>较实机</span>
            <span>冰神 6 Q</span>
          </div>
          {renderCompareRow('实机录像', actual, '1 / 1', 'real')}
          {renderCompareRow('固定轴', fixed.meanDps, `${fixedSix} / ${count}`, 'old')}
          {dynamic && renderCompareRow('动态轴', dynamic.meanDps, `${six(dynamic)} / ${count}`, 'now')}

          {paired ? (
            <>
              <p className="pt-1 leading-relaxed text-muted-foreground">
                动态轴较固定轴 <b className="text-foreground">{signed(paired.gainedDps)} DPS</b>
                。原来少开 Q 的 {count - six(policy.baseline)} 场中有 {paired.recovered}{' '}
                场补到 6 次，原来开满的 {six(policy.baseline)} 场
                {paired.lost ? `中有 ${paired.lost} 场没再开满` : '全部保住'}。
                {remainingText ? `其余 ${remainingText}。` : ''}
              </p>
              <p className="text-xs text-muted-foreground">
                动态轴改变了出招和接球时机，与单场录像的差值不等于模型误差。
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              动态对照尚未生成或与这批固定轴模拟不匹配。
            </p>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">固定轴和实机为什么有差距？</h2>
            <a
              href="#ice-energy"
              className="ml-auto inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
            >
              逐帧充能 <ChevronRight className="size-3.5" />
            </a>
          </div>
          <p className="leading-relaxed text-muted-foreground">
            录像里冰神放了 6 次 Q。西风触发和接球时机有波动。
            {n && sixQ && (
              <>
                计入少开 Q 的 <b className="text-foreground">{n} 场</b>后，均值比 6 Q 组
                {gap >= 0 ? '低' : '高'} {fmt(Math.abs(gap))} DPS。
              </>
            )}
          </p>
          <div className="grid grid-cols-[1fr_65px_65px] gap-2.5 text-right text-xs text-muted-foreground">
            <span className="text-left">固定轴分组</span>
            <span>全队 DPS</span>
            <span>较实机</span>
          </div>
          {n > 0 && renderSplitRow(`不足 6 次 Q · ${n} 场`, missedDps)}
          {sixQ && renderSplitRow(`开出 6 次 Q · ${sixQ.count} 场`, sixQ.meanDps)}
          {film ? (
            <div className="rounded-xl bg-[#edf7f5] px-3 py-2">
              {renderSplitRow('按录像判暴 · 1 场', film.dps)}
              <p className="mt-1 text-xs text-muted-foreground">
                仅此场按录像对齐 {film.condition.filter(m => m.matched).length}{' '}
                次命中的暴击结果，未计入自然模拟均值。
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">判暴重放与当前配置不匹配或尚未生成。</p>
          )}
        </div>
      </div>

      {paired && (
        <div className="relative border-t border-border pt-3 text-[13px] space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {policy.example && (
              <a
                href="#ice-adaptive"
                className="inline-flex items-center gap-0.5 text-primary hover:underline"
              >
                逐帧比较固定轴和动态轴 · 同一种子 {policy.example.seed}
                <ChevronRight className="size-3.5" />
              </a>
            )}
            <Button variant="outline" size="xs" asChild className="ml-auto">
              <a download href="/video-ice-adaptive.txt">
                <Download className="size-3.5" />
                下载动态轴
              </a>
            </Button>
          </div>

          <Collapsible open={detailOpen} onOpenChange={setDetailOpen}>
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
              <ChevronDown
                className={cn('size-3.5 transition-transform', detailOpen && 'rotate-180')}
              />
              查看动态手法和复测结果
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              {policy.training && (
                <p>
                  先用另外 {policy.training.count} 个种子，按全队平均 DPS 从{' '}
                  {policy.training.candidates.length} 套手法中选出一套。每场都用这套规则，按实际触发情况出招。
                </p>
              )}
              <p className="font-semibold text-foreground">{policy.adaptive.title}</p>
              <p>{policy.adaptive.note}</p>
              {Number.isFinite(policy.adaptive.meanQ) &&
                Number.isFinite(policy.baseline.meanQ) && (
                  <p>
                    冰神每场平均施放 Q　固定轴 {policy.baseline.meanQ.toFixed(2)} 次，动态轴{' '}
                    {policy.adaptive.meanQ.toFixed(2)} 次。
                  </p>
                )}
              <p>
                自然暴击 P10–P90 范围　固定轴 {range(policy.baseline)} DPS，动态轴{' '}
                {range(policy.adaptive)} DPS。
              </p>
              <p>
                同种子配对，动态轴与固定轴的平均 DPS 差为 {signed(paired.gainedDps)}，95% 置信区间为{' '}
                {signed(paired.gainedDps - paired.ci95)} 至{' '}
                {signed(paired.gainedDps + paired.ci95)}。
                {Math.abs(paired.gainedDps) <= paired.ci95 && '区间含 0，尚无法确定哪种手法更高。'}
              </p>
              {validated && (
                <p>
                  另用 {policy.holdout.count} 组新种子复测，固定轴平均{' '}
                  {fmt(policy.holdout.baseline.meanDps)} DPS，动态轴平均{' '}
                  {fmt(policy.holdout.adaptive.meanDps)} DPS，差值{' '}
                  {signed(policy.holdout.adaptive.meanDps - policy.holdout.baseline.meanDps)}。
                  {policy.holdout.adaptive.counts &&
                    policy.holdout.baseline.counts &&
                    `冰神开出 6 次 Q 的场数从 ${six(policy.holdout.baseline)} 场变为 ${six(policy.holdout.adaptive)} 场。`}
                </p>
              )}
              <a href="/video-policy.json" download className="inline-block text-primary hover:underline">
                下载动态对照数据
              </a>
            </CollapsibleContent>
          </Collapsible>

          {policy.misses?.length > 0 && (
            <Collapsible open={missOpen} onOpenChange={setMissOpen}>
              <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
                <ChevronDown
                  className={cn('size-3.5 transition-transform', missOpen && 'rotate-180')}
                />
                查看动态轴仍漏掉的 {policy.misses.length} 次 Q
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2 space-y-2">
                <p className="text-xs text-muted-foreground">
                  下表取该轮最后一次尝试开 Q
                  的模拟帧。西风次数统计本轮开始至该帧，后续满能时间只追踪到本轮结束。
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>种子</TableHead>
                      <TableHead>轮次</TableHead>
                      <TableHead>检查帧</TableHead>
                      <TableHead>能量</TableHead>
                      <TableHead>还差</TableHead>
                      <TableHead>剩余冷却</TableHead>
                      <TableHead>西风触发</TableHead>
                      <TableHead>何时补满</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {policy.misses.map((w, i) => (
                      <TableRow key={i}>
                        <TableCell>{w.seed}</TableCell>
                        <TableCell>{w.cycle}</TableCell>
                        <TableCell>F{w.frame}</TableCell>
                        <TableCell>
                          {w.value.toFixed(2)} / {w.need}
                        </TableCell>
                        <TableCell>{w.deficit.toFixed(2)}</TableCell>
                        <TableCell>{w.cd} 帧</TableCell>
                        <TableCell>{w.favonius.length} 次</TableCell>
                        <TableCell>
                          {w.fullFrame
                            ? `再过 ${w.fullFrame - w.frame} 帧 · ${w.fullSource}`
                            : '本轮未满'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </Card>
  )
}
