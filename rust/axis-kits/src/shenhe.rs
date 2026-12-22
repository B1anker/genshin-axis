use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::shenhe as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ShenheKit;

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(14, 23);
    t[0][CHARGE] = 22;
    t[1] = init_normal_cancel_slice(17, 29);
    t[1][ATTACK] = 17;
    t[2] = init_normal_cancel_slice(19, 33);
    t[2][ATTACK] = 32;
    t[3] = init_normal_cancel_slice(18, 27);
    t[3][ATTACK] = 25;
    t[4] = init_normal_cancel_slice(26, 49);
    t
};
const ATTACK_HITMARKS: [&[i32]; 5] = [&[14], &[17], &[19], &[14, 18], &[26]];
const ATTACK_HITLAG_HALT: [&[f64]; 5] = [&[0.02], &[0.02], &[0.02], &[0.0, 0.02], &[0.1]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[true], &[false, true], &[true]];
const ATTACK_OFFSETS: [f64; 5] = [0.5, 0.5, 0.5, 0.0, 0.5];
const ATTACK_FAN_ANGLES: [f64; 5] = [270.0, 270.0, 360.0, 360.0, 360.0];
const ATTACK_RADIUS: [f64; 5] = [2.5, 2.5, 2.5, 2.2, 3.0];

const SKILL_PRESS_CD_START: i32 = 2;
const SKILL_PRESS_HITMARK: i32 = 4;
const SKILL_HOLD_CD_START: i32 = 31;
const SKILL_HOLD_HITMARK: i32 = 33;
const HOLD_PARTICLE_ICD_KEY: &str = "shenhe-hold-particle-icd";
const QUILL_KEY: &str = "shenhe-quill";

const BURST_START: i32 = 47;
const BURST_HITMARK: i32 = 78;
const BURST_KEY: &str = "shenheburst";
const BURST_TICK_OFFSET: [i32; 9] = [0, 2, 4, 0, 2, 4, 0, 2, 4];

fn a4_press_buff(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let n = sim.chars.len();
    for other in 0..n {
        let f: AttackFn = Box::new(|_, _, ai, _, _| match ai.attack_tag {
            tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD | tag::ELEMENTAL_BURST => {
                let mut st = new_stats();
                st[DMG_P] = 0.15;
                Some(st)
            }
            _ => None,
        });
        sim.add_attack_mod(other, "shenhe-a4-press", 600, true, f);
    }
}

fn a4_hold_buff(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let n = sim.chars.len();
    for other in 0..n {
        let f: AttackFn = Box::new(|_, _, ai, _, _| match ai.attack_tag {
            tag::NORMAL | tag::EXTRA | tag::PLUNGE => {
                let mut st = new_stats();
                st[DMG_P] = 0.15;
                Some(st)
            }
            _ => None,
        });
        sim.add_attack_mod(other, "shenhe-a4-hold", 900, true, f);
    }
}

impl CharacterKit for ShenheKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        if sim.chars[idx].cons >= 1 {
            sim.set_num_charges(idx, Action::Skill, 2);
        }
        if sim.chars[idx].cons >= 2 {
            sim.subscribe_special_contrib("shenhe-c2-on-stellar", move |sim, _e, atk| {
                if !tag::is_stellar_react(atk.info.attack_tag) || atk.info.element != Element::Cryo {
                    return;
                }
                if !sim.mod_active(atk.info.actor_index, "shenhe-c2") {
                    return;
                }
                atk.snapshot.stats[CD] += 0.15;
            });
        }
        sim.add_pre_dmg_hook(
            &format!("shenhe-quill-hook-{idx}"),
            Rc::new(RefCell::new(move |sim: &mut Sim, ae: &mut AttackEvent, _enemy: usize| {
                if ae.info.element != Element::Cryo {
                    return;
                }
                let consume_stack = match ae.info.attack_tag {
                    tag::ELEMENTAL_BURST | tag::ELEMENTAL_ART | tag::ELEMENTAL_ART_HOLD | tag::PLUNGE => true,
                    tag::NORMAL | tag::EXTRA => sim.chars[idx].cons < 6,
                    _ => return,
                };
                let actor = ae.info.actor_index;
                if !sim.mod_active(actor, QUILL_KEY) {
                    return;
                }
                let left = *sim.chars[actor].tags.get(QUILL_KEY).unwrap_or(&0);
                if left <= 0 {
                    return;
                }
                let talent = char_talent(sim, idx, 1);
                let amt = T::SKILLPP[talent] * total_atk(sim, idx);
                if consume_stack {
                    sim.chars[actor].tags.insert(QUILL_KEY.to_string(), left - 1);
                }
                ae.info.flat_dmg += amt;
                if ae.snapshot.tracing {
                    ae.info.trace_flat.push(TraceSource::base("shenhe-quill-hook", "event", amt));
                }
                if sim.chars[idx].cons >= 4 {
                    let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                        if !cb.target_is_enemy {
                            return;
                        }
                        let cur = sim.ivar(idx, "c4_count");
                        if cur < 50 {
                            sim.set_var(idx, "c4_count", (cur + 1) as f64);
                        }
                        sim.add_status(idx, "shenhe-c4", 60 * 60, true);
                    }));
                    ae.callbacks.push(cb);
                }
            })),
        );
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
                for (i, &hm) in hms.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, &format!("Normal {nc}"), tag::NORMAL, Element::Physical);
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = if nc == 3 { StrikeType::Spear } else { StrikeType::Slash };
                    ai.durability = 25.0;
                    ai.mult = T::ATTACK[nc][i][talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG_HALT[nc][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                    let ap = if nc == 3 {
                        sim.pat_box_on_player(Some(Point::new(0.0, ATTACK_OFFSETS[nc])), 2.2, 3.6)
                    } else {
                        sim.pat_circle_fan_on_player(
                            Some(Point::new(0.0, ATTACK_OFFSETS[nc])),
                            ATTACK_RADIUS[nc],
                            ATTACK_FAN_ANGLES[nc],
                        )
                    };
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, Vec::new());
                        }),
                        hm,
                    );
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, *hms.last().unwrap());
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let hold = *params.get("hold").unwrap_or(&0) != 0;
                let talent = char_talent(sim, idx, 1);
                if hold {
                    let mut ai = AttackInfo::new(idx, "Spring Spirit Summoning (Hold)", tag::ELEMENTAL_ART, Element::Cryo);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 50.0;
                    ai.mult = T::SKILLHOLD[talent];
                    sim.add_task(
                        Box::new(move |sim| {
                            let mut snap = snap_for(sim, idx, &mut ai);
                            if sim.chars[idx].cons >= 4 && sim.mod_active(idx, "shenhe-c4") {
                                skill_bonus(&mut snap, idx, DMG_P, 0.05 * sim.ivar(idx, "c4_count") as f64);
                                sim.set_var(idx, "c4_count", 0.0);
                                sim.delete_mod(idx, "shenhe-c4");
                            }
                            let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.5)), 4.0);
                            let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                                if !cb.target_is_enemy || sim.mod_active(idx, HOLD_PARTICLE_ICD_KEY) {
                                    return;
                                }
                                sim.add_status(idx, HOLD_PARTICLE_ICD_KEY, 30, true);
                                let delay = sim.chars[idx].particle_delay;
                                sim.queue_particle("shenhe", 4.0, Element::Cryo, delay);
                            }));
                            sim.queue_attack_with_snap(ai, snap, ap, 0, vec![cb]);
                        }),
                        SKILL_HOLD_HITMARK,
                    );
                    sim.add_task(
                        Box::new(move |sim| {
                            let n = sim.chars.len();
                            for other in 0..n {
                                sim.add_status(other, QUILL_KEY, 15 * 60, true);
                                sim.chars[other].tags.insert(QUILL_KEY.to_string(), 7);
                            }
                            a4_hold_buff(sim, idx);
                        }),
                        SKILL_HOLD_CD_START + 1,
                    );
                    sim.set_cd_with_delay(idx, Action::Skill, 15 * 60, SKILL_HOLD_CD_START + 1);
                    let mut fr = init_abil_slice(78);
                    fr[ATTACK] = 45;
                    fr[SKILL] = 45;
                    fr[BURST] = 45;
                    fr[DASH] = 38;
                    fr[JUMP] = 39;
                    fr[SWAP] = 44;
                    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
                } else {
                    let mut ai = AttackInfo::new(idx, "Spring Spirit Summoning (Press)", tag::ELEMENTAL_ART, Element::Cryo);
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Spear;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[talent];
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;
                    ai.is_deployable = true;
                    sim.add_task(
                        Box::new(move |sim| {
                            let mut snap = snap_for(sim, idx, &mut ai);
                            if sim.chars[idx].cons >= 4 && sim.mod_active(idx, "shenhe-c4") {
                                skill_bonus(&mut snap, idx, DMG_P, 0.05 * sim.ivar(idx, "c4_count") as f64);
                                sim.set_var(idx, "c4_count", 0.0);
                                sim.delete_mod(idx, "shenhe-c4");
                            }
                            let ap = sim.pat_circle_player_to_primary(0.8);
                            let cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                                if !cb.target_is_enemy {
                                    return;
                                }
                                let delay = sim.chars[idx].particle_delay;
                                sim.queue_particle("shenhe", 3.0, Element::Cryo, delay);
                            }));
                            sim.queue_attack_with_snap(ai, snap, ap, 0, vec![cb]);
                        }),
                        SKILL_PRESS_HITMARK,
                    );
                    sim.add_task(
                        Box::new(move |sim| {
                            let n = sim.chars.len();
                            for other in 0..n {
                                sim.add_status(other, QUILL_KEY, 10 * 60, true);
                                sim.chars[other].tags.insert(QUILL_KEY.to_string(), 5);
                            }
                            a4_press_buff(sim, idx);
                        }),
                        SKILL_PRESS_CD_START + 1,
                    );
                    sim.set_cd_with_delay(idx, Action::Skill, 10 * 60, SKILL_PRESS_CD_START);
                    let mut fr = init_abil_slice(38);
                    fr[ATTACK] = 27;
                    fr[SKILL] = 27;
                    fr[BURST] = 27;
                    fr[DASH] = 21;
                    fr[JUMP] = 21;
                    fr[SWAP] = 27;
                    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(idx, "Divine Maiden's Deliverance (Initial)", tag::ELEMENTAL_BURST, Element::Cryo);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 250.0;
                ai.durability = 25.0;
                ai.mult = T::BURST[talent];
                let burst_area = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 8.0);
                let burst_pos = match &burst_area.shape {
                    Shape::Circle(c) => c.center,
                    _ => sim.player_pos,
                };
                let init_ap = AttackPattern::new_circle(burst_pos, 8.0, sim.player_dir, 120.0);
                sim.queue_attack(ai, init_ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                let (count, dur) = if sim.chars[idx].cons >= 2 {
                    (9usize, 18 * 60)
                } else {
                    (6usize, 12 * 60)
                };
                sim.add_status(idx, BURST_KEY, dur, false);

                let mut dot_ai = AttackInfo::new(idx, "Divine Maiden's Deliverance (DoT)", tag::ELEMENTAL_BURST, Element::Cryo);
                dot_ai.icd_tag = icd_tag::ELEMENTAL_BURST;
                dot_ai.icd_group = icd_group::DEFAULT;
                dot_ai.strike_type = StrikeType::Default;
                dot_ai.durability = 25.0;
                dot_ai.mult = T::BURSTDOT[talent];
                let dot_ap = AttackPattern::new_circle(burst_pos, 7.0, default_direction(), 360.0);
                sim.add_task(
                    Box::new(move |sim| {
                        let snap = snap_for(sim, idx, &mut dot_ai);
                        for i in 0..count {
                            let hm = 82 + (i as i32) * 117;
                            for j in 0..2 {
                                sim.queue_attack_with_snap(
                                    dot_ai.clone(),
                                    snap.clone(),
                                    dot_ap.clone(),
                                    hm + j * (30 + BURST_TICK_OFFSET[i]),
                                    Vec::new(),
                                );
                            }
                        }
                    }),
                    BURST_START,
                );

                let buff_dur = 36;
                let shred = -T::BURSTRESPP[talent];
                let mut i = BURST_START;
                while i < BURST_START + dur {
                    let area_c = burst_area.clone();
                    sim.add_task(
                        Box::new(move |sim| {
                            if sim.player_in_shape(&area_c) {
                                let active = sim.active;
                                if sim.chars[idx].ascension >= 1 {
                                    let f: StatFn = Box::new(|_, _| {
                                        let mut st = new_stats();
                                        st[CRYO_P] = 0.15;
                                        Some(st)
                                    });
                                    sim.add_stat_mod(active, "shenhe-a1", buff_dur, true, CRYO_P, false, f, None);
                                }
                                if sim.chars[idx].cons >= 2 {
                                    let f: AttackFn = Box::new(|_, _, ai, _, _| {
                                        if ai.element != Element::Cryo {
                                            return None;
                                        }
                                        let mut st = new_stats();
                                        st[CD] = 0.15;
                                        Some(st)
                                    });
                                    sim.add_attack_mod(active, "shenhe-c2", buff_dur, true, f);
                                }
                            }
                            for e in 0..sim.enemies.len() {
                                if sim.enemies[e].alive && area_c.target_in_shape(sim.enemies[e].pos, sim.enemies[e].radius) {
                                    sim.add_enemy_resist_mod(e, "shenhe-burst-shred-cryo", Element::Cryo, shred, buff_dur, true);
                                    sim.add_enemy_resist_mod(e, "shenhe-burst-shred-phys", Element::Physical, shred, buff_dur, true);
                                }
                            }
                        }),
                        i,
                    );
                    i += 18;
                }
                sim.set_cd(idx, Action::Burst, 20 * 60);
                sim.consume_energy(idx, 4);
                let mut fr = init_abil_slice(100);
                fr[ATTACK] = 99;
                fr[DASH] = 78;
                fr[JUMP] = 79;
                fr[WALK] = 98;
                fr[SWAP] = 98;
                Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Burst))
            }
            Action::Charge => {
                let mult = T::CHARGED[char_talent(sim, idx, 0)];
                let frames = abil_frames(81, [(ATTACK, 48), (SKILL, 49), (BURST, 49), (DASH, 25), (JUMP, 25), (SWAP, 46)]);
                Ok(spear_charge(sim, idx, mult, 0.0, 0.0, 25, frames, 25))
            }
            other => make_ability(other),
        }
    }
}
