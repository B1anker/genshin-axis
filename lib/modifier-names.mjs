import catalog from '../public/catalog.json' with {type:'json'}

const names = list => new Map(list.map(item => [item.id, item.name]))
const weapons = names(catalog.weapons)
const sets = names(catalog.sets)
const elements = new Map(Object.entries({
  pyro:'火', hydro:'水', anemo:'风', electro:'雷', cryo:'冰', geo:'岩', dendro:'草'
}))

// gcsim v2.52.1 modifier keys often use a package abbreviation rather than
// the catalog ID. Match the piece count and the equipped set together.
const setAliases = new Map(Object.entries({
  epochal:'epochaladvent', empyrean:'empyreansojourn',
  archaic:'archaicpetra', aubade:'aubadeofmorningstarandmoon', bs:'blizzardstrayer',
  bloodstained:'bloodstainedchivalry', crimson:'crimsonwitchofflames', dm:'deepwoodmemories',
  desert:'desertpavilionchronicle', disenchantment:'disenchantmentindeepshadow',
  echoes:'echoesofanoffering', emblem:'emblemofseveredfate', deepgalleries:'finaleofthedeepgalleries',
  flower:'flowerofparadiselost', gd:'gildeddreams', glad:'gladiatorsfinale', troupe:'goldentroupe',
  hod:'heartofdepth', furnace:'heartofthefurnace', husk:'huskofopulentdreams',
  maiden:'maidenbeloved', skysunveiling:'nightoftheskysunveiling', mh:'marechausseehunter',
  nob:'noblesseoblige', scroll:'scrolloftheheroofcindercity',
  nighttimewhispers:'nighttimewhispersintheechoingwoods', nd:'nymphsdream', ohc:'oceanhuedclam',
  pf:'paleflame', sojourner:'resolutionofsojourner', shim:'shimenawasreminiscence',
  silkenmoon:'silkenmoonsserenade', sodp:'songofdayspast', tom:'tenacityofthemillelith',
  exile:'theexile', tf:'thunderingfury', verm:'vermillionhereafter', vv:'viridescentvenerer',
  vg:'vourukashasglow', wt:'wandererstroupe'
}))
const weaponAliases = new Map(Object.entries({
  alleyflash:'thealleyflash', aquamarine:'makhairaaquamarine', calamity:'calamityqueller',
  elegy:'elegyfortheend', eternalflow:'tomeoftheeternalflow', foliar:'lightoffoliarincision',
  freedom:'freedomsworn', goldenmelody:'forgedbythegoldenmelody', haran:'harangeppakufutsu',
  harbinger:'harbingerofdawn', heartstrings:'silvershowerheartstrings', homa:'staffofhoma',
  jadecutter:'primordialjadecutter', khajnisut:'keyofkhajnisut', maelstrom:'hymnofthemaelstrom',
  mistsplitter:'mistsplitterreforged', moonglow:'everlastingmoonglow', pines:'songofbrokenpines',
  redhornstonethrasher:'redhornstonethresher', reliquary:'reliquaryoftruth',
  scarletsands:'staffofthescarletsands', starsealed:'starsealededict',
  symphonist:'symphonistofscents', wolf:'wolfsgravestone', xiphos:'xiphosmoonlight'
}))
const characters = new Map(Object.entries({
  raiden:'raidenshogun', kokomi:'sangonomiyakokomi', ayato:'kamisatoayato', ayaka:'kamisatoayaka',
  kazuha:'kaedeharakazuha', yae:'yaemiko', mizuki:'yumemizukimizuki', kuki:'kukishinobu',
  itto:'aratakiitto', sara:'kujousara', heizou:'shikanoinheizou', chev:'chevreuse'
}))
const weaponId = key => {
  const stem = key.replace(/[- ]/g,'')
  return weaponAliases.get(stem) ?? stem
}
const traveler = id => id.replace(/^(aether|lumine)/,'traveler')

export function modifierName(key, member, team = [member]) {
  if (/^(?:[a-z]+-res|hydro-res-hpp|anemo-res-(?:stam|cd)|dendro-res-(?:50|30|20))$/.test(key)) {
    const element = elements.get(key.split('-')[0])
    if (element) return '双'+element+'共鸣'
  }
  if (key === 'traveler-story-quest-buffs') return '旅行者剧情加成'

  const artifact = /^([a-z-]+)-([24])pc$/.exec(key)
  if (artifact) {
    const stem = artifact[1].replaceAll('-','')
    const id = setAliases.get(stem) ?? stem
    const count = member.sets?.filter(set => set === id).length ?? 0
    return 2*count >= Number(artifact[2]) && sets.has(id) ? sets.get(id)+' · '+artifact[2]+'件套' : key
  }

  const talent = /^([a-z]+)-(a1|a4|c[1-6]|passive)(?:-|$)/.exec(key)
  if (talent) {
    const id = talent[1] === 'amc' ? 'traveleranemo' : characters.get(talent[1]) ?? talent[1]
    const source = team.find(c => traveler(c.id) === id || c.id === id)
    if (!source) return key
    const code = talent[2]
    const title = code === 'passive' ? '固有天赋' : code[0] === 'a' ? code[1]+'阶突破天赋' : code[1]+'命'
    return source.name+' · '+title
  }

  // A shared buff is keyed by the wielder, not the recipient.
  const shared = /^(xiphos|aquamarine|wanderingevenstar|a-thousand-floating-dreams-party)-([a-z]+)$/.exec(key)
  if (shared) {
    const id = weaponId(shared[1].replace(/-party$/,''))
    const source = team.find(c => c.id === shared[2] && c.weapon === id)
    if (source) return source.name+' · '+weapons.get(id)
  }
  const stem = key.replace(/-(?:atk-buff|atk|atkp|hp%?|hpp|em|cr|cd|crit|crit-rate|crit-dmg|bonus|ele-bonus|dmg|dmg-bonus|heal-bonus|def|def-boost|flat|er)$/,'')
  if (weapons.has(member.weapon) && (member.weapon === weaponId(stem) ||
      (key === 'royal' || key === 'lithic') && member.weapon.startsWith(key))) {
    return weapons.get(member.weapon)
  }
  return key
}
