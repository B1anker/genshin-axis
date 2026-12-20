import db from '../../public/catalog.json' with {type:'json'}
import {initial} from '../../public/settings.ts'
import {build} from '../../public/builds.ts'
import {prepare} from '../../lib/config.ts'
import {plans} from '../../lib/planner.ts'

const ice='anastasya odette mitya valeriy'
const anchor='danica odette mitya valeriy'
const wind='vesna vodyanitsa odette kaedeharakazuha'
const royal='vesna vodyanitsa odette anastasya'
const all='anastasya odette mitya danica'
const cases:[string,string,string,Record<string,any>?][]=[
  ['ice-field',ice,'anastasya'],
  ['ice-sub',ice,'mitya'],
  ['ice-sub-c6',ice,'mitya',{cons:{anastasya:6}}],
  ['danica-field',anchor,'danica'],
  ['danica-long',anchor,'danica',{seconds:120}],
  ['danica-c2',anchor,'danica',{cons:{danica:2}}],
  ['danica-guard',anchor,'mitya'],
  ['wind-1',wind,'vesna'],
  ['wind-3',wind,'vesna',{count:3}],
  ['wind-overlap',wind,'vesna',{count:2,spacing:6.6}],
  ['wind-split',wind,'vesna',{count:2,spacing:7}],
  ['wind-wide',wind,'vesna',{count:2,spacing:8.8}],
  ['royal-1',royal,'vesna'],
  ['royal-3',royal,'vesna',{count:3}],
  ['royal-split',royal,'vesna',{count:2,spacing:7}],
  ['mixed',all,'anastasya'],
  ['mixed-empty',all,'anastasya',{empty:true}]
]

// Create each policy once. A changed cooldown, aura or energy can change
// which branch runs. Do not run an optimizer separately for each engine.
export function scenario([key,ids,driver,{cons={},spacing=1.5,count=1,empty=false}={}]:[string,string,string,Record<string,any>?],duration=60){
  const input=initial(db)
  input.duration=duration
  input.empty=empty
  Object.assign(input.enemy,{count,spacing})
  input.team=ids.split(' ').map(id=>({
    ...build(db.characters.find(c=>c.id===id),db),
    cons:cons[id]??0
  }))
  const {team,base}=prepare(input)
  const plan=plans(team).find(p=>p.driver===driver && p.title==='集中爆发')
  return {key,ids,driver,cons,count,spacing,empty,duration,config:base+plan.script+'\n'}
}
export const scenarios=cases.map(c=>scenario(c,c[3]?.seconds))

