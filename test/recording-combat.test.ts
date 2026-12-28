import { describe, expect, test } from 'bun:test'
import {
  attributeFloatingHits,
  deduplicateFragments,
  detectCombatWindow,
  formatCombatReport,
  formatObsKeysTsv,
  readNeuralHud,
  rescueCrossActorMatches,
  type FloatingHit,
  type NeuralHudPayload,
} from '../scripts/recording/combat.ts'
import type { Explained, LogHit, SimHit, Simulate } from '../scripts/recording/fit.ts'
import type { Cast, Stretch } from '../scripts/recording/hud.ts'

function mkFloat(
  overrides: Partial<FloatingHit> & { damage: number; first_frame: number; first_pts: number },
): FloatingHit {
  const text = String(overrides.damage)
  return {
    tid: overrides.tid ?? 1,
    first_frame: overrides.first_frame,
    last_frame: overrides.last_frame ?? overrides.first_frame + 10,
    peak_frame: overrides.peak_frame ?? overrides.first_frame + 3,
    first_pts: overrides.first_pts,
    peak_pts: overrides.peak_pts ?? overrides.first_pts + 0.1,
    damage: overrides.damage,
    text,
    element_est: overrides.element_est ?? 'hydro',
    track_len: overrides.track_len ?? 8,
    match_votes: overrides.match_votes ?? 6,
    vote_share: overrides.vote_share ?? 0.9,
    det_conf: overrides.det_conf ?? 0.85,
    ocr_conf: overrides.ocr_conf ?? 0.95,
    confidence: overrides.confidence ?? 0.8,
  }
}

describe('recording-combat helpers', () => {
  test('deduplicateFragments drops truncated substring within frame window and keeps distinct hits', () => {
    const floats = [
      mkFloat({ tid: 1, damage: 709, first_frame: 326, first_pts: 4.25, confidence: 0.72 }),
      mkFloat({ tid: 2, damage: 7098, first_frame: 337, first_pts: 4.64, confidence: 0.89 }),
      // Same substring far away (>15 frames) must NOT be dropped
      mkFloat({ tid: 3, damage: 709, first_frame: 400, first_pts: 6.7, confidence: 0.85 }),
      // Unrelated hit at same frame must NOT be dropped
      mkFloat({ tid: 4, damage: 26755, first_frame: 338, first_pts: 4.67, confidence: 0.91 }),
    ]
    const { kept, dropped } = deduplicateFragments(floats)
    expect(dropped).toBe(1)
    expect(kept.map((h) => h.tid)).toEqual([2, 4, 3])
  })

  test('detectCombatWindow anchors start before opening setup cast and ends after last hit', () => {
    const floats = [
      mkFloat({ tid: 1, damage: 11609, first_frame: 210, first_pts: 7.0 }),
      mkFloat({ tid: 2, damage: 37291, first_frame: 900, first_pts: 30.0 }),
    ]
    const casts: Cast[] = [
      {
        action: 'E',
        slot: 1,
        name: '哥伦比娅',
        id: 'columbina',
        frame: 180,
        pts: 6.0,
        icon: 1,
        cooldown: 16.9,
        status: 'observed',
        reason: 'cooldown',
      },
      {
        action: 'E',
        slot: 1,
        name: '哥伦比娅',
        id: 'columbina',
        frame: 10,
        pts: 0.3,
        icon: 1,
        cooldown: 16.9,
        status: 'observed',
        reason: 'cooldown',
      },
    ]
    const win = detectCombatWindow(floats, casts)
    expect(win.start).toBeCloseTo(5.85, 2)
    expect(win.end).toBeCloseTo(30.35, 2)
    expect(win.duration).toBeCloseTo(24.5, 2)
  })

  test('attributeFloatingHits matches base replay, routes unambiguous off-field color, and preserves color-adjacent active hits', async () => {
    const stretches: Stretch[] = [
      { slot: 1, name: '芙宁娜', id: 'furina', frame: 10, pts: 1.0, end: 2.5 },
      { slot: 2, name: '阿蕾奇诺', id: 'arlecchino', frame: 55, pts: 2.5, end: 12.0 },
    ]
    const casts: Cast[] = [
      {
        action: 'E',
        slot: 1,
        name: '芙宁娜',
        id: 'furina',
        frame: 20,
        pts: 1.5,
        icon: 1,
        cooldown: 20,
        status: 'observed',
        reason: 'cooldown',
      },
    ]
    const charElement = new Map([
      ['furina', 'hydro'],
      ['arlecchino', 'pyro'],
      ['xilonen', 'geo'],
    ])
    const baseSimHits: SimHit[] = [
      {
        frame: 180, // t = 3.0s
        id: 'furina',
        element: 'hydro',
        damage: 14188,
        ability: 'Salon Member',
        crit: true,
        calc: { cr: 0.8, cd: 1.8 },
      },
    ]
    const simulate: Simulate = async () => ({ hits: baseSimHits, actions: [] })

    const floats = [
      // 1. Brief support fragment during Furina's 1.5s swap-in E window -> routed to 'reaction' (guards against spurious Charge)
      mkFloat({ tid: 1, damage: 709, first_frame: 15, first_pts: 1.2, element_est: 'physical' }),
      // 2. Matches Furina off-field E hit from base replay at t = 3.0s (pts = 4.0s with start = 1.0s)
      mkFloat({ tid: 2, damage: 14188, first_frame: 120, first_pts: 4.0, element_est: 'cryo' }),
      // 3. Unmatched off-field Hydro hit (snapped from cryo -> hydro, unique owner furina, non-adjacent to pyro)
      mkFloat({ tid: 3, damage: 21407, first_frame: 180, first_pts: 6.0, element_est: 'cryo' }),
      // 4. Arlecchino Pyro NA mis-colored as 'geo' (color-adjacent to pyro!) -> MUST stay with active Arlecchino (pyro)
      mkFloat({ tid: 4, damage: 115162, first_frame: 210, first_pts: 7.0, element_est: 'geo' }),
    ]

    const { log, matchedBase } = await attributeFloatingHits(floats, stretches, casts, 1.0, 10.0, simulate, charElement)
    expect(matchedBase).toBe(1)
    expect(log[0].id).toBe('reaction')
    expect(log[1]).toMatchObject({ id: 'furina', element: 'hydro', damage: 14188 })
    expect(log[2]).toMatchObject({ id: 'furina', element: 'hydro', damage: 21407 })
    expect(log[3]).toMatchObject({ id: 'arlecchino', element: 'pyro', damage: 115162 })
  })

  test('rescueCrossActorMatches pairs only unpaired replay hits and formatCombatReport renders summary', () => {
    const floats = [
      mkFloat({ tid: 1, damage: 11609, first_frame: 300, first_pts: 10.0, element_est: 'hydro' }),
      mkFloat({ tid: 2, damage: 280025, first_frame: 360, first_pts: 12.0, element_est: 'geo' }),
    ]
    const log: LogHit[] = [
      { time: 4.0, id: 'columbina', element: 'hydro', damage: 11609 },
      { time: 6.0, id: 'zibai', element: 'geo', damage: 280025 },
    ]
    const replayHits: SimHit[] = [
      {
        frame: 240,
        id: 'columbina',
        element: 'hydro',
        damage: 11609,
        ability: 'Skill (DoT)',
        crit: true,
        calc: { cr: 0.7, cd: 2.0 },
      },
      {
        frame: 366, // 6.1s
        id: 'columbina',
        element: 'geo',
        damage: 280000,
        ability: 'Gravity Interference (Lunar-Crystallize)',
        crit: true,
        calc: { cr: 0.7, cd: 2.0 },
      },
    ]
    const explainedHits: Explained[] = [
      { source: { kind: 'E', frame: 60 }, skill: 'Skill (DoT)', crit: true, ratio: 1.0, status: 'matched' },
      { source: null, skill: null, crit: null, ratio: null, status: 'unmatched' },
    ]

    const rescued = rescueCrossActorMatches(
      floats,
      log,
      explainedHits,
      replayHits,
      [
        { log: 0, sim: 0, crit: true, gap: 0 },
        { log: 1, sim: null, crit: null, gap: null },
      ],
      [
        { kind: 'E', frame: 60 },
        { kind: 'E', frame: 60 },
      ],
    )
    expect(rescued).toBe(1)
    expect(log[1].id).toBe('columbina')
    expect(explainedHits[1].status).toBe('matched')
    expect(explainedHits[1].skill).toBe('Gravity Interference (Lunar-Crystallize)')
    expect(explainedHits[1].source).toEqual({ kind: 'E', frame: 60 })

    const md = formatCombatReport({
      clipStem: 'demo',
      start: 6.0,
      end: 20.0,
      duration: 14.0,
      party: [{ id: 'columbina', name: '哥伦比娅' }],
      stretches: [{ slot: 1, name: '哥伦比娅', id: 'columbina', frame: 180, pts: 6.0, end: 20.0 }],
      casts: [],
      attacksCount: 3,
      floats,
      log,
      hits: explainedHits,
      rescued,
      charName: new Map([['columbina', '哥伦比娅']]),
    })
    expect(md).toContain('# 无战报实战 → Rust 引擎核验报告（demo）')
    expect(md).toContain('| 哥伦比娅 | 2 | 100.01% | +0.01% |')
  })

  test('readNeuralHud resolves party names, clamps window, normalizes neural reasons, and preserves hold', () => {
    const known = new Map([
      ['班尼特', 'bennett'],
      ['玛薇卡', 'mavuika'],
      ['枫原万叶', 'kaedeharakazuha'],
      ['希诺宁', 'xilonen'],
    ])
    const nn: NeuralHudPayload = {
      meta: { hud_mode: 'obs' },
      party_reads: [
        ['班尼特', '玛薇卡', '枫原万叶', '希诺宁'],
        ['班尼特', '玛薇卡', '枫原万叶', '希诺宁'],
      ],
      stretches: [
        { slot: 1, frame: 60, pts: 1.0, end: 5.0 },
        { slot: 2, frame: 300, pts: 5.0, end: 12.0 },
        { slot: 3, frame: 720, pts: 12.0, end: 18.0 },
      ],
      casts: [
        {
          action: 'E',
          slot: 1,
          frame: 90,
          pts: 1.5,
          hold: false,
          icon: 1,
          cooldown: 4.5,
          status: 'observed',
          reason: 'cooldown',
        },
        {
          action: 'E',
          slot: 2,
          frame: 360,
          pts: 6.0,
          hold: true,
          hold_dur: 0.42,
          icon: 1,
          cooldown: 14.8,
          status: 'observed',
          reason: 'hold-key',
        },
        {
          action: 'E',
          slot: 3,
          frame: 780,
          pts: 13.0,
          hold: false,
          icon: 1,
          cooldown: null,
          status: 'observed',
          reason: 'charge-spent',
        },
      ],
      taps: [
        { slot: 1, frame: 100, pts: 1.6 },
        { slot: 2, frame: 400, pts: 6.7 },
      ],
    }

    const res = readNeuralHud(nn, known, 3.0, 14.0)
    expect(res.party).toEqual(['班尼特', '玛薇卡', '枫原万叶', '希诺宁'])
    expect(res.stretches.map((s) => [s.id, s.pts, s.end])).toEqual([
      ['bennett', 3.0, 5.0],
      ['mavuika', 5.0, 12.0],
      ['kaedeharakazuha', 12.0, 14.0],
    ])
    expect(res.casts.map((c) => ({ id: c.id, hold: c.hold, reason: c.reason }))).toEqual([
      { id: 'mavuika', hold: true, reason: 'icon-flame' },
      { id: 'kaedeharakazuha', hold: false, reason: 'icon-flame' },
    ])
    expect(res.taps).toEqual([{ slot: 2, id: 'mavuika', frame: 400, pts: 6.7 }])
  })

  test('attributeFloatingHits forwards hold=true E casts into the base replay script', async () => {
    let seenScript = ''
    const simulate: Simulate = async (s) => {
      seenScript = s
      return { hits: [], actions: [] }
    }
    await attributeFloatingHits(
      [mkFloat({ tid: 1, damage: 6122, first_frame: 380, first_pts: 6.3, element_est: 'pyro' })],
      [{ slot: 2, name: '玛薇卡', id: 'mavuika', frame: 350, pts: 5.8, end: 10.0 }],
      [
        {
          action: 'E',
          slot: 2,
          name: '玛薇卡',
          id: 'mavuika',
          frame: 362,
          pts: 6.0,
          hold: true,
          icon: 1,
          cooldown: 14.8,
          status: 'observed',
          reason: 'icon-flame',
        },
      ],
      5.8,
      4.2,
      simulate,
      new Map([['mavuika', 'pyro']]),
    )
    expect(seenScript).toContain('mavuika skill[hold=1];')
  })

  test('formatObsKeysTsv filters to combat window and formatCombatReport prints hudMode', () => {
    const tsv = formatObsKeysTsv(
      [
        { kind: 'attack', key: 'LMB', slot: 1, frame: 30, pts: 0.5, duration: 0.08 },
        { kind: 'charge', key: 'LMB', slot: 2, frame: 360, pts: 6.0, duration: 0.456 },
        { kind: 'dash', key: 'RMB', slot: 4, frame: 600, pts: 10.0, duration: 0.12 },
      ],
      ['班尼特', '玛薇卡', '枫原万叶', null],
      2.0,
      11.0,
    )
    expect(tsv).toBe(
      'time\tframe\tslot\tchar\taction\tkey\tduration_ms\n' +
        '4.000\t360\t2\t玛薇卡\tcharge\tLMB\t456\n' +
        '8.000\t600\t4\tslot4\tdash\tRMB\t120\n',
    )

    const md = formatCombatReport({
      clipStem: 'obs-demo',
      start: 2.0,
      end: 11.0,
      duration: 9.0,
      hudMode: 'obs',
      party: [{ id: 'mavuika', name: '玛薇卡' }],
      stretches: [{ slot: 2, name: '玛薇卡', id: 'mavuika', frame: 120, pts: 2.0, end: 11.0 }],
      casts: [],
      attacksCount: 0,
      floats: [],
      log: [],
      hits: [],
      rescued: 0,
      charName: new Map([['mavuika', '玛薇卡']]),
    })
    expect(md).toContain('HUD 动作**（模式 `obs`）')
  })
})
