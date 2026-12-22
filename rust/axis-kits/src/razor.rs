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

const ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut t = [[0; FRAMES_LEN]; 4];
    t[0] = init_normal_cancel_slice(25, 45);
    t[1] = init_normal_cancel_slice(16, 33);
    t[2] = init_normal_cancel_slice(13, 47);
    t[3] = init_normal_cancel_slice(38, 116);
    t
};
const ATTACK_HITMARKS: [i32; 4] = [25, 16, 13, 38];
const ATTACK_POISE: [f64; 4] = [112.93, 97.29, 121.67, 160.19];
const ATTACK_HITLAG: [f64; 4] = [0.1, 0.1, 0.1, 0.15];
const ATTACK_HITLAG_FACTOR: [f64; 4] = [0.01, 0.01, 0.05, 0.01];
const ATTACK_HITBOXES: [&[f64]; 4] = [&[2.0], &[3.2, 3.0], &[2.0], &[2.0]];
const ATTACK_OFFSETS: [f64; 4] = [1.0, 0.5, 1.0, 1.8];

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
const SKILL_PRESS_CD_STARTS: [i32; 2] = [30, 31];
const SKILL_HOLD_CD_STARTS: [i32; 2] = [52, 52];
const SKILL_PRESS_HITMARKS: [i32; 2] = [32, 33];
const SKILL_HOLD_HITMARKS: [i32; 2] = [55, 55];

const BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut t = init_abil_slice(74);
    t[ATTACK] = 73;
    t[DASH] = 58;
    t[JUMP] = 57;
    t[SWAP] = 63;
    t
};
const BURST_HITMARK: i32 = 32;
const BURST_KEY: &str = "razor-q";

const SIGIL_KEY: &str = "razor-sigil";
const PRESS_PARTICLE_ICD_KEY: &str = "razor-press-particle-icd";
const HOLD_PARTICLE_ICD_KEY: &str = "razor-hold-particle-icd";
const HEXEREI_C6_BUFF_KEY: &str = "razor-hexerei-c6-buff";
const HEXEREI_ICD_KEY: &str = "razor-hexerei-icd";

/// Go `Player.GetHexereiCount`: party members whose Hexerei mode is on.
fn hexerei_count(sim: &Sim) -> usize {
    (0..sim.chars.len())
        .filter(|&i| crate::hexerei_enabled(&sim.chars[i].key, &sim.chars[i].params))
        .count()
}

fn is_hexerei(sim: &Sim, idx: usize) -> bool {
    crate::hexerei_enabled(&sim.chars[idx].key, &sim.chars[idx].params)
}

/// Go `c6HexereiMod` (cons.go): +10% CR / +50% CD for 15s whenever sigils are
/// cleared or Thunder Fall fires while Hexerei is on; no cons or party check.
fn c6_hexerei_mod(sim: &mut Sim, idx: usize) {
    if !is_hexerei(sim, idx) {
        return;
    }
    let amount: StatFn = Box::new(|_, _| {
        let mut st = new_stats();
        st[CR] = 0.1;
        st[CD] = 0.5;
        Some(st)
    });
    sim.add_stat_mod(idx, HEXEREI_C6_BUFF_KEY, 15 * 60, false, NO_STAT, false, amount, None);
}

/// Go `thunderFallCB` (asc.go): sigil overflow in Hexerei mode strikes
/// "Surge of Lightning" and restores energy.
fn thunder_fall_cb(sim: &mut Sim, idx: usize) {
    if !is_hexerei(sim, idx) {
        return;
    }
    if hexerei_count(sim) < 2 {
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

fn a1_cd_reduction(sim: &Sim, idx: usize, cd: i32) -> i32 {
    if sim.chars[idx].ascension < 1 {
        return cd;
    }
    (cd as f64 * 0.82) as i32
}

fn press_particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        if sim.mod_active(idx, PRESS_PARTICLE_ICD_KEY) {
            return;
        }
        sim.add_status(idx, PRESS_PARTICLE_ICD_KEY, 1 * 60, true);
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
        sim.add_status(idx, HOLD_PARTICLE_ICD_KEY, 1 * 60, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("razor", 4.0, Element::Electro, delay);
    }))
}

fn add_sigil_cb(idx: usize) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || done.get() {
            return;
        }
        done.set(true);
        let gained = if is_hexerei(sim, idx) && sim.chars[idx].cons >= 6 { 3 } else { 1 };
        if !sim.mod_active(idx, SIGIL_KEY) {
            sim.set_var(idx, "razor-sigils", 0.0);
        }
        let mut sigils = sim.ivar(idx, "razor-sigils") + gained;
        if sigils > 3 {
            sigils = 3;
            thunder_fall_cb(sim, idx);
        }
        sim.set_var(idx, "razor-sigils", sigils as f64);
        let er = sigils as f64 * 0.2;
        let amount: StatFn = Box::new(move |_, _| {
            let mut st = new_stats();
            st[ER] = er;
            Some(st)
        });
        sim.add_stat_mod(idx, SIGIL_KEY, 18 * 60, false, ER, false, amount, None);
    }))
}

fn clear_sigil(sim: &mut Sim, idx: usize) {
    if !sim.mod_active(idx, SIGIL_KEY) {
        sim.set_var(idx, "razor-sigils", 0.0);
        return;
    }
    let sigils = sim.ivar(idx, "razor-sigils");
    if sigils > 0 {
        sim.add_energy(idx, "razor", sigils as f64 * 5.0);
        sim.set_var(idx, "razor-sigils", 0.0);
        c6_hexerei_mod(sim, idx);
        sim.delete_mod(idx, SIGIL_KEY);
    }
}

fn wolf_burst_cb(idx: usize, n: i32, mult: f64) -> AttackCallback {
    let done = Rc::new(Cell::new(false));
    Rc::new(RefCell::new(move |sim: &mut Sim, _cb: &AttackCB| {
        if done.get() {
            return;
        }
        done.set(true);
        let talent = char_talent(sim, idx, 2);
        let mut ai = AttackInfo::new(
            idx,
            &format!("The Wolf Within {n}"),
            tag::ELEMENTAL_BURST,
            Element::Electro,
        );
        ai.icd_tag = icd_tag::ELEMENTAL_BURST;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Slash;
        ai.durability = 25.0;
        ai.mult = T::WOLFDMG[talent] * mult;
        let n = n as usize;
        let off = Some(Point::new(0.0, ATTACK_OFFSETS[n]));
        let ap = if n == 1 {
            sim.pat_box_on_player(off, ATTACK_HITBOXES[n][0], ATTACK_HITBOXES[n][1])
        } else {
            sim.pat_circle_on_player(off, ATTACK_HITBOXES[n][0])
        };
        sim.queue_attack(ai, ap, 1, 1, Vec::new());
    }))
}

fn c4_cb(_idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        let e = (cb.target_key - 1).max(0) as usize;
        sim.add_enemy_def_mod(e, "razor-c4", -0.15, 7 * 60, true);
    }))
}

fn c6_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy {
            return;
        }
        // effect can only happen every 10s
        if sim.mod_active(idx, "razor-c6-icd") {
            return;
        }
        sim.add_status(idx, "razor-c6-icd", 600, true);
        let mut ai = AttackInfo::new(idx, "Lupus Fulguris", tag::NONE, Element::Electro);
        ai.icd_tag = icd_tag::NONE;
        ai.icd_group = icd_group::DEFAULT;
        ai.strike_type = StrikeType::Default;
        ai.durability = 25.0;
        ai.mult = 1.0;
        let e = (cb.target_key - 1).max(0) as usize;
        let dir = calc_direction(sim.player_pos, sim.enemies[e].pos);
        let center = calc_offset_point(sim.enemies[e].pos, Point::new(0.0, 0.7), dir);
        let ap = AttackPattern::new_circle(center, 1.5, dir, 360.0);
        // add a sigil only outside burst
        let sigil = add_sigil_cb(idx);
        let burst_cb: AttackCallback = Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
            if sim.mod_active(idx, BURST_KEY) {
                return;
            }
            sigil.borrow_mut()(sim, cb);
        }));
        sim.queue_attack(ai, ap, 1, 1, vec![burst_cb]);
    }))
}

impl CharacterKit for RazorKit {
    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // burst ends when razor leaves the field
        sim.subscribe(EV_CHARACTER_SWAP, "razor-burst-clear", move |sim, ev| {
            let Event::CharacterSwap { prev, .. } = ev else {
                return;
            };
            if *prev != idx {
                return;
            }
            if sim.mod_active(idx, BURST_KEY) {
                sim.delete_mod(idx, BURST_KEY);
            }
        });
        // A4: +30% ER while energy is below 50%
        if sim.chars[idx].ascension >= 4 {
            let amount: StatFn = Box::new(move |sim, ci| {
                if sim.chars[ci].energy / sim.chars[ci].energy_max >= 0.5 {
                    return None;
                }
                let mut st = new_stats();
                st[ER] = 0.3;
                Some(st)
            });
            sim.add_stat_mod(idx, "razor-a4", -1, false, ER, false, amount, None);
        }
        // dash stamina discount shared by the whole party (razor hp > 0 in these sims)
        sim.add_stam_percent_mod(
            "utility-dash",
            -1,
            Box::new(move |a: Action| {
                if a == Action::Dash {
                    (-0.2, false)
                } else {
                    (0.0, false)
                }
            }),
        );
        // C1: picking up a particle while on field grants +10% DMG for 8s
        if sim.chars[idx].cons >= 1 {
            sim.subscribe(EV_PARTICLE_RECEIVED, "razor-c1", move |sim, _ev| {
                if sim.active != idx {
                    return;
                }
                let amount: StatFn = Box::new(move |_, _| {
                    let mut st = new_stats();
                    st[DMG_P] = 0.1;
                    Some(st)
                });
                sim.add_stat_mod(idx, "razor-c1", 8 * 60, true, DMG_P, false, amount, None);
            });
        }
        // C2: +10% CR against opponents below 30% HP (damage mode only), also
        // applied to lunar/stellar reaction contributions via the snapshot.
        if sim.chars[idx].cons >= 2 && sim.flags.damage_mode {
            let amount: AttackFn = Box::new(move |sim, _ci, _info: &AttackInfo, target_key, is_enemy| {
                if !is_enemy {
                    return None;
                }
                let e = (target_key - 1).max(0) as usize;
                if sim.enemies[e].hp / sim.enemies[e].max_hp < 0.3 {
                    let mut st = new_stats();
                    st[CR] = 0.1;
                    Some(st)
                } else {
                    None
                }
            });
            sim.add_attack_mod(idx, "razor-c2", -1, false, amount);
        }
        if sim.chars[idx].cons >= 2 {
            sim.subscribe_special_contrib("razor-c2-on-special-reaction", move |sim, enemy, ae| {
                if !sim.flags.damage_mode {
                    return;
                }
                let max_hp = sim.enemies[enemy].max_hp;
                if max_hp <= 0.0 || sim.enemies[enemy].hp / max_hp >= 0.3 {
                    return;
                }
                if ae.info.actor_index != idx {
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
                let n = sim.chars[idx].normal_counter;
                let talent = char_talent(sim, idx, 0);
                let mut ai = AttackInfo::new(idx, &format!("Normal {n}"), tag::NORMAL, Element::Physical);
                ai.icd_tag = icd_tag::NORMAL_ATTACK;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = ATTACK_POISE[n as usize];
                ai.durability = 25.0;
                ai.hitlag_factor = ATTACK_HITLAG_FACTOR[n as usize];
                ai.hitlag_halt_frames = ATTACK_HITLAG[n as usize];
                ai.can_be_defense_halted = true;
                ai.mult = T::ATTACK[n as usize][talent];
                let off = Some(Point::new(0.0, ATTACK_OFFSETS[n as usize]));
                let ap = if n == 1 {
                    sim.pat_box_on_player(off, ATTACK_HITBOXES[1][0], ATTACK_HITBOXES[1][1])
                } else {
                    sim.pat_circle_on_player(off, ATTACK_HITBOXES[n as usize][0])
                };
                let mut cbs: Vec<AttackCallback> = Vec::new();
                if sim.mod_active(idx, BURST_KEY) {
                    cbs.push(wolf_burst_cb(idx, n, ai.mult));
                }
                if sim.chars[idx].cons >= 6 {
                    cbs.push(c6_cb(idx));
                }
                sim.queue_attack(ai, ap, ATTACK_HITMARKS[n as usize], ATTACK_HITMARKS[n as usize], cbs);
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, n as usize, ATTACK_HITMARKS[n as usize]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Skill => {
                let burst_active = sim.mod_active(idx, BURST_KEY) as usize;
                if params.get("hold").copied().unwrap_or(0) > 0 {
                    let talent = char_talent(sim, idx, 1);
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
                    ai.mult = T::SKILLHOLD[talent];
                    let mut cbs: Vec<AttackCallback> = Vec::new();
                    if !sim.mod_active(idx, BURST_KEY) {
                        cbs.push(hold_particle_cb(idx));
                    }
                    let hm = SKILL_HOLD_HITMARKS[burst_active];
                    sim.queue_attack(ai, sim.pat_circle_on_player(None, 5.0), hm, hm, cbs);
                    sim.add_task(Box::new(move |sim| clear_sigil(sim, idx)), hm);
                    let cd = a1_cd_reduction(sim, idx, 10 * 60);
                    sim.set_cd_with_delay(idx, Action::Skill, cd, SKILL_HOLD_CD_STARTS[burst_active]);
                    let fr = SKILL_HOLD_FRAMES[burst_active];
                    Ok(ActionInfo::abil(fr, fr[JUMP], AnimState::Skill))
                } else {
                    let talent = char_talent(sim, idx, 1);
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
                    ai.hitlag_halt_frames = 0.1 * 60.0;
                    ai.hitlag_factor = 0.03;
                    ai.can_be_defense_halted = true;
                    ai.mult = T::SKILLPRESS[talent];
                    let mut cbs: Vec<AttackCallback> = Vec::new();
                    if !sim.mod_active(idx, BURST_KEY) {
                        cbs.push(press_particle_cb(idx));
                    }
                    if sim.chars[idx].cons >= 4 {
                        cbs.push(c4_cb(idx));
                    }
                    cbs.push(add_sigil_cb(idx));
                    let radius = if burst_active == 1 { 3.0 } else { 2.4 };
                    let hm = SKILL_PRESS_HITMARKS[burst_active];
                    let ap = sim.pat_circle_fan_on_player(Some(Point::new(0.0, 1.0)), radius, 240.0);
                    sim.queue_attack(ai, ap, hm, hm, cbs);
                    let cd = a1_cd_reduction(sim, idx, 6 * 60);
                    sim.set_cd_with_delay(idx, Action::Skill, cd, SKILL_PRESS_CD_STARTS[burst_active]);
                    let fr = SKILL_PRESS_FRAMES[burst_active];
                    Ok(ActionInfo::abil(fr, fr[DASH], AnimState::Skill))
                }
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                sim.add_task(
                    Box::new(move |sim| {
                        // A1: using Lightning Fang resets Claw and Thunder's CD
                        if sim.chars[idx].ascension >= 1 {
                            sim.reset_action_cooldown(idx, Action::Skill);
                        }
                        let atk_spd = T::BURSTATKSPEED[char_talent(sim, idx, 2)];
                        let amount: StatFn = Box::new(move |_, _| {
                            let mut st = new_stats();
                            st[ATK_SPD] = atk_spd;
                            Some(st)
                        });
                        sim.add_stat_mod(idx, BURST_KEY, 15 * 60, true, ATK_SPD, false, amount, None);
                    }),
                    BURST_HITMARK,
                );
                let mut ai = AttackInfo::new(idx, "Lightning Fang", tag::ELEMENTAL_BURST, Element::Electro);
                ai.icd_tag = icd_tag::NONE;
                ai.icd_group = icd_group::DEFAULT;
                ai.strike_type = StrikeType::Blunt;
                ai.poise_dmg = 51.75;
                ai.durability = 50.0;
                ai.mult = T::BURSTDMG[talent];
                sim.queue_attack(ai, sim.pat_circle_on_player(None, 5.0), BURST_HITMARK, BURST_HITMARK, Vec::new());
                sim.set_cd(idx, Action::Burst, 1200);
                sim.consume_energy(idx, 6);
                sim.add_task(Box::new(move |sim| clear_sigil(sim, idx)), 7);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_HITMARK, AnimState::Burst))
            }
            Action::LowPlunge | Action::HighPlunge => {
                Err(format!("{} can only be used while airborne", if action == Action::LowPlunge { "low_plunge" } else { "high_plunge" }))
            }
            other => make_ability(other),
        }
    }
}
