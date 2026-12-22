use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::sethos as T;
use axis_gcsl::attr::*;

use super::particle_cb;
use crate::kit::*;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(10, 19);
    t[0][ATTACK] = 17;
    t[0][AIM] = 15;
    t[1] = init_normal_cancel_slice(15, 52 - 17);
    t[1][ATTACK] = 32;
    t[1][AIM] = 45 - 17;
    t[2] = init_normal_cancel_slice(39, 118 - 32 - 17);
    t[2][ATTACK] = 63;
    t
};
const ATTACK_HITMARKS: [&[i32]; 3] = [&[10], &[12, 15], &[39]];
const BURST_KEY: &str = "sethos-burst";
const A4_KEY: &str = "sethos-a4";
const SKILL_ABIL: &str = "Ancient Rite: Thunderous Roar of Sand";
const SKILL_ENERGY_REGEN: f64 = 12.0;
const A4_ICD_KEY: &str = "sethos-a4-icd";
const AIMED_HITMARKS: [i32; 3] = [16, 74, 368];
const START_CHARGE: i32 = 16;
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_abil_slice(26);
    t[0][DASH] = 16;
    t[0][JUMP] = 16;
    t[1] = init_abil_slice(83);
    t[1][DASH] = 74;
    t[1][JUMP] = 74;
    t[2] = init_abil_slice(379);
    t[2][DASH] = 368;
    t[2][JUMP] = 368;
    t
};

struct NormalState {
    abil: String,
    attack_tag: i32,
    icd_tag: u32,
    element: Element,
    flat_dmg: f64,
    ap: AttackPattern,
}

const C2_KEYS: [&str; 3] = ["sethos-c2-consuming", "sethos-c2-regaining", "sethos-c2-burst"];

fn c2_stack(sim: &mut Sim, idx: usize, key: &str) {
    if sim.chars[idx].cons >= 2 {
        st(sim, idx, key, 600);
    }
}

fn c4_cb(sim: &Sim, idx: usize) -> Vec<AttackCallback> {
    if sim.chars[idx].cons < 4 {
        return Vec::new();
    }
    let hits = var(0);
    vec![on_enemy_cb(move |sim| {
        hits.set(hits.get() + 1);
        if hits.get() == 2 {
            for c in all(sim) {
                stat(sim, c, "sethos-c4", 600, &[(EM, 80.0)]);
            }
        }
    })]
}

fn refund_reaction(sim: &mut Sim, idx: usize, actor: usize, abil: &str, source_frame: i32) {
    if actor != idx || abil != SKILL_ABIL {
        return;
    }
    if sim.ivar(idx, "sethos_last_skill_frame") == source_frame {
        return;
    }
    sim.set_var(idx, "sethos_last_skill_frame", source_frame as f64);
    sim.add_energy(idx, "sethos-skill", SKILL_ENERGY_REGEN);
    c2_stack(sim, idx, C2_KEYS[1]);
}

fn subscribe_refund(sim: &mut Sim, idx: usize, ev: usize) {
    sim.subscribe(ev, "sethos-e-refund", move |sim, event| {
        let (actor, abil, sf) = match event {
            Event::Overload {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::ElectroCharged {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::LunarCharged {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::Superconduct {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::StellarConduct {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::SwirlElectro {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::Hyperbloom {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::Quicken {
                actor,
                abil,
                source_frame,
                ..
            }
            | Event::Aggravate {
                actor,
                abil,
                source_frame,
                ..
            } => (*actor, abil.as_str(), *source_frame),
            _ => return,
        };
        refund_reaction(sim, idx, actor, abil, sf);
    });
}

pub fn init(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "sethos_last_skill_frame", -1.0);
    for ev in [
        EV_OVERLOAD,
        EV_ELECTROCHARGED,
        EV_LUNAR_CHARGED,
        EV_SUPERCONDUCT,
        EV_STELLAR_CONDUCT,
        EV_SWIRL_ELECTRO,
        EV_HYPERBLOOM,
        EV_QUICKEN,
        EV_AGGRAVATE,
    ] {
        subscribe_refund(sim, idx, ev);
    }
    if sim.chars[idx].ascension >= 4 {
        sim.add_status(idx, A4_KEY, -1, true);
        sim.set_var(idx, "sethos_a4_count", 0.0);
    }
    if sim.chars[idx].cons >= 1 {
        atk_fn(sim, idx, "sethos-c1", -1, |_, ai, _| {
            (ai.attack_tag == tag::EXTRA && ai.abil == "Shadowpiercing Shot").then(|| sv(&[(CR, 0.15)]))
        });
    }
    if sim.chars[idx].cons >= 2 {
        stat_fn(sim, idx, "sethos-c2", -1, NO_STAT, move |sim| {
            let n = C2_KEYS.iter().filter(|k| on(sim, idx, k)).count().min(2);
            (n > 0).then(|| sv(&[(ELECTRO_P, 0.15 * n as f64)]))
        });
    }
    sim.subscribe(EV_CHARACTER_SWAP, "sethos-exit", move |sim, _ev| {
        sim.delete_mod(idx, BURST_KEY);
    });
}

fn normal(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    let n = sim.chars[idx].normal_counter as usize;
    let travel = *params.get("travel").unwrap_or(&10);
    let talent = char_talent(sim, idx, 0);
    let initial_ap = arrow(sim);
    let state = Rc::new(RefCell::new(NormalState {
        abil: format!("Normal {n}"),
        attack_tag: tag::NORMAL,
        icd_tag: icd_tag::NONE,
        element: Element::Physical,
        flat_dmg: 0.0,
        ap: initial_ap,
    }));
    for (i, &hm) in ATTACK_HITMARKS[n].iter().enumerate() {
        let mult = T::ATTACK[n][i][talent];
        let st = state.clone();
        sim.queue_char_task(
            idx,
            Box::new(move |sim| {
                let mut s = st.borrow_mut();
                let mut cbs = Vec::new();
                if sim.mod_active(idx, BURST_KEY) {
                    s.abil = format!("Dusk Bolt {n}");
                    s.attack_tag = tag::EXTRA;
                    s.icd_tag = icd_tag::ELEMENTAL_BURST;
                    s.element = Element::Electro;
                    s.flat_dmg = T::BURSTEM[char_talent(sim, idx, 2)] * sim.stat(idx, EM);
                    cbs = c4_cb(sim, idx);
                    let ei = sim.primary_enemy_idx();
                    let target_pos = sim.enemies[ei].pos;
                    let dist = sim.player_pos.sub(target_pos).magnitude();
                    s.ap = pat_box_player_to_primary(sim, Some(Point::new(0.0, -dist)), 0.1, 15.0);
                }
                let mut ai = AttackInfo::new(idx, &s.abil, s.attack_tag, s.element);
                ai.icd_tag = s.icd_tag;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.flat_dmg = s.flat_dmg;
                ai.mult = mult;
                let ap = s.ap.clone();
                drop(s);
                sim.queue_attack(ai, ap, 0, travel, cbs);
            }),
            hm,
        );
    }
    let last = *ATTACK_HITMARKS[n].last().unwrap();
    let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
    advance_normal(sim, idx);
    Ok(info)
}

fn a1_calc(sim: &Sim, idx: usize) -> (i32, f64) {
    if sim.chars[idx].ascension < 1 {
        return (0, 0.0);
    }
    let energy = sim.chars[idx].energy.min(20.0);
    ((0.285 * energy * 60.0) as i32, energy)
}

fn a1_consume(sim: &mut Sim, idx: usize, energy: f64, hold: i32) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    match hold {
        1 => sim.add_energy(idx, "sethos-a1", -energy * 0.5),
        2 => sim.add_energy(idx, "sethos-a1", -energy),
        _ => return,
    }
    c2_stack(sim, idx, C2_KEYS[0]);
}

fn a4_summon(sim: &mut Sim, idx: usize) {
    sim.add_status(idx, A4_KEY, -1, true);
    sim.set_var(idx, "sethos_a4_count", 0.0);
}

fn regular_aimed(
    sim: &mut Sim,
    idx: usize,
    params: &HashMap<String, i32>,
    hold: usize,
) -> Result<ActionInfo, String> {
    let (mut skip, energy) = a1_calc(sim, idx);
    let max_skip = AIMED_HITMARKS[hold] - START_CHARGE;
    if skip > max_skip {
        skip = max_skip;
    }
    let travel = *params.get("travel").unwrap_or(&10);
    let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
    let hitmark = AIMED_HITMARKS[hold] - skip;
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 0);
            let mut ai = AttackInfo::new(
                idx,
                "Fully-Charged Aimed Shot",
                tag::EXTRA,
                Element::Electro,
            );
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Pierce;
            ai.durability = 25.0;
            ai.mult = T::FULLAIM[talent];
            ai.hit_weak_point = weakspot;
            ai.hitlag_halt_frames = 0.12 * 60.0;
            ai.hitlag_factor = 0.01;
            ai.hitlag_on_headshot_only = true;
            ai.is_deployable = true;
            if hold == 0 {
                ai.abil = "Aimed Shot".to_string();
                ai.element = Element::Physical;
                ai.mult = T::AIM[talent];
            }
            let ap = arrow(sim);
            sim.queue_attack(ai, ap, 0, travel, Vec::new());
            a1_consume(sim, idx, energy, hold as i32);
        }),
        hitmark,
    );
    let mut fr = [0i32; FRAMES_LEN];
    for i in 0..FRAMES_LEN {
        fr[i] = AIMED_FRAMES[hold][i] - skip;
    }
    Ok(ActionInfo::abil(fr, hitmark, AnimState::Aim))
}

fn shadow_pierce(
    sim: &mut Sim,
    idx: usize,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    let (mut skip, energy) = a1_calc(sim, idx);
    let max_skip = AIMED_HITMARKS[2] - START_CHARGE;
    if skip > max_skip {
        skip = max_skip;
    }
    let travel = *params.get("travel").unwrap_or(&10);
    let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
    let hitmark = AIMED_HITMARKS[2] - skip;
    let done = Rc::new(std::cell::Cell::new(false));
    let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        if !sim.mod_active(idx, A4_KEY) {
            return;
        }
        done.set(true);
        let count = sim.ivar(idx, "sethos_a4_count");
        if count == 0 {
            sim.add_status(idx, A4_KEY, 5 * 60, true);
            if !sim.mod_active(idx, A4_ICD_KEY) {
                sim.add_status(idx, A4_ICD_KEY, 15 * 60, true);
                sim.queue_char_task(idx, Box::new(move |sim| a4_summon(sim, idx)), 15 * 60);
            }
        }
        let new_count = count + 1;
        sim.set_var(idx, "sethos_a4_count", new_count as f64);
        if new_count >= 4 {
            sim.delete_mod(idx, A4_KEY);
        }
    }));
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 0);
            let em = sim.stat(idx, EM);
            let mut ai = AttackInfo::new(idx, "Shadowpiercing Shot", tag::EXTRA, Element::Electro);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Default;
            ai.durability = 50.0;
            ai.mult = T::SHADOWPIERCEATK[talent];
            ai.hit_weak_point = weakspot;
            ai.hitlag_halt_frames = if weakspot { 0.12 * 60.0 } else { 0.0 };
            ai.hitlag_factor = 0.01;
            ai.hitlag_on_headshot_only = true;
            ai.is_deployable = true;
            ai.flat_dmg = T::SHADOWPIERCEEM[talent] * em;
            if sim.mod_active(idx, A4_KEY) {
                ai.flat_dmg += 7.0 * em;
            }
            let ei = sim.primary_enemy_idx();
            let target_pos = sim.enemies[ei].pos;
            let dist = sim.player_pos.sub(target_pos).magnitude();
            let ap = pat_box_player_to_primary(sim, Some(Point::new(0.0, -dist)), 0.1, 15.0);
            a1_consume(sim, idx, energy, 2);
            let mut cbs = vec![cb];
            cbs.extend(c4_cb(sim, idx));
            if sim.chars[idx].cons >= 6 && sim.chars[idx].ascension >= 1 {
                let done = var(false);
                cbs.push(on_enemy_cb(move |sim| {
                    if !done.get() && icd(sim, idx, "sethos-c6-icd", 900) {
                        done.set(true);
                        sim.add_energy(idx, "sethos-c6", energy);
                    }
                }));
            }
            sim.queue_attack(ai, ap, 0, travel, cbs);
        }),
        hitmark,
    );
    let mut fr = [0i32; FRAMES_LEN];
    for i in 0..FRAMES_LEN {
        fr[i] = AIMED_FRAMES[2][i] - skip;
    }
    Ok(ActionInfo::abil(fr, hitmark, AnimState::Aim))
}

fn aimed(sim: &mut Sim, idx: usize, params: &HashMap<String, i32>) -> Result<ActionInfo, String> {
    if sim.mod_active(idx, BURST_KEY) {
        return Err(format!("{}: Cannot aim while in burst", sim.chars[idx].key));
    }
    let hold = *params.get("hold").unwrap_or(&2);
    match hold {
        0 => regular_aimed(sim, idx, params, 0),
        1 => regular_aimed(sim, idx, params, 1),
        2 => shadow_pierce(sim, idx, params),
        other => Err(format!("invalid hold param supplied, got {other}")),
    }
}

fn skill(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, SKILL_ABIL, tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILL[talent];
    let ap = sim.pat_circle_on_player(None, 4.5);
    let cb = particle_cb(
        "sethos",
        Element::Electro,
        "sethos-particle-icd",
        30,
        true,
        2.0,
        0.0,
        0.0,
    );
    sim.queue_attack(ai, ap, 0, 13, vec![cb]);
    sim.set_cd_with_delay(idx, Action::Skill, 8 * 60, 10);
    let mut fr = init_abil_slice(38);
    fr[ATTACK] = 28;
    fr[SKILL] = 32;
    fr[BURST] = 28;
    fr[DASH] = 27;
    fr[JUMP] = 27;
    fr[WALK] = 25;
    fr[SWAP] = 30;
    Ok(ActionInfo::abil(fr, fr[WALK], AnimState::Skill))
}

fn burst(sim: &mut Sim, idx: usize) -> Result<ActionInfo, String> {
    sim.add_status(idx, BURST_KEY, 8 * 60, true);
    c2_stack(sim, idx, C2_KEYS[2]);
    sim.set_cd(idx, Action::Burst, 15 * 60);
    sim.consume_energy(idx, 7);
    let fr = init_abil_slice(50);
    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
}

pub fn action(
    sim: &mut Sim,
    idx: usize,
    action: Action,
    params: &HashMap<String, i32>,
) -> Result<ActionInfo, String> {
    match action {
        Action::Attack => normal(sim, idx, params),
        Action::Aim => aimed(sim, idx, params),
        Action::Skill => skill(sim, idx),
        Action::Burst => burst(sim, idx),
        other => make_ability(other),
    }
}
