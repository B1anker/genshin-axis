use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::yelan as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct YelanKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    init_normal_cancel_slice(13, 15),
    init_normal_cancel_slice(13, 21),
    init_normal_cancel_slice(18, 38),
    init_normal_cancel_slice(29, 67),
];
const ATTACK_HITMARKS: [&[i32]; 4] = [&[13], &[13], &[18], &[15, 29]];

const SKILL_HITMARK: i32 = 35;
const PARTICLE_ICD_KEY: &str = "yelan-particle-icd";
const BREAKTHROUGH_KEY: &str = "yelan_breakthrough";
const BURST_KEY: &str = "yelanburst";
const BURST_ICD_KEY: &str = "yelanburstICD";
const BURST_HITMARK: i32 = 76;
const C2_HITMARK: i32 = 17;
const C6_KEY: &str = "yelan_c6";

fn summon_exquisite_throw(sim: &mut Sim, idx: usize) {
    let hp = sim.char_max_hp(idx);
    let talent = char_talent(sim, idx, 2);
    let travel = sim.ivar(idx, "burst_travel");
    let mut ai = AttackInfo::new(idx, "Exquisite Throw", tag::ELEMENTAL_BURST, Element::Hydro);
    ai.icd_tag = icd_tag::YELAN_BURST;
    ai.icd_group = icd_group::YELAN_BURST;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.flat_dmg = T::BURSTDICE[talent] * hp;
    let snap = snap_for(sim, idx, &mut ai);
    let ap = sim.pat_circle_player_to_primary(0.5);
    for i in 0..3 {
        sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), travel + i * 6, Vec::new());
    }
    if sim.chars[idx].cons >= 2 && sim.ivar(idx, "c2_icd") <= sim.f {
        let mut c2 = AttackInfo::new(idx, "Exquisite Throw (C2)", tag::ELEMENTAL_BURST, Element::Hydro);
        c2.icd_tag = icd_tag::NONE;
        c2.icd_group = icd_group::DEFAULT;
        c2.strike_type = StrikeType::Pierce;
        c2.durability = 25.0;
        c2.flat_dmg = 0.14 * hp;
        sim.set_var(idx, "c2_icd", (sim.f + 108) as f64);
        sim.queue_attack(c2, ap, 0, C2_HITMARK, Vec::new());
    }
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let started = sim.f;
    let n = sim.chars.len();
    for ch in 0..n {
        let f: AttackFn = Box::new(move |sim, actor, _, _, _| {
            if sim.active != actor {
                return None;
            }
            let dmg = (((sim.f - started) / 60) as f64 * 0.035 + 0.01).min(0.5);
            let mut st = new_stats();
            st[DMG_P] = dmg;
            Some(st)
        });
        sim.add_attack_mod(ch, "yelan-a4", 900, false, f);
    }
}

impl CharacterKit for YelanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let bt = sim.chars[idx].params.get("breakthrough").map(|&v| v > 0).unwrap_or(true);
        sim.set_var(idx, BREAKTHROUGH_KEY, if bt { 1.0 } else { 0.0 });
        sim.set_var(idx, "burst_travel", 20.0);
        sim.set_var(idx, "c2_icd", 0.0);
        sim.set_var(idx, "c6_count", 0.0);
        sim.set_var(idx, "c4_count", 0.0);
        if sim.chars[idx].cons >= 1 {
            sim.chars[idx].cooldowns[Action::Skill.index()].max_charges = 2;
            sim.chars[idx].cooldowns[Action::Skill.index()].charges = 2;
        }
        if sim.chars[idx].ascension >= 1 {
            let mut eles = HashSet::new();
            for c in &sim.chars {
                eles.insert(c.element as u8);
            }
            let hp_p = if eles.len() >= 4 { 0.30 } else { eles.len() as f64 * 0.06 };
            let f: StatFn = Box::new(move |_, _| {
                let mut st = new_stats();
                st[HPP] = hp_p;
                Some(st)
            });
            sim.add_stat_mod(idx, "yelan-a1", -1, false, HPP, false, f, None);
        }
        sim.subscribe(EV_ACTION_EXEC, &format!("yelan-burst-watch-{idx}"), move |sim, ev| {
            let Event::ActionExec { action, .. } = ev else {
                return;
            };
            if *action != Action::Attack {
                return;
            }
            if !sim.mod_active(idx, BURST_KEY) {
                return;
            }
            if sim.mod_active(idx, BURST_ICD_KEY) {
                let rem = sim.mod_duration(idx, BURST_ICD_KEY);
                let src = sim.f;
                if sim.ivar(idx, "burst_queued_src") < src - rem {
                    sim.set_var(idx, "burst_queued_src", src as f64);
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.mod_active(idx, BURST_KEY) && sim.anim_state == AnimState::NormalAttack {
                                sim.add_status(idx, BURST_ICD_KEY, 60, true);
                                summon_exquisite_throw(sim, idx);
                            }
                        }),
                        rem,
                    );
                }
                return;
            }
            let delay = if sim.chars[sim.active].normal_counter == 1 { 6 } else { 0 };
            sim.add_status(idx, BURST_ICD_KEY, 60, true);
            if delay > 0 {
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_ICD_KEY, 60, true);
                        summon_exquisite_throw(sim, idx);
                    }),
                    delay,
                );
            } else {
                summon_exquisite_throw(sim, idx);
            }
        });
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("breakthrough") => Some(Ok(if sim.ivar(idx, BREAKTHROUGH_KEY) != 0 { 1.0 } else { 0.0 })),
            _ => None,
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                if sim.chars[idx].cons >= 6 && sim.core_status_active(C6_KEY) {
                    let mut ai = AttackInfo::new(idx, "Breakthrough Barb", tag::EXTRA, Element::Hydro);
                    ai.icd_tag = icd_tag::EXTRA_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.flat_dmg = T::BARB[talent] * sim.char_max_hp(idx) * 1.56;
                    let ap = sim.pat_circle_player_to_primary(4.0);
                    for &hm in hms {
                        let c = sim.ivar(idx, "c6_count") + 1;
                        sim.set_var(idx, "c6_count", c as f64);
                        if c >= 5 {
                            sim.delete_core_status(C6_KEY);
                        }
                        sim.queue_attack(ai.clone(), ap.clone(), hm, hm + travel, Vec::new());
                    }
                } else {
                    for (i, &hm) in hms.iter().enumerate() {
                        let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Pierce;
                        ai.durability = 25.0;
                        ai.mult = T::ATTACK[nc][i][talent];
                        let primary = sim.primary_enemy_idx();
                        let ap = AttackPattern::new_box(sim.enemies[primary].pos, 0.1, 1.0, sim.player_dir);
                        sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                    }
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *params.get("hold").unwrap_or(&1);
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 0);
                if sim.ivar(idx, BREAKTHROUGH_KEY) != 0 && hold == 1 {
                    sim.set_var(idx, BREAKTHROUGH_KEY, 0.0);
                    let mut ai = AttackInfo::new(idx, "Breakthrough Barb", tag::EXTRA, Element::Hydro);
                    ai.icd_tag = icd_tag::YELAN_BREAKTHROUGH;
                    ai.icd_group = icd_group::YELAN_BREAKTHROUGH;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.flat_dmg = T::BARB[talent] * sim.char_max_hp(idx);
                    ai.hit_weak_point = weakspot;
                    let ap = sim.pat_circle_player_to_primary(6.0);
                    sim.queue_attack(ai, ap, 32, 32 + travel, Vec::new());
                    let mut fr = init_abil_slice(42);
                    fr[DASH] = 32;
                    fr[JUMP] = 32;
                    return Ok(ActionInfo::abil(fr, 32, AnimState::Aim));
                }
                let (abil, ele, mult, hm, len) = if hold < 1 {
                    ("Aimed Shot", Element::Physical, T::AIM[talent], 15, 25)
                } else {
                    ("Fully-Charged Aimed Shot", Element::Hydro, T::FULLAIM[talent], 86, 96)
                };
                let mut ai = AttackInfo::new(idx, abil, tag::EXTRA, ele);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = mult;
                ai.hit_weak_point = weakspot;
                let primary = sim.primary_enemy_idx();
                let ap = AttackPattern::new_box(sim.enemies[primary].pos, 0.1, 1.0, sim.player_dir);
                sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                let mut fr = init_abil_slice(len);
                fr[DASH] = hm;
                fr[JUMP] = hm;
                Ok(ActionInfo::abil(fr, hm, AnimState::Aim))
            }
            Action::Skill => {
                let marked = *params.get("marked").unwrap_or(&1);
                let talent = char_talent(sim, idx, 1);
                if !sim.mod_active(idx, "yelanc4") {
                    sim.set_var(idx, "c4_count", 0.0);
                }
                sim.add_task(
                    Box::new(move |sim| {
                        let mut left = marked;
                        let mut hit_keys = Vec::new();
                        for e in 0..sim.enemies.len() {
                            if left <= 0 {
                                break;
                            }
                            if !sim.enemies[e].alive {
                                continue;
                            }
                            hit_keys.push(sim.enemies[e].key);
                            left -= 1;
                            sim.add_var(idx, "c4_count", 1.0);
                            if sim.chars[idx].cons >= 4 {
                                sim.add_status(idx, "yelanc4", 25 * 60, true);
                            }
                        }
                        let mut ai = AttackInfo::new(idx, "Lingering Lifeline", tag::ELEMENTAL_ART, Element::Hydro);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.flat_dmg = T::SKILL[talent] * sim.char_max_hp(idx);
                        for key in hit_keys {
                            let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                                if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
                                    return;
                                }
                                sim.add_status(idx, PARTICLE_ICD_KEY, 18, true);
                                let delay = sim.chars[idx].particle_delay;
                                sim.queue_particle("yelan", 4.0, Element::Hydro, delay);
                            }));
                            let bt_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                                if !cb.target_is_enemy {
                                    return;
                                }
                                if sim.rng.float64() < 0.34 {
                                    sim.set_var(idx, BREAKTHROUGH_KEY, 1.0);
                                }
                                if sim.mod_active(idx, BURST_KEY) {
                                    summon_exquisite_throw(sim, idx);
                                }
                            }));
                            sim.queue_attack(
                                ai.clone(),
                                AttackPattern::single_target(key),
                                1,
                                1,
                                vec![pcb, bt_cb],
                            );
                        }
                        let c4c = sim.ivar(idx, "c4_count");
                        if sim.chars[idx].cons >= 4 && c4c > 0 {
                            let hp_p = (c4c as f64 * 0.1).min(0.4);
                            let n = sim.chars.len();
                            for ch in 0..n {
                                let f: StatFn = Box::new(move |_, _| {
                                    let mut st = new_stats();
                                    st[HPP] = hp_p;
                                    Some(st)
                                });
                                sim.add_stat_mod(ch, "yelan-c4", 25 * 60, true, HPP, false, f, None);
                            }
                        }
                    }),
                    SKILL_HITMARK,
                );
                sim.set_cd_with_delay(idx, Action::Skill, 600, SKILL_HITMARK - 2);
                let mut fr = init_abil_slice(42);
                fr[BURST] = 41;
                fr[DASH] = 41;
                fr[JUMP] = 41;
                fr[SWAP] = 40;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                if let Some(&t) = params.get("travel") {
                    sim.set_var(idx, "burst_travel", t as f64);
                }
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Depth-Clarion Dice", tag::ELEMENTAL_BURST, Element::Hydro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 50.0;
                ai.flat_dmg = T::BURST[talent] * sim.char_max_hp(idx);
                ai.hitlag_halt_frames = 0.05 * 60.0;
                ai.hitlag_factor = 0.05;
                ai.is_deployable = true;
                let ap = sim.pat_circle_on_player(Some(Point::new(-1.5, -1.7)), 6.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_KEY, 900, false);
                        a4(sim, idx);
                    }),
                    BURST_HITMARK,
                );
                if sim.chars[idx].cons >= 6 {
                    sim.add_core_status(C6_KEY, 20 * 60);
                    sim.set_var(idx, "c6_count", 0.0);
                }
                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 6);
                let mut fr = init_abil_slice(93);
                fr[SKILL] = 92;
                fr[JUMP] = 91;
                fr[SWAP] = 90;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
