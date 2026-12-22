use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::klee as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct KleeKit;

const A1_ICD_KEY: &str = "a1-icd";
const A1_SPARK_KEY: &str = "a1-spark";
const A4_ICD_KEY: &str = "klee-a4-icd";
const BOOMBADGE_BURST_KEY: &str = "boombadge-burst";
const BOOMBADGE_NORMAL_KEY: &str = "boombadge-normal";
const BOOMBADGE_SKILL_KEY: &str = "boombadge-skill";
const BURST_KEY: &str = "klee-burst";
const C1_KEY: &str = "klee-c1-atk%";

const VAR_A1_STACK: &str = "klee_a1_stack";
const VAR_C1_CHANCE: &str = "klee_c1_chance";
const VAR_SAVED_NA: &str = "klee_saved_na";
const VAR_NA_SEQ: &str = "klee_na_seq";
const VAR_SKILL_SEQ: &str = "klee_skill_seq";

const ATTACK_HITMARKS: [i32; 3] = [15, 21, 34];
const ATTACK_HITMARKS_WITH_LAG: [i32; 3] = [24, 30, 43];
const ATTACK_POISE_DMG: [f64; 3] = [65.0, 65.0, 130.0];
const ATTACK_RADIUS: [f64; 3] = [1.0, 1.0, 1.5];

const fn add_9_frame_lag(mut row: [i32; FRAMES_LEN]) -> [i32; FRAMES_LEN] {
    let mut i = 0;
    while i < FRAMES_LEN {
        if i != BURST && i != DASH && i != JUMP && i != SKILL {
            row[i] += 9;
        }
        i += 1;
    }
    row
}

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    // N1 -> x
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 34);
    t[0][ATTACK] = 23;
    t[0][CHARGE] = 23;
    t[0][SKILL] = 6;
    t[0][BURST] = 6;
    t[0][DASH] = 6;
    t[0][JUMP] = 6;
    // N2 -> x
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 41);
    t[1][ATTACK] = 27;
    t[1][CHARGE] = 25;
    t[1][SKILL] = 2;
    t[1][BURST] = 2;
    t[1][DASH] = 2;
    t[1][JUMP] = 2;
    // N3 -> x
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 72);
    t[2][ATTACK] = 46;
    t[2][CHARGE] = 47;
    t
};

const ATTACK_FRAMES_WITH_LAG: [[i32; FRAMES_LEN]; 3] = {
    let mut t = ATTACK_FRAMES;
    t[0] = add_9_frame_lag(t[0]);
    t
};

const CHARGE_HITMARK: i32 = 76;
const CHARGE_SNAPSHOT: i32 = 29 + 32;
const BOOMBADGE_MULT: [f64; 4] = [1.0, 1.15, 1.3, 1.5];

const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(113);
    t[ATTACK] = 59;
    t[CHARGE] = 59;
    t[SKILL] = 59;
    t[BURST] = 59;
    t[DASH] = 31;
    t[JUMP] = 30;
    t[SWAP] = 104;
    t
};

const BOUNCE_HITMARKS: [i32; 3] = [71, 111, 140];
const SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(75);
    t[ATTACK] = 40;
    t[CHARGE] = 69;
    t[SKILL] = 68;
    t[BURST] = 34;
    t[DASH] = 37;
    t[JUMP] = 35;
    t[SWAP] = 74;
    t
};

const SKILL_CANCELED_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = SKILL_FRAMES;
    t[BURST] = 5;
    t
};

const BURST_SNAPSHOT: i32 = 100;
const BURST_START: i32 = 146;
const WAVE_HITMARKS: [i32; 6] = [186, 294, 401, 503, 610, 718];
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(139);
    t[DASH] = 103;
    t[JUMP] = 104;
    t[WALK] = 102;
    t[SWAP] = 101;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 47;
const HIGH_PLUNGE_HITMARK: i32 = 48;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_RADIUS: f64 = 3.5;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[ATTACK] = 57;
    t[CHARGE] = 59 - 6;
    t[SKILL] = 58;
    t[BURST] = LOW_PLUNGE_HITMARK;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[JUMP] = 66;
    t[SWAP] = 50;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(71);
    t[ATTACK] = 60;
    t[CHARGE] = 61 - 6;
    t[SKILL] = 61;
    t[BURST] = HIGH_PLUNGE_HITMARK;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[JUMP] = 68;
    t[SWAP] = 53;
    t
};

fn min_frame(row: &[i32; FRAMES_LEN]) -> i32 {
    let mut m = i32::MAX;
    for &f in row.iter() {
        if f < m {
            m = f;
        }
    }
    m
}

fn add_spark(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let max_stack = if sim.chars[idx].is_hexerei { 3 } else { 1 };
    let next = sim.ivar(idx, VAR_A1_STACK) + 1;
    if next > max_stack {
        sim.set_var(idx, VAR_A1_STACK, max_stack as f64);
        return;
    }
    sim.set_var(idx, VAR_A1_STACK, next as f64);
    sim.add_status(idx, A1_SPARK_KEY, 60 * 30, true);
}

fn make_a1_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].ascension < 1 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if sim.mod_active(idx, A1_ICD_KEY) {
            return;
        }
        if sim.rng.float64() < 0.5 {
            return;
        }
        sim.add_status(idx, A1_ICD_KEY, 60 * 5, true);
        add_spark(sim, idx);
    })))
}

fn make_a4_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].ascension < 4 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !cb.is_crit {
            return;
        }
        if sim.mod_active(idx, A4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, A4_ICD_KEY, (0.6 * 60.0) as i32, true);
        let n = sim.chars.len();
        for ci in 0..n {
            sim.add_energy(ci, "klee-a4", 2.0);
        }
    })))
}

fn make_particle_cb(idx: usize) -> AttackCallback {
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
        sim.queue_particle("klee", 4.0, Element::Pyro, delay);
    }))
}

fn make_c2_cb(idx: usize, mine: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !mine && !sim.chars[idx].is_hexerei {
            return;
        }
        if !cb.target_is_enemy {
            return;
        }
        if let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) {
            sim.add_enemy_def_mod(ei, "kleec2", -0.233, 10 * 60, true);
        }
    }))
}

fn trigger_c1(sim: &mut Sim, idx: usize, delay: i32) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    let chance = sim.var(idx, VAR_C1_CHANCE);
    if sim.rng.float64() > chance {
        sim.set_var(idx, VAR_C1_CHANCE, chance + 0.08);
        return;
    }
    sim.set_var(idx, VAR_C1_CHANCE, 0.1);

    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Sparks'n'Splash (C1)",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
    );
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 1.2 * T::BURST[tq];
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;

    let ap = sim.pat_circle_on_primary(1.5);
    sim.queue_attack(ai, ap, 0, delay, Vec::new());

    if !sim.chars[idx].is_hexerei {
        return;
    }
    sim.add_stat_mod(
        idx,
        C1_KEY,
        12 * 60,
        false,
        ATKP,
        false,
        Box::new(|_, _| {
            let mut st = new_stats();
            st[ATKP] = 0.6;
            Some(st)
        }),
        None,
    );
}

fn trigger_c4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    let active_mult = if sim.chars[idx].is_hexerei && sim.active == idx {
        2.0
    } else {
        1.0
    };
    let mut ai = AttackInfo::new(idx, "Sparkly Explosion (C4)", tag::NONE, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 50.0;
    ai.mult = 5.55 * active_mult;
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;

    let ap = sim.pat_circle_on_player(None, 5.0);
    sim.queue_attack(ai, ap, 0, 0, Vec::new());
}

fn get_boom_badge_stacks(sim: &Sim, idx: usize) -> usize {
    let mut count = 0;
    if sim.mod_active(idx, BOOMBADGE_NORMAL_KEY) {
        count += 1;
    }
    if sim.mod_active(idx, BOOMBADGE_SKILL_KEY) {
        count += 1;
    }
    if sim.mod_active(idx, BOOMBADGE_BURST_KEY) {
        count += 1;
    }
    count
}

fn get_boom_badge_mult(sim: &Sim, idx: usize) -> f64 {
    if !sim.mod_active(idx, A1_SPARK_KEY) {
        return 1.0;
    }
    BOOMBADGE_MULT[get_boom_badge_stacks(sim, idx)]
}

fn get_charge_attack_info(sim: &Sim, idx: usize) -> AttackInfo {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 180.0;
    ai.durability = 25.0;
    ai.mult = T::CHARGE[talent] * get_boom_badge_mult(sim, idx);
    ai
}

fn apply_spark(sim: &mut Sim, idx: usize, ai: &mut AttackInfo) -> Snapshot {
    let mut snap = sim.make_snapshot(idx, ai);
    if sim.mod_active(idx, A1_SPARK_KEY) {
        ai.abil = "Boom-Boom Strike".to_string();
        snap.stats[DMG_P] += 0.50;
        if snap.tracing {
            let mut st = new_stats();
            st[DMG_P] = 0.50;
            snap.trace_stats_owned("skill-snapshot", "skill", Some(idx), &st);
        }
        let cons = sim.chars[idx].cons;
        let hex_active = sim.chars[idx].is_hexerei && sim.get_hexerei_count() > 1;
        if cons < 6 || (hex_active && sim.rng.float64() < 0.5) {
            let next = sim.ivar(idx, VAR_A1_STACK) - 1;
            sim.set_var(idx, VAR_A1_STACK, next as f64);
            if next <= 0 {
                sim.delete_mod(idx, A1_SPARK_KEY);
            }
        }
    }
    snap
}

fn queue_coordinated_charge(sim: &mut Sim, idx: usize) {
    let delay = 30;
    let travel = 10;
    sim.add_task(
        Box::new(move |sim| {
            let mut ai = get_charge_attack_info(sim, idx);
            let snap = apply_spark(sim, idx, &mut ai);
            ai.abil.push_str(" (Coordinated)");
            let ap = sim.pat_circle_player_to_primary(3.0);
            let cbs = make_a4_cb(sim, idx).into_iter().collect();
            sim.queue_attack_with_snap(ai, snap, ap, travel, cbs);
        }),
        delay,
    );
    trigger_c1(sim, idx, delay - travel);
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Pyro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    let ap = sim.pat_circle_on_player(None, 1.5);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for KleeKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex > 0;
        sim.set_num_charges(idx, Action::Skill, 2);

        // Clear burst when Klee leaves the field and trigger C4.
        sim.subscribe(EV_CHARACTER_SWAP, "klee-exit", move |sim, _ev| {
            if sim.status_duration(BURST_KEY) <= 0 {
                return;
            }
            sim.status_delete(BURST_KEY);
            sim.set_var(idx, VAR_SAVED_NA, 0.0);
            trigger_c4(sim, idx);
        });

        // Hexerei: Secret Rite Boom Badge tracking.
        sim.subscribe(EV_ENEMY_HIT, "klee-boombadge", move |sim, ev| {
            if !sim.chars[idx].is_hexerei || sim.get_hexerei_count() < 2 {
                return;
            }
            if sim.active != idx {
                return;
            }
            let Event::EnemyHit {
                actor, attack_tag, ..
            } = ev
            else {
                return;
            };
            if *actor != idx {
                return;
            }
            match *attack_tag {
                tag::NORMAL => sim.add_status(idx, BOOMBADGE_NORMAL_KEY, 60 * 20, true),
                tag::ELEMENTAL_ART => sim.add_status(idx, BOOMBADGE_SKILL_KEY, 60 * 20, true),
                tag::ELEMENTAL_BURST => sim.add_status(idx, BOOMBADGE_BURST_KEY, 60 * 20, true),
                _ => {}
            }
        });

        // Hexerei: Secret Rite - during burst, normal attack sequence does not reset on non-attack actions.
        sim.subscribe(EV_ACTION_EXEC, "klee-hexerei-na-keep", move |sim, ev| {
            let Event::ActionExec { char_idx, action } = ev else {
                return;
            };
            if *action == Action::Attack || *action == Action::Burst {
                return;
            }
            if *char_idx == idx
                && sim.chars[idx].is_hexerei
                && sim.get_hexerei_count() > 1
                && sim.active == idx
                && sim.status_duration(BURST_KEY) > 0
            {
                // Will be restored on next Attack if sim cleared normal_counter after action execution.
                return;
            }
            sim.set_var(idx, VAR_SAVED_NA, 0.0);
        });

        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("spark-stacks") => Some(Ok(sim.ivar(idx, VAR_A1_STACK) as f64)),
            _ => None,
        }
    }

    fn action_stam(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<f64> {
        if action == Action::Charge {
            if sim.mod_active(idx, A1_SPARK_KEY) {
                return Some(0.0);
            }
            return Some(50.0);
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
                // Hexerei: Secret Rite - restore saved normal counter if burst prevented reset.
                if sim.chars[idx].normal_counter == 0
                    && sim.chars[idx].is_hexerei
                    && sim.get_hexerei_count() > 1
                    && sim.status_duration(BURST_KEY) > 0
                {
                    let saved = sim.ivar(idx, VAR_SAVED_NA);
                    if saved > 0 {
                        sim.chars[idx].normal_counter = saved;
                    }
                }

                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);

                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Pyro);
                ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];

                let radius = ATTACK_RADIUS[n];
                let done = Rc::new(Cell::new(false));
                let cancelled = Rc::new(Cell::new(false));

                let perform_attack = move |sim: &mut Sim, ai: AttackInfo| {
                    let ap = sim.pat_circle_player_to_primary(radius);
                    let cbs = make_a1_cb(sim, idx).into_iter().collect();
                    sim.queue_attack(ai, ap, 0, travel, cbs);
                    trigger_c1(sim, idx, travel);
                };

                // Hexerei: Secret Rite coordinated CA on N3 (or 40% on N1/N2 at C6).
                if sim.chars[idx].is_hexerei
                    && sim.get_hexerei_count() > 1
                    && sim.mod_active(idx, A1_SPARK_KEY)
                {
                    if n == 2
                        || (sim.chars[idx].cons == 6 && n < 2 && sim.rng.float64() < 0.4)
                    {
                        queue_coordinated_charge(sim, idx);
                    }
                }

                let use_lag = matches!(
                    sim.anim_state,
                    AnimState::Dash | AnimState::Skill | AnimState::Burst
                );
                let (table, hitmark): (&'static [[i32; FRAMES_LEN]], i32) = if use_lag {
                    (&ATTACK_FRAMES_WITH_LAG, ATTACK_HITMARKS_WITH_LAG[n])
                } else {
                    (&ATTACK_FRAMES, ATTACK_HITMARKS[n])
                };
                let can_queue_after = min_frame(&table[n]);

                let seq = sim.ivar(idx, VAR_NA_SEQ) + 1;
                sim.set_var(idx, VAR_NA_SEQ, seq as f64);
                let sub_key = format!("klee-na-removed-{seq}");

                // Emulate Go's ActionInfo.OnRemoved + ActionInfo.QueueAction.
                let start_f = sim.f;
                let done_rm = done.clone();
                let cancel_rm = cancelled.clone();
                let ai_rm = ai.clone();
                let sub_key_rm = sub_key.clone();
                sim.subscribe(EV_STATE_CHANGE, &sub_key, move |sim, ev| {
                    if sim.f == start_f {
                        return;
                    }
                    let Event::StateChange { prev, next, .. } = ev else {
                        return;
                    };
                    if *prev != AnimState::NormalAttack || done_rm.get() || cancel_rm.get() {
                        return;
                    }
                    sim.unsubscribe(EV_STATE_CHANGE, &sub_key_rm);
                    if matches!(
                        next,
                        AnimState::Skill | AnimState::Burst | AnimState::Dash | AnimState::Jump
                    ) {
                        done_rm.set(true);
                        perform_attack(sim, ai_rm.clone());
                    } else {
                        cancel_rm.set(true);
                    }
                });

                let sub_key_task = sub_key;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.unsubscribe(EV_STATE_CHANGE, &sub_key_task);
                        if !done.get() && !cancelled.get() {
                            done.set(true);
                            perform_attack(sim, ai);
                        }
                    }),
                    hitmark,
                );

                let info = normal_attack_info(sim, idx, table, n, can_queue_after);
                advance_normal(sim, idx);
                let next_na = sim.chars[idx].normal_counter;
                sim.set_var(idx, VAR_SAVED_NA, next_na as f64);
                Ok(info)
            }
            Action::Charge => {
                let travel = params.get("travel").copied().unwrap_or(10);
                let windup = match sim.anim_state {
                    AnimState::NormalAttack
                        if sim.chars[idx].normal_counter == 1
                            || sim.chars[idx].normal_counter == 2 =>
                    {
                        14
                    }
                    AnimState::Skill => 14,
                    _ => 0,
                };

                sim.add_task(
                    Box::new(move |sim| {
                        let mut ai = get_charge_attack_info(sim, idx);
                        let snap = apply_spark(sim, idx, &mut ai);
                        let ap = sim.pat_circle_player_to_primary(3.0);
                        let cbs = make_a4_cb(sim, idx).into_iter().collect();
                        sim.queue_attack_with_snap(
                            ai,
                            snap,
                            ap,
                            (CHARGE_HITMARK - CHARGE_SNAPSHOT) + travel,
                            cbs,
                        );
                    }),
                    CHARGE_SNAPSHOT - windup,
                );

                trigger_c1(sim, idx, CHARGE_HITMARK - windup + travel);

                Ok(ActionInfo {
                    frames: Frames::Dynamic(Rc::new(move |_sim, next| {
                        CHARGE_FRAMES[next.index()] - windup
                    })),
                    animation_length: CHARGE_FRAMES[INVALID] - windup,
                    can_queue_after: CHARGE_FRAMES[JUMP] - windup,
                    state: AnimState::ChargeAttack,
                    queued: Vec::new(),
                    paused_char: None,
                })
            }
            Action::Skill => {
                let bounce = params.get("bounce").copied().unwrap_or(1).clamp(0, 3) as usize;
                let te = char_talent(sim, idx, 1);

                let mut bounce_attacks = Vec::with_capacity(bounce);
                for i in 0..bounce {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Jumpy Dumpty (Bounce)",
                        tag::ELEMENTAL_ART,
                        Element::Pyro,
                    );
                    ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 40.0;
                    ai.durability = if i == 2 { 50.0 } else { 25.0 };
                    ai.mult = T::JUMPY[te];
                    let snap = sim.make_snapshot(idx, &mut ai);
                    bounce_attacks.push((ai, snap));
                }

                let minehits = params.get("mine").copied().unwrap_or(2).max(0) as usize;
                let mine_hitmark = params.get("mine_delay").copied().unwrap_or(240);
                let mut mine_attacks = Vec::with_capacity(minehits);
                for _ in 0..minehits {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Jumpy Dumpty (Mine)",
                        tag::ELEMENTAL_ART,
                        Element::Pyro,
                    );
                    ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::MINE[te];
                    ai.can_be_defense_halted = true;
                    ai.is_deployable = true;
                    let snap = sim.make_snapshot(idx, &mut ai);
                    mine_attacks.push((ai, snap));
                }

                let release = params.get("release").copied().unwrap_or(1);
                let adjusted_frames = if release == 0 {
                    SKILL_CANCELED_FRAMES
                } else {
                    SKILL_FRAMES
                };
                let can_queue_after = min_frame(&adjusted_frames);

                let cooldown_delay = 33;
                let seq = sim.ivar(idx, VAR_SKILL_SEQ) + 1;
                sim.set_var(idx, VAR_SKILL_SEQ, seq as f64);
                let sub_key = format!("klee-skill-removed-{seq}");
                let cancelled = Rc::new(Cell::new(false));

                let cancel_rm = cancelled.clone();
                let sub_key_rm = sub_key.clone();
                sim.subscribe(EV_STATE_CHANGE, &sub_key, move |sim, ev| {
                    let Event::StateChange { prev, .. } = ev else {
                        return;
                    };
                    if *prev == AnimState::Skill {
                        cancel_rm.set(true);
                        sim.unsubscribe(EV_STATE_CHANGE, &sub_key_rm);
                    }
                });

                let sub_key_task = sub_key;
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.unsubscribe(EV_STATE_CHANGE, &sub_key_task);
                        if cancelled.get() {
                            return;
                        }
                        let particle_cb = make_particle_cb(idx);
                        for (i, (ai, snap)) in bounce_attacks.into_iter().enumerate() {
                            let ap = sim.pat_circle_player_to_primary(4.0);
                            let mut cbs = Vec::new();
                            if let Some(a1) = make_a1_cb(sim, idx) {
                                cbs.push(a1);
                            }
                            cbs.push(particle_cb.clone());
                            cbs.push(make_c2_cb(idx, false));
                            sim.queue_attack_with_snap(
                                ai,
                                snap,
                                ap,
                                BOUNCE_HITMARKS[i] - cooldown_delay,
                                cbs,
                            );
                        }
                        for (ai, snap) in mine_attacks {
                            let ap = sim.pat_circle_player_to_primary(2.0);
                            sim.queue_attack_with_snap(
                                ai,
                                snap,
                                ap,
                                mine_hitmark - cooldown_delay,
                                vec![make_c2_cb(idx, true)],
                            );
                        }
                        trigger_c1(sim, idx, BOUNCE_HITMARKS[0] - cooldown_delay);
                        sim.set_cd(idx, Action::Skill, 1200);
                    }),
                    cooldown_delay,
                );

                if sim.chars[idx].is_hexerei {
                    add_spark(sim, idx);
                }

                Ok(ActionInfo::abil(
                    adjusted_frames,
                    can_queue_after,
                    AnimState::Skill,
                ))
            }
            Action::Burst => {
                let tq = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    "Sparks'n'Splash",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                );
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[tq];
                ai.no_impulse = true;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;

                if sim.chars[idx].is_hexerei && sim.get_hexerei_count() > 1 {
                    sim.set_var(idx, VAR_SAVED_NA, 0.0);
                }

                sim.status_add(BURST_KEY, 600 + BURST_START);

                let snap_cell = Rc::new(RefCell::new(Snapshot::empty()));
                let snap_w = snap_cell.clone();
                let mut ai_snap = ai.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        *snap_w.borrow_mut() = sim.make_snapshot(idx, &mut ai_snap);
                    }),
                    BURST_SNAPSHOT,
                );

                for &start in &WAVE_HITMARKS {
                    let ai_w = ai.clone();
                    let snap_r = snap_cell.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.status_duration(BURST_KEY) <= 0 {
                                return;
                            }
                            let snap = snap_r.borrow().clone();
                            let ap = sim.pat_circle_on_primary(1.5);
                            // wave 1 = 1
                            sim.queue_attack_with_snap(ai_w.clone(), snap.clone(), ap.clone(), 0, Vec::new());
                            // wave 2 = 1 + 30% chance of 1
                            sim.queue_attack_with_snap(ai_w.clone(), snap.clone(), ap.clone(), 12, Vec::new());
                            if sim.rng.float64() < 0.3 {
                                sim.queue_attack_with_snap(ai_w.clone(), snap.clone(), ap.clone(), 12, Vec::new());
                            }
                            // wave 3 = 1 + 50% chance of 1
                            sim.queue_attack_with_snap(ai_w.clone(), snap.clone(), ap.clone(), 24, Vec::new());
                            if sim.rng.float64() < 0.5 {
                                sim.queue_attack_with_snap(ai_w, snap, ap, 24, Vec::new());
                            }
                        }),
                        start,
                    );
                }

                // C4 Hexerei bonus: explode when duration ends if still on field.
                if sim.chars[idx].cons >= 4 && sim.chars[idx].is_hexerei {
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.active == idx {
                                trigger_c4(sim, idx);
                            }
                        }),
                        600 + BURST_START,
                    );
                }

                // C6: team energy every 3s + 10% (50% active Hexerei) Pyro DMG for 25s.
                if sim.chars[idx].cons >= 6 {
                    let mut t = BURST_START + 180;
                    while t < BURST_START + 600 {
                        sim.add_task(
                            Box::new(move |sim| {
                                if sim.status_duration(BURST_KEY) <= 0 {
                                    return;
                                }
                                let n = sim.chars.len();
                                for ci in 0..n {
                                    if ci == idx {
                                        continue;
                                    }
                                    sim.add_energy(ci, "klee-c6", 3.0);
                                }
                            }),
                            t,
                        );
                        t += 180;
                    }

                    let n = sim.chars.len();
                    for ci in 0..n {
                        sim.add_stat_mod(
                            ci,
                            "klee-c6",
                            1500,
                            true,
                            PYRO_P,
                            false,
                            Box::new(move |sim, char_i| {
                                let mut st = new_stats();
                                if sim.active == char_i
                                    && sim.chars[idx].is_hexerei
                                    && sim.get_hexerei_count() > 1
                                {
                                    st[PYRO_P] = 0.5;
                                } else {
                                    st[PYRO_P] = 0.1;
                                }
                                Some(st)
                            }),
                            None,
                        );
                    }
                }

                if sim.chars[idx].is_hexerei {
                    add_spark(sim, idx);
                }
                trigger_c1(sim, idx, BURST_SNAPSHOT - 1);

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 9);
                sim.consume_energy(idx, 12);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[SWAP],
                    AnimState::Burst,
                ))
            }
            Action::Dash => Ok(sim.default_dash(idx, params)),
            Action::Jump => Ok(sim.default_jump(idx)),
            Action::LowPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("low_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[talent];
                let ap = sim.pat_circle_on_player(None, LOW_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, LOW_PLUNGE_HITMARK, LOW_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    LOW_PLUNGE_FRAMES,
                    LOW_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            Action::HighPlunge => {
                let airborne = sim.airborne;
                sim.airborne = AirborneSource::Grounded;
                if airborne == AirborneSource::Grounded {
                    return Err("high_plunge can only be used while airborne".into());
                }
                if params.get("collision").copied().unwrap_or(0) > 0 {
                    plunge_collision(sim, idx, COLLISION_HITMARK);
                }
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Pyro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];
                let ap = sim.pat_circle_on_player(None, HIGH_PLUNGE_RADIUS);
                sim.queue_attack(ai, ap, HIGH_PLUNGE_HITMARK, HIGH_PLUNGE_HITMARK, Vec::new());
                Ok(ActionInfo::abil(
                    HIGH_PLUNGE_FRAMES,
                    HIGH_PLUNGE_FRAMES[DASH],
                    AnimState::PlungeAttack,
                ))
            }
            other => make_ability(other),
        }
    }
}
