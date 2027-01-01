import { describe, expect, test } from 'bun:test'
import catalog from '../public/catalog.json' with { type: 'json' }
import type { CombatReportData } from '../lib/recording/combat-report.ts'
import {
  actionsFromAnnotatedTsv,
  actionsFromCombatReport,
  actionsFromReplay,
  evaluateTimeline,
  formatTimelineEvalMarkdown,
  matchOrderedTimestamps,
  type TimelineAction,
} from '../lib/recording/timeline-eval.ts'
import {
  attributeFloatingHits,
  type FloatingHit,
  needsNormalChargeIds,
  resolveObservedInputs,
  splitGluedFloatingHits,
} from '../scripts/recording/combat.ts'
import {
  explain,
  fit,
  inputSteps,
  type LogHit,
  type ObservedCast,
  type ObservedInput,
  script,
  type SimAction,
  type SimHit,
  type Simulate,
} from '../scripts/recording/fit.ts'
import type { Stretch } from '../scripts/recording/hud.ts'

describe('obs_keys 物理按键先验接入 fit.ts', () => {
  test('needsNormalChargeIds 区分常规剑枪与允许直接重击的剑枪角色', () => {
    const ids = needsNormalChargeIds(catalog.characters)
    expect(ids.has('hutao')).toBe(true)
    expect(ids.has('keqing')).toBe(true)
    expect(ids.has('zhongli')).toBe(true)
    expect(ids.has('arlecchino')).toBe(false)
    expect(ids.has('furina')).toBe(false)
    expect(ids.has('skirk')).toBe(false)
    expect(ids.has('neuvillette')).toBe(false)
    expect(ids.has('mavuika')).toBe(false)
  })

  test('inputSteps 过滤万叶 E 下落已消费的空中左键、切人前不足前摇的误按，并标记闪重取消', () => {
    const stretches: Stretch[] = [
      { slot: 1, name: '枫原万叶', id: 'kaedeharakazuha', frame: 0, pts: 1.0, end: 4.0 },
      { slot: 2, name: '玛薇卡', id: 'mavuika', frame: 180, pts: 4.0, end: 10.0 },
    ]
    const casts: ObservedCast[] = [
      {
        action: 'E',
        slot: 1,
        name: '枫原万叶',
        id: 'kaedeharakazuha',
        frame: 30,
        pts: 1.5,
        plunge: true,
        icon: 1,
        cooldown: null,
        status: 'observed',
        reason: 'cooldown',
      },
      {
        action: 'Q',
        slot: 2,
        name: '玛薇卡',
        id: 'mavuika',
        frame: 192,
        pts: 4.2,
        icon: null,
        cooldown: null,
        status: 'observed',
        reason: 'cutscene',
      },
    ]
    const inputs: ObservedInput[] = [
      // Consumed by Kazuha's E -> high_plunge mid-air window [1.5s, 2.3s]
      { kind: 'attack', id: 'kaedeharakazuha', pts: 1.9, duration: 0.1 },
      // Pressed 0.04s before swap at 4.0s -> cannot finish windup before swap
      { kind: 'attack', id: 'kaedeharakazuha', pts: 3.96, duration: 0.08 },
      // Mavuika dash immediately followed by held charge -> chargeCancel = true
      { kind: 'dash', id: 'mavuika', pts: 6.0, duration: 0.12 },
      { kind: 'charge', id: 'mavuika', pts: 6.22, duration: 1.8 },
    ]

    const steps = inputSteps(stretches, casts, inputs, 1.0, 9.0, new Set(['kaedeharakazuha']))
    expect(steps).toHaveLength(2)
    expect(steps[0]).toMatchObject({ kind: 'dash', id: 'mavuika', frame: 300, chargeCancel: true, input: true })
    expect(steps[1]).toMatchObject({
      kind: 'attack',
      id: 'mavuika',
      frame: 313,
      charge: true,
      holdFrames: 108,
      input: true,
    })

    const gcsl = script(steps, 'kaedeharakazuha')
    expect(gcsl).toContain('mavuika dash[charge_cancel=1];')
    expect(gcsl).toContain('while .mavuika.onfield > 0 && .mavuika.nightsoul.state > 0')
  })

  test('剑枪角色物理长按重击生成前置普攻守卫，飘字漏检时仍保留物理按键确认的连段', async () => {
    const stretches: Stretch[] = [{ slot: 1, name: '胡桃', id: 'hutao', frame: 0, pts: 0, end: 5 }]
    const casts: ObservedCast[] = [
      {
        action: 'E',
        slot: 1,
        name: '胡桃',
        id: 'hutao',
        frame: 12,
        pts: 0.2,
        icon: 1,
        cooldown: null,
        status: 'observed',
        reason: 'icon-changed',
      },
    ]
    const inputs: ObservedInput[] = [
      { kind: 'charge', id: 'hutao', pts: 0.6, duration: 0.45 },
      { kind: 'dash', id: 'hutao', pts: 1.35, duration: 0.12 },
      { kind: 'charge', id: 'hutao', pts: 1.65, duration: 0.45 },
      { kind: 'jump', id: 'hutao', pts: 2.4, duration: 0.12 },
    ]

    const seenScripts: string[] = []
    const mockSim: Simulate = async (text) => {
      seenScripts.push(text)
      const actions: SimAction[] = [
        { frame: 12, id: 'hutao', action: 'skill' },
        { frame: 36, id: 'hutao', action: 'attack' },
        { frame: 48, id: 'hutao', action: 'charge' },
        { frame: 81, id: 'hutao', action: 'dash' },
        { frame: 99, id: 'hutao', action: 'attack' },
        { frame: 111, id: 'hutao', action: 'charge' },
        { frame: 144, id: 'hutao', action: 'jump' },
      ]
      const hits: SimHit[] = [
        {
          frame: 44,
          sourceFrame: 36,
          id: 'hutao',
          element: 'pyro',
          damage: 12500,
          ability: 'Normal 0',
          tag: 1,
          crit: true,
          calc: { cr: 0.7, cd: 1.5 },
        },
        {
          frame: 62,
          sourceFrame: 48,
          id: 'hutao',
          element: 'pyro',
          damage: 58000,
          ability: 'Charge Attack',
          tag: 2,
          crit: true,
          calc: { cr: 0.7, cd: 1.5 },
        },
        // Second N1 + CA also land in simulation, EVEN THOUGH OCR missed the second N1 floating number!
        {
          frame: 107,
          sourceFrame: 99,
          id: 'hutao',
          element: 'pyro',
          damage: 12500,
          ability: 'Normal 0',
          tag: 1,
          crit: true,
          calc: { cr: 0.7, cd: 1.5 },
        },
        {
          frame: 125,
          sourceFrame: 111,
          id: 'hutao',
          element: 'pyro',
          damage: 58000,
          ability: 'Charge Attack',
          tag: 2,
          crit: true,
          calc: { cr: 0.7, cd: 1.5 },
        },
      ]
      return { actions, hits }
    }

    // OCR missed the 2nd N1 (t=1.78s), leaving only 3 logged floating numbers
    const partialLog: LogHit[] = [
      { time: 0.73, id: 'hutao', element: 'pyro', damage: 12500 },
      { time: 1.03, id: 'hutao', element: 'pyro', damage: 58000 },
      { time: 2.08, id: 'hutao', element: 'pyro', damage: 58000 },
    ]

    const res = await fit(partialLog, stretches, casts, 0, 4, mockSim, undefined, [], {
      inputs,
      needsNormal: new Set(['hutao']),
      trustCastHold: true,
    })
    const finalScript = script(res.steps, 'hutao')
    expect(finalScript).toContain('if .hutao.normal == 1 { hutao attack; } if .hutao.charge.ready { hutao charge; }')
    expect(finalScript).toContain('hutao dash;')
    expect(finalScript).toContain('hutao jump;')
    expect(seenScripts.length).toBeGreaterThan(0)
    const explained = explain(partialLog, res)
    // Both N1C combos (4 swings total) are preserved despite the missing 2nd N1 floating hit!
    expect(explained.attacks.map((a) => [a.frame, a.charged])).toEqual([
      [36, false],
      [48, true],
      [99, false],
      [111, true],
    ])
    expect(explained.hits.every((h) => h.status === 'matched')).toBe(true)
  })

  test('resolveObservedInputs 与 attributeFloatingHits 利用物理普攻触发后台协同归属', async () => {
    const stretches: Stretch[] = [{ slot: 1, name: '胡桃', id: 'hutao', frame: 0, pts: 1.0, end: 5.0 }]
    const known = new Map([
      ['胡桃', 'hutao'],
      ['夜兰', 'yelan'],
    ])
    const obsInputs = resolveObservedInputs(
      [{ kind: 'attack', key: 'LMB', slot: 1, frame: 90, pts: 1.5, duration: 0.08 }],
      stretches,
      ['胡桃', '夜兰', null, null],
      known,
      1.0,
      5.0,
    )
    expect(obsInputs).toEqual([{ kind: 'attack', id: 'hutao', pts: 1.5, duration: 0.08, frame: 90 }])

    const simulate: Simulate = async (text) => {
      // Base replay only fires Yelan's coordinated Exquisite Throw when Hu Tao's attack is in baseSteps!
      const hasAttack = text.includes('hutao attack')
      return {
        actions: hasAttack ? [{ frame: 30, id: 'hutao', action: 'attack' }] : [],
        hits: hasAttack
          ? [
              {
                frame: 38,
                id: 'yelan',
                element: 'hydro',
                damage: 9200,
                ability: 'Exquisite Throw',
                crit: true,
                calc: { cr: 0.8, cd: 1.6 },
              },
            ]
          : [],
      }
    }
    const floats: FloatingHit[] = [
      {
        tid: 1,
        first_frame: 98,
        last_frame: 112,
        peak_frame: 100,
        first_pts: 1.63,
        peak_pts: 1.66,
        damage: 9200,
        text: '9200',
        element_est: 'cryo', // glare miscolored Hydro as Cryo
        track_len: 8,
        match_votes: 6,
        vote_share: 0.9,
        det_conf: 0.9,
        ocr_conf: 0.95,
        confidence: 0.88,
      },
    ]
    const charEl = new Map([
      ['hutao', 'pyro'],
      ['yelan', 'hydro'],
    ])
    const { matchedBase, log } = await attributeFloatingHits(floats, stretches, [], 1.0, 4.0, simulate, charEl, {
      observedInputs: obsInputs,
    })
    expect(matchedBase).toBe(1)
    expect(log[0]).toMatchObject({ id: 'yelan', element: 'hydro', damage: 9200 })
  })
})

describe('动作时间轴还原率评测模块 (timeline-eval)', () => {
  test('matchOrderedTimestamps 优先最大化匹配数，并在平局时最小化时间误差', () => {
    const truth = [1.0, 2.0, 3.0]
    const pred = [1.05, 1.98, 2.32, 3.04]
    const pairs = matchOrderedTimestamps(truth, pred, 0.35)
    expect(pairs.map((p) => [p.truthIndex, p.predIndex])).toEqual([
      [0, 0],
      [1, 1],
      [2, 3],
    ])
  })

  test('actionsFromReplay、actionsFromAnnotatedTsv 与 actionsFromCombatReport 归一化一致', () => {
    const replayActions = actionsFromReplay([
      { frame: 24, id: 'danica', action: 'skill' },
      { frame: 134, id: 'odette', action: 'swap' },
      { frame: 136, id: 'odette', action: 'skill' },
      { frame: 360, id: 'danica', action: 'swap' },
      { frame: 360, id: 'danica', action: 'skill', variant: 'danica_entry' },
      { frame: 448, id: 'anastasya', action: 'hold' },
      { frame: 507, id: 'anastasya', action: 'attack' },
      { frame: 600, id: 'anastasya', action: 'unseal2' },
    ])
    // Automatic `danica_entry` is excluded; `hold` sets hold=true; `unseal2` maps to E
    expect(replayActions.map((a) => [a.kind, a.id, a.hold])).toEqual([
      ['E', 'danica', false],
      ['swap', 'odette', undefined],
      ['E', 'odette', false],
      ['swap', 'danica', undefined],
      ['E', 'anastasya', true],
      ['attack', 'anastasya', undefined],
      ['E', 'anastasya', false],
    ])

    const tsv = [
      '1\t210\t6.95\t0.40\t达妮卡\t战技\t图标\t0.87\t24\t24\t0.4',
      '1\t262\t8.68\t2.13\t奥黛塔\t切入\t血条\t\t128\t134\t2.23',
      '1\t422\t14.02\t7.46\t安娜丝塔夏\t长按战技\t图标\t8.31\t448\t448\t7.47',
      '1\t451\t14.99\t8.45\t安娜丝塔夏\t普攻第1段\t前摇\t8.58\t507\t507\t8.45',
    ].join('\n')
    const known = new Map([
      ['达妮卡', 'danica'],
      ['奥黛塔', 'odette'],
      ['安娜丝塔夏', 'anastasya'],
    ])
    const parsed = actionsFromAnnotatedTsv(tsv, known)
    expect(parsed.initialActive).toBe('danica')
    expect(parsed.actions.map((a) => [a.kind, a.id, a.hold])).toEqual([
      ['E', 'danica', false],
      ['swap', 'odette', undefined],
      ['E', 'anastasya', true],
      ['attack', 'anastasya', undefined],
    ])

    const mockReport: CombatReportData = {
      version: 1,
      clipStem: 'demo',
      meta: { start: 0, end: 10, duration: 10, hudMode: 'obs' },
      party: [
        { slot: 1, id: 'danica', name: '达妮卡' },
        { slot: 2, id: 'anastasya', name: '安娜丝塔夏' },
      ],
      summary: {
        totalHits: 0,
        matched: 0,
        damageMismatch: 0,
        unmatched: 0,
        stretchesCount: 2,
        observedCasts: 2,
        inferredCasts: 0,
        attacksCount: 2,
        obsKeysCount: 1,
        totalDamage: 0,
        matchedDamage: 0,
      },
      gear: [],
      stretches: [
        {
          slot: 1,
          id: 'danica',
          name: '达妮卡',
          start: 0,
          end: 3,
          duration: 3,
          frame: 0,
          pts: 0,
          damage: 0,
          hitCount: 0,
        },
        {
          slot: 2,
          id: 'anastasya',
          name: '安娜丝塔夏',
          start: 3,
          end: 10,
          duration: 7,
          frame: 180,
          pts: 3,
          damage: 0,
          hitCount: 0,
        },
      ],
      casts: [
        { time: 0.4, id: 'danica', action: 'E', status: 'observed', hold: false, damage: 0, hitCount: 0 },
        { time: 3.0, id: 'danica', action: 'Switch-in', status: 'inferred', damage: 0, hitCount: 0 },
        { time: 3.3, id: 'anastasya', action: 'E', status: 'observed', hold: true, damage: 0, hitCount: 0 },
      ],
      attacks: [
        { time: 4.1, id: 'anastasya', name: 'Normal 1', damage: 1000, hitCount: 1 },
        { time: 4.6, id: 'anastasya', name: 'Charge Attack', damage: 3000, hitCount: 1 },
      ],
      obsKeys: [{ time: 5.2, frame: 312, slot: 2, char: '安娜丝塔夏', action: 'dash', key: 'RMB', durationMs: 110 }],
      hits: [],
      reconstructed: '',
      reportMarkdown: '',
    }
    const fromReport = actionsFromCombatReport(mockReport)
    expect(fromReport.initialActive).toBe('danica')
    expect(fromReport.actions.map((a) => a.kind)).toEqual(['E', 'swap', 'E', 'attack', 'charge', 'dash'])
  })

  test('evaluateTimeline 准确计算站场一致率、大轴/连段 F1、长按准确率与 Markdown 报告', () => {
    const truth: TimelineAction[] = [
      { frame: 24, time: 0.4, id: 'danica', kind: 'E', hold: false },
      { frame: 120, time: 2.0, id: 'anastasya', kind: 'swap' },
      { frame: 140, time: 2.33, id: 'anastasya', kind: 'E', hold: true },
      { frame: 180, time: 3.0, id: 'anastasya', kind: 'attack' },
      { frame: 210, time: 3.5, id: 'anastasya', kind: 'attack' },
      { frame: 240, time: 4.0, id: 'anastasya', kind: 'Q' },
    ]
    // Pred missed 1 attack at 3.5s, slightly shifted timestamps by ~20ms
    const pred: TimelineAction[] = [
      { frame: 25, time: 0.42, id: 'danica', kind: 'E', hold: false },
      { frame: 121, time: 2.02, id: 'anastasya', kind: 'swap' },
      { frame: 141, time: 2.35, id: 'anastasya', kind: 'E', hold: true },
      { frame: 181, time: 3.02, id: 'anastasya', kind: 'attack' },
      { frame: 241, time: 4.02, id: 'anastasya', kind: 'Q' },
    ]
    const res = evaluateTimeline({
      name: 'unit-case',
      duration: 6.0,
      truthInitialActive: 'danica',
      predInitialActive: 'danica',
      truthActions: truth,
      predActions: pred,
      truthDps: 100000,
      predDps: 94000,
    })

    expect(res.fieldAgreement).toBeGreaterThan(0.99)
    expect(res.macroSkeleton.f1).toBe(1)
    expect(res.eHoldAccuracy).toBe(1)
    expect(res.microCombos.matched).toBe(1)
    expect(res.microCombos.truthCount).toBe(2)
    expect(res.comboCountL1Error).toBeCloseTo(0.5, 5)
    expect(res.dpsRatio).toBeCloseTo(0.94, 5)

    const md = formatTimelineEvalMarkdown([res])
    expect(md).toContain('unit-case')
    expect(md).toContain('-6.00%')
  })
})

describe('引擎伤害档位引导叠字粘连拆分与无键显 fit.ts 升级', () => {
  const mkHit = (tid: number, frame: number, damage: number, element_est = 'electro'): FloatingHit => ({
    tid,
    first_frame: frame,
    last_frame: frame + 10,
    peak_frame: frame + 2,
    first_pts: +(frame / 60).toFixed(3),
    peak_pts: +((frame + 2) / 60).toFixed(3),
    damage,
    text: String(damage),
    element_est,
    track_len: 6,
    match_votes: 3,
    vote_share: 0.5,
    det_conf: 0.85,
    ocr_conf: 0.9,
    confidence: 0.78,
  })

  test('splitGluedFloatingHits 拆分两数粘连并修复首尾重叠错字，且不改动合理档位读数', () => {
    const simHits: SimHit[] = [
      {
        frame: 60,
        id: 'mitya',
        element: 'electro',
        damage: 570458,
        ability: 'Burst',
        crit: true,
        calc: { cr: 0.8, cd: 1.5 },
      },
      {
        frame: 120,
        id: 'odette',
        element: 'cryo',
        damage: 31361,
        ability: 'Skill',
        crit: true,
        calc: { cr: 0.7, cd: 1.2 },
      },
      {
        frame: 122,
        id: 'odette',
        element: 'cryo',
        damage: 2743,
        ability: 'Sub',
        crit: false,
        calc: { cr: 0.7, cd: 1.2 },
      },
      {
        frame: 180,
        id: 'anastasya',
        element: 'electro',
        damage: 1020442,
        ability: 'Nuke',
        crit: true,
        calc: { cr: 0.8, cd: 1.8 },
      },
    ]

    const raw: FloatingHit[] = [
      // 1. Valid reading ~18% off (e.g. build difference) -> MUST stay untouched
      mkHit(1, 58, 480000, 'electro'),
      // 2. Real MISSES63 T2 overlap: 570458 + 40190 -> 5701998 (10x outlier, prefix 570199 within 0.05%)
      mkHit(2, 62, 5701998, 'electro'),
      // 3. Exact 2-way concatenation: 31361 + 2743 -> 313612743
      mkHit(3, 121, 313612743, 'cryo'),
      // 4. Leading stray digit: 1020442 -> 11020442
      mkHit(4, 181, 11020442, 'electro'),
    ]

    const res = splitGluedFloatingHits(raw, simHits, 0)
    expect(res.splitCount).toBe(1)
    expect(res.rescuedCount).toBe(2)
    expect(res.floats.map((f) => f.damage)).toEqual([480000, 570199, 31361, 2743, 1020442])
  })

  test('无键显 fit()：当点按 E 的飘字漏检而长按 E 未能放出时，绝不因少跳过惩罚误选长按', async () => {
    const stretches: Stretch[] = [{ slot: 1, name: '安娜丝塔夏', id: 'anastasya', frame: 0, pts: 0, end: 5 }]
    const casts: ObservedCast[] = [
      {
        action: 'E',
        slot: 1,
        name: '安娜丝塔夏',
        id: 'anastasya',
        frame: 60,
        pts: 1.0,
        icon: 2,
        cooldown: null,
        status: 'observed',
        reason: 'icon-changed',
      },
    ]
    const mockSim: Simulate = async (text) => {
      // Hold E fails to execute (on cooldown -> 0 actions, 0 hits); Tap E executes and deals 1 hit (missed in log)
      if (text.includes('skill[hold=1]')) return { actions: [], hits: [] }
      return {
        actions: [{ frame: 60, id: 'anastasya', action: 'skill' }],
        hits: [
          {
            frame: 80,
            sourceFrame: 60,
            id: 'anastasya',
            element: 'cryo',
            damage: 45000,
            ability: 'C6 Followup',
            tag: 4,
            crit: true,
            calc: { cr: 0.8, cd: 1.5 },
          },
        ],
      }
    }
    const res = await fit([], stretches, casts, 0, 4, mockSim)
    expect(res.dropped).toEqual([])
    expect(res.steps.find((s) => s.kind === 'E')).toMatchObject({ kind: 'E', hold: false })
  })

  test('无键显 fit()：剑枪角色从纯飘字自动反推前置普攻重击与冲刺取消 (N1CD)', async () => {
    const stretches: Stretch[] = [{ slot: 1, name: '胡桃', id: 'hutao', frame: 0, pts: 0, end: 5 }]
    // Realistic engine behavior: bare `hutao charge;` without `hutao attack;` throws,
    // and uncancelled Charge locks the next attack for 55 frames unless `hutao dash;` cancels at +4 frames.
    const mockSim: Simulate = async (text) => {
      const actions: SimAction[] = []
      const hits: SimHit[] = []
      let curFrame = 0
      let lockUntil = 0
      let normalCounter = 0

      for (const line of text.split('\n')) {
        const waitM = /wait\((\d+) - f\(\)\)/.exec(line)
        if (waitM) curFrame = Math.max(curFrame, Number(waitM[1]))
        if (line.includes('if .hutao.normal == 1 { hutao attack; } if .hutao.charge.ready { hutao charge; }')) {
          curFrame = Math.max(curFrame, lockUntil)
          if (normalCounter === 0) {
            actions.push({ frame: curFrame, id: 'hutao', action: 'attack' })
            curFrame += 12
            normalCounter = 1
          }
          actions.push({ frame: curFrame, id: 'hutao', action: 'charge' })
          hits.push({
            frame: curFrame + 8,
            sourceFrame: curFrame,
            id: 'hutao',
            element: 'pyro',
            damage: 55000,
            ability: 'Charge Attack',
            tag: 2,
            crit: true,
            calc: { cr: 0.7, cd: 1.5 },
          })
          normalCounter = 0
          lockUntil = curFrame + 55 // Long recovery unless dash-cancelled!
          curFrame += 8
        } else if (/\bhutao charge;/.test(line)) {
          if (normalCounter === 0) throw Error('hutao: cannot use charge without normal attack')
        } else if (/\bhutao dash;/.test(line)) {
          actions.push({ frame: curFrame, id: 'hutao', action: 'dash' })
          normalCounter = 0
          lockUntil = curFrame + 18 // Dash cancels the 55-frame CA recovery!
          curFrame += 18
        } else if (/\bhutao attack/.test(line)) {
          curFrame = Math.max(curFrame, lockUntil)
          actions.push({ frame: curFrame, id: 'hutao', action: 'attack' })
          hits.push({
            frame: curFrame + 10,
            sourceFrame: curFrame,
            id: 'hutao',
            element: 'pyro',
            damage: 12000,
            ability: 'Normal 0',
            tag: 1,
            crit: true,
            calc: { cr: 0.7, cd: 1.5 },
          })
          normalCounter = (normalCounter + 1) % 6
          lockUntil = curFrame + 22
          curFrame += 10
        }
      }
      return { actions, hits }
    }

    // Two Charge Attack floating numbers 42 frames apart (impossible without dash-cancel!)
    const log: LogHit[] = [
      { time: 1.0, id: 'hutao', element: 'pyro', damage: 55000 },
      { time: 1.7, id: 'hutao', element: 'pyro', damage: 55000 },
    ]
    const res = await fit(log, stretches, [], 0, 3.5, mockSim, undefined, [], {
      needsNormal: new Set(['hutao']),
    })
    const exp = explain(log, res)
    expect(res.steps.some((s) => s.kind === 'dash' && s.id === 'hutao')).toBe(true)
    expect(exp.hits.map((h) => h.status)).toEqual(['matched', 'matched'])
    expect(exp.attacks.filter((a) => a.charged)).toHaveLength(2)
  })
})
