import { prepareBurst, leaveTurn } from '../../lib/adaptive.ts'

// BV1c9m2zzESo, P1. The artifact screens give aggregate bonuses. Keep
// these in an offline fixture so no video stat is injected into user builds.
const roster = `anastasya char lvl=90/90 cons=0 talent=1,8,9 +params=[start_hp%=100,start_energy=0];
anastasya add weapon="chainbreaker" refine=5 lvl=90/90;
anastasya add set="disenchantmentindeepshadow" count=4;
anastasya add stats hp=6550 atk=1218 def=127.5 em=35 cr=0.6104 cd=0.816 er=0.3821;
danica char lvl=80/90 cons=0 talent=1,6,10 +params=[start_hp%=100,start_energy=0];
danica add weapon="favoniusgreatsword" refine=5 lvl=90/90;
danica add set="tenacityofthemillelith" count=4;
danica add stats hp=6745 atk=1484 def=120 cr=0.3383 cd=0.808 er=0.285;
odette char lvl=90/90 cons=0 talent=1,9,8 +params=[start_hp%=100,start_energy=0];
odette add weapon="finaleofthedeep" refine=5 lvl=90/90;
odette add set="heartofthefurnace" count=4;
odette add stats hp=5288 atk=1219 def=153 em=37 cr=0.6531 cd=0.692 er=0.4469;
alyosha char lvl=90/90 cons=6 talent=1,9,4 +params=[start_hp%=100,start_energy=0];
alyosha add weapon="favoniuslance" refine=5 lvl=90/90;
alyosha add set="noblesseoblige" count=4;
alyosha add stats hp=7379 atk=1652 def=127 cr=0.1944 cd=0.396 er=0.5375;`
const base = (iceDelay) => `options iteration=160 duration=120 workers=2 swap_delay=6;
target lvl=105 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
${roster}
active danica;
${['danica', 'anastasya', 'odette', 'alyosha'].map((id) => 'set_particle_delay("' + id + '",' + (id === 'anastasya' ? iceDelay : 34) + ');').join('\n')}
`
// Times in seconds on the dummy clock. These are action cues, never
// commands to force a particular hit, crit, resource value or damage roll.
const at = (t, script) => 'wait(' + Math.round(60 * t) + ' - f()); ' + script + '\n'
const ready = (id, act) => 'if .' + id + '.' + act + '.ready { ' + id + ' ' + act + '; }'
// Poll for an in-flight particle for at most 0.4 s. A missed energy
// or cooldown check skips Q and never changes energy or the build.
const q = (id) =>
  'for let j=0; j<=12; j=j+1 { if .' + id + '.burst.ready { ' + id + ' burst; break; } if j<12 { wait(2); } }'
const join = (...actions) => actions.filter(Boolean).join('\n')
const burstCue = (policy, id) => join(prepareBurst(policy, id), q(id))
function archon(policy, hold, n, burst, d1, d2, d3, cut = 0) {
  const unseal = (time, i) => at(time, 'if .anastasya.unseal == ' + i + ' { anastasya skill[unseal=' + i + ']; }')
  // Common input cadence inferred from the first full post-Q string.
  // Later strings use the same gaps, including rounds with a late Q.
  const post = [0, 0.4, 1, 1.73, 2.45]
    .map((dt, k) => at(burst + 1.95 + dt, 'anastasya attack' + (k === 4 && cut ? '[cut=' + cut + ']' : '') + ';'))
    .join('')
  return (
    at(hold - 0.35, join(leaveTurn(policy, 'danica'), 'anastasya swap;')) +
    at(hold, 'if .anastasya.skill.ready { anastasya skill[hold=1]; }') +
    at(hold + 0.94, 'anastasya attack:' + n + ';') +
    at(burst, 'if .anastasya.status.anastasya-skill-hold > 0 { ' + burstCue(policy, 'anastasya') + ' }') +
    post +
    unseal(d1, 2) +
    unseal(d2, 3) +
    (d3 ? unseal(d3, 4) : '')
  )
}
function inputs(normals: boolean, policy?: any) {
  const swap = (from, to) => join(leaveTurn(policy, from), to + ' swap;')
  const cue = (id) => burstCue(policy, id)
  let rotation =
    at(0.3, 'danica attack;') +
    at(0.98, 'danica skill;') +
    at(1.81, swap('danica', 'alyosha')) +
    at(2.22, 'alyosha skill;') +
    at(3.15, 'alyosha attack:2;') +
    at(4.15, cue('alyosha')) +
    at(5.15, swap('alyosha', 'odette')) +
    at(5.38, 'odette skill:2;') +
    at(7.6, swap('odette', 'danica')) +
    (normals ? at(8.93, 'danica attack:2;') : '') +
    at(9.82, cue('danica')) +
    archon(policy, 12.45, 2, 14.56, 19.64, 20.56, 21.33, 2)
  // The second support cycle includes two normals. Only the first two
  // slot attacks fit in the last recorded window.
  for (const [e, aq, oe, oe2, entry, dq, ...sequence] of [
    [23.34, 25.14, 26.26, 26.95, 28.6, 30.5, 32.92, 3, 35.5, 40.9, 41.86, 42.63],
    [44.94, 45.5, 46.24, 47.79, 48.9, 50.4, 52.88, 3, 54.86, 60.58, 61.48, 62.46],
    [64.32, 65.0, 66.1, 66.84, 68.3, 69.4, 71.83, 3, 74.69, 79.93, 80.55, 81.3],
    [84.18, 84.7, 86.17, 87.06, 88.5, 89.55, 92.09, 3, 94.27, 99.9, 100.8, 101.67],
    [103.7, 104.2, 105.76, 106.44, 107.8, 109, 111.23, 2, 113.15, 118.15, 119.23, null, 2],
  ]) {
    rotation +=
      at(e - 0.35, 'alyosha swap;') +
      at(e, ready('alyosha', 'skill')) +
      (e < 30 ? at(24.2, 'alyosha attack:2;') : '') +
      at(aq, cue('alyosha')) +
      at(oe - 0.21, swap('alyosha', 'odette')) +
      at(oe, 'odette skill;') +
      at(oe2, 'odette skill;') +
      at(entry, swap('odette', 'danica')) +
      (normals && entry < 30 ? at(30.02, 'danica attack;') : '') +
      at(dq, cue('danica')) +
      archon(policy, ...(sequence as [number, number, number, number, number, number | null, number?]))
  }
  return rotation
}
// Keep the exact input from the original five-Q reproduction. The revised
// replay includes the visible normals. Only the Cryo driver's delay uses
// the ~31 video-frame median between her hold hit and final Q gauge flash.
export const originalConfig = base(34) + inputs(false)
export const withNormals = base(34) + inputs(true)
export const adaptiveConfig = (policy?: any) => base(62) + inputs(true, policy)
const hit = (t, id, ability, damage, ordinal = 1, crit = true) => ({ t, id, ability, damage, ordinal, crit })
const star = (t: number, ability: string, damage: number, i?: number) =>
  hit(t, 'anastasya', ability + ' (Stellar-Conduct)', damage, i)
// A skipped Q changes all subsequent ordinals. Use the recorded window
// for these once-per-cycle hits. Never match on damage.
const burst = (t, damage, i) => ({ ...star(t, 'The Evernight Yields to Dawn', damage, i), byTime: true })
const hits = [
  hit(0.75, 'danica', 'Normal 0', 1749),
  hit(1.35, 'danica', 'Skill', 1878),
  hit(2.52, 'alyosha', 'Skill', 14624, 1, false),
  hit(3.39, 'alyosha', 'Normal 0', 629, 1, false),
  hit(3.81, 'alyosha', 'Normal 1', 634, 1, false),
  hit(5.46, 'alyosha', 'Burst', 2964, 1, false),
  hit(5.76, 'odette', 'Adagio: Phantom Night Dancers', 2326, 1, false),
  ...[6.27, 6.42, 6.63].map((t, i) => hit(t, 'odette', "Coda at Dawn's Tolling", 9813, i + 1)),
  hit(7.14, 'odette', "Coda at Dawn's Tolling (Stellar-Conduct)", 325452),
  hit(8.31, 'danica', 'Skill Entry', 38246),
  hit(9.21, 'danica', 'Storm Anchor Normal 1', 4966),
  hit(9.87, 'danica', 'Storm Anchor Normal 2', 2266, 1, false),
  hit(30.3, 'danica', 'Storm Anchor Normal 1', 5507, 2),
  hit(13.2, 'anastasya', 'Skill (Hold)', 18650),
  star(13.65, 'Normal 0', 67587),
  star(14.28, 'Normal 1', 76891),
  burst(16.5, 602233, 1),
  star(16.62, 'Normal 0', 74842, 2),
  star(17.25, 'Normal 1', 82565, 2),
  star(17.7, 'Normal 2', 100225),
  star(18.75, 'Normal 3', 108524),
  hit(19.44, 'anastasya', 'Normal 4', 4763),
  hit(19.59, 'anastasya', 'Normal 4', 4763, 2),
  star(20.13, 'Doom 1', 122257),
  star(20.88, 'Doom 2', 203763),
  star(22.56, 'Doom 3', 309040),
  hit(33.75, 'anastasya', 'Skill (Hold)', 18789, 2),
  burst(37.44, 541912, 2),
  burst(56.79, 588838, 3),
  burst(76.62, 651677, 4),
  burst(96.36, 604752, 5),
  burst(115.08, 651677, 6),
]
export const cases = [
  {
    id: 'ice',
    url: 'https://www.bilibili.com/video/BV1c9m2zzESo/?p=1',
    fps: 30,
    config: base(62) + inputs(true),
    duration: 119.76,
    seed: 730003,
    reportedDps: 143329,
    total: 17164887,
    actual: { anastasya: 11507955, danica: 706872, odette: 4231781, alyosha: 718279 },
    hits,
  },
]
