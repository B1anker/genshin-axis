import { $,esc,fmt,icon,elementNames,options,portrait,modal,btn,reactions,dec } from './ui.ts'
import { coverage,enablesStellarConduct } from './mechanics.ts'
import { extraCharacters,extraWeapons,extraSets,calibratedCharacters,calibratedWeapons,usesExtension } from './roster.ts'
import { initial,presets,startFlags,techniques } from './settings.ts'
import { edit,battle,picker } from './edit.ts'
import { report } from './report.ts'
import { showPanels } from './panel.ts'
import { gearImage } from './gear.ts'

const [db,recording]=await Promise.all(['/catalog.json','/recording-team.json'].map(url=>fetch(url).then(r=>r.json())))
const find=id=>db.characters.find(c=>c.id===id)
const members=()=>state.team.map(c=>find(c.id))
const recordingName='原片 · 六命冰神打桩'
const isRecording=()=>JSON.stringify(state.team)===JSON.stringify(recording.team)
const presetName=()=>{
  if(isRecording())return recordingName
  const names=Object.keys(presets).filter(k=>presets[k].join()===state.team.map(c=>c.id).join())
  if (names.length<2) return names[0]??''
  return names[+state.team[0].pieces.slice(2).every(p=>p.main==='em')]
}
const store='teyvat.v1.'
function read(key,fallback) {
  try{return JSON.parse(localStorage.getItem(store+key))??fallback}catch{return fallback}
}
function persist(key,data) {
  try{localStorage.setItem(store+key,JSON.stringify(data));return true}
  catch{$('notice').textContent='浏览器存储不可用，请检查存储空间。';return false}
}
// Opening the recorded build leaves both saved teams and the last draft alone.
const fromRecording=new URLSearchParams(location.search).get('preset')==='recording'
let state=fromRecording?structuredClone(recording):read('current',initial(db)),result=null,baseline=null,ctrl
const partyLabel=()=>members().map(c=>c.name).join(' / ')
const saved=()=>read('saved',[])
const abbreviated=name=>name.replace('元素)','）').replace(' (','（')
const conditions=()=>{
  const {level,count,particles,immune,res}=state.enemy
  return JSON.stringify([level,count,count>1?state.enemy.spacing??1.5:null,particles,immune,Object.keys(elementNames).map(k=>res[k]),state.duration,startFlags(state),state.delay,state.particleDelay??100,state.polestarMs??4000,!!state.deep,state.driver])
}
const chips=()=>[icon('target')+'Lv.'+state.enemy.level+' · '+['','单体','双目标','三目标'][state.enemy.count]+(state.enemy.count>1?' · '+(state.enemy.spacing??1.5)+' 米':''),
  icon('time')+state.duration+' 秒'+(state.polestarMs&&state.polestarMs!==4000&&enablesStellarConduct(state.team)?' · 辉域 '+state.polestarMs+' 毫秒':''),icon('loop')+state.iterations+' 次',icon('wand')+(state.driver?find(state.driver).name+'站场':state.deep?'深度排轴':'自动排轴')]
document.addEventListener('error',(e: any)=>{
  if(e.target.classList?.contains('face'))e.target.remove()
},true)
$('save').innerHTML=icon('save')+'保存队伍'
$('archive').innerHTML=icon('folder')+'我的队伍'
$('help').innerHTML=icon('help')+'计算说明'
$('settings').innerHTML=icon('gear',18)+'战斗设置'

function showMechanics(best?: any){
  const team=state.team.map(c=>({...find(c.id),unlocks:c.unlocks,cons:c.cons}))
  const info=coverage(team,best)
  if(usesExtension(state.team,db)){
    info.labels.push('KQMSim · 本地扩展')
    const limits=[]
    const findInTeam=id=>team.some(c=>c.id===id)
    if(findInTeam('anastasya'))limits.push('冰神封存、裁灭可用期和荣勋转移可在时间轴查看')
    if(findInTeam('danica'))limits.push('达妮卡强化普攻已对照实机打桩，命中停顿和特殊战技帧数仍为估算值')
    if(state.enemy.count>1 && info.reactions.some(r=>r.key==='stellar-swirl'))
      limits.push('按约 6 米的合并半径模拟风旋。可在战斗设置调整目标间距')
    if(limits.length)info.warnings.push(limits.join('。')+'。')
  }
  const tags=info.labels.map(label=>`<span class="${label.includes('未')||label.includes('缺少')?'inactive':''}">${esc(label)}</span>`)
  for(const {key,mean} of info.reactions){
    const count=!best?'可触发':mean>0?'平均 '+(mean<.05?'不足 0.1':dec(mean))+' 次':'本轮未触发'
    tags.push(`<span class="${mean===0?'inactive':''}">${reactions[key]} · ${count}</span>`)
  }
  $('mechanics').innerHTML=(tags.length?`<div class="flex"><b>配队机制</b>${tags.join('')}</div>`:'')+
    info.warnings.map(w=>`<p role="status">${esc(w)}</p>`).join('')
}
function render(){
  $('recordingInfo').hidden=!isRecording()
  const zeros=startFlags(state).filter(Boolean).length
  $('zeroStart').checked=zeros===4
  $('zeroStart').indeterminate=zeros>0&&zeros<4
  $('zeroText').textContent=$('zeroStart').indeterminate?'零能量 '+zeros+'/4':'零能量开局'
  const supports=state.team.filter(c=>techniques[c.id])
  $('techniques').hidden=!supports.length
  $('techniques').innerHTML=supports.map(c=>{
    const name=find(c.id).name
    const other=state.driver&&state.driver!==c.id
    const description=c.id==='mavuika'?'进阶手法用两次闪避衔接转圈和终结劈。目标在前方 1.5 米。':
      c.technique==='fiveThree'?'五次普攻后闪避，接三次普攻、重击和闪避。':'进阶手法用闪避取消普攻后摇，重击吸收虚境裂隙。'
    return `<div class="tech-row flex"><label class="flex">${name}手法<select data-id="${c.id}">${options(techniques[c.id],c.technique??'standard')}</select></label>
      <span class="hint">${other?'当前由'+find(state.driver).name+'站场。':''}${description} 选择进阶时自动指定${name}站场。</span></div>`
  }).join('')
  $('preset').innerHTML=options({'':'自定义队伍',[recordingName]:recordingName,...Object.fromEntries(Object.keys(presets).map(k=>[k,k]))},presetName())
  $('preset').options[0].disabled=true
  $('team').innerHTML=state.team.map((b,i)=>{
    const c=find(b.id)
    const w=db.weapons.find(x=>x.id===b.weapon)
    return `<article class="member ${c.element}">
      <button class="portrait" id="edit${i}" aria-label="配置${c.name}">
        <span class="marks" aria-hidden="true">✦</span>${portrait(c)}
        <span class="membertext"><span class="rank">${elementNames[c.element]}　Lv.${b.level} · ${b.cons}命</span>
          <strong>${abbreviated(c.name)}</strong><span class="weaponname" title="${esc(w.name)}">${gearImage(w)}<span>${esc(w.name)}</span></span></span>
      </button>
      <button class="member-stats" id="stats${i}" aria-label="查看${c.name}初始面板" disabled><span class="hint">正在读取初始面板…</span></button>
      <div class="memberbar flex"><button id="equip${i}" aria-label="编辑${c.name}配装">${icon('edit',14)}配装</button><button id="swap${i}" aria-label="替换${c.name}">${icon('swap',14)}换人</button></div>
    </article>`
  }).join('')
  state.team.forEach((b,i)=>{
    function replace(build) {
      if(b.id===build.id&&b.technique)build.technique=b.technique
      if(b.id===state.driver && build.id!==b.id)state.driver=''
      if(b.id!==build.id && state.emptyById)delete state.emptyById[b.id]
      state.team[i]=build
      changed()
    }
    $('edit'+i).onclick=$('equip'+i).onclick=()=>edit(b,db,replace,state)
    $('swap'+i).onclick=()=>picker(state.team,i,db,replace)
  })
  $('facts').innerHTML=chips().map(t=>`<span>${t}</span>`).join('')
  showMechanics()
  showPanels(state,db,i=>$('equip'+i).click())
}
function changed(){
  ctrl?.abort()
  ctrl=null
  result=null
  $('results').hidden=true
  ready()
  $('notice').innerHTML='<div class="dirty">配置已更改，点击「开始模拟」重新比较手法。'+(baseline?' 对照组为 '+fmt(baseline.dps)+' DPS。':'')+'</div>'
  render()
  persist('current',state)
}
function ready(){
  $('run').disabled=false
  $('run').innerHTML=icon('play',16)+'开始模拟'
}
function show(){
  showMechanics(result.best)
  report(result,members(),baseline,()=>{
    baseline=baseline?null:{names:find(result.best.driver).name+'站场 · '+partyLabel(),dps:result.best.dps,conditions:conditions(),engine:result.engine}
    show()
  })
  const msgs=[]
  if(result.failed.length)msgs.push(result.failed.length+' 个候选执行失败，未计入排名。'+result.failed.map(x=>find(x.driver).name+' · '+x.title+' '+x.error).join(' / '))
  if(result.best.incomplete.length)msgs.push(result.best.incomplete.map(id=>find(id)?.name||id).join('、')+'的部分机制尚未实现。')
  if(baseline && baseline.conditions!==conditions())msgs.push('两组的战斗条件或排轴设置不同，也会影响 DPS 差异。')
  if(baseline && baseline.engine!==result.engine)msgs.push('对照组使用 '+baseline.engine+'，当前使用 '+result.engine+'，引擎差异也可能影响结果。')
  $('notice').innerHTML=msgs.length?`<div class="dirty">${esc(msgs.join(' '))}</div>`:''
}
async function run(){
  ctrl?.abort()
  const current=ctrl=new AbortController()
  $('run').disabled=true
  $('run').innerHTML='<i class="spin"></i>模拟中'
  showMechanics()
  $('notice').innerHTML=`<div class="loading"><i class="spin"></i>保持当前配装，正在${state.deep?'遍历队友顺序，':''}比较挂元素、接球和出招时机。每套模拟 ${state.iterations} 次…</div>`
  $('results').hidden=true
  try {
    const response=await fetch('/simulate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(state),signal:current.signal})
    const data=await response.json()
    if(current.signal.aborted)return
    if(!response.ok)throw Error(data.error)
    result=data
    show()
  } catch(e) {
    if(!current.signal.aborted){
      $('results').hidden=true
      $('notice').innerHTML=`<div class="dirty error">模拟未完成。${esc(e.message)}</div>`
    }
  } finally {
    if(ctrl===current){ctrl=null;ready()}
  }
}
$('run').onclick=run
$('techniques').onchange=e=>{
  const c=state.team.find(c=>c.id===e.target.dataset.id)
  if(!c)return
  c.technique=e.target.value
  if(c.technique!=='standard')state.driver=c.id
  changed()
  run()
}
$('zeroStart').onchange=()=>{
  state.empty=$('zeroStart').checked
  state.emptyById={}
  changed()
  run()
}
$('settings').onclick=()=>battle(state,db,patch=>{Object.assign(state,patch);changed()})
$('facts').onclick=$('settings').onclick
$('preset').onchange=e=>{
  if(e.target.value===recordingName){
    state=structuredClone(recording)
    changed()
    run()
    return
  }
  const next=initial(db,e.target.value)
  state.team=next.team
  state.emptyById={}
  state.driver=''
  changed()
  run()
}
$('save').onclick=()=>{
  const value=presetName()||partyLabel()
  modal('保存队伍',`<label class="savefield">队伍名称<input id="savename" maxlength="42" value="${esc(value)}" required></label><p class="hint">队员、配装和战斗设置都保存在此浏览器。${result?'本次平均 DPS 为 '+fmt(result.best.dps)+'。':''}</p>`,btn('saveit','保存','primary end'))
  $('savename').select()
  $('saveit').onclick=()=>{
    if(!$('savename').reportValidity())return
    const entry={name:$('savename').value.trim()||value,state,dps:result?.best.dps,names:partyLabel()}
    if(persist('saved',[entry,...saved()]))$('dialog').close()
  }
}
$('archive').onclick=()=>{
  const list=saved()
  modal('我的队伍',list.length?list.map((item,i)=>`<div class="saved flex"><div><b>${esc(item.name)}</b>${item.dps?' · '+fmt(item.dps)+' DPS':''}<div class="hint">${esc(item.names)}</div></div>
    ${btn('load'+i,'载入','end border')}${btn('delete'+i,icon('delete'),'icon')}</div>`).join(''):'<p>还没有存档。点击「保存队伍」可以保留当前配置。</p>')
  list.forEach((item,i)=>{
    $('load'+i).onclick=()=>{
      state=item.state
      $('dialog').close()
      changed()
      run()
    }
    const del=$('delete'+i)
    del.ariaLabel='删除存档'
    del.onclick=()=>{
      del.textContent='确认删除'
      del.className='error'
      del.onclick=()=>{list.splice(i,1);persist('saved',list);$('archive').click()}
    }
  })
}
const listNames=(ids,items)=>ids.map(id=>esc(items.find(c=>c.id===id).name)).join('、')
$('help').onclick=()=>modal('计算说明',`<section class="help">
  <h3>怎样找到新角色</h3><p>点击「换人」再选「新角色」，也可以搜索「冰神」找到安娜丝塔夏。使用${listNames([...extraCharacters,...calibratedCharacters],db.characters)}，或装备${listNames([...extraWeapons,...calibratedWeapons],db.weapons)}、${listNames(extraSets,db.sets)}时，全队自动切换到 KQMSim 本地扩展。星扩散转换角色搭配风元素角色时也会启用扩展。其余队伍使用 gcsim v2.52.1。可在「手法对比」查看本次引擎版本和导出配置。</p>
  <h3>如何找到站场角色</h3><p>自动模式让四人分别站场，按各自领先手法的逐击记录，尝试调整挂元素、接球、技能顺序和切人时机。Q 需要就绪才能施放，等待也占战斗时间。深度优化还会遍历队友的六种顺序，比较连段和技能取舍。所有候选沿用当前配装，按整场平均 DPS 排名。</p>
  <h3>配队机制</h3><p>队伍下方列出共鸣、月兆、魔导人数和元素匹配的月、星反应。模拟后显示入选手法的平均触发次数，技能直接造成的月、星伤害可在逐击详情查看。魔导课业、部分角色的星反应强化和旅行者剧情加成默认开启，可在对应角色的「配装」中关闭。</p>
  <h3>试试只换圣遗物</h3><p>选择「雷神绫人 · 常规」，计算后点「设为对照」，再选「雷神绫人 · 三精通」。后者只把雷电将军的沙、杯、冠改成精通主词条，并将冲突的精通副词条清零。看站场人选、超绽放次数和队伍总伤分别怎么变。</p>
  <h3>核对输出时间轴</h3><p>悬停查看四人面板，点击锁定，按左右箭头逐帧对照。E 为元素战技，Q 为元素爆发，A 为普通攻击。在「草行久超绽放」里点击「深林的记忆 4件」查看目标草抗，再点「摩耶之殿 · 精通分享」查看前台精通变化。点击命中记录可查看该击的实际计算。</p>
  <h3>为什么还不能开 Q</h3><p>「零能量开局」切换全队，战斗设置可逐人选择。打开「能量与爆发」查看首次满能、就绪和施放时间。点「Q 判定」核对施放前的资源和冷却，再到「回能明细」看每批微粒由谁产生、谁在前台接球、实际回能和溢出量。双雷共鸣、西风武器和雷电将军的直接回能可按来源筛选。</p>
  <h3>怎样判断谁打出了融化</h3><p>选择「火神融化」，在「元素底与反应」中按目标查看。冰底上挂火，玛薇卡触发融化的基础倍率为 2 倍。火底上挂冰，茜特菈莉触发的基础倍率为 1.5 倍。反应后可能残留旧元素，也可能清空。逐击记录按结算顺序显示，时间轴色条显示帧末状态。附着冷却中的攻击仍能造成伤害。</p>
  <h3>如何比较手法</h3><p>先在「战斗设置」指定站场人，模拟后设为对照，再到队伍下方切换手法。选择进阶会指定对应角色站场，切回常规时保留站场人。玛薇卡的双玛头按引擎能执行的重击、闪避和终结劈近似，计入冲刺碰撞。丝柯克可选「2A 闪与重击收裂隙」或「5A 闪接 3A 重闪」。A、重、闪分别表示普攻、重击和闪避。</p>
  <h3>怎样读结果</h3><p>每次战斗都从当前设置的初始状态开始。DPS 等于全队对所有敌人的总伤害除以模拟秒数。时间轴与逐击明细来自额外一轮独立样本。若结果接近，建议提高模拟次数、延长时间后再比较。</p>
  <h3>计算边界</h3><p>本版收录 ${db.characters.length} 条角色记录（含不同旅行者形态）、${db.weapons.length} 把武器和 ${db.sets.length} 套圣遗物。引擎负责计算技能倍率、附着冷却、元素反应、伤害、产球和增益。默认配装仅作示例，允许试算假想词条，不校验实际强化次数或稀有度组合。</p><p>目标按静止训练靶处理，模板只读取基础抗性。未模拟走位、打断、转阶段或全部怪物特性。部分角色使用通用手法，候选范围有限，最高均值不保证全局最优。</p>
  <h3>数据与隐私</h3><p>计算在本机完成，最近的配置自动保存。角色、技能、命座和装备图标使用仓库里的本地素材。角色和图标权利归原权利人。gcsim 与 KQMSim 使用 AGPL-3.0 许可。</p></section>`)
render()
run()
