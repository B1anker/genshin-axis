use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::xinyan as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct XinyanKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = [
    init_normal_cancel_slice(25, 33),
    init_normal_cancel_slice(27, 39),
    init_normal_cancel_slice(47, 64),
    init_normal_cancel_slice(35, 94),
];
const ATTACK_HITMARKS: [i32; 4] = [25, 27, 47, 35];
const ATTACK_POISE_DMG: [f64; 4] = [96.6, 93.15, 121.9, 146.63];
const ATTACK_HITLAG_HALT: [f64; 4] = [0.1, 0.1, 0.12, 0.12];
const ATTACK_OFFSETS: [f64; 4] = [0.5, 0.0, 1.0, 1.0];
const ATTACK_FAN_ANGLES: [f64; 4] = [270.0, 360.0, 360.0, 270.0];

const SKILL_HITMARK: i32 = 15;
const SKILL_SHIELD_START: i32 = 28;
const PARTICLE_ICD_KEY: &str = "xinyan-particle-icd";
const SHIELD_KEY: &str = "xinyan-skill-shield";
const C1_ICD_KEY: &str = "xinyan-c1-icd";
const BURST_INITIAL_HITMARK: i32 = 22;
const BURST_SHIELD_START: i32 = 43;
const BURST_DOT1_HITMARK: i32 = 57;
const C2_PULSE_HITMARKS: [i32; 2] = [65, 83];

fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 1 || sim.active != idx || !cb.is_crit {
            return;
        }
        if sim.mod_active(idx, C1_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C1_ICD_KEY, 300, true);
        let f: StatFn = Box::new(|sim, _| {
            if sim.anim_state != AnimState::NormalAttack && sim.anim_state != AnimState::ChargeAttack {
                return None;
            }
            let mut st = new_stats();
            st[ATK_SPD] = 0.12;
            Some(st)
        });
        sim.add_stat_mod(idx, "xinyan-c1", 300, true, ATK_SPD, false, f, None);
    }))
}

fn c4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 4 {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e < sim.enemies.len() {
            sim.add_enemy_resist_mod(e, "xinyan-c4", Element::Physical, -0.15, 720, true);
        }
    }))
}

fn shield_dot_ai(sim: &Sim, idx: usize) -> AttackInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Sweeping Fervor (DoT)", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLDOT[talent];
    ai
}

fn shield_dot_tick(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.shield_active(SHIELD_KEY) || sim.ivar(idx, "shield_level") != 3 || sim.ivar(idx, "shield_tick_src") != src {
        return;
    }
    let ai = shield_dot_ai(sim, idx);
    let ap = sim.pat_circle_on_player(None, 3.0);
    sim.queue_attack(ai, ap, 1, 1, vec![c1_cb(idx)]);
    sim.add_task(Box::new(move |sim| shield_dot_tick(sim, idx, src)), 120);
}

fn update_shield(sim: &mut Sim, idx: usize, level: i32, def_factor: f64) {
    sim.set_var(idx, "shield_level", level as f64);
    let talent = char_talent(sim, idx, 1);
    let hp = match level {
        1 => T::SHIELDLEVEL1FLAT[talent] + T::SHIELDLEVEL1[talent] * def_factor,
        2 => T::SHIELDLEVEL2FLAT[talent] + T::SHIELDLEVEL2[talent] * def_factor,
        _ => {
            let src = sim.f;
            sim.set_var(idx, "shield_tick_src", src as f64);
            sim.add_task(Box::new(move |sim| shield_dot_tick(sim, idx, src)), 120);
            T::SHIELDLEVEL3FLAT[talent] + T::SHIELDLEVEL3[talent] * def_factor
        }
    };
    sim.add_shield(idx, shield_type::XINYAN_SKILL, SHIELD_KEY, -1, hp, 720, Element::Pyro);
}

impl CharacterKit for XinyanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "shield_level", 1.0);
        sim.set_var(idx, "shield_tick_src", 0.0);
        let req2 = if sim.chars[idx].ascension >= 1 { 1 } else { 2 };
        let req3 = if sim.chars[idx].ascension >= 1 { 2 } else { 3 };
        sim.set_var(idx, "req2", req2 as f64);
        sim.set_var(idx, "req3", req3 as f64);
        if sim.chars[idx].ascension >= 4 {
            let n = sim.chars.len();
            for ch in 0..n {
                let f: AttackFn = Box::new(move |sim, actor, _, _, _| {
                    if sim.active == actor && sim.shield_active(SHIELD_KEY) {
                        let mut st = new_stats();
                        st[PHY_P] = 0.15;
                        Some(st)
                    } else {
                        None
                    }
                });
                sim.add_attack_mod(ch, "xinyan-a4", -1, false, f);
            }
        }
        if sim.chars[idx].cons >= 2 {
            let f: AttackFn = Box::new(|_, _, ai, _, _| {
                if ai.attack_tag == tag::ELEMENTAL_BURST && ai.element == Element::Physical {
                    let mut st = new_stats();
                    st[CR] = 1.0;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "xinyan-c2", -1, false, f);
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[nc];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc] * 60.0;
                ai.can_be_defense_halted = true;
                let ap = if nc == 1 {
                    sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.0, 2.5)
                } else {
                    sim.pat_circle_fan_on_player(
                        Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                        2.0,
                        ATTACK_FAN_ANGLES[nc],
                    )
                };
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, ap, hm, hm, vec![c1_cb(idx)]);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Sweeping Fervor (Initial)", tag::ELEMENTAL_ART, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 200.0;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                ai.hitlag_halt_frames = 0.09 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let snap = snap_for(sim, idx, &mut ai);
                let def_factor = stats_total_def(&snap.stats);
                let hits = Rc::new(Cell::new(0i32));
                let req2 = sim.ivar(idx, "req2");
                let req3 = sim.ivar(idx, "req3");
                let shield_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _: &AttackCB| {
                    let h = hits.get() + 1;
                    hits.set(h);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            if h >= req3 && sim.ivar(idx, "shield_level") < 3 {
                                update_shield(sim, idx, 3, def_factor);
                            } else if h >= req2 && sim.ivar(idx, "shield_level") < 2 {
                                update_shield(sim, idx, 2, def_factor);
                            }
                        }),
                        SKILL_SHIELD_START - SKILL_HITMARK,
                    );
                }));
                if !sim.shield_active(SHIELD_KEY) {
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| update_shield(sim, idx, 1, def_factor)),
                        SKILL_SHIELD_START,
                    );
                }
                let pcb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
                        return;
                    }
                    sim.add_status(idx, PARTICLE_ICD_KEY, 12, true);
                    let delay = sim.chars[idx].particle_delay;
                    sim.queue_particle("xinyan", 4.0, Element::Pyro, delay);
                }));
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.0);
                sim.queue_attack_with_snap(
                    ai,
                    snap,
                    ap,
                    SKILL_HITMARK,
                    vec![shield_cb, pcb, c1_cb(idx), c4_cb(idx)],
                );
                sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, 13);
                let mut fr = init_abil_slice(62);
                fr[ATTACK] = 53;
                fr[BURST] = 54;
                fr[DASH] = 54;
                fr[JUMP] = 53;
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Riff Revolution (Initial)", tag::ELEMENTAL_BURST, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 100.0;
                ai.mult = T::BURSTDMG[talent];
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, BURST_INITIAL_HITMARK, BURST_INITIAL_HITMARK, vec![c1_cb(idx)]);

                let mut dot_ai = AttackInfo::new(idx, "Riff Revolution (DoT)", tag::ELEMENTAL_BURST, Element::Pyro);
                dot_ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                dot_ai.icd_group = icd_group::DEFAULT;
                dot_ai.strike_type = StrikeType::Default;
                dot_ai.durability = 25.0;
                dot_ai.mult = T::BURSTDOT[talent];
                dot_ai.can_be_defense_halted = true;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 4.0);
                        sim.queue_attack(dot_ai.clone(), ap.clone(), 0, 0, vec![c1_cb(idx)]);
                        dot_ai.can_be_defense_halted = false;
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim| {
                                for i in 0..6 {
                                    sim.queue_attack(
                                        dot_ai.clone(),
                                        ap.clone(),
                                        i * 17,
                                        i * 17,
                                        vec![c1_cb(idx)],
                                    );
                                }
                            }),
                            17,
                        );
                    }),
                    BURST_DOT1_HITMARK,
                );
                if sim.chars[idx].cons >= 2 {
                    let def_factor = total_def(sim, idx);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| update_shield(sim, idx, 3, def_factor)),
                        BURST_SHIELD_START,
                    );
                    let pulse_ai = shield_dot_ai(sim, idx);
                    let pulse_ap = sim.pat_circle_on_player(None, 3.0);
                    for &hm in &C2_PULSE_HITMARKS {
                        sim.queue_attack(pulse_ai.clone(), pulse_ap.clone(), 1, hm, vec![c1_cb(idx)]);
                    }
                }
                sim.consume_energy(idx, 5);
                sim.set_cd_with_delay(idx, Action::Burst, 900, 1);
                let mut fr = init_abil_slice(87);
                fr[ATTACK] = 86;
                fr[SWAP] = 86;
                Ok(ActionInfo::abil(fr, fr[ATTACK], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
