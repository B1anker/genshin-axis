import { memo } from 'react'
import { fmt } from '@shared/format.ts'
import { damageBudget, probeError } from '@shared/validation/recording-metrics.ts'

// Narrative reports about one specific recording. The text describes fixed
// evidence, so it is deliberately not part of the locale tables.
const time = (f: number) => (f / 60).toFixed(3) + ' 秒'
const label = { cryo: '冰', electro: '雷', hydro: '水', frozen: '冻结' }
const aura = (xs: string[]) => xs?.map((a) => label[a.split(':')[0]] ?? '其他').join('、') || '无'

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {head.map((t) => (
              <th key={t} scope="col">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CriticalFollowUps({ followUps, rows, duration, reported, mean }) {
  if (!followUps) return null
  const hits = followUps.ordinals.map((id) => rows.find((r) => r.ordinal === id))
  const loss = hits.reduce((s, r) => s + r.observed - r.avg, 0) / duration
  const rest = reported - mean - loss
  return (
    <details>
      <summary>
        三次六命追击为何拉开了均值？　{followUps.allMatched} 场中有 {followUps.allCritical} 场三击全暴
      </summary>
      <p>录像中的三击都接近暴击档。模拟每场独立判暴，下面的暴击均值只统计本击暴击的场次。</p>
      <Table
        head={['木桩时间', '原片伤害', '暴击次数 / 配对场次', '模拟暴击均值', '模拟自然均值', '自然均值减原片']}
        rows={hits.map((r) => [
          r.t.toFixed(2) + ' 秒',
          fmt(r.observed),
          r.crits + ' / ' + r.avgCount,
          fmt(r.critMean),
          fmt(r.avg),
          fmt(r.avg - r.observed),
        ])}
      />
      <p>
        将每击差额除以 {duration} 秒，这三击合计比原片{loss > 0 ? '低' : '高'} {fmt(Math.abs(loss))} DPS。其余伤害合计
        {rest > 0 ? '低' : '高'} {fmt(Math.abs(rest))} DPS。差额同时受暴击与技能增益影响。
      </p>
    </details>
  )
}

function FieldPulses({ calibration, events, rows }) {
  const { changes, period } = calibration
  const checked = rows.filter((r) => r.videoLayers != null)
  const same = checked.filter((r) => r.layers === r.videoLayers).length
  const residual = Math.max(...changes.slice(5).map((c) => Math.abs(c.residualMs)))
  return (
    <details>
      <summary>
        辉域的 14 次图标变化　关键命中层数相同 {same} / {checked.length}
      </summary>
      <p>
        用第 279 到 748 帧之间的四个间隔估计本片周期为 {period} 毫秒。从首次图标出现外推，另外九次可见变化相差最多{' '}
        {residual.toFixed(1)}{' '}
        毫秒。这个数只衡量录像图标的节拍。下表用时间最近的一次模拟刷新作对照，图标遮挡、层数不变或辉域重建时，无法确认是否为同一轮。
      </p>
      <Table
        head={['原片帧', '原片时间', '图标层数', '最近模拟刷新', '模拟层数', '模拟减原片']}
        rows={changes.map((c) => {
          const [frame, n] = events.pulses.reduce((a, b) =>
            Math.abs(a[0] - c.time * 60) <= Math.abs(b[0] - c.time * 60) ? a : b,
          )
          const dt = frame / 60 - c.time
          return [
            c.frame,
            c.time.toFixed(3) + ' 秒',
            c.layers,
            time(frame),
            n,
            (dt > 0 ? '+' : '') + dt.toFixed(3) + ' 秒',
          ]
        })}
      />
      <p>命中时的层数请看「画面对照」。即使刷新只差一帧，也可能让一次攻击跨过增益边界。</p>
    </details>
  )
}

function AuraCoverage({ events, actors, before, rows }) {
  const contacts = events.aura.filter((a) => a.frame >= 2800 && a.frame <= 3000)
  const water = contacts.find((a) => a.element === 'hydro')
  const changed = water && events.weapon.includes(water.frame)
  const last = (ev) => Math.max(...ev.shred.map((a) => a[1]))
  const n3 = rows.find((r) => r.t === 50.67 && r.id === 'anastasya')
  return (
    <details>
      <summary>
        第二轮元素附着与增益到期　{time(water.frame)} 水命中{changed ? '触发冻结' : '后仅留水底'}
      </summary>
      <p>
        原片在约 47.43 秒显示星超导与潮湿。当前模拟
        {changed
          ? '先耗冰，随后重新挂冰，水命中时再次冻结，和画面仍有出入。'
          : '先挂冰，再由雷耗尽冰，水命中后留底。接下来冰命中才触发冻结。'}
      </p>
      <Table
        head={['模拟帧', '时间', '来源', '施加', '命中前', '命中后', '漩流颂歌强化刷新']}
        rows={contacts.map((a) => [
          a.frame,
          time(a.frame),
          actors.find((r) => r.id === a.owner)?.name ?? '',
          label[a.element],
          aura(a.from),
          aura(a.to),
          events.weapon.includes(a.frame) ? '是' : '—',
        ])}
      />
      <p>
        模拟首次解封时间为 {time(events.unseal[0])}，修前为 {time(before.events.unseal[0])}
        。达妮卡本轮冰抗削减计入卡肉延长后，结束时间从 {time(last(before.events))} 变为 {time(last(events))}
        。结束帧本身不再续期。
      </p>
      <p>
        本队冰神解封后，队友提供的集中增益还会持续 8 秒。三名队友共提供 3 × 12% × 1.3 = 46.8%
        暴伤，其中一名冰系队友另提供 15% × 1.3 = 19.5% 攻击力。1.3
        来自四命。增益转回队友后，冰神面板上这两部分会一起下降。
      </p>
      <p>
        50.67 秒这击在修前未能判暴。原片 {fmt(n3.observed)}，本版模拟的未暴击档 {fmt(n3.normal)}，暴击档{' '}
        {fmt(n3.critical)}。单场诊断保留自然结果 {fmt(n3.raw)}。
      </p>
      <p>
        原片在 6.78、33.21、59.28 秒各有一次碎冰。模拟碎冰出现在 {events.shatter.map(time).join('、')}。24
        秒附近多出的一次可在下方「历史实验」中对照。
      </p>
    </details>
  )
}

export const hasEvidence = (data: any) => !!(data?.calibration && data.before?.events)

export const RecordingEvidence = memo(function RecordingEvidence({ data }: { data: any }) {
  if (!hasEvidence(data)) return null
  return (
    <>
      <CriticalFollowUps {...data} />
      <FieldPulses {...data} />
      <AuraCoverage {...data} />
    </>
  )
})

/** Historical single-factor experiments, compared on one fixed replay. */
export const GapReport = memo(function GapReport({ checks, base }: { checks: any; base: any }) {
  const {
    strict,
    clock,
    revised,
    fasterDance,
    finishHorn,
    laterSkill,
    longerField,
    timingHypothesis: h,
    oneFrame,
  } = checks
  const missing = strict.nearby.filter((r) => r.frame == null)
  const accuracy = base && [h, oneFrame].map((d) => probeError(base.rows, d))
  const reportTrial = (d) =>
    `${d.trial.samples.length} 场平均 ${fmt(d.trial.mean)} DPS（${((d.trial.mean / 445519 - 1) * 100).toFixed(2)}%），其中三击全暴 ${d.trial.critical.count} 场，均值 ${fmt(d.trial.critical.mean)}`
  const net = missing.reduce((s, r) => s + r.observed, 0) - strict.extra.reduce((s, r) => s + r[2], 0)
  const same = (d) => d.honor.filter((r) => r.units === r.applied).length
  const ice = (d, t) => d.nearby.find((r) => r.t === t).normal
  const target = (r) => r.nearby.find((a) => a.t === 54.24)
  return (
    <>
      <p>
        以下固定比较原轴种子 1 和独立实验。原轴漏算的伤害减去额外伤害，净少 {fmt(net)}，折合 {fmt(net / 73.29)}{' '}
        DPS。实验沿用复核手法与原片配装，不参与上方统计。最后一列按原片接近的档位试算，感电不能暴击。
      </p>
      <Table
        head={['原片漏击', '实测', '实验命中', '时间差', '实验伤害档']}
        rows={missing.map((r) => {
          const m = h.nearby.find((a) => a.ordinal === r.ordinal)
          return [
            r.t.toFixed(2) + ' 秒 · ' + m.skill,
            fmt(r.observed),
            time(m.frame),
            Math.round((m.frame / 60 - r.t) * 1000) + ' 毫秒',
            fmt((r.t === 73.29 ? m.critical : m.normal) ?? m.raw),
          ]
        })}
      />
      <p>
        <b>23.64 至 26.25 秒</b>　原轴两次普攻命中只隔 8
        帧，协同窗口尚未打开。原片换人后才出现第四段的第二击。实验分开发射与命中，并让符合条件的普攻在 90
        帧后触发协同。再分别消耗冰附着和冻结，{time(strict.shatter[1])}{' '}
        多出的碎冰消失，后续雷留底，水命中恢复感电。感电仍晚约 11 帧，其中水命中晚约 5 帧，引擎首跳再等 10
        帧，原片只隔约 4 帧。协同间隔和双层消耗仍有待独立验证。
      </p>
      <p>
        <b>29.16 秒</b>　战技起手时取消了旧角笛。只将替换推迟到新战技命中，旧角笛在第{' '}
        {finishHorn.nearby.find((a) => a.t === 29.16).frame} 帧打出 3,928。
      </p>
      <p>
        <b>48.98 秒</b>　严格版第二轮六命追击较早，协同能赶上额外一击。仅把该战技起手后移 4 帧，额外命中从{' '}
        {strict.extra.length} 次变为 {laterSkill.extra.length} 次。复核版已没有这次额外雷伤。
      </p>
      <p>
        <b>73.29 秒</b>　末两击在第 {clock.late[0][0]} 帧才生成，超过截止帧 4,397。前两轮测得同舞步间隔约 234 帧。只将
        112 / 127 帧改为 109 / 125 帧，末击移至第 {fasterDance.nearby.at(-1).frame} 帧，赶上新枝增益的最后一帧。
      </p>
      <p>
        <b>辉域为何中断</b>　复核版最后一击星超导在第 2,847 帧。按 6 秒计，辉域在第 3,207 帧消失，距结算还差 2
        帧。原片两次星超导间隔约 6.81 秒，中间图标仍从 4 层变为 5 层。仅把普通棱晶存续改为 7 秒后，54.24 秒暴击档从{' '}
        {fmt(target(revised).critical)} 到 {fmt(target(longerField).critical)}，实测 4,814。模拟仍只有 4
        层。这段录像不足以确定所有队伍的辉域都持续 7 秒。
      </p>
      <p>
        <b>合并实验</b>　种子 1 配对 {h.matched} / 253，额外 {h.extra.length} 次。{reportTrial(h)}
        。配对只检查来源、元素和时间顺序，容差 0.70 秒。29.61 秒的新战技仍与实测有出入。
      </p>
      <p>
        <b>53.40 秒少挂一次冰</b>　前一次普攻跨过了 2.5 秒附着重置点。保留冷却，试将两次起手和第五段中间一击各调整 1
        帧，结算时从 4 层变为 5 层。42 段普攻的附着与录像相符数从复核手法的 {same(revised)} 段，经合并实验的 {same(h)}{' '}
        段，变为 {same(oneFrame)} 段。{oneFrame.trial ? reportTrial(oneFrame) + '。' : ''}
        这是对输入误差的测试，未修改原轴。
      </p>
      <Table
        head={['木桩时间', '实测', '复核手法', '只延长存续', '再合并时序及一帧试验']}
        rows={[53.64, 54.24, 56.85].map((t) => [
          t.toFixed(2) + ' 秒',
          fmt(revised.nearby.find((r) => r.t === t).observed),
          ...[revised, longerField, oneFrame].map((d) => fmt(t === 54.24 ? target(d).critical : ice(d, t))),
        ])}
      />
      <p>
        按未暴击、暴击、未暴击三档试算。第五层让后两击更接近原片，但 53.64 秒那一击又高了约
        3.1%。仍需区分图标变化与命中实际读取增益的时刻。
      </p>
      {accuracy?.every(Number.isFinite) && (
        <p>
          <b>与上次同口径比较</b>　固定原有 {base.metrics.count} 击和原先的暴击推断，种子 1
          的逐击加权绝对误差从交叉验证前原轴的 {base.metrics.wape.toFixed(2)}% 降到合并实验的 {accuracy[0].toFixed(2)}
          %，再到一帧试验的 {accuracy[1].toFixed(2)}%。这项诊断借用了录像的伤害档位，与 160 场平均 DPS 的偏差含义不同。
        </p>
      )}
      <details>
        <summary>查看 42 段普攻是否挂冰</summary>
        <Table
          head={['木桩时间', '原片', '复核手法', '合并实验', '一帧试验']}
          rows={oneFrame.honor.map((r, i) => [
            r.t.toFixed(2) + ' 秒',
            r.units ? '挂冰' : '无',
            ...[revised, h, oneFrame].map((d) => {
              const a = d.honor[i]
              return (
                '第 ' +
                a.frame +
                ' 帧 · ' +
                (a.applied == null ? '缺失' : a.applied ? '挂冰' : '无') +
                (a.applied === r.units ? '' : '（不符）')
              )
            }),
          ])}
        />
      </details>
    </>
  )
})

/** Before/after comparison of the two engine revisions on the fixed axis. */
export const CrossReport = memo(function CrossReport({ data, cross: c }: { data: any; cross: any }) {
  const { old, current, stages, clocks, personal } = c
  const p = stages.current,
    prior = stages.previous,
    gate = stages.shortGate
  const gain = current.expectation.mean - old.expectation.mean
  const legacyHits = new Map(data.legacy.rows.filter((r) => r.status === 'matched').map((r) => [r.ordinal, r]))
  const common = data.rows.filter(
    (r) => r.status === 'matched' && legacyHits.has(r.ordinal) && r.before?.status === 'matched',
  )
  const wape = (hits) =>
    (
      (100 * hits.reduce((s, h) => s + Math.abs(h.compared - h.observed), 0)) /
      hits.reduce((s, h) => s + h.observed, 0)
    ).toFixed(2)
  const { legacy, rows } = data
  const missing = rows.filter((r) => r.status === 'missing'),
    extra = rows.filter((r) => r.status === 'extra')
  const first = rows.find((r) => r.ordinal === data.followUps.ordinals[0])
  const amount = (v) => (v > 0 ? '+' : '') + fmt(v)
  const budget = damageBudget(data)
  const scale = Math.max(...budget.map((b) => Math.abs(b.delta)))
  const rate = (x) => x.checked.filter((r) => r.sim === r.applied).length + ' / ' + x.matched
  const same = personal.freeze.filter((r) => r.ice.length > 0 && r.lines === 2).length
  const single = personal.freeze.filter((r) => !r.ice.length && r.lines === 1).length
  return (
    <>
      <div className="flex rowtitle">
        <h2>交叉验证 · 固定原轴</h2>
        <a className="end" href="/video.html#ice">
          查看零命录像核验
        </a>
      </div>
      <p className="hint">
        固定比较两版引擎的 {data.iterations} 场自然均值，配装与 {data.actions.length}{' '}
        步输入相同。上方切换口径不会改变本节。
      </p>
      <div className="interval">
        <b>
          修正前 {fmt(legacy.mean)} → 修正后 {fmt(data.mean)} DPS
        </b>
        <span>
          对比原片 {fmt(data.reported)}，相差 {amount(data.mean - data.reported)} DPS
        </span>
      </div>
      <p className="hint">下面按技能拆分每秒伤害差额。三次追击与两次大招的差距方向相反。</p>
      <div className="ledger">
        {budget.map(({ label, count, delta }) => (
          <div key={label}>
            <span>
              {label}
              {count ? ' · ' + count + ' 击' : ''}
            </span>
            <div aria-hidden="true">
              <i className={delta > 0 ? 'more' : 'less'} style={{ width: `${(50 * Math.abs(delta)) / scale}%` }} />
            </div>
            <b>{amount(delta)}</b>
          </div>
        ))}
      </div>
      <p className="hint">
        左侧表示低于原片，右侧表示高于原片。前四行只统计冰神在每场都配对成功的命中。差额含暴击和增益差异。
      </p>
      <details open>
        <summary>去掉暴击抽样波动后，原轴期望提升 {fmt(gain)} DPS</summary>
        <p>
          按每击的未暴击伤害 ×（1 ＋ 实际暴击率 × 暴击伤害）复算，期望从 {fmt(old.expectation.mean)} 变为{' '}
          {fmt(current.expectation.mean)} DPS。两版都保留各自 {data.iterations} 场实际触发的命中与增益。
        </p>
        <p>
          自然均值增加 {fmt(data.mean - legacy.mean)} DPS，其中 {fmt(data.mean - legacy.mean - gain)}{' '}
          来自这批样本的暴击波动。动作帧改变后，即使使用相同种子，同一击也可能抽到不同的随机数。
        </p>
        <p>
          再固定原来可比的 {common.length} 击与判暴口径，单场加权绝对误差从{' '}
          {wape(common.map((r) => legacyHits.get(r.ordinal)))}% 降至 {wape(common)}%。
        </p>
      </details>
      <details>
        <summary>四组录像 · 冰雷附着、动作与伤害</summary>
        <Table
          head={['对照', '检查项', '交叉验证前', '本次']}
          rows={[
            ['六命原片', '冰雷附着标记一致', rate(old), rate(current)],
            [
              '六命原片',
              '第四段命中时间平均绝对误差',
              old.n4Error.toFixed(2) + ' 帧',
              current.n4Error.toFixed(2) + ' 帧',
            ],
            [
              '零命原片',
              '冰雷附着标记一致',
              prior.applications + ' / ' + prior.paired,
              p.applications + ' / ' + p.paired,
            ],
            ['零命原片', '第四段命中时间平均绝对误差', prior.n4Error.toFixed(2) + ' 帧', p.n4Error.toFixed(2) + ' 帧'],
            ...current.clips.map((r, i) => [
              i ? '薇斯纳队' : '达妮卡队',
              r.paired + ' 击抽查 · 加权绝对误差',
              old.clips[i].wape.toFixed(3) + '%',
              r.wape.toFixed(3) + '%',
            ]),
          ]}
        />
        <p>
          按配对的每一击检查有无冰雷附着，包含两边均未附着的命中。只验证标记，无法单凭它测出元素残量。六命普攻从{' '}
          {old.normalMatches} / 42 到 {current.normalMatches} / 42，53.40 秒仍少挂一次冰。原片 49.92 到 52.41 秒相隔约
          149 帧，模拟第 2,995 到 3,146 帧相隔 151 帧，提前用掉了下一窗口的首次附着。
        </p>
        <p>
          两套引擎统一在命中时检查附着冷却。冰神荣耀第四段改为起手后第 12、27、35 帧。阿罗夏开大后，旧领域在第 7
          帧仍可命中，第 27 帧已失效，暂按第 17 帧交接。零命原片 64.86 秒的旧领域伤害恢复。
        </p>
      </details>
      <details>
        <summary>辉域与协同 · 为什么暂时保留现有参数</summary>
        <p>
          零命录像有 {c.reactions} 次星超导，最长间隔 {c.longestGap} 秒，不能区分持续 6 秒与 7 秒。六命录像 47.43 至
          54.24 秒相隔 {personal.longestGap} 秒，图标期间仍变为 5
          层。现有模型会在复核手法中提前中断，严格原轴则多打了一次协同。
        </p>
        <Table
          head={['假设结算周期', '零命图标吻合', '六命图标吻合']}
          rows={clocks.map((r) => [r.ms + ' 毫秒', r.matched + ' / 28', r.personal + ' / 13'])}
        />
        <p>
          从首次星超导起，按战报每个窗口的冰雷附着数加一层天赋推算。假设辉域连续存在，周期用于对照录像，不能直接当作持续时间。
        </p>
        <p>
          零命录像 {c.anchorIntervals.length} 个协同间隔有 {c.shorterThan105} 个短于 105 帧。只把触发间隔从 105 改成 90
          帧，模拟多余协同从 {p.extraAnchors} 次变为 {gate.extraAnchors} 次，平均时间误差从{' '}
          {p.anchorErrorFrames.toFixed(2)} 增至 {gate.anchorErrorFrames.toFixed(2)} 帧。六命录像也从多出{' '}
          {current.extraAnchors} 次变为多出 {gate.others.extraAnchors} 次。固定额外等待 15 帧仍是近似。
        </p>
        <p>
          冻结后达妮卡首次触发星超导，期间无碎冰和其他星超导。补冰的 {same} 次均为双行，未补冰的 {single}{' '}
          次均为单行。18.09 和 20.13 秒间未重新冻结，仍连续出现双行。无法据此认定每次双行都清空两层元素。
        </p>
      </details>
      <details>
        <summary>
          种子 1 · 还差 {missing.length} 击，多出 {extra.length} 击
        </summary>
        <Table
          head={['状态', '时间', '来源', '伤害']}
          rows={[
            ...missing.map((r) => ['仅原片', r.t + ' 秒', r.name, fmt(r.observed)]),
            ...extra.map((r) => ['仅模拟', time(r.frame), r.skill, fmt(r.raw)]),
          ]}
        />
        <p>
          29.16 秒旧角笛被新战技提前取消。73.29 秒两击在模拟截止后才到达。24.72 秒多出碎冰，48.98
          秒多出协同。相关单因素实验保留在下方历史记录。
        </p>
        <p>
          {first.t} 秒首轮追击暴击档 {fmt(first.compared)}，实测 {fmt(first.observed)}。只把 {first.layers}{' '}
          层替换为图标的 {first.videoLayers} 层会得到 {fmt(first.fieldOnly)}。严格原轴在 50.19 至 51.51
          秒的增益和层数仍有偏差，保留自然判暴。<a href="#timing">查看逐帧校时对照</a>
        </p>
      </details>
    </>
  )
})
