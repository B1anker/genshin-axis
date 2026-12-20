import {enablesStellarSwirl} from './mechanics.ts'
// Raw builds only contain IDs. Prepared teams already include the elements.
export const extraCharacters=['anastasya','danica','mitya','valeriy','vesna','lohen']
export const extraWeapons=['silverdawn','torrentsofspring']
// These also exist in the release catalog. Only routing changes.
export const calibratedCharacters=['alyosha','odette','vodyanitsa']
export const calibratedWeapons=['newbough']
export const extraSets=['empyreansojourn','epochaladvent']
export const recentCharacters=[...extraCharacters.slice(0,5),'vodyanitsa','odette','alyosha','sandrone','aethercryo','luminecryo','lohen']
export const aliases={
  anastasya:'冰神 冰之女皇 女皇 女帝 安娜斯塔夏 安娜丝塔西娅 tsaritsa anastasia',
  danica:'达尼卡 达妮卡 冬宫侍影',mitya:'米提亚 米蒂亚 米缇亚',vesna:'薇斯纳 维斯娜 薇斯娜',
  vodyanitsa:'沃雅妮莎 沃娅妮莎 沃雅妮萨 水妖',valeriy:'瓦列里 瓦列利',
  mavuika:'火神 玛薇卡',raidenshogun:'雷神 雷电将军',nahida:'草神',furina:'水神',
  zhongli:'岩神 钟离',venti:'风神 温迪'
}
export function usesExtension(team: any[],catalog?: any){
  return team.some(c=>extraCharacters.includes(c.id)||calibratedCharacters.includes(c.id)||
    extraWeapons.includes(c.weapon)||calibratedWeapons.includes(c.weapon)||c.sets?.some(s=>extraSets.includes(s))) ||
    (enablesStellarSwirl(team) && team.some(c=>
      (c.element??catalog?.characters.find(ch=>ch.id===c.id)?.element)==='anemo'))
}
