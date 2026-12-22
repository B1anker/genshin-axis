use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::fischl as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct FischlKit;

const OZ_ACTIVE_KEY: &str = "oz-active";
const SKILL_RECAST_CD_KEY: &str = "fischl-skill-recast-cd";
const PARTICLE_ICD_KEY: &str = "fischl-particle-icd";
const A4_ICD_KEY: &str = "fischl-a4-icd";
const HEX_ATKP_KEY: &str = "fischl-hexerei-atkp";
const HEX_EM_KEY: &str = "fischl-hexerei-em";
const C6_HEXEREI_KEY: &str = "fischl-c6-hexerei";

const SKILL_OZ_SPAWN: i32 = 18; // same as CD start
const SKILL_OZ_HITMARK: i32 = 38;
const SKILL_OZ_FIRST_TICK: i32 = 64;
const SKILL_RECAST_CD: i32 = 92; // 2f CD delay
const OZ_TICK_INTERVAL: i32 = 59; // assume consistent 59f tick rate
const OZ_DURATION: i32 = 600;
const OZ_C6_BONUS_DURATION: i32 = 120;
const BURST_HITMARK: i32 = 18;
const BURST_FULL_OZ_SPAWN: i32 = 113; // from start of action
const BURST_FULL_OZ_FIRST_TICK: i32 = 69;
const BURST_SHORT_OZ_SPAWN: i32 = 1; // after swap occurs
const BURST_SHORT_OZ_FIRST_TICK: i32 = 63;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(15, 25);
    t[1] = init_normal_cancel_slice(11, 22);
    t[2] = init_normal_cancel_slice(24, 38);
    t[3] = init_normal_cancel_slice(26, 32);
    t[4] = init_normal_cancel_slice(21, 67);
    t
};
const ATTACK_HITMARKS: [i32; 5] = [15, 11, 24, 26, 21];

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
const AIMED_HITMARKS: [i32; 2] = [15, 86];

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(43);
    f[DASH] = 14;
    f[JUMP] = 16;
    f[SWAP] = 42;
    f
};
const SKILL_RECAST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(37);
    f[ATTACK] = 36;
    f[BURST] = 35;
    f[DASH] = 4;
    f[JUMP] = 5;
    f
};
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut f = init_abil_slice(148);
    f[DASH] = 115; // sheet assumed wrong dash frames
    f[JUMP] = 115;
    f[SWAP] = 24;
    f
};

fn oz_abil(sim: &Sim, idx: usize) -> String {
    if sim.ivar(idx, "fischl_oz_kind") == 0 {
        "Oz (Skill)".to_string()
    } else {
        "Oz (Burst)".to_string()
    }
}

/// Go `Player.GetHexereiCount`: party members whose Hexerei mode is on.
fn hexerei_count(sim: &Sim) -> usize {
    (0..sim.chars.len())
        .filter(|&i| crate::hexerei_enabled(&sim.chars[i].key, &sim.chars[i].params))
        .count()
}

/// Go `c6HexBonus`: C6 doubles the hexerei buff while the C6 status is up.
fn fischl_c6_hex_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 6 {
        return 0.0;
    }
    if !sim.mod_active(idx, C6_HEXEREI_KEY) {
        return 0.0;
    }
    1.0
}

/// Go `hexInit`: permanent mods that grant the buff to the active party member
/// while Fischl's own 10s mod is up, plus hooks that give Fischl the 10s mod
/// when the matching reaction triggers with Oz on field.
fn fischl_hex_init(sim: &mut Sim, idx: usize) {
    if !crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params) {
        return;
    }
    if hexerei_count(sim) < 2 {
        return;
    }
    for ci in 0..sim.chars.len() {
        if ci == idx {
            continue;
        }
        let amount: StatFn = Box::new(move |sim, c| {
            if sim.active != c || !sim.mod_active(idx, HEX_ATKP_KEY) {
                return None;
            }
            let mut st = new_stats();
            st[ATKP] = 0.225 * (1.0 + fischl_c6_hex_bonus(sim, idx));
            Some(st)
        });
        sim.add_stat_mod(ci, HEX_ATKP_KEY, -1, false, ATKP, false, amount, None);
        let amount: StatFn = Box::new(move |sim, c| {
            if sim.active != c || !sim.mod_active(idx, HEX_EM_KEY) {
                return None;
            }
            let mut st = new_stats();
            st[EM] = 90.0 * (1.0 + fischl_c6_hex_bonus(sim, idx));
            Some(st)
        });
        sim.add_stat_mod(ci, HEX_EM_KEY, -1, false, EM, false, amount, None);
    }

    let atkp_hook = move |sim: &mut Sim, _ev: &Event| fischl_hex_hook(sim, idx, HEX_ATKP_KEY, 0.225, ATKP);
    sim.subscribe(EV_OVERLOAD, "fischl-hex-ol", atkp_hook);
    let ec_hook = move |sim: &mut Sim, _ev: &Event| fischl_hex_hook(sim, idx, HEX_EM_KEY, 90.0, EM);
    sim.subscribe(EV_ELECTROCHARGED, "fischl-hex-ec", ec_hook);
    let lc_hook = move |sim: &mut Sim, _ev: &Event| fischl_hex_hook(sim, idx, HEX_EM_KEY, 90.0, EM);
    sim.subscribe(EV_LUNAR_CHARGED, "fischl-hex-lc", lc_hook);
}

/// Go `atkpHook` / `emHook`: give Fischl the 10s hexerei mod (hitlag affected).
fn fischl_hex_hook(sim: &mut Sim, idx: usize, key: &str, amt: f64, stat: usize) {
    // do nothing if oz not on field
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    let amount: StatFn = Box::new(move |sim, c| {
        let mut st = new_stats();
        st[stat] = amt * (1.0 + fischl_c6_hex_bonus(sim, c));
        Some(st)
    });
    sim.add_stat_mod(idx, key, 10 * 60, true, stat, false, amount, None);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(std::cell::RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.1 * 60.0) as i32, true);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("fischl", 1.0, Element::Electro, delay);
        }
    }))
}

/// One Oz attack: box from Oz's position onto the primary target, snapshot taken at
/// Oz spawn (`spawn_frame` is Go's `ozSnapshot.SourceFrame`, kept by QueueAttackEvent).
fn oz_tick(
    sim: &mut Sim,
    idx: usize,
    tick_src: i32,
    spawn_frame: i32,
    ai: AttackInfo,
    snap: Snapshot,
    travel: i32,
) {
    if sim.ivar(idx, "fischl_oz_tick_src") != tick_src {
        return;
    }
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    let primary = sim.primary_enemy_idx();
    let spawn = sim.enemies[primary].pos.add(Point::new(0.0, -0.5));
    let mut ae = AttackEvent::new_blank();
    ae.info = ai.clone();
    ae.pattern = AttackPattern::new_box(spawn, 0.1, 1.0, default_direction());
    ae.snapshot = snap.clone();
    ae.source_frame = spawn_frame;
    ae.callbacks = vec![particle_cb(idx)];
    sim.queue_dmg(ae, travel);
    sim.add_task(
        Box::new(move |sim| oz_tick(sim, idx, tick_src, spawn_frame, ai, snap, travel)),
        OZ_TICK_INTERVAL,
    );
}

fn remove_oz(sim: &mut Sim, idx: usize, src: i32) {
    // if src != ozSource then this is no longer the same oz, do nothing
    if sim.ivar(idx, "fischl_oz_source") != src {
        return;
    }
    sim.set_var(idx, "fischl_oz_active_flag", 0.0);
}

fn queue_oz(sim: &mut Sim, idx: usize, kind: i32, oz_spawn: i32, first_tick: i32) {
    let run = move |sim: &mut Sim| {
        let f = sim.f;
        sim.set_var(idx, "fischl_oz_active_flag", 1.0);
        sim.set_var(idx, "fischl_oz_source", f as f64);
        sim.set_var(idx, "fischl_oz_tick_src", f as f64);
        sim.set_var(idx, "fischl_oz_kind", kind as f64);
        let dur = OZ_DURATION + if sim.chars[idx].cons == 6 { OZ_C6_BONUS_DURATION } else { 0 };
        sim.add_status(idx, OZ_ACTIVE_KEY, dur, false);
        // queue up oz removal at the end of the duration for gcsl conditional
        sim.add_task(Box::new(move |sim| remove_oz(sim, idx, f)), dur);
        let talent = char_talent(sim, idx, 1);
        let abil = if kind == 0 { "Oz (Skill)" } else { "Oz (Burst)" };
        let mut ai = AttackInfo::new(idx, abil, tag::ELEMENTAL_ART, Element::Electro);
        ai.icd_tag = icd_tag::ELEMENTAL_ART;
        ai.icd_group = icd_group::FISCHL;
        ai.strike_type = StrikeType::Pierce;
        ai.durability = 25.0;
        ai.mult = T::BIRDATK[talent];
        sim.set_var(idx, "fischl_oz_mult", ai.mult);
        // Go also stores Oz's position here (ozPos); the tick pattern anchors on the
        // primary target, so it never affects the shape.
        let snap = sim.make_snapshot(idx, &mut ai);
        subscribe_oz_hooks(sim, idx, snap.clone());
        let travel = sim.ivar(idx, "fischl_oz_travel");
        sim.add_task(
            Box::new(move |sim| oz_tick(sim, idx, f, f, ai, snap, travel)),
            first_tick,
        );
    };
    if oz_spawn > 0 {
        sim.add_task(Box::new(run), oz_spawn);
    } else {
        run(sim);
    }
}

fn fischl_c4_heal(sim: &mut Sim, idx: usize) {
    let bonus = sim.stat(idx, HEAL);
    let src = 0.2 * sim.char_max_hp(idx);
    sim.heal(idx, idx, "Her Pilgrimage of Bleak (C4)", src, bonus);
}

/// Go `burstOzSpawn`: guarded by the burst's spawn src so only the first of the
/// full / short spawn paths fires.
fn burst_oz_spawn(sim: &mut Sim, idx: usize, src: i32, oz_spawn: i32, first_tick: i32) {
    if sim.ivar(idx, "fischl_burst_oz_spawn_src") != src {
        return;
    }
    sim.set_var(idx, "fischl_burst_oz_spawn_src", -1.0);
    queue_oz(sim, idx, 1, oz_spawn, first_tick);
    // C4 heal should happen right after oz spawn because buffs proc'd from the heal
    // are not snapped into Oz
    if sim.chars[idx].cons >= 4 {
        sim.add_task(Box::new(move |sim| fischl_c4_heal(sim, idx)), oz_spawn + 1);
    }
}

fn fischl_a4(sim: &mut Sim, idx: usize, actor: usize, snap: &Snapshot) {
    if actor != sim.active {
        return;
    }
    // do nothing if oz not on field
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    let active = sim.active;
    if sim.mod_active(active, A4_ICD_KEY) {
        return;
    }
    sim.add_status(active, A4_ICD_KEY, 30, true);

    let mut ai = AttackInfo::new(idx, "Thundering Retribution (A4)", tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::FISCHL;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = 0.8;
    // A4 uses Oz Snapshot
    let e = sim.primary_enemy_idx();
    let pat = sim.pat_circle_on_enemy(e, 0.5);
    sim.queue_attack_with_snap(ai, snap.clone(), pat, 4, Vec::new());
}

/// (Re)subscribes the A4 and C6 hooks with the snapshot of the most recent Oz spawn
/// (Go reads `c.ozSnapshot`, which each Oz spawn replaces). Subscribing with the same
/// key replaces the hook in place, preserving order.
fn subscribe_oz_hooks(sim: &mut Sim, idx: usize, snap: Snapshot) {
    // Go subscribes the same callback to overload / electrocharged / superconduct /
    // swirl electro / crystallize electro / quicken / aggravate (plus lunar-charged,
    // stellar-conduct and hyperbloom which this core does not model).
    let asc = sim.chars[idx].ascension;
    let cons = sim.chars[idx].cons;
    if asc < 4 && cons < 6 {
        return;
    }
    if asc >= 4 {
        for ev in [EV_OVERLOAD, EV_ELECTROCHARGED, EV_SUPERCONDUCT, EV_SWIRL_ELECTRO, EV_CRYSTALLIZE_ELECTRO, EV_QUICKEN, EV_AGGRAVATE] {
            let snap = snap.clone();
            sim.subscribe(ev, &format!("fischl-a4-{idx}"), move |sim, ev| {
                let actor = match ev {
                    Event::Overload { actor, .. }
                    | Event::ElectroCharged { actor, .. }
                    | Event::Superconduct { actor, .. }
                    | Event::Swirl { actor, .. }
                    | Event::Crystallize { actor, .. }
                    | Event::Quicken { actor, .. }
                    | Event::Catalyze { actor, .. } => *actor,
                    _ => return,
                };
                fischl_a4(sim, idx, actor, &snap);
            });
        }
        let snap_for_c6 = snap.clone();
        let snap = snap.clone();
        sim.subscribe(EV_LUNAR_CHARGED, &format!("fischl-a4-lc-{idx}"), move |sim, ev| {
            let Event::LunarCharged { actor, .. } = ev else {
                return;
            };
            fischl_a4(sim, idx, *actor, &snap);
        });
        if cons < 6 {
            return;
        }
        // Go's C6 minazuki watcher watches normal-attack state changes while Oz is up.
        sim.subscribe(EV_STATE_CHANGE, &format!("fischl-c6-state-change-hook-{idx}"), move |sim, ev| {
            let Event::StateChange { next, .. } = ev else { return };
            if *next != AnimState::NormalAttack {
                return;
            }
            let active = sim.active;
            let delay = sim.animation_start_delay(active, "yelan-n0");
            if delay > 0 {
                let snap = snap_for_c6.clone();
                sim.add_task(Box::new(move |sim| fischl_c6_on_state_change(sim, idx, snap)), delay);
            } else {
                fischl_c6_on_state_change(sim, idx, snap_for_c6.clone());
            }
        });
    }
}

fn fischl_c6_wave(sim: &mut Sim, idx: usize, snap: &Snapshot) {
    let mut ai = AttackInfo::new(idx, "Evernight Raven (C6)", tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::FISCHL;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = 0.3;
    let pat = sim.pat_box_on_player(Some(Point::new(0.0, -1.0)), 0.1, 1.0);
    let travel = sim.ivar(idx, "fischl_oz_travel");
    // C6 uses Oz Snapshot
    sim.queue_attack_with_snap(ai, snap.clone(), pat, travel, Vec::new());
    if crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params) && hexerei_count(sim) >= 2 {
        sim.add_status(idx, C6_HEXEREI_KEY, 10 * 60, true);
    }
}

/// Go's C6 uses a minazuki watcher on normal-attack state changes while Oz is up.
fn fischl_c6_on_state_change(sim: &mut Sim, idx: usize, snap: Snapshot) {
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    fischl_c6_wave(sim, idx, &snap);
    let src = sim.f;
    sim.set_var(idx, "fischl_c6_tick_src", src as f64);
    let active = sim.active;
    let snap_tick = snap.clone();
    sim.queue_char_task(active, Box::new(move |sim| fischl_c6_tick(sim, idx, src, snap_tick)), 60);
}

fn fischl_c6_tick(sim: &mut Sim, idx: usize, src: i32, snap: Snapshot) {
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    if sim.ivar(idx, "fischl_c6_tick_src") != src {
        return;
    }
    if sim.anim_state != AnimState::NormalAttack {
        return;
    }
    // Go shouldDelay(): NormalCounter == 1 requires f - state_start >=
    // AnimationStartDelay(YelanN0), which is 0 for every kit in this engine.
    let active = sim.active;
    if sim.chars[active].normal_counter == 1 {
        let s = sim.current_state_start();
        let delay = sim.animation_start_delay(active, "yelan-n0");
        if sim.f - s < delay {
            return;
        }
    }
    fischl_c6_wave(sim, idx, &snap);
    sim.queue_char_task(active, Box::new(move |sim| fischl_c6_tick(sim, idx, src, snap)), 60);
}

fn fischl_skill_recast(sim: &mut Sim, idx: usize) -> ActionInfo {
    sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
    sim.add_task(
        Box::new(move |sim| {
            let f = sim.f;
            // reset attack timer
            sim.set_var(idx, "fischl_oz_tick_src", f as f64);
            // refresh the stored Oz snapshot; the attack info itself is unchanged
            let mut ai = AttackInfo::new(idx, &oz_abil(sim, idx), tag::ELEMENTAL_ART, Element::Electro);
            ai.icd_tag = icd_tag::ELEMENTAL_ART;
            ai.icd_group = icd_group::FISCHL;
            ai.strike_type = StrikeType::Pierce;
            ai.durability = 25.0;
            ai.mult = sim.var(idx, "fischl_oz_mult");
            let snap = sim.make_snapshot(idx, &mut ai);
            subscribe_oz_hooks(sim, idx, snap.clone());
            let travel = sim.ivar(idx, "fischl_oz_travel");
            let spawn_frame = sim.ivar(idx, "fischl_oz_source");
            sim.add_task(
                Box::new(move |sim| oz_tick(sim, idx, f, spawn_frame, ai, snap, travel)),
                60,
            );
        }),
        2, // 2f delay
    );
    ActionInfo::abil(SKILL_RECAST_FRAMES, SKILL_RECAST_FRAMES[DASH], AnimState::Skill)
}

impl CharacterKit for FischlKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let travel = sim.chars[idx].params.get("oz_travel").copied().unwrap_or(10);
        sim.set_var(idx, "fischl_oz_travel", travel as f64);
        sim.set_var(idx, "fischl_oz_source", -1.0);
        sim.set_var(idx, "fischl_oz_tick_src", -1.0);
        sim.set_var(idx, "fischl_burst_oz_spawn_src", -1.0);
        fischl_hex_init(sim, idx);
        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any {
        self
    }

    fn as_any(&self) -> &dyn std::any::Any {
        self
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, params: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action != Action::Skill {
            return None;
        }
        let oz_active = sim.var(idx, "fischl_oz_active_flag") != 0.0;
        let recast = params.get("recast").copied().unwrap_or(0) != 0;
        // check if it is possible to recast oz
        if recast && oz_active {
            return Some((!sim.mod_active(idx, SKILL_RECAST_CD_KEY), Failure::SkillCD));
        }
        // check if cast skill with oz on-field
        if oz_active {
            return Some((false, Failure::NoFailure));
        }
        None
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
                ai.icd_group = icd_group::FISCHL;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::AUTO[n][talent];
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hitmark = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());

                // check for c1
                if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, OZ_ACTIVE_KEY) {
                    let mut ai = AttackInfo::new(idx, "Gaze of the Deep (C1)", tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::FISCHL;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 100.0;
                    ai.mult = 0.22;
                    let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                    sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());
                }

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
                let mut ai = AttackInfo::new(idx, "Fully-Charged Aimed Shot", tag::EXTRA, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::FISCHL;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::FULLAIM[talent];
                ai.hit_weak_point = weakspot == 1;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;
                if hold < 1 {
                    ai.abil = "Aimed Shot".to_string();
                    ai.element = Element::Physical;
                    ai.mult = T::AIM[talent];
                }
                let ap = sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 0.1, 1.0);
                let hitmark = AIMED_HITMARKS[hold as usize];
                sim.queue_attack(ai, ap, hitmark, hitmark + travel, Vec::new());

                Ok(ActionInfo::abil(AIMED_FRAMES[hold as usize], hitmark, AnimState::Aim))
            }
            Action::Skill => {
                let recast = params.get("recast").copied().unwrap_or(0) != 0;
                let oz_active = sim.var(idx, "fischl_oz_active_flag") != 0.0;
                if recast && oz_active && !sim.mod_active(idx, SKILL_RECAST_CD_KEY) {
                    return Ok(fischl_skill_recast(sim, idx));
                }
                // always trigger electro no ICD on initial summon
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Oz (Summon)", tag::ELEMENTAL_ART, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::FISCHL;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::BIRDSUM[talent];
                let mut radius = 2.0;
                if sim.chars[idx].cons >= 2 {
                    ai.mult += 2.0;
                    radius = 3.0;
                }
                // hitmark is 5 frames after oz spawns
                let e = sim.primary_enemy_idx();
                let center = sim.enemies[e].pos.add(Point::new(0.0, 1.5));
                let pat = AttackPattern::new_circle(center, radius, default_direction(), 360.0);
                sim.queue_attack(ai, pat, SKILL_OZ_SPAWN, SKILL_OZ_HITMARK, Vec::new());

                // CD Delay is 18 frames, but things break if Delay > CanQueueAfter
                // so we add 18 to the duration instead. this probably mess up CDR stuff
                sim.set_cd(idx, Action::Skill, 25 * 60 + SKILL_OZ_SPAWN);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
                    }),
                    SKILL_OZ_SPAWN,
                );

                // set oz to active at the start of the action
                sim.set_var(idx, "fischl_oz_active_flag", 1.0);
                queue_oz(sim, idx, 0, SKILL_OZ_SPAWN, SKILL_OZ_FIRST_TICK);

                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[DASH], AnimState::Skill))
            }
            Action::Burst => {
                // check for C4; the C4 damage always occurs before burst damage
                if sim.chars[idx].cons >= 4 {
                    let mut ai = AttackInfo::new(idx, "Her Pilgrimage of Bleak (C4)", tag::ELEMENTAL_BURST, Element::Electro);
                    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                    ai.icd_group = icd_group::FISCHL;
                    ai.strike_type = StrikeType::Pierce;
                    ai.durability = 50.0;
                    ai.mult = 2.22;
                    let pat = sim.pat_circle_on_player(None, 5.0);
                    sim.queue_attack(ai, pat, 8, 8, Vec::new());
                }

                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Midnight Phantasmagoria", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::FISCHL;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 150.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let pat = sim.pat_circle_on_player(None, 0.5);
                sim.queue_attack(ai, pat, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.consume_energy(idx, 6);
                sim.set_cd(idx, Action::Burst, 15 * 60);

                // set oz to active at the start of the action
                sim.set_var(idx, "fischl_oz_active_flag", 1.0);
                let src = sim.f;
                sim.set_var(idx, "fischl_burst_oz_spawn_src", src as f64);
                sim.add_task(
                    Box::new(move |sim| burst_oz_spawn(sim, idx, src, 0, BURST_FULL_OZ_FIRST_TICK)),
                    BURST_FULL_OZ_SPAWN,
                );

                let extra = sim.cfg.settings.delays.swap;
                let mut info = ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst);
                // OnRemoved: other actions are handled by burstFullOzFunc, but when the
                // swap starts the Oz should spawn after the swap finishes executing
                // instead of at 113, so add the swap delay as an additional delay.
                info.on_removed(move |sim: &mut Sim, next: AnimState| {
                    if next != AnimState::Swap {
                        return;
                    }
                    burst_oz_spawn(sim, idx, src, BURST_SHORT_OZ_SPAWN + extra, BURST_SHORT_OZ_FIRST_TICK + extra);
                });
                Ok(info)
            }
            other => make_ability(other),
        }
    }
}
