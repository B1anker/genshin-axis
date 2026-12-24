import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { effectWindows, sealMeter } from '../lib/effects.ts'
import { mechanicBreakdown } from '../shared/combat/timeline.ts'
import { energyReport } from '../lib/energy.ts'
import { abilityName } from '../shared/combat/ability-names.ts'

const ice = '冰神双冰双雷',
  wind = '薇斯纳星扩散',
  anchor = '米提亚星超导'
const member = (id) =>
  build(
    catalog.characters.find((c) => c.id === id),
    catalog,
  )
function input(name: string): any {
  return { ...initial(catalog, name), duration: 30, iterations: 8 }
}
async function play(i: any, script: string | null, driver?: string) {
  const { base, team } = prepare(i)
  if (!script) script = plans(team).find((p) => p.driver === driver && p.title === '集中爆发').script
  const raw = await simulate(base + script + '\n', true, undefined, true)
  const { replay: r } = raw
  assert.ok(!r.warning, r.warning)
  const { actions, hits } = parseSample(raw, team)
  assert.deepEqual(energyReport(r, team, actions).warnings, [])
  return { hits, actions, logs: r.logs, effects: effectWindows({ ...raw, ...r }, team, i.duration * 60) }
}

test('Honor shares the meter, splits the three slot inputs and resumes E at the final hit', async () => {
  const { effects, hits, logs } = await play(
    input(ice),
    'active anastasya; anastasya skill[hold=1],burst,attack:5; anastasya skill[unseal=2], skill[unseal=3], skill[unseal=4]; wait(710);',
  )
  const gauge = sealMeter(logs, 0)
  assert.deepEqual(gauge[0], { frame: 156, data: { total: 120, progress: 0 } })
  assert.deepEqual(gauge.at(-1), { frame: 318, data: { total: 120, progress: 120 } })
  const by = (key) => effects.filter((e) => e.key === 'anastasya-' + key)
  assert.deepEqual(
    by('sealed').map((e) => [e.recipient, e.start, e.end]),
    [
      [1, 156, 318],
      [2, 156, 318],
      [3, 156, 318],
    ],
  )
  assert.deepEqual(
    hits.filter((h) => h.ability.startsWith('Normal 4')).map((h) => h.frame),
    [318, 328, 337],
  )
  assert.deepEqual(
    by('doom-ready').map((e) => [e.start, e.end]),
    [
      [318, 337],
      [318, 371],
      [318, 416],
    ],
  )
  assert.equal(by('burst-honor')[0].end, 490)
  assert.ok(by('a1-buff').some((e) => e.recipient === 0 && e.start === 156 && e.detail.includes('+48%')))
  assert.equal(by('a1-sealed').length, 3)
  assert.ok(by('a1-sealed').every((e) => e.end - e.start === 480))
  const ordinary = hits.filter((h) => h.ability === 'Doom 1')
  assert.equal(ordinary.length, 5)
  assert.ok(ordinary.every((h) => Math.abs(h.calc.def_mod - 190 / 390) < 1e-6))
  assert.equal(hits.find((h) => h.ability.startsWith('Doom 3')).frame, 490)
})

test('An early swap must wait for the 14 s cap, then use that slot’s Doom before entering', async () => {
  const { effects, actions } = await play(
    input(ice),
    'active anastasya; anastasya skill[hold=1],burst; odette swap; odette attack; wait(80);',
  )
  const lock = effects.find((e) => e.key === 'anastasya-sealed')
  assert.equal(lock.end - lock.start, 14 * 60)
  assert.equal(actions.find((a) => a.action === 'unseal2').frame, lock.end)
  assert.ok(actions.find((a) => a.action === 'swap').frame > lock.end)
})

test('Love locks the outgoing archon, allows stellar acceleration and C6 only fires once', async () => {
  const i = input(ice)
  i.team[0].cons = 6
  const { actions, effects, hits } = await play(
    i,
    'active anastasya; anastasya skill,burst; odette swap; wait(90); mitya swap; wait(90); anastasya swap; wait(90);',
  )
  const seal = effects.filter((e) => e.key === 'anastasya-sealed')
  assert.equal(seal.length, 1)
  assert.equal(seal[0].recipient, 0)
  assert.ok(seal[0].end - seal[0].start < 20 * 60)
  assert.ok(actions.find((a) => a.index === 0 && a.action === 'swap').frame >= seal[0].end)
  const bonus = hits.filter((h) => h.ability.startsWith('Triumph (C6)'))
  assert.equal(bonus.length, 1)
  assert.match(abilityName('anastasya', bonus[0].ability), /额外凯旋/)
  assert.equal(hits.filter((h) => h.ability.startsWith('Triumph')).length, 2)
})

test('C6 Honor planner consumes the free shot before unsealing, keeping all three team shots', async () => {
  const i = input(ice)
  i.team[0].cons = 6
  const { hits } = await play(i, null, 'anastasya')
  const first = hits.filter((h) => h.ability.startsWith('Doom 3')).slice(0, 2)
  assert.match(abilityName('anastasya', first[0].ability), /额外裁灭/)
  assert.ok(!first[1].ability.includes('C6'))
})

test('Danica N3 uses two contacts but a single grant, Q into Purge refills once under Radiance', async () => {
  const i = input(anchor)
  const normal = await play(i, 'active danica; danica skill,attack:4; wait(100);')
  assert.deepEqual(
    normal.hits.filter((h) => h.ability.startsWith('Storm Anchor')).map((h) => h.frame),
    [68, 112, 155, 177, 240],
  )
  const { hits } = await play(
    i,
    'active anastasya; anastasya skill; danica skill,burst,attack:4,skill; if .danica.will >= 100 { danica skill; } wait(180);',
  )
  assert.deepEqual(
    hits.filter((h) => h.ability.startsWith('Will to Purge')).map((h) => h.frame),
    [432, 492],
  )
  const burst = hits.filter((h) => h.index === 2 && h.ability.startsWith('Burst'))
  assert.equal(burst.length, 7)
  assert.deepEqual(
    burst.filter((h) => h.reaction === 'stellar-conduct').map((h) => h.frame),
    [burst[1].frame, burst[6].frame],
  )
})

test('C2 Danica uses the order after auto-entry and stops after five Purges', async () => {
  const i = input(anchor)
  i.team[2].cons = 2
  const { hits } = await play(i, null, 'danica')
  const moves = hits.filter((h) => h.index === 2)
  assert.equal(moves[0].ability, 'Skill Entry')
  assert.match(moves[1].ability, /^Will to Purge/)
  const fifth = moves.filter((h) => h.ability.startsWith('Will to Purge'))[4]
  assert.ok(fifth)
  assert.ok(!moves.some((h) => h.frame > fifth.frame && h.ability.startsWith('Normal ')))
})

function pair(spacing, archon = true) {
  const i = input(wind)
  i.team[0] = member('kaedeharakazuha')
  if (!archon) i.team[3] = member('sucrose')
  Object.assign(i.enemy, { count: 2, spacing })
  return i
}
const vortices = (logs) => logs.filter((l) => l.msg === 'stellar vortex')
test('Separated vortices keep their lifetime on conversion and share one A4 upgrade per second', async () => {
  const { hits, logs, effects } = await play(
    pair(8.8),
    'active odette; odette skill; kaedeharakazuha skill; vodyanitsa skill; wait(450);',
  )
  const events = vortices(logs)
  assert.deepEqual(
    events.filter((e) => e.logs.phase === 'create').map((e) => e.logs.level),
    [2, 1],
  )
  for (const t of [1, 2]) {
    assert.deepEqual(
      effects
        .filter((e) => e.key.startsWith('vortex-') && e.target === t)
        .map((e) => [e.start, e.end, e.label.startsWith('流荡')]),
      [
        [63, 142, false],
        [142, 244, true],
        [244, 245, true],
      ],
    )
  }
  const boom = hits.filter((h) => h.ability === 'Stellar Swirl Detonation')
  assert.deepEqual(
    boom.map((h) => h.target),
    [1, 2],
  )
  assert.ok(boom.every((h) => h.contributors.length >= 2))
})

test('Legacy Vodyanitsa team uses spatial grouping, two level-1 explosions can hit both targets', async () => {
  const i = pair(6.6, false)
  const { logs, hits, effects } = await play(
    i,
    'active vodyanitsa; vodyanitsa skill; odette skill; kaedeharakazuha skill; wait(450);',
  )
  const summary = mechanicBreakdown({ hits, effects }, i.team, 30)
  assert.match(summary.at(-1).label, /风旋引爆 2 次 · 4 命中/)
  const boom = vortices(logs).filter((e) => e.logs.phase === 'detonate')
  assert.deepEqual(
    boom.map((e) => [e.logs.level, e.logs.wandering]),
    [
      [1, true],
      [1, true],
    ],
  )
  assert.equal(hits.filter((h) => h.ability === 'Stellar Swirl Detonation').length, 4)
  i.enemy.spacing = 13
  assert.throws(() => prepare(i), /目标间距/)
})

test('Existing Stellar Swirl parties without Vodyanitsa use the same geometry and logs', async () => {
  const i = pair(8.8, false)
  i.team[1] = member('diona')
  const { logs } = await play(i, 'active odette; odette skill; kaedeharakazuha skill; wait(450);')
  assert.equal(vortices(logs).filter((e) => e.logs.phase === 'create').length, 2)
})

test('One opening AoE counts once and A4 advances the early detonation by two reactions', async () => {
  const i = pair(1.5)
  i.enemy.count = 3
  i.team[2] = member('sucrose')
  i.team[2].cons = 1
  for (const level of [90, 50]) {
    i.team[3].level = level
    const { logs } = await play(
      i,
      'active anastasya; anastasya skill; sucrose skill:2; kaedeharakazuha skill; wait(380);',
    )
    const events = vortices(logs)
    const first = events.find((e) => e.logs.phase === 'create')
    assert.ok(events.filter((e) => e.frame === first.frame).every((e) => e.logs.stacks === 1))
    const boom = events.find((e) => e.logs.phase === 'detonate')
    assert.equal(boom.logs.upgraded, level === 90)
    assert.equal(boom.logs.stacks, level === 90 ? 4 : 6)
    assert.ok(boom.frame - first.frame < 181)
  }
})

function checkParty(others, cons = 0) {
  const i = input(ice)
  i.team = ['anastasya', ...others].map(member)
  Object.assign(i.team[0], { cons, weapon: 'favoniuswarbow', sets: ['', ''] })
  return i
}

test('C2 Love adds crit damage once to each shared stellar swirl contribution', async () => {
  const collect = async (cons) => {
    const { hits } = await play(
      checkParty(['sucrose', 'diona', 'kaedeharakazuha'], cons),
      'active anastasya; anastasya skill; sucrose skill; wait(300);',
    )
    return hits.filter((h) => h.ability.startsWith('Stellar Swirl'))
  }
  const one = await collect(1),
    two = await collect(2)
  assert.ok(two.some((h) => h.ability === 'Stellar Swirl Detonation'))
  for (const h of two) {
    const before = one.find((x) => x.frame === h.frame && x.ability === h.ability)
    assert.ok(h.contributors.length >= 2)
    for (const { index, cd } of h.contributors) {
      const diff = cd - before.contributors.find((p) => p.index === index).cd
      assert.ok(Math.abs(diff - 0.5) < 1e-6)
    }
  }
})

test('expired Polestar field does not keep granting its last stellar damage multiplier', async () => {
  const burst = async (opener, wait) => {
    const { hits } = await play(
      checkParty(['lisa', 'bennett', 'xiangling']),
      'active lisa; ' + opener + ' anastasya skill[hold=1],attack:3; wait(' + wait + '); anastasya burst; wait(150);',
    )
    const h = hits.find((x) => x.ability.startsWith('The Evernight'))
    return h.damage / (h.crit ? 1 + h.calc.cd : 1)
  }
  const baseline = await burst('wait(33);', 600)
  assert.ok(Math.abs((await burst('lisa attack;', 600)) / baseline - 1) < 1e-6)
  assert.ok(Math.abs((await burst('lisa attack;', 180)) / baseline - 1.5) < 1e-6)
})
