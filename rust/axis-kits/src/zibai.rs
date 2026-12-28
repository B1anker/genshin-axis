use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use axis_core::action::*;
use axis_core::combat::*;
use axis_core::events::*;
use axis_core::geometry::*;
use axis_core::reaction::LUNAR_CRYSTALLIZE_ENABLE_KEY;
use axis_core::sim::*;
use axis_data::talents::zibai as T;
use axis_gcsl::attr::*;

use crate::common::*;

pub struct ZibaiKit;

const ATTACK_HITMARKS: [&[i32]; 4] = [&[11], &[12], &[17, 27], &[27]];
const ATTACK_HALT: [&[f64]; 4] = [&[0.01], &[0.02], &[0.02, 0.01], &[0.03]];
const SKILL_ATTACK_HALT: [&[f64]; 4] = [&[0.01], &[0.02], &[0.02, 0.02], &[0.03]];
const ATTACK_DEF_HALT: [&[bool]; 4] = [&[true], &[true], &[true, false], &[true]];
const ATTACK_OFFSETS: [&[f64]; 4] = [&[0.65], &[-0.1], &[0.2, -0.2], &[0.9]];
const ATTACK_POISE: [&[f64]; 4] = [&[52.9], &[48.7], &[32.3, 32.3], &[81.5]];

const CHARGE_HITMARKS: [i32; 2] = [32, 32];
const CHARGE_RADIUS: [f64; 2] = [2.3, 2.4];
const CHARGE_OFFSETS: [f64; 2] = [1.4, 1.6];
const CHARGE_HALT: [f64; 2] = [0.0, 0.06];
const CHARGE_DEF_HALT: [bool; 2] = [false, true];

const SKILL_HITMARK: i32 = 18;
// Observed 0.48, 0.54 and 0.51 seconds after the fourth normal.
const SKILL_NORMAL_4_DELAY: i32 = 30;
const SKILL_STRIDE_HITMARK: [i32; 2] = [30, 34];
// In all three observed bursts the Lunar hit followed the Geo hit by ~60 ms.
const BURST_HITMARKS: [i32; 2] = [95, 99];

const PARTICLE_ICD_KEY: &str = "zibai-particle-icd";
const SKILL_KEY: &str = "zibai-skill";
const RADIANCE_NA_ICD_KEY: &str = "zibai-radiance-na-icd";
const RADIANCE_LCR_ICD_KEY: &str = "zibai-radiance-lcr-icd";
const MAX_RADIANCE: f64 = 100.0;
const SKILL_NORMAL_4_ABIL: &str = "Normal 4 (Lunar-Crystallize)";
const SKILL_ABIL_1: &str = "Spirit Steed's Stride";
const SKILL_ABIL_2: &str = "Spirit Steed's Stride (Lunar-Crystallize)";

const A1_KEY: &str = "zibai-a1";
const A4_KEY: &str = "zibai-a4";
const LUNAR_BONUS_KEY: &str = "zibai-lcr-bonus";
const C1_KEY: &str = "zibai-c1";
const C2_LINGER_KEY: &str = "zibai-c2-linger";
// The last Stride ends the infusion before the party bonus. Teammate hits
// bracket the latter's expiry between about 1.6 and 2.2 s of wall time.
const C2_LINGER: i32 = 120;
const C4_KEY: &str = "zibai-c4";
const C6_KEY: &str = "zibai-c6";

static ATTACK_FRAMES: [[i32; FRAMES_LEN]; 4] = {
    let mut a = [[0; FRAMES_LEN]; 4];
    a[0] = init_normal_cancel_slice(11, 40);
    a[0][Action::Attack as usize] = 18;
    a[0][Action::Charge as usize] = 21;
    a[1] = init_normal_cancel_slice(12, 36);
    a[1][Action::Attack as usize] = 18;
    a[1][Action::Walk as usize] = 29;
    // N4 waits for the full N3 animation. Five uninterrupted strings put
    // its impact 61–63 frames after N3's first strike, including hitlag.
    a[2] = init_normal_cancel_slice(27, 45);
    // Either a Stride or a swap can cut N3 short after its first hit.
    a[2][Action::Swap as usize] = ATTACK_HITMARKS[2][0];
    a[2][Action::Skill as usize] = ATTACK_HITMARKS[2][0];
    a[2][Action::Walk as usize] = 40;
    a[3] = init_normal_cancel_slice(27, 67);
    a[3][Action::Attack as usize] = 57;
    a
};

static CHARGE_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(72);
    a[Action::Skill as usize] = 70;
    a[Action::Burst as usize] = 70;
    a[Action::Dash as usize] = 32;
    a[Action::Jump as usize] = 32;
    a[Action::Swap as usize] = 69;
    a
};

static SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(52);
    a[Action::Attack as usize] = 28;
    a[Action::Skill as usize] = 28;
    a[Action::Burst as usize] = 29;
    a[Action::Dash as usize] = 27;
    a[Action::Jump as usize] = 27;
    a[Action::Walk as usize] = 41;
    a
};

static SKILL_SKILL_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(61);
    // The shortest recorded Stride to N1 hit intervals were 22–23f.
    // With the 30f first hit, hitlag and N1's 11f windup, allow N1 at 38f.
    a[Action::Attack as usize] = 38;
    a[Action::Skill as usize] = 54;
    a[Action::Burst as usize] = 45;
    a[Action::Dash as usize] = 42;
    a[Action::Jump as usize] = 43;
    a[Action::Walk as usize] = 47;
    a
};

static BURST_FRAMES: [i32; FRAMES_LEN] = {
    let mut a = init_abil_slice(103);
    a[Action::Attack as usize] = 97;
    a[Action::Skill as usize] = 98;
    a[Action::Dash as usize] = 98;
    a[Action::Jump as usize] = 99;
    a[Action::Swap as usize] = 96;
    a
};

fn add_radiance(sim: &mut Sim, idx: usize, amt: f64) {
    let eff = if sim.chars[idx].cons >= 6 { 1.5 } else { 1.0 };
    let next = (sim.var(idx, "radiance") + amt * eff).min(MAX_RADIANCE);
    sim.set_var(idx, "radiance", next);
}

fn consume_radiance(sim: &mut Sim, idx: usize, amt: f64) {
    let next = (sim.var(idx, "radiance") - amt).max(0.0);
    sim.set_var(idx, "radiance", next);
}

fn radiance_ticker(sim: &mut Sim, idx: usize, src: i32) {
    if sim.ivar(idx, "skill_src") != src || !sim.mod_active(idx, SKILL_KEY) {
        return;
    }
    add_radiance(sim, idx, 1.0);
    sim.add_task(Box::new(move |sim| radiance_ticker(sim, idx, src)), 6);
}

fn particle_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, PARTICLE_ICD_KEY) {
            return;
        }
        if sim.rng.float64() > 0.67 {
            return;
        }
        sim.add_status(idx, PARTICLE_ICD_KEY, 120, true);
        let delay = sim.chars[idx].particle_delay;
        sim.queue_particle("zibai", 1.0, Element::Geo, delay);
    }))
}

fn radiance_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if !cb.target_is_enemy || sim.mod_active(idx, RADIANCE_NA_ICD_KEY) {
            return;
        }
        sim.add_status(idx, RADIANCE_NA_ICD_KEY, 30, true);
        add_radiance(sim, idx, 5.0);
    }))
}

fn c4_skill_cb(idx: usize) -> AttackCallback {
    Rc::new(RefCell::new(move |sim: &mut Sim, cb: &AttackCB| {
        if sim.chars[idx].cons < 4 || !cb.target_is_enemy {
            return;
        }
        sim.add_status(idx, C4_KEY, 1800, false);
    }))
}

fn a1_stride_bonus_dmg(sim: &Sim, idx: usize) -> f64 {
    if sim.chars[idx].ascension < 1 || !sim.mod_active(idx, A1_KEY) {
        return 0.0;
    }
    let c2_bonus = if sim.chars[idx].cons >= 2 && sim.get_moonsign_level() >= 2 { 5.5 } else { 0.0 };
    (0.6 + c2_bonus) * total_def(sim, idx)
}

impl CharacterKit for ZibaiKit {
    fn keeps_normal_combo(&self, sim: &Sim, idx: usize) -> bool {
        sim.chars[idx].cons >= 4 && sim.mod_active(idx, SKILL_KEY)
    }

    fn init(&mut self, sim: &mut Sim, idx: usize) -> Result<(), String> {
        // Exit field
        sim.subscribe(EV_CHARACTER_SWAP, "zibai-exit", move |sim, ev| {
            let prev = match ev {
                Event::CharacterSwap { prev, .. } => *prev,
                _ => return,
            };
            if prev != idx {
                return;
            }
            sim.delete_mod(idx, SKILL_KEY);
            sim.delete_mod(idx, C2_LINGER_KEY);
            if sim.chars[idx].cons >= 4 {
                sim.delete_mod(idx, C4_KEY);
                sim.chars[idx].normal_counter = 0;
            }
        });

        // Skill radiance on Lunar-Crystallize
        sim.subscribe(EV_LUNAR_CRYSTALLIZE, "zibai-radiance-lcr", move |sim, _ev| {
            if sim.get_moonsign_level() < 2 {
                return;
            }
            if !sim.mod_active(idx, SKILL_KEY) || sim.mod_active(idx, RADIANCE_LCR_ICD_KEY) {
                return;
            }
            sim.add_status(idx, RADIANCE_LCR_ICD_KEY, 240, true);
            add_radiance(sim, idx, 35.0);
        });

        // A1
        if sim.chars[idx].ascension >= 1 {
            sim.subscribe(EV_MOONDRIFT_HARMONY, "zibai-a1", move |sim, _ev| {
                sim.add_status(idx, A1_KEY, 240, true);
            });
        }

        // A4
        if sim.chars[idx].ascension >= 4 {
            let mut hydros = 0;
            let mut geos = 0;
            for (i, c) in sim.chars.iter().enumerate() {
                if i == idx {
                    continue;
                }
                match c.element {
                    Element::Hydro => hydros += 1,
                    Element::Geo => geos += 1,
                    _ => {}
                }
            }
            let mut m = new_stats();
            m[DEFP] = 0.15 * geos as f64;
            m[EM] = 60.0 * hydros as f64;
            sim.add_stat_mod(idx, A4_KEY, -1, false, NO_STAT, false, Box::new(move |_, _| Some(m)), None);
        }

        // Moonsign Lunar-Crystallize enable & base dmg
        sim.custom_flags.insert(LUNAR_CRYSTALLIZE_ENABLE_KEY.to_string(), 1.0);
        sim.subscribe_enemy_hit(LUNAR_BONUS_KEY, move |sim, _e, atk| {
            if atk.info.attack_tag != tag::DIRECT_LUNAR_CRYSTALLIZE {
                return;
            }
            let val = total_def(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "def", val, 100.0, 0.007, 0.14);
        });
        sim.subscribe_special_contrib("zibai-lcr-bonus-reaction", move |sim, _e, atk| {
            if atk.info.attack_tag != tag::REACTION_LUNAR_CRYSTALLIZE {
                return;
            }
            let val = total_def(sim, idx);
            atk.info.add_lunar_base_dmg(sim.tracing, idx, "def", val, 100.0, 0.007, 0.14);
        });

        let cons = sim.chars[idx].cons;
        if cons >= 1 {
            sim.add_react_bonus_mod(
                idx,
                "zibai-c1-buff",
                -1,
                false,
                Box::new(move |sim, _, ai| {
                    if ai.actor_index != idx || !sim.mod_active(idx, C1_KEY) || ai.trace_preview || ai.abil != SKILL_ABIL_2 {
                        return 0.0;
                    }
                    2.20
                }),
            );
            // Delete C1 status 1f after 2nd hit of Spirit Steed's Stride lands
            sim.subscribe(EV_ENEMY_DAMAGE, "zibai-c1-consume", move |sim, ev| {
                let (actor, abil) = match ev {
                    Event::EnemyDamage { actor, abil, .. } => (*actor, abil.as_str()),
                    _ => return,
                };
                if actor == idx && abil == SKILL_ABIL_2 && sim.mod_active(idx, C1_KEY) {
                    sim.queue_char_task(idx, Box::new(move |sim| sim.delete_mod(idx, C1_KEY)), 1);
                }
            });
        }
        if cons >= 2 {
            for i in 0..sim.chars.len() {
                sim.add_react_bonus_mod(
                    i,
                    "zibai-c2-buff",
                    -1,
                    false,
                    Box::new(move |sim, _, ai| {
                        if !matches!(ai.attack_tag, tag::REACTION_LUNAR_CRYSTALLIZE | tag::DIRECT_LUNAR_CRYSTALLIZE) {
                            return 0.0;
                        }
                        if sim.mod_active(idx, SKILL_KEY) || sim.mod_active(idx, C2_LINGER_KEY) {
                            0.3
                        } else {
                            0.0
                        }
                    }),
                );
            }
        }
        if cons >= 6 {
            sim.subscribe_apply_attack("zibai-c6-direct", move |sim, _e, atk| {
                if atk.info.attack_tag == tag::DIRECT_LUNAR_CRYSTALLIZE
                    && atk.info.actor_index == idx
                    && sim.mod_active(idx, C6_KEY)
                {
                    atk.info.elevation += sim.var(idx, "c6_elev");
                }
            });
            sim.subscribe_special_contrib("zibai-c6-reaction", move |sim, _e, atk| {
                if atk.info.attack_tag == tag::REACTION_LUNAR_CRYSTALLIZE
                    && atk.info.actor_index == idx
                    && sim.mod_active(idx, C6_KEY)
                {
                    atk.info.elevation += sim.var(idx, "c6_elev");
                }
            });
        }
        Ok(())
    }

    fn condition(&mut self, sim: &Sim, idx: usize, fields: &[String]) -> Option<Result<f64, String>> {
        if fields.first().map(|s| s.as_str()) == Some("radiance") {
            if sim.mod_active(idx, SKILL_KEY) {
                return Some(Ok(sim.var(idx, "radiance")));
            }
            return Some(Ok(0.0));
        }
        None
    }

    fn action_ready(&self, sim: &Sim, idx: usize, action: Action, _p: &HashMap<String, i32>) -> Option<(bool, Failure)> {
        if sim.mod_active(idx, SKILL_KEY) && action == Action::Skill {
            if sim.var(idx, "radiance") < 70.0 {
                return Some((false, Failure::InsufficientStamina));
            }
            return Some((true, Failure::NoFailure));
        }
        None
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
                let in_skill = sim.mod_active(idx, SKILL_KEY);
                let nc = sim.chars[idx].normal_counter as usize;
                let talent = char_talent(sim, idx, if in_skill { 1 } else { 0 });
                let table = if in_skill { T::SKILLATTACK[nc] } else { T::ATTACK[nc] };
                let started = sim.f;
                for (i, row) in table.iter().enumerate() {
                    let mult = row[talent];
                    let delay = ATTACK_HITMARKS[nc][i];
                    sim.queue_char_task(
                        idx,
                        Box::new(move |sim: &mut Sim| {
                            if nc == 2 && i > 0 && sim.current_state_start() > started {
                                return;
                            }
                            let mut ai = AttackInfo::new(
                                idx,
                                &format!("Normal {nc}"),
                                tag::NORMAL,
                                if in_skill { Element::Geo } else { Element::Physical },
                            );
                            ai.icd_tag = icd_tag::NORMAL_ATTACK;
                            ai.strike_type = if in_skill { StrikeType::Blunt } else { StrikeType::Slash };
                            if in_skill {
                                ai.poise_dmg = ATTACK_POISE[nc][i];
                                ai.ignore_infusion = true;
                                ai.use_def = true;
                            }
                            ai.durability = 25.0;
                            ai.mult = mult;
                            ai.hitlag_factor = 0.01;
                            ai.hitlag_halt_frames = (if in_skill { SKILL_ATTACK_HALT[nc][i] } else { ATTACK_HALT[nc][i] }) * 60.0;
                            ai.can_be_defense_halted = ATTACK_DEF_HALT[nc][i];
                            let off = Some(Point::new(0.0, ATTACK_OFFSETS[nc][i]));
                            let pat = match nc {
                                1 => sim.pat_box_on_player(off, 2.0, 3.3),
                                2 => sim.pat_box_on_player(off, 3.6, 2.5),
                                3 => sim.pat_circle_on_player(off, 2.8),
                                _ => sim.pat_circle_on_player(off, 2.0),
                            };
                            let cbs = if in_skill { vec![particle_cb(idx), radiance_cb(idx)] } else { Vec::new() };
                            sim.queue_attack(ai, pat, 0, 0, cbs);

                            if in_skill && nc == 3 && sim.get_moonsign_level() >= 2 {
                                sim.queue_char_task(
                                    idx,
                                    Box::new(move |sim: &mut Sim| {
                                        let bonus = if sim.chars[idx].cons >= 4 && sim.mod_active(idx, C4_KEY) {
                                            sim.delete_mod(idx, C4_KEY);
                                            1.5
                                        } else {
                                            0.0
                                        };
                                        let mut lcr = AttackInfo::new(
                                            idx,
                                            SKILL_NORMAL_4_ABIL,
                                            tag::DIRECT_LUNAR_CRYSTALLIZE,
                                            Element::Geo,
                                        );
                                        lcr.ignore_infusion = true;
                                        // Direct Lunar-Crystallize damage only. The normal
                                        // owns the Geo application and its ICD.
                                        lcr.mult = T::SKILLLASTATTACKBONUS[talent] * (1.0 + bonus);
                                        lcr.use_def = true;
                                        lcr.ignore_def_percent = 1.0;
                                        let p = sim.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 4.0);
                                        sim.queue_attack(lcr, p, 0, 0, vec![particle_cb(idx), radiance_cb(idx)]);
                                    }),
                                    SKILL_NORMAL_4_DELAY,
                                );
                            }
                        }),
                        delay,
                    );
                }
                let info = normal_attack_info(sim, idx, &ATTACK_FRAMES, nc, ATTACK_HITMARKS[nc][0]);
                advance_normal(sim, idx);
                Ok(info)
            }
            Action::Charge => {
                let in_skill = sim.mod_active(idx, SKILL_KEY);
                let talent = if in_skill { char_talent(sim, idx, 1) } else { char_talent(sim, idx, 0) };
                let table = if in_skill { T::SKILLCHARGE } else { T::CHARGE };
                for (i, row) in table.iter().enumerate() {
                    let mut ai = AttackInfo::new(
                        idx,
                        "Charge",
                        tag::EXTRA,
                        if in_skill { Element::Geo } else { Element::Physical },
                    );
                    ai.icd_tag = icd_tag::NORMAL_ATTACK;
                    ai.strike_type = if in_skill { StrikeType::Blunt } else { StrikeType::Slash };
                    if in_skill {
                        ai.poise_dmg = 60.0;
                        ai.ignore_infusion = true;
                        ai.use_def = true;
                    }
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.hitlag_factor = CHARGE_HALT[i];
                    ai.hitlag_halt_frames = CHARGE_HALT[i] * 60.0;
                    ai.can_be_defense_halted = CHARGE_DEF_HALT[i];
                    let pat = sim.pat_circle_on_player(Some(Point::new(0.0, CHARGE_OFFSETS[i])), CHARGE_RADIUS[i]);
                    sim.queue_attack(ai, pat, CHARGE_HITMARKS[i], CHARGE_HITMARKS[i], Vec::new());
                }
                Ok(ActionInfo::abil(CHARGE_FRAMES, CHARGE_HITMARKS[1], AnimState::ChargeAttack))
            }
            Action::Skill => {
                if sim.mod_active(idx, SKILL_KEY) {
                    let talent = char_talent(sim, idx, 1);
                    let ap = sim.pat_circle_on_player(Some(Point::new(0.0, 2.5)), 3.5);
                    for i in 0..2 {
                        let mult = T::SKILLSTRIDE[i][talent];
                        let p = ap.clone();
                        sim.queue_char_task(
                            idx,
                            Box::new(move |sim: &mut Sim| {
                                let mut ai = AttackInfo::new(idx, SKILL_ABIL_1, tag::ELEMENTAL_ART, Element::Geo);
                                ai.strike_type = StrikeType::Blunt;
                                ai.poise_dmg = 75.0;
                                ai.use_def = true;
                                ai.durability = 25.0;
                                ai.mult = mult;
                                ai.hitlag_halt_frames = 0.02 * 60.0;
                                ai.hitlag_factor = 0.01;
                                if i == 1 {
                                    ai.abil = SKILL_ABIL_2.to_string();
                                    ai.attack_tag = tag::DIRECT_LUNAR_CRYSTALLIZE;
                                    ai.durability = 0.0;
                                    ai.ignore_def_percent = 1.0;
                                    ai.flat_dmg += a1_stride_bonus_dmg(sim, idx);
                                    ai.poise_dmg = 50.0;
                                }
                                sim.queue_attack(ai, p, 0, 0, vec![particle_cb(idx), c4_skill_cb(idx)]);
                                if i == 1 {
                                    // Stride's own reaction uses the existing cooldown. Refresh it
                                    // for the next reaction once both hits have resolved.
                                    sim.delete_mod(idx, RADIANCE_LCR_ICD_KEY);
                                }
                            }),
                            SKILL_STRIDE_HITMARK[i],
                        );
                    }
                    let used = sim.ivar(idx, "skills_used") + 1;
                    sim.set_var(idx, "skills_used", used as f64);
                    if sim.chars[idx].cons >= 6 {
                        let rad = sim.var(idx, "radiance");
                        sim.set_var(idx, "c6_elev", ((rad - 70.0) * 0.016).max(0.0));
                        sim.add_status(idx, C6_KEY, 180, true);
                        consume_radiance(sim, idx, rad);
                    } else {
                        consume_radiance(sim, idx, 70.0);
                    }
                    let max_skills = if sim.chars[idx].cons >= 1 { 5 } else { 4 };
                    if used >= max_skills {
                        sim.delete_mod(idx, SKILL_KEY);
                        if sim.chars[idx].cons >= 2 {
                            sim.add_status(idx, C2_LINGER_KEY, C2_LINGER, false);
                        }
                    }
                    return Ok(ActionInfo::abil(
                        SKILL_SKILL_FRAMES,
                        SKILL_SKILL_FRAMES[Action::Attack as usize],
                        AnimState::Skill,
                    ));
                }
                let ai = AttackInfo::new(idx, "Lunar Phase Shift (0 dmg)", tag::NONE, Element::Physical);
                let pat = sim.pat_circle_on_player(Some(Point::new(0.0, 1.3)), 3.1);
                sim.queue_attack(ai, pat, SKILL_HITMARK, SKILL_HITMARK, Vec::new());
                sim.add_status(idx, SKILL_KEY, 900 + SKILL_HITMARK, true);
                sim.set_cd_with_delay(idx, Action::Skill, 1080, SKILL_HITMARK);
                sim.set_var(idx, "skills_used", 0.0);
                let src = sim.f;
                sim.set_var(idx, "skill_src", src as f64);
                sim.queue_char_task(
                    idx,
                    Box::new(move |sim: &mut Sim| {
                        radiance_ticker(sim, idx, src);
                        if sim.chars[idx].ascension >= 1 {
                            sim.add_status(idx, A1_KEY, 240, true);
                        }
                        if sim.chars[idx].cons >= 1 {
                            add_radiance(sim, idx, 100.0);
                            sim.add_status(idx, C1_KEY, 900, true);
                        }
                    }),
                    SKILL_HITMARK,
                );
                Ok(ActionInfo::abil(SKILL_FRAMES, SKILL_FRAMES[Action::Dash as usize], AnimState::Skill))
            }
            Action::Burst => {
                let talent = char_talent(sim, idx, 2);
                for (i, row) in T::BURST.iter().enumerate() {
                    let mut ai = AttackInfo::new(idx, "Burst", tag::ELEMENTAL_BURST, Element::Geo);
                    ai.strike_type = StrikeType::Blunt;
                    ai.poise_dmg = 75.0;
                    ai.durability = 25.0;
                    ai.mult = row[talent];
                    ai.use_def = true;
                    if i == 1 {
                        ai.abil = "Burst (Lunar-Crystallize)".to_string();
                        ai.attack_tag = tag::DIRECT_LUNAR_CRYSTALLIZE;
                        ai.durability = 0.0;
                        ai.ignore_def_percent = 1.0;
                        ai.poise_dmg = 100.0;
                    }
                    let pat = sim.pat_circle_on_player(None, 6.7);
                    sim.queue_attack(ai, pat, BURST_HITMARKS[i], BURST_HITMARKS[i], Vec::new());
                }
                sim.extend_status(idx, SKILL_KEY, 102);
                sim.set_cd(idx, Action::Burst, 900);
                sim.consume_energy(idx, 7);
                Ok(ActionInfo::abil(BURST_FRAMES, BURST_FRAMES[Action::Swap as usize], AnimState::Burst))
            }
            _ => make_ability(action),
        }
    }

    fn as_any_mut(&mut self) -> &mut dyn std::any::Any { self }
    fn as_any(&self) -> &dyn std::any::Any { self }
}
