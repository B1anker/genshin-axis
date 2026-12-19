import { $,esc,icon,dec,attr,options,elementNames,modal,btn,avatar } from './ui.mjs'
import { aggregate,build,mainOptions,subOptions } from './builds.mjs'
import { switches,enablesStellarConduct } from './mechanics.mjs'
import { aliases,recentCharacters } from './roster.mjs'
import { previewPanel } from './panel.mjs'
import { setEditor } from './sets.mjs'
import { startFlags,startSettings } from './settings.mjs'
import {gearButton,pickGear,slotIcon,maxRefine,weaponInfo} from './gear.mjs'
import {bindTalents,talentFields} from './talent-editor.mjs'

const field=(label,html)=>`<label><span>${label}</span>${html}</label>`
const select=(id,values,value)=>`<select id="${id}">${options(values,value)}</select>`
const num=(id,v,min,max,step=1)=>`<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step}" required>`
const val=id=>$(id).valueAsNumber
const apply=()=>btn('cancel','取消','border end')+btn('apply','应用设置','primary')
const valid=()=>[...$('dialog').querySelectorAll('input, select[required]')].every(el=>el.reportValidity())
const finish=fn=>{
  $('cancel').onclick=()=>$('dialog').close()
  $('apply').onclick=()=>{
    if(!valid()||fn()===false) return
    $('dialog').close()
  }
}
const mapNames=arr=>Object.fromEntries(arr.map(c=>[c.id,c.name]))
export function picker(team,i,db,change){
  modal('替换队员',`<input id="query" type="search" placeholder="搜索角色名、英文名或别称（如冰神）" aria-label="搜索角色名、英文名或别称">
    <div class="filters flex"></div><div id="grid"></div>`,'','picker')
  const group=id=>/^(aether|lumine)/.test(id)?'traveler':id
  const used=team.map((b,j)=>j===i?'':group(b.id))
  const filters=$('dialog').querySelector('.filters')
  filters.innerHTML=Object.entries({'':'全部',recent:'新角色',...elementNames}).filter(([k])=>k!=='physical').map(([k,n])=>`<button class="${k}" data-ele="${k}" aria-pressed="${!k}">${n}</button>`).join('')
  let filter=''
  function render() {
    const q=$('query').value.toLowerCase().replace(/\s+/g,'')
    const list=db.characters.filter(c=>{
      if(filter==='recent' ? !recentCharacters.includes(c.id) : filter && c.element!==filter)return false
      return c.name.replaceAll(' ','').includes(q)||c.id.includes(q)||aliases[c.id]?.includes(q)
    })
    if(filter==='recent')list.sort((a,b)=>recentCharacters.indexOf(a.id)-recentCharacters.indexOf(b.id))
    $('grid').innerHTML=list.map(c=>`<button class="person ${team[i].id===c.id?'current':''}" aria-label="${esc(c.name)}" data-id="${c.id}" ${used.includes(group(c.id))?'disabled':''}>${avatar(c)}<span>${esc(c.name)}</span></button>`).join('')||'<p>未找到角色</p>'
    $('grid').scrollTop=0
  }
  filters.onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    filters.querySelector('[aria-pressed=true]').setAttribute('aria-pressed','false')
    b.setAttribute('aria-pressed','true')
    filter=b.dataset.ele
    render()
  }
  $('query').focus()
  $('query').oninput=render
  $('grid').onclick=e=>{
    const id=e.target.closest('button')?.dataset.id
    if(!id)return
    $('dialog').close()
    if(id!==team[i].id)change(build(db.characters.find(c=>c.id===id),db))
  }
  render()
}

export function edit(b,db,change,state) {
  const c=db.characters.find(c=>c.id===b.id)
  const weapons=db.weapons.filter(w=>c.weaponType===w.weaponType)
  let equipped=weapons.find(w=>w.id===b.weapon)
  const subs=Object.fromEntries(subOptions.map(k=>[k,attr[k]]))
  const names=['生之花','死之羽','时之沙','空之杯','理之冠']
  const unlocks=Object.entries(switches(c.id))
  const gearRow=b.pieces.map((p,i)=>{
    const mains=Object.fromEntries(Object.keys(mainOptions[i]).map(k=>[k,attr[k]]))
    return `<div class="piece"><strong>${slotIcon(i)}${names[i]}</strong><div class="mainpair">${select('m'+i,mains,p.main)}${num('v'+i,p.value,0,mainOptions[i][p.main],'any')}</div>
      ${p.subs.map(([k,n],j)=>`<div>${select('s'+i+j,subs,k)}${num('n'+i+j,n,0,2000,'any')}</div>`).join('')}</div>`
  }).join('')
  modal(c.name+' · 角色配置',`
    ${talentFields(c,b,num)}
    <p class="hint">天赋填基础等级（1–10），命座和队友加成自动计入。突破节点按已突破处理。</p>
    ${unlocks.length?`<div class="unlocks flex">${unlocks.map(([k,label])=>`<label class="flex"><input type="checkbox" id="flag-${k}" ${b.unlocks?.[k]===false?'':'checked'}>${label}</label>`).join('')}</div>`:''}
    <div class="fields weapon"><button type="button" class="gear-button" id="weapon" aria-haspopup="dialog"></button>
      ${field('武器等级',num('wl',b.weaponLevel,1,90))}${field('精炼',num('r',b.refine,1,5))}</div>
    <details id="weapon-effect"><summary></summary><p></p></details>
    <section id="loadout-sets" aria-label="圣遗物套装"></section>
    <p class="hint">套装加成由引擎计算，无需填入词条。百分比按面板显示值填写，例如 46.6。未使用的副词条填 0。切换主词条后，相同的副词条会清零。</p>
    <div class="pieces">${gearRow}</div><div id="totals"></div><div class="error" id="editError" role="alert"></div>`,
    btn('reset','恢复示例')+apply(),'loadout '+c.element)
  $('dialog').querySelector('.modalhead').insertAdjacentHTML('afterbegin',avatar(c))
  bindTalents(c,state.team.map(m=>({...db.characters.find(c=>c.id===m.id),...m})))
  const sets=setEditor($('loadout-sets'),b.sets,db.sets)
  names.forEach((name,i)=>{
    for (const [prefix,label] of [['m','主词条类型'],['v','主词条数值']]) $(prefix+i).ariaLabel=name+label
    for(let j=0;j<4;j++) {
      $('s'+i+j).ariaLabel=name+'副词条'+(j+1)+'类型'
      $('n'+i+j).ariaLabel=name+'副词条'+(j+1)+'数值'
    }
  })
  function read() {
    return b.pieces.map((p,i)=>({main:$('m'+i).value,value:val('v'+i),subs:p.subs.map((s,j)=>[$('s'+i+j).value,val('n'+i+j)])}))
  }
  function recalc() {
    const all=aggregate(read())
    $('totals').innerHTML='<strong>词条合计</strong>'+Object.entries(all).filter(([,v])=>v>0).map(([k,v])=>`<span>${attr[k].replace(' %','')} <b>+${dec(v)}${attr[k].endsWith('%')?'%':''}</b></span>`).join('')
    $('editError').textContent=''
  }
  function passive() {
    const rank=val('r')
    const info=$('weapon-effect')
    info.hidden=!equipped.passive
    info.querySelector('summary').textContent=equipped.passive+' · 精炼 '+(rank||1)+' 阶'
    info.querySelector('p').textContent=equipped.effects[rank-1]??''
  }
  function weapon() {
    const {stat,level}=weaponInfo(equipped)
    $('weapon').innerHTML=gearButton(equipped,[equipped.weaponTypeName,stat].filter(Boolean).join(' · '))
    $('weapon').ariaLabel='选择武器 '+equipped.name
    $('wl').max=level
    if(val('wl')>level)$('wl').value=level
    const limit=maxRefine(equipped)
    $('r').max=limit
    $('r').disabled=limit===1
    if(limit===1||val('r')>limit)$('r').value=limit
    passive()
  }
  $('r').oninput=passive
  $('weapon').onclick=()=>pickGear({items:weapons,selected:equipped.id,refine:$('r').validity.valid?val('r'):1,
    choose(item,rank){
      equipped=item
      $('r').value=rank
      weapon()
      $('weapon').dispatchEvent(new Event('change',{bubbles:true}))
    }
  })
  weapon()
  for (let i=0;i<5;i++) {
    $('m'+i).onchange=e=>{
      const key=e.target.value
      $('v'+i).max=$('v'+i).value=mainOptions[i][key]
      // Never silently transfer a crit or flat roll to a different stat.
      for(let j=0;j<4;j++) if($('s'+i+j).value===key) $('n'+i+j).value=0
      recalc()
    }
  }
  $('dialog').querySelector('.pieces').oninput=recalc
  recalc()
  function draft(pieces=read()){
    return {id:b.id,level:val('level'),cons:val('cons'),talents:b.talents.map((_,i)=>val('talent'+i)),hp:val('hp'),
      unlocks:Object.fromEntries(unlocks.map(([k])=>[k,$('flag-'+k).checked])),
      weapon:equipped.id,weaponLevel:val('wl'),refine:val('r'),sets:sets.read(),pieces}
  }
  previewPanel(state,c,draft,sets.onStats)
  $('reset').onclick=()=>edit(build(c,db),db,change,state)
  finish(()=>{
    if(!sets.valid())return false
    const pieces=read()
    for(const [i,p] of pieces.entries()) {
      const used=new Set([p.main])
      for (const [k,v] of p.subs) {
        if(!v)continue
        if(used.has(k) || v>(k==='hp'?2000:['em','def','atk'].includes(k)?150:50)) {
          $('editError').textContent=names[i]+'的「'+attr[k]+'」重复或数值超出范围，请调整。'
          return false
        }
        used.add(k)
      }
    }
    change(draft(pieces))
  })
}

export function battle(s,db,change) {
  const e=s.enemy
  const starts=startFlags(s)
  const startMode=starts.every(Boolean)?'empty':starts.some(Boolean)?'mixed':'full'
  const drivers=mapNames(s.team.map(b=>db.characters.find(c=>c.id===b.id)))
  const keys=Object.keys(elementNames)
  const enemy=db.enemies.find(m=>m.id===e.preset && keys.every(k=>m.res[k]===e.res[k]))
  modal('战斗设置',`<div class="fields two">
    ${field('站场策略',select('driver',{'':'自动比较四人站场',...drivers},s.driver))}
    ${field('每套手法模拟次数',select('iterations',{16:'16 次 · 快速',48:'48 次 · 标准',128:'128 次 · 精细'},s.iterations))}
    ${field('搜索范围',select('depth',{quick:'自动优化 · 反应与循环',deep:'深度优化 · 全部队友顺序'},s.deep?'deep':'quick'))}
    <p class="hint">两种模式都保留当前配装和充能效率，按元素附着、反应归属和 Q 就绪时机调整手法。深度优化会遍历队友的六种顺序，额外比较连段长短和技能取舍。</p>
    ${field('战斗时长（20 – 120 秒）',num('duration',s.duration,20,120))}
    ${field('切人延迟（60 帧 = 1 秒）',num('delay',s.delay,1,60))}
    ${field('微粒飞行帧数（1–180）',num('particleDelay',s.particleDelay??100,1,180))}
    ${field('起始能量',select('energy',{full:'满能量',empty:'从零开始',mixed:'逐人设置'},startMode))}
    ${field('每造成多少伤害掉 1 颗无色微粒',num('particles',e.particles,0,5000000))}
    </div>
    ${enablesStellarConduct(s.team)?`<div class="fields two">
      ${field('极星辉域结算周期（毫秒）',num('polestarMs',s.polestarMs??4000,3800,4000))}
      <p class="hint">默认 4000。复现录像时，可用多次图标变层的时间差除以经过的周期数，填入实测值。只调整结算节拍，不改变附着次数、技能冷却和增益时长。</p>
    </div>`:''}
    <div class="fields two" id="individualStart" ${startMode==='mixed'?'':'hidden'}>
      ${s.team.map((b,i)=>field(drivers[b.id]+(b.id==='mavuika'?' · 战意':b.id==='skirk'?' · 蛇之狡谋':''),select('start'+i,{full:'满资源',empty:'从零开始'},starts[i]?'empty':'full'))).join('')}
    </div>
    <p class="hint">微粒默认飞行 100 帧，按 60 帧每秒估算。影响采用角色飞行时间的技能、西风和双雷共鸣。接球时按前后台和当时的充能效率结算。敌人掉球与部分技能有独立延迟。</p>
    <p class="hint">玛薇卡使用战意，丝柯克使用蛇之狡谋。技能、装备直接回能按来源结算，不再乘受益者的充能效率。</p>
    <h3>敌人属性</h3>
    <div class="fields two">
    ${field('基础抗性模板',select('enemy',{'custom':'自定义','default':'标准训练靶',...mapNames(db.enemies)},enemy?.id??(keys.every(k=>e.res[k]===10)?'default':'custom')))}
    ${field('目标数量',select('count',{1:'单体',2:'双目标',3:'三目标'},e.count))}
    ${field('敌人等级',num('enemyLvl',e.level,1,200))}
    ${field('冻结',select('freeze',{y:'可以冻结',n:'免疫冻结'},e.immune?'n':'y'))}</div>
    <div class="fields two" id="spacingField" ${e.count===1?'hidden':''}>
    ${field('相邻目标间距（米）',num('spacing',e.spacing??1.5,1.5,12,'any'))}
    <p class="hint">默认间距 1.5 米。拉开双目标时分列角色左右，三目标以中间为主目标。间距也会影响攻击能否命中。</p></div>
    <div class="fields four">${keys.map(k=>field(elementNames[k]+'抗性 %',num('res'+k,e.res[k],-100,300,'any'))).join('')}</div>
    <p class="hint">模板只填入基础抗性。目标原地不动，不主动攻击，防御区由敌我等级和减防等效果决定。掉球间隔填 0 可关闭敌人掉球。多目标统计合计伤害。</p>`,apply())
  $('count').onchange=()=>{ $('spacing').disabled=$('spacingField').hidden=$('count').value==='1' }
  $('count').onchange()
  $('energy').onchange=()=>{$('individualStart').hidden=$('energy').value!=='mixed'}
  $('enemy').onchange=()=>{
    if($('enemy').value==='custom')return
    const m=db.enemies.find(x=>x.id===$('enemy').value)
    for(const k of keys)$('res'+k).value=m?.res[k]??10
  }
  for(const k of keys)$('res'+k).oninput=()=>{$('enemy').value='custom'}
  finish(()=>change({driver:$('driver').value,deep:$('depth').value==='deep',delay:val('delay'),particleDelay:val('particleDelay'),polestarMs:$('polestarMs')?val('polestarMs'):4000,duration:val('duration'),iterations:+$('iterations').value,
    ...startSettings(s,starts.map((_,i)=>($('energy').value==='mixed'?$('start'+i):$('energy')).value==='empty')),
    enemy:{level:val('enemyLvl'),count:+$('count').value,spacing:$('spacing').disabled?1.5:val('spacing'),immune:$('freeze').value==='n',particles:val('particles'),preset:$('enemy').value,
      res:Object.fromEntries(keys.map(k=>[k,val('res'+k)]))}}))
}
