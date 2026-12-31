import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { coverage } from '../shared/team/mechanics.ts'
import { initial, presets, startFlags } from '../shared/team/settings.ts'
import { isValidCharacterLevel, prepare } from '../lib/config.ts'
import { makeSlotDraft, toMemberBuild, validateSlotDraft } from '../ui/src/components/calculator/member-draft.ts'
import { buildPickerEntries, validateBattleSettings } from '../ui/src/components/calculator/TeamDialogs.tsx'
import { CalculatorHeader } from '../ui/src/components/calculator/CalculatorHeader.tsx'
import { InputNumber } from '../ui/src/components/ui/input-number.tsx'
import {
  CS_BURST_SPARKS,
  CS_MAX_GRADIENT,
  ConstellationSlider,
  constellationAccentColor,
  constellationFillGradient,
  constellationMotionEnergy,
  shouldBurstIntoMax,
} from '../ui/src/components/ui/constellation-slider.tsx'
import { TeamMechanics } from '../ui/src/components/calculator/TeamMechanics.tsx'
import { TeamToolbar } from '../ui/src/components/calculator/TeamToolbar.tsx'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import { CommandBar } from '../ui/src/components/calculator/CommandBar.tsx'
import { UpgradeComparePanel } from '../ui/src/components/calculator/UpgradeComparePanel.tsx'
import { comparisonPhase } from '../ui/src/lib/results.ts'
import { ElementIcon } from '../ui/src/components/calculator/PartyArt.tsx'
import { ReportView, dominantDamageElement } from '../ui/src/components/calculator/ReportView.tsx'
import { SearchTheatre } from '../ui/src/components/calculator/SearchTheatre.tsx'
import { setLocale } from '../ui/src/lib/i18n/index.ts'
import { overallPercent } from '../ui/src/lib/progress.ts'
import { StudioArt } from '../ui/src/components/calculator/StudioArt.tsx'
import { MOTIFS } from '../ui/src/lib/studio-art.ts'
import { ActionToast } from '../ui/src/components/common/ActionToast.tsx'
import { TimelineView } from '../ui/src/components/timeline/TimelineView.tsx'
import { frostLayout } from '../ui/src/components/timeline/frost.ts'
import { hitsMatchingEffect, matchHitEffects } from '../ui/src/components/timeline/hit-effects.ts'
import {
  computeRowCoverage,
  describeRowScope,
  filterUnpinnedRows,
  pickSpanJumpFrame,
  summarizeRowDetail,
} from '../ui/src/components/timeline/rows.ts'
import {
  MIN_SPAN_FRAMES,
  classifyWheelGesture,
  panViewport,
  zoomViewport,
} from '../ui/src/components/timeline/viewport.ts'

const character = (id: string) => catalog.characters.find((c) => c.id === id)
const party = presets['冰神双冰双雷'].map(character)

function attributes(html: string, selector: string, name: string) {
  const values: string[] = []
  new HTMLRewriter()
    .on(selector, {
      element(el) {
        values.push(el.getAttribute(name))
      },
    })
    .transform(html)
  return values
}

function teamCards(state: ReturnType<typeof initial>, panelsExpanded = false) {
  return renderToStaticMarkup(
    createElement(TeamCards, {
      db: catalog,
      state,
      members: state.team.map((c) => character(c.id)),
      starts: startFlags(state),
      panelsState: {
        status: 'ready',
        panels: state.team.map(() => ({
          stats: { hp: 18000, atk: 2000, def: 800, em: 100, cr: 0.7, cd: 1.8, er: 1.3, 'cryo%': 0.466 },
        })),
      },
      panelsExpanded,
      onMove() {},
      onEdit() {},
      onSwap() {},
      onPanel() {},
      onRetry() {},
    }),
  )
}

test('the lineup keeps build, swap and a named menu on each card and reveals panels on request', () => {
  const html = teamCards(initial(catalog, '冰神双冰双雷'))
  assert.deepEqual(
    attributes(html, 'button[aria-label^="编辑"]', 'aria-label'),
    party.map((c) => '编辑' + c.name + '配装'),
  )
  assert.deepEqual(
    attributes(html, '.lab-team-actions button[aria-haspopup="menu"]', 'aria-label'),
    party.map((c) => c.name + '的更多操作'),
  )
  assert.deepEqual(
    attributes(html, 'button[aria-label^="替换"]', 'aria-label'),
    party.map((c) => '替换' + c.name),
  )
  // Each banner carries the art of its member's element, and nothing else from the old art set
  assert.equal(html.match(/data-element="cryo"/g)?.length, 2)
  assert.equal(html.match(/data-element="electro"/g)?.length, 2)
  assert.ok(!html.includes('/lab-'))
  // Compact by default even when panel data is ready, so results stay above the fold
  assert.equal(attributes(html, '.lab-team-actions button', 'type').length, party.length * 3)
  assert.doesNotMatch(html, />查看初始面板<|>向左移动站位</)
  assert.ok(
    attributes(html, '.lab-member-more', 'title').every(
      (title) => title.includes('查看初始面板') && title.includes('向左移动站位'),
    ),
  )
  assert.ok(!html.includes('lab-stats-grid'))
  assert.ok(!html.includes('min-h-[7.75rem]'))

  const expanded = teamCards(initial(catalog, '冰神双冰双雷'), true)
  assert.deepEqual(
    attributes(expanded, 'button.lab-stats', 'aria-label'),
    party.map((c) => '查看' + c.name + '初始面板'),
  )
  assert.ok(expanded.includes('lab-stats-grid'))
  assert.ok(expanded.includes('min-h-[7.75rem]'))
})

test('team options start folded while multi-target reaction warnings stay visible', () => {
  const tools = (expanded: boolean) =>
    renderToStaticMarkup(
      createElement(TeamToolbar, {
        expanded,
        starts: [false, false, false, false],
        canUndo: false,
        panelsExpanded: false,
        onToggle() {},
        onTier() {},
        onEmpty() {},
        onTogglePanels() {},
        onUndo() {},
        onSave() {},
      }),
    )
  assert.deepEqual(attributes(tools(false), 'button[aria-controls=party-options]', 'aria-expanded'), ['false'])
  assert.equal(attributes(tools(false), '#party-options[hidden]', 'id').length, 1)
  const opened = tools(true)
  assert.deepEqual(attributes(opened, 'button[aria-controls=party-options]', 'aria-expanded'), ['true'])
  assert.equal(attributes(opened, '#party-options[hidden]', 'id').length, 0)
  assert.match(opened, /统一练度档位[\s\S]*零能量开局/)
  const state = initial(catalog, '冰神双冰双雷')
  const members = [...party.slice(0, 3), character('kaedeharakazuha')]
  const mechanics = (expanded: boolean, enemyCount: number) =>
    renderToStaticMarkup(
      createElement(TeamMechanics, {
        team: state.team,
        members,
        enemyCount,
        best: null,
        expanded,
      }),
    )
  assert.equal(mechanics(false, 1), '')
  assert.match(mechanics(true, 1), /双冰/)
  assert.match(mechanics(false, 2), /role="alert"/)
  assert.doesNotMatch(mechanics(false, 2), /双冰/)
})

function commandBar(phase: ReturnType<typeof comparisonPhase>, status: 'idle' | 'running' = 'idle', retesting = false) {
  return renderToStaticMarkup(
    createElement(CommandBar, {
      state: initial(catalog, '冰神双冰双雷'),
      simulation: { members: party, result: null, status, progress: null, retesting, isStale: false },
      leadElement: party[0].element,
      phase,
      findChar: character,
      onEndComparison() {},
      onSettings() {},
      onReport() {},
      onRun() {},
      onCancel() {},
    }),
  )
}

test('the console runs B rather than opening the editor and waits for the first change', () => {
  assert.match(commandBar(null), /开始模拟<\/button>/)
  for (const phase of ['unchanged', 'pending', 'ready'] as const) {
    const html = commandBar(phase)
    assert.equal(html.match(/调整方案 B/g)?.length, 1)
    assert.match(html, /模拟 B 并对比<\/button>/)
    assert.equal(attributes(html, '.lab-start[disabled]', 'type').length, phase === 'unchanged' ? 1 : 0)
  }
  assert.match(commandBar('unchanged'), /先点角色卡改配装或换人/)
  assert.match(commandBar('pending', 'running'), /取消模拟<\/button>/)
  assert.deepEqual(attributes(commandBar('ready', 'idle', true), '.lab-start[disabled]', 'type'), ['button'])
})

test('the comparison exit sits beside the console title and stays disabled during a run or retest', () => {
  assert.doesNotMatch(commandBar(null), /结束对比/)
  const comparing = commandBar('unchanged')
  assert.match(comparing, /调整方案 B<\/p><button[^>]*>[\s\S]*?结束对比<\/button>/)
  assert.equal(attributes(comparing, '.lab-lead button', 'type').length, 0)
  const disabled = (html: string) => attributes(html, '.lab-console-heading button[disabled]', 'type')
  assert.deepEqual(disabled(comparing), [])
  assert.deepEqual(disabled(commandBar('pending', 'running')), ['button'])
  assert.deepEqual(disabled(commandBar('ready', 'idle', true)), ['button'])
})

test('every element has its own emblem and floating pieces', () => {
  const elements = ['anemo', 'cryo', 'dendro', 'electro', 'geo', 'hydro', 'pyro']
  const emblems = elements.map((element) => renderToStaticMarkup(createElement(ElementIcon, { element })))
  assert.equal(new Set(emblems).size, elements.length)
  assert.deepEqual(Object.keys(MOTIFS).sort(), elements)
  const pieces = Object.values(MOTIFS).flatMap((m) => [m.lit, m.shade])
  assert.equal(new Set(pieces).size, elements.length * 2)
  // A path that does not start with a move draws nothing
  for (const d of pieces) assert.match(d, /^M[-\d. ]+.*Z$/)
  // An element without art still shows the portrait it wraps
  const plain = renderToStaticMarkup(createElement(StudioArt, { element: 'physical' }, createElement('i')))
  assert.equal(plain, '<i></i>')
})

test('a comparison needs changes and a matching new result before showing a verdict', () => {
  const team = initial(catalog, '冰神双冰双雷')
  const original = { state: structuredClone(team) }
  assert.equal(comparisonPhase(null, team, true), null)
  assert.equal(comparisonPhase(original, team, true), 'unchanged')
  team.team[0].cons++
  assert.equal(comparisonPhase(original, team, false), 'pending')
  assert.equal(comparisonPhase(original, team, true), 'ready')
  team.team[0].cons--
  assert.equal(comparisonPhase(original, team, false), 'unchanged')
  assert.equal(comparisonPhase(original, { ...team, duration: 45 }, false), 'pending')
  assert.equal(comparisonPhase(original, { ...team, driver: team.team[0].id }, true), 'ready')
  assert.equal(comparisonPhase({}, team, true), 'ready') // legacy DPS-only baseline
})

test('ReportView opens on Overview and keeps both comparison tools in the report', () => {
  const sampleData = {
    engine: 'Genshin Axis',
    version: 'test',
    config: '',
    firstPass: 200000,
    refined: 2,
    close: false,
    optimization: { initialCount: 4, timed: 2, leaders: 1, traced: 1, initial: { sd: 500, characters: [] } },
    ranking: [
      { driver: party[0].id, title: '主轴', order: party.map((c) => c.id), dps: 227884, sd: 500 },
      { driver: party[1].id, title: '备选', order: party.map((c) => c.id), dps: 180000, sd: 500 },
    ],
    best: {
      driver: party[0].id,
      title: '主轴',
      reason: '测试样本。',
      dps: 227884,
      total: 13673040,
      q1: 225000,
      q3: 230000,
      sd: 500,
      iterations: 48,
      duration: 60,
      bucketFrames: 60,
      damage: Array(60).fill(227884),
      warnings: {},
      characters: party.map((c, idx) => ({
        id: c.id,
        dps: idx === 0 ? 150000 : 25961,
        field: idx === 0 ? 30 : 10,
        actions: { skill: 4, burst: 3 },
        reactions: {},
        sources: {},
        snapshot: Array(12).fill(0),
        energy: 0,
      })),
    },
    sample: {
      seed: 1,
      dps: 227884,
      totalDamage: 13673040,
      trace: { frames: 3600 },
      effects: [],
      actions: [],
      hits: [],
    },
  }

  const overviewHtml = renderToStaticMarkup(
    createElement(ReportView, {
      data: sampleData,
      chars: party,
      baseline: null,
      upgrades: createElement('div'),
      setTab() {},
    }),
  )
  assert.deepEqual(attributes(overviewHtml, '[role=tab]', 'aria-selected'), ['true', 'false', 'false'])
  assert.match(overviewHtml, /更多分析/)
  assert.match(overviewHtml, /lab-timeline-link[\s\S]*时间轴/)
  assert.match(overviewHtml, /<details class="lab-fold"><summary>[\s\S]*排轴详情/)
  assert.doesNotMatch(overviewHtml, /伤害明细|每一击落在哪一帧|爆发什么时候能放/)
  const statsHtml = renderToStaticMarkup(
    createElement(ReportView, { data: sampleData, chars: party, baseline: null, tab: 'stats', setTab() {} }),
  )
  assert.deepEqual(attributes(statsHtml, '[role=tab]', 'aria-selected'), ['false', 'false', 'false', 'true'])
  assert.match(statsHtml, /统计/)
  const unavailableHtml = renderToStaticMarkup(
    createElement(ReportView, {
      data: { ...sampleData, sample: { ...sampleData.sample, trace: { warning: 'no trace' } } },
      chars: party,
      baseline: null,
      tab: 'energy',
      setTab() {},
    }),
  )
  assert.deepEqual(attributes(unavailableHtml, '[role=tab]', 'aria-selected'), ['true', 'false', 'false'])
  assert.ok(overviewHtml.indexOf('总览') < overviewHtml.indexOf('方案对比'))
  assert.match(overviewHtml, /命座与武器/)
  assert.doesNotMatch(overviewHtml, /设为对照组|锁定为基准|差距来源拆解/)
  assert.match(overviewHtml, /lab-overview-card/)
  assert.match(overviewHtml, /伤害走势[\s\S]*lab-chart-frame[\s\S]*队伍平均 DPS/)
  assert.doesNotMatch(overviewHtml, /lab-overview-dps/)
  assert.match(overviewHtml, /lab-chart-frame/)
  assert.match(overviewHtml, /cryo lab-chart-frame/)
  assert.match(overviewHtml, /lab-share-fill/)
  assert.match(overviewHtml, /227,884/)
  assert.match(overviewHtml, /伤害贡献/)
  assert.match(overviewHtml, />角色<\/span>/)

  // dominantDamageElement reflects elemental damage sources (including reactions like hyperbloom -> dendro)
  assert.equal(dominantDamageElement(sampleData.best, party), 'cryo')
  assert.equal(
    dominantDamageElement(
      {
        characters: [
          { id: 'kuki', dps: 35000, sources: { hyperbloom: 32000, skill: 3000 } },
          { id: 'xingqiu', dps: 12000, sources: { burst: 12000 } },
        ],
      },
      [{ element: 'electro' }, { element: 'hydro' }],
    ),
    'dendro',
  )

  const team = initial(catalog, '冰神双冰双雷')
  const upgradesHtml = renderToStaticMarkup(
    createElement(ReportView, {
      data: sampleData,
      chars: party,
      baseline: null,
      tab: 'upgrades',
      setTab() {},
      upgrades: createElement(UpgradeComparePanel, {
        state: team,
        db: catalog,
        slot: 1,
        onSlotChange() {},
        busy: false,
        conditionsKey: '',
        currentResult: sampleData,
        async runEvaluate() {},
        async runSimulate() {},
        onApplyVariant() {},
      }),
    }),
  )
  assert.match(upgradesHtml, /命座、专武与精炼收益/)
  assert.match(upgradesHtml, /当前配装/)
  assert.match(upgradesHtml, /开始对比/)
  assert.match(
    upgradesHtml,
    /<details class="lab-fold[^"]*"><summary>[\s\S]*自选武器与模拟设置[\s\S]*出招顺序[\s\S]*双暴[\s\S]*<\/details>[\s\S]*开始对比/,
  )
  assert.doesNotMatch(upgradesHtml, /role="dialog"|同轴快比/)
  assert.equal(attributes(upgradesHtml, 'button[aria-pressed]', 'aria-pressed')[1], 'true')

  const withBaseline = renderToStaticMarkup(
    createElement(ReportView, {
      data: sampleData,
      chars: party,
      baseline: { names: '对照队', dps: 200000, characters: [] },
      tab: 'overview',
      setTab() {},
    }),
  )
  assert.match(withBaseline, /原方案 A · 对照队 · 200,000 DPS/)
  assert.match(withBaseline, /\+13\.9%/)
})

test('ActionToast keeps an aria-live region and renders undo/redo/dismiss controls', () => {
  const emptyHtml = renderToStaticMarkup(createElement(ActionToast, { toast: null, onDismiss() {} }))
  assert.match(emptyHtml, /aria-live="polite"/)
  assert.doesNotMatch(emptyHtml, /data-slot="action-toast"/)

  const undoHtml = renderToStaticMarkup(
    createElement(ActionToast, {
      toast: { id: 1, text: '已调整站位顺序', action: 'undo' },
      canUndo: true,
      onUndo() {},
      onDismiss() {},
    }),
  )
  assert.match(undoHtml, /data-slot="action-toast"/)
  assert.match(undoHtml, /已调整站位顺序/)
  assert.match(undoHtml, /撤销/)
  assert.match(undoHtml, /aria-label="关闭"/)

  const redoHtml = renderToStaticMarkup(
    createElement(ActionToast, {
      toast: { id: 2, text: '已撤销上一步修改', action: 'redo' },
      canRedo: true,
      onRedo() {},
      onDismiss() {},
    }),
  )
  assert.match(redoHtml, /已撤销上一步修改/)
  assert.match(redoHtml, /重做/)

  // Without stack availability, undo button is suppressed
  const noStackHtml = renderToStaticMarkup(
    createElement(ActionToast, {
      toast: { id: 3, text: '已保存存档', action: 'undo' },
      canUndo: false,
      onUndo() {},
      onDismiss() {},
    }),
  )
  assert.doesNotMatch(noStackHtml, /撤销/)
})

test('the cards follow team order when reordering or switching lineups', () => {
  for (const preset of ['冰神双冰双雷', '雷神国家队']) {
    const state = initial(catalog, preset)
    state.team.reverse()
    const html = teamCards(state)
    assert.deepEqual(
      attributes(html, 'img.face', 'src'),
      state.team.map((c) => `/icons/characters/${character(c.id).icon}.png`),
    )
    assert.deepEqual(
      attributes(html, 'button.lab-member-more', 'aria-label'),
      state.team.map((c) => character(c.id).name + '的更多操作'),
    )
  }
})

test('the timeline selects the reaction hit even when another hit shares its frame', () => {
  const hit = { index: 1, element: 'cryo', ability: 'skill', frame: 390, target: 1 }
  const sample = {
    trace: { warning: 'no replay' },
    effects: [],
    actions: [],
    hits: [
      { ...hit, frame: 24, damage: 300 },
      { ...hit, damage: 1010 },
      { ...hit, reaction: 'stellar-conduct', tag: 34, damage: 321045 },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  const selected = attributes(html, 'button[aria-pressed="true"][aria-label]', 'aria-label')
  assert.ok(selected.some((label) => label.includes('6.50s') && label.includes('星超导') && label.includes('321,045')))
})

test('the timeline shows Danica’s automatic shield separately from her next E', () => {
  const index = party.findIndex((c) => c.id === 'danica')
  const sample = {
    trace: { warning: 'no replay' },
    effects: [],
    hits: [],
    actions: [
      { index, frame: 0, action: 'swap' },
      { index, frame: 0, action: 'skill', variant: 'danica_entry' },
      { index, frame: 60, action: 'skill' },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.ok(attributes(html, 'button.tl-action', 'aria-label').some((label) => label.includes('自动盾 E')))
  assert.match(html, /护持之志（切入自动开盾）/)
  assert.doesNotMatch(html, /E×2|战技 ×2/)
})

test('the timeline left column uses real character avatars instead of party panorama crops', () => {
  const sample = { trace: { warning: 'no replay' }, effects: [], actions: [], hits: [] }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.deepEqual(
    attributes(html, '.rotation-member-label img.face', 'src'),
    party.map((c) => `/icons/characters/${c.icon}.png`),
  )
  assert.ok(!html.includes('/lab-party.webp') && !html.includes('lab-portrait'))
})

test('computeRowCoverage distinguishes always-on, gapped, low-uptime, and trigger-only rows', () => {
  const always = computeRowCoverage([{ start: 0, end: 1200, instant: false }], 0, 1200)
  assert.equal(always.isAlwaysOn, true)
  assert.equal(always.uptimePct, 100)
  assert.equal(always.hasGap, false)

  const gapped = computeRowCoverage(
    [
      { start: 0, end: 580, instant: false },
      { start: 600, end: 1200, instant: false },
    ],
    0,
    1200,
  )
  assert.equal(gapped.isAlwaysOn, false)
  assert.equal(gapped.hasGap, true)
  assert.equal(gapped.uptimePct, 98)

  const lowUptime = computeRowCoverage([{ start: 100, end: 700, instant: false }], 0, 1200)
  assert.equal(lowUptime.isAlwaysOn, false)
  assert.equal(lowUptime.uptimePct, 50)

  const sampleRows = [{ rowKey: 'a' }, { rowKey: 'b' }, { rowKey: 'c' }]
  assert.equal(filterUnpinnedRows(sampleRows, new Set()), sampleRows)
  assert.deepEqual(filterUnpinnedRows(sampleRows, new Set(['b'])), [{ rowKey: 'a' }, { rowKey: 'c' }])

  const triggerOnly = computeRowCoverage(
    [
      { start: 60, end: 61, instant: true },
      { start: 120, end: 121, instant: true },
    ],
    0,
    1200,
  )
  assert.equal(triggerOnly.isAlwaysOn, false)
  assert.equal(triggerOnly.instantCount, 2)
  assert.equal(triggerOnly.uptimePct, 0)
})

test('describeRowScope classifies full-team, on-field, off-field, teammates, self, and skips non-applicable rows', () => {
  const active = [
    { index: 0, start: 0, end: 300 },
    { index: 1, start: 300, end: 600 },
    { index: 2, start: 600, end: 900 },
    { index: 3, start: 900, end: 1200 },
  ]
  // Full party (Noblesse 4pc)
  assert.equal(
    describeRowScope(
      {
        kind: 'set',
        source: 2,
        items: [0, 1, 2, 3].map((r) => ({ recipient: r, start: 100, end: 820 })),
      },
      party,
      active,
    ),
    '全队',
  )
  // On-field rotating buff with brief swap residual (Bennett field)
  assert.equal(
    describeRowScope(
      {
        kind: 'skill',
        source: 2,
        items: [
          { recipient: 0, start: 0, end: 330 },
          { recipient: 1, start: 300, end: 630 },
          { recipient: 2, start: 600, end: 930 },
        ],
      },
      party,
      active,
    ),
    '前台角色',
  )
  // Off-field multi-character buff
  assert.equal(
    describeRowScope(
      {
        kind: 'skill',
        source: 0,
        items: [
          { recipient: 1, start: 0, end: 300 },
          { recipient: 2, start: 0, end: 300 },
          { recipient: 2, start: 300, end: 600 },
          { recipient: 3, start: 300, end: 600 },
        ],
      },
      party,
      active,
    ),
    '后台角色',
  )
  // Teammates-only buff (all 3 except source)
  assert.equal(
    describeRowScope(
      {
        kind: 'skill',
        source: 0,
        items: [1, 2, 3].map((r) => ({ recipient: r, start: 0, end: 600 })),
      },
      party,
      active,
    ),
    '其余队友',
  )
  assert.equal(
    describeRowScope(
      {
        kind: 'skill',
        source: 0,
        items: [1, 2, 3].map((r) => ({ recipient: r, start: 0, end: 300 })),
      },
      party,
      active,
    ),
    '后台队友',
  )
  // Self buffs: on-field, off-field, mixed
  assert.equal(
    describeRowScope({ kind: 'set', source: 0, items: [{ recipient: 0, start: 50, end: 250 }] }, party, active),
    '自身（前台）',
  )
  assert.equal(
    describeRowScope({ kind: 'set', source: 0, items: [{ recipient: 0, start: 400, end: 800 }] }, party, active),
    '自身（后台）',
  )
  assert.equal(
    describeRowScope({ kind: 'weapon', source: 0, items: [{ recipient: 0, start: 100, end: 500 }] }, party, active),
    '自身',
  )
  // Specific teammate buff
  const recName = party[1].name
  assert.equal(
    describeRowScope({ kind: 'weapon', source: 0, items: [{ recipient: 1, start: 320, end: 500 }] }, party, active),
    `前台 · ${recName}`,
  )
  assert.equal(
    describeRowScope({ kind: 'weapon', source: 0, items: [{ recipient: 1, start: 100, end: 500 }] }, party, active),
    recName,
  )
  // Non-applicable: enemy debuff, shield, instant weapon proc, ledger rows
  assert.equal(
    describeRowScope(
      { kind: 'skill', source: 1, items: [{ recipient: null, target: 1, start: 0, end: 600 }] },
      party,
      active,
    ),
    '',
  )
  assert.equal(
    describeRowScope(
      { kind: 'skill', source: 1, shield: true, items: [{ recipient: 0, start: 0, end: 600 }] },
      party,
      active,
    ),
    '',
  )
  assert.equal(
    describeRowScope({ kind: 'weapon', source: 1, items: [{ recipient: 1, start: 40, end: 41 }] }, party, active),
    '',
  )
  assert.equal(
    describeRowScope({ kind: 'energy', source: 1, items: [{ recipient: 1, start: 0, end: 600 }] }, party, active),
    '',
  )
})

test('timeline renders full-width Scheme C layout with always-on bar, counts, and open active effects', () => {
  const sample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [],
    effects: [
      {
        kind: 'set',
        key: 'tom-4pc',
        source: 0,
        recipient: 0,
        label: '千岩牢固 4件',
        detail: '攻击力 +20%',
        start: 0,
        end: 3600,
      },
      {
        kind: 'skill',
        key: 'odette-snow-swans-dream',
        source: 1,
        recipient: 1,
        label: '雪鹄之梦',
        detail: '星烁反应伤害加成',
        start: 60,
        end: 420,
      },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.match(html, /常驻生效 \(1\)/)
  assert.match(html, /隐藏常驻/)
  assert.match(html, /当前帧生效效果/)
  assert.match(html, /实时面板/)
  assert.match(html, /全部<span[^>]*>2<\/span>/)
  assert.match(html, /雪鹄之梦/)
  assert.ok(attributes(html, 'button.fx-name', 'title').every((v) => v == null))
})

test('timeline drag pan and wheel zoom preserve cursor anchor and clamp within simulation bounds', () => {
  const total = 3600
  // Dragging right (positive deltaPx) shifts viewport toward earlier frames and clamps at 0
  assert.equal(panViewport(600, 1200, total, 200, 800), 300)
  assert.equal(panViewport(100, 1200, total, 800, 800), 0)
  // Dragging left (negative deltaPx) shifts toward later frames and clamps at total - span
  assert.equal(panViewport(2000, 1200, total, -800, 800), 2400)

  // Wheel zoom in keeps the frame under anchorRatio stationary
  const anchorRatio = 0.25
  const anchorBefore = 600 + anchorRatio * 1200
  const zoomedIn = zoomViewport(600, 1200, total, -150, anchorRatio)
  assert.ok(zoomedIn.span < 1200 && zoomedIn.span >= MIN_SPAN_FRAMES)
  assert.ok(Math.abs(zoomedIn.start + anchorRatio * zoomedIn.span - anchorBefore) < 1e-6)

  // Extreme zoom in/out clamps to [MIN_SPAN_FRAMES, total]
  const maxIn = zoomViewport(600, 150, total, -5000, 0.5)
  assert.equal(maxIn.span, MIN_SPAN_FRAMES)
  const maxOut = zoomViewport(600, 2400, total, 5000, 0.5)
  assert.equal(maxOut.span, total)
  assert.equal(maxOut.start, 0)
})

test('classifyWheelGesture keeps vertical scroll on canvas while supporting ruler/pinch zoom and horizontal pan', () => {
  // Plain vertical wheel on canvas must scroll the list/page, not hijack into zoom
  assert.deepEqual(classifyWheelGesture({ deltaX: 0, deltaY: 120, deltaMode: 0 }, 'canvas'), { kind: 'scroll' })
  // Ctrl/Cmd + wheel (and trackpad pinch) zooms on canvas
  assert.deepEqual(classifyWheelGesture({ deltaX: 0, deltaY: -80, deltaMode: 0, ctrlKey: true }, 'canvas'), {
    kind: 'zoom',
    delta: -80,
  })
  assert.deepEqual(classifyWheelGesture({ deltaX: 0, deltaY: 60, deltaMode: 0, metaKey: true }, 'canvas'), {
    kind: 'zoom',
    delta: 60,
  })
  // Horizontal swipe or Shift+wheel pans on canvas
  assert.deepEqual(classifyWheelGesture({ deltaX: 90, deltaY: 10, deltaMode: 0 }, 'canvas'), { kind: 'pan', delta: 90 })
  assert.deepEqual(classifyWheelGesture({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true }, 'canvas'), {
    kind: 'pan',
    delta: 100,
  })
  // Ruler wheel zooms directly on vertical deltaY
  assert.deepEqual(classifyWheelGesture({ deltaX: 0, deltaY: -100, deltaMode: 0 }, 'ruler'), {
    kind: 'zoom',
    delta: -100,
  })
})

test('matchHitEffects pairs active and snapshotted buffs and pickSpanJumpFrame prefers viewport span', () => {
  const rowsMeta = [
    {
      rowKey: 'skill/1/雪鹄之梦',
      kind: 'skill',
      row: {
        source: 1,
        label: '雪鹄之梦',
        items: [{ key: 'odette-snow-swans-dream', start: 60, end: 420 }],
      },
    },
    {
      rowKey: 'set/0/千岩牢固 4件',
      kind: 'set',
      row: {
        source: 0,
        label: '千岩牢固 4件',
        items: [{ key: 'tom-4pc', start: 0, end: 300 }],
      },
    },
    {
      rowKey: 'skill/2/无关效果',
      kind: 'skill',
      row: {
        source: 2,
        label: '无关效果',
        items: [{ key: 'other-buff', start: 0, end: 600 }],
      },
    },
  ]
  const hit = {
    frame: 360,
    applied: [
      { key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦', detail: '+20%' },
      { key: 'tom-4pc', kind: 'set', source: 0, label: '千岩牢固 4件', detail: '攻击力 +20%' },
    ],
  }
  const matched = matchHitEffects(hit, rowsMeta, party)
  assert.equal(matched.size, 2)
  assert.equal(matched.get('skill/1/雪鹄之梦')?.isSnapshot, false)
  // tom-4pc ended at 300 while hit landed at 360 -> detected as snapshotted buff
  assert.equal(matched.get('set/0/千岩牢固 4件')?.isSnapshot, true)
  assert.equal(matched.has('skill/2/无关效果'), false)

  // pickSpanJumpFrame picks the span inside [1200, 2400] rather than yanking to t=60
  const spans = [
    { start: 60, end: 300, instant: false },
    { start: 1500, end: 1800, instant: false },
    { start: 2700, end: 3000, instant: false },
  ]
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 0)?.frame, 1500)
  // Repeated jump cycles to the next span
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 1)?.frame, 2700)
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 2)?.frame, 60)

  // Repeated short labels across different owners retain their character prefix for disambiguation
  const dupSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [],
    effects: [
      { kind: 'skill', key: 'a', source: 0, recipient: 0, label: `${party[0].name} · 爆发`, start: 10, end: 120 },
      { kind: 'skill', key: 'b', source: 1, recipient: 1, label: `${party[1].name} · 爆发`, start: 120, end: 240 },
    ],
  }
  const dupHtml = renderToStaticMarkup(createElement(TimelineView, { sample: dupSample, chars: party, seconds: 60 }))
  assert.ok(dupHtml.includes(`${party[0].name} · 爆发`))
  assert.ok(dupHtml.includes(`${party[1].name} · 爆发`))

  // Inverse attribution: hitsMatchingEffect returns only visible hits consuming the focused buff
  const h1 = {
    frame: 200,
    damage: 50000,
    applied: [{ key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦' }],
  }
  const h2 = {
    frame: 240,
    damage: 10000,
    applied: [{ key: 'other-buff', kind: 'skill', source: 2, label: '无关效果' }],
  }
  const h3 = {
    frame: 900,
    damage: 40000,
    applied: [{ key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦' }],
  }
  const matchedHits = hitsMatchingEffect(
    [
      { frame: 200, data: [h1] },
      { frame: 240, data: [h2] },
      { frame: 900, data: [h3] },
    ],
    0,
    600,
    rowsMeta[0],
    party,
  )
  assert.equal(matchedHits?.size, 1)
  assert.equal(matchedHits?.has(h1), true)
  assert.equal(matchedHits?.has(h2), false)
  assert.equal(matchedHits?.has(h3), false)
})

test('frost stays anchored while the snowflake and release target adapt to the visible interval', () => {
  const view = { start: 100, span: 200, width: 400, total: 600 }
  const layout = (start: number, end: number) => frostLayout({ start, end }, view)
  const left = layout(80, 120)
  assert.equal(left.x0, -40)
  assert.equal(left.snowflakeX, 20)
  assert.equal(left.releaseX, 40)
  assert.equal(layout(80, 108).releaseX, 16)
  assert.equal(layout(80, 108).snowflakeX, null)
  assert.equal(layout(80, 107).releaseX, null)
  const right = layout(260, 330)
  assert.equal(right.x1, 460)
  assert.equal(right.snowflakeX, 360)
  assert.equal(right.releaseX, null)
  assert.equal(layout(80, 340).snowflakeX, 200)
  const final = frostLayout({ start: 450, end: 600 }, { ...view, start: 400 })
  assert.equal(final.openEnd, true)
  assert.equal(final.releaseX, null)
})

test('timeline renders frost-seal state on sealed teammates and self-sealed archon at active frame', () => {
  const teamSealSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [{ index: 0, element: 'cryo', ability: 'attack', frame: 200, target: 1, damage: 80000 }],
    effects: [
      {
        kind: 'skill',
        key: 'anastasya-sealed',
        source: 0,
        recipient: 1,
        label: '封存',
        detail: '暂时无法切入',
        start: 150,
        end: 360,
      },
      {
        kind: 'skill',
        key: 'anastasya-sealed',
        source: 0,
        recipient: 2,
        label: '封存',
        detail: '暂时无法切入',
        start: 150,
        end: 360,
      },
    ],
  }
  const teamHtml = renderToStaticMarkup(
    createElement(TimelineView, { sample: teamSealSample, chars: party, seconds: 60 }),
  )
  const releasedHtml = renderToStaticMarkup(
    createElement(TimelineView, { sample: { ...teamSealSample, effects: [] }, chars: party, seconds: 60 }),
  )
  const portraits = (html: string) => attributes(html, '.rotation-member-label .rotation-face', 'class')
  assert.equal(portraits(teamHtml).length, party.length)
  assert.deepEqual(portraits(teamHtml), portraits(releasedHtml))
  assert.equal(teamHtml.match(/rotation-frost-frame/g)?.length, 2)
  assert.equal(teamHtml.match(/rotation-snow/g)?.length, 2)
  assert.doesNotMatch(releasedHtml, /rotation-snow|rotation-frost-frame/)
  assert.match(teamHtml, /冰封封存中/)
  assert.equal(teamHtml.match(/跳至解封帧/g)?.length, 1)
  assert.match(teamHtml, /解封 6\.00s/)
  assert.match(teamHtml, /冰封 2人/)
  const clipped = { ...teamSealSample, effects: teamSealSample.effects.map((e) => ({ ...e, end: 3600 })) }
  const endHtml = renderToStaticMarkup(createElement(TimelineView, { sample: clipped, chars: party, seconds: 60 }))
  assert.match(endHtml, /持续至结束/)
  assert.doesNotMatch(endHtml, /跳至解封帧/)

  const selfSealSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [{ index: 1, element: 'cryo', ability: 'skill', frame: 200, target: 1, damage: 60000 }],
    effects: [
      {
        kind: 'skill',
        key: 'anastasya-sealed',
        source: 0,
        recipient: 0,
        label: '封存',
        detail: '暂时无法切入',
        start: 150,
        end: 360,
      },
    ],
  }
  const selfHtml = renderToStaticMarkup(
    createElement(TimelineView, { sample: selfSealSample, chars: party, seconds: 60 }),
  )
  assert.equal(selfHtml.match(/rotation-frost-frame/g)?.length, 1)
  assert.deepEqual(portraits(selfHtml), portraits(releasedHtml))
  assert.equal(selfHtml.match(/rotation-snow/g)?.length, 1)
  assert.match(selfHtml, /慈爱自封中/)
})

test('timeline frost decorations stay out of the portrait and text layout at every breakpoint', () => {
  const css = readFileSync(resolve(import.meta.dir, '../ui/src/styles/rotation.css'), 'utf8')
  assert.match(css, /\.rotation-frost-frame\s*\{[^}]*position: absolute/)
  assert.match(css, /\.rotation-snow\s*\{[^}]*position: absolute/)
  for (const [, selector, rules] of css.matchAll(/(\.rotation-member-sealed[^{]+)\{([^}]+)\}/g)) {
    if (selector.includes('::')) continue
    assert.doesNotMatch(rules, /(?:width|height|padding|margin|gap|font|clip-path|transform|scale)[\w-]*:/, selector)
  }
})

test('the compact overview counts matches beyond its first seven rows and inside folded effects', () => {
  const sample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [
      {
        index: 2,
        element: 'electro',
        ability: 'skill',
        frame: 367,
        target: 1,
        damage: 9450,
        applied: ['visible', 'hidden', 'constant'].map((key) => ({
          key,
          kind: 'skill',
          source: 2,
          label: key,
          detail: '元素精通 +120',
        })),
      },
    ],
    effects: ['visible', 'a', 'b', 'c', 'd', 'e', 'f', 'hidden', 'constant'].map((key, i) => ({
      key,
      kind: 'skill',
      source: 2,
      recipient: 2,
      label: key === 'visible' ? party[2].name + ' · 1阶突破天赋 · 基准承压测验' : key,
      start: key === 'constant' ? 0 : 60 + i,
      end: key === 'constant' ? 3600 : 400,
    })),
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.match(html, /本击 3<span[^>]*> · 可见 1/)
  assert.match(html, />基准承压测验<\/span>/)
  assert.match(html, /常驻生效 \(1\)/)
})

test('editing another character after swapping teammates preserves valid unlocks (Venti hexerei=false & Cyno revelation=false)', () => {
  const makeMember = (id: string) => build(character(id)!, catalog)

  const state = initial(catalog, '雷神国家队')
  state.team = ['venti', 'fischl', 'odette', 'bennett'].map(makeMember)

  let slots = state.team.map((m) => makeSlotDraft(m, m.id))
  slots[0].draft.unlocks = { ...slots[0].draft.unlocks, hexerei: false }
  state.team = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  const savedOdette = structuredClone(state.team[2])
  state.team[2] = makeMember('xiangling')
  const afterSwap = prepare(state)
  assert.match(afterSwap.base, /venti char [^\n]*hexerei=0/)

  const beforeVentiJson = JSON.stringify(state.team[0])
  slots = state.team.map((m) => makeSlotDraft(m, m.id))
  slots[2].draft.cons = '4'
  slots[3].draft.cons = '5'
  const nextTeam = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  // Venti must not be treated as a modified slot or have unlocks wiped
  assert.equal(JSON.stringify(nextTeam[0]), beforeVentiJson)
  state.team = nextTeam
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  state.team[2] = savedOdette
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })
  const cov = coverage(
    state.team.map((c) => ({ ...character(c.id), unlocks: c.unlocks, cons: c.cons })),
    null,
  )
  assert.ok(cov.labels.includes('魔导 1 人 · 未达双魔导'))
  const restored = prepare(state)
  assert.match(restored.base, /venti char [^\n]*hexerei=0/)

  const cynoTeam = ['cyno', 'fischl', 'xingqiu', 'nahida'].map(makeMember)
  let cynoSlots = cynoTeam.map((m) => makeSlotDraft(m, m.id))
  cynoSlots[0].draft.unlocks = { ...cynoSlots[0].draft.unlocks, revelation: false }
  let savedCynoTeam: any[] = cynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  savedCynoTeam[2] = makeMember('odette')
  cynoSlots = savedCynoTeam.map((m) => makeSlotDraft(m, m.id))
  cynoSlots[1].draft.cons = '6'
  savedCynoTeam = savedCynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  assert.deepEqual(savedCynoTeam[0].unlocks, { revelation: false })
})

test('summarizeRowDetail combines multi-element shred details without duplicating decaying single-key buffs', () => {
  const xilonenRow = {
    items: [
      { key: 'xilonen-e-shred-cryo', detail: '冰抗性 -33%', start: 90, end: 990 },
      { key: 'xilonen-e-shred-pyro', detail: '火抗性 -33%', start: 90, end: 990 },
    ],
  }
  assert.equal(summarizeRowDetail(xilonenRow, 300, false), '冰抗性 -33% · 火抗性 -33%')
  assert.equal(summarizeRowDetail(xilonenRow, 1200, false), '冰抗性 -33% · 火抗性 -33%')

  const citlaliRow = {
    items: [
      { key: 'citlali-a1-hydro', detail: '水抗性 -20%', start: 240, end: 960 },
      { key: 'citlali-a1-pyro', detail: '火抗性 -20%', start: 240, end: 960 },
    ],
  }
  assert.equal(summarizeRowDetail(citlaliRow, 472, false), '水抗性 -20% · 火抗性 -20%')
  assert.equal(summarizeRowDetail(citlaliRow, 0, false), '水抗性 -20% · 火抗性 -20%')

  const mavuikaA4Row = {
    items: [
      { key: 'mavuika-a4-buff', detail: '伤害加成 +40%', start: 400, end: 460 },
      { key: 'mavuika-a4-buff', detail: '伤害加成 +38%', start: 460, end: 520 },
      { key: 'mavuika-a4-buff', detail: '伤害加成 +36%', start: 520, end: 580 },
    ],
  }
  assert.equal(summarizeRowDetail(mavuikaA4Row, 472, false), '伤害加成 +38%')
  assert.equal(summarizeRowDetail(mavuikaA4Row, 0, false), '伤害加成 +40%')

  assert.equal(summarizeRowDetail(xilonenRow, 300, true), '冰抗性 -33%')
  assert.equal(summarizeRowDetail({ detail: '默认说明', items: [] }, 300, false), '默认说明')

  // Upgrades legacy cached Favonius and Noblesse 2pc strings on the fly
  const favRow = {
    items: [{ key: 'favoniussword', source: 1, start: 43, end: 44, detail: '瞬时触发 · 产生微粒' }],
  }
  assert.equal(
    summarizeRowDetail(favRow, 43, false, [
      { type: 'particle', key: 'favonius-xilonen', source: 1, produced: 43, count: 3, element: 'none' },
    ]),
    '瞬时触发 · 产生 3 颗无色微粒',
  )
  assert.equal(summarizeRowDetail(favRow, 43, false), '瞬时触发 · 产生 3 颗无色微粒')

  const nob2Row = {
    items: [{ key: 'nob-2pc', detail: '伤害加成 +20%', start: 201, end: 202 }],
  }
  assert.equal(summarizeRowDetail(nob2Row, 201, false), '元素爆发伤害加成 +20%')
})

test('isValidCharacterLevel and prepare enforce 1-90, 95, 100', () => {
  for (const lvl of [1, 20, 80, 90, 95, 100]) {
    assert.equal(isValidCharacterLevel(lvl), true, `expected ${lvl} valid`)
  }
  for (const lvl of [0, -1, 91, 94, 96, 99, 101, 89.5, Number.NaN]) {
    assert.equal(isValidCharacterLevel(lvl), false, `expected ${lvl} invalid`)
  }
  const state = initial(catalog, '火神融化')
  state.team[0].level = 95
  assert.match(prepare(state).base, /mavuika char lvl=95\/100/)
  state.team[0].level = 100
  assert.match(prepare(state).base, /mavuika char lvl=100\/100/)
  state.team[0].level = 93
  assert.throws(() => prepare(state), /角色等级应为 1 到 90 的整数，或 95、100/)
})

test('validateSlotDraft checks level, hp, cons, talents, weapon, refine and artifacts', () => {
  const bennett = character('bennett')!
  const skyward = catalog.weapons.find((w) => w.id === 'skywardblade')!
  const dull = catalog.weapons.find((w) => w.id === 'dullblade')!
  const baseBuild = build(bennett, catalog)
  const validSlot = makeSlotDraft(baseBuild, bennett.id)
  assert.equal(validateSlotDraft(validSlot, bennett, skyward).firstError, '')

  const withDraft = (patch: Record<string, any>) => ({
    ...validSlot,
    draft: { ...validSlot.draft, ...patch },
  })

  // Level 1-90, 95, 100
  assert.equal(validateSlotDraft(withDraft({ level: '95' }), bennett, skyward).firstError, '')
  assert.equal(validateSlotDraft(withDraft({ level: '100' }), bennett, skyward).firstError, '')
  assert.ok(validateSlotDraft(withDraft({ level: '93' }), bennett, skyward).fields.level)
  assert.ok(validateSlotDraft(withDraft({ level: '105' }), bennett, skyward).fields.level)

  // HP %
  assert.ok(validateSlotDraft(withDraft({ hp: '0' }), bennett, skyward).fields.hp)
  assert.ok(validateSlotDraft(withDraft({ hp: '101' }), bennett, skyward).fields.hp)

  // Cons (standard + Aloy)
  assert.ok(validateSlotDraft(withDraft({ cons: '7' }), bennett, skyward).fields.cons)
  const aloy = character('aloy')!
  const aloySlot = makeSlotDraft(build(aloy, catalog), aloy.id)
  assert.ok(
    validateSlotDraft(
      { ...aloySlot, draft: { ...aloySlot.draft, cons: '1' } },
      aloy,
      catalog.weapons.find((w) => w.id === aloySlot.draft.weapon)!,
    ).fields.cons,
  )

  // Talents 1-10
  assert.ok(validateSlotDraft(withDraft({ talents: ['0', '9', '9'] }), bennett, skyward).fields.talents[0])
  assert.ok(validateSlotDraft(withDraft({ talents: ['9', '11', '9'] }), bennett, skyward).fields.talents[1])

  // Weapon level (90 for 5-star, 70 for 1-2 star)
  assert.ok(validateSlotDraft(withDraft({ weaponLevel: '91' }), bennett, skyward).fields.weaponLevel)
  assert.ok(validateSlotDraft(withDraft({ weaponLevel: '71' }), bennett, dull).fields.weaponLevel)

  // Refine 1-5
  assert.ok(validateSlotDraft(withDraft({ refine: '6' }), bennett, skyward).fields.refine)
  assert.ok(validateSlotDraft(withDraft({ refine: '0' }), bennett, skyward).fields.refine)

  // Artifact main stat out of range & negative/NaN substat
  const badMainPieces = structuredClone(validSlot.draft.pieces)
  badMainPieces[0].value = 99999
  assert.ok(validateSlotDraft(withDraft({ pieces: badMainPieces }), bennett, skyward).pieceMainErrors.has(0))

  const badSubPieces = structuredClone(validSlot.draft.pieces)
  badSubPieces[0].subs[0][1] = -5
  assert.ok(validateSlotDraft(withDraft({ pieces: badSubPieces }), bennett, skyward).pieceSubErrors.has('0-0'))

  const nanSubPieces = structuredClone(validSlot.draft.pieces)
  nanSubPieces[0].subs[0][1] = ''
  assert.ok(validateSlotDraft(withDraft({ pieces: nanSubPieces }), bennett, skyward).pieceSubErrors.has('0-0'))
})

test('validateBattleSettings checks duration, delay, particleDelay, enemyLvl, spacing and resistance', () => {
  const baseForm = {
    duration: '60',
    delay: '12',
    particleDelay: '100',
    particles: '0',
    enemyLvl: '100',
    count: '2',
    spacing: '1.5',
    res: { pyro: '10', hydro: '10', electro: '10', cryo: '10', dendro: '10', anemo: '10', geo: '10', physical: '10' },
  }
  assert.equal(validateBattleSettings(baseForm).firstError, '')
  assert.ok(validateBattleSettings({ ...baseForm, duration: '15' }).errors.duration)
  assert.ok(validateBattleSettings({ ...baseForm, delay: '61' }).errors.delay)
  assert.ok(validateBattleSettings({ ...baseForm, particleDelay: '0' }).errors.particleDelay)
  assert.ok(validateBattleSettings({ ...baseForm, enemyLvl: '201' }).errors.enemyLvl)
  assert.ok(validateBattleSettings({ ...baseForm, spacing: '1.2' }).errors.spacing)
  assert.ok(validateBattleSettings({ ...baseForm, count: '1', spacing: '1.0' }).errors.spacing === undefined)
  assert.ok(validateBattleSettings({ ...baseForm, res: { ...baseForm.res, pyro: '301' } }).resErrors.pyro)
  assert.ok(validateBattleSettings({ ...baseForm, res: { ...baseForm.res, cryo: '-101' } }).resErrors.cryo)
})

test('InputNumber and ConstellationSlider render expected controls and starry track', () => {
  const numHtml = renderToStaticMarkup(
    createElement(InputNumber, {
      id: 'test-talent',
      'aria-label': '元素战技',
      min: 1,
      max: 10,
      value: '10',
      onValueChange: () => {},
    }),
  )
  assert.match(numHtml, /减少元素战技/)
  assert.match(numHtml, /增加元素战技/)
  assert.match(numHtml, /disabled=""/)

  // Pure helper contracts matching canvas-agent's ThinkingEffortSlider
  assert.ok(constellationFillGradient(0, 6).includes('hsl(208 100% 62%)'))
  assert.notEqual(constellationFillGradient(2, 6), constellationFillGradient(0, 6))
  assert.equal(constellationFillGradient(6, 6), CS_MAX_GRADIENT)
  assert.equal(constellationAccentColor(6, 6), '#8b5cf6')
  assert.equal(constellationAccentColor(3, 6), '#2563eb')
  assert.equal(constellationMotionEnergy(0), 1)
  assert.equal(constellationMotionEnergy(0.5), 1.45)
  assert.equal(constellationMotionEnergy(1), 1.9)
  assert.equal(shouldBurstIntoMax(5, 6, 6), true)
  assert.equal(shouldBurstIntoMax(6, 6, 6), false)
  assert.equal(shouldBurstIntoMax(6, 5, 6), false)
  assert.equal(CS_BURST_SPARKS.length, 16)
  assert.ok(Math.min(...CS_BURST_SPARKS.map((s) => s.x)) < 0 && Math.max(...CS_BURST_SPARKS.map((s) => s.x)) > 0)
  assert.ok(Math.min(...CS_BURST_SPARKS.map((s) => s.y)) < 0 && Math.max(...CS_BURST_SPARKS.map((s) => s.y)) > 0)

  const midHtml = renderToStaticMarkup(
    createElement(ConstellationSlider, {
      'aria-label': '命座等级',
      value: 3,
      max: 6,
      onValueChange: () => {},
    }),
  )
  assert.match(midHtml, /type="range"/)
  assert.match(midHtml, /cs-slider-fill/)
  assert.match(midHtml, /cs-slider-thumb/)
  assert.match(midHtml, /cs-slider-stars-a/)
  assert.match(midHtml, /cs-slider-stars-b/)
  assert.match(midHtml, /cs-slider-stars-c/)
  assert.match(midHtml, /cs-slider-stop-pill/)
  assert.match(midHtml, /data-max-tier="false"/)
  assert.match(midHtml, /--cs-slider-energy:1\.45/)
  assert.doesNotMatch(midHtml, /cs-slider-burst/)

  const maxHtml = renderToStaticMarkup(
    createElement(ConstellationSlider, {
      'aria-label': '命座等级',
      value: 6,
      max: 6,
      onValueChange: () => {},
    }),
  )
  assert.match(maxHtml, /data-max-tier="true"/)
  assert.match(maxHtml, /--cs-slider-energy:1\.9/)
  assert.match(maxHtml, /#a855f7/)
  // Initial render on C6 must stay quiet (burst only fires on climb)
  assert.doesNotMatch(maxHtml, /cs-slider-burst/)

  const css = readFileSync(resolve(import.meta.dir, '../ui/src/styles/shadcn.css'), 'utf8')
  assert.match(css, /\.cs-slider-fill/)
  assert.match(css, /@keyframes cs-slider-star-drift/)
  assert.match(css, /@keyframes cs-slider-star-drift-b/)
  assert.match(css, /@keyframes cs-slider-star-drift-c/)
  assert.match(css, /@keyframes cs-slider-burst-spark/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/)
})

test('styles load artwork from files, since the content policy refuses data URLs', () => {
  for (const name of ['shadcn', 'lab', 'rotation']) {
    const css = readFileSync(resolve(import.meta.dir, `../ui/src/styles/${name}.css`), 'utf8')
    assert.ok(!/url\(["']?data:/.test(css), name)
    for (const [, file] of css.matchAll(/url\(["']?\/([^)"']+)/g)) {
      assert.ok(existsSync(resolve(import.meta.dir, '../public', file)), file)
    }
  }
})

test('the running simulation announces its progress in the page language', () => {
  const shown = { stage: 'timing', done: 10, total: 20, label: '反应与循环时机优化' }
  const members = [{ id: 'ayaka', element: 'cryo' }]
  const theatre = () => renderToStaticMarkup(createElement(SearchTheatre, { members, shown, finished: false }))
  assert.match(theatre(), /role="progressbar" aria-label="反应与循环时机优化"[^>]*aria-valuenow="49"/)
  setLocale('en', false)
  try {
    assert.match(theatre(), /aria-label="Tuning reaction timing"/)
  } finally {
    setLocale('zh-CN', false)
  }
})

test('overall progress never moves back from one search stage to the next', () => {
  // Every stage the search reports, in the order it reports them
  const source = readFileSync(resolve(import.meta.dir, '../lib/simulation/search.ts'), 'utf8')
  const calls = [...source.matchAll(/(?:emit|evaluate)\(([^,\n]+),/g)].flatMap(([, stage]) =>
    [...stage.matchAll(/'(\w+)'/g)].map((m) => m[1]),
  )
  assert.ok(calls.length >= 8)
  for (const stage of calls) assert.ok(overallPercent({ stage, done: 1, total: 1 }) <= 100, stage)
  const order = ['start', 'initial', 'refine', 'observe', 'timing', 'adaptive', 'policy', 'combine', 'retest', 'sample']
  assert.deepEqual(
    [...new Set(calls)].filter((stage) => !order.includes(stage)),
    [],
  )
  let last = 0
  for (const stage of order) {
    for (const done of stage === 'start' ? [0] : [0, 1, 2]) {
      const percent = overallPercent({ stage, done, total: 2 })
      assert.ok(percent >= last, `${stage} ${done}`)
      last = percent
    }
  }
  assert.equal(last, 100)
})

test('TeamCards keeps artifact set counts outside truncation for 4pc, 2pc, and 2+2 builds', () => {
  const state = initial(catalog, '火神融化')
  // Slot 0: 4pc, Slot 1: 2+2, Slot 2: 2pc only, Slot 3: no set
  state.team[1].sets = ['scrolloftheheroofcindercity', 'noblesseoblige']
  state.team[2].sets = ['noblesseoblige']
  state.team[3].sets = []
  const html = teamCards(state)
  assert.match(html, /class="lab-gear-count">×4<\/span>/)
  assert.match(html, /class="lab-gear-pair"/)
  assert.match(html, /class="lab-gear-count">2\+2<\/span>/)
  assert.match(html, /class="lab-gear-count">×2<\/span>/)
  assert.match(html, />无套装<\/span>/)
})

test('ActionToast centers at bottom on desktop so it does not cover the right-aligned More Analysis button', () => {
  const html = renderToStaticMarkup(
    createElement(ActionToast, { toast: { id: 1, text: '已取消当前模拟' }, onDismiss() {} }),
  )
  assert.match(html, /justify-center/)
  assert.doesNotMatch(html, /sm:right-5|sm:justify-end/)
})

test('RankingTab labels retested-first ordering and divides retested from search-stage rows', () => {
  const data = {
    engine: 'Genshin Axis',
    version: 'test',
    config: '',
    firstPass: 95000,
    refined: 2,
    close: false,
    optimization: {
      initialCount: 4,
      timed: 2,
      leaders: 1,
      traced: 1,
      retested: true,
      retestCount: 2,
      initial: { sd: 500, characters: party.map(() => ({ actions: { skill: 4, burst: 3 }, reactions: {} })) },
    },
    ranking: [
      { driver: party[0].id, title: '主轴', order: party.map((c) => c.id), dps: 111927, sd: 500, retested: true },
      { driver: party[0].id, title: '次轴', order: party.map((c) => c.id), dps: 93679, sd: 500, retested: true },
      { driver: party[0].id, title: '搜索轴', order: party.map((c) => c.id), dps: 111828, sd: 500, retested: false },
    ],
    best: {
      driver: party[0].id,
      title: '主轴',
      reason: '测试',
      dps: 111927,
      total: 6715620,
      q1: 110000,
      q3: 113000,
      sd: 500,
      iterations: 48,
      duration: 60,
      bucketFrames: 60,
      damage: Array(60).fill(111927),
      warnings: {},
      characters: party.map((c, idx) => ({
        id: c.id,
        dps: idx === 0 ? 90000 : 7309,
        field: idx === 0 ? 30 : 10,
        actions: { skill: 4, burst: 3 },
        reactions: {},
        sources: {},
        snapshot: Array(12).fill(0),
        energy: 0,
      })),
    },
    sample: { seed: 1, dps: 111927, totalDamage: 6715620, trace: { frames: 3600 }, effects: [], actions: [], hits: [] },
  }
  const html = renderToStaticMarkup(
    createElement(ReportView, { data, chars: party, baseline: null, tab: 'ranking', setTab() {} }),
  )
  assert.match(html, /已复测候选在前，按平均 DPS 排名/)
  assert.match(html, /class="lab-rank-divider">以下为搜索阶段均值，未独立复测<\/li>/)
  assert.ok(html.indexOf('93,679') < html.indexOf('lab-rank-divider'))
  assert.ok(html.indexOf('lab-rank-divider') < html.indexOf('111,828'))
})

test('CalculatorHeader splits validation into its own menu and keeps mobile nav & undo labeled', () => {
  const headerHtml = renderToStaticMarkup(
    createElement(CalculatorHeader, {
      presetName: '火神融化',
      element: 'pyro',
      runtime: { mode: 'native', wasm: { buildId: 'test' } },
      wasm: false,
      onPreset() {},
      onImport() {},
      onArchive() {},
      onHelp() {},
    }),
  )
  assert.match(headerHtml, /aria-label="核验"[\s\S]*>核验<\/span>/)
  assert.match(headerHtml, /class="lab-nav-mobile"[^>]*aria-label="菜单"[\s\S]*>菜单<\/span>/)
  assert.doesNotMatch(headerHtml, /保存队伍/)

  const toolbarHtml = renderToStaticMarkup(
    createElement(TeamToolbar, {
      expanded: false,
      starts: [false, false, false, false],
      canUndo: true,
      panelsExpanded: false,
      onToggle() {},
      onTier() {},
      onEmpty() {},
      onTogglePanels() {},
      onUndo() {},
      onSave() {},
    }),
  )
  assert.match(toolbarHtml, /aria-label="撤销"[\s\S]*<span>撤销<\/span>/)
  assert.doesNotMatch(toolbarHtml, /hidden sm:inline[^>]*>撤销/)
})

test('UpgradeComparePanel button count matches selected options while noting total with current build', () => {
  const team = initial(catalog, '火神融化')
  const html = renderToStaticMarkup(
    createElement(UpgradeComparePanel, {
      state: team,
      db: catalog,
      slot: 0,
      onSlotChange() {},
      busy: false,
      conditionsKey: '',
      currentResult: null,
      async runEvaluate() {},
      async runSimulate() {},
      onApplyVariant() {},
    }),
  )
  // Default Mavuika (C0, Signature R1): C1, C2, 4★ ref -> 3 selected options, 4 total incl. current build
  assert.match(html, /含当前配装共 4 组/)
  assert.match(html, /开始对比（3 档）/)
})

test('buildPickerEntries collapses multiple Travelers into one entry except in the saved roster tab', () => {
  const allEntries = buildPickerEntries(catalog.characters, '', 'mavuika')
  const travelerEntries = allEntries.filter((e) => e.kind === 'traveler')
  assert.equal(travelerEntries.length, 1)
  assert.equal(travelerEntries[0].variants.length, 14)
  assert.equal(allEntries.length, catalog.characters.length - 13)

  // Selecting a specific traveler keeps them as primary portrait
  const activeEntries = buildPickerEntries(catalog.characters, '', 'luminecryo')
  assert.equal(activeEntries.find((e) => e.kind === 'traveler')?.primary.id, 'luminecryo')

  // Roster tab keeps saved Traveler forms directly visible
  const savedTravelers = catalog.characters.filter((c) => c.id === 'aethercryo' || c.id === 'luminepyro')
  assert.equal(
    buildPickerEntries(savedTravelers, 'roster', 'mavuika').every((e) => e.kind === 'char'),
    true,
  )

  // Single matching Traveler (e.g. exact search) stays a direct pick
  const single = catalog.characters.filter((c) => c.id === 'aethercryo')
  assert.equal(buildPickerEntries(single, '', 'mavuika')[0]?.kind, 'char')
})

test('SearchTheatre can be dismissed while running and uncovered runs keep TeamCards interactive', () => {
  const shown = { stage: 'timing', done: 10, total: 20, label: '反应与循环时机优化', elapsedMs: 3200, bestDps: 98000 }
  const theatreHtml = renderToStaticMarkup(
    createElement(SearchTheatre, {
      members: [{ id: 'mavuika', element: 'pyro' }],
      shown,
      finished: false,
      onDismiss() {},
    }),
  )
  assert.match(theatreHtml, /class="lab-theatre-hide"[^>]*>[\s\S]*?收起进度<\/button>/)

  const state = initial(catalog, '火神融化')
  const uncoveredConsole = renderToStaticMarkup(
    createElement(CommandBar, {
      state,
      simulation: {
        members: state.team.map((c) => character(c.id)),
        result: null,
        status: 'running',
        progress: shown,
        retesting: false,
        isStale: false,
      },
      leadElement: 'pyro',
      phase: null,
      findChar: character,
      onEndComparison() {},
      onSettings() {},
      onReport() {},
      onRun() {},
      onCancel() {},
      covered: false,
      onShowProgress() {},
    }),
  )
  assert.match(uncoveredConsole, /整体 49%/)
  assert.match(uncoveredConsole, /本轮已尝试 10 \/ 20 套/)
  assert.match(uncoveredConsole, /3\.2s/)
  assert.match(uncoveredConsole, /class="lab-show-progress"[^>]*>[\s\S]*?展开进度<\/button>/)

  const uncoveredCards = renderToStaticMarkup(
    createElement(TeamCards, {
      db: catalog,
      state,
      members: state.team.map((c) => character(c.id)),
      starts: startFlags(state),
      panelsState: { status: 'idle', panels: [] },
      running: true,
      covered: false,
      onMove() {},
      onEdit() {},
      onSwap() {},
      onPanel() {},
      onRetry() {},
    }),
  )
  assert.doesNotMatch(uncoveredCards, /<section[^>]*inert/)
})
