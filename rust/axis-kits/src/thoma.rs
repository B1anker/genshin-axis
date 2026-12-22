use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::sim::*;
use axis_data::talents::thoma as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ThomaKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(13, 21);
    t[0][ATTACK] = 20;
    t[1] = init_normal_cancel_slice(18, 27);
    t[1][CHARGE] = 25;
    t[2] = init_normal_cancel_slice(23, 32);
    t[2][ATTACK] = 31;
    t[3] = init_normal_cancel_slice(20, 58);
    t
};
const ATTACK_HITMARKS: [&[i32]; 4] = [&[13], &[18], &[10, 23], &[20]];

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, "thoma-particle-icd") {
            return;
        }
        sim.add_status(idx, "thoma-particle-icd", 18, true);
        let count = if sim.rng.float64() < 0.5 { 4.0 } else { 3.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("thoma", count, Element::Pyro, delay);
    }))
}

fn max_shield(sim: &Sim, idx: usize) -> f64 {
    let talent = char_talent(sim, idx, 1);
    T::SHIELDPPMAX[talent] * sim.char_max_hp(idx) + T::SHIELDFLATMAX[talent]
}

fn gen_shield(sim: &mut Sim, idx: usize, amount: f64, stack: bool) {
    // A1's shield strength waits on a tag nothing sets in Go, so only its statuses show.
    if !sim.mod_active(idx, "thoma-a1-icd")
        && sim.ivar(idx, "thoma_a1_stacks") < 5
    {
        let stacks = sim.ivar(idx, "thoma_a1_stacks") + 1;
        sim.set_var(idx, "thoma_a1_stacks", stacks as f64);
        sim.add_status(idx, "thoma-a1-icd", 18, true);
        sim.add_status(idx, "thoma-a1", 360, true);
    }
    let mut hp = amount;
    if let Some(existing) = sim.shield_of_type(shield_type::THOMA_SKILL).map(|s| s.hp) {
        hp = if stack { hp + existing } else { hp.max(existing) }.min(max_shield(sim, idx));
    }
    let name = if stack { "Thoma Burst" } else { "Thoma Skill" };
    sim.add_task(Box::new(move |sim| sim.add_shield(idx, shield_type::THOMA_SKILL, name, -1, hp, 480, Element::Pyro)), 1);
    if sim.chars[idx].cons >= 6 {
        for ci in 0..sim.chars.len() {
            sim.add_attack_mod(
                ci,
                "thoma-c6",
                360,
                true,
                Box::new(|_, _, ai, _, _| {
                    if !matches!(ai.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.15;
                    Some(st)
                }),
            );
        }
    }
}

fn fiery_collapse(sim: &mut Sim, idx: usize) {
    let talent = char_talent(sim, idx, 2);
    let mut ai = attack_info(
        idx,
        "Fiery Collapse",
        tag::ELEMENTAL_BURST,
        Element::Pyro,
        T::BURSTPROC[talent],
    );
    if sim.chars[idx].ascension >= 4 {
        ai.flat_dmg = sim.char_max_hp(idx) * 0.022;
    }
    let done = Rc::new(Cell::new(false));
    let shield_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        let talent = char_talent(sim, idx, 2);
        let amount = T::BURSTSHIELDPP[talent] * sim.char_max_hp(idx) + T::BURSTSHIELDFLAT[talent];
        gen_shield(sim, idx, amount, true);
    }));
    let ap = sim.pat_box_on_player(None, 4.5, 8.0);
    sim.queue_attack(ai, ap, 0, 11, vec![shield_cb]);
    sim.add_status(idx, "thoma-q-icd", 60, true);
}

fn burst_tick(sim: &mut Sim, idx: usize, src: i32) {
    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            if !sim.mod_active(idx, "thoma-q")
                || sim.ivar(idx, "thoma-burst-tick-src") != src
                || sim.anim_state != AnimState::NormalAttack
            {
                return;
            }
            if sim.chars[sim.active].normal_counter == 1
                && sim.f - sim.current_state_start() < 11
            {
                return;
            }
            fiery_collapse(sim, idx);
            burst_tick(sim, idx, src);
        }),
        60,
    );
}

fn burst_state_check(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, "thoma-q") || sim.mod_active(idx, "thoma-q-icd") {
        return;
    }
    fiery_collapse(sim, idx);
    let src = sim.f;
    sim.set_var(idx, "thoma-burst-tick-src", src as f64);
    burst_tick(sim, idx, src);
}

impl CharacterKit for ThomaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_STATE_CHANGE, "thoma-burst", move |sim, ev| {
            if !matches!(
                ev,
                Event::StateChange {
                    next: AnimState::NormalAttack,
                    ..
                }
            ) {
                return;
            }
            sim.add_task(Box::new(move |sim| burst_state_check(sim, idx)), 11);
        });
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_CHARACTER_SWAP, "thoma-a1-swap", move |sim, _ev| {
                sim.set_var(idx, "thoma_a1_stacks", 0.0);
            });
        }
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
        _params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                const HITLAG: [&[f64]; 4] = [&[3.6], &[5.4], &[0.0, 0.0], &[0.0]];
                const DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[false, false], &[false]];
                for i in 0..ATTACK_HITMARKS[n].len() {
                    let mut ai = attack_info(
                        idx,
                        format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                        T::ATTACK[n][i][talent],
                    );
                    ai.strike_type = if n == 3 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = HITLAG[n][i];
                    ai.can_be_defense_halted = DEF_HALT[n][i];
                    let ap = if n < 2 {
                        sim.pat_circle_player_to_primary(2.0)
                    } else {
                        sim.pat_box_on_player(
                            Some(axis_core::geometry::Point::new(
                                0.0,
                                if n == 2 { -1.0 } else { 0.5 },
                            )),
                            if n == 2 { 2.6 } else { 2.2 },
                            if n == 2 { 3.5 } else { 6.5 },
                        )
                    };
                    let hm = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())),
                        hm,
                    );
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
                    "Charge",
                    tag::EXTRA,
                    Element::Physical,
                    T::CHARGED[talent],
                );
                ai.icd_group = icd_group::POLE_EXTRA_ATTACK;
                ai.strike_type = StrikeType::Spear;
                let ap = sim.pat_circle_player_to_primary(0.8);
                sim.queue_attack(ai, ap, 27, 27, Vec::new());
                let mut frames = simple_ability_frames(64, 34);
                frames[SWAP] = 63;
                Ok(ActionInfo::abil(frames, 27, AnimState::ChargeAttack))
            }
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let amount = T::SHIELDPP[talent] * sim.char_max_hp(idx) + T::SHIELDFLAT[talent];
                sim.add_task(Box::new(move |sim| gen_shield(sim, idx, amount, false)), 9);
                let mut ai = attack_info(
                    idx,
                    "Blazing Blessing",
                    tag::ELEMENTAL_ART,
                    Element::Pyro,
                    T::SKILL[talent],
                );
                ai.icd_tag = icd_tag::NONE;
                ai.strike_type = StrikeType::Slash;
                ai.hitlag_halt_frames = 3.6;
                ai.hitlag_factor = 0.01;
                ai.can_be_defense_halted = true;
                let ap = sim.pat_circle_on_player(None, 3.0);
                sim.queue_attack(ai, ap, 11, 11, vec![particle_cb(idx)]);
                let cd = if sim.chars[idx].cons >= 1 { 720 } else { 900 };
                sim.set_cd_with_delay(idx, Action::Skill, cd, 9);
                let mut frames = simple_ability_frames(46, 32);
                frames[SWAP] = 44;
                Ok(ActionInfo::abil(frames, 32, AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = attack_info(
                    idx,
                    "Crimson Ooyoroi",
                    tag::ELEMENTAL_BURST,
                    Element::Pyro,
                    T::BURST[talent],
                );
                ai.icd_tag = icd_tag::NONE;
                ai.durability = 50.0;
                let ap = sim.pat_circle_on_player(None, 4.0);
                sim.queue_attack(ai, ap, 40, 40, Vec::new());
                sim.add_status(
                    idx,
                    "thoma-q",
                    if sim.chars[idx].cons >= 2 { 1080 } else { 900 },
                    true,
                );
                if sim.chars[idx].cons >= 4 {
                    sim.add_task(
                        Box::new(move |sim| sim.add_energy(idx, "thoma-c4", 15.0)),
                        8,
                    );
                }
                let cd = if sim.chars[idx].cons >= 1 { 1020 } else { 1200 };
                sim.set_cd(idx, Action::Burst, cd);
                sim.consume_energy(idx, 7);
                let mut frames = simple_ability_frames(58, 56);
                frames[ATTACK] = 57;
                frames[SKILL] = 56;
                frames[DASH] = 57;
                frames[SWAP] = 56;
                Ok(ActionInfo::abil(frames, 56, AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
