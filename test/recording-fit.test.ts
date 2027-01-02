import { describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import {
  align,
  attacksTsv,
  damageGap,
  explain,
  fit,
  gearCheck,
  script,
  skillsTsv,
  type LogHit,
  type SimHit,
  type Simulate,
} from '../scripts/recording/fit.ts'
import { engine, loadTeam } from '../scripts/recording/replay.ts'
import { readHud, type Cast, type Stretch } from '../scripts/recording/hud.ts'
import { knownNames, parseFrames } from '../scripts/read-log.ts'
import { verifyRuntime } from '../lib/node/axis.ts'
import { nativeRunner } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { simulateWith } from '../lib/simulation/runtime.ts'
import { abilityName } from '../shared/combat/ability-names.ts'
import { observations } from '../scripts/validation/observations.ts'
import { cases } from '../scripts/validation/ice.ts'

const stretch = (id: string, pts: number, end: number): Stretch => ({ slot: 1, name: id, id, frame: 0, pts, end })
const cast = (action: 'E' | 'Q', id: string, pts: number, icon: number | null = null) =>
  ({
    action,
    slot: 1,
    name: id,
    id,
    frame: 0,
    pts,
    icon,
    cooldown: null,
    status: 'observed',
    reason: 'cooldown',
  }) as Cast
const simHit = (frame: number, damage: number, more: Partial<SimHit> = {}): SimHit => ({
  frame,
  sourceFrame: frame,
  id: 'odette',
  element: 'cryo',
  damage,
  ability: 'Normal 0',
  tag: 1,
  crit: false,
  calc: { cr: 0.5, cd: 1 },
  ...more,
})
const logHit = (time: number, damage: number, id = 'odette'): LogHit => ({ time, id, element: 'cryo', damage })

describe('录像回放的零件', () => {
  test('脚本按时间排列，没就绪的施放只等半秒', () => {
    const text = script(
      [
        { kind: 'attack', frame: 90, id: 'odette', hit: 0, cut: 1 },
        { kind: 'E', frame: 60, id: 'odette', icon: 1, hold: true },
        { kind: 'swap', frame: 60, id: 'odette' },
      ],
      'danica',
    )
    assert.deepEqual(text.trimEnd().split('\n'), [
      'active danica;',
      'wait(60 - f()); odette swap;',
      'wait(60 - f()); while !.odette.skill.ready && f() < 90 { wait(1); } if .odette.skill.ready { odette skill[hold=1]; }',
      'wait(90 - f()); odette attack[cut=1];',
    ])
  })
  test('按录像伤害判断暴击，和回放自己的暴击无关', () => {
    assert.equal(damageGap(200, simHit(0, 100)).crit, true)
    assert.equal(damageGap(100, simHit(0, 200, { crit: true })).crit, false)
    // Both tiers are close, or neither is: do not guess.
    assert.equal(damageGap(105, simHit(0, 100, { calc: { cr: 0.5, cd: 0.1 } })).crit, null)
    assert.equal(damageGap(140, simHit(0, 100)).crit, null)
    assert.equal(damageGap(200, simHit(0, 100, { calc: { cr: 0, cd: 1 } })).crit, null)
    assert.equal(damageGap(100, simHit(0, 100, { id: 'reaction' })), null)
  })
  test('对齐时保留多出和缺少的命中，不跨角色配对', () => {
    const { pairs, costs } = align([logHit(1, 100), logHit(2, 100), logHit(3, 100, 'danica')], [simHit(121, 100)])
    assert.deepEqual(
      pairs.map((p) => [p.log, p.sim]).sort((a, b) => a[0] - b[0]),
      [
        [0, null],
        [1, 0],
        [2, null],
      ],
    )
    assert.ok(costs.get('odette') < 0.4 && costs.get('danica') === 0.35)
  })
  test('队伍文件去掉自带手法，并让录像里放出的爆发不受能量限制', () => {
    const all = ['danica', 'odette', 'anastasya', 'vodyanitsa']
    const chars = all.map((id) => id + ' char lvl=90/90;').join('\n')
    const pick = loadTeam(`options swap_delay=6 duration=74;\n${chars}\nactive danica;\nwhile 1 { danica attack; }`)
    const { ids, base } = pick([{ id: 'odette', name: '奥黛塔' }])
    assert.deepEqual(ids, all)
    assert.match(base, /^options ignore_burst_energy=true swap_delay=6 duration=74;/)
    assert.doesNotMatch(base, /active|attack/)
    assert.throws(() => pick([{ id: 'amber', name: '安柏' }]), /没有 安柏/)
    assert.throws(() => engine('没有这个文件.txt'), /找不到队伍文件 没有这个文件\.txt/)
  })
  test('全角色配装按录像里的队伍栏选人和排序', () => {
    const block = (name: string) =>
      [`${name} [Lv. 90, ☆5, C0] [Lv. 1, Lv. 9, Lv. 9]`, '====='].map((l) => '// ' + l).join('\n')
    const party = [
      { id: 'vodyanitsa', name: '沃雅妮莎' },
      { id: 'danica', name: '达妮卡' },
      { id: 'odette', name: '奥黛塔' },
      { id: 'anastasya', name: '安娜丝塔夏' },
    ]
    const pick = loadTeam(['达妮卡', '安柏', '奥黛塔', '安娜丝塔夏', '沃雅妮莎'].map(block).join('\n'), 105)
    const { ids, base, notes } = pick(party)
    assert.deepEqual(ids, ['vodyanitsa', 'danica', 'odette', 'anastasya'])
    assert.deepEqual(
      [...base.matchAll(/^(\w+) char /gm)].map((m) => m[1]),
      ids,
    )
    assert.match(base, /^options ignore_burst_energy=true .*\btarget lvl=105 /ms)
    assert.ok(notes.some((n) => n.startsWith('达妮卡：')))
    assert.throws(() => pick([...party.slice(1), { id: 'xiao', name: '魈' }]), /没有 魈/)
    assert.throws(() => pick(party.slice(1)), /只认出 3 名角色/)
  })
})

// A one-hit attack 10 frames after the press, a skill 20 after, and a charged
// attack that hits twice.
const toy: Simulate = async (text) => {
  const hits: SimHit[] = []
  const actions = []
  for (const line of text.split('\n')) {
    const frame = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
    if (/ attack/.test(line)) {
      actions.push({ frame, id: 'odette', action: 'attack' })
      hits.push(simHit(frame + 10, 100, { sourceFrame: frame }))
    } else if (/ charge/.test(line)) {
      actions.push({ frame, id: 'odette', action: 'charge' })
      for (const f of [27, 34]) hits.push(simHit(frame + f, 300, { ability: 'Charge', tag: 2, sourceFrame: frame }))
    } else if (/hold=1/.test(line)) throw Error('no hold')
    else if (/ skill;/.test(line)) {
      actions.push({ frame, id: 'odette', action: 'skill' })
      hits.push(simHit(frame + 20, 1000, { ability: 'Skill', tag: 4, sourceFrame: frame }))
    }
  }
  return { hits: hits.sort((a, b) => a.frame - b.frame), actions }
}

test('只给解释不了的命中补普攻，其余如实留空', async () => {
  const log = [logHit(1.33, 1000), logHit(2, 200), logHit(2.5, 100, 'danica'), logHit(3, 150)]
  const result = await fit(log, [stretch('odette', 0, 4)], [cast('E', 'odette', 1, 1)], 0, 4, toy)
  const { hits, attacks } = explain(log, result)
  assert.deepEqual(
    attacks.map((a) => [a.frame, a.name, a.hits]),
    [
      [110, 'Normal 1', [1]],
      [170, 'Normal 1', [3]],
    ],
  )
  assert.deepEqual(
    hits.map((h) => [h.status, h.crit]),
    [
      ['matched', false],
      ['matched', true],
      ['unmatched', null], // danica is never on the field
      ['damage', null], // right moment, but the number fits neither tier
    ],
  )
  assert.equal(attacksTsv(log, attacks).split('\n')[1], '1.83\todette\tNormal 1\t2.00\t200')
  assert.match(skillsTsv(log, hits).split('\n')[3], /^2\.50\tdanica\tcryo\t100\t\t\t\t\tunmatched\t$/)
})

test('重击解释得了整串命中才采用，两次普攻就够时不用', async () => {
  const run = async (log: LogHit[]) =>
    explain(log, await fit(log, [stretch('odette', 0, 4)], [], 0, 4, toy)).attacks.map((a) => [
      a.name,
      a.charged,
      a.hits,
    ])
  assert.deepEqual(await run([logHit(2, 300), logHit(2.12, 300)]), [['Charge', true, [0, 1]]])
  assert.deepEqual(await run([logHit(2, 100), logHit(2.12, 100)]), [
    ['Normal 1', false, [0]],
    ['Normal 1', false, [1]],
  ])
})

test('看不出冷却的战技，由回放判断哪次点按放了出来', async () => {
  const at = (pts: number) => ({ slot: 1, id: 'odette', frame: 0, pts })
  const log = [logHit(1.33, 1000), logHit(2.33, 1000)]
  const unsure: Cast = { ...cast('E', 'odette', 1, 1), status: 'unsure', reason: 'icon-locked' }
  const taps = [at(1.6), at(2), at(3)]
  const result = await fit(log, [stretch('odette', 0, 4)], [unsure], 0, 4, toy, undefined, taps)
  const { presses, hits, attacks } = explain(log, result)
  assert.deepEqual(
    presses.map((p) => [p.frame, p.cast, p.hits]),
    [
      [60, 0, [0]],
      [120, undefined, [1]],
    ],
  )
  assert.deepEqual(attacks, [])
  assert.deepEqual(
    hits.map((h) => h.status),
    ['matched', 'matched'],
  )
})

// Each press hits after 20 frames, then its summon every 60 until frame 400. A
// second press only adds to the first one's summon, or replaces it.
const summon =
  (renews: boolean): Simulate =>
  async (text) => {
    const hits: SimHit[] = []
    const presses = [...text.matchAll(/wait\((\d+)[^\n]* skill;/g)].map((m) => +m[1])
    const add = (frame: number, ability: string) => hits.push(simHit(frame, 100, { ability, tag: 4 }))
    presses.forEach((p) => add(p + 20, 'Skill'))
    const alive = renews ? presses : presses.slice(0, 1)
    alive.forEach((p, k) => {
      for (let f = p + 60; f < Math.min(alive[k + 1] ?? 400, 400); f += 60) add(f, 'Summon')
    })
    const actions = presses.map((frame) => ({ frame, id: 'odette', action: 'skill' }))
    return { hits: hits.sort((a, b) => a.frame - b.frame), actions }
  }
test('召唤物的命中归给放出它的那次施放，重新召唤后归给新的一次', async () => {
  for (const [renews, first] of [
    [false, 7],
    [true, 4],
  ] as const) {
    const casts = [cast('E', 'odette', 0.5, 1), cast('E', 'odette', 4, 1)] // frames 30 and 240, out of step
    const { hits } = await summon(renews)('wait(30 - f()); odette skill;\nwait(240 - f()); odette skill;', 7)
    const log = hits.map((h) => logHit(h.frame / 60, 100))
    const result = await fit(log, [stretch('odette', 0, 7)], casts, 0, 7, summon(renews))
    const sources = explain(log, result).hits.map((h) => h.source?.cast)
    assert.equal(sources.filter((c) => c === 0).length, first)
    assert.equal(sources.filter((c) => c === 1).length, log.length - first)
  }
})

test('配装不符时伤害的中位偏差会显出来', () => {
  const log = [1, 2, 3].map((t) => logHit(t, 130))
  const hits = log.map(() => ({ skill: 'x', source: null, crit: false, status: 'damage' as const, ratio: 1.3 }))
  assert.deepEqual(gearCheck(log, hits), [{ id: 'odette', count: 3, ratio: 1.3 }])
})

const dir = new URL('../examples/validation/recording/', import.meta.url)
const read = (name: string) => gunzipSync(readFileSync(new URL(name, dir))).toString()

// The first rotation of the recording, from what stages 1 and 2 read, against
// the hand-made annotation.
test('六命冰神原片第一轮：普攻和每击来源与标注一致', async () => {
  const start = 6.556267
  const until = 25
  const rows = JSON.parse(readFileSync(new URL('../../../public/recording.json', dir), 'utf8')).rows
  const reference = rows.filter((r) => r.ordinal && r.t <= until).sort((a, b) => a.ordinal - b.ordinal)
  const log: LogHit[] = readFileSync(new URL('hits.tsv', dir), 'utf8')
    .split('\n')
    .slice(1, reference.length + 1)
    .map((l) => l.split('\t'))
    .map((r) => ({ time: +r[0], id: r[1], element: r[2], damage: +r[3] }))
  const field = readHud(parseFrames(read('hud.jsonl.gz')).hud, knownNames(), start, start + until)
  const team = engine(fileURLToPath(new URL('../../../public/recording-team.json', dir)))
  const { simulate } = team(field.party.map((name) => ({ id: knownNames().get(name), name })))
  const result = await fit(log, field.stretches, field.casts, start, log.at(-1).time, simulate)
  const { hits, attacks, entries } = explain(log, result)
  assert.deepEqual(result.dropped, [])

  const marked = readFileSync(new URL('actions.tsv', dir), 'utf8')
    .split('\n')
    .map((l) => l.split('\t'))
    .filter((r) => +r[3] < until)
  const pressed = marked.filter((r) => r[5].startsWith('普攻'))
  assert.equal(attacks.length, pressed.length)
  attacks.forEach((a, i) => {
    assert.ok(Math.abs(a.frame / 60 - +pressed[i][3]) <= 0.12, `${a.frame / 60} ${pressed[i][3]}`)
    assert.equal(a.name.replace(/\D/g, ''), pressed[i][5].match(/\d/)[0])
  })
  const ability = new Map(result.pairs.map((p) => [p.log, result.replay.hits[p.sim]]))
  hits.forEach((h, i) => {
    if (!h.skill || !reference[i].skill) return
    const raw = ability.get(i)
    assert.equal(abilityName(raw.id, raw.ability, raw.tag), reference[i].skill, `${reference[i].t}`)
    assert.doesNotMatch(h.skill, /\p{Script=Han}/u)
    if (h.crit !== null && reference[i].crit !== null) assert.equal(h.crit, reference[i].crit, `${reference[i].t}`)
  })
  assert.ok(hits.filter((h) => h.status === 'unmatched').length <= 2)

  // The annotation lists what each press hit directly. Summons are ours alone.
  let direct = 0
  for (const [, , , at, name, action, , times] of marked) {
    if (!/战技|爆发/.test(action)) continue
    const id = knownNames().get(name)
    const entry = action.includes('入场')
    const near = (frame: number) => Math.abs(frame / 60 - +at) < 0.3
    const found = entry
      ? entries.find((e) => e.id === id && near(e.frame)).hits
      : hits.flatMap((h, i) => {
          const c = field.casts[h.source?.cast]
          return c?.id === id && near((c.pts - start) * 60) ? i : []
        })
    for (const t of times.match(/\d+\.\d+/g) ?? []) {
      if (+t > log.at(-1).time) continue
      assert.ok(
        found.some((i) => log[i].time === +t),
        `${name} ${action} ${t}`,
      )
      direct++
    }
  }
  assert.ok(direct >= 10, `${direct}`)
}, 60000)

// Another team, video and gear. Nothing in fit.ts was set on this one. Switches
// and casts come from its hand-written rotation, there is no HUD reading of it.
test('零命冰神录像前 26 秒：逐击来源与人工标注一致', async () => {
  const ids = ['anastasya', 'danica', 'odette', 'alyosha']
  const runtime = verifyRuntime()
  const config = cases[0].config.replace('options ', 'options ignore_burst_energy=true ')
  const base = config.slice(0, config.indexOf('wait(')).replace(/active \w+;\n/, '')
  const replay = async (text: string) => {
    const sample = parseSample(await simulateWith(runtime, nativeRunner(runtime), 'replay', text, 1))
    return {
      hits: sample.hits.map((h) => ({ ...h, element: '', id: h.tag >= 17 && h.tag <= 29 ? 'reaction' : ids[h.index] })),
      actions: sample.actions.map((a) => ({ ...a, id: ids[a.index] })),
    }
  }
  const until = 26
  const stretches = [stretch('danica', 0, 0)]
  const casts: Cast[] = []
  for (const a of (await replay(config)).actions) {
    const t = a.frame / 60
    if (t > until) break
    if (a.action === 'swap') {
      stretches.at(-1).end = t - 0.1
      stretches.push(stretch(a.id, t - 0.1, until))
    } else if (a.action === 'burst') casts.push(cast('Q', a.id, t))
    else if (/skill|hold|unseal/.test(a.action) && a.variant !== 'danica_entry')
      casts.push(cast('E', a.id, t, a.action.startsWith('unseal') ? 2 : 1))
  }
  const seen = observations.filter((h) => h.t <= until)
  const log = seen.map((h) => ({ time: h.t, id: h.id, element: '', damage: h.damage }))
  const result = await fit(log, stretches, casts, 0, log.at(-1).time, (text, seconds) =>
    replay(base.replace(/duration=\d+/, 'duration=' + seconds) + text),
  )
  let same = 0
  for (const p of result.pairs) {
    if (p.log === null || p.sim === null) continue
    assert.equal(result.replay.hits[p.sim].ability, seen[p.log].ability, `${seen[p.log].t}`)
    same++
  }
  assert.ok(same >= seen.length - 3, `${same} / ${seen.length}`)
}, 60000)

describe('第一阶段时间轴重建回归保护', () => {
  test('共算反应按贡献者可达暴击组合计差，且大幅偏差不抢占普攻', () => {
    const shared = simHit(330, 37287, {
      id: 'zibai',
      element: 'geo',
      ability: 'lunarcrystallize',
      shared: true,
      crit: undefined,
      calc: {},
      contributors: [
        { mult: 0.6, damage: 30000, cr: 0.8, cd: 2.0, crit: false },
        { mult: 0.3, damage: 25000, cr: 0.8, cd: 1.5, crit: false },
      ],
    })
    // All-crit combo: (0.6 * 90000 + 0.3 * 62500) / (0.6 * 30000 + 0.3 * 25000) * 37287 ≈ 106304
    const high = damageGap(106304, shared)
    assert.ok(high !== null && high.gap < 0.01 && high.crit === null)
    // A 6,500 normal attack must not be stolen by a 37k-106k shared reaction hit.
    const { pairs } = align(
      [
        { time: 5.5, id: 'zibai', element: 'geo', damage: 6500 },
        { time: 5.55, id: 'zibai', element: 'geo', damage: 106304 },
      ],
      [shared],
    )
    const matched = pairs.find((p) => p.sim === 0)
    assert.equal(matched?.log, 1)
  })

  test('长视野守卫拦截会破坏后续召唤物的误判重击', async () => {
    // Charge hits once locally at t=4.2s, but disables off-field summons from t=6s..18s (Furina Arkhe flip).
    const stanceSim: Simulate = async (text) => {
      const hasCharge = /furina charge;/.test(text)
      const hits: SimHit[] = []
      const actions: { frame: number; id: string; action: string }[] = []
      for (const line of text.split('\n')) {
        const frame = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
        if (/furina skill/.test(line)) {
          actions.push({ frame, id: 'furina', action: 'skill' })
          if (!hasCharge) {
            for (let t = 6; t <= 18; t += 2) {
              hits.push(simHit(t * 60, 10000, { id: 'furina', element: 'hydro', ability: 'Salon', tag: 4 }))
            }
          }
        } else if (/furina charge/.test(line)) {
          actions.push({ frame, id: 'furina', action: 'charge' })
          hits.push(simHit(frame + 20, 7098, { id: 'furina', element: 'hydro', ability: 'Charge', tag: 2 }))
        }
      }
      return { hits: hits.sort((a, b) => a.frame - b.frame), actions }
    }
    const log: LogHit[] = [
      { time: 4.5, id: 'furina', element: 'hydro', damage: 7098 }, // noisy duplicate bubble
      ...[6, 8, 10, 12, 14, 16, 18].map((time) => ({ time, id: 'furina', element: 'hydro', damage: 10000 })),
    ]
    const res = await fit(
      log,
      [stretch('furina', 3.5, 5.0), stretch('skirk', 5.0, 20.0)],
      [cast('E', 'furina', 3.8, 1)],
      0,
      20,
      stanceSim,
    )
    assert.equal(
      res.steps.some((s) => s.kind === 'attack' && s.id === 'furina' && s.charge),
      false,
    )
  })

  test('延迟生效的长按战技在扩展窗口内被正确识别', async () => {
    // Hold E at t=0.5s deals no damage until Burst at t=7.5s, where Hold doubles Burst damage.
    const delayedHoldSim: Simulate = async (text) => {
      const held = /skirk skill\[hold=1\]/.test(text)
      const hits: SimHit[] = []
      const actions: { frame: number; id: string; action: string }[] = []
      for (const line of text.split('\n')) {
        const frame = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
        if (/skirk skill/.test(line)) actions.push({ frame, id: 'skirk', action: held ? 'hold' : 'skill' })
        else if (/skirk burst/.test(line)) {
          actions.push({ frame, id: 'skirk', action: 'burst' })
          hits.push(
            simHit(frame + 60, held ? 200000 : 100000, {
              id: 'skirk',
              element: 'cryo',
              ability: 'Havoc',
              tag: 5,
              calc: { cr: 1, cd: 2 },
              crit: true,
            }),
          )
        }
      }
      return { hits, actions }
    }
    const res = await fit(
      [{ time: 8.5, id: 'skirk', element: 'cryo', damage: 200000 }],
      [stretch('skirk', 0, 10)],
      [cast('E', 'skirk', 0.5, 1), cast('Q', 'skirk', 7.5, null)],
      0,
      10,
      delayedHoldSim,
    )
    const skillStep = res.steps.find((s) => s.kind === 'E' && s.id === 'skirk')
    assert.equal(skillStep?.kind === 'E' && skillStep.hold, true)
  })

  test('OBS 物理按键直接注入重击与冲刺，并阻止无按键时的假重击', async () => {
    const res = await fit(
      [logHit(2.45, 300), logHit(2.57, 300), logHit(4.2, 300), logHit(4.32, 300)],
      [stretch('odette', 0, 6)],
      [],
      0,
      6,
      toy,
      undefined,
      [],
      {
        inputs: [
          { kind: 'charge', id: 'odette', pts: 2.0, duration: 0.5 },
          { kind: 'dash', id: 'odette', pts: 2.8, duration: 0.12 },
        ],
      },
    )
    const rec = script(res.steps, 'odette')
    assert.match(rec, /wait\(120 - f\(\)\); .*odette charge;/)
    assert.match(rec, /wait\(168 - f\(\)\); .*odette dash;/)
    // No physical charge near t=4.2s -> no hallucinated second charge
    assert.equal((rec.match(/odette charge;/g) ?? []).length, 1)
  })

  test('loadTeam 支持覆盖目标数量与全元素抗性', () => {
    const baseCfg =
      'options swap_delay=6 duration=30;\n' +
      'target lvl=110 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 pos=0,0 radius=0.75;\n' +
      ['danica', 'odette', 'anastasya', 'vodyanitsa'].map((id) => id + ' char lvl=90/90;').join('\n') +
      '\nactive danica;\n'
    const pick = loadTeam(baseCfg, 110, { enemyCount: 2, enemyRes: 50 })
    const { base } = pick([{ id: 'danica', name: '达妮卡' }])
    assert.equal((base.match(/^target /gm) ?? []).length, 2)
    assert.match(base, /anemo=0\.5/)
    assert.match(base, /pyro=0\.5/)
  })

  test('同图标战技混用长按与点按姿态时各自独立判定，不被首轮长按缓存锁死', async () => {
    // E1 at t=0.5s is Hold E (enables Burst nuke at t=5.5s).
    // E2 at t=10.5s shares icon=1 and is Tap E (enables Cryo NA stance for t=11..14s),
    // even though Hold E + Q2 at t=11.5s would fire a decoy nuke overlapping one NA hit before fill().
    const mixedStanceSim: Simulate = async (text) => {
      let inStance = false
      let holdReady = false
      const hits: SimHit[] = []
      const actions: { frame: number; id: string; action: string }[] = []
      for (const line of text.split('\n')) {
        const frame = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
        if (/skirk skill\[hold=1\]/.test(line)) {
          inStance = false
          holdReady = true
          actions.push({ frame, id: 'skirk', action: 'hold' })
        } else if (/skirk skill;/.test(line)) {
          inStance = true
          holdReady = false
          actions.push({ frame, id: 'skirk', action: 'skill' })
        } else if (/skirk burst/.test(line)) {
          actions.push({ frame, id: 'skirk', action: 'burst' })
          if (holdReady) {
            hits.push(
              simHit(frame + 30, 200000, {
                id: 'skirk',
                element: 'cryo',
                ability: 'Havoc',
                tag: 5,
                calc: { cr: 1, cd: 2 },
                crit: true,
              }),
            )
          }
        } else if (/skirk attack/.test(line)) {
          actions.push({ frame, id: 'skirk', action: 'attack' })
          hits.push(
            simHit(frame + 12, inStance ? 180000 : 1500, {
              id: 'skirk',
              element: inStance ? 'cryo' : 'physical',
              ability: inStance ? 'Normal (Skill) 1' : 'Normal 1',
              tag: 1,
              calc: { cr: 1, cd: 2 },
              crit: true,
            }),
          )
        }
      }
      return { hits, actions }
    }

    const log: LogHit[] = [
      { time: 6.0, id: 'skirk', element: 'cryo', damage: 200000 },
      { time: 11.2, id: 'skirk', element: 'cryo', damage: 180000 },
      { time: 12.0, id: 'skirk', element: 'cryo', damage: 180000 },
      { time: 12.8, id: 'skirk', element: 'cryo', damage: 180000 },
      { time: 13.6, id: 'skirk', element: 'cryo', damage: 180000 },
    ]
    const res = await fit(
      log,
      [stretch('skirk', 0, 2), stretch('furina', 2, 5), stretch('skirk', 5, 15)],
      [
        cast('E', 'skirk', 0.5, 1),
        cast('Q', 'skirk', 5.5, null),
        cast('E', 'skirk', 10.5, 1),
        cast('Q', 'skirk', 11.5, null),
      ],
      0,
      15,
      mixedStanceSim,
    )
    const eSteps = res.steps.filter((s) => s.kind === 'E' && s.id === 'skirk')
    assert.equal(eSteps.length, 2)
    assert.equal(eSteps[0].kind === 'E' && eSteps[0].hold, true)
    assert.equal(eSteps[1].kind === 'E' && eSteps[1].hold, false)
    assert.equal(res.steps.filter((s) => s.kind === 'attack' && s.id === 'skirk').length, 4)
  })

  test('长视野重击守卫只核对当前角色自身损失，不被未归属的后台协同水剑误杀', async () => {
    const coordSim: Simulate = async (text) => {
      const hits: SimHit[] = []
      const actions: { frame: number; id: string; action: string }[] = []
      for (const line of text.split('\n')) {
        const frame = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
        if (/hutao charge/.test(line)) {
          actions.push({ frame, id: 'hutao', action: 'charge' })
          hits.push(
            simHit(frame + 18, 55000, {
              id: 'hutao',
              element: 'pyro',
              ability: 'Charge Attack',
              tag: 2,
              calc: { cr: 1, cd: 2 },
              crit: true,
            }),
          )
          // Triggers 6 off-field Xingqiu/Yelan coordinated Hydro hits that are NOT attributed to xingqiu/yelan in `log`.
          for (let k = 0; k < 3; k++) {
            hits.push(
              simHit(frame + 10 + k * 4, 6000, { id: 'xingqiu', element: 'hydro', ability: 'Raincutter', tag: 5 }),
            )
            hits.push(
              simHit(frame + 12 + k * 4, 9000, { id: 'yelan', element: 'hydro', ability: 'Exquisite Throw', tag: 5 }),
            )
          }
        }
      }
      return { hits, actions }
    }
    const res = await fit(
      [{ time: 2.3, id: 'hutao', element: 'pyro', damage: 55000 }],
      [stretch('hutao', 0, 10)],
      [],
      0,
      10,
      coordSim,
    )
    assert.equal(
      res.steps.some((s) => s.kind === 'attack' && s.id === 'hutao' && s.charge),
      true,
    )
  })

  test('OBS 模式下切人前的多段物理普攻若把观测切人顶晚，会自动补 cut 截断', async () => {
    const swapBlockSim: Simulate = async (text) => {
      let cur = 0
      const hits: SimHit[] = []
      const actions: { frame: number; id: string; action: string }[] = []
      for (const line of text.split('\n')) {
        const waitAt = +(/wait\((\d+)/.exec(line)?.[1] ?? 0)
        cur = Math.max(cur, waitAt)
        const cutMatch = /anastasya attack(?:\[cut=(\d+)\])?;/.exec(line)
        if (cutMatch) {
          const cut = cutMatch[1] ? Number(cutMatch[1]) : 3
          actions.push({ frame: cur, id: 'anastasya', action: 'attack' })
          hits.push(simHit(cur + 10, 10000, { id: 'anastasya', element: 'cryo', ability: 'Normal 4', tag: 1 }))
          cur += cut === 1 ? 16 : 48
        } else if (/danica swap;/.test(line)) {
          actions.push({ frame: cur, id: 'danica', action: 'swap' })
          cur += 6
        }
      }
      return { hits, actions }
    }
    const res = await fit(
      [{ time: 3.43, id: 'anastasya', element: 'cryo', damage: 10000 }],
      [stretch('anastasya', 0, 3.6), stretch('danica', 3.6, 6)],
      [],
      0,
      6,
      swapBlockSim,
      undefined,
      [],
      { inputs: [{ kind: 'attack', id: 'anastasya', pts: 3.27, duration: 0.1 }] },
    )
    const rec = script(res.steps, 'anastasya')
    assert.match(rec, /anastasya attack\[cut=1\];/)
    const swapAct = res.replay.actions.find((a) => a.action === 'swap' && a.id === 'danica')
    assert.ok(swapAct && swapAct.frame <= 222)
  })
})
