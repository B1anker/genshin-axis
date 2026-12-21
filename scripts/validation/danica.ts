// Seinever, BV1ovUBzkEGp. Aggregate artifact bonuses and precombat stats.
// Flat values within the video’s rounding bins keep the displayed totals.
const base = `options iteration=160 duration=124 workers=2 swap_delay=6;
target lvl=110 pyro=0.1 hydro=0.1 cryo=0.1 electro=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 pos=0,1 radius=0.75;

danica char lvl=90/90 cons=1 talent=1,10,10 +params=[start_hp%=100,start_energy=0];
danica add weapon="forgedbythegoldenmelody" refine=1 lvl=90/90 +params=[buff_type=2];
danica add set="disenchantmentindeepshadow" count=4;
danica add stats hp=5736 atk=1263 def=19 em=77 er=0.045 cr=0.3654 cd=1.694;

odette char lvl=90/90 cons=2 talent=1,10,5 +params=[start_hp%=100,start_energy=0];
odette add weapon="newbough" refine=3 lvl=90/90;
odette add set="disenchantmentindeepshadow" count=4;
odette add stats hp=4780 atk=1225.1 def=125 em=44 er=0.045 cr=0.657 cd=1.1657;

anastasya char lvl=90/90 cons=0 talent=1,7,9 +params=[start_hp%=100,start_energy=0];
anastasya add weapon="breezebornerefrain" refine=1 lvl=90/90;
anastasya add set="tenacityofthemillelith" count=4;
anastasya add stats hp=5822 atk=1399.6 def=64.5 er=0.518 cr=0.4864 cd=0.971;

alyosha char lvl=81/90 cons=6 talent=1,10,1 +params=[start_hp%=100,start_energy=0];
alyosha add weapon="favoniuslance" refine=5 lvl=90/90;
alyosha add set="heartofthefurnace" count=4;
alyosha add stats hp=7562 atk=496.4 def=401 em=70 cr=0.688 cd=0.272 er=0.887;

active anastasya;
set_particle_delay("alyosha",80);

`

// Match party changes to the 30 fps recording. Real cooldowns, energy,
// hitlag and animation locks can still delay or prevent the requested action.
// The first +18% ATK change appears at video frame 188, before the
// matching on-reaction bonus. Let the 10s weapon cycle run before t=0.
const warmupFrames = 600 - 188 * 2
const at = (frame, commands) => 'wait(' + (warmupFrames + frame * 2) + ' - f()); ' + commands + '\n'
const finish = (limit) => `for let k=0; k<12; k=k+1 {
  if .danica.will>=100 && .danica.skill.ready {
    danica skill;
  } else if .danica.purges==2 && .danica.will==0 {
    wait(26); danica attack[cut=1],dash;
    wait(28); danica attack[cut=1];
  } else {
    if .danica.purges==3 {wait(12);}
    danica attack;
  }
  if .danica.purges>=${limit} || .danica.status.danica-skill==0 {break;}
}
`
let rotation =
  at(4, 'anastasya skill;') +
  at(24, 'alyosha swap;') +
  at(31, 'alyosha skill;') +
  at(51, 'alyosha attack:2;') +
  at(84, 'if .alyosha.burst.ready {alyosha burst;}') +
  at(112, 'odette skill:2;') +
  at(180, 'danica skill,attack:2,dash,attack:2;') +
  'if .danica.will>=100 {danica skill;}\n' +
  // Q unlocks actions at 100f, while the Will refill starts at 106f.
  at(313, 'if .danica.burst.ready {danica burst; wait(7);}') +
  finish(4)
// Ice E, ice Q (0 = skipped), Odette EE, Alyosha QE, Danica return, Q.
const rounds = [
  [551, 574, 644, 693, 738, 860],
  [1154, 1188, 1256, 1309, 1359, 1478],
  [1770, 1806, 1864, 1926, 1975, 2091],
  [2382, 2420, 2486, 2544, 2589, 2709],
  [3000, 0, 3036, 3104, 3149, 3276],
]
for (const [ice, burst, duet, hunt, anchor, q] of rounds) {
  rotation += at(ice, 'anastasya skill;')
  if (burst) rotation += at(burst, 'if .anastasya.burst.ready {anastasya burst;}')
  rotation +=
    at(duet, 'odette skill:2;') +
    at(hunt, 'alyosha swap; if .alyosha.burst.ready {alyosha burst;} alyosha skill;') +
    // Save the fifth Purge for the next rotation, after the returning N4.
    at(anchor, 'danica swap; if .danica.purges==4 {danica attack,skill;}') +
    'danica skill,attack:2;\n' +
    at(q, 'for let b=0; b<18; b=b+1 { if .danica.burst.ready {danica burst; break;} wait(2); }') +
    'danica attack:2;\n' +
    (burst ? finish(4) : finish(3) + 'danica attack;\n')
}
// End on the seventh duet. A fourth Purge here would miss the dummy timer.
rotation += at(3533, 'odette skill:2;')

// videoFrame is zero-based. t is the dummy clock on the HUD, which
// refreshes in ~0.15s steps. Neither is an engine frame or a key press.
const purge = 'Will to Purge (Stellar-Conduct)'
const coda = "Coda at Dawn's Tolling"
const hits = [
  [15, 0.45, 'anastasya', 'Skill (Tap)', 5109],
  [42, 1.35, 'alyosha', 'Skill', 13222],
  [58, 1.8, 'alyosha', 'Normal 0', 826],
  [68, 2.25, 'alyosha', 'Normal 1', 832],
  [126, 4.05, 'alyosha', 'Burst', 2523],
  [131, 4.2, 'odette', 'Adagio: Phantom Night Dancers', 9845],
  [145, 4.8, 'anastasya', 'Skill (DoT)', 4482, 2],
  [148, 4.8, 'anastasya', 'Skill (DoT) (Stellar-Conduct)', 13757, 2],
  [148, 4.8, 'odette', coda, 11650],
  [148, 4.8, 'alyosha', 'Tugarin', 1973],
  [151, 4.95, 'odette', coda, 12522, 2],
  [155, 5.1, 'odette', coda, 12522, 3],
  [171, 5.55, 'odette', coda + ' (Stellar-Conduct)', 757163],
  [171, 5.55, 'odette', 'Daybreak Finale (C1) (Stellar-Conduct)', 412721],
  [202, 6.6, 'danica', 'Skill', 5922],
  [220, 7.2, 'danica', 'Storm Anchor Normal 1', 11428],
  [239, 7.8, 'danica', 'Storm Anchor Normal 2', 11182],
  [266, 8.7, 'danica', 'Storm Anchor Normal 1', 12622, 2],
  [285, 9.45, 'danica', 'Storm Anchor Normal 2', 11804, 2],
  [308, 10.2, 'danica', purge, 221643],
  [398, 13.2, 'danica', purge, 564301, 2],
  [424, 14.1, 'danica', 'Storm Anchor Normal 3', 7754],
  [450, 14.85, 'danica', 'Storm Anchor Normal 3', 7754, 2],
  [475, 15.75, 'danica', purge, 579552, 3],
  [508, 16.8, 'danica', 'Storm Anchor Normal 4', 18232],
  [532, 17.7, 'danica', purge, 596827, 4],
  [779, 25.95, 'danica', purge, 670403, 5],
  [972, 32.25, 'danica', purge, 195582, 6, false],
].map(([videoFrame, t, id, ability, damage, ordinal = 1, crit = true]) => ({
  videoFrame,
  t,
  id,
  ability,
  damage,
  ordinal,
  crit,
}))

export const cases = [
  {
    id: 'danica',
    url: 'https://www.bilibili.com/video/BV1ovUBzkEGp/',
    fps: 30,
    config: base + rotation,
    warmupFrames,
    duration: 120,
    total: 40237618,
    reportedDps: 335313,
    actual: { danica: 18962476, odette: 16457086, anastasya: 4303696, alyosha: 514360 },
    hits,
  },
]
