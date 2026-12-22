use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::xiao as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct XiaoKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 6] = {
    let mut t = [[0; FRAMES_LEN]; 6];
    t[0] = init_normal_cancel_slice(17, 26);
    t[0][ATTACK] = 25;
    t[1] = init_normal_cancel_slice(15, 27);
    t[1][ATTACK] = 22;
    t[2] = init_normal_cancel_slice(15, 38);
    t[2][ATTACK] = 26;
    t[3] = init_normal_cancel_slice(31, 42);
    t[3][ATTACK] = 39;
    t[4] = init_normal_cancel_slice(16, 30);
    t[4][ATTACK] = 24;
    t[5] = init_normal_cancel_slice(39, 79);
    t
};
const ATTACK_HITMARKS: [&[i32]; 6] = [&[4, 17], &[15], &[15], &[14, 31], &[16], &[39]];
const ATTACK_HALT: [&[f64]; 6] = [&[0.0, 0.01], &[0.01], &[0.01], &[0.02, 0.02], &[0.02], &[0.04]];
const ATTACK_DEF_HALT: [&[bool]; 6] = [&[false, true], &[true], &[true], &[false, true], &[true], &[true]];
const ATTACK_STRIKE: [&[StrikeType]; 6] = [
    &[StrikeType::Slash, StrikeType::Spear],
    &[StrikeType::Slash],
    &[StrikeType::Slash],
    &[StrikeType::Slash, StrikeType::Slash],
    &[StrikeType::Spear],
    &[StrikeType::Slash],
];
const ATTACK_OFF_X: [&[f64]; 6] = [&[0.0, 0.0], &[0.0], &[0.0], &[-0.1, 0.0], &[0.0], &[0.0]];
const ATTACK_OFF_Y: [&[f64]; 6] = [&[-0.1, 0.0], &[1.0], &[1.1], &[0.9, 0.8], &[0.0], &[1.1]];
const ATTACK_FAN: [&[f64]; 6] = [&[150.0, 360.0], &[300.0], &[300.0], &[320.0, 320.0], &[360.0], &[360.0]];

const SKILL_HITMARK: i32 = 4;
const BURST_START: i32 = 57;
const BURST_BUFF_KEY: &str = "xiaoburst";
const A1_KEY: &str = "xiao-a1";
const A4_KEY: &str = "xiao-a4";

fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let q_started = sim.ivar(idx, "q_started");
    let f0: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[DMG_P] = 0.05;
        Some(st)
    });
    sim.add_stat_mod(idx, A1_KEY, 180, false, DMG_P, false, f0, None);
    let mut step = 1;
    while step <= 4 {
        let bonus = 0.05 + step as f64 * 0.05;
        let delay = step * 180;
        sim.add_task(
            Box::new(move |sim| {
                if !sim.mod_active(idx, BURST_BUFF_KEY) || sim.ivar(idx, "q_started") != q_started {
                    return;
                }
                let f: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[DMG_P] = bonus;
                    Some(st)
                });
                sim.add_stat_mod(idx, A1_KEY, 180, false, DMG_P, false, f, None);
            }),
            delay,
        );
        step += 1;
    }
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    if !sim.mod_active(idx, A4_KEY) {
        sim.set_var(idx, "a4_stacks", 0.0);
    }
    let s = (sim.ivar(idx, "a4_stacks") + 1).min(3);
    sim.set_var(idx, "a4_stacks", s as f64);
    let bonus = s as f64 * 0.15;
    let f: AttackFn = Box::new(move |_, _, ai, _, _| {
        if ai.attack_tag == tag::ELEMENTAL_ART {
            let mut st = new_stats();
            st[DMG_P] = bonus;
            Some(st)
        } else {
            None
        }
    });
    sim.add_attack_mod(idx, A4_KEY, 420, true, f);
}

fn particle_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("xiao", 3.0, Element::Anemo, delay);
    }))
}

fn plunge_attack(sim: &mut Sim, idx: usize, high: bool, params: &HashMap<String, i32>) -> ActionInfo {
    let talent = char_talent(sim, idx, 0);
    let collision = *params.get("collision").unwrap_or(&0) > 0;
    let (abil, mult, hm, poise, r, len) = if high {
        ("High Plunge", T::HIGHPLUNGE[talent], 46, 225.0, 6.0, 66)
    } else {
        ("Low Plunge", T::LOWPLUNGE[talent], 44, 150.0, 4.0, 62)
    };
    if collision {
        let mut col_ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
        col_ai.icd_tag = icd_tag::NONE;
        col_ai.icd_group = icd_group::DEFAULT;
        col_ai.strike_type = StrikeType::Slash;
        col_ai.mult = T::PLUNGE[talent];
        let ap = sim.pat_circle_on_player(None, 1.0);
        sim.queue_attack(col_ai, ap, 38, 38, Vec::new());
    }
    let mut ai = AttackInfo::new(idx, abil, tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = poise;
    ai.durability = 25.0;
    ai.mult = mult;
    let ap = sim.pat_circle_on_player(None, r);
    sim.queue_attack(ai, ap, hm, hm, Vec::new());
    let mut fr = init_abil_slice(len);
    fr[ATTACK] = 60;
    fr[SKILL] = 59;
    fr[DASH] = 60;
    fr[JUMP] = 61;
    ActionInfo::abil(fr, if high { 61 } else { 59 }, AnimState::PlungeAttack)
}

impl CharacterKit for XiaoKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let add_c = if sim.chars[idx].cons >= 1 { 2 } else { 1 };
        sim.chars[idx].cooldowns[Action::Skill.index()].additional = add_c;
        sim.chars[idx].cooldowns[Action::Skill.index()].max_charges = 1 + add_c;
        sim.chars[idx].cooldowns[Action::Skill.index()].charges = 1 + add_c;
        sim.set_var(idx, "q_started", 0.0);
        sim.set_var(idx, "a4_stacks", 0.0);
        sim.subscribe(EV_CHARACTER_SWAP, &format!("xiao-exit-{idx}"), move |sim, _| {
            sim.delete_mod(idx, BURST_BUFF_KEY);
            sim.delete_mod(idx, A1_KEY);
            sim.delete_weapon_infusion(idx, "xiao-q");
        });
        if sim.chars[idx].cons >= 2 {
            let f: StatFn = Box::new(move |sim, ch| {
                if sim.active != ch {
                    let mut st = new_stats();
                    st[ER] = 0.25;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_stat_mod(idx, "xiao-c2", -1, false, ER, false, f, None);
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hms = ATTACK_HITMARKS[nc];
                let q = sim.mod_active(idx, BURST_BUFF_KEY);
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, if q { Element::Anemo } else { Element::Physical });
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = ATTACK_STRIKE[nc][i];
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = if q && nc == 0 && i == 0 { 0.01 * 60.0 } else { ATTACK_HALT[nc][i] * 60.0 };
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if (nc == 0 && i == 1) || nc == 4 {
                        sim.pat_box_on_player(
                            Some(Point::new(ATTACK_OFF_X[nc][i], ATTACK_OFF_Y[nc][i])),
                            if q { 1.6 } else { 1.4 },
                            if q { 3.0 } else { 2.7 },
                        )
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(ATTACK_OFF_X[nc][i], ATTACK_OFF_Y[nc][i])),
                            if q { 1.8 } else { 1.6 },
                            ATTACK_FAN[nc][i],
                        )
                    };
                    sim.queue_char_task(idx, Box::new(move |sim| sim.queue_attack(ai, ap, 0, 0, Vec::new())), hm);
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::LowPlunge => Ok(plunge_attack(sim, idx, false, params)),
            Action::HighPlunge => Ok(plunge_attack(sim, idx, true, params)),
            Action::Skill => {
                let talent = char_talent(sim, idx, 1);
                let mut ai = AttackInfo::new(idx, "Lemniscatic Wind Cycling", tag::ELEMENTAL_ART, Element::Anemo);
                ai.icd_tag = icd_tag::ELEMENTAL_ART;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Slash;
                ai.durability = 25.0;
                ai.mult = T::SKILL[talent];
                let ap = sim.pat_circle_player_to_primary(0.8);
                let cbs = if !sim.mod_active(idx, BURST_BUFF_KEY) {
                    vec![particle_cb(idx)]
                } else {
                    Vec::new()
                };
                sim.queue_attack(ai, ap, 0, SKILL_HITMARK, cbs);
                if sim.chars[idx].ascension >= 4 {
                    sim.add_task(Box::new(move |sim| a4(sim, idx)), 15);
                }
                sim.set_cd(idx, Action::Skill, 600);
                let mut fr = init_abil_slice(37);
                fr[ATTACK] = 24;
                fr[SKILL] = 24;
                fr[BURST] = 24;
                fr[DASH] = 35;
                fr[SWAP] = 35;
                Ok(ActionInfo::abil(fr, fr[SKILL], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                sim.add_status(idx, BURST_BUFF_KEY, 900 + BURST_START, true);
                let bonus = T::BURSTBONUS[talent];
                sim.add_pre_dmg_hook(
                    &format!("xiao-q-bonus-{idx}"),
                    Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                        if ae.info.actor_index != idx || !sim.mod_active(idx, BURST_BUFF_KEY) {
                            return;
                        }
                        if !matches!(ae.info.attack_tag, tag::NORMAL | tag::EXTRA | tag::PLUNGE) {
                            return;
                        }
                        ae.snapshot.stats[DMG_P] += bonus;
                        let mut st = new_stats();
                        st[DMG_P] = bonus;
                        ae.snapshot.trace_stats("skill-snapshot", "skill", &st);
                    })),
                );
                sim.set_weapon_infusion(
                    idx,
                    "xiao-q",
                    Element::Anemo,
                    vec![tag::NORMAL, tag::EXTRA, tag::PLUNGE],
                    900 + BURST_START,
                    true,
                );
                sim.set_var(idx, "q_started", sim.f as f64);
                a1(sim, idx);
                let drain_pct = T::BURSTDRAIN[talent];
                let last_hp_drain = Rc::new(Cell::new(0i32));
                for i in (BURST_START + 60)..(900 + BURST_START) {
                    if i % 60 == BURST_START % 60 {
                        let l = last_hp_drain.clone();
                        sim.add_task(
                            Box::new(move |sim| {
                                if sim.mod_active(idx, BURST_BUFF_KEY) && sim.f >= l.get() {
                                    l.set(sim.f + 60);
                                    let d = drain_pct * sim.chars[idx].hp_ratio;
                                    sim.drain_hp_ratio(idx, d, 0.001);
                                }
                            }),
                            i,
                        );
                    }
                }
                sim.set_cd_with_delay(idx, Action::Burst, 1080, 29);
                sim.consume_energy(idx, 36);
                let mut fr = init_abil_slice(82);
                fr[DASH] = 59;
                fr[JUMP] = 60;
                fr[SWAP] = 66;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            other => make_ability(other),
        }
    }
}
