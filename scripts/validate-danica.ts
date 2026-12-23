// Compact alternative to validate:field. An explicit binary runs unverified
// for ad hoc diagnosis only, including native backends other than Rust.
import { resolve } from 'node:path'
import { verifiedRust } from './rust-build.ts'
import { align, delay, nativeReleases, recordings, score } from './validation/danica-triggers.ts'

const binary = process.argv[2] ? resolve(process.argv[2]) : verifiedRust().path
const clips = recordings().filter((c) => c.id !== 'old' && c.id !== 'new')
let matched = 0,
  extra = 0
for (const c of clips) {
  const a = align(c.rows, nativeReleases(c, binary))
  console.log(
    c.id,
    '配对',
    matchedText(a.matched, a.matches.length),
    '未配对实机秒数',
    a.matches
      .filter((m) => !m.actual)
      .map((m) => (m.observed / 100).toFixed(2))
      .join(', ') || '无',
    '未配对模拟秒数',
    a.extras.map((m) => (m.frame / 60).toFixed(2)).join(', ') || '无',
  )
  matched += a.matched
  extra += a.extras.length
}
function matchedText(n: number, count: number) {
  return n + '/' + count
}
const releases = clips.flatMap((c) => c.rows.filter((r) => r.response !== null))
console.log('完整回放配对', matchedText(matched, releases.length), '多预测', extra)
for (const model of ['old', 'model']) {
  const error = releases.reduce(
    (s, r) => s + Math.abs((r.response - r.hit) * 0.6 - (model === 'old' ? 10 : delay(r))),
    0,
  )
  console.log(model, '在给定实机触发候选时的平均落伤误差', (error / releases.length).toFixed(3), '帧')
}
console.log('无附着标注的丽莎普攻触发协同', releases.filter((r) => r.actor === 'lisa' && r.unit === 0).length, '次')
for (const gate of [90, 100, 105]) {
  const a = score(clips, gate)
  console.log(
    gate,
    '帧固定间隔命中原片触发候选',
    matchedText(releases.length - a.missed, releases.length),
    '多预测',
    a.extra,
  )
}
