// BV1eZhd6fEGv P12, dummy clock in seconds. Keep the published case and
// input hash in swirl.ts. No reaction, crit or buff is an input to the replay.
import { readFileSync } from 'node:fs'
import { cases, swirlOpening } from './swirl.ts'

const original = cases[0]
const swap = 5
const atHit = (time: number, lead: number) =>
  'wait(' + (original.warmupFrames + Math.round(time * 60) - lead) + ' - f()); '

// Recorded E -> Star 1 takes 3.12 s in the opener and about 3.09 s
// after that. The later casts include hitlag from the Traveler's N1C.
const opening =
  swirlOpening
    .split('wait(75);')[0]
    .replace('swap_delay=10', 'swap_delay=' + swap)
    .replace('[start_energy=0]', '[start_energy=0,plume_frames=109,wing_frames=125]')
    .replace('cd=0.3186;', 'cd=0.3186 er=0.30;') +
  atHit(0.93, 34 + swap) +
  'vodyanitsa skill; ' +
  atHit(1.86, 23 + swap) +
  'odette skill:2; ' +
  atHit(4.11, 19 + swap) +
  'luminecryo skill[travel=27];\n'

const skill = 'vesna skill; '
const slash = 'vesna attack,charge; '
const n1 = (time: number) => atHit(time, 13) + 'vesna attack; '
const combo = (time: number) => atHit(time, 13) + slash
const burst = (time: number) =>
  atHit(time, 132) +
  'for let n = 0; n < 12; n = n + 1 { if .vesna.energy < .vesna.energymax { wait(5); } } ' +
  'if .vesna.burst.ready { vesna burst; } else { vesna attack:3,charge; } ' +
  atHit(time + 22 / 60, 24) +
  skill

// A cue may delay a command but never bypasses the action lock.
function support(adagio: number, ice: number, javelin: number, normal: number) {
  return (
    atHit(adagio, 23 + swap) +
    'odette skill:2; luminecryo swap; ' +
    atHit(ice, 19) +
    'luminecryo skill[travel=6]; ' +
    atHit(javelin, 42) +
    'if .luminecryo.burst.ready { luminecryo burst; } ' +
    atHit(normal, 16) +
    'luminecryo attack,charge;\n'
  )
}
const start = (water: number, wind: number) => atHit(water, 34 + swap) + 'vodyanitsa skill; ' + atHit(wind, 29 + swap)
const firstThree = (time: number) => skill + combo(time) + skill + slash + skill + slash + skill
const fourth = (time: number) => combo(time) + skill
const finish = (fifth: number, sixth: number) => combo(fifth) + combo(sixth) + skill
const rotation = [
  atHit(5.43, 29 + swap) +
    firstThree(5.64) +
    fourth(11.01) +
    n1(13.29) +
    atHit(14.82, 31) +
    'vesna charge; ' +
    combo(15.48) +
    skill,
  support(18.15, 20.49, 21.48, 22.38),
  start(24.15, 25.14) +
    skill +
    skill +
    combo(25.77) +
    skill +
    slash +
    combo(28.74) +
    skill +
    fourth(30.99) +
    n1(33.27) +
    burst(35.61),
  support(37.53, 39.93, 40.95, 41.79),
  // The water hit updates the clock at 43.62, the Plume at 43.68.
  start(43.62, 44.67) + firstThree(44.85) + fourth(50.13) + finish(52.41, 53.7),
  support(56.25, 58.47, 59.55, 60.33),
  start(62.07, 63.18) + firstThree(63.39) + combo(68.73) + atHit(70.17, 13) + 'vesna attack:2; ' + burst(72.96) + skill,
  support(76.23, 78.57, 79.62, 80.43),
  start(82.26, 83.34) + firstThree(83.61) + fourth(88.86) + finish(91.17, 92.43),
  support(95.1, 97.47, 98.52, 99.33),
  start(101.07, 102.06) + firstThree(102.3) + fourth(107.61) + burst(111.93),
  // Last cast inferred from the first Plume at 116.10. The final Plume
  // is already in the scoreboard reading at 120.00.
  support(113.85, 116.28, 117.3, 118.2),
  atHit(119.55, swap) + 'vodyanitsa swap;',
].join('\n')

// The video frame identifies a scoreboard update. The dummy time is a separate
// observation. Batched updates cannot identify the damage of an individual hit.
export const p12Scoreboard = readFileSync(new URL('../../examples/validation/swirl-hits.tsv', import.meta.url), 'utf8')
  .trimEnd()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    const [frame, id, increment, cumulative] = line.split('\t')
    return { frame: Number(frame), id, increment: Number(increment), cumulative: Number(cumulative) }
  })

function contact(frame: number, t: number, id: string, ability: string, ordinal = 1, crit = true) {
  const row = p12Scoreboard.find((r) => r.frame === frame && r.id === id)
  if (!row) throw Error('P12 缺少计分读数 F' + frame + ' ' + id)
  return { t, id, ability, damage: row.increment, ordinal, crit }
}
const adagio = 'Adagio: Phantom Night Dancers'
const codaSwirl = "Coda at Dawn's Tolling (Stellar Swirl)"
const fog = 'Ice Fog Piercer'
const iceBurst = 'Frostbound Javelin (Stellar Swirl)'
const charge = (n: 0 | 1) => 'Charge ' + n + ' (Stellar Swirl)'
// Only these 32 additional increments in the 720p review were labelled as
// individual attacks. Preserve the original 26 labels and their config hash.
const laterHits = [
  contact(611, 18.13, 'odette', adagio, 2),
  contact(655, 19.59, 'odette', codaSwirl),
  contact(682, 20.49, 'luminecryo', fog, 2),
  contact(1193, 37.53, 'odette', adagio, 3),
  contact(1237, 38.99, 'odette', codaSwirl, 2),
  contact(1266, 39.96, 'luminecryo', fog, 3),
  contact(1296, 40.96, 'luminecryo', iceBurst, 6),
  contact(1338, 42.36, 'luminecryo', charge(0), 2),
  contact(1346, 42.63, 'luminecryo', charge(1), 2),
  contact(1755, 56.26, 'odette', adagio, 4, false),
  contact(1796, 57.63, 'odette', codaSwirl, 3),
  contact(1821, 58.46, 'luminecryo', fog, 4),
  contact(1860, 59.76, 'luminecryo', iceBurst, 11),
  contact(2354, 76.23, 'odette', adagio, 5),
  contact(2397, 77.66, 'odette', codaSwirl, 4),
  contact(2425, 78.59, 'luminecryo', fog, 5),
  contact(2456, 79.63, 'luminecryo', iceBurst, 16),
  contact(2498, 81.03, 'luminecryo', charge(0), 4, false),
  contact(2505, 81.26, 'luminecryo', charge(1), 4),
  contact(2920, 95.09, 'odette', adagio, 6, false),
  contact(2963, 96.53, 'odette', codaSwirl, 5, false),
  contact(2992, 97.49, 'luminecryo', fog, 6),
  contact(3023, 98.53, 'luminecryo', iceBurst, 21),
  contact(3065, 99.93, 'luminecryo', charge(0), 5),
  contact(3073, 100.19, 'luminecryo', charge(1), 5),
  contact(3484, 113.89, 'odette', adagio, 7),
  contact(3527, 115.33, 'odette', codaSwirl, 6),
  contact(3556, 116.29, 'luminecryo', fog, 7),
  contact(3586, 117.29, 'luminecryo', iceBurst, 26),
  contact(3614, 118.23, 'luminecryo', 'Normal 0', 6),
  contact(3630, 118.76, 'luminecryo', charge(0), 6),
  contact(3639, 119.06, 'luminecryo', charge(1), 6),
]

export const p12 = {
  ...original,
  id: 'swirl-p12',
  hits: [...original.hits, ...laterHits],
  config: opening + rotation + '\n',
  counts: { odette: 146, luminecryo: 117, vodyanitsa: 36, vesna: 367 },
  travelerTotals: [21377, 478829, 1012496, 1557944, 2020462, 2574202, 3125858],
  pinions: [18, 13, 18, 14, 18, 12],
  swirls: [14, 12, 14, 10, 14, 9],
  detonations: [4, 3, 4, 3, 4, 3],
  bursts: [410761, 405636, 431308],
}
