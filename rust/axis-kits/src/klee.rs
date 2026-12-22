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
const BURST_KEY: &str = "klee-burst";

// Hexerei: Secret Rite boom badges (Go asc.go)
const BOOM_BADGE_BURST_KEY: &str = "boombadge-burst";
const BOOM_BADGE_NORMAL_KEY: &str = "boombadge-normal";
const BOOM_BADGE_SKILL_KEY: &str = "boombadge-skill";
const BOOM_BADGE_MULT: [f64; 4] = [1.0, 1.15, 1.3, 1.5];

const ATTACK_HITMARKS: [i32; 3] = [15, 21, 34];
const ATTACK_HITMARKS_LAG: [i32; 3] = [24, 30, 43];
const ATTACK_POISE_DMG: [f64; 3] = [65.0, 65.0, 130.0];
const ATTACK_RADIUS: [f64; 3] = [1.0, 1.0, 1.5];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    // N1 -> x
    t[0] = init_normal_cancel_slice(15, 34);
    t[0][ATTACK] = 23;
    t[0][CHARGE] = 23;
    t[0][SKILL] = 6;
    t[0][BURST] = 6;
    t[0][DASH] = 6;
    t[0][JUMP] = 6;
    // N2 -> x
    t[1] = init_normal_cancel_slice(21, 41);
    t[1][ATTACK] = 27;
    t[1][CHARGE] = 25;
    t[1][SKILL] = 2;
    t[1][BURST] = 2;
    t[1][DASH] = 2;
    t[1][JUMP] = 2;
    // N3 -> x
    t[2] = init_normal_cancel_slice(34, 72);
    t[2][ATTACK] = 46;
    t[2][CHARGE] = 47;
    t
};

// N1 -> x with 9f lag (klee has 9f lag on normals when using after skill/dash/burst);
// Go's add9FrameLag only applies to row 0 and skips Skill/Burst/Dash/Jump.
const ATTACK_FRAMES_LAG: [[i32; FRAMES_LEN]; 3] = {
    let mut t = [[0; FRAMES_LEN]; 3];
    t[0] = init_normal_cancel_slice(24, 43);
    t[0][ATTACK] = 32;
    t[0][CHARGE] = 32;
    t[0][SKILL] = 6;
    t[0][BURST] = 6;
    t[0][DASH] = 6;
    t[0][JUMP] = 6;
    t[1] = ATTACK_FRAMES[1];
    t[2] = ATTACK_FRAMES[2];
    t
};

const BOUNCE_HITMARKS: [i32; 3] = [71, 111, 140];
const SKILL_COOLDOWN_DELAY: i32 = 33;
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

const CHARGE_HITMARK: i32 = 76;
const CHARGE_SNAPSHOT: i32 = 29 + 32;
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

/// Go `Player.GetHexereiCount`: team members with their Hexerei mode on.
fn hex_count(sim: &Sim) -> i32 {
    sim.chars
        .iter()
        .filter(|c| crate::hexerei_enabled(&c.key, &c.params))
        .count() as i32
}

fn hex_mode(sim: &Sim, idx: usize) -> bool {
    crate::hexerei_enabled("klee", &sim.chars[idx].params)
}

/// Go `getBoomBadgeStacks` / `getBoomBadgeMult`: charged attack multiplier from the
/// three boom badge statuses.
fn boom_badge_mult(sim: &Sim, idx: usize) -> f64 {
    if !sim.mod_active(idx, A1_SPARK_KEY) {
        return 1.0;
    }
    let count = sim.mod_active(idx, BOOM_BADGE_NORMAL_KEY) as i32
        + sim.mod_active(idx, BOOM_BADGE_SKILL_KEY) as i32
        + sim.mod_active(idx, BOOM_BADGE_BURST_KEY) as i32;
    BOOM_BADGE_MULT[count as usize]
}

// A1: Jumpy Dumpty and Normal Attacks have a 50% chance to grant an Explosive Spark.
fn a1_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.chars[idx].ascension < 1 {
            return;
        }
        if sim.mod_active(idx, A1_ICD_KEY) {
            return;
        }
        if sim.rng.float64() < 0.5 {
            return;
        }
        sim.add_status(idx, A1_ICD_KEY, 60 * 5, true);
        add_spark(sim, idx);
    }))
}

fn add_spark(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let previous = sim.ivar(idx, "klee-a1-stacks");
    let next = previous + 1;
    // Hexerei Klee can hold up to 3 sparks, otherwise 1
    let max = if hex_mode(sim, idx) { 3 } else { 1 };
    if next > max {
        sim.set_var(idx, "klee-a1-stacks", max as f64);
        return;
    }
    sim.set_var(idx, "klee-a1-stacks", next as f64);
    sim.add_status(idx, A1_SPARK_KEY, 60 * 30, true);
}

// A4: on a charged attack crit, all party members gain 2 elemental energy.
fn a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if !cb.is_crit {
            return;
        }
        if sim.chars[idx].ascension < 4 {
            return;
        }
        if sim.mod_active(idx, A4_ICD_KEY) {
            return;
        }
        sim.add_status(idx, A4_ICD_KEY, (0.6 * 60.0) as i32, true);
        for ci in 0..sim.chars.len() {
            sim.add_energy(ci, "klee-a4", 2.0);
        }
    }))
}

// C2: being hit by Jumpy Dumpty's mines decreases opponents' DEF by 23.3% for 10s.
fn c2_cb(idx: usize, mine: bool) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.chars[idx].cons < 2 {
            return;
        }
        if !mine {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_def_mod(e, "kleec2", -0.233, 10 * 60, true);
    }))
}

// C1: attacks have a chance to proc a Sparks'n'Splash bombardment (chance grows by 0.8 per failure).
fn klee_c1(sim: &mut Sim, idx: usize, delay: i32) {
    if sim.chars[idx].cons < 1 {
        return;
    }
    let chance = sim.var(idx, "klee-c1-chance");
    if sim.rng.float64() > chance {
        // failed
        sim.set_var(idx, "klee-c1-chance", chance + 0.08);
        return;
    }
    sim.set_var(idx, "klee-c1-chance", 0.1);
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Sparks'n'Splash (C1)", tag::ELEMENTAL_BURST, Element::Pyro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 1.2 * T::BURST[talent];
    ai.can_be_defense_halted = true;
    ai.is_deployable = true;
    let primary = sim.primary_enemy_idx();
    let ap = sim.pat_circle_on_enemy(primary, 1.5);
    sim.queue_attack(ai, ap, 0, delay, Vec::new());
}

// Consumes an Explosive Spark for 50% bonus DMG on the charged attack.
fn apply_spark(sim: &mut Sim, idx: usize, ai: &mut AttackInfo) -> Snapshot {
    let mut snap = sim.make_snapshot(idx, ai);
    if !sim.mod_active(idx, A1_SPARK_KEY) {
        return snap;
    }
    ai.abil = "Boom-Boom Strike".to_string();
    snap.stats[DMG_P] += 0.5;
    // Go Snapshot.TraceSkillBonus: record the source for the damage breakdown
    if snap.tracing {
        let mut src = TraceSource::base("skill-snapshot", "skill", 0.5);
        src.column = DMG_P;
        snap.trace_bonuses.push(src);
    }
    // cons<6 always consumes the spark; C6 Hexerei has a 50% chance not to
    let consume =
        sim.chars[idx].cons < 6 || (hex_mode(sim, idx) && hex_count(sim) > 1 && sim.rng.float64() < 0.5);
    if consume {
        let stacks = sim.ivar(idx, "klee-a1-stacks") - 1;
        sim.set_var(idx, "klee-a1-stacks", stacks as f64);
        if stacks == 0 {
            sim.delete_mod(idx, A1_SPARK_KEY);
        }
    }
    snap
}

// C4: blows up when leaving the field during the burst (or when it ends, hexerei only);
// doubled while klee is active in Hexerei mode.
fn trigger_c4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].cons < 4 {
        return;
    }
    let active_mult = if hex_mode(sim, idx) && sim.active == idx { 2.0 } else { 1.0 };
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

// Hexerei: Secret Rite — the third normal attack (or a C6 chance on N1/N2) consumes a
// spark for an extra coordinated charge (Go queueCoordinatedCharge).
fn queue_coordinated_charge(sim: &mut Sim, idx: usize) {
    let delay = 30;
    let travel = 10;
    sim.add_task(
        Box::new(move |sim| {
            let talent = char_talent(sim, idx, 0);
            let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Pyro);
            ai.icd_tag = icd_tag::NONE;
            ai.icd_group = icd_group::DEFAULT;
            ai.strike_type = StrikeType::Blunt;
            ai.poise_dmg = 180.0;
            ai.durability = 25.0;
            ai.mult = T::CHARGE[talent] * boom_badge_mult(sim, idx);
            let snap = apply_spark(sim, idx, &mut ai);
            ai.abil += " (Coordinated)";
            let ap = sim.pat_circle_player_to_primary(3.0);
            let cbs = if sim.chars[idx].ascension >= 4 { vec![a4_cb(idx)] } else { Vec::new() };
            sim.queue_attack_with_snap(ai, snap, ap, travel, cbs);
        }),
        delay,
    );
    klee_c1(sim, idx, delay - travel);
}

// Go ResetNormalCounter override: in Hexerei mode with 2+ members and the burst up,
// klee's normal attack sequence is not reset (only while she is on-field).
fn restore_normal_counter(sim: &mut Sim, idx: usize) {
    if !hex_mode(sim, idx) || hex_count(sim) <= 1 {
        return;
    }
    if sim.active != idx {
        return;
    }
    if sim.core_status_duration(BURST_KEY) <= 0 {
        return;
    }
    let saved = sim.ivar(idx, "klee-saved-nc");
    sim.chars[idx].normal_counter = saved;
}

fn min_can_queue(frames: &[i32; FRAMES_LEN]) -> i32 {
    *frames.iter().min().unwrap()
}

fn normal_attack_info_min(sim: &Sim, idx: usize, table: &'static [[i32; FRAMES_LEN]; 3], row: usize) -> ActionInfo {
    let atk_spd = sim.stat(idx, ATK_SPD);
    ActionInfo {
        frames: Frames::Normal { table, row, atk_spd },
        animation_length: table[row][INVALID],
        can_queue_after: min_can_queue(&table[row]),
        state: AnimState::NormalAttack,
        queued: Vec::new(),
        on_removed: None,
        paused_char: None,
    }
}

impl CharacterKit for KleeKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // skill has 2 charges
        let cd = &mut sim.chars[idx].cooldowns[Action::Skill.index()];
        cd.additional = 1;
        cd.max_charges = 2;
        cd.charges = 2;
        sim.set_var(idx, "klee-a1-stacks", 0.0);
        sim.set_var(idx, "klee-c1-chance", 0.0);
        sim.set_var(idx, "klee-saved-nc", 0.0);
        // Go hexereiInit: boom badges on klee's own normal/skill/burst hits while
        // on-field (Go OnEnemyHit hook, only armed in Hexerei teams)
        if hex_mode(sim, idx) && hex_count(sim) >= 2 {
            sim.subscribe(EV_ENEMY_HIT, "klee-boombadge", move |sim, ev| {
                let Event::EnemyHit { actor, attack_tag, .. } = ev else {
                    return;
                };
                if *actor != idx || sim.active != idx {
                    return;
                }
                match *attack_tag {
                    tag::NORMAL => sim.add_status(idx, BOOM_BADGE_NORMAL_KEY, 60 * 20, true),
                    tag::ELEMENTAL_ART => sim.add_status(idx, BOOM_BADGE_SKILL_KEY, 60 * 20, true),
                    tag::ELEMENTAL_BURST => sim.add_status(idx, BOOM_BADGE_BURST_KEY, 60 * 20, true),
                    _ => {}
                }
            });
        }
        // Go swap: ResetAllNormalCounter runs first (klee may restore her saved
        // counter when swapping in with the burst up), then onExitField clears the
        // burst and fires C4.
        sim.subscribe(EV_CHARACTER_SWAP, "klee-exit", move |sim, _ev| {
            restore_normal_counter(sim, idx);
            if sim.core_status_duration(BURST_KEY) <= 0 {
                return;
            }
            sim.delete_core_status(BURST_KEY);
            trigger_c4(sim, idx);
        });
        // Go ResetAllNormalCounter after every non-attack ability (Go exec.go)
        sim.subscribe(EV_ACTION_EXEC, "klee-reset-nc", move |sim, ev| {
            let Event::ActionExec { action, .. } = ev else {
                return;
            };
            if *action == Action::Attack {
                return;
            }
            restore_normal_counter(sim, idx);
        });
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields.first().map(|s| s.as_str()) {
            Some("spark-stacks") => Some(Ok(sim.ivar(idx, "klee-a1-stacks") as f64)),
            _ => None,
        }
    }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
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
                let travel = params.get("travel").copied().unwrap_or(10);
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let (frames, hitmark) = match sim.anim_state {
                    AnimState::Dash | AnimState::Skill | AnimState::Burst => {
                        (&ATTACK_FRAMES_LAG, ATTACK_HITMARKS_LAG[n])
                    }
                    _ => (&ATTACK_FRAMES, ATTACK_HITMARKS[n]),
                };
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Pyro);
                let done = Rc::new(Cell::new(false));
                ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                // Go tryPerformAttack: fires once, at the hitmark or earlier when the
                // animation is cancelled into skill/burst/dash/jump (Info.OnRemoved).
                let try_attack = Rc::new(RefCell::new(move |sim: &mut Sim| {
                    if done.get() {
                        return;
                    }
                    done.set(true);
                    let ap = sim.pat_circle_player_to_primary(ATTACK_RADIUS[n]);
                    let cbs = if sim.chars[idx].ascension >= 1 { vec![a1_cb(idx)] } else { Vec::new() };
                    sim.queue_attack(ai.clone(), ap, 0, travel, cbs);
                    klee_c1(sim, idx, travel);
                }));
                let mut info = normal_attack_info_min(sim, idx, frames, n);
                let queued = try_attack.clone();
                info.queue_action(hitmark, move |sim| {
                    let f = queued.borrow_mut();
                    f(sim);
                });
                let removed = try_attack;
                info.on_removed(move |sim, next| {
                    if matches!(next, AnimState::Skill | AnimState::Burst | AnimState::Dash | AnimState::Jump) {
                        let f = removed.borrow_mut();
                        f(sim);
                    }
                });
                // Hexerei: Secret Rite — N3 consumes a spark for a coordinated charge;
                // C6 gives N1/N2 a 40% chance as well
                if hex_mode(sim, idx) && hex_count(sim) > 1 && sim.mod_active(idx, A1_SPARK_KEY) {
                    let coordinated =
                        n == 2 || (sim.chars[idx].cons == 6 && n < 2 && sim.rng.float64() < 0.4);
                    if coordinated {
                        queue_coordinated_charge(sim, idx);
                    }
                }
                advance_normal(sim, idx);
                sim.set_var(idx, "klee-saved-nc", sim.chars[idx].normal_counter as f64);
                Ok(info)
            }
            Action::Charge => {
                let travel = params.get("travel").copied().unwrap_or(10);
                let windup = match sim.anim_state {
                    AnimState::NormalAttack if sim.chars[idx].normal_counter == 1 || sim.chars[idx].normal_counter == 2 => 14,
                    AnimState::Skill => 14,
                    _ => 0,
                };
                let task = CHARGE_SNAPSHOT - windup;
                sim.add_task(
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 0);
                        let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Pyro);
                        ai.icd_tag = icd_tag::NONE;
                        ai.icd_group = icd_group::DEFAULT;
                        ai.strike_type = StrikeType::Blunt;
                        ai.poise_dmg = 180.0;
                        ai.durability = 25.0;
                        ai.mult = T::CHARGE[talent] * boom_badge_mult(sim, idx);
                        let snap = apply_spark(sim, idx, &mut ai);
                        let ap = sim.pat_circle_player_to_primary(3.0);
                        let cbs = if sim.chars[idx].ascension >= 4 { vec![a4_cb(idx)] } else { Vec::new() };
                        sim.queue_attack_with_snap(ai, snap, ap, (CHARGE_HITMARK - CHARGE_SNAPSHOT) + travel, cbs);
                    }),
                    task,
                );
                klee_c1(sim, idx, CHARGE_HITMARK - windup + travel);
                let mut fr = CHARGE_FRAMES;
                for v in fr.iter_mut() {
                    *v -= windup;
                }
                Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::ChargeAttack))
            }
            Action::Skill => {
                let bounce = params.get("bounce").copied().unwrap_or(1);
                let minehits = params.get("mine").copied().unwrap_or(2);
                let mine_hitmark = params.get("mine_delay").copied().unwrap_or(240);
                let release = params.get("release").copied().unwrap_or(1);
                let talent = char_talent(sim, idx, 1);
                // snapshots for every bounce/mine hit are taken at cast
                let mut bounces = Vec::new();
                for i in 0..bounce.max(0) as usize {
                    let mut ai = AttackInfo::new(idx, "Jumpy Dumpty (Bounce)", tag::ELEMENTAL_ART, Element::Pyro);
                    ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 40.0;
                    ai.durability = if i == 2 { 50.0 } else { 25.0 };
                    ai.mult = T::JUMPY[talent];
                    let snap = sim.make_snapshot(idx, &mut ai);
                    bounces.push((ai, snap));
                }
                let mut mines = Vec::new();
                for _ in 0..minehits.max(0) {
                    let mut ai = AttackInfo::new(idx, "Jumpy Dumpty (Mine)", tag::ELEMENTAL_ART, Element::Pyro);
                    ai.icd_tag = icd_tag::KLEE_FIRE_DAMAGE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::MINE[talent];
                    ai.can_be_defense_halted = true;
                    ai.is_deployable = true;
                    let snap = sim.make_snapshot(idx, &mut ai);
                    mines.push((ai, snap));
                }

                // the attacks fire (and the cooldown starts) cooldownDelay frames after the cast
                sim.add_task(
                    Box::new(move |sim| {
                        let done = Rc::new(Cell::new(false));
                        let particle_cb = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy || done.get() {
                                return;
                            }
                            done.set(true);
                            let delay = sim.chars[idx].particle_delay;
                            sim.queue_particle("klee", 4.0, Element::Pyro, delay);
                        }));
                        let ap = sim.pat_circle_player_to_primary(4.0);
                        for (i, (ai, snap)) in bounces.into_iter().enumerate() {
                            let cbs = if sim.chars[idx].ascension >= 1 {
                                vec![a1_cb(idx), particle_cb.clone(), c2_cb(idx, false)]
                            } else {
                                vec![particle_cb.clone(), c2_cb(idx, false)]
                            };
                            sim.queue_attack_with_snap(ai, snap, ap.clone(), BOUNCE_HITMARKS[i] - SKILL_COOLDOWN_DELAY, cbs);
                        }
                        let ap = sim.pat_circle_player_to_primary(2.0);
                        for (ai, snap) in mines.into_iter() {
                            sim.queue_attack_with_snap(ai, snap, ap.clone(), mine_hitmark - SKILL_COOLDOWN_DELAY, vec![c2_cb(idx, true)]);
                        }
                        klee_c1(sim, idx, BOUNCE_HITMARKS[0] - SKILL_COOLDOWN_DELAY);
                        sim.set_cd(idx, Action::Skill, 1200);
                    }),
                    SKILL_COOLDOWN_DELAY,
                );

                let fr = if release == 0 { SKILL_CANCELED_FRAMES } else { SKILL_FRAMES };
                Ok(ActionInfo::abil(fr, min_can_queue(&fr), AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Sparks'n'Splash", tag::ELEMENTAL_BURST, Element::Pyro);
                ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                ai.no_impulse = true;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;

                // Hexerei: burst resets the saved normal counter so N1Q is reset
                if hex_mode(sim, idx) && hex_count(sim) > 1 {
                    sim.set_var(idx, "klee-saved-nc", 0.0);
                }

                // lasts 10 seconds, starts after 2.2 seconds or so
                sim.add_core_status(BURST_KEY, 600 + BURST_START);

                // snapshot near the end of the animation
                let snap = Rc::new(RefCell::new(Snapshot::empty()));
                {
                    let snap = snap.clone();
                    let ai = ai.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            let mut ai = ai;
                            let s = sim.make_snapshot(idx, &mut ai);
                            *snap.borrow_mut() = s;
                        }),
                        BURST_SNAPSHOT,
                    );
                }

                // every ~1.8s shoots 3 to 5 waves
                for start in WAVE_HITMARKS {
                    let ai = ai.clone();
                    let snap = snap.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            // no more if burst has ended early
                            if sim.core_status_duration(BURST_KEY) <= 0 {
                                return;
                            }
                            let primary = sim.primary_enemy_idx();
                            let ap = sim.pat_circle_on_enemy(primary, 1.5);
                            let snap = snap.borrow().clone();
                            // wave 1 = 1
                            sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 0, Vec::new());
                            // wave 2 = 1 + 30% chance of 1
                            sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 12, Vec::new());
                            let extra2 = sim.rng.float64() < 0.3;
                            if extra2 {
                                sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 12, Vec::new());
                            }
                            // wave 3 = 1 + 50% chance of 1
                            sim.queue_attack_with_snap(ai.clone(), snap.clone(), ap.clone(), 24, Vec::new());
                            if sim.rng.float64() < 0.5 {
                                sim.queue_attack_with_snap(ai, snap, ap, 24, Vec::new());
                            }
                        }),
                        start,
                    );
                }

                // Hexerei: when the burst duration ends (while klee is active) C4 blows up
                if sim.chars[idx].cons >= 4 && hex_mode(sim, idx) {
                    sim.add_task(
                        Box::new(move |sim| {
                            // check to make sure it hasn't already exploded due to exiting field
                            if sim.active == idx {
                                trigger_c4(sim, idx);
                            }
                        }),
                        600 + BURST_START,
                    );
                }

                // every 3 seconds add energy if c6
                if sim.chars[idx].cons >= 6 {
                    let mut i = BURST_START + 180;
                    while i < BURST_START + 600 {
                        sim.add_task(
                            Box::new(move |sim| {
                                // no more if burst has ended early
                                if sim.core_status_duration(BURST_KEY) <= 0 {
                                    return;
                                }
                                for ci in 0..sim.chars.len() {
                                    if ci == idx {
                                        continue;
                                    }
                                    sim.add_energy(ci, "klee-c6", 3.0);
                                }
                            }),
                            i,
                        );
                        i += 180;
                    }
                    // add 10% pyro for 25s (50% for active hexerei klee)
                    for ci in 0..sim.chars.len() {
                        let amount: StatFn = Box::new(move |sim, x| {
                            let mut st = new_stats();
                            st[PYRO_P] = if sim.active == x && hex_mode(sim, idx) && hex_count(sim) > 1 {
                                0.5
                            } else {
                                0.1
                            };
                            Some(st)
                        });
                        sim.add_stat_mod(ci, "klee-c6", 1500, true, PYRO_P, false, amount, None);
                    }
                }

                // TODO: delay?
                if hex_mode(sim, idx) {
                    add_spark(sim, idx);
                }

                // c1 procs before the burst gadget is created, so it snaps
                klee_c1(sim, idx, BURST_SNAPSHOT - 1);

                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 9);
                sim.consume_energy(idx, 12);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
