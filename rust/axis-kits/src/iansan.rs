use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::iansan as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct IansanKit;

const ATTACK_HITMARKS: [i32; 3] = [14, 7, 22];
const CHARGE_HITMARK: i32 = 21;
const SWIFT_HITMARK: i32 = 25;
const SKILL_HITMARK: i32 = 9;
const BURST_HITMARK: i32 = 38;
const HIGH_ATK: f64 = 0.27;
const LOW_ATK: f64 = 0.005;

const FAST_SKILL_KEY: &str = "fast-skill";
const BURST_STATUS: &str = "iansan-burst";
const BURST_BUFF_STATUS: &str = "iansan-burst-buff";
const A1_KEY: &str = "precise-movement";
const A1_ICD_KEY: &str = "precise-movement-icd";
const A4_KEY: &str = "warming-up";
const A4_ICD_KEY: &str = "warming-up-icd";
const C1_ICD_KEY: &str = "iansan-c1-icd";
const C2_KEY: &str = "iansan-c2";
const C6_KEY: &str = "iansan-c6";

fn attack_table() -> &'static [[i32; FRAMES_LEN]] {
    static TABLE: [[i32; FRAMES_LEN]; 3] = {
        let mut t = [
            init_normal_cancel_slice(ATTACK_HITMARKS[0], 27),
            init_normal_cancel_slice(ATTACK_HITMARKS[1], 31),
            init_normal_cancel_slice(ATTACK_HITMARKS[2], 55),
        ];
        t[0][ATTACK] = 21;
        t[0][CHARGE] = 21;
        t[1][ATTACK] = 25;
        t[1][CHARGE] = 25;
        t[2][ATTACK] = 53;
        t
    };
    &TABLE
}

fn a1_add_buff(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let amt: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[ATKP] = 0.2;
        Some(st)
    });
    sim.add_stat_mod(idx, A1_KEY, 15 * 60, true, NO_STAT, false, amt, None);
}

fn exit_nightsoul(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "iansan_ns_src", -1.0);
    sim.set_var(idx, "iansan_burst_src", -1.0);
    sim.ns_exit_blessing(idx);
    sim.ns_clear(idx);
    sim.delete_mod(idx, BURST_STATUS);
    sim.delete_mod(idx, A1_KEY);
}

fn reduce_ns_points(sim: &mut Sim, idx: usize, points: f64) {
    sim.ns_consume(idx, points);
    if sim.chars[idx].cons >= 1 && !sim.mod_active(idx, C1_ICD_KEY) {
        let c1 = sim.var(idx, "iansan_c1_pts") + points;
        if c1 >= 6.0 {
            sim.add_energy(idx, "iansan-c1", 15.0);
            sim.add_status(idx, C1_ICD_KEY, 18 * 60, true);
            sim.set_var(idx, "iansan_c1_pts", 0.0);
        } else {
            sim.set_var(idx, "iansan_c1_pts", c1);
        }
    }
    if sim.ns_points(idx) <= 0.2 {
        exit_nightsoul(sim, idx);
    }
}

fn ns_reduce_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |s| {
            if s.ivar(idx, "iansan_ns_src") != src {
                return;
            }
            reduce_ns_points(s, idx, 0.6);
            if s.ns_points(idx) <= 0.2 {
                return;
            }
            ns_reduce_task(s, idx, src);
        }),
        6,
    );
}

fn enter_nightsoul(sim: &mut Sim, idx: usize, points: f64) {
    let src = sim.f;
    sim.set_var(idx, "iansan_ns_src", src as f64);
    sim.ns_enter_timed(idx, points, 16 * 60, Some(Box::new(move |s| exit_nightsoul(s, idx))));
    ns_reduce_task(sim, idx, src);
}

fn update_atk_buff(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "iansan_burst_src") != src {
        return;
    }
    if !sim.mod_active(idx, BURST_STATUS) {
        sim.set_var(idx, "iansan_atk_buff", 0.0);
        return;
    }
    let pts = sim.ns_points(idx);
    let rate = if pts < 42.0 { LOW_ATK * pts } else { HIGH_ATK };
    let base = sim.non_extra_stat(idx, BASE_ATK);
    let atkp = sim.non_extra_stat(idx, ATKP);
    let atk = sim.non_extra_stat(idx, ATK);
    let non_extra_atk = base * (1.0 + atkp) + atk;
    let t = char_talent(sim, idx, 2);
    sim.set_var(idx, "iansan_atk_buff", (non_extra_atk * rate).min(T::MAXATK[t]));
    sim.queue_char_task(idx, Box::new(move |s| update_atk_buff(s, idx, src)), 18);
}

fn restore_points_task(sim: &mut Sim, idx: usize, src: i32) {
    sim.add_task(
        Box::new(move |s| {
            if s.ivar(idx, "iansan_burst_src") != src {
                return;
            }
            if !s.mod_active(idx, BURST_STATUS) {
                s.set_var(idx, "iansan_c4_stacks", 0.0);
                return;
            }
            let a1_pts = if s.chars[idx].ascension >= 1 && s.mod_active(idx, A1_KEY) {
                if s.ivar(idx, "iansan_a1_inc") != 0 {
                    s.set_var(idx, "iansan_a1_inc", 0.0);
                    4.0
                } else {
                    1.0
                }
            } else {
                0.0
            };
            let c4_pts = if s.chars[idx].cons >= 4 {
                let mut p = s.var(idx, "iansan_overflow") * 0.5;
                let st = s.ivar(idx, "iansan_c4_stacks");
                if st > 0 {
                    p += 4.0;
                    s.set_var(idx, "iansan_c4_stacks", (st - 1) as f64);
                }
                p
            } else {
                0.0
            };
            let points = a1_pts + c4_pts;
            let overflow = (s.ns_points(idx) + points - s.chars[idx].nightsoul_max).max(0.0);
            s.set_var(idx, "iansan_overflow", overflow);
            if overflow > 0.0 && s.chars[idx].cons >= 6 {
                let act = s.active;
                let amt: AttackFn = Box::new(|_, _, _, _, _| {
                    let mut st = new_stats();
                    st[DMG_P] = 0.25;
                    Some(st)
                });
                s.add_attack_mod(act, C6_KEY, 3 * 60, true, amt);
            }
            if points > 0.0 {
                s.ns_generate(idx, points);
            }
            if points >= 1.0 && s.mod_active(idx, A4_KEY) && !s.mod_active(idx, A4_ICD_KEY) {
                let tgt = s.active;
                let src_heal = s.char_total_atk(idx) * 0.6;
                let bonus = s.stat(idx, HEAL);
                s.heal(idx, tgt, "Warming Up", src_heal, bonus);
                s.add_status(idx, A4_ICD_KEY, 168, true);
            }
            restore_points_task(s, idx, src);
        }),
        60,
    );
}

fn charged_swift(sim: &mut Sim, idx: usize) -> ActionInfo {
    let t = char_talent(sim, idx, 1);
    let mut ai = AttackInfo::new(idx, "Swift Stormflight", tag::EXTRA, Element::Electro).with_nightsoul();
    ai.poise_dmg = 120.0;
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
    ai.strike_type = StrikeType::Blunt;
    ai.ignore_infusion = true;
    ai.durability = 25.0;
    ai.hitlag_factor = 0.01;
    ai.hitlag_halt_frames = 0.05 * 60.0;
    ai.mult = T::SWIFT[t];
    let pe = sim.primary_enemy_idx();
    let epos = calc_offset_point(sim.enemies[pe].pos, Point::new(0.0, 0.5), default_direction());
    let pat = AttackPattern::new_circle(epos, 2.5, default_direction(), 360.0);
    let mut cbs = Vec::new();
    if sim.chars[idx].ascension >= 1 {
        let done = Rc::new(Cell::new(false));
        cbs.push(Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
            if done.get() || !cb.target_is_enemy {
                return;
            }
            a1_add_buff(s, idx);
            done.set(true);
        })) as AttackCallback);
    }
    sim.queue_attack(ai, pat, SWIFT_HITMARK, SWIFT_HITMARK, cbs);
    let mut fr = init_abil_slice(33);
    fr[ATTACK] = 32;
    fr[BURST] = 24;
    fr[DASH] = 30;
    fr[JUMP] = 27;
    fr[SWAP] = 31;
    ActionInfo::abil(fr, fr[BURST], AnimState::ChargeAttack)
}

impl CharacterKit for IansanKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.chars[idx].nightsoul_max = 54.0;

        for ch in 0..sim.chars.len() {
            let amt: StatFn = Box::new(move |s, ci| {
                if !s.mod_active(idx, BURST_STATUS) || s.active != ci {
                    return None;
                }
                let mut st = new_stats();
                st[ATK] = s.var(idx, "iansan_atk_buff");
                Some(st)
            });
            sim.add_stat_mod(ch, BURST_BUFF_STATUS, -1, true, NO_STAT, true, amt, None);
        }

        if sim.chars[idx].ascension >= 1 {
            let on_ns = move |s: &mut Sim, ci: usize| {
                if ci != s.active || !s.mod_active(idx, A1_KEY) || s.mod_active(idx, A1_ICD_KEY) {
                    return;
                }
                s.add_status(idx, A1_ICD_KEY, 168, true);
                s.set_var(idx, "iansan_a1_inc", 1.0);
            };
            sim.subscribe(EV_NIGHTSOUL_GENERATE, "iansan-a1-generate", move |s, ev| {
                if let Event::NightsoulGenerate { char_idx, .. } = ev {
                    on_ns(s, *char_idx);
                }
            });
            sim.subscribe(EV_NIGHTSOUL_CONSUME, "iansan-a1-consume", move |s, ev| {
                if let Event::NightsoulConsume { char_idx, .. } = ev {
                    on_ns(s, *char_idx);
                }
            });
        }

        if sim.chars[idx].ascension >= 4 {
            sim.subscribe(EV_NIGHTSOUL_BURST, "iansan-a4", move |s, _ev| {
                s.add_status(idx, A4_KEY, 10 * 60, true);
            });
        }

        if sim.chars[idx].cons >= 2 && sim.chars[idx].ascension >= 1 {
            for ch in 0..sim.chars.len() {
                if ch == idx {
                    continue;
                }
                let amt: StatFn = Box::new(move |s, _| {
                    if !s.mod_active(idx, A1_KEY) {
                        return None;
                    }
                    let mut st = new_stats();
                    st[ATKP] = 0.3;
                    Some(st)
                });
                sim.add_stat_mod(ch, C2_KEY, -1, false, ATKP, false, amt, None);
            }
        }

        if sim.chars[idx].cons >= 4 {
            sim.subscribe(EV_BURST, "iansan-c4", move |s, _ev| {
                if !s.mod_active(idx, BURST_STATUS) || idx == s.active || s.ivar(idx, "iansan_c4_gen") != 0 {
                    return;
                }
                s.set_var(idx, "iansan_c4_stacks", 2.0);
                s.set_var(idx, "iansan_c4_gen", 1.0);
            });
        }

        Ok(())
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }

    fn action_stam(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<f64> {
        if action == Action::Charge && sim.mod_active(idx, FAST_SKILL_KEY) {
            return Some(0.0);
        }
        None
    }

    fn allow_charge_without_normal(&self, sim: &Sim, idx: usize) -> bool {
        sim.mod_active(idx, FAST_SKILL_KEY)
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        sim.ns_condition(idx, fields)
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
                if sim.mod_active(idx, FAST_SKILL_KEY) {
                    sim.delete_mod(idx, FAST_SKILL_KEY);
                    return Ok(charged_swift(sim, idx));
                }
                let nc = sim.chars[idx].normal_counter as usize;
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = if nc == 2 { StrikeType::Blunt } else { StrikeType::Slash };
                if nc == 2 {
                    ai.poise_dmg = 59.896;
                }
                ai.durability = 25.0;
                ai.mult = T::ATTACK[nc][t];
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = [0.01, 0.06, 0.0][nc] * 60.0;
                ai.can_be_defense_halted = nc != 2;
                let pat = match nc {
                    0 => sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.4)), 1.75, 260.0),
                    1 => sim.pat_circle_fan_on_player(Some(Point::new(0.0, 0.5)), 2.0, 360.0),
                    _ => sim.pat_box_on_player(Some(Point::new(0.0, -0.5)), 2.2, 3.0),
                };
                let hm = ATTACK_HITMARKS[nc];
                sim.queue_attack(ai, pat, hm, hm, Vec::new());
                let info = normal_attack_info(sim, idx, attack_table(), nc, hm);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                if sim.ns_has_blessing(idx) || sim.mod_active(idx, FAST_SKILL_KEY) {
                    sim.delete_mod(idx, FAST_SKILL_KEY);
                    return Ok(charged_swift(sim, idx));
                }
                let t = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, "Charged Attack", tag::EXTRA, Element::Physical);
                ai.icd_tag = icd_tag::EXTRA_ATTACK;
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                ai.mult = T::CHARGE[t];
                let pat = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, pat, CHARGE_HITMARK, CHARGE_HITMARK, Vec::new());
                let mut fr = init_abil_slice(55);
                fr[ATTACK] = 52;
                fr[SKILL] = 51;
                fr[BURST] = 50;
                fr[DASH] = CHARGE_HITMARK;
                fr[JUMP] = CHARGE_HITMARK;
                fr[SWAP] = 49;
                Ok(ActionInfo::abil(fr, CHARGE_HITMARK, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let t = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Thunderbolt Rush", tag::ELEMENTAL_ART, Element::Electro).with_nightsoul();
                ai.strike_type = StrikeType::Spear;
                ai.durability = 25.0;
                ai.mult = T::SKILL[t];
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                ai.is_deployable = true;
                sim.set_var(idx, "iansan_particle", 0.0);
                let p_cb: AttackCallback = Rc::new(RefCell::new(move |s: &mut Sim, cb: &AttackCB| {
                    if !cb.target_is_enemy || s.ivar(idx, "iansan_particle") != 0 {
                        return;
                    }
                    s.set_var(idx, "iansan_particle", 1.0);
                    let delay = s.chars[idx].particle_delay;
                    s.queue_particle("iansan", 4.0, Element::Electro, delay);
                }));
                let pat = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, vec![p_cb]);
                sim.add_status(idx, FAST_SKILL_KEY, 5 * 60, true);
                let max_pts = sim.chars[idx].nightsoul_max;
                sim.add_task(Box::new(move |s| enter_nightsoul(s, idx, max_pts)), 3);
                sim.set_cd(idx, Action::Skill, 16 * 60);
                let mut fr = init_abil_slice(137);
                fr[ATTACK] = 32;
                fr[BURST] = 31;
                fr[DASH] = 27;
                fr[JUMP] = 32;
                fr[WALK] = 38;
                fr[SWAP] = 33;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
            }
            Action::Burst => {
                let t = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "The Three Principles of Power", tag::ELEMENTAL_BURST, Element::Electro).with_nightsoul();
                ai.poise_dmg = 180.0;
                ai.strike_type = StrikeType::Blunt;
                ai.durability = 25.0;
                ai.mult = T::BURST[t];
                ai.hitlag_halt_frames = 0.02 * 60.0;
                ai.hitlag_factor = 0.05;
                let pat = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, pat, BURST_HITMARK, BURST_HITMARK, Vec::new());
                sim.add_task(
                    Box::new(move |s| {
                        if !s.ns_has_blessing(idx) {
                            enter_nightsoul(s, idx, 15.0);
                        } else {
                            s.ns_generate(idx, 15.0);
                        }
                    }),
                    40,
                );
                if sim.chars[idx].cons >= 2 {
                    a1_add_buff(sim, idx);
                }
                if sim.chars[idx].cons >= 4 {
                    sim.set_var(idx, "iansan_c4_gen", 0.0);
                    sim.set_var(idx, "iansan_c4_stacks", 0.0);
                }
                let dur = 12 * 60 + if sim.chars[idx].cons >= 6 { 3 * 60 } else { 0 };
                sim.add_status(idx, BURST_STATUS, dur, true);
                sim.set_cd(idx, Action::Burst, 18 * 60);
                sim.consume_energy(idx, 6);
                let src = sim.f;
                sim.set_var(idx, "iansan_burst_src", src as f64);
                update_atk_buff(sim, idx, src);
                restore_points_task(sim, idx, src);
                let mut fr = init_abil_slice(45);
                fr[ATTACK] = 43;
                fr[SKILL] = 42;
                fr[DASH] = 44;
                fr[JUMP] = 43;
                fr[SWAP] = 41;
                Ok(ActionInfo::abil(fr, fr[SWAP], AnimState::Burst))
            }
            Action::Dash => {
                if sim.ns_has_blessing(idx) {
                    reduce_ns_points(sim, idx, 10.0);
                }
                Ok(sim.default_dash(idx, _params))
            }
            Action::Jump => {
                if sim.ns_has_blessing(idx) && sim.anim_state == AnimState::Dash {
                    reduce_ns_points(sim, idx, 6.0);
                }
                Ok(sim.default_jump(idx))
            }
            other => make_ability(other),
        }
    }
}
