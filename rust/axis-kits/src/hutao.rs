use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::hutao as T;
use axis_gcsl::attr::*;

use crate::kit::*;

/// Whether the pending and the current action is a Paramita slide.
#[derive(Default)]
pub struct HutaoKit {
    slide_next: Var<bool>,
}

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(12, 20);
    t[0][ATTACK] = 14;
    t[1] = init_normal_cancel_slice(9, 16);
    t[1][ATTACK] = 12;
    t[2] = init_normal_cancel_slice(17, 26);
    t[2][CHARGE] = 23;
    t[3] = init_normal_cancel_slice(22, 31);
    t[3][ATTACK] = 29;
    t[4] = init_normal_cancel_slice(26, 48);
    t[4][ATTACK] = 37;
    t[5] = init_normal_cancel_slice(23, 72);
    t
};
const PP_ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(12, 20);
    t[0][ATTACK] = 14;
    t[1] = init_normal_cancel_slice(9, 16);
    t[1][ATTACK] = 12;
    t[2] = init_normal_cancel_slice(17, 26);
    t[2][CHARGE] = 23;
    t[3] = init_normal_cancel_slice(22, 31);
    t[3][ATTACK] = 29;
    t[4] = init_normal_cancel_slice(26, 48);
    t[4][ATTACK] = 36;
    t[5] = init_normal_cancel_slice(27, 72);
    t
};
const ATTACK_HITMARKS: [&[i32]; 6] = [&[12], &[9], &[17], &[22], &[16, 26], &[23]];
const PP_ATTACK_HITMARKS: [&[i32]; 6] = [&[12], &[9], &[17], &[22], &[15, 26], &[27]];
const ATTACK_HALT: [&[f64]; 6] = [&[0.01], &[0.01], &[0.01], &[0.02], &[0.02, 0.02], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; 6] = [&[true], &[true], &[true], &[true], &[false, true], &[true]];
const ATTACK_FAN: [f64; 6] = [150.0, 360.0, 300.0, 360.0, 320.0, 360.0];
const ATTACK_RADIUS: [f64; 6] = [1.8, 1.5, 2.0, 1.8, 1.8, 2.3];
const PP_ATTACK_RADIUS: [f64; 6] = [2.3, 1.9, 2.6, 2.2, 2.3, 2.8];
const PP_ATTACK_FAN: [f64; 6] = [180.0, 360.0, 300.0, 360.0, 320.0, 360.0];
const ATTACK_OFF_X: [f64; 6] = [0.0, 0.0, 0.0, 0.0, 0.0, -0.2];
const ATTACK_OFF_Y: [&[f64]; 6] = [&[0.8], &[-0.1], &[1.1], &[2.4], &[0.5, 0.3], &[1.1]];

const SKILL_START: i32 = 14;
const PARAMITA_BUFF: &str = "paramita";
const PARAMITA_ENERGY_ICD: &str = "paramita-ball-icd";
const BB_DEBUFF: &str = "blood-blossom";
const CHARGE_HITMARK: i32 = 19;
const PP_CHARGE_HITMARK: i32 = 3;
const BURST_HITMARK: i32 = 66;

fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 || sim.ivar(idx, "apply_a1") == 0 {
        return;
    }
    sim.set_var(idx, "apply_a1", 0.0);
    let n = sim.chars.len();
    for ch in 0..n {
        if ch == idx {
            continue;
        }
        let f: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[CR] = 0.12;
            Some(st)
        });
        sim.add_stat_mod(ch, "hutao-a1", 480, true, CR, false, f, None);
    }
}

fn check_c6(s: &mut Sim, i: usize, at_1hp: bool) {
    later(s, i, 120, move |s| check_c6(s, i, true));
    let ratio = s.chars[i].hp_ratio;
    if on(s, i, "hutao-c6-icd") || ratio > 0.25 || (at_1hp && ratio * s.char_max_hp(i) >= 2.0) {
        return;
    }
    if ratio <= 0.0 {
        let hp = s.char_max_hp(i);
        s.set_hp_ratio(i, 1.0 / hp);
    }
    stat(s, i, "hutao-c6", 600, &[(CR, 1.0)]);
    s.add_status(i, "hutao-c6-icd", 3600, false);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || !sim.mod_active(idx, PARAMITA_BUFF) || sim.mod_active(idx, PARAMITA_ENERGY_ICD) {
            return;
        }
        sim.add_status(idx, PARAMITA_ENERGY_ICD, 300, true);
        let count = if sim.rng.float64() < 0.5 { 3.0 } else { 2.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("hutao", count, Element::Pyro, delay);
    }))
}

fn bb_tick(sim: &mut Sim, idx: usize, e: usize, src: i32) {
    if e >= sim.enemies.len() || !sim.enemies[e].alive {
        return;
    }
    if *sim.enemies[e].tags.get(BB_DEBUFF).unwrap_or(&0) != src {
        return;
    }
    if !sim.enemy_status_active(e, BB_DEBUFF) {
        return;
    }
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Blood Blossom", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::BB[talent];
    if sim.chars[idx].cons >= 2 {
        ai.flat_dmg += sim.char_max_hp(idx) * 0.1;
    }
    let key = sim.enemies[e].key;
    sim.queue_attack(ai, AttackPattern::single_target(key), 0, 0, Vec::new());
    sim.queue_enemy_task(e, Box::new(move |sim| bb_tick(sim, idx, e, src)), 240);
}

fn apply_bb_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e >= sim.enemies.len() {
            return;
        }
        let active = sim.enemy_status_active(e, BB_DEBUFF);
        if !active {
            let src = sim.f;
            sim.enemies[e].tags.insert(BB_DEBUFF.to_string(), src);
            sim.queue_enemy_task(e, Box::new(move |sim| bb_tick(sim, idx, e, src)), 240);
        }
        sim.add_enemy_status(e, BB_DEBUFF, 570, true);
    }))
}

impl CharacterKit for HutaoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "apply_a1", 0.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("hutao-exit-{idx}"), move |sim, _| {
            if sim.mod_active(idx, PARAMITA_BUFF) {
                a1(sim, idx);
                sim.delete_mod(idx, PARAMITA_BUFF);
            }
        });
        sim.chars[idx].on_snapshot = Some(Rc::new(move |s, ai, _| {
            if s.mod_active(idx, PARAMITA_BUFF) && NACAPL.contains(&ai.attack_tag) {
                ai.element = Element::Pyro;
            }
        }));
        // A slide holds Paramita Papilio open until it ends.
        let (next_slide, sliding) = (self.slide_next.clone(), var(false));
        on_state(sim, "hutao-slide", move |s, _, next| {
            if sliding.replace(next_slide.replace(false)) && next != AnimState::Burst {
                s.extend_status(idx, PARAMITA_BUFF, -108);
            }
        });
        if sim.chars[idx].cons > 4 {
            on_enemy_death(sim, "hutao-c4", move |s, e| {
                if s.enemy_status_active(e, BB_DEBUFF) {
                    for c in all(s).filter(|&c| c != idx) {
                        stat(s, c, "hutao-c4", 900, &[(CR, 0.12)]);
                    }
                }
            });
        }
        if sim.chars[idx].cons >= 6 {
            on_drain(sim, "hutao-c6", move |s, _, amount| {
                if amount > 0.0 {
                    check_c6(s, idx, false);
                }
            });
            core_later(sim, 1, move |s| check_c6(s, idx, true));
        }
        if sim.chars[idx].ascension >= 4 {
            let f: StatFn = Box::new(move |sim, ch| {
                if sim.chars[ch].hp_ratio <= 0.5 {
                    let mut st = new_stats();
                    st[PYRO_P] = 0.33;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "hutao-a4", -1, false, PYRO_P, false, f, None);
        }
        Ok(())
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            if sim.mod_active(idx, PARAMITA_BUFF) && sim.chars[idx].cons >= 1 {
                return Some(0.0);
            }
            return Some(25.0);
        }
        None
    }

    as_any!();

    fn action(
        &mut self,
        sim: &mut Sim,
        idx: usize,
        action: Action,
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let pp = sim.mod_active(idx, PARAMITA_BUFF);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = if pp { PP_ATTACK_HITMARKS[nc] } else { ATTACK_HITMARKS[nc] };
                let r = if pp { PP_ATTACK_RADIUS[nc] } else { ATTACK_RADIUS[nc] };
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc == 1 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 1 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFF_Y[nc][i])), r, 3.0)
                    } else if nc == 4 && i == 1 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFF_Y[nc][i])), if pp { 2.2 } else { 2.0 }, if pp { 3.2 } else { 3.0 })
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(ATTACK_OFF_X[nc], ATTACK_OFF_Y[nc][i])),
                            r,
                            if pp { PP_ATTACK_FAN[nc] } else { ATTACK_FAN[nc] },
                        )
                    };
                    let cbs = if pp { vec![particle_cb(idx)] } else { Vec::new() };
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, cbs)), hm);
                }
                let table = if pp { &PP_ATTACK_FRAMES } else { &ATTACK_FRAMES };
                let info = normal_attack_info(sim, idx, table, nc, *hms.last().unwrap());
                if pp && nc == 1 {
                    sim.normalized_next = Some(Action::Charge);
                }
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let pp = sim.mod_active(idx, PARAMITA_BUFF);
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = if pp { StrikeType::Slash } else { StrikeType::Spear };
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                let ap = sim.pat_circle_player_to_primary(0.8);
                if pp {
                    sim.extend_status(idx, PARAMITA_BUFF, 108);
                    self.slide_next.set(true);
                    sim.queue_attack(ai, ap, 0, PP_CHARGE_HITMARK, vec![particle_cb(idx), apply_bb_cb(idx)]);
                    let mut fr = init_abil_slice(42);
                    fr[BURST] = 33;
                    // The slide out of a normal attack cancels at its own times.
                    let last = &sim.last_action;
                    let (dash, jump) = if last.char_idx == idx && last.kind == Action::Attack {
                        let nc = sim.chars[idx].normal_counter;
                        match if nc == 0 { 6 } else { nc } {
                            1 => (1, 2),
                            2 => (4, 5),
                            3 => (2, 2),
                            4 | 5 => (3, 3),
                            _ => (500, 500),
                        }
                    } else {
                        (PP_CHARGE_HITMARK, PP_CHARGE_HITMARK)
                    };
                    fr[DASH] = dash;
                    fr[JUMP] = jump;
                    Ok(ActionInfo::abil(fr, 1, AnimState::ChargeAttack))
                } else {
                    sim.queue_attack(ai, ap, 0, CHARGE_HITMARK, Vec::new());
                    let mut fr = init_abil_slice(62);
                    fr[ATTACK] = 57;
                    fr[SKILL] = 60;
                    fr[DASH] = CHARGE_HITMARK;
                    fr[JUMP] = CHARGE_HITMARK;
                    Ok(ActionInfo::abil(fr, CHARGE_HITMARK, AnimState::ChargeAttack))
                }
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut bonus = T::PPATK[talent] * sim.char_max_hp(idx);
                let max_bonus = sim.stat(idx, BASE_ATK) * 4.0;
                if bonus > max_bonus {
                    bonus = max_bonus;
                }
                let f: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[ATK] = bonus;
                    Some(st)
                });
                sim.add_stat_mod(idx, PARAMITA_BUFF, 540 + SKILL_START, true, ATK, true, f, None);
                sim.set_var(idx, "apply_a1", 1.0);
                sim.queue_char_task(idx, Box::new(move |sim| a1(sim, idx)), 540 + SKILL_START);
                let drain = 0.30 * sim.chars[idx].hp_ratio * sim.char_max_hp(idx);
                sim.drain_hp(idx, "Paramita Papilio", drain);
                let mut ai = AttackInfo::new(idx, "Paramita (0 dmg)", tag::NONE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, SKILL_START, SKILL_START, Vec::new());
                sim.set_cd_with_delay(idx, Action::Skill, 960, 14);
                let mut fr = init_abil_slice(52);
                fr[ATTACK] = 29;
                fr[BURST] = 28;
                fr[DASH] = 37;
                fr[JUMP] = 37;
                Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill))
            }
            Action::Burst => {
                let low = sim.chars[idx].hp_ratio <= 0.5;
                let talent = char_talent(sim, idx, 2);
                let (abil, mult, regen) = if low {
                    ("Spirit Soother (Low HP)", T::BURSTLOW[talent], T::REGENLOW[talent])
                } else {
                    ("Spirit Soother", T::BURST[talent], T::REGEN[talent])
                };
                let heal_src = sim.char_max_hp(idx) * regen;
                let heal_bonus = sim.stat(idx, HEAL);
                let heal_count = Rc::new(Cell::new(0));
                let heal_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _: &AttackCB| {
                    if heal_count.get() >= 5 {
                        return;
                    }
                    heal_count.set(heal_count.get() + 1);
                    sim.heal(idx, idx, abil, heal_src, heal_bonus);
                }));
                let mut cbs = Vec::new();
                if sim.chars[idx].cons >= 2 {
                    cbs.push(apply_bb_cb(idx));
                }
                cbs.push(heal_cb);
                let mut ai = AttackInfo::new(idx, abil, tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 50.0;
                ai.mult = mult;
                let ap = sim.pat_circle_on_player(None, 6.0);
                sim.queue_attack(ai, ap, 0, BURST_HITMARK, cbs);
                sim.consume_energy(idx, 68);
                sim.set_cd_with_delay(idx, Action::Burst, 900, 62);
                let mut fr = init_abil_slice(98);
                fr[ATTACK] = 97;
                fr[SKILL] = 97;
                fr[SWAP] = 95;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                let key = if sim.mod_active(idx, PARAMITA_BUFF) { "hutao#burst" } else { "hutao" };
                sim.plunge(idx, key, action, params, |_, _| {})
            }
            other => make_ability(other),
        }
    }
}
