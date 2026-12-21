// Compact, portable view of the full 60 Hz event stream. Keep unknown
// real-world pickup frames empty rather than copying the simulated values.
export function energyMarkdown(data) {
  const run = data.runs.find((r) => r.id === 'film')
  const { team, events } = run.ledger
  const who = (id) => team.find((m) => m.id === id)?.name ?? '—'
  const show = (v) => Number(v.toFixed(5))
  const ref = (o) => (o ? 'F' + o.frame + ' · ' + o.clock.toFixed(2) + ' 秒' : '—')
  const out = [
    '# 六轮充能逐笔核对',
    '',
    '[原片 P1](' +
      data.url +
      ') · [西风与接球画面](favonius.md) · [本机九组对照](http://127.0.0.1:4371/video.html#ice-energy) · [完整数据](energy.json)',
    '',
    '本表采用修订手法与录像判暴，按能量到账顺序列出模拟的每笔收支。录像列是伤害、图标或特写的证据帧，按 30 帧每秒计。模拟列按 60 帧每秒计。双方按木桩时钟、轮次与命中来源配对，无法从录像编号追踪的球保留空白。',
    '',
    '技能命中按角色机制推定产球，西风按在场暴击、各自冷却推定。双雷共鸣、普重击固定回能、阿罗夏一命的具体到账帧仅由模拟提供。Q 的录像列对应阿罗夏冷却图标、达妮卡特写、冰神爆发伤害，均不能等同于扣能帧。',
    '',
    '四人列按固定顺序显示模拟实得与结算后余额，正数已扣除溢出。0 表示本次分发未增加能量，横线表示本次不涉及该角色。展开网页明细可看到结算前数值、充能、应计与溢出。',
    '',
  ]
  for (const c of data.cycles) {
    const index = c.cycle - 1
    const q = run.windows[index]
    const seen = new Map()
    out.push(
      '## 第 ' + c.cycle + ' 轮',
      '',
      '冰神长 E 录像 F' +
        c.skillFrame +
        '，蓄能闪光 F' +
        c.flashFrame +
        '，满槽 F' +
        c.readyFrame +
        '，Q 命中 ' +
        c.burst.toFixed(2) +
        ' 秒。模拟 F' +
        q.frame +
        ' 检查 ' +
        show(q.value) +
        ' / ' +
        q.need +
        '，' +
        (q.cast ? '成功施放' : '未能施放') +
        '。',
      '',
      ...c.notes,
      '',
      '| 录像证据 | 来源 | 模拟产球 → 结算帧 | 前台接球 | ' + team.map((m) => m.name).join(' | ') + ' |',
      '|---|---|---:|---|---:|---:|---:|---:|',
    )
    for (const e of events.filter((e) => e.t >= c.from && e.t < c.to)) {
      let evidence = '—'
      if (e.kind === 'skill' && e.type === 'particle')
        evidence = ref(data.skills.find((s) => s.cycle === c.cycle && s.id === e.sourceId))
      if (e.favonius) {
        const i = seen.get(e.key) ?? 0
        const window = data.favonius.filter((s) => s.cycle === c.cycle && s.id === e.sourceId && s.proc)[i]
        evidence = window ? '推定 ' + ref(window) : '未确认'
        seen.set(e.key, i + 1)
      }
      if (e.type === 'drain') {
        const actor = e.recipients[0].id
        const frame = actor === 'anastasya' ? c.burstFrame : data.supportCasts[actor]?.[index]
        if (frame != null) evidence = 'F' + frame + ' · Q'
      }
      const cells = team.map((m) => {
        const r = e.recipients.find((x) => x.id === m.id)
        return r ? (r.delta > 0 ? '+' : '') + show(r.delta) + ' → ' + show(r.post) : '—'
      })
      const source = e.label + (e.count ? ' × ' + e.count : '')
      out.push(
        '| ' +
          [evidence, source, (e.produced == null ? '' : e.produced + ' → ') + e.frame, who(e.activeId), ...cells].join(
            ' | ',
          ) +
          ' |',
      )
    }
    out.push('')
  }
  return out.join('\n')
}
