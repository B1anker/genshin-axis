use std::collections::HashSet;

use axis_data::talents::yelan as T;

use crate::kit::*;

/// The dice's flight and C2's cooldown.
#[derive(Clone)]
struct Dice {
    travel: Var,
    c2_ready: Var,
}

pub struct YelanKit {
    dice: Dice,
    breakthrough: Var<bool>,
    c6_count: i32,
    /// Enemies marked while C4 lasts.
    c4_count: Var,
}

impl Default for YelanKit {
    fn default() -> Self {
        let dice = Dice { travel: var(20), c2_ready: var(0) };
        YelanKit { dice, breakthrough: var(true), c6_count: 0, c4_count: var(0) }
    }
}

const MARKED: &str = "yelan-skill-marked";
const BURST_KEY: &str = "yelanburst";
const BURST_ICD: &str = "yelanburstICD";
const C6_KEY: &str = "yelan_c6";
const SKILL_HITMARK: i32 = 35;
const HITMARKS: [&[i32]; 4] = [&[13], &[13], &[18], &[15, 29]];
static FRAMES: [[i32; FRAMES_LEN]; 4] =
    [normal_frames(13, 15, []), normal_frames(13, 21, []), normal_frames(18, 38, []), normal_frames(29, 67, [])];

fn hydro(i: usize, abil: &str, t: i32, flat: f64) -> AttackInfo {
    let mut ai = attack_info(i, abil, t, Element::Hydro, 0.0);
    ai.strike_type = StrikeType::Pierce;
    ai.flat_dmg = flat;
    ai
}

fn exquisite_throw(s: &mut Sim, i: usize, dice: &Dice) {
    let hp = s.char_max_hp(i);
    let mut ai = hydro(i, "Exquisite Throw", tag::ELEMENTAL_BURST, T::BURSTDICE[char_talent(s, i, 2)] * hp);
    ai.icd_tag = icd_tag::YELAN_BURST;
    ai.icd_group = icd_group::YELAN_BURST;
    let snap = snap_for(s, i, &mut ai);
    let ap = s.pat_circle_player_to_primary(0.5);
    for n in 0..3 {
        s.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), dice.travel.get() + n * 6, Vec::new());
    }
    if s.chars[i].cons >= 2 && dice.c2_ready.get() <= s.f {
        let mut ai = hydro(i, "Exquisite Throw (C2)", tag::ELEMENTAL_BURST, 0.14 * hp);
        ai.icd_tag = icd_tag::NONE;
        dice.c2_ready.set(s.f + 108);
        s.queue_attack(ai, ap, 0, 17, Vec::new());
    }
}

fn a4(s: &mut Sim, i: usize) {
    if s.chars[i].ascension < 4 {
        return;
    }
    let started = s.f;
    for c in all(s) {
        let f: AttackFn = Box::new(move |s, _, _, _, _| {
            let bonus = (((s.f - started) / 60) as f64 * 0.035 + 0.01).min(0.5);
            (s.active == c).then(|| sv(&[(DMG_P, bonus)]))
        });
        s.add_attack_mod(c, "yelan-a4", 900, false, f);
    }
}

fn mark(s: &mut Sim, e: usize, on: i32) {
    s.enemies[e].tags.insert(MARKED.into(), on);
}

impl CharacterKit for YelanKit {
    as_any!();

    fn init(&mut self, s: &mut Sim, i: usize) -> Result<(), String> {
        self.breakthrough.set(char_param(s, i, "breakthrough").is_none_or(|v| v > 0));
        if s.chars[i].cons >= 1 {
            s.set_num_charges(i, Action::Skill, 2);
        }
        if s.chars[i].ascension >= 1 {
            let elements: HashSet<u8> = s.chars.iter().map(|c| c.element as u8).collect();
            let hp = if elements.len() >= 4 { 0.3 } else { elements.len() as f64 * 0.06 };
            stat_nh(s, i, "yelan-a1", -1, &[(HPP, hp)]);
        }
        let watcher = Watcher { caster: i, status: BURST_KEY, icd: BURST_ICD, delay: StartDelay::Yelan, tick_on_active: false };
        let dice = self.dice.clone();
        watcher.watch(s, "yelan-burst-state-change-hook", move |s| {
            exquisite_throw(s, i, &dice);
            s.add_status(i, BURST_ICD, 60, true);
        });
        Ok(())
    }

    fn condition(&mut self, _s: &Sim, _i: usize, fields: &[String]) -> Option<Result<f64, String>> {
        (fields.first()? == "breakthrough").then(|| Ok(f64::from(self.breakthrough.get())))
    }

    fn action(&mut self, s: &mut Sim, i: usize, action: Action, p: &Params) -> Acted {
        let cons = s.chars[i].cons;
        let travel = arg(p, "travel", 10);
        Ok(match action {
            Action::Attack => {
                let (n, t) = (s.chars[i].normal_counter as usize, char_talent(s, i, 0));
                let barbs = cons >= 6 && s.core_status_active(C6_KEY);
                for (h, &hm) in HITMARKS[n].iter().enumerate() {
                    let (ai, ap) = if barbs {
                        self.c6_count += 1;
                        if self.c6_count >= 5 {
                            s.delete_core_status(C6_KEY);
                        }
                        let ai = hydro(i, "Breakthrough Barb", tag::EXTRA, T::BARB[t] * s.char_max_hp(i) * 1.56);
                        (ai, s.pat_circle_player_to_primary(4.0))
                    } else {
                        let mut ai = attack_info(i, format!("Normal {n}"), tag::NORMAL, Element::Physical, T::ATTACK[n][h][t]);
                        ai.icd_tag = icd_tag::NONE;
                        ai.strike_type = StrikeType::Pierce;
                        (ai, arrow(s))
                    };
                    s.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                }
                let info = normal_attack_info(s, i, &FRAMES, n, *HITMARKS[n].last().unwrap());
                advance_normal(s, i);
                info
            }
            Action::Aim if arg(p, "hold", 1) == 1 && self.breakthrough.replace(false) => {
                let mut ai = hydro(i, "Breakthrough Barb", tag::EXTRA, T::BARB[char_talent(s, i, 0)] * s.char_max_hp(i));
                ai.icd_tag = icd_tag::YELAN_BREAKTHROUGH;
                ai.icd_group = icd_group::YELAN_BREAKTHROUGH;
                ai.hit_weak_point = arg(p, "weakspot", 0) == 1;
                let ap = s.pat_circle_player_to_primary(6.0);
                s.queue_attack(ai, ap, 32, 32 + travel, Vec::new());
                ActionInfo::abil(abil_frames(42, [(DASH, 32), (JUMP, 32)]), 32, AnimState::Aim)
            }
            Action::Aim => Aim::new(s, i, p, Element::Hydro, [&T::AIM, &T::FULLAIM], &[(15, 25), (86, 96)])?.shoot(s, p),
            Action::Skill => {
                let mut ai = hydro(i, "Lingering Lifeline", tag::ELEMENTAL_ART, T::SKILL[char_talent(s, i, 1)] * s.char_max_hp(i));
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Default;
                for e in 0..s.enemies.len() {
                    mark(s, e, 0);
                }
                if !on(s, i, "yelanc4") {
                    self.c4_count.set(0);
                }
                let marked = arg(p, "marked", 1);
                let c4_count = self.c4_count.clone();
                core_later(s, SKILL_HITMARK, move |s| {
                    let real: Vec<usize> = (0..s.enemies.len()).filter(|&e| !s.enemies[e].proxy).collect();
                    let count = if marked < 0 { real.len() } else { marked as usize };
                    for e in real.into_iter().take(count) {
                        mark(s, e, 1);
                        c4_count.set(c4_count.get() + 1);
                        if cons >= 4 {
                            s.add_status(i, "yelanc4", 1500, true);
                        }
                    }
                });
                let (breakthrough, dice, c4_count) = (self.breakthrough.clone(), self.dice.clone(), self.c4_count.clone());
                let cb = on_enemy_cb(move |s| {
                    if s.rng.float64() < 0.34 {
                        breakthrough.set(true);
                    }
                    if on(s, i, BURST_KEY) {
                        exquisite_throw(s, i, &dice);
                    }
                });
                core_later(s, SKILL_HITMARK, move |s| {
                    for e in 0..s.enemies.len() {
                        if s.enemies[e].tags.get(MARKED).copied().unwrap_or(0) == 0 {
                            continue;
                        }
                        mark(s, e, 0);
                        let cbs = vec![particles(i, "yelan", Element::Hydro, "yelan-particle-icd", 18, true, 4.0), cb.clone()];
                        let key = s.enemies[e].key;
                        s.queue_attack(ai.clone(), AttackPattern::single_target(key), 1, 1, cbs);
                    }
                    if cons >= 4 && c4_count.get() > 0 {
                        let hp = (c4_count.get() as f64 * 0.1).min(0.4);
                        for c in all(s) {
                            stat(s, c, "yelan-c4", 1500, &[(HPP, hp)]);
                        }
                    }
                });
                s.set_cd_with_delay(i, Action::Skill, 600, SKILL_HITMARK - 2);
                ActionInfo::abil(abil_frames(42, [(BURST, 41), (DASH, 41), (JUMP, 41), (SWAP, 40)]), 40, AnimState::Skill)
            }
            Action::Burst => {
                let flat = T::BURST[char_talent(s, i, 2)] * s.char_max_hp(i);
                let mut ai = hydro(i, "Depth-Clarion Dice", tag::ELEMENTAL_BURST, flat);
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                hitlag(&mut ai, 0.05, 0.05, false);
                ai.is_deployable = true;
                if let Some(&travel) = p.get("travel") {
                    self.dice.travel.set(travel);
                }
                let ap = s.pat_circle_on_player(Some(Point::new(-1.5, -1.7)), 6.0);
                s.queue_attack(ai, ap, 76, 76, Vec::new());
                core_later(s, 76, move |s| {
                    s.add_status(i, BURST_KEY, 900, false);
                    a4(s, i);
                });
                if cons >= 6 {
                    s.add_core_status(C6_KEY, 1200);
                    self.c6_count = 0;
                }
                s.set_cd(i, Action::Burst, 1080);
                s.consume_energy(i, 6);
                ActionInfo::abil(abil_frames(93, [(SKILL, 92), (JUMP, 91), (SWAP, 90)]), 90, AnimState::Burst)
            }
            other => return make_ability(other),
        })
    }
}
