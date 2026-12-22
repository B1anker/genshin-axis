use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::ganyu as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct GanyuKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = [
    init_normal_cancel_slice(13, 19),
    init_normal_cancel_slice(14, 27),
    init_normal_cancel_slice(20, 38),
    init_normal_cancel_slice(26, 37),
    init_normal_cancel_slice(21, 28),
    init_normal_cancel_slice(22, 59),
];
const ATTACK_HITMARKS: [i32; 6] = [13, 14, 20, 26, 21, 22];

const AIMED_HITMARKS: [i32; 3] = [15, 74, 103];
const BURST_START: i32 = 122;
const BURST_MARK_KEY: &str = "ganyu-burst-mark";
const C1_KEY: &str = "ganyu-c1";
const C4_KEY: &str = "ganyu-c4";
const C6_KEY: &str = "ganyu-c6";

fn aimed_frames(hold: usize) -> [i32; FRAMES_LEN] {
    let (len, hm) = match hold {
        0 => (25, AIMED_HITMARKS[0]),
        1 => (85, AIMED_HITMARKS[1]),
        _ => (113, AIMED_HITMARKS[2]),
    };
    let mut fr = init_abil_slice(len);
    fr[DASH] = hm;
    fr[JUMP] = hm;
    fr
}

fn c1_cb(idx: usize) -> Vec<AttackCallback> {
    let done = Rc::new(Cell::new(false));
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 1 {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e < sim.enemies.len() {
            sim.add_enemy_resist_mod(e, C1_KEY, Element::Cryo, -0.15, 300, true);
        }
        if done.get() {
            return;
        }
        done.set(true);
        sim.add_energy(idx, C1_KEY, 2.0);
    }))]
}

fn particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("ganyu", 2.0, Element::Cryo, delay);
    }))
}

impl CharacterKit for GanyuKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "a1_expiry", -1.0);
        if sim.chars[idx].cons >= 2 {
            sim.chars[idx].cooldowns[Action::Skill.index()].max_charges = 2;
            sim.chars[idx].cooldowns[Action::Skill.index()].charges = 2;
        }
        if sim.chars[idx].cons >= 4 {
            let n = sim.chars.len();
            for ch in 0..n {
                let f: AttackFn = Box::new(move |sim, _, _, target_key, _| {
                    let e = (target_key - 1).max(0) as usize;
                    if e >= sim.enemies.len() {
                        return None;
                    }
                    if !sim.enemy_status_active(e, C4_KEY) {
                        return None;
                    }
                    let stacks = *sim.enemies[e].tags.get(C4_KEY).unwrap_or(&0);
                    if stacks <= 0 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = stacks as f64 * 0.05;
                    Some(st)
                });
                sim.add_attack_mod(ch, C4_KEY, -1, false, f);
            }
        }
        Ok(())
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
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                let primary = sim.primary_enemy_idx();
                let ap = AttackPattern::new_box(sim.enemies[primary].pos, 0.1, 1.0, sim.player_dir);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *params.get("hold").unwrap_or(&2);
                if !(0..=2).contains(&hold) {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 0 { "Aimed Shot" } else { "Fully-Charged Aimed Shot" },
                    tag::EXTRA,
                    if hold == 0 { Element::Physical } else { Element::Cryo },
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 0 { T::AIM[talent] } else { T::FULLAIM[talent] };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;

                let mut skip = 0;
                if hold == 2 && sim.core_status_active(C6_KEY) {
                    sim.delete_core_status(C6_KEY);
                    skip = 83;
                }
                if hold == 2 {
                    sim.add_task(
                        Box::new(move |sim| {
                            ai.abil = "Frostflake Arrow".to_string();
                            ai.element = Element::Cryo;
                            ai.mult = T::FFA[talent];
                            let mut snap = snap_for(sim, idx, &mut ai);
                            if sim.chars[idx].ascension >= 1 && sim.f < sim.ivar(idx, "a1_expiry") {
                                snap.stats[CR] += 0.20;
                            }
                            let c1 = if sim.chars[idx].cons >= 1 { c1_cb(idx) } else { Vec::new() };
                            let primary = sim.primary_enemy_idx();
                            let ap = AttackPattern::new_box(sim.enemies[primary].pos, 0.1, 1.0, sim.player_dir);
                            sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap, travel, c1.clone());
                            ai.abil = "Frostflake Arrow Bloom".to_string();
                            ai.mult = T::FFB[talent];
                            ai.hit_weak_point = false;
                            let bloom_ap = sim.pat_circle_on_enemy(primary, 5.0);
                            sim.queue_attack_with_snap(ai, snap, bloom_ap, travel + 18, c1);
                            sim.set_var(idx, "a1_expiry", (sim.f + 300) as f64);
                        }),
                        AIMED_HITMARKS[2] - skip,
                    );
                } else {
                    let primary = sim.primary_enemy_idx();
                    let ap = AttackPattern::new_box(sim.enemies[primary].pos, 0.1, 1.0, sim.player_dir);
                    let hm = AIMED_HITMARKS[hold as usize];
                    sim.queue_attack(ai, ap, hm, hm + travel, Vec::new());
                }
                let mut fr = aimed_frames(hold as usize);
                for f in fr.iter_mut() {
                    *f -= skip;
                }
                Ok(ActionInfo::abil(fr, AIMED_HITMARKS[hold as usize] - skip, AnimState::Aim))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Ice Lotus", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::LOTUS[talent];
                let snap = snap_for(sim, idx, &mut ai);
                let ap = sim.pat_circle_on_player(None, 4.0);
                sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 13, vec![particle_cb(idx)]);
                sim.queue_attack_with_snap(ai, snap, ap, 373, vec![particle_cb(idx)]);
                if sim.chars[idx].cons >= 6 {
                    sim.add_core_status(C6_KEY, 1800);
                }
                sim.set_cd_with_delay(idx, Action::Skill, 600, 10);
                let mut fr = init_abil_slice(28);
                fr[SWAP] = 27;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Celestial Shower", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SHOWER[talent];
                let snap = snap_for(sim, idx, &mut ai);
                sim.add_core_status("ganyuburst", 900 + BURST_START);
                let burst_area = sim.pat_circle_on_player(None, 10.0);
                let mut i = 0;
                while i < 900 {
                    let ai_c = ai.clone();
                    let snap_c = snap.clone();
                    let area_c = burst_area.clone();
                    let inc = i % 180 == 0;
                    sim.add_task(
                        Box::new(move |sim| {
                            let cands: Vec<usize> = (0..sim.enemies.len())
                                .filter(|&e| {
                                    sim.enemies[e].alive
                                        && area_c.target_in_shape(sim.enemies[e].pos, sim.enemies[e].radius)
                                        && !sim.enemy_status_active(e, BURST_MARK_KEY)
                                })
                                .collect();
                            let pos = if !cands.is_empty() {
                                let e = cands[sim.rng.intn(cands.len() as i32) as usize];
                                sim.add_enemy_status(e, BURST_MARK_KEY, 87, true);
                                sim.enemies[e].pos
                            } else {
                                let center = match &area_c.shape {
                                    Shape::Circle(c) => c.center,
                                    _ => sim.player_pos,
                                };
                                loop {
                                    let mut p = Point::new(
                                        -1.0 + sim.rng.float64() * 2.0,
                                        -1.0 + sim.rng.float64() * 2.0,
                                    );
                                    if p.mag_sq() <= 1.0 {
                                        let min_sq = 0.5_f64 * 0.5;
                                        let max_sq = 9.5_f64 * 9.5;
                                        let r = (min_sq + sim.rng.float64() * (max_sq - min_sq)).sqrt();
                                        if p.x == 0.0 && p.y == 0.0 {
                                            p = Point::new(0.0, 1.0);
                                        }
                                        let factor = r / p.magnitude();
                                        break Point::new(p.x * factor + center.x, p.y * factor + center.y);
                                    }
                                }
                            };
                            let ap = AttackPattern::new_circle(pos, 2.5, default_direction(), 360.0);
                            sim.queue_attack_with_snap(ai_c, snap_c, ap, 8, Vec::new());
                            if sim.chars[idx].ascension >= 4 && sim.player_in_shape(&area_c) {
                                let active = sim.active;
                                let f: StatFn = Box::new(|_, _| {
                                    let mut st = new_stats();
                                    st[CRYO_P] = 0.2;
                                    Some(st)
                                });
                                sim.add_stat_mod(active, "ganyu-field", 60, true, CRYO_P, false, f, None);
                            }
                            if sim.chars[idx].cons >= 4 {
                                for e in 0..sim.enemies.len() {
                                    if sim.enemies[e].alive
                                        && area_c.target_in_shape(sim.enemies[e].pos, sim.enemies[e].radius)
                                    {
                                        sim.add_enemy_status(e, C4_KEY, 180, true);
                                        if inc {
                                            let cur = *sim.enemies[e].tags.get(C4_KEY).unwrap_or(&0);
                                            sim.enemies[e].tags.insert(C4_KEY.to_string(), (cur + 1).min(5));
                                        }
                                    }
                                }
                            }
                        }),
                        i + BURST_START,
                    );
                    i += 18;
                }
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 3);
                let mut fr = init_abil_slice(125);
                fr[ATTACK] = 124;
                fr[AIM] = 124;
                fr[SKILL] = 124;
                fr[SWAP] = 122;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
