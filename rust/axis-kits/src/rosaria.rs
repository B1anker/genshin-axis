use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::rosaria as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct RosariaKit;

const NORMAL_HIT_NUM: usize = 5;
const ATTACK_HITMARKS: [&[i32]; NORMAL_HIT_NUM] = [&[9], &[13], &[19, 28], &[32], &[26, 40]];
const ATTACK_HITLAG: [&[f64]; NORMAL_HIT_NUM] =
    [&[0.06], &[0.06], &[0.0, 0.03], &[0.09], &[0.06, 0.06]];
const ATTACK_DEF_HALT: [&[bool]; NORMAL_HIT_NUM] =
    [&[true], &[true], &[false, true], &[true], &[false, true]];
const ATTACK_HITBOXES: [&[&[f64]]; NORMAL_HIT_NUM] = [
    &[&[2.5]],
    &[&[2.5]],
    &[&[2.2, 3.6], &[2.2, 3.6]],
    &[&[2.3]],
    &[&[2.0, 3.0], &[2.5]],
];
const ATTACK_OFFSETS: [&[f64]; NORMAL_HIT_NUM] =
    [&[0.5], &[0.5], &[0.0, 0.0], &[2.0], &[0.0, 1.5]];
const ATTACK_FAN_ANGLES: [f64; NORMAL_HIT_NUM] = [270.0, 270.0, 360.0, 360.0, 360.0];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; NORMAL_HIT_NUM] = {
    let mut t = [[0; FRAMES_LEN]; NORMAL_HIT_NUM];
    t[0] = init_normal_cancel_slice(9, 24);
    t[0][ATTACK] = 19;
    t[1] = init_normal_cancel_slice(13, 27);
    t[1][ATTACK] = 23;
    t[2] = init_normal_cancel_slice(28, 34);
    t[2][ATTACK] = 31;
    t[3] = init_normal_cancel_slice(32, 52);
    t[3][ATTACK] = 44;
    t[4] = init_normal_cancel_slice(40, 66);
    t
};

const CHARGE_HITMARK: i32 = 22;
const SKILL_HITMARK: i32 = 24;
const PARTICLE_ICD_KEY: &str = "rosaria-particle-icd";

const LOW_PLUNGE_HITMARK: i32 = 42;
const HIGH_PLUNGE_HITMARK: i32 = 43;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 100.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 150.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;
const AIRBORNE_XIANYUN: AirborneSource = AirborneSource::Xianyun;

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.6 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("rosaria", 3.0, Element::Cryo, delay);
    }))
}

fn make_a1_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].ascension < 1 {
        return None;
    }
    let done = Rc::new(Cell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[CR] = 0.12;
            Some(st)
        });
        sim.add_stat_mod(idx, "rosaria-a1", 300, true, CR, false, amount, None);
        if sim.debug {
            let ends_on = sim.f + 300;
            let eidx = sim.log_new("character", idx as i32, "Rosaria A1 activation");
            sim.log_w(eidx, "ends_on", ends_on);
        }
    })))
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let crit_share = (0.15 * sim.non_extra_stat(idx, CR)).min(0.15);
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[CR] = crit_share;
            Some(st)
        });
        sim.add_stat_mod_owned(ci, idx, "rosaria-a4", 600, true, CR, true, amount, None);
    }
    if sim.debug {
        let ends_on = sim.f + 600;
        let eidx = sim.log_new("character", idx as i32, "Rosaria A4 activation");
        sim.log_w(eidx, "ends_on", ends_on);
        sim.log_w(eidx, "crit_share", crit_share);
    }
}

fn make_c1_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 1 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.active != idx || !cb.is_crit {
            return;
        }
        sim.add_attack_mod(
            idx,
            "rosaria-c1-dmg",
            240,
            true,
            Box::new(|_, _, ai, _, _| {
                if ai.attack_tag != tag::NORMAL {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.1;
                Some(st)
            }),
        );
        let spd_amount: StatFn = Box::new(|sim, _| {
            if sim.anim_state != AnimState::NormalAttack {
                return None;
            }
            let mut st = new_stats();
            st[ATK_SPD] = 0.1;
            Some(st)
        });
        sim.add_stat_mod(
            idx,
            "rosaria-c1-speed",
            240,
            true,
            ATK_SPD,
            false,
            spd_amount,
            None,
        );
    })))
}

fn make_c4_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 4 {
        return None;
    }
    let done = Rc::new(Cell::new(false));
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.active != idx || !cb.is_crit || done.get() {
            return;
        }
        done.set(true);
        sim.add_energy(idx, "rosaria-c4", 5.0);
    })))
}

fn make_c6_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 6 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_resist_mod(e, "rosaria-c6", Element::Physical, -0.2, 600, true);
    })))
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.0);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for RosariaKit {
    fn init(&mut self, _sim: &mut Sim, _idx: usize) -> Result<(), String> {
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let c1_cb = make_c1_cb(sim, idx);

                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if n == 2 {
                        StrikeType::Spear
                    } else {
                        StrikeType::Slash
                    };
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[n][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];

                    let ap = if n == 2 || (n == 4 && i == 0) {
                        sim.pat_box_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[n][i])),
                            ATTACK_HITBOXES[n][i][0],
                            ATTACK_HITBOXES[n][i][1],
                        )
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[n][i])),
                            ATTACK_HITBOXES[n][i][0],
                            ATTACK_FAN_ANGLES[n],
                        )
                    };

                    let cbs: Vec<AttackCallback> = c1_cb.iter().cloned().collect();
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, cbs);
                        }),
                        hm,
                    );
                }

                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = T::NC[talent];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;

                let ap = sim.pat_circle_player_to_primary(0.8);
                let cbs: Vec<AttackCallback> = make_c1_cb(sim, idx).into_iter().collect();
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, cbs);

                let mut fr = init_abil_slice(69);
                fr[DASH] = CHARGE_HITMARK;
                fr[JUMP] = CHARGE_HITMARK;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::LowPlunge => {
                let prev_airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if prev_airborne != AIRBORNE_XIANYUN {
                    return Err("low_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = LOW_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[talent];

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());

                let mut fr = init_abil_slice(78);
                fr[ATTACK] = 59;
                fr[SKILL] = 60;
                fr[BURST] = 59;
                fr[DASH] = 77;
                fr[WALK] = 74;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, fr[ATTACK], AnimState::PlungeAttack))
            }
            Action::HighPlunge => {
                let prev_airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if prev_airborne != AIRBORNE_XIANYUN {
                    return Err("high_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = HIGH_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];

                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());

                let mut fr = init_abil_slice(80);
                fr[ATTACK] = 60;
                fr[SKILL] = 60;
                fr[BURST] = 60;
                fr[DASH] = 77;
                fr[WALK] = 76;
                fr[SWAP] = 67;
                Ok(ActionInfo::abil(fr, fr[ATTACK], AnimState::PlungeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai1 = AttackInfo::new(
                    idx,
                    "Ravaging Confession (Hit 1)",
                    tag::ELEMENTAL_ART,
                    Element::Cryo,
                );
                ai1.icd_tag = icd_tag::NONE;
                ai1.icd_group = icd_group::DEFAULT;
                ai1.strike_type = StrikeType::Spear;
                ai1.durability = 25.0;
                ai1.mult = T::SKILL[0][talent];
                ai1.hitlag_halt_frames = 0.06 * 60.0;
                ai1.hitlag_factor = 0.01;
                ai1.can_be_defense_halted = false;

                let a1_cb = if params.get("nobehind").copied().unwrap_or(0) != 1 {
                    make_a1_cb(sim, idx)
                } else {
                    None
                };
                let c1_cb = make_c1_cb(sim, idx);
                let c4_cb = make_c4_cb(sim, idx);

                let mut cbs1 = Vec::new();
                if let Some(cb) = a1_cb {
                    cbs1.push(cb);
                }
                if let Some(cb) = &c1_cb {
                    cbs1.push(cb.clone());
                }
                if let Some(cb) = &c4_cb {
                    cbs1.push(cb.clone());
                }

                let ap1 = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 2.0, 4.0);
                sim.queue_attack(ai1, ap1, SKILL_HITMARK, SKILL_HITMARK, cbs1);

                let mut ai2 = AttackInfo::new(
                    idx,
                    "Ravaging Confession (Hit 2)",
                    tag::ELEMENTAL_ART,
                    Element::Cryo,
                );
                ai2.icd_tag = icd_tag::NONE;
                ai2.icd_group = icd_group::DEFAULT;
                ai2.strike_type = StrikeType::Slash;
                ai2.durability = 25.0;
                ai2.mult = T::SKILL[1][talent];
                ai2.hitlag_halt_frames = 0.09 * 60.0;
                ai2.hitlag_factor = 0.01;
                ai2.can_be_defense_halted = true;

                let mut cbs2 = vec![particle_cb(idx)];
                if let Some(cb) = c1_cb {
                    cbs2.push(cb);
                }
                if let Some(cb) = c4_cb {
                    cbs2.push(cb);
                }

                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap2 = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 2.8);
                        sim.queue_attack(ai2, ap2, 0, 0, cbs2);
                    }),
                    SKILL_HITMARK + 14,
                );

                sim.set_cd_with_delay(idx, Action::Skill, 360, 23);

                let mut fr = init_abil_slice(51);
                fr[DASH] = 38;
                fr[JUMP] = 40;
                fr[SWAP] = 50;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai1 = AttackInfo::new(
                    idx,
                    "Rites of Termination (Initial 1)",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai1.icd_tag = icd_tag::NONE;
                ai1.icd_group = icd_group::DEFAULT;
                ai1.strike_type = StrikeType::Slash;
                ai1.durability = 25.0;
                ai1.mult = T::BURST[0][talent];
                ai1.hitlag_halt_frames = 0.06 * 60.0;
                ai1.hitlag_factor = 0.01;
                ai1.can_be_defense_halted = false;

                let c1_cb = make_c1_cb(sim, idx);
                let c6_cb = make_c6_cb(sim, idx);

                let mut cbs = Vec::new();
                if let Some(cb) = c1_cb {
                    cbs.push(cb);
                }
                if let Some(cb) = c6_cb {
                    cbs.push(cb);
                }

                let ap1 = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 3.5);
                sim.queue_attack(ai1.clone(), ap1, 15, 15, cbs.clone());

                let mut ai2 = ai1;
                ai2.abil = "Rites of Termination (Initial 2)".to_string();
                ai2.strike_type = StrikeType::Default;
                ai2.mult = T::BURST[1][talent];
                ai2.hitlag_halt_frames = 0.0;

                let dur = 510 + if sim.chars[idx].cons >= 2 { 240 } else { 0 };
                let ap_hit2 = sim.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.0);
                let ap_tick = sim.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.5);

                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.queue_attack(ai2, ap_hit2, 0, 0, cbs.clone());
                        sim.add_core_status("rosariaburst", dur);

                        let mut dot_ai = AttackInfo::new(
                            idx,
                            "Rites of Termination (DoT)",
                            tag::ELEMENTAL_BURST,
                            Element::Cryo,
                        );
                        dot_ai.icd_tag = icd_tag::NONE;
                        dot_ai.icd_group = icd_group::DEFAULT;
                        dot_ai.strike_type = StrikeType::Default;
                        dot_ai.durability = 25.0;
                        dot_ai.mult = T::BURSTDOT[talent];

                        let mut i = 120;
                        while i < dur {
                            sim.queue_attack(
                                dot_ai.clone(),
                                ap_tick.clone(),
                                0,
                                i,
                                cbs.clone(),
                            );
                            i += 120;
                        }
                    }),
                    56,
                );

                a4(sim, idx);

                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 6);

                let mut fr = init_abil_slice(70);
                fr[DASH] = 57;
                fr[JUMP] = 59;
                fr[SWAP] = 69;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
