import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { ocrPythonPath } from '../scripts/recording/python.ts'
import {
  attributeFloatingHits,
  deduplicateFragments,
  detectCombatWindow,
  detectResistanceShiftHint,
  formatCombatReport,
  formatObsKeysTsv,
  inferSkillPlunges,
  readNeuralHud,
  rescueCrossActorMatches,
  resolveObservedInputs,
  type FloatingHit,
  type NeuralHudPayload,
} from '../scripts/recording/combat.ts'
import {
  align,
  explain,
  fit,
  type Explained,
  type LogHit,
  type SimHit,
  type Simulate,
} from '../scripts/recording/fit.ts'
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
    first_bbox: overrides.first_bbox,
    last_bbox: overrides.last_bbox,
    peak_bbox: overrides.peak_bbox,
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

describe('飘字轨迹清理', () => {
  test.skipIf(!existsSync(ocrPythonPath()))('逐帧投票拆分连续命中，保留可见的完整数字', () => {
    const result = Bun.spawnSync([ocrPythonPath(), 'test/floating_tracks.py'])
    if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  })

  const hit = (damage: number, frame: number, extra: Partial<FloatingHit> = {}) =>
    mkFloat({ damage, first_frame: frame, first_pts: frame / 60, ...extra })

  test('时序模型确认新一击后，去重保留相邻同值飘字', () => {
    const first = hit(60837, 3436, { last_frame: 3440, element_est: 'anemo' })
    const second = hit(60837, 3444, { element_est: 'anemo' })
    expect(deduplicateFragments([first, second]).kept).toHaveLength(1)
    expect(deduplicateFragments([first, { ...second, temporal_start: true }]).kept).toHaveLength(2)
  })

  test('连续读到的短数字优先于低票拼接结果，互不重叠的独立命中都保留', () => {
    const ice = hit(8131, 108, { confidence: 0.77, match_votes: 12, track_len: 12, peak_bbox: [150, 100, 225, 132] })
    const glued = hit(248131, 100, {
      confidence: 0.59,
      vote_share: 0.27,
      match_votes: 5,
      track_len: 19,
      peak_bbox: [105, 87, 256, 133],
    })
    const far = { ...glued, peak_bbox: [600, 400, 751, 446] }
    expect(deduplicateFragments([ice, glued])).toEqual({ kept: [ice], dropped: 1 })
    expect(deduplicateFragments([far, ice]).kept).toEqual([far, ice])
    expect(
      deduplicateFragments([ice, { ...glued, confidence: 0.9, vote_share: 0.95, match_votes: 18 }]).kept.map(
        (h) => h.damage,
      ),
    ).toEqual([248131])
  })

  test('过滤重叠小数字拼成的长串，保留有连续证据的高伤害和低置信度真值', () => {
    const burn = hit(877, 204, { match_votes: 10, track_len: 12, confidence: 0.74, peak_bbox: [230, 10, 294, 42] })
    const overlap = hit(977877, 202, {
      confidence: 0.45,
      vote_share: 0.58,
      match_votes: 1,
      track_len: 2,
      peak_bbox: [213, 0, 333, 28],
    })
    const weak = hit(664371, 300, { confidence: 0.51, vote_share: 0.2, match_votes: 3, track_len: 14 })
    const large = hit(1405883, 340, { confidence: 0.59, vote_share: 0.22, match_votes: 6, track_len: 27 })
    const real = hit(73383, 420, { confidence: 0.505, vote_share: 0.117, match_votes: 2, track_len: 21 })
    const result = deduplicateFragments([overlap, burn, weak, large, real])
    expect(result).toEqual({ kept: [burn, large, real], dropped: 2 })
  })

  test('短时静止的计时器和边缘闪现的残片不入账，保留移动的物理伤害', () => {
    const box = [320, 20, 451, 52]
    const timer = hit(200, 100, { element_est: 'physical', first_bbox: box, last_bbox: box, peak_bbox: box })
    const moving = { ...timer, last_bbox: [250, 30, 380, 62] }
    const edge = hit(7053, 200, {
      element_est: 'dendro',
      peak_bbox: [1, 412, 97, 451],
      track_len: 1,
      match_votes: 1,
      confidence: 0.74,
    })
    const centre = { ...edge, peak_bbox: [330, 412, 426, 451] }
    expect(deduplicateFragments([timer, edge]).kept).toEqual([])
    expect(deduplicateFragments([moving, centre]).kept).toEqual([moving, centre])
  })

  test('下落时镜头快速纵移，缩小的旧飘字只计一次，重新放大的命中另计', () => {
    const first = hit(2160, 516, {
      first_bbox: [350, 500, 590, 600],
      last_bbox: [413, 649, 561, 697],
      last_frame: 526,
    })
    const flash = hit(2160, 556, {
      first_bbox: [496, 770, 594, 799],
      last_bbox: [502, 557, 587, 591],
      last_frame: 558,
      match_votes: 2,
    })
    const tail = hit(2160, 560, { first_bbox: [490, 386, 573, 419], last_bbox: [471, 385, 557, 420], last_frame: 566 })
    const next = hit(2160, 570, { first_bbox: [347, 460, 509, 543] })
    expect(deduplicateFragments([first, flash, tail, next]).kept.map((h) => [h.first_frame, h.last_frame])).toEqual([
      [516, 566],
      [570, 580],
    ])
  })

  test('同值残片不能越过新一击向前拼接，分离的轨迹也不合并', () => {
    const small = [20, 20, 120, 60]
    const big = [20, 20, 270, 120]
    const first = hit(17190, 100, { first_bbox: big, last_bbox: small })
    const second = hit(17190, 114, { first_bbox: big, last_bbox: small, last_frame: 145 })
    const third = hit(17190, 130, { first_bbox: small, last_bbox: small, last_frame: 154 })
    const distant = hit(17190, 156, { first_bbox: [500, 20, 600, 60] })
    expect(deduplicateFragments([first, second, third, distant]).kept).toEqual([first, second, third, distant])
  })

  test('同帧多次分开的两个同值数字即使端点重合也不拼接', () => {
    const small = [110, 80, 190, 110]
    const first = hit(69002, 100, { tid: 1, last_frame: 108, first_bbox: [10, 15, 310, 140], last_bbox: small })
    const next = hit(69002, 104, { tid: 2, first_bbox: small })
    expect(deduplicateFragments([first, next]).kept).toHaveLength(1)
    expect(deduplicateFragments([{ ...first, parallel_tids: [2] }, next]).kept).toHaveLength(2)
    expect(deduplicateFragments([first, { ...next, parallel_tids: [1] }], { fps: 30 }).kept).toHaveLength(2)
  })

  test('旧识别结果没有同帧位置时也保留三次月绽放和远处相邻的同值命中', () => {
    const bloom = (from: number, to: number, first: number[], last: number[], votes: number) =>
      hit(69002, from, {
        last_frame: to,
        first_bbox: first,
        last_bbox: last,
        match_votes: votes,
        element_est: 'dendro',
      })
    const hits = [
      bloom(2250, 2284, [4, 71, 401, 197], [241, 85, 353, 115], 8),
      bloom(2252, 2268, [261, 14, 383, 73], [192, 57, 300, 88], 7),
      bloom(2256, 2274, [231, 129, 384, 170], [175, 129, 260, 159], 5),
    ]
    expect(deduplicateFragments(hits).kept.map((h) => h.first_frame)).toEqual([2250, 2252, 2256])
    const distant = [
      hit(301377, 1844, { last_frame: 1866, first_bbox: [193, 137, 536, 252], last_bbox: [400, 168, 483, 198] }),
      hit(301377, 1868, { last_frame: 1878, first_bbox: [468, 13, 600, 47], last_bbox: [436, 49, 563, 79] }),
    ]
    expect(deduplicateFragments(distant).kept).toHaveLength(2)
  })

  test('缩小后的同值轨迹在跟踪交接和镜头急转时仍能接回前一击', () => {
    // 2026-12-27 16-04-08.mp4，逐帧截图核对过
    const frames = (tracks: FloatingHit[]) =>
      deduplicateFragments(tracks).kept.map((h) => [h.text, h.first_frame, h.last_frame])
    const track = (damage: number, from: number, to: number, first: number[], last: number[], votes: number) =>
      hit(damage, from, { last_frame: to, first_bbox: first, last_bbox: last, peak_bbox: first, match_votes: votes })

    // 两条轨迹短暂跟住同一个数字
    expect(
      frames([
        track(206498, 5970, 5984, [33, 343, 741, 507], [341, 384, 491, 452], 6),
        track(206498, 5982, 6018, [445, 379, 620, 454], [481, 442, 644, 490], 12),
      ]),
    ).toEqual([['206498', 5970, 6018]])
    // 镜头急转把数字甩到别处，随后右边界截掉末位
    expect(
      frames([
        track(1533, 2364, 2406, [306, 383, 513, 465], [850, 636, 933, 671], 5),
        track(153, 2408, 2408, [973, 455, 1031, 491], [973, 455, 1031, 491], 1),
        track(1533, 2410, 2418, [929, 342, 1011, 376], [784, 196, 862, 228], 4),
      ]),
    ).toEqual([['1533', 2364, 2418]])
    // 再次放大弹出的是新一击，同时出现在远处的也可能是另一个目标
    const pop = track(7114, 5184, 5194, [665, 387, 838, 459], [643, 517, 717, 548], 4)
    expect(frames([pop, track(7114, 5192, 5214, [826, 497, 996, 569], [759, 643, 835, 680], 12)])).toHaveLength(2)
    expect(frames([pop, track(7114, 5188, 5200, [60, 80, 134, 114], [62, 78, 136, 110], 6)])).toHaveLength(2)
  })

  test('几个目标同时受到同值伤害时分别保留', () => {
    // 60帧纯绿，月绽放n6冰棺112s 的 73 至 77 秒，30 帧录像，人工核对有三次 69002
    const track = (damage: number, from: number, to: number, first: number[], last: number[], votes: number) =>
      hit(damage, from, { last_frame: to, first_bbox: first, last_bbox: last, peak_bbox: first, match_votes: votes })
    const together = [
      track(69002, 2250, 2284, [5, 71, 365, 197], [241, 85, 337, 115], 8),
      track(69002, 2252, 2268, [261, 14, 432, 73], [192, 57, 290, 88], 6),
      track(69002, 2256, 2272, [231, 129, 353, 170], [180, 135, 277, 166], 5),
    ]
    expect(deduplicateFragments(together).kept).toHaveLength(3)
    // 前一击刚弹出两帧，还来不及缩小
    const pair = [
      track(9006, 2294, 2306, [33, 124, 333, 243], [160, 155, 243, 188], 5),
      track(9006, 2296, 2314, [102, 183, 190, 218], [147, 157, 208, 181], 5),
    ]
    expect(deduplicateFragments(pair).kept).toHaveLength(2)
  })
})

describe('按时间而不是帧号去重', () => {
  const box = (height: number, x = 100) => [x, 100, x + 3 * height, 100 + height]
  const hit = (damage: number, frame: number, fps: number, extra: Partial<FloatingHit> = {}) =>
    mkFloat({ damage, first_frame: frame, first_pts: frame / fps, ...extra })

  test('30 帧录像里间隔一秒的同值伤害不再合并，返回的仍是原片帧号', () => {
    const at = (fps: number) => {
      const pair = [0, 0.95].map((t) =>
        hit(399, Math.round((10 + t) * fps), fps, {
          last_frame: Math.round((10.3 + t) * fps),
          first_bbox: box(30),
          last_bbox: box(24),
          element_est: 'cryo',
        }),
      )
      return deduplicateFragments(pair, { fps }).kept.map((h) => [h.first_frame, h.last_frame])
    }
    expect(at(60)).toHaveLength(2)
    expect(at(30)).toEqual([
      [300, 309],
      [329, 338],
    ])
  })

  test('旧飘字的残影夹在几次同值伤害之间时，归回它自己的那一击', () => {
    // 2026-12-28 19-16-40.mp4 第 738 至 788 帧
    const tracks = [
      hit(6114, 740, 60, { last_frame: 782, first_bbox: box(199), last_bbox: box(39, 460), match_votes: 17 }),
      hit(6114, 770, 60, { last_frame: 826, first_bbox: box(175, 424), last_bbox: box(52, 351), match_votes: 29 }),
      hit(6114, 784, 60, { last_frame: 788, first_bbox: box(44, 659), last_bbox: box(43, 636), match_votes: 3 }),
    ]
    expect(deduplicateFragments(tracks).kept.map((h) => [h.first_frame, h.last_frame])).toEqual([
      [740, 788],
      [770, 826],
    ])
  })

  test('缩小后错读一位的残影不另计，重新放大的相近数字仍是新一击', () => {
    const first = hit(7203, 100, 60, { last_frame: 120, first_bbox: box(102), last_bbox: box(30), match_votes: 5 })
    const tail = hit(7200, 124, 60, {
      last_frame: 126,
      first_bbox: box(30, 120),
      last_bbox: box(30, 120),
      match_votes: 1,
    })
    const pop = { ...tail, first_bbox: box(90, 120) }
    expect(deduplicateFragments([first, tail]).kept.map((h) => h.damage)).toEqual([7203])
    expect(deduplicateFragments([first, pop]).kept.map((h) => h.damage)).toEqual([7203, 7200])
  })
})

describe('万叶连续两次 E 下落', () => {
  const id = 'kaedeharakazuha'
  const start = 2.15
  const field: Stretch[] = [{ slot: 3, name: '枫原万叶', id, frame: 466, pts: 7.767, end: 17.767 }]
  const casts: Cast[] = [498, 590].map((frame) => ({
    action: 'E',
    slot: 3,
    name: '枫原万叶',
    id,
    frame,
    pts: frame / 60,
    icon: 1,
    cooldown: null,
    status: 'observed',
    reason: 'cooldown',
  }))
  const inputs = [524, 612].map((frame) => ({
    kind: 'attack' as const,
    key: 'LMB',
    slot: 3,
    frame,
    pts: frame / 60,
    duration: 0.12,
  }))
  const number = (first_frame: number, damage: number, element_est: string) =>
    mkFloat({ first_frame, first_pts: first_frame / 60, damage, element_est })
  const floats = [
    number(566, 4650, 'pyro'),
    number(568, 1533, 'anemo'),
    number(574, 7114, 'pyro'),
    number(658, 1738, 'hydro'),
    number(664, 7114, 'pyro'),
    number(664, 7165, 'pyro'),
  ]

  test('初次归属和最终回放都保留两次下落，附加火伤和同帧火扩散各计一次', async () => {
    const observed = inferSkillPlunges(casts, field, floats, inputs)
    const simulate: Simulate = async (text) => {
      const hits: SimHit[] = []
      const actions = []
      for (const frame of [369, 461]) {
        if (!text.split('\n').some((l) => l.startsWith(`wait(${frame} `) && l.includes('skill, high_plunge; }')))
          continue
        actions.push({ frame, id, action: 'skill' }, { frame: frame + 24, id, action: 'high_plunge' })
        const actor = { id, sourceFrame: frame + 24, crit: false, calc: { cr: 0.2, cd: 0.5 } }
        hits.push(
          {
            ...actor,
            frame: frame + 59,
            element: 'pyro',
            damage: frame === 369 ? 4650 : 7165,
            ability: 'Soumon Swordsmanship (A1)',
          },
          { ...actor, frame: frame + 60, element: 'anemo', damage: 2760, ability: 'High Plunge' },
          { frame: frame + 61, id: 'reaction', element: 'pyro', damage: 7125, ability: 'swirl-pyro' },
        )
      }
      return { hits, actions }
    }
    const { log, matchedBase } = await attributeFloatingHits(
      floats,
      field,
      observed,
      start,
      10,
      simulate,
      new Map([[id, 'anemo']]),
    )
    expect(matchedBase).toBe(4)
    const result = await fit(log, field, observed, start, 10, simulate)
    const { hits, attacks } = explain(log, result)
    rescueCrossActorMatches(floats, log, hits, result.replay.hits, result.pairs, result.sources)
    expect(attacks).toHaveLength(0)
    expect(hits.map((hit, i) => [log[i].damage, hit.skill, hit.source?.cast, hit.status])).toEqual([
      [4650, 'Soumon Swordsmanship (A1)', 0, 'matched'],
      [1533, 'High Plunge', 0, 'damage'],
      [7114, 'swirl-pyro', undefined, 'matched'],
      [1738, 'High Plunge', 1, 'damage'],
      [7114, 'swirl-pyro', undefined, 'matched'],
      [7165, 'Soumon Swordsmanship (A1)', 1, 'matched'],
    ])
  })

  test('逐次检查按键、离场和落地飘字，跳过没有证据的下落', () => {
    expect(inferSkillPlunges(casts, field, floats, inputs.slice(0, 1)).map((c) => !!c.plunge)).toEqual([true, false])
    expect(inferSkillPlunges(casts, [{ ...field[0], end: 9 }], floats, inputs).some((c) => c.plunge)).toBe(false)
    expect(inferSkillPlunges(casts, field, [], inputs).some((c) => c.plunge)).toBe(false)
    expect(inferSkillPlunges(casts, field, floats).map((c) => !!c.plunge)).toEqual([true, false])
    expect(
      inferSkillPlunges([{ ...casts[0], hold: true }], field, [number(604, 1533, 'anemo')], inputs)[0].plunge,
    ).toBe(true)
  })

  test('先按时间错配的火扩散与后台血偿勒令按终轮伤害重新配对', () => {
    const log: LogHit[] = [
      { time: 11.05, id: 'arlecchino', element: 'pyro', damage: 7114 },
      { time: 11.32, id: 'reaction', element: 'pyro', damage: 11456 },
    ]
    const replay: SimHit[] = [
      { frame: 654, id: 'reaction', element: 'pyro', ability: 'swirl-pyro', damage: 7125 },
      {
        frame: 668,
        id: 'arlecchino',
        element: 'pyro',
        ability: 'Blood Debt Directive',
        damage: 10863,
        crit: true,
        calc: { cr: 0.5, cd: 1.85 },
      },
    ]
    const source = { kind: 'E' as const, frame: 9, cast: 0 }
    const hits: Explained[] = [
      { status: 'damage', source, skill: replay[1].ability, crit: null, ratio: 0.655 },
      { status: 'matched', source: null, skill: replay[0].ability, crit: null, ratio: null },
    ]
    rescueCrossActorMatches(
      [number(792, 7114, 'pyro'), number(808, 11456, 'pyro')],
      log,
      hits,
      replay,
      align(log, replay).pairs,
      [null, source],
    )
    expect(log.map((h) => h.id)).toEqual(['reaction', 'arlecchino'])
    expect(hits[0]).toMatchObject({ status: 'matched', skill: 'swirl-pyro', source: null })
    expect(hits[1]).toMatchObject({ status: 'matched', skill: 'Blood Debt Directive', source, crit: true })
  })
})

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

  test('deduplicateFragments stitches broken continuation tracks of the same floating number', () => {
    const floats = [
      mkFloat({
        tid: 15,
        damage: 1425,
        first_frame: 368,
        last_frame: 400,
        first_pts: 6.13,
        element_est: 'physical',
        confidence: 0.91,
        track_len: 17,
      }),
      mkFloat({
        tid: 21,
        damage: 1425,
        first_frame: 402,
        last_frame: 406,
        first_pts: 6.7,
        element_est: 'physical',
        confidence: 0.87,
        track_len: 3,
      }),
      mkFloat({
        tid: 19,
        damage: 16509,
        first_frame: 390,
        last_frame: 410,
        first_pts: 6.5,
        element_est: 'pyro',
        confidence: 0.85,
        track_len: 11,
      }),
      mkFloat({
        tid: 22,
        damage: 16509,
        first_frame: 408,
        last_frame: 412,
        first_pts: 6.8,
        element_est: 'pyro',
        confidence: 0.76,
        track_len: 3,
      }),
      mkFloat({
        tid: 23,
        damage: 16509,
        first_frame: 412,
        last_frame: 438,
        first_pts: 6.87,
        element_est: 'geo',
        confidence: 0.88,
        track_len: 14,
      }),
    ]
    const { kept, dropped } = deduplicateFragments(floats)
    expect(dropped).toBe(3)
    expect(kept.length).toBe(2)
    expect(kept[0]).toMatchObject({ tid: 15, damage: 1425, first_frame: 368, last_frame: 406, track_len: 20 })
    expect(kept[1]).toMatchObject({
      tid: 19,
      damage: 16509,
      first_frame: 390,
      last_frame: 438,
      element_est: 'geo',
      track_len: 28,
    })
  })

  test('同值飘字再次放大时保留新的一击，横幅后变色的小字仍拼回原轨迹', () => {
    const track = (
      damage: number,
      element_est: string,
      first_frame: number,
      last_frame: number,
      head: number,
      tail: number,
    ) =>
      mkFloat({
        damage,
        element_est,
        first_frame,
        last_frame,
        first_pts: first_frame / 60,
        first_bbox: [0, 0, 100, head],
        last_bbox: [0, 0, 100, tail],
      })
    const { kept } = deduplicateFragments([
      track(2160, 'anemo', 518, 526, 82, 47),
      track(2160, 'hydro', 556, 566, 29, 36),
      track(7114, 'pyro', 574, 618, 69, 31),
      track(7114, 'pyro', 614, 620, 73, 32),
      track(7114, 'pyro', 652, 660, 32, 33),
      track(7114, 'pyro', 664, 700, 74, 31),
      track(7114, 'pyro', 702, 712, 35, 32),
    ])
    expect(kept.map((h) => [h.first_frame, h.last_frame])).toEqual([
      [518, 566],
      [574, 618],
      [614, 660],
      [664, 712],
    ])
  })

  test('deduplicateFragments drops static UI countdown timers and low-confidence glued 8-digit outliers', () => {
    const floats = [
      mkFloat({
        tid: 107,
        damage: 139,
        first_frame: 1000,
        last_frame: 1222,
        first_pts: 19.23,
        element_est: 'physical',
        confidence: 0.62,
        track_len: 104,
      }),
      mkFloat({
        tid: 304,
        damage: 21877689,
        first_frame: 3400,
        last_frame: 3416,
        first_pts: 57.93,
        element_est: 'pyro',
        confidence: 0.59,
        track_len: 8,
      }),
      mkFloat({
        tid: 112,
        damage: 16916,
        first_frame: 1170,
        last_frame: 1274,
        first_pts: 19.56,
        element_est: 'pyro',
        confidence: 0.73,
        track_len: 52,
      }),
    ]
    const { kept, dropped } = deduplicateFragments(floats)
    expect(dropped).toBe(2)
    expect(kept.map((h) => h.tid)).toEqual([112])
  })

  test('attributeFloatingHits rejects non-adjacent cross-element matches and preserves element for multi-owner off-field hits', async () => {
    const stretches: Stretch[] = [
      { slot: 1, name: '尼可', id: 'nicole', frame: 0, pts: 1.0, end: 2.0 },
      { slot: 2, name: '阿蕾奇诺', id: 'arlecchino', frame: 60, pts: 2.0, end: 4.0 },
      { slot: 3, name: '枫原万叶', id: 'kaedeharakazuha', frame: 180, pts: 4.0, end: 10.0 },
    ]
    const casts: Cast[] = [
      {
        action: 'E',
        slot: 3,
        name: '枫原万叶',
        id: 'kaedeharakazuha',
        frame: 200,
        pts: 4.3,
        icon: 1,
        cooldown: 6.0,
        status: 'observed',
        reason: 'cooldown',
      },
    ]
    const charElement = new Map([
      ['nicole', 'pyro'],
      ['arlecchino', 'pyro'],
      ['kaedeharakazuha', 'anemo'],
    ])
    const baseSimHits: SimHit[] = [
      {
        frame: 210,
        id: 'kaedeharakazuha',
        element: 'anemo',
        damage: 7079,
        ability: 'Chihayaburu (Press)',
        crit: true,
        calc: { cr: 0.5, cd: 1.0 },
      },
    ]
    const simulate: Simulate = async () => ({ hits: baseSimHits, actions: [] })
    const floats = [
      mkFloat({ tid: 34, damage: 8729, first_frame: 210, first_pts: 4.5, element_est: 'pyro' }),
      mkFloat({ tid: 40, damage: 4650, first_frame: 270, first_pts: 5.5, element_est: 'pyro' }),
    ]
    const { log, matchedBase } = await attributeFloatingHits(floats, stretches, casts, 1.0, 9.0, simulate, charElement)
    expect(matchedBase).toBe(0)
    expect(log[0]).toMatchObject({ id: 'reaction', element: 'pyro', damage: 8729 })
    expect(log[1]).toMatchObject({ id: 'reaction', element: 'pyro', damage: 4650 })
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

  test('attributeFloatingHits preserves physical NA during brief support stretch when OBS LMB input is present and avoids physical fallback for catalysts', async () => {
    const stretches: Stretch[] = [
      { slot: 1, name: '尼可', id: 'nicole', frame: 0, pts: 1.0, end: 4.0 },
      { slot: 4, name: '希诺宁', id: 'xilonen', frame: 200, pts: 4.5, end: 6.67 },
    ]
    const casts: Cast[] = [
      {
        action: 'E',
        slot: 4,
        name: '希诺宁',
        id: 'xilonen',
        frame: 240,
        pts: 5.2,
        icon: 1,
        cooldown: 7.0,
        status: 'observed',
        reason: 'icon-changed',
      },
    ]
    const charElement = new Map([
      ['nicole', 'pyro'],
      ['xilonen', 'geo'],
    ])
    const simulate: Simulate = async () => ({ hits: [], actions: [] })
    const floats = [
      mkFloat({ tid: 1, damage: 139, first_frame: 90, first_pts: 2.5, element_est: 'physical' }),
      mkFloat({ tid: 2, damage: 1425, first_frame: 230, first_pts: 5.07, element_est: 'physical' }),
    ]
    const { log } = await attributeFloatingHits(floats, stretches, casts, 1.0, 6.0, simulate, charElement, {
      inputActions: [{ kind: 'attack', key: 'LMB', slot: 4, frame: 228, pts: 5.03, duration: 0.117 }],
      catalystIds: new Set(['nicole']),
    })
    // Catalyst user Nicole never gets physical fallback
    expect(log[0]).toMatchObject({ id: 'nicole', element: 'pyro', damage: 139 })
    // Xilonen pre-E physical NA with OBS LMB input stays attributed to xilonen instead of 'reaction'
    expect(log[1]).toMatchObject({ id: 'xilonen', element: 'physical', damage: 1425 })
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
      hudLayout: 'non-pc',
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
    expect(md).toContain('未检测到 PC 键鼠 HUD 按键框')
  })

  test('attributeFloatingHits forwards physical OBS charges into base replay and matches shared reactions via contributors', async () => {
    let seenScript = ''
    const simulate: Simulate = async (s) => {
      seenScript = s
      return {
        hits: [
          {
            frame: 180,
            id: 'zibai',
            element: 'geo',
            damage: 37287,
            ability: 'lunarcrystallize',
            shared: true,
            contributors: [
              { mult: 0.6, damage: 30000, cr: 0.8, cd: 2.0, crit: false },
              { mult: 0.3, damage: 25000, cr: 0.8, cd: 1.5, crit: false },
            ],
          },
        ],
        actions: [],
      }
    }
    const stretches: Stretch[] = [{ slot: 2, name: '兹白', id: 'zibai', frame: 60, pts: 1.0, end: 8.0 }]
    const resolved = resolveObservedInputs(
      [{ kind: 'charge', key: 'LMB', slot: 2, frame: 120, pts: 2.0, duration: 0.5 }],
      stretches,
      [null, '兹白', null, null],
      new Map([['兹白', 'zibai']]),
      1.0,
      8.0,
    )
    expect(resolved).toEqual([{ kind: 'charge', id: 'zibai', pts: 2.0, duration: 0.5, frame: 120 }])

    const { matchedBase, log } = await attributeFloatingHits(
      [mkFloat({ tid: 1, damage: 106304, first_frame: 240, first_pts: 4.0, element_est: 'geo', style_est: 'lunar' })],
      stretches,
      [],
      1.0,
      7.0,
      simulate,
      new Map([['zibai', 'geo']]),
      { observedInputs: resolved },
    )
    expect(seenScript).toContain('zibai charge;')
    expect(matchedBase).toBe(1)
    expect(log[0]).toMatchObject({ id: 'zibai', element: 'geo', damage: 106304 })
  })

  test('detectResistanceShiftHint surfaces Boss shield/stun resistance clusters without false alarms', () => {
    const mkDmg = (ratio: number): Explained => ({
      skill: 'Skill',
      source: null,
      crit: null,
      status: 'damage',
      ratio,
    })
    expect(detectResistanceShiftHint([mkDmg(0.555), mkDmg(0.555), mkDmg(0.555)])).toBeNull()
    const hint = detectResistanceShiftHint([
      ...Array.from({ length: 7 }, () => mkDmg(0.555)),
      ...Array.from({ length: 8 }, () => mkDmg(1.333)),
    ])
    expect(hint).toContain('--enemy-res -40')
    expect(hint).toContain('--enemy-res 50')
  })
})
