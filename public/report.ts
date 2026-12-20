import {abilityName} from './ability-names.ts'
import { $,esc,fmt,dec,icon,btn,avatar,reactions } from './ui.ts'
import { showHits } from './hits.ts'

import {renderTimeline} from './timeline.ts'
const warning={swap_cd:'切人冷却',burst_cd:'爆发冷却',skill_cd:'战技冷却',insufficient_stamina:'体力不足',insufficient_energy:'能量不足',incomplete_characters:'角色机制不完整'}
const sortDesc=(a,b)=>b[1]-a[1]
const percentage=(n,total)=>total?(100*n/total).toFixed(1)+'%':'0%'

function plot(b){
  const damage=Array(b.duration).fill(0)
  b.damage.forEach((v,i)=>damage[Math.min(damage.length-1,Math.floor(i*b.bucketFrames/60))]+=v)
  const max=Math.max(...damage,1)
  const points=damage.map((v,i)=>[i*600/(damage.length-1),104-100*v/max])
  const path='M'+points.map(p=>p.join(',')).join(' L')
  $('peak').textContent='逐秒平均伤害 · 峰值 '+fmt(max)
  $('chart').innerHTML=`<svg viewBox="0 0 600 108" preserveAspectRatio="none" role="img" aria-label="逐秒平均伤害，峰值 ${fmt(max)}">
    <defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
    <stop stop-color="#0caa94" stop-opacity=".29"/><stop offset="1" stop-color="#0caa94" stop-opacity=".02"/></linearGradient></defs>
    ${[4,54,104].map(y=>`<path d="M0 ${y}h600" stroke="#d7e1e3" stroke-dasharray="4 4"/>`).join('')}
    <path d="${path}L600 104H0Z" fill="url(#shade)"/>
    <path d="${path}" fill="none" stroke="#0b9789" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    </svg><div class="axis flex">${[0,.25,.5,.75,1].map(n=>`<span>${dec(n*b.duration)}s</span>`).join('')}</div>
    <div class="cursor" hidden></div><div class="bubble" hidden></div>`
  const el=$('chart'),line=el.querySelector('.cursor'),tip=el.querySelector('.bubble')
  el.onpointermove=e=>{
    const x=(e.clientX-el.getBoundingClientRect().left)/el.clientWidth
    const i=Math.max(0,Math.min(points.length-1,Math.round(x*(points.length-1))))
    line.hidden=tip.hidden=false
    line.style.left=points[i][0]/6+'%'
    tip.style.left=Math.max(0,Math.min(el.clientWidth-145,points[i][0]/600*el.clientWidth-64))+'px'
    tip.textContent=i+'–'+(i+1)+'s · '+fmt(damage[i])
  }
  el.onpointerleave=()=>{line.hidden=tip.hidden=true}
}

function overview(data,chars,baseline,pin) {
  const b=data.best
  const ranked=b.characters.map((c,i)=>({...c,meta:chars[i]})).sort((a,b)=>b.dps-a.dps)
  const driver=ranked.find(c=>c.id===b.driver)
  const diff=baseline?.dps ? b.dps/baseline.dps-1:null
  $('overview').innerHTML=`<div class="panel summary">
    <div class="flex"><h2>队伍平均 DPS</h2>
      ${btn('pin',icon('pin',14)+(baseline?'清除对照':'设为对照'),'end subtle')}</div>
    <div class="flex metrics"><div><strong>${fmt(b.dps)}</strong>
    ${diff!==null?`<span class="delta ${diff<0?'neg':''}">${diff>0?'+':''}${(diff*100).toFixed(1)}%</span>`:''}</div>
    <div class="end">总伤害 <b>${fmt(b.total)}</b></div></div>
    <div class="hint">${baseline?`对照组 ${esc(baseline.names)} · ${fmt(baseline.dps)} DPS`:`${b.iterations} 次均值　中间 50% 的结果为 ${fmt(b.q1)} – ${fmt(b.q3)}`}</div>
    <div id="peak" class="hint"></div><div id="chart"></div></div>
    <div class="panel contributions"><div class="flex"><h2>伤害贡献</h2><span class="end hint">${esc(driver.meta.name)}站场 · ${b.title}</span></div>
    <div class="drow labels"><span>角色</span><span>站场时间</span><span>伤害占比</span><span>DPS</span></div>
    ${ranked.map(c=>`<div class="drow ${c.meta.element}"><div class="flex">${avatar(c.meta)}<strong>${c.meta.name}</strong></div>
      <span>${c.field.toFixed(1)}s</span>
      <div class="flex share"><div><i style="width:${percentage(c.dps,b.dps)}"></i></div><b>${percentage(c.dps,b.dps)}</b></div>
      <strong>${fmt(c.dps)}</strong></div>`).join('')}
    </div>`
  plot(b)
  $('pin').onclick=pin
}

function searchNote(data) {
  const {optimization:o,firstPass,best:b}=data
  const gain=b.dps-firstPass
  const close=gain<2*Math.hypot(o.initial.sd,b.sd)/Math.sqrt(b.iterations)
  const score=gain>0 ? `首轮最佳 ${fmt(firstPass)} → ${fmt(b.dps)} DPS${close?'，差距较小':''}` : '保留首轮最佳手法'
  return `<div class="search-note">配装不变 · ${data.ranking.length} 套手法<span>${score}</span></div>`
}

function timeline(el,data,chars) {
  const {sample,best:b}=data
  const driver=chars.find(c=>c.id===b.driver)
  const rival=data.ranking.find(r=>r.driver!==b.driver)
  const carry=b.characters.toSorted((a,b)=>b.dps-a.dps)[0]
  const high=chars.find(c=>c.id===carry.id)
  const diff=rival?b.dps-rival.dps:0
  const similar=rival && diff<2*Math.hypot(rival.sd,b.sd)/Math.sqrt(b.iterations)
  const comparison=rival ? '与'+chars.find(c=>c.id===rival.driver).name+'站场的最佳候选相比，队伍平均 DPS 高 '+fmt(diff)+'。'+(similar?'两者很接近，排名可能随抽样变化。':''):''
  const focus=high!==driver?high.name+'贡献了全队 '+percentage(carry.dps,b.dps)+' 的伤害。':''
  const warns=Object.keys(b.warnings).filter(k=>b.warnings[k]===true).map(k=>warning[k]??k)
  el.innerHTML=`<div class="flex choice"><div><h3>${driver.name}站场 · ${b.title}</h3><div class="hint">${comparison}${focus}</div><div class="hint">${esc(b.reason)} 时间轴取自单次模拟，实际施放会随能量和冷却变化。</div></div>
  </div>${searchNote(data)}
    <div id="timeline"></div>
    <p class="hint">${warns.length?'引擎记录到等待或限制（'+esc(warns.join('、'))+'），耗时已计入。':''}</p>`
  renderTimeline($('timeline'),sample,chars,b.duration,data.engine.startsWith('KQMSim'))
}

function stats(el,b,chars,extended) {
  const totals={}
  for(const c of b.characters)for(const [key,v] of Object.entries(c.reactions))totals[key]=(totals[key]??0)+v
  const head=chars.map(c=>`<th>${c.name}</th>`).join('')
  const table=(label,body)=>`<div class="tablewrap"><table><thead><tr><th>${label}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`
  const row=(key,fn)=>`<tr><td>${key}</td>${b.characters.map(c=>`<td>${fn(c)}</td>`).join('')}</tr>`
  const fields: [string, number, boolean?][]=[['攻击力',5],['生命值',3],['防御力',2],['元素精通',8],['暴击率',9,true],['暴击伤害',10,true],['元素充能效率',7,true]]
  el.innerHTML=`<h3>元素反应</h3><p class="hint">每格是对应角色在 ${b.duration} 秒内的平均触发次数。绽放和后续引爆分开统计。</p>`+
    (Object.keys(totals).length?table('反应 / 合计',Object.entries(totals).sort(sortDesc).map(([key,v])=>row(esc(reactions[key]??'其他反应')+' · '+dec(v),c=>c.reactions[key]?dec(c.reactions[key]):'—')).join('')):'<p>此手法未触发元素反应。</p>')+
    '<h3>技能与初始面板</h3>'+table('统计项',row('战技次数',c=>dec(c.actions.skill))+row('爆发次数',c=>dec(c.actions.burst))+row('平均结束能量',c=>c.id==='mavuika'?'使用战意':c.id==='skirk'?'使用蛇之狡谋':dec(c.energy))+fields.map(([k,i,p])=>row(k,c=>p?dec(c.snapshot[i]*100)+'%':fmt(c.snapshot[i]))).join(''))+
    '<p class="hint">这里按入选手法的起手角色计算。上方角色卡按队伍首位在前台计算。命中时的动态加成可在逐击详情中查看。</p><h3>伤害来源 · DPS</h3>'+
    b.characters.map((c,i)=>`<details><summary>${chars[i].name}　${fmt(c.dps)}</summary>${Object.entries(c.sources).sort(sortDesc).map(([k,v])=>`<div class="source flex"><span>${esc(reactions[k]??abilityName(c.id,k,undefined,extended))}</span><strong class="end">${fmt(v)}</strong></div>`).join('')}</details>`).join('')
}

function comparisonTable(data,chars) {
  const {optimization:{initial},best}=data
  if (best.dps===data.firstPass) return ''
  const pair=(a,b)=>dec(a)===dec(b) ? dec(b) : `${dec(a)} → <b>${dec(b)}</b>`
  return `<div class="tablewrap"><table class="compare-rotation">
    <thead><tr><th>首轮最佳 → 入选</th><th>E 次数</th><th>Q 次数</th><th>各角色平均触发次数</th></tr></thead>
    <tbody>${best.characters.map((c,i)=>{
      const prev=initial.characters[i]
      const keys=[...new Set([...Object.keys(prev.reactions),...Object.keys(c.reactions)])]
      const counts=keys.map(k=>`<span>${esc(reactions[k]??k)} ${pair(prev.reactions[k],c.reactions[k])}</span>`).join('')
      return `<tr><td>${chars[i].name}</td><td>${pair(prev.actions.skill,c.actions.skill)}</td><td>${pair(prev.actions.burst,c.actions.burst)}</td><td>${counts||'—'}</td></tr>`
    }).join('')}</tbody></table></div>`
}

function ranking(el,data,chars) {
  const {ranking:rows,best:b}=data
  const name=id=>chars.find(c=>c.id===id).name
  const extension=data.engine.startsWith('KQMSim')
  const o=data.optimization
  const missing=o.traced<o.leaders?`其中 ${o.leaders-o.traced} 套领先手法缺少逐帧记录，只用了常规统计。`:''
  const refined=data.refined-o.timed
  const strategy=refined?`，调整连段与技能后增加 ${refined} 套`:''
  const recovery=rows.find(r=>r.kind==='adaptive')
  const original=rows.find(r=>r.kind!=='adaptive')
  const gain=recovery&&original?recovery.dps-original.dps:0
  const verdict=gain>0?'采用动态手法，平均提升 '+fmt(gain)+' DPS。':'动态补能没有提高均值，沿用原手法。'
  el.innerHTML=`<h3>固定配装下的手法优化</h3>${searchNote(data)}
    <p class="hint">首轮 ${o.initialCount} 套${strategy}，再根据元素附着、反应和能量循环比较 ${o.timed} 套。${missing}每套使用同一组随机种子模拟 ${b.iterations} 次，每次 ${b.duration} 秒。</p>
    ${recovery?`<p>其中 ${o.adaptive} 套会根据实时能量、西风冷却和在途球调整动作。动态补能最高 ${fmt(recovery.dps)} DPS，原手法最高 ${fmt(original.dps)} DPS。${verdict}</p>`:''}
    ${comparisonTable(data,chars)}
    <h3>按整场平均 DPS 排名</h3><p class="hint">${data.close?'前两名差距在约两倍合并标准误内，排名可能随抽样改变。':''}结果只代表本轮候选。部分站场角色会预先施放战技，表中队友顺序只列其余三人。</p>
    <div class="tablewrap"><table><thead><tr><th>站场角色</th><th>策略</th><th>队友顺序</th><th>平均 DPS</th><th>落后首位</th><th>单轮标准差</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${name(r.driver)}</td><td>${r.title}</td><td>${r.order.map(name).join(' → ')}</td><td><b>${fmt(r.dps)}</b></td><td>${percentage(b.dps-r.dps,b.dps)}</td><td>${fmt(r.sd)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="flex"><h3>选中手法的配置</h3>${btn('download',icon('download')+'导出配置','end border')}</div>
    <p class="hint">本次引擎 · ${esc(data.engine)}${extension||b.policy?'。导出的配置需使用本项目的对应引擎运行。':''}</p>
    <pre>${esc(data.config)}</pre>`
  $('download').onclick=()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([data.config],{type:'text/plain'}))
    link.download=extension?'kqmsim-team.txt':'gcsim-team.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
}

export function report(data,chars,baseline,pin,tab=0) {
  $('results').hidden=false
  overview(data,chars,baseline,pin)
  const extended=data.engine.startsWith('KQMSim')
  const pages=['输出时间轴','反应与面板','手法对比','逐击详情']
  function open(i){
    $('tabs').innerHTML=pages.map((t,j)=>btn('tab'+j,t,j===i?'active':'')).join('')
    pages.forEach((_,j)=>$('tab'+j).onclick=()=>open(j))
    const el=$('details')
    el.replaceChildren()
    if(i===0)timeline(el,data,chars)
    if(i===1)stats(el,data.best,chars,extended)
    if(i===2)ranking(el,data,chars)
    if(i===3)showHits(el,data.sample,chars.map(c=>c.name),chars,extended)
  }
  open(tab)
}
