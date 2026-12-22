use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::keqing as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KeqingKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(10, 19);
    t[0][ATTACK] = 15;
    t[1] = init_normal_cancel_slice(10, 24);
    t[1][ATTACK] = 16;
    t[2] = init_normal_cancel_slice(14, 36);
    t[2][ATTACK] = 27;
    t[3] = init_normal_cancel_slice(21, 58);
    t[3][ATTACK] = 31;
    t[4] = init_normal_cancel_slice(22, 66);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[10], &[10], &[14], &[11, 21], &[22]];
const ATTACK_HITLAG_HALT: [&[f64]; 5] = [&[0.03], &[0.03], &[0.06], &[0.0, 0.03], &[0.0]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[true], &[false, true], &[false]];
const ATTACK_RADIUS: [f64; 5] = [1.5, 1.5, 1.8, 1.5, 0.8];
const ATTACK_OFFSETS: [f64; 5] = [0.0, 0.5, 1.0, 0.6, 0.0];

const CHARGE_HITMARKS: [i32; 2] = [21, 24];
const CHARGE_RADIUS: [f64; 2] = [2.2, 2.3];
const CHARGE_OFFSETS: [f64; 2] = [1.5, 1.8];

const SKILL_HITMARK: i32 = 25;
const SKILL_RECAST_HITMARK: i32 = 16;
const STILETTO_KEY: &str = "keqingstiletto";
const PARTICLE_ICD_KEY: &str = "keqing-particle-icd";
const C2_ICD_KEY: &str = "keqing-c2-icd";
const BURST_HITMARK: i32 = 56;

fn c2_cb(idx: usize) -> Vec<AttackCallback> {
    if !true {
        return Vec::new();
    }
    vec![Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.chars[idx].cons < 2 || sim.active != idx {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if e >= sim.enemies.len() || !sim.enemies[e].has_aura(Element::Electro) {
            return;
        }
        if sim.mod_active(idx, C2_ICD_KEY) {
            return;
        }
        if sim.rng.float64() < 0.5 {
            sim.add_status(idx, C2_ICD_KEY, 300, true);
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("keqing-c2", 1.0, Element::Electro, delay);
        }
    }))]
}

fn c6(sim: &mut Sim, idx: usize, src: &str) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    let f: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[ELECTRO_P] = 0.06;
        Some(st)
    });
    sim.add_stat_mod(idx, &format!("keqing-c6-{src}"), 480, true, ELECTRO_P, false, f, None);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 36, true);
        let count = if sim.rng.float64() < 0.5 { 3.0 } else { 2.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("keqing", count, Element::Electro, delay);
    }))
}

impl CharacterKit for KeqingKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 4 {
            let events = [EV_OVERLOAD, EV_ELECTROCHARGED, EV_SUPERCONDUCT, EV_QUICKEN];
            for ev in events {
                sim.subscribe(ev, &format!("keqing-c4-{ev}-{idx}"), move |sim, e| {
                    let actor = match e {
                        Event::Overload { actor, .. }
                        | Event::ElectroCharged { actor, .. }
                        | Event::Superconduct { actor, .. } => *actor,
                        _ => return,
                    };
                    if actor != idx {
                        return;
                    }
                    let f: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[ATKP] = 0.25;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "keqing-c4", 600, true, ATKP, false, f, None);
                });
            }
        }
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, _idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.core_status_active(STILETTO_KEY) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn action_stam(&self, _sim: &Sim, _idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge {
            return Some(25.0);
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
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                let cbs = if sim.chars[idx].cons >= 2 { c2_cb(idx) } else { Vec::new() };
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 0 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 1.5, 2.2)
                    } else if nc == 4 {
                        sim.pat_circle_player_to_primary(ATTACK_RADIUS[nc])
                    } else {
                        sim.pat_circle_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), ATTACK_RADIUS[nc])
                    };
                    let cbs_c = cbs.clone();
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, cbs_c)), hm);
                }
                c6(sim, idx, "attack");
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let cbs = if sim.chars[idx].cons >= 2 { c2_cb(idx) } else { Vec::new() };
                for i in 0..2 {
                    let mut ai = AttackInfo::new(idx, &format!("Charge {i}"), tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CHARGE[i][talent];
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, CHARGE_OFFSETS[i])), CHARGE_RADIUS[i]);
                    sim.queue_attack(ai, ap, CHARGE_HITMARKS[i], CHARGE_HITMARKS[i], cbs.clone());
                }
                if sim.core_status_active(STILETTO_KEY) {
                    sim.delete_core_status(STILETTO_KEY);
                    let skill_t = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(idx, "Thunderclap Slash", tag::ELEMENTAL_ART, Element::Electro);
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 50.0;
                    ai.mult = T::SKILLCA[skill_t];
                    let ap = sim.pat_circle_on_player(None, 2.5);
                    for i in 0..2 {
                        sim.queue_attack(ai.clone(), ap.clone(), CHARGE_HITMARKS[i], CHARGE_HITMARKS[i], vec![particle_cb(idx)]);
                    }
                }
                c6(sim, idx, "charge");
                let mut fr = init_abil_slice(36);
                fr[SKILL] = 35;
                fr[BURST] = 35;
                fr[DASH] = 24;
                fr[JUMP] = 24;
                fr[SWAP] = 24;
                Ok(ActionInfo::abil(fr, 24, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                if sim.core_status_active(STILETTO_KEY) {
                    if sim.chars[idx].cons >= 1 {
                        let mut c1 = AttackInfo::new(idx, "Stellar Restoration (C1)", tag::ELEMENTAL_ART_HOLD, Element::Electro);
                        c1.icd_tag = icd_tag::ELEMENTAL_ART;
                        c1.icd_group = icd_group::DEFAULT;
                        c1.strike_type = StrikeType::Default;
                        c1.durability = 25.0;
                        c1.mult = 0.5;
                        let ap1 = sim.pat_circle_on_player(None, 2.0);
                        let ap2 = sim.pat_circle_player_to_primary(2.0);
                        sim.queue_attack(c1.clone(), ap1, 3, 3, Vec::new());
                        sim.queue_attack(c1, ap2, SKILL_RECAST_HITMARK, SKILL_RECAST_HITMARK, Vec::new());
                    }
                    let mut ai = AttackInfo::new(idx, "Stellar Restoration (Slashing)", tag::ELEMENTAL_ART, Element::Electro);
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 50.0;
                    ai.mult = T::SKILLPRESS[talent];
                    ai.hitlag_halt_frames = 0.09 * 60.0;
                    ai.hitlag_factor = 0.01;
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.0);
                    sim.queue_attack(ai, ap, SKILL_RECAST_HITMARK, SKILL_RECAST_HITMARK, vec![particle_cb(idx)]);
                    if sim.chars[idx].ascension >= 1 {
                        let dur = 320;
                        sim.add_status(idx, "keqinginfuse", dur, true);
                        sim.set_weapon_infusion(
                            idx,
                            "keqing-a1",
                            Element::Electro,
                            vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
                            dur,
                            false,
                        );
                    }
                    sim.delete_core_status(STILETTO_KEY);
                    let mut fr = init_abil_slice(43);
                    fr[ATTACK] = 42;
                    fr[DASH] = SKILL_RECAST_HITMARK;
                    fr[JUMP] = SKILL_RECAST_HITMARK;
                    fr[SWAP] = 42;
                    Ok(ActionInfo::abil(fr, SKILL_RECAST_HITMARK, AnimState::Skill))
                } else {
                    let mut ai = AttackInfo::new(idx, "Stellar Restoration", tag::ELEMENTAL_ART, Element::Electro);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::SKILL[talent];
                    let ap = sim.pat_circle_player_to_primary(1.6);
                    sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                    c6(sim, idx, "skill");
                    sim.add_core_status(STILETTO_KEY, 320);
                    sim.set_cd_with_delay(idx, Action::Skill, 450, 20);
                    let mut fr = init_abil_slice(37);
                    fr[ATTACK] = 36;
                    fr[SKILL] = 35;
                    fr[DASH] = 21;
                    fr[JUMP] = 21;
                    fr[SWAP] = 28;
                    Ok(ActionInfo::abil(fr, 21, AnimState::Skill))
                }
            }
            Action::Burst => {
                if sim.chars[idx].ascension >= 4 {
                    let f: StatFn = Box::new(|_, _| {
                        let mut st = new_stats();
                        st[CR] = 0.15;
                        st[ER] = 0.15;
                        Some(st)
                    });
                    sim.add_stat_mod(idx, "keqing-a4", 480, true, NO_STAT, false, f, None);
                }
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Starward Sword (Initial)", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::BURSTINITIAL[talent];
                let ap = sim.pat_circle_on_player(None, 8.0);
                sim.queue_attack(ai.clone(), ap.clone(), BURST_HITMARK, BURST_HITMARK, Vec::new());
                ai.abil = "Starward Sword (Consecutive Slash)".to_string();
                ai.mult = T::BURSTDOT[talent];
                let mut i = 82;
                while i < 162 {
                    sim.queue_attack(ai.clone(), ap.clone(), i, i, Vec::new());
                    i += 11;
                }
                ai.abil = "Starward Sword (Last Attack)".to_string();
                ai.mult = T::BURSTFINAL[talent];
                sim.queue_attack(ai, ap, 197, 197, Vec::new());
                c6(sim, idx, "burst");
                sim.consume_energy(idx, 55);
                sim.set_cd_with_delay(idx, Action::Burst, 720, 52);
                let mut fr = init_abil_slice(124);
                fr[ATTACK] = 123;
                fr[SKILL] = 123;
                fr[SWAP] = 122;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
