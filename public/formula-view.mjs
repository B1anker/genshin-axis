import {esc} from './ui.mjs'
import {damageFormula,number} from './hit-formula.mjs'

const states={match:'复算一致',mismatch:'存在差异',partial:'部分复算',missing:'记录不足'}
const display=n=>Number.isFinite(n)?number(n):'—'

export function formulaPreview(hit,names,interactive=false){
  const r=damageFormula(hit,names)
  const math=r.expression?esc(r.expression)+' = '+display(r.value):esc(r.limits.join(' '))
  const label=interactive?'<button type="button" data-detail>查看公式 ›</button>':'<b>点击展开公式</b>'
  return `<div class="formula-preview">${label}<span>${math}</span></div>`
}

function stepHtml(s){
  const result=`<div class="formula-term"><b>${esc(s.label)}</b><b>${esc(s.result)}</b></div>`
  const math=`<div class="formula-op">${esc(s.math)}</div>`
  const info=s.lines.map(line=>`<div class="formula-note">${esc(line)}</div>`).join('')
  if(s.details)return `<details class="formula-person"><summary>${result}</summary>
    ${math}${info}<div class="formula-parts">${s.details.map(stepHtml).join('')}</div></details>`
  return `<div class="formula-step">${result}<div>${math}${info}</div></div>`
}

export function formulaHtml(r){
  const diff=r.differences.map(({label,value,logged})=>
    `<div class="formula-warn">${esc(label)} · 复算 ${display(value)}，引擎 ${display(logged)}</div>`).join('')
  const warnings=r.limits.map(l=>`<div class="formula-warn">${esc(l)}</div>`).join('')
  const equal=r.status==='match'||r.status==='partial'
  const delta=equal&&Math.abs(r.delta)<1e-7?0:r.delta
  return `<section class="hit-formula ${r.status}">
    <div class="formula-top">
      <b>伤害公式 · ${esc(r.title)}</b><span>${states[r.status]}</span>
      ${r.raw?'<button type="button" class="copy-formula">复制算式</button>':''}
    </div>
    <div class="formula-total">
      <div>逐项复算<b>${display(r.value)}</b></div>
      <div>引擎记录<b>${display(r.recorded)}</b></div>
      <div>差值<b>${display(delta)}</b></div>
    </div>
    ${diff}${warnings}
    ${r.expression?`<div class="formula-main"><div>${esc(r.symbolic)}</div>
      <div class="formula-op">${esc(r.expression)} = <b>${display(r.value)}</b></div>
      <details class="formula-raw"><summary>未舍入算式</summary>
        <textarea aria-label="完整数值算式" rows="3" readonly spellcheck="false">${esc(r.raw)}</textarea>
      </details></div>`:''}
    <div class="formula-parts">${r.steps.map(stepHtml).join('')}</div>
    ${r.raw?'<div class="formula-foot">显示值最多保留 6 位小数。复算与复制使用未舍入的数值，复制后可直接粘贴到表格。</div>':''}
  </section>`
}

export function formulaPanel(hit,names){
  const r=damageFormula(hit,names)
  const box=document.createElement('div')
  box.innerHTML=formulaHtml(r)
  const button=box.querySelector('.copy-formula')
  const input=box.querySelector('textarea')
  if(input)input.onclick=()=>input.select()
  if(button)button.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(r.raw)
      button.textContent='已复制'
      setTimeout(()=>{button.textContent='复制算式'},1500)
    }catch{
      input.closest('details').open=true
      input.focus()
      input.select()
      button.textContent='请手动复制'
    }
  }
  return box.firstElementChild
}
