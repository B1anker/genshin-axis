export const elementNames = {
  electro: '雷',
  hydro: '水',
  pyro: '火',
  cryo: '冰',
  dendro: '草',
  anemo: '风',
  geo: '岩',
  physical: '物理',
}
export const attr = {
  atk: '攻击力',
  hp: '生命值',
  def: '防御力',
  'atk%': '攻击力 %',
  'hp%': '生命值 %',
  'def%': '防御力 %',
  cr: '暴击率 %',
  cd: '暴击伤害 %',
  er: '元素充能 %',
  em: '元素精通',
  heal: '治疗加成 %',
  'phys%': '物伤 %',
}
for (const [k, v] of Object.entries(elementNames)) attr[k + '%'] = v + '伤 %'
export const reactions = {
  electrocharged: '感电',
  overload: '超载',
  vaporize: '蒸发',
  melt: '融化',
  spread: '蔓激化',
  quicken: '原激化',
  aggravate: '超激化',
  superconduct: '超导',
  burning: '燃烧',
  freeze: '冻结',
  shatter: '碎冰',
  'freeze-extend': '延长冻结',
  bountifulcore: '丰穰之核',
  bloom: '绽放',
  burgeon: '烈绽放',
  hyperbloom: '超绽放',
  lunarcharged: '月感电',
  lunarbloom: '月绽放',
  lunarcrystallize: '月结晶',
  'stellar-swirl': '星扩散',
  'stellar-conduct': '星超导',
}
for (const k of ['electro', 'cryo', 'hydro', 'pyro']) {
  reactions['swirl-' + k] = elementNames[k] + '扩散'
  reactions['crystallize-' + k] = elementNames[k] + '结晶'
}
