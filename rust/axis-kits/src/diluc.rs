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

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(24, 32);
    t[1] = init_normal_cancel_slice(39, 46);
    t[2] = init_normal_cancel_slice(26, 34);
    t[3] = init_normal_cancel_slice(49, 99);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [24, 39, 26, 49];
const ATTACK_POISE: [f64; 4] = [108.1, 105.57, 119.03, 161.46];
const ATTACK_HITLAG: [f64; 4] = [0.1, 0.09, 0.09, 0.12];
const ATTACK_HITBOXES: [&[f64]; 4] = [&[2.0], &[2.0, 3.0], &[2.0], &[2.0, 3.0]];
const ATTACK_OFFSETS: [f64; 4] = [0.5, -1.0, 0.5, -0.5];
const ATTACK_FANS: [f64; 4] = [300.0, 360.0, 300.0, 360.0];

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
const SKILL_HITMARKS: [i32; 3] = [24, 28, 46];
const SKILL_HITLAG: [f64; 3] = [0.12, 0.12, 0.16];
const SKILL_HITBOXES: [&[f64]; 3] = [&[3.0, 3.5], &[2.2], &[3.5, 4.0]];
const SKILL_OFFSETS: [f64; 3] = [0.0, 1.2, -0.3];
const SKILL_FANS: [f64; 3] = [360.0, 300.0, 360.0];

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(140);
    t[ATTACK] = 139;
    t[SKILL] = 139;
    t[JUMP] = 139;
    t[SWAP] = 138;
    t
};
const BURST_HITMARK: i32 = 100;

const E_WINDOW_KEY: &str = "diluc-e-window";
const BURST_BUFF_KEY: &str = "diluc-q";
const PARTICLE_ICD_KEY: &str = "diluc-particle-icd";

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

fn diluc_c4(sim: &mut Sim, idx: usize) {
    let amount: AttackFn = Box::new(move |_sim, _ci, info: &AttackInfo, _t, _e| {
        if info.attack_tag != tag::ELEMENTAL_ART {
            return None;
        }
        let mut st = new_stats();
        st[DMG_P] = 0.4;
        Some(st)
    });
    sim.add_attack_mod(idx, "diluc-c4", 120, true, amount);
}

fn diluc_burst_strike(sim: &mut Sim, idx: usize, talent: usize) {
    let mut ai = AttackInfo::new(idx, "Dawn (Strike)", tag::ELEMENTAL_BURST, Element::Pyro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DILUC;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 100.0;
    ai.durability = 50.0;
    ai.mult = T::BURSTINITIAL[talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.09 * 60.0;
    ai.can_be_defense_halted = true;
    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 16.0, 6.0);
    sim.queue_attack(ai, ap, 0, 1, Vec::new());

    let mut dot = AttackInfo::new(idx, "Dawn (Tick)", tag::ELEMENTAL_BURST, Element::Pyro);
    dot.icd_tag = icd_tag::ELEMENTAL_BURST;
    dot.icd_group = icd_group::DILUC;
    dot.strike_type = StrikeType::Default;
    dot.poise_dmg = 100.0;
    dot.durability = 50.0;
    dot.mult = T::BURSTDOT[talent];
    dot.hitlag_halt_frames = 0.0;
    dot.can_be_defense_halted = false;

    let player_pos = sim.player_pos;
    let player_dir = sim.player_dir;
    for i in 0..8 {
        let ax = dot.clone();
        let next_pos = calc_offset_point(player_pos, Point::new(0.0, 1.0 + 2.8 * i as f64), player_dir);
        let dir = calc_direction(player_pos, next_pos);
        let spawn = calc_offset_point(next_pos, Point::new(0.0, -5.0), dir);
        let ap = AttackPattern::new_box(spawn, 16.0, 8.0, dir);
        sim.queue_attack(ax, ap, 0, (i as i32 + 1) * 12, Vec::new());
    }

    let mut ex = dot;
    ex.abil = "Dawn (Explode)".to_string();
    ex.mult = T::BURSTEXPLODE[talent];
    // 1m + 14 m/s * 1.7s
    let final_pos = calc_offset_point(player_pos, Point::new(0.0, 1.0 + 14.0 * 1.7), player_dir);
    let dir = calc_direction(player_pos, final_pos);
    let spawn = calc_offset_point(final_pos, Point::new(0.0, -6.0), dir);
    let ap = AttackPattern::new_box(spawn, 16.0, 10.0, dir);
    sim.queue_attack(ex, ap, 0, (1.7 * 60.0) as i32, Vec::new());
}

impl CharacterKit for DilucKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 1 && sim.flags.damage_mode {
            // C1: +15% DMG against enemies above 50% HP (damage mode only)
            let amount: AttackFn = Box::new(move |sim, _ci, _info: &AttackInfo, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1).max(0) as usize;
                if sim.enemies[e].hp / sim.enemies[e].max_hp > 0.5 {
                    let mut st = new_stats();
                    st[DMG_P] = 0.15;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "diluc-c1", -1, false, amount);
        }
        // C2 needs an OnPlayerHit event which the core does not expose; not ported.
        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                // C6: skill casts do not interrupt the normal attack combo
                if sim.chars[idx].cons >= 6 && matches!(sim.anim_state, AnimState::Skill) {
                    sim.chars[idx].normal_counter = sim.ivar(idx, "diluc-saved-normal");
                }
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE[n];
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                ai.can_be_defense_halted = true;
                ai.mult = T::ATTACK[n][talent];
                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                let ap = if n == 1 || n == 3 {
                    sim.pat_box_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
                } else {
                    sim.pat_circle_fan_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_FANS[n])
                };
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n], ATTACK_HITMARKS[n], Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n]);
                advance_normal(sim, idx);
                sim.set_var(idx, "diluc-saved-normal", sim.chars[idx].normal_counter as f64);
                Ok(info)
            }
            Action::Skill => {
                if !sim.mod_active(idx, E_WINDOW_KEY) {
                    sim.set_var(idx, "diluc-e-counter", 0.0);
                }
                // C6: next 2 normal attacks within 6s get +30% DMG and ATK SPD
                if sim.chars[idx].cons >= 6 {
                    let c6_count = Rc::new(Cell::new(0i32));
                    let count = c6_count.clone();
                    let amount: AttackFn = Box::new(move |_sim, _ci, info: &AttackInfo, _t, _e| {
                        if info.attack_tag != tag::NORMAL {
                            return None;
                        }
                        if count.get() > 1 {
                            return None;
                        }
                        count.set(count.get() + 1);
                        let mut st = new_stats();
                        st[DMG_P] = 0.3;
                        Some(st)
                    });
                    sim.add_attack_mod(idx, "diluc-c6-dmg", 360, true, amount);
                    let count = c6_count.clone();
                    let amount: StatFn = Box::new(move |sim, _ci| {
                        if !matches!(sim.anim_state, AnimState::NormalAttack) {
                            return None;
                        }
                        if count.get() > 1 {
                            return None;
                        }
                        let mut st = new_stats();
                        st[ATK_SPD] = 0.3;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "diluc-c6-speed", 360, true, ATK_SPD, false, amount, None);
                }
                let stage = sim.ivar(idx, "diluc-e-counter") as usize;
                let hitmark = SKILL_HITMARKS[stage];
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Searing Onslaught {stage}"),
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = SKILL_HITLAG[stage] * 60.0;
                ai.can_be_defense_halted = true;
                ai.mult = T::SKILL[stage][talent];
                let off = Some(Point::new(0.0, SKILL_OFFSETS[stage]));
                let ap = if stage == 0 || stage == 2 {
                    sim.pat_box_on_player(off, SKILL_HITBOXES[stage][0], SKILL_HITBOXES[stage][1])
                } else {
                    sim.pat_circle_fan_on_player(off, SKILL_HITBOXES[stage][0], SKILL_FANS[stage])
                };
                sim.queue_attack(ai, ap, hitmark, hitmark, vec![particle_cb(idx)]);

                if sim.chars[idx].cons >= 4 {
                    sim.add_task(Box::new(move |sim| diluc_c4(sim, idx)), hitmark + 120);
                }

                sim.add_status(idx, E_WINDOW_KEY, 4 * 60, true);
                sim.set_var(idx, "diluc-e-counter", (stage + 1) as f64);
                match stage + 1 {
                    1 => sim.set_cd(idx, Action::Skill, 10 * 60),
                    3 => {
                        sim.delete_mod(idx, E_WINDOW_KEY);
                        sim.set_var(idx, "diluc-e-counter", 0.0);
                    }
                    _ => {}
                }
                let fr = SKILL_FRAMES[stage];
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                // A4: infusion lasts 4s longer and grants 20% Pyro DMG Bonus
                let mut duration = 480;
                let has_a4 = sim.chars[idx].ascension >= 4;
                if has_a4 {
                    duration += 240;
                }
                // Go stores the infusion on a hitlag-extended status checked in Snapshot();
                // here it is the weapon infusion below, plus the A4 stat mod under the same key.
                if has_a4 {
                    let amount: StatFn = Box::new(move |_, _| {
                        let mut st = new_stats();
                        st[PYRO_P] = 0.2;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, BURST_BUFF_KEY, duration, true, PYRO_P, false, amount, None);
                }
                // pyro infuses normal / plunge / extra attacks; cannot be overridden
                sim.add_weapon_infuse(
                    idx,
                    BURST_BUFF_KEY,
                    Element::Pyro,
                    duration,
                    false,
                    &[tag::NORMAL, tag::EXTRA, tag::PLUNGE],
                );
                // snapshot occurs when the strike is released
                sim.add_task(Box::new(move |sim| diluc_burst_strike(sim, idx, talent)), BURST_HITMARK);
                sim.consume_energy(idx, 21);
                sim.set_cd_with_delay(idx, Action::Burst, 720, 14);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                Err(format!("{} can only be used while airborne", if action == Action::LowPlunge { "low_plunge" } else { "high_plunge" }))
            }
            other => make_ability(other),
        }
    }
}
