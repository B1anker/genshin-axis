// Both engines record shields with char_index -1. Whitelist only shields
// that follow the active character. A personal counter or a crystal does
// not supply the protection expected of a shield support.
interface PartyShield {
  label: string
  names: string[]
  cons?: number
  burst?: 'create' | 'refresh'
}

const shields: Record<string, PartyShield> = {
  danica: { label: '御卫护盾', names: ['Danica Skill'] },
  zhongli: { label: '玉璋护盾 · 防护', names: ['Zhongli Skill'] },
  diona: { label: '猫爪冻冻护盾', names: ['Icy Paws (Shield)'] },
  layla: { label: '安眠帷幕护盾', names: ['Curtain of Slumber (Shield)'] },
  kirara: { label: '安全运输护盾', names: ['Shield of Safe Transport'] },
  thoma: { label: '烈烧佑命护盾', names: ['Thoma Skill', 'Thoma Burst'], burst: 'refresh' },
  baizhu: { label: '无郤气护盾', names: ['Baizhu Seamless shield'], burst: 'create' },
  dahlia: { label: '圣眷护盾', names: ['Radiant Psalter (Shield)'], burst: 'create' },
  yanfei: { label: '四命 · 丹书金铁券护盾', names: ['Supreme Amnesty (Shield)'], cons: 4, burst: 'create' },
  beidou: { label: '一命 · 鱼龙沉四方护盾', names: ["Sea Beast's Scourge (Shield)"], cons: 1, burst: 'create' },
  noelle: { label: '护心铠护盾', names: ['Noelle Skill'] },
  xinyan: { label: '热情拂扫护盾', names: ['Xinyan Skill'] },
  lanyan: { label: '凤缕护盾', names: ['Swallow-Wisp Pinion Dance (Shield)'] },
  citlali: { label: '白曜护盾', names: ['Dawnfrost Darkstar (Shield)'] },
  ineffa: { label: '光流屏障护盾', names: ['Optical Flow Shield Barrier'] },
  nicole: { label: '炽光护盾', names: ['Shield of Blazing Light (Shield)'] },
  valeriy: { label: '蓄雷护盾', names: ['Valeriy Skill'] },
}

export function partyShield(c: { id: string; cons?: number }) {
  const shield = shields[c.id]
  if (shield && (c.cons ?? 0) >= (shield.cons ?? 0)) return shield
}

// Read the live resource and the independent entry cooldown on every swap.
export const guardReady = '.danica.will >= 100 && .danica.status.danica-entry-skill-cd == 0'
