import { $,esc,fmt,elementNames,icon,avatar,modal,btn } from './ui.mjs'
import { coverage } from './mechanics.mjs'
import { gearImage } from './gear.mjs'
import { talentBonuses } from './talents.mjs'
import { bonusText,combatSkills } from './talent-editor.mjs'

const names={
  hp:'生命值',atk:'攻击力',def:'防御力','hp%':'生命值','atk%':'攻击力','def%':'防御力',
  base_hp:'基础生命',base_atk:'基础攻击',base_def:'基础防御',em:'元素精通',er:'元素充能效率',
  cr:'暴击率',cd:'暴击伤害',heal:'治疗加成','dmg%':'通用伤害加成','atkspd%':'攻击速度加成',
  'phys%':'物理伤害加成'
}
const damageKeys=['pyro','hydro','cryo','electro','anemo','geo','dendro'].map(e=>e+'%')
for(const key of damageKeys)names[key]=elementNames[key.slice(0,-1)]+'元素伤害加成'
const rate=k=>k.endsWith('%')||['er','cr','cd','heal'].includes(k)
const percent=v=>(v*100).toFixed(1)+'%'
const show=(k,v)=>rate(k)?percent(v):fmt(v)
const signed=(k,v)=>(v>0?'+':'')+(rate(k)?Number((v*100).toFixed(2))+'%':Number(v.toFixed(2)).toLocaleString('en-US'))
const damageKey=c=>c.element+'%'
const fullName=k=>k==='hp'?'生命值上限':names[k]

async function loadPanel(input,signal){
  const response=await fetch('/panel',{method:'POST',body:JSON.stringify(input),headers:{'Content-Type':'application/json'},signal})
  const data=await response.json()
  if(!response.ok)throw Error(data.error)
  return data
}

function grid(c,panel){
  const rows=[['hp','生命'],['atk','攻击'],['def','防御'],['em','精通'],
    ['cr','暴击'],['cd','暴伤'],['er','充能'],[damageKey(c),elementNames[c.element]+'伤']]
  return `<span class="stat-grid">${rows.map(([k,label])=>{
    const value=show(k,panel.stats[k])
    return `<span class="stat-pair" title="${fullName(k)} ${value}"><span>${label}</span><b>${value}</b></span>`
  }).join('')}</span>`
}

function sourceList(sources){
  return sources.map(({label,stats})=>{
    const chips=Object.entries(stats).map(([k,v])=>`<span>${names[k]} <b>${signed(k,v)}</b></span>`).join('')
    return `<div class="stat-source"><strong>${esc(label)}</strong><div>${chips}</div></div>`
  }).join('')
}

function openDetails(index,team,panels,db,edit){
  const members=team.map(b=>({...db.characters.find(c=>c.id===b.id),...b}))
  const c=members[index],p=panels[index]
  const s=p.stats
  const main=['hp','atk','def','em','cr','cd','er','heal']
  const weapon=db.weapons.find(w=>w.id===c.weapon)
  const sets=[...new Set(c.sets.filter(Boolean))].map(id=>db.sets.find(x=>x.id===id))
  const bonuses=talentBonuses(members,index)
  const skills=combatSkills(c)
  const warnings=coverage(members).warnings
  const fields=keys=>`<dl class="stat-fields">${keys.map(k=>{
    const base=s['base_'+k]
    const bonus=s[k]-base
    const parts=base==null?'':`<small>${fmt(base)} <i>${bonus>=0?'+':'−'} ${fmt(Math.abs(bonus))}</i></small>`
    return `<div><dt>${fullName(k)}</dt><dd>${show(k,s[k])}${parts}</dd></div>`
  }).join('')}</dl>`
  const talentTypes=['普通攻击','元素战技','元素爆发']
  modal(c.name+' · 初始面板',`
    <div class="panel-people">${members.map((m,i)=>`<button type="button" id="person${i}" class="${m.element}" aria-label="查看${esc(m.name)}初始面板" aria-pressed="${i===index}">${avatar(m)}<span>${esc(m.name.replace(' (','（').replace('元素)','）'))}</span></button>`).join('')}</div>
    <div class="stat-meta"><strong>Lv.${c.level} · ${c.cons} 命</strong>
      <span>${gearImage(weapon)} ${esc(weapon.name)} Lv.${c.weaponLevel} · 精炼 ${c.refine}</span>
      ${sets.length?sets.map(s=>`<span>${gearImage(s)} ${esc(s.name)} ×${c.sets[0]===c.sets[1]?4:2}</span>`).join(''):'无套装加成'}</div>
    <div class="stat-bases">
      <div class="flex"><h3>基础属性</h3><span class="hint end">基础值 <i>+ 加成</i></span></div>
      ${fields(main)}
      <div class="hp-current flex">当前生命值 <strong class="end">${fmt(p.currentHP)} / ${fmt(s.hp)}</strong> <span>${percent(p.currentHP/s.hp)}</span></div>
    </div>
    <div class="talent-levels ${c.element}">${talentTypes.map((label,i)=>`<div><img class="skill-icon" src="${esc(skills[i].image)}" title="${esc(skills[i].name)}" alt="">${label} <b>Lv.${p.levels[i]}</b>${bonuses[i].length?`<small>基础 ${c.talents[i]} · ${esc(bonusText(bonuses[i],members))}</small>`:''}</div>`).join('')}</div>
    <p class="hint">天赋等级含命座与队友加成。技能倍率在出招时结算。</p>
    <h3>伤害与攻速加成</h3>${fields([damageKey(c),...damageKeys.filter(k=>k!==damageKey(c)),'phys%','dmg%','atkspd%'])}
    <h3>开场属性来源</h3>
    <p class="hint">${esc(members[0].name)}在前台，尚未行动。攻击白值包含武器。下列加成已计入上方面板，需出招、命中或触发反应的效果另算。</p>
    ${warnings.map(w=>`<p class="hint error">${esc(w)}</p>`).join('')}
    ${sourceList(p.sources)}`,btn('toBuild',icon('edit',15)+'编辑配装','primary end'),'initial-detail')
  members.forEach((m,i)=>$('person'+i).onclick=()=>{if(i!==index)openDetails(i,team,panels,db,edit)})
  $('toBuild').onclick=()=>edit(index)
}

let pending
export function showPanels(input,db,edit){
  pending?.abort()
  const ctrl=pending=new AbortController()
  const team=[...input.team]
  const boxes=team.map((_,i)=>$('stats'+i))
  loadPanel(input,ctrl.signal).then(({characters})=>{
    if(ctrl.signal.aborted)return
    for(const [i,box] of boxes.entries()){
      const c=db.characters.find(c=>c.id===team[i].id)
      const p=characters[i]
      box.innerHTML=`<span class="stat-label">初始面板<span class="end">详情 ${icon('next',13)}</span></span>${grid(c,p)}`
      box.disabled=false
      box.onclick=()=>openDetails(i,team,characters,db,edit)
    }
  }).catch(e=>{
    if(ctrl.signal.aborted)return
    for(const box of boxes){
      box.innerHTML=`<span class="error">初始面板读取失败 · 重试</span><span class="hint">${esc(e.message)}</span>`
      box.disabled=false
      box.onclick=()=>showPanels(input,db,edit)
    }
  })
}

// Debounce unfinished inputs and never apply a late response to a new draft.
export function previewPanel(input,c,read,onStats){
  const i=input.team.findIndex(b=>b.id===c.id)
  const dialog=$('dialog'),body=dialog.querySelector('.modalbody')
  const preview=document.createElement('div')
  preview.className='stat-preview'
  preview.setAttribute('aria-label','配装后的初始面板')
  body.before(preview)
  let timer,request
  const stop=()=>{clearTimeout(timer);request?.abort()}
  const update=(delay=180)=>{
    stop()
    if(body.querySelector('.skill-fields input:invalid')){
      preview.innerHTML='<span class="hint">基础天赋等级可填 1 至 10。请在天赋栏核对加成后的等级。</span>'
      return
    }
    preview.innerHTML='<span class="hint">正在更新初始面板…</span>'
    timer=setTimeout(async()=>{
      if(!dialog.open||!preview.isConnected)return
      const ctrl=request=new AbortController()
      try {
        const team=input.team.map((b,j)=>j===i?read():b)
        const result=await loadPanel({...input,team},ctrl.signal)
        if(!ctrl.signal.aborted){
          preview.innerHTML='<strong>初始面板</strong>'+grid(c,result.characters[i])
          onStats?.(result.characters[i])
        }
      }catch(e){
        if(!ctrl.signal.aborted)preview.innerHTML=`<span class="hint error">初始面板 · ${esc(e.message)}</span>`
      }
    },delay)
  }
  body.addEventListener('input',()=>update())
  body.addEventListener('change',()=>update())
  dialog.addEventListener('close',stop,{once:true})
  update(0)
}
