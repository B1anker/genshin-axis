// All percentages are entered as displayed (46.6). The config writer converts
// them into fractions, and the engine supplies character, weapon and set stats.
const base = { 'hp%': 46.6, 'atk%': 46.6, 'def%': 58.3, em: 187 }
export const mainOptions = [
  { hp: 4780 },
  { atk: 311 },
  { ...base, er: 51.8 },
  {
    ...base,
    'pyro%': 46.6,
    'hydro%': 46.6,
    'anemo%': 46.6,
    'electro%': 46.6,
    'dendro%': 46.6,
    'cryo%': 46.6,
    'geo%': 46.6,
    'phys%': 58.3,
  },
  { ...base, cr: 31.1, cd: 62.2, heal: 35.9 },
]

// Five-star substat rolls at the two middle tiers, rounded after addition.
// https://keqingmains.com/misc/artifacts/
const rolls = {
  hp: [239, 268.88],
  'hp%': [4.66, 5.25],
  atk: [15.56, 17.51],
  'atk%': [4.66, 5.25],
  def: [18.52, 20.83],
  'def%': [5.83, 6.56],
  em: [18.65, 20.98],
  er: [5.18, 5.83],
  cr: [3.11, 3.5],
  cd: [6.22, 6.99],
}
export const subOptions = Object.keys(rolls)

export function aggregate(pieces) {
  const totals: Record<string, number> = {}
  for (const { main, value, subs } of pieces) {
    for (const [key, amount] of [[main, value], ...subs]) {
      if (key) totals[key] = (totals[key] ?? 0) + Number(amount)
    }
  }
  for (const key of Object.keys(totals)) totals[key] = +totals[key].toFixed(6)
  return totals
}

const atk = 'atk%',
  hp = 'hp%',
  def = 'def%',
  em = 'em',
  er = 'er'
const emblem = 'emblemofseveredfate',
  noble = 'noblesseoblige',
  troupe = 'goldentroupe'
const vv = 'viridescentvenerer',
  scroll = 'scrolloftheheroofcindercity'
const tenacity = 'tenacityofthemillelith',
  husk = 'huskofopulentdreams'
const deepwood = 'deepwoodmemories',
  gilded = 'gildeddreams',
  hunter = 'marechausseehunter'
const codex = 'obsidiancodex',
  crimson = 'crimsonwitchofflames',
  clam = 'oceanhuedclam'
const night = 'nightoftheskysunveiling',
  moon = 'silkenmoonsserenade'
const aubade = 'aubadeofmorningstarandmoon',
  winds = 'adaycarvedfromrisingwinds'
const physical = 'phys%',
  healing = 'heal',
  cd = 'cd'

// Starting points for comparisons, not a claim that every team shares one best
// build. Omitted fields mean ATK sands, elemental goblet and crit rate circlet.
const examples = {
  anastasya: ['silverdawn', 'epochaladvent', atk, atk, cd],
  danica: ['torrentsofspring', 'heartofthefurnace', atk, atk, cd],
  lohen: ['primordialjadewingedspear', 'blizzardstrayer', atk, null, cd],
  mitya: ['starsealededict', gilded, em, em, cd, em],
  valeriy: ['favoniussword', noble, er, atk],
  vesna: ['beyondthechrysalis', 'scarletproof', atk, atk, cd],
  traveleranemo: ['ironsting', vv, em, em, em],
  travelercryo: ['favoniussword', noble, er, atk],
  travelerdendro: ['favoniussword', deepwood, er],
  travelerelectro: ['sacrificialsword', emblem, er],
  travelergeo: ['amenomakageuchi', noble],
  travelerhydro: ['favoniussword', emblem, er],
  travelerpyro: ['favoniussword', scroll, er],
  aino: ['favoniusgreatsword', moon, er, em],
  albedo: ['cinnabarspindle', troupe, def],
  alhaitham: ['lightoffoliarincision', gilded, em],
  aloy: ['thestringless', noble],
  alyosha: ['favoniuslance', 'heartofthefurnace', er, atk],
  amber: ['elegyfortheend', noble, er],
  aratakiitto: ['redhornstonethresher', husk, def],
  arlecchino: ['crimsonmoonssemblance', 'fragmentofharmonicwhimsy', atk, null, cd],
  baizhu: ['prototypeamber', deepwood, er, hp, hp],
  barbara: ['thrillingtalesofdragonslayers', clam, hp, hp, healing],
  beidou: ['serpentspine', emblem, er, null, cd],
  bennett: ['skywardblade', noble, er],
  candace: ['favoniuslance', noble, er, hp],
  charlotte: ['favoniuscodex', noble, er, atk, healing],
  chasca: ['astralvulturescrimsonplumage', codex, atk, atk, cd],
  chevreuse: ['dialoguesofthedesertsages', 'songofdayspast', hp, hp, hp],
  chiori: ['urakumisugiri', troupe, def],
  chongyun: ['luxurioussealord', noble],
  citlali: ['sacrificialfragments', scroll, em, em, em],
  clorinde: ['absolution', 'fragmentofharmonicwhimsy', atk, null, cd],
  collei: ['favoniuswarbow', deepwood, er],
  columbina: ['prototypeamber', moon, er, hp, cd],
  cyno: ['staffofthescarletsands', 'thunderingfury', em, null, cd],
  dahlia: ['favoniussword', noble, er, hp],
  dehya: ['favoniusgreatsword', tenacity, hp, hp],
  diluc: ['wolfsgravestone', crimson, em],
  diona: ['sacrificialbow', noble, hp, hp, healing],
  dori: ['favoniusgreatsword', noble, er, hp],
  durin: ['favoniussword', winds, atk, atk],
  emilie: ['lumidouceelegy', 'unfinishedreverie', atk, null, cd],
  escoffier: ['symphonistofscents', troupe],
  eula: ['songofbrokenpines', 'paleflame', atk, physical],
  faruzan: ['favoniuswarbow', noble, er],
  fischl: ['thestringless', troupe],
  flins: ['bloodsoakedruins', night, atk, atk, cd],
  freminet: ['prototypearchaic', 'paleflame', atk, physical],
  furina: ['fleuvecendreferryman', troupe, hp, hp, cd],
  gaming: ['rainslasher', hunter, atk, null, cd],
  ganyu: ['amosbow', 'wandererstroupe', em],
  gorou: ['favoniuswarbow', noble, er, def],
  hutao: ['staffofhoma', crimson, em, null, 'cr', hp],
  iansan: ['favoniuslance', scroll, er, atk, atk],
  ifa: ['sacrificialfragments', vv, em, em, em],
  illuga: ['kitaincrossspear', moon, er, em, em],
  ineffa: ['fracturedhalo', aubade, atk, atk],
  jahoda: ['favoniuswarbow', vv, er, atk, healing],
  jean: ['amenomakageuchi', vv, er, atk, healing],
  kaedeharakazuha: ['xiphosmoonlight', vv, em, em, em],
  kaeya: ['favoniussword', emblem],
  kamisatoayaka: ['mistsplitterreforged', 'blizzardstrayer', atk, null, cd],
  kamisatoayato: ['harangeppakufutsu', 'heartofdepth', atk, null, cd],
  kaveh: ['mailedflower', 'flowerofparadiselost', er, em, em],
  keqing: ['lionsroar', 'thunderingfury'],
  kinich: ['earthshaker', codex, atk, null, cd],
  kirara: ['thedockhandsassistant', deepwood, hp, hp, hp],
  klee: ['thewidsith', winds],
  kujousara: ['fadingtwilight', emblem, er],
  kukishinobu: ['ironsting', 'flowerofparadiselost', em, em, em, hp],
  lanyan: ['thrillingtalesofdragonslayers', vv, atk, atk, atk],
  lauma: ['etherlightspindlelute', deepwood, em, em, em],
  layla: ['thedockhandsassistant', tenacity, hp, hp, hp],
  linnea: ['favoniuswarbow', aubade, def, def],
  lisa: ['favoniuscodex', noble, er],
  lynette: ['favoniussword', vv, er],
  lyney: ['thefirstgreatmagic', hunter, atk, null, cd],
  mavuika: ['athousandblazingsuns', codex, em, null, cd],
  mika: ['favoniuslance', noble, er, hp],
  mona: ['thrillingtalesofdragonslayers', noble, er],
  mualani: ['ringofyaxche', codex, hp, null, cd],
  nahida: ['sacrificialfragments', deepwood, em, em, 'cr', em],
  navia: ['verdict', 'nighttimewhispersintheechoingwoods', atk, null, cd],
  neuvillette: ['tomeoftheeternalflow', hunter, hp, null, cd],
  nicole: ['oathsworneye', 'celestialgift', atk, atk, atk],
  nilou: ['keyofkhajnisut', [tenacity, 'vourukashasglow'], hp, hp, hp],
  ningguang: ['thewidsith', ['archaicpetra', 'gladiatorsfinale']],
  noelle: ['whiteblind', husk, def],
  odette: ['favoniussword', 'heartofthefurnace', er, atk],
  ororon: ['favoniuswarbow', scroll],
  prune: ['oathsworneye', vv, atk, atk, atk],
  qiqi: ['sacrificialsword', clam, atk, atk, healing],
  raidenshogun: ['engulfinglightning', emblem, er],
  razor: ['prototypearchaic', 'paleflame', atk, physical],
  rosaria: ['favoniuslance', noble],
  sandrone: ['wolfsgravestone', 'disenchantmentindeepshadow', atk, atk, cd],
  sangonomiyakokomi: ['prototypeamber', clam, hp, 'hydro%', healing],
  sayu: ['favoniusgreatsword', vv, er, em, em],
  sethos: ['slingshot', 'wandererstroupe', em, null, cd],
  shenhe: ['calamityqueller', noble, er, atk, atk],
  shikanoinheizou: ['thewidsith', vv],
  sigewinne: ['recurvebow', 'songofdayspast', hp, hp, hp],
  skirk: ['azurelight', 'finaleofthedeepgalleries', atk, null, cd],
  sucrose: ['sacrificialfragments', vv, em, em, em],
  tartaglia: ['polarstar', 'nymphsdream', atk, null, cd],
  thoma: ['kitaincrossspear', 'flowerofparadiselost', er, em, em, hp],
  tighnari: ['hunterspath', 'wandererstroupe', em, null, cd],
  varesa: ['vividnotions', 'longnightsoath'],
  varka: ['gestofthemightywolf', winds, atk, atk, cd],
  venti: ['thestringless', vv, em, em, em],
  vodyanitsa: ['prototypeamber', 'songofdayspast', hp, hp, healing],
  wanderer: ['thewidsith', 'desertpavilionchronicle'],
  wriothesley: ['cashflowsupervision', hunter, atk, null, cd],
  xiangling: ['thecatch', emblem, atk, null, 'cr', em],
  xianyun: ['oathsworneye', vv, er, atk, atk],
  xiao: ['primordialjadewingedspear', 'vermillionhereafter', atk, null, cd],
  xilonen: ['favoniussword', scroll, def, def, healing],
  xingqiu: ['sacrificialsword', emblem],
  xinyan: ['prototypearchaic', 'paleflame', atk, physical],
  yaemiko: ['kagurasverity', troupe],
  yanfei: ['thewidsith', crimson],
  yaoyao: ['favoniuslance', deepwood, hp, hp, healing],
  yelan: ['favoniuswarbow', emblem, hp],
  yoimiya: ['rust', 'shimenawasreminiscence'],
  yumemizukimizuki: ['sacrificialfragments', vv, em, em, em],
  yunjin: ['favoniuslance', husk, er, def, def],
  zhongli: ['blacktassel', tenacity, hp, hp, hp],
  zibai: ['fluteofezpitzal', night, def, def, cd],
}

const templateKey = (id: string) => id.replace(/^(aether|lumine)/, 'traveler')

// The default four-piece build comes first. These are other ways to play
// the character, including full sets for characters whose default is 2 + 2.
const epochal = 'epochaladvent',
  empyrean = 'empyreansojourn',
  shadow = 'disenchantmentindeepshadow'
const blizzard = 'blizzardstrayer',
  gladiator = 'gladiatorsfinale',
  echoes = 'echoesofanoffering'
const flower = 'flowerofparadiselost',
  song = 'songofdayspast',
  instructor = 'instructor'
const petra = 'archaicpetra',
  whispers = 'nighttimewhispersintheechoingwoods'
const alternatives: Record<string, string[]> = {
  anastasya: [shadow, 'heartofthefurnace'],
  danica: [shadow, tenacity],
  lohen: [epochal, winds],
  mitya: [shadow],
  valeriy: [emblem],
  vesna: [vv],
  traveleranemo: [gilded],
  travelercryo: ['heartofthefurnace', shadow],
  travelerdendro: [noble],
  travelerelectro: [noble],
  travelergeo: [petra],
  travelerhydro: [empyrean],
  travelerpyro: [codex],
  aino: [deepwood, noble],
  albedo: [husk],
  alhaitham: [deepwood],
  aloy: [blizzard],
  alyosha: [noble],
  amber: [instructor],
  aratakiitto: ['retracingbolide'],
  arlecchino: [gladiator],
  baizhu: [clam, song],
  barbara: ['maidenbeloved'],
  beidou: [empyrean],
  bennett: [instructor],
  candace: [emblem],
  charlotte: [song, clam],
  chasca: [hunter],
  chevreuse: [noble],
  chiori: [husk],
  chongyun: [emblem, empyrean],
  citlali: [tenacity, instructor],
  clorinde: ['thunderingfury', gladiator],
  collei: [noble],
  columbina: [aubade],
  cyno: [gilded],
  dahlia: [instructor],
  dehya: ['vourukashasglow', emblem],
  diluc: [gilded],
  diona: [instructor],
  dori: [clam],
  durin: [empyrean, noble],
  emilie: [deepwood],
  escoffier: [tenacity, empyrean],
  eula: [shadow],
  faruzan: [tenacity],
  fischl: [winds, gilded],
  flins: [gilded],
  freminet: [shadow],
  furina: [tenacity, empyrean],
  gaming: [crimson, 'longnightsoath'],
  ganyu: [blizzard, epochal],
  gorou: ['theexile'],
  hutao: ['shimenawasreminiscence', gilded],
  iansan: [noble],
  ifa: [scroll],
  illuga: [instructor],
  ineffa: [moon, gilded],
  jahoda: [moon, song],
  jean: [noble],
  kaedeharakazuha: [instructor],
  kaeya: [blizzard, empyrean],
  kamisatoayaka: [epochal, emblem],
  kamisatoayato: [gladiator, echoes],
  kaveh: [deepwood, gilded],
  keqing: [gilded],
  kinich: ['unfinishedreverie'],
  kirara: [noble, instructor],
  klee: [crimson],
  kujousara: [noble],
  kukishinobu: [gilded, tenacity],
  lanyan: [noble],
  lauma: [moon, aubade],
  layla: [noble],
  linnea: [moon, husk],
  lisa: [emblem],
  lynette: [noble],
  lyney: ['lavawalker'],
  mavuika: [scroll, crimson],
  mika: [song, clam],
  mona: [tenacity, emblem],
  mualani: ['heartofdepth'],
  nahida: [gilded, troupe],
  navia: [troupe],
  neuvillette: ['heartofdepth'],
  nicole: [noble],
  nilou: [flower, gilded],
  ningguang: [whispers, noble],
  noelle: [hunter],
  odette: [epochal, noble],
  ororon: [noble],
  prune: ['celestialgift'],
  qiqi: [tenacity],
  raidenshogun: [empyrean, gilded],
  razor: [gladiator, winds],
  rosaria: [emblem, blizzard],
  sandrone: [epochal],
  sangonomiyakokomi: [tenacity, flower],
  sayu: [noble],
  sethos: [gilded],
  shenhe: [emblem],
  shikanoinheizou: [gilded],
  sigewinne: [clam],
  skirk: [hunter, blizzard],
  sucrose: [instructor],
  tartaglia: ['heartofdepth'],
  thoma: [gilded, noble],
  tighnari: [gilded, deepwood],
  varesa: [codex],
  varka: [gladiator],
  venti: [winds],
  vodyanitsa: [clam],
  wanderer: ['shimenawasreminiscence'],
  wriothesley: [blizzard, epochal],
  xiangling: [crimson, empyrean],
  xianyun: [song],
  xiao: [hunter, 'longnightsoath'],
  xilonen: [petra, song],
  xingqiu: [empyrean, noble],
  xinyan: [noble],
  yaemiko: [gilded, empyrean],
  yanfei: ['wandererstroupe'],
  yaoyao: [tenacity],
  yelan: [empyrean],
  yoimiya: [echoes, crimson],
  yumemizukimizuki: [gilded],
  yunjin: [noble],
  zhongli: [petra, deepwood],
  zibai: [husk],
}

// Match two-piece bonuses to the template's main stats, even when its
// four-piece bonus would be inactive. Include pairs for stacking one stat.
const pairsByStat: Record<string, string[]> = {
  [atk]: [gladiator, 'shimenawasreminiscence'],
  [hp]: [tenacity, 'vourukashasglow'],
  [def]: [husk, 'defenderswill'],
  [em]: [gilded, 'wandererstroupe'],
  [er]: [emblem, empyrean],
  [healing]: [clam, song],
  [physical]: ['paleflame', 'bloodstainedchivalry'],
  'pyro%': [crimson],
  'hydro%': ['heartofdepth'],
  'cryo%': [blizzard],
  'geo%': [petra],
  'electro%': ['thunderingfury'],
  'dendro%': [deepwood],
  'anemo%': [vv],
}

export function recommendedSets({ id, element }, count: number, team: { id: string; sets: string[] }[] = []): string[] {
  const key = templateKey(id)
  const template = examples[key]
  if (!template) return []
  const [, set, sands = atk, cup, crown, focus] = template
  if (count === 2) {
    if (Array.isArray(set)) return [...set]
    const stats = [sands, cup ?? element + '%', crown, focus]
    const pairs = stats.map((stat) => pairsByStat[stat]).filter(Boolean)
    const choices = [set, ...pairs.map((ids) => ids[0]), ...pairs.flat()]
    return [...new Set<string>(choices)].slice(0, 4)
  }
  const other = alternatives[key] ?? []
  // Match the double Cryo / double Electro preset when a teammate already
  // provides the non-stacking Heart of the Furnace party bonus.
  if (id === 'danica' && team.some((c) => c.id !== id && c.sets[0] === set && c.sets[1] === set)) {
    return [...other]
  }
  return Array.isArray(set) ? [...other] : [set, ...other]
}

// Five +20 pieces with 8 or 9 rolls each, counted including the initial lines.
const distributions = [
  [3, 3, 1, 2],
  [2, 3, 2, 1],
  [2, 2, 2, 2],
  [3, 2, 1, 2],
  [3, 2, 2, 1],
]
// These builds exceed 100% CR when their own four-piece effect is up, even
// with a CD circlet. Trade three CR rolls for CD within the same roll budget.
const highRate = new Set(['chasca', 'mualani', 'wriothesley'])

function piece(main, slot, priorities, cup, preferCD) {
  const keys = [...new Set([...priorities, em, atk, hp, 'def'])].filter((key) => key !== main)
  // A mixed roll on the feather and sands keeps the presets below perfect gear.
  if (slot === 1 && !keys.slice(0, 3).includes('def')) keys[3] = 'def'
  if (slot === 2 && !keys.slice(0, 4).includes('atk')) {
    // ER sands keep the ATK% rolls displaced by an ATK% goblet.
    keys[main === er && cup === atk && keys[2] === atk ? 3 : 2] = 'atk'
  }
  const counts = [...distributions[slot]]
  if (preferCD && keys[0] === 'cr' && keys[1] === cd && slot !== 2) {
    counts[0]--
    counts[1]++
  }
  const subs = counts.map((count, i) => {
    const key = keys[i]
    let sum = 0
    for (let j = 0; j < count; j++) sum += rolls[key][(slot + i + j) % 2]
    return [key, +sum.toFixed(['atk', 'def', 'hp', em].includes(key) ? 0 : 1)]
  })
  return { main, value: mainOptions[slot][main], subs }
}

export function build({ id, element, weaponType }, catalog) {
  const key = templateKey(id)
  const [weapon, set, sands = atk, cup, crown = 'cr', focus] = examples[key]
  const gear = catalog.weapons.find((item) => item.id === weapon && item.weaponType === weaponType)
  if (!gear) throw new Error('武器与角色不匹配 ' + id + ' / ' + weapon)
  const scale = focus ?? [hp, def].find((stat) => sands === stat || cup === stat) ?? atk
  let priorities = crown === cd ? ['cr', cd, er, scale] : [cd, 'cr', er, scale]
  if (crown === em) priorities = [em, er, scale, 'cr', hp]
  if ([hp, def, atk, healing].includes(crown)) priorities = [scale, er, scale.slice(0, -1), 'cr', em]
  if (id === 'mavuika' || id === 'skirk') priorities = ['cr', cd, atk, 'atk', em]
  if (id === 'sangonomiyakokomi') priorities = [hp, er, 'hp', em, atk]
  const mains = ['hp', 'atk', sands, cup ?? element + '%', crown]
  return {
    id,
    level: 90,
    cons: 0,
    talents: [9, 9, 9],
    weapon,
    weaponLevel: 90,
    refine: gear.rarity === 5 ? 1 : 5,
    sets: Array.isArray(set) ? [...set] : [set, set],
    pieces: mains.map((main, slot) => piece(main, slot, priorities, cup, highRate.has(id))),
  }
}
