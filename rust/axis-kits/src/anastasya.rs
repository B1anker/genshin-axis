use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_core::stellar::{
    POLESTAR_FIELD_BONUS_STACKS_KEY, POLESTAR_FIELD_KEY, RADIANCE_SWIRL_KEY, STELLAR_CONDUCT_ENABLE_KEY,
    STELLAR_SWIRL_BONUS_MULT_KEY, STELLAR_SWIRL_ENABLE_KEY,
};
use axis_data::talents::anastasya as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AnastasyaKit;

const ATTACK_HITMARKS: [&[i32]; 5] = [&[17], &[25], &[11, 26], &[15, 24, 35], &[17]];
const ATTACK_HONOR_HITMARKS: [&[i32]; 5] = [&[8], &[6, 20], &[14], &[12, 27, 35], &[32, 42, 51]];
const ATTACK_HONOR_HIT_HALT: [f64; 5] = [0.02, 0.03, 0.03, 0.03, 0.03];
const AIMED_HITMARKS: [i32; 2] = [14, 86];
const SKILL_TAP_HITMARK: i32 = 17;
const SKILL_HOLD_HITMARK: i32 = 44;
// A single N4 arrow can already be in flight over a six-frame swap.
const N4_FIRST_RELEASE: i32 = 2;
// Scheduled from the tap hit. Seven observed first ticks were 2.34–2.40s later.
const SKILL_FIRST_TICK_DELAY: i32 = 142;
// Model the crown as committing a strike half a cycle before impact.
// A new tap can replace the crown while its previous strike is in flight.
const CROWN_WINDUP: i32 = 60;
const CROWN_INTERVAL: i32 = 119;
const CROWN_BURST_INTERVAL: i32 = 121;
const SKILL_DASH_LENGTH: i32 = 14;
const BURST_HITMARK: i32 = 105;
const BURST_HONOR_SEAL: i32 = 100;
const BURST_HONOR_HITMARK: i32 = 116;
const LOVE_DURATION: i32 = 20 * 60;
// Estimated from the seal cracks and unlocks in the Vesna and Sandrone clips.
const LOVE_UNSEAL_HIT_ICD: i32 = 12;
// Effective buff windows measured from impact, not extensions to the
// seal, the crown or the pause. See examples/validation/stellar-windows.md.
const TAP_MEDAL_DURATION: i32 = 20 * 60 + 39;
const LOVE_BONUS_DURATION: i32 = LOVE_DURATION + 45;
const HONOR_DURATION: i32 = 14 * 60;
const SKILL_DOOM_HITMARKS: [&[i32]; 3] = [&[5, 10, 15, 25, 30, 35], &[19], &[74]];

const SKILL_TAP_KEY: &str = "anastasya-skill-tap";
const SKILL_HOLD_KEY: &str = "anastasya-skill-hold";
const SKILL_PARTICLE_ICD_KEY: &str = "anastasya-particle-icd";
const BURST_LOVE_KEY: &str = "anastasya-burst-love";
const BURST_CROWN_KEY: &str = "anastasya-burst-crown";
const LOVE_BONUS_KEY: &str = "anastasya-love-bonus";
const BURST_LOVE_BUFF_KEY: &str = "anastasya-burst-love-buff";
const BURST_TRIUMPH_KEY: &str = "anastasya-burst-triumph";
const BURST_HONOR_KEY: &str = "anastasya-burst-honor";
const SEALED_KEY: &str = "anastasya-sealed";
const DOOM_READY_KEY: &str = "anastasya-doom-ready";
const C6_HONOR_READY_KEY: &str = "anastasya-c6-honor-ready";
const C6_HONOR_KEY: &str = "anastasya-c6-honor";
const C6_LOVE_KEY: &str = "anastasya-c6-love";
const C6_KEY: &str = "anastasya-c6";
const C6_ICD_KEY: &str = "anastasya-c6-icd";
const A1_KEY: &str = "anastasya-a1";
const A1_BUFF_KEY: &str = "anastasya-a1-buff";
const A1_SEALED_KEY: &str = "anastasya-a1-sealed";
const C2_KEY: &str = "anastasya-c2";
const C2_LOVE_KEY: &str = "anastasya-c2-love";
const C2_LOVE_BUFF_KEY: &str = "anastasya-c2-love-buff";
const C2_HONOR_KEY: &str = "anastasya-c2-honor";
const STELLAR_BONUS_KEY: &str = "anastasya-stellar-bonus";
const STELLAR_BONUS_REACTION_KEY: &str = "anastasya-stellar-bonus-reaction";

// Go kit struct state that the Rust core has no field for lives in char tags.
const UNSEAL_READY_FLAG: &str = "anastasya-unseal-ready-flag";
const C6_LOVE_READY_FLAG: &str = "anastasya-c6-love-ready-flag";
const SKILL_SRC_VAR: &str = "anastasya-skill-src";
const BURST_SRC_VAR: &str = "anastasya-burst-src";
const SEAL_MODE_VAR: &str = "anastasya-seal-mode";
const BURST_LOVE_TO_SEAL_VAR: &str = "anastasya-burst-love-to-seal";
const UNSEAL_POINTS_VAR: &str = "anastasya-unseal-points";
const NEXT_UNSEAL_HIT_VAR: &str = "anastasya-next-unseal-hit";
const C6_A1_OVERRIDE_VAR: &str = "anastasya-c6-a1-override";
const N5_REMOVED_SUB_VAR: &str = "anastasya-n5-removed-sub";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(17, 35);
    t[1] = init_normal_cancel_slice(25, 26);
    t[2] = init_normal_cancel_slice(26, 39);
    t[3] = init_normal_cancel_slice(35, 44);
    t[4] = init_normal_cancel_slice(17, 52);
    t
};
static ATTACK_HONOR_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(8, 14);
    t[1] = init_normal_cancel_slice(20, 28);
    t[2] = init_normal_cancel_slice(14, 26);
    t[3] = init_normal_cancel_slice(35, 40);
    t[4] = init_normal_cancel_slice(51, 72);
    t
};
static AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(26);
    t[0][DASH] = AIMED_HITMARKS[0];
    t[0][JUMP] = AIMED_HITMARKS[0];
    t[1] = init_abil_slice(96);
    t[1][DASH] = AIMED_HITMARKS[1];
    t[1][JUMP] = AIMED_HITMARKS[1];
    t
};
static SKILL_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(35);
static SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(55);
static BURST_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(109);
static BURST_HONOR_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(108);
    t[SWAP] = 106;
    t
};
static SKILL_TRIUMPH_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(26);
static SKILL_DOOM_FRAMES: [[i32; FRAMES_LEN]; 3] = [init_abil_slice(34), init_abil_slice(45), init_abil_slice(100)];

#[derive(Clone, Copy, PartialEq)]
enum Radiance {
    None,
    Conduct,
    Swirl,
}

fn get_radiance(sim: &Sim, idx: usize) -> Radiance {
    if sim.mod_active(idx, POLESTAR_FIELD_KEY) {
        return Radiance::Conduct;
    }
    if sim.mod_active(idx, RADIANCE_SWIRL_KEY) {
        return Radiance::Swirl;
    }
    Radiance::None
}

/// Always defaults to SSC.
fn to_stellar_default(sim: &Sim, idx: usize, ai: &mut AttackInfo, ssc_mult: f64, ssw_mult: f64) {
    ai.ignore_def_percent = 1.0;
    ai.durability = 0.0;
    match get_radiance(sim, idx) {
        Radiance::None | Radiance::Conduct => {
            ai.abil.push_str(" (Stellar-Conduct)");
            ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
            ai.mult = ssc_mult;
        }
        Radiance::Swirl => {
            ai.abil.push_str(" (Stellar-Swirl)");
            ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
            ai.mult = ssw_mult;
        }
    }
}

fn to_stellar(sim: &Sim, idx: usize, ai: &mut AttackInfo, ssc_mult: f64, ssw_mult: f64) {
    match get_radiance(sim, idx) {
        Radiance::None => {}
        Radiance::Conduct => {
            ai.abil.push_str(" (Stellar-Conduct)");
            ai.attack_tag = tag::DIRECT_STELLAR_CONDUCT;
            ai.icd_group = icd_group::DEFAULT;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.mult = ssc_mult;
            ai.ignore_def_percent = 1.0;
        }
        Radiance::Swirl => {
            ai.abil.push_str(" (Stellar-Swirl)");
            ai.attack_tag = tag::DIRECT_STELLAR_SWIRL;
            ai.icd_group = icd_group::DEFAULT;
            ai.icd_tag = icd_tag::NONE;
            ai.durability = 0.0;
            ai.mult = ssw_mult;
            ai.ignore_def_percent = 1.0;
        }
    }
}

fn sealed(sim: &Sim, i: usize) -> bool {
    sim.chars[i].sealed
}
fn set_sealed(sim: &mut Sim, i: usize, v: bool) {
    sim.chars[i].sealed = v;
}
fn unseal_ready(sim: &Sim, i: usize) -> bool {
    sim.chars[i].tags.get(UNSEAL_READY_FLAG).copied().unwrap_or(0) == 1
}
fn set_unseal_ready(sim: &mut Sim, i: usize, v: bool) {
    sim.chars[i].tags.insert(UNSEAL_READY_FLAG.to_string(), v as i32);
}
fn c6_love_ready(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].tags.get(C6_LOVE_READY_FLAG).copied().unwrap_or(0) == 1
}
fn set_c6_love_ready(sim: &mut Sim, idx: usize, v: bool) {
    sim.chars[idx].tags.insert(C6_LOVE_READY_FLAG.to_string(), v as i32);
}
fn c6_a1_override(sim: &Sim, idx: usize) -> bool {
    sim.var(idx, C6_A1_OVERRIDE_VAR) != 0.0
}

fn blessing_is_honor(sim: &Sim, idx: usize) -> bool {
    sim.mod_active(idx, SKILL_HOLD_KEY)
}

fn c2_mult_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 2 {
        return 0.0;
    }
    if sim.mod_active(idx, C2_HONOR_KEY) {
        return 0.3;
    }
    0.0
}

fn doom_ready(sim: &Sim, i: usize, idx: usize) -> bool {
    unseal_ready(sim, i) && sim.mod_duration(idx, SKILL_HOLD_KEY) > 0
}

fn next_doom(sim: &Sim, idx: usize) -> i32 {
    for i in 0..sim.chars.len() {
        if doom_ready(sim, i, idx) {
            return i as i32 + 1;
        }
    }
    0
}

fn clear_doom(sim: &mut Sim) {
    for i in 0..sim.chars.len() {
        if unseal_ready(sim, i) {
            set_unseal_ready(sim, i, false);
            sim.delete_mod(i, DOOM_READY_KEY);
        }
    }
}

fn a1_sealed_count(sim: &Sim) -> usize {
    (0..sim.chars.len())
        .filter(|&i| sealed(sim, i) || sim.mod_active(i, A1_SEALED_KEY))
        .count()
}

fn c1_base_buff(sim: &Sim, idx: usize, target: usize, buff: &mut Stats) {
    let mult = 1.0 + if sim.chars[idx].cons < 4 { 0.0 } else { 0.3 };
    buff[CD] = 0.12 * mult;
    buff[ATKP] = 0.0;
    buff[EM] = 0.0;
    if sim.chars[target].element == Element::Cryo {
        buff[ATKP] = 0.15 * mult;
    } else {
        buff[EM] = 60.0 * mult;
    }
}

fn c6a1_override_buffs(sim: &Sim, idx: usize) -> Stats {
    let mut m = new_stats();
    c1_base_buff(sim, idx, idx, &mut m);
    let mut m2 = new_stats();
    for ch in 0..sim.chars.len() {
        if ch == idx {
            continue;
        }
        c1_base_buff(sim, idx, ch, &mut m2);
        for &i in &[CD, ATKP, EM] {
            m[i] += m2[i];
        }
    }
    m
}

fn a1_on_skill(sim: &mut Sim, idx: usize, duration: i32) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    for i in 0..sim.chars.len() {
        sim.add_status(i, A1_KEY, duration, true);
    }
}

fn a1_on_unseal(sim: &mut Sim, idx: usize, target: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.add_status(target, A1_SEALED_KEY, 8 * 60, true);
}

fn c2_on_skill_love(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.add_status(idx, C2_LOVE_KEY, 30 * 60, true);
}

fn c2_on_skill_honor(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    sim.add_status(idx, C2_HONOR_KEY, 15 * 60, true);
}

fn c6_on_skill_love(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if sim.mod_active(idx, C6_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C6_ICD_KEY, 15 * 60, true);
    set_c6_love_ready(sim, idx, true);
    sim.delete_mod(idx, C6_HONOR_READY_KEY);
    sim.delete_mod(idx, C6_HONOR_KEY);
    sim.add_status(idx, C6_LOVE_KEY, 30 * 60, true);
}

fn c6_on_skill_honor(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if sim.mod_active(idx, C6_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C6_ICD_KEY, 15 * 60, true);
    set_c6_love_ready(sim, idx, false);
    sim.delete_mod(idx, C6_LOVE_KEY);
    sim.add_status(idx, C6_HONOR_READY_KEY, 30 * 60, true);
    sim.add_status(idx, C6_HONOR_KEY, 30 * 60, true);
}

fn c6_on_unseal(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    sim.delete_mod(idx, C6_HONOR_READY_KEY);
}

fn c6_elevation(sim: &Sim, idx: usize) -> (f64, f64) {
    if sim.mod_active(idx, C6_HONOR_KEY) {
        return (0.2, 0.0);
    }
    if sim.mod_active(idx, C6_LOVE_KEY) {
        return (0.1, 0.1);
    }
    (0.0, 0.0)
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, SKILL_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, SKILL_PARTICLE_ICD_KEY, 15 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("anastasya", 5.0, Element::Cryo, delay);
    }))
}

fn burst_love_on_skill_tick(sim: &mut Sim, idx: usize, ap: AttackPattern) {
    if !sim.mod_active(idx, BURST_CROWN_KEY) {
        return;
    }
    let t = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Burst (DoT)", tag::DIRECT_STELLAR_CONDUCT, Element::Cryo);
    ai.ignore_def_percent = 1.0;
    ai.mult = T::BURSTLOVECROWNSSC[t];
    to_stellar_default(sim, idx, &mut ai, T::BURSTLOVECROWNSSC[t], T::BURSTLOVECROWNSSW[t]);
    // The extra burst hit follows both skill hits (18–22f from the first).
    sim.queue_attack(ai, ap, 20, 20, Vec::new());
}

fn skill_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, SKILL_SRC_VAR) != src {
        return;
    }
    if !sim.mod_active(idx, SKILL_TAP_KEY) {
        return;
    }
    sim.queue_char_task(idx, Box::new(move |s| crown_impact(s, idx, src)), CROWN_WINDUP);
}

fn crown_impact(sim: &mut Sim, idx: usize, src: i32) {
    let t = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Skill (DoT)", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::ANASTASYA_SKILL;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLCROWN[t];
    let ap = sim.pat_circle_on_primary(6.0);
    sim.queue_attack(ai.clone(), ap.clone(), 0, 0, Vec::new());
    to_stellar(sim, idx, &mut ai, T::SKILLCROWNSSC[t], T::SKILLCROWNSSW[t]);
    sim.queue_attack(ai, ap.clone(), 6, 6, Vec::new());
    let interval = if sim.mod_active(idx, BURST_LOVE_KEY) { CROWN_BURST_INTERVAL } else { CROWN_INTERVAL };
    burst_love_on_skill_tick(sim, idx, ap);
    sim.queue_char_task(idx, Box::new(move |sim| skill_ticker(sim, idx, src)), interval - CROWN_WINDUP);
}

fn burst_honor_on_attack(sim: &mut Sim, idx: usize, counter: usize) {
    let amt = match counter {
        0 => 10.0,
        1 | 2 => 20.0,
        3 | 4 => 30.0,
        _ => return,
    };
    burst_unseal_points(sim, idx, amt);
}

// Keep a single paused interval for an effect. Recasting Q before its
// previous end must not count the overlapping frames twice.
fn pause_blessing(sim: &mut Sim, idx: usize, skill_key: &str, burst_key: &str, duration: i32) {
    let left = sim.mod_duration(idx, burst_key);
    sim.add_status(idx, burst_key, duration, true);
    if sim.mod_duration(idx, skill_key) > 0 {
        sim.extend_status(idx, skill_key, duration - left);
    }
}

// N11490004 ends the pause when the third shot is released. Its animation
// can straddle the natural end of Q. Return only the unused pause frames.
fn resume_honor(sim: &mut Sim, idx: usize) {
    let left = sim.mod_duration(idx, BURST_HONOR_KEY);
    if left > 0 {
        sim.extend_status(idx, SKILL_HOLD_KEY, -left);
        sim.delete_mod(idx, BURST_HONOR_KEY);
    }
}

// The seal restricts switching only. Do not suspend particle receipts,
// cooldowns, off-field attacks or the effects of any teammate.
fn start_seal(sim: &mut Sim, idx: usize, honor: bool) {
    clear_doom(sim);
    sim.set_var(idx, SEAL_MODE_VAR, if honor { 1.0 } else { 0.0 });
    let (duration, points) = if honor { (HONOR_DURATION, 120.0) } else { (LOVE_DURATION, 100.0) };
    sim.set_var(idx, UNSEAL_POINTS_VAR, points);
    if !honor {
        // All party members and targets share one gate, including the opening interval.
        sim.set_var(idx, NEXT_UNSEAL_HIT_VAR, (sim.f + LOVE_UNSEAL_HIT_ICD) as f64);
    }
    for i in 0..sim.chars.len() {
        if (i == idx) != !honor {
            continue;
        }
        set_sealed(sim, i, true);
        sim.add_status(i, SEALED_KEY, duration, false);
    }
    let serial = sim.ivar(idx, BURST_SRC_VAR);
    sim.add_task(Box::new(move |sim| burst_unseal_ticker(sim, idx, serial)), 12);
    // 120 progress at five per second would otherwise lock the team for
    // 24 seconds when idle. The independent 14 s lifetime is a hard cap.
    sim.add_task(
        Box::new(move |sim| {
            if sim.ivar(idx, BURST_SRC_VAR) == serial && sim.var(idx, UNSEAL_POINTS_VAR) > 0.0 {
                let pts = sim.var(idx, UNSEAL_POINTS_VAR);
                burst_unseal_points(sim, idx, pts);
            }
        }),
        duration,
    );
}

fn burst_unseal_ticker(sim: &mut Sim, idx: usize, serial: i32) {
    if sim.ivar(idx, BURST_SRC_VAR) != serial || sim.var(idx, UNSEAL_POINTS_VAR) <= 0.0 {
        return;
    }
    burst_unseal_points(sim, idx, 1.0);
    if sim.var(idx, UNSEAL_POINTS_VAR) > 0.0 {
        sim.add_task(Box::new(move |sim| burst_unseal_ticker(sim, idx, serial)), 12);
    }
}

fn burst_unseal_points(sim: &mut Sim, idx: usize, amt: f64) {
    if sim.var(idx, UNSEAL_POINTS_VAR) <= 0.0 {
        return;
    }
    let left = (sim.var(idx, UNSEAL_POINTS_VAR) - amt).max(0.0);
    sim.set_var(idx, UNSEAL_POINTS_VAR, left);
    let e = sim.log_new("character", idx as i32, format!("unseal points ({})", left));
    sim.log_w(e, "amt", amt);
    if left > 0.0 {
        return;
    }
    let honor = sim.ivar(idx, SEAL_MODE_VAR) == 1;
    let hold_left = sim.mod_duration(idx, SKILL_HOLD_KEY);
    // The shared meter ends the actual lock for all three characters.
    // Keep their one-shot keys separate from the lock and the 8 s A1 tail.
    for i in 0..sim.chars.len() {
        if !sealed(sim, i) {
            continue;
        }
        set_sealed(sim, i, false);
        sim.delete_mod(i, SEALED_KEY);
        sim.log_new("cooldown", i as i32, "swap unsealed");
        a1_on_unseal(sim, idx, i);
        if !honor {
            sim.add_status(idx, BURST_TRIUMPH_KEY, LOVE_DURATION, false);
        } else if hold_left > 0 {
            set_unseal_ready(sim, i, true);
            sim.add_status(i, DOOM_READY_KEY, hold_left, false);
        }
    }
    if honor {
        c6_on_unseal(sim, idx);
    }
}

fn burst_init(sim: &mut Sim, idx: usize) {
    for ci in 0..sim.chars.len() {
        let amount: ReactFn = Box::new(move |sim, _ci, ai: &AttackInfo| {
            if !tag::is_stellar(ai.attack_tag) {
                return 0.0;
            }
            if !sim.mod_active(idx, LOVE_BONUS_KEY) {
                return 0.0;
            }
            T::BURSTLOVESTELLAR[char_talent(sim, idx, 2)]
        });
        sim.add_react_bonus_mod(ci, BURST_LOVE_BUFF_KEY, -1, false, amount);
    }

    sim.subscribe(EV_CHARACTER_SWAP, "anastasya-burst-seal", move |sim, ev| {
        let Event::CharacterSwap { prev, .. } = ev else { return };
        if *prev != idx {
            return;
        }
        if sim.var(idx, BURST_LOVE_TO_SEAL_VAR) != 0.0 && sim.mod_duration(idx, BURST_LOVE_KEY) > 0 {
            start_seal(sim, idx, false);
        }
        sim.set_var(idx, BURST_LOVE_TO_SEAL_VAR, 0.0);
        clear_doom(sim);
    });

    sim.subscribe(EV_CHARACTER_SWAP, "anastasya-burst-triumph", move |sim, ev| {
        let Event::CharacterSwap { next, .. } = ev else { return };
        if *next != idx {
            return;
        }
        if !sim.mod_active(idx, BURST_TRIUMPH_KEY) {
            return;
        }
        let key = sim.chars[idx].key.clone();
        let _ = sim.exec_action(Action::Skill, &key, &HashMap::new());
    });

    sim.subscribe_enemy_hit("anastasya-burst", move |sim, _enemy, ae: &mut AttackEvent| {
        if !tag::is_stellar(ae.info.attack_tag) {
            return;
        }
        if !sealed(sim, idx) {
            return;
        }
        if sim.f < sim.ivar(idx, NEXT_UNSEAL_HIT_VAR) {
            return;
        }
        sim.set_var(idx, NEXT_UNSEAL_HIT_VAR, (sim.f + LOVE_UNSEAL_HIT_ICD) as f64);
        burst_unseal_points(sim, idx, 2.0);
    });
}

fn a1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: StatFn = Box::new(move |sim, ci| {
            if sealed(sim, ci) {
                return None;
            }
            if !sim.mod_active(idx, A1_KEY) {
                return None;
            }
            if sim.mod_active(ci, A1_SEALED_KEY) {
                return None;
            }
            let count = a1_sealed_count(sim);
            let unsealed = sim.chars.len() - count;
            let mut m = new_stats();
            m[CD] = 0.12 + 0.12 * count as f64 / unsealed as f64;
            Some(m)
        });
        sim.add_stat_mod(ci, A1_BUFF_KEY, -1, false, NO_STAT, false, amount, None);
    }
}

fn a4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    sim.set_custom(STELLAR_SWIRL_BONUS_MULT_KEY, 0.1);
    sim.set_custom(POLESTAR_FIELD_BONUS_STACKS_KEY, 1.0);
}

/// `stellarInit`: Stellar Glimmer grants Base DMG equal to 0.7% of Anastasya's ATK per
/// 100 ATK, capped at 14%, to the party's stellar hits.
fn stellar_base_dmg(sim: &mut Sim, idx: usize, atk: &mut AttackInfo) {
    let val = atk.trace_base_stat(sim.tracing, idx, "atk", total_atk(sim, idx), 100.0, 0.007, 0.14);
    let bonus = (val / 100.0 * 0.007).min(0.14);
    if sim.debug {
        let e = sim.log_new("character", idx as i32, "anastasya adding stellar base damage");
        sim.log_w(e, "bonus", bonus);
    }
    atk.base_dmg_bonus += bonus;
    if sim.tracing {
        atk.trace_base_mods[idx] += bonus;
    }
}

fn stellar_init(sim: &mut Sim, idx: usize) {
    sim.set_custom(STELLAR_CONDUCT_ENABLE_KEY, 1.0);
    sim.set_custom(STELLAR_SWIRL_ENABLE_KEY, 1.0);
    sim.subscribe_enemy_hit(STELLAR_BONUS_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if tag::is_stellar_direct(ae.info.attack_tag) {
            stellar_base_dmg(sim, idx, &mut ae.info);
        }
    });
    sim.subscribe_special_contrib(STELLAR_BONUS_REACTION_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if tag::is_stellar_react(ae.info.attack_tag) {
            stellar_base_dmg(sim, idx, &mut ae.info);
        }
    });
}

// Must be called after a1Init. Replaces the buff from a1.
fn c1_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    if sim.chars[idx].cons < 1 {
        return;
    }
    for ci in 0..sim.chars.len() {
        let amount: StatFn = Box::new(move |sim, ci| {
            if !sim.mod_active(idx, A1_KEY) {
                return None;
            }
            if c6_a1_override(sim, idx) && ci == idx {
                return Some(c6a1_override_buffs(sim, idx));
            }
            let mut m = new_stats();
            c1_base_buff(sim, idx, ci, &mut m);
            if sealed(sim, ci) {
                return Some(m);
            }
            if sim.mod_active(ci, A1_SEALED_KEY) {
                return Some(m);
            }
            let unsealed = sim.chars.len() - a1_sealed_count(sim);
            for ch in 0..sim.chars.len() {
                if ch == ci {
                    continue;
                }
                if !sealed(sim, ch) && !sim.mod_active(ch, A1_SEALED_KEY) {
                    continue;
                }
                let mut mult = 1.0 / unsealed as f64;
                if ch == idx {
                    mult *= 3.0;
                }
                let mut m2 = new_stats();
                c1_base_buff(sim, idx, ch, &mut m2);
                for &i in &[CD, ATKP, EM] {
                    m[i] += m2[i] * mult;
                }
            }
            Some(m)
        });
        sim.add_stat_mod(ci, A1_BUFF_KEY, -1, false, NO_STAT, false, amount, None);
    }
}

fn c2_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 2 {
        return;
    }
    // Honor N4 can lose C2 between its second hit and its stellar finisher.
    // Converted finishers have no ICD tag, but keep the spear's strike type.
    sim.chars[idx].on_snapshot = Some(Rc::new(move |sim, ai, _| {
        if ai.icd_tag == icd_tag::ANASTASYA_HONOR_NA || (ai.strike_type == StrikeType::Pierce && tag::is_stellar_direct(ai.attack_tag)) {
            ai.mult *= 1.0 + c2_mult_bonus(sim, idx);
        }
    }));
    for ci in 0..sim.chars.len() {
        let amount: AttackFn = Box::new(move |sim, _ci, info: &AttackInfo, _tkey, _is_enemy| {
            if !tag::is_stellar(info.attack_tag) {
                return None;
            }
            if !sim.mod_active(idx, C2_LOVE_KEY) {
                return None;
            }
            let mut m = new_stats();
            m[CD] = 0.5;
            Some(m)
        });
        sim.add_attack_mod(ci, C2_LOVE_BUFF_KEY, -1, false, amount);
    }

    sim.subscribe_apply_attack(C2_KEY, move |_sim, _enemy, ae: &mut AttackEvent| {
        // don't apply elevation to the reaction attack, since the subcomponent
        // contributor attacks each got elevation applied already
        if !tag::is_stellar_direct(ae.info.attack_tag) {
            return;
        }
        ae.info.elevation += 0.05;
    });

    sim.subscribe_special_contrib(C2_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if !tag::is_stellar_react(ae.info.attack_tag) {
            return;
        }
        if sim.mod_active(idx, C2_LOVE_KEY) {
            ae.snapshot.stats[CD] += 0.5;
        }
        ae.info.elevation += 0.05;
    });
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }

    sim.subscribe(EV_CHARACTER_SWAP, C6_KEY, move |sim, ev| {
        let Event::CharacterSwap { prev, .. } = ev else { return };
        if !c6_love_ready(sim, idx) || *prev != idx || !sim.mod_active(idx, C6_LOVE_KEY) {
            return;
        }
        set_c6_love_ready(sim, idx, false);
        let t = char_talent(sim, idx, 2);
        let mut ai = AttackInfo::new(idx, "Triumph (C6)", tag::DIRECT_STELLAR_CONDUCT, Element::Cryo);
        ai.ignore_def_percent = 1.0;
        ai.mult = T::BURSTLOVETRIUMPHSSC[t] * 2.0;
        to_stellar_default(
            sim,
            idx,
            &mut ai,
            T::BURSTLOVETRIUMPHSSC[t] * 2.0,
            T::BURSTLOVETRIUMPHSSW[t] * 2.0,
        );
        let ap = sim.pat_circle_on_primary(5.0);
        sim.queue_attack(ai, ap, 28, 28, Vec::new());
    });

    sim.subscribe_apply_attack(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        // don't apply elevation to the reaction attack, since the subcomponent
        // contributor attacks each got elevation applied already
        if !tag::is_stellar_direct(ae.info.attack_tag) {
            return;
        }
        let (self_e, other_e) = c6_elevation(sim, idx);
        if ae.info.actor_index == idx {
            ae.info.elevation += self_e;
        } else {
            ae.info.elevation += other_e;
        }
    });

    sim.subscribe_special_contrib(C6_KEY, move |sim, _enemy, ae: &mut AttackEvent| {
        if !tag::is_stellar_react(ae.info.attack_tag) {
            return;
        }
        let (self_e, other_e) = c6_elevation(sim, idx);
        if ae.info.actor_index == idx {
            ae.info.elevation += self_e;
        } else {
            ae.info.elevation += other_e;
        }
    });
}

// N5 does not stall the next action. Model its observed extension of
// Honor and C2 once per landed spear, independent of target count.
fn honor_n5_contact(idx: usize) -> AttackCallback {
    let mut landed = false;
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if landed || !cb.target_is_enemy || sim.active != idx {
            return;
        }
        landed = true;
        sim.extend_status(idx, SKILL_HOLD_KEY, 2);
        sim.extend_status(idx, C2_HONOR_KEY, 2);
    }))
}

fn attack_honor_queue_hits(sim: &mut Sim, idx: usize, ai: &AttackInfo, nc: usize, marks: &[i32], elapsed: i32) {
    let t = char_talent(sim, idx, 1);
    let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, -0.5)), 5.0, 180.0);
    for (i, &mark) in marks.iter().enumerate() {
        let delay = mark - elapsed;
        let mut ai = ai.clone();
        // Cancelling N4/N5 removes hits. It cannot move the original finisher's
        // Stellar conversion onto an earlier Cryo hit.
        if i + 1 == ATTACK_HONOR_HITMARKS[nc].len() {
            let ssc = T::SKILLATTACKSSC[nc][t];
            let ssw = T::SKILLATTACKSSW[nc][t];
            to_stellar(sim, idx, &mut ai, ssc, ssw);
        }
        // Sample C2 with the individual hit's ATK. A cancelled N4 can
        // leave its last arrow in flight, even if it only fired once.
        let snapshot = match (nc, marks.len(), i) {
            (3, 1, 0) => N4_FIRST_RELEASE,
            (3, 2, 1) => marks[0],
            _ => delay,
        };
        let callbacks = if nc == 4 && sim.flags.enable_hitlag { vec![honor_n5_contact(idx)] } else { Vec::new() };
        sim.queue_attack(ai, ap.clone(), snapshot, delay, callbacks);
    }
}

fn attack_honor(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let nc = sim.chars[idx].normal_counter as usize;
    let t = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Cryo);
    ai.icd_tag = icd_tag::ANASTASYA_HONOR_NA;
    ai.icd_group = icd_group::ANASTASYA_HONOR_NA;
    ai.strike_type = StrikeType::Pierce;
    ai.mult = T::SKILLATTACK[nc][t];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = ATTACK_HONOR_HIT_HALT[nc] * 60.0;
    ai.durability = 25.0;
    ai.is_deployable = nc == 4;

    let mut marks: Vec<i32> = ATTACK_HONOR_HITMARKS[nc].to_vec();
    let atk_spd = sim.stat(idx, ATK_SPD);
    // The N5 seal event survives a C6 cancel. Award progress once at
    // the first strike marker, independently of damage or target count.
    // Never transfer a pending strike into a later burst.
    let cut = *params.get("cut").unwrap_or(&-1);
    // A skill can interrupt N2 after its first Cryo hit as well.
    let trimmed = if (nc == 1 && cut == 1) || (matches!(nc, 3 | 4) && matches!(cut, 1 | 2)) {
        marks.truncate(cut as usize);
        Some(cut)
    } else {
        None
    };
    let swap_in_flight = nc == 3 && trimmed.is_some();
    let mut queue_after = match (nc, trimmed) {
        (3, Some(1)) => N4_FIRST_RELEASE,
        (3, Some(2)) => marks[0],
        _ => marks[marks.len() - 1],
    };
    // probe is always nil: creditOnStart is false and the OldHonor/OldVideo
    // overrides never apply.
    let c6_cut0 = cut == 0 && nc == 4 && sim.mod_active(idx, C6_HONOR_READY_KEY);
    if c6_cut0 {
        // The skill is buffered during N5's rise, before its first contact
        // at +32f. The observed input is ~8 video frames into this motion.
        queue_after = 16;
    }
    let follow: Frames = if trimmed.is_some() || c6_cut0 {
        let m = marks.clone();
        Frames::Dynamic(Rc::new(move |sim: &Sim, next: Action| {
            if let Some(cut) = trimmed {
                if swap_in_flight && next == Action::Swap {
                    return queue_after;
                }
                if next == Action::Skill || next == Action::Burst {
                    return m[cut as usize - 1];
                }
            }
            if c6_cut0
                && next == Action::Skill
                && sim.f - sim.anim_state_started < m[0]
                && sim.mod_active(idx, C6_HONOR_READY_KEY)
            {
                return queue_after;
            }
            atk_spd_adjust(ATTACK_HONOR_FRAMES[nc][next.index()], atk_spd)
        }))
    } else {
        Frames::Normal { table: &ATTACK_HONOR_FRAMES, row: nc, atk_spd }
    };

    if nc != 4 {
        burst_honor_on_attack(sim, idx, nc);
    } else if sim.var(idx, UNSEAL_POINTS_VAR) > 0.0 && sim.ivar(idx, SEAL_MODE_VAR) == 1 {
        let serial = sim.ivar(idx, BURST_SRC_VAR);
        let delay = marks[0];
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, BURST_SRC_VAR) == serial && sim.ivar(idx, SEAL_MODE_VAR) == 1 {
                    burst_honor_on_attack(sim, idx, nc);
                }
            }),
            delay,
        );
    }

    if c6_cut0 {
        // SetActionUsed removes the previous action *after* the new skill
        // has been selected. Let that skill spend the free shot before N5
        // can complete the seal and replace it with the three team shots.
        // Emulates Go's OnRemoved via the state-change event.
        let start = sim.f;
        let m0 = marks[0];
        let sub_n = sim.ivar(idx, N5_REMOVED_SUB_VAR) + 1;
        sim.set_var(idx, N5_REMOVED_SUB_VAR, sub_n as f64);
        let sub_key = format!("anastasya-n5-removed-{sub_n}");
        let unsub_key = sub_key.clone();
        let interrupted = Rc::new(std::cell::Cell::new(false));
        let hook_flag = interrupted.clone();
        sim.subscribe(EV_STATE_CHANGE, &sub_key, move |sim, ev| {
            let Event::StateChange { next, .. } = ev else { return };
            if *next != AnimState::Skill || sim.anim_state_char != idx as i32 {
                return;
            }
            if sim.f - start < m0 {
                hook_flag.set(true);
            }
        });
        let done_flag = interrupted.clone();
        sim.add_task(
            Box::new(move |sim| {
                sim.unsubscribe(EV_STATE_CHANGE, &unsub_key);
                if !done_flag.get() {
                    attack_honor_queue_hits(sim, idx, &ai, nc, &marks, m0);
                }
            }),
            m0,
        );
    } else {
        attack_honor_queue_hits(sim, idx, &ai, nc, &marks, 0);
    }

    advance_normal(sim, idx);

    Ok(ActionInfo {
        frames: follow,
        animation_length: ATTACK_HONOR_FRAMES[nc][INVALID],
        can_queue_after: queue_after,
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        paused_char: None,
    })
}

fn skill_tap(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let src = sim.f;
    sim.set_var(idx, SKILL_SRC_VAR, src as f64);

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_skill(sim, idx, TAP_MEDAL_DURATION);
            let mut ai = AttackInfo::new(idx, "Skill (Tap)", tag::ELEMENTAL_ART, Element::Cryo);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.mult = T::SKILLTAP[char_talent(sim, idx, 1)];
            let ap = sim.pat_circle_on_player(None, 6.0);
            sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
            sim.queue_char_task(idx, Box::new(move |sim| skill_ticker(sim, idx, src)), SKILL_FIRST_TICK_DELAY - CROWN_WINDUP);
        }),
        SKILL_TAP_HITMARK,
    );

    clear_doom(sim);
    sim.delete_mod(idx, SKILL_HOLD_KEY);
    sim.delete_mod(idx, BURST_HONOR_KEY);
    sim.add_status(idx, SKILL_TAP_KEY, 20 * 60 + sim.mod_duration(idx, BURST_LOVE_KEY), true);

    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 14);

    c2_on_skill_love(sim, idx);
    c6_on_skill_love(sim, idx);

    Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
}

fn skill_hold(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let src = sim.f;
    sim.set_var(idx, SKILL_SRC_VAR, src as f64);

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            a1_on_skill(sim, idx, 20 * 60);
            clear_doom(sim);
            sim.delete_mod(idx, SKILL_TAP_KEY);
            sim.delete_mod(idx, BURST_HONOR_KEY);
            sim.add_status(idx, SKILL_HOLD_KEY, 15 * 60, true);
            sim.set_cd(idx, Action::Skill, 15 * 60);
            c2_on_skill_honor(sim, idx);
            c6_on_skill_honor(sim, idx);
        }),
        15,
    );

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut ai = AttackInfo::new(idx, "Skill (Hold)", tag::ELEMENTAL_ART, Element::Cryo);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.mult = T::SKILLHOLD[char_talent(sim, idx, 1)];
            let ap = sim.pat_circle_on_player(None, 6.0);
            sim.queue_attack(ai, ap, 0, 0, vec![particle_cb(idx)]);
        }),
        SKILL_HOLD_HITMARK,
    );

    Ok(ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[DASH], AnimState::Skill))
}

fn skill_triumph(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    // Returning with Triumph ends the extra crown strikes. The party
    // damage bonus and the paused skill lifetime still run to expiry.
    sim.delete_mod(idx, BURST_CROWN_KEY);
    let t = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Triumph", tag::DIRECT_STELLAR_CONDUCT, Element::Cryo);
    ai.ignore_def_percent = 1.0;
    ai.mult = T::BURSTLOVETRIUMPHSSC[t];
    to_stellar_default(sim, idx, &mut ai, T::BURSTLOVETRIUMPHSSC[t], T::BURSTLOVETRIUMPHSSW[t]);
    let ap = sim.pat_circle_on_primary(5.0);
    sim.queue_attack(ai, ap, 28, 28, Vec::new());
    sim.delete_mod(idx, BURST_TRIUMPH_KEY);
    Ok(ActionInfo::abil(SKILL_TRIUMPH_FRAMES, SKILL_TRIUMPH_FRAMES[DASH], AnimState::Skill))
}

fn skill_doom(sim: &mut Sim, idx: usize, unseal: i32) -> Result<ActionInfo, String> {
    if unseal as usize > sim.chars.len() {
        return Err(format!("invalid unseal index: {unseal}"));
    }

    let target = (unseal - 1) as usize;
    if !doom_ready(sim, target, idx) {
        return Err(format!("character {} is not sealed", sim.chars[target].key));
    }
    if !blessing_is_honor(sim, idx) {
        return Err("cannot use unsealing skill in love blessing".into());
    }

    let mut counter = 3i32;
    for i in 0..sim.chars.len() {
        if i == idx {
            continue;
        }
        if unseal_ready(sim, i) {
            counter -= 1;
        }
    }
    if counter < 0 {
        return Err(format!("invalid unseal counter: {counter}"));
    }
    let ci = counter as usize;

    let ap = sim.pat_circle_on_player(None, 7.0);
    let t = char_talent(sim, idx, 2);
    let marks = SKILL_DOOM_HITMARKS[ci];

    if counter == 0 {
        let mut ai = AttackInfo::new(idx, "Doom 1", tag::ELEMENTAL_ART, Element::Cryo);
        ai.durability = 25.0;
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::DEFAULT;
        ai.mult = T::BURSTHONORSKILL1[t] * (1.0 + c2_mult_bonus(sim, idx));
        for &mark in marks.iter().take(5) {
            sim.queue_attack(ai.clone(), ap.clone(), mark, mark, Vec::new());
        }
    }

    let mut ai = AttackInfo::new(idx, &format!("Doom {}", counter + 1), tag::NONE, Element::Cryo);
    let ssc = T::BURSTHONORSKILLSSC[ci][t] * (1.0 + c2_mult_bonus(sim, idx));
    let ssw = T::BURSTHONORSKILLSSW[ci][t] * (1.0 + c2_mult_bonus(sim, idx));
    to_stellar_default(sim, idx, &mut ai, ssc, ssw);
    let last = marks[marks.len() - 1];
    sim.queue_attack(ai, ap, last, last, Vec::new());
    set_unseal_ready(sim, target, false);
    sim.delete_mod(target, DOOM_READY_KEY);
    if counter == 2 {
        let serial = sim.ivar(idx, BURST_SRC_VAR);
        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, BURST_SRC_VAR) == serial {
                    resume_honor(sim, idx);
                }
            }),
            SKILL_DOOM_HITMARKS[2][0],
        );
    }
    Ok(ActionInfo::abil(SKILL_DOOM_FRAMES[ci], SKILL_DOOM_FRAMES[ci][DASH], AnimState::Skill))
}

fn c6_skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let mut ai = AttackInfo::new(idx, &format!("Doom {} (C6)", 3), tag::NONE, Element::Cryo);
    let ap = sim.pat_circle_on_player(None, 7.0);

    let t = char_talent(sim, idx, 2);
    let ssc = T::BURSTHONORSKILLSSC[2][t] * (1.0 + c2_mult_bonus(sim, idx)) * 2.5;
    let ssw = T::BURSTHONORSKILLSSW[2][t] * (1.0 + c2_mult_bonus(sim, idx)) * 2.5;
    to_stellar_default(sim, idx, &mut ai, ssc, ssw);
    let delay = SKILL_DOOM_HITMARKS[2][SKILL_DOOM_HITMARKS[2].len() - 1];
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            sim.set_var(idx, C6_A1_OVERRIDE_VAR, 1.0);
            sim.queue_attack(ai, ap, 0, 0, Vec::new());
            sim.set_var(idx, C6_A1_OVERRIDE_VAR, 0.0);
        }),
        delay,
    );

    sim.delete_mod(idx, C6_HONOR_READY_KEY);
    Ok(ActionInfo::abil(SKILL_DOOM_FRAMES[2], SKILL_DOOM_FRAMES[2][DASH], AnimState::Skill))
}

fn burst_love(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut ai = AttackInfo::new(idx, "To the New World", tag::ELEMENTAL_BURST, Element::Cryo);
            ai.icd_tag = icd_tag::ELEMENTAL_BURST;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 25.0;
            ai.mult = T::BURSTLOVE[char_talent(sim, idx, 2)];
            let ap = sim.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
            sim.queue_attack(ai, ap, 0, 0, Vec::new());
            pause_blessing(sim, idx, SKILL_TAP_KEY, BURST_LOVE_KEY, LOVE_DURATION);
            sim.add_status(idx, BURST_CROWN_KEY, LOVE_DURATION, false);
            sim.add_status(idx, LOVE_BONUS_KEY, LOVE_BONUS_DURATION, true);
            sim.set_var(idx, BURST_LOVE_TO_SEAL_VAR, 1.0);
        }),
        BURST_HITMARK,
    );

    sim.set_var(idx, BURST_SRC_VAR, sim.f as f64);
    sim.consume_energy(idx, 7);
    sim.set_cd(idx, Action::Burst, 18 * 60);

    Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SKILL], AnimState::Burst))
}

fn burst_honor(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            sim.set_var(idx, BURST_LOVE_TO_SEAL_VAR, 0.0);
            pause_blessing(sim, idx, SKILL_HOLD_KEY, BURST_HONOR_KEY, HONOR_DURATION);
            start_seal(sim, idx, true);
        }),
        BURST_HONOR_SEAL,
    );

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let mut ai = AttackInfo::new(idx, "The Evernight Yields to Dawn", tag::NONE, Element::Cryo);
            let ssc = T::BURSTHONORSSC[char_talent(sim, idx, 2)] * (1.0 + c2_mult_bonus(sim, idx));
            let ssw = T::BURSTHONORSSW[char_talent(sim, idx, 2)] * (1.0 + c2_mult_bonus(sim, idx));
            to_stellar_default(sim, idx, &mut ai, ssc, ssw);
            let ap = sim.pat_box_on_player(Some(Point::new(0.0, -5.0)), 14.0, 12.0);
            sim.queue_attack(ai, ap, 0, 0, Vec::new());
        }),
        BURST_HONOR_HITMARK,
    );

    sim.set_var(idx, BURST_SRC_VAR, sim.f as f64);
    sim.consume_energy(idx, 7);
    sim.set_cd(idx, Action::Burst, 18 * 60);

    Ok(ActionInfo::abil(BURST_HONOR_FRAMES, BURST_HONOR_FRAMES[SKILL], AnimState::Burst))
}

impl CharacterKit for AnastasyaKit {
    // Go run.go: swapping to an ally with the doom-ready status first casts her skill to unseal them.
    fn action_before_swap(&self, sim: &Sim, idx: usize, next: usize) -> Option<(Action, HashMap<String, i32>)> {
        let unseal = sim.chars[idx].hp_ratio > 0.0 && sim.mod_duration(next, DOOM_READY_KEY) > 0;
        unseal.then(|| (Action::Skill, HashMap::from([("unseal".to_string(), next as i32 + 1)])))
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        burst_init(sim, idx);
        a1_init(sim, idx);
        a4_init(sim, idx);
        stellar_init(sim, idx);
        c1_init(sim, idx);
        c2_init(sim, idx);
        c6_init(sim, idx);
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Skill {
            if let Some(unseal) = p.get("unseal") {
                if blessing_is_honor(sim, idx) && *unseal > 0 && (*unseal as usize) <= sim.chars.len() {
                    return Some((doom_ready(sim, (*unseal - 1) as usize, idx), Failure::NoFailure));
                }
                // let this pass through to the skillDoom function to return an error
                return Some((true, Failure::NoFailure));
            }

            if p.get("hold").copied().unwrap_or(0) == 0
                && (next_doom(sim, idx) > 0 || sim.mod_active(idx, C6_HONOR_READY_KEY))
            {
                return Some((true, Failure::NoFailure));
            }
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("sealed") => Some(Ok(if sealed(sim, idx) { 1.0 } else { 0.0 })),
            Some("unseal") => {
                if blessing_is_honor(sim, idx) {
                    for i in 0..sim.chars.len() {
                        if doom_ready(sim, i, idx) {
                            return Some(Ok(i as f64 + 1.0));
                        }
                    }
                }
                Some(Ok(0.0))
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
                if blessing_is_honor(sim, idx) {
                    return attack_honor(sim, idx, params);
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][char_talent(sim, idx, 0)];
                let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                for &delay in ATTACK_HITMARKS[nc] {
                    sim.queue_attack(ai.clone(), pat.clone(), delay, delay + travel, Vec::new());
                }
                let hm = ATTACK_HITMARKS[nc][ATTACK_HITMARKS[nc].len() - 1];
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                if blessing_is_honor(sim, idx) {
                    return Err("cannot use aim in honor blessing".into());
                }
                let hold = *params.get("hold").unwrap_or(&1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0);
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::FULLAIM[t];
                ai.hit_weak_point = weakspot == 1;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                if hold < 1 {
                    ai.abil = "Aimed Shot".into();
                    ai.element = Element::Physical;
                    ai.mult = T::AIM[t];
                }
                let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hm = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hm, AnimState::Aim))
            }
            Action::Skill => {
                if sim.mod_active(idx, BURST_TRIUMPH_KEY) {
                    return skill_triumph(sim, idx);
                }
                if let Some(unseal) = params.get("unseal") {
                    if *unseal > 0 {
                        return skill_doom(sim, idx, *unseal);
                    }
                }
                let hold = *params.get("hold").unwrap_or(&0);
                let slot = next_doom(sim, idx);
                if hold == 0 && slot > 0 {
                    return skill_doom(sim, idx, slot);
                }
                if hold == 0 && sim.mod_active(idx, C6_HONOR_READY_KEY) {
                    return c6_skill(sim, idx);
                }
                if hold > 0 {
                    return skill_hold(sim, idx);
                }
                skill_tap(sim, idx)
            }
            Action::Burst => {
                if blessing_is_honor(sim, idx) {
                    burst_honor(sim, idx)
                } else {
                    burst_love(sim, idx)
                }
            }
            Action::Dash => {
                if !sim.mod_active(idx, SKILL_HOLD_KEY) {
                    return Ok(sim.default_dash(idx, params));
                }

                // Execute dash CD logic
                sim.apply_dash_cd(idx);

                // consume stamina at end of the dash
                let p = params.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        let req = sim.abil_stam_cost(idx, Action::Dash, &p);
                        sim.use_stam(req, Action::Dash);
                    }),
                    SKILL_DASH_LENGTH,
                );

                let dash_jump_length = sim.dash_to_jump_length(idx);
                let frames = Frames::Dynamic(Rc::new(move |_sim: &Sim, next: Action| {
                    if next == Action::Jump {
                        dash_jump_length
                    } else {
                        SKILL_DASH_LENGTH
                    }
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: SKILL_DASH_LENGTH,
                    can_queue_after: dash_jump_length,
                    state: AnimState::Dash,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
