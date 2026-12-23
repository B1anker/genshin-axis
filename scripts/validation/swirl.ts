// BV1eZhd6fEGv, P12. Reconstructed totals apply only to this offline replay.
export const swirlOpening = `options duration=122 iteration=160 workers=2 swap_delay=10;
target lvl=110 resist=0.1 freeze_resist=0 pos=0,1.5 radius=0.75;
odette char lvl=90/90 cons=0 talent=1,10,6 +params=[start_energy=0];
odette add weapon="silverlight" refine=5 lvl=90/90;
odette add set="heartofthefurnace" count=4;
odette add stats hp=6178 atk=1279.58 def=74 em=79 cr=0.556 cd=1.0178 er=0.11;

luminecryo char lvl=90/90 cons=4 talent=9,1,9 +params=[start_energy=0];
luminecryo add weapon="exaiphanesblade" refine=3 lvl=90/90;
luminecryo add set="noblesseoblige" count=4;
luminecryo add stats hp=5019.1 atk=1178.16 def=72.9 em=21 cr=0.322732 cd=1.6109 er=0.479;

vodyanitsa char lvl=90/90 cons=0 talent=1,10,1 +params=[start_energy=0];
vodyanitsa add weapon="thrillingtalesofdragonslayers" refine=5 lvl=90/90;
vodyanitsa add set="tenacityofthemillelith" count=4;
vodyanitsa add stats hp=33662 atk=408.75 def=215.79 em=40 cr=0.1011 cd=0.3186;

vesna char lvl=90/90 cons=0 talent=1,10,10 +params=[start_energy=0];
vesna add weapon="newbough" refine=1 lvl=90/90;
vesna add set="scarletproof" count=4;
vesna add stats hp=6602.6 atk=1260.18 em=79 cr=0.4161 cd=1.30592 er=0.466;

active vodyanitsa;
vesna swap;
wait(75);
vodyanitsa skill;
odette skill:2;
luminecryo skill;
`
const warmupFrames = 74
// Input cues in video seconds, the dummy clock starts around frame 68 (30 fps).
const at = (t, cmd) => 'wait(' + Math.round(60 * t - 136 + warmupFrames) + ' - f()); ' + cmd + '\n'
const e = 'vesna skill;'
const n1c = 'vesna attack,charge;'
const n3c = 'vesna attack:3,charge;'
const q = (id) => 'if .' + id + '.burst.ready { ' + id + ' burst; }'
// P12 F2148–2290 shows the skill lit through the second Q. Other Q windows
// show a spent charge before the cinematic and one final skill after it.
function carry(t: number, burst?: any, earlyBurst?: any) {
  // Approximate commands where the video shows stance/skill changes but no keys.
  let actions = at(t, burst ? e + e + n1c + e + n1c + e + n3c + (earlyBurst ? '' : e) : e + (n1c + e).repeat(4))
  if (burst) {
    // Allow up to 60 frames for a particle in flight. Never force an unready Q.
    const waitForEnergy = 'for let n = 0; n < 12; n = n + 1 { if .vesna.energy < .vesna.energymax { wait(5); } }'
    actions += at(burst, waitForEnergy + ' if .vesna.burst.ready { vesna burst; } else { ' + n3c + ' }')
  } else {
    actions += n3c + '\n'
  }
  return actions + e.repeat(earlyBurst ? 2 : 1) + '\n'
}
let rotation = carry(7.13)
for (const [odette, traveler, vodyanitsa, vesna, burst, earlyBurst] of [
  [19.85, 22.1, 25.63, 27.05, 35.4],
  [38.6, 41.3, 45.13, 46.55],
  [57.53, 60.05, 63.55, 65.03, 72.8, true],
  [77.5, 80.17, 83.77, 85.14],
  [97.6, 99.4, 102.57, 103.94, 112],
] as [number, number, number, number, number?, boolean?][]) {
  rotation +=
    at(odette, 'odette skill:2;') +
    at(traveler, 'luminecryo skill; ' + q('luminecryo') + ' luminecryo attack,charge;') +
    at(vodyanitsa, 'vodyanitsa skill;') +
    carry(vesna, burst, earlyBurst)
}
rotation += at(116.8, 'odette skill:2;') + at(119.5, 'luminecryo skill; ' + q('luminecryo'))

const waterE = 'Rechitativ: Sonorous Dawn'
const coda = "Coda at Dawn's Tolling"
const iceBurst = 'Frostbound Javelin (Stellar Swirl)'
const vesnaBurst = 'Burst (Stellar Swirl)'
const hit = (t, id, ability, damage, ordinal = 1, crit = true) => ({ t, id, ability, damage, ordinal, crit })
const hits = [
  hit(0.93, 'vodyanitsa', waterE, 3409),
  hit(1.86, 'odette', 'Adagio: Phantom Night Dancers', 12683),
  hit(2.43, 'odette', coda, 11749),
  hit(2.55, 'odette', coda, 11749, 2),
  hit(2.67, 'odette', coda, 11749, 3),
  hit(3.27, 'odette', coda + ' (Stellar-Conduct)', 177400),
  hit(4.11, 'luminecryo', 'Ice Fog Piercer', 9953),
  hit(4.11, 'vodyanitsa', "Horn of Spring's Call", 3406, 1, false),
  hit(4.11, 'odette', '"Plume" Dance Move', 7843),
  hit(5.64, 'vesna', 'Normal 0', 2229),
  hit(21.48, 'luminecryo', iceBurst, 58122),
  hit(21.99, 'luminecryo', iceBurst, 58122, 2),
  hit(22.08, 'luminecryo', iceBurst, 58122, 3),
  hit(22.2, 'luminecryo', iceBurst, 47554, 4),
  hit(22.2, 'luminecryo', iceBurst, 47554, 5),
  hit(22.38, 'luminecryo', 'Normal 0', 3569),
  hit(22.95, 'luminecryo', 'Charge 0 (Stellar Swirl)', 79287),
  hit(23.19, 'luminecryo', 'Charge 1 (Stellar Swirl)', 89094),
  hit(24.15, 'vodyanitsa', waterE, 1875, 2, false),
  hit(35.61, 'vesna', vesnaBurst, 410761),
  hit(43.68, 'vodyanitsa', waterE, 1874, 3, false),
  hit(62.07, 'vodyanitsa', waterE, 3410, 4),
  hit(72.96, 'vesna', vesnaBurst, 405636, 2),
  hit(82.26, 'vodyanitsa', waterE, 3410, 5),
  hit(101.07, 'vodyanitsa', waterE, 3410, 6),
  hit(111.93, 'vesna', vesnaBurst, 431308, 3),
]
export const cases = [
  {
    id: 'swirl',
    url: 'https://www.bilibili.com/video/BV1eZhd6fEGv/?p=12',
    fps: 30,
    config: swirlOpening + rotation,
    warmupFrames,
    duration: 120,
    reportedDps: 184528,
    total: 22143031,
    actual: { odette: 4164247, luminecryo: 3125858, vodyanitsa: 87442, vesna: 14765484 },
    hits,
  },
]
