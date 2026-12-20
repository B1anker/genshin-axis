import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {
  GCSIM_VERSION as version,
  KQM_REVISION as revision,
  ensureGcsimSource,
  ensureKqmSource,
  getEngineCacheRoot,
} from './build-sources.ts'
import {spring} from './roster/spring.ts'
import {extraCharacters, extraWeapons, extraSets} from '../public/roster.ts'

const engineRoot = getEngineCacheRoot()
const {archive: gcsimArchive, sourceDir: releaseDir} = ensureGcsimSource(engineRoot)
const {sourceDir: forkDir} = ensureKqmSource(engineRoot)
const base = 'gcsim-'+version.slice(1)
const names = 'ui/packages/localization/src/locales/names.dm.json'
const read = (dir: string, rel: string) => readFileSync(join(dir, rel), 'utf8')
const releaseNamesPath = join(releaseDir, names)
const labels = {
  [releaseDir]: (existsSync(releaseNamesPath)
    ? JSON.parse(readFileSync(releaseNamesPath, 'utf8'))
    : JSON.parse(execFileSync('tar', ['-xOzf', gcsimArchive, base+'/'+names], {encoding: 'utf8'}))
  ).Chinese,
  [forkDir]: JSON.parse(read(forkDir, names)).Chinese
}
const attrs={Fire:'pyro',Water:'hydro',Ice:'cryo',Electric:'electro',Grass:'dendro',Rock:'geo',Wind:'anemo',Physical:'physical'}
const types={BOW:'bow',CATALYST:'catalyst',SWORD_ONE_HAND:'sword',CLAYMORE:'claymore',POLE:'polearm'}
function entries(type,root=releaseDir) {
  const zh=labels[root]
  const src=read(root,'pkg/catalog/'+type+'.dm.go')
  return src.split(/^\t(?:keys\.\w+|\d+): \{/m).slice(1).map(record=>{
    const id=/\bKey:\s+"(.+?)"/.exec(record)[1]
    const name=zh[type+'_names'][id]
    const weaponType=types[/WeaponType_WEAPON_(\w+)/.exec(record)?.[1]]
    if(!name || !/^[a-z0-9]+$/.test(id)) throw Error(id)
    switch(type){
      case 'character': {
        const element=attrs[/ElementType_(\w+)/.exec(record)[1]]
        const icon=/IconName:\s+"(.+?)"/.exec(record)[1]
        const rarity=record.includes('QUALITY_PURPLE')?4:5
        return root===releaseDir ? {id,name,weaponType,element,icon,rarity} : {id,name,weaponType,rarity,element,icon}
      }
      case 'weapon':return {id,name,weaponType,rarity:+/Rarity:\s+(\d)/.exec(record)[1]}
      case 'artifact':return {id,name}
      case 'monster':return {id,name,res:Object.fromEntries(Object.entries(attrs).map(([k,v])=>[v,Math.round(100*Number(record.match(new RegExp(k+'Resist:\\s+(-?[\\d.]+)'))?.[1]||0))]))}
    }
  })
}
// Preserve release order and append only the extensions enabled in the app.
function combined(type,ids,local=[]) {
  const original=entries(type)
  const added=entries(type,forkDir).concat(local).filter(x=>ids.includes(x.id))
  for(const id of ids) {
    if(original.some(x=>x.id===id) || !added.some(x=>x.id===id)) throw Error('请核对扩展目录 '+id)
  }
  return original.concat(added)
}
const catalog={
  characters:combined('character',extraCharacters),
  weapons:combined('weapon',extraWeapons,[spring]),
  sets:combined('artifact',extraSets),
  enemies:entries('monster').filter(x=>['hilichurl','ruinguard','ruinhunter','cryowhopperflower','electrowhopperflower','pyrowhopperflower','fatuiagentpyro','ruingrader','maguukenki','mitachurlwoodenshieldwall','ruindrakeearthguard','jadeplumeterrorshroom'].includes(x.id))
}
for(const [type,items] of Object.entries(catalog)) {
  if(!items.length || new Set(items.map(x=>x.id)).size!==items.length || items.some(x=>Object.values(x).includes(undefined))) {
    throw Error(type+' 目录缺失或存在重复记录')
  }
  console.log(type,items.length)
}
writeFileSync(new URL('../public/catalog.json', import.meta.url),JSON.stringify(catalog,null,2)+'\n')
