import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepare } from '../lib/config.ts'
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { axisExecutable } from '../lib/node/axis.ts'
import { cases } from '../scripts/validation/ice.ts'
import { energyLedger } from '../scripts/validation/energy-ledger.ts'
import { textOf } from './helpers/render.ts'
import { VideoEnergySection } from '../ui/src/components/video/VideoEnergySection.tsx'
import video from '../examples/validation/energy.json' with { type: 'json' }

function observe(config, binary = axisExecutable()) {
  const cwd = mkdtempSync(join(tmpdir(), 'energy-ledger-'))
  try {
    writeFileSync(join(cwd, 'team.txt'), config)
    execFileSync(binary, ['replay', '730003'], { cwd, timeout: 30000 })
    return JSON.parse(readFileSync(join(cwd, 'trace.json'), 'utf8'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + ' vs ' + y)

test('ice observer accounts for every particle batch, receipt and burst decision', () => {
  const { config } = cases[0]
  const trace = observe(config, axisExecutable())
  const ledger = energyLedger(trace, config)
  assert.deepEqual(ledger.warnings, [])
  const particles = ledger.events.filter((e) => e.type === 'particle')
  const logs = trace.logs.filter((e) => e.event === 'energy' && e.frame >= 0 && e.frame < trace.frames)
  const queues = logs.filter((e) => e.msg === 'particle queued')
  assert.equal([...particles, ...ledger.inFlight].filter((e) => e.queued).length, queues.length)
  assert.equal(particles.length * 4, logs.filter((e) => e.msg === 'particle').length)
  for (const q of queues) {
    const e = [...particles, ...ledger.inFlight].find((e) => e.key === q.logs.source && e.produced === q.frame)
    assert.equal(e.frame, q.frame + q.logs.delay)
  }
  assert.ok(particles.some((e) => e.key === 'electro-res' && e.element === 'electro' && e.count === 1))
  assert.ok(ledger.events.some((e) => e.key === 'alyosha-c1' && e.type === 'direct'))
  assert.deepEqual(ledger.opening, { anastasya: 0, danica: 0, odette: 0, alyosha: 0 })
  const balances = { ...ledger.opening }
  for (const e of ledger.events)
    for (const r of e.recipients) {
      close(r.pre, balances[r.id])
      close(r.amount, r.delta + r.overflow)
      balances[r.id] = r.post
    }
  assert.deepEqual(balances, ledger.closing)
  assert.equal(ledger.decisions.length, trace.decisions.filter((d) => d.frame < trace.frames).length)
  for (const { cast, deficit, cdFrames, value, need } of ledger.decisions) {
    close(deficit, Math.max(0, need - value))
    if (cast) assert.equal(deficit + cdFrames, 0)
  }
})

test('Axis replay keeps the true catcher on a simultaneous delivery, separates direct refunds and caps', () => {
  const input: any = initial(catalog, '雷神国家队')
  input.duration = 20
  input.enemy.particles = 0
  Object.assign(input.team[2], { weapon: 'favoniussword', refine: 5 })
  input.emptyById = { bennett: true, xiangling: true }
  const { base, team } = prepare(input)
  const config =
    base +
    'bennett add stats cr=1; active bennett; bennett skill; xiangling attack:4; raidenshogun burst, attack:10; wait(1600);'
  const trace = observe(config)
  const ledger = energyLedger(trace, config)
  assert.deepEqual(ledger, energyLedger(trace, team))
  assert.deepEqual(ledger.warnings, [])
  const [fav, skill] = ledger.events
  assert.deepEqual(
    [fav.produced, fav.frame, skill.frame, fav.sourceId, fav.activeId, skill.activeId],
    [17, 97, 97, 'bennett', 'xiangling', 'xiangling'],
  )
  assert.ok(fav.favonius && fav.queued && fav.critHits.length)
  assert.equal(ledger.swaps[0].id, 'bennett')
  assert.equal(ledger.swaps[1].id, 'xiangling')
  for (const r of skill.recipients) {
    close(r.amount, (r.index >= 2 ? 3 : 1) * (r.active ? 1 : 0.6) * skill.count * r.er)
    assert.equal(r.pre, fav.recipients[r.index].post)
    if (r.index < 2) assert.equal(r.overflow, r.amount)
  }
  const refunds = ledger.events.filter((e) => e.key === 'raiden-burst')
  assert.ok(refunds.length >= 4)
  assert.ok(refunds.every((e) => e.type === 'direct' && e.sourceId === 'raidenshogun' && e.recipients[0].er === null))
  assert.ok(ledger.events.some((e) => e.type === 'drain' && e.recipients[0].delta === -90))

  const before = energyLedger(trace, team, { seconds: 97 / 60 })
  assert.deepEqual(before.opening, before.closing)
  assert.equal(before.events.length, 0)
  assert.equal(before.inFlight.length, 2)
  assert.ok(before.inFlight.every((e) => !e.recipients.length && e.activeId === null))
  const atPickup = energyLedger(trace, team, { startFrame: 97, seconds: 1 / 60 })
  assert.deepEqual(atPickup.warnings, [])
  assert.deepEqual(atPickup.opening, before.closing)
  assert.equal(atPickup.events.length, 2)
  assert.ok(atPickup.events.every((e) => e.t === 0 && e.producedT === -80 / 60))
  assert.equal(atPickup.closing.bennett, skill.recipients[2].post)
  assert.deepEqual(atPickup.closing, energyLedger(trace, team, { startFrame: 98 }).opening)

  // Mutate a fully capped receipt. Comparing only the end balances would miss this.
  const receipt = trace.logs.find((l) => l.msg === 'particle' && l.char_index === 0)
  receipt.logs.ER += 0.1
  const altered = energyLedger(trace, team)
  assert.deepEqual(altered.closing, ledger.closing)
  assert.ok(altered.warnings.some((w) => w.includes('F97') && w.includes('充能效率')))
  trace.logs = trace.logs.filter((l) => l.msg !== 'particle queued')
  trace.players[3].find((s) => s.frame === 97).data.energy--
  const warnings = energyLedger(trace, team).warnings
  assert.ok(warnings.some((w) => w.includes('无对应产球')))
  assert.ok(warnings.some((w) => w.includes('面板')))
})

for (const id of ['mavuika', 'skirk'])
  test(id + ' Q resource is independent from ordinary energy receipts', () => {
    const input = initial(catalog)
    input.duration = 20
    input.enemy.particles = 0
    input.team = [id, 'xilonen', 'xingqiu', 'yelan'].map((key) =>
      build(
        catalog.characters.find((c) => c.id === key),
        catalog,
      ),
    )
    input.empty = true
    const { base, team } = prepare(input)
    const q = 'if .' + id + '.burst.ready { ' + id + ' burst; }'
    const script =
      'active ' +
      id +
      '; ' +
      q +
      (id === 'skirk' ? ' skirk skill; ' : ' xilonen skill, attack:2; ') +
      q +
      ' xilonen attack:3; ' +
      q +
      ' wait(1600);'
    const ledger = energyLedger(observe(base + script), team)
    assert.deepEqual(ledger.warnings, [])
    assert.equal(ledger.opening[id], 0)
    assert.ok(ledger.events.some((e) => e.type === 'particle' && e.recipients[0].delta === 0))
    assert.ok(ledger.events.some((e) => e.type === 'special' && e.recipients[0].delta > 0))
    assert.ok(ledger.decisions.some((d) => d.id === id && d.cast && d.mode === (id === 'skirk' ? 'flash' : 'spirit')))
  })

test('each video window shows its own receipts and one Favonius verdict per on-field frame', () => {
  const people = new Map(catalog.characters.map((m) => [m.id, m]))
  for (const run of video.runs)
    for (const { cycle, from, to, readyFrame } of video.cycles) {
      const visible = (t) => t >= from && t < to
      const attempts = run.attempts.filter(
        (a) => a.id === a.active && visible((a.frame - run.ledger.startFrame) / video.simulationFps),
      )
      const frames = new Set(attempts.map((a) => [a.id, a.frame].join('/')))
      for (const { id } of run.ledger.team) {
        const text = textOf(VideoEnergySection, {
          data: video,
          people,
          initialView: { run: run.id, cycle, person: id },
        })
        const rows = run.ledger.events.filter((e) => visible(e.t) && e.recipients.some((r) => r.id === id))
        assert.equal((text.match(/(飞行 -?\d+ 帧|直接结算) · /g) ?? []).length, rows.length)
        const verdicts = /西风判定 (.*?)(原片逐帧观察|模拟明细)/.exec(text)?.[1] ?? ''
        assert.equal((verdicts.match(/\d+\.\d{2} s · F\d+/g) ?? []).length, frames.size)
        assert.ok(text.includes('F' + readyFrame))
        assert.ok(!/undefined|NaN|Infinity|\[object Object\]/.test(text))
      }
    }
})
