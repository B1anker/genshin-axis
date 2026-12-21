// Generate gcsl policies, not damage estimates. Only gcsim resolves frame times,
// hitlag, current energy, cooldowns, aura and which candidate wins.
import catalog from '../public/catalog.json' with { type: 'json' }
import { supportCombo } from './support-actions.ts'
import { guardReady, partyShield } from './shields.ts'
import { fieldStop } from './field-policy.ts'
import { ordinaryBurst, leaveTurn, prepareBurst } from './adaptive.ts'
export { ordinaryBurst } from './adaptive.ts'

const byId = new Map(catalog.characters.map((c) => [c.id, c]))
const modes = [
  { title: '短轴快切', fast: true, detail: '缩短站场，尽早轮换回已就绪的技能。' },
  { title: '集中爆发', full: true, detail: '尽量把队友的爆发集中在站场连段之前。' },
  { title: '持续输出', lean: true, detail: '优先保留站场时间，减少部分辅助的爆发动画。' },
  { title: '循环补能', sync: true, detail: '按技能冷却安排约 20 秒以上的循环，空档用攻击或战技补足。' },
]

// Long effects first. Swirl and shred after a source of aura, snapshot
// Pyronado after Bennett, then transfer short-lived buffs to the driver.
const order = {
  danica: 1,
  mitya: 5,
  anastasya: 8,
  valeriy: 15,
  vodyanitsa: 17,
  zhongli: 1,
  furina: 2,
  raidenshogun: 3,
  nilou: 4,
  nahida: 5,
  yaemiko: 6,
  albedo: 7,
  faruzan: 8,
  shenhe: 9,
  xingqiu: 10,
  yelan: 11,
  baizhu: 13,
  xilonen: 16,
  bennett: 18,
  kaedeharakazuha: 19,
  sucrose: 19,
  xiangling: 21,
  kukishinobu: 22,
  mona: 24,
  kujousara: 25,
}
const preCast = new Set(['raidenshogun', 'neuvillette', 'arlecchino', 'nahida', 'furina', 'mavuika', 'mitya'])
const lowPriorityQ = new Set([
  'zhongli',
  'barbara',
  'qiqi',
  'kukishinobu',
  'albedo',
  'sangonomiyakokomi',
  'yoimiya',
  'hutao',
  'raidenshogun',
  'arlecchino',
  'yaoyao',
  'kirara',
  'layla',
  'diona',
  'xilonen',
  'sayu',
  'vodyanitsa',
])
// For these supports the main buff/heal comes from Q. Try Q alone in the
// sustained policy and compare it against rotations that also generate energy.
const burstSupports = new Set([
  'yunjin',
  'gorou',
  'mona',
  'jean',
  'charlotte',
  'dori',
  'xianyun',
  'dahlia',
  'rosaria',
  'kujousara',
])
// Their skills must keep a particular sequence, form or recharge condition.
const fixedCombos = new Set([
  'durin',
  'odette',
  'fischl',
  'lauma',
  'nilou',
  'flins',
  'anastasya',
  'mitya',
  'vesna',
  'danica',
  'valeriy',
  'lohen',
  'zibai',
  'tartaglia',
  'faruzan',
  'xingqiu',
  'yaemiko',
  'skirk',
])
const attacksTrigger = new Set(['xingqiu', 'yelan', 'thoma', 'beidou', 'fischl'])
const set4 = (c, set) => c.sets?.[0] === set && c.sets[1] === set

function priority(c, driver, mode) {
  if (mode.odetteFirst && c.id === 'odette') return 0
  // Apply Cryo after Bennett's Pyro and as close to Sunfell Slice as
  // possible. Deep search can still compare every support permutation.
  if (driver.id === 'mavuika' && c.id === 'citlali') return 31
  if (c.weapon === 'thrillingtalesofdragonslayers') return 30
  if (mode.lean && c.id === 'yelan') return 9
  if (mode.sync && c.id === 'kaedeharakazuha') return 17
  if (c.element === driver.element && !order[c.id] && mode.sync) return 23
  if (set4(c, 'viridescentvenerer')) return 19
  if (set4(c, 'noblesseoblige') && !order[c.id]) return 18
  return order[c.id] ?? (c.element === 'anemo' ? 19 : 12)
}

const lines = (...parts) => parts.filter(Boolean).join('\n')
const indent = (text) =>
  text
    .split('\n')
    .map((line) => '  ' + line)
    .join('\n')
const block = (condition, body) => condition + ' {\n' + indent(body) + '\n}'
const repeat = (n, body) => block(`for let i = 0; i < ${n}; i = i + 1`, body)
const skillAction = {
  zhongli: 'skill[hold=1]',
  diona: 'skill[hold=1]',
  kaedeharakazuha: 'skill, high_plunge',
  xilonen: 'skill, attack:2',
  nilou: 'skill:4',
  kujousara: 'skill, aim',
  faruzan: 'skill, aim',
  iansan: 'skill, attack',
  keqing: 'skill, skill',
  gaming: 'skill, high_plunge',
  xianyun: 'skill, high_plunge',
}
function E(id) {
  // Kinich's second skill reports ready even below the 20-point requirement.
  const condition = id === 'kinich' ? ' && (.kinich.nightsoul.state == 0 || .kinich.nightsoul.points >= 20)' : ''
  return `if .${id}.skill.ready${condition} { ${id} ${skillAction[id] ?? 'skill'}; }`
}
// .burst.ready calls each character's ActionReady. An energy == energymax
// test would always pass for Skirk/Mavuika and reject partial-cost bursts.
export const maxPoolFrames = 115

// The CLI numbers enemies from zero in conditions and from one in hit logs.
// Stop polling as soon as the state changes. An aura at this point can still
// disappear during windup. Only the resulting hit determines the reaction.
const poll = (condition, frames) =>
  block(`for let check = 0; check < ${frames / 5}; check = check + 1`, `if ${condition} { break; }\nwait(5);`)
function align(id, mode, stage) {
  const a = mode?.align
  if (a?.id !== id || a.stage !== stage) return
  if (a.fixed) return `wait(${a.frames});`
  return poll(`.element.t${a.target - 1}.${a.needs} > 0`, a.frames)
}
function castQ(id: string, mode?: any) {
  const ready = `.${id}.burst.ready`
  const delay = align(id, mode, 'burst')
  const cast = `${id} burst;`
  return delay ? block('if ' + ready, lines(delay, castQ(id))) : `if ${ready} { ${cast} }`
}
function poolBeforeQ(id: string, mode?: any, stance?: string) {
  const pool = mode?.poolQ
  if (pool?.id !== id || !ordinaryBurst(id)) return
  const frames = Math.min(maxPoolFrames, Math.floor(pool.frames / 5) * 5)
  if (!(frames > 0)) return
  const possible = `.${id}.burst.cd <= ${frames} && .${id}.energy >= .${id}.energymax - ${pool.deficit}`
  const charging = `.${id}.energy < .${id}.energymax || .${id}.burst.cd > 0`
  return block(
    `if ${stance ? stance + ' && ' : ''}(${charging}) && ${possible}`,
    lines(
      `if .${id}.onfield == 0 { ${id} swap; }`,
      poll(`.${id}.energy >= .${id}.energymax && .${id}.burst.cd == 0`, frames),
    ),
  )
}
function beforeQ(id: string, mode?: any, stance?: string) {
  const dynamic = prepareBurst(mode?.recovery, id)
  return lines(dynamic && stance ? block('if ' + stance, dynamic) : dynamic, poolBeforeQ(id, mode, stance))
}
const Q = (id: string, mode?: any) => lines(beforeQ(id, mode), castQ(id, mode))
// Waiting inside the readiness guard can never rescue a missed Q. Check
// any stance before waiting, then recheck it and ActionReady for the entire
// combo so a timeout never starts a burst-only follow-up.
function burstCombo(id: string, mode: any, body: string, stance?: string) {
  const gate = stance ? stance + ' && ' : ''
  return lines(beforeQ(id, mode, stance), block(`if ${gate}.${id}.burst.ready`, body))
}
const A = (id, n = 1) => `${id} attack${n > 1 ? ':' + n : ''};`
function chargeAfterNormal(id) {
  // NextQueueItemIsValid rejects a sword/polearm charge after the last
  // normal. Extra hits for energy can wrap the combo counter back to N1.
  const weapon = byId.get(id).weaponType
  const needsNormal = (weapon === 'sword' || weapon === 'polearm') && id !== 'arlecchino'
  return `if .${id}.charge.ready${needsNormal ? ' && .' + id + '.normal > 1' : ''} { ${id} charge; }`
}
const charged = (id, n) => lines(A(id, n), chargeAfterNormal(id))

// Leave enough frames for the stance to survive the current animation.
// The 30-energy Q is a different action from the 80-energy, 15s CD burst.
const flinsSkill = 'if .flins.status.manifest-flame == 0 && .flins.skill.ready { flins skill; }'
const flinsFollowUp = lines(
  'if .flins.status.manifest-flame > 45 && .flins.skill.ready { flins skill; }',
  'if .flins.status.thunderous-symphony > 45 && .flins.burst.ready { flins burst; }',
)
const flinsOpen = (mode) =>
  lines(
    mode.full && 'if .flins.status.thunderous-symphony == 0 && .flins.burst.ready { flins burst; }',
    flinsSkill,
    flinsFollowUp,
  )

// Skirk's two bursts share a cooldown. Outside Seven-Phase Flash, Ruin
// consumes Serpent's Subtlety (>=50). Inside it, Extinction absorbs rifts
// and buffs normals, even if the remaining resource is below 50.
function skirkField({ full, fast, lean, shift = 0 }) {
  const maxNormals = (fast ? 10 : lean ? 26 : 20) + 3 * shift
  return lines(
    full && 'if .skirk.status.seven-phase-flash == 0 && .skirk.burst.ready { skirk burst; }',
    E('skirk'),
    'if .skirk.status.seven-phase-flash > 60 && .skirk.burst.ready { skirk burst; }',
    A('skirk'),
    repeat(
      maxNormals - 1,
      lines(
        'if .skirk.status.seven-phase-flash < 20 { break; }',
        'if .skirk.status.seven-phase-flash > 90 && .skirk.void_rifts > 0 && .skirk.serpents_subtlety <= 24 && .skirk.charge.ready { skirk charge; } else { skirk attack; }',
      ),
    ),
  )
}

// E N2Q; cancel N2 into a dash or a charged attack. Charge attacks absorb
// rifts on hit in gcsim, so never add resource or assume a rift was created.
// https://news.17173.com/content/03202026/100544501.shtml
function skirkCancels({ fast, lean, shift = 0 }) {
  return lines(
    E('skirk'),
    A('skirk', 2),
    'if .skirk.status.seven-phase-flash > 60 && .skirk.burst.ready { skirk burst; }',
    'let riftGoal = 2;',
    repeat(
      (fast ? 7 : lean ? 15 : 12) + shift,
      lines(
        'if .skirk.status.seven-phase-flash < 30 { break; }',
        A('skirk', 2),
        'if .skirk.status.seven-phase-flash < 15 { break; }',
        block(
          'if .skirk.void_rifts > 0 && (.skirk.void_rifts >= riftGoal || .skirk.serpents_subtlety <= 24) && .skirk.charge.ready',
          'skirk charge;\nriftGoal = 1;',
        ) + ' else if .skirk.dash.ready { skirk dash; } else { skirk attack:3; }',
      ),
    ),
  )
}

// N5D N3CD, then N5D strings. Each C is a single input that queues
// three hits. A dash may start before the hits and rift absorption land.
// https://www.bilibili.com/video/BV1nyWqzJEkr/
// https://www.bilibili.com/video/BV1PFyxBsEoR/
function skirkFiveThree({ fast, lean, shift = 0 }) {
  const count = (fast ? 3 : lean ? 5 : 4) + shift
  const combo = repeat(
    count,
    lines(
      'if .skirk.status.seven-phase-flash < 90 || .skirk.serpents_subtlety < 12 { break; }',
      block(
        'if i == 1 || (i > 1 && .skirk.void_rifts > 0 && .skirk.serpents_subtlety <= 24)',
        lines(A('skirk', 3), 'if .skirk.charge.ready { skirk charge; }'),
      ) + ' else { skirk attack:5; }',
      'if .skirk.dash.ready { skirk dash; }',
    ),
  )
  return lines(
    E('skirk'),
    'if .skirk.status.seven-phase-flash > 150 && .skirk.burst.ready { skirk burst; }',
    block('if .skirk.status.seven-phase-flash > 150 && .skirk.serpents_subtlety >= 18', combo) +
      ' else { skirk attack; }',
  )
}

// The sim counts cyclic hits, not complete revolutions. Explicitly finish
// before swapping. Capping at eight avoids requesting a second finisher
// after the 375-frame limit forces one (mavuika/charge.go in v2.52.1).
// Q Z (S Z S Z Z P) uses two consecutive dash cancels per group, with
// collision damage enabled. https://www.miyoushe.com/sr/article/77707786
function bikeCombo(driver, { fast, shift = 0 }) {
  if (driver.technique === 'doubleDash') {
    const groups = Math.min(3, (fast ? 2 : 3) + shift)
    return {
      body: lines(
        'mavuika charge;',
        block(
          `for let j = 0; j < ${groups}; j = j + 1`,
          lines(
            'if .mavuika.status.mavuika-burst < 95 || .mavuika.dash.ready == 0 { break; }',
            'mavuika dash[charge_cancel=1], charge, dash[charge_cancel=1], charge:2, charge[final=1];',
          ),
        ),
      ),
      detail: `双玛头近似手法，开爆发后先重击一次，再打至多 ${groups} 组「闪、重、闪、重、重、劈」。计入冲刺碰撞，未模拟藏闪或藏劈。`,
    }
  }
  const hits = Math.min(8, (fast ? 7 : 8) + shift)
  return {
    body: `mavuika charge:${hits}, charge[final=1];`,
    detail: `开爆发后持续重击，尝试命中 ${hits} 次再打终结劈。转一圈约 45 帧，同一段连续重击对同一目标至少间隔 42 帧。`,
  }
}

function techniqueNote(driver, mode) {
  switch (driver.id) {
    case 'anastasya':
      return '长按战技获得「荣耀」，爆发封存队友后用普攻加快解封，依次施放「裁灭」。'
    case 'mitya':
      return '长按战技布置侦测炉心，根据递变信标数量穿插普攻与特殊重击。'
    case 'vesna':
      return '战技起手，用普攻和爆发积攒剑气，强化战技就绪时优先施放。'
    case 'danica':
      return '战技后用强化普攻积攒意志，满值时接特殊战技。'
    case 'valeriy':
      return '战技后接重击，尝试触发强化重击的队伍增益。'
    case 'lohen':
      return '进入战技状态后穿插普攻，资源就绪再施放后续战技。'
  }
  if (driver.id === 'mavuika') {
    return (
      '爆发未就绪时优先用战技上车维持火附魔，夜魂将耗尽且无战技可续时提前切人循环。' + bikeCombo(driver, mode).detail
    )
  }
  if (driver.id === 'skirk' && driver.technique === 'chargeCancel') {
    return '点按战技，普攻两次后开强化爆发。每两次普攻接闪避，首次尽量攒两枚裂隙再重击，蛇之狡谋不足时提前收取。无法闪避时补完五段普攻。'
  }
  if (driver.id === 'skirk' && driver.technique === 'fiveThree') {
    return '点按战技，强化爆发就绪就开。先打 5A 闪，再打 3A 重闪。之后以五段普攻接闪避为主，蛇之狡谋偏低且有裂隙时改用三段普攻接重击。体力不足时跳过相应动作。'
  }
}

const mityaHold = 'if .mitya.skill.ready { mitya skill[hold=1]; }'
// While teammates are sealed, attempting to switch would block the script.
// Read the actual slot on each cast, including when team order changes.
const unseal = [1, 2, 3, 4].map((slot) => `if .anastasya.unseal == ${slot} { anastasya skill[unseal=${slot}]; }`)
function honor(mode, cons) {
  const id = 'anastasya'
  const extra =
    cons >= 6 && 'if .anastasya.status.anastasya-c6-honor-ready > 0 && .anastasya.skill.ready { anastasya skill; }'
  const early = mode.fast || mode.lean
  return lines(
    cons >= 6
      ? 'if .anastasya.skill.ready && .anastasya.status.anastasya-c6-honor-ready == 0 && .anastasya.unseal == 0 { anastasya skill[hold=1]; }'
      : 'if .anastasya.skill.ready { anastasya skill[hold=1]; }',
    early && extra,
    burstCombo(
      id,
      mode,
      lines(
        castQ(id, mode),
        !early && extra,
        A(id, 5),
        repeat(6, lines('if .anastasya.unseal > 0 { break; }', A(id))),
        ...unseal,
      ),
      '.anastasya.status.anastasya-skill-hold > 150',
    ),
    !early && extra,
    A(id, (mode.fast ? 5 : mode.lean ? 15 : 10) + 3 * (mode.shift ?? 0)),
  )
}

// Reserve both ends of setup for support Danica, including after support
// permutations, timing changes and adaptive energy handoffs. Her entry is
// automatic. Requesting a normal E while the anchor is up just queues a
// second attack after that entry, without extending the shield.
function guardSetup(supports, mode) {
  const danica = supports.find((c) => c.id === 'danica')
  if (!danica) return { allies: supports, order: supports }
  const allies = supports.filter((c) => c !== danica)
  const anchor = 'if .danica.status.danica-skill == 0 && .danica.skill.ready { danica skill; }'
  const defend = '.danica.status.danica-maid-defend'
  const burst = !mode.lean && !mode.shieldOnly && Q('danica', mode)
  const opening = lines(anchor, danica.cons >= 2 && burst && block('if .danica.onfield && ' + defend + ' > 0', burst))
  // An empty opening or a team without another Cryo/Electro support may
  // leave Will short. Give pending hits time to land, then charge with her
  // real anchor normals and leave the field before triggering Protect.
  const charge = block(
    'if ' + defend + ' == 0 && .danica.will < 100',
    lines(
      poll('.danica.will >= 100', 45),
      block(
        'if .danica.will < 100',
        lines(
          anchor,
          repeat(
            4,
            lines(
              'if .danica.will >= 100 || ' + defend + ' > 0 { break; }',
              'if i >= 2 && .danica.will == 0 { break; }',
              A('danica'),
            ),
          ),
          poll('.danica.will >= 100', 45),
        ),
      ),
    ),
  )
  // Anastasya may have sealed herself with her support burst.
  const relay = allies.find((c) => c.id !== 'anastasya')
  const finish = lines(
    charge,
    // A near-ready refresh would otherwise miss the whole next combo.
    block(
      'if .danica.will >= 100 && .danica.status.danica-entry-skill-cd <= 60',
      poll('.danica.status.danica-entry-skill-cd == 0', 60),
    ),
    block('if .danica.onfield && ' + guardReady, relay.id + ' swap;'),
    block('if .danica.onfield == 0 && ' + guardReady, lines('danica swap;', burst, leaveTurn(mode.recovery, 'danica'))),
  )
  const reason =
    danica.cons >= 2
      ? '达妮卡开场直接触发护持之志，后续心意满且护持冷却结束时回场续盾。'
      : '达妮卡先 E 放定锚，队友命中攒心意，不足时补普攻。满值后在站场连段前切回自动上盾。'
  return { allies, order: [danica, ...allies], opening, finish, reason }
}
function skills(c, mode, driver, weave) {
  const { id } = c
  if (id === 'durin') return mode.form.script
  const skill = E(id)
  if (id === 'valeriy')
    return lines(
      block('if .valeriy.skill.ready', 'valeriy skill;\nif .valeriy.charge.ready { valeriy charge; }'),
      !mode.lean && Q(id, mode),
    )
  if (!driver && id === 'anastasya')
    return block('if .anastasya.sealed == 0', lines(skill, (mode.full || mode.sync) && Q(id, mode)))
  if (!driver && id === 'odette' && mode.odetteFirst) return lines(Q(id, mode), skill)
  if (!driver && id === 'mitya') return lines(skill, !mode.lean && Q(id, mode))
  if (!driver && id === 'vesna')
    return lines(
      skill,
      !mode.lean && Q(id, mode),
      'if .vesna.status.vesna-skill > 45 && .vesna.skill.ready { vesna skill; }',
    )
  // E + three whirling steps completes Nilou's aura and enables Bountiful
  // Cores. Her burst isn't a prerequisite, even with a full energy bar.
  if (id === 'nilou' && mode.bloomParty) return skill
  if (!driver && id === 'skirk') {
    // Tap E ends on swap, wasting both the stance and its Q buff. Hold E
    // gives 45 points at frame 18. Allow that tick before testing readiness.
    return lines('if .skirk.serpents_subtlety < 50 && .skirk.skill.ready { skirk skill[hold=6]; }', Q(id))
  }
  if (id === 'flins') return flinsOpen(mode)
  if (!driver && id === 'faruzan' && c.cons >= 6) {
    // C6 generates collapses from on-field hits. Only use E + aim for
    // particles when missing energy actually blocks a ready cooldown.
    return (
      Q(id, mode) +
      ' else if .faruzan.burst.cd == 0 && .faruzan.energy < .faruzan.energymax && .faruzan.skill.ready { faruzan skill, aim; }'
    )
  }
  if (id === 'xingqiu') {
    const qFirst = (mode.full || mode.sync) && mode.skillFirst !== id
    if (c.weapon !== 'sacrificialsword') return qFirst ? lines(Q(id, mode), skill) : lines(skill, Q(id, mode))
    // The second cast requires a successful first cast and a real reset
    // (gcsim internal/weapons/common/sacrificial.go), never a fixed wait.
    // A reset restarts the 21 s cooldown from the second strike. In the
    // synchronized rotation reserve an extra 1.5 s for its animation + hitlag.
    const extend = mode.sync ? ' startFrame = startFrame + 90;' : ''
    return lines(
      qFirst && Q(id, mode),
      'let firstSkill = .xingqiu.skill.ready;',
      skill,
      !qFirst && Q(id, mode),
      `if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill;${extend} }`,
    )
  }
  if (!driver && mode.both !== id) {
    if (mode.skip === id && !partyShield(c)?.burst) return skill
    if (mode.onlyBurst === id || (mode.lean && burstSupports.has(id))) {
      // Keep a way to charge a shield burst from an empty start.
      return partyShield(c)?.burst ? Q(id, mode) + ' else ' + skill : Q(id, mode)
    }
  }
  const useBurst = driver || mode.both === id || mode.full || !lowPriorityQ.has(id) || set4(c, 'noblesseoblige')
  const burst = useBurst && Q(id, mode)
  // Give a second carry a short window in the burst-focused policy. Switching
  // away immediately after entering a stance can lose most of its value.
  if (!driver && mode.full) {
    if (['kamisatoayato', 'yoimiya', 'tartaglia'].includes(id)) {
      return lines(burst, block('if .' + id + '.skill.ready', lines(id + ' skill;', A(id, 7))))
    }
    if (id === 'raidenshogun') {
      return lines(skill, burstCombo(id, mode, lines('raidenshogun burst;', charged(id, 3), charged(id, 3))))
    }
    if (id === 'hutao') {
      return lines(block('if .hutao.skill.ready', lines('hutao skill;', repeat(3, charged(id, 2)))), burst)
    }
    if (id === 'neuvillette') return lines(skill, burst, 'if .neuvillette.droplets >= 3 { neuvillette charge; }')
  }
  if (id === 'fischl') {
    return block('if .fischl.oz-duration < ' + (mode.ozWindow ?? 45), skill + ' else ' + Q(id))
  }
  if (id === 'yaemiko')
    return lines(repeat(3, skill), !mode.lean && burstCombo(id, mode, lines('yaemiko burst;', repeat(3, skill))))
  if (id === 'xiangling')
    return mode.skillFirst === id ? lines(weave && A(id), skill, burst) : lines(weave && A(id), burst, skill)
  if (id === 'kamisatoayaka') return lines('if .kamisatoayaka.dash.ready { kamisatoayaka dash; }', skill, burst)
  if (id === 'xiao') return lines(skill, skill, burst)
  if (['kamisatoayato', 'clorinde', 'tartaglia', 'razor', 'diluc', 'aratakiitto', 'yoimiya'].includes(id)) {
    return lines(burst, skill)
  }
  return lines(skill, burst)
}

// A guarded turn can end without an attack (e.g. a burst isn't ready from
// zero energy). The rotation itself is responsible for advancing the clock.
function onField(c, mode, prepared, weave) {
  const { id } = c
  const { fast, lean, shift = 0 } = mode
  const stop = fieldStop(id, mode.field)
  const loop = (n, combo) => repeat(n, lines(stop, combo))
  const normals = (n) => (stop ? loop(n, A(id)) : A(id, n))
  // Inside a repeated combo, a nested loop would only exit the normals
  // and could leave a stray charge without its required preceding attack.
  // Place all checks in the same loop, including the one before the charge.
  const group = (n, charge = false) => {
    if (!stop) return charge ? charged(id, n) : A(id, n)
    return lines(...Array(n).fill(lines(stop, A(id))), charge && stop, charge && chargeAfterNormal(id))
  }
  const normal = normals((fast ? 6 : lean ? 18 : 13) + 3 * shift)
  const start = lines(prepared ? Q(id, mode) : skills(c, mode, true, weave), align(id, mode, 'chain'))
  switch (id) {
    case 'anastasya':
      return honor(mode, c.cons)
    case 'mitya':
      return lines(
        !prepared && mityaHold,
        A(id),
        'if .mitya.core == 2 && .mitya.prisms >= 2 && .mitya.charge.ready { mitya charge; mitya attack; }',
        Q(id, mode),
        align(id, mode, 'chain'),
        A(id),
        loop(
          (fast ? 3 : lean ? 7 : 5) + shift,
          'if .mitya.core == 2 && .mitya.prisms > 0 && .mitya.charge.ready { mitya charge; mitya attack; } else { mitya attack:2; }',
        ),
      )
    case 'vesna':
      return lines(
        E(id),
        align(id, mode, 'chain'),
        loop(
          (fast ? 10 : 16) + 2 * shift,
          lines(
            'if .vesna.status.vesna-c6 > 0 && .vesna.skill.ready { vesna skill; }',
            'else if .vesna.status.vesna-skill < 35 { break; }',
            'else if .vesna.skill.ready { vesna skill; }',
            'else if .vesna.burst.ready && .vesna.status.vesna-skill > 145 { vesna burst; }',
            block(
              'else',
              lean ? A(id, 5) : lines(A(id, 3), 'if .vesna.charge.ready { vesna charge; } else { vesna attack:2; }'),
            ),
          ),
        ),
        A(id),
      )
    case 'danica': {
      // C2's first swap already executes Protect. Observe the new state
      // before committing another E, including when she started on field.
      const entry = c.cons >= 2 && 'if .danica.onfield == 0 { danica swap; }'
      return lines(
        entry,
        c.cons >= 2 ? 'if .danica.status.danica-c2-order == 0 && .danica.skill.ready { danica skill; }' : E(id),
        'if .danica.status.danica-c2-order > 0 && .danica.charge.ready { danica charge; }',
        align(id, mode, 'chain'),
        loop(
          (fast ? 10 : 17) + 2 * shift,
          lines(
            'if .danica.will >= 100 && .danica.status.danica-maid-defend == 0 && .danica.skill.ready { danica skill; }',
            'else if .danica.burst.ready && (.danica.purges > 0 || i >= 5) { danica burst; wait(7); }',
            'else { danica attack; }',
            'if .danica.purges >= 5 || .danica.status.danica-skill == 0 { break; }',
          ),
        ),
      )
    }
    case 'lohen':
      return lines(
        start,
        repeat(
          (fast ? 4 : 7) + shift,
          lines(group(3), 'if .lohen.status.lohen-masterstroke > 0 && .lohen.skill.ready { lohen skill; }'),
        ),
      )
    case 'raidenshogun':
      return lines(
        start,
        lean
          ? normals(17 + 3 * shift)
          : lines(repeat((fast ? 2 : 3) + shift, group(3, true)), stop ? repeat(1, group(1, true)) : charged(id, 1)),
      )
    case 'hutao': {
      const cancel = c.cons > 0 ? 'if .hutao.dash.ready { hutao dash; } else { hutao jump; }' : 'hutao jump;'
      return lines(
        E(id),
        align(id, mode, 'chain'),
        repeat((fast ? 4 : c.cons > 0 ? 9 : 7) + shift, lines(group(lean ? 1 : 2, true), cancel)),
        !lean && Q(id, mode),
      )
    }
    case 'neuvillette':
      return lines(
        start,
        'neuvillette charge;',
        loop((fast ? 1 : 2) + shift, 'if .neuvillette.droplets >= 3 { neuvillette charge; }'),
        lean && E(id),
      )
    case 'arlecchino':
      return lines(!prepared && E(id), align(id, mode, 'chain'), charged(id, 1), normal, mode.full && Q(id, mode))
    case 'ganyu':
    case 'lyney':
    case 'tighnari':
    case 'chasca': {
      const count = (fast ? 2 : id === 'tighnari' ? 3 : 5) + shift
      return lines(start, stop ? loop(count, `${id} aim;`) : `${id} aim:${count};`)
    }
    case 'tartaglia':
      return lines(
        start,
        repeat(
          (fast ? 2 : 5) + shift,
          lines(group(3), 'if .tartaglia.status.tartagliamelee > 60 && .tartaglia.charge.ready { tartaglia charge; }'),
        ),
      )
    case 'keqing':
    case 'kamisatoayaka':
    case 'yanfei':
    case 'ningguang':
    case 'klee':
      return lines(start, repeat((fast ? 2 : 5) + shift, group(id === 'keqing' ? 1 : 3, true)))
    case 'xiao':
      return lines(
        E(id),
        E(id),
        burstCombo(id, mode, lines('xiao burst;', loop((fast ? 5 : 10) + shift, 'xiao jump, high_plunge;'))) +
          ' else { ' +
          normals(4) +
          ' }',
      )
    case 'gaming':
      return lines(Q(id, mode), loop((fast ? 4 : 9) + shift, lines(E(id), A(id))))
    case 'skirk':
      if (c.technique === 'fiveThree') return skirkFiveThree(mode)
      return c.technique === 'chargeCancel' ? skirkCancels(mode) : skirkField(mode)
    case 'flins':
      return lines(start, repeat((fast ? 2 : lean ? 6 : 4) + shift, lines(group(3), flinsFollowUp)))
    case 'varesa': {
      const burst = fast || lean ? 'if .varesa.status.apex-drive > 45 && .varesa.burst.ready { varesa burst; }' : Q(id)
      return loop(
        (fast ? 2 : 4) + shift,
        lines(E(id), 'if .varesa.charge.ready { varesa charge, high_plunge; } else { varesa attack; }', burst),
      )
    }
    case 'kinich':
      return lines(start, loop((fast ? 8 : 17) + 2 * shift, lines(A(id), E(id))))
    case 'clorinde':
    case 'diluc':
    case 'cyno':
    case 'navia':
      return lines(start, repeat((fast ? 2 : 5) + shift, lines(group(id === 'cyno' ? 5 : 3), E(id))))
    case 'alhaitham':
      return lines(
        Q(id, mode),
        A(id, fast ? 3 : 8),
        E(id),
        A(id, fast ? 3 : 5),
        charged(id, 1),
        A(id, (fast ? 2 : 5) + shift),
      )
    case 'eula':
      return lines(start, A(id, 4), 'if .eula.skill.ready { eula skill[hold=1]; }', A(id, 5 + shift))
    case 'mavuika': {
      const burstSeq = lines('mavuika burst;', align(id, mode, 'chain'), bikeCombo(c, mode).body)
      return lines(
        'let onBike = 0;',
        'if .mavuika.fightingspirit >= 100 && .mavuika.burst.cd > 0 && .mavuika.burst.cd <= 60 { wait(.mavuika.burst.cd); }',
        block('if .mavuika.burst.ready', lines(burstSeq, 'onBike = 1;')) +
          ' else {\n' +
          indent(
            lines(
              block('if .mavuika.skill.ready', 'mavuika skill[hold=1];\nonBike = 1;') +
                ' else if .mavuika.onfield == 0 && .mavuika.nightsoul.points >= 12 && .mavuika.skill.cd > 60 && .mavuika.status.mavuika-skill-recast-cd == 0 && .mavuika.fightingspirit < 100 {\n' +
                indent('mavuika skill[recast=1];\nonBike = 1;') +
                '\n}',
              block(
                'if onBike == 1',
                repeat(
                  5,
                  lines(
                    block('if .mavuika.burst.ready', lines(burstSeq, 'break;')),
                    'if .mavuika.nightsoul.points < 8 { break; }',
                    A(id),
                  ),
                ),
              ),
            ),
          ) +
          '\n}',
      )
    }
    case 'wanderer':
      // Windfavored locks swaps until Q or an explicit E recast.
      return stop
        ? lines(
            E(id),
            align(id, mode, 'chain'),
            normal,
            Q(id, mode) +
              ' else if .wanderer.status.windfavored-state > 0 && .wanderer.skill.ready { wanderer skill; }',
          )
        : lines(start, normal)
    case 'bennett':
    case 'nahida':
    case 'sucrose':
      return lines(start, normals((fast ? 5 : 9) + 2 * shift), E(id), !fast && normals(5))
    default:
      return lines(start, normal)
  }
}

function arrange(ordered, permutation, { sequence }) {
  return sequence ? sequence.map((id) => ordered.find((c) => c.id === id)) : permutation.map((i) => ordered[i])
}

function supportTurn(c, mode, actions) {
  const { id } = c
  const sac = mode.sac === id
  const prime = mode.prime
  return lines(
    align(id, mode, 'entry'),
    sac && `let canReset = .${id}.skill.ready && .${id}.status.sacrificial-cd == 0;`,
    actions,
    sac && block(`if canReset && .${id}.status.sacrificial-cd > 0`, E(id)),
    prime?.id === id && block(`if .element.t${prime.target - 1}.${prime.needs} == 0`, A(id)),
    leaveTurn(mode.recovery, id),
  )
}

// If a second aura survives until the carrier can act, try a second
// application. Only an actual on-field Swirl can activate the reduction.
function swirlCheck(swirl) {
  if (!swirl) return
  const { id, target, element, normal } = swirl
  const check = `.element.t${target - 1}.${element} > 0 && .debuff.res.t${target - 1}.vv${element} == 0`
  return block('if ' + check, normal ? A(id) : E(id))
}

function extraSkill({ feed, recast }) {
  if (!feed) return recast && E(recast)
  const { source, id } = feed
  const unlocked = id === 'anastasya' ? ' && .anastasya.sealed == 0' : ''
  return block(
    `if .${id}.energy < .${id}.energymax && .${source}.skill.ready${unlocked}`,
    lines(E(source), id !== source && `${id} swap;`, poll(`.${id}.energy >= .${id}.energymax`, feed.frames)),
  )
}

// A one-off action does not spend a skill on every subsequent turn. Use
// actual readiness at time zero and count every swap and pickup in the sim.
function openingAction(opening) {
  if (!opening) return
  const { id, action, receiver } = opening
  if (action === 'burst') return castQ(id)
  if (action === 'attack') return A(id)
  if (!receiver) return E(id)
  const c = '.' + receiver
  return block(
    'if .' + id + '.skill.ready',
    lines(
      E(id),
      block(
        'if ' + c + '.energy < ' + c + '.energymax',
        lines(
          receiver !== id && receiver + ' swap;',
          block('if ' + c + '.arrival > 0', 'wait(' + c + '.arrival);'),
          castQ(receiver),
        ),
      ),
    ),
  )
}

function rotation(first, mode, body) {
  const opening = mode.opening
  // A stance guard can skip the whole turn when everyone is on cooldown.
  // Keep this clock independent from the mutable sync period.
  const guarded = mode.field && lines('let turnStart = f();', body, 'if f() == turnStart { wait(10); }')
  return lines(`active ${opening?.id ?? first};`, openingAction(opening), block('while 1', guarded || body))
}

function candidate(team, driver, mode, permutation) {
  const { id } = driver
  const has = (key) => team.some((c) => c.id === key)
  const ordered = team
    .filter((c) => c !== driver)
    .sort((a, b) => priority(a, driver, mode) - priority(b, driver, mode) || a.id.localeCompare(b.id))
  const guard = guardSetup(arrange(ordered, permutation, mode), mode)
  const supports = guard.order
  const melt = id === 'mavuika' && has('citlali')
  // Casting Mavuika's E immediately after Citlali can consume the Cryo
  // aura meant for her burst. Set up the ring earlier in this team.
  const prepared = preCast.has(id) && (!mode.fast || melt)
  const weave = (mode.sync || mode.lean) && team.some((c) => attacksTrigger.has(c.id))
  const funnel = mode.sync && mode.onlyBurst !== 'bennett' && has('bennett') && has('xiangling')
  // Fatal Rainscreen's 21 s cooldown starts ten frames after cast.
  const period = (has('xingqiu') ? 21 * 60 + 10 : 20 * 60) + (mode.periodDelta ?? 0)
  const supportsScript = lines(
    ...guard.allies.map((c) =>
      lines(supportTurn(c, mode, skills(c, mode, false, weave)), mode.swirl?.after === c.id && swirlCheck(mode.swirl)),
    ),
  )
  const output = lines(
    mode.field?.exit && 'let fieldStart = f();',
    onField(driver, mode, prepared, weave),
    extraSkill(mode),
    funnel && 'if .bennett.skill.ready { bennett skill; xiangling attack:2; }',
    mode.sync && has('yelan') && E('yelan'),
    mode.sync &&
      block(
        'while f() - startFrame < ' + period,
        id === 'mavuika'
          ? lines(
              'if onBike == 0 || .mavuika.onfield == 0 { break; }',
              block(
                'if .mavuika.nightsoul.points < 8',
                'if .mavuika.skill.ready { mavuika skill[hold=1]; } else { break; }',
              ),
              A(id),
            )
          : lines(fieldStop(id, mode.field), A(id)),
      ),
  )
  const body = lines(
    mode.sync ? 'let startFrame = f();' : id === 'mavuika' && 'let loopStart = f();',
    guard.opening,
    prepared && (id === 'mitya' ? mityaHold : E(id)),
    mode.finishAt && !guard.opening
      ? block(`if f() < ${mode.finishAt} || (.${id}.burst.ready == 0 && .${id}.skill.ready == 0)`, supportsScript)
      : supportsScript,
    guard.finish,
    align(id, mode, 'entry'),
    mode.rebuild
      ? block(
          `if .${id}.burst.ready == 0 && .${id}.energy < .${id}.energymax`,
          lines(!prepared && E(id), A(id, mode.rebuild)),
        ) +
          ' else {\n' +
          indent(output) +
          '\n}'
      : output,
    leaveTurn(mode.recovery, id),
    id === 'mavuika' && `if f() == ${mode.sync ? 'startFrame' : 'loopStart'} { wait(10); }`,
  )
  const first = mode.opening
    ? team.find((c) => c.id === mode.opening.id)
    : prepared && !guard.opening
      ? driver
      : supports[0]
  const reason = [guard.reason, mode.detail]
  const technique = techniqueNote(driver, mode)
  const showOrder = id === 'mavuika' || id === 'skirk'
  if (showOrder && !guard.opening) {
    const opening = prepared ? `${driver.name}战技起手，` : ''
    reason.push(`${opening}依次尝试${supports.map((c) => c.name).join('、')}的技能，再由${driver.name}站场。`)
    if (melt && supports.at(-1).id === 'citlali') reason.push('茜特菈莉最后铺冰，争取让玛薇卡爆发首击融化。')
  }
  if (technique) reason.push(technique)
  else if (id === 'skirk')
    reason.push(
      mode.full
        ? '优先在战技前施放已就绪的伤害爆发，否则点按战技后用爆发强化普攻。'
        : '点按战技后用爆发强化普攻，蛇之狡谋偏低时用重击吸收虚境裂隙。',
    )
  if (id === 'flins')
    reason.push(mode.full ? '尝试先开常规爆发，再用二段战技。' : '二段战技后优先使用消耗 30 点能量的特殊爆发。')
  if (id === 'varesa' && (mode.fast || mode.lean)) reason.push('只在下落攻击后的强化窗口施放消耗 30 点能量的特殊爆发。')
  if (funnel) reason.push('班尼特战技后切香菱接球。')
  else if (mode.sync && has('yelan')) reason.push('收尾时尝试补一次夜兰战技。')
  else if (weave && has('xiangling')) reason.push('香菱插入普攻，尝试触发协同攻击。')
  else if (id === 'neuvillette') reason.push('根据源水之滴数量决定是否追加重击。')
  else if (id === 'hutao') reason.push(driver.cons > 0 ? '重击后尽量冲刺取消后摇。' : '重击后跳跃取消后摇，节省体力。')
  else if (id === 'nahida' && has('kukishinobu') && team.some((c) => c.element === 'hydro')) {
    reason.push('纳西妲普攻补草，配合水元素生成草原核，让久岐忍触发超绽放。')
  } else if (prepared && !showOrder && !guard.opening) reason.push(`${driver.name}先用战技，再让队友铺场。`)
  else if (
    mode.skip !== 'bennett' &&
    mode.skip !== 'xiangling' &&
    has('bennett') &&
    has('xiangling') &&
    id !== 'bennett' &&
    (id === 'xiangling' ||
      supports.findIndex((c) => c.id === 'bennett') < supports.findIndex((c) => c.id === 'xiangling'))
  ) {
    reason.push('班尼特爆发就绪时，先开领域再让香菱施放旋火轮。')
  } else if (!showOrder && !guard.opening) reason.push(`${first.name}起手，随后由${driver.name}接替站场。`)
  return {
    driver: id,
    title: mode.title,
    reason: reason.join(''),
    order: supports.map((c) => c.id),
    script: rotation(first.id, mode, body),
  }
}

// See internal/characters/{flins,zibai,sandrone,columbina} in gcsim v2.52.1.
// During a stance, "skill.ready" can refer to a different attack. Check the
// live window and resource rather than repeating the opener on a fixed timer.
function specialDriver(id, team, mode) {
  const { shift = 0 } = mode
  switch (id) {
    case 'flins':
      return {
        title: '菲林斯二段战技',
        reason: '开启强化后穿插普攻，二段战技就绪时施放，能量够 30 点再接特殊爆发。',
        body: lines(
          flinsSkill,
          block('while .flins.status.manifest-flame > ' + (45 - 40 * shift), lines(flinsFollowUp, A(id))),
          A(id, 2),
        ),
      }
    case 'zibai':
      return {
        title: '兹白四段普攻',
        reason: '开启战技后用爆发延长强化时间，打满四段普攻，积攒到 70 点后释放强化战技。',
        body: lines(
          E(id),
          Q(id, mode),
          block(
            'while .zibai.status.zibai-skill > ' + (60 - 50 * shift),
            lines(
              'if .zibai.radiance >= 70 && .zibai.skill.ready { zibai skill; }',
              `if .zibai.status.zibai-skill > ${60 - 50 * shift} { zibai attack:4; } else { break; }`,
            ),
          ),
          A(id),
        ),
      }
    case 'sandrone':
      // A fixed beam count can fail with residual heat. A time-limited
      // charge lets the engine handle the transition to overdrive instead.
      return {
        title: '桑多涅连续重击',
        reason: '用战技降低解码值，在两次持续重击之间穿插爆发和已就绪的战技。',
        body: lines(
          E(id),
          `sandrone charge[frames=${185 + 45 * shift}];`,
          Q(id, mode),
          E(id),
          `sandrone charge[frames=${185 + 45 * shift}];`,
        ),
      }
    case 'columbina':
      if (!team.some((c) => c.element === 'dendro')) return
      return {
        title: '哥伦比娅月绽放',
        reason: '普攻维持挂水，有草露时接重击，触发月绽放伤害。',
        body: lines(
          E(id),
          Q(id, mode),
          repeat(5 + shift, lines(A(id, 2), 'if .dew > 0 && .columbina.charge.ready { columbina charge; }')),
        ),
      }
  }
}

// Test at most one additional policy per driver and support permutation.
function specialCandidate(team, driver, permutation, options) {
  const { id } = driver
  const fast = { ...modes[0], ...options }
  const odette = team.find((c) => c.id === 'odette')
  const special = specialDriver(id, team, fast)
  const hold = team.some((c) => c.id === 'lauma') && team.some((c) => c.element === 'hydro')
  if (!special && !odette && !hold) return

  const other = team
    .filter((c) => c !== driver && c !== odette)
    .sort((a, b) => priority(a, driver, fast) - priority(b, driver, fast) || a.id.localeCompare(b.id))
  const trigger = odette && other.find((c) => c.id !== 'danica' && (c.element === 'anemo' || c.element === 'electro'))
  const preferred = [...other.filter((c) => c !== trigger), odette, trigger].filter((c) => c && c !== driver)
  const guard = guardSetup(arrange(preferred, permutation, fast), fast)
  const setup = [...guard.allies]
  if (driver === odette) setup.splice(trigger ? setup.indexOf(trigger) : setup.length, 0, odette)
  const lauma = lines(
    Q('lauma', fast),
    block('if .lauma.skill.ready', 'if .dew > 0 { lauma skill[hold=1]; } else { lauma skill; }'),
  )
  const support = (c) => (hold && c.id === 'lauma' ? lauma : skills(c, fast, false, false))
  const setupActions = setup.map((c) =>
    lines(supportTurn(c, fast, support(c)), fast.swirl?.after === c.id && swirlCheck(fast.swirl)),
  )
  // Odette's recast lasts about six seconds. Return after at most one ally.
  // If the ally and Q were on cooldown, allow her summon to spawn first.
  if (odette) {
    const after = Math.min(setup.indexOf(odette) + 2, setup.length)
    setupActions.splice(
      after,
      0,
      block(
        'if .odette.status.odette-skill-recast > 45',
        lines('if .odette.status.odette-dance-double == 0 { odette attack; }', E('odette')),
      ),
    )
  }
  const change = 2 * (fast.shift ?? 0)
  const attacks =
    special?.body ??
    (id === 'odette'
      ? A(id, 6 + change)
      : hold && id === 'lauma'
        ? lines(lauma, A(id, 7 + change))
        : onField(driver, fast, false, false))
  const reason = [
    guard.reason,
    odette && '在奥黛塔的二段战技窗口内回切，强化召唤物。',
    hold && '菈乌玛有草露时长按战技，否则点按。',
    special?.reason,
    techniqueNote(driver, fast),
  ]
    .filter(Boolean)
    .join('')
  return {
    driver: id,
    title: special?.title ?? (odette ? '奥黛塔二段战技' : '菈乌玛消耗草露'),
    reason,
    order: guard.order.map((c) => c.id),
    script: rotation(
      guard.opening ? 'danica' : setup[0].id,
      fast,
      lines(
        id === 'mavuika' && 'let loopStart = f();',
        guard.opening,
        ...setupActions,
        guard.finish,
        align(id, fast, 'entry'),
        fast.field?.exit && 'let fieldStart = f();',
        attacks,
        extraSkill(fast),
        leaveTurn(fast.recovery, id),
        id === 'mavuika' && 'if f() == loopStart { wait(10); }',
      ),
    ),
  }
}

const orders = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]
export function plans(team, deep = false) {
  if (team.length !== 4 || new Set(team.map((c) => c.id)).size !== 4 || team.some((c) => !byId.has(c.id))) {
    throw new Error('需要四位不同的已收录角色')
  }
  const members = team.map((c) => ({ ...c, ...byId.get(c.id) }))
  const bloomParty =
    members.some((c) => c.element === 'dendro') && members.every((c) => c.element === 'hydro' || c.element === 'dendro')
  const permutations = deep ? orders : orders.slice(0, 1)
  const forms = members.some((c) => c.id === 'durin') ? [supportCombo('durin', 0), supportCombo('durin', 1)] : [null]
  return forms.flatMap((form) => {
    // Build refinements from the same validated input and permutation, never
    // by accepting or editing text from the browser.
    function make(driver, mode, order) {
      const makePlan = (
        changes: Record<string, any> = {},
        history: { ordered: boolean; label?: string; note?: string }[] = [],
      ) => {
        const options = { form, bloomParty, ...changes }
        const plan: any = mode
          ? candidate(members, driver, { ...mode, ...options }, order)
          : specialCandidate(members, driver, order, options)
        if (!plan) return
        if (bloomParty && members.some((c) => c.id === 'nilou')) {
          plan.reason += '妮露连按四次战技完成水环，省下爆发时间。'
        }
        if (members.some((c) => c !== driver && c.id === 'faruzan' && c.cons >= 6)) {
          plan.reason += '满命珐露珊优先开爆发，缺能量时才用战技接蓄力箭补能。'
        }
        if (members.some((c) => c !== driver && c.id === 'xingqiu' && c.weapon === 'sacrificialsword')) {
          plan.reason += '行秋只在祭礼剑重置冷却后追加一次战技。'
        }
        for (const { label, note } of history) {
          if (label) plan.title += ' · ' + label
          if (note) plan.reason += note
        }
        if (form) {
          plan.title += ' · ' + form.title
          plan.reason += form.reason
        }
        plan.adjust = (patch, label, note) => {
          // Preserve choices already made in deep search. Replacing a
          // refinement here would leave stale instructions in the UI.
          if ((changes.shift && patch.shift) || (changes.recast && (patch.feed || patch.recast))) return plan
          if (patch.sequence && changes.prime) return plan
          const prior = patch.sequence ? history.filter((h) => !h.ordered) : history
          return makePlan({ ...changes, ...patch }, [...prior, { ordered: !!patch.sequence, label, note }])
        }
        return plan
      }
      return makePlan()
    }
    const regular = members.flatMap((driver) =>
      modes.flatMap((mode) => permutations.map((order) => make(driver, mode, order))),
    )
    const extra = members.flatMap((driver) => permutations.map((order) => make(driver, null, order)))
    // Odette's Q then E can charge the anchor without spending the recast
    // window. Compare handing off immediately and using Danica's ready Q.
    const shield =
      members.some((c) => c.id === 'danica') && members.some((c) => c.id === 'odette')
        ? members
            .filter((c) => c.id !== 'danica' && c.id !== 'odette')
            .flatMap((driver) =>
              [true, false].map((shieldOnly) =>
                make(
                  driver,
                  {
                    title: '奥黛塔先 Q 后 E · ' + (shieldOnly ? '上盾快切' : '护卫爆发'),
                    detail: shieldOnly
                      ? '奥黛塔先 Q 后 E，达妮卡上盾后省去爆发。'
                      : '奥黛塔先 Q 后 E，达妮卡上盾后尝试开 Q。',
                    fast: true,
                    odetteFirst: true,
                    shieldOnly,
                  },
                  orders[0],
                ),
              ),
            )
        : []
    return regular.concat(extra.filter(Boolean), shield)
  })
}

// Keep the strongest measured rotation for each driver as an independent
// starting point. Test one change at a time. The parent remains eligible.
export function refinements(ranked) {
  const tried = new Set()
  const variants = []
  for (const parent of ranked) {
    if (!parent.adjust || tried.has(parent.driver)) continue
    tried.add(parent.driver)
    const attempt = (changes, label, reason) => {
      const plan = parent.adjust(changes, label, reason)
      if (plan.script === parent.script) return
      variants.push(plan)
    }
    attempt({ shift: -1 }, '缩短连段', '缩短主要连段，尝试提前切回队友。')
    attempt({ shift: 1 }, '延长连段', '尝试延长主要连段。')
    const allies = parent.characters.filter((c) => c.id !== parent.driver)
    // Vary one support at a time instead of taking a Cartesian product.
    // Also test restoring E+Q if the leading plan already left one out.
    for (const { id, actions } of allies) {
      if (fixedCombos.has(id)) continue
      const name = byId.get(id).name
      const usesQ = parent.script.includes(Q(id))
      const usesE = parent.script.includes(E(id))
      if (usesQ && actions.burst) {
        attempt({ skip: id }, name + '仅战技', name + '只使用战技连段，省下爆发时间。')
      }
      if (burstSupports.has(id) && usesE && actions.skill && actions.burst) {
        attempt({ onlyBurst: id }, name + '仅爆发', name + '只在爆发就绪时出场。')
      }
      if ((!usesQ && lowPriorityQ.has(id)) || (!usesE && burstSupports.has(id))) {
        attempt({ both: id }, name + '战技与爆发', name + '尝试同时使用已就绪的战技和爆发。')
      }
    }
    // Try a second skill for the teammate who cast the fewest bursts and
    // still had the least energy left. Do not interrupt multi-stage skills.
    const ally = allies
      .filter((c) => c.actions.skill && !fixedCombos.has(c.id))
      .sort((a, b) => (a.actions.burst ?? 0) - (b.actions.burst ?? 0) || a.energy - b.energy)[0]
    if (ally) {
      const name = byId.get(ally.id).name
      attempt({ recast: ally.id }, '补' + name + '战技', '主连段后，若' + name + '的战技可用就补放一次。')
    }
  }
  return variants
}
