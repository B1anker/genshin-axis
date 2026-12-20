import { lstatSync, readFileSync } from 'node:fs'
import base from '../public/catalog.json' with {type:'json'}

const data=new URL('../data/',import.meta.url)
const json=file=>JSON.parse(readFileSync(new URL(file,data),'utf8'))
const index=(file: string)=>new Map<string, any>(json(file).filter((x: any)=>x.inCatalog).map((x: any)=>[x.catalogId,x]))

// Build a presentation-only catalog once at startup. The simulator continues
// to validate against the original identifiers in public/catalog.json.
export function loadEquipment(){
  const images=new Map()
  function image(folder,icon){
    // Piece records can have an icon name but no downloaded file. Only expose
    // actual local PNGs referenced by the playable roster and its equipment.
    if(!icon?.name || !/^[A-Za-z0-9_-]+$/.test(icon.name))return ''
    const path='/icons/'+folder+'/'+icon.name+'.png'
    if(images.has(path))return path
    const file=new URL('.'+path,data)
    if(!lstatSync(file,{throwIfNoEntry:false})?.isFile())return ''
    images.set(path,file)
    return path
  }

  const characters=base.characters.map(c=>{
    const {yattaId,route,icon,skills,constellations}=json('characters/'+c.id+'.json')
    return {...c,yattaId,route,image:image('characters',icon),
      skills:skills.map(({kind,name,skillId,icon})=>({kind,name,skillId,image:image('skills',icon)})),
      constellations:constellations.map(({level,name,description,icon})=>({
        level,name,description,image:image('constellations',icon)
      }))}
  })
  const weaponData=index('weapons.json')
  const weapons=base.weapons.map(w=>{
    const {yattaId,route,icon,weaponTypeName,refinement,statsByLevel}=weaponData.get(w.id)
    const levels={}
    for(const [level,{atk,substat}] of Object.entries<any>(statsByLevel)){
      if(!/^\d+\+?$/.test(level))continue
      levels[level]={atk,substat:substat?{
        name:substat.name,displayValue:substat.displayValue,isPercent:substat.isPercent
      }:null}
    }
    return {...w,yattaId,route,image:image('weapons',icon),weaponTypeName,statsByLevel:levels,
      passive:refinement?.name??'',effects:refinement?.levels.map(l=>l.description)??[]}
  })
  const setData=index('artifacts.json')
  const sets=base.sets.map(s=>{
    const {yattaId,route,icon,rarities,bonuses,pieces}=setData.get(s.id)
    return {...s,yattaId,route,image:image('artifacts',icon),rarities,bonuses,
      pieces:pieces.map(({slot,slotName,name,icon})=>({
        slot,slotName,name,image:image('artifacts',icon)
      }))}
  })
  return {catalog:{...base,characters,weapons,sets},images}
}
