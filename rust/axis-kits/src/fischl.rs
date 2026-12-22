use std::cell::RefCell;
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

pub struct FischlKit {
    oz_snap: RefCell<Option<Snapshot>>,
}

impl FischlKit {
    pub fn new() -> Self {
        Self { oz_snap: RefCell::new(None) }
    }
}

const ATTACK_HITMARKS: [i32; 5] = [15, 11, 24, 26, 21];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 25);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 22);
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 38);
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 32);
    t[4] = init_normal_cancel_slice(ATTACK_HITMARKS[4], 67);
    t
};

const AIMED_HITMARKS: [i32; 2] = [15, 86];
const AIMED_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    t[0] = init_abil_slice(25);
    t[0][DASH] = AIMED_HITMARKS[0];
    t[0][JUMP] = AIMED_HITMARKS[0];
    t[1] = init_abil_slice(96);
    t[1][DASH] = AIMED_HITMARKS[1];
    t[1][JUMP] = AIMED_HITMARKS[1];
    t
};

const SKILL_OZ_SPAWN: i32 = 18;
const SKILL_OZ_HITMARK: i32 = 38;
const SKILL_OZ_FIRST_TICK: i32 = 64;
const OZ_TICK_INTERVAL: i32 = 59;
const SKILL_RECAST_CD: i32 = 92;
const SKILL_RECAST_CD_KEY: &str = "fischl-skill-recast-cd";
const PARTICLE_ICD_KEY: &str = "fischl-particle-icd";
const OZ_ACTIVE_KEY: &str = "oz-active";

const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(43);
    t[DASH] = 14;
    t[JUMP] = 16;
    t[SWAP] = 42;
    t
};

const SKILL_RECAST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(37);
    t[ATTACK] = 36;
    t[BURST] = 35;
    t[DASH] = 4;
    t[JUMP] = 5;
    t
};

const BURST_HITMARK: i32 = 18;
const BURST_FULL_OZ_SPAWN: i32 = 113;
const BURST_FULL_OZ_FIRST_TICK: i32 = 69;
const BURST_SHORT_OZ_SPAWN: i32 = 1;
const BURST_SHORT_OZ_FIRST_TICK: i32 = 63;

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(148);
    t[DASH] = 115;
    t[JUMP] = 115;
    t[SWAP] = 24;
    t
};

const A4_ICD_KEY: &str = "fischl-a4-icd";
const HEX_ATKP_KEY: &str = "fischl-hexerei-atkp";
const HEX_EM_KEY: &str = "fischl-hexerei-em";
const C6_HEXEREI_KEY: &str = "fischl-c6-hexerei";

fn box_hit_to_primary(sim: &Sim, origin: Point, offset: Point, w: f64, h: f64) -> AttackPattern {
    let ei = sim.primary_enemy_idx();
    let target_pos = sim.enemies[ei].pos;
    let dir = calc_direction(origin, target_pos);
    let center = calc_offset_point(target_pos, offset, dir);
    AttackPattern::new_box(center, w, h, dir)
}

fn save_oz_snapshot(sim: &mut Sim, idx: usize, snap: &Snapshot, from_burst: bool) {
    if let Some(kit) = sim.chars[idx]
        .kit
        .as_ref()
        .and_then(|k| k.as_any().downcast_ref::<FischlKit>())
    {
        *kit.oz_snap.borrow_mut() = Some(snap.clone());
    }
    for (i, &v) in snap.stats.iter().enumerate() {
        sim.set_var(idx, &format!("oz_snap_{i}"), v);
    }
    sim.set_var(idx, "oz_snap_lvl", snap.char_lvl as f64);
    sim.set_var(idx, "oz_snap_frame", snap.source_frame as f64);
    sim.set_var(idx, "oz_from_burst", if from_burst { 1.0 } else { 0.0 });
}

fn load_oz_snapshot(sim: &Sim, idx: usize) -> Snapshot {
    if let Some(kit) = sim.chars[idx]
        .kit
        .as_ref()
        .and_then(|k| k.as_any().downcast_ref::<FischlKit>())
    {
        if let Some(snap) = kit.oz_snap.borrow().as_ref() {
            return snap.clone();
        }
    }
    let mut stats = new_stats();
    for (i, slot) in stats.iter_mut().enumerate() {
        *slot = sim.var(idx, &format!("oz_snap_{i}"));
    }
    Snapshot {
        stats,
        char_lvl: sim.ivar(idx, "oz_snap_lvl"),
        source_frame: sim.ivar(idx, "oz_snap_frame"),
        tracing: sim.tracing,
        trace_bonuses: Vec::new(),
        logs: Vec::new(),
    }
}

fn oz_attack_info(sim: &Sim, idx: usize, from_burst: bool) -> AttackInfo {
    let mut ai = AttackInfo::new(
        idx,
        if from_burst { "Oz (Burst)" } else { "Oz (Skill)" },
        tag::ELEMENTAL_ART,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::FISCHL;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::BIRDATK[char_talent(sim, idx, 1)];
    ai
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 6, true);
        if sim.rng.float64() < 0.67 {
            let delay = sim.chars[idx].particle_delay;
            sim.queue_particle("fischl", 1.0, Element::Electro, delay);
        }
    }))
}

fn queue_oz(sim: &mut Sim, idx: usize, from_burst: bool, oz_spawn: i32, first_tick: i32) {
    let dur = if sim.chars[idx].cons == 6 { 720 } else { 600 };
    let spawn_fn = move |sim: &mut Sim| {
        let now = sim.f;
        sim.set_var(idx, "oz_active", 1.0);
        sim.set_var(idx, "oz_source", now as f64);
        sim.set_var(idx, "oz_tick_src", now as f64);
        sim.add_status(idx, OZ_ACTIVE_KEY, dur, false);

        sim.add_task(
            Box::new(move |sim| {
                if sim.ivar(idx, "oz_source") == now {
                    sim.set_var(idx, "oz_active", 0.0);
                }
            }),
            dur,
        );

        let mut ai = oz_attack_info(sim, idx, from_burst);
        let oz_pos = calc_offset_point(sim.player_pos, Point::new(0.0, 1.5), sim.player_dir);
        sim.set_var(idx, "oz_pos_x", oz_pos.x);
        sim.set_var(idx, "oz_pos_y", oz_pos.y);

        let snap = snap_for(sim, idx, &mut ai);
        save_oz_snapshot(sim, idx, &snap, from_burst);

        sim.add_task(
            Box::new(move |sim| oz_tick(sim, idx, now, ai, snap, now)),
            first_tick,
        );
    };

    if oz_spawn > 0 {
        sim.add_task(Box::new(spawn_fn), oz_spawn);
    } else {
        spawn_fn(sim);
    }
}

fn oz_tick(sim: &mut Sim, idx: usize, src: i32, ai: AttackInfo, snap: Snapshot, source_frame: i32) {
    if src != sim.ivar(idx, "oz_tick_src") {
        return;
    }
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }

    let oz_pos = Point::new(sim.var(idx, "oz_pos_x"), sim.var(idx, "oz_pos_y"));
    let pat = box_hit_to_primary(sim, oz_pos, Point::new(0.0, -0.5), 0.1, 1.0);
    let travel = sim.ivar(idx, "oz_travel");
    let ae = AttackEvent {
        info: ai.clone(),
        pattern: pat,
        snapshot: snap.clone(),
        source_frame,
        callbacks: vec![particle_cb(idx)],
        reacted: false,
        trace_reactions: Vec::new(),
        attack_sequence: 0,
        attack_id: 0,
        special_reaction: None,
    };
    sim.queue_dmg(ae, travel);

    sim.add_task(
        Box::new(move |sim| oz_tick(sim, idx, src, ai, snap, source_frame)),
        OZ_TICK_INTERVAL,
    );
}

fn burst_oz_spawn(sim: &mut Sim, idx: usize, src: i32, oz_spawn: i32, first_tick: i32) {
    if src != sim.ivar(idx, "burst_oz_spawn_src") {
        return;
    }
    sim.set_var(idx, "burst_oz_spawn_src", -1.0);
    queue_oz(sim, idx, true, oz_spawn, first_tick);
    if sim.chars[idx].cons >= 4 {
        sim.add_task(
            Box::new(move |sim| {
                let max_hp = sim.char_max_hp(idx);
                let bonus = sim.stat(idx, HEAL);
                sim.heal(idx, idx, "Her Pilgrimage of Bleak (C4)", 0.2 * max_hp, bonus);
            }),
            oz_spawn + 1,
        );
    }
}

fn c6_hex_bonus(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].cons < 6 {
        return 0.0;
    }
    if !sim.mod_active(idx, C6_HEXEREI_KEY) {
        return 0.0;
    }
    1.0
}

fn c6_wave(sim: &mut Sim, idx: usize) {
    let mut ai = AttackInfo::new(
        idx,
        "Evernight Raven (C6)",
        tag::ELEMENTAL_ART,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_ART;
    ai.icd_group = icd_group::FISCHL;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = 0.3;

    let snap = load_oz_snapshot(sim, idx);
    let pat = box_hit_to_primary(sim, sim.player_pos, Point::new(0.0, -1.0), 0.1, 1.0);
    let travel = sim.ivar(idx, "oz_travel");
    sim.queue_attack_with_snap(ai, snap, pat, travel, Vec::new());

    if sim.chars[idx].is_hexerei && sim.get_hexerei_count() >= 2 {
        sim.add_status(idx, C6_HEXEREI_KEY, 10 * 60, true);
    }
}

fn c6_queue_tick(sim: &mut Sim, idx: usize, src: i32) {
    let active = sim.active;
    sim.queue_char_task(
        active,
        Box::new(move |sim| c6_ticker(sim, idx, src)),
        60,
    );
}

fn c6_on_state_change(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    c6_wave(sim, idx);
    let src = sim.f;
    sim.set_var(idx, "c6_tick_src", src as f64);
    c6_queue_tick(sim, idx, src);
}

fn c6_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    if sim.ivar(idx, "c6_tick_src") != src {
        return;
    }
    if sim.anim_state != AnimState::NormalAttack {
        return;
    }
    let active = sim.active;
    if sim.chars[active].normal_counter == 1 {
        let s = sim.current_state_start();
        let delay = sim.animation_start_delay(active, "yelan-n0");
        if sim.f - s < delay {
            return;
        }
    }
    c6_wave(sim, idx);
    c6_queue_tick(sim, idx, src);
}

fn trigger_a4(sim: &mut Sim, idx: usize, actor: usize) {
    if actor != sim.active {
        return;
    }
    if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
        return;
    }
    let active = sim.active;
    if sim.mod_active(active, A4_ICD_KEY) {
        return;
    }
    sim.add_status(active, A4_ICD_KEY, 30, true);

    let mut ai = AttackInfo::new(
        idx,
        "Thundering Retribution (A4)",
        tag::ELEMENTAL_ART,
        Element::Electro,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::FISCHL;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = 0.8;

    let snap = load_oz_snapshot(sim, idx);
    let pat = sim.pat_circle_on_primary(0.5);
    sim.queue_attack_with_snap(ai, snap, pat, 4, Vec::new());
}

fn a4_init(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }

    for ev_kind in [
        EV_OVERLOAD,
        EV_ELECTROCHARGED,
        EV_LUNAR_CHARGED,
        EV_SUPERCONDUCT,
        EV_STELLAR_CONDUCT,
        EV_SWIRL_ELECTRO,
        EV_CRYSTALLIZE_ELECTRO,
        EV_HYPERBLOOM,
        EV_AGGRAVATE,
    ] {
        sim.subscribe(ev_kind, "fischl-a4", move |sim, ev| {
            let actor = match ev {
                Event::Overload { actor, .. }
                | Event::ElectroCharged { actor, .. }
                | Event::LunarCharged { actor, .. }
                | Event::Superconduct { actor, .. }
                | Event::StellarConduct { actor, .. }
                | Event::SwirlElectro { actor, .. }
                | Event::CrystallizeElectro { actor, .. }
                | Event::Hyperbloom { actor, .. }
                | Event::Aggravate { actor, .. } => *actor,
                _ => return,
            };
            trigger_a4(sim, idx, actor);
        });
    }

    // Event::Quicken does not carry actor; Event::Reaction carries actor for quicken.
    sim.subscribe(EV_REACTION, "fischl-a4-quicken", move |sim, ev| {
        if let Event::Reaction { actor, reaction, .. } = ev {
            if reaction == reaction_type::QUICKEN {
                trigger_a4(sim, idx, *actor);
            }
        }
    });
}

fn hex_init(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    if sim.get_hexerei_count() < 2 {
        return;
    }

    let n = sim.chars.len();
    for other in 0..n {
        if other == idx {
            continue;
        }
        let amount_atkp: StatFn = Box::new(move |sim, ci| {
            if sim.active != ci || !sim.mod_active(idx, HEX_ATKP_KEY) {
                return None;
            }
            let mut st = new_stats();
            st[ATKP] = 0.225 * (1.0 + c6_hex_bonus(sim, idx));
            Some(st)
        });
        sim.add_stat_mod(other, HEX_ATKP_KEY, -1, false, ATKP, false, amount_atkp, None);

        let amount_em: StatFn = Box::new(move |sim, ci| {
            if sim.active != ci || !sim.mod_active(idx, HEX_EM_KEY) {
                return None;
            }
            let mut st = new_stats();
            st[EM] = 90.0 * (1.0 + c6_hex_bonus(sim, idx));
            Some(st)
        });
        sim.add_stat_mod(other, HEX_EM_KEY, -1, false, EM, false, amount_em, None);
    }

    sim.subscribe(EV_OVERLOAD, "fischl-hex-ol", move |sim, _| {
        if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
            return;
        }
        let amount: StatFn = Box::new(move |sim, _| {
            let mut st = new_stats();
            st[ATKP] = 0.225 * (1.0 + c6_hex_bonus(sim, idx));
            Some(st)
        });
        sim.add_stat_mod(idx, HEX_ATKP_KEY, 10 * 60, true, ATKP, false, amount, None);
    });

    for (ev_kind, key) in [
        (EV_ELECTROCHARGED, "fischl-hex-ec"),
        (EV_LUNAR_CHARGED, "fischl-hex-lc"),
    ] {
        sim.subscribe(ev_kind, key, move |sim, _| {
            if !sim.mod_active(idx, OZ_ACTIVE_KEY) {
                return;
            }
            let amount: StatFn = Box::new(move |sim, _| {
                let mut st = new_stats();
                st[EM] = 90.0 * (1.0 + c6_hex_bonus(sim, idx));
                Some(st)
            });
            sim.add_stat_mod(idx, HEX_EM_KEY, 10 * 60, true, EM, false, amount, None);
        });
    }
}

impl CharacterKit for FischlKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = *sim.chars[idx].params.get("hexerei").unwrap_or(&1);
        sim.chars[idx].is_hexerei = hex != 0;

        let travel = *sim.chars[idx].params.get("oz_travel").unwrap_or(&10);
        sim.set_var(idx, "oz_travel", travel as f64);
        sim.set_var(idx, "oz_source", -1.0);
        sim.set_var(idx, "oz_active", 0.0);
        sim.set_var(idx, "oz_tick_src", -1.0);
        sim.set_var(idx, "burst_oz_spawn_src", -1.0);
        sim.set_var(idx, "c6_tick_src", -1.0);

        a4_init(sim, idx);

        // Defer Hexerei count check until all characters have initialized their is_hexerei flag.
        sim.subscribe(EV_INITIALIZE, "fischl-hex-init", move |sim, _| {
            hex_init(sim, idx);
        });

        // Mirror Go's Burst OnRemoved: spawn short Oz if Fischl's burst is swap-cancelled.
        sim.subscribe(EV_STATE_CHANGE, "fischl-burst-on-removed", move |sim, ev| {
            let Event::StateChange { prev, next, .. } = ev else {
                return;
            };
            if *prev == AnimState::Burst
                && *next == AnimState::Swap
                && sim.anim_state_char == idx as i32
            {
                let src = sim.ivar(idx, "burst_oz_spawn_src");
                if src >= 0 {
                    let extra_delay = sim.cfg.settings.delays.swap;
                    burst_oz_spawn(
                        sim,
                        idx,
                        src,
                        BURST_SHORT_OZ_SPAWN + extra_delay,
                        BURST_SHORT_OZ_FIRST_TICK + extra_delay,
                    );
                }
            }
        });

        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_STATE_CHANGE, "fischl-burst-state-change-hook", move |sim, ev| {
                let Event::StateChange { next, .. } = ev else {
                    return;
                };
                if *next != AnimState::NormalAttack {
                    return;
                }
                let active = sim.active;
                let delay = sim.animation_start_delay(active, "yelan-n0");
                if delay > 0 {
                    sim.add_task(Box::new(move |sim| c6_on_state_change(sim, idx)), delay);
                } else {
                    c6_on_state_change(sim, idx);
                }
            });
        }

        Ok(())
    }

    fn condition(
        &mut self,
        sim: &Sim,
        idx: usize,
        fields: &[String],
    ) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("oz") => Some(Ok(if sim.ivar(idx, "oz_active") != 0 { 1.0 } else { 0.0 })),
            Some("oz-source") => Some(Ok(sim.ivar(idx, "oz_source") as f64)),
            Some("oz-duration") => Some(Ok(sim.mod_duration(idx, OZ_ACTIVE_KEY) as f64)),
            _ => None,
        }
    }

    fn action_ready(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        p: &HashMap<String, i32>,
    ) -> Option<(bool, Failure)> {
        if action == Action::Skill {
            let oz_active = sim.ivar(idx, "oz_active") != 0;
            if p.get("recast").copied().unwrap_or(0) != 0 && oz_active {
                return Some((!sim.mod_active(idx, SKILL_RECAST_CD_KEY), Failure::SkillCD));
            }
            if oz_active {
                return Some((false, Failure::NoFailure));
            }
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hm = ATTACK_HITMARKS[n];

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Physical,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = T::AUTO[n][talent];

                let pat = box_hit_to_primary(sim, sim.player_pos, Point::new(0.0, -0.5), 0.1, 1.0);
                sim.queue_attack(ai, pat.clone(), hm, hm + travel, Vec::new());

                if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, OZ_ACTIVE_KEY) {
                    let mut c1_ai = AttackInfo::new(
                        idx,
                        "Gaze of the Deep (C1)",
                        tag::NORMAL,
                        Element::Physical,
                    );
                    c1_ai.icd_tag = icd_tag::NONE;
                    c1_ai.icd_group = icd_group::DEFAULT;
                    c1_ai.strike_type = StrikeType::Pierce;
                    c1_ai.durability = 100.0;
                    c1_ai.mult = 0.22;
                    sim.queue_attack(c1_ai, pat, hm, hm + travel, Vec::new());
                }

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Aim => {
                let hold = params.get("hold").copied().unwrap_or(1);
                if hold != 0 && hold != 1 {
                    return Err(format!("invalid hold param supplied, got {hold}"));
                }
                let travel = params.get("travel").copied().unwrap_or(10);
                let weakspot = params.get("weakspot").copied().unwrap_or(0) == 1;
                let hi = hold as usize;
                let hm = AIMED_HITMARKS[hi];
                let talent = char_talent(sim, idx, 0);

                let mut ai = AttackInfo::new(
                    idx,
                    if hold == 1 {
                        "Fully-Charged Aimed Shot"
                    } else {
                        "Aimed Shot"
                    },
                    tag::EXTRA,
                    if hold == 1 {
                        Element::Electro
                    } else {
                        Element::Physical
                    },
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Pierce;
                ai.durability = 25.0;
                ai.mult = if hold == 1 {
                    T::FULLAIM[talent]
                } else {
                    T::AIM[talent]
                };
                ai.hit_weak_point = weakspot;
                ai.hitlag_halt_frames = 0.12 * 60.0;
                ai.hitlag_on_headshot_only = true;
                ai.is_deployable = true;

                let pat = box_hit_to_primary(sim, sim.player_pos, Point::new(0.0, -0.5), 0.1, 1.0);
                sim.queue_attack(ai, pat, hm, hm + travel, Vec::new());

                Ok(ActionInfo::abil(AIMED_FRAMES[hi], hm, AnimState::Aim))
            }
            Action::Skill => {
                let oz_active = sim.ivar(idx, "oz_active") != 0;
                if params.get("recast").copied().unwrap_or(0) != 0
                    && oz_active
                    && !sim.mod_active(idx, SKILL_RECAST_CD_KEY)
                {
                    sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
                    sim.add_task(
                        Box::new(move |sim| {
                            let tick_src = sim.f;
                            sim.set_var(idx, "oz_tick_src", tick_src as f64);
                            let from_burst = sim.ivar(idx, "oz_from_burst") != 0;
                            let mut ai = oz_attack_info(sim, idx, from_burst);
                            let snap = snap_for(sim, idx, &mut ai);
                            save_oz_snapshot(sim, idx, &snap, from_burst);
                            let oz_src = sim.ivar(idx, "oz_source");
                            sim.add_task(
                                Box::new(move |sim| oz_tick(sim, idx, tick_src, ai, snap, oz_src)),
                                60,
                            );
                        }),
                        2,
                    );
                    return Ok(ActionInfo::abil(
                        SKILL_RECAST_FRAMES,
                        SKILL_RECAST_FRAMES[DASH],
                        AnimState::Skill,
                    ));
                }

                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(
                    idx,
                    "Oz (Summon)",
                    tag::ELEMENTAL_ART,
                    Element::Electro,
                );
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

                let ap = pat_circle_on_primary(sim, Some(Point::new(0.0, 1.5)), radius);
                sim.queue_attack(ai, ap, SKILL_OZ_SPAWN, SKILL_OZ_HITMARK, Vec::new());

                sim.set_cd(idx, Action::Skill, 25 * 60 + SKILL_OZ_SPAWN);
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_status(idx, SKILL_RECAST_CD_KEY, SKILL_RECAST_CD, false);
                    }),
                    SKILL_OZ_SPAWN,
                );

                sim.set_var(idx, "oz_active", 1.0);
                queue_oz(sim, idx, false, SKILL_OZ_SPAWN, SKILL_OZ_FIRST_TICK);

                Ok(ActionInfo::abil(
                    SKILL_FRAMES,
                    SKILL_FRAMES[DASH],
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Midnight Phantasmagoria",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::FISCHL;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 150.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];

                let ap = sim.pat_circle_on_player(None, 0.5);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                if sim.chars[idx].cons >= 4 {
                    let mut c4_ai = AttackInfo::new(
                        idx,
                        "Her Pilgrimage of Bleak (C4)",
                        tag::ELEMENTAL_BURST,
                        Element::Electro,
                    );
                    c4_ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                    c4_ai.icd_group = icd_group::FISCHL;
                    c4_ai.strike_type = StrikeType::Pierce;
                    c4_ai.durability = 50.0;
                    c4_ai.mult = 2.22;

                    let c4_ap = sim.pat_circle_on_player(None, 5.0);
                    sim.queue_attack(c4_ai, c4_ap, 8, 8, Vec::new());
                }

                sim.consume_energy(idx, 6);
                sim.set_cd(idx, Action::Burst, 15 * 60);

                sim.set_var(idx, "oz_active", 1.0);
                let src = sim.f;
                sim.set_var(idx, "burst_oz_spawn_src", src as f64);

                sim.add_task(
                    Box::new(move |sim| {
                        burst_oz_spawn(sim, idx, src, 0, BURST_FULL_OZ_FIRST_TICK);
                    }),
                    BURST_FULL_OZ_SPAWN,
                );

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            other => make_ability(other),
        }
    }
}
