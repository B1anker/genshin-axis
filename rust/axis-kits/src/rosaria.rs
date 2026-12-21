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

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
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
const ATTACK_HITMARKS: [&[i32]; 5] = [&[9], &[13], &[19, 28], &[32], &[26, 40]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.06], &[0.06], &[0.0, 0.03], &[0.09], &[0.06, 0.06]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[true], &[false, true]];
const ATTACK_HITBOXES: [&[[f64; 2]]; 5] = [
    &[[2.5, 0.0]],
    &[[2.5, 0.0]],
    &[[2.2, 3.6], [2.2, 3.6]],
    &[[2.3, 0.0]],
    &[[2.0, 3.0], [2.5, 0.0]],
];
const ATTACK_OFFSETS: [&[f64]; 5] = [&[0.5], &[0.5], &[0.0, 0.0], &[2.0], &[0.0, 1.5]];
const ATTACK_FAN_ANGLES: [f64; 5] = [270.0, 270.0, 360.0, 360.0, 360.0];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(69);
    t[DASH] = 22;
    t[JUMP] = 22;
    t[SWAP] = 66;
    t
};
const CHARGE_HITMARK: i32 = 22;

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(51);
    t[DASH] = 38;
    t[JUMP] = 40;
    t[SWAP] = 50;
    t
};
const SKILL_HITMARK: i32 = 24;
const PARTICLE_ICD_KEY: &str = "rosaria-particle-icd";

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(70);
    t[DASH] = 57;
    t[JUMP] = 59;
    t[SWAP] = 69;
    t
};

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

// A1: striking an opponent from behind with Ravaging Confession grants +12% CR for 5s.
// The engine has no player facing, so the first enemy hit of hit 1 procs it.
fn a1_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        if sim.chars[idx].ascension < 1 {
            return;
        }
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[CR] = 0.12;
            Some(st)
        });
        sim.add_stat_mod(idx, "rosaria-a1", 300, true, CR, false, amount, None);
    }))
}

// C1: crit hits while on-field grant +10% Normal DMG and +10% ATK SPD for 4s.
fn c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.active != idx || !cb.is_crit {
            return;
        }
        sim.add_attack_mod(
            idx,
            "rosaria-c1-dmg",
            240,
            true,
            Box::new(|_, _, info: &AttackInfo, _, _| {
                if info.attack_tag != tag::NORMAL {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = 0.1;
                Some(st)
            }),
        );
        let amount: StatFn = Box::new(|sim, _| {
            if sim.anim_state != AnimState::NormalAttack {
                return None;
            }
            let mut st = new_stats();
            st[ATK_SPD] = 0.1;
            Some(st)
        });
        sim.add_stat_mod(idx, "rosaria-c1-speed", 240, true, ATK_SPD, false, amount, None);
    }))
}

// C4: crit hits from Ravaging Confession restore 5 Energy, once per cast.
fn c4_cb(idx: usize, done: Rc<Cell<bool>>) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.active != idx || !cb.is_crit {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        sim.add_energy(idx, "rosaria-c4", 5.0);
    }))
}

// C6: Rites of Termination hits shred 20% Physical RES for 10s.
fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 6 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_resist_mod(e, "rosaria-c6", Element::Physical, -0.2, 600, true);
    }))
}

// A4: casting Rites of Termination shares 15% of Rosaria's CR (max 15%) with the party.
fn rosaria_a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let mut crit_share = 0.15 * sim.non_extra_stat(idx, CR);
    if crit_share > 0.15 {
        crit_share = 0.15;
    }
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[CR] = crit_share;
            Some(st)
        });
        sim.add_stat_mod(ci, "rosaria-a4", 600, true, CR, true, amount, None);
    }
}

// Hit 2 lands when the lance drops (56f) and snapshots there; DoT ticks every 2s after.
fn burst_lance(sim: &mut Sim, idx: usize, c1: AttackCallback, c6: AttackCallback, dur: i32) {
    let talent = char_talent(sim, idx, 2);
    let mut ai2 = AttackInfo::new(idx, "Rites of Termination (Initial 2)", tag::ELEMENTAL_BURST, Element::Cryo);
    ai2.icd_tag = icd_tag::NONE;
    ai2.icd_group = icd_group::DEFAULT;
    ai2.strike_type = StrikeType::Default;
    ai2.durability = 25.0;
    ai2.mult = T::BURST[1][talent];
    let ap2 = sim.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.0);
    sim.queue_attack(ai2, ap2, 0, 0, vec![c1.clone(), c6.clone()]);

    sim.add_core_status("rosariaburst", dur);

    let mut ai_dot = AttackInfo::new(idx, "Rites of Termination (DoT)", tag::ELEMENTAL_BURST, Element::Cryo);
    ai_dot.icd_tag = icd_tag::NONE;
    ai_dot.icd_group = icd_group::DEFAULT;
    ai_dot.strike_type = StrikeType::Default;
    ai_dot.durability = 25.0;
    ai_dot.mult = T::BURSTDOT[talent];
    let mut i = 120;
    while i < dur {
        let ap_tick = sim.pat_circle_on_player(Some(Point::new(0.0, 3.0)), 6.5);
        sim.queue_attack(ai_dot.clone(), ap_tick, 0, i, vec![c1.clone(), c6.clone()]);
        i += 120;
    }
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
                let c1 = c1_cb(idx);
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if n == 2 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
                    ai.mult = T::ATTACK[n][i][talent];
                    let off = ATTACK_OFFSETS[n][i];
                    let hb = ATTACK_HITBOXES[n][i];
                    let ap = if n == 2 || (n == 4 && i == 0) {
                        sim.pat_box_on_player(Some(Point::new(0.0, off)), hb[0], hb[1])
                    } else {
                        sim.pat_circle_fan_on_player(Some(Point::new(0.0, off)), hb[0], ATTACK_FAN_ANGLES[n])
                    };
                    let hm = ATTACK_HITMARKS[n][i];
                    let cbs = vec![c1.clone()];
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
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                ai.mult = T::NC[talent];
                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, vec![c1_cb(idx)]);
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Ravaging Confession (Hit 1)", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = T::SKILL[0][talent];
                ai.hitlag_halt_frames = 0.06 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = false;

                let c4_done = Rc::new(Cell::new(false));
                let mut cbs = Vec::new();
                if *params.get("nobehind").unwrap_or(&0) != 1 {
                    cbs.push(a1_cb(idx));
                }
                cbs.push(c1_cb(idx));
                cbs.push(c4_cb(idx, c4_done.clone()));
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 2.0, 4.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, cbs);

                // Rosaria E is dynamic, so the second hit snapshots at its hitmark
                let mut ai2 = AttackInfo::new(idx, "Ravaging Confession (Hit 2)", tag::ELEMENTAL_ART, Element::Cryo);
                ai2.icd_tag = icd_tag::NONE;
                ai2.icd_group = icd_group::DEFAULT;
                ai2.strike_type = StrikeType::Slash;
                ai2.durability = 25.0;
                ai2.mult = T::SKILL[1][talent];
                ai2.hitlag_halt_frames = 0.09 * 60.0;
                ai2.hitlag_factor = 0.01;
                ai2.can_be_defense_halted = true;
                let cbs2 = vec![particle_cb(idx), c1_cb(idx), c4_cb(idx, c4_done)];
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let ap2 = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 2.8);
                        sim.queue_attack(ai2, ap2, 0, 0, cbs2);
                    }),
                    SKILL_HITMARK + 14,
                );

                sim.set_cd_with_delay(idx, Action::Skill, 360, 23);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai =
                    AttackInfo::new(idx, "Rites of Termination (Initial 1)", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::BURST[0][talent];
                ai.hitlag_halt_frames = 0.06 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = false;

                let c1 = c1_cb(idx);
                let c6 = c6_cb(idx);
                let ap1 = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 3.5);
                sim.queue_attack(ai, ap1, 15, 15, vec![c1.clone(), c6.clone()]);

                let dur = if sim.chars[idx].cons >= 2 { 510 + 240 } else { 510 };
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| burst_lance(sim, idx, c1, c6, dur)),
                    56,
                );

                rosaria_a4(sim, idx);
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 6);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
