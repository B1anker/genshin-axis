import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { axisExecutable } from '../lib/node/axis.ts'
import { replayTrace } from '../scripts/validation/probe.ts'
import { parseSample } from '../lib/sample.ts'

const play = (config: string) => replayTrace(axisExecutable(), config, 1)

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

function contact(follow: string) {
  const { hits, actions } = parseSample(play(opening + follow + 'wait(700);\n'))
  const cast = (move: string) => actions.find((a: any) => a.index === 1 && a.action === move)?.frame
  const frames = (name: string) =>
    hits.filter((h: any) => h.index === 1 && h.ability === 'Lumi ' + name).map((h: any) => h.frame)
  const [heavy, next] = frames('Heavy Overdrive Hammer')
  return {
    first: heavy - cast('skill'),
    cycle: next - heavy,
    burst: cast('burst'),
    gap: frames('Pound-Pound Pummeler 2')[0] - frames('Pound-Pound Pummeler 1')[0],
    million: frames('Million Ton Crush'),
  }
}

test('Linnea Lumi contact frames and feed counts hold in production battles', () => {
  const short = opening + 'wait(700);\n'
  assert.throws(() => replayTrace(axisExecutable(), short, 1, { '225/1/1/Lumi Heavy Overdrive Hammer': true }), /离线/)
  const live = contact('')
  assert.deepEqual([live.first, live.cycle, live.gap], [156, 320, 21])

  const refreshed = contact('wait(150-f()); linnea burst; ')
  assert.equal(refreshed.burst, 150)
  assert.equal(refreshed.first, 281)
  assert.equal(contact('linnea skill:3; ').million.length, 1)
}, 120000)

test('Mavuika wheel startup and minimum dash travel preserve default frame timings', () => {
  const header = readFileSync(new URL('../docs/engine/inputs/04.txt', import.meta.url), 'utf8').split('while 1')[0]
  const probe = (action: string) => {
    const { hits, actions } = parseSample(play(header + 'mavuika skill[hold=1],' + action + '; wait(130);\n'))
    return {
      times: hits
        .filter(
          (h: any) =>
            h.ability.endsWith('(Cyclic)') || h.ability.endsWith('(Final)') || h.ability === 'Flamestrider Sprint',
        )
        .map((h: any) => h.frame - actions[1].frame),
      start: actions[1].frame,
    }
  }
  assert.deepEqual(probe('charge[buffered=0]:3,charge[final=1]').times, [35, 77, 119, 164])
  assert.deepEqual(probe('dash[travel=1]').times, [6])
  assert.deepEqual(probe('dash').times, [6])
}, 120000)
