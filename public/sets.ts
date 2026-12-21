import { esc } from './ui.ts'
import { gearButton, pickGear } from './gear.ts'

const modes = { four: '四件套', mixed: '2 + 2', two: '两件套', none: '无套装' }

// Saved teams and the engine represent four pieces as [id, id]. Only the
// editor uses a mode and distinct visible selections. Remember drafts by mode.
export function setDraft(sets: any) {
  const [first, second] = sets.filter(Boolean)
  let mode = !first ? 'none' : !second ? 'two' : first === second ? 'four' : 'mixed'
  const drafts: Record<string, string[]> = { [mode]: [...new Set<string>(sets.filter(Boolean))] }
  return {
    get mode() {
      return mode
    },
    get selected() {
      return [...drafts[mode]]
    },
    switchTo(next) {
      const primary = drafts[mode][0] || drafts.four?.[0] || drafts.mixed?.[0] || drafts.two?.[0] || ''
      drafts[next] ??= next === 'none' ? [] : next === 'mixed' ? [primary, ''] : [primary]
      mode = next
    },
    choose(i, id) {
      const values = drafts[mode]
      if (id && values[1 - i] === id) return false
      values[i] = id
      return true
    },
    read() {
      const [a = '', b = ''] = drafts[mode]
      return mode === 'four' ? [a, a] : [a, b]
    },
  }
}

// gcsim v2.52.1 explicitly skips these wearer-resistance effects. The
// remaining bonuses can be distinguished using the engine's opening snapshot.
export function effectStage(set, count, sources) {
  if ((count === 2 && ['lavawalker', 'thundersoother'].includes(set.id)) || (count === 4 && set.id === 'defenderswill'))
    return '暂未模拟'
  if (!sources) return ''
  return sources.some((s) => s.label === set.name + ' · ' + count + '件套') ? '已计入面板' : '战斗结算'
}

export function setEditor(root, saved, catalog) {
  const state = setDraft(saved)
  const find = (id) => catalog.find((s) => s.id === id)
  let sources
  root.innerHTML = `<div class="sets-heading">
    <strong>圣遗物套装</strong>
    <div class="sets-modes" role="radiogroup" aria-label="套装组合">
      ${Object.entries(modes)
        .map(
          ([id, label]) =>
            `<label><input type="radio" name="setMode" value="${id}" ${id === state.mode ? 'checked' : ''}><span>${label}</span></label>`,
        )
        .join('')}
    </div></div>
    <div class="sets-choices"></div>`
  const choices = root.querySelector('.sets-choices')

  function effects() {
    state.selected.forEach((id, i) => {
      const box = choices.querySelectorAll('.sets-effects')[i]
      if (!id) {
        box.textContent = state.mode === 'mixed' ? '请选两个不同的套装，分别激活两件套效果。' : '请选择一个套装。'
        return
      }
      const info = find(id)
      if (!info?.bonuses?.length) {
        box.textContent = '套装说明暂不可用，仍可模拟。'
        return
      }
      const bonuses = info.bonuses.filter((b) => b.count === 2 || (b.count === 4 && state.mode === 'four'))
      const rows = bonuses.map(({ count, description }) => {
        const stage = effectStage(info, count, sources)
        const tone = stage === '暂未模拟' ? 'unavailable' : stage === '战斗结算' ? 'combat' : ''
        return `<div class="sets-effect"><span class="sets-badge ${tone}">${count}件${stage ? ' · ' + stage : ''}</span><span>${esc(description)}</span></div>`
      })
      const max = Math.max(...(info.rarities ?? [5]))
      if (max < 5) rows.push(`<p class="sets-warning">这套圣遗物最高为 ${max} 星，请按实际词条填写数值。</p>`)
      box.innerHTML = rows.join('')
    })
  }

  function render() {
    choices.innerHTML =
      state.selected
        .map((id, i) => {
          const label = state.mode === 'mixed' ? '两件套 ' + (i + 1) : modes[state.mode]
          const item = find(id)
          return `<div class="sets-choice">
        <button type="button" class="gear-button" aria-haspopup="dialog" data-idx="${i}" aria-label="选择${label} ${esc(item?.name ?? '')}" aria-describedby="set-effects${i}">${gearButton(item, label)}</button>
        <div id="set-effects${i}" class="sets-effects"></div>
      </div>`
        })
        .join('') || '<p class="hint">只计算五件圣遗物的主副词条。</p>'
    effects()
  }
  choices.onclick = (e) => {
    const button = e.target.closest('[data-idx]')
    if (!button) return
    const i = Number(button.dataset.idx)
    pickGear({
      items: catalog,
      selected: state.selected[i],
      excluded: state.selected[1 - i],
      count: state.mode === 'four' ? 4 : 2,
      choose(item) {
        if (!state.choose(i, item.id)) return
        sources = undefined
        render()
        choices.querySelectorAll('button')[i].focus({ preventScroll: true })
        root.dispatchEvent(new Event('change', { bubbles: true }))
      },
    })
  }
  root.onchange = (e) => {
    if (e.target.name === 'setMode') {
      sources = undefined
      state.switchTo(e.target.value)
      render()
    }
  }
  render()
  return {
    read: state.read,
    valid() {
      const i = state.selected.indexOf('')
      if (i < 0) return true
      const button = choices.querySelectorAll('button')[i]
      button.setAttribute('aria-invalid', 'true')
      button.focus()
      choices.querySelectorAll('.sets-effects')[i].classList.add('error')
      return false
    },
    onStats(panel) {
      sources = panel.sources
      effects()
    },
  }
}
