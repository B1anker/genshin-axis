use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::diluc as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DilucKit;

const E_WINDOW_KEY: &str = "diluc-e-window";
const PARTICLE_ICD_KEY: &str = "diluc-particle-icd";
const BURST_BUFF_KEY: &str = "diluc-q";
const C4_BUFF_KEY: &str = "diluc-c4";

const ATTACK_HITMARKS: [i32; 4] = [24, 39, 26, 49];
const ATTACK_POISE_DMG: [f64; 4] = [108.1, 105.57, 119.03, 161.46];
const ATTACK_HITLAG: [f64; 4] = [0.1, 0.09, 0.09, 0.12];
const ATTACK_OFFSETS: [f64; 4] = [0.5, -1.0, 0.5, -0.5];
const ATTACK_FAN_ANGLES: [f64; 4] = [300.0, 360.0, 300.0, 360.0];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 32);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 46);
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 34);
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 99);
    t
};

const SKILL_HITMARKS: [i32; 3] = [24, 28, 46];
const SKILL_HITLAG: [f64; 3] = [0.12, 0.12, 0.16];
const SKILL_OFFSETS: [f64; 3] = [0.0, 1.2, -0.3];
const SKILL_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    // skill (1st) -> x
    t[0] = init_abil_slice(32);
    t[0][SKILL] = 31;
    t[0][DASH] = 24;
    t[0][JUMP] = 24;
    t[0][SWAP] = 30;
    // skill (2nd) -> x
    t[1] = init_abil_slice(38);
    t[1][SKILL] = 37;
    t[1][BURST] = 37;
    t[1][DASH] = 28;
    t[1][JUMP] = 31;
    t[1][SWAP] = 36;
    // skill (3rd) -> x
    t[2] = init_abil_slice(66);
    t[2][ATTACK] = 58;
    t[2][SKILL] = 57;
    t[2][BURST] = 57;
    t[2][DASH] = 47;
    t[2][JUMP] = 48;
    t
};

const BURST_HITMARK: i32 = 100;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(140);
    t[ATTACK] = 139;
    t[SKILL] = 139;
    t[JUMP] = 139;
    t[SWAP] = 138;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 36;
const HIGH_PLUNGE_HITMARK: i32 = 40;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 150.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 200.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(78);
    t[ATTACK] = 49;
    t[SKILL] = 50;
    t[BURST] = 49;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[JUMP] = 77;
    t[SWAP] = 59;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(81);
    t[ATTACK] = 51;
    t[SKILL] = 53;
    t[BURST] = 51;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[SWAP] = 63;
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
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.3 * 60.0) as i32, true);
        let mut count = 1.0;
        if sim.rng.float64() < 0.33 {
            count = 2.0;
        }
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("diluc", count, Element::Pyro, delay);
    }))
}

fn activate_c4(sim: &mut Sim, idx: usize) {
    sim.add_attack_mod(
        idx,
        C4_BUFF_KEY,
        120,
        true,
        Box::new(|_sim, _ci, ai, _key, _is_enemy| {
            if ai.attack_tag != tag::ELEMENTAL_ART {
                return None;
            }
            let mut st = new_stats();
            st[DMG_P] = 0.4;
            Some(st)
        }),
    );
}

fn apply_burst_infusion_if_active(sim: &Sim, idx: usize, ai: &mut AttackInfo, hitmark: i32) {
    // Diluc's burst Pyro infusion cannot be overridden and is hitlag-extended via BURST_BUFF_KEY.
    if sim.mod_duration(idx, BURST_BUFF_KEY) > hitmark {
        ai.element = Element::Pyro;
        ai.ignore_infusion = true;
    }
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    apply_burst_infusion_if_active(sim, idx, &mut ai, delay);
    let ap = sim.pat_circle_on_player(None, 1.0);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for DilucKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 1 && sim.flags.damage_mode {
            sim.add_attack_mod(
                idx,
                "diluc-c1",
                -1,
                false,
                Box::new(|sim, _ci, _ai, key, is_enemy| {
                    if !is_enemy {
                        return None;
                    }
                    let e = sim.enemies.iter().find(|e| e.key == key)?;
                    if e.max_hp > 0.0 && e.hp / e.max_hp > 0.5 {
                        let mut st = new_stats();
                        st[DMG_P] = 0.15;
                        Some(st)
                    } else {
                        None
                    }
                }),
            );
        }
        // Note: C2 (OnPlayerHit ATK%/ATK SPD stacks) is not wired because axis-core has no EV_PLAYER_HIT event.
        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, E_WINDOW_KEY) {
            return Some((true, Failure::NoFailure));
        }
        None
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
                // C6: Searing Onslaught will not interrupt the Normal Attack combo.
                if sim.chars[idx].cons >= 6 && sim.anim_state == AnimState::Skill {
                    sim.chars[idx].normal_counter = sim.ivar(idx, "diluc_saved_na");
                }
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hitmark = ATTACK_HITMARKS[n];

                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                apply_burst_infusion_if_active(sim, idx, &mut ai, hitmark);

                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                let ap = if n == 1 || n == 3 {
                    sim.pat_box_on_player(off, 2.0, 3.0)
                } else {
                    sim.pat_circle_fan_on_player(off, 2.0, ATTACK_FAN_ANGLES[n])
                };
                sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                let next_na = sim.chars[idx].normal_counter;
                sim.set_var(idx, "diluc_saved_na", next_na as f64);
                Ok(info)
            }
            Action::Skill => {
                if !sim.mod_active(idx, E_WINDOW_KEY) {
                    sim.set_var(idx, "diluc_e_counter", 0.0);
                }
                let mut e_counter = sim.ivar(idx, "diluc_e_counter") as usize;
                if e_counter >= 3 {
                    e_counter = 0;
                }

                // C6: After casting Searing Onslaught, the next 2 Normal Attacks within 6s
                // have their DMG and ATK SPD increased by 30%.
                if sim.chars[idx].cons >= 6 {
                    let c6_count = Rc::new(Cell::new(0));
                    let c6_dmg = c6_count.clone();
                    sim.add_attack_mod(
                        idx,
                        "diluc-c6-dmg",
                        360,
                        true,
                        Box::new(move |_sim, _ci, ai, _key, _is_enemy| {
                            if ai.attack_tag != tag::NORMAL {
                                return None;
                            }
                            let cnt = c6_dmg.get();
                            if cnt > 1 {
                                return None;
                            }
                            c6_dmg.set(cnt + 1);
                            let mut st = new_stats();
                            st[DMG_P] = 0.3;
                            Some(st)
                        }),
                    );
                    let c6_spd = c6_count;
                    let amount: StatFn = Box::new(move |sim, _ci| {
                        if sim.anim_state != AnimState::NormalAttack || c6_spd.get() > 1 {
                            return None;
                        }
                        let mut st = new_stats();
                        st[ATK_SPD] = 0.3;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "diluc-c6-speed", 360, true, ATK_SPD, false, amount, None);
                }

                let hitmark = SKILL_HITMARKS[e_counter];
                let te = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Searing Onslaught {e_counter}"),
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::SKILL[e_counter][te];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = SKILL_HITLAG[e_counter] * 60.0;
                ai.can_be_defense_halted = true;

                let off = Some(Point::new(0.0, SKILL_OFFSETS[e_counter]));
                let ap = match e_counter {
                    0 => sim.pat_box_on_player(off, 3.0, 3.5),
                    1 => sim.pat_circle_fan_on_player(off, 2.2, 300.0),
                    _ => sim.pat_box_on_player(off, 3.5, 4.0),
                };
                sim.queue_attack(ai, ap, hitmark, hitmark, vec![particle_cb(idx)]);

                if sim.chars[idx].cons >= 4 {
                    sim.add_task(Box::new(move |sim| activate_c4(sim, idx)), hitmark + 120);
                }

                sim.add_status(idx, E_WINDOW_KEY, 4 * 60, true);

                let fr = SKILL_FRAMES[e_counter];
                let next_e = e_counter + 1;
                match next_e {
                    1 => {
                        sim.set_cd(idx, Action::Skill, 10 * 60);
                        sim.set_var(idx, "diluc_e_counter", 1.0);
                    }
                    3 => {
                        sim.delete_mod(idx, E_WINDOW_KEY);
                        sim.set_var(idx, "diluc_e_counter", 0.0);
                    }
                    _ => {
                        sim.set_var(idx, "diluc_e_counter", next_e as f64);
                    }
                }

                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let has_a4 = sim.chars[idx].ascension >= 4;
                let duration = if has_a4 { 480 + 240 } else { 480 };

                if has_a4 {
                    let amount: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[PYRO_P] = 0.2;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, BURST_BUFF_KEY, duration, true, PYRO_P, false, amount, None);
                } else {
                    sim.add_status(idx, BURST_BUFF_KEY, duration, true);
                }
                sim.add_char_infusion(
                    idx,
                    BURST_BUFF_KEY,
                    Element::Pyro,
                    vec![tag::NORMAL, tag::PLUNGE, tag::EXTRA],
                    duration,
                    true,
                );

                sim.add_task(
                    Box::new(move |sim| {
                        let tq = char_talent(sim, idx, 2);
                        let mut ai = AttackInfo::new(
                            idx,
                            "Dawn (Strike)",
                            tag::ELEMENTAL_BURST,
                            Element::Pyro,
                        );
                        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                        ai.icd_group = icd_group::DILUC;
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 100.0;
                        ai.durability = 50.0;
                        ai.mult = T::BURSTINITIAL[tq];
                        ai.hitlag_factor = 0.01;
                        ai.hitlag_halt_frames = 0.09 * 60.0;
                        ai.can_be_defense_halted = true;

                        let ap_strike = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 16.0, 6.0);
                        sim.queue_attack(ai.clone(), ap_strike, 0, 1, Vec::new());

                        ai.strike_type = StrikeType::Default;
                        ai.abil = "Dawn (Tick)".to_string();
                        ai.mult = T::BURSTDOT[tq];
                        ai.hitlag_halt_frames = 0.0;
                        ai.can_be_defense_halted = false;

                        let initial_pos = sim.player_pos;
                        let initial_dir = sim.player_dir;
                        for i in 0..8 {
                            let next_pos = calc_offset_point(
                                initial_pos,
                                Point::new(0.0, 1.0 + 2.8 * i as f64),
                                initial_dir,
                            );
                            let dir = calc_direction(initial_pos, next_pos);
                            let spawn = calc_offset_point(next_pos, Point::new(0.0, -5.0), dir);
                            let ap = AttackPattern::new_box(spawn, 16.0, 8.0, dir);
                            sim.queue_attack(ai.clone(), ap, 0, (i + 1) * 12, Vec::new());
                        }

                        ai.abil = "Dawn (Explode)".to_string();
                        ai.mult = T::BURSTEXPLODE[tq];
                        let final_pos = calc_offset_point(
                            initial_pos,
                            Point::new(0.0, 1.0 + 14.0 * 1.7),
                            initial_dir,
                        );
                        let dir = calc_direction(initial_pos, final_pos);
                        let spawn = calc_offset_point(final_pos, Point::new(0.0, -6.0), dir);
                        let ap = AttackPattern::new_box(spawn, 16.0, 10.0, dir);
                        sim.queue_attack(ai, ap, 0, (1.7 * 60.0) as i32, Vec::new());
                    }),
                    BURST_HITMARK,
                );

                sim.consume_energy(idx, 21);
                sim.set_cd_with_delay(idx, Action::Burst, 720, 14);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            Action::LowPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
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
                apply_burst_infusion_if_active(sim, idx, &mut ai, LOW_PLUNGE_HITMARK);
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    LOW_PLUNGE_FRAMES,
                    LOW_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::HighPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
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
                apply_burst_infusion_if_active(sim, idx, &mut ai, HIGH_PLUNGE_HITMARK);
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            other => make_ability(other),
        }
    }
}
