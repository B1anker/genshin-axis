// P1, 30 Hz. Frame numbers index the decoded stream from zero. Use the
// dummy timestamps once the left-hand hit list finishes scrolling. Evidence
// frames identify the number/animation, not a game-client event timestamp.
const marks = [
  // start, hold hit, hit frame, last fill flash, full icon, Q hit, evidence frame
  [0, 13.2, 395, 430, 435, 16.5, 500],
  [22.8, 33.75, 1011, 1042, 1046, 37.44, 1129],
  [44, 53.67, 1608, 1639, 1649, 56.79, 1729],
  [63.8, 72.57, 2180, 2211, 2216, 76.62, 2304],
  [83, 92.82, 2784, 2815, 2819, 96.36, 2898],
  [103, 111.96, 3356, 3382, 3389, 115.08, 3467],
]
const notes = [
  [
    'F33 可辨三颗白色微粒，F54 达妮卡槽闪，F58 切阿罗夏，F75 阿罗夏槽上升。原模拟首批西风在 E 才触发，接球人已变。',
    'F280 达妮卡 Q 图标亮起。9.21 秒和 9.87 秒的普攻在修订轴中补入。',
  ],
  ['29.31 秒入场未暴击，30.30 秒达妮卡普攻跳出 5,507。修订轴补入这一击。'],
  ['F1630 日志稳定后，长 E 的 19,006 对应 53.67 秒，53.61 秒是奥黛塔的伤害。F1645 有白屏遮挡。'],
  ['旧轴 F4455 的双雷球在新引擎中延至 F4489 到账，恰好比扣能晚 1 个模拟帧。该顺序取决于飞行假设。'],
  [
    'F2540 阿罗夏已扣能，F2571–2572 图标闪，F2573 切换。不同来源的球可能重叠。',
    'F2739 达妮卡在场暴击，F2747–2751 切冰神。F2775 起冰神槽闪，填充边界从约第 433 行升至 425 行。不能仅凭亮度判定来球来源或精确数值。',
  ],
  ['F3259 达妮卡入场跳出 48,556，F3310 回看命中在 108.63 秒。修订轴固定种子此击未暴击。'],
]
export const cycles = marks.map(([from, skill, skillFrame, flashFrame, readyFrame, burst, burstFrame], i) => ({
  cycle: i + 1,
  from,
  to: marks[i + 1]?.[0] ?? 119.76,
  skill,
  skillFrame,
  flashFrame,
  readyFrame,
  burst,
  burstFrame,
  notes: [
    ...notes[i],
    '最后一次蓄能闪光始于录像 F' + flashFrame + '，约 F' + [437, 1065, 1660, 2241, 2833, 3393][i] + ' 进入 Q 特写。',
  ],
}))

// Each candidate skill batch must correspond to a *hit*. The five particles
// come from the character model, not a count of sprites in the recording.
const supports = {
  alyosha: [
    [2.52, 79],
    [23.64, 718],
    [45.24, 1365],
    [64.62, 1948],
    [84.48, 2536],
    [103.92, 3125],
  ],
  odette: [
    [5.76, 181],
    [26.64, 810],
    [46.62, 1418],
    [66.48, 2008],
    [86.55, 2615],
    [106.02, 3185],
  ],
  danica: [
    [1.35, 42],
    [29.31, 890],
    [50.16, 1569],
    [68.85, 2134],
    [89.19, 2681],
    [108.63, 3310],
  ],
}
export const skills = cycles.flatMap(({ cycle, skill, skillFrame }, i) =>
  [
    ...Object.entries(supports).map(([id, hits]) => {
      const [clock, frame] = hits[i]
      return { cycle, id, clock, frame, ability: id === 'danica' && i ? '入场命中' : 'E 命中' }
    }),
    { cycle, id: 'anastasya', clock: skill, frame: skillFrame, ability: '长 E 命中' },
  ].sort((a, b) => a.clock - b.clock),
)
