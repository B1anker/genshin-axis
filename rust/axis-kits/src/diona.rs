use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::mechanics::{shield_type, Shield};
use axis_core::sim::*;
use axis_data::talents::diona as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct DionaKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(19, 30); // N1 -> N2
    t[1] = init_normal_cancel_slice(11, 21); // N2 -> N3
    t[2] = init_normal_cancel_slice(21, 44); // N3 -> N4
    t[3] = init_normal_cancel_slice(10, 21); // N4 -> N5
    t[4] = init_normal_cancel_slice(38, 73); // N5 -> N1
    t
};
const ATTACK_HITMARKS: [i32; 5] = [19, 11, 21, 10, 38];

const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(23); // Aimed Shot
    t[0][DASH] = 15;
    t[0][JUMP] = 15;
    t[1] = init_abil_slice(94); // Fully-Charged Aimed Shot
    t[1][DASH] = 86;
    t[1][JUMP] = 86;
    t
};
const AIMED_HITMARKS: [i32; 2] = [15, 86];

const AIMED_C4_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(58); // Fully-Charged Aimed Shot (C4)
    t[DASH] = 50;
    t[JUMP] = 50;
    t
};
const AIMED_C4_HITMARK: i32 = 50;

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(34); // Tap E -> E
    t[ATTACK] = 33; // Tap E -> N1
    t[BURST] = 33; // Tap E -> Q
    t[DASH] = 11; // Tap E -> D
    t[JUMP] = 11; // Tap E -> J
    t[SWAP] = 16; // Tap E -> Swap
    t
};
const SKILL_PRESS_HITMARK: i32 = 5; // release

const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(49); // Hold E -> E
    t[ATTACK] = 36; // Hold E -> N1
    t[BURST] = 37; // Hold E -> Q
    t[DASH] = 31; // Hold E -> D
    t[JUMP] = 31; // Hold E -> J
    t[SWAP] = 29; // Hold E -> Swap
    t
};
const SKILL_HOLD_HITMARK: i32 = 29; // release

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(64); // Q -> N1/E
    t[DASH] = 43; // Q -> D
    t[JUMP] = 44; // Q -> J
    t[SWAP] = 41; // Q -> Swap
    t
};
const BURST_START: i32 = 58; // Initial Hit

const REVELATION_SKILL_KEY: &str = "diona-revelation-skill";
const REVELATION_ICD_KEY: &str = "diona-revelation-icd";

/// Go reads the `revelation` character param (defaults to 1 when absent).
fn revelation_on(sim: &Sim, idx: usize) -> bool {
    sim.chars[idx].params.get("revelation").copied().unwrap_or(1) > 0
}

fn paw_particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        if sim.rng.float64() < 0.8 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("diona", 1.0, Element::Cryo, delay);
        }
    }))
}

fn paw_shield_cb(idx: usize, shd_hp: f64, skill_src: i32, dur: i32) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        let max_dur = sim.f + dur * 5;
        let f = sim.f;
        let existing = sim.shields.iter().position(|s| s.typ == shield_type::DIONA_SKILL);
        match existing {
            Some(i) => {
                // only extend duration; a paw from a different cast also refreshes HP
                let shd = &mut sim.shields[i];
                if shd.src != skill_src {
                    shd.hp = shd_hp;
                    shd.src = skill_src;
                    shd.expires += dur;
                }
                shd.expires += dur;
                if shd.expires > max_dur {
                    shd.expires = max_dur;
                }
            }
            None => {
                sim.add_shield(Shield {
                    owner: idx,
                    target: -1,
                    name: "Icy Paws (Shield)".to_string(),
                    src: skill_src,
                    typ: shield_type::DIONA_SKILL,
                    ele: Element::Cryo,
                    hp: shd_hp,
                    expires: f + dur, // 15 sec
                    on_overwrite: None,
                });
            }
        }
    }))
}

fn paws_pew_pew(sim: &mut Sim, idx: usize, f: i32, travel: i32, paw_count: usize) {
    let mut bonus = 1.0;
    if paw_count == 5 {
        bonus = 1.75; // bonus if firing off 5
    }
    let talent = char_talent(sim, idx, 1);
    let mut shd_hp = (T::PAWSHIELDPER[talent] * sim.char_max_hp(idx) + T::PAWSHIELDFLAT[talent]) * bonus;
    if sim.chars[idx].cons >= 2 {
        shd_hp *= 1.15;
    }
    let skill_src = sim.f;
    let dur = (T::PAWDUR[talent] * 60.0) as i32;

    let mut ai = AttackInfo::new(idx, "Icy Paw", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::PAW[talent];

    for i in 0..paw_count {
        let cbs = vec![paw_shield_cb(idx, shd_hp, skill_src, dur), paw_particle_cb(idx)];
        let ap = sim.pat_circle_player_to_primary(0.5);
        sim.queue_attack(ai.clone(), ap, 0, travel + f - 5 + i as i32, cbs);
    }
}

fn revelation_on_skill(sim: &mut Sim, idx: usize) {
    if !revelation_on(sim, idx) {
        return;
    }
    sim.add_status(idx, REVELATION_SKILL_KEY, 20 * 60, true);
}

fn revelation_paws(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, REVELATION_SKILL_KEY) {
        return;
    }
    if sim.mod_active(idx, REVELATION_ICD_KEY) {
        return;
    }
    sim.add_status(idx, REVELATION_ICD_KEY, (3.5 * 60.0) as i32, true);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Icy Paw (Revelation)", tag::ELEMENTAL_ART, Element::Cryo);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::PAW[talent];
    for i in 0..3 {
        let ap = sim.pat_circle_player_to_primary(0.5);
        sim.queue_attack(ai.clone(), ap, 0, 5 + i, Vec::new());
    }
}

fn burst_tick(sim: &mut Sim, idx: usize, ai: AttackInfo, snap: Snapshot, tick_ap: AttackPattern, center: Point, heal: f64, hpplus: f64) {
    // attack
    sim.queue_attack_with_snap(ai, snap, tick_ap, 0, Vec::new());
    // heal
    let area = AttackPattern::new_circle(center, 7.0, default_direction(), 360.0);
    if !sim.player_in_shape(&area) {
        return;
    }
    let active = sim.active;
    sim.heal(idx, active, "Drunken Mist", heal, hpplus);
}

fn c6_tick(sim: &mut Sim, idx: usize, center: Point) {
    let area = AttackPattern::new_circle(center, 7.0, default_direction(), 360.0);
    if !sim.player_in_shape(&area) {
        return;
    }
    let active = sim.active;
    if sim.chars[active].hp_ratio > 0.5 {
        // add 200 EM to active char
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[EM] = 200.0;
            Some(st)
        });
        sim.add_stat_mod(active, "diona-c6", 120, true, EM, false, amount, None);
    } else {
        // add healing bonus if hp <= 0.5; bonus only lasts for 120 frames
        sim.add_heal_bonus_mod(active, "diona-c6-healbonus", 120, true, Box::new(|_, _| 0.3));
        let tag_key = format!("c6bonus-{}", sim.chars[active].key);
        sim.chars[idx].tags.insert(tag_key, sim.f + 120);
    }
}

/// The A1 stam mod closure has no sim access, so a per-frame task mirrors whether
/// the Icy Paws shield is up into a shared cell.
fn mirror_a1(sim: &mut Sim, up: Rc<Cell<bool>>) {
    up.set(sim.shield_of_type(shield_type::DIONA_SKILL).is_some());
    sim.add_task(Box::new(move |sim| mirror_a1(sim, up)), 1);
}

fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    // Characters shielded by Icy Paws have their Movement SPD increased by 10% and
    // their Stamina Consumption decreased by 10%.
    let up = Rc::new(Cell::new(false));
    let m = up.clone();
    sim.add_stam_percent_mod("diona-a1", -1, Box::new(move |_a| {
        if m.get() {
            (-0.1, false)
        } else {
            (0.0, false)
        }
    }));
    mirror_a1(sim, up);
}

// A4 is not implemented:
// TODO: Opponents who enter the AoE of Signature Mix have 10% decreased ATK for 15s.

fn c2(sim: &mut Sim, idx: usize) {
    let amount: AttackFn = Box::new(move |_sim, _ci, info, _tk, _is_enemy| {
        if info.attack_tag == tag::ELEMENTAL_ART {
            let mut st = new_stats();
            st[DMG_P] = 0.15;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, "diona-c2", -1, false, amount);
}

fn c6_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    if !revelation_on(sim, idx) {
        return;
    }
    let amount: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[HPP] = 0.25;
        Some(st)
    });
    sim.add_stat_mod(idx, "diona-c6-revelation", -1, false, HPP, false, amount, None);
}

fn burst_area_contains(sim: &Sim, idx: usize) -> bool {
    if sim.ivar(idx, "diona-burst-area-set") == 0 {
        return false;
    }
    let center = Point::new(sim.var(idx, "diona-burst-area-x"), sim.var(idx, "diona-burst-area-y"));
    let area = AttackPattern::new_circle(center, 7.0, default_direction(), 360.0);
    sim.player_in_shape(&area)
}

impl CharacterKit for DionaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if revelation_on(sim, idx) {
            // Go also subscribes the same hook to OnStellarSwirl / OnStellarConduct;
            // stellar reactions are not modelled in the Rust core.
            sim.subscribe(EV_SWIRL_CRYO, "diona-revelation", move |sim, _ev| {
                revelation_paws(sim, idx);
            });
            sim.subscribe(EV_SUPERCONDUCT, "diona-revelation", move |sim, _ev| {
                revelation_paws(sim, idx);
            });
        }
        a1(sim, idx);
        if sim.chars[idx].cons >= 2 {
            c2(sim, idx);
        }
        c6_init(sim, idx);
        Ok(())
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::AUTO[n][talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hitmark = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = params.get("hold").copied().unwrap_or(1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = params.get("travel").copied().unwrap_or(10);
                let weakspot = params.get("weakspot").copied().unwrap_or(0);
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Cryo);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::FULLAIM[talent];
                ai.hit_weak_point = weakspot == 1;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_factor = 0.01;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                if hold < 1 {
                    ai.abil = "Aimed Shot".to_string();
                    ai.element = Element::Physical;
                    ai.mult = T::AIM[talent];
                }
                let c4 = sim.chars[idx].cons >= 4
                    && sim.core_status_duration("diona-q") > 0
                    && burst_area_contains(sim, idx)
                    && hold == 1;
                if c4 {
                    ai.abil.push_str(" (C4)");
                }
                let (frames, can_queue_after) = if c4 {
                    (AIMED_C4_FRAMES, AIMED_C4_HITMARK)
                } else {
                    (AIMED_FRAMES[hold as usize], AIMED_HITMARKS[hold as usize])
                };
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                sim.queue_attack(ai, ap, can_queue_after, can_queue_after + travel, Vec::new());
                Ok(ActionInfo::abil(frames, can_queue_after, AnimState::Aim))
            }
            Action::Skill => {
                let travel = params.get("travel").copied().unwrap_or(10);
                if params.get("hold").copied().unwrap_or(0) == 1 {
                    paws_pew_pew(sim, idx, SKILL_HOLD_HITMARK, travel, 5);
                    sim.set_cd_with_delay(idx, Action::Skill, 900, SKILL_HOLD_HITMARK);
                    revelation_on_skill(sim, idx);
                    Ok(ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_HITMARK, AnimState::Skill))
                } else {
                    paws_pew_pew(sim, idx, SKILL_PRESS_HITMARK, travel, 2);
                    sim.set_cd_with_delay(idx, Action::Skill, 360, SKILL_PRESS_HITMARK);
                    revelation_on_skill(sim, idx);
                    Ok(ActionInfo::abil(
                        SKILL_PRESS_FRAMES,
                        SKILL_PRESS_FRAMES[JUMP], // earliest cancel
                        AnimState::Skill,
                    ))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                // Initial Hit
                let mut ai = AttackInfo::new(idx, "Signature Mix (Initial)", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let ap = sim.pat_circle_player_to_primary(3.0);
                sim.queue_attack(ai.clone(), ap, 0, BURST_START, Vec::new());

                // Ticks
                ai.abil = "Signature Mix (Tick)".to_string();
                ai.mult = T::BURSTDOT[talent];
                let tick_ap = sim.pat_circle_player_to_primary(6.5);
                let snap = sim.make_snapshot(idx, &mut ai);
                let hpplus = snap.stats[HEAL];
                let maxhp = sim.char_max_hp(idx);
                let heal = T::BURSTHEALPER[talent] * maxhp + T::BURSTHEALFLAT[talent];

                // the buff area is a r=7 circle at the field's center
                let e = sim.primary_enemy_idx();
                let center = sim.enemies[e].pos;
                sim.set_var(idx, "diona-burst-area-set", 1.0);
                sim.set_var(idx, "diona-burst-area-x", center.x);
                sim.set_var(idx, "diona-burst-area-y", center.y);

                // apparently lasts for 12.5
                // add burst status for C4 check
                sim.add_core_status("diona-q", 750 + BURST_START);
                // ticks every 2s, first tick at t=2s (relative to field start), then
                // t=4,6,8,10,12; lasts for 12.5s from field start
                for i in 0..6 {
                    let ai = ai.clone();
                    let snap = snap.clone();
                    let tick_ap = tick_ap.clone();
                    sim.add_task(
                        Box::new(move |sim| burst_tick(sim, idx, ai, snap, tick_ap, center, heal, hpplus)),
                        BURST_START + 120 + i * 120,
                    );
                }
                // C6: ticks every 0.5s while the field is up
                if sim.chars[idx].cons >= 6 {
                    for i in 0..25 {
                        sim.add_task(Box::new(move |sim| c6_tick(sim, idx, center)), BURST_START + 30 + i * 30);
                    }
                }
                // C1: 15 energy after ends, flat not affected by ER
                if sim.chars[idx].cons >= 1 {
                    sim.add_task(Box::new(move |sim| sim.add_energy(idx, "diona-c1", 15.0)), BURST_START + 750);
                }

                sim.set_cd_with_delay(idx, Action::Burst, 1200, 41);
                sim.consume_energy(idx, 43);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
