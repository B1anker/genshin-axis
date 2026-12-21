// BV1c9m2zzESo P1, 852×480, 30 FPS. Representative zero-based video
// frames and the dummy's hit timestamps can differ by a few frames.
// proc is an inference from on-field critical hits + R5 ICD, never
// a particle count, an observed catch time or an instruction to the sim.
// Two independent Danica windows in cycle one are over 6 seconds apart.
export const observedFavonius = [
  {
    cycle: 1,
    id: 'danica',
    frame: 23,
    clock: 0.75,
    label: '首段普攻 1,749 为暴击档，1.35 秒 E 仍在冷却内',
    proc: true,
  },
  {
    cycle: 1,
    id: 'alyosha',
    frame: 79,
    clock: 2.52,
    label: 'E 14,624、普攻 629 和 634 均为非暴击档，Q 命中时已切人',
    proc: false,
  },
  { cycle: 1, id: 'danica', frame: 250, clock: 8.31, label: '入场 38,246 为暴击档，距首击 7.56 秒', proc: true },
  { cycle: 2, id: 'alyosha', frame: 732, clock: 24.42, label: '普攻 1,683 为暴击档，下一击 894', proc: true },
  {
    cycle: 2,
    id: 'danica',
    frame: 911,
    clock: 30.3,
    label: '入场后普攻雷伤 5,507 显示大字，32.61 秒再暴击仍在冷却内',
    proc: true,
  },
  {
    cycle: 3,
    id: 'alyosha',
    frame: 1349,
    clock: 44.91,
    label: '雷伤 6,098 在场暴击，44.31 秒的 9,102 正逢切人，可能更早触发',
    proc: true,
  },
  {
    cycle: 3,
    id: 'danica',
    frame: 1582,
    clock: 52.65,
    label: '入场和 Q 首击为非暴击档，2,488 与切人重叠，未确认触发',
    proc: null,
  },
  { cycle: 4, id: 'alyosha', frame: 1939, clock: 64.62, label: 'E 40,750 为暴击档', proc: true },
  { cycle: 4, id: 'danica', frame: 2139, clock: 71.22, label: 'Q 连击 1,254 大字暴击，随后再一次 1,254', proc: true },
  {
    cycle: 5,
    id: 'alyosha',
    frame: 2536,
    clock: 84.48,
    label: 'E 40,556 在场暴击，前一击 4,842 为非暴击档',
    proc: true,
  },
  {
    cycle: 5,
    id: 'danica',
    frame: 2739,
    clock: 91.26,
    label: 'Q 首击 48,372 和 7,884 暴击，仍在场，只计一组',
    proc: true,
  },
  {
    cycle: 6,
    id: 'alyosha',
    frame: 3120,
    clock: 103.98,
    label: 'E 21,387 为非暴击档，紧接着的雷伤 9,142 大字暴击',
    proc: true,
  },
  {
    cycle: 6,
    id: 'danica',
    frame: 3259,
    clock: 108.63,
    label: '入场 48,556 大字暴击，时间由 Q 动画后日志复核',
    proc: true,
  },
]
