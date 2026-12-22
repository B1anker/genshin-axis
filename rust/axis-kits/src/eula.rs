use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::eula as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct EulaKit;

const BURST_KEY: &str = "eula-q";
const BURST_STACK_ICD_KEY: &str = "eula-q-stack-icd";
const BURST_INITIAL_ABIL: &str = "Glacial Illumination (Initial)";
const BURST_LIGHTFALL_ABIL: &str = "Glacial Illumination (Lightfall)";

const PRESS_PARTICLE_ICD_KEY: &str = "eula-press-particle-icd";
const HOLD_PARTICLE_ICD_KEY: &str = "eula-hold-particle-icd";
const GRIMHEART_ICD: &str = "eula-grimheart-icd";
const GRIMHEART_DURATION: &str = "eula-grimheart-duration";

const ATTACK_HITMARKS: [&[i32]; 5] = [&[30], &[19], &[25, 42], &[17], &[29, 56]];
const ATTACK_POISE_DMG: [f64; 5] = [101.2, 105.8, 65.55, 129.95, 68.21];
const ATTACK_HITLAG: [&[f64]; 5] = [&[0.09], &[0.12], &[0.0, 0.09], &[0.09], &[0.0, 0.12]];
const ATTACK_DEF_HALT: [&[bool]; 5] = [&[true], &[true], &[false, true], &[true], &[false, true]];
const ATTACK_OFFSETS: [f64; 5] = [0.5, 0.5, 0.5, 0.0, 0.0];
const ATTACK_FAN_ANGLES: [f64; 5] = [270.0, 270.0, 360.0, 270.0, 360.0];
const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 5] = {
    let mut t = [[0; FRAMES_LEN]; 5];
    t[0] = init_normal_cancel_slice(30, 34);
    t[1] = init_normal_cancel_slice(19, 36);
    t[2] = init_normal_cancel_slice(42, 56);
    t[3] = init_normal_cancel_slice(17, 44);
    t[4] = init_normal_cancel_slice(56, 105);
    t
};

const SKILL_PRESS_HITMARK: i32 = 20;
const SKILL_HOLD_HITMARK: i32 = 49;
const A1_HITMARK: i32 = 108;
const ICEWHIRL_HITMARKS: [i32; 2] = [79, 92];

const SKILL_PRESS_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(48);
    t[ATTACK] = 31;
    t[BURST] = 31;
    t[DASH] = 29;
    t[JUMP] = 30;
    t[SWAP] = 29;
    t
};

const SKILL_HOLD_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(100);
    t[ATTACK] = 77;
    t[BURST] = 77;
    t[DASH] = 75;
    t[JUMP] = 75;
    t[WALK] = 75;
    t
};

const BURST_HITMARK: i32 = 100;
const LIGHTFALL_HITMARK: i32 = 35;
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(123);
    t[ATTACK] = 120;
    t[DASH] = 122;
    t[JUMP] = 121;
    t[WALK] = 117;
    t[SWAP] = 120;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 37;
const HIGH_PLUNGE_HITMARK: i32 = 41;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 150.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 200.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(80);
    t[ATTACK] = 50;
    t[SKILL] = 51;
    t[BURST] = 50;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[WALK] = 79;
    t[SWAP] = 62;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(84);
    t[ATTACK] = 53;
    t[SKILL] = 54;
    t[BURST] = 52;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[WALK] = 82;
    t[SWAP] = 64;
    t
};

fn add_grimheart_stack(sim: &mut Sim, idx: usize) {
    let mut stacks = if sim.mod_active(idx, GRIMHEART_DURATION) {
        sim.ivar(idx, "eula_grimheart_stacks")
    } else {
        0
    };
    if stacks < 2 {
        stacks += 1;
    }
    sim.set_var(idx, "eula_grimheart_stacks", stacks as f64);
    sim.add_status(idx, GRIMHEART_DURATION, 1080, true);
}

fn current_grimheart_stacks(sim: &mut Sim, idx: usize) -> i32 {
    if !sim.mod_active(idx, GRIMHEART_DURATION) {
        sim.set_var(idx, "eula_grimheart_stacks", 0.0);
        return 0;
    }
    let mut stacks = sim.ivar(idx, "eula_grimheart_stacks");
    if stacks > 2 {
        stacks = 2;
        sim.set_var(idx, "eula_grimheart_stacks", 2.0);
    }
    stacks
}

fn consume_grimheart_stacks(sim: &mut Sim, idx: usize) {
    sim.set_var(idx, "eula_grimheart_stacks", 0.0);
    sim.delete_mod(idx, GRIMHEART_DURATION);
}

fn trigger_burst(sim: &mut Sim, idx: usize) {
    let mut counter = sim.ivar(idx, "eula_burst_counter");
    if counter > 30 {
        counter = 30;
    }
    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        BURST_LIGHTFALL_ABIL,
        tag::ELEMENTAL_BURST,
        Element::Physical,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 400.0;
    ai.durability = 50.0;
    ai.mult = T::BURSTEXPLODEBASE[tq] + T::BURSTEXPLODESTACK[tq] * (counter as f64);

    let ap = sim.pat_circle_on_player(None, 6.5);
    sim.queue_attack(ai, ap, LIGHTFALL_HITMARK, LIGHTFALL_HITMARK, Vec::new());
    sim.status_delete(BURST_KEY);
    sim.set_var(idx, "eula_burst_counter", 0.0);
}

fn burst_stack_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.active != idx {
            return;
        }
        if sim.status_duration(BURST_KEY) == 0 {
            return;
        }
        if cb.damage == 0.0 {
            return;
        }
        if sim.mod_active(idx, BURST_STACK_ICD_KEY) {
            return;
        }
        sim.add_status(idx, BURST_STACK_ICD_KEY, 6, false);

        let mut counter = sim.ivar(idx, "eula_burst_counter") + 1;
        if sim.chars[idx].cons == 6 && sim.rng.float64() < 0.5 {
            counter += 1;
        }
        sim.set_var(idx, "eula_burst_counter", counter as f64);
    }))
}

fn press_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PRESS_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PRESS_PARTICLE_ICD_KEY, 18, true);

        let count = if sim.rng.float64() < 0.5 { 2.0 } else { 1.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("eula", count, Element::Cryo, delay);
    }))
}

fn hold_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, HOLD_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, HOLD_PARTICLE_ICD_KEY, 30, true);

        let count = if sim.rng.float64() < 0.5 { 3.0 } else { 2.0 };
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("eula", count, Element::Cryo, delay);
    }))
}

fn a1(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    let tq = char_talent(sim, idx, 2);
    let mut ai = AttackInfo::new(
        idx,
        "Icetide (Lightfall)",
        tag::ELEMENTAL_BURST,
        Element::Physical,
    );
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Blunt;
    ai.poise_dmg = 180.0;
    ai.durability = 25.0;
    ai.mult = T::BURSTEXPLODEBASE[tq] * 0.5;

    sim.queue_char_task(
        idx,
        Box::new(move |sim| {
            let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 6.5);
            let delay = A1_HITMARK - (SKILL_HOLD_HITMARK + 1);
            sim.queue_attack(ai, ap, delay, delay, vec![burst_stack_cb(idx)]);
        }),
        SKILL_HOLD_HITMARK + 1,
    );
}

fn a4(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 4 {
        return;
    }
    let mut stacks = sim.ivar(idx, "eula_grimheart_stacks");
    if stacks < 2 {
        stacks += 1;
        sim.set_var(idx, "eula_grimheart_stacks", stacks as f64);
    }
    sim.reset_action_cooldown(idx, Action::Skill);
}

fn plunge_collision(sim: &mut Sim, idx: usize, delay: i32) {
    let talent = char_talent(sim, idx, 0);
    let mut ai = AttackInfo::new(idx, "Plunge Collision", tag::PLUNGE, Element::Physical);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Slash;
    ai.durability = 0.0;
    ai.mult = T::COLLISION[talent];
    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 1.0);
    sim.queue_attack(ai, ap, delay, delay, Vec::new());
}

impl CharacterKit for EulaKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        sim.subscribe(EV_CHARACTER_SWAP, "eula-exit", move |sim, _| {
            if sim.status_duration(BURST_KEY) > 0 {
                trigger_burst(sim, idx);
            }
        });

        if sim.chars[idx].cons >= 4 && sim.flags.damage_mode {
            sim.add_attack_mod(
                idx,
                "eula-c4",
                -1,
                false,
                Box::new(|sim, _ci, ai, key, is_enemy| {
                    if ai.abil != BURST_INITIAL_ABIL {
                        return None;
                    }
                    if !sim.flags.damage_mode || !is_enemy {
                        return None;
                    }
                    let e = sim.enemies.iter().find(|e| e.key == key)?;
                    if e.hp / e.max_hp >= 0.5 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[DMG_P] = 0.25;
                    Some(st)
                }),
            );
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
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                for (i, mult) in T::AUTO[n].iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        &format!("Normal {n}"),
                        tag::NORMAL,
                        Element::Physical,
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = ATTACK_POISE_DMG[n];
                    ai.durability = 25.0;
                    ai.mult = mult[talent];
                    ai.hitlag_factor = 0.01;
                    ai.hitlag_halt_frames = ATTACK_HITLAG[n][i] * 60.0;
                    ai.can_be_defense_halted = ATTACK_DEF_HALT[n][i];

                    let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                    let ap = if n == 4 {
                        sim.pat_box_on_player(off, 2.0, 3.0)
                    } else {
                        sim.pat_circle_fan_on_player(off, 2.0, ATTACK_FAN_ANGLES[n])
                    };
                    let hitmark = ATTACK_HITMARKS[n][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim| {
                            sim.queue_attack(ai, ap, 0, 0, vec![burst_stack_cb(idx)]);
                        }),
                        hitmark,
                    );
                }

                let last_hitmark = *ATTACK_HITMARKS[n].last().unwrap();
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, last_hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                if params.get("hold").copied().unwrap_or(0) != 0 {
                    let lvl = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(
                        idx,
                        "Icetide Vortex (Hold)",
                        tag::ELEMENTAL_ART,
                        Element::Cryo,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 150.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLHOLD[lvl];
                    ai.hitlag_halt_frames = 0.12 * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;

                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 5.5);
                    sim.queue_attack(
                        ai,
                        ap,
                        SKILL_HOLD_HITMARK,
                        SKILL_HOLD_HITMARK,
                        vec![hold_particle_cb(idx), burst_stack_cb(idx)],
                    );

                    let v = current_grimheart_stacks(sim, idx);
                    let shred_cb: Option<AttackCallback> = if v > 0 {
                        Some(Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy {
                                return;
                            }
                            let Some(e) = sim.enemies.iter().position(|e| e.key == cb.target_key) else {
                                return;
                            };
                            let dur = 7 * v * 60;
                            sim.add_enemy_resist_mod(
                                e,
                                "eula-icewhirl-shred-cryo",
                                Element::Cryo,
                                -T::RESRED[lvl],
                                dur,
                                true,
                            );
                            sim.add_enemy_resist_mod(
                                e,
                                "eula-icewhirl-shred-phys",
                                Element::Physical,
                                -T::RESRED[lvl],
                                dur,
                                true,
                            );
                        })))
                    } else {
                        None
                    };

                    for i in 0..v as usize {
                        let mut icewhirl_ai = AttackInfo::new(
                            idx,
                            "Icetide Vortex (Icewhirl)",
                            tag::ELEMENTAL_ART,
                            Element::Cryo,
                        );
                        icewhirl_ai.icd_tag = icd_tag::ELEMENTAL_ART;
                        icewhirl_ai.icd_group = icd_group::DEFAULT;
                        icewhirl_ai.strike_type = StrikeType::Default;
                        icewhirl_ai.durability = 25.0;
                        icewhirl_ai.mult = T::ICEWHIRL[lvl];

                        let mut cbs = Vec::new();
                        if let Some(scb) = &shred_cb {
                            cbs.push(scb.clone());
                        }
                        cbs.push(burst_stack_cb(idx));

                        if i == 0 {
                            let ap = sim.pat_circle_on_player(None, 3.5);
                            sim.queue_attack(
                                icewhirl_ai,
                                ap,
                                ICEWHIRL_HITMARKS[0],
                                ICEWHIRL_HITMARKS[0],
                                cbs,
                            );
                        } else {
                            sim.queue_char_task(
                                idx,
                                Box::new(move |sim| {
                                    let ap = sim.pat_circle_on_player(None, 3.5);
                                    sim.queue_attack(icewhirl_ai, ap, 0, 0, cbs);
                                }),
                                ICEWHIRL_HITMARKS[i],
                            );
                        }
                    }

                    if v == 2 {
                        a1(sim, idx);
                    }

                    if sim.chars[idx].cons >= 1 && v > 0 {
                        let amount: StatFn = Box::new(|_, _| {
                            let mut st = new_stats();
                            st[PHY_P] = 0.3;
                            Some(st)
                        });
                        sim.add_stat_mod(
                            idx,
                            "eula-c1",
                            (6 * v + 6) * 60,
                            true,
                            PHY_P,
                            false,
                            amount,
                            None,
                        );
                    }

                    consume_grimheart_stacks(sim, idx);
                    let cd = if sim.chars[idx].cons >= 2 { 4 } else { 10 };
                    sim.set_cd_with_delay(idx, Action::Skill, cd * 60, 46);

                    Ok(ActionInfo::abil(
                        SKILL_HOLD_FRAMES,
                        SKILL_HOLD_FRAMES[DASH],
                        AnimState::Skill,
                    ))
                } else {
                    let lvl = char_talent(sim, idx, 1);
                    let mut ai = AttackInfo::new(
                        idx,
                        "Icetide Vortex",
                        tag::ELEMENTAL_ART,
                        Element::Cryo,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 120.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[lvl];
                    ai.hitlag_halt_frames = 0.09 * 60.0;
                    ai.hitlag_factor = 0.01;
                    ai.can_be_defense_halted = true;

                    let grimheart_cb: AttackCallback =
                        Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
                            if !cb.target_is_enemy {
                                return;
                            }
                            if sim.mod_active(idx, GRIMHEART_ICD) {
                                return;
                            }
                            sim.add_status(idx, GRIMHEART_ICD, 18, true);
                            add_grimheart_stack(sim, idx);
                        }));

                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), 3.5);
                    sim.queue_attack(
                        ai,
                        ap,
                        SKILL_PRESS_HITMARK,
                        SKILL_PRESS_HITMARK,
                        vec![grimheart_cb, press_particle_cb(idx), burst_stack_cb(idx)],
                    );
                    sim.set_cd_with_delay(idx, Action::Skill, 60 * 4, 16);

                    Ok(ActionInfo::abil(
                        SKILL_PRESS_FRAMES,
                        SKILL_PRESS_FRAMES[DASH],
                        AnimState::Skill,
                    ))
                }
            }
            Action::Burst => {
                let start_stacks = if sim.chars[idx].cons >= 6 { 5.0 } else { 0.0 };
                sim.set_var(idx, "eula_burst_counter", start_stacks);

                let tq = char_talent(sim, idx, 2);
                let mut ai = AttackInfo::new(
                    idx,
                    BURST_INITIAL_ABIL,
                    tag::ELEMENTAL_BURST,
                    Element::Cryo,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 0.0;
                ai.durability = 50.0;
                ai.mult = T::BURSTINITIAL[tq];

                let ap = sim.pat_circle_on_player(None, 8.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());
                a4(sim, idx);

                let status_dur = 600 - LIGHTFALL_HITMARK - BURST_FRAMES[WALK] + 1;
                sim.add_task(
                    Box::new(move |sim| {
                        sim.status_add(BURST_KEY, status_dur);
                    }),
                    BURST_FRAMES[WALK],
                );

                sim.add_task(
                    Box::new(move |sim| {
                        if sim.status_duration(BURST_KEY) > 0 {
                            trigger_burst(sim, idx);
                        }
                    }),
                    600 - LIGHTFALL_HITMARK,
                );

                sim.consume_energy(idx, 107);
                sim.set_cd_with_delay(idx, Action::Burst, 20 * 60, 97);

                Ok(ActionInfo::abil(
                    BURST_FRAMES,
                    BURST_FRAMES[WALK],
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
                let mut ai = AttackInfo::new(idx, "Low Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = LOW_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::LOWPLUNGE[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), LOW_PLUNGE_RADIUS);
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
                let mut ai = AttackInfo::new(idx, "High Plunge", tag::PLUNGE, Element::Physical);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = HIGH_PLUNGE_POISE_DMG;
                ai.durability = 25.0;
                ai.mult = T::HIGHPLUNGE[talent];
                let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 1.0)), HIGH_PLUNGE_RADIUS);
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
