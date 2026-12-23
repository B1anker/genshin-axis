import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import input from '../public/recording-team.json' with { type: 'json' }
import data from '../public/recording.json' with { type: 'json' }
import { prepare } from '../lib/config.ts'
import { axisExecutable } from '../lib/axis.ts'
import { offline } from '../scripts/validation/probe.ts'
import { configs, batch, runSample, observations, tier, pairs } from '../scripts/validate-recording.ts'
import { evidence } from '../public/recording-events.ts'
import { filterRows, rowsCsv, comparison } from '../public/recording.ts'

const read = (file) =>
  readFileSync(new URL('../examples/validation/recording/' + file, import.meta.url), 'utf8').trimEnd()

test('recorded team uses all 20 pieces, base talents, empty starts and the fixed action script', () => {
  const { team, base } = prepare(input)
  assert.deepEqual(
    team.map((c) => [c.id, c.level, c.cons]),
    [
      ['danica', 90, 0],
      ['odette', 90, 0],
      ['anastasya', 100, 6],
      ['vodyanitsa', 90, 2],
    ],
  )
  assert.ok(input.team.every((c) => c.pieces.length === 5 && c.pieces.every((p) => p.subs.length === 4)))
  assert.deepEqual(team[2].talents, [1, 8, 8])
  assert.equal(base.match(/start_energy=0/g).length, 4)
  assert.equal(base.match(/tenacityofthemillelith" count=4/g).length, 2)
  assert.equal(read('team.txt'), base + read('axis.txt'))
  assert.equal(data.actions.length, 95)
  assert.deepEqual(
    [...read('axis.txt').matchAll(/wait\((\d+) - f/g)].map((m) => +m[1]),
    data.actions.map((a) => a.wait),
  )
})

test('frame index, action times and integer hit log reconcile with the new round only', () => {
  const frames = read('frames.tsv')
    .split('\n')
    .slice(1)
    .map((s) => s.split('\t'))
  const video = observations()
  assert.equal(frames.length, 2411)
  assert.equal(+frames[198][2], 0)
  assert.equal(video.length, 253)
  for (const r of [...video, ...data.actions]) {
    assert.equal(+frames[r.videoFrame][1], r.pts)
    assert.ok(r.t >= 0 && r.t <= data.duration)
  }
  assert.equal(
    video.reduce((n, r) => n + r.observed, 0),
    32651536,
  )
  assert.equal(Math.max(...video.map((r) => r.observed)), data.maxHit)
  for (const a of data.actors) {
    const hits = video.filter((v) => v.id === a.id)
    const diff = a.observed - hits.reduce((n, v) => n + v.observed, 0)
    assert.ok(diff >= 0 && diff < hits.length)
  }
})

test('matching ignores damage and skips distant ticks, ambiguous or impossible tiers stay undetermined', () => {
  const video = [
    { t: 1, observed: 555 },
    { t: 2, observed: 2 },
  ]
  const sim = [
    { frame: 60, damage: 2 },
    { frame: 120, damage: 555 },
    { frame: 360, damage: 555 },
  ]
  assert.deepEqual(pairs(video, sim), [
    [video[0], sim[0]],
    [video[1], sim[1]],
    [null, sim[2]],
  ])
  const h = { damage: 100, crit: false, calc: { cd: 1, cr: 0.8 } }
  assert.equal(tier(200, h), true)
  assert.equal(tier(100, h), false)
  assert.equal(tier(150, h), null)
  assert.equal(tier(100, { ...h, calc: { cd: 0.1, cr: 0.8 } }), null)
  assert.equal(tier(200, { ...h, calc: { cd: 1, cr: 0 } }), null)
})

const variants = [data, data.calibrated, data.revised]

test('each published replay uses the same builds, and replays with frozen pre-fix tiers', () => {
  // Published before Odette's A1 transfer was delayed.
  const binary = offline({ oldTransfer: true })
  const marks = new Map(data.rows.filter((r) => r.ordinal).map((r) => [r.ordinal, r.before.crit]))
  for (const [i, [name, script]] of Object.entries(configs).entries()) {
    const sample = variants[i]
    assert.equal(read(name + '.txt'), script.trimEnd())
    assert.equal(
      script.split('active danica;')[0].replace(' polestar_ms=3910', ''),
      configs.team.split('active danica;')[0],
    )
    assert.deepEqual(
      [...script.matchAll(/wait\((\d+) - f/g)].map((m) => +m[1]),
      sample.actions.map((a) => a.wait),
    )
    const run = batch(1, binary, script, marks)
    assert.equal(run.mean, sample.seedDps)
    assert.equal(run.matchedDps, sample.matchedDps)
    assert.deepEqual(run.events, sample.events)
    const firstHit = ({ ordinal, frame, raw, compared, layers, crit, normal, critical }: any) => [
      ordinal,
      frame,
      raw,
      compared,
      layers,
      crit,
      normal,
      critical,
    ]
    assert.deepEqual(run.rows.map(firstHit), sample.rows.filter((r) => r.status !== 'beforeOnly').map(firstHit))
    assert.equal(sample.rows.filter((r) => r.status === 'matched').length, 250)
    assert.equal(sample.rows.filter((r) => r.status === 'matched' && r.id === 'anastasya').length, 111)
    assert.equal(sample.rows.filter((r) => r.ordinal).length, 253)
    for (const r of sample.rows) {
      if (r.status === 'missing') assert.equal(r.compared, null)
      if (r.crit == null) assert.equal(r.raw, r.compared)
      if (r.ordinal) {
        assert.equal(r.crit, r.before.crit)
        assert.equal(r.observed, r.before.observed)
        assert.ok(r.avgCount >= 0 && r.avgCount <= sample.iterations)
        assert.equal(r.avgCount > 0, Number.isFinite(r.avg))
      }
    }
  }
}, 120000)

test('Odette keeps two stacks through the Wing that lands within 4.12 s of her summon, as recorded', () => {
  const stacks = (binary) => {
    const { hits } = runSample(1, binary, configs.team)
    return hits
      .filter((h) => h.ability === 'Adagio: Phantom Night Dancers')
      .flatMap(({ frame }) =>
        hits
          .filter(
            (h) => h.ability.endsWith('Dance Move (Stellar-Conduct)') && h.frame > frame && h.frame - frame <= 248,
          )
          .map((h) => [h.ability.slice(1, 6), Math.round((h.calc.reaction_mods['odette-a1-buff'] ?? 0) / 0.15)]),
      )
  }
  // Round 1's Wing lands at 4.18 s in the replay and at 4.05 s in the clip.
  const rounds = (wing) => [
    ['Plume', 3],
    ['Plume', 3],
    ['Wing"', wing],
    ['Plume', 3],
    ['Wing"', wing],
  ]
  assert.deepEqual(stacks(axisExecutable()), rounds(2))
  assert.deepEqual(stacks(offline({ oldTransfer: true })), rounds(1))
}, 120000)

test('paired errors use the same rows, extra hits and natural DPS remain in the report', () => {
  for (const sample of [data.before, ...variants]) {
    assert.equal(sample.iterations, 160)
    assert.deepEqual(
      sample.samples.map((s) => s.seed),
      Array.from({ length: 160 }, (_, i) => i + 1),
    )
    assert.ok(Math.abs(sample.samples.reduce((n, r) => n + r.dps, 0) / 160 - sample.mean) < 0.0001)
  }
  for (const sample of variants) {
    const { rows, metrics } = sample
    const paired = filterRows(rows, { difference: 'paired', sort: 'time' })
    const fixed = filterRows(rows, { difference: 'inferred', sort: 'time' })
    assert.equal(paired.length, metrics.count)
    assert.equal(fixed.length, metrics.inferredCount)
    const error = (list, which) =>
      (100 * list.reduce((n, r) => n + Math.abs(r.observed - which(r).compared), 0)) /
      list.reduce((n, r) => n + r.observed, 0)
    assert.ok(Math.abs(error(paired, (r) => r.before) - metrics.beforeWape) < 0.0001)
    assert.ok(Math.abs(error(paired, (r) => r) - metrics.wape) < 0.0001)
    assert.ok(Math.abs(error(fixed, (r) => r) - metrics.inferredWape) < 0.0001)
    assert.ok(Math.abs(rows.reduce((s, r) => s + (r.compared ?? 0), 0) / data.duration - sample.matchedDps) < 0.001)
    assert.ok(
      Math.abs(rows.reduce((s, r) => s + (r.before?.compared ?? 0), 0) / data.duration - data.before.matchedDps) <
        0.001,
    )
    assert.match(comparison({ ...sample, before: data.before }), /445,519/)
  }
})

test('icon and trigger evidence stay outside the simulator', () => {
  const { changes, period } = data.calibration
  assert.equal(period, 3910)
  assert.ok(changes.slice(5).every((c) => Math.abs(c.residualMs) < 24))
  const inspected = filterRows(data.rows, { difference: 'hud', sort: 'time' })
  assert.equal(inspected.length, 11)
  assert.equal(Math.round(inspected[0].fieldOnly), 3088441)
  assert.equal(Math.round(inspected[0].compared), 2906768)
  assert.match(rowsCsv(inspected), /原片图标层数/)
  assert.equal(data.calibrated.rows.find((r) => r.t === 10.68 && r.videoLayers).layers, 6)
  assert.equal(data.calibrated.actions.length, 95)
  assert.equal(data.revised.actions.length, 96)
  const { events, rows } = data.revised
  const windup = data.revised.actions.find((a) => a.action.includes('起手，六命战技取消'))
  assert.equal(events.unseal[0], windup.simFrame + 32)
  assert.ok(!events.weapon.includes(2848) && events.weapon.includes(2995))
  assert.ok(events.aura.find((r) => r.frame === 2848).to[0].startsWith('hydro'))
  assert.equal(
    data.before.events.shred.some(([f, end]) => f === 2952 && end > f),
    true,
  )
  assert.equal(
    events.shred.some(([f, end]) => f === 2952 && end > f),
    false,
  )
  const n3 = rows.find((r) => r.t === 50.67 && r.id === 'anastasya')
  assert.equal(n3.crit, null)
  assert.equal(n3.raw, n3.compared)
  assert.ok(Math.abs(n3.critical - n3.observed) < 5)
})

test('recorded crit counts and mechanism evidence cover all three comparisons', () => {
  for (const sample of variants) {
    const { allMatched, allCritical, ordinals } = sample.followUps
    const peaks = sample.rows.filter((r) => ordinals.includes(r.ordinal))
    assert.equal(allMatched, 160)
    assert.deepEqual(
      peaks.map((r) => r.t),
      [10.68, 43.08, 67.5],
    )
    for (const p of peaks) {
      assert.ok(p.crits >= allCritical && p.crits <= p.avgCount)
      assert.ok(Math.abs(p.critMean - p.critical) < 0.01)
      assert.ok(Math.abs((p.critMean * p.crits + p.normal * (p.avgCount - p.crits)) / p.avgCount - p.avg) < 0.01)
    }
    const detail = evidence({ ...sample, before: data.before, calibration: data.calibration })
    assert.match(detail, /三击全暴/)
    assert.match(detail, /14 次图标变化/)
    assert.match(detail, sample === data.revised ? /水命中后仅留水底/ : /水命中触发冻结/)
    assert.doesNotMatch(detail, /NaN|undefined/)
    assert.match(rowsCsv(peaks, '核验'), /修后暴击次数/)
  }
})
