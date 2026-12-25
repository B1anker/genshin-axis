import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { axisExecutable } from '../lib/node/axis.ts'
import { offline, replayTrace, measureTrials, type Probe } from '../scripts/validation/probe.ts'
import { parseSample } from '../lib/sample.ts'

const case19 = readFileSync(new URL('../docs/engine/inputs/19.txt', import.meta.url), 'utf8')
const play = (config: string, profile?: Probe) => replayTrace(profile ? offline(profile) : axisExecutable(), config, 1)

const near = (actual: number, expected: number, eps = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`)

const baseHeader = `options iteration=1 duration=45 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
energy every interval=30,60 amount=60;
`

const opening = `${baseHeader}
columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
columbina add weapon="apprenticesnotes" refine=1 lvl=1/20;
columbina add stats hp=4780;

linnea char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
linnea add weapon="huntersbow" refine=1 lvl=1/20;
linnea add stats hp=4780 def=1000;

illuga char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
illuga add weapon="beginnersprotector" refine=1 lvl=1/20;
illuga add stats hp=4780;

zibai char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zibai add weapon="dullblade" refine=1 lvl=1/20;
zibai add stats hp=4780;

active columbina;
columbina skill;
illuga skill;
linnea skill;
`
const combined = {
  linneaCancel: true,
  linneaWindow: true,
  linneaFirst: true,
  linneaResummon: true,
  linneaCycle: true,
  linneaGap: true,
}

function contact(follow: string, probe?: Probe) {
  const { hits, actions } = parseSample(play(opening + follow + 'wait(700);\n', probe))
  const cast = (move: string) => actions.find((a) => a.index === 1 && a.action === move)?.frame
  const frames = (name: string) => hits.filter((h) => h.index === 1 && h.ability === 'Lumi ' + name).map((h) => h.frame)
  const [heavy, next] = frames('Heavy Overdrive Hammer')
  return {
    first: heavy - cast('skill'),
    cycle: next - heavy,
    burst: cast('burst'),
    fromBurst: heavy - cast('burst'),
    gap: frames('Pound-Pound Pummeler 2')[0] - frames('Pound-Pound Pummeler 1')[0],
    million: frames('Million Ton Crush'),
    lumi: hits.filter((h) => h.ability.startsWith('Lumi ')).map((h) => [h.frame, h.ability]),
  }
}

test('Linnea timing hypotheses are independent and absent from normal battles', () => {
  const live = contact('')
  assert.deepEqual(contact('', {}), live)
  // A stray audit profile next to a production replay is inert, even when
  // the identical profile changes the offline contact frames below.
  const short = opening + 'wait(700);\n'
  const profile = { executable: axisExecutable(), probe: combined }
  assert.deepEqual(replayTrace(profile, short, 1).logs, play(short).logs)
  assert.throws(() => replayTrace(axisExecutable(), short, 1, { '225/1/1/Lumi Heavy Overdrive Hammer': true }), /离线/)
  assert.throws(() => play(short, { handoff: 31 }), /invalid timing probe/)
  assert.deepEqual([live.first, live.cycle, live.gap], [114, 318, 12])
  assert.equal(contact('', { linneaWindow: true }).first, 126)
  assert.equal(contact('', { linneaFirst: true }).first, 158)
  assert.equal(contact('', { linneaCycle: true }).cycle, 274)
  assert.equal(contact('', { linneaGap: true }).gap, 21)
  assert.equal(contact('', { linneaNearby: true }).first, 114)
  assert.equal(contact('', combined).first, 170)

  const fixed = 'wait(150-f()); linnea burst; '
  const refreshed = contact(fixed)
  const resummoned = contact(fixed, { linneaResummon: true })
  const all = contact(fixed, combined)
  assert.deepEqual([refreshed.burst, resummoned.burst, all.burst], [150, 150, 150])
  assert.deepEqual([refreshed.first, resummoned.fromBurst, all.fromBurst], [114, 170, 214])
  assert.equal(contact('linnea burst; ').burst - contact('linnea burst; ', { linneaCancel: true }).burst, 5)

  const feed = 'linnea skill:3; '
  assert.equal(contact(feed).million.length, 1)
  assert.equal(contact(feed, { linneaFourthFeed: true }).million.length, 0)
  assert.equal(contact('linnea skill:4; ', { linneaFourthFeed: true }).million.length, 1)
  assert.deepEqual(contact('').lumi, live.lumi)
}, 120000)

test('Case 19 uses the entire paired seed range without steering toward another engine', async () => {
  await assert.rejects(measureTrials(case19, 160, { firstSeed: 1, probe: { marks: {} } }), /实验条件/)
  await assert.rejects(measureTrials(case19, 160, { firstSeed: 1, probe: { opening: true } }), /实验条件/)
  const rows = await measureTrials(case19, 160, { firstSeed: 1 })
  const trial = await measureTrials(case19, 160, { firstSeed: 1, probe: combined })
  near(rows[0].dps, play(case19).dps, 1e-5)
  near(trial[0].dps, play(case19, combined).dps, 1e-5)
  assert.deepEqual(
    rows.map((r) => r.seed),
    trial.map((r) => r.seed),
  )
  assert.ok(trial.some((r, i) => r.dps !== rows[i].dps))
}, 120000)

test('Mavuika wheel startup and minimum dash travel are separate probes', () => {
  const header = readFileSync(new URL('../docs/engine/inputs/04.txt', import.meta.url), 'utf8').split('while 1')[0]
  const probe = (action: string, settings?: Probe) => {
    const { hits, actions } = parseSample(play(header + 'mavuika skill[hold=1],' + action + '; wait(130);\n', settings))
    return {
      times: hits
        .filter(
          (h) => h.ability.endsWith('(Cyclic)') || h.ability.endsWith('(Final)') || h.ability === 'Flamestrider Sprint',
        )
        .map((h) => h.frame - actions[1].frame),
      start: actions[1].frame,
    }
  }
  const wheel = 'charge[buffered=0]:3,charge[final=1]'
  const dash = 'dash[travel=1]'
  const a = probe(wheel),
    b = probe(dash)
  assert.deepEqual(a.times, [35, 77, 119, 164])
  assert.deepEqual(b.times, [6])
  assert.deepEqual(probe(wheel, { mavuikaWheel: true }), { times: [34, 76, 118, 163], start: a.start })
  assert.deepEqual(probe(dash, { mavuikaDash: true }), { times: [2], start: b.start })
  assert.deepEqual(probe(dash, { mavuikaWheel: true }), b)
  assert.deepEqual(probe(wheel, { mavuikaDash: true }), a)
  assert.deepEqual(probe('dash', { mavuikaDash: true }).times, [6])
}, 120000)
