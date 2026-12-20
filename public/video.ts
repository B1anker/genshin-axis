import {$,avatar,esc,fmt,icon,elementNames} from './ui.ts'
import {abilityName} from './ability-names.ts'
import {mountEnergy,withAdaptiveRun} from './video-energy.ts'
import {iceComparison,sameTrials} from './video-comparison.ts'
import {mountHitAudit} from './video-audit.ts'

const titles={ice:'冰神站场',danica:'达妮卡站场',swirl:'薇斯纳星扩散'}
const keys={attack:'A · 普攻',charge:'重击',skill:'E · 战技',hold:'长按 E',burst:'Q · 爆发',swap:'切人',dash:'冲刺',jump:'跳跃',wait:'等待'}
Object.assign(keys,{unseal2:'裁灭 1',unseal3:'裁灭 2',unseal4:'裁灭 3'})
const status={missing:'缺失','timing-mismatch':'错位','unknown-crit':'判暴不明'}
const skill=h=>abilityName(h.id,h.ability,h.tag)

let data,team,people,gear,pendingEnergy,pendingAudit,iceFiles,view='hits'
const meta=id=>people.get(id)
const who=id=>esc(meta(id).name.replace(' (冰元素)','（冰）'))
const sign=x=>x>0?'+':''
const percent=x=>x==null?'—':sign(x)+x.toFixed(2)+'%'
const stat=v=>(v*100).toFixed(1)+'%'
const warn=x=>Math.abs(x)>=5?'warn':''
const big=h=>h.status!=='matched'||Math.abs(h.errorPct)>=5
const seconds=t=>t.toFixed(2)+' s'
const track=(amount,max,kind='')=>`<div class="track ${kind}"><i style="width:${100*amount/max}%"></i></div>`

function overview(){
  const {video:b,after:a,measuredDps:actual,reportedDps,duration}=team
  const max=Math.max(actual,a.meanDps,b.meanDps)
  const bars=[[reportedDps!=null?'视频读数':'实测反算',actual,null,'real'],
    ['修正前',a.meanDps,a.errorPct,'old'],['修正后',b.meanDps,b.errorPct,'now']]
  const ids=Object.keys(b.characters).sort((x,y)=>b.characters[y].damage-b.characters[x].damage)
  const ceiling=Math.max(1,...Object.values<number>(team.actual),...ids.map(id=>b.characters[id].damage))
  const fixed=team.id==='ice'
  const cards=`<section class="panel">
    <div class="flex"><h2>${fixed?'固定轴 · ':''}全队 DPS</h2><span class="hint end">${duration} 秒 · 每版 ${data.count} 次模拟</span></div>
    <div class="metric"><strong>${fmt(b.meanDps)}</strong><span class="${warn(b.errorPct)}">较实测 ${percent(b.errorPct)}</span></div>
    ${bars.map(([label,v,err,kind])=>`<div class="barline"><span>${label}</span>${track(v,max,kind)}<b>${fmt(v)}</b><span class="${warn(err)}">${err==null?'基准':percent(err)}</span></div>`).join('')}
    <p class="hint">修正后 P10–P90　${fmt(b.p10)} – ${fmt(b.p90)} DPS</p>
  </section>
  <section class="panel">
    <div class="flex"><h2>${fixed?'固定轴 · ':''}个人总伤</h2><span class="hint end">Q 次数为模拟均值</span></div>
    <div class="shareline caption"><span>角色</span><span>实测</span><span>修正后</span><span>误差</span><span>Q 前 → 后</span></div>
    ${ids.map(id=>{
      const observed=team.actual[id],now=b.characters[id],old=a.characters[id]
      return `<div class="shareline">
        <div class="flex">${avatar(meta(id))}<span>${who(id)}</span></div>
        <div>${observed==null?'—':fmt(observed)}${track(observed??0,ceiling,'real')}</div>
        <div>${fmt(now.damage)}${track(now.damage,ceiling,'now')}</div>
        <span class="${warn(now.errorPct)}">${percent(now.errorPct)}</span>
        <span>${old.meanQ.toFixed(2)} → ${now.meanQ.toFixed(2)}</span>
      </div>`
    }).join('')}
  </section>
  ${ids.filter(id=>b.characters[id].bursts?.length>1).map(id=>`
    <p class="q-groups"><b>${who(id)}开 Q 次数与全队 DPS</b>
    ${b.characters[id].bursts.map(g=>`<span>${g.n} 次　<strong>${fmt(g.meanDps)}</strong>（${g.count} 组）</span>`).join('')}</p>`).join('')}`
  if(!fixed)return cards
  return `<section class="panel" id="ice-comparison"><p class="hint">正在核对固定轴和动态轴…</p></section>
    <details class="calibration">
      <summary>固定轴 · 角色修正前后、个人总伤与 Q 次数</summary>
      <p class="hint">下表的修正前后只比较角色动作与伤害校准。两版均使用同一套充能机制和固定手法。</p>
      <div class="calibration-grid">${cards}</div>
    </details>`
}

function choose(id){
  if(id==='ice-energy'||id==='ice-adaptive'){
    view='energy'
    id='ice'
    delete $('ice-energy').dataset.loaded
  }
  else if(view==='energy')view='hits'
  team=data.cases.find(c=>c.id===id)??data.cases[0]
  const ice=team.id==='ice'
  const audit=$('hit-audit'),legacy=$('ice-history')
  audit.hidden=legacy.hidden=$('energy-tab').hidden=!ice
  if(ice){
    legacy.open=view==='energy'
    legacy.append($('baseline'))
    if(!pendingAudit){
      audit.innerHTML='<p class="loading">正在读取原片逐击核验…</p>'
      pendingAudit=load('/video-audit.json').then(result=>{
        mountHitAudit(audit,result,people)
        const r=result.rotation
        if(!r)return
        const tools=audit.querySelector('.audit-overview')
        tools.insertAdjacentHTML('beforeend',`
          <details class="audit-stages"><summary>原片配装与开场面板</summary>${panels(r,r)}</details>
          <details class="audit-stages"><summary>固定轴复跑 · ${r.actions.length} 个动作 · ${r.casts.length} 次 Q</summary>
            <p class="hint">按原片推定按键。种子 ${result.seed} 用于复现相同开大次数。能量、冷却与动作锁由引擎判定。</p>
            ${actionList(r,()=>true,false)}
          </details>`)
      }).catch(()=>{
        mountHitAudit(audit,null,people)
        pendingAudit=null
      })
    }
  }else legacy.after($('baseline'))
  $('teams').querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.id===team.id))
  $('links').innerHTML=`<a class="border" download href="${ice?'/video-audit.json':'/video-'+encodeURIComponent(team.id)+'.txt'}">${icon('download')}${ice?'下载逐击数据':'下载配置'}</a>
    <a class="primary" href="${esc(team.url)}" target="_blank" rel="noreferrer">${icon('play',14)}原视频</a>`
  $('summary').innerHTML=overview()
  if(team.id==='ice'){
    const target=$('ice-comparison')
    iceFiles??=Promise.all([load('/video-energy.json').catch(()=>null),load('/video-policy.json').catch(()=>null)])
    iceFiles.then(([energy,policy])=>{
      if(target.isConnected)target.innerHTML=iceComparison(team,data,energy,policy)
    })
  }
  $('person').innerHTML='<option value="">全部角色</option>'+Object.keys(team.video.characters)
    .map(id=>`<option value="${esc(id)}">${who(id)}</option>`).join('')
  $('outliers').checked=false
  redraw()
}

const shown=h=>h.status==='matched'?fmt(h.compared):status[h.status]??'—'
const verdict=h=>h.shared?'共享':h.crit==null?'未知':h.crit?'暴击':'未暴击'
function hitRow(h,i){
  const old=team.after.trace.hits[i]
  const frames=Math.round(h.offset*team.fps)
  const delta=Number.isFinite(frames)?sign(frames)+frames+' 帧':'—'
  const last=h.failedChecks?.at(-1)
  const extra=last?`${seconds(h.failedChecks[0].t)} 至 ${seconds(last.t)}，检查 Q 共 ${h.failedChecks.length} 次，末次能量 ${last.value.toFixed(2)} / ${last.need}`:
    h.raw==null?'未找到对应命中':`模拟命中 ${seconds(h.simulatedTime)} · 原始伤害 ${fmt(h.raw)}（${h.shared?'共享':h.simulatedCrit==null?'未知':h.simulatedCrit?'暴击':'未暴击'}）`
  return `<details class="shot ${big(h)?'flag':''}">
    <summary class="hitgrid">
      <span class="stamp">${seconds(h.t)}</span>
      <span class="flex caster">${avatar(meta(h.id))}<span>${who(h.id)}<small>${esc(skill(h))}</small></span></span>
      <span class="crit">${verdict(h)}</span>
      <span data-label="实测">${fmt(h.damage)}</span><span data-label="修正前">${shown(old)}</span><b data-label="修正后">${shown(h)}</b>
      <strong class="${big(h)?'warn':''}" data-label="误差">${percent(h.errorPct)}</strong><span class="shift">${delta}</span>
      ${icon('next',13)}
    </summary>
    <p>${extra} · 视频第 ${h.ordinal} 次 · ${esc(skill(h))}${h.videoFrame!=null?' · 录像帧 '+h.videoFrame:''}</p>
  </details>`
}

function hitList(t,accept){
  let count=0
  const errors=[]
  const rows=t.hits.map((h,i)=>{
    if(!accept(h)||($('outliers').checked&&!big(h)))return ''
    count++
    if(h.errorPct!=null)errors.push(Math.abs(h.errorPct))
    return hitRow(h,i)
  }).join('')
  errors.sort((a,b)=>a-b)
  const mid=errors.length/2
  const median=errors.length?(errors[Math.floor(mid)]+errors[Math.ceil(mid)-1])/2:null
  $('count').textContent=`显示 ${count} / ${t.hits.length} 条 · 所选标注绝对误差中位数 ${median==null?'—':median.toFixed(2)+'%'}`
  return `<p class="hint">按同角色、技能和序号比对，冰神 Q 按前后 2 秒内唯一命中匹配。仅按已标注的暴击状态换算非共享单击，整队 DPS 保留原始结果。帧差按 ${team.fps} 帧/秒换算，正数表示较晚，偏移超过 ${data.maxOffset} 秒标记错位。展开可看原始值。</p>
    ${team.id==='ice'?'<p class="hint">下表为固定轴角色修正前后对照。录像开场达妮卡攻击力 2,837，战报面板为 2,473。模拟从零能量、无前轮增益开始。<a href="#ice-energy">查看每轮 Q 前的逐帧充能</a></p>':''}
    <div class="hitgrid caption"><span>桩计时</span><span>角色与技能</span><span>视频判暴</span><span>实测</span><span>修正前</span><span>修正后</span><span>误差</span><span>帧差</span></div>
    ${rows||'<p class="empty">没有符合当前条件的标注</p>'}`
}

function actionList(t,accept,showCount=true){
  const list=t.actions.filter(accept)
  if(showCount)$('count').textContent=`${team.id==='ice'?'固定轴 · ':''}修正后 · 种子 ${t.seed} · ${list.length} 个动作`
  const runs=[]
  for(const a of list){
    if(!runs.length||a.id!==runs.at(-1).id||a.action==='swap')runs.push({id:a.id,actions:[]})
    runs.at(-1).actions.push(a)
  }
  return `<p class="hint">时间为模拟输入相对打桩起点的秒数。动作受充能和冷却限制，实际命中可能延后。</p>`+
    (runs.map(({id,actions})=>`<div class="turn ${meta(id).element}"><strong class="flex">${avatar(meta(id))}${who(id)}</strong>
      <div class="flex">${actions.map(a=>`<span class="${a.action==='burst'?'burst':''}"><small>${seconds(a.t)}</small>${esc(keys[a.action]??a.action.replace('unseal','解封 '))}</span>`).join('')}</div></div>`).join('')||'<p class="empty">没有记录到动作</p>')
}

function equipment(id,source){
  const b=source.builds?.[id]
  if(!b)return ''
  const item=(id,label)=>{
    const g=gear.get(id)
    return `<div class="flex kit">${g?.image?'<img alt="" src="'+esc(g.image)+'">':''}<b>${esc(g?.name??id)}</b><span class="end">${label}</span></div>`
  }
  return `<div class="flex">等级 / 命座<b class="end">${b.level} 级 · ${b.cons} 命</b></div>
    <div class="flex">天赋 A/E/Q<b class="end">${b.effective.join(' / ')}</b></div>
    ${item(b.weapon,b.weaponLevel+' 级 精'+b.refine)}${item(b.set,'4 件')}`
}

function panels(t,source=team){
  return `<p class="hint">模拟第 0 帧 · 天赋含命座加成。装备按视频面板总词条还原。${source.warmupFrames?'本场打桩前有 '+source.warmupFrames+' 帧准备时间（60 帧/秒）。':''}</p>
    <div class="panels">${Object.entries<any>(t.initial).map(([id,p])=>{
      const c=meta(id)
      const values={'生命值':fmt(p.hp),'攻击力':fmt(p.atk),'防御力':fmt(p.def),'元素精通':fmt(p.em),
        '暴击率':stat(p.cr),'暴击伤害':stat(p.cd),'元素充能效率':stat(p.er),
        [elementNames[c.element]+'元素伤害']:stat(p[c.element]),'通用增伤':stat(p.dmg),'初始能量':fmt(p.energy)}
      return `<div class="${c.element}"><strong class="flex">${avatar(c)}${who(id)}</strong>${equipment(id,source)}
        ${Object.entries(values).map(([label,v])=>`<div class="flex">${label}<b class="end">${v}</b></div>`).join('')}</div>`
    }).join('')}</div>`
}

function redraw(){
  $('views').querySelectorAll('button').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.view===view)
    btn.setAttribute('aria-pressed',btn.dataset.view===view)
  })
  $('tools').hidden=view==='initial'||view==='energy'
  $('content').hidden=view==='energy'
  $('ice-energy').hidden=view!=='energy'
  if(view==='energy'){
    const ice=team
    pendingEnergy=mountEnergy($('ice-energy'),people,async path=>{
      const [energy,policy]=await iceFiles
      const runs=energy??await load(path)
      return sameTrials(ice,data,policy)?withAdaptiveRun(runs,policy):runs
    },location.hash==='#ice-adaptive')
    return
  }
  $('outliers').parentElement.hidden=view!=='hits'
  const accept=a=>!$('person').value||a.id===$('person').value
  const t=team.video.trace
  $('content').innerHTML=({hits:hitList,actions:actionList,initial:trace=>panels(trace)})[view](t,accept)
}

async function load(path){
  const res=await fetch(path)
  if(!res.ok)throw Error('无法读取 '+path)
  return res.json()
}
try {
  const [results,catalog]=await Promise.all([load('/video-results.json'),load('/catalog.json')])
  data=results
  people=new Map(catalog.characters.map(c=>[c.id,c]))
  gear=new Map([...catalog.weapons,...catalog.sets].map(g=>[g.id,g]))
  document.addEventListener('error',(e: any)=>{if(e.target.classList?.contains('face'))e.target.remove()},true)
  $('teams').innerHTML=data.cases.map(c=>`<button data-id="${esc(c.id)}">
    <span>${esc(titles[c.id]??c.id)}</span><span class="faces">${Object.keys(c.video.characters).map(id=>avatar(meta(id))).join('')}</span></button>`).join('')
  choose(location.hash.slice(1))
  $('replay').hidden=false
  $('teams').onclick=e=>{
    const id=e.target.closest('button')?.dataset.id
    if(id)location.hash=id
  }
  const revealEnergy=async()=>{
    await Promise.all([pendingEnergy,pendingAudit])
    if(view==='energy')$('replay').scrollIntoView({block:'start'})
  }
  window.addEventListener('hashchange',()=>{choose(location.hash.slice(1));revealEnergy()})
  revealEnergy()
  $('views').onclick=e=>{
    const tab=e.target.closest('button')?.dataset.view
    if(tab){
      if(tab==='energy'||view==='energy')history.replaceState(null,'',tab==='energy'?'#ice-energy':'#ice')
      view=tab
      redraw()
    }
  }
  $('person').onchange=$('outliers').onchange=redraw
} catch(err){
  $('summary').innerHTML='<p class="dirty">核验数据加载失败，请先运行 bun run validate:video 再刷新。</p>'
  console.error(err)
}
