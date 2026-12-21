import catalog from '../public/catalog.json' with { type: 'json' }
import { modifierName } from './modifier-names.ts'

const weapons = new Map(catalog.weapons.map((w) => [w.id, w.name]))
const weaponAliases = new Map(
  Object.entries({
    kitain: 'kitaincrossspear',
    nagamasa: 'katsuragikirinagamasa',
    amenoma: 'amenomakageuchi',
    moonglow: 'everlastingmoonglow',
    crane: 'cranesechoingcall',
    jadefall: 'jadefallssplendor',
    eternalflow: 'tomeoftheeternalflow',
    dockhandsassistant: 'thedockhandsassistant',
  }),
)
const skills = new Map(
  Object.entries({
    'raiden-burst': ['raidenshogun', '元素爆发 · 梦想一心'],
    'tartaglia-ranged-burst-refund': ['tartaglia', '远程元素爆发返还'],
    "Alcazarzaray's Exactitude: Energy Regen": ['dori', '元素爆发'],
    'travelerelectro-fallingthunder': ['travelerelectro', '元素爆发 · 落雷'],
    'abundance-amulet': ['travelerelectro', '元素战技 · 丰穰勾玉'],
    'jahoda-meowball-flat-energy': ['jahoda', '元素战技'],
    'durin-skill': ['durin', '元素战技'],
    'sethos-skill': ['sethos', '元素战技'],
    'sigewinne-skill': ['sigewinne', '元素战技'],
    razor: ['razor', '雷之印'],
    'razor-surge-of-lightning': ['razor', '魔导天赋'],
    'sayu-roll': ['sayu', '元素战技 · 翻滚'],
    'sayu-kick': ['sayu', '元素战技 · 踢击'],
    'kirara-roll': ['kirara', '元素战技 · 冲撞'],
    'kirara-kick': ['kirara', '元素战技 · 踢击'],
  }),
)
const talentAliases = new Map(
  Object.entries({
    'heizou c4': 'heizou-c4',
    'geo-traveler-c4': 'travelergeo-c4',
    'dmc-c1': 'travelerdendro-c1',
    // v2.52.1 internal/characters/freminet/cons.go passes c1Key inside c2().
    'freminet-c1': 'freminet-c2',
  }),
)
const owner = (team, id) => team.findIndex((c) => c.id === id || c.id.replace(/^(aether|lumine)/, 'traveler') === id)

function identify(key, team, index, particle) {
  const tagged = (kind, label, source = null) => ({ kind, label, source })
  const by = (source, what, kind = 'skill') => tagged(kind, team[source].name + ' · ' + what, source)
  if (particle) {
    if (key === 'electro-res') return tagged('team', '双雷共鸣')
    if (key === 'hp_drop') return tagged('enemy', '敌人伤害阈值掉球')
    if (key === 'enemy' || key === 'drop') return tagged('enemy', '敌人定时掉球')
    if (key.startsWith('favonius-')) {
      const source = owner(team, key.slice(9))
      const weapon = team[source]?.weapon
      if (weapon?.startsWith('favonius') && weapons.has(weapon)) return by(source, weapons.get(weapon), 'weapon')
      return tagged('weapon', '西风系列武器')
    }
    const source = owner(team, key)
    if (source >= 0) return by(source, '技能产球')
  } else {
    if (key.endsWith('-burst-energy-drain')) return by(index, '元素爆发')
    if (key === 'na-ca-on-hit') return by(index, '普攻或重击命中', 'normal')
    const stem = key.replace(/-energy$/, '').replaceAll('-', '')
    const weapon = weaponAliases.get(stem) ?? stem
    if (team[index].weapon === weapon && weapons.has(weapon)) return by(index, weapons.get(weapon), 'weapon')
    if (/^[a-z]+-[24]pc$/.test(key)) {
      // Exile excludes its wearer. Multiple possible wearers cannot reliably
      // be distinguished from an individual energy receipt.
      const holders = team.flatMap((m, i) => {
        if (key === 'exile-4pc' ? i === index : key !== 'scholar-4pc' && i !== index) return []
        const label = modifierName(key, m)
        return label === key ? [] : [{ label, i }]
      })
      if (holders.length === 1) return by(holders[0].i, holders[0].label, 'set')
      if (holders.length) return tagged('set', holders[0].label)
    }
  }
  if (skills.has(key)) {
    const [id, title] = skills.get(key)
    const source = owner(team, id)
    if (source >= 0) return by(source, title)
  }
  const talent = talentAliases.get(key) ?? key
  if (/^[a-z]+-(a[14]|c[1-6])(-|$)/.test(talent)) {
    for (const [i, m] of team.entries()) {
      const label = modifierName(talent, m, [m], { detailed: false })
      if (label !== talent) return tagged('skill', label, i)
    }
  }
  return tagged('other', key)
}

// Keep requested energy (already adjusted for ER, element and field status
// by ReceiveParticle) separate from the actual balance change after capping.
export function energyEvents(sample, team) {
  const rows = []
  let batch
  for (const { event, msg, frame, char_index: index, logs: l } of sample.logs ?? []) {
    if (event !== 'energy' || !Number.isInteger(frame) || typeof l?.source !== 'string') continue
    const key = l.source
    const particle = msg === 'particle'
    const queued = msg === 'particle queued'
    const drain = msg === 'draining energy'
    if (!particle && !queued && !drain && msg !== 'adding energy') continue
    const count = particle || queued ? l.count : null
    const element = particle || queued ? l.ele : null
    if ((particle || queued) && (!Number.isFinite(count) || count <= 0 || !element)) continue
    if (queued) {
      if (Number.isInteger(sample.frames) && Number.isInteger(l.delay) && frame + l.delay >= sample.frames) {
        rows.push({
          frame: frame + l.delay,
          produced: frame,
          type: 'particle',
          key,
          element,
          count,
          active: null,
          ...identify(key, team, index, true),
          recipients: [],
        })
      }
      continue
    }
    if (!team[index]) continue
    const pre = drain ? l.pre_drain : l.pre_recovery
    const post = drain ? l.post_drain : l.post_recovery
    const max = l.max_energy
    const delta = post - pre
    const amount = drain ? delta : particle ? l.amt : l["rec'd"]
    if (![pre, post, max, amount].every(Number.isFinite)) continue
    const overflow = max > 0 && amount > 0 && amount - delta > 1e-8 ? amount - delta : 0
    const active = particle && typeof l.is_active === 'boolean' ? l.is_active : null
    const er = particle && Number.isFinite(l.ER) ? l.ER : null
    const recipient = { index, pre, post, max, amount, delta, overflow, er, active }
    if (!particle) {
      rows.push({
        frame,
        produced: null,
        type: drain || amount < 0 ? 'drain' : 'direct',
        key,
        element,
        count,
        active: null,
        ...identify(key, team, index, false),
        recipients: [recipient],
      })
      continue
    }
    const produced = Number.isInteger(l.produced) ? l.produced : null
    // DistributeParticle visits party slots in order. Even two identical
    // batches arriving on the same frame start anew at slot 0.
    if (
      !batch ||
      batch.frame !== frame ||
      batch.produced !== produced ||
      batch.key !== key ||
      batch.count !== count ||
      batch.element !== element ||
      batch.recipients.at(-1).index + 1 !== index
    ) {
      batch = {
        frame,
        produced,
        type: 'particle',
        key,
        element,
        count,
        active: null,
        ...identify(key, team, index, true),
        recipients: [],
      }
      rows.push(batch)
    }
    batch.recipients.push(recipient)
    if (active) batch.active = index
  }
  return rows.sort((a, b) => a.frame - b.frame)
}
