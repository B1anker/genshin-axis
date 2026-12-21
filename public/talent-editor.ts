import { $, esc } from './ui.ts'
import { talentBonuses } from './talents.ts'

const labels = ['普通攻击', '元素战技', '元素爆发']
export const combatSkills = (c) => ['normal', 'skill', 'burst'].map((kind) => c.skills.find((s) => s.kind === kind))
export function bonusText(bonuses, team) {
  return bonuses
    .map((b) => (b.cons ? b.cons + ' 命' : team.find((c) => c.id === b.source).name) + ' +' + b.amount)
    .join(' · ')
}
export function effectiveInput(base, bonuses) {
  const extra = bonuses.reduce((n, b) => n + b.amount, 0)
  const valid = Number.isInteger(base) && base >= 1 && base <= 10
  const corrected = Number.isInteger(base) && base > 10 && base - extra <= 10 ? base - extra : null
  return { extra, level: valid ? base + extra : null, corrected }
}

export function talentFields(c, b, num) {
  const cons = c.id === 'aloy' ? [] : c.constellations
  return `<div class="fields char-fields">
    <label>角色等级${num('level', b.level, 1, 100)}</label>
    <label>初始生命 %${num('hp', b.hp ?? 100, 1, 100)}</label>
    <label>命座${num('cons', b.cons, 0, cons.length)}</label>
    ${
      cons.length
        ? `<div class="constellation" role="group" aria-label="选择命座">
      ${cons
        .map(
          (
            r,
          ) => `<button type="button" data-c="${r.level}" aria-label="${r.level} 命 ${esc(r.name)}" title="${r.level} 命 · ${esc(r.name)}&#10;${esc(r.description)}">
        <img src="${esc(r.image)}" alt=""><span>${r.level}</span></button>`,
        )
        .join('')}</div>`
        : ''
    }
    </div><div class="skill-fields">${combatSkills(c)
      .map(
        (s, i) => `<div class="skill-field">
      <label for="talent${i}"><img class="skill-icon" src="${esc(s.image)}" alt="">${labels[i]}<span>${esc(s.name)}</span></label>
      <div class="skill-math"><span>基础</span>${num('talent' + i, b.talents[i], 1, 10)}
        <span id="bonus${i}" class="bonus" aria-live="polite"></span></div>
      <div id="fixTalent${i}" class="talent-fix"></div>
    </div>`,
      )
      .join('')}</div>`
}

export function bindTalents(c, team) {
  const index = team.findIndex((b) => b.id === c.id)
  const cons = $('cons')
  const nodes = document.querySelectorAll<HTMLElement>('#dialog [data-c]')
  for (const node of nodes)
    node.onclick = () => {
      const n = Number(node.dataset.c)
      cons.value = cons.valueAsNumber === n ? n - 1 : n
      cons.dispatchEvent(new Event('input', { bubbles: true }))
    }
  const update = () => {
    const n = cons.valueAsNumber
    team[index].cons = cons.validity.valid ? n : 0
    for (const node of nodes) {
      node.classList.toggle('active', Number(node.dataset.c) <= n)
      node.setAttribute('aria-pressed', String(Number(node.dataset.c) === n))
    }
    talentBonuses(team, index).forEach((bonuses, i) => {
      const input = $('talent' + i),
        out = $('bonus' + i),
        fix = $('fixTalent' + i)
      input.ariaLabel = labels[i]
      const { extra, level, corrected } = effectiveInput(input.valueAsNumber, bonuses)
      out.innerHTML = `${extra ? `<span>${esc(bonusText(bonuses, team))}</span>` : ''}<b>生效 Lv.${level ?? '—'}</b>`
      out.classList.toggle('boosted', extra > 0)
      out.title = bonuses
        .map((b) =>
          b.cons ? c.constellations.find((x) => x.level === b.cons)?.name : team.find((x) => x.id === b.source).name,
        )
        .join(' · ')
      input.setAttribute('aria-describedby', out.id + ' ' + fix.id)
      fix.textContent = ''
      if (level === null) {
        if (corrected !== null) {
          fix.innerHTML = `<button type="button">生效 ${input.valueAsNumber} 级？改填基础 ${corrected} 级</button>`
          fix.firstChild.onclick = () => {
            input.value = corrected
            input.dispatchEvent(new Event('input', { bubbles: true }))
            input.focus()
          }
        } else fix.textContent = '基础等级可填 1 至 10'
      }
    })
  }
  cons.oninput = update
  for (let i = 0; i < 3; i++) $('talent' + i).oninput = update
  update()
}
