// Different kits share log names such as "Special Charge". Resolve by
// character and keep the original keys for grouping and replay checks.
const names={
  mitya:{'Skill (Press)':'侦测炉心 · 点按','Skill (Hold)':'侦测炉心 · 长按',
    'Skill Pulse':'侦测炉心 · 脉冲','Special Charge':'递变聚爆','Prism Surge':'消耗递变信标',
    'Prism Shatter':'信标引爆',Burst:'解析·递变之理'},
  anastasya:{'Skill (Tap)':'极星圣裁 · 慈爱','Skill (Hold)':'极星圣裁 · 荣耀',
    'To the New World':'致新世界','The Evernight Yields to Dawn':'永夜将明',
    'Skill (DoT)':'苍星圣冕','Burst (DoT)':'致新世界 · 追加伤害',Triumph:'苍星圣敕 · 凯旋',
    'Triumph (C6)':'六命 · 额外凯旋','Doom 3 (C6)':'六命 · 额外裁灭'},
  vesna:{'The Art of Victory':'操典·制胜有道','Wind Pinion':'风翎',Burst:'致礼·献予女皇陛下',
    'Charge Attack':'巡风剑舞','Freeze Broken':'冻结解除'},
  danica:{Skill:'涤尘准锚','Skill (Coordinated)':'准雷定锚 · 协同攻击','Skill Entry':'护持之志',
    'Will to Purge':'荡除之志',Burst:'净世卫仪'},
  valeriy:{'Special Charge':'臼炮直射·抵近轰击',Skill:'堡垒骤进',Burst:'雷霰急袭','Burst (Tick)':'雷霰弹幕'},
  vodyanitsa:{'Rechitativ: Sonorous Dawn':'宣叙·晨声纷流','Sink With Thee':'终奏·伴尔沉沦',
    "Horn of Spring's Call":'唤春角笛'},
  odette:{'Adagio: Phantom Night Dancers':'柔板·幻灵夜舞',"Coda at Dawn's Tolling":'破晓终奏',
    'Daybreak Finale (C1)':'破晓终奏 · 一命','"Plume" Dance Move':'拂羽'},
  luminecryo:{'Ice Fog Piercer':'冰雾剑','Frostbound Javelin':'聚冰成锋'},
  alyosha:{Tugarin:'图加林',Burst:'元素爆发',Skill:'元素战技'},
  lohen:{'Strategem (0 dmg)':'奇兵诡出','Manifest Judgement':'裁罚遂成','Etched Into Bone and Soul':'镂骨彻心'}
}
export function abilityName(id,ability) {
  if (ability==='Stellar Swirl') return '星扩散'
  if (ability==='Stellar Swirl Detonation') return '星扩散 · 风旋引爆'
  if (!names[id]) return
  const key=ability.replace(/ \(Stellar[ -](?:Swirl|Conduct)\)$/,'')
  let title=names[id][key]
  if (/^Normal \d/.test(key)) title=(key.includes('Masterstroke')?'奇谋 · ':'')+'第 '+(+key[7]+1)+' 段'
  if (/^Charge \d+$/.test(key)) title='重击第 '+(+key[7]+1)+' 段'
  if (id==='anastasya' && /^Doom [123]$/.test(key)) title='苍星圣敕 · 裁灭 '+key.at(-1)
  if (id==='danica' && key.startsWith('Storm Anchor Normal ')) title='准雷定锚 · 第 '+key.at(-1)+' 段'
  const blade=id==='vesna' && /^Windborne Blade Lv\. ([123])/.exec(key)
  if (blade) title=blade[1]+' 阶翔风剑'+(key.includes('Spirit Blade')?' · 灵剑':'')+(key.includes('Final')?'终结':'')
  if (!title) return
  return key===ability ? title : title+(ability.endsWith('Conduct)')?' · 星超导':' · 星扩散')
}
