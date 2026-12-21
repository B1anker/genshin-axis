use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::jahoda as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct JahodaKit;

const ELE_PRIORITY: [Element; 4] = [Element::Pyro, Element::Hydro, Element::Electro, Element::Cryo];
const ATTACK_HITMARKS: [&[i32]; 3] = [&[14], &[15, 29], &[40]];
const AIMED_HITMARKS: [i32; 2] = [15, 85];

const SKILL_WINDUP: i32 = 30;
const SHADOW_PURSUIT_MAX_DUR: i32 = 334;
const FIRST_FLASK_FILL_DELAY: i32 = 7;
const FLASK_FILL_INTERVAL: i32 = 30;
const FLASK_FILL_VALUE: i32 = 20;
const FLASK_FILL_WEAK_VALUE: i32 = 10;
const FLASK_GAUGE_MAX: i32 = 100;
const DRAIN_FLASK_HITMARK: i32 = 4;
const UNFILL_HITMARK: i32 = 4;
const FILL_HITMARK: i32 = 2;
const FIRST_MEOWBALL_HITMARK: i32 = 129;
const MEOWBALL_INTERVAL: i32 = 116;
const SKILL_CD: i32 = 900;
const C1_BOUNCE_HITMARK: i32 = 32;

const SHADOW_PURSUIT_KEY: &str = "jahoda-shadow-pursuit";
const MEOWBALL_KEY: &str = "jahoda-meowball";
const MEOWBALL_ENERGY_KEY: &str = "jahoda-meowball-flat-energy";
const MEOWBALL_ENERGY_ICD_KEY: &str = "jahoda-meowball-flat-energy-icd";
const PARTICLE_ICD_KEY: &str = "jahoda-particle-icd";

const BURST_DUR: i32 = 790;
const BURST_HITMARK: i32 = 43;
const FIRST_ROBOT_HITMARK_DELAY: i32 = 41;
const FIRST_ROBOT_ABSORB_DELAY: i32 = 6;
const ROBOT_ABSORB_INTERVAL: i32 = 41;
const FIRST_HEAL_TICK_DELAY: i32 = 12;
const HEAL_INTERVAL: i32 = 87;
const BURST_CD: i32 = 1080;
const BURST_KEY: &str = "jahoda-burst-dot";
const C4_KEY: &str = "jahoda-c4-flat-energy";
const C6_KEY: &str = "jahoda-c6";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut a = [[0; FRAMES_LEN]; 3];
    a[0] = init_normal_cancel_slice(14, 35);
    a[0][Action::Attack as usize] = 30;
    a[0][Action::Aim as usize] = 30;
    a[1] = init_normal_cancel_slice(29, 52);
    a[1][Action::Attack as usize] = 48;
    a[1][Action::Aim as usize] = 47;
    a[2] = init_normal_cancel_slice(40, 99);
    a[2][Action::Attack as usize] = 88;
    a[2][Action::Aim as usize] = 89;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = init_abil_slice(12 + SKILL_WINDUP);

static SKILL_CANCEL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(48);
    a[Action::Attack as usize] = 43;
    a[Action::Aim as usize] = 42;
    a[Action::Burst as usize] = 42;
    a[Action::Dash as usize] = 41;
    a[Action::Walk as usize] = 44;
    a[Action::Swap as usize] = 41;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(55);
    a[Action::Attack as usize] = 48;
    a[Action::Skill as usize] = 53;
    a[Action::Dash as usize] = 54;
    a[Action::Jump as usize] = 54;
    a[Action::Swap as usize] = 36;
    a
};

fn ele_to_f64(e: Element) -> f64 {
    e as i32 as f64
}
fn f64_to_ele(v: f64) -> Element {
    match v as i32 {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Dendro,
        4 => Element::Electro,
        5 => Element::Cryo,
        6 => Element::Anemo,
        7 => Element::Geo,
        8 => Element::Physical,
        _ => Element::NoElement,
    }
}

fn enemy_aura_in_area(sim: &Sim, area: &AttackPattern, priority: &[Element]) -> Element {
    for &ele in priority {
        for e in 0..sim.enemies.len() {
            if !sim.enemies[e].alive {
                continue;
            }
            if !sim.attack_will_land_enemy(e, area) {
                continue;
            }
            if sim.enemies[e].has_aura(ele) {
                return ele;
            }
        }
    }
    Element::NoElement
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 30, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("jahoda", 4.0, Element::Anemo, delay);
    }))
}

fn meowball_energy_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, MEOWBALL_ENERGY_ICD_KEY) {
            return;
        }
        sim.add_energy(idx, MEOWBALL_ENERGY_KEY, 2.0);
        sim.add_status(idx, MEOWBALL_ENERGY_ICD_KEY, 210, true);
    }))
}

fn make_c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 || !cb.target_is_enemy {
            return;
        }
        if sim.rng.float64() < 0.5 {
            return;
        }
        let orig_e = (cb.target_key - 1).max(0) as usize;
        let area = sim.pat_circle_on_enemy(orig_e, 8.0);
        let others: Vec<usize> = sim
            .enemies_within_area(&area)
            .into_iter()
            .filter(|&e| sim.enemies[e].key != cb.target_key)
            .collect();
        let target_e = if !others.is_empty() {
            let pick = sim.rng.intn(others.len() as i32) as usize;
            others[pick]
        } else {
            orig_e
        };
        let ele = f64_to_ele(sim.var(idx, "flask_absorb"));
        let talent = char_talent(sim, idx, 1);
        let mut ai = AttackInfo::new(idx, "Meowball (C1)", tag::ELEMENTAL_ART, ele);
        ai.icd_tag = icd_tag::JAHODA_CONS;
        ai.icd_group = icd_group::JAHODA_CONS;
        ai.durability = 25.0;
        ai.mult = T::MEOWBALL[talent];
        let pat = sim.pat_circle_on_enemy(target_e, 4.0);
        let travel = sim.ivar(idx, "meowball_travel") + C1_BOUNCE_HITMARK;
        sim.queue_attack(ai, pat, 0, travel, Vec::new());
    }))
}

fn fill_flask(sim: &mut Sim, idx: usize, src: i32, area: AttackPattern) {
    if sim.ivar(idx, "skill_src") != src {
        return;
    }
    let absorbed = f64_to_ele(sim.var(idx, "flask_absorb"));
    let mut prio = Vec::with_capacity(4);
    if absorbed != Element::NoElement {
        prio.push(absorbed);
    }
    for &e in &ELE_PRIORITY {
        if e != absorbed {
            prio.push(e);
        }
    }
    let obj_ele = enemy_aura_in_area(sim, &area, &prio);
    sim.set_var(idx, "pursuit_dur", (sim.f - src) as f64);
    if obj_ele != Element::NoElement {
        let amt = if absorbed == Element::NoElement {
            sim.set_var(idx, "flask_absorb", ele_to_f64(obj_ele));
            FLASK_FILL_VALUE
        } else if obj_ele == absorbed {
            FLASK_FILL_VALUE
        } else {
            FLASK_FILL_WEAK_VALUE
        };
        let next = (sim.ivar(idx, "flask_gauge") + amt).min(FLASK_GAUGE_MAX);
        sim.set_var(idx, "flask_gauge", next as f64);
        if next >= FLASK_GAUGE_MAX {
            sim.add_task(Box::new(move |sim| drain_flask(sim, idx, src)), DRAIN_FLASK_HITMARK);
            return;
        }
    }
    sim.queue_char_task(idx, Box::new(move |sim| fill_flask(sim, idx, src, area)), FLASK_FILL_INTERVAL);
}

fn drain_flask(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src {
        return;
    }
    sim.set_var(idx, "pursuit_dur", (sim.f - src) as f64);
    if sim.mod_active(idx, SHADOW_PURSUIT_KEY) {
        sim.set_cd(idx, Action::Skill, SKILL_CD + SKILL_WINDUP);
        sim.delete_mod(idx, SHADOW_PURSUIT_KEY);
        sim.set_var(idx, "skill_src", -1.0);
    }
    let talent = char_talent(sim, idx, 1);
    if sim.ivar(idx, "flask_gauge") >= FLASK_GAUGE_MAX {
        sim.set_var(idx, "flask_gauge", FLASK_GAUGE_MAX as f64);
        let msrc = sim.f;
        sim.set_var(idx, "meowball_src", msrc as f64);
        let mut ai = AttackInfo::new(idx, "Filled Treasure Flask", tag::ELEMENTAL_ART, Element::Anemo);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.durability = 25.0;
        ai.mult = T::FILLEDFLASK[talent];
        let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 5.0);
        sim.queue_attack(ai, pat, 0, FILL_HITMARK, vec![particle_cb(idx)]);
        if sim.get_moonsign_level() >= 2 {
            // C6
            if sim.chars[idx].cons >= 6 {
                let mut buff = new_stats();
                buff[CR] = 0.05;
                buff[CD] = 0.40;
                for i in 0..sim.chars.len() {
                    if sim.chars[i].moonsign < 1 {
                        continue;
                    }
                    let b = buff;
                    sim.add_stat_mod(i, C6_KEY, 1200, true, NO_STAT, true, Box::new(move |_, _| Some(b)), None);
                }
            }
            sim.add_task(Box::new(move |sim| meowball_tick(sim, idx, msrc)), FIRST_MEOWBALL_HITMARK);
            let ticks = FLASK_GAUGE_MAX / 10;
            sim.add_status(idx, MEOWBALL_KEY, FIRST_MEOWBALL_HITMARK + (ticks - 1) * MEOWBALL_INTERVAL, false);
        }
    } else {
        let mut ai = AttackInfo::new(idx, "Unfilled Treasure Flask", tag::ELEMENTAL_ART, Element::Anemo);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.durability = 25.0;
        ai.mult = T::UNFILLEDFLASK[talent];
        let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 5.0);
        sim.queue_attack(ai, pat, 0, UNFILL_HITMARK, vec![particle_cb(idx)]);
    }
}

fn meowball_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "meowball_src") != src || !sim.mod_active(idx, MEOWBALL_KEY) {
        return;
    }
    let gauge = sim.ivar(idx, "flask_gauge").max(0);
    if gauge <= 0 {
        return;
    }
    sim.add_task(
        Box::new(move |sim: &mut Sim| {
            if sim.ivar(idx, "meowball_src") != src {
                return;
            }
            let g = (sim.ivar(idx, "flask_gauge") - 10).max(0);
            sim.set_var(idx, "flask_gauge", g as f64);
        }),
        0,
    );
    let ele = f64_to_ele(sim.var(idx, "flask_absorb"));
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Meowball", tag::ELEMENTAL_ART, ele);
    ai.durability = 25.0;
    ai.mult = T::MEOWBALL[talent];
    let pat = pat_circle_on_primary(sim, None, 4.0);
    let travel = sim.ivar(idx, "meowball_travel");
    sim.queue_attack(ai, pat, 0, travel, vec![meowball_energy_cb(idx), make_c1_cb(idx)]);
    sim.add_task(Box::new(move |sim| meowball_tick(sim, idx, src)), MEOWBALL_INTERVAL);
}

fn apply_a1_buff(sim: &mut Sim, idx: usize, ele: Element) {
    match ele {
        Element::Pyro => sim.set_var(idx, "a1_dmg_mult", 1.3),
        Element::Hydro => sim.set_var(idx, "a1_heal_mult", 1.2),
        Element::Electro => sim.add_var(idx, "robot_count", 1.0),
        Element::Cryo => {
            let cur = sim.var(idx, "robot_interval");
            sim.set_var(idx, "robot_interval", cur * 0.9);
        }
        _ => {}
    }
}

fn absorb_check_task(sim: &mut Sim, idx: usize, src: i32, robot: i32, area: AttackPattern) {
    if sim.ivar(idx, "burst_src") != src || !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let ele = enemy_aura_in_area(sim, &area, &ELE_PRIORITY);
    let interval = sim.var(idx, "robot_interval");
    if ele == Element::NoElement {
        let retry = (interval / 3.0) as i32;
        sim.add_task(Box::new(move |sim| absorb_check_task(sim, idx, src, robot, area)), retry);
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let dmg_mult = sim.var(idx, "a1_dmg_mult");
    let mut ai = AttackInfo::new(idx, "Purrsonal Coordinated Assistance Robot DMG", tag::ELEMENTAL_BURST, ele);
    ai.icd_group = icd_group::JAHODA_BURST;
    ai.icd_tag = match ele {
        Element::Pyro => icd_tag::ELEMENTAL_BURST_PYRO,
        Element::Hydro => icd_tag::ELEMENTAL_BURST_HYDRO,
        Element::Electro => icd_tag::ELEMENTAL_BURST_ELECTRO,
        Element::Cryo => icd_tag::ELEMENTAL_BURST_CRYO,
        _ => icd_tag::ELEMENTAL_BURST,
    };
    ai.durability = 25.0;
    ai.flat_dmg = T::BURSTSKILL[talent] * total_atk(sim, idx) * dmg_mult;
    if sim.chars[idx].cons >= 4 {
        sim.add_energy(idx, C4_KEY, 4.0);
    }
    sim.add_task(Box::new(move |sim| robot_atk_tick(sim, idx, src, ai)), FIRST_ROBOT_HITMARK_DELAY);
}

fn robot_atk_tick(sim: &mut Sim, idx: usize, src: i32, ai: AttackInfo) {
    if sim.ivar(idx, "burst_src") != src || !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let origin = sim.player_pos;
    let mut cands: Vec<(usize, f64)> = Vec::new();
    for e in 0..sim.enemies.len() {
        if !sim.enemies[e].alive {
            continue;
        }
        let d = sim.enemies[e].pos.sub(origin).mag_sq();
        cands.push((e, d));
    }
    cands.sort_by(|a, b| a.1.total_cmp(&b.1));
    for &(e, _) in cands.iter().take(3) {
        let pat = sim.pat_circle_on_enemy(e, 1.2);
        sim.queue_attack(ai.clone(), pat, 0, 0, Vec::new());
    }
    let interval = sim.var(idx, "robot_interval") as i32;
    sim.add_task(Box::new(move |sim| robot_atk_tick(sim, idx, src, ai)), interval);
}

impl CharacterKit for JahodaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "a1_heal_mult", 1.0);
        sim.set_var(idx, "a1_dmg_mult", 0.0);
        sim.set_var(idx, "flask_absorb", ele_to_f64(Element::NoElement));
        sim.set_var(idx, "a1_highest", ele_to_f64(Element::NoElement));
        sim.set_var(idx, "c2_next", ele_to_f64(Element::NoElement));
        if sim.chars[idx].ascension >= 1 {
            let mut counts = [0i32; 4];
            for c in &sim.chars {
                for (i, &e) in ELE_PRIORITY.iter().enumerate() {
                    if c.element == e {
                        counts[i] += 1;
                    }
                }
            }
            let mut best = 0;
            let mut best_ele = Element::NoElement;
            for (i, &e) in ELE_PRIORITY.iter().enumerate() {
                if counts[i] > best {
                    best = counts[i];
                    best_ele = e;
                }
            }
            sim.set_var(idx, "a1_highest", ele_to_f64(best_ele));
            if sim.chars[idx].cons >= 2 && sim.get_moonsign_level() >= 2 {
                let mut sec = 0;
                let mut sec_ele = Element::NoElement;
                for (i, &e) in ELE_PRIORITY.iter().enumerate() {
                    if e == best_ele {
                        continue;
                    }
                    if counts[i] > sec {
                        sec = counts[i];
                        sec_ele = e;
                    }
                }
                sim.set_var(idx, "c2_next", ele_to_f64(sec_ele));
            }
        }
        Ok(())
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
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for (i, row) in T::ATTACK[nc].iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = 0.01;
                    let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                    let hm = ATTACK_HITMARKS[nc][i];
                    sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                }
                let hitmark = *ATTACK_HITMARKS[nc].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = *params.get("hold").unwrap_or(&1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 1 { "Fully-Charged Aimed Shot" } else { "Aimed Shot" },
                    tag::EXTRA,
                    if hold == 1 { Element::Anemo } else { Element::Physical },
                );
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 1 { T::FULLAIM[talent] } else { T::AIM[talent] };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let pat = pat_box_player_to_primary(sim, Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hm = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                Ok(ActionInfo::abil(init_abil_slice(hm), hm, AnimState::Aim))
            }
            Action::Skill => {
                if sim.mod_active(idx, SHADOW_PURSUIT_KEY) {
                    let src = sim.ivar(idx, "skill_src");
                    sim.add_task(Box::new(move |sim| drain_flask(sim, idx, src)), 0);
                    return Ok(ActionInfo::abil(
                        SKILL_CANCEL_FRAMES,
                        SKILL_CANCEL_FRAMES[Action::Dash as usize],
                        AnimState::Skill,
                    ));
                }
                let travel = *params.get("travel").unwrap_or(&13);
                sim.set_var(idx, "meowball_travel", travel as f64);
                let src = sim.f;
                sim.set_var(idx, "skill_src", src as f64);
                sim.set_var(idx, "meowball_src", -1.0);
                sim.delete_mod(idx, MEOWBALL_KEY);
                sim.set_var(idx, "flask_absorb", ele_to_f64(Element::NoElement));
                sim.set_var(idx, "flask_gauge", 0.0);
                let area = sim.pat_circle_on_player(None, 5.0);
                sim.set_var(idx, "pursuit_dur", SHADOW_PURSUIT_MAX_DUR as f64);
                sim.add_task(
                    Box::new(move |sim: &mut Sim| {
                        sim.add_status(idx, SHADOW_PURSUIT_KEY, SHADOW_PURSUIT_MAX_DUR, false);
                        let a = area.clone();
                        sim.queue_char_task(idx, Box::new(move |sim| fill_flask(sim, idx, src, a)), FIRST_FLASK_FILL_DELAY);
                        sim.add_task(Box::new(move |sim| drain_flask(sim, idx, src)), SHADOW_PURSUIT_MAX_DUR);
                    }),
                    SKILL_WINDUP,
                );
                let frames = Frames::Dynamic(Rc::new(move |sim: &Sim, next: Action| {
                    if src == sim.ivar(idx, "skill_src") {
                        if next == Action::Skill {
                            return SKILL_FRAMES[Action::Skill as usize];
                        }
                        return (sim.f - src) + SKILL_CANCEL_FRAMES[next.index()];
                    }
                    sim.ivar(idx, "pursuit_dur") + SKILL_CANCEL_FRAMES[next.index()]
                }));
                Ok(ActionInfo {
                    frames,
                    animation_length: SKILL_WINDUP + SHADOW_PURSUIT_MAX_DUR + SKILL_CANCEL_FRAMES[Action::Jump as usize],
                    can_queue_after: SKILL_CANCEL_FRAMES[Action::Dash as usize],
                    state: AnimState::Skill,
                    queued: Vec::new(),
                    paused_char: None,
                    on_removed: None,
                })
            }
            Action::Burst => {
                if sim.mod_active(idx, SHADOW_PURSUIT_KEY) {
                    return Err("burst called in skill state".into());
                }
                let src = sim.f;
                sim.set_var(idx, "burst_src", src as f64);
                let area = sim.pat_circle_on_player(None, 5.0);
                sim.set_var(idx, "robot_interval", 140.0);
                sim.add_status(idx, BURST_KEY, BURST_DUR, false);

                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Hidden Aces: Seven Tools of the Hunter", tag::ELEMENTAL_BURST, Element::Anemo);
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 5.0);
                sim.queue_attack(ai, pat, 0, BURST_HITMARK, Vec::new());

                sim.set_var(idx, "robot_count", 2.0);
                if sim.chars[idx].ascension >= 1 {
                    let h = f64_to_ele(sim.var(idx, "a1_highest"));
                    apply_a1_buff(sim, idx, h);
                    if sim.chars[idx].cons >= 2 && sim.get_moonsign_level() >= 2 {
                        let s = f64_to_ele(sim.var(idx, "c2_next"));
                        apply_a1_buff(sim, idx, s);
                    }
                }
                // Heal ticks
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        let mut i = 0;
                        while i < BURST_DUR - FIRST_HEAL_TICK_DELAY {
                            sim.add_task(
                                Box::new(move |sim: &mut Sim| {
                                    if sim.ivar(idx, "burst_src") != src {
                                        return;
                                    }
                                    let active = sim.active;
                                    let heal_mult = sim.var(idx, "a1_heal_mult");
                                    let hb = sim.stat(idx, HEAL);
                                    let atk = total_atk(sim, idx);
                                    if sim.chars[active].hp_ratio > 0.7 {
                                        if sim.chars[idx].ascension >= 4 {
                                            let mut b = new_stats();
                                            b[EM] = 100.0;
                                            sim.add_stat_mod(active, "jahoda-a4", 360, true, EM, false, Box::new(move |_, _| Some(b)), None);
                                        }
                                        let mut low = None;
                                        let mut low_pct = 2.0;
                                        for ci in 0..sim.chars.len() {
                                            if sim.current_hp(ci) <= 0.0 {
                                                continue;
                                            }
                                            if sim.chars[ci].hp_ratio < low_pct {
                                                low_pct = sim.chars[ci].hp_ratio;
                                                low = Some(ci);
                                            }
                                        }
                                        if let Some(l) = low {
                                            let h_off = (T::BURSTADDITIONALHEALFLAT[talent] + T::BURSTADDITIONALHEALPP[talent] * atk) * heal_mult;
                                            sim.heal(idx, l, "Additional Healing", h_off, hb);
                                        }
                                    }
                                    let h = (T::BURSTHEALFLAT[talent] + T::BURSTHEALPP[talent] * atk) * heal_mult;
                                    sim.heal(idx, active, "Purrsonal Coordinated Assistance Robot Healing", h, hb);
                                }),
                                i,
                            );
                            i += HEAL_INTERVAL;
                        }
                    }),
                    FIRST_HEAL_TICK_DELAY,
                );
                if sim.get_moonsign_level() >= 2 {
                    let count = sim.ivar(idx, "robot_count");
                    for r in 0..count {
                        let a = area.clone();
                        sim.add_task(
                            Box::new(move |sim| absorb_check_task(sim, idx, src, r, a)),
                            FIRST_ROBOT_ABSORB_DELAY + ROBOT_ABSORB_INTERVAL * r,
                        );
                    }
                }
                sim.set_cd_with_delay(idx, Action::Burst, BURST_CD, 1);
                sim.consume_energy(idx, 13);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
