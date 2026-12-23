use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::{Event, EV_CHARACTER_SWAP};
use axis_core::geometry::Point;
use axis_core::sim::*;
use axis_core::stellar::{RADIANCE_SWIRL_KEY, STELLAR_SWIRL_ENABLE_KEY};
use axis_data::talents::vesna as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct VesnaKit;

const SKILL_KEY: &str = "vesna-skill";
const PARTICLE_ICD_KEY: &str = "vesna-particle-icd";
const A4_KEY: &str = "vesna-a4";
const C1_KEY: &str = "vesna-c1";
const C1_FINAL_BLADE_KEY: &str = "vesna-c1-final-blade";
const SPIRIT3_DOT: &str = "Windborne Blade Lv. 3 Spirit Blade";
const SPIRIT3_FINAL: &str = "Windborne Blade Lv. 3 Spirit Blade Final";
const C2_KEY: &str = "vesna-c2";
const C6_KEY: &str = "vesna-c6";
const STELLAR_BONUS_KEY: &str = "vesna-ssw-bonus";
const STELLAR_BONUS_REACTION_KEY: &str = "vesna-ssw-bonus-reaction";
const STELLAR_SWIRL_TEXT: &str = " (Stellar Swirl)";

const SKILL_HITMARK: i32 = 29;
const SKILL_MAX_LVL: i32 = 3;
const ESSENCE_PER_STACK: i32 = 6;
const MAX_SWORD_ESSENCE: i32 = 3 * ESSENCE_PER_STACK;
const SKILL_SPIRIT2_HITMARK: i32 = 17 + 30;
const SKILL_SPIRIT3_FINAL_HITMARK: i32 = 24 + 9 + 8 + 9 + 20;
const BURST_HITMARK: i32 = 132;
const C6_TRANSPOSE_HITMARK: i32 = 30;
const C6_SPIRIT_BLADE_HITMARK: i32 = 45;
const C6_PINION_HITMARK: i32 = 40;

const ATTACK_HITMARKS: [&[i32]; 6] = [&[13], &[19], &[10, 21], &[21], &[20], &[29]];
// Measured from input, including flight. N6 keeps its previous, unverified
// timing. See examples/validation/stellar-windows.md for N1-N5 and charges.
const PINION_HITMARKS: [&[i32]; 6] = [&[13 + 43], &[19 + 41], &[10 + 41, 21 + 41], &[21 + 39], &[20 + 36], &[30]];
const CHARGE_HITMARK: i32 = 31;
const CHARGE_PINION_HITMARK: i32 = CHARGE_HITMARK + 48;
const ATTACK_HITLAG: [&[f64]; 6] = [&[0.05], &[0.05], &[0.03, 0.03], &[0.02], &[0.03], &[0.08]];
const ATTACK_DEF_HALT: [&[bool]; 6] = [&[true], &[true], &[true, true], &[true], &[true], &[true]];
const ATTACK_HITBOXES: [&[f64]; 6] = [&[1.7], &[2.0], &[1.0, 1.5], &[1.7], &[1.7], &[1.7]];
const ATTACK_OFFSETS: [f64; 6] = [1.8, 0.8, 0.5, 1.8, 1.8, 1.8];
const ATTACK_FAN_ANGLES: [f64; 6] = [360.0, 180.0, 360.0, 360.0, 360.0, 360.0];
const ATTACK_STACKS_PER_HIT: [i32; 6] = [1, 1, 1, 1, 1, 3];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(13, 25);
    t[0][ATTACK] = 14;
    t[0][CHARGE] = 21;
    t[1] = init_normal_cancel_slice(19, 39);
    t[1][ATTACK] = 33;
    t[1][CHARGE] = 33;
    t[2] = init_normal_cancel_slice(21, 30);
    t[2][ATTACK] = 24;
    t[2][CHARGE] = 23;
    t[3] = init_normal_cancel_slice(21, 38);
    t[3][ATTACK] = 31;
    t[3][CHARGE] = 30;
    t[4] = init_normal_cancel_slice(20, 42);
    t[4][ATTACK] = 40;
    t[4][CHARGE] = 38;
    t[5] = init_normal_cancel_slice(29, 50);
    t[5][WALK] = 49;
    t
};
// P12 N1 -> CA takes 40 frames on hit: 15 + 7 hitlag + 31 - 13.
// Keep the uninfused animation and its cancels separate.
const INFUSED_ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = ATTACK_FRAMES;
    t[0][CHARGE] = 15;
    t
};
// N3 can be interrupted between its two slashes. Keep the usual
// follow-up attack and charge timings even when a swap is requested.
const N3_CUT_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = ATTACK_FRAMES;
    t[2][SWAP] = ATTACK_HITMARKS[2][0];
    t
};
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(59);
    t[ATTACK] = 56;
    t[SKILL] = 31;
    t[BURST] = 31;
    t[DASH] = 31;
    t[JUMP] = 31;
    t[SWAP] = 31;
    t
};
const INFUSED_CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = CHARGE_FRAMES;
    t[ATTACK] = 50; // CA -> N1: 50 + 6 hitlag + 13 - 31 = 38
    t
};
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(32);
    t[ATTACK] = 26;
    t[SKILL] = 27;
    t[BURST] = 29;
    t[DASH] = 28;
    t[JUMP] = 27;
    t[WALK] = 32;
    t[SWAP] = 26;
    t
};
const SPECIAL_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[1] = init_abil_slice(27);
    t[1][ATTACK] = 24; // N1 lands 28f after Windborne Blade Lv. 1.
    t[1][SKILL] = 25;
    t[1][BURST] = 25;
    t[1][DASH] = 25;
    t[1][JUMP] = 24;
    t[1][WALK] = 24;
    t[1][SWAP] = 9;
    t[2] = init_abil_slice(49);
    t[2][ATTACK] = 42; // N1 lands 8f after the delayed Spirit Blade.
    t[2][SKILL] = 39;
    t[2][BURST] = 40;
    t[2][DASH] = 40;
    t[2][JUMP] = 42;
    t[2][WALK] = 41;
    t[2][SWAP] = 17;
    t[3] = init_abil_slice(76);
    t[3][ATTACK] = 70;
    t[3][SKILL] = 69;
    t[3][BURST] = 70;
    t[3][DASH] = 70;
    t[3][JUMP] = 70;
    t[3][WALK] = 70;
    t[3][SWAP] = 70;
    t
};
const SKILL_WINDBORNE_HITMARKS: [i32; 3] = [0, 9, 17];
const SKILL_SPIRIT3_DOT_HITMARKS: [i32; 4] = [24, 33, 41, 50];
const SPECIAL_CAN_QUEUE_AFTER: [i32; 4] = [5000, 9, 17, 50];
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(128);
    t[ATTACK] = 125;
    t[SKILL] = 125;
    t[DASH] = 126;
    t[WALK] = 112;
    t[SWAP] = 126;
    t
};
const C6_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(60);

fn essence(sim: &Sim, idx: usize) -> i32 {
    sim.ivar(idx, "vesna-sword-essence")
}

fn add_sword_essence(sim: &mut Sim, idx: usize, stacks: i32) {
    let mut v = essence(sim, idx) + stacks;
    if v > MAX_SWORD_ESSENCE {
        v = MAX_SWORD_ESSENCE;
    }
    sim.set_var(idx, "vesna-sword-essence", v as f64);
    if sim.debug {
        let e = sim.log_new("character", idx as i32, format!("Gained Sword Essence (current: {v})"));
        sim.log_w(e, "essence", v);
    }
}

// A1 stacks live in kit vars as a ring of 6 frame stamps:
// `vesna-a1-w` is the write cursor, `vesna-a1-n` the element count.
fn a1_push(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let w = sim.ivar(idx, "vesna-a1-w");
    sim.set_var(idx, &format!("vesna-a1-{w}"), sim.chars[idx].time_passed as f64);
    sim.set_var(idx, "vesna-a1-w", ((w + 1) % 6) as f64);
    let n = (sim.ivar(idx, "vesna-a1-n") + 1).min(6);
    sim.set_var(idx, "vesna-a1-n", n as f64);
    if sim.debug {
        let count = a1_stack_count(sim, idx);
        let e = sim.log_new("character", idx as i32, "vesna a1 stack added");
        sim.log_w(e, "stack count", count);
    }
}

fn a1_stack_count(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].ascension < 1 {
        return 0;
    }
    let w = sim.ivar(idx, "vesna-a1-w");
    let n = sim.ivar(idx, "vesna-a1-n");
    let now = sim.chars[idx].time_passed;
    let mut count = 0;
    for i in 0..n {
        let slot = (w + 6 - n + i) % 6;
        let src = sim.ivar(idx, &format!("vesna-a1-{slot}"));
        if now <= src + 20 * 60 {
            count += 1;
        }
    }
    count
}

fn a1_mult(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 {
        return 1.0;
    }
    1.0 + 0.1 * a1_stack_count(sim, idx) as f64
}

fn c1_use_skill_stack(sim: &Sim, idx: usize) -> bool {
    if sim.chars[idx].cons < 1 {
        return true;
    }
    if sim.ivar(idx, "vesna-skills-max-lvl-used") != 0 {
        return true;
    }
    if sim.ivar(idx, "vesna-skill-lvl") != SKILL_MAX_LVL {
        return true;
    }
    false
}

fn is_radiance_ssw(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, RADIANCE_SWIRL_KEY)
}

fn make_stellar(ai: &mut AttackInfo) {
    ai.abil.push_str(STELLAR_SWIRL_TEXT);
    ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
    ai.ignore_def_percent = 1.0;
    ai.durability = 0.0;
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 150, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("vesna", 1.0, Element::Anemo, delay);
    }))
}

fn skill_stacks_cb(idx: usize, stacks: i32) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        add_sword_essence(sim, idx, stacks);
    }))
}

fn pinion_attack(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Wind Pinion", tag::ELEMENTAL_ART, Element::Anemo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::VESNA_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLPINION[talent];
    let e = sim.primary_target();
    let ap = sim.pat_circle_on_enemy(e, 2.0);
    sim.queue_attack(ai, ap, delay, delay, vec![particle_cb(idx)]);
}

fn skill_special(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let lvl = sim.ivar(idx, "vesna-skill-lvl").min(SKILL_MAX_LVL);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, &format!("Windborne Blade Lv. {lvl}"), tag::ELEMENTAL_ART, Element::Anemo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::VESNA_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLSPECIAL[lvl as usize][talent];

    let ap = sim.pat_circle_fan_on_player(None, 5.0, 60.0);

    // this buff is added before the hits land
    a1_push(sim, idx);

    let frames = SPECIAL_FRAMES[lvl as usize];
    let can_queue_after = SPECIAL_CAN_QUEUE_AFTER[lvl as usize];
    match lvl {
        1 => {
            let hitmark = SKILL_WINDBORNE_HITMARKS[lvl as usize];
            sim.queue_attack(ai, ap, hitmark, hitmark, vec![particle_cb(idx)]);
        }
        2 => {
            let hitmark = SKILL_WINDBORNE_HITMARKS[lvl as usize];
            sim.queue_attack(ai, ap, hitmark, hitmark, vec![particle_cb(idx)]);
            // level 2
            sim.queue_char_task(
                idx,
                Box::new(move |sim| {
                    let talent = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Windborne Blade Lv. {lvl} Spirit Blade"),
                        tag::ELEMENTAL_ART,
                        Element::Anemo,
                    );
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::VESNA_SKILL;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLSPIRIT2[talent] * a1_mult(sim, idx);
                    if is_radiance_ssw(sim, idx) {
                        make_stellar(&mut ai);
                    }
                    let ap = sim.pat_circle_fan_on_player(None, 5.0, 60.0);
                    sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
                }),
                SKILL_SPIRIT2_HITMARK,
            );
        }
        _ => {
            let ap_dot = ap.clone();
            for hitmark in SKILL_SPIRIT3_DOT_HITMARKS {
                let ap = ap_dot.clone();
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        // level 3
                        let talent = char_talent(sim, idx, 1);
                        let mut ai = AttackInfo::new(
                            idx,
                            SPIRIT3_DOT,
                            tag::ELEMENTAL_ART,
                            Element::Anemo,
                        );
                        ai.icd_tag = icd_tag::ELEMENTAL_ART;
                        ai.icd_group = icd_group::VESNA_SKILL;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::SKILLSPIRIT3DOT[talent] * a1_mult(sim, idx);
                        if is_radiance_ssw(sim, idx) {
                            make_stellar(&mut ai);
                        }
                        sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
                    }),
                    hitmark,
                );
            }

            let ap = ap_dot.clone();
            sim.queue_char_task(
                idx,
                Box::new(move |sim| {
                    let talent = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(
                        idx,
                        SPIRIT3_FINAL,
                        tag::ELEMENTAL_ART,
                        Element::Anemo,
                    );
                    ai.icd_tag = icd_tag::ELEMENTAL_ART;
                    ai.icd_group = icd_group::VESNA_SKILL;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLSPIRIT3FINAL[talent] * a1_mult(sim, idx);
                    if is_radiance_ssw(sim, idx) {
                        make_stellar(&mut ai);
                    }
                    sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
                }),
                SKILL_SPIRIT3_FINAL_HITMARK,
            );

            if sim.chars[idx].cons >= 6 {
                sim.add_status(idx, C6_KEY, 5 * 60, true);
            }
        }
    }

    // Go defer in skillSpecial
    if c1_use_skill_stack(sim, idx) {
        let v = essence(sim, idx) - ESSENCE_PER_STACK;
        sim.set_var(idx, "vesna-sword-essence", v as f64);
    }
    if lvl == SKILL_MAX_LVL {
        let v = sim.ivar(idx, "vesna-skills-max-lvl-used") + 1;
        sim.set_var(idx, "vesna-skills-max-lvl-used", v as f64);
    } else {
        let v = sim.ivar(idx, "vesna-skill-lvl") + 1;
        sim.set_var(idx, "vesna-skill-lvl", v as f64);
    }
    let extra = if sim.chars[idx].cons >= 1 { 1 } else { 0 };
    if sim.ivar(idx, "vesna-skills-max-lvl-used") >= 3 + extra {
        // Exhaust the stance immediately, but keep C1 on the five pending
        // Spirit Blade hits of the fourth cast, including the last frame.
        if sim.chars[idx].cons >= 1 {
            sim.add_status(idx, C1_FINAL_BLADE_KEY, SKILL_SPIRIT3_FINAL_HITMARK + 1, true);
        }
        sim.delete_mod(idx, SKILL_KEY);
    }

    Ok(ActionInfo::abil(frames, can_queue_after, AnimState::Skill))
}

fn c6_attack(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let mut ai = AttackInfo::new(idx, "Windborne Blade: Transpose (C6)", tag::ELEMENTAL_ART, Element::Anemo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::VESNA_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 1.5;
    let ap = sim.pat_circle_fan_on_player(None, 5.0, 60.0);
    sim.queue_attack(ai, ap.clone(), C6_TRANSPOSE_HITMARK, C6_TRANSPOSE_HITMARK, vec![particle_cb(idx)]);

    let mut ai = AttackInfo::new(idx, "Windborne Blade: Transpose Spirit Blade (C6)", tag::ELEMENTAL_ART, Element::Anemo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::VESNA_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 2.0 * a1_mult(sim, idx);
    if is_radiance_ssw(sim, idx) {
        make_stellar(&mut ai);
    }
    sim.queue_attack(
        ai,
        ap,
        C6_SPIRIT_BLADE_HITMARK,
        C6_SPIRIT_BLADE_HITMARK,
        vec![particle_cb(idx), skill_stacks_cb(idx, 3)],
    );

    if sim.mod_active(idx, SKILL_KEY) {
        pinion_attack(sim, idx, C6_PINION_HITMARK);
    }

    sim.delete_mod(idx, C6_KEY);

    Ok(ActionInfo::abil(C6_FRAMES, C6_FRAMES[DASH], AnimState::Skill))
}

impl CharacterKit for VesnaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // skillInit
        sim.subscribe(EV_CHARACTER_SWAP, "vesna-skill-exit", move |sim, ev| {
            let prev = match ev {
                Event::CharacterSwap { prev, .. } => *prev,
                _ => return,
            };
            if prev != idx {
                return;
            }
            if !sim.mod_active(idx, SKILL_KEY) {
                return;
            }
            sim.delete_mod(idx, SKILL_KEY);
        });

        // a1Init
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_CHARACTER_SWAP, "vesna-a1-exit", move |sim, ev| {
                let prev = match ev {
                    Event::CharacterSwap { prev, .. } => *prev,
                    _ => return,
                };
                if prev != idx {
                    return;
                }
                sim.set_var(idx, "vesna-a1-n", 0.0);
                if sim.debug {
                    let count = a1_stack_count(sim, idx);
                    let e = sim.log_new("character", idx as i32, "vesna a1 stacks cleared");
                    sim.log_w(e, "stack count", count);
                }
            });
        }

        // a4Init
        if sim.chars[idx].ascension >= 4 {
            let mut cryo_or_anemo = 0;
            let mut other = 0;
            for c in &sim.chars {
                match c.element {
                    Element::Cryo | Element::Anemo => cryo_or_anemo += 1,
                    _ => other += 1,
                }
            }
            sim.add_stat_mod(
                idx,
                A4_KEY,
                -1,
                false,
                NO_STAT,
                false,
                Box::new(move |sim, ci| {
                    if !is_radiance_ssw(sim, ci) {
                        return None;
                    }
                    let mult = if sim.chars[ci].cons >= 4 { 3.0 } else { 1.0 };
                    let mut m = new_stats();
                    m[ATKP] = 0.06 * cryo_or_anemo as f64 * mult;
                    m[EM] = 25.0 * other as f64 * mult;
                    Some(m)
                }),
                None,
            );
        }

        // stellarInit
        sim.set_custom(STELLAR_SWIRL_ENABLE_KEY, 1.0);
        sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if ae.info.attack_tag != tag::DIRECT_STELLAR_SWIRL {
                return;
            }
            let val = ae.info.trace_base_stat(sim.tracing, idx, "atk", total_atk(sim, idx), 100.0, 0.007, 0.14);
            let bonus = (val / 100.0 * 0.007).min(0.14);
            if sim.debug {
                let e = sim.log_new("character", idx as i32, "vesna adding stellar swirl base damage");
                sim.log_w(e, "bonus", bonus);
            }
            ae.info.base_dmg_bonus += bonus;
            if sim.tracing {
                ae.info.trace_base_mods[idx] += bonus;
            }
        });
        sim.subscribe_special_contrib(STELLAR_BONUS_REACTION_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                return;
            }
            let val = ae.info.trace_base_stat(sim.tracing, idx, "atk", total_atk(sim, idx), 100.0, 0.007, 0.14);
            let bonus = (val / 100.0 * 0.007).min(0.14);
            if sim.debug {
                let e = sim.log_new("character", idx as i32, "vesna adding stellar swirl base damage");
                sim.log_w(e, "bonus", bonus);
            }
            ae.info.base_dmg_bonus += bonus;
            if sim.tracing {
                ae.info.trace_base_mods[idx] += bonus;
            }
        });

        // c1Init
        if sim.chars[idx].cons >= 1 {
            sim.add_react_bonus_mod(
                idx,
                C1_KEY,
                -1,
                false,
                Box::new(move |sim, _ci, ai: &AttackInfo| {
                    match ai.attack_tag {
                        t if t == tag::DIRECT_STELLAR_SWIRL || t == tag::REACTION_STELLAR_SWIRL => {}
                        _ => return 0.0,
                    }
                    let finishing = ai.attack_tag == tag::DIRECT_STELLAR_SWIRL
                        && sim.mod_active(idx, C1_FINAL_BLADE_KEY)
                        && matches!(ai.abil.strip_suffix(STELLAR_SWIRL_TEXT), Some(SPIRIT3_DOT | SPIRIT3_FINAL));
                    if !sim.mod_active(idx, SKILL_KEY) && !finishing {
                        return 0.0;
                    }
                    0.2
                }),
            );
        }

        // c2Init
        if sim.chars[idx].cons >= 2 && sim.chars[idx].ascension >= 1 {
            sim.add_stat_mod(
                idx,
                C2_KEY,
                -1,
                false,
                ATKP,
                false,
                Box::new(move |sim, ci| {
                    if a1_stack_count(sim, ci) < 6 {
                        return None;
                    }
                    let mut m = new_stats();
                    m[ATKP] = 0.4;
                    Some(m)
                }),
                None,
            );
        }

        // c6Init
        if sim.chars[idx].cons >= 6 {
            sim.subscribe_apply_attack("vesna-c6-direct", move |_sim, _enemy, ae: &mut AttackEvent| {
                if ae.info.attack_tag != tag::DIRECT_STELLAR_SWIRL {
                    return;
                }
                if ae.info.actor_index != idx {
                    return;
                }
                ae.info.elevation += 0.2;
            });
            sim.subscribe_special_contrib("vesna-c6-reaction", move |_sim, _enemy, ae: &mut AttackEvent| {
                if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                    return;
                }
                if ae.info.actor_index != idx {
                    return;
                }
                ae.info.elevation += 0.2;
            });
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }
    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill && sim.mod_active(idx, C6_KEY) {
            return Some((true, Failure::NoFailure));
        }
        if sim.mod_active(idx, SKILL_KEY) && action == Action::Skill {
            if c1_use_skill_stack(sim, idx) && essence(sim, idx) < ESSENCE_PER_STACK {
                return Some((false, Failure::SkillCD));
            }
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "sword-essence" => {
                if sim.mod_active(idx, SKILL_KEY) {
                    Some(Ok((essence(sim, idx) / ESSENCE_PER_STACK) as f64))
                } else {
                    Some(Ok(0.0))
                }
            }
            "sword-essence-parts" => {
                if sim.mod_active(idx, SKILL_KEY) {
                    Some(Ok(essence(sim, idx) as f64))
                } else {
                    Some(Ok(0.0))
                }
            }
            _ => None,
        }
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
                if sim.mod_active(idx, C6_KEY) {
                    return c6_attack(sim, idx);
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let skill_active = sim.mod_active(idx, SKILL_KEY);
                let cut = nc == 2 && params.get("cut") == Some(&1);
                let marks = if cut { &ATTACK_HITMARKS[nc][..1] } else { ATTACK_HITMARKS[nc] };
                for (i, &hitmark) in marks.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let mut cbs = Vec::new();
                    if skill_active {
                        ai.element = Element::Anemo;
                        ai.ignore_infusion = true;
                        cbs.push(skill_stacks_cb(idx, ATTACK_STACKS_PER_HIT[nc]));
                    }
                    let off = Point::new(0.0, ATTACK_OFFSETS[nc]);
                    let ap = if nc == 2 {
                        sim.pat_box_on_player(Some(off), ATTACK_HITBOXES[nc][0], ATTACK_HITBOXES[nc][1])
                    } else {
                        sim.pat_circle_fan_on_player(Some(off), ATTACK_HITBOXES[nc][0], ATTACK_FAN_ANGLES[nc])
                    };
                    sim.queue_attack(ai, ap, hitmark, hitmark, cbs);
                }
                if skill_active {
                    // A missed slash can still launch a pinion. An interrupted slash cannot.
                    for &delay in &PINION_HITMARKS[nc][..marks.len()] {
                        pinion_attack(sim, idx, delay);
                    }
                }
                let table = if cut { &N3_CUT_FRAMES } else if skill_active { &INFUSED_ATTACK_FRAMES } else { &ATTACK_FRAMES };
                let info = normal_attack_info(sim, idx, table, nc, *marks.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.hitlag_halt_frames = 0.03 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.mult = T::CHARGE[talent];
                let mut cbs = Vec::new();
                if sim.mod_active(idx, SKILL_KEY) {
                    ai.element = Element::Anemo;
                    ai.ignore_infusion = true;
                    cbs.push(skill_stacks_cb(idx, 2));
                }
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.1)), 2.8, 4.8);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, cbs);
                let frames = if sim.mod_active(idx, SKILL_KEY) {
                    // Separate hits share the usual skill ICD and particle cooldown.
                    for _ in 0..2 {
                        pinion_attack(sim, idx, CHARGE_PINION_HITMARK);
                    }
                    INFUSED_CHARGE_FRAMES
                } else {
                    CHARGE_FRAMES
                };
                Ok(ActionInfo::abil(frames, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.mod_active(idx, C6_KEY) {
                    return c6_attack(sim, idx);
                }
                if sim.mod_active(idx, SKILL_KEY) {
                    return skill_special(sim, idx);
                }
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "The Art of Victory", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);

                sim.add_status(idx, SKILL_KEY, 15 * 60 + SKILL_HITMARK, true);
                sim.set_cd_with_delay(idx, Action::Skill, 18 * 60, SKILL_HITMARK);

                sim.set_var(idx, "vesna-skills-max-lvl-used", 0.0);
                sim.set_var(idx, "vesna-skill-lvl", 1.0);
                sim.set_var(idx, "vesna-sword-essence", 0.0);
                add_sword_essence(sim, idx, 2 * ESSENCE_PER_STACK);

                // a1OnSkill
                if sim.chars[idx].ascension >= 1 {
                    sim.set_var(idx, "vesna-a1-n", 0.0);
                    if sim.debug {
                        let count = a1_stack_count(sim, idx);
                        let e = sim.log_new("character", idx as i32, "vesna a1 stacks cleared");
                        sim.log_w(e, "stack count", count);
                    }
                }
                // c2OnSkill (must run after a1OnSkill)
                if sim.chars[idx].cons >= 2 && sim.chars[idx].ascension >= 1 {
                    for _ in 0..6 {
                        a1_push(sim, idx);
                    }
                }

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 7);

                a1_push(sim, idx);

                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        add_sword_essence(sim, idx, ESSENCE_PER_STACK);
                    }),
                    98,
                );

                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 2);
                        let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Anemo);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Default;
                        ai.durability = 25.0;
                        ai.mult = T::BURST[talent] * a1_mult(sim, idx);
                        if is_radiance_ssw(sim, idx) {
                            make_stellar(&mut ai);
                        }
                        let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 5.0)), 7.0);
                        sim.queue_attack(ai, ap, 0, 0, Vec::new());
                    }),
                    BURST_HITMARK,
                );

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[WALK], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
