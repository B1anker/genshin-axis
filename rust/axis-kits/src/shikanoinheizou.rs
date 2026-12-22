use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::shikanoinheizou as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ShikanoinHeizouKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(12, 21);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(13, 21);
    t[1][ATTACK] = 17;
    t[2] = init_normal_cancel_slice(21, 46);
    t[2][ATTACK] = 45;
    t[3] = init_normal_cancel_slice(27, 38);
    t[3][ATTACK] = 36;
    t[4] = init_normal_cancel_slice(31, 66);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[12], &[13], &[21], &[13, 19, 27], &[31]];

fn add_declension(sim: &mut Sim, idx: usize) {
    let stacks = (sim.ivar(idx, "declension") + 1).min(4);
    sim.set_var(idx, "declension", stacks as f64);
}

fn skill_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "heizou-particle-icd") {
            return;
        }
        sim.add_status(idx, "heizou-particle-icd", 12, true);
        let count = match sim.ivar(idx, "declension") {
            2 | 3 if sim.rng.float64() < 0.5 => 3.0,
            4 => 3.0,
            _ => 2.0,
        };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("shikanoinheizou", count, Element::Anemo, delay);
    }))
}

fn skill_hit_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        sim.set_var(idx, "declension", 0.0);
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        if sim.chars[idx].ascension >= 4 {
            add_team_stat(sim, idx, "heizou-a4", 600, EM, 80.0, false);
        }
    }))
}

fn burst_iris_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.ivar(idx, "burst_tagged") >= 4 {
            return;
        }
        let enemy = (cb.target_key - 1).max(0) as usize;
        let count = sim.ivar(idx, "burst_tagged") + 1;
        sim.set_var(idx, "burst_tagged", count as f64);
        if sim.chars[idx].cons >= 4 {
            sim.add_energy(idx, "heizou-c4", if count == 1 { 9.0 } else { 1.5 });
        }
        let ele = [
            Element::Pyro,
            Element::Hydro,
            Element::Electro,
            Element::Cryo,
        ]
        .into_iter()
        .find(|ele| sim.enemies[enemy].has_aura(*ele));
        let Some(ele) = ele else {
            return;
        };
        let talent = char_talent(sim, idx, 2);
        let mut ai = attack_info(
            idx,
            "Windmuster Iris",
            tag::ELEMENTAL_BURST,
            ele,
            T::BURSTIRIS[talent],
        );
        ai.icd_tag = icd_tag::NONE;
        let ap = sim.pat_circle_on_enemy(enemy, 2.5);
        sim.queue_attack(ai, ap, 0, 40, Vec::new());
    }))
}

impl CharacterKit for ShikanoinHeizouKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        crate::common::utility_dash(sim, idx);
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_ENEMY_DAMAGE, "heizou-a1", move |sim, ev| {
                let Event::EnemyDamage {
                    actor, attack_tag, ..
                } = ev
                else {
                    return;
                };
                if *actor != idx
                    || sim.active != idx
                    || sim.mod_active(idx, "heizou-a1-icd")
                    || !matches!(
                        *attack_tag,
                        tag::SWIRL_PYRO | tag::SWIRL_HYDRO | tag::SWIRL_ELECTRO | tag::SWIRL_CRYO
                    )
                {
                    return;
                }
                sim.add_status(idx, "heizou-a1-icd", 6, true);
                add_declension(sim, idx);
            });
        }
        if sim.chars[idx].cons >= 1 {
            sim.subscribe(EV_CHARACTER_SWAP, "heizou-c1", move |sim, ev| {
                let Event::CharacterSwap { next, .. } = ev else {
                    return;
                };
                if *next != idx || sim.mod_active(idx, "heizou-c1-icd") {
                    return;
                }
                add_stat(sim, idx, "heizou-c1", 300, ATK_SPD, 0.15);
                add_declension(sim, idx);
                sim.add_status(idx, "heizou-c1-icd", 600, true);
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
        if fields.first().map(String::as_str) == Some("declension") {
            Some(Ok(sim.var(idx, "declension")))
        } else {
            None
        }
    }

    fn action_stam(
        &self,
        _sim: &Sim,
        _idx: usize,
        action: Action,
        _p: &HashMap<String, i32>,
    ) -> Option<f64> {
        (action == Action::Charge).then_some(25.0)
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
                let t = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 5] = [&[1.8], &[1.8], &[3.6], &[0.0, 0.0, 5.4], &[7.2]];
                const DEF_HALT: [&[bool]; 5] = [
                    &[true],
                    &[true],
                    &[true],
                    &[false, false, true],
                    &[true],
                ];
                const RADII: [f64; 5] = [2.0, 2.0, 2.2, 2.0, 2.4];
                for i in 0..ATTACK_HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Anemo,
                        T::ATTACK[n][i][t],
                    );
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    let ap = sim.pat_circle_player_to_primary(RADII[n]);
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_attack(ai, ap, hm, hm, Vec::new());
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                let mut ai = attack_info(
                    idx,
                    "Charge Attack",
                    tag::EXTRA,
                    Element::Anemo,
                    T::CHARGE[talent],
                );
                ai.icd_tag = icd_tag::NONE;
                ai.hitlag_factor = 0.01;
                ai.hitlag_halt_frames = 5.4;
                let ap = sim.pat_box_on_player(
                    Some(axis_core::geometry::Point::new(0.0, -1.2)),
                    2.8,
                    3.6,
                );
                sim.queue_attack(ai, ap, 24, 24, Vec::new());
                let mut frames = simple_ability_frames(46, 24);
                frames[ATTACK] = 38;
                frames[SKILL] = 38;
                frames[BURST] = 38;
                Ok(ActionInfo::abil(frames, 24, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let hold = params.get("hold").copied().unwrap_or(0) != 0;
                let current = sim.ivar(idx, "declension");
                let delay = if hold && current == 4 {
                    17
                } else if hold {
                    45 * (4 - current)
                } else {
                    0
                };
                if hold && current < 4 {
                    for stack in current + 1..=4 {
                        sim.add_task(
                            Box::new(move |sim| add_declension(sim, idx)),
                            45 * (stack - current),
                        );
                    }
                }
                sim.add_task(
                    Box::new(move |sim| {
                        let talent = char_talent(sim, idx, 1);
                        let stacks = sim.ivar(idx, "declension");
                        let mut mult = T::SKILL[talent] + stacks as f64 * T::DECBONUS[talent];
                        if stacks == 4 {
                            mult += T::CONVICBONUS[talent];
                        }
                        let mut ai = attack_info(
                            idx,
                            if stacks == 4 {
                                "Heartstopper Strike (Max Stacks)"
                            } else {
                                "Heartstopper Strike"
                            },
                            tag::ELEMENTAL_ART,
                            Element::Anemo,
                            mult,
                        );
                        ai.icd_tag = icd_tag::NONE;
                        ai.durability = 50.0;
                        ai.hitlag_factor = 0.01;
                        ai.hitlag_halt_frames = if stacks == 4 { 7.2 } else { 5.4 };
                        let mut snap = snap_for(sim, idx, &mut ai);
                        if sim.chars[idx].cons >= 6 {
                            snap.stats[CR] += stacks as f64 * 0.04;
                            if stacks == 4 {
                                snap.stats[CD] += 0.32;
                            }
                        }
                        let width = if stacks == 4 { 4.0 } else { 3.0 };
                        let height = if stacks == 4 { 6.0 } else { 5.0 };
                        let offset = if stacks == 0 { -0.4 } else { -0.3 };
                        let ap = sim.pat_box_on_player(
                            Some(axis_core::geometry::Point::new(0.0, offset)),
                            width,
                            height,
                        );
                        sim.queue_attack_with_snap(
                            ai,
                            snap,
                            ap,
                            2,
                            vec![skill_hit_cb(idx), skill_particle_cb(idx)],
                        );
                        sim.set_cd(idx, Action::Skill, 600);
                    }),
                    18 + delay,
                );
                let animation = delay + 39;
                let mut frames = simple_ability_frames(animation, delay + 30);
                frames[DASH] = delay + 30;
                frames[JUMP] = delay + 30;
                frames[SWAP] = delay + 30;
                Ok(ActionInfo::abil(frames, delay + 30, AnimState::Skill))
            }
            Action::Burst => {
                sim.set_var(idx, "burst_tagged", 0.0);
                let mut aura = attack_info(
                    idx,
                    "Windmuster Iris (Aura check)",
                    tag::NONE,
                    Element::Physical,
                    0.0,
                );
                aura.icd_tag = icd_tag::NONE;
                aura.durability = 0.0;
                aura.no_impulse = true;
                let ap = sim.pat_circle_player_to_primary(6.0);
                sim.queue_attack(aura, ap, 34, 34, vec![burst_iris_cb(idx)]);
                let talent = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Fudou Style Vacuum Slugger",
                    tag::ELEMENTAL_BURST,
                    Element::Anemo,
                    T::BURST[talent],
                );
                ai.icd_tag = icd_tag::NONE;
                let ap = sim.pat_circle_player_to_primary(6.0);
                sim.queue_attack(ai, ap, 34, 34, Vec::new());
                sim.set_cd(idx, Action::Burst, 720);
                sim.consume_energy(idx, 3);
                let mut frames = simple_ability_frames(72, 69);
                frames[ATTACK] = 71;
                frames[SKILL] = 71;
                frames[JUMP] = 70;
                frames[SWAP] = 69;
                Ok(ActionInfo::abil(frames, 69, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
