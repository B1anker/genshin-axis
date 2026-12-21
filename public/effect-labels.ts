const elemLabels: Record<string, string> = {
  hydro: '水',
  pyro: '火',
  cryo: '冰',
  electro: '雷',
  dendro: '草',
  geo: '岩',
  anemo: '风',
}

const dmgLabels: Record<string, string> = {
  // Elemental Burst
  'nob-2pc': '元素爆发伤害加成',
  'emblem-4pc': '元素爆发伤害加成',
  'raiden-e': '元素爆发伤害加成',
  'the-catch': '元素爆发伤害加成',
  wavebreaker: '元素爆发伤害加成',
  'luxurious-sea-lord': '元素爆发伤害加成',
  'moonweavers-dawn': '元素爆发伤害加成',
  // Elemental Skill
  'troupe-2pc': '元素战技伤害加成',
  'troupe-4pc': '元素战技伤害加成',
  'gambler-2pc': '元素战技伤害加成',
  festering: '元素战技伤害加成',
  'kitain-skill-dmg-buff': '元素战技伤害加成',
  'nagamasa-skill-dmg-buff': '元素战技伤害加成',
  // Skill & Burst
  stringless: '战技与爆发伤害加成',
  'wolf-fang': '战技与爆发伤害加成',
  'canopy-favor': '战技与爆发伤害加成',
  'solar-skill-burst-buff': '战技与爆发伤害加成',
  'vg-4pc': '战技与爆发伤害加成',
  // Normal Attack
  'glad-4pc': '普攻伤害加成',
  whitetassel: '普攻伤害加成',
  'ripping-upheaval': '普攻伤害加成',
  'solar-na-buff': '普攻伤害加成',
  'surfs-up-buff': '普攻伤害加成',
  'ayato-burst': '普攻伤害加成',
  'skirk-burst-extinction-dmg': '普攻伤害加成',
  // Charged Attack
  'wt-4pc': '重击伤害加成',
  'bloodstained-4pc-dmg%': '重击伤害加成',
  'dodoco-ca': '重击伤害加成',
  'yanfei-q': '重击伤害加成',
  // Normal & Charged
  'mh-2pc': '普攻与重击伤害加成',
  'hod-4pc': '普攻与重击伤害加成',
  'bolide-4pc': '普攻与重击伤害加成',
  'martialartist-2pc': '普攻与重击伤害加成',
  'martialartist-4pc': '普攻与重击伤害加成',
  blacksword: '普攻与重击伤害加成',
  'cashflow-buff': '普攻与重击伤害加成',
  'candace-q-dmg': '普攻与重击伤害加成',
  // Normal, Charged & Plunge
  'shim-4pc': '普攻、重击与下落伤害加成',
  'desert-4pc-dmg': '普攻、重击与下落伤害加成',
  freedomsworn: '普攻、重击与下落伤害加成',
  // Plunge
  'longnightsoath-2pc': '下落攻击伤害加成',
  'longnightsoath-4pc': '下落攻击伤害加成',
  'crane-dmg%': '下落攻击伤害加成',
  // Normal & Burst
  'deep-galleries-4pc': '普攻与爆发伤害加成',
}

export function dmgLabelForKey(key: string): string | undefined {
  if (!key) return undefined
  if (Object.hasOwn(dmgLabels, key)) return dmgLabels[key]
  if (/^vg-4pc-\d+-stack$/.test(key)) return '战技与爆发伤害加成'
  return undefined
}

export function formatEffectDetail(
  item: { key?: string; detail?: string; source?: number | null; start?: number },
  energyEvents?: any[]
): string {
  const detail = item.detail ?? ''
  if (detail === '瞬时触发 · 产生微粒') {
    let count = 3
    let elem = '无色'
    if (Array.isArray(energyEvents)) {
      const candidates = energyEvents.filter(
        e =>
          e?.type === 'particle' &&
          typeof e.key === 'string' &&
          e.key.startsWith('favonius-') &&
          (item.source == null || e.source === item.source)
      )
      const matched =
        (item.start != null ? candidates.find(e => e.produced === item.start) : undefined) ??
        candidates[0]
      if (matched) {
        if (Number.isFinite(matched.count) && matched.count > 0) count = matched.count
        elem = elemLabels[matched.element] ?? '无色'
      }
    }
    return `瞬时触发 · 产生 ${Number(count.toFixed(2))} 颗${elem}微粒`
  }
  const specific = item.key ? dmgLabelForKey(item.key) : undefined
  if (specific && /(^| · )伤害加成 /.test(detail)) {
    return detail.replace(/(^| · )伤害加成 /g, `$1${specific} `)
  }
  return detail
}
