use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::prune as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct PruneKit;

const PARTICLE_ICD_KEY: &str = "prune-particle-icd";
const SKILL_RECAST_WINDOW_KEY: &str = "prune-skill-recast-window";
const SKILL_SWIRL_CHECK_ICD_KEY: &str = "prune-skill-swirl-check-icd";
const SKILL_ABIL: &str = "Ring-A-Ding-Ding! Hexhunter Chime DMG";
const CONVERT_ABIL: &str = "Clang Clang! Witch-tribution Comes! DMG";
const BURST_ABIL: &str = "The Bell Tolls! The Hunt Is On!";
const BURST_TICK_ABIL: &str = "Witchlure Bell";
const BURST_KEY: &str = "prune-burst";
const A1_SWIRL_CHECK_ICD_KEY: &str = "prune-a1-swirl-check-icd";
const A1_ABIL: &str = "Banehunter Oathhammer (A1)";
const A4_KEY: &str = "prune-tolling-rally";
const C1_ICD_KEY: &str = "prune-c1-icd";
const C4_ICD_KEY: &str = "prune-c4-icd";
const C6_WINDOW_KEY: &str = "prune-c6-window";
const C6_ACTIVE_BUFF_KEY: &str = "prune-c6-active-buff";

// Go's press frames func returns 28 for a queued skill recast while the recast
// window is open (skill.go:118-124). The Rust Frames enum has no dynamic variant,
// so the swirl hook patches the active skill action's frame table instead.
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(59);
    t[ATTACK] = 56;
    t[SKILL] = 41;
    t[BURST] = 28;
    t[DASH] = 28;
    t[JUMP] = 29;
    t[WALK] = 44;
    t[SWAP] = 27;
    t
};
const SKILL_FRAMES_RECAST: [i32; FRAMES_LEN] = {
    let mut t = SKILL_FRAMES;
    t[SKILL] = 28;
    t
};

const SKILL_CONVERT_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(82);
    t[ATTACK] = 65;
    t[CHARGE] = 76;
    t[SKILL] = 69;
    t[BURST] = 67;
    t[DASH] = 67;
    t[JUMP] = 66;
    t[SWAP] = 65;
    t
};

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(82);
    t[ATTACK] = 73;
    t[SKILL] = 72;
    t[DASH] = 74;
    t[JUMP] = 73;
    t[WALK] = 73;
    t[SWAP] = 71;
    t
};

// hitmark frame, includes CA windup
const CHARGE_HITMARK: i32 = 46;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(116);
    t[ATTACK] = 96;
    t[CHARGE] = 97;
    t[SKILL] = 97;
    t[BURST] = 97;
    t[DASH] = CHARGE_HITMARK;
    t[JUMP] = CHARGE_HITMARK;
    t[SWAP] = 95;
    t
};

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(19, 47);
    t[0][ATTACK] = 23;
    t[0][WALK] = 43;
    t[1] = init_normal_cancel_slice(24, 54);
    t[1][ATTACK] = 49;
    t[1][CHARGE] = 50;
    t[2] = init_normal_cancel_slice(42, 84);
    t[2][ATTACK] = 63;
    t
};
const ATTACK_HITMARKS: [i32; 3] = [19, 24, 42];
const ATTACK_POISE_DMG: [f64; 3] = [54.7, 54.3, 76.5];
const ATTACK_OFFSETS: [[f64; 2]; 3] = [[0.0, 0.5], [0.0, 0.5], [0.0, 0.85]];
const ATTACK_RADIUS: [f64; 3] = [1.6, 1.6, 2.3];

const REACTION_EVENTS: [usize; 20] = [
    EV_OVERLOAD,
    EV_SUPERCONDUCT,
    EV_MELT,
    EV_VAPORIZE,
    EV_FROZEN,
    EV_ELECTROCHARGED,
    EV_SWIRL_ELECTRO,
    EV_SWIRL_PYRO,
    EV_SWIRL_HYDRO,
    EV_SWIRL_CRYO,
    EV_CRYSTALLIZE_ELECTRO,
    EV_CRYSTALLIZE_HYDRO,
    EV_CRYSTALLIZE_CRYO,
    EV_CRYSTALLIZE_PYRO,
    EV_AGGRAVATE,
    EV_SPREAD,
    EV_QUICKEN,
    EV_BLOOM,
    EV_BURNING,
    EV_SHATTER,
];

fn ele_from(v: f64) -> Element {
    match v as i32 {
        1 => Element::Pyro,
        2 => Element::Hydro,
        3 => Element::Dendro,
        4 => Element::Electro,
        5 => Element::Cryo,
        6 => Element::Anemo,
        7 => Element::Geo,
        _ => Element::NoElement,
    }
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 18, false);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("prune", 5.0, Element::Anemo, delay);
    }))
}

fn make_a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 4 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        let atk = sim.non_extra_stat(idx, BASE_ATK) * (1.0 + sim.non_extra_stat(idx, ATKP))
            + sim.non_extra_stat(idx, ATK);
        let dmgp = ((atk - 2000.0).max(0.0) * 0.00025).min(0.5);
        sim.set_var(idx, "prune_a4_dmgp", dmgp);
        for ci in 0..sim.chars.len() {
            if ci == idx {
                continue; // nothing for prune
            }
            let amount: AttackFn = Box::new(move |sim, _ci, info: &AttackInfo, _target, _is_enemy| {
                match info.attack_tag {
                    tag::ELEMENTAL_BURST
                    | tag::ELEMENTAL_ART
                    | tag::ELEMENTAL_ART_HOLD
                    | tag::NORMAL
                    | tag::EXTRA
                    | tag::PLUNGE => {}
                    _ => return None,
                }
                let mut st = new_stats();
                st[DMG_P] = sim.var(idx, "prune_a4_dmgp");
                Some(st)
            });
            sim.add_attack_mod(ci, A4_KEY, 5 * 60, true, amount);
        }
    }))
}

fn make_c1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 1 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, C1_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C1_ICD_KEY, 108, false);
        sim.add_energy(idx, "prune-c1", 2.0);
    }))
}

fn make_c2_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if !sim.mod_active(idx, BURST_KEY) {
            return;
        }
        let atkp = (sim.var(idx, "prune_c2_atkp") + 0.05).min(0.40);
        sim.set_var(idx, "prune_c2_atkp", atkp);
    }))
}

/// Go Combat.ClosestEnemyWithinArea: alive enemies inside the pattern, closest to
/// the pattern center first (ties keep enemy order).
fn closest_enemy_within_area(sim: &Sim, pat: &AttackPattern, center: Point) -> Option<usize> {
    let mut best: Option<usize> = None;
    let mut best_d = f64::INFINITY;
    for e in 0..sim.enemies.len() {
        if !sim.attack_will_land_enemy(e, pat) {
            continue;
        }
        let d = center.sub(sim.enemies[e].pos).mag_sq();
        if d < best_d {
            best_d = d;
            best = Some(e);
        }
    }
    best
}

fn burst_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "prune_burst_src") != src {
        return;
    }
    if !sim.mod_active(idx, BURST_KEY) {
        return;
    }
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, BURST_TICK_ABIL, tag::ELEMENTAL_BURST, Element::Anemo);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.durability = 25.0;
    ai.mult = T::BURSTDOT[talent];
    let detection = sim.pat_circle_on_player(None, 10.0);
    let target = closest_enemy_within_area(sim, &detection, sim.player_pos);
    let Some(target) = target else {
        return;
    };
    let pat = sim.pat_circle_on_enemy(target, 1.6);
    sim.queue_attack(ai, pat, 0, 0, vec![make_c2_cb(idx)]);
    sim.add_task(Box::new(move |sim| burst_tick(sim, idx, src)), 117);
}

fn c4_ricochet(sim: &mut Sim, idx: usize, cb: &AttackCB, ele: Element, attack_tag: i32) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    if !cb.target_is_enemy {
        return;
    }
    // C4 has 0.1s ICD
    if sim.mod_active(idx, C4_ICD_KEY) {
        return;
    }
    sim.add_status(idx, C4_ICD_KEY, 6, false);

    // default to ricocheting onto the enemy that the hammer hit
    let hit = (cb.target_key - 1).max(0) as usize;
    let mut target = hit;
    // prefer a different nearby enemy when one exists, the exact radius of detection is unknown
    let around = sim.pat_circle_on_enemy(hit, 8.0);
    let candidates: Vec<usize> = sim
        .enemies_within_area(&around)
        .into_iter()
        .filter(|&e| e != hit)
        .collect();
    if !candidates.is_empty() {
        let n = sim.rng.intn(candidates.len() as i32) as usize;
        target = candidates[n];
    }

    // Go reuses the triggering attack's snapshot (a.AttackEvent.Snapshot).
    let mut ai = AttackInfo::new(idx, "Banehunter Oathhammer Ricochet (C4)", attack_tag, ele);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 15.0;
    ai.durability = 0.0;
    ai.mult = 0.8;
    let snap = cb.event.snapshot.clone();
    let pat = sim.pat_circle_on_enemy(target, 1.5);
    sim.queue_attack_with_snap(
        ai,
        snap,
        pat,
        63,
        vec![make_a4_cb(idx), make_c1_cb(idx), make_c2_cb(idx)],
    );
}

// Hexerei (Go asc.go hexInit): any reaction triggered by a Hexerei character under
// Tolling Rally grants prune 60% ATK; swirls also grant the triggerer 30% ATK.
fn subscribe_hex(sim: &mut Sim, idx: usize) {
    if !crate::hexerei_enabled("prune", &sim.chars[idx].params) {
        return;
    }
    let hex_count = sim
        .chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32;
    if hex_count < 2 {
        return;
    }
    let events: [(usize, bool); 23] = [
        (EV_OVERLOAD, false),
        (EV_SUPERCONDUCT, false),
        (EV_MELT, false),
        (EV_VAPORIZE, false),
        (EV_FROZEN, false),
        (EV_ELECTROCHARGED, false),
        (EV_SWIRL_ELECTRO, true),
        (EV_SWIRL_PYRO, true),
        (EV_SWIRL_HYDRO, true),
        (EV_SWIRL_CRYO, true),
        (EV_CRYSTALLIZE_ELECTRO, false),
        (EV_CRYSTALLIZE_HYDRO, false),
        (EV_CRYSTALLIZE_CRYO, false),
        (EV_CRYSTALLIZE_PYRO, false),
        (EV_AGGRAVATE, false),
        (EV_SPREAD, false),
        (EV_QUICKEN, false),
        (EV_BLOOM, false),
        (EV_BURNING, false),
        (EV_SHATTER, false),
        (EV_LUNAR_CHARGED, false),
        (EV_LUNAR_BLOOM, false),
        (EV_LUNAR_CRYSTALLIZE, false),
    ];
    for (evt, is_swirl) in events {
        sim.subscribe(evt, "prune-hex", move |sim, ev| {
            let actor = match ev {
                Event::Overload { actor, .. }
                | Event::Superconduct { actor, .. }
                | Event::Melt { actor, .. }
                | Event::Vaporize { actor, .. }
                | Event::Frozen { actor, .. }
                | Event::ElectroCharged { actor, .. }
                | Event::Swirl { actor, .. }
                | Event::Crystallize { actor, .. }
                | Event::Catalyze { actor, .. }
                | Event::Burning { actor, .. }
                | Event::Shatter { actor, .. }
                | Event::LunarCharged { actor, .. }
                | Event::LunarBloom { actor, .. }
                | Event::LunarCrystallize { actor, .. } => *actor,
                _ => return,
            };
            // triggerer must be a hexerei character affected by tolling rally
            if !crate::hexerei_enabled(&sim.chars[actor].key, &sim.chars[actor].params) {
                return;
            }
            if !sim.mod_active(actor, A4_KEY) {
                return;
            }
            // any qualifying reaction grants prune's self buff
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.60;
                Some(st)
            });
            sim.add_stat_mod(idx, "prune-hex-self-buff", 5 * 60, true, ATKP, false, amount, None);
            // only swirl grants the triggering character's team buff
            if !is_swirl {
                return;
            }
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATKP] = 0.30;
                Some(st)
            });
            sim.add_stat_mod(actor, "prune-hex-team-buff", 5 * 60, true, ATKP, false, amount, None);
        });
    }
}

fn subscribe_a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    for (evt, ele) in [
        (EV_SWIRL_CRYO, Element::Cryo),
        (EV_SWIRL_ELECTRO, Element::Electro),
        (EV_SWIRL_HYDRO, Element::Hydro),
        (EV_SWIRL_PYRO, Element::Pyro),
    ] {
        sim.subscribe(evt, &format!("prune-a1-{}", ele.name()), move |sim, ev| {
            let Event::Swirl { enemy, actor, abil, .. } = ev else {
                return;
            };
            if *actor != idx || abil != BURST_TICK_ABIL {
                return;
            }
            // A1 has a shared 1.2s ICD across all four swirl elements
            if sim.mod_active(idx, A1_SWIRL_CHECK_ICD_KEY) {
                return;
            }
            sim.add_status(idx, A1_SWIRL_CHECK_ICD_KEY, 72, false);

            let mut ai = AttackInfo::new(idx, A1_ABIL, tag::ELEMENTAL_BURST, ele);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 20.0;
            ai.durability = 0.0;
            ai.mult = 1.5;
            let pat = sim.pat_circle_on_enemy(*enemy, 2.3);
            sim.queue_attack(
                ai,
                pat,
                45,
                45,
                vec![
                    make_a4_cb(idx),
                    make_c1_cb(idx),
                    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        c4_ricochet(sim, idx, cb, ele, tag::ELEMENTAL_BURST);
                    })),
                    make_c2_cb(idx),
                ],
            );
        });
    }
}

fn subscribe_c6(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 6 {
        return;
    }
    for evt in REACTION_EVENTS {
        sim.subscribe(evt, "prune-c6-buff", move |sim, ev| {
            let actor = match ev {
                Event::Overload { actor, .. }
                | Event::Superconduct { actor, .. }
                | Event::Melt { actor, .. }
                | Event::Vaporize { actor, .. }
                | Event::Frozen { actor, .. }
                | Event::ElectroCharged { actor, .. }
                | Event::Swirl { actor, .. }
                | Event::Crystallize { actor, .. }
                | Event::Catalyze { actor, .. }
                | Event::Burning { actor, .. }
                | Event::Shatter { actor, .. } => *actor,
                _ => return,
            };
            // triggerer must be affected by tolling rally
            if !sim.mod_active(actor, A4_KEY) {
                return;
            }
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATK] = 350.0;
                Some(st)
            });
            sim.add_stat_mod(idx, "prune-c6-self-buff", 330, true, ATK, false, amount, None);
            // the status last for 5.5s, with a check every 0.5s
            sim.add_status(idx, C6_WINDOW_KEY, 330, true);
            let src = sim.ivar(idx, "prune_c6_tick_src") + 1;
            sim.set_var(idx, "prune_c6_tick_src", src as f64);
            c6_tick(sim, idx, src);
        });
    }
}

fn c6_tick(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "prune_c6_tick_src") != src {
        return;
    }
    let active = sim.active;
    for ci in 0..sim.chars.len() {
        // not apply to prune
        if ci == idx {
            sim.delete_mod(ci, C6_ACTIVE_BUFF_KEY);
            continue;
        }
        // has to be the active character with tolling rally
        if ci == active && sim.mod_active(idx, C6_WINDOW_KEY) && sim.mod_active(ci, A4_KEY) {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[ATK] = 350.0;
                Some(st)
            });
            sim.add_stat_mod(ci, C6_ACTIVE_BUFF_KEY, -1, false, ATK, false, amount, None);
            continue;
        }
        sim.delete_mod(ci, C6_ACTIVE_BUFF_KEY);
    }
    if !sim.mod_active(idx, C6_WINDOW_KEY) {
        return;
    }
    sim.add_task(Box::new(move |sim| c6_tick(sim, idx, src)), 30);
}

fn skill_convert(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let ele = ele_from(sim.var(idx, "prune_convert_ele"));
    let mut ai = AttackInfo::new(idx, CONVERT_ABIL, tag::ELEMENTAL_ART, ele);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 75.0;
    ai.durability = 25.0;
    ai.mult = T::SKILLCONVERT[talent];
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.05 * 60.0;
    ai.can_be_defense_halted = true;
    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 2.5);
    let c4: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        c4_ricochet(sim, idx, cb, ele, tag::ELEMENTAL_ART);
    }));
    sim.queue_attack(
        ai,
        pat,
        30,
        30,
        vec![make_a4_cb(idx), make_c1_cb(idx), make_c2_cb(idx), c4],
    );
    sim.delete_mod(idx, SKILL_RECAST_WINDOW_KEY);
    ActionInfo::abil(SKILL_CONVERT_FRAMES, SKILL_CONVERT_FRAMES[SWAP], AnimState::Skill)
}

/// Go combat.NewCircleHit(player, primaryTarget, offset, r): circle centered on the
/// primary target, offset along the player-to-target direction.
fn circle_player_to_primary(sim: &Sim, off: Point, r: f64) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let e = &sim.enemies[ei];
    let dir = calc_direction(sim.player_pos, e.pos);
    let center = calc_offset_point(e.pos, off, dir);
    AttackPattern::new_circle(center, r, dir, 360.0)
}

impl CharacterKit for PruneKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.set_var(idx, "prune_convert_ele", 0.0);
        sim.set_var(idx, "prune_burst_src", -1.0);
        sim.set_var(idx, "prune_a4_dmgp", 0.0);
        sim.set_var(idx, "prune_c2_atkp", 0.0);
        sim.set_var(idx, "prune_c6_tick_src", 0.0);
        subscribe_a1(sim, idx);
        subscribe_hex(sim, idx);
        subscribe_c6(sim, idx);
        Ok(())
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _params: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        // check if it is possible to use next skill
        if action == Action::Skill && sim.mod_active(idx, SKILL_RECAST_WINDOW_KEY) {
            return Some((true, Failure::NoFailure));
        }
        None
    }

    fn next_queue_item_valid(&self, sim: &Sim, idx: usize, action: Action, _params: &HashMap<String, i32>) -> Option<Result<(), String>> {
        if action == Action::Charge && sim.chars[idx].normal_counter == 0 {
            return Some(Err("need to use attack right before charge".to_string()));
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Anemo);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.03 * 60.0;
                ai.can_be_defense_halted = true;
                let off = ATTACK_OFFSETS[n];
                let ap = circle_player_to_primary(sim, Point::new(off[0], off[1]), ATTACK_RADIUS[n]);
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Swap => 0,
                    _ => 10,
                };
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 120.0;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 0.03 * 60.0;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_box_on_player(None, 3.0, 3.5);
                let hm = CHARGE_HITMARK - windup;
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                // Go keeps AnimationLength at the un-adjusted 116 while every cancel
                // frame shifts by -windup, so build the ActionInfo manually.
                Ok(ActionInfo {
                    frames: Frames::AbilOffset(CHARGE_FRAMES, -windup),
                    animation_length: CHARGE_FRAMES[INVALID],
                    can_queue_after: hm,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    on_removed: None,
                    paused_char: None,
                })
            }
            Action::Skill => {
                // if this is second press and had swirled, do the convert dmg
                if sim.mod_active(idx, SKILL_RECAST_WINDOW_KEY) {
                    return Ok(skill_convert(sim, idx));
                }

                sim.set_var(idx, "prune_convert_ele", 0.0);
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, SKILL_ABIL, tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                ai.hitlag_factor = 0.05;
                ai.hitlag_halt_frames = 0.02 * 60.0;
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.4)), 2.5);
                sim.queue_attack(ai, pat, 26, 26, vec![particle_cb(idx)]);

                // swirl hooks: a swirl of the initial skill hit opens the recast window
                for (evt, ele) in [
                    (EV_SWIRL_CRYO, Element::Cryo),
                    (EV_SWIRL_ELECTRO, Element::Electro),
                    (EV_SWIRL_HYDRO, Element::Hydro),
                    (EV_SWIRL_PYRO, Element::Pyro),
                ] {
                    sim.subscribe(evt, &format!("prune-skill-{}", ele.name()), move |sim, ev| {
                        let Event::Swirl { actor, abil, .. } = ev else {
                            return;
                        };
                        // reaction must have been triggered by the initial skill hit
                        if *actor != idx || abil != SKILL_ABIL {
                            return;
                        }
                        // skill has a shared 0.2s ICD across all four swirl elements
                        if sim.mod_active(idx, SKILL_SWIRL_CHECK_ICD_KEY) {
                            return;
                        }
                        sim.add_status(idx, SKILL_SWIRL_CHECK_ICD_KEY, 12, false);
                        // allow skill to be recasted
                        sim.set_var(idx, "prune_convert_ele", ele as usize as f64);
                        sim.add_status(idx, SKILL_RECAST_WINDOW_KEY, 364, true);
                        if let Some(a) = sim.ani.as_mut() {
                            if a.act == Action::Skill && a.char_idx == idx {
                                a.info.frames = Frames::Abil(SKILL_FRAMES_RECAST);
                            }
                        }
                    });
                }

                sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, 25);
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[SWAP], AnimState::Skill))
            }
            Action::Burst => {
                let duration = 813 + if sim.chars[idx].cons >= 6 { 4 * 60 } else { 0 };
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, BURST_ABIL, tag::ELEMENTAL_BURST, Element::Anemo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let pat = sim.pat_circle_on_player(None, 6.5);
                sim.queue_attack(ai, pat, 34, 34, Vec::new());

                // burst status delay based on dm calculation of burst status duration, assume to be affected by hitlag
                let burst_status_delay = 57;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_status(idx, BURST_KEY, duration - burst_status_delay, false);
                        // c2OnBurst
                        if sim.chars[idx].cons >= 2 {
                            sim.set_var(idx, "prune_c2_atkp", 0.10);
                            let amount: StatFn = Box::new(|sim, ci| {
                                let mut st = new_stats();
                                st[ATKP] = sim.var(ci, "prune_c2_atkp");
                                Some(st)
                            });
                            sim.add_stat_mod(idx, "prune-c2", duration - burst_status_delay, true, ATKP, false, amount, None);
                        }
                    }),
                    burst_status_delay,
                );

                let src = sim.f;
                sim.set_var(idx, "prune_burst_src", src as f64);
                sim.add_task(Box::new(move |sim| burst_tick(sim, idx, src)), 137);

                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 18); // average of 6 trials

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
