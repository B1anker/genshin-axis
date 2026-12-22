use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::chasca as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ChascaKit {
    party_phec: Vec<Element>,
    party_phec_unique: Vec<Element>,
    bullets_to_fire: [Element; 6],
    bullets_next: [Element; 6],
    bullet_pool: Vec<Element>,
}

impl ChascaKit {
    pub fn new() -> Self {
        ChascaKit {
            party_phec: Vec::new(),
            party_phec_unique: Vec::new(),
            bullets_to_fire: [Element::Anemo; 6],
            bullets_next: [Element::Anemo; 6],
            bullet_pool: Vec::new(),
        }
    }
}

const ATTACK_HITMARKS: [i32; 4] = [10, 8, 20, 39];
const AIMED_HITMARKS: [i32; 2] = [14, 86];
const SKILL_AIM_HITMARKS: [i32; 6] = [4, 7, 10, 13, 16, 19];
const CUMU_LOAD_FRAMES: [i32; 6] = [21, 38, 56, 70, 91, 108];
const CUMU_LOAD_C6: [i32; 6] = [14, 28, 42, 55, 69, 83];
const CUMU_LOAD_C6_INSTANT: [i32; 6] = [1, 2, 2, 3, 3, 4];
const BURST_HITMARK: i32 = 96;
const BURST_NS_FALL: i32 = 102;
const BURST_SECONDARY_HM: [i32; 6] = [103, 139, 147, 153, 157, 160];
const SKILL_HITMARK: i32 = 3;
const SKILL_AIM_CHARGE_DELAY: i32 = 10;
const LOW_PLUNGE_HM: i32 = 50;
const COLLISION_HM: i32 = LOW_PLUNGE_HM - 6;

const A1_DMG_BUFF: [f64; 5] = [0.0, 0.15, 0.35, 0.65, 0.65];
const A1_CONV_CHANCE: [f64; 4] = [0.0, 0.333, 0.667, 1.0];

const PLUNGE_AVAIL_KEY: &str = "chasca-plunge-available";
const C6_KEY: &str = "chasca-c6";
const C6_ICD_KEY: &str = "chasca-c6-icd";

fn go_ele_int(e: Element) -> i32 {
    match e {
        Element::Electro => 1,
        Element::Pyro => 2,
        Element::Cryo => 3,
        Element::Hydro => 4,
        Element::Dendro => 5,
        Element::Quicken => 6,
        Element::Frozen => 7,
        Element::Anemo => 8,
        Element::Geo => 9,
        Element::Physical => 11,
        Element::NoElement => 0,
    }
}

fn ele_from_i32(v: i32) -> Element {
    match v {
        1 => Element::Electro,
        2 => Element::Pyro,
        3 => Element::Cryo,
        4 => Element::Hydro,
        8 => Element::Anemo,
        _ => Element::Anemo,
    }
}

fn store_bullets(sim: &mut Sim, idx: usize, key: &str, arr: &[Element; 6]) {
    for (i, &e) in arr.iter().enumerate() {
        sim.set_var(idx, &format!("{key}_{i}"), go_ele_int(e) as f64);
    }
}

fn load_bullets(sim: &Sim, idx: usize, key: &str) -> [Element; 6] {
    let mut out = [Element::Anemo; 6];
    for i in 0..6 {
        out[i] = ele_from_i32(sim.ivar(idx, &format!("{key}_{i}")));
    }
    out
}

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 4] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 27),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 29),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 53),
            init_normal_cancel_slice(ATTACK_HITMARKS[3], 73),
        ];
        t[0][ATTACK] = 17;
        t[1][ATTACK] = 19;
        t[2][ATTACK] = 36;
        t[3][WALK] = 62;
        t
    };
    &TABLE
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "chasca_particle_icd") != 0 {
            return;
        }
        sim.set_var(idx, "chasca_particle_icd", 1.0);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("chasca", 5.0, Element::Anemo, delay);
    }))
}

fn c2_cb(idx: usize, src: i32) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 || sim.ivar(idx, "chasca_c2_src") == src {
            return;
        }
        sim.set_var(idx, "chasca_c2_src", src as f64);
        let mut ai = AttackInfo::new(idx, "Shining Shadowhunt Shell (C2)", tag::EXTRA, cb.element).with_nightsoul();
        ai.durability = 25.0;
        ai.mult = 4.0;
        let pat = sim.pat_circle_on_primary(5.0);
        sim.queue_attack(ai, pat, 0, 1, Vec::new());
    }))
}

fn c4_cb(idx: usize, src: i32) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 {
            return;
        }
        sim.add_energy(idx, "chasca-c4", 1.5);
        if sim.ivar(idx, "chasca_c4_src") == src {
            return;
        }
        sim.set_var(idx, "chasca_c4_src", src as f64);
        let mut ai = AttackInfo::new(idx, "Radiant Shadowhunt Shell (C4)", tag::EXTRA, cb.element).with_nightsoul();
        ai.durability = 25.0;
        ai.mult = 4.0;
        let pat = sim.pat_circle_on_primary(5.0);
        sim.queue_attack(ai, pat, 0, 1, Vec::new());
    }))
}

const SKILL_CANCEL_FRAMES: [i32; FRAMES_LEN] =
    abil_frames(40, [(ATTACK, 38), (AIM, 38), (LOW_PLUNGE, 2), (BURST, 39), (WALK, 38), (SWAP, 37)]);

/// Frames of an action that turns into the fall once nightsoul runs out, counted from the first check after that.
fn skill_next_frames(sim: &Sim, idx: usize, f: impl Fn(&Sim, Action) -> i32 + 'static, extra: i32) -> Frames {
    let start = sim.chars[idx].time_passed;
    let end = Cell::new(-1);
    Frames::Dynamic(Rc::new(move |s, next| {
        if s.ns_has_blessing(idx) {
            return f(s, next);
        }
        if end.get() < 0 {
            end.set(s.chars[idx].time_passed);
        }
        end.get() - start + SKILL_CANCEL_FRAMES[next.index()] + extra
    }))
}

fn fire_bullets(sim: &mut Sim, idx: usize) {
    if sim.ivar(idx, "chasca_aim_src") < 0 {
        return;
    }
    let charged = sim.ivar(idx, "chasca_charged") as usize;
    let to_fire = load_bullets(sim, idx, "chasca_fire");
    let use_c6 = sim.chars[idx].cons >= 6 && sim.chars[idx].ascension >= 1 && sim.ivar(idx, "chasca_c6_used") != 0;
    if use_c6 {
        sim.set_var(idx, "chasca_c6_used", 0.0);
    }
    let fire_frame = sim.f;
    let area = sim.pat_circle_on_player(None, 10.0);
    let enemy_keys: Vec<i32> = sim.enemies_within_area(&area).into_iter().map(|e| sim.enemies[e].key).collect();
    if enemy_keys.is_empty() {
        sim.set_var(idx, "chasca_charged", 0.0);
        sim.set_var(idx, "chasca_aim_src", -1.0);
        return;
    }
    for i in 0..charged {
        let ele = to_fire[charged - 1 - i];
        let delay = SKILL_AIM_HITMARKS[i];
        let target_key = enemy_keys[i % enemy_keys.len()];
        sim.queue_char_task(
            idx,
            Box::new(move |s| {
                let ts = char_talent(s, idx, 1);
                let mut ai = if ele == Element::Anemo {
                    let mut a = AttackInfo::new(idx, "Shadowhunt Shell", tag::EXTRA, Element::Anemo).with_nightsoul();
                    a.icd_tag = icd_tag::CHASCA_SHADOWHUNT;
                    a.icd_group = icd_group::CHASCA_SHADOWHUNT;
                    a.mult = T::SKILLSHADOWHUNT[ts];
                    a
                } else {
                    let mut a = AttackInfo::new(idx, &format!("Shining Shadowhunt Shell ({})", ele.name()), tag::EXTRA, ele).with_nightsoul();
                    a.icd_tag = icd_tag::CHASCA_SHINING;
                    a.icd_group = icd_group::CHASCA_SHINING;
                    a.mult = T::SKILLSHINING[ts];
                    a
                };
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                let mut snap = snap_for(s, idx, &mut ai);
                if use_c6 {
                    snap.stats[CD] += 1.20;
                }
                let mut cbs = vec![particle_cb(idx)];
                if ele != Element::Anemo && s.chars[idx].cons >= 2 {
                    cbs.push(c2_cb(idx, fire_frame));
                }
                s.queue_attack_with_snap(ai, snap, AttackPattern::single_target(target_key), 0, cbs);
            }),
            delay,
        );
    }
    sim.set_var(idx, "chasca_charged", 0.0);
    sim.set_var(idx, "chasca_aim_src", -1.0);
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    if !sim.ns_has_blessing(idx) {
        return;
    }
    match sim.anim_state {
        AnimState::Aim => {
            sim.queue_char_task(idx, Box::new(move |s| fire_bullets(s, idx)), SKILL_AIM_CHARGE_DELAY);
        }
        AnimState::Idle => {
            sim.swap_cd = 37;
        }
        _ => {}
    }
    sim.ns_exit_blessing(idx);
    sim.ns_clear(idx);
    sim.set_var(idx, "chasca_ns_src", -1.0);
    sim.set_cd(idx, Action::Skill, 390);
    sim.chars[idx].normal_hit_num = 4;
    sim.chars[idx].normal_counter = 0;
    sim.add_status(idx, PLUNGE_AVAIL_KEY, 26, true);
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, val: f64) {
    sim.ns_consume(idx, val);
    if sim.ns_points(idx) < 0.001 {
        exit_nightsoul(sim, idx);
    }
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "chasca_ns_src") != src {
        return;
    }
    reduce_ns_points(sim, idx, 0.8);
    sim.add_task(Box::new(move |s| ns_reduce_task(s, idx, src)), 6);
}

impl ChascaKit {
    fn a1_conversion(&self, sim: &mut Sim, idx: usize) -> Element {
        if sim.chars[idx].ascension < 1 || self.party_phec_unique.is_empty() {
            return Element::Anemo;
        }
        let mut chance = A1_CONV_CHANCE[self.party_phec_unique.len().min(3)];
        if sim.chars[idx].cons >= 1 {
            chance += 0.333;
        }
        if sim.rng.float64() > chance {
            return Element::Anemo;
        }
        let i = sim.rng.intn(self.party_phec_unique.len() as i32) as usize;
        self.party_phec_unique[i]
    }

    fn rand_from_pool(&mut self, sim: &mut Sim) -> Element {
        if self.bullet_pool.is_empty() {
            self.bullet_pool = self.party_phec.clone();
        }
        let ind = sim.rng.intn(self.bullet_pool.len() as i32) as usize;
        let ele = self.bullet_pool[ind];
        let last = self.bullet_pool.len() - 1;
        self.bullet_pool[ind] = self.bullet_pool[last];
        self.bullet_pool.pop();
        ele
    }

    fn load_skill_hold_bullets(&mut self, sim: &mut Sim, idx: usize) {
        std::mem::swap(&mut self.bullets_to_fire, &mut self.bullets_next);
        self.bullet_pool = self.party_phec.clone();
        self.bullets_next[0] = Element::Anemo;
        self.bullets_next[1] = Element::Anemo;
        self.bullets_next[2] = self.a1_conversion(sim, idx);
        if sim.chars[idx].cons >= 1 && self.bullets_next[2] != Element::Anemo && !self.party_phec_unique.is_empty() {
            let i = sim.rng.intn(self.party_phec_unique.len() as i32) as usize;
            self.bullets_next[1] = self.party_phec_unique[i];
        }
        self.bullets_next[3] = if self.party_phec.len() < 3 { Element::Anemo } else { self.rand_from_pool(sim) };
        self.bullets_next[4] = if self.party_phec.len() < 2 { Element::Anemo } else { self.rand_from_pool(sim) };
        self.bullets_next[5] = if self.party_phec.is_empty() { Element::Anemo } else { self.rand_from_pool(sim) };
        store_bullets(sim, idx, "chasca_fire", &self.bullets_to_fire);
        store_bullets(sim, idx, "chasca_next", &self.bullets_next);
    }
}

impl CharacterKit for ChascaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        self.party_phec.clear();
        self.party_phec_unique.clear();
        for ch in &sim.chars {
            match ch.element {
                Element::Pyro | Element::Hydro | Element::Cryo | Element::Electro => {
                    if !self.party_phec_unique.contains(&ch.element) {
                        self.party_phec_unique.push(ch.element);
                    }
                    self.party_phec.push(ch.element);
                }
                _ => {}
            }
        }
        sim.set_var(idx, "chasca_aim_src", -1.0);
        sim.set_var(idx, "chasca_ns_src", -1.0);
        self.load_skill_hold_bullets(sim, idx);

        let unique_len = self.party_phec_unique.len();
        if sim.chars[idx].ascension >= 1 {
            let c2_add = if sim.chars[idx].cons >= 2 { 1 } else { 0 };
            let buff = A1_DMG_BUFF[(unique_len + c2_add).min(4)];
            let amt: AttackFn = Box::new(move |_, _, info, _, _| {
                if info.icd_tag != icd_tag::CHASCA_SHINING {
                    return None;
                }
                let mut st = new_stats();
                st[DMG_P] = buff;
                Some(st)
            });
            sim.add_attack_mod(idx, "chasca-a1", -1, false, amt);
        }

        if sim.chars[idx].ascension >= 4 {
            let unique = self.party_phec_unique.clone();
            sim.subscribe(EV_NIGHTSOUL_BURST, "chasca-a4", move |s, _ev| {
                let ele = if unique.is_empty() {
                    Element::Anemo
                } else {
                    unique[s.rng.intn(unique.len() as i32) as usize]
                };
                let ts = char_talent(s, idx, 1);
                let (abil, mult) = if ele == Element::Anemo {
                    ("Burning Shadowhunt Shell".to_string(), 1.5 * T::SKILLSHADOWHUNT[ts])
                } else {
                    (format!("Burning Shadowhunt Shell ({})", ele.name()), 1.5 * T::SKILLSHINING[ts])
                };
                let mut ai = AttackInfo::new(idx, &abil, tag::EXTRA, ele).with_nightsoul();
                ai.durability = 25.0;
                ai.mult = mult;
                ai.is_deployable = true;
                let pk = s.primary_target_key();
                s.queue_attack(ai, AttackPattern::single_target(pk), 0, 60, Vec::new());
            });
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Swap && sim.ns_points(idx) > 0.0 {
            return Some((false, Failure::SwapCD));
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "bullet1" => Some(Ok(go_ele_int(self.bullets_next[0]) as f64)),
            "bullet2" => Some(Ok(go_ele_int(self.bullets_next[1]) as f64)),
            "bullet3" => Some(Ok(go_ele_int(self.bullets_next[2]) as f64)),
            "bullet4" => Some(Ok(go_ele_int(self.bullets_next[3]) as f64)),
            "bullet5" => Some(Ok(go_ele_int(self.bullets_next[4]) as f64)),
            "bullet6" => Some(Ok(go_ele_int(self.bullets_next[5]) as f64)),
            "nightsoul" => sim.ns_condition(idx, fields),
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
                if sim.ns_has_blessing(idx) {
                    let nc = sim.chars[idx].normal_counter as usize;
                    let t = char_talent(sim, idx, 0);
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Anemo).with_nightsoul();
                    ai.icd_tag = icd_tag::CHASCA_TAP;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][t];
                    let windup = if sim.anim_state == AnimState::NormalAttack { 0 } else { 7 };
                    let ei = sim.primary_enemy_idx();
                    let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                    let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -3.0), dir);
                    let pat = AttackPattern::new_circle(center, 8.0, dir, 120.0);
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if s.ns_has_blessing(idx) {
                                s.queue_attack(ai, pat, 0, 0, Vec::new());
                            }
                        }),
                        windup + 11,
                    );
                    advance_normal(sim, idx);
                    const TAP: [i32; FRAMES_LEN] = abil_frames(39, [(ATTACK, 34), (SKILL, 31), (BURST, 11), (DASH, 11)]);
                    let tap = move |s: &Sim, next: Action| atk_spd_adjust(TAP[next.index()], s.stat(idx, ATK_SPD));
                    return Ok(ActionInfo {
                        frames: skill_next_frames(sim, idx, tap, 0),
                        animation_length: 39,
                        can_queue_after: 1,
                        state: AnimState::NormalAttack,
                        queued: Vec::new(),
                        paused_char: None,
                    });
                }
                let windup = match sim.anim_state {
                    AnimState::NormalAttack | AnimState::Aim => 0,
                    _ => 5,
                };
                let travel = *params.get("travel").unwrap_or(&10);
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
                let pat = AttackPattern::new_box(center, 0.1, 1.0, dir);
                let count = if nc == 2 { 2 } else { 1 };
                // Mirror Go chasca/attack.go `for hitmark := range attackHitmarks[nc]` (index 0..count).
                for hm in 0..count {
                    sim.queue_attack(ai.clone(), pat.clone(), windup + hm, windup + hm + travel, Vec::new());
                }
                let atk_spd = sim.stat(idx, ATK_SPD);
                let table = attack_table();
                let mut fr = [0; FRAMES_LEN];
                for k in 0..FRAMES_LEN {
                    fr[k] = atk_spd_adjust(table[nc][k], atk_spd) + windup;
                }
                let info = ActionInfo {
                    frames: Frames::Abil(fr),
                    animation_length: table[nc][INVALID] + windup,
                    can_queue_after: ATTACK_HITMARKS[nc] + windup,
                    state: AnimState::NormalAttack,
                    queued: Vec::new(),
                    paused_char: None,
                };
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                if sim.ns_has_blessing(idx) {
                    let count = *params.get("bullets").unwrap_or(&6);
                    if !(1..=6).contains(&count) {
                        return Err("bullets must be in 1..=6".into());
                    }
                    if sim.mod_active(idx, C6_KEY) && count < 6 {
                        return Err("bullets must be 6 when c6 instant charge is active".into());
                    }
                    self.load_skill_hold_bullets(sim, idx);
                    let aim_src = sim.f;
                    sim.set_var(idx, "chasca_aim_src", aim_src as f64);
                    if sim.chars[idx].cons >= 6 && sim.chars[idx].ascension >= 1 && sim.mod_active(idx, C6_KEY) {
                        sim.set_var(idx, "chasca_c6_used", 1.0);
                        sim.delete_mod(idx, C6_KEY);
                    }
                    let windup = match sim.anim_state {
                        AnimState::NormalAttack | AnimState::Aim | AnimState::Skill | AnimState::Burst => 0,
                        _ => 11,
                    };
                    let charge_time = |sim: &Sim, n: usize| -> i32 {
                        if sim.chars[idx].cons < 6 {
                            CUMU_LOAD_FRAMES[n - 1]
                        } else if sim.ivar(idx, "chasca_c6_used") != 0 {
                            CUMU_LOAD_C6_INSTANT[n - 1]
                        } else {
                            CUMU_LOAD_C6[n - 1]
                        }
                    };
                    sim.set_var(idx, "chasca_charged", 0.0);
                    let to_fire = self.bullets_to_fire;
                    for i in 1..=(count as usize) {
                        let delay = charge_time(sim, i) + windup;
                        let ele = to_fire[i - 1];
                        sim.queue_char_task(
                            idx,
                            Box::new(move |s| {
                                if s.ivar(idx, "chasca_aim_src") != aim_src {
                                    return;
                                }
                                let c = s.ivar(idx, "chasca_charged") + 1;
                                s.set_var(idx, "chasca_charged", c as f64);
                                if ele != Element::Anemo && s.chars[idx].cons >= 6 && s.chars[idx].ascension >= 1 && !s.mod_active(idx, C6_ICD_KEY) {
                                    s.add_status(idx, C6_ICD_KEY, 180, true);
                                    s.add_status(idx, C6_KEY, 180, true);
                                }
                            }),
                            delay,
                        );
                    }
                    let charge_delay = charge_time(sim, count as usize) + windup;
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            if s.ivar(idx, "chasca_aim_src") == aim_src {
                                fire_bullets(s, idx);
                            }
                        }),
                        charge_delay,
                    );
                    let mut fr = init_abil_slice(charge_delay + 19);
                    fr[AIM] = charge_delay + 18;
                    fr[BURST] = charge_delay + 14;
                    fr[DASH] = charge_delay;
                    return Ok(ActionInfo {
                        frames: skill_next_frames(sim, idx, move |_, next| fr[next.index()], 29),
                        animation_length: charge_delay + 19 + 40,
                        can_queue_after: 1,
                        state: AnimState::Aim,
                        queued: Vec::new(),
                        paused_char: None,
                    });
                }
                let hold = *params.get("hold").unwrap_or(&1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param {hold}"));
                }
                let travel = *params.get("travel").unwrap_or(&10);
                let weakspot = *params.get("weakspot").unwrap_or(&0) == 1;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 0 { "Aimed Shot" } else { "Fully-Charged Aimed Shot" },
                    tag::EXTRA,
                    if hold == 0 { Element::Physical } else { Element::Anemo },
                );
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 0 { T::AIM[t] } else { T::FULLAIM[t] };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                let ei = sim.primary_enemy_idx();
                let dir = calc_direction(sim.player_pos, sim.enemies[ei].pos);
                let center = calc_offset_point(sim.enemies[ei].pos, Point::new(0.0, -0.5), dir);
                let pat = AttackPattern::new_box(center, 0.1, 1.0, dir);
                let hm = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());
                let mut fr = init_abil_slice(if hold == 0 { 26 } else { 96 });
                fr[DASH] = hm;
                fr[JUMP] = hm;
                Ok(ActionInfo::abil(fr, hm, AnimState::Aim))
            }
            Action::Skill => {
                if sim.ns_has_blessing(idx) {
                    exit_nightsoul(sim, idx);
                    return Ok(ActionInfo::abil(SKILL_CANCEL_FRAMES, SKILL_CANCEL_FRAMES[LOW_PLUNGE], AnimState::Skill));
                }
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Spirit Reins, Shadow Hunt", tag::ELEMENTAL_ART, Element::Anemo).with_nightsoul();
                ai.durability = 25.0;
                ai.mult = T::SKILLRESONANCE[t];
                let pat = sim.pat_circle_on_player(None, 5.5);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                sim.ns_enter_blessing(idx, 80.0);
                let src = sim.f;
                sim.set_var(idx, "chasca_ns_src", src as f64);
                sim.add_task(Box::new(move |s| ns_reduce_task(s, idx, src)), 6);
                sim.chars[idx].normal_hit_num = 1;
                sim.chars[idx].normal_counter = 0;
                sim.set_var(idx, "chasca_particle_icd", 0.0);
                sim.set_var(idx, "chasca_c6_used", 0.0);

                let mut fr = init_abil_slice(586 + 37);
                fr[ATTACK] = 6;
                fr[AIM] = 17;
                fr[BURST] = 6;
                fr[SKILL] = 27;
                fr[DASH] = 6;
                let mut info = ActionInfo::abil(fr, fr[ATTACK], AnimState::Skill);
                info.frames = skill_next_frames(sim, idx, move |_, next| fr[next.index()], 0);
                Ok(info)
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Galesplitting Soulseeker Shell", tag::ELEMENTAL_BURST, Element::Anemo).with_nightsoul();
                ai.durability = 25.0;
                ai.mult = T::BURSTGALESPLITTING[t];
                let ap = sim.pat_circle_on_primary(6.0);
                sim.queue_attack(ai.clone(), ap.clone(), BURST_HITMARK, BURST_HITMARK, Vec::new());

                ai.icd_tag = icd_tag::CHASCA_BURST;
                ai.icd_group = icd_group::CHASCA_BURST;
                let enemy_keys: Vec<i32> = sim.enemies_within_area(&ap).into_iter().map(|e| sim.enemies[e].key).collect();
                let mut burst_bullets = Vec::with_capacity(6);
                burst_bullets.extend_from_slice(&self.party_phec);
                burst_bullets.extend_from_slice(&self.party_phec);
                // Go math/rand.Shuffle
                sim.rng.shuffle(&mut burst_bullets);
                let bf = sim.f;
                // Any radiant shell gives the plain ones after it C4 too.
                let has_c4 = sim.chars[idx].cons >= 4 && !burst_bullets.is_empty();
                if !enemy_keys.is_empty() {
                    for i in 0..6 {
                        let cbs = if has_c4 { vec![c4_cb(idx, bf)] } else { Vec::new() };
                        if i < burst_bullets.len() {
                            let ele = burst_bullets[i];
                            ai.abil = format!("Radiant Soulseeker Shell ({})", ele.name());
                            ai.mult = T::BURSTRADIANT[t];
                            ai.element = ele;
                        } else {
                            ai.abil = "Soulseeker Shell".into();
                            ai.mult = T::BURSTSOULSEEKER[t];
                            ai.element = Element::Anemo;
                        }
                        let tk = enemy_keys[i % enemy_keys.len()];
                        let hm = BURST_SECONDARY_HM[i];
                        sim.queue_attack(ai.clone(), AttackPattern::single_target(tk), hm, hm, cbs);
                    }
                }
                sim.set_cd(idx, Action::Burst, 15 * 60);
                sim.consume_energy(idx, 3);
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        if !s.ns_has_blessing(idx) {
                            s.add_status(idx, PLUNGE_AVAIL_KEY, 26, true);
                        }
                    }),
                    BURST_NS_FALL,
                );
                if sim.ns_has_blessing(idx) {
                    let mut fr = init_abil_slice(111);
                    fr[ATTACK] = 106;
                    fr[SKILL] = 104;
                    fr[DASH] = 103;
                    let mut info = ActionInfo::abil(fr, BURST_NS_FALL, AnimState::Burst);
                    info.frames = skill_next_frames(sim, idx, move |_, next| fr[next.index()], 0);
                    return Ok(info);
                }
                let mut fr = init_abil_slice(114);
                fr[ATTACK] = 99;
                fr[AIM] = 100;
                fr[SKILL] = 102;
                fr[DASH] = 101;
                fr[JUMP] = 100;
                fr[SWAP] = 98;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::LowPlunge => {
                if !sim.mod_active(idx, PLUNGE_AVAIL_KEY) {
                    return Err("only plunge after skill ends".into());
                }
                sim.delete_mod(idx, PLUNGE_AVAIL_KEY);
                let t = char_talent(sim, idx, 0);
                if *params.get("collision").unwrap_or(&0) > 0 {
                    let mut cai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
                    cai.mult = T::PLUNGE[t];
                    let cpat = sim.pat_circle_on_player(None, 1.5);
                    sim.queue_attack(cai, cpat, COLLISION_HM, COLLISION_HM, Vec::new());
                }
                let mut ai = AttackInfo::new(idx, "Low Plunge Attack", tag::PLUNGE, Element::Physical);
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[t];
                let pat = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, pat, LOW_PLUNGE_HM, LOW_PLUNGE_HM, Vec::new());
                let mut fr = init_abil_slice(80);
                fr[ATTACK] = 69;
                fr[CHARGE] = 65;
                fr[SKILL] = 66;
                fr[BURST] = 66;
                fr[DASH] = 52;
                fr[SWAP] = 67;
                Ok(ActionInfo::abil(fr, LOW_PLUNGE_HM, AnimState::PlungeAttack))
            }
            Action::Dash => {
                if sim.ns_has_blessing(idx) {
                    reduce_ns_points(sim, idx, 13.3);
                    let mut d = sim.default_dash(idx, params);
                    let dash = d.frames.clone();
                    d.frames = skill_next_frames(sim, idx, move |s, next| dash.get(s, next), 0);
                    d.can_queue_after = 1;
                    return Ok(d);
                }
                Ok(sim.default_dash(idx, params))
            }
            Action::Jump => {
                if sim.ns_has_blessing(idx) {
                    return Err("chasca jump in nightsoul blessing not implemented".into());
                }
                Ok(sim.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
