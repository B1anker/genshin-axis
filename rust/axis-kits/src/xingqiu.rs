use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::xingqiu as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct XingqiuKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(10, 35);
    t[0][ATTACK] = 18;
    t[1] = init_normal_cancel_slice(13, 29);
    t[1][ATTACK] = 24;
    t[2] = init_normal_cancel_slice(19, 35);
    t[2][ATTACK] = 26;
    t[3] = init_normal_cancel_slice(17, 33);
    t[3][ATTACK] = 28;
    t[4] = init_normal_cancel_slice(39, 66);
    t
};

const ATTACK_HITMARKS: [&[i32]; 5] = [&[10], &[13], &[9, 19], &[17], &[18, 39]];
const ATTACK_HITLAG: [f64; 5] = [0.03, 0.03, 0.06, 0.06, 0.1];
const ATTACK_HITBOXES: [&[&[f64]]; 5] = [
    &[&[1.5]],
    &[&[1.5]],
    &[&[1.5], &[1.5]],
    &[&[1.0, 2.0]],
    &[&[1.0, 2.0], &[2.0]],
];
const ATTACK_OFFSETS: [&[f64]; 5] = [&[0.8], &[0.8], &[0.6, 0.6], &[0.0], &[0.0, 0.8]];

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, "xingqiu-particle-icd") {
            return;
        }
        sim.add_status(idx, "xingqiu-particle-icd", 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xingqiu", 5.0, Element::Hydro, delay);
    }))
}

fn xq_queue_tick(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| xq_tick(sim, idx, src)),
        60,
    );
}

fn xq_tick(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, "xingqiuburst") {
        return;
    }
    if sim.ivar(idx, "xq_tick_src") != src {
        return;
    }
    if sim.anim_state != AnimState::NormalAttack {
        return;
    }
    let active = sim.active;
    if sim.chars[active].normal_counter == 1 {
        let s = sim.current_state_start();
        let delay = sim.animation_start_delay(active, "xingqiu-n0");
        if sim.f - s < delay {
            return;
        }
    }
    xq_summon_wave(sim, idx);
    xq_queue_tick(sim, idx, src);
}

fn xq_on_state_change(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, "xingqiuburst") {
        return;
    }
    if sim.mod_active(idx, "xingqiu-burst-icd") {
        return;
    }
    xq_summon_wave(sim, idx);
    let src = sim.f;
    sim.set_var(idx, "xq_tick_src", src as f64);
    xq_queue_tick(sim, idx, src);
}

fn xq_summon_wave(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(idx, "Guhua Sword: Raincutter", tag::ELEMENTAL_BURST, Element::Hydro);
    ai.icd_tag = icd_tag::ELEMENTAL_BURST;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Pierce;
    ai.durability = 25.0;
    ai.mult = T::BURST[talent];
    let snap = snap_for(sim, idx, &mut ai);
    let num = sim.ivar(idx, "num_swords");
    let next_regen = sim.var(idx, "next_regen") != 0.0;
    let cons = sim.chars[idx].cons;

    // C2 callback shared over this wave's swords
    let c2cb: Option<AttackCallback> = if cons >= 2 {
        let icd = Rc::new(Cell::new(-1i32));
        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if sim.f < icd.get() {
                return;
            }
            if !cb.target_is_enemy {
                return;
            }
            icd.set(sim.f + 1);
            let e = (cb.target_key - 1).max(0) as usize;
            sim.add_task(
                Box::new(move |sim: &mut Sim| {
                    let em = EnemyMod {
                        key: "xingqiu-c2".to_string(),
                        hitlag: true,
                        expiry: sim.f + 4 * 60,
                        extension: 0,
                        event_idx: axis_core::log::NO_LOG,
                        kind: EnemyModKind::Resist { ele: Element::Hydro, value: -0.15 },
                    };
                    upsert_enemy_mod(sim, e, em);
                }),
                1,
            );
        })))
    } else {
        None
    };
    let mut c6cb: Option<AttackCallback> = if next_regen {
        let done = Rc::new(Cell::new(false));
        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if !cb.target_is_enemy {
                return;
            }
            if done.get() {
                return;
            }
            sim.add_energy(idx, "xingqiu-c6", 3.0);
            done.set(true);
        })))
    } else {
        None
    };

    for i in 0..num {
        let mut cbs = Vec::new();
        if let Some(cb) = &c2cb {
            cbs.push(cb.clone());
        }
        if i == 0 {
            if let Some(cb) = c6cb.take() {
                cbs.push(cb);
            }
        }
        let pat = sim.pat_circle_player_to_primary(0.5);
        sim.queue_attack_with_snap(ai.clone(), snap.clone(), pat, 20, cbs);
        sim.add_var(idx, "burst_counter", 1.0);
    }
    match num {
        2 => {
            sim.set_var(idx, "num_swords", 3.0);
            sim.set_var(idx, "next_regen", 0.0);
        }
        3 => {
            if cons >= 6 {
                sim.set_var(idx, "num_swords", 5.0);
                sim.set_var(idx, "next_regen", 1.0);
            } else {
                sim.set_var(idx, "num_swords", 2.0);
                sim.set_var(idx, "next_regen", 0.0);
            }
        }
        _ => {
            sim.set_var(idx, "num_swords", 2.0);
            sim.set_var(idx, "next_regen", 0.0);
        }
    }
    sim.add_status(idx, "xingqiu-burst-icd", 60, true);
}

pub fn upsert_enemy_mod(sim: &mut Sim, e: usize, m: EnemyMod) {
    let en = &mut sim.enemies[e];
    if let Some(slot) = en.mods.iter_mut().find(|x| x.key == m.key) {
        *slot = m;
    } else {
        en.mods.push(m);
    }
}

fn apply_orbital(sim: &mut Sim, idx: usize, duration: i32, delay: i32) {
    let src = sim.f;
    if sim.var(idx, "orbital_active") == 0.0 {
        let task = Box::new(move |sim: &mut Sim| xq_orbital_tick(sim, idx, src));
        sim.queue_char_task(idx, task, delay);
        sim.set_var(idx, "orbital_active", 1.0);
    }
    sim.add_status(idx, "xingqiu-orbital", duration, true);
}

fn xq_orbital_tick(sim: &mut Sim, idx: usize, src: i32) {
    if !sim.mod_active(idx, "xingqiu-orbital") {
        sim.set_var(idx, "orbital_active", 0.0);
        return;
    }
    let mut ai = AttackInfo::new(idx, "Xingqiu Orbital", tag::NONE, Element::Hydro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    sim.queue_char_task(idx, Box::new(move |sim| xq_orbital_tick(sim, idx, src)), 135);
    let pat = sim.pat_circle_on_player(None, 1.2);
    sim.queue_attack(ai, pat, -1, 1, Vec::new());
}

impl CharacterKit for XingqiuKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].ascension >= 4 {
            let amount: StatFn = Box::new(|_, _| {
                let mut st = new_stats();
                st[HYDRO_P] = 0.2;
                Some(st)
            });
            sim.add_stat_mod(idx, "xingqiu-a4", -1, false, HYDRO_P, false, amount, None);
        }
        sim.subscribe(EV_STATE_CHANGE, "xingqiu-burst-state-change-hook", move |sim, ev| {
            let next = match ev {
                Event::StateChange { next, .. } => *next,
                _ => return,
            };
            if next != AnimState::NormalAttack {
                return;
            }
            let active = sim.active;
            let delay = sim.animation_start_delay(active, "xingqiu-n0");
            if delay > 0 {
                sim.add_task(Box::new(move |sim| xq_on_state_change(sim, idx)), delay);
            } else {
                xq_on_state_change(sim, idx);
            }
        });
        Ok(())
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
        let _ = params;
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for i in 0..T::ATTACK[n].len() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n] * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    ai.mult = T::ATTACK[n][i][talent];
                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[n][i]));
                    let ap = if n == 3 || (n == 4 && i == 0) {
                        sim.pat_box_on_player(off, ATTACK_HITBOXES[n][i][0], ATTACK_HITBOXES[n][i][1])
                    } else {
                        sim.pat_circle_on_player(off, ATTACK_HITBOXES[n][i][0])
                    };
                    let hitmark = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        hitmark,
                    );
                }
                let last = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let talent = char_talent(sim, idx, 0);
                for i in 0..2 {
                    let mut ai = AttackInfo::new(idx, "Charge", tag::EXTRA, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::CA[i][talent];
                    let ap = sim.pat_circle_on_player(None, 2.2);
                    let hitmark = [8, 20][i];
                    sim.queue_attack(ai, ap, hitmark, hitmark, Vec::new());
                }
                let mut fr = init_abil_slice(58);
                fr[SKILL] = 32;
                fr[BURST] = 32;
                fr[DASH] = 20;
                fr[JUMP] = 20;
                fr[SWAP] = 31;
                Ok(ActionInfo::abil(fr, 20, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let offsets = [0.8, -1.5];
                let hitboxes = [[3.0, 0.0], [3.5, 4.5]];
                for i in 0..2 {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Guhua Sword: Fatal Rainscreen {i}"),
                        tag::ELEMENTAL_ART,
                        Element::Hydro,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.hitlag_halt_frames = 0.02 * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    let mut mult = T::RAINSCREEN[i][talent];
                    if sim.chars[idx].cons >= 4 && sim.mod_active(idx, "xingqiuburst") {
                        mult *= 1.5;
                    }
                    ai.mult = mult;
                    let off = Some(Point::new(0.0, offsets[i]));
                    let ap = if i == 1 {
                        sim.pat_box_on_player(off, hitboxes[i][0], hitboxes[i][1])
                    } else {
                        sim.pat_circle_on_player(off, hitboxes[i][0])
                    };
                    let cbs = vec![particle_cb(idx)];
                    let hitmark = [12, 31][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, cbs);
                        }),
                        hitmark,
                    );
                }
                apply_orbital(sim, idx, 15 * 60, 43);
                sim.set_cd_with_delay(idx, Action::Skill, 21 * 60, 10);
                let mut fr = init_abil_slice(67);
                fr[SKILL] = 65;
                fr[DASH] = 31;
                fr[JUMP] = 34;
                Ok(ActionInfo::abil(fr, 31, AnimState::Skill))
            }
            Action::Burst => {
                let mut dur = 15;
                if sim.chars[idx].cons >= 2 {
                    dur += 3;
                }
                dur *= 60;
                sim.add_status(idx, "xingqiuburst", dur + 33, true);
                apply_orbital(sim, idx, dur, 18);
                sim.set_var(idx, "burst_counter", 0.0);
                sim.set_var(idx, "num_swords", 2.0);
                sim.set_var(idx, "next_regen", 0.0);
                sim.set_cd(idx, Action::Burst, 20 * 60);
                sim.consume_energy(idx, 3);
                let mut fr = init_abil_slice(40);
                fr[ATTACK] = 33;
                fr[SKILL] = 33;
                fr[DASH] = 33;
                fr[JUMP] = 33;
                Ok(ActionInfo::abil(fr, 18, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
