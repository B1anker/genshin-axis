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

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(26, 30);
    t[1] = init_normal_cancel_slice(18, 24);
    t[1][ATTACK] = 20;
    t[2] = init_normal_cancel_slice(17, 40);
    t[2][CHARGE] = 34;
    t[3] = init_normal_cancel_slice(31, 57);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [26, 18, 17, 31];

// hitmark frame, includes CA windup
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

fn conductive_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        // doesn't stack off-field
        if sim.active != idx {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        let count = sim.enemies[e].tags.get(CONDUCTIVE_TAG).copied().unwrap_or(0);
        if count < 3 {
            sim.enemies[e].tags.insert(CONDUCTIVE_TAG.to_string(), count + 1);
        }
    }))
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, (0.2 * 60.0) as i32, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("lisa", 5.0, Element::Electro, delay);
    }))
}

// consumes the target's Conductive stacks when a Violet Arc (Hold) hit lands
fn hold_consume_cb() -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        if cb.abil != SKILL_HOLD_ABIL {
            return;
        }
        sim.enemies[e].tags.insert(CONDUCTIVE_TAG.to_string(), 0);
    }))
}

// A4: opponents hit by Lightning Rose have their DEF decreased by 15% for 10s.
fn burst_a4_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.chars[idx].ascension < 4 {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_def_mod(e, "lisa-a4", -0.15, 600, true);
    }))
}

#[allow(clippy::too_many_arguments)]
fn discharge(sim: &mut Sim, ai: &AttackInfo, snap: &Snapshot, pos: Point, a4: &AttackCallback) {
    let pat = AttackPattern::new_circle(pos, 1.0, default_direction(), 360.0);
    sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 0, vec![a4.clone()]);
}

fn burst_tick(sim: &mut Sim, idx: usize, ai: &AttackInfo, snap: &Snapshot, area: &AttackPattern, first: bool) {
    let a4 = burst_a4_cb(idx);
    // logic below c4 is fairly simple: 1 discharge to a random enemy in the area
    if sim.chars[idx].cons < 4 {
        let Some(enemy) = sim.random_enemy_within_area(area) else {
            return;
        };
        let pos = sim.enemies[enemy].pos;
        discharge(sim, ai, snap, pos, &a4);
        return;
    }

    // at C4 and above:
    // - spawn up to 3 attacks based on enemy + gadget count
    // - priority: enemy > gadget
    let discharge_limit = 3;
    let enemies = sim.random_enemies_within_area(area, discharge_limit);
    let enemy_count = enemies.len();

    let mut gadgets = Vec::new();
    if enemy_count < discharge_limit {
        gadgets = sim.random_gadgets_within_area(area, discharge_limit - enemy_count);
    }
    let gadget_count = gadgets.len();

    let mut discharge_count = 0;
    match enemy_count + gadget_count {
        0 => {}
        1 => discharge_count = 1,
        2 => {
            let mut threshold = 0.15;
            if first {
                // first arc: 60% chance 1, 40% chance 2
                threshold = 0.6;
            }
            // rest: 15% chance 1, 85% chance 2
            if sim.rng.float64() < threshold {
                discharge_count = 1;
            } else {
                discharge_count = 2;
            }
        }
        _ => {
            // 3 or more entities
            if first {
                // first arc: 55% 1, 45% 2; Go returns without discharging on the first arc
                if sim.rng.float64() < 0.55 {
                    discharge_count = 1;
                } else {
                    discharge_count = 2;
                }
                sim.set_var(idx, "lisa-prev-discharge", discharge_count as f64);
                return;
            }
            let rand = sim.rng.float64();
            match sim.ivar(idx, "lisa-prev-discharge") {
                1 => {
                    // after a 1: 20% 1, 50% 2, 30% 3
                    if rand < 0.2 {
                        discharge_count = 1;
                    } else if rand < 0.7 {
                        discharge_count = 2;
                    } else {
                        discharge_count = 3;
                    }
                }
                2 => {
                    // after a 2: 25% 1, 50% 2, 25% 3
                    if rand < 0.25 {
                        discharge_count = 1;
                    } else if rand < 0.75 {
                        discharge_count = 2;
                    } else {
                        discharge_count = 3;
                    }
                }
                3 => {
                    // after a 3: next is 50% 1, 50% 2, 0% 3
                    if rand < 0.5 {
                        discharge_count = 1;
                    } else {
                        discharge_count = 2;
                    }
                }
                _ => {}
            }
        }
    }
    sim.set_var(idx, "lisa-prev-discharge", discharge_count as f64);
    if discharge_count == 0 {
        return;
    }

    // target up to 3 enemies
    let mut remaining = discharge_count;
    for i in 0..discharge_count {
        if (i as usize) < enemy_count {
            let pos = sim.enemies[enemies[i as usize]].pos;
            discharge(sim, ai, snap, pos, &a4);
            remaining -= 1;
        }
    }

    // if less than 3 enemies were targeted, then check for gadgets
    for i in 0..remaining {
        if (i as usize) < gadget_count {
            let pos = sim.gadgets[gadgets[i as usize]].pos;
            discharge(sim, ai, snap, pos, &a4);
        }
    }
}

impl CharacterKit for LisaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 6 {
            // C6: swapping to Lisa applies 3 Conductive stacks to nearby opponents
            sim.subscribe(EV_CHARACTER_SWAP, "lisa-c6", move |sim, ev| {
                let Event::CharacterSwap { .. } = ev else {
                    return;
                };
                let f = sim.f;
                let icd = sim.ivar(idx, "lisa-c6-icd");
                if f < icd && icd != 0 {
                    return;
                }
                if sim.active != idx {
                    return;
                }
                let pat = sim.pat_circle_on_player(None, 5.0);
                for e in sim.enemies_within_area(&pat) {
                    sim.enemies[e].tags.insert(CONDUCTIVE_TAG.to_string(), 3);
                }
                sim.set_var(idx, "lisa-c6-icd", (f + 300) as f64);
            });
        }
        Ok(())
    }

    fn next_queue_item_valid(
        &self,
        sim: &Sim,
        _idx: usize,
        action: Action,
        _params: &HashMap<String, i32>,
    ) -> Option<Result<(), String>> {
        if action == Action::Charge
            && sim.last_action.kind == Action::Attack
            && sim.active_char().normal_counter == 0
        {
            return Some(Err("invalid charge action".to_string()));
        }
        None
    }

    // Go's OnEnemyHit hook "lisa-skill-hold-mul": hold skill damage depends on Conductive
    // stacks; the stacks themselves are consumed by hold_consume_cb after damage lands.
    fn on_enemy_hit(&mut self, sim: &Sim, idx: usize, atk: &mut AttackInfo, enemy: usize) {
        if atk.abil != SKILL_HOLD_ABIL {
            return;
        }
        let stacks = sim.enemies[enemy].tags.get(CONDUCTIVE_TAG).copied().unwrap_or(0);
        let talent = char_talent(sim, idx, 1);
        atk.mult = T::SKILLHOLD[stacks.clamp(0, 3) as usize][talent];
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
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Electro);
                ai.icd_tag = icd_tag::LISA_ELECTRO;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                let ap = sim.pat_circle_player_to_primary(1.0);
                let hm = ATTACK_HITMARKS[n];
                sim.queue_attack(ai, ap, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                // skip CA windup if we're in NA or Skill (Hold) animation
                let windup = match sim.anim_state {
                    AnimState::NormalAttack => 14,
                    AnimState::Skill if sim.last_action.param.get("hold").copied().unwrap_or(0) != 0 => 14,
                    _ => 0,
                };
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 25.0;
                ai.mult = T::CHARGE[talent];
                let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), 10.0, 40.0);
                let cbs = if sim.chars[idx].ascension >= 1 { vec![conductive_cb(idx)] } else { Vec::new() };
                sim.queue_attack(ai, ap, CHARGE_HITMARK - windup, CHARGE_HITMARK - windup, cbs);
                let mut fr = CHARGE_FRAMES;
                if windup != 0 {
                    for v in fr.iter_mut() {
                        *v -= windup;
                    }
                }
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK - windup, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0);
                if hold == 1 {
                    Ok(skill_hold(sim, idx))
                } else {
                    Ok(skill_press(sim, idx))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                // first zap has no icd and hits everyone
                let mut ai = AttackInfo::new(idx, "Lightning Rose (Initial)", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Default;
                ai.durability = 0.0;
                ai.mult = 0.1;
                // does not apply def shred
                let ap = sim.pat_circle_on_player(None, 7.0);
                sim.queue_attack(ai, ap.clone(), BURST_HITMARK, BURST_HITMARK, Vec::new());

                // duration is 15 seconds, tick every .5 sec; 30 zaps once every 30 frames, starting at 119
                let mut ai_tick = AttackInfo::new(idx, "Lightning Rose (Tick)", tag::ELEMENTAL_BURST, Element::Electro);
                ai_tick.icd_tag = icd_tag::ELEMENTAL_BURST;
                ai_tick.icd_group = icd_group::DEFAULT;
                ai_tick.strike_type = StrikeType::Default;
                ai_tick.durability = 25.0;
                ai_tick.mult = T::BURST[talent];

                let snap = Rc::new(RefCell::new(Snapshot::empty()));
                {
                    let snap = snap.clone();
                    let ai = ai_tick.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            let mut ai = ai;
                            let s = sim.make_snapshot(idx, &mut ai);
                            *snap.borrow_mut() = s;
                        }),
                        BURST_HITMARK - 1,
                    );
                }

                let burst_area = ap;
                let first_tick = 119;
                let mut i = 0;
                while i < 15 * 60 {
                    let progress = i + first_tick;
                    let ai = ai_tick.clone();
                    let snap = snap.clone();
                    let area = burst_area.clone();
                    let first = progress == first_tick;
                    sim.add_task(
                        Box::new(move |sim| {
                            let snap = snap.borrow().clone();
                            burst_tick(sim, idx, &ai, &snap, &area, first);
                        }),
                        progress,
                    );
                    i += 30;
                }

                // add a status for this just in case someone cares
                sim.add_task(
                    Box::new(move |sim| {
                        sim.add_core_status("lisaburst", 119 + 900);
                    }),
                    BURST_HITMARK,
                );

                // burst cd starts 53 frames after executed; energy usually consumed after 63 frames
                sim.consume_energy(idx, 63);
                sim.set_cd_with_delay(idx, Action::Burst, 1200, 53);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[SWAP], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}

fn skill_press(sim: &mut Sim, idx: usize) -> ActionInfo {
    let talent = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, SKILL_PRESS_ABIL, tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::LISA_ELECTRO;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = T::SKILLPRESS[talent];
    let ap = sim.pat_circle_player_to_primary(1.0);
    sim.queue_attack(ai, ap, 0, SKILL_PRESS_HITMARK, vec![conductive_cb(idx)]);
    sim.set_cd_with_delay(idx, Action::Skill, 60, 17);
    ActionInfo::abil(SKILL_PRESS_FRAMES, SKILL_PRESS_FRAMES[SWAP], AnimState::Skill)
}

fn skill_hold(sim: &mut Sim, idx: usize) -> ActionInfo {
    // no multiplier as that's target dependent (set in on_enemy_hit)
    let mut ai = AttackInfo::new(idx, SKILL_HOLD_ABIL, tag::ELEMENTAL_ART, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 50.0;

    // c2 add defense? no interruptions either way
    if sim.chars[idx].cons >= 2 {
        // increase def for the duration of this abil in however many frames
        let amount: StatFn = Box::new(|_, _| {
            let mut st = new_stats();
            st[DEFP] = 0.25;
            Some(st)
        });
        sim.add_stat_mod(idx, "lisa-c2", 126, false, DEFP, false, amount, None);
    }

    // c1 adds 2 energy per opponent hit, up to 5; hold E always gens 5 orbs at c0
    let cbs = match sim.chars[idx].cons > 0 {
        true => {
            let count = Rc::new(Cell::new(0));
            let c1cb = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                if !cb.target_is_enemy {
                    return;
                }
                if count.get() == 5 {
                    return;
                }
                count.set(count.get() + 1);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim| {
                        sim.add_energy(idx, "lisa-c1", 2.0);
                    }),
                    (0.4 * 60.0) as i32,
                );
            }));
            vec![c1cb, hold_consume_cb(), particle_cb(idx)]
        }
        false => vec![hold_consume_cb(), particle_cb(idx)],
    };

    let pat = sim.pat_circle_on_player(None, 10.0);
    let enemies = sim.enemies_within_area(&pat);
    for e in enemies {
        let ap = sim.pat_circle_on_enemy(e, 0.2);
        sim.queue_attack(ai.clone(), ap, 0, SKILL_HOLD_HITMARK, cbs.clone());
    }

    sim.set_cd_with_delay(idx, Action::Skill, 960, 114);
    ActionInfo::abil(SKILL_HOLD_FRAMES, SKILL_HOLD_FRAMES[DASH], AnimState::Skill)
}
