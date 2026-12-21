import { cases } from './ice.ts'

// Reconstruct inputs on the dummy clock, without the adaptive policy.
// Numbers below are visible contact times. Separate the estimated
// animation lead (frames) from those measurements. Execution can run
// late because of animation locks, swaps, energy and cooldowns.
const rounds: [number, number, number, number, number, number, number, number[], number, number[], number[]][] = [
  // Alyosha E / Q tick, Odette E / E2, Danica entry / Q, hold E, pre-Q input frames, Q, N1..5, D1..3
  [
    2.52,
    5.46,
    5.76,
    6.27,
    8.31,
    11.64,
    13.2,
    [811, 837],
    16.5,
    [16.62, 16.98, 17.7, 18.24, 19.44],
    [19.74, 20.88, 22.56],
  ],
  [
    23.64,
    26.31,
    26.64,
    27.12,
    29.31,
    32.37,
    33.75,
    [2035, 2060, 2097],
    37.44,
    [37.71, 38.04, 38.85, 39.39, 40.62],
    [40.95, 42.15, 43.86],
  ],
  // No visible Adagio damage here. Use the weapon status change, not
  // the previous Wing double hit at 46.62, as the cue for E.
  [
    45.24,
    46.83,
    47.22,
    47.97,
    50.16,
    52.17,
    53.67,
    [3229, 3256, 3287],
    57.27,
    [57.39, 57.78, 58.53, 59.1, 60.27],
    [60.66, 61.89, 63.69],
  ],
  [
    64.62,
    66.15,
    66.48,
    67.02,
    69.03,
    71.07,
    72.57,
    [4373, 4395, 4434, 4470],
    76.62,
    [77.01, 77.25, 77.91, 78.48, 79.65],
    [80.01, 81.03, 82.74],
  ],
  [
    84.48,
    85.98,
    86.55,
    87.24,
    89.19,
    91.26,
    92.82,
    [5577, 5601, 5638],
    96.36,
    [96.51, 96.93, 97.74, 98.28, 99.54],
    [99.9, 101.04, 102.9],
  ],
  [
    103.92,
    105.51,
    106.02,
    106.53,
    108.63,
    110.55,
    111.96,
    [6726, 6748, 6781],
    115.08,
    [115.26, 115.74, 116.46, 116.97, 118.11],
    [118.41, 119.55],
  ],
]
function recordedConfig() {
  const commands = [cases[0].config.split('wait(')[0].trimEnd()]
  const at = (frame, action) =>
    commands.push('wait(' + Math.round(frame) + ' - f()); ' + action + (action.endsWith('}') ? '' : ';'))
  const cue = (time, lead, action) => at(60 * time - lead, action)
  const q = (t, lead, id) =>
    cue(
      t,
      lead,
      'for let j=0; j<=12; j=j+1 { if .' + id + '.burst.ready { ' + id + ' burst; break; } if j<12 { wait(2); } }',
    )
  cue(0.75, 27, 'danica attack')
  cue(1.35, 22, 'danica skill')
  for (const [r, [e, aq, oe, coda, entry, dq, hold, pre, burst, normal, doom]] of rounds.entries()) {
    cue(e, r === 0 ? 42 : 39, 'alyosha swap')
    cue(e, 18, 'if .alyosha.skill.ready { alyosha skill; }')
    if (r < 2) {
      cue(r ? 24.42 : 3.39, 13, 'alyosha attack')
      cue(r ? 24.87 : 3.81, 15, 'alyosha attack')
    }
    q(aq, 79, 'alyosha')
    cue(oe, r === 2 ? 59 : 36, 'odette swap')
    cue(oe, 23, r === 2 ? 'odette skill[miss=1]' : 'odette skill')
    cue(coda, 11, 'odette skill')
    cue(entry, 48, 'danica swap')
    if (r === 0) cue(9.21, 17, 'danica attack:2')
    if (r === 1) cue(30.3, 17, 'danica attack')
    q(dq, 102, 'danica')
    if (r === 2) cue(52.65, 17, 'danica attack')
    cue(hold, 65, 'anastasya swap')
    cue(hold, 44, 'if .anastasya.skill.ready { anastasya skill[hold=1]; }')
    pre.forEach((f, i) => at(f, 'anastasya attack' + (i === 3 ? '[cut=1]' : '')))
    q(burst, 116, 'anastasya')
    normal.forEach((t, i) =>
      cue(t, [8, 6, 14, 12, 32][i], 'anastasya attack' + (i === 4 && (r === 0 || r === 5) ? '[cut=2]' : '')),
    )
    doom.forEach((t, i) =>
      cue(t, [5, 19, 74][i], 'if .anastasya.unseal == ' + (i + 2) + ' { anastasya skill[unseal=' + (i + 2) + ']; }'),
    )
  }
  return commands.join('\n') + '\n'
}
// Hold the same seed across all variants to get the 18 observed casts.
// Screened on action availability (including random normal attack energy),
// not damage. This is a conditional replay, not an estimate of the mean.
export const recorded = { ...cases[0], seed: 730008, config: recordedConfig() }
