import { esc, fmt, icon } from './ui.ts'

const diff = (v, base) => (v / base - 1) * 100
const pct = (v) => (v > 0 ? '+' : '') + v.toFixed(2) + '%'
const signed = (v) => (Math.round(v) === 0 ? '0' : (v > 0 ? '+' : '') + fmt(v))
const six = (s) => s.counts?.[6] ?? 0
const range = (s) => fmt(s.p10) + ' – ' + fmt(s.p90)

function deviation(dps, actual) {
  const d = diff(dps, actual)
  return `<span class="${Math.abs(d) >= 5 ? 'warn' : ''}">${pct(d)}</span>`
}

// Keep the fixed-rotation distribution authoritative. The two optional files
// can be regenerated independently, including for a different recording.
export function sameTrials(team, { seed, count }, policy) {
  if (
    !policy ||
    team.id !== policy.id ||
    team.configSha256 !== policy.configSha256 ||
    policy.seed !== seed ||
    policy.count !== count ||
    policy.measuredDps !== team.measuredDps
  )
    return false
  const { baseline, adaptive, paired } = policy
  return (
    [
      adaptive?.meanDps,
      adaptive?.p10,
      adaptive?.p90,
      baseline?.p10,
      baseline?.p90,
      paired?.gainedDps,
      paired?.ci95,
    ].every(Number.isFinite) &&
    Math.abs(adaptive.meanDps - baseline.meanDps - paired.gainedDps) < 1 &&
    Math.abs(baseline?.meanDps - team.video.meanDps) < 0.5 &&
    team.video.characters.anastasya.bursts.every((g) => baseline.counts?.[g.n] === g.count) &&
    Object.values<number>(adaptive.counts ?? {}).reduce((a, b) => a + b, 0) === count &&
    six(adaptive) === six(baseline) + paired.recovered - paired.lost
  )
}

function fixedGroups(team, energy) {
  const { video, measuredDps } = team
  const groups = video.characters.anastasya.bursts
  const sixQ = groups.find((g) => g.n === 6)
  const missed = groups.filter((g) => g.n < 6)
  const n = missed.reduce((sum, g) => sum + g.count, 0)
  const missedDps = n && missed.reduce((sum, g) => sum + g.count * g.meanDps, 0) / n
  const gap = sixQ && sixQ.meanDps - video.meanDps
  const film = energy?.runs?.find(
    (r) => r.id === 'film' && r.configSha256 === team.configSha256 && Array.isArray(r.condition),
  )
  const row = (label, dps) =>
    `<div class="split-line"><span>${label}</span><b>${fmt(dps)}</b>${deviation(dps, measuredDps)}</div>`
  return `<div class="compare-split">
    <div class="flex"><h2>固定轴和实机为什么有差距？</h2><a class="end" href="#ice-energy">逐帧充能 ${icon('next', 12)}</a></div>
    <p>录像里冰神放了 6 次 Q。西风触发和接球时机有波动。${n && sixQ ? '计入少开 Q 的 <b>' + n + ' 场</b>后，均值比 6 Q 组' + (gap >= 0 ? '低' : '高') + ' ' + fmt(Math.abs(gap)) + ' DPS。' : ''}</p>
    <div class="split-line caption"><span>固定轴分组</span><span>全队 DPS</span><span>较实机</span></div>
    ${n ? row('不足 6 次 Q · ' + n + ' 场', missedDps) : ''}
    ${sixQ ? row('开出 6 次 Q · ' + sixQ.count + ' 场', sixQ.meanDps) : ''}
    ${
      film
        ? `<div class="conditioned">
      ${row('按录像判暴 · 1 场', film.dps)}
      <p class="hint">仅此场按录像对齐 ${film.condition.filter((m) => m.matched).length} 次命中的暴击结果，未计入自然模拟均值。</p>
    </div>`
        : '<p class="hint">判暴重放与当前配置不匹配或尚未生成。</p>'
    }
  </div>`
}

function changes({ paired, baseline, adaptive, count }) {
  const remaining = (Object.entries(adaptive.counts) as [any, any][])
    .filter(([q, n]) => q < 6 && n > 0)
    .sort(([a], [b]) => b - a)
    .map(([q, n]) => n + ' 场 ' + q + ' 次')
    .join('、')
  const loss = paired.lost ? '中有 ' + paired.lost + ' 场没再开满' : '全部保住'
  return `<p class="compare-delta">动态轴较固定轴 <b>${signed(paired.gainedDps)} DPS</b>。原来少开 Q 的 ${count - six(baseline)} 场中有 ${paired.recovered} 场补到 6 次，原来开满的 ${six(baseline)} 场${loss}。${remaining ? '其余 ' + remaining + '。' : ''}</p>
    <p class="hint">动态轴改变了出招和接球时机，与单场录像的差值不等于模型误差。</p>`
}

function missDetails(misses) {
  if (!misses?.length) return ''
  return `<details class="policy-detail">
    <summary>查看动态轴仍漏掉的 ${misses.length} 次 Q</summary>
    <p class="hint">下表取该轮最后一次尝试开 Q 的模拟帧。西风次数统计本轮开始至该帧，后续满能时间只追踪到本轮结束。</p>
    <div class="tablewrap"><table><thead><tr>
      <th>种子</th><th>轮次</th><th>检查帧</th><th>能量</th><th>还差</th><th>剩余冷却</th><th>西风触发</th><th>何时补满</th>
    </tr></thead><tbody>${misses
      .map(
        (w) => `<tr>
      <td>${w.seed}</td><td>${w.cycle}</td><td>F${w.frame}</td>
      <td>${w.value.toFixed(2)} / ${w.need}</td><td>${w.deficit.toFixed(2)}</td>
      <td>${w.cd} 帧</td><td>${w.favonius.length} 次</td>
      <td>${w.fullFrame ? '再过 ' + (w.fullFrame - w.frame) + ' 帧 · ' + esc(w.fullSource) : '本轮未满'}</td>
    </tr>`,
      )
      .join('')}</tbody></table></div>
  </details>`
}

function policyDetails({ adaptive, baseline, paired, holdout, training, misses, example }) {
  const { gainedDps, ci95 } = paired
  const validated = Number.isFinite(holdout?.baseline?.meanDps) && Number.isFinite(holdout?.adaptive?.meanDps)
  return `<div class="policy-tools">
    <a class="flex border" download href="/video-ice-adaptive.txt">${icon('download', 15)}下载动态轴</a>
    ${example ? `<a class="example-link" href="#ice-adaptive">逐帧比较固定轴和动态轴 · 同一种子 ${example.seed} ${icon('next', 12)}</a>` : ''}
    <details class="policy-detail">
      <summary>查看动态手法和复测结果</summary>
      ${training ? `<p>先用另外 ${training.count} 个种子，按全队平均 DPS 从 ${training.candidates.length} 套手法中选出一套。每场都用这套规则，按实际触发情况出招。</p>` : ''}
      <p><strong>${esc(adaptive.title)}</strong></p>
      <p>${esc(adaptive.note)}</p>
      ${Number.isFinite(adaptive.meanQ) && Number.isFinite(baseline.meanQ) ? `<p>冰神每场平均施放 Q　固定轴 ${baseline.meanQ.toFixed(2)} 次，动态轴 ${adaptive.meanQ.toFixed(2)} 次。</p>` : ''}
      <p>自然暴击 P10–P90 范围　固定轴 ${range(baseline)} DPS，动态轴 ${range(adaptive)} DPS。</p>
      <p>同种子配对，动态轴与固定轴的平均 DPS 差为 ${signed(gainedDps)}，95% 置信区间为 ${signed(gainedDps - ci95)} 至 ${signed(gainedDps + ci95)}。${Math.abs(gainedDps) <= ci95 ? '区间含 0，尚无法确定哪种手法更高。' : ''}</p>
      ${validated ? `<p>另用 ${holdout.count} 组新种子复测，固定轴平均 ${fmt(holdout.baseline.meanDps)} DPS，动态轴平均 ${fmt(holdout.adaptive.meanDps)} DPS，差值 ${signed(holdout.adaptive.meanDps - holdout.baseline.meanDps)}。${holdout.adaptive.counts && holdout.baseline.counts ? '冰神开出 6 次 Q 的场数从 ' + six(holdout.baseline) + ' 场变为 ' + six(holdout.adaptive) + ' 场。' : ''}</p>` : ''}
      <a href="/video-policy.json" download>下载动态对照数据</a>
    </details>
    ${missDetails(misses)}
  </div>`
}

export function iceComparison(team, batch, energy, policy) {
  if (team.id !== 'ice') return ''
  const { measuredDps: actual, video: fixed } = team
  const { count } = batch
  const paired = sameTrials(team, batch, policy) ? policy.paired : null
  const dynamic = paired && policy.adaptive
  const primary = dynamic || fixed
  const fixedSix = fixed.characters.anastasya.bursts.find((g) => g.n === 6)?.count ?? 0
  const max = Math.max(actual, primary.meanDps, fixed.meanDps)
  const row = (label, dps, n, kind) => `<div class="compare-line">
    <span>${label}</span><div class="track ${kind}"><i style="width:${(dps / max) * 100}%"></i></div><b>${fmt(dps)}</b>
    ${kind === 'real' ? '<span>基准</span>' : deviation(dps, actual)}<span>${n}</span>
  </div>`
  return `<div class="compare-grid">
    <div>
      <div class="flex"><h2>全队 DPS</h2><span class="hint end">${team.duration} 秒 · 同配装 · ${dynamic ? '各 ' : ''}${count} 场自然暴击</span></div>
      <div class="metric"><span>${dynamic ? '动态' : '固定'}轴均值</span><strong>${fmt(primary.meanDps)}</strong><span>${dynamic ? '较固定轴 ' + pct(diff(dynamic.meanDps, fixed.meanDps)) : '较实机 ' + deviation(primary.meanDps, actual)}</span></div>
      <div class="compare-line caption"><span>手法</span><span></span><span>DPS</span><span>较实机</span><span>冰神 6 Q</span></div>
      ${row('实机录像', actual, '1 / 1', 'real')}
      ${row('固定轴', fixed.meanDps, fixedSix + ' / ' + count, 'old')}
      ${dynamic ? row('动态轴', dynamic.meanDps, six(dynamic) + ' / ' + count, 'now') : ''}
      ${paired ? changes(policy) : '<p class="hint">动态对照尚未生成或与这批固定轴模拟不匹配。</p>'}
    </div>
    ${fixedGroups(team, energy)}
  </div>${paired ? policyDetails(policy) : ''}`
}
