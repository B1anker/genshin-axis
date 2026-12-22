use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::mualani as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct MualaniKit;

const ATTACK_HITMARKS: [i32; 3] = [11, 9, 31];
const ATTACK_CQA: [i32; 3] = [11, 8, 31];
const SHARK_BITE_HITMARKS: [i32; 4] = [7, 7, 7, 42];
const SHORT_CHARGE_HITMARK: i32 = 71;
const BURST_HITMARK: i32 = 108;
const SKILL_DELAY: i32 = 2;
const A1_DELAY: i32 = 20;

const PARTICLE_ICD_KEY: &str = "mualani-particle-icd";
const MOMENTUM_ICD_KEY: &str = "mualani-momentum-icd";
const SURFING_KEY: &str = "mualani-surfing";
const MARKED_KEY: &str = "marked-as-prey";
const C4_KEY: &str = "mualani-c4";

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 33),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 32),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 67),
        ];
        t[0][ATTACK] = 23;
        t[0][CHARGE] = 22;
        t[0][SKILL] = 13;
        t[0][BURST] = 11;
        t[0][DASH] = 12;
        t[0][JUMP] = 13;
        t[0][SWAP] = 11;
        t[1][ATTACK] = 22;
        t[1][CHARGE] = 24;
        t[1][SKILL] = 11;
        t[1][BURST] = 11;
        t[1][DASH] = 10;
        t[1][JUMP] = 10;
        t[1][SWAP] = 8;
        t[2][ATTACK] = 54;
        t[2][CHARGE] = 52;
        t[2][SKILL] = 32;
        t[2][BURST] = 33;
        t[2][DASH] = 32;
        t[2][JUMP] = 34;
        t[2][SWAP] = 32;
        t
    };
    &TABLE
}

fn cancel_nightsoul(sim: &mut Sim, idx: usize) {
    sim.ns_exit_blessing(idx);
    sim.set_cd(idx, Action::Skill, 6 * 60);
    sim.reset_action_cooldown(idx, Action::Attack);
    sim.delete_mod(idx, SURFING_KEY);
    sim.set_var(idx, "mualani_momentum", 0.0);
    sim.set_var(idx, "mualani_ns_src", -1.0);
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, val: f64) {
    sim.ns_consume(idx, val);
    if sim.ns_points(idx) <= 0.00001 {
        cancel_nightsoul(sim, idx);
    }
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "mualani_ns_src") != src || !sim.ns_has_blessing(idx) {
        return;
    }
    reduce_ns_points(sim, idx, 1.0);
    sim.queue_char_task(idx, Box::new(move |s| ns_reduce_task(s, idx, src)), 6);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 9999 * 60, true);
        let count = if sim.rng.float64() < 0.5 { 5.0 } else { 4.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("mualani", count, Element::Hydro, delay);
    }))
}

fn remove_mark_cb() -> AttackCallback {
    Rc::new(RefCell::new(|sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.delete_enemy_mod(e, MARKED_KEY);
    }))
}

fn a1_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].ascension < 1 || sim.ivar(idx, "mualani_a1_cnt") >= 2 || done.get() || !cb.target_is_enemy {
            return;
        }
        done.set(true);
        let cnt = sim.ivar(idx, "mualani_a1_cnt") + 1;
        sim.set_var(idx, "mualani_a1_cnt", cnt as f64);
        sim.queue_char_task(
            idx,
            Box::new(move |s| {
                if !s.ns_has_blessing(idx) {
                    return;
                }
                s.ns_generate(idx, 20.0);
                if s.chars[idx].cons >= 2 {
                    let m = (s.ivar(idx, "mualani_momentum") + 1).min(3);
                    s.set_var(idx, "mualani_momentum", m as f64);
                    if s.ivar(idx, "mualani_a1_cnt") == 2 {
                        for i in 0..12 {
                            s.queue_char_task(idx, Box::new(move |s2| s2.ns_generate(idx, 1.0)), i * 10 + 10);
                        }
                    }
                }
                if s.chars[idx].cons >= 4 {
                    s.add_energy(idx, C4_KEY, 8.0);
                }
            }),
            A1_DELAY,
        );
    }))
}

impl CharacterKit for MualaniKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 60.0;

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "mualani-a4-nightsoul", move |s, _ev| {
                let st = (s.ivar(idx, "mualani_a4") + 1).min(3);
                s.set_var(idx, "mualani_a4", st as f64);
            });
        }

        if sim.chars[idx].cons >= 4 {
            let amt: AttackFn = Box::new(|_, _, info, _, _| {
                if info.attack_tag == tag::ELEMENTAL_BURST {
                    let mut st = new_stats();
                    st[DMG_P] = 0.75;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, C4_KEY, -1, true, amt);
        }

        sim.subscribe(EV_CHARACTER_SWAP, "mualani-exit", move |s, _ev| {
            if s.ns_has_blessing(idx) {
                cancel_nightsoul(s, idx);
            }
        });

        sim.subscribe(EV_TICK, "mualani-surfing", move |s, _ev| {
            if s.active != idx || !s.ns_has_blessing(idx) || !s.mod_active(idx, SURFING_KEY) {
                return;
            }
            if !matches!(s.anim_state, AnimState::Dash | AnimState::Jump | AnimState::Walk) {
                return;
            }
            let ap = s.pat_box_on_player(Some(Point::new(0.0, 0.9)), 0.0, 1.0);
            let mut will_hit = false;
            for ei in 0..s.enemies.len() {
                let en = &s.enemies[ei];
                if !en.alive || s.enemy_has_mod(ei, MOMENTUM_ICD_KEY) {
                    continue;
                }
                if ap.hits_circle(en.pos, en.radius) {
                    will_hit = true;
                    break;
                }
            }
            if !will_hit {
                return;
            }
            let mut ai = AttackInfo::new(idx, "Surfing Hit", tag::NONE, Element::Physical);
            ai.strike_type = StrikeType::Spear;
            ai.durability = 100.0;
            ai.hitlag_factor = 0.01;
            ai.can_be_defense_halted = true;
            ai.is_deployable = true;
            let cb: AttackCallback = Rc::new(RefCell::new(move |s2: &mut Sim, cb: &AttackCB| {
                if !cb.target_is_enemy {
                    return;
                }
                let e = (cb.target_key - 1).max(0) as usize;
                if s2.enemy_has_mod(e, MOMENTUM_ICD_KEY) {
                    return;
                }
                s2.add_enemy_status(e, MARKED_KEY, 10 * 60, true);
                s2.add_enemy_status(e, MOMENTUM_ICD_KEY, 42, false);
                let m = (s2.ivar(idx, "mualani_momentum") + 1).min(3);
                s2.set_var(idx, "mualani_momentum", m as f64);
            }));
            s.queue_attack(ai, ap, 0, 0, vec![cb]);
        });

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn next_queue_item_is_valid(&self, sim: &Sim, idx: usize, action: Action) -> Option<Result<(), String>> {
        (action == Action::Charge && sim.ns_has_blessing(idx)).then(|| Err(NEEDS_ATTACK.into()))
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if action == Action::Attack && sim.ns_has_blessing(idx) && sim.charges(idx, Action::Attack) <= 0 {
            return Some((false, Failure::CharacterDeceased));
        }
        None
    }

    fn action_stam(&self, sim: &Sim, idx: usize, _action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if sim.ns_has_blessing(idx) {
            return Some(0.0);
        }
        None
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        match fields[0].as_str() {
            "momentum" => Some(Ok(sim.var(idx, "mualani_momentum"))),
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
                    let travel = *params.get("travel").unwrap_or(&10);
                    sim.chars[idx].normal_counter = 0;
                    let stacks = sim.ivar(idx, "mualani_momentum").clamp(0, 3) as usize;
                    sim.queue_char_task(
                        idx,
                        Box::new(move |s| {
                            s.set_var(idx, "mualani_momentum", 0.0);
                            let ts = char_talent(s, idx, 1);
                            let c1_bonus = if s.chars[idx].cons >= 1 && s.ivar(idx, "mualani_c1_done") == 0 {
                                if s.chars[idx].cons < 6 {
                                    s.set_var(idx, "mualani_c1_done", 1.0);
                                }
                                0.66
                            } else {
                                0.0
                            };
                            let mut mult = T::BITE[ts] + T::MOMENTUMBONUS[ts] * (stacks as f64) + c1_bonus;
                            let abil = if stacks >= 3 {
                                mult += T::SURGINGBITE[ts];
                                "Sharky's Surging Bite".to_string()
                            } else {
                                format!("Sharky's Bite ({stacks} momentum)")
                            };
                            let mut ai = AttackInfo::new(idx, &abil, tag::NORMAL, Element::Hydro).with_nightsoul();
                            ai.durability = 25.0;

                            let pe = s.primary_enemy_idx();
                            let pk = s.enemies[pe].key;
                            let ppos = s.enemies[pe].pos;
                            let mut missile_keys = Vec::new();
                            if s.enemy_has_mod(pe, MARKED_KEY) {
                                for ei in 0..s.enemies.len() {
                                    if ei != pe && s.enemies[ei].alive && s.enemy_has_mod(ei, MARKED_KEY)
                                        && ppos.distance(s.enemies[ei].pos) <= 5.0 + s.enemies[ei].radius
                                    {
                                        missile_keys.push(s.enemies[ei].key);
                                    }
                                }
                                mult *= (1.0 - 0.14 * missile_keys.len() as f64).max(0.72);
                            }
                            ai.flat_dmg = mult * s.char_max_hp(idx);
                            s.queue_attack(
                                ai.clone(),
                                AttackPattern::single_target(pk),
                                0,
                                0,
                                vec![particle_cb(idx), remove_mark_cb(), a1_cb(idx)],
                            );
                            ai.abil = "Shark Missile".into();
                            for mk in missile_keys {
                                s.queue_attack(
                                    ai.clone(),
                                    AttackPattern::single_target(mk),
                                    0,
                                    travel,
                                    vec![remove_mark_cb()],
                                );
                            }
                            s.set_cd_with_delay(idx, Action::Attack, 108, 0);
                        }),
                        SHARK_BITE_HITMARKS[stacks],
                    );
                    let mut fr = if stacks >= 3 {
                        let mut f = init_abil_slice(258);
                        f[ATTACK] = 144;
                        f[SKILL] = 79;
                        f[BURST] = 82;
                        f[DASH] = 78;
                        f[JUMP] = 81;
                        f[WALK] = 81;
                        f
                    } else {
                        let mut f = init_abil_slice(215);
                        f[ATTACK] = 109;
                        f[SKILL] = 39;
                        f[BURST] = 40;
                        f[DASH] = 40;
                        f[JUMP] = 40;
                        f[WALK] = 39;
                        f
                    };
                    let cqa = if stacks >= 3 { fr[DASH] } else { fr[WALK] };
                    let _ = &mut fr;
                    return Ok(ActionInfo::abil(fr, cqa, AnimState::NormalAttack));
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Hydro);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                let pat = sim.pat_circle_on_primary(0.7);
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, attack_table(), nc, ATTACK_CQA[nc]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let windup = match sim.anim_state {
                    AnimState::Idle | AnimState::Dash | AnimState::Jump | AnimState::Walk | AnimState::Swap => 13,
                    _ => 0,
                };
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charge Attack", tag::EXTRA, Element::Hydro);
                ai.durability = 25.0;
                ai.mult = T::CHARGE[t];
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.5);
                sim.queue_attack(ai, pat, SHORT_CHARGE_HITMARK + windup, SHORT_CHARGE_HITMARK + windup, Vec::new());
                let mut fr = init_abil_slice(100 + windup);
                fr[ATTACK] = 73 + windup;
                fr[CHARGE] = 85 + windup;
                fr[SKILL] = 72 + windup;
                fr[BURST] = 73 + windup;
                fr[DASH] = 72 + windup;
                fr[JUMP] = 73 + windup;
                fr[SWAP] = 71 + windup;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.ns_has_blessing(idx) {
                    cancel_nightsoul(sim, idx);
                    let mut fr = init_abil_slice(17);
                    fr[ATTACK] = 7;
                    fr[BURST] = 4;
                    fr[DASH] = 13;
                    fr[JUMP] = 12;
                    fr[WALK] = 12;
                    fr[SWAP] = 11;
                    return Ok(ActionInfo::abil(fr, fr[BURST], AnimState::Skill));
                }
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        s.ns_enter_blessing(idx, 60.0);
                        s.delete_mod(idx, PARTICLE_ICD_KEY);
                        s.set_var(idx, "mualani_a1_cnt", 0.0);
                        s.set_var(idx, "mualani_c1_done", 0.0);
                        if s.chars[idx].cons >= 2 {
                            s.set_var(idx, "mualani_momentum", 2.0);
                        }
                        let src = s.f;
                        s.set_var(idx, "mualani_ns_src", src as f64);
                        s.queue_char_task(
                            idx,
                            Box::new(move |s2| {
                                s2.add_status(idx, SURFING_KEY, -1, false);
                                ns_reduce_task(s2, idx, src);
                            }),
                            6,
                        );
                    }),
                    SKILL_DELAY,
                );
                let is_walking = sim.anim_state == AnimState::Walk;
                let mut fr = init_abil_slice(69);
                fr[ATTACK] = 5;
                fr[BURST] = 6;
                fr[DASH] = 15;
                fr[JUMP] = 18;
                fr[WALK] = if is_walking { SKILL_DELAY } else { 19 };
                fr[SWAP] = 65;
                let cqa = if is_walking { SKILL_DELAY } else { fr[ATTACK] };
                Ok(ActionInfo::abil(fr, cqa, AnimState::Skill))
            }
            Action::Burst => {
                let travel = *params.get("travel").unwrap_or(&70);
                let stacks = sim.ivar(idx, "mualani_a4");
                sim.set_var(idx, "mualani_a4", 0.0);
                let area = sim.pat_circle_on_primary(5.0);
                sim.queue_char_task(
                    idx,
                    Box::new(move |s| {
                        let mut ai = AttackInfo::new(idx, "Boomsharka-laka", tag::ELEMENTAL_BURST, Element::Hydro).with_nightsoul();
                        ai.durability = 25.0;
                        let snap = snap_for(s, idx, &mut ai);
                        s.add_task(
                            Box::new(move |s2| {
                                let hp = s2.char_max_hp(idx);
                                let t = char_talent(s2, idx, 2);
                                ai.flat_dmg = T::BURST[t] * hp;
                                if s2.chars[idx].ascension >= 4 {
                                    ai.flat_dmg += 0.15 * stacks as f64 * hp;
                                }
                                s2.queue_attack_with_snap(ai, snap, area, 0, Vec::new());
                            }),
                            travel,
                        );
                    }),
                    BURST_HITMARK,
                );
                sim.set_cd_with_delay(idx, Action::Burst, 15 * 60, 0);
                sim.consume_energy(idx, 11);
                let mut fr = init_abil_slice(180);
                fr[ATTACK] = 167;
                fr[SKILL] = 166;
                fr[DASH] = 167;
                fr[JUMP] = 167;
                fr[WALK] = 167;
                fr[SWAP] = 108;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Dash => {
                if sim.ns_has_blessing(idx) {
                    reduce_ns_points(sim, idx, 10.0);
                    let mut fr = init_abil_slice(24);
                    fr[ATTACK] = 3;
                    fr[SKILL] = 2;
                    fr[BURST] = 4;
                    fr[JUMP] = 2;
                    fr[WALK] = 3;
                    fr[SWAP] = 1;
                    return Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Dash));
                }
                Ok(sim.default_dash(idx, params))
            }
            Action::Jump => {
                if sim.ns_has_blessing(idx) {
                    if sim.last_action.kind == Action::Dash {
                        reduce_ns_points(sim, idx, 14.0);
                    } else {
                        reduce_ns_points(sim, idx, 2.0);
                    }
                    let mut fr = init_abil_slice(54);
                    fr[ATTACK] = 4;
                    fr[BURST] = 50;
                    fr[DASH] = 49;
                    fr[JUMP] = 50;
                    fr[WALK] = 47;
                    fr[SWAP] = 48;
                    return Ok(ActionInfo::abil(fr, fr[ATTACK], AnimState::Jump));
                }
                Ok(sim.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
