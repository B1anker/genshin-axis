use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::sim::*;
use axis_data::talents::razor as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct RazorKit;

const BURST_BUFF_KEY: &str = "razor-q";
const SKILL_SIGIL_KEY: &str = "razor-sigil";
const PRESS_PARTICLE_ICD_KEY: &str = "razor-press-particle-icd";
const HOLD_PARTICLE_ICD_KEY: &str = "razor-hold-particle-icd";
const HEXEREI_ICD_KEY: &str = "razor-hexerei-icd";
const HEXEREI_C6_BUFF_KEY: &str = "razor-hexerei-c6-buff";
const C6_ICD_KEY: &str = "razor-c6-icd";
const UTILITY_DASH_KEY: &str = "utility-dash";

const VAR_SIGILS: &str = "razor_sigils";

const ATTACK_HITMARKS: [i32; 4] = [25, 16, 13, 38];
const ATTACK_POISE_DMG: [f64; 4] = [112.93, 97.29, 121.67, 160.19];
// Note: Go's razor/attack.go passes {0.1, 0.1, 0.1, 0.15} directly as HitlagHaltFrames (not * 60).
const ATTACK_HITLAG_HALT_FRAME: [f64; 4] = [0.1, 0.1, 0.1, 0.15];
const ATTACK_HITLAG_FACTOR: [f64; 4] = [0.01, 0.01, 0.05, 0.01];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 0.5, 1.0, 1.8];

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(ATTACK_HITMARKS[0], 45);
    t[1] = init_normal_cancel_slice(ATTACK_HITMARKS[1], 33);
    t[2] = init_normal_cancel_slice(ATTACK_HITMARKS[2], 47);
    t[3] = init_normal_cancel_slice(ATTACK_HITMARKS[3], 116);
    t
};

const SKILL_PRESS_CD_STARTS: [i32; 2] = [30, 31];
const SKILL_HOLD_CD_STARTS: [i32; 2] = [52, 52];
const SKILL_PRESS_HITMARKS: [i32; 2] = [32, 33];
const SKILL_HOLD_HITMARKS: [i32; 2] = [55, 55];

const SKILL_PRESS_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    // outside of Q
    t[0] = init_abil_slice(74);
    t[0][ATTACK] = 70;
    t[0][BURST] = 69;
    t[0][DASH] = 31;
    t[0][JUMP] = 31;
    // inside of Q
    t[1] = init_abil_slice(76);
    t[1][SWAP] = 75;
    t[1][DASH] = 32;
    t[1][JUMP] = 32;
    t
};

const SKILL_HOLD_FRAMES: [[i32; FRAMES_LEN]; 2] = {
    let mut t = [[0; FRAMES_LEN]; 2];
    // outside of Q
    t[0] = init_abil_slice(103);
    t[0][ATTACK] = 102;
    t[0][DASH] = 52;
    t[0][JUMP] = 52;
    t[0][SWAP] = 91;
    // inside of Q
    t[1] = init_abil_slice(96);
    t[1][DASH] = 53;
    t[1][JUMP] = 52;
    t[1][SWAP] = 88;
    t
};

const BURST_HITMARK: i32 = 32;
const BURST_ATTACK_OFFSETS: [f64; 4] = [1.0, 0.5, 1.0, 1.8];
const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(74);
    t[ATTACK] = 73;
    t[DASH] = 58;
    t[JUMP] = 57;
    t[SWAP] = 63;
    t
};

const LOW_PLUNGE_HITMARK: i32 = 44;
const HIGH_PLUNGE_HITMARK: i32 = 46;
const COLLISION_HITMARK: i32 = LOW_PLUNGE_HITMARK - 6;
const LOW_PLUNGE_POISE_DMG: f64 = 150.0;
const LOW_PLUNGE_RADIUS: f64 = 3.0;
const HIGH_PLUNGE_POISE_DMG: f64 = 200.0;
const HIGH_PLUNGE_RADIUS: f64 = 5.0;

const LOW_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(86);
    t[ATTACK] = 56;
    t[SKILL] = 57;
    t[BURST] = 57;
    t[DASH] = LOW_PLUNGE_HITMARK;
    t[SWAP] = 69;
    t
};

const HIGH_PLUNGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(87);
    t[ATTACK] = 58;
    t[SKILL] = 58;
    t[BURST] = 58;
    t[DASH] = HIGH_PLUNGE_HITMARK;
    t[JUMP] = 86;
    t[SWAP] = 71;
    t
};

fn a1_cd_reduction(sim: &Sim, idx: usize, cd: i32) -> i32 {
    if sim.chars[idx].ascension < 1 {
        return cd;
    }
    (cd as f64 * 0.82) as i32
}

fn a1_cd_reset(sim: &mut Sim, idx: usize) {
    if sim.chars[idx].ascension < 1 {
        return;
    }
    sim.reset_action_cooldown(idx, Action::Skill);
}

fn c6_hexerei_mod(sim: &mut Sim, idx: usize) {
    // Matches Go's razor/cons.go:136 which gates only on IsHexerei.
    if !sim.chars[idx].is_hexerei {
        return;
    }
    sim.add_stat_mod(
        idx,
        HEXEREI_C6_BUFF_KEY,
        15 * 60,
        false,
        NO_STAT,
        false,
        Box::new(|_, _| {
            let mut st = new_stats();
            st[CR] = 0.1;
            st[CD] = 0.5;
            Some(st)
        }),
        None,
    );
}

fn thunder_fall_cb(sim: &mut Sim, idx: usize) {
    if !sim.chars[idx].is_hexerei {
        return;
    }
    if sim.get_hexerei_count() < 2 {
        return;
    }
    if sim.mod_active(idx, HEXEREI_ICD_KEY) {
        return;
    }

    c6_hexerei_mod(sim, idx);

    let mut ai = AttackInfo::new(idx, "Surge of Lightning", tag::NONE, Element::Electro);
    ai.icd_tag = icd_tag::NONE;
    ai.icd_group = icd_group::DEFAULT;
    ai.strike_type = StrikeType::Default;
    ai.durability = 25.0;
    ai.mult = 1.5;

    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.0)), 5.0);
    sim.add_status(idx, HEXEREI_ICD_KEY, 60 + 74, false);

    sim.queue_attack(ai, ap, 0, 37, Vec::new());
    sim.add_task(
        Box::new(move |sim| {
            sim.add_energy(idx, "razor-surge-of-lightning", 7.0);
        }),
        74,
    );
}

fn make_add_sigil_cb(sim: &Sim, idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    let add_amount = if sim.chars[idx].is_hexerei && sim.chars[idx].cons >= 6 {
        3
    } else {
        1
    };
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if done.get() {
            return;
        }
        done.set(true);

        let mut sigils = if sim.mod_active(idx, SKILL_SIGIL_KEY) {
            sim.ivar(idx, VAR_SIGILS)
        } else {
            0
        };
        sigils += add_amount;
        if sigils > 3 {
            sigils = 3;
            thunder_fall_cb(sim, idx);
        }
        sim.set_var(idx, VAR_SIGILS, sigils as f64);

        let er_bonus = sigils as f64 * 0.2;
        sim.add_stat_mod(
            idx,
            SKILL_SIGIL_KEY,
            18 * 60,
            false,
            ER,
            false,
            Box::new(move |_, _| {
                let mut st = new_stats();
                st[ER] = er_bonus;
                Some(st)
            }),
            None,
        );
    }))
}

fn clear_sigil(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, SKILL_SIGIL_KEY) {
        sim.set_var(idx, VAR_SIGILS, 0.0);
        return;
    }
    let sigils = sim.ivar(idx, VAR_SIGILS);
    if sigils > 0 {
        sim.add_energy(idx, "razor", sigils as f64 * 5.0);
        sim.set_var(idx, VAR_SIGILS, 0.0);
        c6_hexerei_mod(sim, idx);
        sim.delete_mod(idx, SKILL_SIGIL_KEY);
    }
}

fn press_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PRESS_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PRESS_PARTICLE_ICD_KEY, 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("razor", 3.0, Element::Electro, delay);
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
        sim.add_status(idx, HOLD_PARTICLE_ICD_KEY, 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("razor", 4.0, Element::Electro, delay);
    }))
}

fn c4_cb() -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if let Some(ei) = sim.enemies.iter().position(|e| e.key == cb.target_key) {
            sim.add_enemy_def_mod(ei, "razor-c4", -0.15, 7 * 60, true);
        }
    }))
}

fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, C6_ICD_KEY) {
            return;
        }
        sim.add_status(idx, C6_ICD_KEY, 600, true);

        let mut ai = AttackInfo::new(idx, "Lupus Fulguris", tag::NONE, Element::Electro);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 1.0;

        let target_pos = sim
            .enemies
            .iter()
            .find(|e| e.key == cb.target_key)
            .map(|e| e.pos)
            .unwrap_or_else(|| sim.enemies[sim.primary_target()].pos);
        let dir = calc_direction(sim.player_pos, target_pos);
        let center = calc_offset_point(target_pos, Point::new(0.0, 0.7), dir);
        let ap = AttackPattern::new_circle(center, 1.5, dir, 360.0);

        let sigil_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if sim.mod_active(idx, BURST_BUFF_KEY) {
                return;
            }
            let inner = make_add_sigil_cb(sim, idx);
            inner.borrow_mut()(sim, cb);
        }));

        sim.queue_attack(ai, ap, 1, 1, vec![sigil_cb]);
    }))
}

fn wolf_burst_cb(idx: usize, normal_counter: usize, na_mult: f64) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);

        let tq = char_talent(sim, idx, 2);
        let mut ai = AttackInfo::new(
            idx,
            &format!("The Wolf Within {normal_counter}"),
            tag::ELEMENTAL_BURST,
            Element::Electro,
        );
        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::WOLFDMG[tq] * na_mult;
        if sim.chars[idx].is_hexerei {
            ai.flat_dmg += 0.7 * total_atk(sim, idx);
        }

        let off = Some(Point::new(0.0, BURST_ATTACK_OFFSETS[normal_counter]));
        let ap = if normal_counter == 1 {
            sim.pat_box_on_player(off, 3.4, 3.4)
        } else {
            sim.pat_circle_on_player(off, 2.4)
        };
        sim.queue_attack(ai, ap, 1, 1, Vec::new());
    }))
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

impl CharacterKit for RazorKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        let hex = sim.chars[idx].params.get("hexerei").copied().unwrap_or(1);
        sim.chars[idx].is_hexerei = hex != 0;

        // Clear burst on swap off Razor.
        sim.subscribe(EV_CHARACTER_SWAP, "razor-burst-clear", move |sim, ev| {
            if !sim.mod_active(idx, BURST_BUFF_KEY) {
                return;
            }
            if let Event::CharacterSwap { prev, .. } = ev {
                if *prev == idx {
                    sim.delete_mod(idx, BURST_BUFF_KEY);
                }
            }
        });

        // A4: When Razor's Energy is below 50%, increases ER by 30%.
        if sim.chars[idx].ascension >= 4 {
            sim.add_stat_mod(
                idx,
                "razor-a4",
                -1,
                false,
                ER,
                false,
                Box::new(|sim, ci| {
                    let c = &sim.chars[ci];
                    if c.energy_max > 0.0 && c.energy / c.energy_max >= 0.5 {
                        return None;
                    }
                    let mut st = new_stats();
                    st[ER] = 0.3;
                    Some(st)
                }),
                None,
            );
        }

        // Utility dash stamina reduction (-20%, non-stacking via global status guard).
        if sim.status_duration(UTILITY_DASH_KEY) == 0 {
            sim.status_add(UTILITY_DASH_KEY, -1);
            sim.add_stam_percent_mod(Box::new(|a| {
                if a == Action::Dash {
                    (-0.2, false)
                } else {
                    (0.0, false)
                }
            }));
        }

        // C1: Picking up an Elemental Orb or Particle increases Razor's DMG by 10% for 8s.
        if sim.chars[idx].cons >= 1 {
            sim.subscribe(EV_PARTICLE_RECEIVED, "razor-c1", move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                sim.add_stat_mod(
                    idx,
                    "razor-c1",
                    8 * 60,
                    true,
                    DMG_P,
                    false,
                    Box::new(|_, _| {
                        let mut st = new_stats();
                        st[DMG_P] = 0.1;
                        Some(st)
                    }),
                    None,
                );
            });
        }

        // C2: Increases CRIT Rate against opponents with less than 30% HP by 10%.
        if sim.chars[idx].cons >= 2 {
            if sim.flags.damage_mode {
                sim.add_attack_mod(
                    idx,
                    "razor-c2",
                    -1,
                    false,
                    Box::new(|sim, _ci, _ai, key, is_enemy| {
                        if !is_enemy {
                            return None;
                        }
                        let e = sim.enemies.iter().find(|e| e.key == key)?;
                        if e.max_hp > 0.0 && e.hp / e.max_hp < 0.3 {
                            let mut st = new_stats();
                            st[CR] = 0.1;
                            Some(st)
                        } else {
                            None
                        }
                    }),
                );
            }
            sim.subscribe_special_contrib("razor-c2-on-special-reaction", move |sim, enemy_idx, ae| {
                if !sim.flags.damage_mode {
                    return;
                }
                if ae.info.actor_index != idx {
                    return;
                }
                let e = &sim.enemies[enemy_idx];
                if e.max_hp <= 0.0 || e.hp / e.max_hp >= 0.3 {
                    return;
                }
                ae.snapshot.stats[CR] += 0.1;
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
        params: &HashMap<String, i32>,
    ) -> Result<ActionInfo, String> {
        match action {
            Action::Attack => {
                let n = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, 0);
                let hitmark = ATTACK_HITMARKS[n];

                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE_DMG[n];
                ai.durability = 25.0;
                ai.mult = T::ATTACK[n][talent];
                ai.hitlag_factor = ATTACK_HITLAG_FACTOR[n];
                ai.hitlag_halt_frames = ATTACK_HITLAG_HALT_FRAME[n];
                ai.can_be_defense_halted = true;

                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
                let ap = if n == 1 {
                    sim.pat_box_on_player(off, 3.2, 3.0)
                } else {
                    sim.pat_circle_on_player(off, 2.0)
                };

                let mut cbs = Vec::new();
                if sim.mod_active(idx, BURST_BUFF_KEY) {
                    cbs.push(wolf_burst_cb(idx, n, ai.mult));
                }
                if sim.chars[idx].cons >= 6 {
                    cbs.push(c6_cb(idx));
                }
                sim.queue_attack(ai, ap, hitmark, hitmark, cbs);

                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n, hitmark);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let burst_active = if sim.mod_active(idx, BURST_BUFF_KEY) { 1 } else { 0 };
                let te = char_talent(sim, idx, 1);

                if params.get("hold").copied().unwrap_or(0) > 0 {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Claw and Thunder (Hold)",
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 300.0;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLHOLD[te];

                    let mut cbs = Vec::new();
                    if burst_active == 0 {
                        cbs.push(hold_particle_cb(idx));
                    }
                    let ap = sim.pat_circle_on_player(None, 5.0);
                    let hm = SKILL_HOLD_HITMARKS[burst_active];
                    sim.queue_attack(ai, ap, hm, hm, cbs);

                    sim.add_task(Box::new(move |sim| clear_sigil(sim, idx)), hm);
                    let cd = a1_cd_reduction(sim, idx, 10 * 60);
                    sim.set_cd_with_delay(idx, Action::Skill, cd, SKILL_HOLD_CD_STARTS[burst_active]);

                    let fr = SKILL_HOLD_FRAMES[burst_active];
                    Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
                } else {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Claw and Thunder (Press)",
                        tag::ELEMENTAL_ART,
                        Element::Electro,
                    );
                    ai.icd_tag = icd_tag::NONE;
                    ai.icd_group = icd_group::DEFAULT;
                    ai.strike_type = StrikeType::Slash;
                    ai.durability = 25.0;
                    ai.mult = T::SKILLPRESS[te];
                    ai.hitlag_halt_frames = 0.1 * 60.0;
                    ai.hitlag_factor = 0.03;
                    ai.can_be_defense_halted = true;

                    let mut cbs = Vec::new();
                    if burst_active == 0 {
                        cbs.push(press_particle_cb(idx));
                    }
                    if sim.chars[idx].cons >= 4 {
                        cbs.push(c4_cb());
                    }
                    cbs.push(make_add_sigil_cb(sim, idx));

                    let radius = if burst_active == 1 { 3.0 } else { 2.4 };
                    let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), radius, 240.0);
                    let hm = SKILL_PRESS_HITMARKS[burst_active];
                    sim.queue_attack(ai, ap, hm, hm, cbs);

                    let cd = a1_cd_reduction(sim, idx, 6 * 60);
                    sim.set_cd_with_delay(
                        idx,
                        Action::Skill,
                        cd,
                        SKILL_PRESS_CD_STARTS[burst_active],
                    );

                    let fr = SKILL_PRESS_FRAMES[burst_active];
                    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
                }
            }
            Action::Burst => {
                let tq = char_talent(sim, idx, 2);
                let spd = T::BURSTATKSPEED[tq];
                sim.add_task(
                    Box::new(move |sim| {
                        a1_cd_reset(sim, idx);
                        sim.add_stat_mod(
                            idx,
                            BURST_BUFF_KEY,
                            15 * 60,
                            true,
                            ATK_SPD,
                            false,
                            Box::new(move |_, _| {
                                let mut st = new_stats();
                                st[ATK_SPD] = spd;
                                Some(st)
                            }),
                            None,
                        );
                    }),
                    BURST_HITMARK,
                );

                let mut ai = AttackInfo::new(
                    idx,
                    "Lightning Fang",
                    tag::ELEMENTAL_BURST,
                    Element::Electro,
                );
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 51.75;
                ai.durability = 50.0;
                ai.mult = T::BURSTDMG[tq];

                let ap = sim.pat_circle_on_player(None, 5.0);
                sim.queue_attack(ai, ap, BURST_HITMARK, BURST_HITMARK, Vec::new());

                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 6);
                sim.add_task(Box::new(move |sim| clear_sigil(sim, idx)), 7);

                Ok(ActionInfo::abil(BURST_FRAMES, BURST_HITMARK, AnimState::Burst))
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
