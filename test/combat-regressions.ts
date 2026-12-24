import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { effectWindows } from '../lib/effects.ts'
import { parsePartyFromConfig } from '../scripts/compare-engines.ts'
import { p12 } from '../scripts/validation/swirl-p12.ts'

const input = (path: string) => readFileSync(join(import.meta.dir, '..', path + '.txt'), 'utf8')
const fixture = (name: string) => input('rust/fixtures/regressions/' + name)
const frozen = (id: string) => input('docs/engine/inputs/' + id)

function row(trace: any, event: string, frame: number, msg: string) {
  const entries = trace.logs.filter((e) => e.event === event && e.frame === frame && e.msg === msg)
  assert.equal(entries.length, 1, `${event} at frame ${frame}: ${msg}`)
  return entries[0].logs
}

// Damage breakdowns of one ability in hit order.
const calcs = (trace: any) => (msg: string) =>
  trace.logs.filter((e) => e.event === 'calc' && e.msg === msg).map((e) => ({ frame: e.frame, ...e.logs }))
const source = (sources: any[] | undefined, key: string) => sources?.find((s) => s.key === key)?.amount
const totalDef = (c: any) => c.base_def * (1 + c.def_per) + c.flat_def

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `got ${actual}, expected ${expected}`)
}

function checkSwirl(part: any, coefficient: number, flat: number) {
  near(part.reaction_coefficient, coefficient)
  near(part.special_multiplier, 1)
  near(part.flat_dmg, flat)
  const scaled =
    part.reaction_base * coefficient * (1 + part.base_damage_bonus) * (1 + part.em_bonus + part.react_bonus)
  near(part.damage, (scaled + flat) * (1 + part.elevation) * (part.crit ? 1 + part.cd : 1))
}

function chargeTargets(trace: any, segment: number) {
  return trace.logs
    .filter((e) => e.event === 'damage' && e.msg === `Musou Isshin (Charge Attack ${segment})`)
    .map((e) => e.logs.target)
}

function actions(trace: any) {
  return trace.logs
    .filter((e) => e.event === 'action' && e.logs.action)
    .map((e) => [e.frame, e.char_index, e.logs.action])
}

function hpAt(trace: any, frame: number) {
  return trace.players[0].findLast((row) => row.frame <= frame).data.hp
}

// Assert mechanics independently on each backend. Two matching traces can share the same bug.
export const combatRegressions = [
  {
    name: 'P12 reproduces six separate swirl windows, three TTDS bursts and the Traveler finish',
    config: p12.config,
    seed: 730003,
    check(trace) {
      const hits = trace.logs.filter(
        (e) =>
          e.event === 'calc' &&
          e.logs.damage > 0 &&
          e.frame >= p12.warmupFrames &&
          e.frame < p12.warmupFrames + p12.duration * 60,
      )
      const traveler = hits.filter((e) => e.char_index === 1)
      assert.equal(traveler.length, p12.counts.luminecryo)
      assert.deepEqual(
        traveler.slice(-5).map((e) => e.msg),
        ['Normal 0', 'Charge 0 (Stellar Swirl)', 'Charge 1 (Stellar Swirl)', 'Frostpierce Star', 'Frostpierce Star'],
      )
      // The last charged slash crosses Odette's next stack transfer in the video.
      assert.ok(Math.abs(traveler.at(-3).logs.dmg_if_crit - 122081) < 5)
      assert.equal(hits.filter((e) => e.char_index === 2).length, p12.counts.vodyanitsa)
      const pinions: number[] = []
      const swirls: number[] = []
      const detonations: number[] = []
      for (const hit of hits) {
        if (hit.msg === 'The Art of Victory') {
          pinions.push(0)
          swirls.push(0)
          detonations.push(0)
        }
        if (hit.msg === 'Wind Pinion') pinions[pinions.length - 1]++
        if (hit.msg === 'Stellar Swirl') swirls[swirls.length - 1]++
        if (hit.msg === 'Stellar Swirl Detonation') detonations[detonations.length - 1]++
      }
      assert.deepEqual(pinions, p12.pinions)
      assert.deepEqual(swirls, p12.swirls)
      assert.deepEqual(detonations, p12.detonations)
      assert.equal(hits.filter((e) => e.char_index === 3).length, p12.counts.vesna)
      const bursts = hits.filter((e) => e.msg === 'Burst (Stellar Swirl)')
      assert.equal(bursts.length, p12.bursts.length)
      for (const [i, q] of bursts.entries()) {
        assert.ok(Math.abs(q.logs.total_scaling - 3177.35) < 0.01)
        assert.ok(Math.abs(q.logs.dmg_if_crit / p12.bursts[i] - 1) < 0.0002)
      }
      // All three receive TTDS. Only the last two retain a Sonorous Dawn flat bonus.
      assert.deepEqual(
        bursts.map((e) => e.logs.flat_dmg > 0),
        [false, true, true],
      )
    },
  },
  {
    name: 'Love shares a single stellar hit cooldown and carries the medal through the second Coda',
    config: fixture('vesna-medals'),
    seed: 730003,
    check(trace) {
      const gains = trace.logs.filter((e) => e.msg.startsWith('unseal points (') && e.logs.amt === 2)
      assert.equal(gains.length, 25)
      for (const [i, gain] of gains.entries()) {
        assert.ok(gain.frame - (i ? gains[i - 1].frame : 1731) >= 12)
      }
      const unlock = trace.logs.find((e) => e.msg === 'swap unsealed')
      assert.ok(Math.abs(unlock.frame - 39.12 * 60) <= 3)
      const tail = row(trace, 'calc', 2809, "Coda at Dawn's Tolling (Stellar Swirl)")
      assert.ok(Math.abs(tail.dmg_if_crit / 1193870 - 1) < 0.0004)
      // Keeping the shared medal too long overstates this next pair.
      const plume = row(trace, 'calc', 2863, '"Plume" Dance Move')
      assert.equal(Math.round(plume.dmg_if_crit), 4708)
    },
  },
  ...[41, 48, 95, 96].map((gap) => ({
    name: 'Odette schedules one Plume across an E recast after ' + gap + ' frames',
    config:
      fixture('vesna-opening').replace('duration=22', 'duration=7').split('wait(158')[0] +
      'wait(' +
      (110 + gap) +
      ' - f()); odette skill; wait(230);',
    seed: 1,
    check(trace) {
      const first = trace.logs.find((e) => e.event === 'calc' && e.msg === 'Adagio: Phantom Night Dancers')
      const plume = trace.logs.filter((e) => e.event === 'calc' && e.msg === '"Plume" Dance Move')
      // On the boundary the Coda upgrade precedes the scheduled Plume.
      const frame = gap <= 95 ? first.frame + 134 : 110 + gap + 62 + 52
      assert.deepEqual(
        plume.map((e) => e.frame),
        [frame],
      )
    },
  })),
  {
    name: 'Vesna sends six pinions over N1–N5 and two more after a charged slash',
    config:
      fixture('vesna-opening').split('wait(514')[0] + 'wait(514 - f()); vesna attack:5,charge; odette swap; wait(150);',
    seed: 1,
    check(trace) {
      const hits = trace.logs.filter((e) => e.event === 'calc')
      const slashes = hits.filter((e) => e.msg.startsWith('Normal ') || e.msg === 'Charge Attack')
      assert.equal(slashes.length, 7)
      const expected = slashes.slice(0, 6).map((e, i) => e.frame + [43, 41, 41, 41, 39, 36][i])
      const pair = slashes[6].frame + 48
      assert.deepEqual(
        hits.filter((e) => e.msg === 'Wind Pinion').map((e) => e.frame),
        [...expected, pair, pair],
      )
    },
  },
  {
    name: 'Vesna can swap after N3a and Odette interrupts the old Wing during Adagio',
    config:
      fixture('vesna-opening')
        .replace('duration=22', 'duration=26')
        .replace('cons=0 talent=1,10,8 +params=[', 'cons=0 talent=1,10,8 +params=[plume_frames=109,wing_frames=125,')
        .split('wait(180);')[0] +
      'wait(1225 - f()); vesna attack:2,attack[cut=1]; wait(1301 - f()); odette swap; wait(1307 - f()); odette skill; wait(1356 - f()); odette skill; wait(200);',
    seed: 1,
    check(trace) {
      const logs = trace.logs.filter((e) => e.event === 'calc' && e.frame >= 1225)
      assert.deepEqual(
        logs.filter((e) => e.msg === 'Normal 2').map((e) => e.frame),
        [1296],
      )
      row(trace, 'calc', 1331, 'Adagio: Phantom Night Dancers')
      const detonation = trace.logs.find(
        (e) => e.msg === 'stellar vortex' && e.frame === 1072 && e.logs.phase === 'detonate',
      )
      assert.equal(detonation.logs.stacks, 4)
      assert.equal(detonation.logs.upgraded, true)
      assert.equal(
        trace.logs.filter((e) => e.event === 'damage' && e.msg === 'Stellar Swirl' && e.frame === 1075).length,
        2,
      )
      row(trace, 'damage', 1076, 'Stellar Swirl Detonation')
      assert.deepEqual(
        logs.filter((e) => e.msg.includes('Dance Move')).map((e) => e.frame),
        [1465, 1465],
      )
    },
  },
  {
    name: 'Anastasya tap medal and party bonus expire independently from the crown',
    config:
      fixture('anastasya-honor')
        .split('active fischl;')[0]
        .replace('duration=10', 'duration=28')
        .replace('cons=0', 'cons=1') +
      'active anastasya; anastasya skill,burst; fischl swap; wait(900 - f()); fischl skill; wait(1250 - f()); anastasya swap; wait(550);',
    seed: 1,
    check(trace) {
      const skill = 'Skill (DoT) (Stellar-Conduct)'
      const medal = row(trace, 'calc', 1255, skill)
      const expired = row(trace, 'calc', 1269, 'Burst (DoT) (Stellar-Conduct)')
      near(medal.cd - expired.cd, 0.12)
      row(trace, 'calc', 1284, 'Triumph (Stellar-Conduct)')
      near(row(trace, 'calc', 1376, skill).react_bonus, 0.285)
      near(row(trace, 'calc', 1495, skill).react_bonus, 0)
    },
  },
  {
    name: 'Triumph ends additional crown hits while the next stellar pulse retains the party bonus',
    config:
      fixture('anastasya-honor').split('active fischl;')[0].replace('duration=10', 'duration=28') +
      'active anastasya; anastasya skill,burst; fischl skill; wait(1070 - f()); anastasya swap; wait(550);',
    seed: 1,
    check(trace) {
      const extra = trace.logs.filter((e) => e.event === 'calc' && e.msg.startsWith('Burst (DoT)'))
      assert.equal(extra.length, 8)
      near(row(trace, 'calc', 1027, 'Burst (DoT) (Stellar-Conduct)').react_bonus, 0.285)
      near(row(trace, 'calc', 1104, 'Triumph (Stellar-Conduct)').react_bonus, 0.285)
      near(row(trace, 'calc', 1134, 'Skill (DoT) (Stellar-Conduct)').react_bonus, 0.285)
      row(trace, 'calc', 1249, 'Skill (DoT)')
    },
  },
  {
    name: 'Odette shares the crit roll within each Stellar Swirl dance step and rerolls across steps',
    config: fixture('vesna-opening').replace(
      'cons=0 talent=1,10,8 +params=[',
      'cons=0 talent=1,10,8 +params=[plume_frames=109,wing_frames=125,',
    ),
    seed: 1,
    check(trace) {
      const rolls = []
      for (let i = 0, frame = 133 + 134; i <= 8; i++) {
        const ability = i % 2 ? '"Wing" Dance Move' : '"Plume" Dance Move'
        const base = row(trace, 'calc', frame, ability)
        if (i > 0) {
          const stellar = row(trace, 'calc', frame, ability + ' (Stellar Swirl)')
          assert.equal(stellar.is_crit, base.is_crit)
          rolls.push(base.is_crit)
        }
        frame += i % 2 ? 125 : 109
      }
      assert.equal(new Set(rolls).size, 2)
    },
  },
  {
    name: 'Lisa restarts after long idle gaps and can trigger the anchor without applying Electro',
    config: fixture('lisa-anchor'),
    seed: 730003,
    check(trace) {
      const hits = trace.logs.filter((e) => e.event === 'calc' && e.char_index === 1)
      assert.deepEqual(
        hits.map((e) => e.frame),
        [173, 272, 441, 562, 729, 884, 1019, 1138, 1280, 1420],
      )
      assert.ok(hits.every((e) => e.msg === 'Normal 0'))
      // Lisa A. One missed response at 4.53s. The fourth shot at 9.36s
      // did not apply Electro, yet the anchor landed at 9.48s.
      const co = trace.logs.filter((e) => e.event === 'calc' && e.msg === 'Skill (Coordinated)')
      assert.deepEqual(
        co.map((e) => e.frame),
        [180, 448, 569, 736, 891, 1026, 1145, 1287, 1427],
      )
    },
  },
  {
    name: 'Lisa keeps her combo through short pauses',
    config: fixture('lisa-anchor').split('wait(147')[0] + 'lisa attack; wait(12); lisa attack:2; wait(120);',
    seed: 1,
    check(trace) {
      const hits = trace.logs.filter((e) => e.event === 'calc' && e.char_index === 1)
      assert.deepEqual(
        hits.map((e) => e.msg),
        ['Normal 0', 'Normal 1', 'Normal 2'],
      )
    },
  },
  {
    name: 'Honor N5 extends the stance and C2 once per contact even when hitting two targets',
    config: fixture('anastasya-honor')
      .replace('cons=0', 'cons=2')
      .replace('active fischl;', 'target lvl=100 resist=0.1 pos=0,0 radius=1;\nactive fischl;')
      .replace('burst, attack:5', 'attack:5'),
    seed: 1,
    check(trace) {
      const hits = trace.logs.filter((e) => e.event === 'calc' && e.char_index === 0 && e.msg.startsWith('Normal 4'))
      assert.equal(hits.length, 6)
      for (const key of ['anastasya-skill-hold', 'anastasya-c2-honor']) {
        const ticks = trace.logs.filter(
          (e) => e.logs.key === key && e.msg === 'mod extended' && e.frame >= hits[0].frame,
        )
        assert.deepEqual(
          ticks.map((e) => [e.frame, e.logs.ext]),
          [
            [258, 16],
            [268, 18],
            [277, 20],
          ],
        )
      }
    },
  },
  {
    name: 'Honor standing N4 starts before expiry and finishes without C2, followed by a physical N5',
    config: fixture('honor-standing'),
    seed: 730003,
    check(trace) {
      row(trace, 'calc', 236, 'Adagio: Phantom Night Dancers')
      row(trace, 'calc', 243, 'Skill (Coordinated)')
      row(trace, 'calc', 585, 'Skill (Hold)')
      row(trace, 'calc', 592, 'Skill (Coordinated)')
      near(row(trace, 'calc', 1507, 'Normal 2 (Stellar-Conduct)').talent, 1.361516)
      for (const f of [1539, 1554]) {
        near(row(trace, 'calc', f, 'Normal 3').talent, 0.55893)
        assert.equal(row(trace, 'damage', f, 'Normal 3').ele, 'cryo')
      }
      near(row(trace, 'calc', 1562, 'Normal 3 (Stellar-Conduct)').talent, 1.19704)
      row(trace, 'calc', 1549, 'Skill (Coordinated)')
      assert.equal(row(trace, 'damage', 1609, 'Normal 4').ele, 'physical')
    },
  },
  {
    name: 'Honor C2 expires between the second N4 hit and the finisher before swapping to Danica',
    config: fixture('honor-danica'),
    seed: 730003,
    check(trace) {
      // The recording begins after Danica summoned the anchor. The
      // reconstruction adds one second of lead-in before the HUD clock.
      for (const f of [1390, 1405]) near(row(trace, 'calc', f, 'Normal 3').talent, 0.55893 * 1.3)
      near(row(trace, 'calc', 1413, 'Normal 3 (Stellar-Conduct)').talent, 1.19704)
      assert.ok(actions(trace).some(([f, i, a]) => f === 1425 && i === 0 && a === 'swap'))
    },
  },
  {
    name: 'Honor N4 first arrow can retain C2 in flight and lose the active-only flat bonus after swapping to Odette',
    config: fixture('honor-odette'),
    seed: 730003,
    check(trace) {
      assert.ok(actions(trace).some(([f, i, a]) => f === 1396 && i === 1 && a === 'swap'))
      const hit = row(trace, 'calc', 1400, 'Normal 3')
      near(hit.talent, 0.55893 * 1.3)
      near(hit.flat_dmg, 0)
      assert.equal(row(trace, 'damage', 1400, 'Normal 3').ele, 'cryo')
      assert.ok(!trace.logs.some((e) => e.event === 'calc' && e.char_index === 2 && e.frame > 1400))
    },
  },
  // The P1 hit log at 19.44 and 19.59 shows two identical Cryo hits before
  // the cancel. Only the third hit of a complete N4/N5 converts to Stellar.
  ...[4, 5].flatMap((normal) =>
    [1, 2, 3].map((count) => ({
      name: `Anastasya Honor N${normal} preserves the first ${count} hit types`,
      config: fixture('anastasya-honor').replace(
        'attack:5',
        count === 3 ? `attack:${normal}` : `attack:${normal - 1}, attack[cut=${count}]`,
      ),
      seed: 1,
      check(trace) {
        const key = `Normal ${normal - 1}`
        const hits = trace.logs.filter((e) => e.event === 'damage' && e.char_index === 0 && e.msg.startsWith(key))
        assert.deepEqual(
          hits.map((e) => e.msg),
          [key, key, key + ' (Stellar-Conduct)'].slice(0, count),
        )
        // Check damage classification and Cryo application before ICD, even
        // when a cancelled attack leaves just one hit to inspect.
        assert.deepEqual(
          hits.map((e) => [e.logs['attack-tag'], e.logs.ele, e.logs.attempted_dur]),
          [
            [1, 'cryo', 25],
            [1, 'cryo', 25],
            [36, 'cryo', 0],
          ].slice(0, count),
        )
        if (count >= 2) near(hits[0].logs.damage, hits[1].logs.damage)
      },
    })),
  ),
  {
    name: 'Anastasya N2 can cancel into a skill after just the Cryo hit',
    config: fixture('anastasya-honor').replace('attack:5', 'attack,attack[cut=1]'),
    seed: 1,
    check(trace) {
      const n2 = trace.logs.filter((e) => e.event === 'damage' && e.char_index === 0 && e.msg.startsWith('Normal 1'))
      assert.deepEqual(
        n2.map((e) => [e.msg, e.logs.ele]),
        [['Normal 1', 'cryo']],
      )
    },
  },
  {
    name: 'Anastasya N4 second arrow retains release stats but loses the on-field bonus after swapping',
    config:
      input('examples/validation/recording/team').split('wait(1502 - f());')[0].replace('duration=74', 'duration=26') +
      'wait(180);\n',
    seed: 1,
    check(trace) {
      const first = row(trace, 'calc', 1408, 'Normal 3')
      const second = row(trace, 'calc', 1423, 'Normal 3')
      assert.ok(actions(trace).some(([f, i, a]) => f === 1422 && i === 0 && a === 'swap'))
      near(second.total_scaling, first.total_scaling)
      near(first.flat_dmg, 3500)
      near(second.flat_dmg, 0)
      // The combat log at 23.73s shows 2883, with rounded artifact stats.
      assert.ok(Math.abs(second.pre_crit_dmg - 2883) < 2)
    },
  },
  {
    name: 'Anastasya tap refresh lets exactly one committed crown strike land and separates the burst hit',
    config:
      fixture('anastasya-honor').split('active fischl;')[0].replace('duration=10', 'duration=26') +
      'active anastasya; anastasya skill; wait(1193 - f()); anastasya skill,burst; wait(300);',
    seed: 1,
    check(trace) {
      const ticks = trace.logs.filter((e) => e.event === 'damage' && e.msg === 'Skill (DoT)').map((e) => e.frame)
      const first = 1 + 17 + 142
      const refreshed = 1193 + 17 + 142
      assert.deepEqual(
        ticks,
        [...Array.from({ length: 10 }, (_, i) => first + i * 119), refreshed, refreshed + 121].flatMap((f) => [
          f,
          f + 6,
        ]),
      )
      row(trace, 'damage', refreshed + 6, 'Skill (DoT)')
      row(trace, 'damage', refreshed + 20, 'Burst (DoT) (Stellar-Conduct)')
    },
  },
  {
    name: 'Vodyanitsa recast lets the last launched horn land without duplicating the next one',
    config:
      fixture('vodyanitsa').split('vodyanitsa dash;')[0].replace('duration=8', 'duration=29') +
      'vodyanitsa skill; wait(1413 - f()); vodyanitsa skill; wait(400);',
    seed: 1,
    check(trace) {
      const horns = trace.logs.filter((e) => e.event === 'damage' && e.msg === "Horn of Spring's Call")
      assert.deepEqual(
        horns.map((e) => e.frame),
        [...Array.from({ length: 8 }, (_, i) => 1 + 224 + i * 176), 1413 + 224],
      )
    },
  },
  {
    name: 'Vesna opening applies shred after the creating hit and includes the flat bonus once',
    config: fixture('vesna-opening'),
    seed: 1,
    check(trace) {
      const entry = row(trace, 'calc', 356, 'The Art of Victory')
      near(entry.res_mod, 0.9)
      near(row(trace, 'calc', 374, 'Windborne Blade Lv. 1').res_mod, 1.125)
      for (const i of [1, 2, 3]) {
        const part = row(trace, 'element', 359, 'Stellar Swirl contributor ' + i)
        checkSwirl(part, 0.75 * 1.1, 6500)
      }
      const swirl = row(trace, 'calc', 359, 'Stellar Swirl')
      near(swirl.res_mod, 1.125)
      assert.ok(Math.abs(swirl.damage - 66525) < 3)
    },
  },
  {
    name: 'Vesna C1 covers all five Spirit Blade hits of the fourth max-level cast',
    config: fixture('vesna-opening'),
    seed: 1,
    check(trace) {
      const hits = trace.logs.filter(
        (e) => e.event === 'calc' && e.frame >= 1149 && e.msg.startsWith('Windborne Blade Lv. 3 Spirit Blade'),
      )
      assert.deepEqual(
        hits.map((e) => e.frame),
        [1173, 1182, 1190, 1199, 1219],
      )
      for (const hit of hits) near(hit.logs.reaction_mods['vesna-c1'], 0.2)
      near(hits.at(-1).logs.dmg_if_crit, row(trace, 'calc', 990, hits.at(-1).msg).dmg_if_crit)
    },
  },
  {
    name: 'New Bough grants EM on the triggering hit and switches to the Radiance bonus',
    config: fixture('vesna-opening'),
    seed: 1,
    check(trace) {
      near(row(trace, 'calc', 133, 'Adagio: Phantom Night Dancers').em, 44 + 40)
      near(row(trace, 'calc', 169, "Coda at Dawn's Tolling").em, 44 + 40)
      const coda = row(trace, 'calc', 220, "Coda at Dawn's Tolling (Stellar-Conduct)")
      near(coda.em, 44 + 2 * 40)
      assert.ok(Math.abs(coda.pre_crit_dmg - 65554) < 25)
      near(row(trace, 'calc', 133 + 134 + 112, '"Wing" Dance Move (Stellar Swirl)').em, 44)
    },
  },
  {
    name: 'Sandrone second Prism Shot travels independently and receives the decoding bonus on impact',
    config: fixture('sandrone-opening'),
    seed: 1,
    check(trace) {
      const second = 'Prism Shot (Stellar-Conduct)'
      row(trace, 'snapshot', 427, 'Prism Shot')
      row(trace, 'damage', 437, 'Prism Shot')
      row(trace, 'snapshot', 445, second)
      const shot = row(trace, 'calc', 455, second)
      near(shot.base_damage_mods[3], 0.14)
      near(shot.base_damage_inputs[3].rate, 0.007)
      near(shot.reaction_mods['sandrone-c1'], 0.3)
      const teammate = row(trace, 'calc', 434, 'Triumph (C6) (Stellar-Conduct)')
      near(teammate.base_damage_mods[3], 0.14)
      assert.ok(!teammate.reaction_mods['sandrone-c1'])
    },
  },
  ...[
    [11, 1, 0],
    [20, 1, 0],
    [21, 2, 0],
    [370, 19, 6],
    [371, 20, 6],
    [400, 20, 6],
  ].map(([length, rounds, beams]) => ({
    name: 'Sandrone commits only the in-flight full Decode round on release at ' + length + ' frames',
    config: fixture('sandrone-opening')
      .replace('duration=11', 'polestar_ms=3910 duration=16')
      .replace('cons=0 talent=1,10,8 +params=[', 'cons=0 talent=1,10,8 +params=[plume_frames=109,wing_frames=125,')
      .replace('frames=371', 'frames=' + length),
    seed: 1,
    check(trace) {
      const shots = trace.logs.filter((e) => e.event === 'calc' && e.msg === 'Sweeping Fire')
      assert.deepEqual(
        shots.map((e) => e.frame),
        Array.from({ length: rounds }, (_, i) => 471 + 20 * i),
      )
      assert.equal(trace.logs.filter((e) => e.event === 'calc' && e.msg.startsWith('Condensed Beam')).length, beams)
      if (rounds === 20) {
        row(trace, 'snapshot', 841, 'Sweeping Fire')
        near(Math.round(shots.at(-1).logs.dmg_if_crit), 6075)
      }
    },
  })),
  {
    name: 'Sandrone fires seven full strings and the third last round triggers the coordinated attack',
    config: fixture('sandrone-field'),
    seed: 730003,
    check(trace) {
      const hits = trace.logs.filter((e) => e.event === 'calc' && e.char_index === 3 && e.logs.damage > 0)
      const starts = actions(trace).filter(([, i, action]) => i === 3 && action === 'charge')
      const tails = [6075, 6119, 6773, 6824, 6075, 6773, 5336]
      assert.equal(starts.length, tails.length)
      for (const [i, [start]] of starts.entries()) {
        const string = hits.filter((e) => e.frame >= start && e.frame < (starts[i + 1]?.[0] ?? Infinity))
        const rounds = string.filter((e) => e.msg === 'Sweeping Fire')
        assert.equal(rounds.length, 20)
        assert.equal(string.filter((e) => e.msg.startsWith('Condensed Beam')).length, 6)
        assert.ok(Math.abs(rounds.at(-1).logs.damage - tails[i]) < 1)
      }
      // The last shot lands at 92.767 s. The 92.76 s reporting window excludes it.
      assert.equal(hits.length, 204)
      assert.equal(hits.filter((e) => e.frame < 92.76 * 60).length, 203)
      row(trace, 'calc', 2167, 'Sweeping Fire')
      row(trace, 'calc', 2177, 'Skill (Coordinated)')
      const observed = [1, 6, 9, 8, 10, 9, 9, 10, 9, 8, 8, 10, 10, 9, 10, 9, 8, 6, 10, 9, 9, 7, 10]
      const pulses = trace.logs.filter((e) => e.msg === 'Updating polestar field buff stacks')
      const stacks = pulses.map((e) => e.logs.new_stacks)
      assert.equal(stacks[9], observed[9])
      row(trace, 'calc', 3900, 'Skill (Coordinated)')
      assert.equal(stacks[16], observed[16])
      // Keep the remaining timing discrepancies visible without requiring them to persist.
      assert.ok(observed.filter((value, i) => stacks[i] === value).length >= 18)
      const c6 = row(trace, 'calc', 4365, 'Triumph (C6) (Stellar-Conduct)')
      const atSix = (c6.dmg_if_crit * (1.4 + 0.05 * observed[17])) / (1.4 + 0.05 * c6.polestar_stacks)
      assert.ok(Math.abs(atSix - 1398306) < 50)
    },
  },
  ...[2, 3].map((points) => ({
    name: 'Cryo Traveler at ' + points + ' Icepoints with no active skill',
    config:
      points === 3
        ? fixture('traveler-cryo')
        : fixture('traveler-cryo')
            .replace('wait(2500 - f()); odette skill:2;', '')
            .replace('icepoint == 3', 'icepoint == 2'),
    seed: 1,
    check(trace) {
      for (const [frame, msg] of [
        [2852, 'Charge 0'],
        [2863, 'Charge 1'],
      ] as const) {
        assert.equal(row(trace, 'damage', frame, msg).ele, points === 3 ? 'cryo' : 'physical')
      }
      // The fixture only casts Q after consuming three points and gaining two Frostglow.
      assert.equal(actions(trace).find(([frame]) => frame === 2900)?.[2], points === 3 ? 'burst' : 'attack')
    },
  })),
  ...[0, -17].map((start) => ({
    name: `Starting energy handles start_energy=${start}, partial, omitted and above-cap values`,
    config: fixture('starting-energy').replace('start_energy=0', `start_energy=${start}`),
    seed: 1,
    check(trace) {
      const expected = [0, 17, 80, 80]
      assert.deepEqual(
        trace.players.map((rows) => rows[0].data.energy),
        expected,
      )
      assert.deepEqual(
        trace.bursts.map((rows) => rows[0].data.value),
        expected,
      )
      assert.equal(trace.bursts[0][0].data.ready, false)
      assert.deepEqual(
        actions(trace).map(([, , action]) => action),
        ['skill'],
      )
    },
  })),
  {
    name: 'Skip a delayed attack and a return swap at zero HP without losing the surviving teammate’s turn',
    config: fixture('zero-hp'),
    seed: 1,
    check(trace) {
      assert.equal(hpAt(trace, 31), 0)
      assert.equal(trace.bursts[0].findLast((row) => row.frame <= 51).data.ready, false)
      assert.equal(row(trace, 'warning', 51, 'skipped action at zero HP').action, 'attack')
      assert.equal(row(trace, 'warning', 167, 'skipped action at zero HP').action, 'swap')
      assert.deepEqual(actions(trace), [
        [64, 1, 'swap'],
        [64, 1, 'attack'],
        [168, 1, 'skill'],
      ])
    },
  },
  {
    name: 'Barbara C6 saves the on-field teammate once, even after an earlier nonlethal hit',
    config: fixture('barbara-rescue'),
    seed: 1,
    check(trace) {
      assert.ok(hpAt(trace, 81) > 0 && hpAt(trace, 81) < hpAt(trace, 0))
      near(hpAt(trace, 161), 1)
      assert.equal(hpAt(trace, 241), 0)
      assert.deepEqual(actions(trace), [[176, 0, 'skill']])
    },
  },
  {
    name: 'Dahlia C6 restores full HP on lethal damage and cannot immediately trigger again',
    config: fixture('dahlia-rescue'),
    seed: 1,
    check(trace) {
      assert.ok(hpAt(trace, 101) > 0 && hpAt(trace, 101) < hpAt(trace, 0))
      near(hpAt(trace, 201), hpAt(trace, 0))
      assert.equal(hpAt(trace, 301), 0)
      assert.deepEqual(
        actions(trace).filter(([frame]) => frame > 101),
        [[279, 0, 'skill']],
      )
    },
  },
  {
    name: 'Omitted, per-element and global zero resistance retain distinct target metadata',
    config: fixture('lynette')
      .replace(' resist=0.1', '')
      .replace('resist=0.1', 'pyro=0')
      .replace('resist=0.1', 'resist=0'),
    seed: 1,
    check(trace) {
      const [bare, element, all] = trace.target_details
      assert.equal(Object.hasOwn(bare, 'resist'), false)
      assert.deepEqual(element.resist, { pyro: 0 })
      assert.equal(Object.keys(all.resist).length, 8)
      assert.ok(Object.values(all.resist).every((v) => v === 0))
    },
  },
  {
    name: '08 timeline includes both burst fields and three Sacrificial Fragments resets',
    config: frozen('08'),
    seed: 12,
    check(trace) {
      const windows = effectWindows(trace, parsePartyFromConfig(frozen('08')), trace.frames)
      assert.equal(windows.length, 76)
      assert.deepEqual(
        windows
          .filter((w) => ['bennettburst', 'sucroseburst', 'sacrificialfragments'].includes(w.key))
          .map((w) => [w.key, w.start, w.end, w.source]),
        [
          ['bennettburst', 106, 860, 3],
          ['sacrificialfragments', 211, 212, 2],
          ['sucroseburst', 226, 586, 2],
          ['sacrificialfragments', 1232, 1233, 2],
          ['bennettburst', 1777, 2531, 3],
          ['sacrificialfragments', 3393, 3394, 2],
          ['sucroseburst', 3408, 3600, 2],
        ],
      )
    },
  },
  {
    name: 'Xilonen C2+ starts one continuous Geo shred per target at frame zero',
    config: fixture('xilonen-init'),
    seed: 1,
    check(trace) {
      const key = 'xilonen-e-shred-geo'
      const initial = trace.logs.filter((e) => e.frame === 0 && e.logs.key === key)
      assert.deepEqual(
        initial.map(({ logs }) => [logs.target, logs.ele, logs.value]),
        [
          [1, 'geo', -0.33],
          [2, 'geo', -0.33],
        ],
      )
      const windows = effectWindows(trace, parsePartyFromConfig(fixture('xilonen-init')), trace.frames)
      assert.deepEqual(
        windows.filter((w) => w.key === key).map((w) => [w.target, w.start, w.end]),
        [
          [1, 0, 180],
          [2, 0, 180],
        ],
      )
    },
  },
  {
    name: 'Raiden turns after killing the primary target mid-charge',
    config: fixture('raiden'),
    seed: 1,
    check(trace) {
      assert.deepEqual(chargeTargets(trace, 0), [1, 2, 3])
      assert.deepEqual(chargeTargets(trace, 1), [2])
    },
  },
  {
    name: 'Raiden keeps the original facing when the primary target survives',
    config: fixture('raiden').replace('hp=54000 ', 'hp=500000 '),
    seed: 1,
    check(trace) {
      assert.deepEqual(chargeTargets(trace, 1), [1, 2, 3])
    },
  },
  {
    name: 'Lynette N3 keeps the original hitbox when the first strike kills the primary target',
    config: fixture('lynette'),
    seed: 752,
    check(trace) {
      const targets = (frame: number) =>
        trace.logs
          .filter((e) => e.event === 'damage' && e.frame === frame && e.msg === 'Normal 2')
          .map((e) => e.logs.target)
      assert.deepEqual(targets(76), [1, 2, 3])
      assert.deepEqual(targets(92), [2, 3])
    },
  },
  {
    name: 'Vodyanitsa C1 counts a single C4 stack after Wine and Song expires',
    config: fixture('vodyanitsa'),
    seed: 1,
    check(trace) {
      const snapshot = row(trace, 'snapshot', 367, 'Normal 0')
      assert.ok(snapshot['vodyanitsa-c4'].includes('hp%: 0.2'))
      const atk = (10314.8851288 * (1 + 0.144 + 0.2 + 0.25 + 0.2) + 4770) * 0.008
      assert.ok(snapshot['vodyanitsa-c1'].includes(`atk: ${atk.toFixed(6)}`))
      near(row(trace, 'damage', 377, 'Normal 0').damage, 219.02829533)
    },
  },
  {
    name: 'Scarlet Sands counts Cyno burst EM once after Noblesse expires',
    config: fixture('cyno'),
    seed: 1,
    check(trace) {
      const snapshot = row(trace, 'snapshot', 812, 'Pactsworn Pathclearer 0')
      assert.ok(snapshot['scarletsands-skill'].includes('atk: 28'))
      near(row(trace, 'damage', 812, 'Pactsworn Pathclearer 0').damage, 1256.72878426)
    },
  },
  {
    name: '17 the final Polestar Field discards its partial recording before the next field opens',
    config: frozen('17'),
    seed: 1,
    check(trace) {
      near(row(trace, 'calc', 2517, 'Frostpierce Star').ele_per, 0.2)
    },
  },
  {
    name: '06 vortex remains visible to all three A4 contributors on expiry',
    config: frozen('06'),
    seed: 1,
    check(trace) {
      for (const i of [1, 2, 3]) {
        checkSwirl(row(trace, 'element', 489, `Stellar Swirl Detonation contributor ${i}`), 3 * 1.1, 3023.04411492)
      }
      near(row(trace, 'damage', 489, 'Stellar Swirl Detonation').damage, 68583.81406391)
    },
  },
  {
    name: 'Zibai uses her Skill talent in Lunar Phase Shift and stacks the A1 and C2 stride bonuses',
    config: fixture('zibai-team'),
    seed: 1,
    check(trace) {
      const hits = calcs(trace)
      const normals = hits('Normal 0')
      // Skill level 10 inside the mode, Normal Attack level 1 after it.
      near(normals[0].talent, 1.01843)
      near(normals.at(-2).talent, 0.50554)
      near(hits('Normal 4 (Lunar-Crystallize)')[0].talent, 0.53021)
      const stride = hits("Spirit Steed's Stride (Lunar-Crystallize)")[0]
      near(source(stride.flat_sources, 'skill-flat'), (0.6 + 5.5) * totalDef(stride))
    },
  },
  {
    name: 'Zibai C2 covers the last stride and briefly outlasts the mode',
    config: fixture('zibai-team'),
    seed: 1,
    check(trace) {
      const strides = calcs(trace)("Spirit Steed's Stride (Lunar-Crystallize)")
      assert.equal(strides.length, 5)
      near(strides[4].react_bonus, 0.3)
      // The fifth cast is at 742: 86 and 158 frames later.
      near(row(trace, 'calc', 828, 'Gravity Interference (Lunar-Crystallize)').react_bonus, 0.3)
      near(row(trace, 'calc', 900, 'Lumi Heavy Overdrive Hammer').react_bonus, 0)
    },
  },
  {
    name: 'Illuga does not spend his own song on the burst that grants it',
    config: fixture('zibai-team'),
    seed: 1,
    check(trace) {
      const hits = calcs(trace)
      assert.equal(source(hits('Shadowless Reflection')[0].flat_sources, 'illuga-burst-song'), undefined)
      assert.ok(source(hits("Spirit Steed's Stride")[0].flat_sources, 'illuga-burst-song') > 0)
      // Seven teammate hits, not six, call the first Aedon.
      assert.equal(hits('Aedon C2 Hit')[0].frame, 471)
    },
  },
  {
    name: 'Illuga gains five song stacks when a teammate creates a Geo construct',
    config: fixture('illuga-construct'),
    seed: 1,
    check(trace) {
      const buffed = trace.logs.filter(
        (e) => e.event === 'calc' && source(e.logs.flat_sources, 'illuga-burst-song') !== undefined,
      )
      assert.equal(buffed.length, 21 + 5)
    },
  },
  {
    name: 'Lumi lands the second pummel 21 frames after the first',
    config: fixture('zibai-team'),
    seed: 1,
    check(trace) {
      const hits = calcs(trace)
      const [first] = hits('Lumi Pound-Pound Pummeler 1')
      const [second] = hits('Lumi Pound-Pound Pummeler 2')
      assert.equal(second.frame - first.frame, 21)
    },
  },
  {
    name: 'Rainsea Shield covers the active character for Geo resonance',
    config: fixture('zibai-team'),
    seed: 1,
    check(trace) {
      near(source(calcs(trace)('Dawnbearing Songbird (Tap)')[0].dmg_sources, 'geo-res'), 0.15)
    },
  },
  {
    name: 'Lauma Skill hits benefit from their own shred and A1 lasts 20 seconds',
    config: fixture('lauma'),
    seed: 1,
    check(trace) {
      const hits = calcs(trace)
      near(hits('Hymn of Hunting (Press)')[0].res, 0.1 - 0.225)
      // Cast at 376, so A1 ends at 1576.
      const gravity = hits('Gravity Interference (Lunar-Bloom)')
      assert.ok(gravity.some((h) => h.frame < 1576) && gravity.some((h) => h.frame > 1576))
      for (const h of gravity) near(h.cd, h.frame < 1576 ? 0.7 : 0.5)
    },
  },
  ...['13', '14'].map((id) => ({
    name: `${id} Nahida A4 samples the new EM buff on its world-frame tick`,
    config: frozen(id),
    seed: 13,
    check(trace) {
      const hit = row(trace, 'calc', 3066, 'Tri-Karma Purification')
      near(hit.em, 987.14)
      near(hit.bonus_dmg, 0.15 + (hit.em - 200) * 0.001)
      near(hit.damage, 31656.72783783)
    },
  })),
]
