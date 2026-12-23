use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lohen as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LohenKit;

const SKILL_HITMARK: i32 = 19;
const PARTICLE_ICD_KEY: &str = "lohen-particle-icd";
const SKILL_KEY: &str = "lohen-masterstroke";
const JOY_ICD_KEY: &str = "lohen-joy-icd";
const JOY_MAX: i32 = 100;
const DEFAULT_MAX_SKILLS_USED: i32 = 3;

const A4_KEY: &str = "lohen-a4";
const SKILL_BONUS_KEY: &str = "lohen-skill-bonus";
const SKILL_BONUS_ICD_KEY: &str = "lohen-skill-bonus-icd";
const HEXEREI_KEY: &str = "lohen-hexerei";

const C2_KEY: &str = "lohen-c2";
const C2_ICD_KEY: &str = "lohen-c2-icd";
const C2_EM_KEY: &str = "lohen-c2-em";
const C4_KEY: &str = "lohen-c4";
const C6_KEY: &str = "lohen-c6";
const C6_ICD_KEY: &str = "lohen-c6-icd";

const VAR_JOY: &str = "lohen_joy";
const VAR_WILL_TO_WIN: &str = "lohen_will_to_win";
const VAR_WILL_TO_WIN_MAX: &str = "lohen_will_to_win_max";
const VAR_SKILLS_USED: &str = "lohen_skills_used";
const VAR_MAX_SKILLS_USED: &str = "lohen_max_skills_used";

const ATTACK_HITMARKS: [&[i32]; 5] = [
    &[8],
    &[16],
    &[13, 13 + 11, 13 + 11 + 11],
    &[10],
    &[18, 18 + 20],
];
const ATTACK_HITLAG: [&[f64]; 5] = [
    &[0.03],
    &[0.03],
    &[0.0, 0.0, 0.03],
    &[0.03],
    &[0.0, 0.09],
];
const ATTACK_HITBOXES: [&[(f64, f64)]; 5] = [
    &[(1.2, 3.0)],
    &[(1.6, 3.3)],
    &[(1.2, 3.3), (1.2, 3.3), (1.2, 3.3)],
    &[(1.6, 3.3)],
    &[(1.6, 3.3), (1.2, 3.3)],
];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0][0], 26);
    t[0][ATTACK] = 12;
    t[0][CHARGE] = 12;

    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1][0], 39);
    t[1][ATTACK] = 23;
    t[1][CHARGE] = 18;

    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2][2], 55);
    t[2][ATTACK] = 37;
    t[2][CHARGE] = 36;

    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3][0], 46);
    t[3][ATTACK] = 30;
    t[3][CHARGE] = 16;

    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4][1], 73);
    t[4][ATTACK] = 69;
    t
};

const CHARGE_HITMARKS: [i32; 2] = [18, 18 + 8];
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(40);
    t[ATTACK] = 32;
    t[SKILL] = 27;
    t[BURST] = 27;
    t[DASH] = CHARGE_HITMARKS[1];
    t[JUMP] = CHARGE_HITMARKS[1];
    t[WALK] = 39;
    t[SWAP] = 30;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(24);
    t[ATTACK] = 20;
    t[SKILL] = 22;
    t[BURST] = 22;
    t[DASH] = 24;
    t[JUMP] = 23;
    t[WALK] = 22;
    t[SWAP] = 21;
    t
};

const SKILL_PIERCE_HITMARKS: [i32; 4] = [28, 28 + 7, 28 + 7 + 10, 28 + 7 + 10 + 7];
const SKILL_PIERCE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(80);
    t[ATTACK] = 78;
    t[DASH] = 79;
    t[JUMP] = 79;
    t[SWAP] = 79;
    t
};

const BURST_HITMARKS: [i32; 6] = [
    101,
    101 + 21,
    101 + 21 + 6,
    101 + 21 + 6 + 9,
    101 + 21 + 6 + 9 + 9,
    101 + 21 + 6 + 9 + 25,
];
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(130);
    t[ATTACK] = 129;
    t[SKILL] = 129;
    t[SWAP] = 129;
    t
};

fn skill_talent_lvl(sim: &Sim, idx: usize) -> usize {
    let base = char_talent(sim, idx, 1);
    if sim.mod_active(idx, SKILL_BONUS_KEY) {
        (base + 1).min(14)
    } else {
        base
    }
}

fn c1_will_to_win_mult(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 1 {
        1.0
    } else {
        5.0
    }
}

fn a1_bonus_will(sim: &Sim, idx: usize, dmg: f64) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 0.0;
    }
    if dmg < sim.stat(idx, BASE_ATK) * 30.0 {
        return 0.0;
    }
    60.0
}

fn gain_will_to_win(sim: &mut Sim, idx: usize, mut amt: f64) {
    amt *= c1_will_to_win_mult(sim, idx);
    let max_will = sim.var(idx, VAR_WILL_TO_WIN_MAX);
    let cur = sim.var(idx, VAR_WILL_TO_WIN);
    sim.set_var(idx, VAR_WILL_TO_WIN, (cur + amt).min(max_will));
}

fn consume_will(sim: &mut Sim, idx: usize) -> f64 {
    if sim.mod_active(idx, SKILL_KEY) {
        let will = sim.var(idx, VAR_WILL_TO_WIN);
        sim.set_var(idx, VAR_WILL_TO_WIN, 0.0);
        return will;
    }
    sim.set_var(idx, VAR_WILL_TO_WIN, 0.0);
    0.0
}

fn skill_bonus_on_skill_masterstroke(sim: &mut Sim, idx: usize) {
    if sim.mod_active(idx, SKILL_BONUS_ICD_KEY) {
        return;
    }
    sim.add_status(idx, SKILL_BONUS_ICD_KEY, 18 * 60, true);
    let mut dur = 9 * 60;
    let base_skill = char_talent(sim, idx, 1);
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let char_max = char_talent(sim, ci, 0)
            .max(char_talent(sim, ci, 1))
            .max(char_talent(sim, ci, 2));
        if char_max >= base_skill {
            dur += 6 * 60;
            break;
        }
    }
    sim.add_status(idx, SKILL_BONUS_KEY, dur, true);
}

fn hexerei_on_skill_burst(sim: &mut Sim, idx: usize, will: f64) {
    if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
        return;
    }
    let max_will = sim.var(idx, VAR_WILL_TO_WIN_MAX);
    if will >= max_will / 2.0 {
        sim.add_attack_mod(
            idx,
            HEXEREI_KEY,
            6 * 60,
            true,
            Box::new(|_sim, _ci, ai, _key, _is_enemy| {
                if ai.attack_tag == tag::NORMAL || ai.attack_tag == tag::EXTRA {
                    let mut st = new_stats();
                    st[DMG_P] = 0.4;
                    return Some(st);
                }
                None
            }),
        );
    }
}

fn c2_on_skill_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    if sim.mod_active(idx, C2_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C2_ICD_KEY, 4 * 60, true);
    sim.add_status(idx, C2_KEY, 4 * 60, true);
}

fn make_c2_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].cons < 2 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !sim.mod_active(idx, C2_KEY) {
            return;
        }
        let mut ai = AttackInfo::new(idx, "Lohen C2", tag::NORMAL, Element::Cryo);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 5.0;

        let ap = if cb.target_is_enemy {
            if let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) {
                sim.pat_circle_on_enemy(ei, 4.0)
            } else {
                sim.pat_circle_on_primary(4.0)
            }
        } else {
            sim.pat_circle_on_primary(4.0)
        };
        sim.queue_attack(ai, ap, 5, 5, Vec::new());

        let n = sim.chars.len();
        for ci in 0..n {
            if ci == idx {
                continue;
            }
            sim.add_stat_mod(
                ci,
                C2_EM_KEY,
                8 * 60,
                true,
                EM,
                false,
                Box::new(|_, _| {
                    let mut st = new_stats();
                    st[EM] = 200.0;
                    Some(st)
                }),
                None,
            );
        }
        sim.delete_mod(idx, C2_KEY);
    })))
}

fn c4_on_burst(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    let max_will = sim.var(idx, VAR_WILL_TO_WIN_MAX);
    gain_will_to_win(sim, idx, max_will);
}

fn c4_on_burst_energy_consume(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    if !sim.mod_active(idx, C4_KEY) {
        return;
    }
    sim.add_energy(idx, "lohen-c4", 15.0);
}

fn c4_on_skill_masterstroke(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    if sim.chars[idx].energy < sim.chars[idx].energy_max {
        sim.add_energy(idx, "lohen-c4", 15.0);
        return;
    }
    sim.add_status(idx, C4_KEY, 15 * 60, true);
}

fn c6_extend_on_skill(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !sim.mod_active(idx, C6_KEY) {
        return;
    }
    sim.extend_status(idx, SKILL_KEY, 75); // 1.25 * 60
    let max_used = sim.ivar(idx, VAR_MAX_SKILLS_USED) + 1;
    sim.set_var(idx, VAR_MAX_SKILLS_USED, max_used as f64);
}

fn c6_on_skill_burst(sim: &mut Sim, idx: usize, amt: f64, snap: &mut Snapshot) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    if sim.mod_active(idx, C6_KEY) {
        snap.stats[CD] += 1.75;
        sim.delete_mod(idx, C6_KEY);
        return;
    }
    if sim.mod_active(idx, C6_ICD_KEY) {
        return;
    }
    sim.set_var(idx, VAR_WILL_TO_WIN, amt);
    sim.set_var(idx, VAR_JOY, JOY_MAX as f64);
    sim.add_status(idx, C6_KEY, 18 * 60, true);
    sim.add_status(idx, C6_ICD_KEY, 7 * 60, true);
    snap.stats[CD] += 1.75;
}

fn make_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 2 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lohen", 1.0, Element::Cryo, delay);
    }))
}

fn make_joy_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.ivar(idx, VAR_SKILLS_USED) >= sim.ivar(idx, VAR_MAX_SKILLS_USED) {
            return;
        }
        if sim.mod_active(idx, JOY_ICD_KEY) {
            return;
        }
        sim.add_status(idx, JOY_ICD_KEY, 6, true); // 0.1 * 60
        let joy = (sim.ivar(idx, VAR_JOY) + 17).min(JOY_MAX);
        sim.set_var(idx, VAR_JOY, joy as f64);
    }))
}

fn skill_attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let n = sim.chars[idx].normal_counter as usize;
    let te = skill_talent_lvl(sim, idx);

    for (i, mult) in T::SKILLATTACK[n].iter().enumerate() {
        let mut ai = AttackInfo::new(
            idx,
            &format!("Normal {n} (Masterstroke)"),
            tag::NORMAL,
            Element::Cryo,
        );
        ai.mult = mult[te];
        ai.icd_tag = icd_tag::NORMAL_ATTACK;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Spear;
        ai.durability = 25.0;
        ai.hitlag_factor = 0.01;
        ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
        ai.can_be_defense_halted = true;
        ai.ignore_infusion = true;

        let (w, h) = ATTACK_HITBOXES[n][i];
        let ap = sim.pat_box_on_player(None, w, h);
        let hitmark = ATTACK_HITMARKS[n][i];
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let mut cbs = vec![make_particle_cb(idx), make_joy_cb(idx)];
                if let Some(c2) = make_c2_cb(sim, idx) {
                    cbs.push(c2);
                }
                sim.queue_attack(ai, ap, 0, 0, cbs);
            }),
            hitmark,
        );
    }

    let last_hitmark = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last_hitmark);
    advance_normal(sim, idx);
    info
}

fn skill_charge_attack(sim: &mut Sim, idx: usize) -> ActionInfo {
    let te = skill_talent_lvl(sim, idx);
    let mut ai = AttackInfo::new(idx, "Charge (Masterstroke)", tag::EXTRA, Element::Cryo);
    ai.icd_tag = icd_tag::EXTRA_ATTACK;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 25.0;
    ai.mult = T::SKILLCHARGE[te];
    ai.can_be_defense_halted = true;
    ai.ignore_infusion = true;

    let ap = pat_box_player_to_primary(sim, Some(Point::new(0.0, 1.5)), 3.3, 3.0);
    for &hitmark in &CHARGE_HITMARKS {
        let mut cbs = vec![make_particle_cb(idx), make_joy_cb(idx)];
        if let Some(c2) = make_c2_cb(sim, idx) {
            cbs.push(c2);
        }
        sim.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark, cbs);
    }

    ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARKS[1], AnimState::ChargeAttack)
}

fn skill_pierce(sim: &mut Sim, idx: usize) -> ActionInfo {
    c6_extend_on_skill(sim, idx);

    let used = sim.ivar(idx, VAR_SKILLS_USED) + 1;
    sim.set_var(idx, VAR_SKILLS_USED, used as f64);
    sim.set_var(idx, VAR_JOY, 0.0);

    let te = skill_talent_lvl(sim, idx);
    let mut ai = AttackInfo::new(
        idx,
        "Etched Into Bone and Soul",
        tag::ELEMENTAL_ART,
        Element::Cryo,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLPIERCE[te];

    let state = Rc::new(RefCell::new((ai, Snapshot::empty())));
    let state_snap = state.clone();
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut guard = state_snap.borrow_mut();
            let (ref mut ai, ref mut snap) = *guard;
            *snap = sim.make_snapshot(idx, ai);
            let will = consume_will(sim, idx);
            ai.mult *= 1.0 + will * 0.004;
            hexerei_on_skill_burst(sim, idx, will);
            c2_on_skill_burst(sim, idx);
            c6_on_skill_burst(sim, idx, will, snap);
        }),
        SKILL_PIERCE_HITMARKS[0] - 1,
    );

    let ap = sim.pat_circle_fan_on_player(None, 5.0, 60.0);
    for &delay in &SKILL_PIERCE_HITMARKS {
        let state_hit = state.clone();
        let ap_hit = ap.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let (ai, snap) = state_hit.borrow().clone();
                sim.queue_attack_with_snap(ai, snap, ap_hit, 0, Vec::new());
            }),
            delay,
        );
    }

    ActionInfo::abil(
        SKILL_PIERCE_FRAMES,
        SKILL_PIERCE_FRAMES[DASH],
        AnimState::Skill,
    )
}

impl CharacterKit for LohenKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex > 0;

        let max_will = if sim.chars[idx].cons >= 1 { 300.0 } else { 100.0 };
        sim.set_var(idx, VAR_WILL_TO_WIN_MAX, max_will);

        // OnCharacterSwap: clear Masterstroke status when Lohen leaves the field.
        sim.subscribe(EV_CHARACTER_SWAP, "lohen-exit", move |sim, ev| {
            let Event::CharacterSwap { prev, .. } = ev else {
                return;
            };
            if *prev != idx {
                return;
            }
            if sim.mod_active(idx, SKILL_KEY) {
                sim.delete_mod(idx, SKILL_KEY);
            }
        });

        // Skill passive: Will to Win generation from other party members' damage while in Masterstroke.
        sim.subscribe(EV_ENEMY_DAMAGE, "lohen-will-to-win", move |sim, ev| {
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            let Event::EnemyDamage { actor, dmg, .. } = ev else {
                return;
            };
            if *actor == idx {
                return;
            }
            let mut will_to_win_gen = 1.0;
            if *dmg > sim.stat(idx, BASE_ATK) * 10.0 {
                will_to_win_gen = 20.0;
            }
            will_to_win_gen += a1_bonus_will(sim, idx, *dmg);
            gain_will_to_win(sim, idx, will_to_win_gen);
        });

        // A4: Cryo reactions triggered by other party members grant +15% ATK to both Lohen and triggerer for 8s.
        if sim.chars[idx].ascension >= 4 {
            // Use the same enemy reaction hook as Sucrose A1, preserving party order.
            sim.subscribe(EV_REACT, "lohen-a4", move |sim, ev| {
                let Event::React { actor, kind, enemy: Some(_), .. } = ev else {
                    return;
                };
                if *actor == idx {
                    return;
                }
                if !matches!(
                    *kind,
                    "swirl-cryo"
                        | "crystallize-cryo"
                        | "superconduct"
                        | "freeze"
                        | "melt"
                        | "stellar-swirl"
                        | "stellar-conduct"
                ) {
                    return;
                }
                let other = *actor;
                for target in [other, idx] {
                    sim.add_stat_mod(
                        target,
                        A4_KEY,
                        8 * 60,
                        true,
                        ATKP,
                        false,
                        Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ATKP] = 0.15;
                            Some(st)
                        }),
                        None,
                    );
                }
            });
        }

        Ok(())
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, SKILL_KEY) {
            if sim.ivar(idx, VAR_JOY) >= JOY_MAX {
                return Some((true, Failure::NoFailure));
            }
            return Some((false, Failure::InsufficientStamina));
        }
        None
    }

    fn action_stam(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<f64> {
        if action == Action::Charge && sim.mod_active(idx, SKILL_KEY) {
            return Some(10.0);
        }
        None
    }

    fn condition(
        &mut self,
        sim: &Sim,
        idx: usize,
        fields: &[String],
    ) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("joy") => {
                if sim.mod_active(idx, SKILL_KEY) {
                    Some(Ok(sim.ivar(idx, VAR_JOY) as f64))
                } else {
                    Some(Ok(0.0))
                }
            }
            Some("will-to-win") => {
                if sim.mod_active(idx, SKILL_KEY) {
                    Some(Ok(sim.var(idx, VAR_WILL_TO_WIN)))
                } else {
                    Some(Ok(0.0))
                }
            }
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
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_attack(sim, idx));
                }
                let n = sim.chars[idx].normal_counter as usize;
                let ta = char_talent(sim, idx, 0);

                for (i, mult) in T::ATTACK[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.mult = mult[ta];
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Spear;
                    ai.durability = 25.0;
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = true;

                    let (w, h) = ATTACK_HITBOXES[n][i];
                    let ap = sim.pat_box_on_player(None, w, h);
                    let hitmark = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        hitmark,
                    );
                }

                let last_hitmark = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last_hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_charge_attack(sim, idx));
                }
                let ta = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[ta];
                ai.can_be_defense_halted = true;

                let ap = pat_box_player_to_primary(sim, Some(Point::new(0.0, 1.5)), 3.3, 3.0);
                for &hitmark in &CHARGE_HITMARKS {
                    sim.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark, Vec::new());
                }

                Ok(ActionInfo::abil(
                    CHARGE_FRAMES,
                    CHARGE_HITMARKS[1],
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_KEY) {
                    return Ok(skill_pierce(sim, idx));
                }
                sim.set_var(idx, VAR_WILL_TO_WIN, 0.0);
                sim.set_var(idx, VAR_JOY, 0.0);
                sim.set_var(idx, VAR_MAX_SKILLS_USED, DEFAULT_MAX_SKILLS_USED as f64);
                sim.set_var(idx, VAR_SKILLS_USED, 0.0);

                // Trigger 0 damage attack (stacks PJWS, etc.).
                let mut ai = AttackInfo::new(
                    idx,
                    "Strategem (0 dmg)",
                    tag::NONE,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 0.0;
                ai.mult = 0.0;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, Vec::new());

                sim.add_status(idx, SKILL_KEY, 13 * 60 + SKILL_HITMARK, true);
                sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, SKILL_HITMARK);

                skill_bonus_on_skill_masterstroke(sim, idx);
                c4_on_skill_masterstroke(sim, idx);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[ATTACK],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                if sim.mod_active(idx, SKILL_KEY) {
                    sim.extend_status(idx, SKILL_KEY, 99); // 1.65 * 60
                }
                let tq = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Manifest Judgement",
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[tq];

                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
                let state = Rc::new(RefCell::new((ai, Snapshot::empty())));
                let state_snap = state.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let mut guard = state_snap.borrow_mut();
                        let (ref mut ai, ref mut snap) = *guard;
                        *snap = sim.make_snapshot(idx, ai);
                        c4_on_burst(sim, idx);
                        let will = consume_will(sim, idx);
                        ai.mult *= 1.0 + will * 0.004;
                        hexerei_on_skill_burst(sim, idx, will);
                        c2_on_skill_burst(sim, idx);
                        c6_on_skill_burst(sim, idx, will, snap);
                    }),
                    BURST_HITMARKS[0] - 1,
                );

                for &delay in &BURST_HITMARKS {
                    let state_hit = state.clone();
                    let ap_hit = ap.clone();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            let (ai, snap) = state_hit.borrow().clone();
                            sim.queue_attack_with_snap(ai, snap, ap_hit, 0, Vec::new());
                        }),
                        delay,
                    );
                }

                sim.consume_energy(idx, 7);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| c4_on_burst_energy_consume(sim, idx)),
                    7,
                );
                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
