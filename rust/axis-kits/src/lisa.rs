use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::lisa as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct LisaKit;

const CONDUCTIVE_TAG: &str = "lisa-conductive-stacks";
const PARTICLE_ICD_KEY: &str = "lisa-particle-icd";
const SKILL_PRESS_ABIL: &str = "Violet Arc (Press)";
const SKILL_HOLD_ABIL: &str = "Violet Arc (Hold)";

const ATTACK_HITMARKS: [i32; 4] = [26, 18, 17, 31];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 30);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 24);
    t[1][ATTACK] = 20;
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 40);
    t[2][CHARGE] = 34;
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 57);
    t
};

const CHARGE_HITMARK: i32 = 70;
const CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(93);
    t[ATTACK] = 91;
    t[CHARGE] = 90;
    t[DASH] = CHARGE_HITMARK;
    t[JUMP] = CHARGE_HITMARK;
    t[SWAP] = 90;
    t
};

const SKILL_PRESS_HITMARK: i32 = 22;
const SKILL_HOLD_HITMARK: i32 = 117;

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(40);
    t[ATTACK] = 37;
    t[CHARGE] = 38;
    t[DASH] = 35;
    t[JUMP] = 20;
    t[SWAP] = 20;
    t
};

const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(143);
    t[CHARGE] = 138;
    t[BURST] = 138;
    t[DASH] = 116;
    t[JUMP] = 117;
    t[SWAP] = 117;
    t
};

const BURST_HITMARK: i32 = 56;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(88);
    t[ATTACK] = 86;
    t[CHARGE] = 86;
    t[SKILL] = 87;
    t[JUMP] = 57;
    t[SWAP] = 56;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 45;
const HIGH_PLUNGE_HITMARK: i32 = 47;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_RADIUS: f64 = 3.5;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(67);
    t[ATTACK] = 58;
    t[CHARGE] = 56 - 8;
    t[SKILL] = 58;
    t[BURST] = 57;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[WALK] = 66;
    t[SWAP] = 50;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(68);
    t[ATTACK] = 60;
    t[CHARGE] = 59 - 8;
    t[SKILL] = 58;
    t[BURST] = 59;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[WALK] = 67;
    t[SWAP] = 52;
    t
};

fn make_a1_cb(sim: &Sim, idx: usize) -> Option<AttackCallback> {
    if sim.chars[idx].ascension < 1 {
        return None;
    }
    Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let Some(e) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        let count = sim.enemies[e].tags.get(CONDUCTIVE_TAG).copied().unwrap_or(0);
        if count < 3 {
            sim.enemies[e]
                .tags
                .insert(CONDUCTIVE_TAG.to_string(), count + 1);
        }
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
        let Some(e) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
            return;
        };
        sim.add_enemy_def_mod(e, "lisa-a4", -0.15, 600, true);
    })))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 12, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lisa", 5.0, Element::Electro, delay);
    }))
}

fn random_enemies_within_area(sim: &mut Sim, area: &AttackPattern, limit: usize) -> Vec<usize> {
    let mut list = sim.enemies_within_area(area);
    if list.len() <= limit {
        return list;
    }
    let mut out = Vec::with_capacity(limit);
    for _ in 0..limit {
        let pick = sim.rng.intn(list.len() as i32) as usize;
        out.push(list.swap_remove(pick));
    }
    out
}

fn random_gadgets_within_area(sim: &mut Sim, area: &AttackPattern, limit: usize) -> Vec<Point> {
    let mut list: Vec<Point> = sim
        .gadgets
        .iter()
        .filter(|g| g.alive && area.hits_circle(g.pos, g.radius))
        .map(|g| g.pos)
        .collect();
    if list.len() <= limit {
        return list;
    }
    let mut out = Vec::with_capacity(limit);
    for _ in 0..limit {
        let pick = sim.rng.intn(list.len() as i32) as usize;
        out.push(list.swap_remove(pick));
    }
    out
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    let ap = sim.pat_circle_on_player(None, 1.5);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for LisaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe_enemy_hit("lisa-skill-hold-mul", move |sim, e, ae| {
            if ae.info.abil != SKILL_HOLD_ABIL {
                return;
            }
            let stacks = sim.enemies[e]
                .tags
                .get(CONDUCTIVE_TAG)
                .copied()
                .unwrap_or(0)
                .clamp(0, 3) as usize;
            let lvl = char_talent(sim, idx, 1);
            ae.info.mult = T::SKILLHOLD[stacks][lvl];
            sim.enemies[e].tags.insert(CONDUCTIVE_TAG.to_string(), 0);
        });

        if sim.chars[idx].cons >= 6 {
            sim.subscribe(EV_CHARACTER_SWAP, "lisa-c6", move |sim, _| {
                let c6_icd = sim.ivar(idx, "lisa_c6_icd");
                if sim.f < c6_icd && c6_icd != 0 {
                    return;
                }
                if sim.active == idx {
                    let area = sim.pat_circle_on_player(None, 5.0);
                    let enemies = sim.enemies_within_area(&area);
                    for e in enemies {
                        sim.enemies[e].tags.insert(CONDUCTIVE_TAG.to_string(), 3);
                    }
                    sim.set_var(idx, "lisa_c6_icd", (sim.f + 300) as f64);
                }
            });
        }
        Ok(())
    }

    fn next_queue_item_is_valid(
        &self,
        sim: &Sim,
        idx: usize,
        action: Action,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.chars[idx].normal_counter == 0
        {
            return Some(Err(axis_core::runner::DEFAULT_CHARGE_RULE_ERROR.into()));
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hitmark = ATTACK_HITMARKS[n];

                let mut ai = AttackInfo::new(
                    idx,
                    &format!("Normal {n}"),
                    tag::NORMAL,
                    Element::Electro,
                );
                ai.icd_tag = icd_tag::LISA_ELECTRO;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];

                let ap = sim.pat_circle_player_to_primary(1.0);
                sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(
                    idx,
                    "Charge Attack",
                    tag::EXTRA,
                    Element::Electro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];

                let windup = match sim.anim_state {
                    AnimState::NormalAttack => 14,
                    AnimState::Skill if sim.ivar(idx, "lisa_last_skill_hold") != 0 => 14,
                    _ => 0,
                };

                let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 10.0, 40.0);
                let mut cbs = Vec::new();
                if let Some(cb) = make_a1_cb(sim, idx) {
                    cbs.push(cb);
                }
                sim.queue_attack(
                    ai,
                    ap,
                    CHARGE_HITMARK - windup,
                    CHARGE_HITMARK - windup,
                    cbs,
                );

                let mut fr = CHARGE_FRAMES;
                for x in fr.iter_mut() {
                    *x -= windup;
                }
                Ok(ActionInfo::abil(
                    fr,
                    CHARGE_HITMARK - windup,
                    AnimState::ChargeAttack,
                ))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0);
                sim.set_var(idx, "lisa_last_skill_hold", hold as f64);

                if hold == 1 {
                    let mut ai = AttackInfo::new(
                        idx,
                        SKILL_HOLD_ABIL,
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 50.0;

                    if sim.chars[idx].cons >= 2 {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[DEFP] = 0.25;
                            Some(st)
                        });
                        sim.add_stat_mod(idx, "lisa-c2", 126, false, DEFP, false, amount, None);
                    }

                    let c1_cb: Option<AttackCallback> = if sim.chars[idx].cons > 0 {
                        let count = Rc::new(Cell::new(0));
                        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy {
                                return;
                            }
                            let c = count.get();
                            if c == 5 {
                                return;
                            }
                            count.set(c + 1);
                            sim.queue_char_task(
                                idx,
                                Box::new(move |sim| {
                                    sim.add_energy(idx, "lisa-c1", 2.0);
                                }),
                                24,
                            );
                        })))
                    } else {
                        None
                    };

                    let area = sim.pat_circle_on_player(None, 10.0);
                    let enemies = sim.enemies_within_area(&area);
                    for e in enemies {
                        let ap = sim.pat_circle_on_enemy(e, 0.2);
                        let mut cbs = Vec::new();
                        if let Some(cb) = &c1_cb {
                            cbs.push(cb.clone());
                        }
                        cbs.push(particle_cb(idx));
                        sim.queue_attack(ai.clone(), ap, 0, SKILL_HOLD_HITMARK, cbs);
                    }

                    sim.set_cd_with_delay(idx, Action::Skill, 960, 114);

                    Ok(ActionInfo::abil(
                        SKILL_HOLD_FRAMES,
                        SKILL_HOLD_FRAMES[DASH],
                        AnimState::Skill,
                    ))
                } else {
                    let te = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(
                        idx,
                        SKILL_PRESS_ABIL,
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                    );
                    ai.icd_tag = icd_tag::LISA_ELECTRO;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Default;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[te];

                    let cb: AttackCallback =
                        Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                            if sim.active != idx || !cb.target_is_enemy {
                                return;
                            }
                            let Some(e) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
                                return;
                            };
                            let count = sim.enemies[e]
                                .tags
                                .get(CONDUCTIVE_TAG)
                                .copied()
                                .unwrap_or(0);
                            if count < 3 {
                                sim.enemies[e]
                                    .tags
                                    .insert(CONDUCTIVE_TAG.to_string(), count + 1);
                            }
                        }));

                    let ap = sim.pat_circle_player_to_primary(1.0);
                    sim.queue_attack(ai, ap, 0, SKILL_PRESS_HITMARK, vec![cb]);
                    sim.set_cd_with_delay(idx, Action::Skill, 60, 17);

                    Ok(ActionInfo::abil(
                        SKILL_PRESS_FRAMES,
                        SKILL_PRESS_FRAMES[SWAP],
                        AnimState::Skill,
                    ))
                }
            }
            Action::Burst => {
                let mut ai_init = AttackInfo::new(
                    idx,
                    "Lightning Rose (Initial)",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                );
                ai_init.icd_tag = icd_tag::NONE;
                ai_init.icd_group = icd_group::DEFAULT;
                ai_init.strike_type = StrikeType::Default;
                ai_init.durability = 0.0;
                ai_init.mult = 0.1;

                let burst_area = sim.pat_circle_on_player(None, 7.0);
                sim.queue_attack(
                    ai_init,
                    burst_area.clone(),
                    BURST_HITMARK,
                    BURST_HITMARK,
                    Vec::new(),
                );

                let tq = char_talent(sim, idx, 2);
                let mut ai_tick = AttackInfo::new(
                    idx,
                    "Lightning Rose (Tick)",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                );
                ai_tick.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai_tick.icd_group = icd_group::DEFAULT;
                ai_tick.strike_type = StrikeType::Default;
                ai_tick.durability = 25.0;
                ai_tick.mult = T::BURST[tq];

                let snap_cell = Rc::new(RefCell::new(Snapshot::empty()));
                let snap_capture = snap_cell.clone();
                let mut ai_for_snap = ai_tick.clone();
                sim.add_task(
                    Box::new(move |sim| {
                        *snap_capture.borrow_mut() = sim.make_snapshot(idx, &mut ai_for_snap);
                    }),
                    BURST_HITMARK - 1,
                );

                let first_tick = 119;
                for i in (0..15 * 60).step_by(30) {
                    let progress = i + first_tick;
                    let ai_t = ai_tick.clone();
                    let snap_ref = snap_cell.clone();
                    let area = burst_area.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            let snap = snap_ref.borrow().clone();
                            if sim.chars[idx].cons < 4 {
                                let Some(e) = sim.random_enemy_within_area(&area) else {
                                    return;
                                };
                                let ap = sim.pat_circle_on_enemy(e, 1.0);
                                let mut cbs = Vec::new();
                                if let Some(cb) = make_a4_cb(sim, idx) {
                                    cbs.push(cb);
                                }
                                sim.queue_attack_with_snap(ai_t, snap, ap, 0, cbs);
                                return;
                            }

                            let discharge_limit = 3usize;
                            let enemies = random_enemies_within_area(sim, &area, discharge_limit);
                            let enemy_count = enemies.len();

                            let gadgets = if enemy_count < discharge_limit {
                                random_gadgets_within_area(sim, &area, discharge_limit - enemy_count)
                            } else {
                                Vec::new()
                            };
                            let gadget_count = gadgets.len();

                            let total_entities = enemy_count + gadget_count;
                            let discharge_count: usize = match total_entities {
                                0 => 0,
                                1 => 1,
                                2 => {
                                    let threshold = if progress == first_tick { 0.6 } else { 0.15 };
                                    if sim.rng.float64() < threshold { 1 } else { 2 }
                                }
                                _ => {
                                    if progress == first_tick {
                                        let dc = if sim.rng.float64() < 0.55 { 1 } else { 2 };
                                        sim.set_var(idx, "lisa_prev_discharge", dc as f64);
                                        return;
                                    }
                                    let r = sim.rng.float64();
                                    match sim.ivar(idx, "lisa_prev_discharge") {
                                        1 => {
                                            if r < 0.2 {
                                                1
                                            } else if r < 0.7 {
                                                2
                                            } else {
                                                3
                                            }
                                        }
                                        2 => {
                                            if r < 0.25 {
                                                1
                                            } else if r < 0.75 {
                                                2
                                            } else {
                                                3
                                            }
                                        }
                                        3 => {
                                            if r < 0.5 { 1 } else { 2 }
                                        }
                                        _ => 0,
                                    }
                                }
                            };
                            sim.set_var(idx, "lisa_prev_discharge", discharge_count as f64);
                            if discharge_count == 0 {
                                return;
                            }

                            for e in enemies.iter().take(discharge_count) {
                                let pos = sim.enemies[*e].pos;
                                let ap = pat_circle_on_pos(pos, 1.0);
                                let mut cbs = Vec::new();
                                if let Some(cb) = make_a4_cb(sim, idx) {
                                    cbs.push(cb);
                                }
                                sim.queue_attack_with_snap(ai_t.clone(), snap.clone(), ap, 0, cbs);
                            }

                            if discharge_count > enemy_count {
                                let rem = discharge_count - enemy_count;
                                for pos in gadgets.iter().take(rem) {
                                    let ap = pat_circle_on_pos(*pos, 1.0);
                                    let mut cbs = Vec::new();
                                    if let Some(cb) = make_a4_cb(sim, idx) {
                                        cbs.push(cb);
                                    }
                                    sim.queue_attack_with_snap(ai_t.clone(), snap.clone(), ap, 0, cbs);
                                }
                            }
                        }),
                        progress,
                    );
                }

                sim.add_task(
                    Box::new(|sim| {
                        sim.status_add("lisaburst", 119 + 900);
                    }),
                    BURST_HITMARK,
                );

                sim.consume_energy(idx, 63);
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 53);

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
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Electro);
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
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Electro);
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
