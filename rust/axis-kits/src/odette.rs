use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::Point;
use axis_core::sim::*;
use axis_core::stellar::*;
use axis_data::talents::odette as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct OdetteKit;

const PARTICLE_ICD_KEY: &str = "odette-particle-icd";
const DANCE_DOUBLE_KEY: &str = "odette-dance-double";
const DANCE_DOUBLE_UPGRADE_KEY: &str = "odette-dance-double-upgrade";
const SKILL_RECAST_KEY: &str = "odette-skill-recast";
const STELLAR_BONUS_KEY: &str = "odette-stellar-bonus";
const STELLAR_BONUS_REACTION_KEY: &str = "odette-stellar-bonus-reaction";
const SWANS_DREAM_KEY: &str = "odette-snow-swans-dream";
const C2_KEY: &str = "odette-c2";
const C4_KEY: &str = "odette-c4";
const C4_ICD_KEY: &str = "odette-c4-icd";
const C6_KEY: &str = "odette-c6";

const STELLAR_CONDUCT_TEXT: &str = " (Stellar-Conduct)";
const STELLAR_SWIRL_TEXT: &str = " (Stellar Swirl)";

const SKILL_HITMARK: i32 = 23;
const SKILL_FIRST_TICK_DELAY: i32 = 134;
const SKILL_RECAST_FINAL_HITMARK: i32 = 11 + 9 + 8 + 34;
const SKILL_RECAST_FIRST_TICK_DELAY: i32 = 52;
const DANCE_DURATION: i32 = 1262;
const SKILL_TICK_DELAY: [i32; 2] = [112, 127];
const SKILL_RECAST_DOT_HITMARKS: [i32; 3] = [11, 11 + 9, 11 + 9 + 8];

const BURST_SUMMON_FRAME: i32 = 1;
const BURST_FIRST_TICK_DELAY: i32 = 252;
const BURST_HITMARKS: [i32; 3] = [112, 112 + 16, 112 + 16 + 12];
const BURST_FINAL_HITMARK: i32 = 112 + 16 + 12 + 4;

const A1_TICK_RATE: f64 = 59.25;

// dance double attack types: 0 = plume, 1 = wing
const DANCE_PLUME: i32 = 0;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(9, 25);
    t[0][ATTACK] = 17;
    t[0][WALK] = 19;
    t[1] = init_normal_cancel_slice(9, 23);
    t[1][ATTACK] = 19;
    t[1][CHARGE] = 21;
    t[2] = init_normal_cancel_slice(31, 69);
    t[2][ATTACK] = 54;
    t[2][WALK] = 63;
    t[3] = init_normal_cancel_slice(15, 85);
    t[3][ATTACK] = 53;
    t[3][CHARGE] = 73;
    t[4] = init_normal_cancel_slice(15, 70);
    t[4][ATTACK] = 62;
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[9], &[9], &[16, 31], &[15], &[15]];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.03], &[0.03], &[0.0, 0.03], &[0.05], &[0.0]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, false], &[false], &[true]];
const ATTACK_HITBOXES: [&[f64]; 5] = [&[2.0], &[1.6], &[1.8], &[3.3, 4.5], &[3.7]];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(83);
    t[ATTACK] = 83;
    t[SKILL] = 57;
    t[BURST] = 58;
    t[DASH] = 30;
    t[JUMP] = 30;
    t[WALK] = 82;
    t[SWAP] = 30;
    t
};
const CHARGE_HITMARK: i32 = 30;

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(42);
    t[ATTACK] = 41;
    t[SKILL] = 41;
    t[BURST] = 41;
    t[DASH] = 40;
    t[WALK] = 41;
    t[SWAP] = 40;
    t
};
const SKILL_RECAST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(76);
    t[ATTACK] = 75;
    t[BURST] = 76;
    t[DASH] = 74;
    t[JUMP] = 75;
    t[WALK] = 75;
    t[SWAP] = 74;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(126);
    t[ATTACK] = 108;
    t[SKILL] = 107;
    t[DASH] = 108;
    t[JUMP] = 109;
    t[SWAP] = 106;
    t
};

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 12 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("odette", 5.0, Element::Cryo, delay);
    }))
}

/// Go `stellarBonusKey` / `stellarBonusKey + "-reaction"` hooks: base DMG bonus for
/// every stellar hit equal to 0.7% of Odette's ATK per 100 ATK, capped at 14%.
fn stellar_base_dmg(sim: &mut Sim, idx: usize, atk: &mut AttackInfo) {
    let val = atk.trace_base_stat(sim.tracing, idx, "atk", total_atk(sim, idx), 100.0, 0.007, 0.14);
    let bonus = (val / 100.0 * 0.007).min(0.14);
    if sim.debug {
        let e = sim.log_new("character", idx as i32, "odette adding stellar base damage");
        sim.log_w(e, "bonus", bonus);
    }
    atk.base_dmg_bonus += bonus;
    if sim.tracing {
        atk.trace_base_mods[idx] += bonus;
    }
}

/// Go `getRadiance`: true when in the Radiance: Stellar Swirl state.
fn radiance_swirl(sim: &Sim, idx: usize) -> bool {
    !sim.mod_active(idx, POLESTAR_FIELD_KEY) && sim.mod_active(idx, RADIANCE_SWIRL_KEY)
}

/// Go `a4StellarGlimmerMult`.
fn a4_stellar_glimmer_mult(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 4 {
        return 1.0;
    }
    let scaling = (total_atk(sim, idx) - 1000.0).max(0.0);
    1.0 + (scaling / 100.0 * 0.015).min(0.3)
}

fn a1_max_stacks(sim: &Sim, idx: usize) -> i32 {
    4 + if sim.chars[idx].cons >= 1 { 2 } else { 0 }
}

fn c1_a1_remove(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 1 {
        1
    } else {
        2
    }
}

fn c6_a1_reduce_mod(sim: &Sim, idx: usize) -> i32 {
    if sim.chars[idx].cons < 6 {
        1
    } else {
        0
    }
}

fn a1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_react_bonus_mod(
        idx,
        "odette-a1-buff",
        -1,
        false,
        Box::new(move |sim, _ci, ai| {
            if !matches!(
                ai.attack_tag,
                tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL
            ) {
                return 0.0;
            }
            if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                return 0.0;
            }
            sim.ivar(idx, "a1_stacks_self") as f64 * 0.15
        }),
    );
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        sim.add_react_bonus_mod(
            ci,
            "odette-a1-buff",
            -1,
            false,
            Box::new(move |sim, _ci, ai| {
                if !matches!(
                    ai.attack_tag,
                    tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL
                ) {
                    return 0.0;
                }
                if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                    return 0.0;
                }
                sim.ivar(idx, "a1_stacks_others") as f64 * 0.15
            }),
        );
    }
}

fn a1_ticker(sim: &mut Sim, idx: usize, src: i32, frac: f64) {
    if sim.ivar(idx, "a1_src") != src {
        return;
    }
    if sim.ivar(idx, "a1_stacks_self") == 0 {
        return;
    }
    if sim.ivar(idx, "a1_stacks_others") == a1_max_stacks(sim, idx) {
        return;
    }
    if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
        return;
    }
    // extra bit to support the average 59.25 tick rate
    let delay_int = A1_TICK_RATE as i32;
    let m = A1_TICK_RATE - delay_int as f64;
    let frac = frac + m;
    let extra_delay_int = frac as i32;
    let new_frac = frac - extra_delay_int as f64;
    sim.queue_char_task(idx, Box::new(move |sim| a1_ticker(sim, idx, src, new_frac)), delay_int + extra_delay_int);

    if sim.active == idx {
        return;
    }
    let stacks = c1_a1_remove(sim, idx).min(sim.ivar(idx, "a1_stacks_self"));
    sim.set_var(idx, "a1_stacks_self", (sim.ivar(idx, "a1_stacks_self") - stacks * c6_a1_reduce_mod(sim, idx)) as f64);
    sim.set_var(
        idx,
        "a1_stacks_others",
        (sim.ivar(idx, "a1_stacks_others") + stacks).min(a1_max_stacks(sim, idx)) as f64,
    );
}

fn a1_on_dance_summon(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.set_var(idx, "a1_stacks_self", a1_max_stacks(sim, idx) as f64);
    sim.set_var(idx, "a1_stacks_others", 0.0);
    let src = sim.f;
    sim.set_var(idx, "a1_src", src as f64);
    a1_ticker(sim, idx, src, 0.0);
}

fn c2_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 || sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_stat_mod(
        idx,
        C2_KEY,
        -1,
        false,
        ATKP,
        false,
        Box::new(move |sim, _ci| {
            if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                return None;
            }
            let mut m = new_stats();
            m[ATKP] = sim.ivar(idx, "a1_stacks_self") as f64 * 0.07;
            Some(m)
        }),
        None,
    );
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        sim.add_stat_mod(
            ci,
            C2_KEY,
            -1,
            false,
            ATKP,
            false,
            Box::new(move |sim, _ci| {
                if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                    return None;
                }
                let mut m = new_stats();
                m[ATKP] = sim.ivar(idx, "a1_stacks_others") as f64 * 0.07;
                Some(m)
            }),
            None,
        );
    }
}

fn c2_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, DANCE_DOUBLE_KEY) || sim.ivar(idx, "c2_src") != src {
        return;
    }
    sim.queue_char_task(idx, Box::new(move |sim| c2_ticker(sim, idx, src)), 60);
    let other = if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
        Element::Electro
    } else if radiance_swirl(sim, idx) {
        Element::Anemo
    } else {
        return;
    };
    let ap = sim.pat_circle_on_player(None, 10.0);
    for e in sim.enemies_within_area(&ap) {
        sim.add_enemy_resist_mod(e, &format!("{C2_KEY}-cryo"), Element::Cryo, -0.20, 2 * 60, true);
        sim.add_enemy_resist_mod(e, &format!("{C2_KEY}-{}", other.name()), other, -0.20, 2 * 60, true);
    }
}

fn c2_on_dance_summon(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 || sim.chars[idx].ascension < 1 {
        return;
    }
    let src = sim.f;
    sim.set_var(idx, "c2_src", src as f64);
    c2_ticker(sim, idx, src);
}

fn c1_on_skill_recast(sim: &mut Sim, idx: usize, atk_tag: i32) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    let a4 = a4_stellar_glimmer_mult(sim, idx);
    let mut ai = match atk_tag {
        tag::DIRECT_STELLAR_CONDUCT => {
            let mut ai = AttackInfo::new(
                idx,
                &format!("Daybreak Finale (C1){STELLAR_CONDUCT_TEXT}"),
                tag::DIRECT_STELLAR_CONDUCT,
                Element::Cryo,
            );
            ai.mult = 3.0 * a4;
            ai
        }
        tag::DIRECT_STELLAR_SWIRL => {
            let mut ai = AttackInfo::new(
                idx,
                &format!("Daybreak Finale (C1){STELLAR_SWIRL_TEXT}"),
                tag::DIRECT_STELLAR_SWIRL,
                Element::Cryo,
            );
            ai.mult = 4.5 * a4;
            ai
        }
        _ => return,
    };
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.ignore_def_percent = 1.0;
    let ap = sim.pat_circle_on_player(None, 4.5);
    sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
}

fn c4_on_burst(sim: &mut Sim, idx: usize, buff: f64) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    let buff = buff * 0.5;
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        sim.add_react_bonus_mod(
            ci,
            SWANS_DREAM_KEY,
            20 * 60,
            true,
            Box::new(move |_sim, _ci, ai| match ai.attack_tag {
                tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => buff,
                _ => 0.0,
            }),
        );
    }
}

fn add_swans_dream_buff(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let buff = T::BURSTBUFF[talent];
    sim.add_react_bonus_mod(
        idx,
        SWANS_DREAM_KEY,
        20 * 60,
        true,
        Box::new(move |_sim, _ci, ai| match ai.attack_tag {
            tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL => buff,
            _ => 0.0,
        }),
    );
    c4_on_burst(sim, idx, buff);
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    let odette = 0.45;
    let other = 0.25;
    sim.subscribe_apply_attack(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if !matches!(ae.info.attack_tag, tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL) {
            return;
        }
        if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
            return;
        }
        if ae.info.actor_index == idx {
            if sim.ivar(idx, "a1_stacks_self") > 0 {
                ae.info.elevation += odette;
            }
            return;
        }
        if sim.ivar(idx, "a1_stacks_others") > 0 {
            ae.info.elevation += other;
        }
    });
    sim.subscribe_special_contrib(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
            return;
        }
        if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
            return;
        }
        if ae.info.actor_index == idx {
            if sim.ivar(idx, "a1_stacks_self") > 0 {
                ae.info.elevation += odette;
            }
            return;
        }
        if sim.ivar(idx, "a1_stacks_others") > 0 {
            ae.info.elevation += other;
        }
    });
}

fn c4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    sim.subscribe(EV_ENEMY_DAMAGE, C4_KEY, move |sim, ev| {
        let Event::EnemyDamage { enemy, attack_tag, .. } = ev else {
            return;
        };
        if !matches!(
            *attack_tag,
            tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL | tag::REACTION_STELLAR_SWIRL
        ) {
            return;
        }
        if sim.mod_active(idx, C4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C4_ICD_KEY, 210, true);
        let mut ai;
        if !radiance_swirl(sim, idx) {
            ai = AttackInfo::new(idx, &format!("Odette C4{STELLAR_CONDUCT_TEXT}"), tag::DIRECT_STELLAR_CONDUCT, Element::Cryo);
            ai.mult = 0.66;
        } else {
            ai = AttackInfo::new(idx, &format!("Odette C4{STELLAR_SWIRL_TEXT}"), tag::DIRECT_STELLAR_SWIRL, Element::Cryo);
            ai.mult = 0.99;
        }
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.hitlag_halt_frames = 0.04 * 60.0;
        ai.hitlag_factor = 0.01;
        ai.is_deployable = true;
        ai.ignore_def_percent = 1.0;
        let ap = sim.pat_circle_on_enemy(*enemy, 3.0);
        sim.queue_attack(ai, ap, 5, 5, Vec::new());
    });
}

fn start_dance_double(sim: &mut Sim, idx: usize, first_tick_attack: i32, first_tick_delay: i32, refresh: bool) {
    let src = sim.f;
    sim.set_var(idx, "dance_double_src", src as f64);
    sim.add_status(idx, DANCE_DOUBLE_KEY, DANCE_DURATION, false);
    sim.add_task(Box::new(move |sim| dance_double_ticker(sim, idx, src, first_tick_attack)), first_tick_delay);
    if !refresh {
        a1_on_dance_summon(sim, idx);
    }
    c2_on_dance_summon(sim, idx);
}

fn dance_double_ticker(sim: &mut Sim, idx: usize, src: i32, attack_type: i32) {
    if sim.ivar(idx, "dance_double_src") != src {
        return;
    }
    if !sim.mod_active(idx, DANCE_DOUBLE_KEY) {
        return;
    }

    let talent = char_talent(sim, idx, 1);
    let mut ai;
    let mut offset = None;
    match attack_type {
        DANCE_PLUME => {
            ai = AttackInfo::new(idx, "\"Plume\" Dance Move", tag::ELEMENTAL_ART, Element::Cryo);
            ai.mult = T::PLUME[talent];
        }
        _ => {
            ai = AttackInfo::new(idx, "\"Wing\" Dance Move", tag::ELEMENTAL_ART, Element::Cryo);
            ai.mult = T::WING[talent];
            offset = Some(Point::new(0.0, 1.0));
        }
    }
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.durability = 25.0;

    let ap = pat_circle_on_primary(sim, offset, 4.0);

    if sim.mod_active(idx, DANCE_DOUBLE_UPGRADE_KEY) {
        ai.crit_group = Some(CritGroup::new());
    }
    sim.queue_attack(ai.clone(), ap.clone(), 0, 0, Vec::new());

    let next_attack = (attack_type + 1) % 2;
    sim.set_var(idx, "dance_double_next_atk", next_attack as f64);
    // The same steps have different measured intervals across recordings.
    // Keep the default cadence unless both timings are supplied in frames.
    let plume = crate::kit::char_param(sim, idx, "plume_frames");
    let wing = crate::kit::char_param(sim, idx, "wing_frames");
    let timings = match (plume, wing) {
        (Some(p @ 1..=DANCE_DURATION), Some(w @ 1..=DANCE_DURATION)) => [p, w],
        _ => SKILL_TICK_DELAY,
    };
    let delay = timings[attack_type as usize];
    sim.add_task(Box::new(move |sim| dance_double_ticker(sim, idx, src, next_attack)), delay);

    if !sim.mod_active(idx, DANCE_DOUBLE_UPGRADE_KEY) {
        return;
    }

    let conduct = sim.mod_active(idx, POLESTAR_FIELD_KEY);
    let swirl = radiance_swirl(sim, idx);
    if !conduct && !swirl {
        return;
    }

    let mut ai_stellar = AttackInfo::new(idx, "", tag::NONE, Element::Cryo);
    ai_stellar.icd_tag = icd_tag::NONE;
    ai_stellar.icd_group = icd_group::DEFAULT;
    ai_stellar.ignore_def_percent = 1.0;
    // Both damage numbers from one dance step share a roll per target,
    // regardless of which radiance produced the second hit.
    ai_stellar.crit_group = ai.crit_group;

    let a4 = a4_stellar_glimmer_mult(sim, idx);
    let base_abil = if attack_type == DANCE_PLUME {
        let mult = if conduct { T::PLUMESSC[talent] } else { T::PLUMESSW[talent] };
        ai_stellar.mult = mult * a4;
        "\"Plume\" Dance Move"
    } else {
        let mult = if conduct { T::WINGSSC[talent] } else { T::WINGSSW[talent] };
        ai_stellar.mult = mult * a4;
        "\"Wing\" Dance Move"
    };
    if conduct {
        ai_stellar.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
        ai_stellar.abil = format!("{base_abil}{STELLAR_CONDUCT_TEXT}");
    } else {
        ai_stellar.attack_tag = tag::DIRECT_STELLAR_SWIRL;
        ai_stellar.abil = format!("{base_abil}{STELLAR_SWIRL_TEXT}");
    }
    sim.queue_attack(ai_stellar, ap, 0, 0, Vec::new());
}

fn use_special_skill(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, DANCE_DOUBLE_KEY) && sim.mod_active(idx, SKILL_RECAST_KEY)
}

fn skill_recast(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Coda at Dawn's Tolling", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ODETTE_DANCE_DUO;
    ai.icd_group = icd_group::ODETTE_DANCE_DUO;
    ai.durability = 25.0;
    ai.mult = T::CODADOT[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 0.5)), 4.2);
    for &delay in &SKILL_RECAST_DOT_HITMARKS {
        sim.queue_attack(ai.clone(), ap.clone(), delay, delay, vec![particle_cb(idx)]);
    }

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let a4 = a4_stellar_glimmer_mult(sim, idx);
            let talent = char_talent(sim, idx, 1);
            let mut ai_final = if radiance_swirl(sim, idx) {
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Coda at Dawn's Tolling{STELLAR_SWIRL_TEXT}"),
                    tag::DIRECT_STELLAR_SWIRL,
                    Element::Cryo,
                );
                ai.mult = T::CODASSW[talent] * a4;
                ai
            } else {
                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Coda at Dawn's Tolling{STELLAR_CONDUCT_TEXT}"),
                    tag::DIRECT_STELLAR_CONDUCT,
                    Element::Cryo,
                );
                ai.mult = T::CODASSC[talent] * a4;
                ai
            };
            ai_final.hitlag_halt_frames = 0.04 * 60.0;
            ai_final.hitlag_factor = 0.01;
            ai_final.ignore_def_percent = 1.0;
            let atk_tag = ai_final.attack_tag;
            let ap = sim.pat_circle_on_player(None, 4.6);
            sim.queue_attack(ai_final, ap, 0, 0, vec![particle_cb(idx)]);
            sim.add_status(idx, DANCE_DOUBLE_UPGRADE_KEY, 20 * 60, false);

            c1_on_skill_recast(sim, idx, atk_tag);
        }),
        SKILL_RECAST_FINAL_HITMARK,
    );

    // Early Coda upgrades Adagio's pending Plume in place. The character
    // queue applies the upgrade before a dance task on the same frame.
    if sim.ivar(idx, "adagio_plume_at") < sim.f + SKILL_RECAST_FINAL_HITMARK {
        // A late duet or a Burst summon restarts the sequence after Coda.
        let src = sim.f;
        sim.set_var(idx, "dance_double_src", src as f64);
        sim.add_task(
            Box::new(move |sim| dance_double_ticker(sim, idx, src, DANCE_PLUME)),
            SKILL_RECAST_FINAL_HITMARK + SKILL_RECAST_FIRST_TICK_DELAY,
        );
    }

    sim.set_cd(idx, Action::SpecialSkill, 15 * 60);
    sim.delete_mod(idx, SKILL_RECAST_KEY);
    Ok(ActionInfo::abil(SKILL_RECAST_FRAMES, SKILL_RECAST_FRAMES[SWAP], AnimState::Skill))
}

impl CharacterKit for OdetteKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // stellarInit: enable both stellar reactions and buff the party's stellar hits
        sim.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
        sim.set_custom(STELLAR_SWIRL_ENABLE_KEY, 1.0);
        sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if !matches!(ae.info.attack_tag, tag::DIRECT_STELLAR_CONDUCT | tag::DIRECT_STELLAR_SWIRL) {
                return;
            }
            stellar_base_dmg(sim, idx, &mut ae.info);
        });
        sim.subscribe_special_contrib(STELLAR_BONUS_REACTION_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
            if ae.info.attack_tag != tag::REACTION_STELLAR_SWIRL {
                return;
            }
            stellar_base_dmg(sim, idx, &mut ae.info);
        });
        a1_init(sim, idx);
        c2_init(sim, idx);
        c4_init(sim, idx);
        c6_init(sim, idx);
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("a1-stacks-self") => Some(Ok(if sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                sim.ivar(idx, "a1_stacks_self") as f64
            } else {
                0.0
            })),
            Some("a1-stacks-other") => Some(Ok(if sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                sim.ivar(idx, "a1_stacks_others") as f64
            } else {
                0.0
            })),
            _ => None,
        }
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            let charges = sim.chars[idx].cooldowns[Action::SpecialSkill.index()].charges;
            return Some(if charges > 0 {
                (true, Failure::NoFailure)
            } else {
                (false, Failure::SkillCD)
            });
        }
        None
    }

    fn charges(&self, sim: &Sim, idx: usize, action: Action) -> Option<i32> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            return Some(sim.chars[idx].cooldowns[Action::SpecialSkill.index()].charges);
        }
        None
    }

    fn cooldown(&self, sim: &Sim, idx: usize, action: Action) -> Option<i32> {
        if action == Action::Skill && use_special_skill(sim, idx) {
            let cd = &sim.chars[idx].cooldowns[Action::SpecialSkill.index()];
            return Some(if cd.queue.is_empty() { 0 } else { cd.started + cd.queue[0] - sim.f });
        }
        None
    }

    fn reset_action_cooldown(&mut self, sim: &mut Sim, idx: usize, action: Action) -> bool {
        if action == Action::Skill && use_special_skill(sim, idx) {
            sim.reset_action_cooldown(idx, Action::SpecialSkill);
            return true;
        }
        false
    }

    fn reduce_action_cooldown(&mut self, sim: &mut Sim, idx: usize, action: Action, v: i32) -> bool {
        if action == Action::Skill && use_special_skill(sim, idx) {
            sim.reduce_action_cooldown(idx, Action::SpecialSkill, v);
            return true;
        }
        false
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
                let offsets = [
                    Point::new(0.0, 1.0),
                    Point::new(0.0, 0.5),
                    Point::new(0.0, 0.4),
                    Point::new(-0.2, -0.6),
                    Point::new(0.0, 0.4),
                ];
                let mut ap = sim.pat_circle_on_player(Some(offsets[n]), ATTACK_HITBOXES[n][0]);
                if n == 3 {
                    ap = sim.pat_box_on_player(Some(offsets[n]), ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1]);
                }
                for (i, mult) in T::ATTACK[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = mult[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];
                    let hitmark = ATTACK_HITMARKS[n][i];
                    let ap = ap.clone();
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())), hitmark);
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, ATTACK_HITMARKS[n][ATTACK_HITMARKS[n].len() - 1]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = pat_box_player_to_primary(sim, Some(Point::new(-0.2, -0.6)), 3.3, 4.8);
                sim.queue_attack(ai, ap, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                if use_special_skill(sim, idx) {
                    return skill_recast(sim, idx);
                }
                // Re-summoning interrupts the old dance at cast. The new
                // summon and transfer of A1 stacks still start after impact.
                sim.set_var(idx, "dance_double_src", sim.f as f64);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Adagio: Phantom Night Dancers", tag::ELEMENTAL_ART, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_on_player(None, 4.0);
                if params.get("miss").copied().unwrap_or(0) == 0 {
                    sim.queue_attack(ai, ap, SKILL_HITMARK, SKILL_HITMARK, vec![particle_cb(idx)]);
                }
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.set_var(idx, "adagio_plume_at", (sim.f + SKILL_FIRST_TICK_DELAY - 1) as f64);
                        start_dance_double(sim, idx, DANCE_PLUME, SKILL_FIRST_TICK_DELAY - 1, false);
                    }),
                    SKILL_HITMARK + 1,
                );
                sim.add_status(idx, SKILL_RECAST_KEY, 394, true);
                sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 14);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Presto: Bluebird Finale (Slash)", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let ap = sim.pat_circle_on_player(None, 7.0);
                for (i, &delay) in BURST_HITMARKS.iter().enumerate() {
                    // only first hit is blunt
                    let mut ai = ai.clone();
                    if i == 0 {
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 30.0;
                    }
                    let ap = ap.clone();
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap.clone(), 0, 0, Vec::new())),
                        delay,
                    );
                }
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 2);
                        let mut ai_final =
                            AttackInfo::new(idx, "Presto: Bluebird Finale (Final)", tag::ELEMENTAL_BURST, Element::Cryo);
                        ai_final.icd_tag = icd_tag::ELEMENTAL_BURST;
                        ai_final.icd_group = icd_group::DEFAULT;
                        ai_final.durability = 25.0;
                        ai_final.mult = T::BURSTFINAL[talent];
                        sim.queue_attack(ai_final, ap.clone(), 0, 0, Vec::new());
                        add_swans_dream_buff(sim, idx);
                    }),
                    BURST_FINAL_HITMARK,
                );
                // if the dance double is already on the field, don't reset the attack order after burst
                let (next_attack, refresh) = if sim.mod_active(idx, DANCE_DOUBLE_KEY) {
                    (sim.ivar(idx, "dance_double_next_atk"), true)
                } else {
                    (DANCE_PLUME, false)
                };
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.set_var(idx, "adagio_plume_at", 0.0);
                        start_dance_double(sim, idx, next_attack, BURST_FIRST_TICK_DELAY, refresh);
                    }),
                    BURST_SUMMON_FRAME,
                );
                sim.add_status(idx, SKILL_RECAST_KEY, 6 * 60 + BURST_SUMMON_FRAME, false);
                sim.consume_energy(idx, 7);
                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
