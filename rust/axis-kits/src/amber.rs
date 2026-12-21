use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::amber as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct AmberKit;

const MANUAL_EXPLOSION_ABIL: &str = "Baron Bunny (Manual Explosion)";
const SKILL_START: i32 = 5; // cd start and bunny release frame on tap e
const BUNNY_LAND: i32 = 45; // bunny land/spawn on tap e
const BUNNY_DURATION: i32 = 484;
const C1_DELAY: i32 = 9; // C1 arrow comes out 9f after the normal one
const AIMED_HITMARKS: [i32; 2] = [15, 86];
const BURST_START: i32 = 72; // hitmark of the first tick

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(14, 26); // N1 -> N2
    t[1] = init_normal_cancel_slice(10, 22); // N2 -> N3
    t[2] = init_normal_cancel_slice(27, 37); // N3 -> N4
    t[3] = init_normal_cancel_slice(26, 34); // N4 -> N5
    t[4] = init_normal_cancel_slice(26, 60); // N5 -> N1
    t
};
const ATTACK_HITMARKS: [i32; 5] = [14, 10, 27, 26, 26];

const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(25);
    t[0][DASH] = 15;
    t[0][JUMP] = 15;
    t[1] = init_abil_slice(96);
    t[1][DASH] = 86;
    t[1][JUMP] = 86;
    t
};

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(33); // E -> E (C1 only)
    f[ATTACK] = 32; // E -> N1
    f[BURST] = 32; // E -> Q
    f[DASH] = 8; // E -> D
    f[JUMP] = 8; // E -> J
    f[SWAP] = 23; // E -> Swap
    f
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(111); // Q -> N1/E
    f[DASH] = 57; // Q -> D
    f[JUMP] = 58; // Q -> J
    f[WALK] = 62; // Q -> Walk
    f[SWAP] = 60; // Q -> Swap
    f
};

fn bunny_slot_key(slot: &str) -> String {
    format!("amber_bunny_{slot}")
}

fn bunny_manual_key(slot: &str) -> String {
    format!("amber_bunny_{slot}_manual")
}

fn bunny_seq_key(slot: &str) -> String {
    format!("amber_bunny_{slot}_seq")
}

fn bunny_slots() -> [&'static str; 2] {
    ["a", "b"]
}

/// Oldest alive bunny slot (Go `c.bunnies[0]`), or `None` if there are no bunnies.
fn oldest_bunny(sim: &Sim, idx: usize) -> Option<&'static str> {
    let mut best: Option<(&'static str, i32)> = None;
    for slot in bunny_slots() {
        if sim.ivar(idx, &bunny_slot_key(slot)) == 0 {
            continue;
        }
        let seq = sim.ivar(idx, &bunny_seq_key(slot));
        if best.map(|(_, s)| seq < s).unwrap_or(true) {
            best = Some((slot, seq));
        }
    }
    best.map(|(slot, _)| slot)
}

/// Alive bunny slots ordered oldest first (Go `c.bunnies`).
fn alive_bunny_slots(sim: &Sim, idx: usize) -> Vec<&'static str> {
    let mut v: Vec<(&'static str, i32)> = bunny_slots()
        .into_iter()
        .filter(|slot| sim.ivar(idx, &bunny_slot_key(slot)) != 0)
        .map(|slot| (slot, sim.ivar(idx, &bunny_seq_key(slot))))
        .collect();
    v.sort_by_key(|(_, seq)| *seq);
    v.into_iter().map(|(slot, _)| slot).collect()
}

/// Go `info.CalcRandomPointFromCenter` (rejection sampling inside the unit circle).
fn calc_random_point_from_center(sim: &mut Sim, center: Point, min_r: f64, max_r: f64) -> Point {
    loop {
        let px = -1.0 + sim.rng.float64() * 2.0;
        let py = -1.0 + sim.rng.float64() * 2.0;
        let p = Point::new(px, py);
        if p.mag_sq() <= 1.0 {
            let min_sq = min_r * min_r;
            let max_sq = max_r * max_r;
            let r = (min_sq + sim.rng.float64() * (max_sq - min_sq)).sqrt();
            let p = if px == 0.0 && py == 0.0 { Point::new(0.0, 1.0) } else { p };
            let factor = r / p.magnitude();
            return p.mul(Point::new(factor, factor)).add(center);
        }
    }
}

fn bunny_particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("amber", 4.0, Element::Pyro, delay);
    }))
}

/// Go `Bunny.explode`: queue the stored explosion attack 1f after kill/expiry.
fn bunny_explode(sim: &mut Sim, idx: usize, slot: &str, mut ae: AttackEvent) {
    if sim.ivar(idx, &bunny_manual_key(slot)) != 0 {
        ae.info.abil = MANUAL_EXPLOSION_ABIL.to_string();
    }
    sim.queue_dmg(ae, 1);
    sim.set_var(idx, &bunny_slot_key(slot), 0.0);
    sim.set_var(idx, &bunny_manual_key(slot), 0.0);
}

fn make_bunny(sim: &mut Sim, idx: usize) {
    // Bunny is offset 1.3-1.5m in the Y direction for Tap E.
    let bunny_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 1.4), sim.player_dir);
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Baron Bunny", tag::ELEMENTAL_ART, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 260.0;
    ai.durability = 50.0;
    ai.mult = T::BUNNYEXPLODE[talent];
    let snap = snap_for(sim, idx, &mut ai);
    let pat = sim.pat_circle_on_player(None, 3.0);
    let mut ae = AttackEvent::new_blank();
    ae.info = ai;
    ae.pattern = pat;
    ae.snapshot = snap;
    ae.source_frame = sim.f;
    ae.callbacks = vec![bunny_particle_cb(idx)];

    let slot = match bunny_slots().into_iter().find(|s| sim.ivar(idx, &bunny_slot_key(s)) == 0) {
        Some(s) => s,
        None => return,
    };
    sim.set_var(idx, &bunny_seq_key(slot), sim.f as f64);
    sim.set_var(idx, &bunny_slot_key(slot), -1.0); // placeholder until the gadget slot is known

    let mut g = Gadget::new(bunny_pos, 1.0, axis_core::mechanics::gadget_typ::BARON_BUNNY);
    g.owner = idx;
    g.duration = BUNNY_DURATION;
    g.src = sim.f;
    g.kind = 2; // neither guoba (0) nor dendro core (1)
    let ae_kill = ae.clone();
    let ae_expiry = ae;
    let slot_kill = slot;
    let slot_expiry = slot;
    g.on_kill = Some(Box::new(move |sim: &mut Sim, _| bunny_explode(sim, idx, slot_kill, ae_kill)));
    g.on_expiry = Some(Box::new(move |sim: &mut Sim, _| bunny_explode(sim, idx, slot_expiry, ae_expiry)));
    let gi = sim.add_gadget_typed(g);
    // store gadget slot + 1 so slot 0 is never mistaken for "no bunny"
    sim.set_var(idx, &bunny_slot_key(slot), (gi + 1) as f64);
}

fn manual_explode(sim: &mut Sim, idx: usize) {
    // do nothing if there are no bunnies; only explode the first bunny
    let slot = match oldest_bunny(sim, idx) {
        Some(s) => s,
        None => return,
    };
    sim.set_var(idx, &bunny_manual_key(slot), 1.0);
    let gi = sim.ivar(idx, &bunny_slot_key(slot)) as usize - 1;
    sim.kill_gadget(gi);
}

/// C2: explode all bunnies within 3m of the overloaded target (Go overloadExplode).
fn overload_explode(sim: &mut Sim, idx: usize, enemy: usize) {
    let target_pos = sim.enemies[enemy].pos;
    let pat = AttackPattern::new_circle(target_pos, 3.0, default_direction(), 360.0);
    for slot in alive_bunny_slots(sim, idx) {
        let gi = sim.ivar(idx, &bunny_slot_key(slot)) as usize - 1;
        if sim.attack_will_land_gadget(gi, &pat) {
            sim.set_var(idx, &bunny_manual_key(slot), 1.0);
            sim.kill_gadget(gi);
        }
    }
}

/// A4: aimed shot hits on weak points grant 15% ATK for 10s (once per shot).
fn make_a4_cb(idx: usize, hit_weak_point: bool) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !hit_weak_point {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.15;
            Some(st)
        });
        sim.add_stat_mod(idx, "amber-a4", 600, true, ATKP, false, amount, None);
    }))
}

#[allow(clippy::too_many_arguments)]
fn spawn_arrow(
    sim: &mut Sim,
    ai: &AttackInfo,
    snap: &Snapshot,
    center: Point,
    radius: f64,
    min_r: f64,
    delay: i32,
) {
    let arrow_pos = calc_random_point_from_center(sim, center, min_r, radius);
    let pat = AttackPattern::new_circle(arrow_pos, radius, default_direction(), 360.0);
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, BURST_START + delay, Vec::new());
}

impl CharacterKit for AmberKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // A1: Fiery Rain CRIT Rate +10% and AoE widened by 30%.
        if sim.chars[idx].ascension >= 1 {
            let amount: AttackFn = Box::new(|_, _, info: &AttackInfo, _, _| {
                if info.attack_tag == tag::ELEMENTAL_BURST {
                    let mut st = new_stats();
                    st[CR] = 0.1;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "amber-a1", -1, false, amount);
            sim.set_var(idx, "amber_burst_radius", 2.0 * 1.3);
        } else {
            sim.set_var(idx, "amber_burst_radius", 2.0);
        }
        if sim.chars[idx].cons >= 2 {
            // C2: manual detonation deals 200% additional DMG.
            let amount: AttackFn = Box::new(|_, _, info: &AttackInfo, _, _| {
                if info.attack_tag == tag::ELEMENTAL_ART && info.abil == MANUAL_EXPLOSION_ABIL {
                    let mut st = new_stats();
                    st[DMG_P] = 2.0;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "amber-c2", -1, false, amount);
            // C2: explode all bunnies on an overload triggered by Amber's aimed shot
            // (the triggering attack carries the Extra tag).
            sim.subscribe(EV_OVERLOAD, "amber-bunny-explode-overload", move |sim, ev| {
                let Event::Overload { enemy, actor, attack_tag, .. } = ev else { return };
                if sim.var(idx, "amber_bunny_a") == 0.0 && sim.var(idx, "amber_bunny_b") == 0.0 {
                    return;
                }
                if *actor != idx {
                    return;
                }
                if *attack_tag != tag::EXTRA {
                    return;
                }
                overload_explode(sim, idx, *enemy);
            });
        }
        if sim.chars[idx].cons >= 4 {
            let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
            cd.additional = 1;
            cd.max_charges = 2;
            cd.charges = 2;
        }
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
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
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
                let bunny = params.get("bunny").copied().unwrap_or(0);
                let hitmark = AIMED_HITMARKS[hold as usize];

                // only works for fully-charged aimed shot
                if sim.chars[idx].cons >= 2 && bunny != 0 && hold == 1 {
                    // explode the first bunny
                    sim.add_task(Box::new(move |sim| manual_explode(sim, idx)), hitmark + travel);
                    // also don't do any dmg since we're shooting at bunny
                    return Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hitmark, AnimState::Aim));
                }

                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Pyro);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 50.0;
                ai.mult = T::FULLAIM[talent];
                ai.hit_weak_point = weakspot == 1;
                if hold < 1 {
                    ai.abil = "Aimed Shot".to_string();
                    ai.element = Element::Physical;
                    ai.mult = T::AIM[talent];
                }

                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let mut cbs = Vec::new();
                if sim.chars[idx].ascension >= 4 {
                    cbs.push(make_a4_cb(idx, weakspot == 1));
                }
                sim.queue_attack(ai.clone(), ap.clone(), hitmark, hitmark + travel, cbs);

                if sim.chars[idx].cons >= 1 {
                    ai.mult = 0.2 * ai.mult;
                    ai.abil = "Aimed Shot (C1)".to_string();
                    sim.queue_attack(ai, ap, hitmark + C1_DELAY, hitmark + C1_DELAY + travel, Vec::new());
                }

                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hitmark, AnimState::Aim))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0);
                sim.add_task(Box::new(move |sim| make_bunny(sim, idx)), BUNNY_LAND + hold);
                if sim.chars[idx].cons >= 4 {
                    sim.set_cd_with_delay(idx, Action::Skill, 720, SKILL_START + hold);
                } else {
                    sim.set_cd_with_delay(idx, Action::Skill, 900, SKILL_START + hold);
                }
                Ok(ActionInfo::abil_offset(SKILL_FRAMES, hold, SKILL_START + hold, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Fiery Rain", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::AMBER;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::BURSTTICK[talent];
                let snap = snap_for(sim, idx, &mut ai);

                let radius = sim.var(idx, "amber_burst_radius");
                let center = sim.enemies[sim.primary_enemy_idx()].pos;
                // 2sec duration, arrows every .4s / .6s / .2s at a random position
                // (Go loop order matters for the RNG stream)
                for i in (24..=120).step_by(24) {
                    spawn_arrow(sim, &ai, &snap, center, radius, radius, i);
                }
                for i in (36..=120).step_by(36) {
                    spawn_arrow(sim, &ai, &snap, center, radius, radius, i);
                }
                // spawn arrow between 0.1m and burstRadius from burst center
                for i in (12..=120).step_by(12) {
                    spawn_arrow(sim, &ai, &snap, center, radius, 0.1, i);
                }

                if sim.chars[idx].cons >= 6 {
                    for ci in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[ATKP] = 0.15;
                            Some(st)
                        });
                        sim.add_stat_mod(ci, "amber-c6", 900, true, ATKP, false, amount, None);
                    }
                }

                sim.set_cd_with_delay(idx, Action::Burst, 720, 56);
                sim.consume_energy(idx, 59);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
